// GFS-WA-COEX-011: tester-only free monthly allowance with a hard no-paid policy. Synthetic numbers only.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureTesterFreeTier, summarizePricingAnalytics, TESTER_FREE_TIER_SNAPSHOT_KEY } from "../packages/core/src/coex-tester-free-tier";
import { evaluateStoredFreeWhatsAppOutbound } from "../packages/core/src/free-messaging";
import { refreshTesterFreeTierMeter, testerFreeTierPolicyFromEnv } from "../scripts/coex/free-tier-meter";
import { coexEnvironmentProblems } from "../scripts/coex/isolation";

const NOW = new Date("2026-12-25T07:00:00.000Z");
const TESTER = "920000000099";
const OTHER = "920000000055";
const BUSINESS = "920000000011";
const H = "a".repeat(64);
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

let sqlite: DatabaseSync;
let db: D1Database;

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
  for (const wa of [TESTER, OTHER]) sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at,last_inbound_at) VALUES(?,?,?,?,?,?,?)")
    .run(`c-${wa}`, wa, "LANGUAGE", JSON.stringify({ language: "en" }), ago(10), ago(10), ago(2));
  configureTesterFreeTier({ recipients: [TESTER], monthlyCap: 3, meteredLimit: 900, maxSnapshotAgeMs: 60 * 60_000 });
});
afterEach(() => { configureTesterFreeTier(null); sqlite.close(); });

function meter(snapshot: Record<string, unknown>, updatedMinutesAgo = 1) {
  sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES(?,?,'coex_staging',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
    .run(TESTER_FREE_TIER_SNAPSHOT_KEY, JSON.stringify({ observedAt: ago(updatedMinutesAgo), month: "2026-12", freeVolume: 10, regularVolume: 0, cost: 0, ...snapshot }), ago(updatedMinutesAgo));
}
const reply = (wa: string, allow = true, at = NOW) => evaluateStoredFreeWhatsAppOutbound(db, wa, "en", at, { allowTesterFreeTier: allow });

describe("coexistence tester free allowance (GFS-WA-COEX-011)", () => {
  it("allows a metered tester reply and records the basis", async () => {
    meter({});
    expect(await reply(TESTER)).toMatchObject({ eligible: true, basis: "SERVICE_ALLOWANCE" });
  });

  it("never covers anyone but the tester", async () => {
    meter({});
    expect(await reply(OTHER)).toMatchObject({ eligible: false });
    expect((await reply(OTHER)).eligible).toBe(false);
  });

  it("is off when not configured (production) or when the caller is not a reply", async () => {
    meter({});
    expect(await reply(TESTER, false)).toMatchObject({ eligible: false });
    configureTesterFreeTier(null);
    expect(await reply(TESTER)).toMatchObject({ eligible: false });
  });

  it("denies on any paid volume or cost this month (hard no-paid)", async () => {
    meter({ regularVolume: 1 });
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_PAID_USAGE_SEEN" });
    meter({ cost: 0.015 });
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_PAID_USAGE_SEEN" });
  });

  it("denies with no meter, a failed meter or a stale meter", async () => {
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_UNMETERED" });
    meter({ error: { httpStatus: 400 } });
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_METER_STALE" });
    meter({}, 61);
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_METER_STALE" });
  });

  it("stops before Meta's 1,000 with headroom counting local reservations", async () => {
    meter({ freeVolume: 899 });
    expect(await reply(TESTER)).toMatchObject({ eligible: true });
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_EXHAUSTED" });
  });

  it("enforces the monthly cap atomically", async () => {
    meter({});
    for (let i = 0; i < 3; i += 1) expect((await reply(TESTER)).eligible).toBe(true);
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_EXHAUSTED" });
  });

  it("denies at the month boundary and outside the service window", async () => {
    meter({});
    expect(await reply(TESTER, true, new Date("2026-12-31T20:00:00.000Z"))).toMatchObject({ eligible: false });
    sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(ago(25 * 60), TESTER);
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "SERVICE_WINDOW_CLOSED_OR_MARGIN" });
  });

  it("is stopped by the charge pause and by an opt-out", async () => {
    meter({});
    sqlite.prepare("INSERT INTO whatsapp_billing_incidents(provider_message_hash,recipient_hash,category_hash,evidence_hash,detected_at,status) VALUES(?,NULL,?,?,?,'ACTIVE')").run(H, H, H, ago(1));
    sqlite.prepare("INSERT INTO whatsapp_system_send_pauses(pause_key,incident_provider_message_hash,reason_code,status,created_at) VALUES('WABA_GLOBAL',?,'CONFIRMED_BILLABLE_DELIVERY_REQUIRES_OWNER_REVIEW','ACTIVE',?)").run(H, ago(1));
    expect(await reply(TESTER)).toMatchObject({ eligible: false });
    sqlite.exec("DELETE FROM whatsapp_system_send_pauses");
    sqlite.prepare("INSERT INTO payment_reminder_v2_opt_outs(wa_id,opted_out_at) VALUES(?,?)").run(TESTER, ago(1));
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "CUSTOMER_OPTED_OUT" });
  });

  it("summarizes pricing analytics: entry-point messages excluded, paid counted", () => {
    const body = { pricing_analytics: { data: [{ data_points: [
      { start: Date.parse("2026-12-02T00:00:00Z") / 1000, pricing_type: "FREE_CUSTOMER_SERVICE", volume: 5, cost: 0 },
      { start: Date.parse("2026-12-03T00:00:00Z") / 1000, pricing_type: "FREE_ENTRY_POINT", volume: 7, cost: 0 },
      { start: Date.parse("2026-12-04T00:00:00Z") / 1000, pricing_type: "REGULAR", volume: 1, cost: 0.015 },
      { start: Date.parse("2026-11-20T00:00:00Z") / 1000, pricing_type: "REGULAR", volume: 9, cost: 1 }
    ] }] } };
    expect(summarizePricingAnalytics(body, NOW)).toMatchObject({ month: "2026-12", freeVolume: 5, regularVolume: 1, cost: 0.015 });
    expect(summarizePricingAnalytics({}, NOW)).toHaveProperty("error");
    expect(summarizePricingAnalytics({ id: "1000000000000001" }, NOW, "1000000000000001")).toMatchObject({ freeVolume: 0, regularVolume: 0, cost: 0 });
    expect(summarizePricingAnalytics({ id: "1000000000000002" }, NOW, "1000000000000001")).toHaveProperty("error");
    expect(summarizePricingAnalytics({ id: "1000000000000001" }, NOW)).toHaveProperty("error");
    expect(summarizePricingAnalytics({ id: "1000000000000001", other: 1 }, NOW, "1000000000000001")).toHaveProperty("error");
  });

  it("stores a failed meter read as an error so replies fail closed", async () => {
    const env = { COEX_TESTER_FREE_TIER_ENABLED: "true", COEX_WABA_ID: "1000000000000001", COEX_BUSINESS_NUMBER: BUSINESS, COEX_TEST_CONTACTS: TESTER, META_ACCESS_TOKEN: "synthetic" };
    const failing = (async () => new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 })) as unknown as typeof fetch;
    expect(await refreshTesterFreeTierMeter(db, env, NOW, failing, true)).toBe("FAILED");
    expect(await reply(TESTER)).toMatchObject({ eligible: false, reason: "TESTER_FREE_TIER_METER_STALE" });
    const ok = (async () => new Response(JSON.stringify({ pricing_analytics: { data: [{ data_points: [] }] } }), { status: 200 })) as unknown as typeof fetch;
    expect(await refreshTesterFreeTierMeter(db, env, NOW, ok, true)).toBe("REFRESHED");
    expect(await reply(TESTER)).toMatchObject({ eligible: true });
  });

  it("policy from env is off unless enabled with every input; isolation refuses bad config", () => {
    const base = { COEX_TESTER_FREE_TIER_ENABLED: "true", COEX_WABA_ID: "1000000000000001", COEX_BUSINESS_NUMBER: BUSINESS, COEX_TEST_CONTACTS: TESTER };
    expect(testerFreeTierPolicyFromEnv(base)).toMatchObject({ recipients: [TESTER], monthlyCap: 50, meteredLimit: 900 });
    expect(testerFreeTierPolicyFromEnv({ ...base, COEX_TESTER_FREE_TIER_ENABLED: "false" })).toBeNull();
    expect(testerFreeTierPolicyFromEnv({ ...base, COEX_WABA_ID: "" })).toBeNull();
    const problems = coexEnvironmentProblems({ ...base, COEX_WABA_ID: "2616648355452496", COEX_TESTER_FREE_TIER_MONTHLY_CAP: "500" });
    expect(problems).toEqual(expect.arrayContaining(["PRODUCTION_IDENTIFIER_IN:COEX_WABA_ID", "TESTER_FREE_TIER_CAP_INVALID"]));
  });
});
