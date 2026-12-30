import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureFreeService, evaluateStoredFreeWhatsAppOutbound, freeServiceSnapshotKey, freeServiceUsage, recordBlockedSend, refreshFreeServiceMeters } from "../packages/core/src";
import { chatLabels, messagingPageHtml, messagingView } from "../apps/admin/src/messaging";

let sqlite: DatabaseSync, db: D1Database;
const NOW = new Date("2026-12-15T10:00:00.000Z");
const A = "923000000001", B = "923000000002";
const ON = { WHATSAPP_FREE_SERVICE_ENABLED: "true", WHATSAPP_FREE_SERVICE_PUBLIC: "true" };
function d1(): D1Database {
  const prepare = (sql: string) => { let values: unknown[] = []; const statement = {
    bind: (...next: unknown[]) => { values = next; return statement; },
    first: async () => sqlite.prepare(sql).get(...values as never[]) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values as never[]) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values as never[]).changes) } })
  }; return statement; };
  return { prepare } as unknown as D1Database;
}
const meter = (sender: "PRIMARY" | "COEX", extra: Record<string, unknown> = {}, at = NOW) => sqlite.prepare("INSERT OR REPLACE INTO configuration(key,value,environment,updated_at) VALUES(?,?,'production',?)")
  .run(freeServiceSnapshotKey(sender), JSON.stringify({ observedAt: at.toISOString(), month: at.toISOString().slice(0, 7), freeVolume: 0, regularVolume: 0, cost: 0, ...extra }), at.toISOString());
const chat = (waId: string, channel?: "COEX", inbound: string | null = new Date(NOW.getTime() - 60_000).toISOString()) => {
  sqlite.prepare("INSERT OR REPLACE INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_at,created_at,updated_at) VALUES(?,?,'NEW','{\"language\":\"en\"}',?,?,?)").run(`c-${waId}`, waId, inbound, NOW.toISOString(), NOW.toISOString());
  if (channel) sqlite.prepare("INSERT OR REPLACE INTO conversation_channels(wa_id,channel,updated_at) VALUES(?,?,?)").run(waId, channel, NOW.toISOString());
};
const decide = (waId: string, now = NOW) => evaluateStoredFreeWhatsAppOutbound(db, waId, "en", now, { allowTesterFreeTier: true });
const reason = async (waId: string, now = NOW) => { const d = await decide(waId, now); return d.eligible ? d.basis : d.reason; };
const reserved = (sender: string) => Number((sqlite.prepare("SELECT COUNT(*) n FROM free_service_reservations WHERE sender=?").get(sender) as { n: number }).n);

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  db = d1(); configureFreeService(ON); chat(A); chat(B, "COEX"); meter("PRIMARY"); meter("COEX");
});
afterEach(() => { configureFreeService({}); sqlite.close(); });

describe("free service allowance", () => {
  it("allows a direct customer on each number and counts them separately", async () => {
    expect(await reason(A)).toBe("SERVICE_ALLOWANCE");
    expect(await reason(B)).toBe("SERVICE_ALLOWANCE");
    expect([reserved("PRIMARY"), reserved("COEX")]).toEqual([1, 1]);
  });
  it("is off unless configured, and the tester audience excludes everyone else", async () => {
    configureFreeService({});
    expect(await reason(A)).toBe("FREE_BILLING_UNKNOWN_OR_MISMATCHED");
    configureFreeService({ WHATSAPP_FREE_SERVICE_ENABLED: "true" });
    expect(await reason(A)).toBe("FREE_BILLING_UNKNOWN_OR_MISMATCHED");
    configureFreeService({ WHATSAPP_FREE_SERVICE_ENABLED: "true", WHATSAPP_FREE_SERVICE_TESTERS: B });
    expect(await reason(A)).toBe("FREE_SERVICE_NOT_IN_AUDIENCE");
    expect(await reason(B)).toBe("SERVICE_ALLOWANCE");
  });
  it("stops at 900 including what Meta already counted, per number", async () => {
    meter("PRIMARY", { freeVolume: 899 });
    expect(await reason(A)).toBe("SERVICE_ALLOWANCE");
    expect(await reason(A)).toBe("FREE_QUOTA_EXHAUSTED");
    expect(await reason(B)).toBe("SERVICE_ALLOWANCE");
    meter("PRIMARY", { freeVolume: 1001 });
    expect(await reason(A)).toBe("FREE_QUOTA_EXHAUSTED");
  });
  it("never exceeds the cap under concurrent sends", async () => {
    configureFreeService({ ...ON, WHATSAPP_FREE_SERVICE_MONTHLY_CAP: "5" });
    const results = await Promise.all(Array.from({ length: 12 }, () => decide(A)));
    expect(results.filter((r) => r.eligible)).toHaveLength(5);
    expect(reserved("PRIMARY")).toBe(5);
  });
  it("never allows a larger cap than 900", async () => {
    configureFreeService({ ...ON, WHATSAPP_FREE_SERVICE_MONTHLY_CAP: "5000" });
    meter("PRIMARY", { freeVolume: 900 });
    expect(await reason(A)).toBe("FREE_QUOTA_EXHAUSTED");
  });
  it("blocks on any paid message, cost, stale, failed or missing meter", async () => {
    meter("PRIMARY", { regularVolume: 1 }); expect(await reason(A)).toBe("FREE_QUOTA_PAID_USAGE_SEEN");
    meter("PRIMARY", { cost: 0.01 }); expect(await reason(A)).toBe("FREE_QUOTA_PAID_USAGE_SEEN");
    meter("PRIMARY", {}, new Date(NOW.getTime() - 2 * 3_600_000)); expect(await reason(A)).toBe("FREE_SERVICE_METER_STALE");
    meter("PRIMARY", { error: { httpStatus: 500 } }); expect(await reason(A)).toBe("FREE_SERVICE_METER_STALE");
    sqlite.exec("DELETE FROM configuration WHERE key LIKE 'whatsapp.free_service.%'"); expect(await reason(A)).toBe("FREE_SERVICE_UNMETERED");
    expect(reserved("PRIMARY")).toBe(0);
  });
  it("blocks outside the 24-hour window", async () => {
    chat(A, undefined, new Date(NOW.getTime() - 25 * 3_600_000).toISOString());
    expect(await reason(A)).toBe("SERVICE_WINDOW_CLOSED_OR_MARGIN");
  });
  it("starts a new count next month but keeps the old one while the account may still be in it", async () => {
    configureFreeService({ ...ON, WHATSAPP_FREE_SERVICE_MONTHLY_CAP: "1" });
    const late = new Date("2026-12-30T12:00:00.000Z"), early = new Date("2027-01-01T02:00:00.000Z"), later = new Date("2027-01-02T02:00:00.000Z");
    const at = (now: Date) => { chat(A, undefined, new Date(now.getTime() - 60_000).toISOString()); meter("PRIMARY", {}, now); return reason(A, now); };
    expect(await at(late)).toBe("SERVICE_ALLOWANCE");
    expect(await at(early)).toBe("FREE_QUOTA_EXHAUSTED");
    expect(await at(later)).toBe("SERVICE_ALLOWANCE");
  });
  it("reads each number's own Meta figures and stores a failure as blocked", async () => {
    sqlite.exec("DELETE FROM configuration WHERE key LIKE 'whatsapp.free_service.%'");
    const env = { ...ON, META_WABA_ID: "1111111111111", META_ACCESS_TOKEN: "t", WHATSAPP_BUSINESS_NUMBER: "920000000010", COEX_PHONE_NUMBER_ID: "p", COEX_WABA_ID: "2222222222222", COEX_ACCESS_TOKEN: "t", COEX_BUSINESS_NUMBER: "920000000020" };
    await refreshFreeServiceMeters(db, env, NOW, (async (url: string) => url.includes("2222222222222") ? new Response("{}", { status: 500 }) : Response.json({ pricing_analytics: { data: [{ data_points: [{ start: Date.UTC(2026, 11, 2) / 1000, volume: 7, cost: 0, pricing_type: "FREE_CUSTOMER_SERVICE" }, { start: Date.UTC(2026, 11, 2) / 1000, volume: 50, cost: 0, pricing_type: "FREE_ENTRY_POINT" }] }] } })) as unknown as typeof fetch);
    expect((await freeServiceUsage(db, "PRIMARY", 900, NOW)).used).toBe(7);
    expect(await reason(B)).toBe("FREE_SERVICE_METER_STALE");
    expect(await reason(A)).toBe("SERVICE_ALLOWANCE");
  });
});

describe("blocked queue and labels", () => {
  it("records a blocked send once and shows it in Admin", async () => {
    const input = { key: "k1", waId: B, kind: "CONVERSATION_REPLY", reason: "FREE_MESSAGE_BLOCKED:FREE_QUOTA_EXHAUSTED", now: NOW };
    await recordBlockedSend(db, input); await recordBlockedSend(db, input);
    const view = await messagingView(db, NOW);
    expect(view.blockedCount).toBe(1);
    expect(view.blocked[0]).toMatchObject({ waId: B, sender: "COEX", reason: "FREE_QUOTA_EXHAUSTED" });
    expect(view.chats.find((c) => c.waId === B)!.labels).toContain("PAID BLOCKED");
    expect(messagingPageHtml(view, "a".repeat(64))).toContain("PAID BLOCKED");
  });
  it("labels windows, quota, manual reply and voice from facts only", () => {
    const at = NOW.getTime(), inbound = new Date(at - 3_600_000).toISOString();
    expect(chatLabels({ lastInboundAt: inbound, stateData: "{}", blocked: false, human: false, exhausted: false, now: at })).toEqual(["FREE 24 HOURS (23h 0m left)"]);
    const all = chatLabels({ lastInboundAt: new Date(at - 30 * 3_600_000).toISOString(), stateData: JSON.stringify({ voiceAt: inbound, freeMessagingEvidence: { fep: { verifiedExpiresAt: new Date(at + 3_600_000).toISOString() } } }), blocked: true, human: true, exhausted: true, now: at });
    expect(all.map((l) => l.replace(/ until .*/, ""))).toEqual(["FREE AD WINDOW", "WINDOW EXPIRED", "PAID BLOCKED", "MANUAL REPLY", "VOICE MESSAGE"]);
  });
});

// GFS-WA-NO-SILENT-FAILURE-001.
describe("waiting for a reply", () => {
  const hash = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  let n = 0;
  const account = async (waId: string, outcome: string, reasonCode: string, at = new Date(NOW.getTime() - 60_000)) => {
    sqlite.prepare("INSERT INTO whatsapp_lead_accounting(inbound_event_hash,recipient_hash,outcome,reason_code,received_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run(await hash(`synthetic-${++n}`), await hash(waId), outcome, reasonCode, at.toISOString(), at.toISOString());
  };
  const waiting = async () => (await messagingView(db, NOW)).waiting;

  it("lists an unanswered chat with its reason in plain words, and nothing that was answered", async () => {
    await account(A, "RESPONSE_ACCEPTED", "RESPONSE_ACCEPTED");
    await account(B, "SUPPRESSED_FREE_MESSAGE", "FREE_QUOTA_EXHAUSTED");
    expect(await waiting()).toMatchObject([{ waId: B, sender: "COEX", kind: "PAID BLOCKED", reason: "Free monthly allowance used up. Reply from the Business app", staffReplied: false }]);
    expect(messagingPageHtml(await messagingView(db, NOW), "a".repeat(64))).toContain("Waiting for a reply");
  });
  it("says whether the order invitation reached a customer who has not chosen yet", async () => {
    await account(A, "RESPONSE_DELIVERED", "RESPONSE_ACCEPTED");
    expect((await messagingView(db, NOW)).chats.find((c) => c.waId === A)!.labels).toContain("ORDER INVITATION DELIVERED, AWAITING SELECTION");
  });
  it("leaves out button repeats, the form-closed message and chats older than a day, and marks a staff reply", async () => {
    await account(A, "SUPPRESSED_DUPLICATE_OPENING", "NATIVE_FLOW_ALREADY_CONFIRMED");
    expect(await waiting()).toEqual([]);
    await account(A, "UNRESOLVED_NO_RESPONSE", "DUPLICATE_BUTTON_TAP", new Date(NOW.getTime() - 30_000));
    expect(await waiting()).toEqual([]);
    await account(B, "UNRESOLVED_NO_RESPONSE", "SOME_NEW_CODE", new Date(NOW.getTime() - 25 * 3_600_000));
    expect(await waiting()).toEqual([]);
    await account(B, "UNRESOLVED_NO_RESPONSE", "SOME_NEW_CODE");
    sqlite.prepare("INSERT INTO coex_conversation_control(wa_id,state,last_echo_at,updated_at) VALUES(?,'BOT_ACTIVE',?,?)").run(B, NOW.toISOString(), NOW.toISOString());
    expect(await waiting()).toMatchObject([{ reason: "Other: SOME_NEW_CODE", staffReplied: true }]);
  });
});
