// Task087 (synthetic): GFS-COD-FALLBACK-001 and the T+10/20/25/30 schedule on migration 0061.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { d1Changes } from "./helpers/d1-changes.js";
import { anchorOrderIntentOnDelivery, expireDueOrderIntents, expireOrderIntent, orderIntentCodFallbackConfirmedText, orderIntentPaymentMessage, orderIntentReminderText, orderIntentStatusLine, ORDER_INTENT_VERSION, queueDueOrderIntentReminders } from "../apps/api/src/order-intent.js";
import { codFallbackDisclosure, recordCodFallbackAuthorization } from "../apps/api/src/order-intent-fallback.js";

let sqlite: DatabaseSync;
function makeDb(): D1Database {
  return {
    prepare(sql: string) {
      let values: SQLInputValue[] = [];
      const s = {
        bind: (...a: SQLInputValue[]) => { values = a; return s; },
        first: async <T>() => sqlite.prepare(sql).get(...values) as T | undefined,
        all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
        run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) } })
      };
      return s;
    },
    batch: async (list: Array<{ run: () => Promise<unknown> }>) => {
      sqlite.exec("BEGIN");
      try { const r = []; for (const s of list) r.push(await s.run()); sqlite.exec("COMMIT"); return r; } catch (e) { sqlite.exec("ROLLBACK"); throw e; }
    }
  } as unknown as D1Database;
}

const T0 = Date.parse("2026-12-20T10:00:00.000Z");
const at = (m: number) => new Date(T0 + m * 60_000);
const iso = (m: number) => at(m).toISOString();
const hash = "a".repeat(64), hash2 = "b".repeat(64);

function applyMigrations(upTo = "9999") {
  for (const f of readdirSync("migrations").filter((x) => /^\d{4}_.*\.sql$/.test(x) && x.slice(0, 4) <= upTo).sort()) sqlite.exec(readFileSync(`migrations/${f}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
}

function seed(opts: { locale?: "en" | "ur"; test?: boolean; stages?: boolean; method?: string | null; orderState?: string } = {}) {
  const n = iso(0), k = opts.test ? 1 : 0;
  sqlite.prepare("UPDATE cod_configuration SET enabled=1,fee_pkr=125,revision='rev-1',collection_policy_hash=?,remittance_policy_hash=?,updated_by='synthetic',updated_at=? WHERE id='default'").run(hash, hash2, n);
  sqlite.prepare("INSERT INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES('Synthetic',250,1,?,?)").run(n, n);
  sqlite.prepare("INSERT INTO customers(id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES('c','923000000001','Synthetic','1 Synthetic St','Near','City','0000','0000','h',?,?)").run(n, n);
  sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at) VALUES('conv','923000000001','PAYMENT_PENDING',?,'in',?,?,?)").run(JSON.stringify({ language: opts.locale ?? "en", intentId: "i", orderId: "o" }), n, n, n);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,province,state,payment_status,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason,created_at,updated_at) VALUES('o','SYN-1','c','SYNTHETIC',1,0,250,250,'Synthetic',?,'PENDING',?,?,?,?,?)").run(opts.orderState ?? "PAYMENT_PENDING", k, k, k ? "RECIPIENT_SCOPED_TEST_ORDER" : null, n, n);
  sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,created_at,updated_at) VALUES('p','o',?,250,'PENDING',?,?)").run(opts.method === undefined ? "JAZZCASH" : opts.method, n, n);
  sqlite.prepare("INSERT INTO order_confirmation_intents(intent_id,workflow_version,order_id,conversation_id,state,advance_total_pkr,cod_enabled,cod_fee_pkr,cod_total_pkr,cod_policy_revision,collection_policy_hash,remittance_policy_hash,presentation_message_id,presented_at,deadline_at,created_at,updated_at) VALUES('i',?,'o','conv','ADVANCE_PENDING',250,1,125,375,'rev-1',?,?,'wamid-syn',?,?,?,?)").run(ORDER_INTENT_VERSION, hash, hash2, iso(0), iso(30), n, n);
  sqlite.prepare("INSERT INTO order_confirmation_intent_preferences(intent_id,locale,created_at) VALUES('i',?,?)").run(opts.locale ?? "en", n);
  if (opts.stages !== false) for (const m of [10, 20, 25, 30]) sqlite.prepare(`INSERT INTO ${m === 20 ? "order_confirmation_intent_followup_stages" : "order_confirmation_intent_stages"}(intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at) VALUES('i',?,?,'PENDING',?,?,?)`).run(m, iso(m), `order-intent:i:${ORDER_INTENT_VERSION}:T${m}`, n, n);
}
const ALL = "(SELECT * FROM order_confirmation_intent_stages UNION ALL SELECT * FROM order_confirmation_intent_followup_stages)";

const warned = () => sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE intent_id='i' AND stage_minutes=10").run();
const order = () => sqlite.prepare("SELECT state,payment_status FROM orders WHERE id='o'").get();
const count = (sql: string) => (sqlite.prepare(`SELECT COUNT(*) n FROM ${sql}`).get() as { n: number }).n;
async function authorize(locale: "en" | "ur" = "en", event = "wamid-consent") {
  const disclosure = await codFallbackDisclosure(orderIntentPaymentMessage(locale, "FS-TEST-0001", 250, 375, 125, true), locale, 250, 375, 125);
  return recordCodFallbackAuthorization(makeDb(), { intentId: "i", orderId: "o", disclosure, consentAction: "PAY_ADVANCE", providerEventId: event, now: at(2) });
}

describe("Task087 COD fallback on migration 0061", () => {
  beforeEach(() => { sqlite = new DatabaseSync(":memory:"); applyMigrations(); });

  it("discloses the exact amounts and the fallback in both languages, compactly", () => {
    // GFS-PAYMENT-MESSAGE-DESIGN-001: the fallback terms are the last line, only while COD fallback is active.
    expect(orderIntentPaymentMessage("en", "FS-TEST-0001", 250, 375, 125, true)).toBe("*Order Details Confirmed!* ✅\nOrder: FS-TEST-0001\n\n*Choose your payment option.*\n\n🟢 *ADVANCE PAYMENT*\n*Rs.250*\nPay now.\n\n━━━━━━━━━━━━━━━\n\n🚚 *CASH ON DELIVERY*\n*Rs.375*\n*Includes Rs.125 Cash Collection Fee.*\nPay when you receive your parcel.");
    expect(orderIntentPaymentMessage("ur", "FS-TEST-0001", 250, 375, 125, true)).toBe("*آرڈر کی تفصیلات کی تصدیق ہو گئی!* ✅\nآرڈر: FS-TEST-0001\n\n*اپنی ادائیگی کا طریقہ منتخب کریں۔*\n\n🟢 *ایڈوانس ادائیگی*\n*250 روپے*\nابھی ادائیگی کریں۔\n\n━━━━━━━━━━━━━━━\n\n🚚 *ڈلیوری پر ادائیگی*\n*375 روپے*\n*اس میں 125 روپے کیش کلیکشن فیس شامل ہے۔*\nپارسل ملنے پر ادائیگی کریں۔");
    expect(orderIntentPaymentMessage("en", "FS-TEST-0001", 250, 375, 125)).toBe("*Order Details Confirmed!* ✅\nOrder: FS-TEST-0001\n\n*Choose your payment option.*\n\n🟢 *ADVANCE PAYMENT*\n*Rs.250*\nPay now.\n\n━━━━━━━━━━━━━━━\n\n🚚 *CASH ON DELIVERY*\n*Rs.375*\n*Includes Rs.125 Cash Collection Fee.*\nPay when you receive your parcel.");
    expect(orderIntentReminderText(20, "en", undefined, "10 minutes")).toBe("Reminder: 10 minutes left to confirm your order.");
    expect(orderIntentReminderText(20, "ur", undefined, "10 منٹ")).toContain("10 منٹ باقی");
    expect(orderIntentStatusLine("en", "5 minutes", 250, 375)).toBe("⏳ 5 minutes left · Advance PKR 250 · COD PKR 375");
    expect(orderIntentCodFallbackConfirmedText("SYN-1", 375, "en")).toContain("Pay only Rs.375");
    expect(orderIntentCodFallbackConfirmedText("SYN-1", 375, "ur")).toContain("375 روپے");
  });

  it("records the authorization once, bound to the intent's own quote; refuses mismatch and missing disclosure", async () => {
    seed();
    expect(await authorize()).toBe("RECORDED");
    expect(await authorize("en", "wamid-consent-2")).toBe("EXISTING");
    expect(count("order_intent_cod_fallback_authorizations")).toBe(1);
    expect(count("audit_log WHERE action='COD_FALLBACK_AUTHORIZED' AND actor_type='CUSTOMER'")).toBe(1);
    expect(() => sqlite.prepare("UPDATE order_intent_cod_fallback_authorizations SET cod_total_pkr=1").run()).toThrow(/IMMUTABLE/);
    expect(() => sqlite.prepare("DELETE FROM order_intent_cod_fallback_authorizations").run()).toThrow(/IMMUTABLE/);
    sqlite.close(); sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed();
    const wrong = await codFallbackDisclosure("x", "en", 250, 500, 125);
    expect(await recordCodFallbackAuthorization(makeDb(), { intentId: "i", orderId: "o", disclosure: wrong, consentAction: "PAY_ADVANCE", providerEventId: "e", now: at(2) })).toBe("NOT_RECORDED");
    expect(await recordCodFallbackAuthorization(makeDb(), { intentId: "i", orderId: "o", disclosure: undefined, consentAction: "PAY_ADVANCE", providerEventId: "e", now: at(2) })).toBe("NOT_RECORDED");
    expect(count("order_intent_cod_fallback_authorizations")).toBe(0);
  });

  it("anchors T+10, T+20, T+25 and T+30 and queues each reminder once, at its time; a stale T+10 is suppressed", async () => {
    seed({ stages: false });
    sqlite.prepare("UPDATE order_confirmation_intents SET presented_at=NULL,deadline_at=NULL,state='PRESENTATION_PENDING'").run();
    sqlite.prepare("INSERT INTO whatsapp_delivery_receipts VALUES('wamid-syn','DELIVERED',?,?)").run(iso(0), iso(0));
    const db = makeDb();
    expect(await anchorOrderIntentOnDelivery(db, "i", "wamid-syn", at(0.1))).toBe(true);
    expect(sqlite.prepare(`SELECT stage_minutes m,due_at d FROM ${ALL} ORDER BY m`).all()).toEqual([10, 20, 25, 30].map((m) => ({ m, d: iso(m) })));
    expect(await queueDueOrderIntentReminders(db, at(9))).toBe(0);
    expect(await queueDueOrderIntentReminders(db, at(20))).toBe(1); // T+10 is stale once T+20 is due
    expect(sqlite.prepare("SELECT status FROM order_confirmation_intent_followup_stages").get()).toEqual({ status: "QUEUED" });
    expect(sqlite.prepare("SELECT status,last_error FROM order_confirmation_intent_stages WHERE stage_minutes=10").get()).toEqual({ status: "SUPPRESSED", last_error: "ORDER_INTENT_REMINDER_STALE" });
    expect(await queueDueOrderIntentReminders(db, at(20.5))).toBe(0);
    expect(await queueDueOrderIntentReminders(db, at(25))).toBe(1);
    expect(sqlite.prepare("SELECT idempotency_key k FROM outbox_jobs ORDER BY k").all().map((r) => (r as { k: string }).k.slice(-3))).toEqual(["T20", "T25"]);
  });

  it.each(["en", "ur"] as const)("converts an authorized, warned, unpaid order to COD_PENDING exactly once at T+30 (%s)", async (locale) => {
    seed({ locale });
    expect(await authorize(locale)).toBe("RECORDED");
    warned();
    const db = makeDb();
    expect(await expireOrderIntent(db, "i", at(29), { codFallbackEnabled: true })).toBe("NOT_DUE");
    expect(await expireDueOrderIntents(db, at(30), { codFallbackEnabled: true })).toBe(1);
    expect(await expireDueOrderIntents(db, at(31), { codFallbackEnabled: true })).toBe(0);
    expect(await expireOrderIntent(db, "i", at(32), { codFallbackEnabled: true })).toBe("ALREADY_RESOLVED");
    expect(order()).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });
    expect(sqlite.prepare("SELECT quoted_total_pkr,cod_fee_pkr,base_amount_pkr,test_hold,status FROM cod_order_details").all()).toEqual([{ quoted_total_pkr: 375, cod_fee_pkr: 125, base_amount_pkr: 250, test_hold: 0, status: "COD_PENDING" }]);
    expect(sqlite.prepare("SELECT method,review_state FROM payments").get()).toEqual({ method: null, review_state: "COD_PENDING" });
    expect(sqlite.prepare("SELECT state FROM order_confirmation_intents").get()).toEqual({ state: "CONFIRMED_COD" });
    expect(count("audit_log WHERE action='COD_ORDER_CONFIRMED' AND actor_type='CUSTOMER' AND json_extract(metadata_json,'$.consentSource')='COD_FALLBACK_AUTHORIZATION' AND CAST(json_extract(metadata_json,'$.totalPkr') AS INTEGER)=375")).toBe(1);
    expect(count("audit_log WHERE action='COD_FALLBACK_CONVERTED'")).toBe(1);
    expect(count("order_intent_cod_fallback_conversions")).toBe(1);
    expect(sqlite.prepare("SELECT status,last_error FROM order_confirmation_intent_stages WHERE stage_minutes=30").get()).toEqual({ status: "QUEUED", last_error: null });
    expect(sqlite.prepare("SELECT json_extract(payload_json,'$.outcome') o,json_extract(payload_json,'$.locale') l FROM outbox_jobs WHERE idempotency_key LIKE '%:T30'").all()).toEqual([{ o: "COD_FALLBACK", l: locale }]);
    expect(sqlite.prepare("SELECT state FROM whatsapp_conversations").get()).toEqual({ state: "COD_PENDING" });
    expect(count("orders WHERE state='EXPIRED'")).toBe(0);
    expect(() => sqlite.prepare("DELETE FROM order_intent_cod_fallback_conversions").run()).toThrow(/IMMUTABLE/);
  });

  it("never converts without the feature switch, without authorization, or when nobody was warned", async () => {
    seed(); await authorize(); warned();
    expect(await expireDueOrderIntents(makeDb(), at(30))).toBe(0);
    expect(order()).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING" });
    expect(sqlite.prepare("SELECT json_extract(details_json,'$.reason') r FROM order_intent_reviews").get()).toEqual({ r: "FALLBACK_DISABLED" });
    expect(count("cod_order_details")).toBe(0);

    sqlite.close(); sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed(); warned();
    expect(await expireDueOrderIntents(makeDb(), at(30), { codFallbackEnabled: true })).toBe(0);
    expect(order()).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING" });
    expect(sqlite.prepare("SELECT json_extract(details_json,'$.reason') r,json_extract(details_json,'$.fallbackAuthorized') a FROM order_intent_reviews").get()).toEqual({ r: "NO_CONSENT", a: 0 });
    expect(count("cod_order_details")).toBe(0);

    sqlite.close(); sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed(); await authorize();
    expect(await expireDueOrderIntents(makeDb(), at(30), { codFallbackEnabled: true })).toBe(0);
    expect(order()).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING" });
    expect(sqlite.prepare("SELECT reason FROM order_intent_reviews").get()).toEqual({ reason: "FALLBACK_NOT_DELIVERABLE" });
    expect(count("cod_order_details")).toBe(0);
  });

  it("protects receipts, TIDs, cancellation, holds and a changed COD policy", async () => {
    // Receipt before the deadline: review of the payment, never COD.
    seed(); await authorize(); warned();
    sqlite.prepare("INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES('r','p','o','m','k','s','image/png',1,?,?)").run(iso(5), iso(5));
    expect(await expireOrderIntent(makeDb(), "i", at(30), { codFallbackEnabled: true })).toBe("PAYMENT_REVIEW");
    expect(count("cod_order_details")).toBe(0);

    // A typed TID, without a receipt.
    sqlite.close(); sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed(); await authorize(); warned();
    sqlite.prepare("UPDATE payments SET customer_transaction_reference='synthetic-tid' WHERE id='p'").run();
    expect(await expireOrderIntent(makeDb(), "i", at(30), { codFallbackEnabled: true })).toBe("PAYMENT_REVIEW");
    expect(count("cod_order_details")).toBe(0);

    // Explicit cancellation wins.
    sqlite.close(); sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed(); await authorize(); warned();
    sqlite.prepare("UPDATE orders SET state='CANCELLED',payment_status='CANCELLED' WHERE id='o'").run();
    expect(await expireOrderIntent(makeDb(), "i", at(30), { codFallbackEnabled: true })).toBe("ALREADY_RESOLVED");
    expect(count("cod_order_details")).toBe(0);

    // COD policy changed after the disclosure: operator review, no conversion.
    sqlite.close(); sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed(); await authorize(); warned();
    sqlite.prepare("UPDATE cod_configuration SET revision='rev-2'").run();
    expect(await expireOrderIntent(makeDb(), "i", at(30), { codFallbackEnabled: true })).toBe("REVIEW");
    expect(sqlite.prepare("SELECT reason FROM order_intent_reviews").get()).toEqual({ reason: "FALLBACK_POLICY_CHANGED" });
    expect(order()).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING" });

    // Financial/fulfillment hold: never converted.
    sqlite.close(); sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed(); await authorize(); warned();
    sqlite.exec("DROP TRIGGER IF EXISTS test_order_hold_immutable");
    sqlite.prepare("UPDATE orders SET financial_fulfillment_hold=1 WHERE id='o'").run();
    expect(await expireOrderIntent(makeDb(), "i", at(30), { codFallbackEnabled: true })).toBe("REVIEW");
    expect(count("cod_order_details")).toBe(0);
  });

  it("a receipt arriving at the deadline of an authorized order is reviewed, not converted or expired", async () => {
    seed(); await authorize(); warned();
    expect(await expireOrderIntent(makeDb(), "i", at(30.2), { lateEvidence: true })).toBe("REVIEW");
    expect(sqlite.prepare("SELECT reason FROM order_intent_reviews").get()).toEqual({ reason: "LATE_PAYMENT_EVIDENCE" });
    expect(order()).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING" });
    expect(await expireDueOrderIntents(makeDb(), at(31), { codFallbackEnabled: true })).toBe(0);
    expect(count("cod_order_details")).toBe(0);
  });

  it("closes a review once with actor and outcome; it can never be deleted", async () => {
    seed();
    expect(await expireOrderIntent(makeDb(), "i", at(30))).toBe("REVIEW");
    expect(() => sqlite.prepare("UPDATE order_intent_reviews SET resolved_at=? WHERE intent_id='i'").run(iso(40))).toThrow(/CHECK/);
    sqlite.prepare("UPDATE order_intent_reviews SET resolved_at=?,resolved_by='synthetic-admin',resolution='EXPIRED_BY_OPERATOR' WHERE intent_id='i'").run(iso(40));
    expect(() => sqlite.prepare("UPDATE order_intent_reviews SET resolution='PAID' WHERE intent_id='i'").run()).toThrow(/IMMUTABLE/);
    expect(() => sqlite.prepare("DELETE FROM order_intent_reviews").run()).toThrow(/IMMUTABLE/);
  });
});

describe("Task087 migration 0061 compatibility", () => {
  it("is additive: existing rows and schema objects are unchanged, it re-applies cleanly, and old code paths still work", async () => {
    sqlite = new DatabaseSync(":memory:");
    applyMigrations("0060");
    seed({ stages: false });
    for (const m of [10, 25, 30]) sqlite.prepare("INSERT INTO order_confirmation_intent_stages(intent_id,stage_minutes,due_at,status,idempotency_key,last_error,created_at,updated_at) VALUES('i',?,?,?,?,?,?,?)").run(m, iso(m), m === 10 ? "SENT" : "PENDING", `order-intent:i:${ORDER_INTENT_VERSION}:T${m}`, null, iso(0), iso(0));
    const rows = sqlite.prepare("SELECT * FROM order_confirmation_intent_stages ORDER BY stage_minutes").all();
    const schema = sqlite.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all();
    expect(await authorize()).toBe("NOT_RECORDED"); // without 0061 nothing can be authorized and nothing breaks
    const migration = readFileSync("migrations/0061_order_intent_cod_fallback_and_t20.sql", "utf8");
    sqlite.exec(migration);
    const after = sqlite.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all();
    for (const object of schema) expect(after).toContainEqual(object);
    sqlite.exec(migration);
    expect(sqlite.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all()).toEqual(after);
    expect(sqlite.prepare("SELECT * FROM order_confirmation_intent_stages ORDER BY stage_minutes").all()).toEqual(rows);
    expect(sqlite.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    // The old (live) stage table still refuses T+20, so old code never sees it; T+20 has its own table.
    expect(() => sqlite.prepare("INSERT INTO order_confirmation_intent_stages(intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at) VALUES('i',20,?,'PENDING','k20',?,?)").run(iso(1), iso(1), iso(1))).toThrow(/CHECK/);
    sqlite.prepare("INSERT INTO order_confirmation_intent_followup_stages(intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at) VALUES('i',20,?,'PENDING','k20',?,?)").run(iso(20), iso(0), iso(0));
    // Cancelling the order suppresses T+20 exactly like the existing stages.
    sqlite.prepare("UPDATE orders SET state='CANCELLED',payment_status='CANCELLED' WHERE id='o'").run();
    expect(sqlite.prepare(`SELECT stage_minutes m,status s FROM ${ALL} ORDER BY m`).all()).toEqual([{ m: 10, s: "SENT" }, { m: 20, s: "SUPPRESSED" }, { m: 25, s: "SUPPRESSED" }, { m: 30, s: "SUPPRESSED" }]);
    expect(sqlite.prepare("SELECT version FROM cod_schema_migrations WHERE version='0061'").get()).toEqual({ version: "0061" });
  });

  it("a receipt under review suppresses T+20 through the new payment trigger", () => {
    sqlite = new DatabaseSync(":memory:");
    applyMigrations();
    seed();
    sqlite.prepare("UPDATE payments SET review_state='REVIEW' WHERE id='p'").run();
    expect(sqlite.prepare("SELECT status,last_error FROM order_confirmation_intent_followup_stages").get()).toEqual({ status: "SUPPRESSED", last_error: "PAYMENT_REVIEW_PROTECTED" });
  });
});

describe("Task087 Admin order-intent review", () => {
  const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
  async function adminCall(path: string, body?: unknown) {
    const { default: app } = await import("../apps/admin/src/index");
    const env = { DB: makeDb(), ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
    if (!body) return app.fetch(new Request(`https://admin.example.test${path}`, { headers: auth }), env);
    const csrf = await app.fetch(new Request("https://admin.example.test/api/csrf", { headers: auth }), env);
    const { csrfToken } = await csrf.json() as { csrfToken: string };
    return app.fetch(new Request(`https://admin.example.test${path}`, { method: "POST", headers: { ...auth, "content-type": "application/json", "x-csrf-token": csrfToken, cookie: csrf.headers.get("set-cookie")!.split(";", 1)[0], origin: "https://admin.example.test" }, body: JSON.stringify(body) }), env);
  }

  beforeEach(async () => { sqlite = new DatabaseSync(":memory:"); applyMigrations(); seed(); await expireOrderIntent(makeDb(), "i", at(30)); sqlite.prepare("UPDATE order_confirmation_intents SET presented_at=?,deadline_at=?").run("2026-01-01T00:00:00.000Z", "2026-01-01T00:30:00.000Z"); });

  it("lists the open review with aggregate fields only", async () => {
    const response = await adminCall("/api/order-intent-reviews");
    expect(await response.json()).toEqual({ ok: true, available: true, reviews: [{ intentId: "i", orderNumber: "SYN-1", orderState: "PAYMENT_PENDING", reason: "NO_REMINDER_DELIVERED", openedAt: iso(30), deadlineAt: "2026-01-01T00:30:00.000Z", fallbackAuthorized: false }] });
  });

  it("expires the held order only with the order number, releases nothing else, and closes the review once", async () => {
    expect((await adminCall("/api/order-intent-reviews/i/resolve", { confirmation: "WRONG" })).status).toBe(400);
    const response = await adminCall("/api/order-intent-reviews/i/resolve", { confirmation: "SYN-1" });
    expect(await response.json()).toEqual({ ok: true, resolution: "EXPIRED_BY_OPERATOR" });
    expect(order()).toEqual({ state: "EXPIRED", payment_status: "EXPIRED" });
    expect(sqlite.prepare("SELECT state FROM order_confirmation_intents").get()).toEqual({ state: "EXPIRED" });
    expect(sqlite.prepare("SELECT resolution,resolved_by FROM order_intent_reviews").get()).toEqual({ resolution: "EXPIRED_BY_OPERATOR", resolved_by: "admin@example.test" });
    expect(count("audit_log WHERE action='ORDER_INTENT_REVIEW_RESOLVED'")).toBe(1);
    expect(count("outbox_jobs")).toBe(0);
    expect(await (await adminCall("/api/order-intent-reviews/i/resolve", { confirmation: "SYN-1" })).json()).toEqual({ ok: true, alreadyResolved: true });
  });

  it("never expires an order that received payment evidence meanwhile", async () => {
    sqlite.prepare("INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES('r','p','o','m','k','s','image/png',1,?,?)").run(iso(31), iso(31));
    sqlite.prepare("UPDATE payments SET review_state='REVIEW',submitted_at=? WHERE id='p'").run(iso(31));
    sqlite.prepare("UPDATE orders SET state='PAYMENT_REVIEW' WHERE id='o'").run();
    expect(await (await adminCall("/api/order-intent-reviews/i/resolve", { confirmation: "SYN-1" })).json()).toEqual({ ok: true, resolution: "PAID" });
    expect(order()).toEqual({ state: "PAYMENT_REVIEW", payment_status: "PENDING" });
  });
});
