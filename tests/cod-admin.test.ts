import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codReferenceHmac, customerTransactionReferenceHash } from "@gfs/core";
import app from "../apps/admin/src/index";

const hmacKey = "synthetic-admin-cod-hmac-key-v1-2026-synthetic";
const auth = { "cf-access-authenticated-user-email": "admin@example.test" };

class D1Adapter {
  private pending: Promise<unknown> = Promise.resolve();
  beforeBatch?: () => void;
  constructor(readonly sqlite: DatabaseSync) {}

  prepare(sql: string): D1PreparedStatement {
    return this.prepareBound(sql, []);
  }

  private prepareBound(sql: string, args: unknown[]): D1PreparedStatement {
    return {
      bind: (...values: unknown[]) => this.prepareBound(sql, values),
      first: async <T>() => this.sqlite.prepare(sql).get(...args as SQLInputValue[]) as T ?? null,
      all: async <T>() => ({ results: this.sqlite.prepare(sql).all(...args as SQLInputValue[]) as T[] }),
      run: async () => ({ meta: { changes: Number(this.sqlite.prepare(sql).run(...args as SQLInputValue[]).changes) } })
    } as unknown as D1PreparedStatement;
  }

  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const result = this.pending.then(() => this.executeBatch<T>(statements));
    this.pending = result.catch(() => undefined);
    return result;
  }

  private async executeBatch<T>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = [];
    this.beforeBatch?.();
    this.beforeBatch = undefined;
    this.sqlite.exec("BEGIN");
    try {
      for (const statement of statements) results.push({ meta: (await (statement as unknown as { run(): Promise<{ meta: { changes: number } }> }).run()).meta } as D1Result<T>);
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

let sqlite: DatabaseSync;
let db: D1Adapter;
const env = (key: string | undefined = hmacKey, capi = "false", events?: unknown) => ({ DB: db as unknown as D1Database, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", RECOVERY_MODE: "false", COD_REFERENCE_HMAC_KEY: key, META_CAPI_ENABLED: capi, EVENTS: events }) as never;

async function csrf() {
  const response = await app.fetch(new Request("https://admin.example.test/api/csrf", { headers: auth }), env());
  const body = await response.json() as { csrfToken: string };
  return { token: body.csrfToken, cookie: response.headers.get("set-cookie")!.split(";", 1)[0] };
}

function mutationHeaders(session: { token: string; cookie: string }) {
  return { ...auth, origin: "https://admin.example.test", cookie: session.cookie, "x-csrf-token": session.token, "content-type": "application/json" };
}

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE admin_safe_candidate_identity(id INTEGER PRIMARY KEY CHECK(id=1),candidate_id TEXT NOT NULL CHECK(candidate_id='GFS-ADMIN-SAFE-016'),database_id TEXT NOT NULL CHECK(database_id='a9d031fc-72b1-40b2-9f66-b67faff18762'),schema_version INTEGER NOT NULL CHECK(schema_version=48));
    INSERT INTO admin_safe_candidate_identity VALUES(1,'GFS-ADMIN-SAFE-016','a9d031fc-72b1-40b2-9f66-b67faff18762',48);
    CREATE TABLE orders(id TEXT PRIMARY KEY,order_number TEXT NOT NULL,customer_id TEXT,state TEXT NOT NULL,payment_status TEXT NOT NULL,total_payable INTEGER NOT NULL,archived_at TEXT,updated_at TEXT);
    CREATE TABLE payments(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,method TEXT,expected_amount INTEGER NOT NULL,review_state TEXT NOT NULL,approved_amount INTEGER,approved_by TEXT,approved_at TEXT,customer_transaction_reference TEXT,updated_at TEXT);
    CREATE TABLE payment_receipts(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,payment_id TEXT NOT NULL,r2_object_key TEXT,sha256 TEXT);
    CREATE TABLE customers(id TEXT PRIMARY KEY);
    CREATE TABLE meta_attribution(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,ctwa_clid TEXT);
    CREATE TABLE payment_methods(method TEXT PRIMARY KEY,enabled INTEGER NOT NULL,qr_owner_verified INTEGER NOT NULL,qr_r2_key TEXT NOT NULL,qr_sha256 TEXT NOT NULL);
    CREATE TABLE payment_qr_assets(method TEXT NOT NULL,derivative_r2_key TEXT NOT NULL,derivative_sha256 TEXT NOT NULL,active INTEGER NOT NULL,decoder_agreement INTEGER NOT NULL,payload_match INTEGER NOT NULL,scan_pass INTEGER NOT NULL,independent_ownership_verified INTEGER NOT NULL,independent_evidence_ref TEXT NOT NULL,PRIMARY KEY(method,derivative_r2_key));
    CREATE TABLE capi_events(id TEXT PRIMARY KEY,event_id TEXT NOT NULL UNIQUE,event_name TEXT NOT NULL,order_id TEXT NOT NULL,customer_id TEXT NOT NULL,send_status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE outbox_jobs(id TEXT PRIMARY KEY,idempotency_key TEXT NOT NULL UNIQUE,kind TEXT NOT NULL,entity_id TEXT NOT NULL,payload_json TEXT NOT NULL,status TEXT NOT NULL,available_at TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE audit_log(id TEXT PRIMARY KEY,action TEXT,actor_type TEXT,actor_id TEXT,entity_type TEXT,entity_id TEXT,correlation_id TEXT,metadata_json TEXT,created_at TEXT);
  `);
  sqlite.exec(readFileSync("migrations/0027_payment_reference_uniqueness.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0029_normalize_legacy_payment_references.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0030_cod_v1_compat.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0047_cod_pakistan_post_mo.sql", "utf8"));
  db = new D1Adapter(sqlite);
});

afterEach(() => {
  sqlite.close();
  vi.useRealTimers();
});

// Independent synthetic settlement fixtures deliberately opt out at INSERT, never through an endpoint.
function seedCod(status = "COLLECTION_PENDING", hold = 0, snapshot = true, orderNumber = "SIM-GFS222-DO-NOT-SHIP") {
  const now = "2026-01-01T00:00:00.000Z";
  sqlite.prepare("INSERT INTO orders(id,order_number,state,payment_status,total_payable,updated_at) VALUES('order-1',?,?,'COD_PENDING',200,?)").run(orderNumber, status, now);
  sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,updated_at) VALUES('payment-1','order-1',NULL,200,'COD_PENDING',?)").run(now);
  sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,status,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,created_at,updated_at) VALUES('order-1',200,125,325,?,?,?,?,?,?,?)")
    .run(status, snapshot ? "synthetic-policy-revision" : null, snapshot ? "a".repeat(64) : null, snapshot ? "b".repeat(64) : null, hold, now, now);
}

async function post(path: string, body: Record<string, unknown>, session?: Awaited<ReturnType<typeof csrf>>, runtime = env()) {
  return app.fetch(new Request(`https://admin.example.test${path}`, { method: "POST", headers: mutationHeaders(session ?? await csrf()), body: JSON.stringify(body) }), runtime);
}

function reconcile(kind: string, evidenceReference = `SYNTHETIC-${kind.toUpperCase()}-EVIDENCE`, session?: Awaited<ReturnType<typeof csrf>>) {
  return post(`/api/orders/order-1/cod-${kind}`, { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, evidenceReference }, session);
}

function seedTIDPayment(paymentId: string, orderId: string, orderNumber: string, method: string, reference: string | null = null, expectedAmount = 2000) {
  const now = "2026-01-01T00:00:00.000Z";
  const qrKey = `synthetic/${method}/qr.png`;
  const qrSha = method === "BANK_TRANSFER" ? "a".repeat(64) : "b".repeat(64);
  sqlite.prepare("INSERT OR IGNORE INTO customers(id) VALUES(?)").run(`customer-${orderId}`);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,state,payment_status,total_payable,updated_at) VALUES(?,?,?,'PAYMENT_REVIEW','UNPAID',?,?)").run(orderId, orderNumber, `customer-${orderId}`, 2000, now);
  sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,customer_transaction_reference,updated_at) VALUES(?,?,?,?,'REVIEW',?,?)").run(paymentId, orderId, method, expectedAmount, reference, now);
  sqlite.prepare("INSERT INTO payment_receipts(id,order_id,payment_id,r2_object_key,sha256) VALUES(?,?,?,'synthetic/receipt.bin',?)").run(`receipt-${paymentId}`, orderId, paymentId, "c".repeat(64));
  sqlite.prepare("INSERT OR IGNORE INTO payment_methods(method,enabled,qr_owner_verified,qr_r2_key,qr_sha256) VALUES(?,1,1,?,?)").run(method, qrKey, qrSha);
  sqlite.prepare("INSERT OR IGNORE INTO payment_qr_assets(method,derivative_r2_key,derivative_sha256,active,decoder_agreement,payload_match,scan_pass,independent_ownership_verified,independent_evidence_ref) VALUES(?,?,?,1,1,1,1,1,?)").run(method, qrKey, qrSha, `SYNTHETIC-QR-EVIDENCE-${method}`);
}

function saveTID(paymentId: string, orderId: string, orderNumber: string, reference: string, session?: Awaited<ReturnType<typeof csrf>>) {
  return post(`/api/payments/${paymentId}/transaction-reference`, { orderId, confirmation: orderNumber, reference }, session);
}

function approveTID(paymentId: string, orderId: string, orderNumber: string, extra: Record<string, unknown> = {}, session?: Awaited<ReturnType<typeof csrf>>) {
  return post(`/api/payments/${paymentId}/approve`, { orderId, confirmation: orderNumber, settlementConfirmed: true, settlementEvidenceRef: "SYNTHETIC-CREDIT-RECORD-001", ...extra }, session);
}

describe("COD Admin configuration and reconciliation", () => {
  it("enables basic COD intake at PKR 125 without collection HMAC or remittance policy references", async () => {
    await expect(codReferenceHmac("SYNTHETIC-EVIDENCE", "short-key")).rejects.toThrow("COD_REFERENCE_HMAC_KEY_REQUIRED");
    const session = await csrf();
    const response = await app.fetch(new Request("https://admin.example.test/api/cod-configuration", { method: "POST", headers: mutationHeaders(session), body: JSON.stringify({ enabled: true, feePkr: 125, expectedRevision: "unconfigured" }) }), env(""));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, enabled: true, feePkr: 125 });
    expect(sqlite.prepare("SELECT enabled,fee_pkr,collection_policy_hash,remittance_policy_hash FROM cod_configuration WHERE id='default'").get()).toEqual({ enabled: 1, fee_pkr: 125, collection_policy_hash: null, remittance_policy_hash: null });
    const settlement = await app.fetch(new Request("https://admin.example.test/api/orders/order-1/cod-collection", { method: "POST", headers: mutationHeaders(session), body: JSON.stringify({ confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, evidenceReference: "SYNTHETIC-SETTLEMENT-EVIDENCE" }) }), env(""));
    expect(settlement.status).toBe(503);
    expect(await settlement.json()).toEqual({ error: "COD_REFERENCE_HMAC_KEY_REQUIRED" });
  });

  it("starts disabled with the additive PKR 125 default", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/api/cod-configuration", { headers: auth }), env());
    expect(await response.json()).toMatchObject({ enabled: false, feePkr: 125, collectionPolicyConfigured: false, remittancePolicyConfigured: false, revision: "unconfigured" });
  });

  it("requires the UI revision and admits only one concurrent config winner even at identical timestamps", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const session = await csrf();
    expect((await post("/api/cod-configuration", { enabled: false, feePkr: 125 }, session)).status).toBe(409);
    const body = { enabled: true, feePkr: 125, expectedRevision: "unconfigured" };
    const responses = await Promise.all([post("/api/cod-configuration", body, session), post("/api/cod-configuration", { ...body, enabled: false }, session)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const current = sqlite.prepare("SELECT revision,fee_pkr FROM cod_configuration").get() as { revision: string; fee_pkr: number };
    const audits = sqlite.prepare("SELECT id,metadata_json FROM audit_log WHERE action='COD_CONFIGURATION_UPDATED'").all() as { id: string; metadata_json: string }[];
    expect(audits).toHaveLength(1);
    expect(audits[0].id).toBe(current.revision);
    expect(JSON.parse(audits[0].metadata_json).feePkr).toBe(current.fee_pkr);
    expect((await post("/api/cod-configuration", body, session)).status).toBe(409);
    const previousAudit = audits[0];
    expect((await post("/api/cod-configuration", { enabled: false, feePkr: 125, expectedRevision: current.revision }, session)).status).toBe(200);
    expect(sqlite.prepare("SELECT id,metadata_json FROM audit_log WHERE id=?").get(previousAudit.id)).toEqual(previousAudit);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_CONFIGURATION_UPDATED'").get()).toEqual({ count: 2 });
    expect(sqlite.prepare("SELECT COUNT(DISTINCT created_at) AS count FROM audit_log WHERE action='COD_CONFIGURATION_UPDATED'").get()).toEqual({ count: 1 });
    const page = await (await app.fetch(new Request("https://admin.example.test/cod-settings", { headers: auth }), env())).text();
    expect(page).toContain("expectedRevision=d.revision");
    expect(page).toContain("COD collection fee: PKR 125");
    expect(page).not.toContain("remittance policy");
    expect(page).not.toContain("collectionPolicyReference");
  });

  it("preserves prior reconciliation hashes and settles historical COD after intake is disabled", async () => {
    const initial = await post("/api/cod-configuration", { enabled: true, feePkr: 125, collectionPolicyReference: "SYNTHETIC-OLD-COLLECTION", remittancePolicyReference: "SYNTHETIC-OLD-REMITTANCE", expectedRevision: "unconfigured" });
    const { revision } = await initial.json() as { revision: string };
    const original = sqlite.prepare("SELECT collection_policy_hash,remittance_policy_hash FROM cod_configuration").get();
    seedCod();
    const disabled = await post("/api/cod-configuration", { enabled: false, feePkr: 125, expectedRevision: revision });
    expect(disabled.status).toBe(200);
    expect(sqlite.prepare("SELECT collection_policy_hash,remittance_policy_hash FROM cod_configuration").get()).toEqual(original);
    const next = await disabled.json() as { revision: string };
    expect((await reconcile("collection")).status).toBe(200);
    expect((await post("/api/cod-configuration", { enabled: false, feePkr: 125, expectedRevision: next.revision })).status).toBe(200);
    expect((await reconcile("remittance")).status).toBe(200);
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders").get()).toEqual({ state: "PAID", payment_status: "PAID", total_payable: 200 });
    expect(sqlite.prepare("SELECT policy_revision,collection_policy_hash,remittance_policy_hash FROM cod_order_details").get()).toEqual({ policy_revision: "synthetic-policy-revision", collection_policy_hash: "a".repeat(64), remittance_policy_hash: "b".repeat(64) });
  });

  it("fails closed for historical COD without its immutable policy snapshot", async () => {
    seedCod("COLLECTION_PENDING", 0, false);
    expect(await (await reconcile("collection")).json()).toEqual({ error: "COD_POLICY_SNAPSHOT_REQUIRED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log").get()).toEqual({ count: 0 });
  });

  it("records exact persisted collection and remittance once when both kinds race", async () => {
    seedCod();
    const session = await csrf();
    const results = await Promise.all([reconcile("collection", "SYNTHETIC-COLLECTION-WINNER", session), reconcile("remittance", "SYNTHETIC-REMITTANCE-WINNER", session)]);
    expect(results.map((response) => response.status)).toEqual([200, 200]);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "PAID", payment_status: "PAID" });
    const audits = sqlite.prepare("SELECT id,metadata_json FROM audit_log WHERE action='COD_PAYMENT_RECONCILED'").all() as { id: string; metadata_json: string }[];
    expect(audits).toHaveLength(1);
    expect(audits[0].id).toBe("cod_paid_order-1");
    const detail = sqlite.prepare("SELECT collection_ref_hmac,remittance_ref_hmac FROM cod_order_details").get() as { collection_ref_hmac: string; remittance_ref_hmac: string };
    expect(JSON.parse(audits[0].metadata_json)).toEqual({ orderId: "order-1", amountPkr: 325, collectionReferenceHmac: detail.collection_ref_hmac, remittanceReferenceHmac: detail.remittance_ref_hmac, policyRevision: "synthetic-policy-revision" });
    expect((await reconcile("collection", "SYNTHETIC-COLLECTION-WINNER")).status).toBe(200);
    expect((await reconcile("remittance", "SYNTHETIC-REMITTANCE-WINNER")).status).toBe(200);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action LIKE 'COD_%RECONCILED'").get()).toEqual({ count: 3 });
  });

  it("does not let a losing same-kind reconciliation emit stale financial audit", async () => {
    seedCod();
    expect((await reconcile("collection")).status).toBe(200);
    const session = await csrf();
    const responses = await Promise.all([reconcile("remittance", "SYNTHETIC-REMITTANCE-A", session), reconcile("remittance", "SYNTHETIC-REMITTANCE-B", session)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_PAYMENT_RECONCILED'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_REMITTANCE_RECONCILED'").get()).toEqual({ count: 1 });
    const row = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='COD_PAYMENT_RECONCILED'").get() as { metadata_json: string };
    expect(JSON.parse(row.metadata_json).remittanceReferenceHmac).toBe((sqlite.prepare("SELECT remittance_ref_hmac FROM cod_order_details").get() as { remittance_ref_hmac: string }).remittance_ref_hmac);
  });

  it.each(["COD_REMITTANCE_RECONCILED", "COD_PAYMENT_RECONCILED"])("rolls back the whole exact-PAID path if %s audit fails", async (action) => {
    seedCod();
    expect((await reconcile("collection")).status).toBe(200);
    const order = sqlite.prepare("SELECT * FROM orders").get();
    const payment = sqlite.prepare("SELECT * FROM payments").get();
    const detail = sqlite.prepare("SELECT * FROM cod_order_details").get();
    sqlite.exec(`CREATE TRIGGER synthetic_financial_audit_failure BEFORE INSERT ON audit_log WHEN NEW.action='${action}' BEGIN SELECT RAISE(ABORT,'SYNTHETIC_AUDIT_FAILURE'); END;`);
    expect((await reconcile("remittance")).status).toBe(409);
    expect(sqlite.prepare("SELECT * FROM orders").get()).toEqual(order);
    expect(sqlite.prepare("SELECT * FROM payments").get()).toEqual(payment);
    expect(sqlite.prepare("SELECT * FROM cod_order_details").get()).toEqual(detail);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log").get()).toEqual({ count: 1 });
    sqlite.exec("DROP TRIGGER synthetic_financial_audit_failure");
    expect((await reconcile("remittance")).status).toBe(200);
  });

  it("cannot partially settle an ineligible payment", async () => {
    seedCod();
    expect((await reconcile("collection")).status).toBe(200);
    sqlite.exec("UPDATE payments SET expected_amount=999 WHERE id='payment-1'");
    expect((await reconcile("remittance")).status).toBe(409);
    expect(sqlite.prepare("SELECT status,remittance_ref_hmac FROM cod_order_details").get()).toEqual({ status: "COLLECTION_PENDING", remittance_ref_hmac: null });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log").get()).toEqual({ count: 1 });
  });

  it.each(["COD_PENDING", "PACKING", "DISPATCHED", "DELIVERED", "COLLECTION_PENDING"])("blocks all operational endpoints for held %s COD", async (state) => {
    seedCod(state, 1);
    const next = { COD_PENDING: "PACKING", PACKING: "DISPATCHED", DISPATCHED: "DELIVERED", DELIVERED: "COLLECTION_PENDING", COLLECTION_PENDING: "PAID" }[state];
    const session = await csrf();
    for (const [path, body] of [
      ["tracking", { trackingNumber: "SYNTHETIC-DO-NOT-SHIP" }],
      ["confirm", {}],
      ["transition", { from: state, to: next }],
      ["cod-collection", { amountPkr: 325, evidenceReference: "SYNTHETIC-COLLECTION" }],
      ["cod-remittance", { amountPkr: 325, evidenceReference: "SYNTHETIC-REMITTANCE" }]
    ] as const) {
      expect((await post(`/api/orders/order-1/${path}`, { confirmation: "SIM-GFS222-DO-NOT-SHIP", ...body }, session)).status, path).toBe(409);
    }
    for (const path of ["shipping-label", "label"]) {
      const response = await app.fetch(new Request(`https://admin.example.test/api/orders/order-1/${path}?format=A6`, { headers: auth }), env());
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "COD_TEST_HOLD_DO_NOT_SHIP" });
    }
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state, payment_status: "COD_PENDING" });
  });

  it("defaults to DO NOT SHIP and prevents old-worker SQL tracking, fulfillment and hold clearing", () => {
    sqlite.exec("INSERT INTO orders(id,order_number,state,payment_status,total_payable,archived_at,updated_at) VALUES('order-1','SIM-GFS222-DO-NOT-SHIP','COD_PENDING','COD_PENDING',200,NULL,'synthetic'); INSERT INTO payments(id,order_id,expected_amount,review_state) VALUES('payment-1','order-1',200,'COD_PENDING'); INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,created_at,updated_at) VALUES('order-1',200,125,325,'synthetic','synthetic')");
    expect(sqlite.prepare("SELECT test_hold FROM cod_order_details").get()).toEqual({ test_hold: 1 });
    expect(() => sqlite.exec("UPDATE orders SET state='PACKING' WHERE id='order-1'")).toThrow(/COD_/);
    expect(() => sqlite.exec("UPDATE cod_order_details SET status='PACKING' WHERE order_id='order-1'")).toThrow(/COD_/);
    expect(() => sqlite.exec("UPDATE orders SET payment_status='PAID' WHERE id='order-1'")).toThrow(/COD_/);
    expect(() => sqlite.exec("INSERT INTO audit_log(id,entity_type,entity_id,action) VALUES('tracking','ORDER','order-1','ORDER_TRACKING_ASSIGNED')")).toThrow("COD_TEST_HOLD_DO_NOT_SHIP");
    expect(() => sqlite.exec("UPDATE cod_order_details SET test_hold=0 WHERE order_id='order-1'")).toThrow("COD_SNAPSHOT_IMMUTABLE");
    expect(() => sqlite.exec("INSERT INTO payment_receipts(id,order_id,payment_id) VALUES('receipt','order-1','payment-1')")).toThrow("COD_DOES_NOT_ACCEPT_ADVANCE_RECEIPTS");
  });

  it("keeps price, policy and evidence snapshots immutable and retains the incident hold", async () => {
    seedCod();
    for (const change of ["base_amount_pkr=201,cod_fee_pkr=124", "cod_fee_pkr=126,quoted_total_pkr=326", "policy_revision='other'", "collection_policy_hash=NULL", "remittance_policy_hash=NULL", "test_hold=1"]) {
      expect(() => sqlite.exec(`UPDATE cod_order_details SET ${change} WHERE order_id='order-1'`)).toThrow("COD_SNAPSHOT_IMMUTABLE");
    }
    expect(() => sqlite.exec("UPDATE orders SET total_payable=201 WHERE id='order-1'")).toThrow("COD_SNAPSHOT_IMMUTABLE");
    expect(() => sqlite.exec("DELETE FROM cod_order_details WHERE order_id='order-1'")).toThrow("COD_SNAPSHOT_IMMUTABLE");
    expect(() => sqlite.exec("INSERT OR REPLACE INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,created_at,updated_at) VALUES('order-1',1,1,2,'synthetic','synthetic')")).toThrow("COD_SNAPSHOT_IMMUTABLE");
    expect((await reconcile("collection")).status).toBe(200);
    expect(() => sqlite.exec("UPDATE cod_order_details SET collection_ref_hmac='different' WHERE order_id='order-1'")).toThrow("COD_EVIDENCE_IMMUTABLE");
    sqlite.exec("UPDATE orders SET order_number='FS-261019-000001' WHERE id='order-1'");
    const response = await post("/api/orders/order-1/tracking", { confirmation: "FS-261019-000001", trackingNumber: "SYNTHETIC-HELD" });
    expect(await response.json()).toEqual({ error: "FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED" });
  });

  it("blocks advance receipt reassignment by either order or payment association", () => {
    seedCod();
    sqlite.exec("INSERT INTO orders(id,order_number,state,payment_status,total_payable,archived_at,updated_at) VALUES('advance','SIM-ADVANCE','PAYMENT_REVIEW','PENDING',200,NULL,'synthetic'); INSERT INTO payments(id,order_id,expected_amount,review_state) VALUES('advance-payment','advance',200,'REVIEW'); INSERT INTO payment_receipts(id,order_id,payment_id) VALUES('advance-receipt','advance','advance-payment')");
    expect(() => sqlite.exec("UPDATE payment_receipts SET order_id='order-1' WHERE id='advance-receipt'")).toThrow("COD_DOES_NOT_ACCEPT_ADVANCE_RECEIPTS");
    expect(() => sqlite.exec("UPDATE payment_receipts SET payment_id='payment-1' WHERE id='advance-receipt'")).toThrow("COD_DOES_NOT_ACCEPT_ADVANCE_RECEIPTS");
    expect(() => sqlite.exec("INSERT INTO payment_receipts(id,order_id,payment_id) VALUES('wrong-association','advance','payment-1')")).toThrow("COD_DOES_NOT_ACCEPT_ADVANCE_RECEIPTS");
    expect(sqlite.prepare("SELECT order_id,payment_id FROM payment_receipts").get()).toEqual({ order_id: "advance", payment_id: "advance-payment" });
  });

  it("renders hold notices instead of active fulfillment controls", async () => {
    const html = await (await app.fetch(new Request("https://admin.example.test/orders", { headers: auth }), env())).text();
    const script = html.slice(html.indexOf("const addUnheldOrderActions=addActions;"), html.indexOf("function renderDetail(data){"));
    expect(script).toContain("DO NOT SHIP");
    const notices: { textContent?: string }[] = [];
    let calls = 0;
    const context = { addActions: () => { calls++; }, detail: { querySelector: () => ({ replaceChildren: (notice: { textContent: string }) => notices.push(notice) }) }, document: { createElement: () => ({}) } };
    runInNewContext(`${script}\naddActions({fulfillmentHold:true,fulfillmentHoldReason:'TEST ONLY / DO NOT SHIP'});`, context);
    expect(calls).toBe(0);
    expect(notices[0].textContent).toBe("TEST ONLY / DO NOT SHIP");
  });

  it("rolls back configuration and policy hashes if the required audit write fails", async () => {
    const before = sqlite.prepare("SELECT * FROM cod_configuration WHERE id='default'").get();
    sqlite.exec(`CREATE TRIGGER synthetic_audit_failure BEFORE INSERT ON audit_log
      WHEN NEW.action='COD_CONFIGURATION_UPDATED'
      BEGIN SELECT RAISE(ABORT,'SYNTHETIC_AUDIT_WRITE_FAILURE'); END;`);
    const session = await csrf();
    const response = await app.fetch(new Request("https://admin.example.test/api/cod-configuration", {
      method: "POST", headers: mutationHeaders(session),
      body: JSON.stringify({ enabled: true, feePkr: 125, collectionPolicyReference: "SYNTHETIC-COLLECTION-POLICY", remittancePolicyReference: "SYNTHETIC-REMITTANCE-POLICY", expectedRevision: "unconfigured" })
    }), env());
    expect(response.status).toBe(503);
    expect(sqlite.prepare("SELECT * FROM cod_configuration WHERE id='default'").get()).toEqual(before);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_CONFIGURATION_UPDATED'").get()).toEqual({ count: 0 });
  });

  it("renders explicit COD stages while preserving the PUBLIC Worker flag", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/orders", { headers: auth }), env());
    const html = await response.text();
    expect(html).toContain("COD_PENDING:['PACKING','Mark packing']");
    expect(html).toContain("DELIVERED:['COLLECTION_PENDING','Move to collection pending']");
    expect(html).toContain('<option value="COD_PENDING">COD pending</option>');
    expect(readFileSync("apps/api/wrangler.jsonc", "utf8")).toContain('"COD_V1_ENABLED": "true"');
    expect(readFileSync("apps/api/wrangler.jsonc", "utf8")).toContain('"COD_ROLLOUT_MODE": "PUBLIC"');
    expect(html).toContain("MO Received");
    expect(html).toContain("/mark-payment-received");
    expect(html).toContain("Original COD amount: PKR ");
    expect(html).toContain("Pakistan Post MO number");
    expect(html).toContain("confirmed:true");
    expect(html).toContain("order.state==='COLLECTION_PENDING'");
  });

  it("shows read-only MO information on COD_PENDING without a payment submission", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/orders", { headers: auth }), env());
    const html = await response.text();
    const script = html.slice(html.indexOf("const addUnheldOrderActions=addActions;"), html.indexOf("function renderDetail(data){"));
    type SyntheticNode = {
      tagName?: string;
      className?: string;
      textContent?: string;
      onclick?: () => unknown;
      title?: string;
      style: Record<string, string>;
      dataset: Record<string, string>;
      children: SyntheticNode[];
      append: (...nodes: SyntheticNode[]) => void;
    };
    const appended: SyntheticNode[] = [];
    const root = {
      querySelectorAll: () => [],
      querySelector: () => null,
      append: (...nodes: SyntheticNode[]) => appended.push(...nodes),
      insertAdjacentHTML: () => undefined
    };
    const context = {
      addActions: () => undefined,
      detail: { querySelector: () => root },
      document: {
        createElement: (tag: string): SyntheticNode => ({ tagName: tag, className: "", style: {}, dataset: {}, children: [], append(...nodes: SyntheticNode[]) { this.children.push(...nodes); } })
      },
      actionButton: (label: string, handler: () => unknown, className: string): SyntheticNode => ({ textContent: label, onclick: handler, className, style: {}, dataset: {}, children: [], append: () => undefined, title: "" }),
      money: (value: number) => `PKR ${value}`,
      alert: vi.fn()
    };
    runInNewContext(`${script}\naddActions({codOrder:true,codStatus:'COD_PENDING',state:'COD_PENDING',codQuotedTotalPkr:625,orderNumber:'SYNTHETIC-COD'});`, context);
    const panel = appended.find((node) => node.className === "cod-mo-info");
    if (!panel) throw new Error("MO information panel was not rendered");
    expect(panel.children.map((node) => node.textContent).join(" ")).toContain("COD amount: PKR 625");
    expect(panel.children.map((node) => node.textContent).join(" ")).toContain("MO settlement status: COD_PENDING");
    const button = panel.children.find((node) => node.textContent === "MO Received" && typeof node.onclick === "function");
    if (!button?.onclick) throw new Error("MO information button was not rendered");
    expect(button.className).toBe("");
    await button.onclick();
    expect(context.alert).toHaveBeenCalledOnce();
  });

  it("marks an eligible COD order paid once through one audited manual confirmation", async () => {
    seedCod();
    const response = await post("/api/orders/order-1/mark-payment-received", { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, moNumber: "PK-MO-001", confirmed: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, paymentStatus: "PAID", capiQueue: "DISABLED" });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "PAID", payment_status: "PAID" });
    expect(sqlite.prepare("SELECT review_state,approved_amount,approved_by FROM payments").get()).toEqual({ review_state: "COD_PAID", approved_amount: 325, approved_by: "admin@example.test" });
    expect(sqlite.prepare("SELECT status FROM cod_order_details").get()).toEqual({ status: "PAID" });
    expect(sqlite.prepare("SELECT mo_amount_pkr,operator_id FROM cod_mo_receipts").get()).toEqual({ mo_amount_pkr: 325, operator_id: "admin@example.test" });
    const audit = sqlite.prepare("SELECT action,actor_id,metadata_json FROM audit_log WHERE action='COD_MO_RECEIVED'").get() as { action: string; actor_id: string; metadata_json: string };
    expect(audit.actor_id).toBe("admin@example.test");
    expect(JSON.parse(audit.metadata_json)).toMatchObject({ orderId: "order-1", amountPkr: 325, settlementMode: "PAKISTAN_POST_MO" });
    const repeat = await post("/api/orders/order-1/mark-payment-received", { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, moNumber: "PK-MO-001", confirmed: true });
    expect(repeat.status).toBe(200);
    expect(await repeat.json()).toMatchObject({ alreadyPaid: true, paymentStatus: "PAID" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_MO_RECEIVED'").get()).toEqual({ count: 1 });
  });

  it("rejects unauthorized, wrong-amount and premature manual COD confirmation", async () => {
    seedCod();
    const unauthorized = await app.fetch(new Request("https://admin.example.test/api/orders/order-1/mark-payment-received", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, moNumber: "PK-MO-001", confirmed: true }) }), env());
    expect(unauthorized.status).toBe(403);
    expect((await post("/api/orders/order-1/mark-payment-received", { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 324, moNumber: "PK-MO-001", confirmed: true })).status).toBe(409);
    expect((await post("/api/orders/order-1/mark-payment-received", { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, moNumber: "PK-MO-001", confirmed: false })).status).toBe(400);
  });

  it("rejects manual payment confirmation before collection pending", async () => {
    seedCod("COD_PENDING");
    expect((await post("/api/orders/order-1/mark-payment-received", { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, moNumber: "PK-MO-001", confirmed: true })).status).toBe(409);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });
  });

  it("queues one idempotent Purchase event and keeps payment paid when Queue delivery is unavailable", async () => {
    seedCod();
    sqlite.prepare("INSERT INTO customers(id) VALUES('customer-1')").run();
    sqlite.prepare("UPDATE orders SET customer_id='customer-1' WHERE id='order-1'").run();
    sqlite.prepare("INSERT INTO meta_attribution(id,order_id,ctwa_clid) VALUES('attribution-1','order-1','synthetic-ctwa')").run();
    const events = { send: vi.fn(async () => { throw new Error("QUEUE_UNAVAILABLE"); }) };
    const runtime = env(hmacKey, "true", events);
    const response = await post("/api/orders/order-1/mark-payment-received", { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, moNumber: "PK-MO-001", confirmed: true }, undefined, runtime);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ paymentStatus: "PAID", capiQueue: "DEFERRED" });
    expect(events.send).toHaveBeenCalledTimes(1);
    expect(sqlite.prepare("SELECT event_id,event_name,send_status FROM capi_events").get()).toMatchObject({ event_id: "purchase_SIM-GFS222-DO-NOT-SHIP", event_name: "Purchase", send_status: "PENDING" });
    expect(sqlite.prepare("SELECT kind,idempotency_key,status FROM outbox_jobs").get()).toMatchObject({ kind: "CAPI_PURCHASE", idempotency_key: "purchase_SIM-GFS222-DO-NOT-SHIP", status: "PENDING" });
    const repeat = await post("/api/orders/order-1/mark-payment-received", { confirmation: "SIM-GFS222-DO-NOT-SHIP", amountPkr: 325, moNumber: "PK-MO-001", confirmed: true }, undefined, runtime);
    expect(repeat.status).toBe(200);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events WHERE event_name='Purchase'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='CAPI_PURCHASE'").get()).toEqual({ count: 1 });
  });

  it("keeps the intake toggle simple and fixed at PKR 125 without collecting courier references", async () => {
    const session = await csrf();
    const wrongFee = await app.fetch(new Request("https://admin.example.test/api/cod-configuration", { method: "POST", headers: mutationHeaders(session), body: JSON.stringify({ enabled: true, feePkr: 150, expectedRevision: "unconfigured" }) }), env(""));
    expect(wrongFee.status).toBe(400);
    const response = await app.fetch(new Request("https://admin.example.test/api/cod-configuration", { method: "POST", headers: mutationHeaders(session), body: JSON.stringify({ enabled: true, feePkr: 125, expectedRevision: "unconfigured" }) }), env(""));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ enabled: true, feePkr: 125, collectionPolicyConfigured: false, remittancePolicyConfigured: false });
    const config = sqlite.prepare("SELECT enabled,fee_pkr,collection_policy_hash,remittance_policy_hash FROM cod_configuration WHERE id='default'").get() as { enabled: number; fee_pkr: number; collection_policy_hash: string; remittance_policy_hash: string };
    expect(config).toEqual({ enabled: 1, fee_pkr: 125, collection_policy_hash: null, remittance_policy_hash: null });
    const audits = JSON.stringify(sqlite.prepare("SELECT metadata_json FROM audit_log").all());
    expect(audits).not.toContain("PolicyReference");
    const page = await (await app.fetch(new Request("https://admin.example.test/cod-settings", { headers: auth }), env(""))).text();
    expect(page).toContain("COD collection fee: PKR 125");
    expect(page).not.toContain("remittance");
    expect(page).not.toContain("evidence reference");
  });

  it("guards advance settlement, enforces COD fulfillment, and reaches COD_PAID only after exact collection and remittance", async () => {
    const collectionPolicyHash = await codReferenceHmac("SYNTHETIC-COURIER-POLICY", hmacKey);
    const remittancePolicyHash = await codReferenceHmac("SYNTHETIC-REMITTANCE-POLICY", hmacKey);
    const now = new Date().toISOString();
    sqlite.prepare("UPDATE cod_configuration SET enabled=1,collection_policy_hash=?,remittance_policy_hash=? WHERE id='default'").run(collectionPolicyHash, remittancePolicyHash);
    sqlite.prepare("INSERT INTO orders(id,order_number,state,payment_status,total_payable,updated_at) VALUES('order-1','FS-SYNTHETIC-1','COD_PENDING','COD_PENDING',200,?)").run(now);
    sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,updated_at) VALUES('payment-1','order-1',NULL,200,'COD_PENDING',?)").run(now);
    sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,status,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,created_at,updated_at) VALUES('order-1',200,125,325,'COD_PENDING','synthetic-policy',?,?,0,?,?)").run(collectionPolicyHash, remittancePolicyHash, now, now);
    expect(() => sqlite.prepare("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id='order-1'").run()).toThrow(/COD_/);
    expect(() => sqlite.prepare("UPDATE payments SET review_state='APPROVED',approved_amount=200 WHERE id='payment-1'").run()).toThrow("COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION");
    expect(() => sqlite.prepare("UPDATE payments SET review_state='REJECTED' WHERE id='payment-1'").run()).toThrow("COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION");
    expect(() => sqlite.prepare("UPDATE cod_order_details SET status='PAID' WHERE order_id='order-1'").run()).toThrow(/COD_/);
    const session = await csrf();
    const reconcile = (kind: string, amountPkr: number, evidenceReference: string) => app.fetch(new Request(`https://admin.example.test/api/orders/order-1/cod-${kind}`, { method: "POST", headers: mutationHeaders(session), body: JSON.stringify({ confirmation: "FS-SYNTHETIC-1", amountPkr, evidenceReference }) }), env());
    const transition = (from: string, to: string) => app.fetch(new Request("https://admin.example.test/api/orders/order-1/transition", { method: "POST", headers: mutationHeaders(session), body: JSON.stringify({ confirmation: "FS-SYNTHETIC-1", from, to }) }), env());

    const packing = await transition("COD_PENDING", "PACKING");
    expect(packing.status, JSON.stringify(await packing.json())).toBe(200);
    const dispatchWithoutTracking = await transition("PACKING", "DISPATCHED");
    expect(dispatchWithoutTracking.status).toBe(409);
    expect(await dispatchWithoutTracking.json()).toMatchObject({ error: "COD_TRACKING_REQUIRED_BEFORE_DISPATCH" });
    const track = await app.fetch(new Request("https://admin.example.test/api/orders/order-1/tracking", { method: "POST", headers: mutationHeaders(session), body: JSON.stringify({ confirmation: "FS-SYNTHETIC-1", trackingNumber: "SYNTHETIC-TRACK-001" }) }), env());
    expect(track.status).toBe(200);
    expect((await transition("PACKING", "DISPATCHED")).status).toBe(200);
    expect((await transition("DISPATCHED", "DELIVERED")).status).toBe(200);
    expect((await transition("DELIVERED", "COLLECTION_PENDING")).status).toBe(200);
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id='order-1'").get()).toEqual({ state: "COLLECTION_PENDING", payment_status: "COD_PENDING", total_payable: 200 });
    const wrongCollection = await reconcile("collection", 324, "SYNTHETIC-COLLECTION-REF");
    expect(wrongCollection.status).toBe(409);
    expect(sqlite.prepare("SELECT status FROM cod_order_details WHERE order_id='order-1'").get()).toEqual({ status: "COLLECTION_PENDING" });

    const collection = await reconcile("collection", 325, "SYNTHETIC-COLLECTION-REF");
    expect(collection.status).toBe(200);
    expect(await collection.json()).toMatchObject({ paid: false, status: "COLLECTION_PENDING" });
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id='order-1'").get()).toEqual({ state: "COLLECTION_PENDING", payment_status: "COD_PENDING", total_payable: 200 });
    expect(sqlite.prepare("SELECT review_state,approved_amount FROM payments WHERE id='payment-1'").get()).toEqual({ review_state: "COD_PENDING", approved_amount: null });
    expect(() => sqlite.prepare("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id='order-1'").run()).toThrow(/COD_/);
    expect(() => sqlite.prepare("UPDATE cod_order_details SET status='PAID' WHERE order_id='order-1'").run()).toThrow("COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED");
    expect((await reconcile("remittance", 324, "SYNTHETIC-WRONG-REMITTANCE")).status).toBe(409);
    expect(sqlite.prepare("SELECT remittance_ref_hmac FROM cod_order_details WHERE order_id='order-1'").get()).toEqual({ remittance_ref_hmac: null });

    const remittance = await reconcile("remittance", 325, "SYNTHETIC-REMITTANCE-REF");
    expect(remittance.status).toBe(200);
    expect(await remittance.json()).toMatchObject({ paid: true, status: "PAID" });
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id='order-1'").get()).toEqual({ state: "PAID", payment_status: "PAID", total_payable: 200 });
    expect(sqlite.prepare("SELECT review_state,approved_amount FROM payments WHERE id='payment-1'").get()).toEqual({ review_state: "COD_PAID", approved_amount: 325 });
    expect(await (await reconcile("collection", 325, "SYNTHETIC-COLLECTION-REF")).json()).toMatchObject({ alreadyRecorded: true });
    expect(await (await reconcile("remittance", 325, "SYNTHETIC-REMITTANCE-REF")).json()).toMatchObject({ alreadyRecorded: true });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details WHERE order_id='order-1'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT cod_fee_pkr,quoted_total_pkr FROM cod_order_details WHERE order_id='order-1'").get()).toEqual({ cod_fee_pkr: 125, quoted_total_pkr: 325 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='ORDER_STATE_TRANSITIONED' AND entity_id='order-1'").get()).toEqual({ count: 4 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='ORDER_TRACKING_ASSIGNED' AND entity_id='order-1'").get()).toEqual({ count: 1 });
    expect(() => sqlite.prepare("UPDATE payments SET review_state='APPROVED',approved_amount=200,approved_by='admin',approved_at=? WHERE id='payment-1'").run(now)).toThrow("COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION");
    expect(() => sqlite.prepare("INSERT INTO payment_receipts(id,order_id,payment_id) VALUES('receipt-1','order-1','payment-1')").run()).toThrow("COD_DOES_NOT_ACCEPT_ADVANCE_RECEIPTS");
    const detail = sqlite.prepare("SELECT collection_ref_hmac,remittance_ref_hmac,status FROM cod_order_details WHERE order_id='order-1'").get() as { collection_ref_hmac: string; remittance_ref_hmac: string; status: string };
    expect(detail).toEqual({ collection_ref_hmac: await codReferenceHmac("SYNTHETIC-COLLECTION-REF", hmacKey), remittance_ref_hmac: await codReferenceHmac("SYNTHETIC-REMITTANCE-REF", hmacKey), status: "PAID" });
    const audit = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action LIKE 'COD_%'").all() as { metadata_json: string }[];
    expect(JSON.stringify(audit)).not.toContain("SYNTHETIC-COLLECTION-REF");
    expect(JSON.stringify(audit)).not.toContain("SYNTHETIC-REMITTANCE-REF");
  });
});

describe("TID-001 schema-0048 compatibility", () => {
  it("preserves leading zeroes, normalizes same-order replay, and stores only a hash in audit", async () => {
    expect(sqlite.prepare("SELECT candidate_id,database_id,schema_version FROM admin_safe_candidate_identity WHERE id=1").get()).toEqual({ candidate_id: "GFS-ADMIN-SAFE-016", database_id: "a9d031fc-72b1-40b2-9f66-b67faff18762", schema_version: 48 });
    seedTIDPayment("tid-payment-1", "tid-order-1", "SIM-TID-048-000001", "BANK_TRANSFER");
    const session = await csrf();
    const reference = "000045678";
    const saved = await saveTID("tid-payment-1", "tid-order-1", "SIM-TID-048-000001", reference, session);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ saved: true, reference, paymentRemainsUnderReview: true });
    sqlite.prepare("UPDATE payments SET customer_transaction_reference=? WHERE id=?").run("00 0045678", "tid-payment-1");
    const auditCount = sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log").get();
    const replay = await saveTID("tid-payment-1", "tid-order-1", "SIM-TID-048-000001", reference, session);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ alreadySaved: true, reference: "00 0045678" });
    expect(sqlite.prepare("SELECT customer_transaction_reference,review_state FROM payments WHERE id=?").get("tid-payment-1")).toEqual({ customer_transaction_reference: "00 0045678", review_state: "REVIEW" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log").get()).toEqual(auditCount);
    const savedAudit = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='PAYMENT_TRANSACTION_REFERENCE_SAVED'").get() as { metadata_json: string };
    expect(JSON.parse(savedAudit.metadata_json).referenceHash).toBe(await customerTransactionReferenceHash(reference));
    expect(savedAudit.metadata_json).not.toContain(reference);
  });

  it("rejects concurrent same-provider duplicates under the pre-0049 unique index", async () => {
    seedTIDPayment("tid-payment-2", "tid-order-2", "SIM-TID-048-000002", "BANK_TRANSFER");
    seedTIDPayment("tid-payment-3", "tid-order-3", "SIM-TID-048-000003", "BANK_TRANSFER");
    const session = await csrf();
    const responses = await Promise.all([
      saveTID("tid-payment-2", "tid-order-2", "SIM-TID-048-000002", "0000-SAME-PROVIDER-0048", session),
      saveTID("tid-payment-3", "tid-order-3", "SIM-TID-048-000003", "0000-SAME-PROVIDER-0048", session)
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments WHERE customer_transaction_reference='0000-SAME-PROVIDER-0048'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_TRANSACTION_REFERENCE_DUPLICATE_REJECTED'").get()).toEqual({ count: 1 });
  });

  it("warns and requires exact cross-provider acknowledgment before atomic approval", async () => {
    seedTIDPayment("tid-payment-bank", "tid-order-bank", "SIM-TID-048-BANK", "BANK_TRANSFER");
    seedTIDPayment("tid-payment-wallet", "tid-order-wallet", "SIM-TID-048-WALLET", "EASYPAISA");
    const session = await csrf();
    const reference = "0000-CROSS-PROVIDER-0048";
    expect((await saveTID("tid-payment-bank", "tid-order-bank", "SIM-TID-048-BANK", reference, session)).status).toBe(200);
    const saved = await saveTID("tid-payment-wallet", "tid-order-wallet", "SIM-TID-048-WALLET", reference, session);
    expect(saved.status).toBe(200);
    const warning = (await saved.json() as { crossMethodWarning: { conflictingPaymentId: string; conflictingMethod: string; code: string } }).crossMethodWarning;
    expect(warning).toMatchObject({ code: "REFERENCE_REUSED_ACROSS_METHODS", conflictingPaymentId: "tid-payment-bank", conflictingMethod: "BANK_TRANSFER" });

    const unacknowledged = await approveTID("tid-payment-wallet", "tid-order-wallet", "SIM-TID-048-WALLET", {}, session);
    expect(unacknowledged.status).toBe(409);
    expect(await unacknowledged.json()).toMatchObject({ error: "CROSS_METHOD_REFERENCE_REVIEW_REQUIRED" });
    const wrongAcknowledgment = await approveTID("tid-payment-wallet", "tid-order-wallet", "SIM-TID-048-WALLET", { crossMethodConfirmed: true, crossMethodPaymentId: "different-payment", crossMethodMethod: "BANK_TRANSFER" }, session);
    expect(wrongAcknowledgment.status).toBe(409);
    expect(await wrongAcknowledgment.json()).toMatchObject({ error: "CROSS_METHOD_REFERENCE_REVIEW_REQUIRED" });
    expect(sqlite.prepare("SELECT review_state FROM payments WHERE id='tid-payment-wallet'").get()).toEqual({ review_state: "REVIEW" });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id='tid-order-wallet'").get()).toEqual({ state: "PAYMENT_REVIEW", payment_status: "UNPAID" });

    const approved = await approveTID("tid-payment-wallet", "tid-order-wallet", "SIM-TID-048-WALLET", { crossMethodConfirmed: true, crossMethodPaymentId: warning.conflictingPaymentId, crossMethodMethod: warning.conflictingMethod }, session);
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({ paymentStatus: "PAID" });
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id='tid-order-wallet'").get()).toEqual({ state: "PAID", payment_status: "PAID", total_payable: 2000 });
    expect(sqlite.prepare("SELECT review_state,approved_amount FROM payments WHERE id='tid-payment-wallet'").get()).toEqual({ review_state: "APPROVED", approved_amount: 2000 });
    const auditRows = sqlite.prepare("SELECT action,metadata_json FROM audit_log WHERE entity_id='tid-payment-wallet'").all() as { action: string; metadata_json: string }[];
    expect(auditRows.map((row) => row.action)).toContain("PAYMENT_APPROVAL_CROSS_METHOD_REJECTED");
    const approvalAudit = auditRows.find((row) => row.action === "PAYMENT_APPROVED")!;
    expect(JSON.parse(approvalAudit.metadata_json)).toMatchObject({ transactionReferenceHash: await customerTransactionReferenceHash(reference), settlementEvidenceRef: "SYNTHETIC-CREDIT-RECORD-001", crossMethodConfirmed: true, crossMethodConflictPaymentId: "tid-payment-bank", crossMethodConflictMethod: "BANK_TRANSFER" });
    expect(approvalAudit.metadata_json).not.toContain(reference);
    const approvalAuditCount = sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_APPROVED'").get();
    const replay = await approveTID("tid-payment-wallet", "tid-order-wallet", "SIM-TID-048-WALLET", { crossMethodConfirmed: true, crossMethodPaymentId: warning.conflictingPaymentId, crossMethodMethod: warning.conflictingMethod }, session);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ alreadyApproved: true });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_APPROVED'").get()).toEqual(approvalAuditCount);
  });

  it("rechecks cross-provider conflicts inside the atomic approval update", async () => {
    seedTIDPayment("tid-payment-race", "tid-order-race", "SIM-TID-048-RACE", "BANK_TRANSFER");
    const session = await csrf();
    const reference = "SYNTHETIC-CROSS-RACE-0048";
    expect((await saveTID("tid-payment-race", "tid-order-race", "SIM-TID-048-RACE", reference, session)).status).toBe(200);
    db.beforeBatch = () => seedTIDPayment("tid-payment-racer", "tid-order-racer", "SIM-TID-048-RACER", "EASYPAISA", reference);
    const response = await approveTID("tid-payment-race", "tid-order-race", "SIM-TID-048-RACE", {}, session);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "CROSS_METHOD_REFERENCE_REVIEW_REQUIRED", conflictingPaymentId: "tid-payment-racer" });
    expect(sqlite.prepare("SELECT review_state FROM payments WHERE id='tid-payment-race'").get()).toEqual({ review_state: "REVIEW" });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id='tid-order-race'").get()).toEqual({ state: "PAYMENT_REVIEW", payment_status: "UNPAID" });
  });

  it("rolls back payment and order state if approval evidence cannot be recorded", async () => {
    seedTIDPayment("tid-payment-audit", "tid-order-audit", "SIM-TID-048-AUDIT", "BANK_TRANSFER");
    const session = await csrf();
    const reference = "SYNTHETIC-AUDIT-ROLLBACK-0048";
    expect((await saveTID("tid-payment-audit", "tid-order-audit", "SIM-TID-048-AUDIT", reference, session)).status).toBe(200);
    sqlite.exec("CREATE TRIGGER fail_payment_approval_audit BEFORE INSERT ON audit_log WHEN NEW.action='PAYMENT_APPROVED' BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;");
    const response = await approveTID("tid-payment-audit", "tid-order-audit", "SIM-TID-048-AUDIT", {}, session);
    expect(response.status).toBe(400);
    expect(sqlite.prepare("SELECT review_state,approved_amount FROM payments WHERE id='tid-payment-audit'").get()).toEqual({ review_state: "REVIEW", approved_amount: null });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id='tid-order-audit'").get()).toEqual({ state: "PAYMENT_REVIEW", payment_status: "UNPAID" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_APPROVED'").get()).toEqual({ count: 0 });
  });

  it("renders a provider-conflict warning and an explicit acknowledgment prompt in the authenticated Admin page", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/orders", { headers: auth }), env());
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("originalPaymentMutate");
    expect(html).toContain("crossMethodConfirmed:true");
    expect(html).toContain("Cross-provider TID conflict was not acknowledged");
  });
});
