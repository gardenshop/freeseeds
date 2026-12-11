// GFS-POSTAL-SERIES-002 / GFS-TRACKING-SCHEDULER-001 / GFS-LABEL-RETENTION-001 (Task117): synthetic data only.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { allocateTrackingReference, isQuarantinedArticle, TRACKING_ELIGIBILITY_SQL } from "../packages/core/src/tracking-allocation";
import { recordPostalEvents } from "../packages/core/src/postal";
import { enrollPostalShipments, dispatchShipmentNotifications, syncDuePostalShipments } from "../apps/api/src/postal-sync";
import { purgeDeliveredLabels } from "../apps/api/src/order-fulfillment";
import { readStoredLabel } from "../apps/admin/src/label-preview";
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
  // D1 batches are atomic: concurrent batches run one after another.
  let queue: Promise<unknown> = Promise.resolve();
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: (items: Statement[]) => { const next = queue.then(async () => { const out = []; for (const item of items) out.push(await item.run()); return out; }); queue = next.catch(() => undefined); return next; } } as unknown as D1Database };
}
const NOW = new Date("2026-12-11T10:00:00.000Z"), AT = NOW.toISOString();
function order(sqlite: DatabaseSync, id: string) {
  const at = "2026-12-11T07:00:00.000Z";
  sqlite.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES(?,'Synthetic Name','1 Synthetic Street','Park','Synthetic City','03000000000',?,?,?,?,?)").run(`c-${id}`, `phone-${id}`, `hash-${id}`, `92300${[...id].reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7) % 10_000_000}`, at, at);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,province,state,payment_status,test_order,financial_fulfillment_hold,created_at,updated_at) VALUES(?,?,?,'SYNTHETIC',1,0,250,250,'Synthetic Province','COD_PENDING','COD_PENDING',0,0,?,?)").run(id, `FS-${id}`, `c-${id}`, at, at);
  sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,test_hold,status,created_at,updated_at) VALUES(?,250,125,375,0,'COD_PENDING',?,?)").run(id, at, at);
  sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',?,?,?,?)").run(`a-${id}`, id, `corr-${id}`, JSON.stringify({ totalPkr: 375 }), at);
}
const allocate = (db: D1Database, id: string, prefix: "VPL" | "RGL" = "VPL", now = NOW) =>
  allocateTrackingReference(db, { orderId: id, prefix, actor: "test", eligibilitySql: TRACKING_ELIGIBILITY_SQL[prefix], now });

describe("GFS-POSTAL-SERIES-002", () => {
  it("jumps an existing low counter to 1000, pins RGL to 2611 and never reuses a number", async () => {
    const { sqlite, db } = database();
    for (const id of ["a", "b", "c"]) order(sqlite, id);
    sqlite.exec("INSERT INTO tracking_reference_sequences VALUES('VPL','2612',22)");
    const results = await Promise.all(["a", "b", "c", "a"].map((id) => allocate(db, id)));
    const references = results.map((result) => "reference" in result ? result.reference : result.status);
    expect(new Set(references.slice(0, 3))).toEqual(new Set(["VPL26121000", "VPL26121001", "VPL26121002"]));
    expect(references[3]).toBe(references[0]);
    expect(sqlite.prepare("SELECT next_sequence FROM tracking_reference_sequences WHERE prefix='VPL'").get()).toEqual({ next_sequence: 1003 });
  });
  it("allocates Advance references from the pinned 2611 series even in December", async () => {
    const { sqlite, db } = database();
    sqlite.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES('c-adv','N','A','P','C','03000000000','p','h','923000000001',?,?)").run(AT, AT);
    sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,province,state,payment_status,test_order,financial_fulfillment_hold,created_at,updated_at) VALUES('adv','FS-adv','c-adv','S',1,0,250,250,'P','PAID','PAID',0,0,?,?)").run(AT, AT);
    expect(await allocateTrackingReference(db, { orderId: "adv", prefix: "RGL", actor: "t", eligibilitySql: "1=1", now: NOW })).toEqual({ status: "ALLOCATED", reference: "RGL26111000" });
  });
  it("never reuses a low external number and fails closed at 9999", async () => {
    const { sqlite, db } = database();
    order(sqlite, "x"); order(sqlite, "y");
    sqlite.exec("INSERT INTO tracking_reference_sequences VALUES('VPL','2612',9999)");
    expect(await allocate(db, "x")).toMatchObject({ reference: "VPL26129999" });
    expect(await allocate(db, "y")).toEqual({ status: "SEQUENCE_EXHAUSTED" });
  });
  it("quarantines every article below sequence 1000", () => {
    expect(isQuarantinedArticle("VPL26120004")).toBe(true);
    expect(isQuarantinedArticle("RGL26120003")).toBe(true);
    expect(isQuarantinedArticle("VPL26121000")).toBe(false);
    expect(isQuarantinedArticle("RGL26111000")).toBe(false);
  });
});

describe("GFS-TRACKING-SCHEDULER-001", () => {
  const ref = (sqlite: DatabaseSync, id: string, sequence: number, allocatedAt = "2026-12-11T08:00:00.000Z") =>
    sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,?,'VPL','2612',?,'t',?)").run(id, `x-${id}`, sequence, allocatedAt);
  it("enrolls live-series articles without a receipt, never quarantined ones, records assumed (not verified) booking", async () => {
    const { sqlite, db } = database();
    order(sqlite, "live"); order(sqlite, "old");
    ref(sqlite, "live", 1000); ref(sqlite, "old", 4);
    expect(await enrollPostalShipments(db, { now: NOW })).toEqual({ enrolled: 1 });
    expect(await enrollPostalShipments(db, { now: NOW })).toEqual({ enrolled: 0 });
    expect(sqlite.prepare("SELECT order_id,tracking_number,status FROM postal_shipments").all()).toEqual([{ order_id: "live", tracking_number: "VPL26121000", status: "LABEL_PREPARED" }]);
    expect(JSON.parse(String((sqlite.prepare("SELECT metadata_json m FROM audit_log WHERE action='POSTAL_ENROLLED'").get() as { m: string }).m))).toMatchObject({ bookingAssumedByOwner: true, bookingVerified: false });
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='POSTAL_BOOKING_VERIFIED'").get()).toEqual({ n: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) n FROM postal_events").get()).toEqual({ n: 0 });
  });
  it("binds only history that follows the allocation, then records one verified booking", async () => {
    const { sqlite, db } = database();
    order(sqlite, "live"); ref(sqlite, "live", 1000);
    await enrollPostalShipments(db, { now: NOW });
    const map = { RECEIVED: "BOOKED" } as const;
    const shipment = { orderId: "live", trackingNumber: "VPL26121000", status: "LABEL_PREPARED" as const, allocatedAt: "2026-12-11T08:00:00.000Z" };
    const foreign = await recordPostalEvents(db, shipment, [{ status: "RECEIVED", occurredAt: "2026-12-02T05:00:00.000Z" }], { source: "T", statusMap: map }, NOW);
    expect(foreign).toMatchObject({ added: 0, rejected: 1, needsReview: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) n FROM postal_events").get()).toEqual({ n: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='POSTAL_HISTORY_PREDATES_ALLOCATION'").get()).toEqual({ n: 1 });
    const own = await recordPostalEvents(db, shipment, [{ status: "RECEIVED", occurredAt: "2026-12-11T09:00:00.000Z" }], { source: "T", statusMap: map }, NOW);
    expect(own).toMatchObject({ added: 1, status: "BOOKED" });
    await recordPostalEvents(db, shipment, [{ status: "RECEIVED", occurredAt: "2026-12-11T09:30:00.000Z" }], { source: "T", statusMap: map }, NOW);
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='POSTAL_BOOKING_VERIFIED'").get()).toEqual({ n: 1 });
  });
  it("never binds, polls or announces a quarantined article", async () => {
    const { sqlite, db } = database();
    order(sqlite, "old"); ref(sqlite, "old", 4);
    sqlite.prepare("INSERT INTO postal_shipments(order_id,tracking_number,next_check_at) VALUES('old','VPL26120004',?)").run(AT);
    sqlite.prepare("INSERT INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES('k','old','IN_TRANSIT','X',?,?,'T')").run(AT, AT);
    let fetched = 0;
    const provider = { authorizationRef: "SYNTHETIC", source: "T", statusMap: {}, fetchEvents: async () => { fetched += 1; return []; } };
    expect(await syncDuePostalShipments(db, provider, { now: NOW })).toEqual({ checked: 0, newEvents: 0, failed: 0 });
    expect(fetched).toBe(0);
    const sends: string[] = [];
    const summary = await dispatchShipmentNotifications(db, { recipient: async () => ({ orderNumber: "FS-old", locale: "en", freeSendEligible: true, optedOut: false }), send: async (_id, text) => { sends.push(text); } }, { now: NOW });
    expect(summary.sent).toBe(0); expect(sends).toEqual([]);
    expect(await recordPostalEvents(db, { orderId: "old", trackingNumber: "VPL26120004", status: "LABEL_PREPARED", quarantined: true }, [{ status: "X", occurredAt: AT }], { source: "T", statusMap: {} }, NOW)).toMatchObject({ added: 0, needsReview: 1 });
  });
  it("uses the indexed next-due path", () => {
    const { sqlite } = database();
    const plan = sqlite.prepare("EXPLAIN QUERY PLAN SELECT s.order_id FROM postal_shipments s WHERE s.stopped=0 AND s.next_check_at<=? ORDER BY s.next_check_at LIMIT 20").all(AT).map((row) => String((row as { detail: string }).detail)).join(" ");
    expect(plan).toContain("postal_shipments_due");
  });
});

describe("GFS-LABEL-RETENTION-001", () => {
  async function labelled(status: string, jobStatus = "SENT", sequence = 1000) {
    const { sqlite, db } = database(), r2 = createMemoryR2();
    order(sqlite, "o1");
    sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES('o1','x','VPL','2612',?,'t',?)").run(sequence, AT);
    const sha = "a".repeat(64), key = `labels/o1/VPL26121000-${sha}.png`;
    await r2.bucket.put(key, new Uint8Array([1, 2, 3]).buffer, { httpMetadata: { contentType: "image/png" } });
    await r2.bucket.put(`labels/o1/${"b".repeat(64)}.jpg`, new Uint8Array([4]).buffer, { httpMetadata: { contentType: "image/jpeg" } });
    await r2.bucket.put("receipts/o1/receipt.jpg", new Uint8Array([9]).buffer, { httpMetadata: { contentType: "image/jpeg" } });
    sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES('j','order_fulfillment:o1','ORDER_FULFILLMENT_NOTICE','o1',?,?,1,?,?,?)")
      .run(JSON.stringify({ article: "VPL26121000", sha256: sha, r2Key: key }), jobStatus, AT, AT, AT);
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,customer_id,kind,provider_message_id,status,attempt_count,created_at,updated_at) VALUES('m','order_article_notice:o1','o1','c-o1','ORDER_ARTICLE_NOTICE','wamid.SYN',?,1,?,?)").run(status, AT, AT);
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('g','ORDER_LABEL_GENERATED','SYSTEM','ORDER','o1','c',?,?)").run(JSON.stringify({ article: "VPL26121000", sha256: sha, mime: "image/png" }), AT);
    return { sqlite, db, r2, key };
  }
  it.each(["DELIVERED", "READ"])("deletes the temporary images after %s, keeps the evidence, and is idempotent", async (status) => {
    const { sqlite, db, r2, key } = await labelled(status);
    expect(await purgeDeliveredLabels(db, r2.bucket, { now: NOW })).toEqual({ deleted: 1, skipped: 0 });
    expect(await r2.bucket.head(key)).toBeNull();
    expect([...r2.objects.keys()]).toEqual(["receipts/o1/receipt.jpg"]);
    expect(sqlite.prepare("SELECT status FROM outbox_jobs").get()).toEqual({ status: "SENT" });
    expect(sqlite.prepare("SELECT provider_message_id,status FROM outbound_messages").get()).toEqual({ provider_message_id: "wamid.SYN", status });
    expect(JSON.parse(String((sqlite.prepare("SELECT payload_json p FROM outbox_jobs").get() as { p: string }).p))).toMatchObject({ sha256: "a".repeat(64), labelDeletedAt: AT });
    expect(JSON.parse(String((sqlite.prepare("SELECT metadata_json m FROM audit_log WHERE action='ORDER_LABEL_DELETED'").get() as { m: string }).m))).toMatchObject({ article: "VPL26121000", sha256: "a".repeat(64), providerMessageId: "wamid.SYN", delivery: status });
    expect(await purgeDeliveredLabels(db, r2.bucket, { now: NOW })).toEqual({ deleted: 0, skipped: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='ORDER_LABEL_DELETED'").get()).toEqual({ n: 1 });
    const preview = await readStoredLabel(db, r2.bucket, "o1");
    expect(preview).toEqual({ ok: false, status: 410, error: "LABEL_DELETED_AFTER_DELIVERY" });
  });
  it.each([["SENT"], ["UNKNOWN_ACCEPTANCE"], ["SENDING"], ["FAILED"]])("never deletes on %s", async (status) => {
    const { db, r2, key } = await labelled(status);
    expect(await purgeDeliveredLabels(db, r2.bucket, { now: NOW })).toEqual({ deleted: 0, skipped: 0 });
    expect(await r2.bucket.head(key)).not.toBeNull();
  });
  it("keeps every label of a quarantined (collision-risk) article, even after READ", async () => {
    const { sqlite, db, r2, key } = await labelled("READ", "SENT", 16);
    expect(await purgeDeliveredLabels(db, r2.bucket, { now: NOW })).toEqual({ deleted: 0, skipped: 0 });
    expect(await r2.bucket.head(key)).not.toBeNull();
    expect(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='ORDER_LABEL_DELETED'").get()).toEqual({ n: 0 });
  });
  it("never deletes while the job is unresolved, and honours a retention hold until released", async () => {
    const pending = await labelled("DELIVERED", "RETRY");
    expect(await purgeDeliveredLabels(pending.db, pending.r2.bucket, { now: NOW })).toEqual({ deleted: 0, skipped: 0 });
    const held = await labelled("READ");
    held.sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('h','ORDER_LABEL_RETENTION_HOLD','ADMIN','ORDER','o1','c','{}',?)").run(AT);
    expect(await purgeDeliveredLabels(held.db, held.r2.bucket, { now: NOW })).toEqual({ deleted: 0, skipped: 1 });
    expect(await held.r2.bucket.head(held.key)).not.toBeNull();
    held.sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('r','ORDER_LABEL_RETENTION_RELEASE','ADMIN','ORDER','o1','c','{}','2026-12-11T10:00:01.000Z')").run();
    expect(await purgeDeliveredLabels(held.db, held.r2.bucket, { now: NOW })).toEqual({ deleted: 1, skipped: 0 });
  });
});
