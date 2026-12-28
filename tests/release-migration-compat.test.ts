import { d1Changes } from "./helpers/d1-changes.js";
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "../apps/api/src/index.js";
import admin from "../apps/admin/src/index.js";
// @ts-expect-error plain script without type declarations
import { sameDefinition } from "../scripts/gfs-recovery-rehearsal.mjs";
import { createMemoryR2 } from "./helpers/memory-r2.js";
import { storeRecoveryWebhookPayload } from "../apps/api/src/recovery-payload.js";

// Synthetic, in-memory only. Explicit transactions model an atomic runner, NOT
// proof of Wrangler import chunking, remote D1 atomicity, or a deployed rollback.
const now = "2026-01-01T00:00:00.000Z";
const files = readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort();
const releaseFiles = files.filter((name) => Number(name.slice(0, 4)) >= 49);
let sqlite: DatabaseSync;

function transaction(work: () => void) {
  sqlite.exec("BEGIN");
  try { work(); sqlite.exec("COMMIT"); }
  catch (error) { sqlite.exec("ROLLBACK"); throw error; }
}

function migrateThrough(version = 52) {
  for (const file of releaseFiles.filter((name) => Number(name.slice(0, 4)) <= version)) transaction(() => sqlite.exec(readFileSync(`migrations/${file}`, "utf8")));
}

function migrate() {
  migrateThrough();
}

function dbAdapter(): D1Database {
  function prepare(sql: string, values: SQLInputValue[] = []) {
    return {
      bind: (...args: SQLInputValue[]) => prepare(sql, args),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ success: true, results: sqlite.prepare(sql).all(...values) }),
      run: async () => ({ success: true, meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) } })
    };
  }
  return { prepare, batch: async (statements: Array<{ run: () => Promise<unknown> }>) => {
    sqlite.exec("BEGIN");
    try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec("COMMIT"); return results; }
    catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  } } as unknown as D1Database;
}

function order(id: string, state = "PAYMENT_PENDING", review = "PENDING") {
  const cod = review === "COD_PENDING";
  sqlite.prepare(`INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,fertilizer_fee,total_payable,state,payment_status,created_at,updated_at)
    VALUES(?,?,'synthetic-customer','SYNTHETIC',5,0,250,0,250,?,?,?,?)`)
    .run(id, `SYNTHETIC-${id}`, state, cod ? "COD_PENDING" : "PENDING", now, now);
  sqlite.prepare(`INSERT INTO payments(id,order_id,method,expected_amount,review_state,created_at,updated_at)
    VALUES(?,?,?,250,?,?,?)`).run(`payment-${id}`, id, cod ? null : "JAZZCASH", review, now, now);
  if (cod) sqlite.prepare(`INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,status,test_hold,created_at,updated_at)
    VALUES(?,250,125,375,?,0,?,?)`).run(id, state, now, now);
}

function receipt(ledger: "NORMAL" | "HISTORICAL", id: string, hmac: string) {
  // Original 0047/0048 Worker INSERT shapes: no explicit global claim write.
  if (ledger === "NORMAL") sqlite.prepare(`INSERT INTO cod_mo_receipts(order_id,mo_reference_hmac,mo_amount_pkr,operator_id,received_at)
    VALUES(?,?,375,'synthetic-operator',?)`).run(id, hmac, now);
  else sqlite.prepare(`INSERT INTO cod_historical_mo_receipts(order_id,mo_reference_hmac,received_amount_pkr,receipt_date,evidence_reference_hmac,settlement_reason,operator_id,received_at)
    VALUES(?,?,250,'2026-01-01','synthetic-evidence','SYNTHETIC NON-PAYABLE','synthetic-operator',?)`).run(id, hmac, now);
}

function snapshot() {
  return Object.fromEntries(sqlite.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({ name }) => [String(name), sqlite.prepare(`SELECT * FROM "${String(name).replaceAll('"', '""')}" ORDER BY rowid`).all()]));
}

function intent(id: string) {
  sqlite.prepare(`INSERT INTO order_confirmation_intents(intent_id,workflow_version,order_id,conversation_id,state,advance_total_pkr,cod_enabled,created_at,updated_at)
    VALUES(?,'GFS-ORDERFLOW-INTENT-030-V1',?,'synthetic-conversation','AWAITING_DECISION',250,0,?,?)`).run(id, id, now, now);
  sqlite.prepare("INSERT INTO order_confirmation_intent_preferences VALUES(?,'ur',?)").run(id, now);
  for (const stage of [10, 25, 30]) sqlite.prepare(`INSERT INTO order_confirmation_intent_stages(intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at)
    VALUES(?,?,?,'PENDING',?,?,?)`).run(id, stage, now, `${id}-${stage}`, now, now);
  sqlite.prepare("INSERT INTO order_eligibility_locks(household_key,order_id,order_number,last_order_at) VALUES(?,?,?,?)")
    .run(`household-${id}`, id, `SYNTHETIC-${id}`, now);
}

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of files.filter((name) => Number(name.slice(0, 4)) <= 48)) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE d1_migrations(name TEXT PRIMARY KEY)");
  sqlite.prepare(`INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at)
    VALUES('synthetic-customer','SYNTHETIC NON-PAYABLE','Synthetic lane','Synthetic park','Synthetic city','03000000000','923000000000','synthetic-household',?,?)`).run(now, now);
  sqlite.prepare(`INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at)
    VALUES('synthetic-conversation','923000000000','COD_PENDING','{"language":"ur","orderId":"cod","orderNumber":"SYNTHETIC-cod"}',?,?)`).run(now, now);
  order("cod", "COD_PENDING", "COD_PENDING");
  order("advance");
  order("review", "PAYMENT_REVIEW", "REVIEW");
  sqlite.prepare(`INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at)
    VALUES('synthetic-receipt','payment-review','review','synthetic-media','private/synthetic','synthetic-hash','image/png',128,?,?)`).run(now, now);
  sqlite.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
    VALUES('synthetic-consent','COD_ORDER_CONFIRMED','CUSTOMER','ORDER','cod','synthetic-correlation','{"baseAmountPkr":250,"codFeePkr":125,"totalPkr":375}',?)`).run(now);
});

afterEach(() => { vi.unstubAllGlobals(); sqlite.close(); });

describe("release 0049 -> unchanged 0050 -> 0051 -> additive 0052 compatibility", () => {
  it("atomically holds recipient-scoped test orders against financial and fulfillment writes", () => {
    migrateThrough(53);
    order("plain");
    receipt("NORMAL", "cod", "synthetic-held-cod-settlement-reference");
    receipt("HISTORICAL", "cod", "synthetic-held-historical-reference");
    sqlite.prepare("UPDATE orders SET test_order=1,financial_fulfillment_hold=1,financial_fulfillment_hold_reason='RECIPIENT_SCOPED_TEST_ORDER' WHERE id='advance'").run();
    sqlite.prepare("UPDATE orders SET test_order=1,financial_fulfillment_hold=1,financial_fulfillment_hold_reason='RECIPIENT_SCOPED_TEST_ORDER' WHERE id='cod'").run();
    sqlite.prepare("UPDATE orders SET test_order=1,financial_fulfillment_hold=1,financial_fulfillment_hold_reason='RECIPIENT_SCOPED_TEST_ORDER' WHERE id='review'").run();
    sqlite.prepare("UPDATE customers SET wa_id='923000000000' WHERE id='synthetic-customer'").run();
    sqlite.prepare(`INSERT INTO payment_qr_assets(id,method,source_r2_key,source_sha256,source_mime_type,source_size_bytes,derivative_r2_key,derivative_sha256,derivative_mime_type,derivative_size_bytes,derivative_width,derivative_height,payload_sha256,decoder_agreement,payload_match,scan_pass,decoder_versions,extractor_version,independent_ownership_verified,independent_evidence_ref,created_at,created_by)
      VALUES('synthetic-asset','JAZZCASH','synthetic/source.png','${"a".repeat(64)}','image/png',8,'synthetic/jazz.png','${"b".repeat(64)}','image/png',8,1,1,'${"c".repeat(64)}',1,1,1,'SYNTHETIC','SYNTHETIC',1,'SYNTHETIC-INDEPENDENT-EVIDENCE',?,'SYNTHETIC')`).run(now);
    sqlite.prepare("UPDATE payment_methods SET qr_r2_key='synthetic/jazz.png',qr_sha256=?,qr_mime_type='image/png',qr_size_bytes=8 WHERE method='JAZZCASH'").run("b".repeat(64));
    sqlite.prepare("UPDATE payment_methods SET enabled=1,qr_owner_verified=1 WHERE method='JAZZCASH'").run();
    sqlite.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES('synthetic-customer-2','SYNTHETIC','Synthetic lane','Synthetic park','Synthetic city','03000000001','923000000001','synthetic-household-2',?,?)").run(now,now);
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('held-selection','PAYMENT_METHOD_SELECTED','CUSTOMER','ORDER','advance','synthetic','{}',?)").run(now);
    sqlite.prepare("UPDATE orders SET state='PAYMENT_PENDING',payment_status='PENDING',updated_at=? WHERE id='advance'").run(now);
    const requestKey = 'payment_instructions_advance_JAZZCASH_en';
    sqlite.prepare(`INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at)
      VALUES('held-instructions',?,'WHATSAPP_PAYMENT_INSTRUCTIONS','advance',?,'PENDING',0,?,?,?)`)
      .run(requestKey, JSON.stringify({ orderId: 'advance', orderNumber: 'SYNTHETIC-advance', amount: 250, method: 'JAZZCASH', locale: 'en', recipient: '923000000000', requestKey, qrR2Key: 'synthetic/jazz.png' }), now, now, now);
    sqlite.prepare(`INSERT INTO outbound_messages(id,idempotency_key,order_id,kind,status,attempt_count,created_at,updated_at)
      VALUES('held-text',?,'advance','WHATSAPP_PAYMENT_TEXT','PENDING',0,?,?),('held-qr',?,'advance','WHATSAPP_PAYMENT_QR','PENDING',0,?,?)`)
      .run(`${requestKey}:text`, now, now, `${requestKey}:qr`, now, now);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id='advance'").get()).toEqual({ state: 'PAYMENT_PENDING', payment_status: 'PENDING' });
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id='advance'").get()).toEqual({ method: 'JAZZCASH', review_state: 'PENDING', expected_amount: 250 });
    expect(sqlite.prepare("SELECT kind,status FROM outbound_messages WHERE order_id='advance' ORDER BY kind").all()).toEqual([{ kind: 'WHATSAPP_PAYMENT_QR', status: 'PENDING' }, { kind: 'WHATSAPP_PAYMENT_TEXT', status: 'PENDING' }]);
    sqlite.prepare(`INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason,created_at,updated_at)
      VALUES('held-initial-payment','SYNTHETIC-held-initial-payment','synthetic-customer','SYNTHETIC',5,0,250,250,'DETAILS_COMPLETED','PENDING',1,1,'RECIPIENT_SCOPED_TEST_ORDER',?,?)`).run(now, now);
    sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,created_at,updated_at) VALUES('held-initial-payment-row','held-initial-payment',NULL,250,'PENDING',?,?)").run(now, now);
    expect(() => sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,created_at,updated_at) VALUES('held-invalid-payment-row','held-initial-payment','JAZZCASH',1,'APPROVED',?,?)").run(now, now)).toThrow("TEST_ORDER_INITIAL_PAYMENT_INVALID");
    expect(() => sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES('wrong-job','wrong-job','WHATSAPP_PAYMENT_REMINDER','advance','{}','PENDING',0,?,?,?)").run(now, now, now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,kind,status,attempt_count,created_at,updated_at) VALUES('wrong-part','wrong-part','advance','WHATSAPP_ORDER_CONFIRMATION','PENDING',0,?,?)").run(now, now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    for (const sql of [
      "UPDATE payments SET review_state='APPROVED' WHERE order_id='advance'",
      "UPDATE payments SET customer_transaction_reference='synthetic-tid' WHERE order_id='advance'",
      "UPDATE payments SET order_id='plain' WHERE order_id='advance'",
      "UPDATE payments SET approved_amount=250 WHERE order_id='advance'",
      "UPDATE orders SET total_payable=1 WHERE id='advance'",
      "UPDATE orders SET delivery_fee=1 WHERE id='advance'",
      "UPDATE orders SET test_order=0 WHERE id='advance'",
      "UPDATE orders SET financial_fulfillment_hold=0 WHERE id='advance'",
      "UPDATE orders SET financial_fulfillment_hold_reason='CLEARED' WHERE id='advance'",
      "UPDATE orders SET payment_status='PAID' WHERE id='advance'",
      "UPDATE orders SET customer_id='synthetic-customer-2' WHERE id='advance'",
      "UPDATE orders SET archived_at='2026-01-02',archived_by='synthetic-admin',archive_reason='SYNTHETIC' WHERE id='advance'",
      "UPDATE orders SET cancelled_by='synthetic-unaudited-admin' WHERE id='advance'",
      "UPDATE cod_order_details SET collection_actor='synthetic-actor',collection_at='2026-01-02' WHERE order_id='cod'",
      "INSERT INTO order_items(id,order_id,item_type,product_code,description,quantity,unit_price_pkr,line_total_pkr,created_at) VALUES('held-item','advance','PRODUCT','SYNTHETIC','SYNTHETIC',1,1,1,'2026-01-01T00:00:00.000Z')",
      "UPDATE outbox_jobs SET status='APPROVED' WHERE id='held-instructions'",
      "DELETE FROM outbox_jobs WHERE id='held-instructions'",
      "UPDATE outbound_messages SET status='APPROVED',provider_message_id='synthetic-forged' WHERE idempotency_key='payment_instructions_advance_JAZZCASH_en:text'",
      "DELETE FROM outbound_messages WHERE idempotency_key='payment_instructions_advance_JAZZCASH_en:text'",
      "UPDATE audit_log SET metadata_json='{}' WHERE id='held-selection'",
      "DELETE FROM audit_log WHERE id='held-selection'",
      "DELETE FROM payments WHERE order_id='advance'",
      "DELETE FROM orders WHERE id='advance'",
      "DELETE FROM payment_receipts WHERE order_id='review'",
      "UPDATE payment_receipts SET order_id='plain' WHERE order_id='review'",
      "DELETE FROM cod_order_details WHERE order_id='cod'",
      "DELETE FROM cod_mo_receipts WHERE order_id='cod'",
      "DELETE FROM cod_historical_mo_receipts WHERE order_id='cod'"
    ]) expect(() => sqlite.exec(sql), sql).toThrow(/TEST_ORDER_/);
    sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason,created_at,updated_at) VALUES('held-item-order','SYNTHETIC-held-item','synthetic-customer','SYNTHETIC',1,0,250,250,'DETAILS_COMPLETED','PENDING',1,1,'RECIPIENT_SCOPED_TEST_ORDER',?,?)").run(now,now);
    sqlite.prepare("INSERT INTO order_items(id,order_id,item_type,product_code,description,quantity,unit_price_pkr,line_total_pkr,created_at) VALUES('held-item','held-item-order','PRODUCT','SYNTHETIC','SYNTHETIC',1,0,0,?)").run(now);
    expect(() => sqlite.prepare("UPDATE order_items SET description='ALTERED' WHERE id='held-item'").run()).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("DELETE FROM order_items WHERE id='held-item'").run()).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("UPDATE payments SET review_state='APPROVED' WHERE order_id='advance'").run()).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id='advance'").run()).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES('held-receipt','payment-advance','advance','synthetic','private/synthetic','synthetic','image/png',8,?,?)").run(now, now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,created_at,updated_at) VALUES('advance',250,125,375,?,?)").run(now, now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("UPDATE cod_order_details SET status='PACKING' WHERE order_id='cod'").run()).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("INSERT INTO cod_mo_receipts(order_id,mo_reference_hmac,mo_amount_pkr,operator_id,received_at) VALUES('cod','synthetic-mo',375,'synthetic-operator',?)").run(now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("INSERT INTO cod_historical_mo_receipts(order_id,mo_reference_hmac,received_amount_pkr,receipt_date,evidence_reference_hmac,settlement_reason,operator_id,received_at) VALUES('cod','synthetic-historical-mo',250,'2026-01-01','synthetic-evidence','synthetic-only','synthetic-operator',?)").run(now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("INSERT INTO capi_events(id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) VALUES('held-capi','held-capi','Purchase','advance','synthetic-customer','PENDING',?,?)").run(now, now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(() => sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES('held-job','held-job','WHATSAPP_PAYMENT_INSTRUCTIONS','advance','{}','PENDING',0,?,?,?)").run(now, now, now)).toThrow("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD");
    expect(sqlite.prepare("SELECT test_order,financial_fulfillment_hold FROM orders WHERE id='advance'").get()).toEqual({ test_order: 1, financial_fulfillment_hold: 1 });
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('held-cancel-audit','ORDER_CANCELLED','ADMIN','synthetic-admin','ORDER','advance','synthetic','{\"financialHistoryPreserved\":true}',?)").run(now);
    sqlite.prepare("UPDATE orders SET state='CANCELLED',cancelled_at=?,cancelled_by='synthetic-admin',cancellation_reason='SYNTHETIC TEST',updated_at=? WHERE id='advance'").run(now, now);
    expect(sqlite.prepare("SELECT state,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason FROM orders WHERE id='advance'").get()).toEqual({ state: 'CANCELLED', test_order: 1, financial_fulfillment_hold: 1, financial_fulfillment_hold_reason: 'RECIPIENT_SCOPED_TEST_ORDER' });
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id='advance'").get()).toEqual({ method: 'JAZZCASH', review_state: 'PENDING', expected_amount: 250 });
  });

  it("restores a synthetic SQLite backup with financial claims, COD totals, receipts and intent guards intact", () => {
    migrate();
    receipt("NORMAL", "cod", "synthetic-backup-claim");
    intent("advance");
    const rows = snapshot();
    const schema = sqlite.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY name").all();
    const directory = mkdtempSync(join(tmpdir(), "gfs-synthetic-restore-"));
    const backup = join(directory, "synthetic.sqlite");
    try {
      sqlite.prepare("VACUUM INTO ?").run(backup);
      sqlite.close();
      sqlite = new DatabaseSync(backup);
      sqlite.exec("PRAGMA foreign_keys=ON");
      expect(snapshot()).toEqual(rows);
      expect(sqlite.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY name").all()).toEqual(schema);
      expect(sqlite.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
      expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(() => sqlite.exec("DELETE FROM cod_mo_reference_claims")).toThrow(/IMMUTABLE/);
      sqlite.exec("UPDATE orders SET state='CANCELLED' WHERE id='advance'");
      expect(sqlite.prepare("SELECT state FROM order_confirmation_intents").get()).toEqual({ state: "CANCELLED" });
    } finally {
      sqlite.close();
      sqlite = new DatabaseSync(":memory:");
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it("pins the reviewed migration bytes and preserves all pre-0049 rows and old schema definitions", () => {
    const hashes = ["01fd20cb7294c9401efa3773f5ecb05f4373972969c86de74493e546df34fec6", "d3aad32271a7988fd44d34fc36e03486c68d4551237dc68c696bb3bafba4e5b4", "900c4410796cb0de20da568088a7563f670be758454f129d38fd28207606a47a", "2e5f1460f5c65c64668ea9f1473cb0611c571db3cf23d62bc9756b0b2c7931d0", "2c5e307bc56a8fa46deca340829ec891e4805dd2b67539f095d891b1c12683fb", "5d06b363cdb82a2a333e59424a81bec98e212e49b8cd48aa9916fa241145b148", "947e47f222c55c460ada99bb7df1f3d17d645639aba78bbb8cade5ca0df4a3ad", "4c83b1b9df6bbc339c2019db998517d17a17f7cca974a90bcec165e945a19e10", "3caa57582db447a42218a19f777b336a2e2263389a13bde804b3e565c174b2a3", "7e64fa67687685b5a8c5afc35bc2ee2083086b844c110119ee3e9c45eedf5b8d", "ab3bdd7b6401e2729f8e6ded6e8cb2b911cc6777a76bb9d9bfeabeb06360a9d0", "df03af9ef0cf23b41e68d7b955deeac3c5bb4360d64fdcebdb10d9c58a4e5dc2", "65a4575c1aa06e60d41aba3d67bc45e9be4748dd70adb4715e110a475335e447", "3b3f4fc6659fee4b70d08165e6c6808d593b85e89edcdc3b94f3b00acb8d8f56",
  "e847fa766ba1fcea9592a358831ea65ab8dd2b1ebde33d78604f5118ff2c71f0", "3d68fb37b13a05c58e63fff66aff4ebe0784f5d143d9d7d80ddabbce23e8c413", "73657666871b9c3dc5d0f5bfdec863f1784b52b196bb6acff7d0849313ab0921", "6d22eface83d37ce295162bf2325eb14a28aa7bda2ceced3c553ba67e22f7965", "777122868f938a874d8654b0ef828a2c03376aa459bc691e2484802e467ed053",
  "1e4199e925d905f64f3a7b61ce7e2819a4542ef1a76273b1f9b9a639a26a4854",
  "d4b4a05540f08c58792b7578f250ff32ad6d9888db944c58e4cbe3abf5e15e81",
  "a3424e39cd3d0466b39bf31da39af6df03cc367441d59f40bcb21f405781974f", "c083234c1ce6107f3fada70feb629385c0f665a87466c7dddd87993aad16a6f9", "b63619c3ecceb9b089d25e6749c2af3d2ef6dc5a8123b84429a5154bcd130c09"
];
    // Inventory, not a bare count: every release migration (0049 onward) must be reviewed and pinned by name and hash.
    // An unreviewed, missing or renamed file fails here and names itself.
    const inventory = Object.fromEntries(releaseFiles.map((file) => [file, createHash("sha256").update(readFileSync(`migrations/${file}`, "utf8").replace(/\r\n/g, "\n")).digest("hex")]));
    expect(Object.keys(inventory).map((file) => file.slice(0, 4))).toEqual(["0049", "0050", "0051", "0052", "0053", "0054", "0055", "0056", "0057", "0058", "0059", "0060", "0061", "0062", "0070", "0071", "0072", "0073", "0074", "0075", "0076", "0077", "0078", "0079"]);
    expect(Object.values(inventory)).toEqual(hashes);
    const before = snapshot();
    const schema = sqlite.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
    migrateThrough(60);
    const after = snapshot();
    for (const [name, rows] of Object.entries(before)) {
      if (name === "orders") {
        const added = new Set(["test_order", "financial_fulfillment_hold", "financial_fulfillment_hold_reason"]);
        expect((after[name] as Array<Record<string, unknown>>).map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !added.has(key))))).toEqual(rows);
      } else if (name !== "cod_schema_migrations") expect(after[name]).toEqual(rows);
    }
    for (const definition of schema) {
      const actual = sqlite.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name=?").get(String(definition.name));
      if (definition.name === "orders") expect(String(actual?.sql)).toContain("test_order INTEGER NOT NULL DEFAULT 0");
      else expect(sameDefinition(String(definition.name), definition.sql, actual?.sql), String(definition.name)).toBe(true);
    }
    expect(sqlite.prepare("SELECT version FROM cod_schema_migrations WHERE version>='0048' ORDER BY version").all()).toEqual([{ version: "0048" }, { version: "0049" }, { version: "0051" }, { version: "0052" }, { version: "0053" }, { version: "0054" }, { version: "0055" }, { version: "0056" }, { version: "0057" }, { version: "0058" }, { version: "0059" }, { version: "0060" }]);
    // 0050 deliberately has no custom marker; objects, not invented ledger rows, prove it.
    expect(sqlite.prepare("SELECT count(*) AS n FROM order_confirmation_intents").get()).toEqual({ n: 0 });
    expect(sqlite.prepare("SELECT count(*) AS n FROM d1_migrations").get()).toEqual({ n: 0 });
    expect(sqlite.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
    expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("backfills both ledgers and auto-claims later old-Worker inserts without changing financial snapshots", () => {
    receipt("NORMAL", "cod", "synthetic-normal-before");
    receipt("HISTORICAL", "advance", "synthetic-historical-before");
    migrate();
    order("normal-after", "COLLECTION_PENDING", "COD_PENDING");
    order("historical-after", "DELIVERED");
    receipt("NORMAL", "normal-after", "synthetic-normal-after");
    receipt("HISTORICAL", "historical-after", "synthetic-historical-after");
    expect(sqlite.prepare("SELECT ledger_type,count(*) AS n FROM cod_mo_reference_claims GROUP BY ledger_type ORDER BY ledger_type").all())
      .toEqual([{ ledger_type: "HISTORICAL", n: 2 }, { ledger_type: "NORMAL", n: 2 }]);
    const claims = sqlite.prepare("SELECT * FROM cod_mo_reference_claims ORDER BY order_id").all();
    migrate();
    expect(sqlite.prepare("SELECT * FROM cod_mo_reference_claims ORDER BY order_id").all()).toEqual(claims);
    expect(sqlite.prepare("SELECT base_amount_pkr,cod_fee_pkr,quoted_total_pkr FROM cod_order_details WHERE order_id='cod'").get()).toEqual({ base_amount_pkr: 250, cod_fee_pkr: 125, quoted_total_pkr: 375 });
    for (const sql of ["UPDATE cod_mo_reference_claims SET order_id='other'", "DELETE FROM cod_mo_reference_claims", "UPDATE cod_mo_receipts SET mo_amount_pkr=0", "DELETE FROM cod_historical_mo_receipts"]) expect(() => sqlite.exec(sql)).toThrow(/IMMUTABLE/);
  });

  it.each(["NORMAL", "HISTORICAL"] as const)("rejects a conflicting %s old insert and rolls back the containing batch", (ledger) => {
    migrate();
    receipt(ledger === "NORMAL" ? "HISTORICAL" : "NORMAL", ledger === "NORMAL" ? "advance" : "cod", "synthetic-shared");
    const before = snapshot();
    expect(() => transaction(() => {
      sqlite.exec("UPDATE orders SET updated_at='synthetic-losing-batch' WHERE id='review'");
      receipt(ledger, ledger === "NORMAL" ? "cod" : "advance", "synthetic-shared");
    })).toThrow(/UNIQUE constraint failed/);
    expect(snapshot()).toEqual(before);
  });

  it("fails pre-existing duplicate preflight closed and removes partial DDL only with explicit rollback", () => {
    receipt("NORMAL", "cod", "synthetic-conflict");
    receipt("HISTORICAL", "advance", "synthetic-conflict");
    const before = snapshot();
    expect(() => transaction(() => sqlite.exec(readFileSync(`migrations/${releaseFiles[0]}`, "utf8")))).toThrow(/CHECK constraint failed/);
    expect(snapshot()).toEqual(before);
    // Raw SQLite exec is NOT file-atomic: preceding CREATE survives an ABORT.
    expect(() => sqlite.exec(readFileSync(`migrations/${releaseFiles[0]}`, "utf8"))).toThrow(/CHECK constraint failed/);
    expect(sqlite.prepare("SELECT name FROM sqlite_schema WHERE name='cod_mo_reference_migration_preflight'").get()).toBeDefined();
    expect(sqlite.prepare("SELECT name FROM sqlite_schema WHERE name='cod_mo_reference_claims'").get()).toBeUndefined();
    expect(sqlite.prepare("SELECT version FROM cod_schema_migrations WHERE version='0049'").get()).toBeUndefined();
  });

  it.each(releaseFiles)("rolls back successful %s DDL/trigger replacement if the atomic runner fails late", (file) => {
    for (const previous of releaseFiles.slice(0, releaseFiles.indexOf(file))) transaction(() => sqlite.exec(readFileSync(`migrations/${previous}`, "utf8")));
    const rows = snapshot();
    const schema = sqlite.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY name").all();
    expect(() => transaction(() => {
      sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
      sqlite.exec("INSERT INTO cod_configuration(id,enabled,fee_pkr,updated_at) VALUES('invalid',0,125,'synthetic')");
    })).toThrow(/CHECK constraint failed/);
    expect(snapshot()).toEqual(rows);
    expect(sqlite.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY name").all()).toEqual(schema);
  });

  it.each(["PAYMENT_PENDING", "PAYMENT_REVIEW", "CANCELLED", "EXPIRED"])("0051 synchronizes old order UPDATE to %s and preserves locale/other locks", (state) => {
    migrate();
    order("intent-order", "DETAILS_COMPLETED");
    intent("intent-order");
    sqlite.exec("INSERT INTO order_eligibility_locks VALUES('synthetic-other-household','advance','SYNTHETIC-advance','synthetic')");
    sqlite.prepare("UPDATE orders SET state=?,updated_at=? WHERE id='intent-order'").run(state, now);
    expect(sqlite.prepare("SELECT state FROM order_confirmation_intents WHERE intent_id='intent-order'").get()).toEqual({ state: state === "PAYMENT_PENDING" ? "ADVANCE_PENDING" : state });
    const statuses = sqlite.prepare("SELECT stage_minutes,status FROM order_confirmation_intent_stages ORDER BY stage_minutes").all();
    expect(statuses).toEqual([10, 25, 30].map((stage) => ({ stage_minutes: stage, status: state === "PAYMENT_PENDING" || (state === "EXPIRED" && stage === 30) ? "PENDING" : "SUPPRESSED" })));
    expect(sqlite.prepare("SELECT locale FROM order_confirmation_intent_preferences").get()).toEqual({ locale: "ur" });
    expect(sqlite.prepare("SELECT count(*) AS n FROM order_eligibility_locks WHERE order_id='intent-order'").get()).toEqual({ n: ["CANCELLED", "EXPIRED"].includes(state) ? 0 : 1 });
    expect(sqlite.prepare("SELECT count(*) AS n FROM order_eligibility_locks WHERE order_id='advance'").get()).toEqual({ n: 1 });
  });

  it("0051 lets late review protect an expired intent and suppresses all stages without converting Advance to COD", () => {
    migrate();
    intent("advance");
    sqlite.exec("UPDATE orders SET state='EXPIRED' WHERE id='advance'; UPDATE payments SET review_state='REVIEW' WHERE order_id='advance'");
    expect(sqlite.prepare("SELECT state FROM order_confirmation_intents").get()).toEqual({ state: "PAYMENT_REVIEW" });
    expect(sqlite.prepare("SELECT DISTINCT status FROM order_confirmation_intent_stages").all()).toEqual([{ status: "SUPPRESSED" }]);
    expect(sqlite.prepare("SELECT method,expected_amount,review_state FROM payments WHERE order_id='advance'").get()).toEqual({ method: "JAZZCASH", expected_amount: 250, review_state: "REVIEW" });
    expect(sqlite.prepare("SELECT count(*) AS n FROM cod_order_details WHERE order_id='advance'").get()).toEqual({ n: 0 });
  });

  it.each([48, 49, 50, 51, 52])("RECOVERY_MODE durably accounts inbound without outbound on schema stage %s", async (schemaVersion) => {
    if (schemaVersion > 48) migrateThrough(schemaVersion);
    const migrated = schemaVersion === 52;
    const DB = dbAdapter();
    const send = vi.fn();
    const recoveryStore = createMemoryR2();
    const env = { DB, EVENTS: { send }, RECEIPTS: recoveryStore.bucket, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", RECOVERY_MODE: "true", COD_V1_ENABLED: "false", COD_ROLLOUT_MODE: "OFF", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: "synthetic-phone-id", META_APP_SECRET: "synthetic-secret", META_ACCESS_TOKEN: "synthetic-token", META_CAPI_ENABLED: "false", WHATSAPP_CHECKOUT_MODE: "guided", PAYMENT_CHOICE_RECOVERY_ENABLED: "true" } as never;
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Synthetic compatibility tests forbid network"); }));
    const response = await admin.fetch(new Request("https://admin.example.test/api/orders?tab=all", { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), env);
    expect(response.status).toBe(200);
    const body = await response.json() as { orders: Array<Record<string, unknown>> };
    expect(body.orders).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "cod", totalPayablePkr: 375, paymentStatus: "COD_PENDING" }),
      expect.objectContaining({ id: "advance", totalPayablePkr: 250, paymentStatus: "PENDING" }),
      expect.objectContaining({ id: "review", totalPayablePkr: 250, state: "PAYMENT_REVIEW" })
    ]));
    const financial = ["orders", "payments", "payment_receipts", "cod_order_details"].map((table) => sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
    const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "synthetic-phone-id" }, messages: [{ from: "923000000000", id: "synthetic-recovery-input", type: "text", text: { body: "CONFIRM_COD_ORDER" } }] } }] }] });
    const inbound = await api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", "synthetic-secret").update(payload).digest("hex")}` }, body: payload }), env);
    expect(inbound.status).toBe(200);
    expect(await inbound.json()).toMatchObject({ accepted: true, recoveryMode: true, autoReplies: 0, leadAccountingDeferred: !migrated });
    const payloadHash = createHash("sha256").update(payload).digest("hex");
    const archived = recoveryStore.objects.get(`recovery-inbound/${payloadHash}.json`);
    expect(archived).toBeDefined();
    expect(Buffer.from(archived!.body).toString("utf8")).toBe(payload);
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({ status: "RECOVERY_PAYLOAD_PENDING_0052" });
    if (!migrated) {
      expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id='message:synthetic-recovery-input'").get()).toEqual({ status: "RECOVERY_LEAD_PENDING_0052" });
      expect(sqlite.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='whatsapp_lead_accounting'").get()).toBeUndefined();
      migrateThrough();
    }
    await api.scheduled({ scheduledTime: Date.parse(now) } as ScheduledController, env);
    expect(sqlite.prepare("SELECT outcome,reason_code FROM whatsapp_lead_accounting").get()).toEqual({ outcome: "SUPPRESSED_RECOVERY_MODE", reason_code: migrated ? "RECOVERY_MODE_INTAKE_PAUSED" : "RECOVERY_MODE_SCHEMA0052_RECONCILIATION" });
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id='message:synthetic-recovery-input'").get()).toEqual({ status: "RECOVERY_SUPPRESSED" });
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({ status: "RECOVERY_PAYLOAD_RECONCILED" });
    expect(send).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(["orders", "payments", "payment_receipts", "cod_order_details"].map((table) => sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all())).toEqual(financial);
    expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("never acknowledges an inbound body until private R2 readback succeeds, then retries idempotently", async () => {
    const DB = dbAdapter();
    const recoveryStore = createMemoryR2();
    const send = vi.fn();
    const envFor = (RECEIPTS: R2Bucket) => ({ DB, EVENTS: { send }, RECEIPTS, DEPLOYMENT_STATE: "LOCAL", RECOVERY_MODE: "true", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: "synthetic-phone-id", META_APP_SECRET: "synthetic-secret", META_ACCESS_TOKEN: "synthetic-token", META_CAPI_ENABLED: "false" } as never);
    const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "synthetic-phone-id" }, messages: [{ from: "923000000000", id: "synthetic-r2-retry", timestamp: "1767225600", type: "text", text: { body: "SYNTHETIC RECOVERABLE" } }] } }] }] });
    const request = () => new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", "synthetic-secret").update(payload).digest("hex")}` }, body: payload });
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Synthetic durability tests forbid network"); }));
    const failingBucket = { ...recoveryStore.bucket, put: async () => { throw new Error("SYNTHETIC_R2_UNAVAILABLE"); } } as unknown as R2Bucket;
    const failed = await api.fetch(request(), envFor(failingBucket));
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: "RECOVERY_WEBHOOK_PAYLOAD_DURABILITY_UNAVAILABLE" });
    const payloadHash = createHash("sha256").update(payload).digest("hex");
    expect(recoveryStore.objects.size).toBe(0);
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({ status: "RECOVERY_PAYLOAD_STORE_PENDING" });

    const retry = await api.fetch(request(), envFor(recoveryStore.bucket));
    expect(retry.status).toBe(200);
    expect(Buffer.from(recoveryStore.objects.get(`recovery-inbound/${payloadHash}.json`)!.body).toString("utf8")).toBe(payload);
    expect(recoveryStore.writes).toEqual([`recovery-inbound/${payloadHash}.json`]);
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({ status: "RECOVERY_PAYLOAD_PENDING_0052" });
    migrate();
    await api.scheduled({ scheduledTime: Date.parse(now) } as ScheduledController, envFor(recoveryStore.bucket));
    expect(sqlite.prepare("SELECT outcome FROM whatsapp_lead_accounting").get()).toEqual({ outcome: "SUPPRESSED_RECOVERY_MODE" });
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({ status: "RECOVERY_PAYLOAD_RECONCILED" });
    expect(send).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("keeps backlog beyond one scheduled batch durable for the next Recovery tick", async () => {
    migrate();
    const DB = dbAdapter();
    const recoveryStore = createMemoryR2();
    const send = vi.fn();
    const env = { DB, EVENTS: { send }, RECEIPTS: recoveryStore.bucket, DEPLOYMENT_STATE: "LOCAL", RECOVERY_MODE: "true", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: "synthetic-phone-id", META_APP_SECRET: "synthetic-secret", META_ACCESS_TOKEN: "synthetic-token", META_CAPI_ENABLED: "false" } as never;
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Synthetic backlog tests forbid network"); }));
    for (let index = 0; index < 101; index++) {
      const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "synthetic-phone-id" }, messages: [{ from: `92300000${String(index).padStart(4, "0")}`, id: `synthetic-backlog-${index}`, timestamp: "1767225600", type: "text", text: { body: "SYNTHETIC RECOVERY" } }] } }] }] });
      const signature = createHmac("sha256", "synthetic-secret").update(payload).digest("hex");
      const response = await api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` }, body: payload }), env);
      expect(response.status).toBe(200);
    }
    expect(recoveryStore.objects.size).toBe(101);
    expect(send).not.toHaveBeenCalled();
    await api.scheduled({ scheduledTime: Date.parse(now) } as ScheduledController, env);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_RECONCILED'").get()).toEqual({ count: 100 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_PENDING_0052'").get()).toEqual({ count: 1 });
    await api.scheduled({ scheduledTime: Date.parse(now) } as ScheduledController, env);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_RECONCILED'").get()).toEqual({ count: 101 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_lead_accounting WHERE outcome='SUPPRESSED_RECOVERY_MODE'").get()).toEqual({ count: 101 });
    expect(send).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();

    const normalDefaultEnv=Object.assign({},env,{RECOVERY_MODE:"false"}) as never;
    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,normalDefaultEnv);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_RESUMED'").get()).toEqual({count:0});
    expect(sqlite.prepare("SELECT status,COUNT(*) AS count FROM whatsapp_events WHERE provider_event_id LIKE 'message:synthetic-backlog-%' GROUP BY status ORDER BY status").all()).toEqual([{status:"RECOVERY_SUPPRESSED",count:101}]);
    expect(send).not.toHaveBeenCalled();

    const normalEnv=Object.assign({},normalDefaultEnv,{RECOVERY_RESUME_AUTOMATION_ENABLED:"true"}) as never;
    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,normalEnv);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_RESUMED'").get()).toEqual({count:100});
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_RECONCILED'").get()).toEqual({count:1});
    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,normalEnv);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_RESUMED'").get()).toEqual({count:101});
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE status='RECOVERY_SUPPRESSED'").get()).toEqual({count:0});
    expect(sqlite.prepare("SELECT status,COUNT(*) AS count FROM whatsapp_events WHERE provider_event_id LIKE 'message:synthetic-backlog-%' GROUP BY status ORDER BY status").all()).toEqual([{status:"SUPPRESSED_SERVICE_WINDOW",count:101}]);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("resumes archived messages in provider timestamp order once and ignores a duplicate callback", async () => {
    migrate();
    const DB=dbAdapter();
    const recoveryStore=createMemoryR2();
    const queuedJobs:Array<{kind:string;idempotencyKey:string;entityId:string;schemaVersion:1}> = [];
    const queueSend=vi.fn(async(job:{kind:string;idempotencyKey:string;entityId:string;schemaVersion:1})=>{queuedJobs.push(job);});
    const recoveryEnv={DB,EVENTS:{send:queueSend},RECEIPTS:recoveryStore.bucket,DEPLOYMENT_STATE:"LOCAL",RECOVERY_MODE:"true",WHATSAPP_PROVIDER:"meta",META_PROVIDER_ENABLED:"true",META_PHONE_NUMBER_ID:"synthetic-phone-id",META_APP_SECRET:"synthetic-secret",META_ACCESS_TOKEN:"synthetic-token",META_CAPI_ENABLED:"false",PAYMENT_CHOICE_RECOVERY_ENABLED:"false",ORDER_INTENT_AUTOMATION_ENABLED:"false"} as never;
    const sentBodies:Record<string,unknown>[]=[];
    const providerFetch=vi.fn(async(_url:unknown,init:RequestInit)=>{sentBodies.push(JSON.parse(String(init.body)) as Record<string,unknown>);return Response.json({messages:[{id:`synthetic-provider-${sentBodies.length}`} ]});});
    vi.stubGlobal("fetch",providerFetch);
    const providerNow=Math.floor(Date.now()/1000);
    const sender="923001234567";
    const freeEvidence={fep:{sourceType:"CTWA_AD",platform:"ANDROID",clickIdHash:"d".repeat(64),referralAt:new Date((providerNow-120)*1000).toISOString(),firstBusinessResponseAt:new Date((providerNow-60)*1000).toISOString(),expiryVerified:true,verifiedAt:new Date((providerNow-30)*1000).toISOString(),verifiedExpiresAt:new Date((providerNow+6*24*60*60)*1000).toISOString(),expiryEvidenceRef:"synthetic-meta-expiry-evidence"},pricing:{verified:true,billable:false,basis:"FEP",type:"free_entry_point",category:"REFERRAL_CONVERSION",messageCategory:"SERVICE",pricingModel:"PMP",form:"FREEFORM",evidenceRef:"synthetic-meta-pricing-evidence",observedAt:new Date((providerNow-30)*1000).toISOString(),verifiedAt:new Date((providerNow-30)*1000).toISOString(),validUntil:new Date((providerNow+60*60)*1000).toISOString()}};
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at) VALUES(?,?,'NEW',?,?,?)").run("synthetic-resume-conversation",sender,JSON.stringify({freeMessagingEvidence:freeEvidence}),now,now);
    const firstId="synthetic-resume-start";
    const secondId="synthetic-resume-language";
    const body=JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"synthetic-phone-id"},messages:[
      {from:sender,id:secondId,timestamp:String(providerNow-30),type:"interactive",interactive:{type:"button_reply",button_reply:{id:"LANG_EN",title:"English"}}},
      {from:sender,id:firstId,timestamp:String(providerNow-60),type:"text",text:{body:"START"},referral:{source_type:"ad",ctwa_clid:"synthetic-resume-ctwa"}}
    ]}}]}]});
    const request=()=>new Request("https://api.example.test/webhooks/whatsapp",{method:"POST",headers:{"content-type":"application/json","x-hub-signature-256":`sha256=${createHmac("sha256","synthetic-secret").update(body).digest("hex")}`},body});
    expect((await api.fetch(request(),recoveryEnv)).status).toBe(200);
    const initialOrderCount=sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get();
    const payloadHash=createHash("sha256").update(body).digest("hex");
    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,recoveryEnv);
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id='message:synthetic-resume-start'").get()).toEqual({status:"RECOVERY_SUPPRESSED"});
    expect(sentBodies).toHaveLength(0);
    sqlite.prepare("UPDATE whatsapp_events SET status='RECOVERY_PAYLOAD_RESUMING' WHERE provider_event_id=?").run(`recovery-payload:${payloadHash}`);
    sqlite.prepare("UPDATE whatsapp_events SET status='RECOVERY_RESUME_PROCESSING' WHERE payload_hash=? AND provider_event_id IN (?,?)").run(payloadHash,`message:${firstId}`,`message:${secondId}`);

    const normalEnv=Object.assign({},recoveryEnv,{RECOVERY_MODE:"false",RECOVERY_RESUME_AUTOMATION_ENABLED:"true"}) as never;
    const resumeTime=Date.now();
    await Promise.all([
      api.scheduled({scheduledTime:resumeTime} as ScheduledController,normalEnv),
      api.scheduled({scheduledTime:resumeTime} as ScheduledController,normalEnv)
    ]);
    for(const job of queuedJobs){
      const queuedMessage={body:job,attempts:0,ack:vi.fn(),retry:vi.fn()};
      await api.queue({messages:[queuedMessage]} as never,normalEnv);
      expect(queuedMessage.retry).not.toHaveBeenCalled();
    }
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({status:"RECOVERY_PAYLOAD_RESUMED"});
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`message:${firstId}`)).toEqual({status:"RESPONSE_ACCEPTED"});
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`message:${secondId}`)).toEqual({status:"RESPONSE_ACCEPTED"});
    expect(sentBodies).toHaveLength(2);
    expect(sqlite.prepare("SELECT state,last_inbound_at FROM whatsapp_conversations WHERE wa_id=?").get(sender)).toEqual({state:"LANGUAGE",last_inbound_at:new Date((providerNow-30)*1000).toISOString()});
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id='message:synthetic-resume-start'").get()).toEqual({status:"RESPONSE_ACCEPTED"});
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id='message:synthetic-resume-language'").get()).toEqual({status:"RESPONSE_ACCEPTED"});
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({status:"RECOVERY_PAYLOAD_RESUMED"});
    expect(sentBodies).toHaveLength(2);
    expect(queueSend).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual(initialOrderCount);

    expect((await api.fetch(request(),normalEnv)).status).toBe(200);
    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,normalEnv);
    expect(sentBodies).toHaveLength(2);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE provider_message_id IS NOT NULL").get()).toEqual({count:2});
    expect(Buffer.from(recoveryStore.objects.get(`recovery-inbound/${payloadHash}.json`)!.body).toString("utf8")).toBe(body);
  });

  it("restarts an interrupted event replay without resending an unknown accepted message", async () => {
    migrate();
    const DB=dbAdapter();
    const recoveryStore=createMemoryR2();
    const queueSend=vi.fn();
    const env={DB,EVENTS:{send:queueSend},RECEIPTS:recoveryStore.bucket,DEPLOYMENT_STATE:"LOCAL",RECOVERY_MODE:"false",RECOVERY_RESUME_AUTOMATION_ENABLED:"true",WHATSAPP_PROVIDER:"meta",META_PROVIDER_ENABLED:"true",META_PHONE_NUMBER_ID:"synthetic-phone-id",META_APP_SECRET:"synthetic-secret",META_ACCESS_TOKEN:"synthetic-token",META_CAPI_ENABLED:"false",PAYMENT_CHOICE_RECOVERY_ENABLED:"false",ORDER_INTENT_AUTOMATION_ENABLED:"false"} as never;
    const providerFetch=vi.fn(async()=>{throw new DOMException("Synthetic accepted request timeout","AbortError");});
    vi.stubGlobal("fetch",providerFetch);
    const providerNow=Math.floor(Date.now()/1000);
    const body=JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"synthetic-phone-id"},messages:[{from:"923001234568",id:"synthetic-resume-unknown",timestamp:String(providerNow-10),type:"text",text:{body:"START"}}]}}]}]});
    const payloadHash=createHash("sha256").update(body).digest("hex");
    await storeRecoveryWebhookPayload(recoveryStore.bucket,new TextEncoder().encode(body).buffer as ArrayBuffer);
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-resume-marker",`recovery-payload:${payloadHash}`,"RECOVERY_PAYLOAD",payloadHash,"RECOVERY_PAYLOAD_RECONCILED","synthetic-recovery",new Date(providerNow*1000).toISOString());
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-resume-event","message:synthetic-resume-unknown","MESSAGE",payloadHash,"RECOVERY_RESUME_PROCESSING","synthetic-recovery",new Date(providerNow*1000).toISOString());
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-resume-lock","recovery-resume-global-lock","RECOVERY_RESUME_LOCK","release-031","LOCKED","release-031",new Date(Date.now()-10*60_000).toISOString());
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-resume-marker-lock",`recovery-resume-lock:${payloadHash}`,"RECOVERY_RESUME_LOCK",payloadHash,"LOCKED","synthetic-recovery",new Date(Date.now()-10*60_000).toISOString());
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,kind,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-resume-send","conversation_reply:synthetic-resume-unknown","CONVERSATION_REPLY","SENDING",1,new Date(Date.now()-10*60_000).toISOString(),new Date(Date.now()-10*60_000).toISOString());

    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,env);
    expect(providerFetch).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT status FROM outbound_messages WHERE idempotency_key=?").get("conversation_reply:synthetic-resume-unknown")).toEqual({status:"UNKNOWN_ACCEPTANCE"});
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get("message:synthetic-resume-unknown")).toEqual({status:"UNRESOLVED_UNKNOWN_ACCEPTANCE"});
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({status:"RECOVERY_PAYLOAD_RESUMED"});
  });

  it("quarantines CAPI backlog in capped batches and never sends or redrives dead letters", async () => {
    migrate();
    const DB=dbAdapter();
    const recoveryStore=createMemoryR2();
    const queueSend=vi.fn();
    const env={DB,EVENTS:{send:queueSend},RECEIPTS:recoveryStore.bucket,DEPLOYMENT_STATE:"LOCAL",RECOVERY_MODE:"false",WHATSAPP_PROVIDER:"meta",META_PROVIDER_ENABLED:"true",META_PHONE_NUMBER_ID:"synthetic-phone-id",META_APP_SECRET:"synthetic-secret",META_ACCESS_TOKEN:"synthetic-token",META_CAPI_ENABLED:"true",PAYMENT_CHOICE_RECOVERY_ENABLED:"false",ORDER_INTENT_AUTOMATION_ENABLED:"false"} as never;
    const noNetwork=vi.fn(()=>{throw new Error("CAPI release guard must prevent provider access");});
    vi.stubGlobal("fetch",noNetwork);
    const at=new Date().toISOString();
    const seed=(key:string,status:string,kind="CAPI_LEAD")=>{
      sqlite.prepare("INSERT INTO capi_events(id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING',?,?)").run(`capi-row-${key}`,key,kind==="CAPI_LEAD"?"Lead":"Purchase","cod","synthetic-customer",at,at);
      sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(`capi-job-${key}`,key,kind,"cod","{}",status,0,at,at,at);
    };
    seed("queue-capi","PENDING");
    for(let index=0;index<101;index++)seed(`capi-${index}`,"PENDING");
    seed("dead-purchase-1","DEAD_LETTER","CAPI_PURCHASE");
    seed("dead-purchase-2","DEAD_LETTER","CAPI_PURCHASE");

    const queueMessage={body:{kind:"CAPI_LEAD",idempotencyKey:"queue-capi",entityId:"entity-queue-capi",schemaVersion:1 as const},attempts:0,ack:vi.fn(),retry:vi.fn()};
    await api.queue({messages:[queueMessage]} as never,env);
    expect(queueMessage.ack).toHaveBeenCalledOnce();
    expect(queueMessage.retry).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key='queue-capi'").get()).toEqual({status:"QUARANTINED_CAPI_RELEASE_OFF"});

    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,env);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='CAPI_LEAD' AND status='QUARANTINED_CAPI_RELEASE_OFF'").get()).toEqual({count:101});
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='CAPI_LEAD' AND status='PENDING'").get()).toEqual({count:1});
    await api.scheduled({scheduledTime:Date.now()+60_000} as ScheduledController,env);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='CAPI_LEAD' AND status='QUARANTINED_CAPI_RELEASE_OFF'").get()).toEqual({count:102});
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='CAPI_PURCHASE' AND status='DEAD_LETTER'").get()).toEqual({count:2});
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events WHERE send_status='QUARANTINED_CAPI_RELEASE_OFF'").get()).toEqual({count:102});
    expect(noNetwork).not.toHaveBeenCalled();
    expect(queueSend).not.toHaveBeenCalled();
  });

  it("fails closed on schema0048 until the0052 accounting ledger exists", async () => {
    migrateThrough(48);
    const DB=dbAdapter();
    const send=vi.fn();
    const now=new Date().toISOString();
    sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING',0,?,?,?)")
      .run("schema48-capi-job","schema48-capi","CAPI_LEAD","synthetic-only","{}",now,now,now);
    const env={DB,EVENTS:{send},RECOVERY_MODE:"false",META_CAPI_ENABLED:"true",DEPLOYMENT_STATE:"LOCAL"} as never;
    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,env);
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key='schema48-capi'").get()).toEqual({status:"PENDING"});
    const message={body:{kind:"CAPI_LEAD",idempotencyKey:"schema48-capi",entityId:"synthetic-only",schemaVersion:1 as const},attempts:0,ack:vi.fn(),retry:vi.fn()};
    await api.queue({messages:[message]} as never,env);
    expect(message.retry).toHaveBeenCalledWith({delaySeconds:300});
    expect(message.ack).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key='schema48-capi'").get()).toEqual({status:"PENDING"});
    expect(send).not.toHaveBeenCalled();
  });

  it.each([48, 49, 50, 51])( "holds schema-%s status callbacks for retry, then captures billable evidence after 0052", async (schemaVersion) => {
    if (schemaVersion > 48) migrateThrough(schemaVersion);
    const DB = dbAdapter();
    const send = vi.fn();
    const recoveryStore = createMemoryR2();
    const env = { DB, EVENTS: { send }, RECEIPTS: recoveryStore.bucket, DEPLOYMENT_STATE: "LOCAL", RECOVERY_MODE: "true", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: "synthetic-phone-id", META_APP_SECRET: "synthetic-secret", META_ACCESS_TOKEN: "synthetic-token", META_CAPI_ENABLED: "false" } as never;
    const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "synthetic-phone-id" }, messages: [{ from: "923000000000", id: "synthetic-recovery-mixed-message", timestamp: "1767225600", type: "text", text: { body: "SYNTHETIC RECOVERY" } }], statuses: [{ id: "synthetic-provider-message", recipient_id: "923000000000", status: "delivered", timestamp: "1767225600", pricing: { billable: true, category: "utility", pricing_model: "CBP" } }] } }] }] });
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Synthetic compatibility tests forbid network"); }));
    const request = () => new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", "synthetic-secret").update(payload).digest("hex")}` }, body: payload });
    const response = await api.fetch(request(), env);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "RECOVERY_STATUS_RECONCILIATION_REQUIRED", eventCount: 2 });
    const payloadHash = createHash("sha256").update(payload).digest("hex");
    expect(Buffer.from(recoveryStore.objects.get(`recovery-inbound/${payloadHash}.json`)!.body).toString("utf8")).toBe(payload);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE payload_hash=? AND event_type<>'RECOVERY_PAYLOAD'").get(payloadHash)).toEqual({ count: 2 });
    expect(sqlite.prepare("SELECT event_type,status FROM whatsapp_events WHERE provider_event_id LIKE 'status:%'").get()).toEqual({ event_type: "STATUS", status: "RECOVERY_STATUS_RECONCILIATION_REQUIRED" });
    expect(sqlite.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='whatsapp_billing_incidents'").get()).toBeUndefined();
    migrate();
    await api.scheduled({ scheduledTime: Date.parse(now) } as ScheduledController, env);
    expect(sqlite.prepare("SELECT event_type,status FROM whatsapp_events WHERE provider_event_id LIKE 'status:%'").get()).toEqual({ event_type: "STATUS", status: "delivered" });
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id='message:synthetic-recovery-mixed-message'").get()).toEqual({ status: "RECOVERY_SUPPRESSED" });
    expect(sqlite.prepare("SELECT outcome FROM whatsapp_lead_accounting").get()).toEqual({ outcome: "SUPPRESSED_RECOVERY_MODE" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_billing_incidents").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_system_send_pauses WHERE status='ACTIVE'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`recovery-payload:${payloadHash}`)).toEqual({ status: "RECOVERY_PAYLOAD_RECONCILED" });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
