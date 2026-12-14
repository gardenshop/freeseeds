import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { loadCapiOrders, type CapiDb } from "../packages/core/src/capi-bm";
import { addDays, commissionFor, expectedRcvPkr, grossCodPkr, planSettlement, settlementSql, snapshotSql } from "../scripts/historical-rcv-settlement.mjs";

const at = "2026-11-10T10:00:00.000Z";
const now = "2026-12-13T18:00:00.000Z";
const context = { batchId: "batch-1", operator: "owner@example.test", now, sourceSha256: "a".repeat(64) };
let sqlite: DatabaseSync;
let seeded = 0;

function seed(id: string, options: { cod?: boolean; state?: string; paymentStatus?: string; receipt?: boolean; testOrder?: number } = {}) {
  const cod = options.cod ?? true;
  const state = options.state ?? (cod ? "COD_PENDING" : "DETAILS_COMPLETED");
  const paymentStatus = options.paymentStatus ?? (cod ? "COD_PENDING" : "PENDING");
  const wa = `9230000001${String(seeded++).padStart(2, "0")}`;
  sqlite.prepare("INSERT INTO customers (id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(`c-${id}`, wa, "Synthetic", "Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567", "03001234567", `h-${id}`, at, at);
  sqlite.prepare("INSERT INTO orders (id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(`o-${id}`, `SIM-${id}`, `c-${id}`, "SYNTHETIC", 1, 0, 250, 250, state, paymentStatus, at, at, options.testOrder ?? 0, options.testOrder ?? 0, options.testOrder ? "TEST" : null);
  if (options.testOrder) return;
  sqlite.prepare("INSERT INTO payments (id,order_id,expected_amount,review_state,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(`p-${id}`, `o-${id}`, 250, "PENDING", at, at);
  if (cod) sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,test_hold,status,created_at,updated_at) VALUES(?,250,125,375,0,'COD_PENDING',?,?)").run(`o-${id}`, at, at);
  if (options.receipt) sqlite.prepare("INSERT INTO payment_receipts (id,order_id,payment_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(`r-${id}`, `o-${id}`, `p-${id}`, `m-${id}`, `k-${id}`, `s-${id}`, "image/png", 10, at, at);
}

const record = (id: string, patch: Record<string, unknown> = {}) => ({ orderNumber: `SIM-${id}`, tracking: `VPL2611000${id}`, net: 300, dispatchDate: "2026-11-11", sheet: "11-11-26", row: 1 + Number(id), matchClass: "CORROBORATED_UNIQUE", ...patch });
const snapshot = (id: string) => sqlite.prepare(snapshotSql([`SIM-${id}`])).get() as Record<string, unknown> | undefined;
const order = (id: string) => ({ ...sqlite.prepare("SELECT o.state,o.payment_status,p.review_state,p.approved_amount,d.status AS cod_status FROM orders o LEFT JOIN payments p ON p.order_id=o.id LEFT JOIN cod_order_details d ON d.order_id=o.id WHERE o.id=?").get(`o-${id}`) });

/** Runs statements the way a D1 batch does: all or nothing. */
function batch(statements: string[]) {
  sqlite.exec("BEGIN");
  try { for (const sql of statements) sqlite.exec(sql); sqlite.exec("COMMIT"); } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
}
function settle(id: string, patch: Record<string, unknown> = {}) {
  const item = record(id, patch), found = snapshot(id);
  const plan = planSettlement(item, found, "2026-12-13");
  if (plan.decision === "SETTLE") batch(settlementSql(item, found!, plan, context));
  return plan;
}

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  seeded = 0;
});

describe("historical RCV settlement", () => {
  it("derives gross from the verified tariff and estimates the payment date as dispatch plus three days", () => {
    expect(commissionFor(300)).toBe(75);
    expect(commissionFor(0)).toBeNull();
    expect(addDays("2026-11-28", 3)).toBe("2026-12-01");
    seed("1");
    expect(planSettlement(record("1"), snapshot("1"), "2026-12-13")).toMatchObject({ decision: "SETTLE", gross: 375, commission: 75, grossBasis: "COD_QUOTE", paymentDate: "2026-11-14", paymentDateBasis: "ESTIMATED" });
    expect(planSettlement(record("1", { receiptDate: "2026-11-20" }), snapshot("1"), "2026-12-13")).toMatchObject({ paymentDate: "2026-11-20", paymentDateBasis: "ACTUAL" });
  });

  it("settles a COD order without creating any money-order, delivery or dispatch record", () => {
    seed("1");
    expect(settle("1").decision).toBe("SETTLE");
    expect(order("1")).toEqual({ state: "PAID", payment_status: "PAID", review_state: "COD_PAID", approved_amount: 375, cod_status: "PAID" });
    expect(sqlite.prepare("SELECT net_received_pkr,gross_pkr,payment_date,payment_date_basis,prior_state FROM historical_rcv_settlements").get()).toMatchObject({ net_received_pkr: 300, gross_pkr: 375, payment_date: "2026-11-14", payment_date_basis: "ESTIMATED", prior_state: "COD_PENDING" });
    for (const table of ["cod_mo_receipts", "cod_mo_settlements", "cod_historical_mo_receipts", "outbox_jobs", "capi_events"]) expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toMatchObject({ n: 0 });
    expect(sqlite.prepare("SELECT dimension FROM historical_owner_confirmations").all()).toEqual([expect.objectContaining({ dimension: "PAYMENT" })]);
    expect(() => sqlite.exec("UPDATE orders SET state='PACKING' WHERE id='o-1'")).toThrow(/LOCKED|INVALID/);
    expect(() => sqlite.exec("UPDATE historical_rcv_settlements SET net_received_pkr=1")).toThrow(/IMMUTABLE/);
  });

  it("settles an order that has no COD record, leaving its payment row untouched", () => {
    seed("1", { cod: false });
    expect(settle("1")).toMatchObject({ decision: "SETTLE", gross: 375, grossBasis: "ORDER_PRICE_PLUS_COD_FEE" });
    expect(order("1")).toEqual({ state: "PAID", payment_status: "PAID", review_state: "PENDING", approved_amount: null, cod_status: null });
  });

  it("is idempotent", () => {
    seed("1");
    const item = record("1"), found = snapshot("1");
    const plan = planSettlement(item, found, "2026-12-13");
    batch(settlementSql(item, found!, plan, context));
    batch(settlementSql(item, found!, plan, { ...context, batchId: "batch-2" }));
    expect(planSettlement(item, snapshot("1"), "2026-12-13").decision).toBe("ALREADY_SETTLED");
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM historical_rcv_settlements").get()).toMatchObject({ n: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='COD_HISTORICAL_RCV_SETTLED'").get()).toMatchObject({ n: 1 });
  });

  it("holds anything that does not reconcile", () => {
    seed("1"); seed("2", { receipt: true, cod: false }); seed("3", { state: "CANCELLED", paymentStatus: "CANCELLED", cod: false });
    expect(settle("1", { net: 250 }).decision).toBe("AMOUNT_INCONSISTENT");
    expect(settle("1", { matchClass: "PHONE_ONLY" }).decision).toBe("MATCH_NOT_UNIQUE");
    expect(settle("1", { dispatchDate: "2026-12-12" }).decision).toBe("PAYMENT_DATE_IN_FUTURE");
    expect(settle("2").decision).toBe("ADVANCE_PROOF_ON_FILE");
    expect(settle("3").decision).toBe("STATE_NOT_OPEN");
    expect(planSettlement(record("1"), { ...snapshot("1")!, test_order: 1 }, "2026-12-13").decision).toBe("TEST_OR_HELD");
    expect(planSettlement(record("9"), snapshot("9"), "2026-12-13").decision).toBe("ORDER_NOT_FOUND");
    expect(order("1").state).toBe("COD_PENDING");
  });

  it("is enforced by the database, and rolls the whole batch back", () => {
    seed("1"); seed("2");
    const item = record("1"), found = snapshot("1");
    const plan = planSettlement(item, found, "2026-12-13");
    expect(() => batch(settlementSql({ ...item, net: 250 }, found!, { ...plan, gross: 325 }, context))).toThrow(/NOT_ALLOWED/);
    expect(() => batch(settlementSql(item, found!, { ...plan, paymentDate: "2026-11-20" }, context))).toThrow(/CHECK/);
    expect(order("1")).toMatchObject({ state: "COD_PENDING", cod_status: "COD_PENDING" });
    settle("1");
    expect(() => settle("2", { tracking: item.tracking })).toThrow(/UNIQUE/);
    expect(order("2")).toMatchObject({ state: "COD_PENDING", cod_status: "COD_PENDING" });
    // The ordinary money-order guards are unchanged for orders outside the ledger.
    expect(() => sqlite.exec("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id='o-2'")).toThrow(/COD_/);
    expect(() => sqlite.exec("UPDATE cod_order_details SET status='PAID' WHERE order_id='o-2'")).toThrow(/COD_/);
  });

  it("never offers a settled order to the conversion sender", async () => {
    seed("1"); seed("2");
    for (const id of ["1", "2"]) sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) SELECT wa_id,'FIRST',?,'ad',?,? FROM customers WHERE id=?").run(`clid-${id}`, `e-${id}`, "2026-11-10T09:00:00.000Z", `c-${id}`);
    const db = { prepare: (sql: string) => ({ bind: (...values: never[]) => ({ all: async () => ({ results: sqlite.prepare(sql).all(...values) }) }) }) } as unknown as CapiDb;
    const listed = async () => (await loadCapiOrders(db, "2026-01-01")).map((row) => row.order_id).sort();
    expect(await listed()).toEqual(["o-1", "o-2"]);
    settle("1");
    expect(await listed()).toEqual(["o-2"]);
  });
});

describe("GFS-COD-FINANCE-001", () => {
  // Order amount = province delivery, plus 250 when fertilizer was ordered. Product price is zero.
  it.each([
    ["Punjab, seeds", 250, 300], ["Punjab, fertilizer", 500, 550],
    ["Sindh, seeds", 300, 350], ["Sindh, fertilizer", 550, 600],
    ["Balochistan, seeds", 350, 400], ["Balochistan, fertilizer", 600, 650],
  ])("%s: the COD fee is added once and the commission taken off", (_name, amount, rcv) => {
    const unquoted = { cod_total: null, total_payable: amount }, quoted = { cod_total: amount + 125, total_payable: amount };
    for (const order of [unquoted, quoted]) {
      expect(grossCodPkr(order)).toBe(amount + 125);
      expect(expectedRcvPkr(order)).toBe(rcv);
      expect(expectedRcvPkr(order)).toBe(grossCodPkr(order) - 75);
    }
  });

  it("holds partial, excess and double-charged amounts", () => {
    seed("1"); seed("2", { cod: false });
    for (const id of ["1", "2"]) {
      for (const net of [250, 299, 301, 350, 425]) expect(planSettlement(record(id, { net }), snapshot(id), "2026-12-13").decision).toBe("AMOUNT_INCONSISTENT");
      expect(planSettlement(record(id), snapshot(id), "2026-12-13")).toMatchObject({ decision: "SETTLE", gross: 375 });
    }
  });

  it("records the fee adjustment beside the order, never on it", () => {
    seed("1", { cod: false }); settle("1");
    expect(sqlite.prepare("SELECT total_payable,delivery_fee FROM orders WHERE id='o-1'").get()).toMatchObject({ total_payable: 250, delivery_fee: 250 });
    expect(sqlite.prepare("SELECT gross_pkr,commission_pkr,net_received_pkr,gross_basis FROM historical_rcv_settlements").get()).toMatchObject({ gross_pkr: 375, commission_pkr: 75, net_received_pkr: 300, gross_basis: "ORDER_PRICE_PLUS_COD_FEE" });
  });
});
