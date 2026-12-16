import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "../apps/api/src/index";
import { evaluateReplyHealth, readReplyHealth, recordDailyPhoneQuality, recordPricingSnapshot, runReplyWatchdog } from "../packages/core/src/reply-watchdog";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const OWNER = "923001234567";
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

let sqlite: DatabaseSync;
let db: D1Database;
let seq = 0;

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  db = {
    prepare(sql: string) {
      let values: SQLInputValue[] = [];
      const statement = {
        bind: (...args: SQLInputValue[]) => { values = args; return statement; },
        first: async () => sqlite.prepare(sql).get(...values) ?? null,
        all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
        run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } })
      };
      return statement;
    },
    batch: async (statements: Array<{ run(): Promise<unknown> }>) => Promise.all(statements.map((item) => item.run()))
  } as unknown as D1Database;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => { sqlite.close(); vi.restoreAllMocks(); });

function inbound(minutes: number, type = "MESSAGE") {
  seq += 1;
  sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)")
    .run(`e${seq}`, `synthetic-${seq}`, type, "h", "RECEIVED", "c", ago(minutes));
}
function outbound(status: string, minutes = 3, lastError: string | null = null, kind = "CONVERSATION_REPLY") {
  seq += 1;
  sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,kind,status,attempt_count,last_error,created_at,updated_at) VALUES(?,?,?,?,1,?,?,?)")
    .run(`o${seq}`, `k${seq}`, kind, status, lastError, ago(minutes), ago(minutes));
}
const freeEvidence = JSON.stringify({ freeMessagingEvidence: {
  fep: { sourceType: "CTWA_AD", clickIdHash: "a".repeat(64), referralAt: ago(3 * 24 * 60 + 5), firstBusinessResponseAt: ago(3 * 24 * 60), expiryVerified: true, verifiedAt: ago(3 * 24 * 60), verifiedExpiresAt: ago(-3 * 24 * 60), expiryEvidenceRef: "synthetic" },
  pricing: { verified: true, billable: false, basis: "FEP", type: "free_entry_point", category: "REFERRAL_CONVERSION", messageCategory: "SERVICE", pricingModel: "PMP", evidenceRef: "synthetic", observedAt: ago(3 * 24 * 60), verifiedAt: ago(3 * 24 * 60), validUntil: ago(-3 * 24 * 60), form: "FREEFORM" }
} });
const openWindow = (minutes = 60, stateData = freeEvidence) => sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at,last_inbound_at) VALUES('owner',?,'LANGUAGE',?,?,?,?)")
  .run(OWNER, stateData, ago(minutes), ago(minutes), ago(minutes));
const alerts = () => sqlite.prepare("SELECT id FROM audit_log WHERE action='REPLY_WATCHDOG_ALERT'").all().length;
const run = (send = vi.fn(async () => undefined), now = NOW) => runReplyWatchdog(db, { now, alertWaId: OWNER, send }).then((raised) => ({ raised, send }));

describe("reply watchdog rules", () => {
  it.each([
    [{ inbound: 0, sent: 0, failed: 0 }, []],
    [{ inbound: 4, sent: 4, failed: 0 }, []],
    [{ inbound: 1, sent: 0, failed: 0 }, ["NO_REPLIES"]],
    [{ inbound: 50, sent: 95, failed: 5 }, []],
    [{ inbound: 50, sent: 94, failed: 6 }, ["SEND_FAILURES"]],
    [{ inbound: 2, sent: 0, failed: 2 }, ["NO_REPLIES", "SEND_FAILURES"]]
  ])("%j -> %j", (health, expected) => expect(evaluateReplyHealth(health)).toEqual(expected));
});

describe("reply watchdog on the database", () => {
  it("alerts when messages arrive and nothing is sent, and messages the owner inside the window", async () => {
    openWindow();
    inbound(5);
    const { raised, send } = await run();
    expect(raised).toEqual(["NO_REPLIES"]);
    expect(send).toHaveBeenCalledWith(OWNER, expect.stringContaining("received 1, sent 0, failed 0"));
    expect(alerts()).toBe(1);
  });

  it("stays quiet when replies are going out", async () => {
    inbound(5); outbound("READ"); outbound("SENT");
    const { raised, send } = await run();
    expect(raised).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("ignores a just-arrived message, old traffic and status rows", async () => {
    inbound(1); inbound(30); inbound(5, "STATUS");
    expect((await run()).raised).toEqual([]);
  });

  it.each([
    ["DUPLICATE_BUTTON_TAP", []],
    ["WHATSAPP_INBOUND_MESSAGE_STALE", []],
    ["WHATSAPP_SERVICE_WINDOW_CLOSED", []],
    ["META_MESSAGE_SEND_400", ["NO_REPLIES"]]
  ])("a silent message with reason %s raises %j", async (reason, expected) => {
    inbound(5);
    sqlite.prepare("INSERT INTO whatsapp_lead_accounting(inbound_event_hash,recipient_hash,outcome,reason_code,eligible,received_at,updated_at) VALUES(?,?,'UNRESOLVED_NO_RESPONSE',?,0,?,?)").run("a".repeat(64), "b".repeat(64), reason, ago(5), ago(5));
    expect((await run()).raised).toEqual(expected);
  });

  it("counts recovery-mode intake as inbound", async () => {
    inbound(5, "RECOVERY_PAYLOAD");
    expect((await run()).raised).toEqual(["NO_REPLIES"]);
  });

  it("does not let an old message that was only read count as a reply", async () => {
    inbound(5); outbound("READ", 40);
    sqlite.prepare("UPDATE outbound_messages SET updated_at=?").run(ago(2));
    expect((await run()).raised).toEqual(["NO_REPLIES"]);
  });

  it("alerts on real send failures but not on deliberate policy blocks", async () => {
    inbound(5); outbound("SENT");
    outbound("PERMANENT_FAILURE", 3, "FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCH");
    outbound("PERMANENT_FAILURE", 3, "WHATSAPP_SERVICE_WINDOW_CLOSED");
    expect((await readReplyHealth(db, NOW)).failed).toBe(0);
    outbound("FAILED", 3, "META_SEND_HTTP_500");
    expect((await run()).raised).toEqual(["SEND_FAILURES"]);
  });

  it("alerts once per hour per reason", async () => {
    inbound(5);
    await run();
    expect((await run()).raised).toEqual([]);
    expect(alerts()).toBe(1);
  });

  it("logs but does not send outside the owner's service window", async () => {
    openWindow(25 * 60); inbound(5);
    const { raised, send } = await run();
    expect(raised).toEqual(["NO_REPLIES"]);
    expect(send).not.toHaveBeenCalled();
    // eslint-disable-next-line no-console -- asserting on the spy
    expect(console.error).toHaveBeenCalledWith("REPLY_WATCHDOG_WHATSAPP_SKIPPED_NOT_FREE");
  });

  it("logs but does not send inside the window when no free entry point is proven", async () => {
    openWindow(60, "{}"); inbound(5);
    const { raised, send } = await run();
    expect(raised).toEqual(["NO_REPLIES"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("survives a failing alert send", async () => {
    openWindow(); inbound(5);
    await expect(run(vi.fn(async () => { throw new Error("synthetic"); }))).resolves.toBeDefined();
    expect(alerts()).toBe(1);
  });
});

describe("scheduled run", () => {
  const env = (extra: Record<string, unknown> = {}) => ({ DB: db, DEPLOYMENT_STATE: "LOCAL", RECOVERY_MODE: "true", ...extra }) as never;
  const tick = (extra?: Record<string, unknown>, time = NOW) => api.scheduled({ scheduledTime: time.getTime() } as ScheduledController, env(extra));

  it("is on by default, also in recovery mode", async () => {
    inbound(5);
    await tick();
    expect(alerts()).toBe(1);
  });

  it("makes no outside call in recovery mode unless an alert recipient is configured", async () => {
    const network = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));
    inbound(5);
    await tick({ META_PROVIDER_ENABLED: "true", META_ACCESS_TOKEN: "synthetic", META_PHONE_NUMBER_ID: "synthetic" });
    expect(alerts()).toBe(1);
    expect(network).not.toHaveBeenCalled();
  });

  it("reads quality only when WHATSAPP_QUALITY_LOG is true, at the top of the hour", async () => {
    const network = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ quality_rating: "GREEN" }));
    const live = { RECOVERY_MODE: "false", META_PROVIDER_ENABLED: "true", META_ACCESS_TOKEN: "synthetic", META_PHONE_NUMBER_ID: "synthetic" };
    await tick(live);
    expect(network).not.toHaveBeenCalled();
    await tick({ ...live, WHATSAPP_QUALITY_LOG: "true" });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='WHATSAPP_QUALITY_DAILY'").get()).toEqual({ n: 1 });
  });

  it("is off with REPLY_WATCHDOG=false and between 5-minute marks", async () => {
    inbound(5);
    await tick({ REPLY_WATCHDOG: "false" });
    await tick({}, new Date(NOW.getTime() + 60_000));
    expect(alerts()).toBe(0);
  });
});

describe("daily phone quality log", () => {
  const config = (fetcher: typeof fetch) => ({ accessToken: "synthetic-token", phoneNumberId: "synthetic-id", graphVersion: "v26.0", fetcher });
  const rows = () => sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='WHATSAPP_QUALITY_DAILY'").all() as Array<{ metadata_json: string }>;

  it("records rating and tier once per day", async () => {
    const fetcher = vi.fn(async () => Response.json({ quality_rating: "YELLOW", messaging_limit_tier: "TIER_2K" })) as unknown as typeof fetch;
    expect(await recordDailyPhoneQuality(db, config(fetcher), NOW)).toBe(true);
    expect(await recordDailyPhoneQuality(db, config(fetcher), NOW)).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(rows()[0]!.metadata_json)).toEqual({ qualityRating: "YELLOW", messagingLimitTier: "TIER_2K" });
  });

  it("falls back to the rating alone and retries after a failed read", async () => {
    const failing = vi.fn(async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    expect(await recordDailyPhoneQuality(db, config(failing), NOW)).toBe(false);
    expect(rows()).toHaveLength(0);
    const ratingOnly = vi.fn(async (url: string) => url.includes("messaging_limit_tier") ? new Response("", { status: 400 }) : Response.json({ quality_rating: "GREEN" })) as unknown as typeof fetch;
    expect(await recordDailyPhoneQuality(db, config(ratingOnly), NOW)).toBe(true);
    expect(JSON.parse(rows()[0]!.metadata_json)).toEqual({ qualityRating: "GREEN", messagingLimitTier: null });
  });
});

describe("Meta pricing snapshot", () => {
  it("keeps the account timezone and Meta's own day boundaries, and leaves the day before the month out of the totals", async () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes("timezone_id")
      ? Response.json({ timezone_id: "0" })
      : Response.json({ pricing_analytics: { data: [{ data_points: [
        { start: at("2026-11-29T19:00:00Z"), pricing_type: "FREE_CUSTOMER_SERVICE", pricing_category: "SERVICE", volume: 7 },
        { start: at("2026-11-30T19:00:00Z"), pricing_type: "FREE_CUSTOMER_SERVICE", pricing_category: "SERVICE", volume: 42 },
        { start: at("2026-12-11T19:00:00Z"), pricing_type: "REGULAR", pricing_category: "SERVICE", volume: 1, cost: 0.015 }
      ] }] } })) as unknown as typeof fetch;
    expect(await recordPricingSnapshot(db, { accessToken: "synthetic", wabaId: "1", graphVersion: "v26.0", fetcher }, NOW)).toBe(true);
    const row = sqlite.prepare("SELECT value FROM configuration WHERE key='whatsapp.pricing_month'").get() as { value: string };
    expect(JSON.parse(row.value)).toMatchObject({
      timezoneId: "0",
      totals: { "FREE_CUSTOMER_SERVICE:SERVICE": { volume: 42 }, "REGULAR:SERVICE": { volume: 1, cost: 0.015 } },
      days: { "2026-11-29T19:00": { "FREE_CUSTOMER_SERVICE:SERVICE": 7 }, "2026-11-30T19:00": { "FREE_CUSTOMER_SERVICE:SERVICE": 42 } }
    });
  });
});
