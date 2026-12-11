import { d1Changes } from "./helpers/d1-changes.js";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { dispatchShipmentNotifications, nextCheckDelayMs, planShipmentNotification, readLabelMedia, syncDuePostalShipments, type PostalProvider } from "../apps/api/src/postal-sync";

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
  sqlite.exec("CREATE TABLE orders(id TEXT PRIMARY KEY, customer_id TEXT); CREATE TABLE customers(id TEXT PRIMARY KEY, wa_id TEXT, whatsapp_number TEXT, normalized_whatsapp_number TEXT); CREATE TABLE whatsapp_conversations(wa_id TEXT, updated_at TEXT); CREATE TABLE audit_log(id TEXT PRIMARY KEY, action TEXT, actor_type TEXT, actor_id TEXT, entity_type TEXT, entity_id TEXT, correlation_id TEXT, metadata_json TEXT, created_at TEXT); CREATE TABLE cod_schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT);");
  sqlite.exec(readFileSync("migrations/0054_internal_tracking_references.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0058_postal_tracking.sql", "utf8"));
  sqlite.exec("INSERT INTO orders VALUES('o1','c1'); INSERT INTO customers(id,wa_id) VALUES('c1','920000000000'); INSERT INTO whatsapp_conversations VALUES('920000000000','2026-01-01T00:00:00.000Z')");
  sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES('o1','x','VPL','2612',1000,'t','2026-01-01T00:00:00.000Z')").run();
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
    expect(plan.send && plan.text).toContain(locale === "ur" ? "325 روپے" : "Rs.325");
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
    expect(texts[0]).toContain("375 روپے");
    expect((await run({}, send)).sent).toBe(0);
  });

  it("reserves nothing for an ineligible recipient, records why once and looks again after the chat changes", async () => {
    await syncDuePostalShipments(db, provider([event("booked", -1)]), { now: start });
    expect((await run({ optedOut: true })).suppressed).toEqual({ RECIPIENT_OPTED_OUT: 1 });
    expect((await run({ optedOut: true })).suppressed).toEqual({});
    expect(sqlite.prepare("SELECT json_extract(metadata_json,'$.reason') AS reason FROM audit_log WHERE action='SHIPMENT_NOTICE_SKIPPED'").all()).toEqual([{ reason: "RECIPIENT_OPTED_OUT" }]);
    sqlite.prepare("UPDATE whatsapp_conversations SET updated_at=?").run(hours(1).toISOString());
    expect((await run({ freeSendEligible: false })).suppressed).toEqual({ FREE_ELIGIBILITY_NOT_VERIFIED: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM postal_events WHERE notified_at IS NULL").get()).toEqual({ count: 1 });
    sqlite.prepare("UPDATE whatsapp_conversations SET updated_at=?").run(hours(2).toISOString());
    expect((await run()).sent).toBe(1);
  });

  it("does not retry a send with an unknown result", async () => {
    await syncDuePostalShipments(db, provider([event("booked", -1)]), { now: start });
    expect((await run({}, async () => { throw new Error("SYNTHETIC_TIMEOUT"); })).unknown).toBe(1);
    expect((await run()).sent).toBe(0);
  });
});

describe("label notice and article number", () => {
  it("names the article number in both languages", () => {
    for (const locale of ["en", "ur"] as const) {
      const plan = planShipmentNotification({ orderNumber: "FS-SYNTHETIC", locale, currentStatus: "DELIVERED", trackingNumber: "VPL00000001", freeSendEligible: true, optedOut: false, events: [{ dedupeKey: "d", status: "DELIVERED", notified: false }] });
      expect(plan.send && plan.text).toContain("VPL00000001");
      expect(plan.send && plan.text).toContain("ep.gov.pk");
    }
  });
});

describe("label image message (mock sender)", () => {
  const recipient = { orderNumber: "SYNTHETIC-ORDER", locale: "en" as const, freeSendEligible: true, optedOut: false };
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 1]);
  const media = { bytes, mimeType: "image/jpeg" as const, sha256: "synthetic" };
  const seed = () => sqlite.prepare("INSERT INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES('label:o1','o1','LABEL_PREPARED','LABEL_MEDIA_STORED',?,?,'GFS_LABEL')").run(start.toISOString(), start.toISOString());

  it("reserves nothing without the stored image, then sends it once", async () => {
    seed();
    const sent: unknown[] = [];
    const send = async (_orderId: string, _text: string, image?: unknown) => { sent.push(image); };
    expect((await dispatchShipmentNotifications(db, { recipient: async () => recipient, send, labelMedia: async () => null })).suppressed).toEqual({ LABEL_MEDIA_UNAVAILABLE: 1 });
    sqlite.exec("INSERT INTO audit_log VALUES('m','ORDER_LABEL_MEDIA_STORED','ADMIN','a','ORDER','o1','m','{}','9999-01-01')");
    expect((await dispatchShipmentNotifications(db, { recipient: async () => recipient, send, labelMedia: async () => media })).sent).toBe(1);
    expect((await dispatchShipmentNotifications(db, { recipient: async () => recipient, send, labelMedia: async () => media })).sent).toBe(0);
    expect(sent).toEqual([media]);
  });

  it("returns the private image only when it matches its recorded digest", async () => {
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const row = { sha256: digest, design: "GFS-CUSTOMER-LABEL-001", tracking: "VPL00000001", assigned: "VPL00000001" };
    const stored = (value: object) => ({ prepare: () => ({ bind: () => ({ first: async () => value }) }) }) as unknown as D1Database;
    const audit = stored(row);
    const bucket = (body: Uint8Array) => ({ get: async (key: string) => key === `labels/o1/${digest}.jpg` ? { arrayBuffer: async () => body.slice().buffer } : null }) as unknown as R2Bucket;
    expect((await readLabelMedia(audit, bucket(bytes), "o1"))?.sha256).toBe(digest);
    expect(await readLabelMedia(audit, bucket(new Uint8Array([1])), "o1")).toBeNull();
    expect(await readLabelMedia(audit, bucket(bytes), "another")).toBeNull();
    // An image stored before the customer design, or for an earlier tracking number, is never sent.
    expect(await readLabelMedia(stored({ ...row, design: null }), bucket(bytes), "o1")).toBeNull();
    expect(await readLabelMedia(stored({ ...row, assigned: "VPL00000002" }), bucket(bytes), "o1")).toBeNull();
  });
});
