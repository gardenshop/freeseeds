import { formatPkr } from "@gfs/core";
import { resolveDueIntentWithFallback } from "./order-intent-fallback.js";

export const ORDER_INTENT_VERSION = "GFS-ORDERFLOW-INTENT-030-V1";
export const ORDER_INTENT_DURATION_MS = 30 * 60 * 1000;
/** Reminder stages. T+20 exists only on a database with migration 0061 (GFS-REMINDER-DELIVERY-001). */
export const ORDER_INTENT_REMINDER_STAGES = [10, 20, 25] as const;
/** Fallback terms shown with the payment options and bound to the customer's authorization. */
export const COD_FALLBACK_TERMS_VERSION = "GFS-COD-FALLBACK-001-V1";

export async function orderIntentSchema0061(db: D1Database): Promise<boolean> {
  try { return Boolean(await db.prepare("SELECT 1 AS yes FROM cod_schema_migrations WHERE version='0061'").first()); } catch { return false; }
}

/** Migration 0061 keeps T+20 in its own additive table; every other stage stays where it was. */
export const FOLLOWUP_STAGE_TABLE = "order_confirmation_intent_followup_stages";
export const stageTable = (stageMinutes: number) => stageMinutes === 20 ? FOLLOWUP_STAGE_TABLE : "order_confirmation_intent_stages";
/** Every stage row, as one row source, on either schema. */
export async function allStagesSource(db: D1Database): Promise<string> {
  return await orderIntentSchema0061(db)
    ? `(SELECT intent_id,stage_minutes,due_at,status,idempotency_key,last_error,created_at,updated_at FROM order_confirmation_intent_stages UNION ALL SELECT intent_id,stage_minutes,due_at,status,idempotency_key,last_error,created_at,updated_at FROM ${FOLLOWUP_STAGE_TABLE})`
    : "order_confirmation_intent_stages";
}
/** Suppresses the T+20 row with the same reason as the others; nothing on a schema without 0061. */
export async function suppressFollowupStage(db: D1Database, intentId: string, reason: string, nowIso: string): Promise<D1PreparedStatement[]> {
  return await orderIntentSchema0061(db)
    ? [db.prepare(`UPDATE ${FOLLOWUP_STAGE_TABLE} SET status='SUPPRESSED',last_error=?,updated_at=? WHERE intent_id=? AND status IN ('PENDING','QUEUED')`).bind(reason, nowIso, intentId)]
    : [];
}
const ACTIVE_INTENT_STATES = ["PRESENTATION_PENDING","AWAITING_DECISION","ADVANCE_PENDING","COD_CONFIRM_PENDING"] as const;

export type OrderIntentLocale = "en" | "ur";

// The COD button shows the exact amount, so one tap on it is complete consent. 20-character limit.
export function orderIntentOptionRows(locale: OrderIntentLocale, advanceTotalPkr: number, codTotalPkr?: number): Array<{ id: string; title: string }> {
  return [
    { id: "PAY_ADVANCE", title: locale === "ur" ? `ایڈوانس ${formatPkr("ur", advanceTotalPkr)}` : `Pay Advance Rs.${advanceTotalPkr}` },
    ...(codTotalPkr === undefined ? [] : [{ id: "PAY_COD", title: locale === "ur" ? `COD ${formatPkr("ur", codTotalPkr)}` : `Pay COD Rs.${codTotalPkr}` }])
  ];
}

export function orderIntentNewOrderButton(locale: OrderIntentLocale) {
  return { id: "START", title: locale === "ur" ? "نیا آرڈر دیں" : "Place a new order" };
}

export function formatIntentRemainingTime(deadlineAt: string, now: Date, locale: OrderIntentLocale): string | null {
  const remainingMs = Date.parse(deadlineAt) - now.getTime();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  if (locale === "ur") return `${minutes ? `${minutes} منٹ` : ""}${minutes && seconds ? " " : ""}${seconds ? `${seconds} سیکنڈ` : ""}`;
  return `${minutes ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : ""}${minutes && seconds ? " " : ""}${seconds ? `${seconds} ${seconds === 1 ? "second" : "seconds"}` : ""}`;
}

export async function setOrderIntentChoiceState(db: D1Database, intentId: string, state: "ADVANCE_PENDING" | "COD_CONFIRM_PENDING", now = new Date()): Promise<boolean> {
  const result = await db.prepare(`UPDATE order_confirmation_intents SET state=?,updated_at=?
    WHERE intent_id=? AND workflow_version=? AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING')
      AND (deadline_at IS NULL OR deadline_at>? OR 1=1)`).bind(state,now.toISOString(),intentId,ORDER_INTENT_VERSION,now.toISOString()).run();
  return Number(result.meta?.changes??0)>=1;
}

export async function switchIntentAdvanceToCod(db: D1Database, intentId: string, orderId: string, customerIdHash: string, evidenceCorrelationHash: string, now = new Date()): Promise<boolean> {
  const nowIso=now.toISOString();
  const results=await db.batch([
    db.prepare(`UPDATE payments SET method=NULL,updated_at=? WHERE order_id=? AND method IS NOT NULL AND method<>'COD' AND review_state='PENDING' AND approved_amount IS NULL AND approved_by IS NULL AND approved_at IS NULL AND submitted_at IS NULL AND customer_transaction_reference IS NULL
      AND expected_amount=(SELECT total_payable FROM orders WHERE id=?)
      AND EXISTS(SELECT 1 FROM orders o WHERE o.id=payments.order_id AND o.state='PAYMENT_PENDING' AND o.payment_status='PENDING' AND o.archived_at IS NULL)
      AND EXISTS(SELECT 1 FROM order_intents_priced i WHERE i.intent_id=? AND i.order_id=payments.order_id AND i.workflow_version=? AND i.state='ADVANCE_PENDING' AND i.cod_enabled=1 AND (i.deadline_at IS NULL OR i.deadline_at>? OR 1=1))
      AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=payments.order_id AND r.payment_id=payments.id)`).bind(nowIso,orderId,orderId,intentId,ORDER_INTENT_VERSION,nowIso),
    db.prepare(`UPDATE order_confirmation_intents SET state='COD_CONFIRM_PENDING',updated_at=? WHERE intent_id=? AND changes()=1 AND workflow_version=? AND state='ADVANCE_PENDING' AND (cod_enabled=1 OR EXISTS(SELECT 1 FROM order_intent_cod_quotes_v2 q WHERE q.intent_id=order_confirmation_intents.intent_id)) AND (deadline_at IS NULL OR deadline_at>? OR 1=1)`).bind(nowIso,intentId,ORDER_INTENT_VERSION,nowIso),
    db.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?,?,'CUSTOMER',?,'ORDER',?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM order_confirmation_intents i WHERE i.intent_id=? AND i.state='COD_CONFIRM_PENDING')`).bind(crypto.randomUUID(),"COD_OPTION_SELECTED_FROM_ADVANCE",customerIdHash,orderId,evidenceCorrelationHash,JSON.stringify({intentId,workflowVersion:ORDER_INTENT_VERSION}),nowIso,intentId),
    db.prepare(`UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error='ORDER_INTENT_SWITCHED_TO_COD',updated_at=? WHERE entity_id=? AND kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND status IN ('PENDING','RETRY','QUEUED') AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=? AND p.method IS NULL AND p.review_state='PENDING')`).bind(nowIso,orderId,orderId),
    // The COD guards accept confirmation only from DETAILS_COMPLETED, so the unpaid order returns there.
    db.prepare(`UPDATE orders SET state='DETAILS_COMPLETED',updated_at=? WHERE id=? AND state='PAYMENT_PENDING' AND payment_status='PENDING'
      AND EXISTS(SELECT 1 FROM order_confirmation_intents i JOIN payments p ON p.order_id=i.order_id WHERE i.intent_id=? AND i.order_id=orders.id AND i.state='COD_CONFIRM_PENDING' AND p.method IS NULL AND p.review_state='PENDING')`).bind(nowIso,orderId,intentId)
  ]);
  return Number(results[0]?.meta?.changes??0)>=1 && Number(results[1]?.meta?.changes??0)>=1 && Number(results[2]?.meta?.changes??0)>=1;
}

export async function cancelOrderIntent(db: D1Database, intentId: string, now = new Date()): Promise<boolean> {
  const timestamp=now.toISOString();
  const results=await db.batch([
    db.prepare(`UPDATE orders SET state='CANCELLED',payment_status='CANCELLED',updated_at=? WHERE id=(SELECT order_id FROM order_confirmation_intents WHERE intent_id=? AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND (deadline_at IS NULL OR deadline_at>? OR 1=1) )
      AND state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND payment_status='PENDING' AND archived_at IS NULL
      AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.review_state IN ('PENDING','REJECTED') AND p.approved_amount IS NULL AND p.approved_by IS NULL AND p.approved_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=orders.id)
      AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id)`).bind(timestamp,intentId,timestamp),
    db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?,?,'CUSTOMER','ORDER',orders.id,?,?,? FROM orders JOIN order_confirmation_intents i ON i.order_id=orders.id WHERE i.intent_id=? AND changes()=1 AND orders.state='CANCELLED'`)
      .bind(crypto.randomUUID(),"ORDER_INTENT_CANCELLED",crypto.randomUUID(),JSON.stringify({intentId,workflowVersion:ORDER_INTENT_VERSION}),timestamp,intentId),
    db.prepare(`DELETE FROM order_eligibility_locks WHERE order_id=(SELECT order_id FROM order_confirmation_intents WHERE intent_id=? AND state='CANCELLED')`).bind(intentId)
  ]);
  return Number(results[0]?.meta?.changes??0)>=1;
}

/**
 * GFS-PAYMENT-MESSAGE-DESIGN-001 (owner, Task092): the one approved payment message, shown only after the customer
 * confirmed the order details. Every path that shows payment options renders this layout; nothing else may.
 * The Cash Collection Fee is shown on its own bold line and is included in the COD total. The fallback line is shown
 * only when COD fallback is active, because the customer's Advance tap then authorizes it.
 */
/** GFS-CONFIRMATION-FALLBACK-001: the exact COD amount and 30-minute consequence disclosed on the Order Summary before Confirm Order. */
export function codConfirmationTerms(locale: OrderIntentLocale, codTotalPkr: number, codFeePkr: number): string {
  return locale === "ur"
    ? `30 منٹ میں ادائیگی نہ ہونے پر کیش آن ڈیلیوری: ${formatPkr("ur", codTotalPkr)}، بشمول ${formatPkr("ur", codFeePkr)} فیس۔`
    : `Unpaid after 30 minutes: COD Rs.${codTotalPkr}, including Rs.${codFeePkr} fee.`;
}

export function orderIntentPaymentMessage(locale: OrderIntentLocale, orderNumber: string, advanceTotalPkr: number, codTotalPkr: number | undefined, codFeePkr: number, _codFallback = false): string {
  const rule = "━━━━━━━━━━━━━━━";
  if (locale === "ur") {
    const head = `*آرڈر کی تفصیلات کی تصدیق ہو گئی!* ✅\nآرڈر: ${orderNumber}\n\n*اپنی ادائیگی کا طریقہ منتخب کریں۔*\n\n`;
    const advance = `🟢 *ایڈوانس ادائیگی*\n*${formatPkr("ur", advanceTotalPkr)}*\nابھی ادائیگی کریں۔`;
    if (codTotalPkr === undefined) return `${head}${advance}`;
    return `${head}${advance}\n\n${rule}\n\n🚚 *ڈلیوری پر ادائیگی*\n*${formatPkr("ur", codTotalPkr)}*\n*اس میں ${formatPkr("ur", codFeePkr)} کیش کلیکشن فیس شامل ہے۔*\nپارسل ملنے پر ادائیگی کریں۔`;
  }
  const head = `*Order Details Confirmed!* ✅\nOrder: ${orderNumber}\n\n*Choose your payment option.*\n\n`;
  const advance = `🟢 *ADVANCE PAYMENT*\n*Rs.${advanceTotalPkr}*\nPay now.`;
  if (codTotalPkr === undefined) return `${head}${advance}`;
  return `${head}${advance}\n\n${rule}\n\n🚚 *CASH ON DELIVERY*\n*Rs.${codTotalPkr}*\n*Includes Rs.${codFeePkr} Cash Collection Fee.*\nPay when you receive your parcel.`;
}

/**
 * Task144 (owner): body sent with the graphical PAYMENT OPTIONS card. The card already shows the confirmation, both amounts
 * and the Rs.125 fee, and the native buttons carry the amounts, so the text keeps only the order reference. When the card
 * cannot be delivered the full orderIntentPaymentMessage is sent instead; the two are never sent together.
 */
export function orderIntentPaymentCardBody(locale: OrderIntentLocale, orderNumber: string): string {
  return locale === "ur" ? `آرڈر: ${orderNumber}` : `Order: ${orderNumber}`;
}

/** One compact status line for a reminder: time left and both amounts. */
export function orderIntentStatusLine(locale: OrderIntentLocale, remainingTime: string, advanceTotalPkr: number, codTotalPkr?: number): string {
  if (locale === "ur") return `⏳ ${remainingTime} باقی · ایڈوانس ${formatPkr("ur", advanceTotalPkr)}${codTotalPkr === undefined ? "" : ` · COD ${formatPkr("ur", codTotalPkr)}`}`;
  return `⏳ ${remainingTime} left · Advance Rs.${advanceTotalPkr}${codTotalPkr === undefined ? "" : ` · COD Rs.${codTotalPkr}`}`;
}

export function orderIntentFallbackNotice(locale: OrderIntentLocale, codTotalPkr: number): string {
  return locale === "ur"
    ? `ادائیگی موصول نہ ہونے پر آرڈر ${formatPkr("ur", codTotalPkr)} کی ڈلیوری پر ادائیگی کے طور پر کنفرم ہو جائے گا۔`
    : `If payment is not received in time, your order is confirmed as Cash on Delivery for Rs.${codTotalPkr}.`;
}

/** Task123: concise consent offered in the T+10/T+20 reminders so a customer can accept the fallback before abandoning payment selection. */
export const ORDER_INTENT_CONSENT_ACTION = "ACCEPT_COD_FALLBACK";
export function orderIntentConsentOffer(locale: OrderIntentLocale, codTotalPkr: number, codFeePkr: number): string {
  return locale === "ur"
    ? `30 منٹ تک ادائیگی نہ ہوئی تو "COD کی اجازت" دبائیں؛ آرڈر ${formatPkr("ur", codTotalPkr)} کی ڈلیوری پر ادائیگی کے طور پر کنفرم ہو جائے گا (${formatPkr("ur", codFeePkr)} فیس شامل)۔`
    : `If unpaid at 30 minutes, tap "Allow COD" and your order is confirmed as Cash on Delivery for Rs.${codTotalPkr} (includes Rs.${codFeePkr} fee).`;
}
export function orderIntentConsentButton(locale: OrderIntentLocale): { id: string; title: string } {
  return { id: ORDER_INTENT_CONSENT_ACTION, title: locale === "ur" ? "COD کی اجازت" : "Allow COD" };
}
export function orderIntentConsentAcceptedText(locale: OrderIntentLocale, codTotalPkr: number): string {
  return locale === "ur"
    ? `شکریہ۔ ادائیگی نہ ہوئی تو آپ کا آرڈر ${formatPkr("ur", codTotalPkr)} کی ڈلیوری پر ادائیگی کے طور پر کنفرم ہو گا۔ آپ اب بھی ایڈوانس ادا کر سکتے ہیں۔`
    : `Thank you. If payment is not received, your order is confirmed as Cash on Delivery for Rs.${codTotalPkr}. You can still pay the advance.`;
}
/** T+25 advisory for an authorized customer: five minutes remain. */
export function orderIntentFiveMinuteNotice(locale: OrderIntentLocale, codTotalPkr: number): string {
  return locale === "ur"
    ? `پانچ منٹ میں ادائیگی نہ ہوئی تو آرڈر ${formatPkr("ur", codTotalPkr)} کی ڈلیوری پر ادائیگی میں تبدیل ہو جائے گا۔`
    : `If unpaid after five minutes, your order converts to Cash on Delivery for Rs.${codTotalPkr}.`;
}

/** T+30 message after an authorized fallback conversion: the exact amount to pay on delivery. */
export function orderIntentCodFallbackConfirmedText(orderNumber: string, codTotalPkr: number, locale: OrderIntentLocale): string {
  return locale === "ur"
    ? `✅ *آرڈر ڈلیوری پر ادائیگی (COD) کے طور پر کنفرم*\nآرڈر: ${orderNumber}\nایڈوانس ادائیگی موصول نہیں ہوئی، اس لیے آپ کی منظوری کے مطابق آرڈر COD پر کنفرم ہو گیا ہے۔\nپارسل پہنچنے پر صرف ${formatPkr("ur", codTotalPkr)} ادا کریں۔`
    : `✅ *Order confirmed as Cash on Delivery*\nOrder: ${orderNumber}\nAdvance payment was not received, so as you agreed your order is confirmed as COD.\nPay only Rs.${codTotalPkr} when the parcel arrives.`;
}

export function orderIntentReminderText(stage: 10 | 20 | 25 | 30, locale: OrderIntentLocale, orderNumber?: string, remainingTime?: string): string {
  if (locale === "ur") {
    if (stage === 20) return `یاد دہانی: آپ کے آرڈر کی تصدیق کے لیے ${remainingTime ?? "کچھ وقت"} باقی ہے۔`;
    if (stage === 10) return `آپ کے آرڈر کی تصدیق باقی ہے۔ براہ کرم باقی ${remainingTime ?? "وقت"} میں فیصلہ کریں۔`;
    if (stage === 25) return `آخری یاد دہانی: تصدیق کے لیے صرف ${remainingTime ?? "مقررہ وقت"} باقی ہے۔`;
    return "آپ کی درخواست کی میعاد ختم ہو گئی ہے۔ اس درخواست کے تحت کوئی پارسل روانہ نہیں کیا جائے گا۔ آپ نیا آرڈر دے سکتے ہیں۔";
  }
  if (stage === 10) return `Your order awaits confirmation. Please decide within the remaining ${remainingTime ?? "time"}.`;
  if (stage === 20) return `Reminder: ${remainingTime ?? "a little time"} left to confirm your order.`;
  if (stage === 25) return `Final reminder. Only ${remainingTime ?? "the remaining time"} left.`;
  const order = orderNumber ? ` for order ${orderNumber}` : "";
  return `Your request${order} has expired. No parcel will be dispatched against this request. You may place a new order.`;
}

export function orderIntentLateReceiptText(locale: OrderIntentLocale): string {
  return locale === "ur"
    ? "اس درخواست کی میعاد ختم ہو چکی ہے، اس لیے آپ کی تصویر کسی آرڈر کے ساتھ منسلک نہیں ہوئی اور کوئی ادائیگی درج نہیں ہوئی۔ مزید رقم نہ بھیجیں۔ اگر آپ رقم بھیج چکے ہیں تو رسید اور ٹرانزیکشن آئی ڈی محفوظ رکھیں۔"
    : "This request has expired, so your image was not attached to an order and no payment was recorded. Please do not send more money. If you have already paid, keep your receipt and transaction ID.";
}

export function orderIntentCodConfirmationText(orderNumber: string, totalPayablePkr: number, locale: OrderIntentLocale, lines: string[] = []): string {
  const summary = lines.map((line) => `\n${line}`).join("");
  const total = formatPkr(locale, totalPayablePkr);
  return locale === "ur"
    ? `✅ *آپ کا ڈلیوری پر ادائیگی والا آرڈر کنفرم ہو گیا!*\nآرڈر: ${orderNumber}${summary}\nکل قابلِ ادائیگی رقم: ${total}\nپارسل پہنچنے پر رائیڈر یا پوسٹ مین کو صرف ${total} ادا کریں۔\n${total} سے زیادہ ادائیگی نہ کریں۔\nآرڈر کرنے کا شکریہ!`
    : `✅ *COD Order Confirmed!*\nOrder: ${orderNumber}${summary}\nTotal Payable: ${total}\nPlease pay ${total} only to the rider or postman when your parcel arrives.\nDo not pay more than ${total}.\nThank you for your order!`;
}

export async function anchorOrderIntentOnDelivery(db: D1Database, intentId: string, providerMessageId: string, now = new Date()): Promise<boolean> {
  const intent = await db.prepare(`SELECT intent_id,order_id,workflow_version,state,presentation_message_id,presented_at,created_at
    FROM order_confirmation_intents WHERE intent_id=?`).bind(intentId).first<{
      intent_id: string;
      order_id: string;
      workflow_version: string;
      state: string;
      presentation_message_id: string | null;
      presented_at: string | null;
      created_at: string;
    }>();
  if (!intent || intent.workflow_version !== ORDER_INTENT_VERSION || intent.presentation_message_id !== providerMessageId || intent.presented_at) return false;
  const receipt = await db.prepare(`SELECT provider_timestamp FROM whatsapp_delivery_receipts
    WHERE provider_message_id=? AND status IN ('DELIVERED','READ') ORDER BY provider_timestamp ASC,received_at ASC LIMIT 1`).bind(providerMessageId).first<{ provider_timestamp: string }>();
  if (!receipt) return false;
  const presentedMs = Date.parse(receipt.provider_timestamp);
  const createdMs = Date.parse(intent.created_at);
  if (!Number.isFinite(presentedMs) || !Number.isFinite(createdMs) || presentedMs < createdMs || presentedMs > now.getTime() + 5 * 60 * 1000) return false;

  return anchorIntentAtDetailsCompleted(db, intent, providerMessageId, now);
}

/**
 * Task123: T0 is the moment the order reached DETAILS_COMPLETED (the intent creation), never a later delivery receipt,
 * payment selection or method change. Deadline and the four stages are all derived from it.
 */
async function anchorIntentAtDetailsCompleted(db: D1Database, intent: { intent_id: string; created_at: string }, providerMessageId: string | null, now: Date): Promise<boolean> {
  const intentId = intent.intent_id;
  const presentedMs = Date.parse(intent.created_at);
  const presentedAt = new Date(presentedMs).toISOString();
  const deadlineAt = new Date(presentedMs + ORDER_INTENT_DURATION_MS).toISOString();
  const t10At = new Date(presentedMs + 10 * 60 * 1000).toISOString();
  const t25At = new Date(presentedMs + 25 * 60 * 1000).toISOString();
  const t30At = deadlineAt;
  const updatedAt = now.toISOString();
  const withT20 = await orderIntentSchema0061(db);
  const insertStage = (stageMinutes: 10 | 20 | 25 | 30, dueAt: string) => db.prepare(`INSERT OR IGNORE INTO ${stageTable(stageMinutes)}
    (intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at)
    SELECT ?,?,?,'PENDING',?,?,? WHERE EXISTS (
      SELECT 1 FROM order_confirmation_intents WHERE intent_id=? AND workflow_version=? AND presentation_message_id IS ? AND presented_at=? AND deadline_at=? AND state IN ('AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING')
    )`).bind(intentId, stageMinutes, dueAt, `order-intent:${intentId}:${ORDER_INTENT_VERSION}:T${stageMinutes}`, updatedAt, updatedAt, intentId, ORDER_INTENT_VERSION, providerMessageId, presentedAt, deadlineAt);

  const results = await db.batch([
    db.prepare(`UPDATE order_confirmation_intents SET presented_at=?,deadline_at=?,
      state=CASE WHEN state='PRESENTATION_PENDING' THEN 'AWAITING_DECISION' ELSE state END,updated_at=?
       WHERE intent_id=? AND workflow_version=? AND presentation_message_id IS ? AND presented_at IS NULL
         AND state IN ('PRESENTATION_PENDING','ADVANCE_PENDING','COD_CONFIRM_PENDING','CONFIRMED_COD','PAID','PAYMENT_REVIEW','CANCELLED')`).bind(presentedAt, deadlineAt, updatedAt, intentId, ORDER_INTENT_VERSION, providerMessageId),
    insertStage(10, t10At),
    ...(withT20 ? [insertStage(20, new Date(presentedMs + 20 * 60 * 1000).toISOString())] : []),
    insertStage(25, t25At),
    insertStage(30, t30At)
  ]);
  return Number(results[0]?.meta?.changes ?? 0) >= 1;
}

async function suppressIntentStage(db: D1Database, intentId: string, stageMinutes: number, reason: string, now: string) {
  await db.batch([
    db.prepare(`UPDATE ${stageTable(stageMinutes)} SET status='SUPPRESSED',last_error=?,updated_at=? WHERE intent_id=? AND stage_minutes=? AND status IN ('PENDING','QUEUED')`).bind(reason, now, intentId, stageMinutes),
    db.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(reason, now, `order-intent:${intentId}:${ORDER_INTENT_VERSION}:T${stageMinutes}`)
  ]);
}

export type OrderIntentExpiryOutcome = "EXPIRED" | "PAYMENT_REVIEW" | "ALREADY_RESOLVED" | "NOT_DUE" | "MISSING" | "CONVERTED_COD" | "REVIEW";
/**
 * Task123: an intent whose options message has not been delivery-confirmed must still start its clock at DETAILS_COMPLETED.
 * Only intents created within the last 28 minutes are anchored, so no historical order is ever revived or converted.
 */
export async function anchorUndeliveredOrderIntents(db: D1Database, now = new Date()): Promise<number> {
  const rows = await db.prepare(`SELECT intent_id,created_at,presentation_message_id FROM order_confirmation_intents
    WHERE workflow_version=? AND state='PRESENTATION_PENDING' AND presented_at IS NULL AND created_at<=? AND created_at>? ORDER BY created_at LIMIT 50`)
    .bind(ORDER_INTENT_VERSION, new Date(now.getTime() - 2 * 60_000).toISOString(), new Date(now.getTime() - 28 * 60_000).toISOString()).all<{ intent_id: string; created_at: string; presentation_message_id: string | null }>();
  let anchored = 0;
  for (const row of rows.results ?? []) if (await anchorIntentAtDetailsCompleted(db, row, row.presentation_message_id, now)) anchored += 1;
  return anchored;
}

export async function expireOrderIntent(db: D1Database, intentId: string, now = new Date(), options: { codFallbackEnabled?: boolean; lateEvidence?: boolean } = {}): Promise<OrderIntentExpiryOutcome> {
  const current = await db.prepare(`SELECT i.intent_id,i.state,i.deadline_at,i.presented_at,i.order_id,i.conversation_id,pref.locale,o.state AS order_state,o.payment_status,o.archived_at,
      p.review_state,p.submitted_at,p.customer_transaction_reference,(SELECT COUNT(*) FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AS receipt_count,
      EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS has_cod
    FROM order_confirmation_intents i JOIN orders o ON o.id=i.order_id JOIN payments p ON p.order_id=o.id LEFT JOIN order_confirmation_intent_preferences pref ON pref.intent_id=i.intent_id WHERE i.intent_id=?`).bind(intentId).first<{
      intent_id:string;state:string;deadline_at:string|null;presented_at:string|null;order_id:string;conversation_id:string;locale:string|null;order_state:string;payment_status:string;archived_at:string|null;review_state:string;submitted_at:string|null;customer_transaction_reference:string|null;receipt_count:number;has_cod:number;
    }>();
  if (!current) return "MISSING";
  const nowIso = now.toISOString();
  if (!current.presented_at || !current.deadline_at || Date.parse(current.deadline_at) > now.getTime()) return "NOT_DUE";
  if (current.state === "PAYMENT_REVIEW" || current.review_state === "REVIEW" || current.submitted_at !== null || current.customer_transaction_reference !== null || Number(current.receipt_count) > 0) {
    await db.batch([
      db.prepare("UPDATE order_confirmation_intents SET state='PAYMENT_REVIEW',updated_at=? WHERE intent_id=? AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING','EXPIRED')").bind(nowIso, intentId),
      ...[10,25,30].map((stage) => db.prepare("UPDATE order_confirmation_intent_stages SET status='SUPPRESSED',last_error='PAYMENT_REVIEW_PROTECTED',updated_at=? WHERE intent_id=? AND stage_minutes=? AND status IN ('PENDING','QUEUED')").bind(nowIso,intentId,stage)),
      ...await suppressFollowupStage(db, intentId, "PAYMENT_REVIEW_PROTECTED", nowIso)
    ]);
    return "PAYMENT_REVIEW";
  }
  if (current.state === "PAID" || current.state === "CONFIRMED_COD" || current.state === "CANCELLED" || current.state === "EXPIRED"
      || current.order_state === "PAID" || current.payment_status === "PAID" || Number(current.has_cod) > 0 || current.order_state === "CANCELLED" || current.order_state === "EXPIRED") {
    const resolved = current.order_state === "PAID" || current.payment_status === "PAID" ? "PAID"
      : Number(current.has_cod) > 0 || current.order_state === "COD_PENDING" ? "CONFIRMED_COD"
      : current.order_state === "CANCELLED" ? "CANCELLED"
      : "EXPIRED";
    // The T+30 notice of a recorded COD fallback conversion is the customer's confirmation; it is never suppressed here.
    const fallbackNotice = resolved === "CONFIRMED_COD" && await orderIntentSchema0061(db)
      && Boolean(await db.prepare("SELECT 1 AS yes FROM order_intent_cod_conversions_all WHERE intent_id=?").bind(intentId).first());
    const stagesToSuppress = resolved === "EXPIRED" || fallbackNotice ? [10,25] : [10,25,30];
    await db.batch([
      db.prepare("UPDATE order_confirmation_intents SET state=?,updated_at=? WHERE intent_id=? AND state NOT IN ('PAID','CONFIRMED_COD','PAYMENT_REVIEW','CANCELLED','EXPIRED')").bind(resolved,nowIso,intentId),
      ...stagesToSuppress.map((stage) => db.prepare("UPDATE order_confirmation_intent_stages SET status='SUPPRESSED',last_error='INTENT_NO_LONGER_UNRESOLVED',updated_at=? WHERE intent_id=? AND stage_minutes=? AND status IN ('PENDING','QUEUED')").bind(nowIso,intentId,stage)),
      ...await suppressFollowupStage(db, intentId, "INTENT_NO_LONGER_UNRESOLVED", nowIso)
    ]);
    return "ALREADY_RESOLVED";
  }

  const presentedAtMs=Date.parse(current.presented_at);
  const deadlineAtMs=Date.parse(current.deadline_at);
  if(!Number.isFinite(presentedAtMs)||deadlineAtMs!==presentedAtMs+ORDER_INTENT_DURATION_MS){
    const invalidAt=now.toISOString();
    await db.batch([
      db.prepare("UPDATE order_confirmation_intents SET state='PRESENTATION_FAILED',updated_at=? WHERE intent_id=? AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND presented_at=? AND deadline_at=?").bind(invalidAt,intentId,current.presented_at,current.deadline_at),
      ...[10,25,30].map((stage)=>db.prepare("UPDATE order_confirmation_intent_stages SET status='SUPPRESSED',last_error='ORDER_INTENT_TIMELINE_INVALID',updated_at=? WHERE intent_id=? AND stage_minutes=? AND status IN ('PENDING','QUEUED')").bind(invalidAt,intentId,stage)),
      ...await suppressFollowupStage(db, intentId, "ORDER_INTENT_TIMELINE_INVALID", invalidAt),
      db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"ORDER_INTENT_TIMELINE_INVALID","SYSTEM","ORDER",current.order_id,crypto.randomUUID(),JSON.stringify({intentId,reason:"T0_PLUS_30_MISMATCH"}),invalidAt)
    ]);
    return "NOT_DUE";
  }

  const orderEligible = current.archived_at === null
    && ["DETAILS_COMPLETED","PAYMENT_PENDING"].includes(current.order_state)
    && current.payment_status === "PENDING"
    && ["PENDING","REJECTED"].includes(current.review_state)
    && Number(current.has_cod) === 0;
  if (!orderEligible) {
    await db.batch([
      db.prepare("UPDATE order_confirmation_intents SET state='PRESENTATION_FAILED',updated_at=? WHERE intent_id=? AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND deadline_at<=? AND EXISTS(SELECT 1 FROM orders o WHERE o.id=order_confirmation_intents.order_id AND o.state NOT IN ('PAID','COD_PENDING','CANCELLED','EXPIRED'))").bind(nowIso,intentId,current.deadline_at),
      db.prepare("UPDATE order_confirmation_intent_stages SET status='SUPPRESSED',last_error='ORDER_NO_LONGER_EXPIRABLE',updated_at=? WHERE intent_id=? AND stage_minutes IN (10,25,30) AND status IN ('PENDING','QUEUED')").bind(nowIso,intentId),
      ...await suppressFollowupStage(db, intentId, "ORDER_NO_LONGER_EXPIRABLE", nowIso)
    ]);
    return "ALREADY_RESOLVED";
  }

  // Task087: convert an authorized order to COD, or hold an unwarned one for review, instead of a silent expiry.
  const decision = await resolveDueIntentWithFallback(db, { intentId, orderId: current.order_id, presentedAt: current.presented_at, deadlineAt: current.deadline_at, conversationId: current.conversation_id, locale: current.locale, codFallbackEnabled: options.codFallbackEnabled === true, lateEvidence: options.lateEvidence === true }, now);
  if (decision?.outcome === "CONVERTED") return "CONVERTED_COD";
  if (decision?.outcome === "REVIEW") return "REVIEW";

  await db.batch([
    db.prepare(`UPDATE orders SET state='EXPIRED',payment_status='EXPIRED',updated_at=? WHERE id=? AND state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND payment_status='PENDING' AND archived_at IS NULL
      AND EXISTS(SELECT 1 FROM order_confirmation_intents i WHERE i.intent_id=? AND i.state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND i.presented_at=? AND i.deadline_at=? AND i.deadline_at<=?)
      AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.review_state IN ('PENDING','REJECTED') AND p.approved_amount IS NULL AND p.approved_at IS NULL AND p.submitted_at IS NULL AND p.customer_transaction_reference IS NULL)
      AND NOT EXISTS(SELECT 1 FROM payment_receipts r JOIN payments p ON p.id=r.payment_id WHERE r.order_id=orders.id AND p.order_id=orders.id)
      AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id)`).bind(nowIso,current.order_id,intentId,current.presented_at,current.deadline_at,current.deadline_at),
    db.prepare(`UPDATE order_confirmation_intents SET state='EXPIRED',updated_at=? WHERE intent_id=? AND presented_at=? AND deadline_at=? AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING')
       AND EXISTS(SELECT 1 FROM orders o WHERE o.id=order_confirmation_intents.order_id AND o.state='EXPIRED' AND o.payment_status='EXPIRED')`).bind(nowIso,intentId,current.presented_at,current.deadline_at),
    db.prepare(`DELETE FROM order_eligibility_locks WHERE order_id=? AND EXISTS(SELECT 1 FROM order_confirmation_intents i JOIN orders o ON o.id=i.order_id WHERE i.intent_id=? AND i.state='EXPIRED' AND o.state='EXPIRED')`).bind(current.order_id,intentId),
    db.prepare(`UPDATE whatsapp_conversations SET state='EXPIRED',updated_at=? WHERE id=? AND state IN ('REVIEW','PAYMENT_METHOD','PAYMENT_PENDING','COD_CONFIRM')
      AND EXISTS(SELECT 1 FROM order_confirmation_intents i JOIN orders o ON o.id=i.order_id WHERE i.intent_id=? AND i.state='EXPIRED' AND o.state='EXPIRED')`).bind(nowIso,current.conversation_id,intentId),
    db.prepare(`UPDATE order_confirmation_intent_stages SET status='SUPPRESSED',last_error='INTENT_EXPIRED',updated_at=? WHERE intent_id=? AND stage_minutes IN (10,25) AND status IN ('PENDING','QUEUED')
      AND EXISTS(SELECT 1 FROM order_confirmation_intents i JOIN orders o ON o.id=i.order_id WHERE i.intent_id=? AND i.state='EXPIRED' AND o.state='EXPIRED')`).bind(nowIso,intentId,intentId),
    db.prepare(`UPDATE order_confirmation_intent_stages SET status='QUEUED',updated_at=? WHERE intent_id=? AND stage_minutes=30 AND status='PENDING'
      AND EXISTS(SELECT 1 FROM order_confirmation_intents i WHERE i.intent_id=? AND i.state='EXPIRED')`).bind(nowIso,intentId,intentId),
    db.prepare(`INSERT OR IGNORE INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at)
      SELECT ?,?,?,?,?,'PENDING',?,?,? WHERE changes()=1`).bind(crypto.randomUUID(),`order-intent:${intentId}:${ORDER_INTENT_VERSION}:T30`,'WHATSAPP_ORDER_INTENT_STAGE',current.order_id,JSON.stringify({intentId,stageMinutes:30,workflowVersion:ORDER_INTENT_VERSION,locale:current.locale}),nowIso,nowIso,nowIso),
    db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?,?,'SYSTEM','ORDER',?,?,?,? WHERE changes()=1`).bind(crypto.randomUUID(),'ORDER_INTENT_EXPIRED',current.order_id,crypto.randomUUID(),JSON.stringify({intentId,workflowVersion:ORDER_INTENT_VERSION,deadlineAt:current.deadline_at}),nowIso)
  ]);
  const after = await db.prepare("SELECT state FROM order_confirmation_intents WHERE intent_id=?").bind(intentId).first<{state:string}>();
  if(after?.state==="EXPIRED"){
    // An expiry the customer was never warned about must be visible to the operator, never silent.
    const reminders=await db.prepare(`SELECT stage_minutes,status,last_error FROM ${await allStagesSource(db)} st WHERE intent_id=? AND stage_minutes IN (10,20,25)`).bind(intentId).all<{stage_minutes:number;status:string;last_error:string|null}>();
    const rows=reminders.results??[];
    const delivered=rows.filter((row)=>row.status==="SENT").length;
    if(delivered===0){
      await db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
        SELECT ?,'ORDER_INTENT_EXPIRED_WITHOUT_REMINDER','SYSTEM','ORDER',?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM audit_log WHERE action='ORDER_INTENT_EXPIRED_WITHOUT_REMINDER' AND entity_id=?)`)
        .bind(crypto.randomUUID(),current.order_id,crypto.randomUUID(),JSON.stringify({intentId,workflowVersion:ORDER_INTENT_VERSION,remindersDelivered:0,reasons:rows.map((row)=>({stageMinutes:row.stage_minutes,status:row.status,reason:row.last_error}))}),nowIso,current.order_id).run();
    }
  }
  return after?.state === "EXPIRED" ? "EXPIRED" : "ALREADY_RESOLVED";
}

export async function expireDueOrderIntents(db: D1Database, now = new Date(), options: { codFallbackEnabled?: boolean } = {}): Promise<number> {
  // An intent held for operator review stays as it is until the operator decides.
  const underReview = await orderIntentSchema0061(db) ? " AND NOT EXISTS(SELECT 1 FROM order_intent_reviews rv WHERE rv.intent_id=order_confirmation_intents.intent_id)" : "";
  const due = await db.prepare(`SELECT intent_id FROM order_confirmation_intents WHERE workflow_version=? AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND presented_at IS NOT NULL AND deadline_at IS NOT NULL AND deadline_at<=?${underReview} ORDER BY deadline_at LIMIT 100`).bind(ORDER_INTENT_VERSION,now.toISOString()).all<{intent_id:string}>();
  let expired=0;
  // One request that cannot be expired must not stop the others, or anything the minute job does after this.
  for(const row of due.results??[]) {
    try { const outcome=await expireOrderIntent(db,row.intent_id,now,options); if(outcome==="EXPIRED"||outcome==="CONVERTED_COD") expired+=1; }
    // eslint-disable-next-line no-console -- a failed expiry must be visible; no customer data
    catch { console.error("ORDER_INTENT_EXPIRY_FAILED"); }
  }
  return expired;
}

export async function queueDueOrderIntentReminders(db: D1Database, now = new Date()): Promise<number> {
  const nowIso=now.toISOString();
  const stages=await allStagesSource(db);
  const due=await db.prepare(`SELECT s.intent_id,s.stage_minutes,s.due_at,s.status AS stage_status,s.idempotency_key,
      i.state,i.presented_at,i.deadline_at,pref.locale,(SELECT MIN(n.due_at) FROM ${stages} n WHERE n.intent_id=i.intent_id AND n.stage_minutes>s.stage_minutes AND n.stage_minutes<30) AS t25_due_at,i.order_id,i.workflow_version
    FROM ${stages} s JOIN order_confirmation_intents i ON i.intent_id=s.intent_id LEFT JOIN order_confirmation_intent_preferences pref ON pref.intent_id=i.intent_id
    WHERE s.stage_minutes IN (10,20,25) AND s.status='PENDING' AND s.due_at<=?
    ORDER BY s.due_at,s.stage_minutes LIMIT 100`).bind(nowIso).all<{intent_id:string;stage_minutes:number;due_at:string;stage_status:string;idempotency_key:string;state:string;presented_at:string|null;deadline_at:string|null;locale:string|null;t25_due_at:string|null;order_id:string;workflow_version:string}>();
  let queued=0;
  for(const stage of due.results??[]){
    const minutes=stage.stage_minutes as 10|20|25;
    const presented=Date.parse(stage.presented_at??"");
    const deadline=Date.parse(stage.deadline_at??"");
    const nextStage=Date.parse(stage.t25_due_at??"");
    const dueAt=Date.parse(stage.due_at);
    const timelineInvalid=!Number.isFinite(presented)||deadline!==presented+ORDER_INTENT_DURATION_MS||dueAt!==presented+minutes*60_000||(minutes!==25&&!Number.isFinite(nextStage));
    if(timelineInvalid){await suppressIntentStage(db,stage.intent_id,minutes,"ORDER_INTENT_STAGE_TIMESTAMP_MISMATCH",nowIso);continue;}
    const stale=minutes!==25?Number.isFinite(nextStage)&&now.getTime()>=nextStage:!Number.isFinite(deadline)||now.getTime()>=deadline;
    if(stale){await suppressIntentStage(db,stage.intent_id,minutes,"ORDER_INTENT_REMINDER_STALE",nowIso);continue;}
    if(!stage.presented_at||!stage.deadline_at||!ACTIVE_INTENT_STATES.includes(stage.state as typeof ACTIVE_INTENT_STATES[number])||deadline<=now.getTime()){
      await suppressIntentStage(db,stage.intent_id,minutes,"ORDER_INTENT_NO_LONGER_ELIGIBLE",nowIso);continue;
    }
    const results=await db.batch([
      db.prepare(`UPDATE ${stageTable(minutes)} SET status='QUEUED',last_error=NULL,updated_at=? WHERE intent_id=? AND stage_minutes=? AND status='PENDING' AND due_at<=?
        AND EXISTS(SELECT 1 FROM order_confirmation_intents i JOIN orders o ON o.id=i.order_id JOIN payments p ON p.order_id=o.id WHERE i.intent_id=? AND i.state IN ('AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND i.deadline_at>? AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND o.payment_status='PENDING' AND o.archived_at IS NULL AND p.review_state IN ('PENDING','REJECTED') AND p.approved_amount IS NULL AND p.approved_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id))`).bind(nowIso,stage.intent_id,minutes,nowIso,stage.intent_id,nowIso),
      db.prepare(`INSERT OR IGNORE INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at)
        SELECT ?,?,?,?,?,'PENDING',0,?,?,? WHERE changes()=1`).bind(crypto.randomUUID(),stage.idempotency_key,"WHATSAPP_ORDER_INTENT_STAGE",stage.order_id,JSON.stringify({intentId:stage.intent_id,stageMinutes:minutes,workflowVersion:stage.workflow_version,locale:stage.locale}),nowIso,nowIso,nowIso)
    ]);
    if(Number(results[0]?.meta?.changes??0)>=1)queued+=1;
  }
  return queued;
}

/**
 * Task092: a customer's typed cancel for an open order outside the 30-minute workflow. Only a genuinely cancellable
 * order is cancelled (unpaid, no receipt, no COD, not a test, not archived); anything else is recorded for review.
 */
export async function cancelOpenOrderByCustomer(db: D1Database, orderId: string, providerEventId: string, now = new Date()): Promise<boolean> {
  const timestamp = now.toISOString();
  const results = await db.batch([
    db.prepare(`UPDATE orders SET state='CANCELLED',payment_status='CANCELLED',updated_at=? WHERE id=?
      AND state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND payment_status='PENDING' AND archived_at IS NULL AND test_order=0 AND financial_fulfillment_hold=0
      AND NOT EXISTS(SELECT 1 FROM order_confirmation_intents i WHERE i.order_id=orders.id AND i.state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING'))
      AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND (p.review_state NOT IN ('PENDING','REJECTED') OR p.approved_amount IS NOT NULL OR p.approved_by IS NOT NULL OR p.approved_at IS NOT NULL))
      AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=orders.id)
      AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id)`).bind(timestamp, orderId),
    db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?,'ORDER_CUSTOMER_CANCELLED','CUSTOMER','ORDER',id,?,?,? FROM orders WHERE id=? AND changes()=1 AND state='CANCELLED'`)
      .bind(crypto.randomUUID(), crypto.randomUUID(), JSON.stringify({ source: "TYPED_CANCEL", providerEventSha256: await sha256Text(`typed-cancel:${providerEventId}`) }), timestamp, orderId),
    db.prepare("DELETE FROM order_eligibility_locks WHERE order_id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND state='CANCELLED')").bind(orderId, orderId)
  ]);
  if (Number(results[0]?.meta?.changes ?? 0) >= 1) return true;
  // Not cancellable here (confirmed, paid, in review, held or dispatched): the request is recorded once per message for operator review.
  await db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
    SELECT ?,'ORDER_CANCELLATION_REVIEW_REQUESTED','CUSTOMER','ORDER',id,?,?,? FROM orders WHERE id=? AND state<>'CANCELLED'`)
    .bind(crypto.randomUUID(), crypto.randomUUID(), JSON.stringify({ source: "TYPED_CANCEL" }), timestamp, orderId).run();
  return false;
}

async function sha256Text(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
