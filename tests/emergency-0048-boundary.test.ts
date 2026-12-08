import { d1Changes } from "./helpers/d1-changes.js";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, it, vi } from "vitest";
import api from "../apps/api/src/index";
import { readRecoveryWebhookPayload } from "../apps/api/src/recovery-payload";
import { createMemoryR2 } from "./helpers/memory-r2";

// Local in-memory schema and synthetic callback only.
it("keeps schema 0048 fresh intake blocked and recovery backlog unprocessed", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= 48).sort()) {
      sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
    }
    const db = {
      prepare(sql: string) {
        let values: SQLInputValue[] = [];
        const statement = {
          bind: (...args: SQLInputValue[]) => { values = args; return statement; },
          first: async () => sqlite.prepare(sql).get(...values) ?? null,
          all: async () => ({ results: sqlite.prepare(sql).all(...values), success: true }),
          run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) }, success: true })
        };
        return statement;
      },
      batch: async (statements: Array<{ run: () => Promise<unknown> }>) => {
        sqlite.exec("BEGIN");
        try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec("COMMIT"); return results; }
        catch (error) { sqlite.exec("ROLLBACK"); throw error; }
      }
    };
    const r2 = createMemoryR2();
    const send = vi.fn();
    const secret = "synthetic-only-secret";
    const bindings = { DB: db, RECEIPTS: r2.bucket, EVENTS: { send }, DEPLOYMENT_STATE: "LOCAL", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: "synthetic-phone", META_APP_SECRET: secret };
    const body = JSON.stringify({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "synthetic-phone" }, messages: [{ id: "synthetic-inbound", from: "923001234567", type: "text", text: { body: "START" } }] } }] }] });
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const request = () => new Request("https://synthetic.test/webhooks/whatsapp", { method: "POST", headers: { "x-hub-signature-256": `sha256=${signature}` }, body });

    const blocked = await api.fetch(request(), { ...bindings, RECOVERY_MODE: "false" } as never);
    expect(blocked.status).toBe(503);
    expect(await blocked.json()).toEqual({ error: "WHATSAPP_WEBHOOK_DURABILITY_UNAVAILABLE" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events").get()).toEqual({ count: 0 });

    const retained = await api.fetch(request(), { ...bindings, RECOVERY_MODE: "true" } as never);
    expect(retained.status).toBe(200);
    const marker = sqlite.prepare("SELECT payload_hash FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD'").get() as { payload_hash: string };
    expect(new TextDecoder().decode(await readRecoveryWebhookPayload(r2.bucket, marker.payload_hash))).toBe(body);
    expect(r2.writes).toHaveLength(1);
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD'").get()).toEqual({ status: "RECOVERY_PAYLOAD_PENDING_0052" });
    expect((await api.fetch(request(), { ...bindings, RECOVERY_MODE: "false" } as never)).status).toBe(503);
    await api.scheduled({ scheduledTime: Date.now() } as ScheduledController, { ...bindings, RECOVERY_MODE: "false" } as never);
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD'").get()).toEqual({ status: "RECOVERY_PAYLOAD_PENDING_0052" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations").get()).toEqual({ count: 0 });
    expect(send).not.toHaveBeenCalled();
  } finally { sqlite.close(); }
});
