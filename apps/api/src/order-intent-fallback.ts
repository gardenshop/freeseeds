// GFS-COD-FALLBACK-001 (Task087). Needs migration 0061; every function here is inert on an older schema.
// The customer's affirmative choice on a prompt that disclosed the exact COD payable and the fallback terms is
// recorded once; at T+30 an unpaid, eligible order with that record converts atomically to COD_PENDING.
// Silence, a prompt without the disclosure, a receipt, a TID, review, payment, cancellation, a hold or an archived
// order never converts. An order whose customer was never reached goes to operator review, never silent expiry.
import { isScheduledCodFee, LEGACY_COD_FEE_PKR } from "@gfs/core";
import { allStagesSource, COD_FALLBACK_TERMS_VERSION, ORDER_INTENT_VERSION, orderIntentSchema0061, suppressFollowupStage } from "./order-intent.js";

const fallbackTables = (feePkr: number) => feePkr === LEGACY_COD_FEE_PKR
  ? { authorizations: "order_intent_cod_fallback_authorizations", conversions: "order_intent_cod_fallback_conversions" }
  : { authorizations: "order_intent_cod_fallback_authorizations_v2", conversions: "order_intent_cod_fallback_conversions_v2" };

export type CodFallbackDisclosure = { termsVersion: string; sha256: string; advanceTotalPkr: number; codTotalPkr: number; codFeePkr: number; locale: "en" | "ur" };

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function codFallbackDisclosure(text: string, locale: "en" | "ur", advanceTotalPkr: number, codTotalPkr: number, codFeePkr: number): Promise<CodFallbackDisclosure> {
  return { termsVersion: COD_FALLBACK_TERMS_VERSION, sha256: await sha256Hex(text), advanceTotalPkr, codTotalPkr, codFeePkr, locale };
}

/** Records the authorization once. The trigger refuses any amount that differs from the intent's own quote. */
export async function recordCodFallbackAuthorization(db: D1Database, input: { intentId: string; orderId: string; disclosure: CodFallbackDisclosure | undefined; consentAction: "PAY_ADVANCE" | "CONFIRM_ORDER"; providerEventId: string; now?: Date }): Promise<"RECORDED" | "EXISTING" | "NOT_RECORDED"> {
  const disclosure = input.disclosure;
  if (!disclosure || disclosure.termsVersion !== COD_FALLBACK_TERMS_VERSION || !/^[0-9a-f]{64}$/.test(disclosure.sha256)) return "NOT_RECORDED";
  if (!await orderIntentSchema0061(db)) return "NOT_RECORDED";
  const nowIso = (input.now ?? new Date()).toISOString();
  const eventHash = await sha256Hex(`cod-fallback-consent:${input.providerEventId}`);
  if (!isScheduledCodFee(disclosure.codFeePkr)) return "NOT_RECORDED";
  const tables = fallbackTables(disclosure.codFeePkr);
  try {
    const results = await db.batch([
      db.prepare(`INSERT OR IGNORE INTO ${tables.authorizations}(intent_id,order_id,advance_total_pkr,cod_fee_pkr,cod_total_pkr,terms_version,disclosure_sha256,locale,consent_action,consent_event_sha256,authorized_at)
        SELECT i.intent_id,i.order_id,?,?,?,?,?,?,?,?,? FROM order_intents_priced i
        WHERE i.intent_id=? AND i.order_id=? AND i.workflow_version=? AND i.cod_enabled=1 AND i.advance_total_pkr=? AND i.cod_total_pkr=? AND i.cod_fee_pkr=?
          AND i.state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND (i.deadline_at IS NULL OR i.deadline_at>?)`)
        .bind(disclosure.advanceTotalPkr, disclosure.codFeePkr, disclosure.codTotalPkr, disclosure.termsVersion, disclosure.sha256, disclosure.locale, input.consentAction, eventHash, nowIso,
          input.intentId, input.orderId, ORDER_INTENT_VERSION, disclosure.advanceTotalPkr, disclosure.codTotalPkr, disclosure.codFeePkr, nowIso),
      db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
        SELECT ?,'COD_FALLBACK_AUTHORIZED','CUSTOMER','ORDER',?,?,?,? WHERE changes()>0`)
        .bind(crypto.randomUUID(), input.orderId, eventHash, JSON.stringify({ intentId: input.intentId, termsVersion: disclosure.termsVersion, codTotalPkr: disclosure.codTotalPkr, advanceTotalPkr: disclosure.advanceTotalPkr, consentAction: input.consentAction, disclosureSha256: disclosure.sha256 }), nowIso)
    ]);
    if (Number(results[0]?.meta?.changes ?? 0) > 0) return "RECORDED";
  } catch {
    return "NOT_RECORDED";
  }
  const existing = await db.prepare("SELECT 1 AS yes FROM order_intent_cod_authorizations_all WHERE intent_id=? AND order_id=?").bind(input.intentId, input.orderId).first();
  return existing ? "EXISTING" : "NOT_RECORDED";
}

export type OrderIntentReviewReason = "NO_REMINDER_DELIVERED" | "FALLBACK_NOT_DELIVERABLE" | "FALLBACK_POLICY_CHANGED" | "FALLBACK_CONVERSION_FAILED" | "LATE_PAYMENT_EVIDENCE";

/** Opens the operator review once; the order keeps its state so a late payment or COD tap can still be handled. */
export async function openOrderIntentReview(db: D1Database, intentId: string, orderId: string, reason: OrderIntentReviewReason, details: Record<string, unknown>, now: Date): Promise<boolean> {
  const nowIso = now.toISOString();
  const results = await db.batch([
    db.prepare("INSERT OR IGNORE INTO order_intent_reviews(intent_id,order_id,reason,details_json,opened_at) VALUES(?,?,?,?,?)").bind(intentId, orderId, reason, JSON.stringify(details), nowIso),
    db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'ORDER_INTENT_REVIEW_OPENED','SYSTEM','ORDER',?,?,?,? WHERE changes()>0")
      .bind(crypto.randomUUID(), orderId, crypto.randomUUID(), JSON.stringify({ intentId, reason, ...details }), nowIso),
    db.prepare("UPDATE order_confirmation_intent_stages SET status='SUPPRESSED',last_error='ORDER_INTENT_UNDER_REVIEW',updated_at=? WHERE intent_id=? AND stage_minutes=30 AND status IN ('PENDING','QUEUED')").bind(nowIso, intentId),
    ...await suppressFollowupStage(db, intentId, "ORDER_INTENT_UNDER_REVIEW", nowIso)
  ]);
  return Number(results[0]?.meta?.changes ?? 0) > 0;
}

export type CodFallbackOutcome = { outcome: "CONVERTED" | "NOT_AUTHORIZED" | "REVIEW"; remindersDelivered: number };

/**
 * Called at T+30 for an intent that is still unresolved, unpaid and without receipt. Decides between conversion,
 * operator review and ordinary expiry (NOT_AUTHORIZED, returned only when the customer was warned).
 */
export async function resolveDueIntentWithFallback(db: D1Database, input: { intentId: string; orderId: string; presentedAt: string; deadlineAt: string; conversationId: string; locale: string | null; codFallbackEnabled: boolean; lateEvidence?: boolean }, now: Date): Promise<CodFallbackOutcome | null> {
  if (!await orderIntentSchema0061(db)) return null;
  const reminders = await db.prepare(`SELECT stage_minutes,status,last_error FROM ${await allStagesSource(db)} st WHERE intent_id=? AND stage_minutes IN (10,20,25)`).bind(input.intentId).all<{ stage_minutes: number; status: string; last_error: string | null }>();
  const rows = reminders.results ?? [];
  const remindersDelivered = rows.filter((row) => row.status === "SENT").length;
  const reasons = rows.map((row) => ({ stageMinutes: row.stage_minutes, status: row.status, reason: row.last_error }));
  const authorization = await db.prepare("SELECT cod_total_pkr,cod_fee_pkr FROM order_intent_cod_authorizations_all WHERE intent_id=? AND order_id=?").bind(input.intentId, input.orderId).first<{ cod_total_pkr: number; cod_fee_pkr: number }>();
  if (remindersDelivered === 0) {
    await openOrderIntentReview(db, input.intentId, input.orderId, authorization ? "FALLBACK_NOT_DELIVERABLE" : "NO_REMINDER_DELIVERED", { remindersDelivered, reasons, fallbackAuthorized: Boolean(authorization) }, now);
    return { outcome: "REVIEW", remindersDelivered };
  }
  // A receipt arriving at the deadline of an authorized order is reviewed, never converted over or expired.
  if (authorization && input.lateEvidence) {
    await openOrderIntentReview(db, input.intentId, input.orderId, "LATE_PAYMENT_EVIDENCE", { remindersDelivered }, now);
    return { outcome: "REVIEW", remindersDelivered };
  }
  // Task123: no automatic expiry. Missing consent (or a disabled fallback) is held for the operator, never expired.
  // Held test orders are never customers: they keep the scheduled cleanup expiry.
  const testOrder = await db.prepare("SELECT test_order FROM orders WHERE id=?").bind(input.orderId).first<{ test_order: number }>();
  if (Number(testOrder?.test_order ?? 0) === 1 && (!authorization || !input.codFallbackEnabled)) return { outcome: "NOT_AUTHORIZED", remindersDelivered };
  if (!authorization || !input.codFallbackEnabled) {
    await openOrderIntentReview(db, input.intentId, input.orderId, "FALLBACK_NOT_DELIVERABLE", { remindersDelivered, reasons, fallbackAuthorized: Boolean(authorization), reason: authorization ? "FALLBACK_DISABLED" : "NO_CONSENT" }, now);
    return { outcome: "REVIEW", remindersDelivered };
  }

  const nowIso = now.toISOString();
  const conversionId = crypto.randomUUID();
  const tables = fallbackTables(Number(authorization.cod_fee_pkr));
  const converted = `EXISTS(SELECT 1 FROM ${tables.conversions} fc WHERE fc.conversion_id='${conversionId}')`;
  try {
    await db.batch([
      db.prepare(`INSERT INTO ${tables.conversions}(conversion_id,intent_id,order_id,cod_total_pkr,reminders_delivered,converted_at)
        SELECT ?,i.intent_id,i.order_id,a.cod_total_pkr,?,? FROM order_intents_priced i
        JOIN ${tables.authorizations} a ON a.intent_id=i.intent_id AND a.order_id=i.order_id
        JOIN orders o ON o.id=i.order_id JOIN payments p ON p.order_id=o.id
        JOIN province_delivery_rates province ON province.province=o.province AND province.enabled=1
        JOIN cod_configuration cfg ON cfg.id='default' AND cfg.enabled=1 AND ((cfg.fee_pkr=a.cod_fee_pkr AND cfg.revision IS i.cod_policy_revision) OR EXISTS(SELECT 1 FROM price_schedules ps WHERE ps.activated_at>=i.created_at))
          AND cfg.collection_policy_hash IS i.collection_policy_hash AND cfg.remittance_policy_hash IS i.remittance_policy_hash
        WHERE i.intent_id=? AND i.workflow_version=? AND i.state IN ('AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING')
          AND i.presented_at=? AND i.deadline_at=? AND i.deadline_at<=? AND i.cod_total_pkr=a.cod_total_pkr AND i.advance_total_pkr=a.advance_total_pkr
          AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND o.payment_status='PENDING' AND o.archived_at IS NULL
          AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND o.total_payable=a.advance_total_pkr
          AND p.expected_amount=o.total_payable AND p.review_state='PENDING' AND p.approved_amount IS NULL AND p.approved_by IS NULL AND p.approved_at IS NULL
          AND p.submitted_at IS NULL AND p.customer_transaction_reference IS NULL
          AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)
          AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id)
          AND NOT EXISTS(SELECT 1 FROM order_intent_reviews rv WHERE rv.intent_id=i.intent_id)
          AND NOT EXISTS(SELECT 1 FROM audit_log h WHERE h.entity_type IN ('ORDER','PAYMENT') AND h.entity_id IN (o.id,p.id) AND h.action IN ('PAYMENT_APPROVED','PAYMENT_CONFIRMED','RECEIPT_SUBMITTED','ORDER_INTENT_CANCELLED'))`)
        .bind(conversionId, Math.min(remindersDelivered, 3), nowIso, input.intentId, ORDER_INTENT_VERSION, input.presentedAt, input.deadlineAt, nowIso),
      db.prepare(`UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error='ORDER_INTENT_COD_FALLBACK',updated_at=? WHERE entity_id=? AND kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND status IN ('PENDING','RETRY','QUEUED') AND ${converted}`).bind(nowIso, input.orderId),
      db.prepare(`UPDATE payments SET method=NULL,updated_at=? WHERE order_id=? AND method IS NOT NULL AND method<>'COD' AND ${converted}`).bind(nowIso, input.orderId),
      // The COD guards accept confirmation only from DETAILS_COMPLETED, exactly as an explicit switch to COD.
      db.prepare(`UPDATE orders SET state='DETAILS_COMPLETED',updated_at=? WHERE id=? AND state='PAYMENT_PENDING' AND payment_status='PENDING' AND ${converted}`).bind(nowIso, input.orderId),
      db.prepare(`INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,status,created_at,updated_at)
        SELECT o.id,o.total_payable,a.cod_fee_pkr,a.cod_total_pkr,i.cod_policy_revision,i.collection_policy_hash,i.remittance_policy_hash,0,'COD_PENDING',?,?
        FROM orders o JOIN order_intents_priced i ON i.order_id=o.id JOIN ${tables.authorizations} a ON a.intent_id=i.intent_id
        WHERE o.id=? AND i.intent_id=? AND o.state='DETAILS_COMPLETED' AND ${converted}`).bind(nowIso, nowIso, input.orderId, input.intentId),
      db.prepare(`UPDATE orders SET state='COD_PENDING',payment_status='COD_PENDING',updated_at=? WHERE id=? AND state='DETAILS_COMPLETED' AND payment_status='PENDING' AND ${converted}
        AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id AND cod.status='COD_PENDING')`).bind(nowIso, input.orderId),
      db.prepare(`UPDATE payments SET review_state='COD_PENDING',updated_at=? WHERE order_id=? AND ${converted} AND EXISTS(SELECT 1 FROM orders o WHERE o.id=payments.order_id AND o.state='COD_PENDING')`).bind(nowIso, input.orderId),
      // The consent is the customer's, given on the disclosed prompt; the audit names its source.
      db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
        SELECT ?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',o.id,a.consent_event_sha256,json_object('orderId',o.id,'baseAmountPkr',cod.base_amount_pkr,'codFeePkr',cod.cod_fee_pkr,'totalPkr',cod.quoted_total_pkr,'policyRevision',cod.policy_revision,'admission','PUBLIC','testHold',0,'consentSource','COD_FALLBACK_AUTHORIZATION','termsVersion',a.terms_version,'authorizedAt',a.authorized_at,'conversionId',?),?
        FROM orders o JOIN cod_order_details cod ON cod.order_id=o.id JOIN ${tables.authorizations} a ON a.order_id=o.id
        WHERE o.id=? AND o.state='COD_PENDING' AND ${converted}`).bind(crypto.randomUUID(), conversionId, nowIso, input.orderId),
      db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
        SELECT ?,'COD_FALLBACK_CONVERTED','SYSTEM','ORDER',?,?,?,? WHERE ${converted} AND EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND o.state='COD_PENDING')`)
        .bind(crypto.randomUUID(), input.orderId, conversionId, JSON.stringify({ intentId: input.intentId, conversionId, remindersDelivered, deadlineAt: input.deadlineAt }), nowIso, input.orderId),
      // The existing order trigger suppresses T+30 on COD_PENDING; this conversion's own notice is restored.
      db.prepare(`UPDATE order_confirmation_intent_stages SET status='QUEUED',last_error=NULL,updated_at=? WHERE intent_id=? AND stage_minutes=30 AND (status='PENDING' OR (status='SUPPRESSED' AND last_error='INTENT_CONFIRMED_OR_CANCELLED')) AND ${converted}`).bind(nowIso, input.intentId),
      db.prepare(`INSERT OR IGNORE INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at)
        SELECT ?,?,'WHATSAPP_ORDER_INTENT_STAGE',?,?,'PENDING',?,?,? WHERE changes()>0`).bind(crypto.randomUUID(), `order-intent:${input.intentId}:${ORDER_INTENT_VERSION}:T30`, input.orderId, JSON.stringify({ intentId: input.intentId, stageMinutes: 30, workflowVersion: ORDER_INTENT_VERSION, locale: input.locale, outcome: "COD_FALLBACK" }), nowIso, nowIso, nowIso),
      db.prepare(`UPDATE whatsapp_conversations SET state='COD_PENDING',updated_at=? WHERE id=? AND state IN ('REVIEW','PAYMENT_METHOD','PAYMENT_PENDING','COD_CONFIRM') AND ${converted}`).bind(nowIso, input.conversationId)
    ]);
  } catch (error) {
    await openOrderIntentReview(db, input.intentId, input.orderId, "FALLBACK_CONVERSION_FAILED", { remindersDelivered, error: error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN" }, now);
    return { outcome: "REVIEW", remindersDelivered };
  }
  const done = await db.prepare("SELECT o.state FROM order_intent_cod_conversions_all fc JOIN orders o ON o.id=fc.order_id WHERE fc.conversion_id=?").bind(conversionId).first<{ state: string }>();
  if (done?.state === "COD_PENDING") return { outcome: "CONVERTED", remindersDelivered };
  // Authorized and warned, but no longer convertible (policy changed, hold, receipt race): an operator decides.
  const policy = await db.prepare(`SELECT 1 AS yes FROM order_confirmation_intents i JOIN cod_configuration cfg ON cfg.id='default' AND cfg.enabled=1 AND cfg.revision IS i.cod_policy_revision AND cfg.collection_policy_hash IS i.collection_policy_hash AND cfg.remittance_policy_hash IS i.remittance_policy_hash WHERE i.intent_id=?`).bind(input.intentId).first();
  await openOrderIntentReview(db, input.intentId, input.orderId, policy ? "FALLBACK_CONVERSION_FAILED" : "FALLBACK_POLICY_CHANGED", { remindersDelivered }, now);
  return { outcome: "REVIEW", remindersDelivered };
}
