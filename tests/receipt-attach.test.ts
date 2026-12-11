// GFS-RECEIPT-INGESTION-001 (Task107): the operator attaches a retained receipt to one eligible order; nothing is marked paid.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";

type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[] }>; run: () => Promise<{ meta: { changes: number } }> };
function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } })
  });
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: async (items: Statement[]) => { const out = []; for (const item of items) out.push(await item.run()); return out; } } };
}
const origin = "https://admin.example.test";
const auth = { "cf-access-authenticated-user-email": "admin@example.test" };

function seed(sqlite: DatabaseSync, number: string, options: { wa?: string; method?: string | null; cod?: boolean; state?: string } = {}) {
  const now = "2026-12-11T07:00:00.000Z";
  const customer = `c-${number}`;
  sqlite.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES(?,'Synthetic','1 Street','Park','City','03000000000',?,?,?,?,?)").run(customer, `p-${number}`, `h-${number}`, options.wa ?? "923000000001", now, now);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES(?,?,?,'SYNTHETIC',1,0,250,250,?,'PENDING',?,?)").run(`o-${number}`, number, customer, options.state ?? "PAYMENT_PENDING", now, now);
  sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,created_at,updated_at) VALUES(?,?,?,250,'PENDING',?,?)").run(`p-${number}`, `o-${number}`, options.method === undefined ? "JAZZCASH" : options.method, now, now);
  if (options.cod) sqlite.exec(`UPDATE orders SET state='COD_PENDING',payment_status='COD_PENDING' WHERE id='o-${number}'`);
}
function retained(sqlite: DatabaseSync, id: string, wa = "923000000001", sha = "a".repeat(64)) {
  sqlite.prepare("INSERT INTO unmatched_payment_receipts(id,event_id_hash,wa_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,reason,conflict,status,created_at) VALUES(?,?,?,?,?,?,'application/pdf',10,'NO_ELIGIBLE_PAYMENT_ORDER','AMBIGUOUS_ORDERS','OPEN','2026-12-11T07:33:00.000Z')").run(id, `e-${id}`.padEnd(64, "0"), wa, `media-${id}`, `receipts/UNMATCHED/${id}`, sha);
}
async function attach(db: unknown, id: string, orderNumber: string, confirmation = orderNumber) {
  const env = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
  const csrf = await app.fetch(new Request(`${origin}/api/csrf`, { headers: auth }), env);
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  const cookie = csrf.headers.get("set-cookie")!.split(";", 1)[0];
  const response = await app.fetch(new Request(`${origin}/api/unmatched-receipts/${id}/attach`, { method: "POST", headers: { ...auth, origin, cookie, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ orderNumber, confirmation }) }), env);
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
const count = (sqlite: DatabaseSync, sql: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get() as { n: number }).n);

describe("Task107 attach a retained receipt to an order", () => {
  it("attaches once to the sender's Advance order, moves it to payment review, marks nothing paid and audits", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-ATT-A"); retained(sqlite, "u1");
    const result = await attach(db, "u1", "FS-TEST-ATT-A");
    expect(result).toMatchObject({ status: 200, body: { ok: true, state: "PAYMENT_REVIEW", paid: false } });
    expect(sqlite.prepare("SELECT o.state,o.payment_status,p.review_state,p.approved_amount FROM orders o JOIN payments p ON p.order_id=o.id").get()).toEqual({ state: "PAYMENT_REVIEW", payment_status: "PENDING", review_state: "REVIEW", approved_amount: null });
    expect(sqlite.prepare("SELECT status,candidate_order_id FROM unmatched_payment_receipts").get()).toEqual({ status: "ATTACHED", candidate_order_id: "o-FS-TEST-ATT-A" });
    expect(count(sqlite, "payment_receipts")).toBe(1);
    expect(count(sqlite, "audit_log WHERE action='RECEIPT_ATTACHED_BY_OPERATOR'")).toBe(1);
    expect((await attach(db, "u1", "FS-TEST-ATT-A")).status).toBe(409);
    expect(count(sqlite, "payment_receipts")).toBe(1);
  });
  it("refuses another sender's order, a COD order, an order without an Advance method and a wrong confirmation", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-ATT-OTHER", { wa: "923000000009" });
    seed(sqlite, "FS-TEST-ATT-COD", { wa: "923000000002", cod: true });
    seed(sqlite, "FS-TEST-ATT-NOMETHOD", { wa: "923000000003", method: null });
    retained(sqlite, "u2", "923000000001", "d".repeat(64));
    retained(sqlite, "u2b", "923000000002", "e".repeat(64));
    retained(sqlite, "u2c", "923000000003", "f".repeat(64));
    expect((await attach(db, "u2", "FS-TEST-ATT-OTHER")).status).toBe(409);
    expect((await attach(db, "u2b", "FS-TEST-ATT-COD")).status).toBe(409);
    expect((await attach(db, "u2c", "FS-TEST-ATT-NOMETHOD")).status).toBe(409);
    expect((await attach(db, "u2", "FS-TEST-ATT-OTHER", "wrong")).status).toBe(400);
    expect(count(sqlite, "payment_receipts")).toBe(0);
    expect(count(sqlite, "unmatched_payment_receipts WHERE status='OPEN'")).toBe(3);
    expect(count(sqlite, "orders WHERE state='PAYMENT_REVIEW'")).toBe(0);
  });
  it("refuses a file already attached to any order (same bytes) and a held test order", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-ATT-1"); seed(sqlite, "FS-TEST-ATT-2", { wa: "923000000002" });
    retained(sqlite, "u3", "923000000001", "b".repeat(64));
    expect((await attach(db, "u3", "FS-TEST-ATT-1")).status).toBe(200);
    retained(sqlite, "u4", "923000000002", "b".repeat(64));
    expect((await attach(db, "u4", "FS-TEST-ATT-2")).status).toBe(409);
    sqlite.exec("UPDATE orders SET financial_fulfillment_hold=1,test_order=1,financial_fulfillment_hold_reason='RECIPIENT_SCOPED_TEST_ORDER' WHERE order_number='FS-TEST-ATT-2'");
    retained(sqlite, "u5", "923000000002", "c".repeat(64));
    expect((await attach(db, "u5", "FS-TEST-ATT-2")).status).toBe(409);
  });
});
