// Task075 (synthetic): a held test order runs only the 30-minute lifecycle; everything financial stays blocked.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { d1Changes } from "./helpers/d1-changes.js";
import { expireDueOrderIntents, expireOrderIntent, queueDueOrderIntentReminders, ORDER_INTENT_VERSION } from "../apps/api/src/order-intent.js";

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

function seed(opts: { test: boolean; locale: "en" | "ur" }) {
  const k = opts.test ? 1 : 0;
  const n = iso(0);
  sqlite.prepare("INSERT INTO customers(id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES('c','synthetic-wa','Synthetic','1 Synthetic St','Near','City','0000','0000','h',?,?)").run(n, n);
  sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at) VALUES('conv','synthetic-wa','PAYMENT_METHOD',?,'in',?,?,?)").run(JSON.stringify({ language: opts.locale }), n, n, n);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason,created_at,updated_at) VALUES('o','SYN-1','c','SYNTHETIC',1,0,250,250,'DETAILS_COMPLETED','PENDING',?,?,?,?,?)").run(k, k, k ? "RECIPIENT_SCOPED_TEST_ORDER" : null, n, n);
  sqlite.prepare("INSERT INTO payments(id,order_id,expected_amount,review_state,created_at,updated_at) VALUES('p','o',250,'PENDING',?,?)").run(n, n);
  sqlite.prepare("INSERT INTO order_confirmation_intents(intent_id,workflow_version,order_id,conversation_id,state,advance_total_pkr,cod_enabled,presentation_message_id,presented_at,deadline_at,created_at,updated_at) VALUES('i',?,'o','conv','AWAITING_DECISION',250,0,'wamid-syn',?,?,?,?)").run(ORDER_INTENT_VERSION, iso(0), iso(30), n, n);
  sqlite.prepare("INSERT INTO order_confirmation_intent_preferences(intent_id,locale,created_at) VALUES('i',?,?)").run(opts.locale, n);
  for (const m of [10, 25, 30]) sqlite.prepare("INSERT INTO order_confirmation_intent_stages(intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at) VALUES('i',?,?,'PENDING',?,?,?)").run(m, iso(m), `order-intent:i:${ORDER_INTENT_VERSION}:T${m}`, n, n);
}
const jobs = () => sqlite.prepare("SELECT idempotency_key k,json_extract(payload_json,'$.locale') l FROM outbox_jobs ORDER BY k").all() as Array<{ k: string; l: string }>;
const order = () => sqlite.prepare("SELECT state,payment_status,test_order,financial_fulfillment_hold h FROM orders WHERE id='o'").get();

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) sqlite.exec(readFileSync(`migrations/${f}`, "utf8"));
  // Proposal only (docs/release/proposals): not a released migration; the candidate stays at 0060.
  sqlite.exec(readFileSync("docs/release/proposals/0061_test_order_intent_lifecycle.sql", "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
});

describe.each(["en", "ur"] as const)("held test order lifecycle (%s, synthetic clock)", (locale) => {
  beforeEach(() => seed({ test: true, locale }));

  it("queues T+10 and T+25 once each, at their times only", async () => {
    const db = makeDb();
    expect(await queueDueOrderIntentReminders(db, at(9))).toBe(0);
    expect(await queueDueOrderIntentReminders(db, at(10))).toBe(1);
    expect(await queueDueOrderIntentReminders(db, at(10.5))).toBe(0); // duplicate event
    expect(await queueDueOrderIntentReminders(db, at(25))).toBe(1);
    expect(await queueDueOrderIntentReminders(db, at(26))).toBe(0);
    expect(jobs().map((j) => j.k.slice(-3))).toEqual(["T10", "T25"]);
    expect(jobs().every((j) => j.l === locale)).toBe(true);
  });

  it("does not expire early; expires at T+30 once, keeps the hold, queues the notice", async () => {
    const db = makeDb();
    // Task087: a customer who received a reminder may expire; one never reached goes to review (test below).
    sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE intent_id='i' AND stage_minutes=10").run();
    expect(await expireOrderIntent(db, "i", at(29))).toBe("NOT_DUE");
    expect(await expireDueOrderIntents(db, at(30))).toBe(1);
    expect(await expireDueOrderIntents(db, at(31))).toBe(0);
    expect(order()).toEqual({ state: "EXPIRED", payment_status: "EXPIRED", test_order: 1, h: 1 });
    expect(jobs().map((j) => j.k.slice(-3))).toEqual(["T30"]);
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='ORDER_INTENT_EXPIRED'").get()).toEqual({ n: 1 });
  });

  it("a receipt before expiry protects it and a late receipt after expiry is refused on a held order", async () => {
    const db = makeDb();
    expect(() => sqlite.prepare("INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES('r','p','o','m','k','s','image/png',1,?,?)").run(iso(5), iso(5))).toThrow(/HOLD/);
    await expireDueOrderIntents(db, at(30));
    expect(() => sqlite.prepare("INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES('r','p','o','m','k','s','image/png',1,?,?)").run(iso(31), iso(31))).toThrow(/HOLD/);
  });

  it("still blocks payment, COD, packing, dispatch, settlement and quote change", async () => {
    expect(() => sqlite.prepare("UPDATE payments SET review_state='APPROVED',approved_amount=250 WHERE id='p'").run()).toThrow(/HOLD/);
    expect(() => sqlite.prepare("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id='o'").run()).toThrow(/HOLD/);
    expect(() => sqlite.prepare("UPDATE orders SET state='PACKING' WHERE id='o'").run()).toThrow(/HOLD/);
    expect(() => sqlite.prepare("UPDATE orders SET total_payable=1 WHERE id='o'").run()).toThrow(/HOLD/);
    expect(() => sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,status,created_at,updated_at) VALUES('o',250,125,375,'r','c','m',1,'PENDING',?,?)").run(iso(1), iso(1))).toThrow(/HOLD/);
    expect(() => sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) VALUES('x','k','WHATSAPP_SHIPMENT_NOTICE','o','{}','PENDING',?,?,?)").run(iso(1), iso(1), iso(1))).toThrow(/HOLD/);
    expect(() => sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) VALUES('x','order-intent:i:v:T10','WHATSAPP_ORDER_INTENT_STAGE','o','{\"intentId\":\"other\",\"stageMinutes\":10}','PENDING',?,?,?)").run(iso(1), iso(1), iso(1))).toThrow(/HOLD/);
    expect(() => sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,kind,status,attempt_count,created_at,updated_at) VALUES('m','free-text','o','ORDER_INTENT_T10','PENDING',0,?,?)").run(iso(1), iso(1))).toThrow(/HOLD/);
  });

  it("the trigger refuses expiry before the recorded deadline, even by direct write", () => {
    expect(() => sqlite.prepare("UPDATE orders SET state='EXPIRED',payment_status='EXPIRED',updated_at=? WHERE id='o'").run(iso(29))).toThrow(/HOLD/);
    expect(order()).toMatchObject({ state: "DETAILS_COMPLETED" });
  });
});

describe("ordinary orders are unchanged", () => {
  it("Task123: an ordinary order queues reminders as before but is held for review, never expired, without consent", async () => {
    seed({ test: false, locale: "en" });
    const db = makeDb();
    expect(await queueDueOrderIntentReminders(db, at(10))).toBe(1);
    sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE intent_id='i' AND stage_minutes=10").run();
    expect(await expireDueOrderIntents(db, at(30))).toBe(0);
    expect(order()).toMatchObject({ state: "DETAILS_COMPLETED", test_order: 0, h: 0 });
    expect(sqlite.prepare("SELECT reason,json_extract(details_json,'$.reason') r FROM order_intent_reviews WHERE intent_id='i'").get()).toEqual({ reason: "FALLBACK_NOT_DELIVERABLE", r: "NO_CONSENT" });
  });

  it("Task087: an order whose customer received no reminder is held for review, never expired silently", async () => {
    seed({ test: false, locale: "en" });
    const db = makeDb();
    expect(await queueDueOrderIntentReminders(db, at(10))).toBe(1);
    expect(await expireDueOrderIntents(db, at(30))).toBe(0);
    expect(order()).toMatchObject({ state: "DETAILS_COMPLETED", payment_status: "PENDING" });
    expect(sqlite.prepare("SELECT reason,resolved_at FROM order_intent_reviews WHERE intent_id='i'").get()).toEqual({ reason: "NO_REMINDER_DELIVERED", resolved_at: null });
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='ORDER_INTENT_REVIEW_OPENED'").get()).toEqual({ n: 1 });
    expect(await expireDueOrderIntents(db, at(31))).toBe(0);
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='ORDER_INTENT_REVIEW_OPENED'").get()).toEqual({ n: 1 });
  });
});
