import { d1Changes } from "./helpers/d1-changes.js";
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { adminSqlContracts } from "../apps/admin/src/index";

const TRACKING_ELIGIBILITY_SQL = adminSqlContracts().trackingEligibility;
import { allocateTrackingReference, type TrackingPrefix } from "../apps/admin/src/tracking-allocator";

let sqlite: DatabaseSync;
let db: D1Database;
const now = new Date("2026-12-08T06:00:00.000Z");

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE cod_schema_migrations(version TEXT PRIMARY KEY,applied_at TEXT);
    CREATE TABLE customers(id TEXT,full_name TEXT,delivery_address TEXT,city TEXT);
    CREATE TABLE orders(id TEXT PRIMARY KEY,customer_id TEXT,state TEXT,payment_status TEXT,total_payable INTEGER,archived_at TEXT,cancelled_at TEXT,test_order INTEGER DEFAULT 0,financial_fulfillment_hold INTEGER DEFAULT 0);
    CREATE TABLE cod_order_details(order_id TEXT,status TEXT,quoted_total_pkr INTEGER,test_hold INTEGER);
    CREATE TABLE payments(id TEXT,order_id TEXT,review_state TEXT,expected_amount INTEGER,approved_amount INTEGER,approved_at TEXT);
    CREATE TABLE payment_receipts(order_id TEXT,payment_id TEXT,r2_object_key TEXT,sha256 TEXT);
    CREATE TABLE audit_log(entity_type TEXT,entity_id TEXT,actor_type TEXT,action TEXT,metadata_json TEXT);`);
  sqlite.exec(readFileSync("migrations/0054_internal_tracking_references.sql", "utf8"));
  sqlite.exec("INSERT INTO customers VALUES('c','Synthetic Name','Synthetic Address','Synthetic City')");
  const prepare = (sql: string, args: unknown[] = []): unknown => ({
    bind: (...next: unknown[]) => prepare(sql, next),
    first: async () => sqlite.prepare(sql).get(...args as SQLInputValue[]) ?? null,
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...args as SQLInputValue[])) } }),
  });
  let queue: Promise<unknown> = Promise.resolve();
  db = {
    prepare,
    batch: (statements: Array<{ run(): Promise<unknown> }>) => {
      const next = queue.then(async () => {
        sqlite.exec("BEGIN");
        try {
          for (const statement of statements) await statement.run();
          sqlite.exec("COMMIT");
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      });
      queue = next.catch(() => undefined);
      return next;
    },
  } as unknown as D1Database;
});

function codOrder(id: string, options: { confirmed?: boolean; hold?: number; state?: string } = {}) {
  sqlite.prepare("INSERT INTO orders(id,customer_id,state,payment_status,total_payable,financial_fulfillment_hold) VALUES(?,'c',?,'COD_PENDING',500,?)").run(id, options.state ?? "COD_PENDING", options.hold ?? 0);
  sqlite.prepare("INSERT INTO cod_order_details VALUES(?,'COD_PENDING',625,0)").run(id);
  if (options.confirmed !== false) sqlite.prepare("INSERT INTO audit_log VALUES('ORDER',?,'CUSTOMER','COD_ORDER_CONFIRMED',?)").run(id, JSON.stringify({ totalPkr: 625 }));
}

function advanceOrder(id: string, audited = true) {
  sqlite.prepare("INSERT INTO orders(id,customer_id,state,payment_status,total_payable) VALUES(?,'c','PAID','PAID',500)").run(id);
  sqlite.prepare("INSERT INTO payments VALUES(?,?,'APPROVED',500,500,'2026-12-01T00:00:00.000Z')").run(`p-${id}`, id);
  sqlite.prepare("INSERT INTO payment_receipts VALUES(?,?,'synthetic-key','synthetic-hash')").run(id, `p-${id}`);
  if (audited) sqlite.prepare("INSERT INTO audit_log VALUES('PAYMENT',?,'ADMIN','PAYMENT_APPROVED',?)").run(`p-${id}`, JSON.stringify({ orderId: id, amountPkr: 500, settlementEvidenceRef: "SIMULATED", transactionReferenceHash: "SIMULATED" }));
}

const allocate = (orderId: string, prefix: TrackingPrefix, at = now) =>
  allocateTrackingReference(db, { orderId, prefix, actor: "admin@example.test", eligibilitySql: TRACKING_ELIGIBILITY_SQL[prefix], now: at });

describe("S5 internal tracking reference allocation (ALLOC01-09)", () => {
  it("numbers VPL and RGL separately and replays the same reference", async () => {
    codOrder("cod-1");
    codOrder("cod-2");
    advanceOrder("adv-1");
    expect(await allocate("cod-1", "VPL")).toEqual({ status: "ALLOCATED", reference: "GFS-VPL-2612-0001" });
    expect(await allocate("cod-2", "VPL")).toEqual({ status: "ALLOCATED", reference: "GFS-VPL-2612-0002" });
    expect(await allocate("adv-1", "RGL")).toEqual({ status: "ALLOCATED", reference: "GFS-RGL-2612-0001" });
    expect(await allocate("cod-1", "VPL")).toEqual({ status: "EXISTING", reference: "GFS-VPL-2612-0001" });
    expect(await allocate("cod-1", "RGL")).toEqual({ status: "NOT_ELIGIBLE" });
  });

  it("rolls the month over on Karachi time", async () => {
    codOrder("cod-1");
    codOrder("cod-2");
    expect(await allocate("cod-1", "VPL", new Date("2026-12-31T18:59:59.000Z"))).toMatchObject({ reference: "GFS-VPL-2612-0001" });
    expect(await allocate("cod-2", "VPL", new Date("2026-12-31T19:00:00.000Z"))).toMatchObject({ reference: "GFS-VPL-2701-0001" });
  });

  it("gives concurrent requests unique numbers and one number per order", async () => {
    for (const id of ["a", "b", "c"]) codOrder(id);
    const results = await Promise.all(["a", "b", "c", "a"].map((id) => allocate(id, "VPL")));
    const references = results.map((result) => "reference" in result ? result.reference : result.status);
    expect(new Set(references.slice(0, 3)).size).toBe(3);
    expect(references[3]).toBe(references[0]);
    expect(sqlite.prepare("SELECT next_sequence FROM tracking_reference_sequences").get()).toEqual({ next_sequence: 4 });
  });

  it("stops at 9999 without wrapping", async () => {
    codOrder("last");
    codOrder("over");
    sqlite.exec("INSERT INTO tracking_reference_sequences VALUES('VPL','2612',9999)");
    expect(await allocate("last", "VPL")).toMatchObject({ reference: "GFS-VPL-2612-9999" });
    expect(await allocate("over", "VPL")).toEqual({ status: "SEQUENCE_EXHAUSTED" });
  });

  it("consumes nothing for unconfirmed, held, unaudited or wrong-state orders", async () => {
    codOrder("unconfirmed", { confirmed: false });
    codOrder("held", { hold: 1 });
    codOrder("cancelled", { state: "CANCELLED" });
    advanceOrder("unaudited", false);
    for (const [id, prefix] of [["unconfirmed", "VPL"], ["held", "VPL"], ["cancelled", "VPL"], ["unaudited", "RGL"], ["missing", "VPL"]] as const) {
      expect(await allocate(id, prefix)).toEqual({ status: "NOT_ELIGIBLE" });
    }
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM tracking_reference_sequences").get()).toEqual({ n: 0 });
  });

  it("never changes or deletes an issued reference", async () => {
    codOrder("cod-1");
    await allocate("cod-1", "VPL");
    expect(() => sqlite.exec("UPDATE tracking_references SET reference='GFS-VPL-2612-9999'")).toThrow(/TRACKING_REFERENCE_IMMUTABLE/);
    expect(() => sqlite.exec("DELETE FROM tracking_references")).toThrow(/TRACKING_REFERENCE_IMMUTABLE/);
  });
});
