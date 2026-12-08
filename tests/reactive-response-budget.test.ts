import { d1Changes } from "./helpers/d1-changes.js";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseReactiveResponseBudgetSettings, reserveReactiveResponse, settleReactiveResponse } from "../packages/core/src/reactive-response-budget.js";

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

describe("reactive response budget", () => {
  it("requires explicit owner-enabled settings and the proposed five-dollar ceiling", async () => {
    const { db } = fixture();
    expect(parseReactiveResponseBudgetSettings({})).toMatchObject({ enabled: false, ceilingCents: 0, maxCostCents: 0 });
    const settings = parseReactiveResponseBudgetSettings({ WHATSAPP_REACTIVE_RESPONSE_ENABLED: "true", WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID: "GFS-REACTIVE-RESPONSE-001", WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS: "500", WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS: "2" });
    expect(await reserveReactiveResponse(db, settings, "disabled-until-auth", "2026-12-06T15:00:00.000Z")).toMatchObject({ allowed: true, reservedCents: 2 });
  });

  it("keeps reservations warning-only and deduplicates an inbound event", async () => {
    const { db, sqlite } = fixture();
    const settings = { enabled: true, budgetId: "GFS-REACTIVE-RESPONSE-001", ceilingCents: 4, maxCostCents: 2 };
    const first = await reserveReactiveResponse(db, settings, "inbound-1", "2026-12-06T15:00:00.000Z");
    expect(first).toMatchObject({ allowed: true, reservedCents: 2 });
    expect(await reserveReactiveResponse(db, settings, "inbound-1", "2026-12-06T15:00:01.000Z")).toMatchObject({ allowed: true });
    if (!first.allowed) throw new Error("first reservation fixture failed");
    await settleReactiveResponse(db, first.reservationKey, "SENT", null, "2026-12-06T15:00:01.500Z");
    const second = await reserveReactiveResponse(db, settings, "inbound-2", "2026-12-06T15:00:02.000Z");
    expect(second).toMatchObject({ allowed: true });
    if (!second.allowed) throw new Error("second reservation fixture failed");
    await settleReactiveResponse(db, second.reservationKey, "SENT", null, "2026-12-06T15:00:02.500Z");
    expect(await reserveReactiveResponse(db, settings, "inbound-3", "2026-12-06T15:00:03.000Z")).toMatchObject({ allowed: true, warning: "REACTIVE_RESPONSE_ESTIMATED_COST_ABOVE_WARNING_THRESHOLD" });
    expect(sqlite.prepare("SELECT COUNT(*) AS n,SUM(attempt_count) AS cents FROM outbound_messages WHERE kind='WHATSAPP_REACTIVE_RESERVATION'").get()).toEqual({ n: 3, cents: 6 });
  });

  it("holds duplicate retry after unknown provider acceptance without blocking a new inbound", async () => {
    const { db } = fixture();
    const settings = { enabled: true, budgetId: "GFS-REACTIVE-RESPONSE-001", ceilingCents: 500, maxCostCents: 2 };
    const first = await reserveReactiveResponse(db, settings, "inbound-unknown", "2026-12-06T15:00:00.000Z");
    if (!first.allowed) throw new Error("reservation fixture failed");
    await settleReactiveResponse(db, first.reservationKey, "UNKNOWN_ACCEPTANCE", "META_ACCEPTANCE_UNKNOWN", "2026-12-06T15:00:01.000Z");
    expect(await reserveReactiveResponse(db, settings, "inbound-unknown", "2026-12-06T15:00:02.000Z")).toMatchObject({ allowed: false, reason: "REACTIVE_RESPONSE_UNKNOWN_ACCEPTANCE_HOLD" });
    expect(await reserveReactiveResponse(db, settings, "inbound-next", "2026-12-06T15:00:03.000Z")).toMatchObject({ allowed: true });
  });
});
