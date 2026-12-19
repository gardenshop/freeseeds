// Internal VPL/RGL shipment references (GFS-ARTICLE-NUMBER-001). An internal reference is ALLOCATED only; it is not a
// Pakistan Post booking or an article number, and it is never shown to a customer as tracking.
import { karachiOrderDate } from "./order-number";
import { notHistoricallyConfirmedSql } from "./historical-lock";

export function codConfirmationEvidenceSql(orderAlias: string, codAlias: string): string {
  const metadata = `CASE WHEN json_valid(cod_confirmation.metadata_json) THEN cod_confirmation.metadata_json ELSE '{}' END`;
  return `EXISTS(SELECT 1 FROM audit_log cod_confirmation WHERE cod_confirmation.entity_type='ORDER' AND cod_confirmation.entity_id=${orderAlias}.id AND cod_confirmation.actor_type='CUSTOMER' AND (
    (cod_confirmation.action='COD_ORDER_CONFIRMED' AND CAST(json_extract(${metadata},'$.totalPkr') AS INTEGER)=${codAlias}.quoted_total_pkr)
    OR (cod_confirmation.action='PAYMENT_REMINDER_COD_CONFIRMED' AND json_extract(${metadata},'$.choice')='CONFIRMED_COD' AND json_extract(${metadata},'$.consentSource')='WHATSAPP_INTERACTIVE' AND CAST(json_extract(${metadata},'$.quotedTotalPkr') AS INTEGER)=${codAlias}.quoted_total_pkr)
  ))`;
}

export function paymentApprovalEvidenceSql(orderAlias: string, paymentAlias: string): string {
  const metadata = `CASE WHEN json_valid(payment_approval.metadata_json) THEN payment_approval.metadata_json ELSE '{}' END`;
  return `EXISTS(SELECT 1 FROM audit_log payment_approval WHERE payment_approval.entity_type='PAYMENT' AND payment_approval.entity_id=${paymentAlias}.id AND payment_approval.actor_type='ADMIN' AND payment_approval.action IN ('PAYMENT_APPROVED','PAYMENT_EVIDENCE_ATTACHED') AND json_extract(${metadata},'$.orderId')=${orderAlias}.id AND CAST(json_extract(${metadata},'$.amountPkr') AS INTEGER)=${orderAlias}.total_payable AND trim(COALESCE(json_extract(${metadata},'$.settlementEvidenceRef'),''))<>'' AND trim(COALESCE(json_extract(${metadata},'$.transactionReferenceHash'),''))<>'')`;
}

export function advanceFulfillmentEvidenceSql(orderAlias: string, paymentAlias: string): string {
  return `${orderAlias}.payment_status='PAID' AND ${paymentAlias}.review_state='APPROVED' AND ${paymentAlias}.expected_amount=${orderAlias}.total_payable AND ${paymentAlias}.approved_amount=${orderAlias}.total_payable AND ${paymentAlias}.approved_at IS NOT NULL AND ${paymentApprovalEvidenceSql(orderAlias, paymentAlias)} AND EXISTS(SELECT 1 FROM payment_receipts verified_receipt WHERE verified_receipt.order_id=${orderAlias}.id AND verified_receipt.payment_id=${paymentAlias}.id AND verified_receipt.r2_object_key<>'' AND verified_receipt.sha256<>'')`;
}

/** Dispatch-grade eligibility for an internal VPL (confirmed COD) or RGL (verified advance) reference. */
export const TRACKABLE_ORDER_SQL = "o.archived_at IS NULL AND o.cancelled_at IS NULL AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND EXISTS(SELECT 1 FROM customers c WHERE c.id=o.customer_id AND trim(COALESCE(c.full_name,''))<>'' AND trim(COALESCE(c.delivery_address,''))<>'' AND trim(COALESCE(c.city,''))<>'')";
export const TRACKING_ELIGIBILITY_SQL = {
  VPL: `${TRACKABLE_ORDER_SQL} AND o.state IN ('COD_PENDING','PACKING') AND o.payment_status='COD_PENDING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id AND cod.status<>'PAID' AND cod.test_hold=0 AND ${codConfirmationEvidenceSql("o", "cod")}) AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)`,
  RGL: `${TRACKABLE_ORDER_SQL} AND o.state IN ('PAID','PACKING') AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND ${advanceFulfillmentEvidenceSql("o", "p")})`,
} as const;

/** Website test orders never receive a tracking number. */
export const NOT_WEB_TEST_SQL = "NOT EXISTS(SELECT 1 FROM audit_log web_test WHERE web_test.id='web-test:'||o.id)";

export type TrackingPrefix = "VPL" | "RGL";

/**
 * GFS-POSTAL-SERIES-002 (owner, Task117). Pakistan Post numbers issued outside GFS already use the low sequence range
 * (VPL26120004 had postal history before GFS allocation began; the owner reports VPL26120335 and RGL26110033 in use).
 * GFS therefore allocates only from sequence 1000 upward, and an RGL (Advance) reference stays in the 2611 series
 * (RGL26111000 onward) until the owner changes it. An earlier GFS allocation (sequence below 1000) is quarantined:
 * never enrolled for postal tracking, never used to bind or announce postal history, never silently renumbered.
 */
export const ARTICLE_SERIES_START = 1000;
export const PINNED_SERIES_MONTH: Partial<Record<TrackingPrefix, string>> = { RGL: "2611" };
export const isQuarantinedSequence = (sequence: number) => sequence < ARTICLE_SERIES_START;
export const isQuarantinedArticle = (article: string) => isArticleNumber(article) && isQuarantinedSequence(Number(article.slice(7)));

/** GFS-POSTAL-SERIAL-001: the one public 11-character article number, e.g. VPL26120001 (prefix + YYMM + 4-digit sequence). */
export const ARTICLE_NUMBER_PATTERN = /^(VPL|RGL)[0-9]{2}(0[1-9]|1[0-2])(?!0000)[0-9]{4}$/;
export function publicArticleNumber(prefix: TrackingPrefix, month: string, sequence: number): string {
  if (!/^[0-9]{2}(0[1-9]|1[0-2])$/.test(month)) throw new Error("INVALID_ARTICLE_MONTH");
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 9999) throw new Error("INVALID_ARTICLE_SEQUENCE");
  return `${prefix}${month}${String(sequence).padStart(4, "0")}`;
}
export function isArticleNumber(value: string): boolean { return ARTICLE_NUMBER_PATTERN.test(value); }
/** SQL expression for the public number of a tracking_references row; legacy GFS- strings are immutable, so it is derived. */
export const PUBLIC_ARTICLE_SQL = (alias: string) => `${alias}.prefix||${alias}.month||printf('%04d',${alias}.sequence)`;
export type TrackingAllocation =
  | { status: "ALLOCATED" | "EXISTING"; reference: string }
  | { status: "NOT_ELIGIBLE" | "SEQUENCE_EXHAUSTED" };

/**
 * Allocates one internal shipment reference per order, atomically and idempotently. The public form is the 11-character
 * article number (Task105); an assigned number is not an official postal booking.
 * `eligibilitySql` is a predicate over `orders o` for this prefix; it is checked in the
 * same transaction that takes the number, so an ineligible order consumes nothing.
 */
export async function allocateTrackingReference(
  db: D1Database,
  input: { orderId: string; prefix: TrackingPrefix; actor: string; eligibilitySql: string; now?: Date },
): Promise<TrackingAllocation> {
  const now = input.now ?? new Date();
  const month = PINNED_SERIES_MONTH[input.prefix] ?? karachiOrderDate(now).slice(2, 6);
  const eligible = `EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND ${input.eligibilitySql}) AND NOT EXISTS(SELECT 1 FROM tracking_references t WHERE t.order_id=?)`;
  const read = () => db.prepare(`SELECT ${PUBLIC_ARTICLE_SQL("t")} AS reference,t.prefix AS prefix FROM tracking_references t WHERE t.order_id=?`).bind(input.orderId).first<{ reference: string; prefix: TrackingPrefix }>();
  const existing = await read();
  if (existing) return existing.prefix === input.prefix ? { status: "EXISTING", reference: existing.reference } : { status: "NOT_ELIGIBLE" };
  const results: unknown = await db.batch([
    db.prepare(`INSERT INTO tracking_reference_sequences(prefix,month,next_sequence) SELECT ?,?,${ARTICLE_SERIES_START + 1} WHERE ${eligible}
      ON CONFLICT(prefix,month) DO UPDATE SET next_sequence=MAX(next_sequence,${ARTICLE_SERIES_START})+1 WHERE next_sequence<=9999`)
      .bind(input.prefix, month, input.orderId, input.orderId),
    db.prepare(`INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at)
      SELECT ?,prefix||month||printf('%04d',next_sequence-1),prefix,month,next_sequence-1,?,?
      FROM tracking_reference_sequences WHERE changes()=1 AND prefix=? AND month=?`)
      .bind(input.orderId, input.actor, now.toISOString(), input.prefix, month),
  ]);
  const allocated = await read();
  // A concurrent call that lost the race reports the winner's reference as EXISTING, so it is audited once.
  const inserted = Array.isArray(results) ? Number((results[1] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0) > 0 : true;
  if (allocated) return allocated.prefix !== input.prefix ? { status: "NOT_ELIGIBLE" } : { status: inserted ? "ALLOCATED" : "EXISTING", reference: allocated.reference };
  const stillEligible = await db.prepare(`SELECT 1 AS yes WHERE ${eligible}`).bind(input.orderId, input.orderId).first();
  return { status: stillEligible ? "SEQUENCE_EXHAUSTED" : "NOT_ELIGIBLE" };
}

/**
 * Task087: allocates the order's one internal reference at COD confirmation (VPL) or verified advance payment (RGL).
 * Never throws: a failure is returned, the order and payment are unaffected, and allocation can be retried by Admin.
 */
export async function autoAllocateTrackingReference(db: D1Database, orderId: string, actor: string, now = new Date()): Promise<TrackingAllocation | { status: "UNAVAILABLE" }> {
  try {
    if (!await db.prepare("SELECT 1 AS yes FROM cod_schema_migrations WHERE version='0054'").first()) return { status: "UNAVAILABLE" };
    const cod = await db.prepare("SELECT 1 AS yes FROM cod_order_details WHERE order_id=?").bind(orderId).first();
    const prefix: TrackingPrefix = cod ? "VPL" : "RGL";
    const allocation = await allocateTrackingReference(db, { orderId, prefix, actor, now, eligibilitySql: `o.order_number<>'FS-261019-000001' AND ${notHistoricallyConfirmedSql("o")} AND ${NOT_WEB_TEST_SQL} AND ${TRACKING_ELIGIBILITY_SQL[prefix]}` });
    if (allocation.status === "ALLOCATED") {
      await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), "TRACKING_REFERENCE_ALLOCATED", "SYSTEM", actor, "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ prefix, reference: allocation.reference, postalBooking: false }), now.toISOString()).run();
    }
    return allocation;
  } catch {
    return { status: "UNAVAILABLE" };
  }
}

/**
 * Task087 (GFS-ARTICLE-NUMBER-001): allocates the internal reference of every newly confirmed COD order and newly
 * verified advance order created at or after `fromIso` (the activation time), so no historical order is renumbered.
 * Runs from the minute job; each order is allocated once, in its own transaction, and a failure is retried next run.
 */
export async function allocatePendingTrackingReferences(db: D1Database, input: { fromIso: string; actor: string; now?: Date; limit?: number }): Promise<{ allocated: number; skipped: number }> {
  if (!Number.isFinite(Date.parse(input.fromIso))) return { allocated: 0, skipped: 0 };
  if (!await db.prepare("SELECT 1 AS yes FROM cod_schema_migrations WHERE version='0054'").first()) return { allocated: 0, skipped: 0 };
  const due = await db.prepare(`SELECT o.id FROM orders o WHERE o.created_at>=? AND o.state IN ('COD_PENDING','PAID','PACKING') AND o.archived_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM tracking_references t WHERE t.order_id=o.id) ORDER BY o.updated_at,o.id LIMIT ?`).bind(input.fromIso, Math.min(Math.max(input.limit ?? 50, 1), 100)).all<{ id: string }>();
  let allocated = 0, skipped = 0;
  for (const row of due.results ?? []) {
    const result = await autoAllocateTrackingReference(db, row.id, input.actor, input.now);
    if (result.status === "ALLOCATED") allocated += 1; else skipped += 1;
  }
  return { allocated, skipped };
}
