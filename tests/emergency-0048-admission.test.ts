import { d1Changes } from "./helpers/d1-changes.js";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, it } from "vitest";
import { admitEmergency0048Envelope, classifyEmergency0048Freshness } from "../apps/api/src/emergency-0048-admission";
import { signRecoveryWebhook } from "../apps/api/src/recovery-payload";
import { createMemoryR2 } from "./helpers/memory-r2";

it("atomically admits unique synthetic messages while leaving historical events and jobs untouched", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= 48).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
    sqlite.exec(`INSERT INTO whatsapp_events VALUES ('old1','message:old-received','MESSAGE','old','RECEIVED','old','2020-01-01'), ('old2','message:old-recovery','MESSAGE','old','RECOVERY_SUPPRESSED','old','2020-01-01');
      INSERT INTO outbox_jobs VALUES ('old-job','old-key','TEST','old','{}','PENDING',0,'2020-01-01',NULL,'2020-01-01','2020-01-01')`);
    const beforeEvents = sqlite.prepare("SELECT * FROM whatsapp_events ORDER BY id").all();
    const beforeJobs = sqlite.prepare("SELECT * FROM outbox_jobs").all();
    const db = { prepare(sql: string) { let values: SQLInputValue[] = []; const statement = {
      bind: (...args: SQLInputValue[]) => { values = args; return statement; },
      run: async () => ({ success: true, meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) } })
    }; return statement; } } as unknown as D1Database;
    const r2 = createMemoryR2();
    const secret = "synthetic-only-key";
    const input = async (ids: unknown[], extra = false) => {
      const body = new TextEncoder().encode(JSON.stringify({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "synthetic-phone" }, messages: ids.map((id) => ({ id })), statuses: extra ? [{ id: "synthetic-status" }] : [] } }] }] })).buffer as ArrayBuffer;
      return { db, bucket: r2.bucket, body, signature: await signRecoveryWebhook(body, secret), appSecret: secret, phoneId: "synthetic-phone" };
    };
    const callback = await input(["new-message", "old-received", "old-recovery"], true);
    const results = await Promise.all(Array.from({ length: 12 }, () => admitEmergency0048Envelope(callback)));
    expect(results.reduce((sum, result) => sum + result.admitted, 0)).toBe(1);
    expect(results.every((result) => result.statusesHeld === 1)).toBe(true);
    expect(await admitEmergency0048Envelope(await input(["new-message"])) ).toEqual({ admitted: 0, existing: 1, statusesHeld: 0 });
    await expect(admitEmergency0048Envelope(await input(["another-message", null]))).rejects.toThrow("EMERGENCY_MESSAGE_ID_INVALID");
    expect(sqlite.prepare("SELECT * FROM whatsapp_events WHERE id IN ('old1','old2') ORDER BY id").all()).toEqual(beforeEvents);
    expect(sqlite.prepare("SELECT * FROM outbox_jobs").all()).toEqual(beforeJobs);
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id='message:new-message'").get()).toEqual({ status: "EMERGENCY_0048_ADMITTED_HOLD" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events").get()).toEqual({ count: 3 });
  } finally { sqlite.close(); }
});

it("classifies signed synthetic timestamps conservatively without authorizing processing", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= 48).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
    sqlite.exec("INSERT INTO whatsapp_events VALUES ('recovery','message:replayed','MESSAGE','hash','RECOVERY_SUPPRESSED','corr','2020-01-01')");
    const db = { prepare(sql: string) { return { bind: (...args: SQLInputValue[]) => ({ first: async () => sqlite.prepare(sql).get(...args) ?? null }) }; } } as unknown as D1Database;
    const bucket = createMemoryR2().bucket;
    const secret = "synthetic-only-key";
    const classify = async (messages: unknown[], activationCutoffSeconds = 1000, nowSeconds = 1100) => {
      const body = new TextEncoder().encode(JSON.stringify({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "synthetic-phone" }, messages, statuses: [{ id: "synthetic-status" }] } }] }] })).buffer as ArrayBuffer;
      return classifyEmergency0048Freshness({ db, bucket, body, signature: await signRecoveryWebhook(body, secret), appSecret: secret, phoneId: "synthetic-phone", activationCutoffSeconds, nowSeconds });
    };
    const message = (id: string, timestamp?: unknown) => ({ id, timestamp });
    expect(await classify([message("fresh", "1001"), message("replayed", "1050"), message("old", "999"), message("boundary", "1000"), message("missing"), message("malformed", "1e3"), message("future", "1101"), message("now", "1100")]))
      .toEqual(["CANDIDATE", "HELD", "HELD", "HELD", "HELD", "HELD", "HELD", "CANDIDATE"]);
    expect(await classify([message("duplicate", "1050"), message("duplicate", "999"), message("other", "1050")])).toEqual(["HELD", "HELD", "CANDIDATE"]);
    expect(await classify([message("skew", "1050")], 1000, 999)).toEqual(["HELD"]);
    expect(await classify([message("skew", "1050")], 1000, 1049)).toEqual(["HELD"]);
    expect(await classify([message("skew", "1050")], NaN, 1100)).toEqual(["HELD"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events").get()).toEqual({ count: 1 });
  } finally { sqlite.close(); }
});
