import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWhatsAppProvider } from "../packages/core/src/provider";
import { applyAndStore, chatOwnedByHuman, coexEnabled, withCoexistenceOwnershipGuard, filterInboundForCoexistence, ingestCoexistenceChanges, loadControl, setControl, type CoexEnv } from "../apps/api/src/coexistence-control";
import { d1Changes } from "./helpers/d1-changes";

// SYNTHETIC: in-memory SQLite stands in for D1; payload shapes derive from Meta documentation, not a live number.
const PHONE_ID = "900000000000001";
const BUSINESS = "920000000001";
const ALLOWED = "920000000099";
const OTHER = "920000000555";
const T0 = "2026-12-24T10:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();
const unix = (minutes: number) => Math.floor(Date.parse(at(minutes)) / 1000);

let sqlite: DatabaseSync;
let db: D1Database;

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

const env = (extra: Partial<CoexEnv> = {}): CoexEnv => ({ COEX_ENABLED: "true", COEX_TEST_CONTACTS: ALLOWED, COEX_BUSINESS_NUMBER: BUSINESS, COEX_START_KEYWORDS: "start", ...extra });
const echoPayload = (id: string, minutes: number, to: string = ALLOWED, phoneId: string = PHONE_ID) => ({
  entry: [{ changes: [{ field: "smb_message_echoes", value: { metadata: { phone_number_id: phoneId }, message_echoes: [{ from: BUSINESS, to, id, timestamp: String(unix(minutes)), type: "text", text: { body: "synthetic staff text" } }] } }] }]
});
const inbound = (id: string, from = ALLOWED, extra: Record<string, unknown> = {}) => ({ id, from, kind: "text", payload: { text: { body: "start" } }, ...extra });
const ingest = (payload: unknown, nowMin = 0, e: CoexEnv = env()) => ingestCoexistenceChanges(e, db, payload, PHONE_ID, at(nowMin));

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0077_coex_conversation_control.sql", "utf8"));
  sqlite.exec("CREATE TABLE whatsapp_conversations (id TEXT PRIMARY KEY, wa_id TEXT UNIQUE NOT NULL, state TEXT NOT NULL DEFAULT 'OFFER')");
  db = { prepare: statement } as unknown as D1Database;
});
afterEach(() => sqlite.close());

describe("coexistence control persistence (synthetic)", () => {
  it("flag defaults off", () => {
    expect(coexEnabled({})).toBe(false);
    expect(coexEnabled({ COEX_ENABLED: "false" })).toBe(false);
    expect(coexEnabled({ COEX_ENABLED: "TRUE" })).toBe(false);
    expect(coexEnabled({ COEX_ENABLED: "true" })).toBe(true);
  });

  it("migration is additive: creates only coex_ tables, no ALTER/DROP/DELETE", () => {
    const sql = readFileSync("migrations/0077_coex_conversation_control.sql", "utf8").replace(/--.*$/gm, "");
    expect(sql).not.toMatch(/\b(ALTER|DROP|DELETE|UPDATE|INSERT)\b/i);
    const tables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) expect(table).toMatch(/^coex_/);
  });

  it("applies a staff echo for an allowlisted contact and marks the chat human-owned", async () => {
    const summary = await ingest(echoPayload("wamid.E1", 0));
    expect(summary.applied).toBe(1);
    const rec = await loadControl(db, ALLOWED);
    expect(rec.state).toBe("HUMAN_ACTIVE");
    expect(rec.humanUntil).toBe(at(30));
  });

  it("is exactly-once: a redelivered echo is a duplicate and changes nothing", async () => {
    await ingest(echoPayload("wamid.E1", 0));
    const before = await loadControl(db, ALLOWED);
    const again = await ingest(echoPayload("wamid.E1", 0), 1);
    expect(again.duplicate).toBe(1);
    expect(again.applied).toBe(0);
    expect(await loadControl(db, ALLOWED)).toEqual(before);
  });

  it("re-applies an echo left CLAIMED by an interrupted run", async () => {
    sqlite.prepare("INSERT INTO coex_echo_events(echo_id,outcome,echo_at,created_at) VALUES(?,?,?,?)").run("wamid.E9", "CLAIMED", at(0), at(0));
    const summary = await ingest(echoPayload("wamid.E9", 0));
    expect(summary.applied).toBe(1);
    expect((sqlite.prepare("SELECT outcome FROM coex_echo_events WHERE echo_id=?").get("wamid.E9") as { outcome: string }).outcome).toBe("APPLIED");
  });

  it("ignores echoes for contacts outside the allowlist and records a named outcome", async () => {
    const summary = await ingest(echoPayload("wamid.E2", 0, OTHER));
    expect(summary.notAllowlisted).toBe(1);
    expect(await loadControl(db, OTHER)).toMatchObject({ state: "BOT_ACTIVE", version: 0 });
    expect((sqlite.prepare("SELECT outcome FROM coex_echo_events WHERE echo_id=?").get("wamid.E2") as { outcome: string }).outcome).toBe("ECHO_CONTACT_NOT_ALLOWLISTED");
  });

  it("does not map a non-numeric (BSUID-style) recipient reference", async () => {
    const summary = await ingest(echoPayload("wamid.E3", 0, "US.13491208655302741918"));
    expect(summary.unmapped).toBe(1);
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM coex_conversation_control").get() as { n: number }).n).toBe(0);
  });

  it("rejects an echo from a different phone number id and writes no control row", async () => {
    const summary = await ingest(echoPayload("wamid.E4", 0, ALLOWED, "900000000000002"));
    expect(summary.rejected).toBe(1);
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM coex_conversation_control").get() as { n: number }).n).toBe(0);
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM coex_echo_events").get() as { n: number }).n).toBe(0);
  });

  it("never applies an echo older than the last resume", async () => {
    await ingest(echoPayload("wamid.E5", 0));
    await setControl(db, ALLOWED, "RETURN_TO_BOT", at(10));
    const late = await ingest(echoPayload("wamid.E6", 5), 11);
    expect(late.stale).toBe(1);
    expect((await loadControl(db, ALLOWED)).state).toBe("BOT_RESUMED");
  });

  it("concurrent echoes for one chat both land with a consistent version", async () => {
    await Promise.all([ingest(echoPayload("wamid.C1", 0)), ingest(echoPayload("wamid.C2", 1))]);
    const rec = await loadControl(db, ALLOWED);
    expect(rec.state).toBe("HUMAN_ACTIVE");
    expect(rec.version).toBeGreaterThanOrEqual(1);
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM coex_echo_events WHERE outcome<>'CLAIMED'").get() as { n: number }).n).toBe(2);
  });

  it("optimistic write fails closed after repeated version conflicts", async () => {
    const original = db.prepare.bind(db);
    db = { prepare: (sql: string) => {
      const stmt = original(sql) as unknown as { run: () => Promise<unknown> };
      if (sql.includes("ON CONFLICT(wa_id)")) stmt.run = async () => ({ meta: { changes: 0 }, success: true });
      return stmt;
    } } as unknown as D1Database;
    await expect(applyAndStore(db, ALLOWED, { kind: "STAFF_ECHO", id: "x", at: at(0) }, at(0))).rejects.toThrow("COEX_CONTROL_VERSION_CONFLICT");
  });

  it("stores counters only, never message content", async () => {
    await ingest(echoPayload("wamid.E7", 0));
    const dump = JSON.stringify([
      sqlite.prepare("SELECT * FROM coex_echo_events").all(),
      sqlite.prepare("SELECT * FROM coex_conversation_control").all(),
      sqlite.prepare("SELECT * FROM coex_field_counters").all()
    ]);
    expect(dump).not.toContain("synthetic staff text");
  });

  it("counts history and unknown fields without storing their content", async () => {
    const payload = { entry: [{ changes: [
      { field: "history", value: { metadata: { phone_number_id: PHONE_ID }, history: [{ threads: [{ id: ALLOWED, messages: [{ id: "h1", text: { body: "old private text" } }] }] }] } },
      { field: "something_new", value: { metadata: { phone_number_id: PHONE_ID } } }
    ] }] };
    await ingest(payload);
    const rows = sqlite.prepare("SELECT field,outcome FROM coex_field_counters").all() as Array<{ field: string; outcome: string }>;
    expect(rows.map((r) => r.field).sort()).toEqual(["history", "something_new"]);
    expect(JSON.stringify(rows)).not.toContain("old private text");
  });
});

describe("inbound filter (synthetic)", () => {
  it("refuses everyone when no allowlist is configured", async () => {
    const r = await filterInboundForCoexistence(env({ COEX_TEST_CONTACTS: "" }), db, [inbound("m1")], at(0));
    expect(r.kept).toEqual([]);
    expect(r.suppressed).toEqual([{ id: "m1", outcome: "COEX_NO_ALLOWLIST_CONFIGURED" }]);
  });

  it("refuses a contact outside the allowlist with a named reason", async () => {
    const r = await filterInboundForCoexistence(env(), db, [inbound("m2", OTHER)], at(0));
    expect(r.suppressed).toEqual([{ id: "m2", outcome: "COEX_CONTACT_NOT_ALLOWLISTED" }]);
  });

  it("refuses an allowlisted contact whose chat is not authorised for GFS automation", async () => {
    const r = await filterInboundForCoexistence(env({ COEX_START_KEYWORDS: "" }), db, [inbound("m3")], at(0));
    expect(r.suppressed).toEqual([{ id: "m3", outcome: "CONVERSATION_NOT_AUTHORIZED" }]);
  });

  it('starts for any message with "*", but never for an unlisted contact before public leads', async () => {
    const any = env({ COEX_START_KEYWORDS: "*" });
    expect((await filterInboundForCoexistence(any, db, [inbound("m6", ALLOWED, { payload: { text: { body: "salam" } } })], at(0))).kept.map((e) => e.id)).toEqual(["m6"]);
    expect((await filterInboundForCoexistence(any, db, [inbound("m7", OTHER)], at(0))).suppressed.map((e) => e.outcome)).toEqual(["COEX_CONTACT_NOT_ALLOWLISTED"]);
    expect((await filterInboundForCoexistence(env({ COEX_START_KEYWORDS: "*", COEX_PUBLIC_LEADS: "true" }), db, [inbound("m8", OTHER)], at(0))).kept.map((e) => e.id)).toEqual(["m8"]);
  });

  it("answers an approved start keyword and an existing GFS conversation", async () => {
    expect((await filterInboundForCoexistence(env(), db, [inbound("m4")], at(0))).kept.map((e) => e.id)).toEqual(["m4"]);
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id) VALUES(?,?)").run("c1", ALLOWED);
    const r = await filterInboundForCoexistence(env({ COEX_START_KEYWORDS: "" }), db, [inbound("m5", ALLOWED, { payload: { text: { body: "hello" } } })], at(0));
    expect(r.kept.map((e) => e.id)).toEqual(["m5"]);
  });

  it("answers an ad referral only for an allowlisted ad source", async () => {
    const e = env({ COEX_START_KEYWORDS: "", COEX_ALLOWED_AD_SOURCE_IDS: "ad-1" });
    const hit = await filterInboundForCoexistence(e, db, [inbound("m6", ALLOWED, { payload: {}, referral: { sourceId: "ad-1" } })], at(0));
    const miss = await filterInboundForCoexistence(e, db, [inbound("m7", ALLOWED, { payload: {}, referral: { sourceId: "ad-2" } })], at(0));
    expect(hit.kept.length).toBe(1);
    expect(miss.suppressed[0]?.outcome).toBe("CONVERSATION_NOT_AUTHORIZED");
  });

  it("stays silent while a human owns the chat, but keeps a customer's media for receipt intake", async () => {
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id) VALUES(?,?)").run("c2", ALLOWED);
    await ingest(echoPayload("wamid.H1", 0));
    const r = await filterInboundForCoexistence(env(), db, [inbound("t1"), { id: "img1", from: ALLOWED, kind: "media", payload: {} }], at(5));
    expect(r.suppressed).toEqual([{ id: "t1", outcome: "HUMAN_OWNED_NO_BOT_REPLY" }]);
    expect(r.kept.map((e) => e.id)).toEqual(["img1"]);
  });

  it("pauses (does not auto-resume) after the human window and stays silent until return-to-bot", async () => {
    await ingest(echoPayload("wamid.H2", 0));
    const late = await filterInboundForCoexistence(env(), db, [inbound("t2")], at(45));
    expect(late.suppressed[0]?.outcome).toBe("HUMAN_OWNED_NO_BOT_REPLY");
    expect((await loadControl(db, ALLOWED)).state).toBe("BOT_PAUSED");
    await setControl(db, ALLOWED, "RETURN_TO_BOT", at(46));
    const after = await filterInboundForCoexistence(env(), db, [inbound("t3")], at(47));
    expect(after.kept.map((e) => e.id)).toEqual(["t3"]);
    expect((await loadControl(db, ALLOWED)).state).toBe("BOT_ACTIVE");
  });

  it("auto-resumes after the window only when COEX_AUTO_RESUME is true", async () => {
    await ingest(echoPayload("wamid.H3", 0), 0, env({ COEX_AUTO_RESUME: "true" }));
    const r = await filterInboundForCoexistence(env({ COEX_AUTO_RESUME: "true" }), db, [inbound("t4")], at(45));
    expect(r.kept.map((e) => e.id)).toEqual(["t4"]);
  });

  it("a closed conversation is never answered", async () => {
    await setControl(db, ALLOWED, "CLOSE", at(0));
    const r = await filterInboundForCoexistence(env(), db, [inbound("t5")], at(1));
    expect(r.suppressed).toEqual([{ id: "t5", outcome: "CONVERSATION_CLOSED" }]);
  });
});

describe("GFS-WA-COEX-006 ownership guard on every provider send (synthetic)", () => {
  const png = { body: new Uint8Array([137, 80, 78, 71]).buffer, mimeType: "image/png" as const };
  const provider = (e: CoexEnv) => createWhatsAppProvider("meta", { enabled: true, graphVersion: "v26.0", accessToken: "synthetic-token", phoneNumberId: PHONE_ID, outboundGuard: withCoexistenceOwnershipGuard(e, db, undefined) });
  const calls: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(String(url)); return String(url).endsWith("/media") ? Response.json({ id: "synthetic-media" }) : Response.json({ messages: [{ id: "synthetic-out" }] }); }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("returns the base guard unchanged when coexistence is off", () => {
    const base = { assertRecipient: () => undefined, send: async <T>(_to: string, _p: unknown, run: () => Promise<T>) => run() };
    expect(withCoexistenceOwnershipGuard({}, db, base)).toBe(base);
    expect(withCoexistenceOwnershipGuard({ COEX_ENABLED: "false" }, db, undefined)).toBeUndefined();
  });

  it.each(["HUMAN_ACTIVE", "BOT_PAUSED", "CONVERSATION_CLOSED"])("blocks text, buttons, list, image, template, QR and payment sends while %s, before any network call", async (state) => {
    sqlite.prepare("INSERT INTO coex_conversation_control(wa_id,state,version,human_until,updated_at) VALUES(?,?,1,?,?)").run(ALLOWED, state, new Date(Date.now() + 30 * 60_000).toISOString(), T0);
    const p = provider(env());
    const attempts = [
      () => p.sendText(ALLOWED, "x"), () => p.sendInteractive(ALLOWED, "x", [{ id: "A", title: "A" }]), () => p.sendList(ALLOWED, "x", "Pick", [{ id: "a", title: "a" }]),
      () => p.sendImage(ALLOWED, "x", png), () => p.sendTemplate(ALLOWED, "synthetic_template", []), () => p.sendPaymentQr(ALLOWED, png), () => p.sendPaymentInstructions(ALLOWED, "x"), () => p.sendConfirmation(ALLOWED, "x")
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow("COEX_HUMAN_OWNED_NO_AUTOMATED_SEND");
    expect(calls).toEqual([]);
  });

  it("lets a bot-owned chat through, and a returned-to-bot chat after resume", async () => {
    const p = provider(env());
    await expect(p.sendText(ALLOWED, "x")).resolves.toEqual({ providerMessageId: "synthetic-out" });
    await ingest(echoPayload("wamid.G1", 0));
    await expect(p.sendText(ALLOWED, "x")).rejects.toThrow("COEX_HUMAN_OWNED_NO_AUTOMATED_SEND");
    await setControl(db, ALLOWED, "RETURN_TO_BOT", new Date().toISOString());
    await expect(p.sendText(ALLOWED, "x")).resolves.toEqual({ providerMessageId: "synthetic-out" });
  });

  it("an expired human window still blocks unless auto-resume is on", async () => {
    sqlite.prepare("INSERT INTO coex_conversation_control(wa_id,state,version,human_until,updated_at) VALUES(?,?,1,?,?)").run(ALLOWED, "HUMAN_ACTIVE", "2000-01-01T00:00:00.000Z", T0);
    expect(await chatOwnedByHuman(env(), db, ALLOWED, new Date().toISOString())).toBe(true);
    expect(await chatOwnedByHuman(env({ COEX_AUTO_RESUME: "true" }), db, ALLOWED, new Date().toISOString())).toBe(false);
  });

  it("chats of other contacts are unaffected", async () => {
    sqlite.prepare("INSERT INTO coex_conversation_control(wa_id,state,version,updated_at) VALUES(?,?,1,?)").run(ALLOWED, "BOT_PAUSED", T0);
    await expect(provider(env()).sendText(OTHER, "x")).resolves.toEqual({ providerMessageId: "synthetic-out" });
  });
});
