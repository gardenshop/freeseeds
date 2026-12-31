// GFS-SERVER-LABEL-001 / GFS-CONFIRMATION-FULFILLMENT-001 (Task108).
// After a verified Advance, a direct COD confirmation or an authorized automatic COD conversion, the order has its one
// 11-character article number (allocated elsewhere). This job renders the customer label on the Worker, keeps it
// privately in R2 and, only where messaging is free and permitted, sends the notice with the label. The outbox row is the
// durable, idempotent record; a failure here never touches the payment, the COD record or the article number.
import { deliveryEstimateLine, evaluateStoredFreeWhatsAppOutbound, orderChatWaIdSql, type CustomerLabel, type WhatsAppProvider } from "@gfs/core";
import { historicallyConfirmedSql } from "../../../packages/core/src/historical-lock";
import { ARTICLE_SERIES_START, isArticleNumber, isQuarantinedArticle, PUBLIC_ARTICLE_SQL } from "../../../packages/core/src/tracking-allocation";
import { renderCustomerLabelPng } from "./label-render";

export const FULFILLMENT_KIND = "ORDER_FULFILLMENT_NOTICE";
export const FULFILLMENT_DESIGN = "GFS-CUSTOMER-LABEL-001-SERVER";
const MAX_ATTEMPTS = 5;

// Sent before any confirmed dispatch, so the estimate is a working-day range only.
export const fulfillmentNoticeText = (locale: "en" | "ur", orderNumber: string, article: string, province?: string | null) => [locale === "ur"
  ? `آرڈر ${orderNumber}\nپارسل نمبر جاری کر دیا گیا ہے: ${article}\nپاکستان پوسٹ میں پارسل درج ہونے کے بعد ٹریکنگ دستیاب ہو جائے گی۔`
  : `Order ${orderNumber}\nArticle number assigned: ${article}\nTracking will become available after Pakistan Post registers your parcel.`, deliveryEstimateLine(locale, province)].filter(Boolean).join("\n");

type Evaluate = (db: D1Database, waId: string, locale: "en" | "ur", now: Date) => Promise<{ eligible: boolean; reason?: string }>;
type Candidate = { order_id: string; article: string; allocated_at: string };
type Job = { id: string; entity_id: string; payload_json: string; attempts: number };
export type FulfillmentSummary = { queued: number; generated: number; sent: number; suppressed: number; failed: number; retry: number };

const sha256Hex = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
const audit = (db: D1Database, action: string, orderId: string, metadata: Record<string, unknown>, at: string) =>
  db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'SYSTEM','order-fulfillment','ORDER',?,?,?,?)")
    .bind(crypto.randomUUID(), action, orderId, crypto.randomUUID(), JSON.stringify(metadata), at).run();

/** Orders with an allocated article, eligible for a customer label, that have no fulfillment job yet.
 *  Task135: CROSS JOIN keeps the small tracking table as the driver (about 300 rows, not every order). */
async function enqueue(db: D1Database, from: string, now: string, limit: number): Promise<number> {
  const due = await db.prepare(`SELECT t.order_id,t.allocated_at,${PUBLIC_ARTICLE_SQL("t")} AS article FROM tracking_references t CROSS JOIN orders o ON o.id=t.order_id
    LEFT JOIN cod_order_details cod ON cod.order_id=o.id
    WHERE t.allocated_at>=? AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND o.archived_at IS NULL AND o.state NOT IN ('CANCELLED','EXPIRED','DELIVERED')
      AND (cod.order_id IS NOT NULL AND COALESCE(cod.test_hold,0)=0 OR cod.order_id IS NULL AND o.payment_status='PAID')
      AND NOT ${historicallyConfirmedSql("o.id")}
      AND NOT EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.idempotency_key='order_fulfillment:'||t.order_id)
    ORDER BY t.allocated_at,t.order_id LIMIT ?`).bind(from, limit).all<Candidate>();
  let queued = 0;
  for (const row of due.results ?? []) {
    const result = await db.prepare("INSERT OR IGNORE INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING',0,?,?,?)")
      .bind(crypto.randomUUID(), `order_fulfillment:${row.order_id}`, FULFILLMENT_KIND, row.order_id, JSON.stringify({ article: row.article, allocatedAt: row.allocated_at }), now, now, now).run();
    if (Number(result.meta?.changes ?? 0) > 0) { queued += 1; await audit(db, "ORDER_FULFILLMENT_QUEUED", row.order_id, { article: row.article }, now); }
  }
  return queued;
}

async function labelInput(db: D1Database, orderId: string, article: string, sender: string): Promise<CustomerLabel | null> {
  const row = await db.prepare(`SELECT o.order_number,c.full_name,c.delivery_address,c.nearby_place,c.city,c.contact_number,o.province,cod.quoted_total_pkr AS cod_total,
      (SELECT COALESCE(json_extract(w.state_data,'$.language'),json_extract(w.state_data,'$.previousLanguage')) FROM whatsapp_conversations w WHERE w.wa_id=${orderChatWaIdSql("c")}) AS language
    FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=?`).bind(orderId).first<Record<string, string | number | null>>();
  if (!row) return null;
  const collectPkr = row.cod_total === null ? null : Number(row.cod_total);
  if (collectPkr !== null && !(collectPkr > 0)) return null;
  const text = (value: unknown) => String(value ?? "").trim();
  return { locale: row.language === "ur" ? "ur" : "en", orderNumber: text(row.order_number), receiverName: text(row.full_name), address: text(row.delivery_address), landmark: text(row.nearby_place) || undefined,
    city: text(row.city), province: text(row.province), contact: text(row.contact_number), collectPkr, tracking: article, sender, assignedArticle: true };
}

async function process(db: D1Database, bucket: R2Bucket, provider: Pick<WhatsAppProvider, "sendImage">, job: Job, sender: string, nowDate: Date, summary: FulfillmentSummary, evaluate: Evaluate, noticeFrom: string | undefined, useChat?: (orderId: string) => Promise<void>) {
  const now = nowDate.toISOString(), orderId = job.entity_id;
  let payload: { article?: string; allocatedAt?: string; sha256?: string; r2Key?: string } = {};
  try { payload = JSON.parse(job.payload_json); } catch { /* handled below */ }
  const finish = (status: string, error: string | null, extra: Record<string, unknown> = {}) =>
    db.prepare("UPDATE outbox_jobs SET status=?,last_error=?,payload_json=?,updated_at=? WHERE id=?").bind(status, error, JSON.stringify({ ...payload, ...extra }), now, job.id).run();
  // The current article is authoritative; a job for a different number is never used.
  const current = await db.prepare(`SELECT ${PUBLIC_ARTICLE_SQL("t")} AS article FROM tracking_references t WHERE t.order_id=?`).bind(orderId).first<{ article: string }>();
  if (!current || !isArticleNumber(current.article) || current.article !== payload.article) { await finish("PERMANENT_FAILURE", "ARTICLE_MISMATCH"); summary.failed += 1; return; }
  // GFS-POSTAL-SERIES-002: a pre-series article may collide with an external parcel, so no label or notice is made for it.
  if (isQuarantinedArticle(current.article)) { await finish("SUPPRESSED", "ARTICLE_SERIES_QUARANTINED"); await audit(db, "ORDER_FULFILLMENT_NOTICE_SUPPRESSED", orderId, { reason: "ARTICLE_SERIES_QUARANTINED", article: current.article }, now); summary.suppressed += 1; return; }
  try {
    if (!payload.sha256) {
      const label = await labelInput(db, orderId, current.article, sender);
      if (!label) { await finish("PERMANENT_FAILURE", "LABEL_DATA_UNAVAILABLE"); await audit(db, "ORDER_LABEL_FAILED", orderId, { reason: "LABEL_DATA_UNAVAILABLE", article: current.article }, now); summary.failed += 1; return; }
      const rendered = await renderCustomerLabelPng(label);
      const sha256 = await sha256Hex(rendered.png);
      const r2Key = `labels/${orderId}/${current.article}-${sha256}.png`;
      await bucket.put(r2Key, rendered.png, { httpMetadata: { contentType: "image/png", cacheControl: "private, no-store" } });
      payload = { ...payload, sha256, r2Key, locale: label.locale } as typeof payload;
      await audit(db, "ORDER_LABEL_GENERATED", orderId, { article: current.article, design: FULFILLMENT_DESIGN, sha256, mime: "image/png", bytes: rendered.png.length, width: rendered.width, height: rendered.height, locale: label.locale, postalBooking: false }, now);
      await db.prepare("UPDATE outbox_jobs SET payload_json=?,updated_at=? WHERE id=?").bind(JSON.stringify(payload), now, job.id).run();
      summary.generated += 1;
    }
  } catch (error) {
    // A label failure never reverses payment or COD; it is retried a bounded number of times.
    const attempts = job.attempts + 1, reason = (error instanceof Error ? error.message : "LABEL_RENDER_FAILED").slice(0, 120);
    await audit(db, "ORDER_LABEL_FAILED", orderId, { reason, attempt: attempts }, now);
    const final = attempts >= MAX_ATTEMPTS;
    await db.prepare("UPDATE outbox_jobs SET status=?,attempts=?,last_error=?,available_at=?,updated_at=? WHERE id=?")
      .bind(final ? "PERMANENT_FAILURE" : "RETRY", attempts, reason, new Date(nowDate.getTime() + 60_000 * 2 ** attempts).toISOString(), now, job.id).run();
    if (final) summary.failed += 1; else summary.retry += 1;
    return;
  }
  // Messaging is separate from generation: the label exists whether or not a message may go.
  await useChat?.(orderId);
  const order = await db.prepare(`SELECT o.order_number,o.customer_id,o.province,${orderChatWaIdSql("c")} AS wa_id FROM orders o JOIN customers c ON c.id=o.customer_id
    WHERE o.id=? AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND o.archived_at IS NULL AND o.state NOT IN ('CANCELLED','EXPIRED')`).bind(orderId).first<{ order_number: string; customer_id: string; province: string | null; wa_id: string | null }>();
  const suppress = async (reason: string) => { await finish("SUPPRESSED", reason); await audit(db, "ORDER_FULFILLMENT_NOTICE_SUPPRESSED", orderId, { reason, article: current.article }, now); summary.suppressed += 1; };
  // GFS-NO-REPLAY: a label is made for the backlog, but a customer is messaged only for an order whose article was allocated at or after the activation cutoff.
  if (!noticeFrom || !Number.isFinite(Date.parse(noticeFrom))) return suppress("NOTICE_CUTOFF_UNSET");
  if (!payload.allocatedAt || Date.parse(payload.allocatedAt) < Date.parse(noticeFrom)) return suppress("HISTORICAL_BACKLOG_NO_NOTICE");
  if (!order?.wa_id) return suppress("RECIPIENT_UNAVAILABLE");
  const locale = (payload as { locale?: string }).locale === "ur" ? "ur" : "en";
  const decision = await evaluate(db, order.wa_id, locale, nowDate);
  if (!decision.eligible) return suppress(`FREE_MESSAGE_BLOCKED:${decision.reason ?? "UNKNOWN"}`);
  const object = payload.r2Key ? await bucket.get(payload.r2Key) : null;
  const bytes = object ? new Uint8Array(await object.arrayBuffer()) : null;
  if (!bytes || await sha256Hex(bytes) !== payload.sha256) return suppress("LABEL_OBJECT_UNAVAILABLE");
  const messageId = crypto.randomUUID();
  const claimed = await db.prepare("UPDATE outbox_jobs SET status='SENDING',attempts=attempts+1,updated_at=? WHERE id=? AND status IN ('PENDING','RETRY','PROCESSING')").bind(now, job.id).run();
  if (!Number(claimed.meta?.changes ?? 0)) return;
  await db.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,customer_id,kind,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,'ORDER_ARTICLE_NOTICE','SENDING',1,?,?)")
    .bind(messageId, `order_article_notice:${orderId}`, orderId, order.customer_id, now, now).run();
  try {
    const sent = await provider.sendImage(order.wa_id, fulfillmentNoticeText(locale, order.order_number, current.article, order.province), { body: bytes.slice().buffer, mimeType: "image/png", filename: "customer-label.png" });
    await db.prepare("UPDATE outbound_messages SET status='SENT',provider_message_id=?,updated_at=? WHERE id=?").bind(sent.providerMessageId, new Date().toISOString(), messageId).run();
    await finish("SENT", null);
    await audit(db, "ORDER_FULFILLMENT_NOTICE_SENT", orderId, { article: current.article, sha256: payload.sha256 }, now);
    summary.sent += 1;
  } catch {
    // Acceptance is unknown, so it is never repeated.
    await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE id=?").bind(new Date().toISOString(), messageId).run();
    await finish("UNKNOWN_ACCEPTANCE", "PROVIDER_RESULT_UNKNOWN");
    summary.failed += 1;
  }
}

export async function runOrderFulfillment(db: D1Database, bucket: R2Bucket, provider: Pick<WhatsAppProvider, "sendImage">, options: { from: string; sender: string; now?: Date; limit?: number; evaluate?: Evaluate; noticeFrom?: string; useChat?: (orderId: string) => Promise<void> }): Promise<FulfillmentSummary> {
  const nowDate = options.now ?? new Date(), now = nowDate.toISOString(), limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
  const summary: FulfillmentSummary = { queued: 0, generated: 0, sent: 0, suppressed: 0, failed: 0, retry: 0 };
  if (!Number.isFinite(Date.parse(options.from)) || !options.sender.trim()) return summary;
  // A job abandoned mid-run is retried only if no message row exists; otherwise its acceptance is unknown.
  const stale = new Date(nowDate.getTime() - 10 * 60_000).toISOString();
  await db.prepare("UPDATE outbox_jobs SET status=CASE WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.idempotency_key='order_article_notice:'||outbox_jobs.entity_id) THEN 'UNKNOWN_ACCEPTANCE' ELSE 'RETRY' END,updated_at=? WHERE kind=? AND status='PROCESSING' AND updated_at<=?").bind(now, FULFILLMENT_KIND, stale).run();
  summary.queued = await enqueue(db, options.from, now, limit);
  const jobs = await db.prepare("SELECT id,entity_id,payload_json,attempts FROM outbox_jobs WHERE kind=? AND status IN ('PENDING','RETRY') AND available_at<=? ORDER BY available_at,id LIMIT ?").bind(FULFILLMENT_KIND, now, limit).all<Job>();
  for (const job of jobs.results ?? []) {
    const claimed = await db.prepare("UPDATE outbox_jobs SET status='PROCESSING',updated_at=? WHERE id=? AND status IN ('PENDING','RETRY')").bind(now, job.id).run();
    if (!Number(claimed.meta?.changes ?? 0)) continue;
    await process(db, bucket, provider, job, options.sender, nowDate, summary, options.evaluate ?? ((d, wa, locale, at) => evaluateStoredFreeWhatsAppOutbound(d, wa, locale, at)), options.noticeFrom, options.useChat);
  }
  return summary;
}

/**
 * GFS-LABEL-RETENTION-001 (owner, Task117): the generated customer label image is temporary. It is deleted only after
 * the provider reports the notice DELIVERED or READ (never on SENT, suppression or an unknown result), unless a retention
 * hold is recorded. Labels of quarantined (pre-series, sequence below 1000) articles are evidence for the collision
 * reconciliation and are never deleted by this job. The article number, image hash, audit trail, message id and delivery evidence are kept. Idempotent:
 * a deleted label is never regenerated (the job row exists) and never sent twice. Receipts and settlements are untouched.
 */
export async function purgeDeliveredLabels(db: D1Database, bucket: R2Bucket, options: { now?: Date; limit?: number } = {}): Promise<{ deleted: number; skipped: number }> {
  const now = (options.now ?? new Date()).toISOString();
  const rows = await db.prepare(`SELECT j.id,j.entity_id AS order_id,j.payload_json,m.id AS message_id,m.provider_message_id,m.status AS delivery FROM outbox_jobs j
    JOIN outbound_messages m ON m.idempotency_key='order_article_notice:'||j.entity_id
    JOIN tracking_references t ON t.order_id=j.entity_id AND t.sequence>=${ARTICLE_SERIES_START}
    WHERE j.kind=? AND j.status='SENT' AND m.status IN ('DELIVERED','READ') AND json_extract(j.payload_json,'$.labelDeletedAt') IS NULL AND json_extract(j.payload_json,'$.sha256') IS NOT NULL
    ORDER BY j.updated_at LIMIT ?`).bind(FULFILLMENT_KIND, Math.min(Math.max(options.limit ?? 10, 1), 20)).all<{ id: string; order_id: string; payload_json: string; message_id: string; provider_message_id: string | null; delivery: string }>();
  let deleted = 0, skipped = 0;
  for (const row of rows.results ?? []) {
    const hold = await db.prepare("SELECT (SELECT action FROM audit_log WHERE entity_type='ORDER' AND entity_id=? AND action IN ('ORDER_LABEL_RETENTION_HOLD','ORDER_LABEL_RETENTION_RELEASE') ORDER BY created_at DESC,rowid DESC LIMIT 1) AS last").bind(row.order_id).first<{ last: string | null }>();
    if (hold?.last === "ORDER_LABEL_RETENTION_HOLD") { skipped += 1; continue; }
    let payload: { article?: string; sha256?: string; r2Key?: string } = {};
    try { payload = JSON.parse(row.payload_json); } catch { skipped += 1; continue; }
    if (!payload.r2Key || !payload.r2Key.startsWith(`labels/${row.order_id}/`) || !payload.sha256) { skipped += 1; continue; }
    // The temporary label copies of this order only: the generated PNG plus any stored customer-picture copy.
    const keys = new Set<string>([payload.r2Key]);
    const listed = await bucket.list({ prefix: `labels/${row.order_id}/`, limit: 20 });
    for (const object of listed.objects) keys.add(object.key);
    await bucket.delete([...keys]);
    let remaining = 0;
    for (const key of keys) if (await bucket.head(key)) remaining += 1;
    if (remaining) { skipped += 1; continue; }
    await db.prepare("UPDATE outbox_jobs SET payload_json=?,updated_at=? WHERE id=? AND status='SENT'").bind(JSON.stringify({ ...payload, labelDeletedAt: now }), now, row.id).run();
    await audit(db, "ORDER_LABEL_DELETED", row.order_id, { article: payload.article, sha256: payload.sha256, messageId: row.message_id, providerMessageId: row.provider_message_id, delivery: row.delivery, objects: keys.size }, now);
    deleted += 1;
  }
  return { deleted, skipped };
}
