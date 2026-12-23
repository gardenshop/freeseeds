import { d1Changes } from "./helpers/d1-changes.js";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseReactiveResponseBudgetSettings, reactiveBudgetActive, reserveReactiveResponse, reserveTesterPaidAllowance, settleReactiveResponse, testerAllowanceUsable, testerAllowanceUsedMilliUsd, TESTER_ALLOWANCE_MAX_CAP_MILLI_USD } from "../packages/core/src/reactive-response-budget.js";

// Synthetic numbers only (GFS-WA-QA-001).
const A = "920000000201";
const B = "920000000202";
const NOW = "2026-12-23T14:00:00.000Z";
const env = (over: Record<string, string> = {}) => ({
  TESTER_PAID_ALLOWANCE_ENABLED: "true", TESTER_PAID_ALLOWANCE_ID: "TASK129-W1", TESTER_PAID_ALLOWANCE_RECIPIENTS: `${A},${B}`,
  TESTER_PAID_ALLOWANCE_EXPIRES_AT: "2026-12-23T15:00:00.000Z", TESTER_PAID_ALLOWANCE_UNIT_MILLI_USD: "20", TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: "1000", ...over
});
const BILLING = "FREE_BILLING_UNKNOWN_OR_MISMATCHED";

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE outbound_messages (
    id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, order_id TEXT, customer_id TEXT,
    kind TEXT NOT NULL, provider_message_id TEXT, status TEXT NOT NULL, attempt_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );`);
  const db = { prepare(sql: string) { let args: unknown[] = []; const statement = { bind(...values: unknown[]) { args = values; return statement; }, async run() { return { meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...args as never[])) } }; }, async first() { return sqlite.prepare(sql).get(...args as never[]); } }; return statement; } } as unknown as D1Database;
  return { sqlite, db };
}

describe("tester paid allowance (GFS-TESTER-ALLOWANCE-001)", () => {
  it("is off unless every value is present and within the hard limits", () => {
    const t = Date.parse(NOW);
    expect(testerAllowanceUsable(parseReactiveResponseBudgetSettings({}).tester, t)).toBe(false);
    expect(testerAllowanceUsable(parseReactiveResponseBudgetSettings(env()).tester, t)).toBe(true);
    const bad: Record<string, string>[] = [
      { TESTER_PAID_ALLOWANCE_ENABLED: "TRUE" },
      { TESTER_PAID_ALLOWANCE_ID: "" },
      { TESTER_PAID_ALLOWANCE_RECIPIENTS: "" },
      { TESTER_PAID_ALLOWANCE_RECIPIENTS: `${A},${B},920000000203` },
      { TESTER_PAID_ALLOWANCE_RECIPIENTS: `${A},${A}` },
      { TESTER_PAID_ALLOWANCE_RECIPIENTS: "12345" },
      { TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: String(TESTER_ALLOWANCE_MAX_CAP_MILLI_USD + 1) },
      { TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: "10" },
      { TESTER_PAID_ALLOWANCE_UNIT_MILLI_USD: "14" },
      { TESTER_PAID_ALLOWANCE_UNIT_MILLI_USD: "101" },
      { TESTER_PAID_ALLOWANCE_EXPIRES_AT: "2026-12-23T13:59:59.000Z" },
      { TESTER_PAID_ALLOWANCE_EXPIRES_AT: "2026-12-23T16:00:00.001Z" },
      { TESTER_PAID_ALLOWANCE_EXPIRES_AT: "tomorrow" }
    ];
    for (const over of bad) expect(testerAllowanceUsable(parseReactiveResponseBudgetSettings(env(over)).tester, t), JSON.stringify(over)).toBe(false);
  });

  it("never turns on the global paid budget", () => {
    const settings = parseReactiveResponseBudgetSettings(env());
    expect(settings.enabled).toBe(false);
    expect(reactiveBudgetActive(settings, Date.parse(NOW))).toBe(true);
    expect(reactiveBudgetActive(settings, Date.parse("2026-12-23T15:00:00.000Z"))).toBe(false);
  });

  it("allows only the registered testers and only for billing-evidence reasons", async () => {
    const { db } = fixture();
    const settings = parseReactiveResponseBudgetSettings(env());
    expect(await reserveReactiveResponse(db, settings, "in-other", NOW, { recipient: "920000000999", freeReason: BILLING })).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_RECIPIENT_NOT_AUTHORIZED" });
    expect(await reserveReactiveResponse(db, settings, "in-pause", NOW, { recipient: A, freeReason: "UNEXPECTED_BILLABLE_MESSAGE_PAUSE" })).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_REASON_NOT_ELIGIBLE" });
    expect(await reserveReactiveResponse(db, settings, "in-optout", NOW, { recipient: A, freeReason: "FREE_OPT_OUT_STATE_UNKNOWN" })).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_REASON_NOT_ELIGIBLE" });
    expect(await reserveReactiveResponse(db, settings, "in-none", NOW, { recipient: A })).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_REASON_NOT_ELIGIBLE" });
    expect(await reserveReactiveResponse(db, settings, "in-a", NOW, { recipient: `+${A}`, freeReason: BILLING })).toMatchObject({ allowed: true, reservationKey: "tester_paid:TASK129-W1:in-a" });
    expect(await reserveReactiveResponse(db, settings, "in-b", NOW, { recipient: B, freeReason: BILLING })).toMatchObject({ allowed: true });
    expect(await testerAllowanceUsedMilliUsd(db, "TASK129-W1")).toBe(40);
  });

  it("enforces the combined cap for both testers and counts every reservation whatever the outcome", async () => {
    const { db, sqlite } = fixture();
    const settings = parseReactiveResponseBudgetSettings(env({ TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: "100" })).tester!;
    const results = [];
    for (let i = 0; i < 8; i++) results.push(await reserveTesterPaidAllowance(db, settings, `in-${i}`, { recipient: i % 2 ? A : B, freeReason: BILLING }, NOW));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.slice(5)).toEqual(Array(3).fill({ allowed: false, reason: "TESTER_ALLOWANCE_CAP_REACHED" }));
    await settleReactiveResponse(db, "tester_paid:TASK129-W1:in-0", "REJECTED", "META_400", NOW);
    expect(await reserveTesterPaidAllowance(db, settings, "in-9", { recipient: A, freeReason: BILLING }, NOW)).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_CAP_REACHED" });
    expect(sqlite.prepare("SELECT status FROM outbound_messages WHERE idempotency_key='tester_paid:TASK129-W1:in-0'").get()).toEqual({ status: "REJECTED" });
    expect(await testerAllowanceUsedMilliUsd(db, "TASK129-W1")).toBe(100);
  });

  it("never reuses a reservation and holds an unknown acceptance", async () => {
    const { db } = fixture();
    const settings = parseReactiveResponseBudgetSettings(env()).tester!;
    expect(await reserveTesterPaidAllowance(db, settings, "in-1", { recipient: A, freeReason: BILLING }, NOW)).toMatchObject({ allowed: true });
    expect(await reserveTesterPaidAllowance(db, settings, "in-1", { recipient: A, freeReason: BILLING }, NOW)).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_RESERVATION_USED" });
    await settleReactiveResponse(db, "tester_paid:TASK129-W1:in-1", "UNKNOWN_ACCEPTANCE", "SEND_RESULT_MISSING", NOW);
    expect(await reserveTesterPaidAllowance(db, settings, "in-1", { recipient: A, freeReason: BILLING }, NOW)).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_UNKNOWN_ACCEPTANCE_HOLD" });
  });

  it("keeps windows separate and expires on its own", async () => {
    const { db } = fixture();
    const w1 = parseReactiveResponseBudgetSettings(env({ TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: "20" })).tester!;
    const w2 = parseReactiveResponseBudgetSettings(env({ TESTER_PAID_ALLOWANCE_ID: "TASK129-W2", TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: "20" })).tester!;
    expect(await reserveTesterPaidAllowance(db, w1, "x1", { recipient: A, freeReason: BILLING }, NOW)).toMatchObject({ allowed: true });
    expect(await reserveTesterPaidAllowance(db, w1, "x2", { recipient: A, freeReason: BILLING }, NOW)).toMatchObject({ allowed: false });
    expect(await reserveTesterPaidAllowance(db, w2, "x2", { recipient: A, freeReason: BILLING }, NOW)).toMatchObject({ allowed: true });
    expect(await reserveTesterPaidAllowance(db, w2, "x3", { recipient: A, freeReason: BILLING }, "2026-12-23T15:00:00.000Z")).toEqual({ allowed: false, reason: "TESTER_ALLOWANCE_NOT_AUTHORIZED" });
  });

  it("cannot pass the cap under concurrent reservations (single atomic statement)", async () => {
    const { db } = fixture();
    const settings = parseReactiveResponseBudgetSettings(env({ TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: "60" })).tester!;
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => reserveTesterPaidAllowance(db, settings, `c-${i}`, { recipient: A, freeReason: BILLING }, NOW)));
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(await testerAllowanceUsedMilliUsd(db, "TASK129-W1")).toBe(60);
  });

  it("leaves the global budget path unchanged", async () => {
    const { db } = fixture();
    const global = { enabled: true, budgetId: "GFS-REACTIVE-RESPONSE-001", ceilingCents: 4, maxCostCents: 2, tester: parseReactiveResponseBudgetSettings(env()).tester };
    expect(await reserveReactiveResponse(db, global, "g-1", NOW, { recipient: "920000000999", freeReason: BILLING })).toMatchObject({ allowed: true, reservationKey: "reactive_response:GFS-REACTIVE-RESPONSE-001:g-1" });
  });
});
