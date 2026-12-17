// GFS-SERVER-LABEL-001 / GFS-CONFIRMATION-FULFILLMENT-001 (Task108): label generation, private storage, one durable notice, synthetic data only.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import { runOrderFulfillment, fulfillmentNoticeText } from "../apps/api/src/order-fulfillment";
import { prepareLabelRenderer } from "../apps/api/src/label-render";
import { createMemoryR2 } from "./helpers/memory-r2";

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
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: async (items: Statement[]) => { const out = []; for (const item of items) out.push(await item.run()); return out; } } as unknown as D1Database };
}
const FROM = "2026-12-10T00:00:00.000Z", NOW = new Date("2026-12-11T10:00:00.000Z"), SENDER = "Garden Shop, C/o City Post Office, Sahiwal";
const allow = async () => ({ eligible: true });
const deny = async () => ({ eligible: false, reason: "FREE_BILLING_UNKNOWN_OR_MISMATCHED" });

function order(sqlite: DatabaseSync, id: string, kind: "COD" | "ADVANCE", options: { language?: "en" | "ur"; hold?: number; test?: number } = {}) {
  const at = "2026-12-11T07:00:00.000Z", wa = `92300${id.replace(/\D/g, "").padStart(7, "0")}`;
  sqlite.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES(?,'Synthetic Name','1 Synthetic Street','Park','Synthetic City','03000000000',?,?,?,?,?)").run(`c-${id}`, `phone-${id}`, `hash-${id}`, wa, at, at);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,province,state,payment_status,test_order,financial_fulfillment_hold,created_at,updated_at) VALUES(?,?,?,'SYNTHETIC',1,0,250,250,'Synthetic Province',?,?,?,?,?,?)")
    .run(id, `FS-${id}`, `c-${id}`, kind === "COD" ? "COD_PENDING" : "PAID", kind === "COD" ? "COD_PENDING" : "PAID", options.test ?? 0, 0, at, at);
  if (kind === "COD") {
    sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,test_hold,status,created_at,updated_at) VALUES(?,250,125,375,?,'COD_PENDING',?,?)").run(id, options.test ? 1 : 0, at, at);
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',?,?,?,?)").run(`a-${id}`, id, `corr-${id}`, JSON.stringify({ totalPkr: 375 }), at);
  } else {
    sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,approved_amount,review_state,approved_at,created_at,updated_at) VALUES(?,?,'JAZZCASH',250,250,'APPROVED',?,?,?)").run(`p-${id}`, id, at, at, at);
  }
  if (options.hold) sqlite.prepare("UPDATE orders SET financial_fulfillment_hold=1 WHERE id=?").run(id);
  sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at) VALUES(?,?,'DONE',?,?,?)").run(`w-${id}`, wa, JSON.stringify({ language: options.language ?? "en" }), at, at);
  return wa;
}
let sequence = 999;
// Allocation and its eligibility are covered by tracking-auto-allocation.test.ts; here the allocated reference is the input.
async function allocate(sqlite: DatabaseSync, id: string, prefix: "VPL" | "RGL", at = NOW.toISOString()) {
  sequence += 1;
  sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,?,?,?,?,'SYSTEM:TEST',?)").run(id, `GFS-${prefix}-2612-${String(sequence).padStart(4, "0")}`, prefix, "2612", sequence, at);
}
const count = (sqlite: DatabaseSync, sql: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get() as { n: number }).n);

beforeAll(async () => { await prepareLabelRenderer(readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm")); });

describe("Task108 fulfillment: label generation and the article notice", () => {
  it("generates one PNG label per confirmed order (COD and Advance, English and Urdu), stores it privately and sends one notice", async () => {
    const { sqlite, db } = database(), r2 = createMemoryR2(), sent: Array<{ to: string; body: string; mime: string; size: number }> = [];
    order(sqlite, "o1", "COD"); order(sqlite, "o2", "ADVANCE", { language: "ur" });
    for (const id of ["o1", "o2"]) await allocate(sqlite, id, id === "o1" ? "VPL" : "RGL");
    const provider = { sendImage: async (to: string, body: string, image: { body: ArrayBuffer; mimeType: string }) => { sent.push({ to, body, mime: image.mimeType, size: image.body.byteLength }); return { providerMessageId: `wamid.${sent.length}` }; } };
    const first = await runOrderFulfillment(db, r2.bucket as never, provider, { from: FROM, sender: SENDER, now: NOW, evaluate: allow, noticeFrom: FROM });
    expect(first).toMatchObject({ queued: 2, generated: 2, sent: 2 });
    expect(sent.map((item) => item.mime)).toEqual(["image/png", "image/png"]);
    expect(sent.every((item) => item.size > 8_000)).toBe(true);
    expect(sent.map((item) => item.body)).toContain(fulfillmentNoticeText("en", "FS-o1", "VPL26121000"));
    expect(sent.find((item) => /پارسل نمبر/.test(item.body))).toBeTruthy();
    expect(count(sqlite, "audit_log WHERE action='ORDER_LABEL_GENERATED'")).toBe(2);
    expect(r2.writes.filter((key) => key.endsWith(".png"))).toHaveLength(2);
    // A second run, and a concurrent one, change nothing: no duplicate label or notice.
    const again = await Promise.all([runOrderFulfillment(db, r2.bucket as never, provider, { from: FROM, sender: SENDER, now: NOW, evaluate: allow, noticeFrom: FROM }), runOrderFulfillment(db, r2.bucket as never, provider, { from: FROM, sender: SENDER, now: NOW, evaluate: allow, noticeFrom: FROM })]);
    expect(again.every((item) => item.queued === 0 && item.sent === 0 && item.generated === 0)).toBe(true);
    expect(sent).toHaveLength(2);
    expect(count(sqlite, "outbound_messages WHERE kind='ORDER_ARTICLE_NOTICE'")).toBe(2);
    expect(count(sqlite, "outbox_jobs WHERE kind='ORDER_FULFILLMENT_NOTICE' AND status='SENT'")).toBe(2);
  });

  it("still generates and stores the label when messaging is not permitted, and records the suppression", async () => {
    const { sqlite, db } = database(), r2 = createMemoryR2(); let calls = 0;
    order(sqlite, "o3", "ADVANCE");
    await allocate(sqlite, "o3", "RGL");
    const result = await runOrderFulfillment(db, r2.bucket as never, { sendImage: async () => { calls += 1; return { providerMessageId: "x" }; } }, { from: FROM, sender: SENDER, now: NOW, evaluate: deny, noticeFrom: FROM });
    expect(result).toMatchObject({ generated: 1, sent: 0, suppressed: 1 });
    expect(calls).toBe(0);
    expect(count(sqlite, "audit_log WHERE action='ORDER_LABEL_GENERATED'")).toBe(1);
    expect((sqlite.prepare("SELECT last_error FROM outbox_jobs WHERE kind='ORDER_FULFILLMENT_NOTICE'").get() as { last_error: string }).last_error).toBe("FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED");
    expect((sqlite.prepare("SELECT payment_status FROM orders WHERE id='o3'").get() as { payment_status: string }).payment_status).toBe("PAID");
  });

  it("never rolls back payment on a render failure, retries a bounded number of times, then stops", async () => {
    const { sqlite, db } = database(), r2 = createMemoryR2();
    order(sqlite, "o4", "COD");
    await allocate(sqlite, "o4", "VPL");
    sqlite.prepare("UPDATE customers SET full_name=? WHERE id='c-o4'").run("A".repeat(1)); // valid
    const failing = { put: async () => { throw new Error("R2_DOWN"); }, get: r2.bucket.get } as unknown as R2Bucket;
    let at = NOW.getTime();
    for (let index = 0; index < 6; index += 1) { await runOrderFulfillment(db, failing, { sendImage: async () => ({ providerMessageId: "x" }) }, { from: FROM, sender: SENDER, now: new Date(at), evaluate: allow, noticeFrom: FROM }); at += 3_600_000; }
    const job = sqlite.prepare("SELECT status,attempts FROM outbox_jobs WHERE kind='ORDER_FULFILLMENT_NOTICE'").get() as { status: string; attempts: number };
    expect(job).toMatchObject({ status: "PERMANENT_FAILURE", attempts: 5 });
    expect(count(sqlite, "audit_log WHERE action='ORDER_LABEL_FAILED'")).toBe(5);
    expect(count(sqlite, "audit_log WHERE action='ORDER_LABEL_GENERATED'")).toBe(0);
    expect((sqlite.prepare("SELECT state,payment_status FROM orders WHERE id='o4'").get() as { state: string }).state).toBe("COD_PENDING");
    expect(count(sqlite, "tracking_references")).toBe(1);
  });

  it("skips test, held, cancelled and pre-activation orders and sends nothing unknown twice", async () => {
    const { sqlite, db } = database(), r2 = createMemoryR2();
    order(sqlite, "o5", "COD", { hold: 1 }); order(sqlite, "o6", "COD", { hold: 1 }); order(sqlite, "o7", "ADVANCE"); order(sqlite, "o8", "ADVANCE");
    for (const id of ["o5", "o6", "o7", "o8"]) await allocate(sqlite, id, "RGL", id === "o8" ? "2026-12-09T00:00:00.000Z" : NOW.toISOString());
    sqlite.prepare("UPDATE orders SET state='CANCELLED' WHERE id='o7'").run();
    const result = await runOrderFulfillment(db, r2.bucket as never, { sendImage: async () => ({ providerMessageId: "x" }) }, { from: FROM, sender: SENDER, now: NOW, evaluate: allow, noticeFrom: FROM });
    expect(result.queued).toBe(0);
    // An unknown provider result is never repeated.
    order(sqlite, "o9", "ADVANCE"); await allocate(sqlite, "o9", "RGL");
    let calls = 0;
    const unknown = { sendImage: async () => { calls += 1; throw new Error("TIMEOUT"); } };
    await runOrderFulfillment(db, r2.bucket as never, unknown, { from: FROM, sender: SENDER, now: NOW, evaluate: allow, noticeFrom: FROM });
    await runOrderFulfillment(db, r2.bucket as never, unknown, { from: FROM, sender: SENDER, now: new Date(NOW.getTime() + 3_600_000), evaluate: allow, noticeFrom: FROM });
    expect(calls).toBe(1);
    expect(count(sqlite, "outbound_messages WHERE status='UNKNOWN_ACCEPTANCE'")).toBe(1);
  });

  // GFS-WEB-006: a website order has no WhatsApp identity. It gets its label and a suppressed job, never a message.
  it("never messages a website order, even when its phone number already has an open WhatsApp chat", async () => {
    const { sqlite, db } = database(), r2 = createMemoryR2(); let calls = 0;
    const known = order(sqlite, "o20", "COD"); order(sqlite, "o21", "COD", { language: "ur" });
    sqlite.prepare("UPDATE customers SET contact_number=?, wa_id=NULL, whatsapp_number=NULL, normalized_whatsapp_number=NULL WHERE id='c-o21'").run(known);
    sqlite.prepare("DELETE FROM whatsapp_conversations WHERE id='w-o21'").run();
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('web-order:o21','WEB_ORDER_ACCEPTED','SYSTEM','ORDER','o21','corr-web','{}',?)").run(NOW.toISOString());
    await allocate(sqlite, "o21", "VPL");
    const provider = { sendImage: async () => { calls += 1; return { providerMessageId: "x" }; } };
    for (let run = 0; run < 3; run += 1) await runOrderFulfillment(db, r2.bucket as never, provider, { from: FROM, sender: SENDER, now: new Date(NOW.getTime() + run * 3_600_000), evaluate: allow, noticeFrom: FROM });
    expect(calls).toBe(0);
    expect(count(sqlite, "outbound_messages")).toBe(0);
    expect(sqlite.prepare("SELECT status,last_error FROM outbox_jobs WHERE entity_id='o21'").get()).toMatchObject({ status: "SUPPRESSED", last_error: "RECIPIENT_UNAVAILABLE" });
  });

  it("makes labels for the backlog but never messages an order allocated before the notice cutoff, and fails closed without a cutoff", async () => {
    const { sqlite, db } = database(), r2 = createMemoryR2(); let calls = 0;
    order(sqlite, "o10", "ADVANCE"); order(sqlite, "o11", "ADVANCE"); order(sqlite, "o12", "ADVANCE");
    await allocate(sqlite, "o10", "RGL", "2026-12-10T12:00:00.000Z"); await allocate(sqlite, "o11", "RGL", "2026-12-11T12:00:00.000Z"); await allocate(sqlite, "o12", "RGL", "2026-12-11T12:30:00.000Z");
    const provider = { sendImage: async () => { calls += 1; return { providerMessageId: "x" }; } };
    const none = await runOrderFulfillment(db, r2.bucket as never, provider, { from: FROM, sender: SENDER, now: NOW, evaluate: allow, limit: 1 });
    expect(none.suppressed).toBe(1); expect(calls).toBe(0);
    const rest = await runOrderFulfillment(db, r2.bucket as never, provider, { from: FROM, sender: SENDER, now: NOW, evaluate: allow, noticeFrom: "2026-12-11T12:15:00.000Z" });
    expect(rest.generated).toBeGreaterThanOrEqual(1);
    expect(count(sqlite, "audit_log WHERE action='ORDER_LABEL_GENERATED'")).toBe(3);
    expect(count(sqlite, "outbox_jobs WHERE last_error='HISTORICAL_BACKLOG_NO_NOTICE'")).toBe(1);
    expect(calls).toBe(1);
  });
});
