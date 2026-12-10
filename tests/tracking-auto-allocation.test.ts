// Task087 (synthetic): GFS-ARTICLE-NUMBER-001 automatic internal VPL/RGL allocation at COD confirmation or verified payment.
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { d1Changes } from "./helpers/d1-changes.js";
import { allocatePendingTrackingReferences, autoAllocateTrackingReference } from "../packages/core/src/tracking-allocation";

let sqlite: DatabaseSync;
let db: D1Database;
const FROM = "2026-12-10T00:00:00.000Z";
const now = new Date("2026-12-10T08:00:00.000Z");

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE cod_schema_migrations(version TEXT PRIMARY KEY,applied_at TEXT);
    CREATE TABLE customers(id TEXT,full_name TEXT,delivery_address TEXT,city TEXT);
    CREATE TABLE orders(id TEXT PRIMARY KEY,order_number TEXT,customer_id TEXT,state TEXT,payment_status TEXT,total_payable INTEGER,archived_at TEXT,cancelled_at TEXT,test_order INTEGER DEFAULT 0,financial_fulfillment_hold INTEGER DEFAULT 0,created_at TEXT,updated_at TEXT);
    CREATE TABLE cod_order_details(order_id TEXT,status TEXT,quoted_total_pkr INTEGER,test_hold INTEGER);
    CREATE TABLE payments(id TEXT,order_id TEXT,review_state TEXT,expected_amount INTEGER,approved_amount INTEGER,approved_at TEXT);
    CREATE TABLE payment_receipts(order_id TEXT,payment_id TEXT,r2_object_key TEXT,sha256 TEXT);
    CREATE TABLE audit_log(id TEXT,action TEXT,actor_type TEXT,actor_id TEXT,entity_type TEXT,entity_id TEXT,correlation_id TEXT,metadata_json TEXT,created_at TEXT);`);
  sqlite.exec(readFileSync("migrations/0054_internal_tracking_references.sql", "utf8"));
  sqlite.exec("INSERT INTO customers VALUES('c','Synthetic Name','Synthetic Address','Synthetic City')");
  const prepare = (sql: string, args: unknown[] = []): unknown => ({
    bind: (...next: unknown[]) => prepare(sql, next),
    first: async () => sqlite.prepare(sql).get(...args as SQLInputValue[]) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args as SQLInputValue[]) }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...args as SQLInputValue[])) } }),
  });
  let queue: Promise<unknown> = Promise.resolve();
  db = {
    prepare,
    batch: (statements: Array<{ run(): Promise<unknown> }>) => {
      const next = queue.then(async () => {
        sqlite.exec("BEGIN");
        try { const out = []; for (const statement of statements) out.push(await statement.run()); sqlite.exec("COMMIT"); return out; } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
      });
      queue = next.catch(() => undefined);
      return next;
    },
  } as unknown as D1Database;
});

function codOrder(id: string, options: { confirmed?: boolean; createdAt?: string; hold?: number; consentSource?: string } = {}) {
  const created = options.createdAt ?? "2026-12-10T01:00:00.000Z";
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,state,payment_status,total_payable,financial_fulfillment_hold,created_at,updated_at) VALUES(?,?,'c','COD_PENDING','COD_PENDING',250,?,?,?)").run(id, `SYN-${id}`, options.hold ?? 0, created, created);
  sqlite.prepare("INSERT INTO cod_order_details VALUES(?,'COD_PENDING',375,0)").run(id);
  if (options.confirmed !== false) sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,metadata_json,created_at) VALUES(?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',?,?,?)").run(`a-${id}`, id, JSON.stringify({ totalPkr: 375, ...(options.consentSource ? { consentSource: options.consentSource } : {}) }), created);
}

function advanceOrder(id: string) {
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,state,payment_status,total_payable,created_at,updated_at) VALUES(?,?,'c','PAID','PAID',250,?,?)").run(id, `SYN-${id}`, "2026-12-10T02:00:00.000Z", "2026-12-10T02:00:00.000Z");
  sqlite.prepare("INSERT INTO payments VALUES(?,?,'APPROVED',250,250,'2026-12-10T02:00:00.000Z')").run(`p-${id}`, id);
  sqlite.prepare("INSERT INTO payment_receipts VALUES(?,?,'synthetic-key','synthetic-hash')").run(id, `p-${id}`);
  sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,metadata_json,created_at) VALUES(?,'PAYMENT_APPROVED','ADMIN','PAYMENT',?,?,?)").run(`a-${id}`, `p-${id}`, JSON.stringify({ orderId: id, amountPkr: 250, settlementEvidenceRef: "SYNTHETIC", transactionReferenceHash: "SYNTHETIC" }), "2026-12-10T02:00:00.000Z");
}

const references = () => sqlite.prepare("SELECT order_id,reference FROM tracking_references ORDER BY reference").all();

describe("Task087 automatic VPL/RGL allocation", () => {
  it("allocates once per confirmed COD (including an authorized fallback) and verified advance order, with an audit and no postal booking", async () => {
    codOrder("cod-1");
    codOrder("cod-fallback", { consentSource: "COD_FALLBACK_AUTHORIZATION" });
    advanceOrder("adv-1");
    expect(await allocatePendingTrackingReferences(db, { fromIso: FROM, actor: "SYSTEM:AUTO_ALLOCATION", now })).toEqual({ allocated: 3, skipped: 0 });
    expect(references()).toEqual([
      { order_id: "adv-1", reference: "GFS-RGL-2612-0001" },
      { order_id: "cod-1", reference: "GFS-VPL-2612-0001" },
      { order_id: "cod-fallback", reference: "GFS-VPL-2612-0002" }
    ]);
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='TRACKING_REFERENCE_ALLOCATED' AND json_extract(metadata_json,'$.postalBooking')=0").get()).toEqual({ n: 3 });
    expect(await allocatePendingTrackingReferences(db, { fromIso: FROM, actor: "SYSTEM:AUTO_ALLOCATION", now })).toEqual({ allocated: 0, skipped: 0 });
    expect(() => sqlite.prepare("UPDATE tracking_references SET reference='X'").run()).toThrow(/IMMUTABLE/);
  });

  it("never renumbers historical orders, unconfirmed COD or held orders", async () => {
    codOrder("old", { createdAt: "2026-12-09T23:59:59.000Z" });
    codOrder("unconfirmed", { confirmed: false });
    codOrder("held", { hold: 1 });
    expect(await allocatePendingTrackingReferences(db, { fromIso: FROM, actor: "SYSTEM:AUTO_ALLOCATION", now })).toEqual({ allocated: 0, skipped: 2 });
    expect(references()).toEqual([]);
    expect(await allocatePendingTrackingReferences(db, { fromIso: "not-a-date", actor: "SYSTEM", now })).toEqual({ allocated: 0, skipped: 0 });
  });

  it("rolls the sequence over on the Pakistan month and keeps concurrent runs collision-free", async () => {
    codOrder("dec");
    await autoAllocateTrackingReference(db, "dec", "SYSTEM", new Date("2026-12-31T18:59:00.000Z"));
    codOrder("jan-1"); codOrder("jan-2"); codOrder("jan-3");
    const january = new Date("2026-12-31T19:00:00.000Z"); // 00:00 on 1 January in Pakistan
    const results = await Promise.all(["jan-1", "jan-2", "jan-3", "jan-1"].map((id) => autoAllocateTrackingReference(db, id, "SYSTEM", january)));
    expect(results.filter((result) => result.status === "ALLOCATED")).toHaveLength(3);
    expect(results.filter((result) => result.status === "EXISTING")).toHaveLength(1);
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='TRACKING_REFERENCE_ALLOCATED' AND entity_id='jan-1'").get()).toEqual({ n: 1 });
    expect(references()).toEqual([
      { order_id: "jan-1", reference: "GFS-VPL-2701-0001" },
      { order_id: "jan-2", reference: "GFS-VPL-2701-0002" },
      { order_id: "jan-3", reference: "GFS-VPL-2701-0003" },
      { order_id: "dec", reference: "GFS-VPL-2612-0001" }
    ].sort((a, b) => a.reference.localeCompare(b.reference)));
  });

  it("reports the sequence as exhausted at 9999 instead of reusing or overflowing", async () => {
    sqlite.prepare("INSERT INTO tracking_reference_sequences(prefix,month,next_sequence) VALUES('VPL','2612',10000)").run();
    codOrder("over");
    expect(await autoAllocateTrackingReference(db, "over", "SYSTEM", now)).toEqual({ status: "SEQUENCE_EXHAUSTED" });
    expect(references()).toEqual([]);
  });

  it("does nothing on a schema without migration 0054", async () => {
    sqlite.exec("DELETE FROM cod_schema_migrations");
    codOrder("cod-1");
    expect(await allocatePendingTrackingReferences(db, { fromIso: FROM, actor: "SYSTEM", now })).toEqual({ allocated: 0, skipped: 0 });
  });
});
