import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "../apps/api/src/index";
import { d1Changes } from "./helpers/d1-changes";

// SYNTHETIC route-level checks of the coexistence wiring through the real /webhooks/whatsapp handler.
const PHONE_ID = "900000000000001";
const BUSINESS = "920000000001";
const ALLOWED = "920000000099";
const OTHER = "920000000555";
const SECRET = "synthetic-webhook-secret";
let sqlite: DatabaseSync;
let db: D1Database;
let sends: Array<Record<string, unknown>>;
let seq = 0;

function statement(sql: string) {
  let values: SQLInputValue[] = [];
  const prepared = {
    sql,
    bind: (...args: SQLInputValue[]) => { values = args; return prepared; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values), success: true }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) }, success: true })
  };
  return prepared;
}

const env = (extra: Record<string, unknown> = {}) => ({
  DB: db,
  RECEIPTS: { get: vi.fn(async () => null), put: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) },
  EVENTS: { send: vi.fn(async () => undefined) },
  DEPLOYMENT_STATE: "LOCAL", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: PHONE_ID,
  META_ACCESS_TOKEN: "synthetic-token", META_APP_SECRET: SECRET, META_CAPI_ENABLED: "false", WHATSAPP_CHECKOUT_MODE: "guided",
  CF_VERSION_METADATA: { id: "synthetic-worker-version" }, ...extra
}) as never;

async function post(changes: unknown[], runtime: unknown) {
  const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes }] });
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const signature = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` }, body: payload }), runtime as never);
}
const message = (from: string, body: string) => ({ field: "messages", value: { metadata: { phone_number_id: PHONE_ID }, messages: [{ from, id: `synthetic-in-${++seq}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body } }] } });
const echo = (to: string, id: string) => ({ field: "smb_message_echoes", value: { metadata: { phone_number_id: PHONE_ID }, message_echoes: [{ from: BUSINESS, to, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "synthetic staff text" } }] } });
const tableCount = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const eventStatuses = () => (sqlite.prepare("SELECT status FROM whatsapp_events WHERE event_type<>'STATUS'").all() as Array<{ status: string }>).map((row) => row.status);
const coexOn = { COEX_ENABLED: "true", COEX_TEST_CONTACTS: ALLOWED, COEX_BUSINESS_NUMBER: BUSINESS, COEX_START_KEYWORDS: "start" };

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  db = { prepare: statement, batch: async (statements: Array<{ run: () => Promise<unknown> }>) => {
    sqlite.exec("BEGIN");
    try { const out = []; for (const item of statements) out.push(await item.run()); sqlite.exec("COMMIT"); return out; }
    catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  } } as unknown as D1Database;
  sends = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init: RequestInit) => {
    if (init?.body && !(init.body instanceof FormData)) sends.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return Response.json({ messages: [{ id: `synthetic-out-${sends.length}` }] });
  }));
});
afterEach(() => { sqlite.close(); vi.unstubAllGlobals(); });

describe("coexistence webhook wiring (synthetic)", () => {
  it("flag off: echoes are ignored, no coex rows are written, and customers are handled as before", async () => {
    const res = await post([echo(ALLOWED, "wamid.R1"), message(OTHER, "hello")], env());
    expect(res.status).toBe(200);
    expect(tableCount("coex_echo_events")).toBe(0);
    expect(tableCount("coex_conversation_control")).toBe(0);
    expect(tableCount("coex_field_counters")).toBe(0);
    expect(eventStatuses().some((status) => status === "SUPPRESSED_COEX")).toBe(false);
  });

  it("flag on: a contact outside the allowlist gets no reply and a named suppression", async () => {
    const res = await post([message(OTHER, "start")], env(coexOn));
    expect(res.status).toBe(200);
    expect(sends).toEqual([]);
    expect(eventStatuses()).toContain("SUPPRESSED_COEX");
    const accounting = sqlite.prepare("SELECT outcome,reason_code FROM whatsapp_lead_accounting").all() as Array<{ outcome: string; reason_code: string }>;
    expect(accounting).toEqual([{ outcome: "SUPPRESSED_TEST_POLICY", reason_code: "COEX_COEX_CONTACT_NOT_ALLOWLISTED" }]);
  });

  it("flag on: with no allowlist nobody is answered", async () => {
    const res = await post([message(ALLOWED, "start")], env({ ...coexOn, COEX_TEST_CONTACTS: "" }));
    expect(res.status).toBe(200);
    expect(sends).toEqual([]);
    expect(eventStatuses()).toContain("SUPPRESSED_COEX");
  });

  it("flag on: an echo makes the chat human-owned and the bot stays silent on the next message", async () => {
    const runtime = env(coexOn);
    expect((await post([echo(ALLOWED, "wamid.R2")], runtime)).status).toBe(200);
    expect(tableCount("coex_conversation_control")).toBe(1);
    const res = await post([message(ALLOWED, "start")], runtime);
    expect(res.status).toBe(200);
    expect(sends).toEqual([]);
    expect(eventStatuses()).toContain("SUPPRESSED_COEX");
  });

  it("flag on: the same echo delivered twice is applied once", async () => {
    const runtime = env(coexOn);
    await post([echo(ALLOWED, "wamid.R3")], runtime);
    await post([echo(ALLOWED, "wamid.R3")], runtime);
    expect(tableCount("coex_echo_events")).toBe(1);
    expect((sqlite.prepare("SELECT version FROM coex_conversation_control").get() as { version: number }).version).toBe(1);
  });

  it("flag on: an allowlisted, authorised contact is not suppressed by coexistence", async () => {
    const res = await post([message(ALLOWED, "start")], env(coexOn));
    expect(res.status).toBe(200);
    expect(eventStatuses()).not.toContain("SUPPRESSED_COEX");
  });

  it("flag on: a customer's image during a takeover is kept for receipt intake but gets no bot reply", async () => {
    const runtime = env(coexOn);
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at) VALUES('c-media',?,'PAYMENT_PENDING','{}',datetime('now'),datetime('now'))").run(ALLOWED);
    await post([echo(ALLOWED, "wamid.R5")], runtime);
    const image = { field: "messages", value: { metadata: { phone_number_id: PHONE_ID }, messages: [{ from: ALLOWED, id: "synthetic-img-1", timestamp: String(Math.floor(Date.now() / 1000)), type: "image", image: { id: "synthetic-media-1", mime_type: "image/jpeg" } }] } };
    const res = await post([image], runtime);
    expect(res.status).toBe(200);
    expect(sends).toEqual([]);
    expect(eventStatuses()).not.toContain("SUPPRESSED_COEX");
  });

  it("flag on: the same inbound message delivered twice is recorded once", async () => {
    const runtime = env(coexOn);
    const once = message(OTHER, "start");
    await post([once], runtime);
    await post([once], runtime);
    expect(tableCount("whatsapp_events WHERE event_type<>'STATUS'")).toBe(1);
  });

  it("a payload for another phone number id is refused with or without the flag", async () => {
    for (const runtime of [env(), env(coexOn)]) {
      const payload = [{ field: "smb_message_echoes", value: { metadata: { phone_number_id: "900000000000002" }, message_echoes: [] } }];
      expect((await post(payload, runtime)).status).toBe(403);
    }
  });
});
