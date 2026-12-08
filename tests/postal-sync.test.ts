import { d1Changes } from "./helpers/d1-changes.js";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { dispatchShipmentNotifications, nextCheckDelayMs, planShipmentNotification, syncDuePostalShipments, type PostalProvider } from "../apps/api/src/postal-sync";

let sqlite: DatabaseSync;
const statement = (sql: string, values: unknown[] = []) => ({
  bind: (...bound: unknown[]) => statement(sql, bound),
  all: async () => ({ results: sqlite.prepare(sql).all(...values as never[]) }),
  run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values as never[])) } })
});
const db = { prepare: (sql: string) => statement(sql) } as unknown as D1Database;
const start = new Date("2026-12-08T00:00:00Z");
const hours = (count: number) => new Date(start.getTime() + count * 3_600_000);
const shipment = () => sqlite.prepare("SELECT status,failures,stopped,needs_review,next_check_at,lease_until FROM postal_shipments").get() as Record<string, unknown>;
const provider = (events: Array<{ status: string; occurredAt: string; reference?: string }>): PostalProvider => ({
  authorizationRef: "SYNTHETIC-PERMISSION", source: "MOCK",
  statusMap: { BOOKED: "BOOKED", MOVING: "IN_TRANSIT", "WITH POSTMAN": "OUT_FOR_DELIVERY", "NOT DELIVERED": "DELIVERY_ATTEMPTED", DELIVERED: "DELIVERED", RETURNED: "RETURNED" },
  fetchEvents: async () => events
});
const event = (status: string, hour: number, reference?: string) => ({ status, occurredAt: hours(hour).toISOString(), reference });

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE orders(id TEXT PRIMARY KEY); CREATE TABLE cod_schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT);");
  sqlite.exec(readFileSync("migrations/0058_postal_tracking.sql", "utf8"));
  sqlite.exec("INSERT INTO orders VALUES('o1')");
  sqlite.prepare("INSERT INTO postal_shipments(order_id,tracking_number,next_check_at) VALUES('o1','SYNTHETIC-1',?)").run(start.toISOString());
});

describe("postal tracking sync", () => {
  it("refuses a provider without recorded authorization", async () => {
    await expect(syncDuePostalShipments(db, { ...provider([]), authorizationRef: " " }, { now: start })).rejects.toThrow("POSTAL_PROVIDER_NOT_AUTHORIZED");
  });

  it("deduplicates, never regresses, keeps repeated attempts and stops when delivered", async () => {
    const first = provider([event("with postman", -1), event("moving", -3), event("booked", -4)]);
    expect(await syncDuePostalShipments(db, first, { now: start })).toEqual({ checked: 1, newEvents: 3, failed: 0 });
    expect(shipment()).toMatchObject({ status: "OUT_FOR_DELIVERY", stopped: 0, lease_until: null });
    expect((await syncDuePostalShipments(db, first, { now: hours(1) })).checked).toBe(0);
    expect((await syncDuePostalShipments(db, first, { now: hours(6) })).newEvents).toBe(0);
    await syncDuePostalShipments(db, provider([event("not delivered", 7, "a1"), event("not delivered", 8, "a2"), event("moving", -2, "late")]), { now: hours(12) });
    expect(shipment()).toMatchObject({ status: "DELIVERY_ATTEMPTED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM postal_events WHERE status='DELIVERY_ATTEMPTED'").get()).toEqual({ count: 2 });
    await syncDuePostalShipments(db, provider([event("delivered", 13)]), { now: hours(18) });
    expect(shipment()).toMatchObject({ status: "DELIVERED", stopped: 1 });
    expect((await syncDuePostalShipments(db, first, { now: hours(200) })).checked).toBe(0);
  });

  it("flags an unknown status for review without inventing one", async () => {
    await syncDuePostalShipments(db, provider([event("something new", -1)]), { now: start });
    expect(shipment()).toMatchObject({ status: "LABEL_PREPARED", needs_review: 1 });
  });

  it("backs off after failures, keeps the status and honours a live lease", async () => {
    const failing = { ...provider([]), fetchEvents: async () => { throw new Error("SYNTHETIC"); } };
    expect((await syncDuePostalShipments(db, failing, { now: start })).failed).toBe(1);
    expect(shipment()).toMatchObject({ status: "LABEL_PREPARED", failures: 1, lease_until: null });
    expect(Date.parse(String(shipment().next_check_at))).toBeGreaterThanOrEqual(hours(10).getTime());
    sqlite.prepare("UPDATE postal_shipments SET next_check_at=?,lease_until=?").run(start.toISOString(), hours(1).toISOString());
    expect((await syncDuePostalShipments(db, provider([event("booked", -1)]), { now: start })).checked).toBe(0);
    expect(nextCheckDelayMs(0, 1, 0)).toBe(4 * 3_600_000);
    expect(nextCheckDelayMs(0, 24, 0)).toBe(6 * 3_600_000);
  });
});

describe("shipment notification eligibility", () => {
  const base = { orderNumber: "SYNTHETIC-ORDER", locale: "en" as const, currentStatus: "OUT_FOR_DELIVERY" as const, codTotalPkr: 325, freeSendEligible: true, optedOut: false,
    events: [{ dedupeKey: "k1", status: "IN_TRANSIT" as const, notified: false }, { dedupeKey: "k2", status: "OUT_FOR_DELIVERY" as const, notified: false }] };

  it.each(["en", "ur"] as const)("sends one combined update with the COD amount (%s)", (locale) => {
    const plan = planShipmentNotification({ ...base, locale });
    expect(plan).toMatchObject({ send: true, templateId: "U07", coveredKeys: ["k1", "k2"] });
    expect(plan.send && plan.text).toContain("Rs.325");
    const prepaid = planShipmentNotification({ ...base, locale, codTotalPkr: undefined });
    expect(prepaid.send && prepaid.text).not.toContain("Rs.");
  });

  it("suppresses repeats, opt-out, unverified free eligibility and stale or unsendable states", () => {
    expect(planShipmentNotification({ ...base, events: base.events.map((item) => ({ ...item, notified: true })) })).toMatchObject({ reason: "NO_NEW_EVENT" });
    expect(planShipmentNotification({ ...base, optedOut: true })).toMatchObject({ reason: "RECIPIENT_OPTED_OUT" });
    expect(planShipmentNotification({ ...base, freeSendEligible: false })).toMatchObject({ reason: "FREE_ELIGIBILITY_NOT_VERIFIED" });
    expect(planShipmentNotification({ ...base, currentStatus: "DELIVERED" })).toMatchObject({ reason: "NO_SENDABLE_CURRENT_STATE" });
    expect(planShipmentNotification({ ...base, currentStatus: "RETURN_INITIATED", events: [{ dedupeKey: "r", status: "RETURN_INITIATED", notified: false }] })).toMatchObject({ reason: "NO_SENDABLE_CURRENT_STATE" });
  });
});

describe("shipment notification dispatch (mock sender)", () => {
  const recipient = { orderNumber: "SYNTHETIC-ORDER", locale: "ur" as const, codTotalPkr: 375, freeSendEligible: true, optedOut: false };
  const run = (overrides: Partial<typeof recipient> = {}, send: (orderId: string, text: string) => Promise<void> = async () => undefined) =>
    dispatchShipmentNotifications(db, { recipient: async () => ({ ...recipient, ...overrides }), send }, { now: start });

  it("coalesces events into one notice and never repeats it", async () => {
    await syncDuePostalShipments(db, provider([event("booked", -3), event("moving", -2), event("with postman", -1)]), { now: start });
    const texts: string[] = [];
    const send = async (_orderId: string, text: string) => { texts.push(text); };
    const [first, second] = await Promise.all([run({}, send), run({}, send)]);
    expect(first.sent + second.sent).toBe(1);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("Rs.375");
    expect((await run({}, send)).sent).toBe(0);
  });

  it("reserves nothing when the recipient is opted out or not free-eligible", async () => {
    await syncDuePostalShipments(db, provider([event("booked", -1)]), { now: start });
    expect((await run({ optedOut: true })).suppressed).toEqual({ RECIPIENT_OPTED_OUT: 1 });
    expect((await run({ freeSendEligible: false })).suppressed).toEqual({ FREE_ELIGIBILITY_NOT_VERIFIED: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM postal_events WHERE notified_at IS NULL").get()).toEqual({ count: 1 });
  });

  it("does not retry a send with an unknown result", async () => {
    await syncDuePostalShipments(db, provider([event("booked", -1)]), { now: start });
    expect((await run({}, async () => { throw new Error("SYNTHETIC_TIMEOUT"); })).unknown).toBe(1);
    expect((await run()).sent).toBe(0);
  });
});
