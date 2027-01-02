import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { oggOpusInfo } from "@gfs/core";
import admin from "../apps/admin/src/index";
import { lockedMessages } from "../apps/admin/src/response-bank";
import { OGG_MUXER_SCRIPT, responseBankPageHtml } from "../apps/admin/src/response-bank-page";
import { AI_DAILY_CAP, maintainResponseBank, neuronCap, questionStage, reserveTranscription, responseBankAdmits } from "../apps/api/src/response-bank";
import { VOICE_AUDIO, voiceAudio } from "../apps/api/src/voice-pilot";
import { d1Changes } from "./helpers/d1-changes.js";

// Synthetic data only. SQLite runs the real migrations, so the database's own refusals are tested too.
const owner = "owner@example.test", staff = "staff@example.test", token = "a".repeat(64);
let sqlite: DatabaseSync, db: D1Database, files: Map<string, Uint8Array>;
const all = (sql: string, ...args: SQLInputValue[]) => sqlite.prepare(sql).all(...args) as Array<Record<string, unknown>>;

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  const statement = (sql: string) => {
    let values: SQLInputValue[] = [];
    const item = {
      bind: (...next: SQLInputValue[]) => { values = next; return item; },
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) } })
    };
    return item;
  };
  db = { prepare: statement, batch: async (items: Array<{ run(): Promise<unknown> }>) => { sqlite.exec("BEGIN"); try { const out = []; for (const item of items) out.push(await item.run()); sqlite.exec("COMMIT"); return out; } catch (error) { sqlite.exec("ROLLBACK"); throw error; } } } as unknown as D1Database;
  files = new Map();
});
afterEach(() => { sqlite.close(); vi.unstubAllGlobals(); });

const bucket = { put: async (key: string, body: ArrayBuffer) => { files.set(key, new Uint8Array(body)); }, get: async (key: string) => { const body = files.get(key); return body ? { arrayBuffer: async () => new Uint8Array(body).buffer } : null; } };
const call = async (path: string, body?: unknown, { as = owner, csrf = true, env = {} as Record<string, unknown> } = {}) => {
  const form = body instanceof FormData;
  const response = await admin.request(`https://admin.example.test/api/responses${path}`, { method: body === undefined ? "GET" : "POST", ...(body === undefined ? {} : { body: form ? body as never : JSON.stringify(body) }),
    headers: { "cf-access-authenticated-user-email": as, origin: "https://admin.example.test", cookie: `__Host-gfs_admin_csrf=${token}`, ...(csrf ? { "x-csrf-token": token } : {}), ...(form ? {} : { "content-type": "application/json" }) } }, { DB: db, RECEIPTS: bucket, ADMIN_EMAIL: owner, DEPLOYMENT_STATE: "LOCAL", ...env } as never);
  return { status: response.status, data: await response.clone().json().catch(() => null) as never as Record<string, never> & { error?: string; id?: string; sha256?: string } };
};
const rules = { keywords: ["delivery charges"], synonyms: [], exclusions: [], languages: ["ur", "en"], stages: ["BEFORE_ORDER"], offers: ["STANDARD"], action: "NONE", priority: 50 };
const create = () => call("/intents", { id: "delivery.test", name: "Delivery test", category: "Delivery" });
const draft = async (text: string) => (await call("/intents/delivery.test/parts/EN_TEXT", { text })).data as { id: string; sha256: string };
const act = (action: string, ...versions: unknown[]) => call(`/versions/${action}`, { versions });
const states = () => all("SELECT version,state FROM response_versions WHERE intent_id='delivery.test' AND part='EN_TEXT' ORDER BY version").map((row) => `${row.version}:${row.state}`);

describe("GFS-COEX-045 Super Admin control", () => {
  it("lets only the Super Admin change the bank, and needs the page's own request", async () => {
    // With a separate Super Admin named, the ordinary Admin account is staff.
    const split = { SUPER_ADMIN_EMAIL: "chief@example.test" };
    for (const [path, body] of [["/intents", { id: "a.b", name: "x", category: "y" }], ["/intents/reminder.v01/enabled", { enabled: false }], ["/switch", { stopped: true }], ["/versions/disable", { versions: [] }], ["/try", { text: "x" }], ["/intents/reminder.v01/recordings/UR_VOICE", new FormData()]] as const) {
      expect((await call(path, body, { env: split })).data.error, path).toBe("SUPER_ADMIN_REQUIRED");
      expect((await call(path, body, { csrf: false })).data.error, path).toBe("CSRF_VALIDATION_FAILED");
      expect((await call(path, body, { as: staff })).status, path).toBe(403);
    }
    expect((await call("", undefined, { env: split })).data).toMatchObject({ superAdmin: false });
    expect((await call("/intents", { id: "a.b", name: "x", category: "y" }, { env: split, as: "chief@example.test" })).status).toBe(200);
    expect(all("SELECT id FROM response_intents WHERE kind='ANSWER'")).toEqual([{ id: "a.b" }]);
    // Staff may close a review.
    sqlite.exec("INSERT INTO response_turns(id,inbound_hash,wa_id,input_kind,stage,status,review_state,created_at,updated_at) VALUES('t1','h1','920000000001','TEXT','BEFORE_ORDER','REVIEW','OPEN','2027-01-01','2027-01-01')");
    expect((await call("/turns/t1/resolve", {}, { env: split })).status).toBe(200);
    expect(all("SELECT review_state,resolved_by FROM response_turns")).toEqual([{ review_state: "RESOLVED", resolved_by: owner }]);
  });

  it("moves a version only from draft to approved to active, and restores an older one", async () => {
    await create();
    const one = await draft("Delivery is Rs.{deliveryPunjab} in Punjab.");
    expect((await act("activate", one)).data.error).toBe("NOT_ALLOWED_FROM_DRAFT");
    expect((await act("approve", { id: one.id, sha256: "0".repeat(64) })).data.error).toBe("CONTENT_CHANGED_REVIEW_AGAIN");
    expect((await act("approve", one)).status).toBe(200);
    expect((await act("activate", one)).status).toBe(200);
    const two = await draft("Delivery costs Rs.{deliveryPunjab} in Punjab.");
    expect(states()).toEqual(["1:ACTIVE", "2:DRAFT"]);
    expect((await act("release", two)).status).toBe(200);
    expect(states()).toEqual(["1:DISABLED", "2:ACTIVE"]);
    expect((await act("activate", one)).status).toBe(200);
    expect(states()).toEqual(["1:ACTIVE", "2:DISABLED"]);
    expect((await act("disable", one)).status).toBe(200);
    expect(states()).toEqual(["1:DISABLED", "2:DISABLED"]);
    expect(all("SELECT action FROM audit_log WHERE entity_type='RESPONSE_BANK' ORDER BY rowid").map((row) => String(row.action).slice(9))).toEqual(["INTENT_CREATED", "DRAFT_SAVED", "APPROVED", "ACTIVATED", "DRAFT_SAVED", "APPROVED", "ACTIVATED", "RESTORED", "DISABLED"]);
    expect(all("SELECT DISTINCT approved_by FROM response_versions WHERE intent_id='delivery.test'")).toEqual([{ approved_by: owner }]);
  });

  it("is refused by the database itself when the screen is bypassed", async () => {
    await create();
    const one = await draft("Text one.");
    const set = (sql: string) => () => sqlite.exec(sql);
    expect(set(`UPDATE response_versions SET state='ACTIVE' WHERE id='${one.id}'`)).toThrow("RESPONSE_STATE_NOT_ALLOWED");
    expect(set(`UPDATE response_versions SET state='APPROVED' WHERE id='${one.id}'`)).toThrow("RESPONSE_STATE_NOT_ALLOWED");
    expect(set(`UPDATE response_versions SET content_json='{}' WHERE id='${one.id}'`)).toThrow("RESPONSE_VERSION_IMMUTABLE");
    expect(set(`UPDATE response_versions SET approved_at='x',approved_by='y' WHERE id='${one.id}'`)).toThrow("RESPONSE_APPROVAL_IMMUTABLE");
    expect(set(`DELETE FROM response_versions WHERE id='${one.id}'`)).toThrow("RESPONSE_HISTORY_KEPT");
    expect(set("INSERT INTO response_versions SELECT 'z',intent_id,part,9,content_json,content_sha256,'ACTIVE',created_at,created_by,'x','y',state_at,state_by FROM response_versions LIMIT 1")).toThrow(/RESPONSE_MUST_START_AS_DRAFT|UNIQUE/);
  });

  it("refuses unusable text and rules", async () => {
    await create();
    for (const [part, body, error] of [["EN_TEXT", { text: "" }, "TEXT_REQUIRED"], ["EN_TEXT", { text: "{secret}" }, "UNKNOWN_PLACEHOLDER: secret"], ["EN_TEXT", { text: "see https://x.test" }, "LINKS_NOT_ALLOWED"], ["UR_TEXT", { text: "hello" }, "WRONG_LANGUAGE"], ["UR_TEXT", { text: "۲۵۰ روپے" }, "USE_STANDARD_DIGITS"],
      ["RULES", { ...rules, keywords: ["yes"] }, "KEYWORD_TOO_AMBIGUOUS: yes"], ["RULES", { ...rules, action: "PAY" }, "ACTION_INVALID"], ["UR_VOICE", {}, "RECORDING_REQUIRED"]] as const) expect((await call(`/intents/delivery.test/parts/${part}`, body)).data.error).toBe(error);
    expect((await call("/intents/reminder.v01/parts/RULES", rules)).data.error).toBe("PART_INVALID");
    expect((await call("/intents", { id: "reminder.v09", name: "x", category: "y" })).data.error).toBe("INTENT_INVALID");
  });

  const upload = (bytes: Uint8Array, script = "Delivery is two hundred and fifty rupees.", prices?: string) => { const form = new FormData(); form.append("audio", new Blob([bytes as never], { type: "audio/ogg" }), "a.ogg"); form.append("script", script); if (prices) form.append("prices", prices); return form; };
  it("accepts only a playable mono voice note and keeps it privately by its hash", async () => {
    await create();
    const good = new Uint8Array(readFileSync("design/responses/audio/delivery.charges.en.ogg"));
    const saved = await call("/intents/delivery.test/recordings/EN_VOICE", upload(good, undefined, '{"deliveryPunjab":250}'));
    expect(saved.status).toBe(200);
    const hash = createHash("sha256").update(good).digest("hex");
    expect([...files.keys()]).toEqual([`responses/${hash}.ogg`]);
    expect(JSON.parse(String(all("SELECT content_json FROM response_versions WHERE part='EN_VOICE'")[0]!.content_json))).toMatchObject({ sha256: hash, prices: { deliveryPunjab: 250 } });
    for (const [body, error] of [[upload(new Uint8Array([1, 2, 3])), "RECORDING_MUST_BE_MONO_OGG_OPUS"], [upload(good.slice(0, 900)), "RECORDING_MUST_BE_MONO_OGG_OPUS"], [upload(good, ""), "SCRIPT_TEXT_REQUIRED"], [upload(good, "{codFee}"), "SCRIPT_PLACEHOLDER_NOT_ALLOWED"], [upload(good, "ok text", '{"x":1}'), "PRICES_INVALID"], [upload(new Uint8Array(600_000)), "RECORDING_TOO_LARGE"]] as const)
      expect((await call("/intents/delivery.test/recordings/EN_VOICE", body)).data.error).toBe(error);
    // A recording changed in storage can be neither played nor released.
    files.set(`responses/${hash}.ogg`, new Uint8Array([0]));
    expect((await call(`/versions/${saved.data.id}/audio`)).status).toBe(404);
    expect((await act("release", { id: saved.data.id, sha256: saved.data.sha256 })).data.error).toBe("RECORDING_UNAVAILABLE");
  });

  it("holds the pilot recordings exactly as released, and lists the existing messages as protected", async () => {
    const data = (await call("")).data as unknown as { intents: Array<{ id: string; kind: string; versions: Array<{ state: string; content: { key: string; sha256: string; durationMs: number } }> }> };
    const reminders = data.intents.filter((item) => item.kind === "REMINDER");
    expect(reminders.map((item) => ({ key: item.versions[0]!.content.key, sha256: item.versions[0]!.content.sha256 }))).toEqual(VOICE_AUDIO.map(({ key, sha256 }) => ({ key, sha256 })));
    for (const item of reminders) { const body = readFileSync(`design/${item.versions[0]!.content.key.replace(/-[0-9a-f]{12}/, "")}`); expect(oggOpusInfo(new Uint8Array(body).buffer)?.durationMs).toBe(item.versions[0]!.content.durationMs); }
    for (const row of all("SELECT content_json,content_sha256 FROM response_versions")) expect(createHash("sha256").update(String(row.content_json)).digest("hex")).toBe(row.content_sha256);
    expect(lockedMessages().find((item) => item.id === "WELCOME_LOCK")?.ur).toContain("Welcome to Get Free Seeds!");
    expect((await call("/protected")).status).toBe(200);
  });

  it("plays the active reminder from the bank, the released file before migration 0085, and nothing when it is disabled", async () => {
    for (const { key } of VOICE_AUDIO) files.set(key, new Uint8Array(readFileSync(`design/${key.replace(/-[0-9a-f]{12}/, "")}`)));
    const size = async () => (await voiceAudio(db, bucket as never, 1))?.body.byteLength;
    const released = files.get(VOICE_AUDIO[0].key)!.byteLength;
    expect(await size()).toBe(released);
    await call("/intents/reminder.v01/enabled", { enabled: false });
    expect(await size()).toBeUndefined();
    sqlite.exec("DROP TABLE response_turns; DROP TRIGGER response_versions_delete_guard; DROP TABLE response_versions; DROP TABLE response_intents");
    expect(await size()).toBe(released);
  });

  it("shows activity, free AI balance and what a message would match without sending", async () => {
    await create();
    const saved = (await call("/intents/delivery.test/parts/RULES", rules)).data;
    expect((await call("/try", { text: "delivery charges?", stage: "BEFORE_ORDER", offer: "STANDARD" })).data).toMatchObject({ matched: false });
    expect((await call("/try", { text: "delivery charges?", stage: "BEFORE_ORDER", offer: "STANDARD", drafts: true })).data).toMatchObject({ matched: true, intentId: "delivery.test" });
    expect(saved.id).toBeTruthy();
    await reserveTranscription(db, "h", 8000, AI_DAILY_CAP, new Date());
    expect((await call("/activity")).data).toMatchObject({ ai: { used: 47, notes: 1, cap: 5000, freeDaily: 10000 }, turns: [] });
    expect(all("SELECT COUNT(*) AS n FROM response_turns")).toEqual([{ n: 0 }]);
  });

  it("serves the page without a syntax error and builds a valid voice note in the browser code", () => {
    const html = responseBankPageHtml(token);
    const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
    expect(() => new Function(script)).not.toThrow();
    const mux = new Function(`${OGG_MUXER_SCRIPT};return oggFromOpus`)() as (packets: Array<{ data: Uint8Array; samples: number }>, preSkip: number) => Uint8Array;
    const out = mux(Array.from({ length: 120 }, (_, index) => ({ data: new Uint8Array(index === 3 ? 255 : 80).fill(index), samples: 960 })), 312);
    expect(oggOpusInfo(new Uint8Array(out).buffer)).toEqual({ channels: 1, durationMs: Math.round((120 * 960 - 312) / 48) });
  });
});

describe("GFS-COEX-045 limits and switches", () => {
  const coex = async () => "COEX";
  it("is off unless switched on, for testers or the second number only, and stops at once", async () => {
    for (const mode of [undefined, "", "false", "TRUE", "PUBLIC"]) expect(await responseBankAdmits({ RESPONSE_BANK_ENABLED: mode }, db, "920000000001", coex)).toBe(false);
    const testers = { RESPONSE_BANK_ENABLED: "TESTER_ONLY", RESPONSE_BANK_TESTERS: "920000000001" };
    expect(await responseBankAdmits(testers, db, "920000000001", async () => "PRIMARY")).toBe(true);
    expect(await responseBankAdmits(testers, db, "920000000002", coex)).toBe(false);
    expect(await responseBankAdmits({ RESPONSE_BANK_ENABLED: "true" }, db, "920000000002", coex)).toBe(true);
    expect(await responseBankAdmits({ RESPONSE_BANK_ENABLED: "true" }, db, "920000000002", async () => "PRIMARY")).toBe(false);
    await call("/switch", { stopped: true });
    expect(await responseBankAdmits(testers, db, "920000000001", coex)).toBe(false);
    await call("/switch", { stopped: false });
    expect(await responseBankAdmits(testers, db, "920000000001", coex)).toBe(true);
  });

  it("reserves the free AI quota before use, once per message, and never past the cap", async () => {
    const now = new Date("2027-01-02T10:00:00Z");
    const results = await Promise.all(Array.from({ length: 5 }, (_, index) => reserveTranscription(db, `h${index}`, 30_000, 150, now)));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await reserveTranscription(db, "h0", 30_000, 5000, now)).toBe(false);
    expect(await reserveTranscription(db, "next-day", 61_000, 150, new Date("2027-01-03T00:00:00Z"))).toBe(true);
    expect(all("SELECT day,SUM(neurons) AS n FROM ai_usage_reservations GROUP BY day")).toEqual([{ day: "2027-01-02", n: 141 }, { day: "2027-01-03", n: 94 }]);
    expect([neuronCap({}), neuronCap({ AI_DAILY_NEURON_CAP: "100" }), neuronCap({ AI_DAILY_NEURON_CAP: "99999" }), neuronCap({ AI_DAILY_NEURON_CAP: "x" })]).toEqual([5000, 100, 5000, 0]);
  });

  it("leaves order input to the order flow", () => {
    for (const [state, text] of [["FULL_NAME", "how much"], ["ADDRESS", "delivery charges"], ["CITY", "Lahore"], ["PAYMENT_REVIEW", "price"], ["PAYMENT_METHOD", "JazzCash"], ["PAYMENT_PENDING", "T12345678901"], ["PROVINCE", "Punjab"], ["PROVINCE", "پنجاب"], ["PAYMENT_METHOD", "COD"], ["PAYMENT_METHOD", "ایڈوانس ادائیگی"], ["LANGUAGE", "START"], ["LANGUAGE", "Urdu"], ["REVIEW", "confirm order"], ["REVIEW", "CANCEL"], ["NEW", "price"], ["EXPIRED", "price"]] as const) expect(questionStage(state, text), `${state}: ${text}`).toBeUndefined();
    expect(questionStage("LANGUAGE", "cash on delivery")).toMatchObject({ stage: "BEFORE_ORDER" });
    expect(questionStage("FERTILIZER", "khad kya hai")).toMatchObject({ stage: "ORDERING" });
    expect(questionStage("COMPLETE", "where is my order")).toMatchObject({ stage: "AFTER_ORDER" });
  });

  it("never resends an interrupted answer and deletes customers' words after 30 days", async () => {
    const row = (id: string, status: string, at: string) => sqlite.prepare("INSERT INTO response_turns(id,inbound_hash,wa_id,input_kind,stage,input_text,status,created_at,updated_at) VALUES(?,?,'920000000001','TEXT','BEFORE_ORDER','synthetic words',?,?,?)").run(id, id, status, at, at);
    row("cut", "CLAIMED", "2027-02-02T09:50:00.000Z"); row("fresh", "CLAIMED", "2027-02-02T09:59:00.000Z"); row("old", "SENT", "2027-01-01T00:00:00.000Z");
    await maintainResponseBank(db, new Date("2027-02-02T10:00:00.000Z"));
    expect(all("SELECT id,status,review_state,input_text IS NULL AS cleared FROM response_turns ORDER BY id")).toEqual([{ id: "cut", status: "UNKNOWN", review_state: "OPEN", cleared: 0 }, { id: "fresh", status: "CLAIMED", review_state: null, cleared: 0 }, { id: "old", status: "SENT", review_state: null, cleared: 1 }]);
  });
});
