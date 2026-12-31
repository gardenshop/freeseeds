import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../apps/admin/src/index";
import api from "../apps/api/src/index";
import { switchChannel, useOrderChat } from "../apps/api/src/whatsapp-channels";
import { CAPI_APPROVED_DATASET_ID, provisionCoexDataset, sendCapiEvents } from "../packages/core/src/capi-bm";
import { localizeUrduCurrency } from "../packages/core/src/currency";
import { d1Changes } from "./helpers/d1-changes";

// SYNTHETIC: one database and order engine behind two numbers, through the real webhook routes.
const PRIMARY = "900000000000001", COEX = "900000000000002", TESTER = "920000000099", OUTSIDER = "920000000555";
const SECRETS = { "/webhooks/whatsapp": "synthetic-primary-secret", "/webhooks/whatsapp-coex": "synthetic-coex-secret" } as const;
let sqlite: DatabaseSync, db: D1Database, sends: Array<{ url: string; to?: string }>, seq = 0;

function statement(sql: string) {
  let values: SQLInputValue[] = [];
  const prepared = {
    bind: (...args: SQLInputValue[]) => { values = args; return prepared; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values), success: true }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) }, success: true })
  };
  return prepared;
}
const env = () => ({
  DB: db, RECEIPTS: { get: vi.fn(async () => null), put: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) },
  EVENTS: { send: vi.fn(async () => undefined) }, DEPLOYMENT_STATE: "LOCAL", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_CAPI_ENABLED: "false",
  WHATSAPP_CHECKOUT_MODE: "guided", CF_VERSION_METADATA: { id: "synthetic" },
  META_PHONE_NUMBER_ID: PRIMARY, META_ACCESS_TOKEN: "primary-token", META_APP_SECRET: SECRETS["/webhooks/whatsapp"],
  COEX_PHONE_NUMBER_ID: COEX, COEX_ACCESS_TOKEN: "coex-token", COEX_APP_SECRET: SECRETS["/webhooks/whatsapp-coex"], COEX_VERIFY_TOKEN: "synthetic-verify",
  COEX_TEST_CONTACTS: `${TESTER},920000000077`, COEX_START_KEYWORDS: "start", ...codExtra
}) as never;
let codExtra: Record<string, string> = {};

/** The sent message the chat currently accepts taps on, found the way the server checks it. */
function currentPrompt(waId: string) {
  const row = sqlite.prepare("SELECT state_data FROM whatsapp_conversations WHERE wa_id=?").get(waId) as { state_data: string } | undefined;
  const expected = row ? (JSON.parse(row.state_data) as { currentPromptHash?: string }).currentPromptHash : undefined;
  for (let id = sends.length; id > 0; id -= 1) if (createHash("sha256").update(`synthetic-out-${id}`).digest("hex") === expected) return `synthetic-out-${id}`;
  return "synthetic-unknown";
}
async function post(path: keyof typeof SECRETS, from: string, body: string, secret: string = SECRETS[path], button?: "button_reply" | "list_reply") {
  const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: path === "/webhooks/whatsapp" ? PRIMARY : COEX }, messages: [{ from, id: `synthetic-${++seq}`, timestamp: String(Math.floor(Date.now() / 1000)), ...(button ? { type: "interactive", context: { id: currentPrompt(from) }, interactive: { type: button, [button]: { id: body, title: body } } } : { type: "text", text: { body } }), referral: { source_type: "ad", source_id: "synthetic-ad", ctwa_clid: `synthetic-click-${seq}` } }] } }] }] });
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return api.fetch(new Request(`https://api.example.test${path}`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` }, body: payload }), env(), { waitUntil: () => undefined, passThroughOnException: () => undefined } as never);
}
async function receipt(path: keyof typeof SECRETS, to: string) {
  const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: path === "/webhooks/whatsapp" ? PRIMARY : COEX }, statuses: [{ id: "synthetic-out-1", recipient_id: to, status: "delivered", timestamp: String(Math.floor(Date.now() / 1000)) }] } }] }] });
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRETS[path]), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return api.fetch(new Request(`https://api.example.test${path}`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` }, body: payload }), env(), { waitUntil: () => undefined, passThroughOnException: () => undefined } as never);
}
const chat = () => sqlite.prepare("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?").get(TESTER) as { state: string; state_data: string } | undefined;
const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  db = { prepare: statement, batch: async (statements: Array<{ run: () => Promise<unknown> }>) => {
    sqlite.exec("BEGIN");
    try { const out = []; for (const item of statements) out.push(await item.run()); sqlite.exec("COMMIT"); return out; }
    catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  } } as unknown as D1Database;
  sends = [];
  vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: RequestInit) => {
    const sent = init?.body && !(init.body instanceof FormData) ? JSON.parse(String(init.body)) as { to?: string } : {};
    sends.push({ url: String(url), to: sent.to });
    return Response.json({ id: "1", messages: [{ id: `synthetic-out-${sends.length}` }] });
  }));
});
afterEach(() => { sqlite.close(); vi.unstubAllGlobals(); });

const repliesFrom = () => sends.filter((send) => send.url.endsWith("/messages") && send.to).map((send) => send.url.includes(COEX) ? "COEX" : "PRIMARY");

describe("one order system, two numbers (synthetic)", () => {
  it("answers from the number the customer wrote to", async () => {
    expect((await post("/webhooks/whatsapp-coex", TESTER, "start")).status).toBe(200);
    expect(repliesFrom()).toEqual(["COEX"]);
    sends = [];
    expect((await post("/webhooks/whatsapp", TESTER, "start")).status).toBe(200);
    expect(repliesFrom()).toEqual(["PRIMARY"]);
  });

  it("keeps a separate chat per number", async () => {
    await post("/webhooks/whatsapp-coex", TESTER, "start");
    sqlite.prepare("UPDATE whatsapp_conversations SET state='ADDRESS',state_data='{\"language\":\"en\"}' WHERE wa_id=?").run(TESTER);
    const ids = { PRIMARY, COEX };
    await switchChannel(db, TESTER, "PRIMARY", ids);
    expect(chat()).toMatchObject({ state: "NEW", state_data: "{}" });
    await switchChannel(db, TESTER, "COEX", ids);
    expect(chat()).toMatchObject({ state: "ADDRESS", state_data: "{\"language\":\"en\"}" });
    expect(count("whatsapp_conversations")).toBe(1);
  });

  it("stores nothing about people who are not automation leads on the shared number", async () => {
    for (const [from, text] of [[OUTSIDER, "start"], [TESTER, "are we meeting today?"]] as const) {
      expect((await post("/webhooks/whatsapp-coex", from, text)).status).toBe(200);
    }
    expect(count("whatsapp_events")).toBe(0);
    expect(count("whatsapp_conversations")).toBe(0);
    expect(sends).toEqual([]);
  });

  it("verifies each number with its own app secret", async () => {
    expect((await post("/webhooks/whatsapp-coex", TESTER, "start", SECRETS["/webhooks/whatsapp"])).status).toBe(403);
    expect((await post("/webhooks/whatsapp", TESTER, "start", SECRETS["/webhooks/whatsapp-coex"])).status).toBe(403);
  });
});

describe("Admin Orders page", () => {
  it("asks for the booking receipt when the assigned article number is entered, in a script that parses", async () => {
    const response = await admin.fetch(new Request("https://admin.example.test/orders", { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", CSRF_SECRET: "synthetic-csrf-secret-000000000000" } as never);
    const script = [...(await response.text()).matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]!).join("\n");
    expect(() => new Function(script)).not.toThrow();
    expect(script).toContain("prompt('Pakistan Post booking receipt number or reference')");
    expect(script).toContain("value.replace(/[\\s-]/g,'')");
    expect(script).toContain("confirmation:order.orderNumber,bookingEvidence}");
  });
});

describe("Urdu currency with direction marks", () => {
  it("puts the currency after the number", () => {
    expect(localizeUrduCurrency("ڈیلیوری فیس: \u2066PKR\u2069 \u2066250\u2069")).toBe("ڈیلیوری فیس: \u2066250\u2069 روپے");
    expect(localizeUrduCurrency("کل: Rs.625")).not.toContain("Rs.");
  });
});

/** The verified free-window evidence Meta's delivery webhooks provide in production. */
function freeEvidence() {
  const at = (offset: number) => new Date(Date.now() + offset).toISOString();
  sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.freeMessagingEvidence',json(?))").run(JSON.stringify({
    fep: { sourceType: "CTWA_AD", platform: "ANDROID", clickIdHash: "d".repeat(64), referralAt: at(-120_000), firstBusinessResponseAt: at(-60_000), expiryVerified: true, verifiedAt: at(-30_000), verifiedExpiresAt: at(6 * 86_400_000), expiryEvidenceRef: "synthetic" },
    pricing: { verified: true, billable: false, basis: "FEP", type: "free_entry_point", category: "REFERRAL_CONVERSION", messageCategory: "SERVICE", pricingModel: "PMP", form: "FREEFORM", evidenceRef: "synthetic", observedAt: at(-30_000), verifiedAt: at(-30_000), validUntil: at(3_600_000) }
  }));
}
async function codOrder(path: keyof typeof SECRETS, from: string) {
  const steps: Array<[string, ("button_reply" | "list_reply")?]> = [["start"], ["LANG_EN", "button_reply"], ["CONTINUE_ORDER", "button_reply"], ["SEEDS_ONLY", "button_reply"], ["PROVINCE_SYNTHETIC_PROVINCE", "list_reply"],
    ["Synthetic Customer"], [`${from.slice(-2)} Synthetic Street`], ["Synthetic Park"], ["Synthetic City"], [`030012345${from.slice(-2)}`], ["CONFIRM_ORDER", "button_reply"], ["PAY_COD", "button_reply"]];
  for (const [body, button] of steps) { freeEvidence(); await post(path, from, body, SECRETS[path], button); }
}
const adminOrders = async (query: string) => (await (await admin.fetch(new Request(`https://admin.example.test/api/orders?tab=all${query}`, { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never)).json()) as { orders: Array<{ orderNumber: string; source: string }> };

describe("orders from both numbers in one Admin (synthetic)", () => {
  beforeEach(() => {
    sqlite.exec("INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES('synthetic-seeds','FREE_5_PACK_VEGETABLE_SEEDS','Synthetic seeds',0,1,'2026-01-01','2026-01-01'),('synthetic-fertilizer','MICRO_NUTRIENTS_FERTILIZER','Synthetic fertilizer',250,1,'2026-01-01','2026-01-01')");
    sqlite.exec("INSERT INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES('Synthetic Province',250,1,'2026-01-01','2026-01-01')");
    const revision = "synthetic-revision", at = new Date().toISOString();
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_CONFIGURATION_UPDATED','ADMIN','admin@example.test','COD_CONFIGURATION','default','x',?,?)").run(revision, JSON.stringify({ enabled: true, feePkr: 125, collectionPolicyHash: null, remittancePolicyHash: null }), at);
    sqlite.prepare("UPDATE cod_configuration SET enabled=1,fee_pkr=125,revision=?,updated_by='admin@example.test',updated_at=? WHERE id='default'").run(revision, at);
    codExtra = { CTWA_ATTRIBUTION_CAPTURE: "true", COD_V1_ENABLED: "true", COD_ROLLOUT_MODE: "PUBLIC", COD_REFERENCE_HMAC_KEY: "synthetic-key-000000000000000000000000", PROVINCE_BUTTONS_ENABLED: "false", ORDER_INTENT_AUTOMATION_ENABLED: "true", ORDER_INTENT_ROLLOUT_MODE: "PUBLIC", ORDER_INTENT_COD_FALLBACK_ENABLED: "true" };
  });
  afterEach(() => { codExtra = {}; });

  it("lists each order with its source and filters by it", async () => {
    await codOrder("/webhooks/whatsapp-coex", TESTER);
    await codOrder("/webhooks/whatsapp", "920000000077");
    expect(sqlite.prepare("SELECT state FROM orders ORDER BY created_at,id").all()).toEqual([{ state: "COD_PENDING" }, { state: "COD_PENDING" }]);
    const all = await adminOrders("");
    expect(all.orders.map((order) => order.source).sort()).toEqual(["Coexistence", "Original WhatsApp"]);
    expect((await adminOrders("&source=COEX")).orders.map((order) => order.source)).toEqual(["Coexistence"]);
    expect((await adminOrders("&source=PRIMARY")).orders.map((order) => order.source)).toEqual(["Original WhatsApp"]);
    expect(new Set(all.orders.map((order) => order.orderNumber)).size).toBe(2);
  });

  it("sends an order's notices from the number it was placed on, judged by that number's chat", async () => {
    await codOrder("/webhooks/whatsapp", TESTER);
    const order = sqlite.prepare("SELECT id FROM orders").get() as { id: string };
    const primaryChat = chat()!.state_data;
    freeEvidence();
    await post("/webhooks/whatsapp-coex", TESTER, "start");
    expect(chat()?.state).toBe("LANGUAGE");
    await useOrderChat(db, order.id, { PRIMARY, COEX });
    expect(sqlite.prepare("SELECT channel FROM conversation_channels WHERE wa_id=?").get(TESTER)).toEqual({ channel: "PRIMARY" });
    expect(chat()?.state).toBe("COD_PENDING");
    expect(JSON.parse(chat()!.state_data).orderId).toBe(JSON.parse(primaryChat).orderId);
  });

  it("files a delivery receipt under the number it arrived on", async () => {
    await codOrder("/webhooks/whatsapp", TESTER);
    await post("/webhooks/whatsapp-coex", TESTER, "start");
    await receipt("/webhooks/whatsapp", TESTER);
    expect(sqlite.prepare("SELECT channel FROM conversation_channels WHERE wa_id=?").get(TESTER)).toEqual({ channel: "PRIMARY" });
  });

  it("reports each number's COD lead under its own WhatsApp account, once", async () => {
    await codOrder("/webhooks/whatsapp-coex", TESTER);
    await codOrder("/webhooks/whatsapp", "920000000077");
    sqlite.prepare("INSERT OR REPLACE INTO configuration(environment,key,value,updated_at) VALUES('production','capi.delivery','ON',?)").run(new Date(Date.now() - 3_600_000).toISOString());
    const events: Array<{ waba: string; name: string; auth: string }> = [];
    const transport = (async (_url: unknown, init?: RequestInit) => {
      const [event] = (JSON.parse(String(init!.body)) as { data: Array<{ event_name: string; user_data: { whatsapp_business_account_id: string } }> }).data;
      events.push({ waba: event!.user_data.whatsapp_business_account_id, name: event!.event_name, auth: (init!.headers as Record<string, string>).Authorization! });
      return Response.json({ events_received: 1 });
    }) as typeof fetch;
    const settings = { enabled: true, dryRun: false, token: "primary-capi", datasetId: CAPI_APPROVED_DATASET_ID, wabaId: "waba-primary", startAt: "2026-01-01T00:00:00.000Z", maxPerRun: 5 };
    await sendCapiEvents(db, settings, new Date(), transport);
    expect(events).toEqual([{ waba: "waba-primary", name: "LeadSubmitted", auth: "Bearer primary-capi" }]);
    // GFS-META-COEX-CAPI-001: the second number needs its own recorded dataset before anything is sent for it.
    const both = { ...settings, coexWabaId: "waba-coex", coexToken: "coex-capi" };
    await sendCapiEvents(db, both, new Date(), transport);
    expect(events).toHaveLength(1);
    await provisionCoexDataset(db, "waba-coex", ["coex-capi"], new Date(), (async () => Response.json({ id: "999000111" })) as typeof fetch);
    await sendCapiEvents(db, both, new Date(), transport);
    await sendCapiEvents(db, both, new Date(), transport);
    expect(events.slice(1)).toEqual([{ waba: "waba-coex", name: "LeadSubmitted", auth: "Bearer coex-capi" }]);
  });

  it("goes inert when the coexistence setting is emptied, keeping the original number and Admin working", async () => {
    await codOrder("/webhooks/whatsapp-coex", TESTER);
    codExtra = { ...codExtra, COEX_PHONE_NUMBER_ID: "" };
    const before = count("whatsapp_events");
    sends = [];
    expect((await post("/webhooks/whatsapp-coex", TESTER, "start")).status).toBeGreaterThanOrEqual(400);
    expect(sends).toEqual([]);
    expect(count("whatsapp_events")).toBe(before);
    await codOrder("/webhooks/whatsapp", "920000000077");
    expect(repliesFrom().every((from) => from === "PRIMARY")).toBe(true);
    expect((await adminOrders("")).orders.map((order) => order.source).sort()).toEqual(["Coexistence", "Original WhatsApp"]);
  });

  it("lets a customer order again once the COD money is recorded", async () => {
    await codOrder("/webhooks/whatsapp-coex", TESTER);
    expect(chat()?.state).toBe("COD_PENDING");
    // Test setup only: lift the settlement guards in this in-memory database to stand in for a recorded money order.
    for (const { name } of sqlite.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND sql LIKE '%COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED%'").all() as Array<{ name: string }>) sqlite.exec(`DROP TRIGGER ${name}`);
    sqlite.exec("UPDATE orders SET payment_status='PAID'");
    for (const [body, button] of [["START"], ["NEW_ORDER", "button_reply"]] as const) { freeEvidence(); await post("/webhooks/whatsapp-coex", TESTER, body, SECRETS["/webhooks/whatsapp-coex"], button); }
    expect(chat()?.state).toBe("LANGUAGE");
  });
});
