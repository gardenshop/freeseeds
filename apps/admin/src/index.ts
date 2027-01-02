import { messagingPageHtml, messagingView } from "./messaging";
import { Hono } from "hono";
import { readIntentTimeline, readUnmatchedReceipts, INTENT_TIMELINE_MARKUP, INTENT_TIMELINE_SCRIPT, UNMATCHED_RECEIPTS_MARKUP, UNMATCHED_RECEIPTS_SCRIPT } from "./intent-timeline";
import type { Context } from "hono";
import { isScheduledCodFee, canTransition, configuredPaymentMethodNames, codReferenceHmac, createMetaActivationService, createWhatsAppProvider, createWhatsAppRelayRecipientBlocker, createWhatsAppTestOutboundGuard, customerTransactionReferenceHash, evaluateStoredFreeWhatsAppOutbound, formatWhatsAppText, getLatestOrderForWaId, isInsideWhatsAppServiceWindow, MetaActivationAction, normalizeCodEvidenceReference, normalizeCustomerTransactionReference, normalizeWhatsAppWaId, OrderState, approvedPurchaseValue, createPurchaseEvent, hasCompleteEnabledPaymentMethod, hasPaymentMessagePlaceholders, isPaymentMethodComplete, isPaymentMethodLocaleComplete, normalizePaymentMethodRow, parseProductInput, parseProvinceDeliveryRateInput, parseWhatsAppContentDraft, paymentInstructions, PaymentMethod, publishedWhatsAppContent, RELEASE_CAPI_TRANSMISSION_ENABLED, runtimeWhatsAppActionId, storedWhatsAppActionId, storePaymentQr, storeWhatsAppContentMedia, validatePaymentAmount, validateWhatsAppContentImage, WhatsAppActionId, whatsAppActionIdsForTemplate, whatsAppActionLabel, WhatsAppContent, WhatsAppTemplateKey, WHATSAPP_TEMPLATE_KEYS, orderChatWaIdSql } from "@gfs/core";
import { analyticsCsv, AnalyticsInputError, parseAnalyticsFilters, readInboundAnalytics } from "./analytics";
import { ConversationInputError, parseConversationFilters, readConversation, readConversations, readConversationSummary } from "./conversations";
import { conversationsDashboardPageHtml } from "./conversations-dashboard";
import { readLeadAnalytics } from "../../../packages/core/src/flow-analytics";
import { leadAnalyticsPageHtml, leadQuery } from "./lead-analytics";
import { CancellationInputError, cancellationDashboardPageHtml, parseCancellationFilters, readCancellationReport } from "./cancellations";
import { readAttributionReport } from "./attribution";
import { classifyOrderReconciliation, reconciliationGroup } from "./order-reconciliation";
import { allocateTrackingReference } from "./tracking-allocator";
import { advanceFulfillmentEvidenceSql, codConfirmationEvidenceSql, paymentApprovalEvidenceSql, TRACKING_ELIGIBILITY_SQL } from "../../../packages/core/src/tracking-allocation";

  type Env = { Bindings: { DB: D1Database; RECEIPTS: R2Bucket; EVENTS?: Queue; DEPLOYMENT_STATE: string; ADMIN_EMAIL: string; SUPER_ADMIN_EMAIL?: string; RECOVERY_MODE?: string; META_CAPI_ENABLED?: string; REFERENCE_REQUESTS_ENABLED?: string; PAYMENT_CHOICE_RECOVERY_ENABLED?: string; LABEL_SENDER?: string; POSTAL_TARIFF?: string; COD_REFERENCE_HMAC_KEY?: string; META_ACCESS_TOKEN?: string; META_GRAPH_VERSION?: string; META_PHONE_NUMBER_ID?: string; META_WABA_ID?: string; META_APP_ID?: string; META_FLOW_ID?: string; META_CALLBACK_URL?: string; META_PROVIDER_ENABLED?: string; WEBHOOK_VERIFY_TOKEN?: string; META_APP_SECRET?: string; FLOW_PRIVATE_KEY?: string; FLOW_PUBLIC_KEY?: string; WHATSAPP_TEST_MODE?: string; WHATSAPP_TEST_RECIPIENT?: string; WHATSAPP_TEST_WINDOW_START?: string; WHATSAPP_TEST_RELAY_ENABLED?: string } };
import { code128Svg } from "./code128";
import { renderShippingLabelSvg } from "./label-image";
import { renderCustomerLabelSvg } from "./customer-label";
import { labelPreviewResponse, readStoredLabel } from "./label-preview";
import { registerCodSyncAdminRoutes } from "./cod-sync";
import { registerPriceScheduleRoutes } from "./price-schedule";
import { historicallyConfirmedSql, notHistoricallyConfirmedSql, registerHistoricalRoutes } from "./historical";
import { registerPostalRoutes } from "./postal-admin";
import { LABEL_PDF_SCRIPT } from "./label-pdf";
import { commissionFor, moneyOrderAmounts, parsePostalTariff } from "../../../packages/core/src/postal-amounts";
import { normalizeArticleId } from "../../../packages/core/src/postal";
import { HISTORICAL_PAGE } from "./historical-page";
import { PAYMENT_VERIFY_PAGE } from "./payment-verify-page";
import { registerResponseBankRoutes } from "./response-bank";
import { responseBankPageHtml } from "./response-bank-page";

const app = new Hono<Env>();
app.use("/orders", async (c, next) => { c.header("Cache-Control", "no-store, max-age=0"); c.header("X-Content-Type-Options", "nosniff"); await next(); });
app.use("/api/orders", async (c, next) => { c.header("Cache-Control", "private, no-store, max-age=0"); c.header("X-Content-Type-Options", "nosniff"); await next(); });
type AdminContext = Context<Env>;
const CSRF_COOKIE = "__Host-gfs_admin_csrf";

function authorized(c: { req: { header(name: string): string | undefined }; env: Env["Bindings"] }): boolean {
  const configuredEmail=typeof c.env.ADMIN_EMAIL==="string"?c.env.ADMIN_EMAIL.trim():"";
  const email=c.req.header("cf-access-authenticated-user-email");
  // While a separate Super Admin is named, that account may enter too; the response bank then treats ADMIN_EMAIL as staff.
  return Boolean(configuredEmail)&&email===configuredEmail||Boolean(c.env.SUPER_ADMIN_EMAIL?.trim())&&email===c.env.SUPER_ADMIN_EMAIL!.trim();
}

function authorizedForAdmin(c: AdminContext): boolean {
  if (authorized(c)) return true;
  let accessAuthenticated = false;
  try { accessAuthenticated = Boolean((c.executionCtx as unknown as { access?: unknown }).access); } catch { /* unit/test requests may not provide an execution context */ }
  return c.req.path === "/health" && c.req.method === "GET" && accessAuthenticated;
}

function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

function newCsrfToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function issueCsrfToken(c: AdminContext): string {
  const current = cookieValue(c.req.header("cookie"), CSRF_COOKIE);
  const token = current && /^[a-f0-9]{64}$/.test(current) ? current : newCsrfToken();
  if (token !== current) c.header("Set-Cookie", `${CSRF_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict`);
  return token;
}

function equalToken(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function validCsrf(c: AdminContext): boolean {
  const origin = c.req.header("origin");
  const expectedOrigin = new URL(c.req.url).origin;
  const cookie = cookieValue(c.req.header("cookie"), CSRF_COOKIE) ?? "";
  const header = c.req.header("x-csrf-token") ?? "";
  return origin === expectedOrigin && /^[a-f0-9]{64}$/.test(cookie) && equalToken(cookie, header);
}

function isAdminReadMethod(method: string): boolean {
  return method === "GET" || method === "HEAD" || method === "OPTIONS";
}

function strictWaId(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^[1-9]\d{6,19}$/.test(value.trim())) return undefined;
  return normalizeWhatsAppWaId(value.trim());
}

function requiredReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const reason = value.trim();
  return reason.length >= 3 && reason.length <= 500 ? reason : undefined;
}

function settlementEvidenceReference(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const reference = value.trim();
  if (reference.length < 6 || reference.length > 128 || !/^[A-Za-z][A-Za-z0-9._:-]+$/.test(reference) || /https?:|@|\d{10,}/i.test(reference)) return undefined;
  return reference;
}

type TransactionReferenceConflict = { payment_id:string; order_id:string; order_number:string; method:string };

async function findTransactionReferenceConflict(db: D1Database, paymentId: string, method: string, reference: string, scope: "same-method" | "cross-method"): Promise<TransactionReferenceConflict | undefined> {
  const methodOperator=scope==="same-method"?"=":"<>";
  const normalized=reference.replace(/[ \t\r\n\f\v]/g,"").toUpperCase();
  return (await db.prepare(`SELECT p.id AS payment_id,o.id AS order_id,o.order_number,p.method FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE p.id<>? AND p.method IS NOT NULL AND p.method${methodOperator}? AND upper(replace(replace(replace(replace(replace(replace(trim(p.customer_transaction_reference),' ',''),char(9),''),char(10),''),char(11),''),char(12),''),char(13),''))=? LIMIT 1`)
    .bind(paymentId,method,normalized).first<TransactionReferenceConflict>()) ?? undefined;
}

async function auditTransactionReferenceConflict(db:D1Database,action:string,actorId:string,paymentId:string,orderId:string,method:string,reference:string,scope:"same-method"|"cross-method",conflict:TransactionReferenceConflict):Promise<void>{
  const referenceHash=await customerTransactionReferenceHash(reference);
  const now=new Date().toISOString();
  await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'ADMIN',?,'PAYMENT',?,?,?,?)")
    .bind(crypto.randomUUID(),action,actorId,paymentId,crypto.randomUUID(),JSON.stringify({orderId,method,referenceHash,scope,conflictingPaymentId:conflict.payment_id,conflictingOrderId:conflict.order_id,conflictingOrderNumber:conflict.order_number,conflictingMethod:conflict.method}),now).run();
}

type PaymentConfirmedJob = {kind:"WHATSAPP_PAYMENT_CONFIRMED";idempotencyKey:string;entityId:string;schemaVersion:1};

async function queuePaymentConfirmation(db:D1Database,events:{send:(job:PaymentConfirmedJob)=>Promise<unknown>}|undefined,payment:{paymentId:string;orderId:string;orderNumber:string;amountPkr:number}):Promise<string>{
  let locale:"en"|"ur"|undefined;
  let intentLocaleMissing=false;
  try{
    const intent=await db.prepare(`SELECT i.intent_id,pref.locale FROM order_confirmation_intents i LEFT JOIN order_confirmation_intent_preferences pref ON pref.intent_id=i.intent_id WHERE i.order_id=? ORDER BY i.created_at DESC LIMIT 1`).bind(payment.orderId).first<{intent_id:string;locale:string|null}>();
    if(intent?.locale==="en"||intent?.locale==="ur")locale=intent.locale;
    else if(intent)intentLocaleMissing=true;
  }catch{/* Existing orders may predate intent-locale snapshots. */}
  if(!locale&&!intentLocaleMissing){
    try{
      const conversation=await db.prepare(`SELECT wc.state_data FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN whatsapp_conversations wc ON wc.wa_id=c.wa_id WHERE o.id=?`).bind(payment.orderId).first<{state_data:string|null}>();
      const data=JSON.parse(conversation?.state_data??"{}") as {language?:unknown};
      if(data.language==="en"||data.language==="ur")locale=data.language;
    }catch{/* Unknown language suppresses only the notification. */}
  }
  if(!locale){
    try{await db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"PAYMENT_CONFIRMATION_SUPPRESSED","SYSTEM","PAYMENT",payment.paymentId,crypto.randomUUID(),JSON.stringify({reason:"CUSTOMER_LOCALE_UNKNOWN"}),new Date().toISOString()).run();}catch{/* Financial approval remains durable. */}
    return "SUPPRESSED_LOCALE_UNKNOWN";
  }
  const now=new Date().toISOString();
  const key=`payment-confirmed:${payment.paymentId}:v1`;
  const job:PaymentConfirmedJob={kind:"WHATSAPP_PAYMENT_CONFIRMED",idempotencyKey:key,entityId:payment.orderId,schemaVersion:1};
  try{
    await db.prepare(`INSERT OR IGNORE INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at)
      SELECT ?,?,?,?,?,'PENDING',0,?,?,? WHERE EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.state='PAID' AND o.payment_status='PAID' AND p.id=? AND p.review_state='APPROVED' AND p.approved_amount=? AND p.approved_amount=o.total_payable)`)
      .bind(crypto.randomUUID(),key,job.kind,payment.orderId,JSON.stringify({...payment,locale}),now,now,now,payment.orderId,payment.paymentId,payment.amountPkr).run();
    const stored=await db.prepare("SELECT status,available_at FROM outbox_jobs WHERE idempotency_key=?").bind(key).first<{status:string;available_at:string}>();
    if(!stored)return "NOT_ELIGIBLE";
    if(["SENT","PERMANENT_FAILURE","DEAD_LETTER","SUCCEEDED"].includes(stored.status))return stored.status;
    if(!events)return "DEFERRED";
    const claim=await db.prepare("UPDATE outbox_jobs SET status='QUEUED',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY') AND available_at<=?").bind(now,key,now).run();
    if(Number(claim.meta?.changes??0)<1)return stored.status;
    try{await events.send(job);return "QUEUED";}
    catch{await db.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_DEFERRED',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(new Date(Date.now()+60_000).toISOString(),new Date().toISOString(),key).run();return "DEFERRED";}
  }catch{return "DEFERRED";}
}

function validOrderDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function jsonRecords(value: unknown): Record<string, unknown>[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item)) : [];
  } catch {
    return [];
  }
}

export type ShippingLabelFormat = "4x6" | "A6";

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

function parseShippingLabelFormat(value: unknown): ShippingLabelFormat | undefined {
  const normalized = typeof value === "string" ? value.trim().toUpperCase() : "";
  return normalized === "A6" ? "A6" : normalized === "4X6" ? "4x6" : undefined;
}

function trackingNumber(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9 ._\/-]{0,59}$/.test(normalized) ? normalized : undefined;
}

export function renderShippingLabelHtml(order: Record<string, unknown>, format: ShippingLabelFormat, assignedTrackingNumber?: string, internalReference?: string, extra: { sender?: string; priorPrints?: number; moneyOrder?: string } = {}): string {
  const tracking = trackingNumber(assignedTrackingNumber ?? order.trackingNumber);
  const size = format === "A6" ? "105mm 148mm" : "4in 6in";
  const value = (key: string) => escapeHtml(order[key]);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shipping label ${value("orderNumber")}</title><style>@page{size:${size};margin:0}*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:9pt/1.2 Arial,sans-serif}.label{width:100%;padding:4mm;display:flex;flex-direction:column;gap:1.6mm}.brand{font-size:12pt;font-weight:800;letter-spacing:.03em}.rule{border-top:2px solid #111}.order{display:flex;justify-content:space-between;gap:8mm;align-items:flex-start}.order-number{font-size:13pt;font-weight:800}.caption{font-size:6.5pt;text-transform:uppercase;letter-spacing:.08em;font-weight:700}.address{font-size:11.5pt;font-weight:700;line-height:1.2;overflow-wrap:anywhere}.meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:1mm 3mm}.meta div{min-width:0}.value{font-weight:600;overflow-wrap:anywhere}.tracking{border:2px dashed #111;padding:1.2mm 2mm;font-size:10.5pt;font-weight:800}.barcode{width:100%;height:13mm;flex:none}.print{border:0;background:#111;color:#fff;padding:2.5mm 4mm;font-size:11pt;font-weight:700;align-self:flex-end}@media print{.print{display:none}}@media screen{body{max-width:${format === "A6" ? "105mm" : "4in"};margin:1rem auto;box-shadow:0 0 0 1px #ddd}.label{min-height:${format === "A6" ? "148mm" : "6in"}}}.print{padding:1.5mm 3mm;font-size:9pt}</style></head><body><main class="label"><button class="print" type="button" onclick="window.print()">Print label</button><a class="print" href="label-image">Save image</a><button class="print" type="button" data-order="${value("orderNumber")}" onclick="saveLabelPdf(this,this.dataset.order)">Save PDF</button><a class="print" href="customer-label" target="_blank" rel="noopener">Preview customer image</a><button class="print" type="button" onclick="storeLabelMedia(this)">Save label for customer message</button><div class="brand">Get Free Seeds</div>${extra.sender ? `<div class="value">From: ${escapeHtml(extra.sender)}</div>` : ""}${extra.priorPrints ? `<div class="tracking">REPRINT ${extra.priorPrints}: check no label is already on a parcel</div>` : ""}<div class="rule"></div><div class="order"><div><div class="caption">Order number</div><div class="order-number">${value("orderNumber")}</div></div><div><div class="caption">Province</div><div class="value">${value("province")}</div></div></div><section><div class="caption">Deliver to</div><div class="address">${value("customerName")}</div><div class="value">${value("deliveryAddress")}</div></section><div class="meta"><div><div class="caption">Landmark</div><div class="value">${value("landmark")}</div></div><div><div class="caption">City</div><div class="value">${value("city")}</div></div><div><div class="caption">Contact</div><div class="value">${value("contactNumber")}</div></div></div>${order.paymentMethod === "COD" ? `<div class="tracking">Collect Rs.${value("codQuotedTotalPkr")} (includes COD fee)</div>${extra.moneyOrder ? `<div class="tracking">${escapeHtml(extra.moneyOrder)}</div>` : ""}` : `<div class="tracking">Prepaid. Collect nothing.</div>`}${internalReference ? `<div class="value">Internal shipment ref (not postal): ${escapeHtml(internalReference)}</div>` : ""}${tracking ? `<div class="tracking">Tracking: ${escapeHtml(tracking)}</div>${code128Svg(tracking)}` : ""}<div class="rule"></div><div class="caption">Please keep this label with the parcel</div></main><script>${LABEL_PDF_SCRIPT}</script></body></html>`;
}

async function internalTrackingReference(db: D1Database, orderId: string): Promise<string | undefined> {
  if (!await db.prepare("SELECT 1 FROM cod_schema_migrations WHERE version='0054'").first()) return undefined;
  const row = await db.prepare("SELECT prefix||month||printf('%04d',sequence) AS reference FROM tracking_references WHERE order_id=?").bind(orderId).first<{ reference: string }>();
  return row?.reference ?? undefined;
}

async function assignedTrackingNumber(db: D1Database, orderId: string): Promise<string | undefined> {
  const row = await db.prepare("SELECT metadata_json FROM audit_log WHERE entity_type='ORDER' AND entity_id=? AND action='ORDER_TRACKING_ASSIGNED' ORDER BY created_at DESC LIMIT 1").bind(orderId).first<{ metadata_json?: string }>();
  if (!row?.metadata_json) return undefined;
  try {
    const metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
    return trackingNumber(metadata.trackingNumber);
  } catch {
    return undefined;
  }
}

function orderView(row: Record<string, unknown>, referenceRequestDispatchEnabled = false) {
  const items = jsonRecords(row.items_json).map((item) => ({
    id: String(item.id),
    type: String(item.itemType),
    productCode: String(item.productCode),
    description: String(item.description),
    quantity: Number(item.quantity),
    unitPricePkr: Number(item.unitPricePkr),
    lineTotalPkr: Number(item.lineTotalPkr),
    createdAt: String(item.createdAt)
  }));
  const receipts = jsonRecords(row.receipts_json).map((receipt) => ({
    id: String(receipt.id),
    paymentId: String(receipt.paymentId),
    mimeType: String(receipt.mimeType),
    sizeBytes: Number(receipt.sizeBytes),
    submittedAt: String(receipt.submittedAt),
    createdAt: String(receipt.createdAt),
    previewUrl: `/api/orders/${encodeURIComponent(String(row.id))}/receipts/${encodeURIComponent(String(receipt.id))}/preview`
  }));
  const receiptCount = Number(row.receipt_count ?? receipts.length);
  const historicalMoSettled = row.historical_mo_order_id != null;
  const financial = String(row.state) === "PAID" || String(row.payment_status) === "PAID" || String(row.review_state ?? "") === "APPROVED" || row.approved_at != null || row.approved_amount != null || historicalMoSettled;
  const state = String(row.state);
  const codTestHold = row.cod_status != null && Number(row.cod_test_hold) !== 0;
  const evidenceHold = (financial || ["COD_PENDING", "PACKING", "DISPATCHED", "DELIVERED", "COLLECTION_PENDING"].includes(state)) && Number(row.fulfillment_evidence_verified ?? 0) !== 1;
  const fulfillmentHold = String(row.order_number) === "FS-261019-000001" || codTestHold || evidenceHold;
  const reconciliation = classifyOrderReconciliation({
    state,
    paymentStatus: String(row.payment_status ?? "UNKNOWN"),
    reviewState: String(row.review_state ?? "UNKNOWN"),
    totalPayable: row.total_payable == null ? null : Number(row.total_payable),
    expectedAmount: row.expected_amount == null ? null : Number(row.expected_amount),
    approvedAmount: row.approved_amount == null ? null : Number(row.approved_amount),
    approvedAt: row.approved_at == null ? null : String(row.approved_at),
    paymentApprovalEvidenceVerified: Number(row.payment_approval_evidence_verified ?? 0) === 1,
    receiptCount,
    transactionReference: row.customer_transaction_reference == null ? null : String(row.customer_transaction_reference),
    codStatus: row.cod_status == null ? null : String(row.cod_status),
    codQuotedTotal: row.cod_quoted_total_pkr == null ? null : Number(row.cod_quoted_total_pkr),
    codConfirmationVerified: Number(row.cod_confirmation_verified ?? 0) === 1,
    historicalSettlementVerified: row.historical_mo_order_id != null && Number(row.historical_mo_amount_pkr) === Number(row.total_payable),
    testHold: codTestHold,
    archived: row.archived_at != null,
    hasWhatsAppId: Boolean(normalizeWhatsAppWaId(String(row.wa_id ?? ""))),
    intentState: row.intent_state == null ? null : String(row.intent_state),
    intentPresentedAt: row.intent_presented_at == null ? null : String(row.intent_presented_at),
    intentDeadlineAt: row.intent_deadline_at == null ? null : String(row.intent_deadline_at),
    intentSchemaAvailable: row.intent_schema_available == null ? undefined : Number(row.intent_schema_available) === 1,
    fulfillmentHold,
    hasTrackingNumber: Number(row.tracking_evidence_available ?? 0) === 1 ? row.has_tracking_number == null ? null : Number(row.has_tracking_number) === 1 : null,
    trackingEvidenceAvailable: row.tracking_evidence_available == null ? undefined : Number(row.tracking_evidence_available) === 1
  });
  const unpaidState = ["NEW", "DETAILS_COMPLETED", "PAYMENT_PENDING", "PAYMENT_REJECTED", "CANCELLED"].includes(state);
  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    internalSequence: row.internal_sequence == null ? null : Number(row.internal_sequence),
    internalSequenceDate: row.internal_sequence_date == null ? null : String(row.internal_sequence_date),
    state,
    reconciliation: { ...reconciliation, group: reconciliationGroup(reconciliation, state) },
    fulfillmentHold,
    fulfillmentHoldReason: codTestHold ? "TEST ONLY / DO NOT SHIP. Release requires authenticated Admin provenance verification; registered test orders remain blocked." : fulfillmentHold ? "Independent bank settlement and customer transaction reference are missing." : null,
    codTestHold,
    paymentStatus: String(row.payment_status),
    codOrder: row.cod_status != null,
    codStatus: row.cod_status == null ? null : String(row.cod_status),
    codFeePkr: row.cod_fee_pkr == null ? null : Number(row.cod_fee_pkr),
    codBaseAmountPkr: row.cod_base_amount_pkr == null ? null : Number(row.cod_base_amount_pkr),
    codQuotedTotalPkr: row.cod_quoted_total_pkr == null ? null : Number(row.cod_quoted_total_pkr),
    codCollectionRecorded: row.cod_collection_at != null,
    codRemittanceRecorded: row.cod_remittance_at != null,
    codMoReceivedAt: row.cod_mo_received_at == null ? null : String(row.cod_mo_received_at),
    historicalMoSettled,
    historicalMoReceivedAt: row.historical_mo_received_at == null ? null : String(row.historical_mo_received_at),
    historicalMoReceiptDate: row.historical_mo_receipt_date == null ? null : String(row.historical_mo_receipt_date),
    historicalMoAmountPkr: row.historical_mo_amount_pkr == null ? null : Number(row.historical_mo_amount_pkr),
    fulfillmentStatus: row.cod_status != null ? String(row.cod_status) : ["PAID", "PACKING", "DISPATCHED", "DELIVERED"].includes(state) ? state : "NOT_READY",
    province: row.province == null ? null : String(row.province),
    customerName: row.full_name == null ? null : String(row.full_name),
    deliveryAddress: row.delivery_address == null ? null : String(row.delivery_address),
    landmark: row.nearby_place == null ? null : String(row.nearby_place),
    city: row.city == null ? null : String(row.city),
    waId: row.wa_id == null ? null : String(row.wa_id),
    whatsappUsername: row.whatsapp_username == null ? null : String(row.whatsapp_username),
    contactNumber: row.contact_number == null ? null : String(row.contact_number),
    normalizedContactNumber: row.normalized_contact_number == null ? null : String(row.normalized_contact_number),
    whatsappNumber: row.whatsapp_number == null ? null : String(row.whatsapp_number),
    normalizedWhatsappNumber: row.normalized_whatsapp_number == null ? null : String(row.normalized_whatsapp_number),
    lastInboundAt: row.last_inbound_at == null ? null : String(row.last_inbound_at),
    paymentChoiceStatus: row.payment_choice_status == null ? "UNKNOWN" : String(row.payment_choice_status),
    paymentId: row.payment_id == null ? null : String(row.payment_id),
    paymentMethod: row.cod_status != null ? "COD" : row.method == null ? null : String(row.method),
    paymentInstructionStatus: row.payment_instruction_status == null ? "NOT_SENT" : String(row.payment_instruction_status),
    paymentMethodVerified: Number(row.payment_method_verified ?? 0) === 1,
    referenceRequestDispatchEnabled,
    paymentReviewState: row.cod_status != null ? String(row.cod_status) === "PAID" ? "COD_PAID" : "COD_PENDING" : row.review_state == null ? null : String(row.review_state),
    transactionReferenceRequestSent: Number(row.reference_request_sent ?? 0) === 1,
    expectedAmountPkr: row.cod_quoted_total_pkr == null ? row.expected_amount == null ? null : Number(row.expected_amount) : Number(row.cod_quoted_total_pkr),
    approvedAmountPkr: row.approved_amount == null ? null : Number(row.approved_amount),
    paymentReviewedBy: row.approved_by == null ? null : String(row.approved_by),
    paymentRejectionReason: row.rejection_reason == null ? null : String(row.rejection_reason),
    paymentSubmittedAt: row.submitted_at == null ? null : String(row.submitted_at),
    paymentApprovedAt: row.approved_at == null ? null : String(row.approved_at),
    paymentCreatedAt: row.payment_created_at == null ? null : String(row.payment_created_at),
    paymentUpdatedAt: row.payment_updated_at == null ? null : String(row.payment_updated_at),
    customerTransactionReference: row.customer_transaction_reference == null ? null : String(row.customer_transaction_reference),
    totalPayablePkr: row.cod_quoted_total_pkr == null ? Number(row.total_payable ?? 0) : Number(row.cod_quoted_total_pkr),
    receiptCount,
    itemSummary: items.map((item) => `${item.description} x ${item.quantity}`).join(", ") || (row.item_summary == null ? "" : String(row.item_summary)),
    items,
    receipts,
    trackingNumber: row.tracking_number == null ? null : trackingNumber(row.tracking_number) ?? null,
    assignedArticle: row.assigned_article == null ? null : String(row.assigned_article),
    source: row.order_channel === "COEX" ? "Coexistence" : "Original WhatsApp",
    articleQuarantined: row.assigned_article == null ? null : Number(row.article_quarantined) === 1,
    confirmedAt: row.order_confirmed_at == null ? null : String(row.order_confirmed_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    cancelledAt: row.cancelled_at == null ? null : String(row.cancelled_at),
    cancelledBy: row.cancelled_by == null ? null : String(row.cancelled_by),
    cancellationReason: row.cancellation_reason == null ? null : String(row.cancellation_reason),
    archivedAt: row.archived_at == null ? null : String(row.archived_at),
    archivedBy: row.archived_by == null ? null : String(row.archived_by),
    archiveReason: row.archive_reason == null ? null : String(row.archive_reason),
    canConfirmOrder: !fulfillmentHold && ["PAID", "PACKING", "DISPATCHED", "DELIVERED"].includes(state) && row.order_confirmed_at == null && row.archived_at == null,
    canPrintShippingLabel: !fulfillmentHold && row.archived_at == null && (row.cod_status == null
      ? ["PAID", "PACKING", "DISPATCHED", "DELIVERED"].includes(state)
      : ["PACKING", "DISPATCHED"].includes(String(row.cod_status)) && Number(row.has_tracking_number ?? 0) === 1),
    canCancel: !financial && receiptCount === 0 && state !== "CANCELLED" && unpaidState && row.archived_at == null,
    canArchive: !financial && receiptCount === 0 && unpaidState && row.archived_at == null
  };
}

function productView(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    category: String(row.category ?? ""),
    pricePkr: Number(row.price_pkr),
    fertilizerPricePkr: row.fertilizer_price_pkr == null ? null : Number(row.fertilizer_price_pkr),
    packQuantity: Number(row.pack_quantity ?? 1),
    active: Number(row.enabled) === 1
  };
}

function tariffPageHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tariff Management | Get Free Seeds</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem}nav{margin-bottom:1rem}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:.5rem;text-align:left}input{box-sizing:border-box;max-width:12rem;padding:.35rem}small{display:block;color:#666}.status{margin-left:.5rem}.ok{color:green}.error{color:#b00020}</style></head><body><nav><a href="/">Admin home</a> | <a href="/payment-settings">Payment Settings</a></nav><h1>Tariff Management</h1><p>D1/admin is the only dynamic quote source.</p><table><thead><tr><th>Item/Province</th><th>Type</th><th>Price/Fee PKR</th><th>Packs</th><th>Active</th><th>Save</th></tr></thead><tbody id="rows"></tbody></table><script>
const escapeHtml=(value)=>String(value??'').replace(/[&<>"']/g,(character)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
function productRow(item){return '<tr data-kind="p" data-id="'+escapeHtml(item.id)+'"><td><input name="name" value="'+escapeHtml(item.name)+'"><small>'+escapeHtml(item.code)+'</small></td><td>'+escapeHtml(item.category)+'</td><td><input name="pricePkr" type="number" min="0" value="'+escapeHtml(item.pricePkr)+'"></td><td><input name="packQuantity" type="number" min="1" value="'+escapeHtml(item.packQuantity||1)+'"></td><td><input name="active" type="checkbox" '+(item.active?'checked':'')+'></td><td><button type="button">Save</button><span class="status"></span></td></tr>'}
function rateRow(item){return '<tr data-kind="r" data-id="'+escapeHtml(item.id)+'"><td>'+escapeHtml(item.province)+'</td><td>DELIVERY</td><td><input name="deliveryFeePkr" type="number" min="1" value="'+escapeHtml(item.deliveryFeePkr)+'"></td><td>-</td><td><input name="active" type="checkbox" '+(item.active?'checked':'')+'></td><td><button type="button">Save</button><span class="status"></span></td></tr>'}
async function load(){const [productResponse,rateResponse]=await Promise.all([fetch('/api/catalog/products').then((response)=>response.json()),fetch('/api/catalog/province-delivery-rates').then((response)=>response.json())]);const rows=(productResponse.products||[]).map(productRow).concat((rateResponse.rates||[]).map(rateRow));document.querySelector('#rows').innerHTML=rows.join('');for(const row of document.querySelectorAll('#rows tr')){const button=row.querySelector('button');const status=row.querySelector('span');button.onclick=async()=>{const body={};for(const input of row.querySelectorAll('input[name]'))body[input.name]=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value;const path=row.dataset.kind==='p'?'products':'province-delivery-rates';const result=await fetch('/api/catalog/'+path+'/'+row.dataset.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});status.textContent=result.ok?' Saved':' Validation blocked';status.className='status '+(result.ok?'ok':'error')}}}
load().catch(()=>{document.querySelector('#rows').textContent='Tariff unavailable'});
</script></body></html>`;
}

function ordersPageHtml(csrfToken: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orders | Get Free Seeds</title><style>body{font:15px system-ui;max-width:1200px;margin:2rem auto;padding:0 1rem;color:#172018}nav{margin-bottom:1rem}.filters{display:flex;flex-wrap:wrap;gap:.6rem;margin:1rem 0}input,select,textarea,button{font:inherit;padding:.5rem}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #d9dfd9;padding:.55rem;text-align:left}tr:hover{background:#f4f7f4}tr[aria-selected=true]{background:#e8f1e9}.panel{border:1px solid #ccd5cc;border-radius:8px;padding:1rem;margin-top:1rem;white-space:pre-wrap}.actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1rem}.receipt{margin:.75rem 0}.error{color:#a40019}.ok{color:#176b36}.muted{color:#59635a}.state{font-weight:600}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}@media(max-width:700px){table{font-size:.9rem}th,td{padding:.4rem}.actions button{width:100%}}</style></head><body><nav><a href="/">Admin home</a> | <a href="/test-controls">Test controls</a></nav><h1>Orders</h1><form id="filters" class="filters"><label>Search <input name="q" placeholder="Order, customer, or wa_id"></label><label>State <select name="state"><option value="">All states</option><option>NEW</option><option>DETAILS_COMPLETED</option><option>PAYMENT_PENDING</option><option>RECEIPT_SUBMITTED</option><option>PAYMENT_REVIEW</option><option>PAYMENT_REJECTED</option><option>PAID</option><option>PACKING</option><option>DISPATCHED</option><option>DELIVERED</option><option>CANCELLED</option></select></label><label>Archived <select name="archived"><option value="active">Active</option><option value="all">All</option><option value="only">Archived</option></select></label><button>Search</button></form><p id="list-status" class="muted" role="status" aria-live="polite">Loading orders...</p><table><thead><tr><th>Order</th><th>Customer</th><th>State</th><th>Payment</th><th>Created</th></tr></thead><tbody id="rows"></tbody></table><section id="detail" class="panel muted" aria-live="polite">Select an order.</section><script>
 const csrf=${JSON.stringify(csrfToken)};const filters=document.querySelector('#filters');const rows=document.querySelector('#rows');const listStatus=document.querySelector('#list-status');const detail=document.querySelector('#detail');let selectedId='';
 const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function json(response){const data=await response.json();if(!response.ok)throw new Error(data.error||'Request failed');return data}
 function hydrateFilters(){const params=new URLSearchParams(location.search);for(const name of ['q','state','archived']){const value=params.get(name);if(value!==null&&filters.elements[name])filters.elements[name].value=value}}
 function query(){return new URLSearchParams(new FormData(filters))}
 function syncUrl(){const params=query();const queryString=params.toString();history.replaceState(null,'',location.pathname+(queryString?'?'+queryString:''))}
 async function load(){listStatus.className='muted';listStatus.textContent='Loading orders...';rows.innerHTML='';const data=await json(await fetch('/api/orders?'+query()));const orders=data.orders||[];if(!orders.length){listStatus.textContent='No matching orders.';rows.innerHTML='<tr><td colspan="5" class="muted">No orders match these filters.</td></tr>';return}listStatus.textContent=orders.length+' order'+(orders.length===1?'':'s')+' found.';rows.innerHTML=orders.map((o)=>'<tr data-id="'+esc(o.id)+'" tabindex="0" aria-selected="'+(o.id===selectedId)+'"><td>'+esc(o.orderNumber)+'</td><td>'+esc(o.customerName)+'</td><td class="state">'+esc(o.state)+(o.archivedAt?' (archived)':'')+'</td><td>'+esc(o.paymentReviewState||o.paymentStatus)+'</td><td>'+esc(o.createdAt)+'</td></tr>').join('');for(const row of rows.querySelectorAll('[data-id]')){row.onclick=()=>show(row.dataset.id);row.onkeydown=(event)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();show(row.dataset.id)}}}}
 async function mutate(path,body){return json(await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}))}
 async function refresh(id){await load();if(id)await show(id)}
 function actionButton(label,handler){const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=async()=>{button.disabled=true;try{await handler();}catch(error){detail.className='panel error';detail.textContent=error instanceof Error?error.message:'Request failed'}finally{button.disabled=false}};return button}
 async function show(id){selectedId=id;detail.className='panel muted';detail.textContent='Loading order details...';try{const data=await json(await fetch('/api/orders/'+encodeURIComponent(id)));const o=data.order;const items=(data.items||[]).map((item)=>esc(item.description)+' x '+esc(item.quantity)).join(', ')||'None';const receipts=(data.receipts||[]).map((receipt)=>'<li class="receipt"><a href="'+esc(receipt.previewUrl)+'" target="_blank" rel="noreferrer">View private receipt preview</a> <span class="muted">('+esc(receipt.mimeType)+', submitted '+esc(receipt.submittedAt)+')</span></li>').join('')||'<li class="muted">No receipts.</li>';detail.className='panel';detail.innerHTML='<strong>'+esc(o.orderNumber)+'</strong><br>Customer: '+esc(o.customerName)+'<br>State: <span class="state">'+esc(o.state)+'</span><br>Payment: '+esc(o.paymentReviewState||o.paymentStatus)+'<br>Province: '+esc(o.province)+'<br>Items: '+items+'<br>Receipts:<ul>'+receipts+'</ul><div class="actions"></div><p class="action-status muted" role="status"></p>';const actions=detail.querySelector('.actions');const status=detail.querySelector('.action-status');const confirmOrder=()=>confirm('Confirm action for '+o.orderNumber+'?');const run=async(path,body,message)=>{await mutate(path,body);status.className='action-status ok';status.textContent=message;await refresh(o.id)};if(o.paymentId&&o.state==='PAYMENT_REVIEW'&&o.paymentReviewState==='REVIEW'){actions.append(actionButton('Approve payment',async()=>{if(!confirmOrder())return;await run('/api/payments/'+encodeURIComponent(o.paymentId)+'/approve',{orderId:o.id,confirmation:o.orderNumber},'Payment approved.')}));actions.append(actionButton('Reject payment',async()=>{const reason=prompt('Rejection reason');if(!reason||!confirm('Reject payment for '+o.orderNumber+'?'))return;await run('/api/payments/'+encodeURIComponent(o.paymentId)+'/reject',{orderId:o.id,reason,confirmation:o.orderNumber},'Payment rejected.')}));if(o.receiptCount>0)actions.append(actionButton('Request clearer receipt',async()=>{if(!confirm('Request a clearer receipt for '+o.orderNumber+'?'))return;await run('/api/payments/'+encodeURIComponent(o.paymentId)+'/request-clearer-receipt',{orderId:o.id,confirmation:o.orderNumber},'Clearer receipt requested.')}))}const next={PAID:'PACKING',PACKING:'DISPATCHED',DISPATCHED:'DELIVERED'}[o.state];if(next)actions.append(actionButton('Mark '+next,async()=>{if(!confirm('Move '+o.orderNumber+' from '+o.state+' to '+next+'?'))return;await run('/api/orders/'+encodeURIComponent(o.id)+'/transition',{from:o.state,to:next,confirmation:o.orderNumber},'Order moved to '+next+'.')}));if(o.canCancel)actions.append(actionButton('Cancel unpaid order',async()=>{const reason=prompt('Cancellation reason');if(!reason||!confirm('Cancel '+o.orderNumber+'? Financial history will be retained.'))return;await run('/api/orders/'+encodeURIComponent(o.id)+'/cancel',{reason,confirmation:o.orderNumber},'Order cancelled; financial history retained.')}));if(o.canArchive)actions.append(actionButton('Archive unpaid order',async()=>{const reason=prompt('Archive reason');if(!reason||!confirm('Archive '+o.orderNumber+'? No records will be deleted.'))return;await run('/api/orders/'+encodeURIComponent(o.id)+'/archive',{reason,confirmation:o.orderNumber},'Order archived; no records deleted.')}))}catch(error){detail.className='panel error';detail.textContent=error instanceof Error?error.message:'Request failed'}}
 filters.onsubmit=(event)=>{event.preventDefault();syncUrl();load().catch((error)=>{listStatus.className='error';listStatus.textContent=error instanceof Error?error.message:'Orders unavailable'})};hydrateFilters();load().catch((error)=>{listStatus.className='error';listStatus.textContent=error instanceof Error?error.message:'Orders unavailable'});
 </script></body></html>`;
}

function ordersDashboardPageHtml(csrfToken: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Orders | Get Free Seeds</title>
<style>
:root{color-scheme:light;--ink:#17231c;--muted:#657269;--line:#dbe3dc;--paper:#fff;--wash:#f4f7f4;--green:#174d31;--green-2:#dcecdf;--amber:#e8a72f;--danger:#a32929;--shadow:0 12px 32px rgba(23,35,28,.08)}*{box-sizing:border-box}body{margin:0;background:#edf2ed;color:var(--ink);font:14px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}button,input,select{font:inherit}button{cursor:pointer}.shell{max-width:1500px;margin:auto;padding:24px}.top{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;margin-bottom:20px}.eyebrow{color:var(--green);font-size:11px;font-weight:800;letter-spacing:.13em;text-transform:uppercase}.top h1{font-family:Georgia,serif;font-size:34px;line-height:1;margin:5px 0 7px}.top p{margin:0;color:var(--muted)}nav a{color:var(--green);text-decoration:none;font-weight:700}.refresh{border:1px solid var(--line);background:var(--paper);border-radius:10px;padding:9px 14px;box-shadow:var(--shadow)}.tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px}.tab{border:1px solid var(--line);border-radius:13px;background:var(--paper);padding:15px;text-align:left;box-shadow:0 5px 16px rgba(23,35,28,.04)}.tab span{display:block;color:var(--muted);font-size:12px;font-weight:700}.tab strong{display:block;margin-top:4px;color:var(--green);font:700 27px Georgia,serif}.tab.active{border-color:var(--green);background:var(--green);color:#fff}.tab.active span,.tab.active strong{color:#fff}.filters{display:grid;grid-template-columns:minmax(230px,2fr) repeat(4,minmax(130px,1fr)) auto auto;gap:9px;align-items:end;background:var(--paper);border:1px solid var(--line);border-radius:13px;padding:13px;margin-bottom:14px}.filters label{color:var(--muted);font-size:11px;font-weight:800;letter-spacing:.03em;text-transform:uppercase}.filters input,.filters select{display:block;width:100%;margin-top:5px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:9px;color:var(--ink)}.filters button{height:38px;border-radius:8px;padding:0 14px}.apply{border:0;background:var(--green);color:#fff;font-weight:750}.clear{border:1px solid var(--line);background:#fff}.workspace{display:grid;grid-template-columns:minmax(370px,440px) minmax(0,1fr);grid-template-rows:minmax(0,1fr);height:calc(100vh - 285px);min-height:560px;min-width:0;background:var(--paper);border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:var(--shadow)}.master{display:flex;min-width:0;min-height:0;overflow:hidden;flex-direction:column;border-right:1px solid var(--line);background:#f8faf8}.list-head{display:flex;justify-content:space-between;gap:10px;padding:13px 15px;border-bottom:1px solid var(--line);background:#fff}.muted{color:var(--muted)}.error{color:var(--danger)}.ok{color:#176b36}.orders{overflow:auto;flex:1}.order{width:100%;border:0;border-bottom:1px solid var(--line);background:transparent;padding:14px 15px;text-align:left}.order:hover{background:#f0f5f0}.order.active{background:var(--green-2);box-shadow:inset 4px 0 var(--green)}.order-top,.order-bottom{display:flex;justify-content:space-between;gap:12px;align-items:center}.order-number{font-weight:850}.customer{margin:5px 0;color:#344139}.order-bottom{color:var(--muted);font-size:12px}.badge{display:inline-flex;align-items:center;border-radius:999px;background:#e7ede8;padding:3px 8px;font-size:10px;font-weight:850;letter-spacing:.04em}.badge.review{background:#fff0cf;color:#7a5200}.badge.paid{background:#dcecdf;color:#174d31}.pager{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;border-top:1px solid var(--line);background:#fff}.pager button{border:1px solid var(--line);background:#fff;border-radius:7px;padding:6px 10px}.pager button:disabled{opacity:.4;cursor:not-allowed}.detail{overflow:auto;min-width:0;min-height:0;padding:23px 26px}.empty{height:100%;display:grid;place-items:center;color:var(--muted);text-align:center}.detail-header{display:flex;justify-content:space-between;gap:14px;align-items:flex-start;padding-bottom:17px;border-bottom:1px solid var(--line)}.detail-header h2{font:700 29px Georgia,serif;margin:0 0 5px}.amount{text-align:right}.amount strong{display:block;color:var(--green);font:700 25px Georgia,serif}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;margin:16px 0}.card{border:1px solid var(--line);border-radius:11px;padding:15px;background:#fff}.card h3{margin:0 0 11px;color:var(--green);font-size:12px;letter-spacing:.08em;text-transform:uppercase}.facts{display:grid;grid-template-columns:minmax(110px,.7fr) 1.3fr;gap:7px 12px;margin:0}.facts dt{color:var(--muted)}.facts dd{margin:0;overflow-wrap:anywhere}.wide{grid-column:1/-1}.items,.receipts,.timeline{list-style:none;padding:0;margin:0}.items li,.receipts li,.timeline li{padding:8px 0;border-top:1px solid var(--wash)}.items li:first-child,.receipts li:first-child,.timeline li:first-child{border-top:0}.item-line{display:flex;justify-content:space-between;gap:12px}.receipts a{color:var(--green);font-weight:750}.actions{display:flex;flex-wrap:wrap;gap:8px;position:sticky;bottom:-23px;margin:18px -26px -23px;padding:13px 26px;background:rgba(255,255,255,.96);border-top:1px solid var(--line);backdrop-filter:blur(8px)}.actions button{border:1px solid var(--green);border-radius:8px;padding:8px 12px;background:#fff;color:var(--green);font-weight:750}.actions .primary{background:var(--green);color:#fff}.actions .danger{border-color:#d8adad;color:var(--danger)}.action-status{flex-basis:100%;margin:0}.top .actions{position:static;margin:0;padding:0;border:0;background:transparent;backdrop-filter:none}.skeleton{padding:22px;color:var(--muted)}@media(max-width:1050px){.filters{grid-template-columns:repeat(3,minmax(0,1fr))}.filters label:first-child{grid-column:span 2}}@media(max-width:760px){.shell{padding:14px}.top{align-items:center}.top h1{font-size:28px}.tabs{grid-template-columns:1fr 1fr}.filters{grid-template-columns:1fr 1fr}.filters label:first-child{grid-column:1/-1}.workspace{grid-template-columns:1fr;grid-template-rows:minmax(280px,42vh) minmax(430px,1fr);height:auto;min-height:850px}.master{border-right:0;border-bottom:1px solid var(--line)}.detail{padding:18px}.grid{grid-template-columns:1fr}.wide{grid-column:auto}.actions{bottom:-18px;margin:18px -18px -18px;padding:12px 18px}.amount strong{font-size:20px}}@media(max-width:430px){.filters{grid-template-columns:1fr}.filters label:first-child{grid-column:auto}.tabs{gap:7px}.tab{padding:11px}.tab strong{font-size:23px}.detail-header{display:block}.amount{text-align:left;margin-top:10px}}
</style></head><body><main class="shell"><header class="top"><div><div class="eyebrow">Operations console</div><h1>Orders</h1><p>Payment review and fulfillment from one protected workspace.</p><nav><a href="/">Admin home</a> &nbsp;·&nbsp; <a href="/test-controls">Test controls</a></nav></div><div class="actions"><button id="download-export" class="refresh" type="button">Download Excel (CSV)</button><button id="refresh" class="refresh" type="button">Refresh</button></div></header>
<section class="tabs" aria-label="Order queues"><button class="tab" data-tab="all" type="button"><span>All Orders</span><strong data-count="all">—</strong></button><button class="tab" data-tab="verify" type="button"><span>Verify Payments</span><strong data-count="verify">—</strong></button><button class="tab" data-tab="confirmed" type="button"><span>Confirmed Payments</span><strong data-count="confirmed">—</strong></button><button class="tab" data-tab="fulfillment" type="button"><span>Fulfillment</span><strong data-count="fulfillment">—</strong></button></section>
<form id="filters" class="filters"><label>Search<input name="q" type="search" autocomplete="off" placeholder="Order, customer, 03xx, +92, wa_id"></label><label>Order date<input name="date" type="date"></label><label>Payment<select name="paymentStatus"><option value="">Any payment</option><option value="PENDING">Pending</option><option value="REVIEW">In review</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></label><label>Fulfillment<select name="fulfillment"><option value="">Any stage</option><option value="NOT_STARTED">Ready to pack</option><option value="PACKING">Packing</option><option value="DISPATCHED">Dispatched</option><option value="DELIVERED">Delivered</option><option value="CANCELLED">Cancelled</option></select></label><label>Source<select name="source"><option value="">All numbers</option><option value="PRIMARY">Original WhatsApp</option><option value="COEX">Coexistence</option></select></label><label>Archive<select name="archived"><option value="active">Active only</option><option value="all">Active + archived</option><option value="only">Archived only</option></select></label><label>Rows<select name="pageSize"><option>25</option><option>50</option><option>100</option></select></label><button class="apply" type="submit">Apply</button><button id="clear" class="clear" type="button">Clear</button></form>
<section class="workspace"><aside class="master"><div class="list-head"><strong id="queue-title">All Orders</strong><span id="list-status" class="muted" role="status" aria-live="polite">Loading…</span></div><div id="orders" class="orders"><div class="skeleton">Loading orders…</div></div><div class="pager"><button id="previous" type="button">Previous</button><span id="page-status" class="muted">Page 1</span><button id="next" type="button">Next</button></div></aside><article id="detail" class="detail"><div class="empty"><p>Select an order to inspect its full record.</p></div></article></section></main>
<script>
const csrf=${JSON.stringify(csrfToken)};
const filters=document.querySelector('#filters'),ordersRoot=document.querySelector('#orders'),detail=document.querySelector('#detail'),listStatus=document.querySelector('#list-status'),pageStatus=document.querySelector('#page-status');
const tabNames={all:'All Orders',verify:'Verify Payments',confirmed:'Confirmed Payments',fulfillment:'Fulfillment'};let tab='all',page=1,totalPages=0,selectedId='',loading=0;
const esc=(value)=>String(value??'').replace(/[&<>"']/g,(character)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const text=(value)=>value===null||value===undefined||value===''?'—':esc(value);
const money=(value)=>value===null||value===undefined?'—':'PKR '+Number(value).toLocaleString('en-PK');
const when=(value)=>value?new Date(value).toLocaleString('en-PK',{dateStyle:'medium',timeStyle:'short'}):'—';
async function json(response){const data=await response.json();if(!response.ok)throw new Error(data.error||'Request failed');return data}
function hydrate(){const params=new URLSearchParams(location.search);tab=tabNames[params.get('tab')]?params.get('tab'):'all';page=Math.max(1,Number(params.get('page'))||1);for(const name of ['q','date','paymentStatus','fulfillment','archived','pageSize','source']){const value=params.get(name);if(value!==null&&filters.elements[name])filters.elements[name].value=value}}
function params(){const result=new URLSearchParams(new FormData(filters));result.set('tab',tab);result.set('page',String(page));return result}
function syncUrl(){history.replaceState(null,'',location.pathname+'?'+params().toString())}
function setTabs(counts){for(const button of document.querySelectorAll('[data-tab]'))button.classList.toggle('active',button.dataset.tab===tab);for(const [key,value] of Object.entries(counts||{})){const node=document.querySelector('[data-count="'+key+'"]');if(node)node.textContent=Number(value).toLocaleString('en-PK')}document.querySelector('#queue-title').textContent=tabNames[tab]}
function badge(order){const value=order.paymentReviewState||order.paymentStatus||order.state;const tone=value==='REVIEW'?' review':value==='APPROVED'||value==='PAID'?' paid':'';return '<span class="badge'+tone+'">'+esc(value)+'</span>'}
function orderCard(order){return '<button class="order '+(order.id===selectedId?'active':'')+'" data-order-id="'+esc(order.id)+'" type="button"><span class="order-top"><span class="order-number">'+esc(order.orderNumber)+'</span>'+badge(order)+'</span><span class="customer">'+text(order.customerName)+'</span><span class="order-bottom"><span>'+esc(order.itemSummary||'No item summary')+'</span><strong>'+money(order.totalPayablePkr)+'</strong></span><span class="order-bottom"><span>'+esc(order.state)+(order.assignedArticle?' · '+esc(order.assignedArticle):'')+(order.archivedAt?' · Archived':'')+'</span><span>Admin daily #'+text(order.internalSequence)+'</span><time>'+esc(when(order.createdAt))+'</time></span></button>'}
function renderList(data){const list=data.orders||[];totalPages=data.pagination.totalPages;listStatus.textContent=Number(data.total).toLocaleString('en-PK')+' total';pageStatus.textContent='Page '+data.pagination.page+' of '+Math.max(1,totalPages);document.querySelector('#previous').disabled=data.pagination.page<=1;document.querySelector('#next').disabled=data.pagination.page>=totalPages;setTabs(data.counts);if(!list.length){ordersRoot.innerHTML='<div class="skeleton">No orders match this queue and filter set.</div>';selectedId='';detail.innerHTML='<div class="empty"><p>No matching order to inspect.</p></div>';return null}if(!list.some((order)=>order.id===selectedId))selectedId=list[0].id;ordersRoot.innerHTML=list.map(orderCard).join('');for(const button of ordersRoot.querySelectorAll('[data-order-id]'))button.onclick=()=>show(button.dataset.orderId);return selectedId}
async function load(){const current=++loading;listStatus.className='muted';listStatus.textContent='Loading…';ordersRoot.innerHTML='<div class="skeleton">Loading orders…</div>';const data=await json(await fetch('/api/orders?'+params().toString(),{cache:'no-store'}));if(current!==loading)return;const id=renderList(data);syncUrl();if(id)await show(id)}
function facts(entries){return '<dl class="facts">'+entries.map((entry)=>'<dt>'+esc(entry[0])+'</dt><dd>'+entry[1]+'</dd>').join('')+'</dl>'}
function actionButton(label,handler,className=''){const button=document.createElement('button');button.type='button';button.className=className;button.textContent=label;button.onclick=async()=>{button.disabled=true;try{await handler()}catch(error){showActionError(error)}finally{button.disabled=false}};return button}
function showActionError(error){const node=detail.querySelector('.action-status');if(node){node.className='action-status error';node.textContent=error instanceof Error?error.message:'Request failed'}}
async function mutate(path,body){return json(await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}))}
async function run(path,body){await mutate(path,body);await load()}
function confirmAction(order,label){return confirm(label+' for '+order.orderNumber+'? This action is audited.')}
function addActions(order){const root=detail.querySelector('.actions');if(!root||order.archivedAt)return;if(order.codOrder){root.insertAdjacentHTML('beforeend','<p class="muted">COD only. Advance-payment approval, receipts, QR delivery, and reminders are unavailable. PAID is conditional on separate collection and exact remittance reconciliation.</p>');if(order.codStatus==='COD_PENDING'&&!order.codCollectionRecorded)root.append(actionButton('Record courier collection',async()=>{const amount=Number(prompt('Exact amount collected in PKR'));const reference=prompt('Opaque collection evidence reference');if(Number.isSafeInteger(amount)&&reference&&confirmAction(order,'Record exact COD collection'))await run('/api/orders/'+encodeURIComponent(order.id)+'/cod-collection',{confirmation:order.orderNumber,amountPkr:amount,evidenceReference:reference})},'primary'));if(order.codStatus==='COD_PENDING'&&!order.codRemittanceRecorded)root.append(actionButton('Reconcile exact remittance',async()=>{const amount=Number(prompt('Exact remitted amount in PKR'));const reference=prompt('Opaque remittance evidence reference');if(Number.isSafeInteger(amount)&&reference&&confirmAction(order,'Reconcile exact COD remittance'))await run('/api/orders/'+encodeURIComponent(order.id)+'/cod-remittance',{confirmation:order.orderNumber,amountPkr:amount,evidenceReference:reference})},'primary'));root.insertAdjacentHTML('beforeend','<p class="action-status muted" role="status"></p>');return}if(order.paymentId&&order.state==='PAYMENT_REVIEW'&&order.paymentReviewState==='REVIEW'&&order.receiptCount>0){root.append(actionButton('Approve payment',async()=>{if(confirmAction(order,'Approve the reviewed payment'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/approve',{orderId:order.id,confirmation:order.orderNumber})},'primary'));root.append(actionButton('Reject payment',async()=>{const reason=prompt('Rejection reason');if(reason&&confirmAction(order,'Reject payment'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/reject',{orderId:order.id,reason,confirmation:order.orderNumber})},'danger'));root.append(actionButton('Request clearer receipt',async()=>{if(confirmAction(order,'Request a clearer receipt'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/request-clearer-receipt',{orderId:order.id,confirmation:order.orderNumber})}))}const next={PAID:['PACKING','Mark packing'],PACKING:['DISPATCHED','Mark dispatched'],DISPATCHED:['DELIVERED','Mark delivered']}[order.state];if(next)root.append(actionButton(next[1],async()=>{if(confirmAction(order,next[1]))await run('/api/orders/'+encodeURIComponent(order.id)+'/transition',{from:order.state,to:next[0],confirmation:order.orderNumber})},'primary'));if(order.canCancel)root.append(actionButton('Cancel order',async()=>{const reason=prompt('Cancellation reason');if(reason&&confirmAction(order,'Cancel order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/cancel',{reason,confirmation:order.orderNumber})},'danger'));if(order.canArchive)root.append(actionButton('Archive order',async()=>{const reason=prompt('Archive reason');if(reason&&confirmAction(order,'Archive order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/archive',{reason,confirmation:order.orderNumber})}));root.insertAdjacentHTML('beforeend','<p class="action-status muted" role="status"></p>')}
function renderDetail(data){const order=data.order,items=data.items||order.items||[],receipts=data.receipts||order.receipts||[],audit=data.audit||[];const itemHtml=items.length?items.map((item)=>'<li><div class="item-line"><span><strong>'+text(item.description)+'</strong> × '+text(item.quantity)+'</span><span>'+money(item.lineTotalPkr)+'</span></div><small class="muted">'+text(item.productCode)+' · '+money(item.unitPricePkr)+' each</small></li>').join(''):'<li class="muted">No items recorded.</li>';const receiptHtml=receipts.length?receipts.map((receipt,index)=>'<li><a href="'+esc(receipt.previewUrl)+'" target="_blank" rel="noreferrer">Open private receipt '+(index+1)+'</a><br><small class="muted">'+text(receipt.mimeType)+' · '+Number(receipt.sizeBytes||0).toLocaleString('en-PK')+' bytes · '+esc(when(receipt.submittedAt))+'</small></li>').join(''):'<li class="muted">No receipts submitted.</li>';const auditHtml=audit.length?audit.map((entry)=>'<li><strong>'+text(entry.action)+'</strong><br><small class="muted">'+esc(when(entry.created_at))+' · '+text(entry.actor_id||entry.actor_type)+'</small></li>').join(''):'<li class="muted">No audit entries.</li>';detail.innerHTML='<header class="detail-header"><div><h2>'+esc(order.orderNumber)+'</h2><span class="badge">'+esc(order.state)+'</span> '+badge(order)+(order.archivedAt?' <span class="badge">Archived</span>':'')+'</div><div class="amount"><span class="muted">Order total</span><strong>'+money(order.totalPayablePkr)+'</strong><small>'+esc(when(order.createdAt))+'</small></div></header><div class="grid"><section class="card"><h3>Customer & delivery</h3>'+facts([['Name',text(order.customerName)],['Phone',text(order.contactNumber)],['Normalized phone',text(order.normalizedContactNumber)],['WhatsApp',text(order.whatsappNumber)],['WhatsApp username (stored, if captured)',text(order.whatsappUsername)],['Meta wa_id',text(order.waId)],['Address',text(order.deliveryAddress)],['Landmark',text(order.landmark)],['City',text(order.city)],['Source',text(order.source)],['Province',text(order.province)],['Article number',text(order.assignedArticle?order.assignedArticle+(order.articleQuarantined?' (legacy, quarantined)':' (assigned, not a postal booking)'):null)]])+'</section><section class="card"><h3>Payment record</h3>'+facts([['Method',text(order.paymentMethod)],['Status',text(order.paymentReviewState||order.paymentStatus)],['Expected',money(order.expectedAmountPkr)],['Approved',money(order.approvedAmountPkr)],['Reviewer',text(order.paymentReviewedBy)],['Submitted',esc(when(order.paymentSubmittedAt))],['Approved at',esc(when(order.paymentApprovedAt))],['Reference',text(order.customerTransactionReference)],['Rejection reason',text(order.paymentRejectionReason)]])+'</section><section class="card"><h3>Fulfillment & retention</h3>'+facts([['Stage',text(order.fulfillmentStatus)],['Last updated',esc(when(order.updatedAt))],['Cancelled at',esc(when(order.cancelledAt))],['Cancelled by',text(order.cancelledBy)],['Cancellation reason',text(order.cancellationReason)],['Archived at',esc(when(order.archivedAt))],['Archived by',text(order.archivedBy)],['Archive reason',text(order.archiveReason)]])+'</section><section class="card"><h3>Receipts</h3><ul class="receipts">'+receiptHtml+'</ul></section><section class="card wide"><h3>Items</h3><ul class="items">'+itemHtml+'</ul></section><section class="card wide"><details><summary><strong>Audit trail</strong> <span class="muted">('+audit.length+')</span></summary><ul class="timeline">'+auditHtml+'</ul></details></section></div><div class="actions"></div>';addActions(order)}
async function show(id){selectedId=id;for(const node of ordersRoot.querySelectorAll('[data-order-id]'))node.classList.toggle('active',node.dataset.orderId===id);detail.innerHTML='<div class="skeleton">Loading full order record…</div>';try{const data=await json(await fetch('/api/orders/'+encodeURIComponent(id),{cache:'no-store'}));if(selectedId===id)renderDetail(data)}catch(error){detail.innerHTML='<div class="empty error"><p>'+esc(error instanceof Error?error.message:'Order unavailable')+'</p></div>'}}
filters.onsubmit=(event)=>{event.preventDefault();page=1;load().catch(fail)};document.querySelector('#clear').onclick=()=>{filters.reset();tab='all';page=1;selectedId='';load().catch(fail)};document.querySelector('#refresh').onclick=()=>load().catch(fail);document.querySelector('#previous').onclick=()=>{if(page>1){page-=1;selectedId='';load().catch(fail)}};document.querySelector('#next').onclick=()=>{if(page<totalPages){page+=1;selectedId='';load().catch(fail)}};for(const button of document.querySelectorAll('[data-tab]'))button.onclick=()=>{tab=button.dataset.tab;page=1;selectedId='';load().catch(fail)};
function fail(error){listStatus.className='error';listStatus.textContent=error instanceof Error?error.message:'Orders unavailable';ordersRoot.innerHTML='<div class="skeleton error">Orders could not be loaded.</div>'}
hydrate();setTabs({});load().catch(fail);
</script></body></html>`;
}

function legacyProfessionalOrdersPageHtml(csrfToken: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orders | Get Free Seeds</title><style>:root{color-scheme:light;--ink:#17231c;--muted:#657269;--line:#dbe3dc;--paper:#fff;--wash:#f4f7f4;--green:#174d31;--danger:#a32929;--shadow:0 12px 32px rgba(23,35,28,.08)}*{box-sizing:border-box}body{margin:0;background:#edf2ed;color:var(--ink);font:14px/1.45 Inter,ui-sans-serif,system-ui,sans-serif}button,input,select{font:inherit}button{cursor:pointer}.shell{max-width:1500px;margin:auto;padding:24px}.top{display:flex;justify-content:space-between;gap:18px;margin-bottom:20px}.eyebrow{color:var(--green);font-size:11px;font-weight:800;letter-spacing:.13em;text-transform:uppercase}.top h1{font-family:Georgia,serif;font-size:34px;line-height:1;margin:5px 0 7px}.top p{margin:0;color:var(--muted)}nav a{color:var(--green);text-decoration:none;font-weight:700}.refresh,.tab,.filters,.card,.detail{border:1px solid var(--line);background:var(--paper);border-radius:13px;box-shadow:var(--shadow)}.refresh{padding:9px 14px}.tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px}.tab{padding:15px;text-align:left}.tab span{display:block;color:var(--muted);font-size:12px;font-weight:700}.tab strong{display:block;margin-top:4px;color:var(--green);font:700 27px Georgia,serif}.tab.active{border-color:var(--green);background:var(--green);color:#fff}.tab.active span,.tab.active strong{color:#fff}.filters{display:grid;grid-template-columns:minmax(230px,2fr) repeat(4,minmax(130px,1fr)) auto auto;gap:9px;align-items:end;padding:13px;margin-bottom:14px}.filters label{color:var(--muted);font-size:11px;font-weight:800;letter-spacing:.03em;text-transform:uppercase}.filters input,.filters select{display:block;width:100%;margin-top:5px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:9px;color:var(--ink)}.apply,.primary{border:0;border-radius:8px;background:var(--green);color:#fff;padding:9px 13px}.clear{border:1px solid var(--line);border-radius:8px;background:#fff;padding:9px 13px}.workspace{display:grid;grid-template-columns:minmax(280px,420px) 1fr;gap:14px}.master{min-width:0}.list-head{display:flex;justify-content:space-between;align-items:center;padding:11px 4px}.orders{display:grid;grid-template-rows:minmax(280px,42vh);overflow:auto;gap:8px}.order{display:block;width:100%;border:1px solid var(--line);border-radius:10px;background:var(--paper);padding:12px;text-align:left}.order.active{outline:3px solid #9cc7a8}.order-top,.order-bottom{display:flex;justify-content:space-between;gap:8px}.order-number{font-weight:800;color:var(--green)}.customer{display:block;margin:5px 0;font-weight:700}.muted{color:var(--muted)}.badge{display:inline-block;border-radius:999px;padding:2px 7px;background:var(--wash);font-size:11px;font-weight:800}.badge.review{background:#fff0c7}.badge.paid{background:#dcecdf}.pager{display:flex;justify-content:space-between;align-items:center;padding:12px 0}.detail{padding:18px;min-width:0}.detail-header{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line);padding-bottom:12px}.detail-header h2{margin:0 0 6px;font-family:Georgia,serif}.amount{text-align:right}.amount strong{display:block;font:700 24px Georgia,serif;color:var(--green)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:14px}.card{padding:14px;box-shadow:none}.card h3{margin:0 0 10px}.facts{display:grid;grid-template-columns:minmax(110px,.7fr) 1.3fr;gap:7px;margin:0}.facts dt{color:var(--muted);font-weight:700}.facts dd{margin:0;overflow-wrap:anywhere}.items{padding-left:20px}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.actions button{border:1px solid var(--line);border-radius:8px;background:#fff;padding:9px 11px}.actions .primary{border-color:var(--green);background:var(--green)}.actions .danger{border-color:#e6b4b4;color:var(--danger)}.action-status{min-height:1.4em}.error{color:var(--danger)}.ok{color:#176b36}.empty{display:grid;place-items:center;min-height:300px;color:var(--muted)}@media(max-width:900px){.filters{grid-template-columns:repeat(2,minmax(0,1fr))}.workspace{grid-template-columns:1fr}.orders{grid-template-rows:minmax(220px,35vh)}}@media(max-width:600px){.shell{padding:14px}.tabs{grid-template-columns:repeat(2,1fr)}.filters{grid-template-columns:1fr}.top{display:block}.refresh{margin-top:12px}.detail-header{display:block}.amount{text-align:left;margin-top:8px}.actions button{width:100%}}</style></head><body><main class="shell"><header class="top"><div><div class="eyebrow">Operations console</div><h1>Orders</h1><p>Payment review, operational confirmation, and fulfillment from one protected workspace.</p><nav><a href="/">Admin home</a> &nbsp;·&nbsp; <a href="/test-controls">Test controls</a></nav></div><button id="refresh" class="refresh" type="button">Refresh</button></header><section class="tabs" aria-label="Order queues"><button class="tab" data-tab="all" type="button"><span>All Orders</span><strong data-count="all">—</strong></button><button class="tab" data-tab="verify" type="button"><span>Verify Payments</span><strong data-count="verify">—</strong></button><button class="tab" data-tab="confirmed" type="button"><span>Confirmed Payments</span><strong data-count="confirmed">—</strong></button><button class="tab" data-tab="fulfillment" type="button"><span>Fulfillment</span><strong data-count="fulfillment">—</strong></button></section><form id="filters" class="filters"><label>Search<input name="q" type="search" autocomplete="off" placeholder="Order, customer, 03xx, +92, wa_id"></label><label>Order date<input name="date" type="date"></label><label>Payment<select name="paymentStatus"><option value="">Any payment</option><option value="PENDING">Pending</option><option value="REVIEW">In review</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></label><label>Fulfillment<select name="fulfillment"><option value="">Any stage</option><option value="NOT_STARTED">Ready to pack</option><option value="PACKING">Packing</option><option value="DISPATCHED">Dispatched</option><option value="DELIVERED">Delivered</option><option value="CANCELLED">Cancelled</option></select></label><label>Source<select name="source"><option value="">All numbers</option><option value="PRIMARY">Original WhatsApp</option><option value="COEX">Coexistence</option></select></label><label>Archive<select name="archived"><option value="active">Active only</option><option value="all">Active + archived</option><option value="only">Archived only</option></select></label><label>Rows<select name="pageSize"><option>25</option><option>50</option><option>100</option></select></label><button class="apply" type="submit">Apply</button><button id="clear" class="clear" type="button">Clear</button></form><section class="workspace"><aside class="master"><div class="list-head"><strong id="queue-title">All Orders</strong><span id="list-status" class="muted" role="status" aria-live="polite">Loading...</span></div><div id="orders" class="orders"><div class="empty">Loading orders...</div></div><div class="pager"><button id="previous" type="button">Previous</button><span id="page-status" class="muted">Page 1</span><button id="next" type="button">Next</button></div></aside><article id="detail" class="detail"><div class="empty">Select an order to inspect its full record.</div></article></section></main><script>
const csrf=${JSON.stringify(csrfToken)};const filters=document.querySelector('#filters'),ordersRoot=document.querySelector('#orders'),detail=document.querySelector('#detail'),listStatus=document.querySelector('#list-status'),pageStatus=document.querySelector('#page-status');const tabNames={all:'All Orders',verify:'Verify Payments',confirmed:'Confirmed Payments',fulfillment:'Fulfillment'};let tab='all',page=1,totalPages=0,selectedId='';const esc=(value)=>String(value??'').replace(/[&<>"']/g,(character)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));const text=(value)=>value===null||value===undefined||value===''?'—':esc(value);const money=(value)=>value===null||value===undefined?'—':'PKR '+Number(value).toLocaleString('en-PK');const when=(value)=>value?new Date(value).toLocaleString('en-PK',{dateStyle:'medium',timeStyle:'short'}):'—';async function json(response){const data=await response.json();if(!response.ok)throw new Error(data.error||'Request failed');return data}function hydrate(){const params=new URLSearchParams(location.search);tab=tabNames[params.get('tab')]?params.get('tab'):'all';page=Math.max(1,Number(params.get('page'))||1);for(const name of ['q','date','paymentStatus','fulfillment','archived','pageSize','source']){const value=params.get(name);if(value!==null&&filters.elements[name])filters.elements[name].value=value}}function params(){const result=new URLSearchParams(new FormData(filters));result.set('tab',tab);result.set('page',String(page));return result}function syncUrl(){history.replaceState(null,'',location.pathname+'?'+params().toString())}function badge(order){const value=order.paymentReviewState||order.paymentStatus||order.state;return '<span class="badge '+(value==='REVIEW'?'review':value==='APPROVED'||value==='PAID'?'paid':'')+'">'+esc(value)+'</span>'}function orderCard(order){return '<button class="order '+(order.id===selectedId?'active':'')+'" data-order-id="'+esc(order.id)+'" type="button"><span class="order-top"><span class="order-number">'+esc(order.orderNumber)+'</span>'+badge(order)+'</span><span class="customer">'+text(order.customerName)+'</span><span class="order-bottom"><span>'+esc(order.itemSummary||'No item summary')+'</span><strong>'+money(order.totalPayablePkr)+'</strong></span><span class="order-bottom"><span>'+esc(order.state)+(order.assignedArticle?' · '+esc(order.assignedArticle):'')+(order.archivedAt?' · Archived':'')+'</span><time>'+esc(when(order.createdAt))+'</time></span></button>'}function setTabs(counts){for(const button of document.querySelectorAll('[data-tab]'))button.classList.toggle('active',button.dataset.tab===tab);for(const key of Object.keys(tabNames)){const node=document.querySelector('[data-count="'+key+'"]');if(node)node.textContent=Number(counts?.[key]||0).toLocaleString('en-PK')}document.querySelector('#queue-title').textContent=tabNames[tab]}function renderList(data){const list=data.orders||[];totalPages=data.pagination.totalPages;listStatus.textContent=Number(data.total).toLocaleString('en-PK')+' total';pageStatus.textContent='Page '+data.pagination.page+' of '+Math.max(1,totalPages);document.querySelector('#previous').disabled=data.pagination.page<=1;document.querySelector('#next').disabled=data.pagination.page>=totalPages;setTabs(data.counts);if(!list.length){ordersRoot.innerHTML='<div class="empty">No orders match this queue and filter set.</div>';selectedId='';detail.innerHTML='<div class="empty">No matching order to inspect.</div>';return null}if(!list.some((order)=>order.id===selectedId))selectedId=list[0].id;ordersRoot.innerHTML=list.map(orderCard).join('');for(const button of ordersRoot.querySelectorAll('[data-order-id]'))button.onclick=()=>show(button.dataset.orderId);return selectedId}async function mutate(path,body){return json(await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}))}function confirmAction(order,label){return confirm(label+' for '+order.orderNumber+'? This action is audited.')}function actionButton(label,handler,className){const button=document.createElement('button');button.type='button';button.textContent=label;if(className)button.className=className;button.onclick=async()=>{button.disabled=true;try{await handler()}catch(error){const status=detail.querySelector('.action-status');if(status){status.className='action-status error';status.textContent=error instanceof Error?error.message:'Request failed'}}finally{button.disabled=false}};return button}async function run(path,body){await mutate(path,body);await load()}function addActions(order){const root=detail.querySelector('.actions');if(!root||order.archivedAt)return;if(order.paymentId&&order.state==='PAYMENT_REVIEW'&&order.paymentReviewState==='REVIEW'&&order.receiptCount>0){root.append(actionButton('Approve payment',async()=>{if(confirmAction(order,'Approve the reviewed payment'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/approve',{orderId:order.id,confirmation:order.orderNumber})},'primary'));root.append(actionButton('Reject payment',async()=>{const reason=prompt('Rejection reason');if(reason&&confirmAction(order,'Reject the payment'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/reject',{orderId:order.id,reason,confirmation:order.orderNumber})},'danger'));root.append(actionButton('Request Clearer Receipt',async()=>{if(confirmAction(order,'Request a clearer receipt'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/request-clearer-receipt',{orderId:order.id,confirmation:order.orderNumber})}))}if(order.canConfirmOrder){root.append(actionButton('Confirm Order',async()=>{if(confirmAction(order,'Confirm Order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/confirm',{confirmation:order.orderNumber})},'primary'))}const next={PAID:['PACKING','Mark Packing'],PACKING:['DISPATCHED','Mark Dispatched'],DISPATCHED:['DELIVERED','Mark Delivered']}[order.state];if(next)root.append(actionButton(next[1],async()=>{if(confirmAction(order,next[1]))await run('/api/orders/'+encodeURIComponent(order.id)+'/transition',{from:order.state,to:next[0],confirmation:order.orderNumber})},'primary'));if(order.canPrintShippingLabel){root.append(actionButton('Print 4x6 Shipping Label',()=>{window.open('/api/orders/'+encodeURIComponent(order.id)+'/shipping-label?format=4x6','_blank','noopener,noreferrer')}));root.append(actionButton('Print A6 Shipping Label',()=>{window.open('/api/orders/'+encodeURIComponent(order.id)+'/shipping-label?format=A6','_blank','noopener,noreferrer')}))}if(['PAID','PACKING','DISPATCHED','DELIVERED'].includes(order.state)&&!order.trackingNumber){root.append(actionButton('Assign Tracking',async()=>{const value=prompt('Tracking number');if(value&&confirmAction(order,'Assign tracking number'))await run('/api/orders/'+encodeURIComponent(order.id)+'/tracking',{trackingNumber:value,confirmation:order.orderNumber})}))}if(order.trackingNumber){const tracking=document.createElement('span');tracking.className='badge';tracking.textContent='Tracking: '+order.trackingNumber;root.append(tracking)}if(order.canCancel)root.append(actionButton('Cancel order',async()=>{const reason=prompt('Cancellation reason');if(reason&&confirmAction(order,'Cancel order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/cancel',{reason,confirmation:order.orderNumber})},'danger'));if(order.canArchive)root.append(actionButton('Archive order',async()=>{const reason=prompt('Archive reason');if(reason&&confirmAction(order,'Archive order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/archive',{reason,confirmation:order.orderNumber})}));root.insertAdjacentHTML('beforeend','<p class="action-status muted" role="status"></p>')}function facts(entries){return '<dl class="facts">'+entries.map((entry)=>'<dt>'+esc(entry[0])+'</dt><dd>'+entry[1]+'</dd>').join('')+'</dl>'}function renderDetail(data){const order=data.order,items=data.items||[],receipts=data.receipts||[],audit=data.audit||[];const itemHtml=items.length?items.map((item)=>'<li>'+text(item.description)+' × '+text(item.quantity)+' <span class="muted">('+money(item.lineTotalPkr)+')</span></li>').join(''):'<li class="muted">No items recorded.</li>';const receiptHtml=receipts.length?receipts.map((receipt,index)=>'<li><a href="'+esc(receipt.previewUrl)+'" target="_blank" rel="noreferrer">Preview private receipt '+(index+1)+'</a> <small class="muted">'+text(receipt.mimeType)+' · '+esc(when(receipt.submittedAt))+'</small></li>').join(''):'<li class="muted">No receipts submitted.</li>';const auditHtml=audit.length?audit.map((entry)=>'<li><strong>'+text(entry.action)+'</strong> <small class="muted">'+esc(when(entry.created_at))+' · '+text(entry.actor_id||entry.actor_type)+'</small></li>').join(''):'<li class="muted">No audit entries.</li>';detail.innerHTML='<header class="detail-header"><div><h2>'+esc(order.orderNumber)+'</h2><span class="badge">'+esc(order.state)+'</span> '+badge(order)+(order.confirmedAt?' <span class="badge">Order confirmed</span>':'')+'</div><div class="amount"><span class="muted">Order total</span><strong>'+money(order.totalPayablePkr)+'</strong><small>'+esc(when(order.createdAt))+'</small></div></header><div class="grid"><section class="card"><h3>Customer & delivery</h3>'+facts([['Name',text(order.customerName)],['Contact',text(order.contactNumber)],['WhatsApp',text(order.whatsappNumber)],['WhatsApp username (stored, if captured)',text(order.whatsappUsername)],['Address',text(order.deliveryAddress)],['Landmark',text(order.landmark)],['City',text(order.city)],['Province',text(order.province)],['Tracking',text(order.trackingNumber)])+'</section><section class="card"><h3>Items</h3><ul class="items">'+itemHtml+'</ul><h3>Receipts</h3><ul>'+receiptHtml+'</ul></section><section class="card"><h3>Audit history</h3><ul>'+auditHtml+'</ul></section></div><div class="actions"></div>';addActions(order)}async function show(id){selectedId=id;detail.innerHTML='<div class="empty">Loading full order record...</div>';try{const data=await json(await fetch('/api/orders/'+encodeURIComponent(id),{cache:'no-store'}));if(selectedId===id)renderDetail(data)}catch(error){detail.innerHTML='<div class="empty error">'+esc(error instanceof Error?error.message:'Order unavailable')+'</div>'}}async function load(){listStatus.textContent='Loading...';const data=await json(await fetch('/api/orders?'+params().toString(),{cache:'no-store'}));const id=renderList(data);syncUrl();if(id)await show(id)}function fail(error){listStatus.className='error';listStatus.textContent=error instanceof Error?error.message:'Orders unavailable'}filters.onsubmit=(event)=>{event.preventDefault();page=1;load().catch(fail)};document.querySelector('#clear').onclick=()=>{filters.reset();tab='all';page=1;selectedId='';load().catch(fail)};document.querySelector('#refresh').onclick=()=>load().catch(fail);document.querySelector('#previous').onclick=()=>{if(page>1){page-=1;selectedId='';load().catch(fail)}};document.querySelector('#next').onclick=()=>{if(page<totalPages){page+=1;selectedId='';load().catch(fail)}};for(const button of document.querySelectorAll('[data-tab]'))button.onclick=()=>{tab=button.dataset.tab;page=1;selectedId='';load().catch(fail)};hydrate();setTabs({});load().catch(fail);
</script></body></html>`;
}

// GFS-SIMPLE-PAYMENT-001: the order's payment panel is one Transaction ID field and one Confirm Payment button.
const SIMPLE_PAYMENT_UI_ENHANCER = `<script>
(()=>{
  const detail=document.querySelector('#detail');
  if(!detail||typeof MutationObserver==='undefined')return;
  const el=(tag,props,children)=>{const node=document.createElement(tag);Object.assign(node,props||{});for(const child of children||[])node.append(child);return node};
  const bind=()=>{
    const panel=detail.querySelector('.payment-reference-panel');
    if(!panel||panel.dataset.simplePayment)return;
    panel.dataset.simplePayment='true';
    const orderId=panel.dataset.orderId||'';
    const paymentId=panel.dataset.paymentId||'';
    const orderNumber=panel.dataset.orderNumber||'';
    const amount=Number(panel.dataset.expectedAmount||0);
    const saved=String(panel.dataset.reference||'');
    const method=(/Method:\\s*([A-Z_]+)/.exec(panel.querySelector('p.muted')?.textContent||'')||[])[1]||'';
    const requestButton=panel.querySelector('[data-request-reference]');
    const status=panel.querySelector('[data-reference-status]')||el('p',{className:'muted'});
    const receipt=[...detail.querySelectorAll('a')].find((link)=>/receipt/i.test(link.textContent||''));
    const stateLabel=detail.querySelector('.detail-header .badge')?.textContent||'';
    const row=(label,value)=>el('div',{style:'display:flex;justify-content:space-between;gap:12px;padding:4px 0'},[el('span',{className:'muted',textContent:label}),value instanceof Node?value:el('strong',{textContent:value})]);
    const input=el('input',{type:'text',maxLength:80,autocomplete:'off',inputMode:'text',value:saved,readOnly:Boolean(saved),style:'width:100%;box-sizing:border-box;padding:10px;font-size:1rem'});
    input.setAttribute('data-tid','');
    input.setAttribute('aria-label','Transaction ID (TID)');
    const button=el('button',{type:'button',className:'primary',textContent:'Confirm Payment \\u2013 Rs.'+amount.toLocaleString('en-PK'),style:'width:100%;min-height:44px;margin-top:10px;font-size:1rem'});
    button.setAttribute('data-confirm-payment','');
    const receiptLink=receipt?el('a',{href:receipt.href,target:'_blank',rel:'noreferrer',textContent:'Open receipt'}):el('span',{className:'muted',textContent:'No receipt'});
    panel.textContent='';
    panel.append(
      el('h3',{textContent:'Confirm payment'}),
      row('Order reference',orderNumber),
      row('Total Payable',el('strong',{textContent:'Rs.'+amount.toLocaleString('en-PK'),style:'font-size:1.5rem'})),
      row('Payment method',method||'-'),
      row('Payment status',stateLabel||'-'),
      row('Customer receipt',receiptLink),
      el('p',{className:'muted',textContent:'Check this credit (amount and method) in your Garden Shop account history, then enter its Transaction ID. Clicking Confirm Payment records that you verified it.'}),
      el('label',{textContent:'Transaction ID (TID)'},[input]),
      button
    );
    if(requestButton){requestButton.type='button';requestButton.textContent='Request Reference';requestButton.className='secondary';requestButton.style.cssText='margin-top:8px';panel.append(requestButton)}
    status.className='muted';status.textContent='';
    panel.append(status);
    button.onclick=async()=>{
      const tid=String(input.value||'').trim().replace(/\\s+/g,'');
      if(!orderId||!paymentId||!/^[A-Za-z0-9][A-Za-z0-9._:\\/-]{3,79}$/.test(tid)||tid.toUpperCase()===orderNumber.replace(/\\s+/g,'').toUpperCase()){status.className='action-status error';status.textContent='Enter the genuine Transaction ID from the receipt or account history. An order number is not a Transaction ID.';return}
      button.disabled=true;status.className='action-status muted';status.textContent='Confirming payment\\u2026';
      try{
        const result=await mutate('/api/payments/'+encodeURIComponent(paymentId)+'/confirm',{orderId,reference:tid});
        status.className='action-status ok';status.textContent=result.alreadyApproved?'Payment was already confirmed.':'Payment confirmed.';
        await show(orderId);
      }catch(error){
        status.className='action-status error';status.textContent=error instanceof Error?error.message:'Payment was not confirmed; it remains under review.';
        button.disabled=false;
      }
    };
  };
  new MutationObserver(bind).observe(detail,{childList:true,subtree:true});
  bind();
})();
</script>`;

function professionalOrdersPageHtml(csrfToken: string): string {
  const csrf = JSON.stringify(csrfToken);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Orders | Get Free Seeds</title>
<style>
:root{color-scheme:light;--ink:#17231c;--muted:#657269;--line:#dbe3dc;--paper:#fff;--green:#174d31;--danger:#a32929;--shadow:0 12px 32px rgba(23,35,28,.08)}*{box-sizing:border-box}body{margin:0;background:#edf2ed;color:var(--ink);font:14px/1.45 Inter,ui-sans-serif,system-ui,sans-serif}button,input,select{font:inherit}button{cursor:pointer}.shell{max-width:1500px;margin:auto;padding:24px}.top{display:flex;justify-content:space-between;gap:18px;margin-bottom:20px}.eyebrow{color:var(--green);font-size:11px;font-weight:800;letter-spacing:.13em;text-transform:uppercase}.top h1{font-family:Georgia,serif;font-size:34px;line-height:1;margin:5px 0 7px}.top p{margin:0;color:var(--muted)}nav a{color:var(--green);text-decoration:none;font-weight:700}.refresh,.tab,.filters,.card,.detail{border:1px solid var(--line);background:var(--paper);border-radius:13px;box-shadow:var(--shadow)}.refresh{padding:9px 14px}.tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px}.tab{padding:15px;text-align:left}.tab span{display:block;color:var(--muted);font-size:12px;font-weight:700}.tab strong{display:block;margin-top:4px;color:var(--green);font:700 27px Georgia,serif}.tab.active{border-color:var(--green);background:var(--green);color:#fff}.tab.active span,.tab.active strong{color:#fff}.filters{display:grid;grid-template-columns:minmax(230px,2fr) repeat(4,minmax(130px,1fr)) auto auto;gap:9px;align-items:end;padding:13px;margin-bottom:14px}.filters label{color:var(--muted);font-size:11px;font-weight:800;letter-spacing:.03em;text-transform:uppercase}.filters input,.filters select{display:block;width:100%;margin-top:5px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:9px;color:var(--ink)}.apply,.primary{border:0;border-radius:8px;background:var(--green);color:#fff;padding:9px 14px}.clear{border:1px solid var(--line);border-radius:8px;background:#fff;padding:9px 14px}.workspace{display:grid;grid-template-columns:minmax(360px,1fr) minmax(420px,1.35fr);gap:14px;min-height:520px}.master{min-width:0}.list-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.muted{color:var(--muted)}.error{color:var(--danger)}.orders{display:grid;grid-template-rows:minmax(280px,42vh);gap:8px;overflow:auto}.order{border:1px solid var(--line);border-radius:10px;background:#fff;text-align:left;padding:12px}.order.active{border-color:var(--green);box-shadow:0 0 0 2px #dcecdf}.order-top,.order-bottom{display:flex;justify-content:space-between;gap:10px}.order-number,.customer{font-weight:800}.customer{display:block;margin:6px 0}.order-bottom{color:var(--muted);font-size:12px}.badge{display:inline-block;border-radius:999px;background:#eef2ee;padding:3px 8px;font-size:11px;font-weight:800}.badge.review{background:#fff0d4}.badge.paid{background:#dcecdf;color:var(--green)}.pager{display:flex;justify-content:space-between;align-items:center;padding:10px 0}.pager button{border:1px solid var(--line);border-radius:8px;background:#fff;padding:7px 12px}.detail{padding:18px;min-width:0}.empty{display:grid;place-items:center;min-height:300px;color:var(--muted)}.detail-header{display:flex;justify-content:space-between;gap:14px;border-bottom:1px solid var(--line);padding-bottom:12px}.detail-header h2{margin:0 0 5px;font-family:Georgia,serif}.amount{text-align:right}.amount strong{display:block;color:var(--green);font:700 24px Georgia,serif}.amount small{color:var(--muted)}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}.card{padding:14px;box-shadow:none}.card h3{margin:0 0 10px;font-size:14px}.facts{display:grid;grid-template-columns:130px 1fr;gap:5px 10px;margin:0}.facts dt{color:var(--muted)}.facts dd{margin:0;overflow-wrap:anywhere}.items,.receipts{margin:0;padding-left:20px}.item-line{display:flex;justify-content:space-between;gap:10px}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.actions button{border:1px solid var(--line);border-radius:8px;background:#fff;padding:8px 11px}.actions .primary{border-color:var(--green);background:var(--green)}.actions .danger{border-color:var(--danger);color:var(--danger)}.action-status{min-height:1.4em;width:100%;margin:0}.tracking{display:flex;gap:8px;margin-top:10px}.tracking input{min-width:0;flex:1;border:1px solid var(--line);border-radius:8px;padding:8px}.skeleton{padding:24px;border:1px dashed var(--line);border-radius:10px;color:var(--muted)}@media(max-width:900px){.filters{grid-template-columns:repeat(2,minmax(0,1fr))}.workspace{grid-template-columns:1fr}.grid{grid-template-columns:1fr}}@media(max-width:560px){.shell{padding:14px}.tabs{grid-template-columns:repeat(2,1fr)}.filters{grid-template-columns:1fr}.top{align-items:flex-start}.top h1{font-size:28px}}
</style></head><body><main class="shell"><header class="top"><div><div class="eyebrow">Operations console</div><h1>Orders</h1><p>Payment review and fulfillment from one protected workspace.</p><nav><a href="/">Admin home</a> &nbsp;·&nbsp; <a href="/test-controls">Test controls</a></nav></div><div class="actions"><button id="download-export" class="refresh" type="button">Download Excel (CSV)</button><button id="refresh" class="refresh" type="button">Refresh</button></div></header>
<section class="tabs" aria-label="Order queues"><button class="tab" data-tab="all" type="button"><span>All Orders</span><strong data-count="all">-</strong></button><button class="tab" data-tab="verify" type="button"><span>Verify Payments</span><strong data-count="verify">-</strong></button><button class="tab" data-tab="confirmed" type="button"><span>Confirmed Payments</span><strong data-count="confirmed">-</strong></button><button class="tab" data-tab="fulfillment" type="button"><span>Fulfillment</span><strong data-count="fulfillment">-</strong></button></section>
<form id="filters" class="filters"><label>Search<input name="q" type="search" autocomplete="off" placeholder="Order, customer, 03xx, +92, wa_id"></label><label>Order date<input name="date" type="date"></label><label>Payment<select name="paymentStatus"><option value="">Any payment</option><option value="PENDING">Pending</option><option value="REVIEW">In review</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></label><label>Fulfillment<select name="fulfillment"><option value="">Any stage</option><option value="NOT_STARTED">Ready to pack</option><option value="PACKING">Packing</option><option value="DISPATCHED">Dispatched</option><option value="DELIVERED">Delivered</option><option value="CANCELLED">Cancelled</option></select></label><label>Source<select name="source"><option value="">All numbers</option><option value="PRIMARY">Original WhatsApp</option><option value="COEX">Coexistence</option></select></label><label>Archive<select name="archived"><option value="active">Active only</option><option value="all">Active + archived</option><option value="only">Archived only</option></select></label><label>Rows<select name="pageSize"><option>25</option><option>50</option><option>100</option></select></label><button class="apply" type="submit">Apply</button><button id="clear" class="clear" type="button">Clear</button></form>
<section class="workspace"><aside class="master"><div class="list-head"><strong id="queue-title">All Orders</strong><span id="list-status" class="muted" role="status" aria-live="polite">Loading orders...</span></div><div id="orders" class="orders"><div class="skeleton">Loading orders...</div></div><div class="pager"><button id="previous" type="button">Previous</button><span id="page-status" class="muted">Page 1</span><button id="next" type="button">Next</button></div></aside><article id="detail" class="detail"><div class="empty"><p>Select an order to inspect its full record.</p></div></article></section></main>
<script>
const csrf=${csrf};
const filters=document.querySelector('#filters'),ordersRoot=document.querySelector('#orders'),detail=document.querySelector('#detail'),listStatus=document.querySelector('#list-status'),pageStatus=document.querySelector('#page-status');
const tabNames={all:'All Orders',verify:'Verify Payments',confirmed:'Confirmed Payments',fulfillment:'Fulfillment'};let tab='all',page=1,totalPages=0,selectedId='',listController=null,detailController=null,listGeneration=0,detailGeneration=0,syncCursor=null,refreshInFlight=false;
document.querySelector('#refresh').insertAdjacentHTML('afterend','<button id="full-reload" class="refresh" type="button">Full reload</button>');
const esc=(value)=>String(value??'').replace(/[&<>"']/g,(character)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const text=(value)=>value===null||value===undefined||value===''?'-':esc(value);const money=(value)=>value===null||value===undefined?'-':'PKR '+Number(value).toLocaleString('en-PK');const formatPkt=(value)=>{if(value===null||value===undefined||value==='')return '-';const date=new Date(value);if(Number.isNaN(date.getTime()))return 'Invalid timestamp';const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Karachi',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}).formatToParts(date);const result={};for(const part of parts)result[part.type]=part.value;return result.day+'-'+result.month+'-'+result.year+' '+result.hour+':'+result.minute+':'+result.second+' '+String(result.dayPeriod||'').toUpperCase()+' PKT'};const when=(value)=>formatPkt(value);
class RequestError extends Error{constructor(message,status=0,retryable=false){super(message);this.name='RequestError';this.status=status;this.retryable=retryable}}
function isAbort(error){return error instanceof RequestError&&error.message==='Request cancelled.'}
function retryableStatus(status){return status===408||status===429||status>=500}
async function readJson(response){const contentType=response.headers.get('content-type')||'';const body=await response.text();const accessLike=response.status===401||response.status===403||response.redirected||/cloudflare access|access login|sign in/i.test(body.slice(0,400));if(accessLike)throw new RequestError('Access session expired or denied. Re-authenticate the Admin session.',response.status,false);let data;try{data=body.trim()?JSON.parse(body):null}catch{throw new RequestError('Server returned a non-JSON response (HTTP '+response.status+').',response.status,false)}if(!response.ok){const message=data&&typeof data==='object'&&(typeof data.message==='string'?data.message:typeof data.error==='string'?data.error:null)||'Request failed (HTTP '+response.status+').';throw new RequestError(message,response.status,retryableStatus(response.status))}if(!data||typeof data!=='object'||Array.isArray(data)){throw new RequestError(contentType.includes('json')?'Server returned an empty response.':'Server returned a non-JSON response (HTTP '+response.status+').',response.status,false)}return data}
function retryDelay(signal){return new Promise((resolve,reject)=>{let settled=false;const timer=setTimeout(()=>{settled=true;if(signal)signal.removeEventListener('abort',cancel);resolve()},250);const cancel=()=>{if(settled)return;settled=true;clearTimeout(timer);if(signal)signal.removeEventListener('abort',cancel);reject(new RequestError('Request cancelled.'))};if(signal){if(signal.aborted)return cancel();signal.addEventListener('abort',cancel,{once:true})}})}
async function requestJson(path,options={},externalSignal,retry=true){let lastError;for(let attempt=0;attempt<2;attempt+=1){const controller=new AbortController();let timedOut=false;const timeout=setTimeout(()=>{timedOut=true;controller.abort()},12000);const cancel=()=>controller.abort();if(externalSignal){if(externalSignal.aborted)throw new RequestError('Request cancelled.');externalSignal.addEventListener('abort',cancel,{once:true})}try{const response=await fetch(path,{...options,signal:controller.signal});return await readJson(response)}catch(error){if(timedOut)lastError=new RequestError('Request timed out after 12 seconds.',0,true);else if(externalSignal&&externalSignal.aborted)lastError=new RequestError('Request cancelled.');else if(error instanceof RequestError)lastError=error;else lastError=new RequestError('Browser fetch failed; check connectivity or the Admin session.',0,true)}finally{clearTimeout(timeout);if(externalSignal)externalSignal.removeEventListener('abort',cancel)}if(!retry||attempt===1||!lastError.retryable)throw lastError;await retryDelay(externalSignal)}throw lastError||new RequestError('Request failed.')}
function hydrate(){const params=new URLSearchParams(location.search);tab=tabNames[params.get('tab')]?params.get('tab'):'all';page=Math.max(1,Number(params.get('page'))||1);for(const name of ['q','date','paymentStatus','fulfillment','archived','pageSize','source']){const value=params.get(name);if(value!==null&&filters.elements[name])filters.elements[name].value=value}}
function params(){const result=new URLSearchParams(new FormData(filters));result.set('tab',tab);result.set('page',String(page));return result}
function syncUrl(){history.replaceState(null,'',location.pathname+'?'+params().toString())}
function setTabs(counts){for(const button of document.querySelectorAll('[data-tab]'))button.classList.toggle('active',button.dataset.tab===tab);for(const key of Object.keys(tabNames)){const node=document.querySelector('[data-count="'+key+'"]');if(node)node.textContent=Number(counts&&counts[key]||0).toLocaleString('en-PK')}document.querySelector('#queue-title').textContent=tabNames[tab]}
function badge(order){const value=order.paymentReviewState||order.paymentStatus||order.state;return '<span class="badge '+(value==='REVIEW'?'review':value==='APPROVED'||value==='PAID'?'paid':'')+'">'+esc(value)+'</span>'}
function orderCard(order){return '<button class="order '+(order.id===selectedId?'active':'')+'" data-order-id="'+esc(order.id)+'" type="button"><span class="order-top"><span class="order-number">'+esc(order.orderNumber)+'</span>'+badge(order)+'</span><span class="customer">'+text(order.customerName)+'</span><span class="order-bottom"><span>'+esc(order.itemSummary||'No item summary')+'</span><strong>'+money(order.totalPayablePkr)+'</strong></span><span class="order-bottom"><span>'+esc(order.state)+(order.assignedArticle?' · '+esc(order.assignedArticle):'')+(order.archivedAt?' · Archived':'')+'</span><time>'+esc(when(order.createdAt))+'</time></span></button>'}
function renderList(data){const list=data.orders||[];totalPages=data.pagination.totalPages;listStatus.textContent=Number(data.total).toLocaleString('en-PK')+' total';pageStatus.textContent='Page '+data.pagination.page+' of '+Math.max(1,totalPages);document.querySelector('#previous').disabled=data.pagination.page<=1;document.querySelector('#next').disabled=data.pagination.page>=totalPages;setTabs(data.counts);if(!list.length){ordersRoot.innerHTML='<div class="skeleton">No orders match this queue and filter set.</div>';selectedId='';detail.innerHTML='<div class="empty"><p>No matching order to inspect.</p></div>';return null}if(!list.some((order)=>order.id===selectedId))selectedId=list[0].id;ordersRoot.innerHTML=list.map(orderCard).join('');for(const button of ordersRoot.querySelectorAll('[data-order-id]'))button.onclick=()=>show(button.dataset.orderId);return selectedId}
async function load(){const generation=++listGeneration;if(listController)listController.abort();listController=new AbortController();const controller=listController;listStatus.className='muted';listStatus.textContent='Loading orders...';ordersRoot.innerHTML='<div class="skeleton">Loading orders...</div>';try{const data=await requestJson('/api/orders?'+params().toString(),{cache:'no-store'},controller.signal,true);if(generation!==listGeneration)return;syncCursor=data.syncCursor||syncCursor;const id=renderList(data);syncUrl();if(id)await show(id)}catch(error){if(generation!==listGeneration||isAbort(error))return;fail(error)}}
async function refreshOrders(){if(refreshInFlight)return;if(!syncCursor)return load();refreshInFlight=true;const generation=++listGeneration;if(listController)listController.abort();listController=new AbortController();const controller=listController;const query=params();query.set('sinceUpdatedAt',syncCursor.updatedAt);query.set('sinceId',syncCursor.id);try{const data=await requestJson('/api/orders/changes?'+query.toString(),{cache:'no-store'},controller.signal,true);if(generation!==listGeneration)return;syncCursor=data.syncCursor||syncCursor;if((data.changed&&data.changed.length)|| (data.removedIds&&data.removedIds.length)||data.hasMore||data.requiresFullReload){await load()}else{listStatus.textContent=listStatus.textContent.replace(/ · No changes$/,'')+' · No changes'}}catch(error){if(generation!==listGeneration||isAbort(error))return;fail(error)}finally{refreshInFlight=false}}
async function downloadExport(){const button=document.querySelector('#download-export');button.disabled=true;try{const response=await fetch('/api/orders/export?'+params().toString(),{cache:'no-store'});if(!response.ok){let message='Export failed (HTTP '+response.status+').';try{const data=await response.json();message=data.message||data.error||message}catch{}throw new Error(message)}const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='orders-export.csv';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(error){listStatus.className='error';listStatus.textContent=error instanceof Error?error.message:'Export failed'}finally{button.disabled=false}}
function facts(entries){return '<dl class="facts">'+entries.map((entry)=>'<dt>'+esc(entry[0])+'</dt><dd>'+entry[1]+'</dd>').join('')+'</dl>'}
  function actionButton(label,handler,className){const button=document.createElement('button');button.type='button';button.className=className||'';button.textContent=label==='Request clearer receipt'?'Request Clearer Receipt':label;const held=document.querySelector('.detail-header h2')?.textContent.trim()==='FS-261019-000001';if(held){button.disabled=true;button.title='Fulfillment held pending independent settlement verification and transaction reference.';const actions=detail.querySelector('.actions');if(actions&&!detail.querySelector('.fulfillment-hold'))actions.insertAdjacentHTML('beforebegin','<p class="error fulfillment-hold" role="alert">Fulfillment is on hold pending independent bank settlement verification and the customer transaction reference.</p>');return button}if(label==='Approve payment'){button.disabled=true;button.title='Use Confirm Payment with the TID and independent receiving-account verification.';return button}button.onclick=async()=>{button.disabled=true;try{await handler()}catch(error){showActionError(error)}finally{button.disabled=false}};return button}
function showActionError(error){const node=detail.querySelector('.action-status');if(node){node.className='action-status error';node.textContent=error instanceof Error?error.message:'Request failed'}}
const createOperationalActions=addActions;addActions=(order)=>{createOperationalActions(order);const root=detail.querySelector('.actions');if(!root||order.archivedAt)return;if(order.canPrintShippingLabel)root.append(actionButton('Print A6 Shipping Label',()=>{window.open('/api/orders/'+encodeURIComponent(order.id)+'/shipping-label?format=A6','_blank','noopener')}));if(['PAID','PACKING','DISPATCHED','DELIVERED'].includes(order.state)&&!order.trackingNumber)root.append(actionButton('Assign Tracking',async()=>{const value=prompt('Tracking number');const assigned=value&&order.assignedArticle&&value.replace(/[\\s-]/g,'').toUpperCase()===order.assignedArticle;const bookingEvidence=assigned?prompt('Pakistan Post booking receipt number or reference'):undefined;if(value&&(!assigned||bookingEvidence)&&confirmAction(order,'Assign tracking number'))await run('/api/orders/'+encodeURIComponent(order.id)+'/tracking',{trackingNumber:value,confirmation:order.orderNumber,bookingEvidence})}))};
async function mutate(path,body){return requestJson(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)},undefined,false)}
async function run(path,body){await mutate(path,body);await load()}
function confirmAction(order,label){return confirm(label+' for '+order.orderNumber+'? This action is audited.')}
function addActions(order){const root=detail.querySelector('.actions');if(!root||order.archivedAt)return;if(order.paymentId&&order.state==='PAYMENT_REVIEW'&&order.paymentReviewState==='REVIEW'&&order.receiptCount>0){root.append(actionButton('Approve payment',async()=>{if(confirmAction(order,'Approve the reviewed payment'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/approve',{orderId:order.id,confirmation:order.orderNumber})},'primary'));root.append(actionButton('Reject payment',async()=>{const reason=prompt('Rejection reason');if(reason&&confirmAction(order,'Reject the payment'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/reject',{orderId:order.id,reason,confirmation:order.orderNumber})},'danger'));root.append(actionButton('Request clearer receipt',async()=>{if(confirmAction(order,'Request a clearer receipt'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/request-clearer-receipt',{orderId:order.id,confirmation:order.orderNumber})}))}const next={PAID:['PACKING','Mark Packing'],PACKING:['DISPATCHED','Mark Dispatched'],DISPATCHED:['DELIVERED','Mark Delivered']}[order.state];if(next)root.append(actionButton(next[1],async()=>{if(confirmAction(order,next[1]))await run('/api/orders/'+encodeURIComponent(order.id)+'/transition',{from:order.state,to:next[0],confirmation:order.orderNumber})},'primary'));if(order.canConfirmOrder)root.append(actionButton('Confirm Order',async()=>{if(confirmAction(order,'Confirm Order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/confirm',{confirmation:order.orderNumber})},'primary'));if(order.canCancel)root.append(actionButton('Cancel order',async()=>{const reason=prompt('Cancellation reason');if(reason&&confirmAction(order,'Cancel order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/cancel',{reason,confirmation:order.orderNumber})},'danger'));if(order.canArchive)root.append(actionButton('Archive order',async()=>{const reason=prompt('Archive reason');if(reason&&confirmAction(order,'Archive order'))await run('/api/orders/'+encodeURIComponent(order.id)+'/archive',{reason,confirmation:order.orderNumber})}));if(order.canPrintShippingLabel)root.append(actionButton('Print shipping label',()=>{window.open('/api/orders/'+encodeURIComponent(order.id)+'/shipping-label?format=4x6','_blank','noopener') }));root.insertAdjacentHTML('beforeend','<p class="action-status muted" role="status"></p>')}
function renderDetail(data){const order=data.order,items=data.items||order.items||[],receipts=data.receipts||order.receipts||[],audit=data.audit||[];const itemHtml=items.length?items.map((item)=>'<li><div class="item-line"><span><strong>'+text(item.description)+'</strong> x '+text(item.quantity)+'</span><span>'+money(item.lineTotalPkr)+'</span></div><small class="muted">'+text(item.productCode)+' - '+money(item.unitPricePkr)+' each</small></li>').join(''):'<li class="muted">No items recorded.</li>';const receiptHtml=receipts.length?receipts.map((receipt,index)=>'<li><a href="'+esc(receipt.previewUrl)+'" target="_blank" rel="noreferrer">Preview private receipt '+(index+1)+'</a><br><small class="muted">'+text(receipt.mimeType)+' - '+Number(receipt.sizeBytes||0).toLocaleString('en-PK')+' bytes - '+esc(when(receipt.submittedAt))+'</small></li>').join(''):'<li class="muted">No receipts submitted.</li>';const auditHtml=audit.length?audit.map((entry)=>'<li><strong>'+text(entry.action)+'</strong><br><small class="muted">'+esc(when(entry.created_at))+' - '+text(entry.actor_id||entry.actor_type)+'</small></li>').join(''):'<li class="muted">No audit entries.</li>';detail.innerHTML='<header class="detail-header"><div><h2>'+esc(order.orderNumber)+'</h2><span class="badge">'+esc(order.state)+'</span> '+badge(order)+(order.archivedAt?' <span class="badge">Archived</span>':'')+'</div><div class="amount"><span class="muted">Order total</span><strong>'+money(order.totalPayablePkr)+'</strong><small>'+esc(when(order.createdAt))+'</small></div></header><div class="grid"><section class="card"><h3>Customer & delivery</h3>'+facts([['Name',text(order.customerName)],['Phone',text(order.contactNumber)],['Normalized phone',text(order.normalizedContactNumber)],['WhatsApp',text(order.whatsappNumber)],['WhatsApp username (stored, if captured)',text(order.whatsappUsername)],['Meta wa_id',text(order.waId)],['Address',text(order.deliveryAddress)],['Landmark',text(order.landmark)],['City',text(order.city)],['Source',text(order.source)],['Province',text(order.province)],['Article number',text(order.assignedArticle?order.assignedArticle+(order.articleQuarantined?' (legacy, quarantined)':' (assigned, not a postal booking)'):null)]])+'</section><section class="card"><h3>Payment</h3>'+facts([['Status',text(order.paymentReviewState||order.paymentStatus)],['Method',text(order.paymentMethod)],['Expected',money(order.expectedAmountPkr)],['Approved',money(order.approvedAmountPkr)],['Reference',text(order.customerTransactionReference)],['Reviewed by',text(order.paymentReviewedBy)],['Submitted',text(when(order.paymentSubmittedAt))]])+'</section><section class="card"><h3>Items</h3><ul class="items">'+itemHtml+'</ul></section><section class="card"><h3>Receipts</h3><ul class="receipts">'+receiptHtml+'</ul></section><section class="card"><h3>Audit trail</h3><ul class="receipts">'+auditHtml+'</ul></section></div><div class="actions"></div>';addActions(order)}
async function show(id){selectedId=id;const generation=++detailGeneration;if(detailController)detailController.abort();detailController=new AbortController();const controller=detailController;for(const node of ordersRoot.querySelectorAll('[data-order-id]'))node.classList.toggle('active',node.dataset.orderId===id);detail.innerHTML='<div class="skeleton">Loading full order record...</div>';try{const data=await requestJson('/api/orders/'+encodeURIComponent(id),{cache:'no-store'},controller.signal,true);if(generation===detailGeneration&&selectedId===id)renderDetail(data)}catch(error){if(generation!==detailGeneration||isAbort(error))return;if(generation===detailGeneration)detail.innerHTML='<div class="empty error"><p>'+esc(error instanceof Error?error.message:'Order unavailable')+'</p></div>'}}
function fail(error){listStatus.className='error';listStatus.textContent=error instanceof Error?error.message:'Orders unavailable';ordersRoot.innerHTML='<div class="skeleton error">Orders could not be loaded. Use Refresh to try again.</div>';document.querySelector('#previous').disabled=true;document.querySelector('#next').disabled=true}
const gateReferenceRequestUntilApiDeploy=addActions;addActions=(order)=>{gateReferenceRequestUntilApiDeploy(order);const panel=detail.querySelector('.payment-reference-panel');const request=panel?.querySelector('[data-request-reference]');if(request&&!order.referenceRequestDispatchEnabled){request.disabled=true;if(!order.customerTransactionReference){const status=panel.querySelector('[data-reference-status]');status.className='error';status.textContent='Reference request is disabled until the matching API queue is deployed; no customer message was sent.';}}};
 const appendPaymentReferenceControls=addActions;addActions=(order)=>{appendPaymentReferenceControls(order);if(!order.paymentId||order.state!=='PAYMENT_REVIEW'||order.paymentReviewState!=='REVIEW'||Number(order.receiptCount)<1||order.archivedAt||order.fulfillmentHold)return;const root=detail.querySelector('.actions');if(!root)return;for(const button of root.querySelectorAll('button'))if(button.textContent.trim()==='Approve payment')button.remove();const reference=String(order.customerTransactionReference||'');const windowAge=order.lastInboundAt?Date.now()-Date.parse(order.lastInboundAt):Infinity;const windowOpen=Number.isFinite(windowAge)&&windowAge>=0&&windowAge<24*60*60*1000;const panel=document.createElement('section');panel.className='card payment-reference-panel';panel.innerHTML='<h3>Payment review safeguards</h3><p class="muted">Total Payable: '+money(order.expectedAmountPkr)+' · Method: '+esc(order.paymentMethod)+' · Receipts: '+Number(order.receiptCount)+'</p><p class="muted">Save the genuine transaction/reference ID from the customer receipt or provider history. Never use the order number. Saving a reference does not mark payment PAID.</p><label>Transaction Reference<input data-transaction-reference type="text" maxlength="80" autocomplete="off"></label><button type="button" data-save-reference>Save Reference</button><button type="button" data-request-reference>Request Reference</button><p data-reference-status class="muted" role="status"></p>';
const refInput=panel.querySelector('[data-transaction-reference]');refInput.value=reference;refInput.readOnly=Boolean(reference);const save=panel.querySelector('[data-save-reference]');const request=panel.querySelector('[data-request-reference]');const status=panel.querySelector('[data-reference-status]');const refPattern=/^[A-Za-z0-9][A-Za-z0-9._:/-]{3,79}$/;const orderRef=String(order.orderNumber||'').replace(/\s+/g,'').toUpperCase();const inputRef=()=>String(refInput.value||'').trim().replace(/\s+/g,'');save.disabled=Boolean(reference);save.hidden=Boolean(reference);request.disabled=Boolean(reference||order.transactionReferenceRequestSent||!windowOpen);request.hidden=Boolean(reference);if(!reference)status.textContent=windowOpen?'Reference missing. Save the genuine reference or request it within the customer service window.':'Reference missing. Messaging window is closed; an approved utility template is required before contacting the customer.';else if(!order.paymentMethodVerified)status.textContent='The receiving method is not independently verified; payment approval stays blocked.';else status.textContent='Enter the Transaction ID and press Confirm Payment.';save.onclick=async()=>{const value=inputRef();if(!refPattern.test(value)||value.toUpperCase()===orderRef){status.className='error';status.textContent='Enter a valid transaction reference different from the order number.';return}save.disabled=true;try{const result=await mutate('/api/payments/'+encodeURIComponent(order.paymentId)+'/transaction-reference',{orderId:order.id,confirmation:order.orderNumber,reference:value});status.className='ok';status.textContent=result.alreadySaved?'Reference was already saved.':'Reference saved; payment remains under review.';await show(order.id)}catch(error){status.className='error';status.textContent=error instanceof Error?error.message:'Reference was not saved.';save.disabled=false}};request.onclick=async()=>{if(!windowOpen){status.className='error';status.textContent='No open 24-hour window; use only an approved utility template.';return}if(!confirmAction(order,'Request the transaction reference in the customer\'s selected language'))return;request.disabled=true;try{const result=await mutate('/api/payments/'+encodeURIComponent(order.paymentId)+'/request-transaction-reference',{orderId:order.id,confirmation:order.orderNumber});status.className='ok';status.textContent=result.dispatch==='DEFERRED'?'Request is safely queued but not yet delivered.':'Localized reference request queued once.';await show(order.id)}catch(error){status.className='error';status.textContent=error instanceof Error?error.message:'Reference request was not sent.';request.disabled=false}};root.before(panel)};
filters.onsubmit=(event)=>{event.preventDefault();page=1;load()};document.querySelector('#clear').onclick=()=>{filters.reset();tab='all';page=1;selectedId='';load()};document.querySelector('#refresh').onclick=()=>refreshOrders();document.querySelector('#full-reload').onclick=()=>load();document.querySelector('#previous').onclick=()=>{if(page>1){page-=1;selectedId='';load()}};document.querySelector('#next').onclick=()=>{if(page<totalPages){page+=1;selectedId='';load()}};for(const button of document.querySelectorAll('[data-tab]'))button.onclick=()=>{tab=button.dataset.tab;page=1;selectedId='';load()};
document.querySelector('#download-export').onclick=()=>downloadExport();
const addActionsWithoutClearerReason=addActions;addActions=(order)=>{addActionsWithoutClearerReason(order);const button=[...detail.querySelectorAll('.actions button')].find(item=>item.textContent.trim().toLowerCase()==='request clearer receipt');if(!button)return;button.onclick=async()=>{button.disabled=true;try{const reasonCode=prompt('Reason code: TEST_IMAGE_NOT_PAYMENT_PROOF or INSUFFICIENT_OR_UNCLEAR_RECEIPT');if(!reasonCode)return;if(!['TEST_IMAGE_NOT_PAYMENT_PROOF','INSUFFICIENT_OR_UNCLEAR_RECEIPT'].includes(reasonCode)){showActionError(new Error('CLEARER_RECEIPT_REASON_INVALID'));return}if(confirmAction(order,'Request a clearer receipt'))await run('/api/payments/'+encodeURIComponent(order.paymentId)+'/request-clearer-receipt',{orderId:order.id,confirmation:order.orderNumber,reasonCode})}catch(error){showActionError(error)}finally{button.disabled=false}}};hydrate();setTabs({});load();
</script></body></html>`
    .replace("listStatus.className='muted';listStatus.textContent='Loading orders...';ordersRoot.innerHTML='<div class=\"skeleton\">Loading orders...</div>';", "const hasVisibleOrders=Boolean(ordersRoot.querySelector('[data-order-id]'));listStatus.className='muted';listStatus.textContent=hasVisibleOrders?'Checking latest orders...':'Loading orders...';if(!hasVisibleOrders)ordersRoot.innerHTML='<div class=\"skeleton\">Loading orders...</div>';" )
    .replace("ordersRoot.innerHTML='<div class=\"skeleton error\">Orders could not be loaded. Use Refresh to try again.</div>';document.querySelector('#previous').disabled=true;", "if(ordersRoot.querySelector('[data-order-id]')){listStatus.textContent='Refresh failed; showing the last successful orders.';}else{ordersRoot.innerHTML='<div class=\"skeleton error\">Orders could not be loaded. Use Refresh to try again.</div>';}document.querySelector('#previous').disabled=true;")
    .replace(".shell{max-width:1500px;margin:auto;padding:24px}", ".shell{max-width:1700px;margin:auto;padding:24px}.refresh[aria-pressed=\"true\"]{background:#17603C;color:#fff;border:1px solid #17603C}.refresh[aria-pressed=\"false\"]{background:#fff;color:#17231c;border:1px solid var(--line)}.refresh:focus-visible{outline:3px solid #8cc9a2;outline-offset:2px}")
    .replace(".workspace{display:grid;grid-template-columns:minmax(360px,1fr) minmax(420px,1.35fr);gap:14px;min-height:520px}", ".workspace{display:grid;grid-template-columns:minmax(360px,1fr) minmax(420px,1.35fr);grid-template-rows:minmax(0,1fr);gap:14px;height:calc(100vh - 285px);min-height:520px;min-width:0}.master{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden}.detail{min-width:0;min-height:0;overflow:auto}.pager{flex:0 0 auto}")
    .replace(".actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}", ".actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.top .actions{margin-top:0;padding:0;border:0;background:transparent}")
    .replace(".orders{display:grid;grid-template-rows:minmax(280px,42vh);gap:8px;overflow:auto}", ".orders{display:flex;flex:1 1 auto;flex-direction:column;gap:8px;overflow:auto;min-height:0}.order{flex:0 0 auto}")
    .replace("@media(max-width:900px){.filters{grid-template-columns:repeat(2,minmax(0,1fr))}.workspace{grid-template-columns:1fr}.grid{grid-template-columns:1fr}}", "@media(max-width:900px){.filters{grid-template-columns:repeat(2,minmax(0,1fr))}.workspace{grid-template-columns:1fr;height:auto;min-height:850px}.orders{max-height:42vh}.grid{grid-template-columns:1fr}}")
    .replace("<button id=\"refresh\" class=\"refresh\" type=\"button\">Refresh</button>", "<button id=\"refresh\" class=\"refresh\" type=\"button\">Refresh</button><button id=\"orders-auto\" class=\"refresh\" type=\"button\" aria-pressed=\"false\">Auto update OFF</button>")
    .replace("window.addEventListener('pagehide',pauseOrdersAuto);", "window.addEventListener('pagehide',pauseOrdersAuto);")
    .replace("document.querySelector('#download-export').onclick=()=>downloadExport();", "document.querySelector('#download-export').onclick=()=>downloadExport();let ordersAutoTimer=null,ordersAutoOn=false,ordersLoadInFlight=false;try{ordersAutoOn=localStorage.getItem('gfs_admin_orders_auto_update')==='on'}catch{}const rawOrdersLoad=load;load=async()=>{if(ordersLoadInFlight)return;ordersLoadInFlight=true;try{return await rawOrdersLoad()}finally{ordersLoadInFlight=false}};const rawOrdersRefresh=refreshOrders;refreshOrders=async()=>{if(ordersLoadInFlight||refreshInFlight)return;return rawOrdersRefresh()};const ordersAutoButton=document.querySelector('#orders-auto');function renderOrdersAuto(){ordersAutoButton.textContent='Auto update '+(ordersAutoOn?'ON':'OFF');ordersAutoButton.setAttribute('aria-pressed',String(ordersAutoOn))}const ordersAutoTabId=crypto.randomUUID?crypto.randomUUID():String(Math.random());const ordersAutoLockKey='gfs_admin_orders_auto_lock';function ordersAutoActive(){return ordersAutoOn&&!document.hidden&&document.hasFocus()}function acquireOrdersAutoLock(){try{const now=Date.now();const current=JSON.parse(localStorage.getItem(ordersAutoLockKey)||'null');if(current&&current.expiresAt>now&&current.owner!==ordersAutoTabId)return false;localStorage.setItem(ordersAutoLockKey,JSON.stringify({owner:ordersAutoTabId,expiresAt:now+55000}));const check=JSON.parse(localStorage.getItem(ordersAutoLockKey)||'null');return check?.owner===ordersAutoTabId}catch{return false}}function releaseOrdersAutoLock(){try{const current=JSON.parse(localStorage.getItem(ordersAutoLockKey)||'null');if(current?.owner===ordersAutoTabId)localStorage.removeItem(ordersAutoLockKey)}catch{}}async function runOrdersAuto(reason){if(!ordersAutoActive()||ordersLoadInFlight||!acquireOrdersAutoLock())return;try{await refreshOrders()}finally{releaseOrdersAutoLock();scheduleOrdersAuto()}}function scheduleOrdersAuto(){clearTimeout(ordersAutoTimer);ordersAutoTimer=null;if(ordersAutoActive())ordersAutoTimer=setTimeout(()=>{runOrdersAuto('automatic')},60000)}function pauseOrdersAuto(){clearTimeout(ordersAutoTimer);ordersAutoTimer=null}function resumeOrdersAuto(){if(ordersAutoActive())runOrdersAuto('resume');else scheduleOrdersAuto()}ordersAutoButton.onclick=()=>{ordersAutoOn=!ordersAutoOn;try{localStorage.setItem('gfs_admin_orders_auto_update',ordersAutoOn?'on':'off')}catch{}renderOrdersAuto();if(ordersAutoOn)resumeOrdersAuto();else pauseOrdersAuto()};renderOrdersAuto();document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseOrdersAuto();else resumeOrdersAuto()});window.addEventListener('focus',resumeOrdersAuto);window.addEventListener('blur',pauseOrdersAuto);window.addEventListener('pagehide',pauseOrdersAuto);")
    .replace("filters.onsubmit=(event)=>{event.preventDefault();page=1;load()};", "const refreshWithoutFeedback=refreshOrders;refreshOrders=async()=>{const button=document.querySelector('#refresh');if(!button||button.disabled)return;button.disabled=true;const before=listStatus.textContent;listStatus.className='muted';listStatus.textContent='Checking latest orders...';try{await refreshWithoutFeedback();const now=new Date().toLocaleTimeString('en-PK',{hour:'2-digit',minute:'2-digit'});if(listStatus.className!=='error'){const current=listStatus.textContent||before;listStatus.textContent=current+(current.includes('No changes')?' · Checked '+now:' · Updated '+now)}}finally{button.disabled=false}};filters.onsubmit=(event)=>{event.preventDefault();page=1;load()};")
    .replace("</body></html>", SIMPLE_PAYMENT_UI_ENHANCER+"</body></html>");
}

function enhanceTidApprovalMarkup(html:string):string{
  return html
    .replace("panel.className='card payment-reference-panel';","panel.className='card payment-reference-panel';panel.dataset.orderId=order.id;panel.dataset.paymentId=order.paymentId;panel.dataset.orderNumber=order.orderNumber;panel.dataset.expectedAmount=String(order.expectedAmountPkr);panel.dataset.totalPayable=String(order.totalPayablePkr);panel.dataset.receiptCount=String(order.receiptCount);panel.dataset.methodVerified=String(Boolean(order.paymentMethodVerified));panel.dataset.reference=String(order.customerTransactionReference||'');")
    .replace("data-save-reference>Save Reference","data-save-reference>Confirm Payment")
    .replace(/replace\(\/s\+\/g,/g,"replace(/\\s+/g,");
}

function testControlsPageHtml(csrfToken: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test Controls | Get Free Seeds</title><style>body{font:15px system-ui;max-width:960px;margin:2rem auto;padding:0 1rem}nav{margin-bottom:1rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:1rem}.card{border:1px solid #ccd5cc;border-radius:8px;padding:1rem}input,button{font:inherit;padding:.5rem}.row{display:flex;gap:.5rem;margin:.5rem 0}.row input{flex:1}pre{white-space:pre-wrap;background:#f5f7f5;padding:1rem;min-height:5rem}.error{color:#a40019}</style></head><body><nav><a href="/">Admin home</a> | <a href="/orders">Orders</a></nav><h1>Test controls</h1><p>Conversation reset affects only the selected state row. Orders, payments, receipts, cooldown locks, and audit history are retained.</p><div class="grid"><section class="card"><h2>Conversation</h2><form id="lookup" class="row"><input name="waId" inputmode="numeric" pattern="[0-9]{7,20}" placeholder="Meta wa_id" required><button>Load</button></form><pre id="conversation">Select a conversation.</pre><button id="reset" disabled>Reset selected conversation to NEW</button></section><section class="card"><h2>Cooldown exemptions</h2><form id="add" class="row"><input name="waId" inputmode="numeric" pattern="[0-9]{7,20}" placeholder="Meta wa_id" required><button>Add</button></form><div id="exemptions">Loading...</div></section></div><p id="result"></p><script>
const csrf=${JSON.stringify(csrfToken)};let selected='';const conversation=document.querySelector('#conversation');const result=document.querySelector('#result');const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));async function json(response){const data=await response.json();if(!response.ok)throw new Error(data.error||'Request failed');return data}async function request(path,method,body){return json(await fetch(path,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}))}
async function show(waId){const data=await json(await fetch('/api/test-controls/conversations/'+encodeURIComponent(waId)));selected=waId;document.querySelector('#reset').disabled=false;conversation.textContent=JSON.stringify(data,null,2)}
async function loadExemptions(){const data=await json(await fetch('/api/test-controls/cooldown-exemptions'));document.querySelector('#exemptions').innerHTML=data.exemptions.map((e)=>'<div>'+esc(e.waId)+' <button data-remove="'+esc(e.waId)+'">Remove</button></div>').join('')||'No exemptions.';for(const button of document.querySelectorAll('[data-remove]'))button.onclick=async()=>{const waId=button.dataset.remove;if(!confirm('Remove cooldown exemption for '+waId+'?'))return;await request('/api/test-controls/cooldown-exemptions/'+waId,'DELETE',{confirmation:waId});await loadExemptions();if(selected===waId)await show(waId)}}
document.querySelector('#lookup').onsubmit=async(event)=>{event.preventDefault();try{await show(new FormData(event.currentTarget).get('waId'))}catch(error){conversation.textContent=error.message}};document.querySelector('#reset').onclick=async()=>{if(!selected||!confirm('Reset only conversation '+selected+' to NEW?'))return;try{await request('/api/test-controls/conversations/'+selected+'/reset','POST',{confirmation:selected});await show(selected);result.textContent='Conversation reset; order and payment history retained.'}catch(error){result.textContent=error.message;result.className='error'}};document.querySelector('#add').onsubmit=async(event)=>{event.preventDefault();const waId=String(new FormData(event.currentTarget).get('waId')||'');if(!confirm('Add cooldown exemption for '+waId+'?'))return;try{await request('/api/test-controls/cooldown-exemptions','POST',{waId,confirmation:waId});event.currentTarget.reset();await loadExemptions()}catch(error){result.textContent=error.message;result.className='error'}};loadExemptions().catch((error)=>{result.textContent=error.message});
</script></body></html>`;
}

function whatsappContentPageHtml(csrfToken: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WhatsApp Content | Get Free Seeds</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem}nav{margin-bottom:1rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1rem}.card{border:1px solid #ccd5cc;border-radius:8px;padding:1rem}label{display:block;margin:.55rem 0}input,textarea,button{box-sizing:border-box;width:100%;font:inherit;padding:.45rem}textarea{min-height:4rem}.row{display:flex;gap:.5rem}.row button{width:auto}.muted{color:#59635a}.error{color:#a40019}</style></head><body><nav><a href="/">Admin home</a> | <a href="/payment-settings">Payment Settings</a></nav><h1>WhatsApp Content</h1><p class="muted">Draft, publish, and rollback versioned EN/UR content. Media references must be private R2 keys under <code>whatsapp-content/</code>; public URLs are rejected.</p><div id="content" class="grid">Loading...</div><script>
const csrf=${JSON.stringify(csrfToken)};const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(path,body){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(d.error||'Request failed');return d}
function field(name,label,value,area=false){return '<label>'+label+(area?'<textarea name="'+name+'">'+esc(value)+'</textarea>':'<input name="'+name+'" value="'+esc(value)+'">')+'</label>'}
function card(t){const en=t.published?.contentEn||t.draft?.contentEn||{};const ur=t.published?.contentUr||t.draft?.contentUr||{};return '<section class="card" data-key="'+esc(t.templateKey)+'"><h2>'+esc(t.templateKey)+'</h2><p class="muted">Published: '+esc(t.publishedVersion??'none')+' | Draft: '+esc(t.draftVersion??'none')+'</p><h3>English</h3>'+field('enText','Text',en.text,true)+field('enButton','Button label',en.buttonLabel)+field('enListButton','List button label',en.listButtonLabel)+field('enListDescription','List description',en.listDescription)+'<h3>اردو</h3>'+field('urText','Text',ur.text,true)+field('urButton','Button label',ur.buttonLabel)+field('urListButton','List button label',ur.listButtonLabel)+field('urListDescription','List description',ur.listDescription)+field('mediaR2Key','Private R2 media key',t.published?.mediaR2Key||t.draft?.mediaR2Key||'')+'<div class="row"><button data-draft>Save draft</button><button data-publish '+(t.draftVersion?'':'disabled')+'>Publish draft</button></div><p data-result></p><details><summary>Rollback</summary><div class="row"><input data-version type="number" min="1" placeholder="Version"><button data-rollback>Rollback</button></div></details></section>'}
function values(card,prefix){return {text:card.querySelector('[name="'+prefix+'Text"]').value,buttonLabel:card.querySelector('[name="'+prefix+'Button"]').value||undefined,listButtonLabel:card.querySelector('[name="'+prefix+'ListButton"]').value||undefined,listDescription:card.querySelector('[name="'+prefix+'ListDescription"]').value||undefined}}
async function load(){const data=await fetch('/api/whatsapp-content').then((r)=>r.json());const root=document.querySelector('#content');root.innerHTML=(data.templates||[]).map(card).join('');for(const node of root.querySelectorAll('[data-key]')){const key=node.dataset.key;const result=node.querySelector('[data-result]');node.querySelector('[data-draft]').onclick=async()=>{try{const body={confirmation:key,contentEn:values(node,'en'),contentUr:values(node,'ur'),mediaR2Key:node.querySelector('[name="mediaR2Key"]').value||undefined};const saved=await request('/api/whatsapp-content/'+key+'/draft',body);result.textContent='Draft version '+saved.version+' saved.';await load()}catch(error){result.className='error';result.textContent=error.message}};node.querySelector('[data-publish]').onclick=async()=>{const version=node.querySelector('[data-version]').value||node.querySelector('p').textContent.match(/Draft: (\\d+)/)?.[1];if(!version||!confirm('Publish '+key+' version '+version+'?'))return;try{await request('/api/whatsapp-content/'+key+'/publish',{version:Number(version),confirmation:key+':'+version});await load()}catch(error){result.className='error';result.textContent=error.message}};node.querySelector('[data-rollback]').onclick=async()=>{const version=node.querySelector('[data-version]').value;if(!version||!confirm('Rollback '+key+' to version '+version+'?'))return;try{await request('/api/whatsapp-content/'+key+'/rollback',{version:Number(version),confirmation:key+':'+version});await load()}catch(error){result.className='error';result.textContent=error.message}}}}
load().catch(()=>document.querySelector('#content').textContent='WhatsApp content unavailable');</script></body></html>`;
}

function whatsappContentJourneyPageHtml(csrfToken: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WhatsApp Content | Get Free Seeds</title><style>:root{color-scheme:light;--ink:#172018;--leaf:#245b38;--line:#ccd5cc;--wash:#f4f7f4;--danger:#a40019}body{font:15px system-ui;max-width:1240px;margin:2rem auto;padding:0 1rem;color:var(--ink)}nav{margin-bottom:1rem}.journey{margin:2.5rem 0}.journey>h2{border-bottom:2px solid var(--leaf);padding-bottom:.35rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:1rem}.card{border:1px solid var(--line);border-radius:10px;padding:1rem;background:#fff}.langs{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}.lang{border:1px solid #e1e7e1;padding:.7rem;border-radius:7px}.preview{white-space:pre-wrap;min-height:2.5rem;background:var(--wash);padding:.6rem}.row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}.row button{width:auto}.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:.65rem;margin:.75rem 0}.media{border:1px solid var(--line);border-radius:7px;padding:.45rem}.media.active{outline:3px solid #5a9b70}.media.disabled{opacity:.55}.media img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:var(--wash);border-radius:4px}.media small{display:block;overflow-wrap:anywhere}.media .row{gap:.25rem}.media button{font-size:.8rem;padding:.35rem}.badge{display:inline-block;background:var(--wash);padding:.15rem .4rem;border-radius:999px;margin:.3rem .2rem .3rem 0}label{display:block;margin:.45rem 0}input,textarea,button{box-sizing:border-box;width:100%;font:inherit;padding:.45rem}textarea{min-height:4rem}.muted{color:#59635a}.error{color:var(--danger)}.ok{color:#176b36}@media(max-width:760px){.langs{grid-template-columns:1fr}.grid{grid-template-columns:1fr}}</style></head><body><nav><a href="/">Admin home</a> | <a href="/payment-settings">Payment Settings</a></nav><h1>WhatsApp Content</h1><p class="muted">Each journey screen has a private image gallery. Masters are retained; the browser creates a WhatsApp-sized JPEG variant before upload. Gallery changes become customer-visible only when a draft is published.</p><div id="content">Loading...</div><script>
const csrf=${JSON.stringify(csrfToken)};const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const field=(n,l,v,a=false)=>'<label>'+l+(a?'<textarea name="'+n+'">'+esc(v||'')+'</textarea>':'<input name="'+n+'" value="'+esc(v||'')+'">')+'</label>';
const provinceNames=['Punjab','Islamabad','Sindh','KPK','Balochistan','AJK','Gilgit Baltistan'];const listPreview=(value)=>value.listButtonLabel?'<div><button type="button" disabled>'+esc(value.listButtonLabel)+'</button><ul>'+provinceNames.map((province)=>'<li><strong>'+esc(province)+'</strong><br><small>'+esc(value.listDescription||'')+'</small></li>').join('')+'</ul></div>':'';
const language=(p,title,v,rtl,actionIds)=>{const actions=(actionIds||[]).map((id)=>'<button type="button" disabled title="'+esc(id)+'">'+esc(v.actionLabels&&v.actionLabels[id]||'')+'</button>').join('');return '<div class="lang"'+(rtl?' dir="rtl"':'')+'><h3>'+title+'</h3>'+field(p+'Text','Text',v.text,true)+field(p+'Button','Legacy button label',v.buttonLabel)+field(p+'ListButton','Province list title',v.listButtonLabel)+field(p+'ListDescription','Province list description',v.listDescription)+(actionIds||[]).map((id)=>field(p+'Action'+id,'Action '+id,v.actionLabels&&v.actionLabels[id])).join('')+'<strong>Actual WhatsApp preview</strong><div class="preview" data-preview="'+p+'"><div>'+esc(v.text||'')+'</div><div class="row">'+actions+listPreview(v)+'</div></div></div>'};
function mediaCard(m){return '<article class="media '+(m.active?'active ':'')+(m.enabled?'':'disabled')+'" data-media-id="'+esc(m.id)+'"><img src="'+esc(m.previewUrl)+'" alt="Private content preview" loading="lazy"><span class="badge">'+(m.active?'Active':m.enabled?'Rotation':'Disabled')+'</span><small>'+esc(m.mimeType)+' · '+Math.ceil(m.sizeBytes/1024)+' KiB</small><small title="'+esc(m.sha256)+'">SHA-256 '+esc(m.sha256.slice(0,12))+'…</small><div class="row"><button type="button" data-up title="Move earlier">↑</button><button type="button" data-down title="Move later">↓</button></div><button type="button" data-active>'+(m.active?'Use rotation':'Set active')+'</button><button type="button" data-enabled>'+(m.enabled?'Disable':'Enable')+'</button><button type="button" data-remove>Remove</button></article>'}
function card(t){const en=t.draft?.contentEn||t.published?.contentEn||{};const ur=t.draft?.contentUr||t.published?.contentUr||{};return '<section class="card" data-key="'+esc(t.templateKey)+'" data-action-ids="'+esc((t.actionIds||[]).join(','))+'"><h3>'+esc(t.templateKey)+'</h3><p class="muted">Published '+esc(t.publishedVersion??'none')+' | Draft '+esc(t.draftVersion??'none')+'</p><div class="langs">'+language('en','English',en,false,t.actionIds)+language('ur','اردو',ur,true,t.actionIds)+'</div><h4>Image gallery</h4><div class="gallery">'+(t.media||[]).map(mediaCard).join('')+'</div><label>Upload one or more masters<input name="mediaFiles" data-media type="file" multiple accept="image/png,image/jpeg,image/webp"></label><div class="row"><button type="button" data-upload>Optimize and upload</button><button type="button" data-save>Save draft</button><button type="button" data-publish>Publish draft + gallery</button></div><p data-result role="status"></p><details><summary>Rollback</summary><div class="row"><input name="rollbackVersion" data-version type="number" min="1" placeholder="Version"><button type="button" data-rollback>Rollback</button></div></details></section>'}
function copy(node,p){const actionLabels={};for(const id of (node.dataset.actionIds||'').split(',').filter(Boolean))actionLabels[id]=node.querySelector('[name="'+p+'Action'+id+'"]').value;return {text:node.querySelector('[name="'+p+'Text"]').value,buttonLabel:node.querySelector('[name="'+p+'Button"]').value||undefined,listButtonLabel:node.querySelector('[name="'+p+'ListButton"]').value||undefined,listDescription:node.querySelector('[name="'+p+'ListDescription"]').value||undefined,...(Object.keys(actionLabels).length?{actionLabels}:{})}}
function renderContentPreview(node,p){const value=copy(node,p);const buttons=Object.entries(value.actionLabels||{}).map(([id,label])=>'<button type="button" disabled title="'+esc(id)+'">'+esc(label)+'</button>').join('');node.querySelector('[data-preview="'+p+'"]').innerHTML='<div>'+esc(value.text)+'</div><div class="row">'+buttons+listPreview(value)+'</div>'}
async function json(response){const data=await response.json();if(!response.ok)throw new Error(data.error||'Request failed');return data}async function post(path,body){return json(await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}))}
async function optimized(file){if(file.size>10*1024*1024)throw new Error('Master exceeds 10 MiB.');const bitmap=await createImageBitmap(file);const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const blob=await new Promise((resolve)=>canvas.toBlob(resolve,'image/jpeg',.82));if(!blob||blob.size>5*1024*1024)throw new Error('Could not create a WhatsApp image under 5 MiB.');return blob}
async function upload(key,file){const variant=await optimized(file);const form=new FormData();form.append('master',file,file.name);form.append('variant',variant,'whatsapp.jpg');return json(await fetch('/api/whatsapp-content/'+encodeURIComponent(key)+'/media',{method:'POST',headers:{'X-CSRF-Token':csrf},body:form}))}
async function reorder(key,gallery){const ids=[...gallery.querySelectorAll('[data-media-id]')].map((item)=>item.dataset.mediaId);await post('/api/whatsapp-content/'+encodeURIComponent(key)+'/media/order',{ids})}
async function load(){const data=await json(await fetch('/api/whatsapp-content'));const groups={};for(const t of data.templates||[])(groups[t.section||'Other']??=[]).push(t);const root=document.querySelector('#content');root.innerHTML=Object.entries(groups).map(([s,ts])=>'<section class="journey"><h2>'+esc(s)+'</h2><div class="grid">'+ts.map(card).join('')+'</div></section>').join('');for(const node of root.querySelectorAll('[data-key]')){const key=node.dataset.key;const result=node.querySelector('[data-result]');const show=(message,error=false)=>{result.className=error?'error':'ok';result.textContent=message};for(const input of node.querySelectorAll('[name^="en"],[name^="ur"]'))input.oninput=()=>node.querySelector('[data-preview="'+input.name.slice(0,2)+'"]').textContent=node.querySelector('[name="'+input.name.slice(0,2)+'Text"]').value;node.querySelector('[data-upload]').onclick=async()=>{try{const files=[...node.querySelector('[data-media]').files];if(!files.length)throw new Error('Choose PNG, JPEG, or WebP images.');for(let index=0;index<files.length;index+=1){show('Optimizing and uploading '+(index+1)+' of '+files.length+'…');await upload(key,files[index])}await load()}catch(error){show(error.message,true)}};for(const media of node.querySelectorAll('[data-media-id]')){const id=media.dataset.mediaId;media.querySelector('[data-active]').onclick=async()=>{try{await post('/api/whatsapp-content/'+key+'/media/'+id+'/active',{active:!media.classList.contains('active')});await load()}catch(error){show(error.message,true)}};media.querySelector('[data-enabled]').onclick=async()=>{try{await post('/api/whatsapp-content/'+key+'/media/'+id+'/enabled',{enabled:media.classList.contains('disabled')});await load()}catch(error){show(error.message,true)}};media.querySelector('[data-remove]').onclick=async()=>{if(!confirm('Remove this image? Published or session-referenced images will only be disabled.'))return;try{const d=await json(await fetch('/api/whatsapp-content/'+key+'/media/'+id,{method:'DELETE',headers:{'X-CSRF-Token':csrf}}));if(d.softDisabled)alert('This image is referenced and was safely disabled instead of deleted.');await load()}catch(error){show(error.message,true)}};media.querySelector('[data-up]').onclick=async()=>{const previous=media.previousElementSibling;if(!previous)return;media.parentNode.insertBefore(media,previous);try{await reorder(key,media.parentNode);await load()}catch(error){show(error.message,true)}};media.querySelector('[data-down]').onclick=async()=>{const next=media.nextElementSibling;if(!next)return;media.parentNode.insertBefore(next,media);try{await reorder(key,media.parentNode);await load()}catch(error){show(error.message,true)}}}node.querySelector('[data-save]').onclick=async()=>{try{const d=await post('/api/whatsapp-content/'+key+'/draft',{confirmation:key,contentEn:copy(node,'en'),contentUr:copy(node,'ur')});show('Draft '+d.version+' saved.');await load()}catch(error){show(error.message,true)}};node.querySelector('[data-publish]').onclick=async()=>{const v=String((data.templates||[]).find((t)=>t.templateKey===key)?.draftVersion||'');if(!v||!confirm('Publish '+key+' v'+v+' and its enabled gallery?'))return;try{await post('/api/whatsapp-content/'+key+'/publish',{version:Number(v),confirmation:key+':'+v});await load()}catch(error){show(error.message,true)}};node.querySelector('[data-rollback]').onclick=async()=>{const v=node.querySelector('[data-version]').value;if(!v||!confirm('Rollback '+key+' to v'+v+'?'))return;try{await post('/api/whatsapp-content/'+key+'/rollback',{version:Number(v),confirmation:key+':'+v});await load()}catch(error){show(error.message,true)}}}}
document.querySelector('#content').addEventListener('input',(event)=>{const node=event.target.closest('[data-key]');if(node&&/^(en|ur)/.test(event.target.name||''))renderContentPreview(node,event.target.name.slice(0,2))});load().catch((error)=>document.querySelector('#content').textContent=error.message||'WhatsApp content unavailable');</script></body></html>`;
}

function legacyPaymentSettingsPreviewPageHtml(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment Settings | Get Free Seeds</title><style>
body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:1rem}.card{border:1px solid #ccd5cc;border-radius:8px;padding:1rem}.cols{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}.preview{white-space:pre-wrap;background:#f4f7f4;padding:.6rem;min-height:3rem}.qr{max-width:180px;max-height:180px;display:block;margin-top:.5rem}.error{color:#a40019}.ok{color:#176b36}.muted{color:#59635a}label{display:block;margin:.45rem 0}input,textarea,button{box-sizing:border-box;width:100%;font:inherit;padding:.45rem}textarea{min-height:4rem}.actions{display:flex;gap:.5rem;align-items:center}.actions button{width:auto}@media(max-width:700px){.cols{grid-template-columns:1fr}}</style></head><body><nav><a href="/">Admin home</a></nav><h1>Garden Shop Payment Settings</h1><p>Recipient values are protected Admin data. Only complete enabled methods can be used for customer payment requests.</p><div id="methods" class="grid">Loading...</div><script>
const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const name=(m)=>m==='BANK_TRANSFER'?'Bank Transfer':m==='EASYPAISA'?'Easypaisa':'JazzCash';
const input=(k,l,v,a=false)=>'<label>'+l+(a?'<textarea data-key="'+k+'">'+esc(v||'')+'</textarea>':'<input data-key="'+k+'" value="'+esc(v||'')+'">')+'</label>';
function card(m){const qr=m.qrR2Key?'<img class="qr" data-preview-qr alt="Private QR preview" src="/api/payment-methods/'+encodeURIComponent(m.method)+'/qr">':'<p class="muted" data-qr-status>No QR configured.</p>';return '<section class="card" data-method="'+m.method+'"><h2>'+name(m.method)+'</h2><p>'+(m.enabled&&m.recipientName&&m.instructions?'Enabled and complete':'Safe draft or incomplete')+'</p>'+input('recipientName','Recipient name',m.recipientName)+input('tillId','TILL/TIL/account identifier',m.tillId)+input('instructions','Payment instructions',m.instructions,true)+input('referenceInstruction','Reference instruction',m.referenceInstruction)+'<label>Sort order<input data-key="sortOrder" type="number" min="0" step="1" value="'+(Number.isFinite(Number(m.sortOrder))?Number(m.sortOrder):100)+'"></label><label><input data-key="enabled" type="checkbox" '+(m.enabled?'checked':'')+'> Enabled after Garden Shop verification</label><div class="cols"><div><h3>English copy</h3>'+input('heading','Heading',m.heading)+input('qrCaption','QR caption',m.qrCaption)+input('shortInstructions','Short instructions',m.shortInstructions,true)+input('receiptInstructions','Receipt instructions',m.receiptInstructions,true)+input('paymentHelpCopy','Payment help',m.paymentHelpCopy,true)+input('statusCopy','Status copy',m.statusCopy,true)+'<h3>English preview</h3><div class="preview" data-preview="en"></div></div><div dir="rtl"><h3>اردو copy</h3>'+input('headingUr','عنوان',m.headingUr)+input('qrCaptionUr','QR caption',m.qrCaptionUr)+input('shortInstructionsUr','مختصر ہدایات',m.shortInstructionsUr,true)+input('receiptInstructionsUr','رسید ہدایات',m.receiptInstructionsUr,true)+input('paymentHelpCopyUr','ادائیگی مدد',m.paymentHelpCopyUr,true)+input('statusCopyUr','اسٹیٹس متن',m.statusCopyUr,true)+'<h3>اردو preview</h3><div class="preview" data-preview="ur"></div></div></div><h3>Private QR</h3>'+qr+'<div class="actions"><input data-qr type="file" accept="image/png,image/jpeg,image/webp"><button type="button" data-upload>Upload QR</button><button type="button" data-save>Save</button></div><p data-result></p></section>'}
function values(node){const body={};for(const e of node.querySelectorAll('[data-key]'))body[e.dataset.key]=e.type==='checkbox'?e.checked:e.type==='number'?Number(e.value):e.value;return body}
function preview(node){const v=values(node);node.querySelector('[data-preview="en"]').textContent=[v.heading,v.qrCaption,v.shortInstructions,v.instructions,v.referenceInstruction,v.receiptInstructions,v.paymentHelpCopy,v.statusCopy].filter(Boolean).join('\\n')||'Copy preview appears here.';node.querySelector('[data-preview="ur"]').textContent=[v.headingUr,v.qrCaptionUr,v.shortInstructionsUr,v.instructions,v.referenceInstruction,v.receiptInstructionsUr,v.paymentHelpCopyUr,v.statusCopyUr].filter(Boolean).join('\\n')||'اردو copy preview appears here.'}
async function readJson(response){try{return await response.json()}catch{return {}}}
function responseError(response,data){return typeof data.error==='string'?data.error:typeof data.message==='string'?data.message:'Request failed (HTTP '+response.status+').'}
async function load(){const response=await fetch('/api/payment-methods');const data=await response.json();const root=document.querySelector('#methods');root.innerHTML=(data.paymentMethods||[]).map(card).join('');for(const node of root.querySelectorAll('.card')){preview(node);for(const inputElement of node.querySelectorAll('[data-key]'))inputElement.oninput=()=>preview(node);const method=node.dataset.method;const result=node.querySelector('[data-result]');node.querySelector('[data-save]').onclick=async()=>{try{const response=await fetch('/api/payment-methods/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values(node))});const data=await readJson(response);if(!response.ok)throw new Error(responseError(response,data));result.className='ok';result.textContent=data.configured?'Saved as a complete enabled method.':'Saved as a safe draft.';await load()}catch(error){result.className='error';result.textContent=error instanceof Error?error.message:'Save failed'}};node.querySelector('[data-upload]').onclick=async()=>{const file=node.querySelector('[data-qr]').files[0];if(!file){result.className='error';result.textContent='Choose an image first.';return}try{const response=await fetch('/api/payment-methods/'+method+'/qr',{method:'POST',headers:{'Content-Type':file.type},body:file});const data=await readJson(response);if(!response.ok)throw new Error(responseError(response,data));result.className='ok';result.textContent='QR uploaded privately.';await load()}catch(error){result.className='error';result.textContent=error instanceof Error?error.message:'QR upload failed'}}}}load().catch(()=>document.querySelector('#methods').textContent='Payment settings unavailable');</script></body></html>`;
}

function paymentSettingsScript(csrfToken: string): string {
  const csrf = JSON.stringify(csrfToken);
  return [
    "(() => {",
    "const csrf=" + csrf + ";",
    "const root=document.querySelector('#methods');",
    "const labels={JAZZCASH:'JazzCash',EASYPAISA:'Easypaisa',BANK_TRANSFER:'Bank Transfer'};",
     "const fields=[['heading','Heading'],['qrCaption','QR caption'],['shortInstructions','Short instructions',true],['receiptInstructions','Receipt instructions',true],['paymentHelpCopy','Payment help',true],['statusCopy','Status copy',true]];",
    "const esc=(value)=>String(value??'').replace(/[&<>\"']/g,(character)=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[character]));",
    "const field=(key,label,value,area)=>'<label>'+label+(area?'<textarea data-key=\"'+key+'\">'+esc(value)+'</textarea>':'<input data-key=\"'+key+'\" value=\"'+esc(value)+'\">')+'</label>';",
    "const status=(method)=>method.enabled&&method.recipientName&&method.instructions?'Enabled':'Draft / incomplete';",
     "const badge=(method)=>'<span class=\"badge '+(method.enabled&&method.recipientName&&method.instructions?'badge-on':'badge-draft')+'\">'+status(method)+'</span>'+(method.translationWarnings&&method.translationWarnings.length?'<p class=\"status error\">'+method.translationWarnings.join(', ')+'</p>':'');",
     "const qr=(method)=>method.qrR2Key?'<p class=\"status error\">'+(method.qrDeliveryStatus==='BLOCKED_OWNERSHIP_UNVERIFIED'?'QR preview only. Customer delivery remains blocked until independent ownership evidence is approved.':'Verified QR delivery ready.')+'</p><img class=\"qr\" src=\"/api/payment-methods/'+encodeURIComponent(method.method)+'/qr\" alt=\"Private '+labels[method.method]+' QR code\">':'<p class=\"muted\">No QR configured.</p>';",
    "let methods=[];let selected='JAZZCASH';let current={};",
      "function localized(prefix){const suffix=prefix==='Ur'?'Ur':'';const copy=fields.map((item)=>field(item[0]+suffix,item[1],current[item[0]+suffix],item[2])).join('');return prefix==='Ur'?field('instructionsUr','ادائیگی کی ہدایات',current.instructionsUr,true)+field('referenceInstructionUr','حوالہ کی ہدایت',current.referenceInstructionUr)+copy:copy;}",
    "function card(method){current=method;const basic='<section class=\"panel\"><div class=\"section-heading\"><div><h2>Basic settings</h2><p class=\"muted\">Recipient details used in customer payment instructions.</p></div>'+badge(method)+'</div><div class=\"form-grid\">'+field('recipientName','Recipient name',method.recipientName)+'<label>Account / TILL / TIL identifier<input data-key=\"tillId\" value=\"'+esc(method.tillId)+'\"></label><label>Payment instructions<textarea data-key=\"instructions\">'+esc(method.instructions)+'</textarea></label><label>Reference instruction<input data-key=\"referenceInstruction\" value=\"'+esc(method.referenceInstruction)+'\"></label><label>Sort order<input data-key=\"sortOrder\" type=\"number\" min=\"0\" step=\"1\" value=\"'+(Number.isFinite(Number(method.sortOrder))?Number(method.sortOrder):100)+'\"></label></div><label class=\"toggle\"><input data-key=\"enabled\" type=\"checkbox\" '+(method.enabled?'checked':'')+'> Enable after Garden Shop verification</label></section>';const advanced='<details class=\"panel advanced\"><summary>Advanced EN / UR copy</summary><div class=\"language-grid\"><div><h3>English</h3>'+localized('')+'</div><div dir=\"rtl\"><h3>اردو</h3>'+localized('Ur')+'</div></div></details>';const preview='<section class=\"panel preview-panel\"><div class=\"section-heading\"><div><h2>Customer preview</h2><p class=\"muted\">Preview the payment copy without exposing private storage.</p></div><a class=\"text-link\" href=\"/api/payment-instructions/'+encodeURIComponent(method.method)+'\" target=\"_blank\" rel=\"noreferrer\">Open payment preview</a></div><div class=\"preview-grid\"><div><h3>English</h3><div class=\"preview\" data-preview=\"en\"></div></div><div dir=\"rtl\"><h3>اردو</h3><div class=\"preview\" data-preview=\"ur\"></div></div></div><p class=\"muted preview-links\">Manage shared WhatsApp copy in <a class=\"text-link\" href=\"/whatsapp-content\">WhatsApp CMS</a>.</p></section>';const qrPanel='<section class=\"panel qr-panel\"><div class=\"section-heading\"><div><h2>Private QR code</h2><p class=\"muted\">Stored privately in R2. Uploading replaces the current QR for this method.</p></div></div>'+qr(method)+'<div class=\"actions\"><input data-qr type=\"file\" accept=\"image/png,image/jpeg,image/webp\"><button type=\"button\" data-upload>Upload QR</button></div></section>';return basic+advanced+preview+qrPanel+'<div class=\"save-bar\"><button class=\"primary\" type=\"button\" data-save>Save '+labels[method.method]+' draft</button><span data-result class=\"status\" role=\"status\" aria-live=\"polite\"></span></div>';}",
     "function values(node){const body={};for(const element of node.querySelectorAll('[data-key]'))body[element.dataset.key]=element.type==='checkbox'?element.checked:element.type==='number'?Number(element.value):element.value;return body;}",
     "function preview(node){const value=values(node);node.querySelector('[data-preview=\"en\"]').textContent=[value.heading,value.qrCaption,value.shortInstructions,value.instructions,value.referenceInstruction,value.receiptInstructions,value.paymentHelpCopy,value.statusCopy].filter(Boolean).join('\\n')||'Payment copy preview appears here.';node.querySelector('[data-preview=\"ur\"]').textContent=[value.headingUr,value.qrCaptionUr,value.shortInstructionsUr,value.instructionsUr,value.referenceInstructionUr,value.receiptInstructionsUr,value.paymentHelpCopyUr,value.statusCopyUr].filter(Boolean).join('\\n')||'اردو ادائیگی کا پیش نظارہ یہاں ظاہر ہوگا۔';}",
    "async function readJson(response){try{return await response.json();}catch{return {};}}",
    "function responseError(response,data){if(data&&typeof data.error==='string')return data.error+(typeof data.message==='string'?' — '+data.message:'');if(data&&typeof data.message==='string')return data.message;return 'Request failed (HTTP '+response.status+').';}",
    "async function request(url,options){const response=await fetch(url,options);const data=await readJson(response);if(!response.ok){const error=new Error(responseError(response,data));error.code=data&&data.error;throw error;}return data;}",
    "function tabs(){return '<div class=\"method-tabs\" role=\"tablist\" aria-label=\"Payment methods\">'+methods.map((method)=>'<button type=\"button\" role=\"tab\" aria-selected=\"'+(method.method===selected)+'\" class=\"method-tab '+(method.method===selected?'active':'')+'\" data-tab-method=\"'+method.method+'\"><span>'+labels[method.method]+'</span>'+badge(method)+'</button>').join('')+'</div>';}",
    "function bind(node){preview(node);node.querySelectorAll('[data-key]').forEach((element)=>element.addEventListener('input',()=>preview(node)));const method=node.dataset.method;const result=node.querySelector('[data-result]');const save=node.querySelector('[data-save]');save.onclick=async()=>{save.disabled=true;try{const data=await request('/api/payment-methods/'+encodeURIComponent(method),{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(values(node))});await load(method);const statusNode=document.querySelector('[data-result]');statusNode.className='status ok';statusNode.textContent=data.configured?'Saved as a complete enabled method.':'Saved as a safe draft.';}catch(error){result.className='status error';result.textContent=error instanceof Error?error.message:'PAYMENT_METHOD_INVALID';}finally{save.disabled=false;}};node.querySelector('[data-upload]').onclick=async()=>{const file=node.querySelector('[data-qr]').files[0];if(!file){result.className='status error';result.textContent='PAYMENT_QR_FILE_REQUIRED';return;}try{await request('/api/payment-methods/'+encodeURIComponent(method)+'/qr',{method:'POST',headers:{'Content-Type':file.type,'X-CSRF-Token':csrf},body:file});await load(method);const statusNode=document.querySelector('[data-result]');statusNode.className='status ok';statusNode.textContent='QR uploaded privately.';}catch(error){result.className='status error';result.textContent=error instanceof Error?error.message:'PAYMENT_QR_UPLOAD_FAILED';}};}",
    "async function load(preferred){const response=await fetch('/api/payment-methods',{cache:'no-store'});const data=await readJson(response);if(!response.ok)throw new Error(responseError(response,data));methods=data.paymentMethods||[];if(preferred)selected=preferred;if(!methods.some((method)=>method.method===selected))selected=methods[0]?.method||'JAZZCASH';root.innerHTML=tabs()+(methods.length?'<div class=\"method-content\" data-method=\"'+selected+'\">'+card(methods.find((method)=>method.method===selected)||methods[0])+'</div>':'<div class=\"panel\">No payment methods are available.</div>');root.querySelectorAll('[data-tab-method]').forEach((element)=>element.onclick=()=>{selected=element.dataset.tabMethod;load(selected).catch(showLoadError);});const content=root.querySelector('.method-content');if(content)bind(content);}",
    "function showLoadError(error){root.innerHTML='<div class=\"panel error\">'+esc(error instanceof Error?error.message:'PAYMENT_CONFIGURATION_UNAVAILABLE')+'</div>';}",
    "window.paymentSettingsReload=()=>load(selected).catch(showLoadError);load().catch(showLoadError);",
    "})();"
  ].join("\n");
}

function paymentSettingsPageHtml(csrfToken: string): string {
  const script = paymentSettingsScript(csrfToken);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment Settings | Get Free Seeds</title><style>
:root{color-scheme:light;--ink:#1b2a22;--muted:#647269;--line:#d8e2da;--paper:#fff;--wash:#f3f7f3;--green:#17603c;--green-dark:#0f452b;--red:#a32929;--shadow:0 14px 36px rgba(27,42,34,.08)}*{box-sizing:border-box}body{margin:0;background:#edf3ed;color:var(--ink);font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}button,input,textarea{font:inherit}button{cursor:pointer}.shell{max-width:1120px;margin:auto;padding:28px 20px 48px}.top{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;margin-bottom:24px}.eyebrow{color:var(--green);font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}.top h1{font:700 38px/1.05 Georgia,serif;margin:6px 0 8px}.top p{color:var(--muted);margin:0;max-width:680px}.top nav{margin-top:12px}.top nav a,.text-link{color:var(--green);font-weight:750;text-decoration:none}.top nav a:hover,.text-link:hover{text-decoration:underline}.reload{border:1px solid var(--line);border-radius:10px;background:var(--paper);padding:10px 14px;box-shadow:var(--shadow);white-space:nowrap}.method-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:14px}.method-tab{display:flex;align-items:center;justify-content:space-between;gap:12px;text-align:left;border:1px solid var(--line);border-radius:12px;background:var(--paper);padding:14px 16px;box-shadow:0 6px 18px rgba(27,42,34,.04)}.method-tab>span{font-size:17px;font-weight:800}.method-tab.active{border-color:var(--green);background:var(--green);color:#fff}.method-tab.active .badge{color:var(--green-dark);background:#fff}.badge{border-radius:999px;padding:3px 8px;font-size:11px;font-weight:800;white-space:nowrap}.badge-on{background:#dcefe1;color:#17603c}.badge-draft{background:#fff0d2;color:#8a5a00}.method-content{display:grid;gap:14px}.panel{border:1px solid var(--line);border-radius:14px;background:var(--paper);padding:20px;box-shadow:var(--shadow)}.section-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.section-heading h2{margin:0;font:700 23px/1.15 Georgia,serif}.section-heading p{margin:5px 0 0}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:16px}.form-grid label:nth-child(3),.form-grid label:nth-child(4){grid-column:1/-1}label{display:grid;gap:6px;color:var(--muted);font-size:12px;font-weight:800;letter-spacing:.03em;text-transform:uppercase}input,textarea{width:100%;border:1px solid #cbd7cd;border-radius:8px;background:#fff;color:var(--ink);padding:10px 11px}textarea{min-height:92px;resize:vertical}.toggle{display:flex;align-items:center;gap:8px;margin-top:16px;text-transform:none;letter-spacing:0;font-size:14px;color:var(--ink)}.toggle input{width:auto}.advanced{padding:0}.advanced summary{cursor:pointer;padding:17px 20px;font-weight:800;color:var(--green);list-style-position:inside}.language-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;border-top:1px solid var(--line);padding:20px}.language-grid h3{margin:0 0 10px;font:700 18px Georgia,serif}.preview-panel{background:linear-gradient(135deg,#fff 0%,#f7fbf7 100%)}.preview-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}.preview-grid h3{font-size:13px;margin:0 0 6px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}.preview{min-height:140px;white-space:pre-wrap;background:var(--wash);border:1px solid var(--line);border-radius:9px;padding:13px;color:#27372c}.preview-links{margin-bottom:0}.qr{display:block;max-width:220px;max-height:220px;margin:16px 0;border:1px solid var(--line);border-radius:8px}.actions,.save-bar{display:flex;align-items:center;flex-wrap:wrap;gap:10px}.actions input{max-width:360px}.actions button,.primary{border:0;border-radius:8px;background:var(--green);color:#fff;padding:10px 14px;font-weight:800}.actions button:hover,.primary:hover{background:var(--green-dark)}.save-bar{padding:2px 4px}.save-bar .primary{padding:12px 18px}.status{color:var(--muted)}.ok{color:#176b36}.error{color:var(--red)}.muted{color:var(--muted)}@media(max-width:700px){.shell{padding:20px 14px 36px}.top{display:block}.reload{margin-top:16px}.top h1{font-size:32px}.method-tabs{grid-template-columns:1fr}.method-tab{padding:12px 14px}.form-grid,.language-grid,.preview-grid{grid-template-columns:1fr}.form-grid label:nth-child(3),.form-grid label:nth-child(4){grid-column:auto}.panel{padding:16px}.actions input{max-width:none}.actions button{flex:1}}
  </style></head><body><main class="shell"><header class="top"><div><div class="eyebrow">Commerce configuration</div><h1>Payment settings</h1><p>Manage Garden Shop payment recipients, customer instructions, private QR codes, and bilingual copy. Disabled or incomplete methods remain safe drafts.</p><p>Include <code>{amount}</code>, <code>{recipientName}</code>, <code>{tillId}</code> when configured, and <code>{orderNumber}</code> in both language templates. D1 supplies the values; Payment Settings stores the copy.</p><p class="status error">Customer payment remains disabled until method copy and recipient authorization are complete. QR media additionally requires independent ownership evidence; text-only fallback does not authorize an unverified recipient.</p><nav><a href="/">Admin home</a> &nbsp;·&nbsp; <a href="/whatsapp-content">Open WhatsApp CMS</a></nav></div><button class="reload" type="button" onclick="window.paymentSettingsReload&&window.paymentSettingsReload()">Reload saved settings</button></header><div id="methods"><div class="panel">Loading payment settings...</div></div></main><script>${script}</script></body></html>`;
}

function contentKey(value: string | undefined): ReturnType<typeof WhatsAppTemplateKey.parse> | undefined {
  return WhatsAppTemplateKey.safeParse(value).data;
}

function contentWithoutActionLabels(content: WhatsAppContent): Omit<WhatsAppContent, "actionLabels"> {
  const { actionLabels: _actionLabels, ...copy } = content;
  return copy;
}

function actionLabelStatements(db: D1Database, key: ReturnType<typeof WhatsAppTemplateKey.parse>, version: number, contentEn: WhatsAppContent, contentUr: WhatsAppContent, now: string, actor: string) {
  return whatsAppActionIdsForTemplate(key).map((actionId) => db.prepare("INSERT INTO whatsapp_content_version_action_labels (template_key,version,action_id,label_en,label_ur,created_at,created_by) VALUES (?,?,?,?,?,?,?)").bind(key, version, storedWhatsAppActionId(key, actionId), contentEn.actionLabels?.[actionId], contentUr.actionLabels?.[actionId], now, actor));
}

function paymentCopy(value: unknown, previous: unknown): string | undefined {
  if (value === undefined) return previous == null ? undefined : String(previous);
  if (typeof value !== "string" || value.trim().length > 1000) throw new Error("PAYMENT_COPY_INVALID");
  return value.trim() || undefined;
}

function validatePaymentLocaleCopy(candidate: { heading?: string; instructions?: string; referenceInstruction?: string; shortInstructions?: string; receiptInstructions?: string; paymentHelpCopy?: string; statusCopy?: string; headingUr?: string; instructionsUr?: string; referenceInstructionUr?: string; shortInstructionsUr?: string; receiptInstructionsUr?: string; paymentHelpCopyUr?: string; statusCopyUr?: string }): void {
  const english = [candidate.heading, candidate.instructions, candidate.referenceInstruction, candidate.shortInstructions, candidate.receiptInstructions, candidate.paymentHelpCopy, candidate.statusCopy];
  if (english.some((value) => value && /[\u0600-\u06ff]/u.test(value))) throw new Error("PAYMENT_COPY_LANGUAGE_MIXED");
  const pairs: Array<[string | undefined, string | undefined]> = [
    [candidate.heading, candidate.headingUr],
    [candidate.instructions, candidate.instructionsUr],
    [candidate.referenceInstruction, candidate.referenceInstructionUr],
    [candidate.shortInstructions, candidate.shortInstructionsUr],
    [candidate.receiptInstructions, candidate.receiptInstructionsUr],
    [candidate.paymentHelpCopy, candidate.paymentHelpCopyUr],
    [candidate.statusCopy, candidate.statusCopyUr]
  ];
  for (const [englishValue, urduValue] of pairs) {
    if (!urduValue) continue;
    if (englishValue && englishValue.trim().toLocaleLowerCase() === urduValue.trim().toLocaleLowerCase()) throw new Error("PAYMENT_URDU_TRANSLATION_DUPLICATED");
    if (!/[\u0600-\u06ff\u0750-\u077f]/u.test(urduValue)) throw new Error("PAYMENT_URDU_TRANSLATION_MISSING");
  }
}

function rateView(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    province: String(row.province),
    deliveryFeePkr: Number(row.delivery_fee_pkr),
    active: Number(row.enabled) === 1
  };
}

function auditStatement(db: D1Database, action: string, entityType: string, entityId: string, metadata: Record<string, unknown>, now: string, actor: string) {
  return db.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), action, "ADMIN", actor, entityType, entityId, crypto.randomUUID(), JSON.stringify(metadata), now);
}

function catalogError(error: unknown): string {
  return error instanceof Error && /^[A-Z0-9_]{3,80}$/.test(error.message) ? error.message : "CATALOG_VALIDATION_FAILED";
}

function isD1QuotaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\b7500\b|row[- ]read|daily.*limit|quota.*exhaust|too many rows/i.test(message);
}

function d1QuotaResponse(c: AdminContext, errorCode: string, message = "D1 is temporarily unavailable. No records or counts were returned; retry after the quota reset.") {
  return c.json({ error: errorCode, message }, 503);
}

app.onError((error, c) => {
  if (isD1QuotaError(error)) return d1QuotaResponse(c, "D1_QUOTA_EXHAUSTED");
  // Task096: sanitized diagnostic only (route pattern, error name and a masked, truncated message); no body, header or identifier is logged.
  const detail = String((error as Error)?.message ?? error).replace(/\d{5,}/g, "#").replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "<id>").slice(0, 160);
  // eslint-disable-next-line no-console
  console.error("[ERROR] ADMIN_REQUEST_FAILED", c.req.method, c.req.routePath, (error as Error)?.name ?? "Error", detail);
  return c.json({ error: "ADMIN_REQUEST_FAILED" }, 500);
});

function metaActivation(c: { env: Env["Bindings"] }) {
  return createMetaActivationService({ accessToken: c.env.META_ACCESS_TOKEN, graphVersion: c.env.META_GRAPH_VERSION, phoneNumberId: c.env.META_PHONE_NUMBER_ID, wabaId: c.env.META_WABA_ID, appId: c.env.META_APP_ID, callbackUrl: c.env.META_CALLBACK_URL, providerEnabled: c.env.META_PROVIDER_ENABLED === "true", mutationsBlockedDuringRelay: c.env.WHATSAPP_TEST_RELAY_ENABLED === "true", webhookVerifyToken: c.env.WEBHOOK_VERIFY_TOKEN, appSecret: c.env.META_APP_SECRET, flowPrivateKey: c.env.FLOW_PRIVATE_KEY, flowPublicKey: c.env.FLOW_PUBLIC_KEY, sendTestRecipient: c.env.WHATSAPP_TEST_RECIPIENT, outboundGuard: adminOutboundGuard(c.env) });
}

function adminOutboundGuard(env: Env["Bindings"]) {
  return createWhatsAppTestOutboundGuard(env.DB, { enabled: env.WHATSAPP_TEST_MODE, deploymentState: env.DEPLOYMENT_STATE, recipient: env.WHATSAPP_TEST_RECIPIENT, windowStart: env.WHATSAPP_TEST_WINDOW_START })
    ?? createWhatsAppRelayRecipientBlocker(env.WHATSAPP_TEST_RELAY_ENABLED, env.WHATSAPP_TEST_RECIPIENT);
}

function adminWhatsAppProvider(env: Env["Bindings"]) {
  return createWhatsAppProvider("meta", {
    enabled: env.META_PROVIDER_ENABLED === "true",
    graphVersion: env.META_GRAPH_VERSION ?? "v26.0",
    phoneNumberId: env.META_PHONE_NUMBER_ID,
    accessToken: env.META_ACCESS_TOKEN,
    appSecret: env.META_APP_SECRET,
    outboundGuard: adminOutboundGuard(env)
  });
}

app.use("*", async (c, next) => {
  if (!authorizedForAdmin(c)) return c.json({ error: "ADMIN_ACCESS_REQUIRED" }, 403);
  const isolatedTestWorker = c.env.DEPLOYMENT_STATE === "ISOLATED_WHATSAPP_TEST";
  if (c.env.WHATSAPP_TEST_MODE === "true" && !isolatedTestWorker) return c.json({ error: "WHATSAPP_TEST_ISOLATION_REQUIRED" }, 503);
  const isolatedPathAllowed = (c.req.method === "GET" && c.req.path === "/health")
    || (c.req.method === "POST" && c.req.path === "/api/meta-activation/actions/send-test");
  if (isolatedTestWorker && !isolatedPathAllowed) return c.json({ error: "ISOLATED_WHATSAPP_TEST_PATH_ONLY" }, 404);
  if (isolatedTestWorker && c.req.method === "POST" && c.env.WHATSAPP_TEST_MODE !== "true") return c.json({ error: "WHATSAPP_TEST_MODE_DISABLED" }, 503);
  const recoveryMode = c.env.RECOVERY_MODE !== undefined && c.env.RECOVERY_MODE !== "false";
  if (recoveryMode && !isAdminReadMethod(c.req.method)) {
    return c.json({ error: "ADMIN_RECOVERY_READ_ONLY" }, 503);
  }
  if (recoveryMode && (c.req.path === "/meta-activation" || c.req.path.startsWith("/api/meta-activation/"))) {
    return c.json({ error: "ADMIN_CANDIDATE_EXTERNAL_META_DISABLED" }, 503);
  }
  await next();
});

// Browsers ask for this on every page; without it each Admin screen logs a console error.
app.get("/favicon.ico", (c) => c.body(null, 204));
app.get("/health", async (c) => {
  if (!c.env.DB) return c.json({ ok: true, service: "getfreeseeds-admin", state: c.env.DEPLOYMENT_STATE, recoveryMode: c.env.RECOVERY_MODE === "true", paymentConfigured: false });
  let configured: string[];
  try {
    configured = await configuredPaymentMethodNames(c.env.DB, undefined, ["en", "ur"]);
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "ADMIN_HEALTH_UNAVAILABLE", "D1 is temporarily unavailable. Payment readiness was not reported; retry after the quota reset.");
    throw error;
  }
  return c.json({ ok: true, service: "getfreeseeds-admin", state: c.env.DEPLOYMENT_STATE, recoveryMode: c.env.RECOVERY_MODE === "true", paymentConfigured: configured.length > 0 });
});
const paymentReviewColumns = ["method", "recipient_name", "till_id", "qr_r2_key", "qr_sha256", "qr_mime_type", "qr_size_bytes", "enabled", "qr_owner_verified", "instructions", "instructions_ur", "reference_instruction", "reference_instruction_ur", "heading", "heading_ur", "short_instructions", "short_instructions_ur", "receipt_instructions", "receipt_instructions_ur", "payment_help_copy", "payment_help_copy_ur", "status_copy", "status_copy_ur", "updated_at"];

async function paymentReviewSnapshot(row: Record<string, unknown>): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(paymentReviewColumns.map((column) => row[column] ?? null)));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function paymentBeneficiaryReviewPageHtml(csrfToken: string): string {
  const csrf = JSON.stringify(csrfToken);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment Verification | Get Free Seeds</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#1b2a22}article{border:1px solid #ccd5cc;border-radius:10px;padding:1rem;margin:1rem 0}label{display:block;margin:.7rem 0}input,button{font:inherit;padding:.5rem}input[type=text]{width:min(100%,32rem)}button{cursor:pointer}.blocked{color:#8a5a00}.ok{color:#176b36}.error{color:#a40019}.muted{color:#59635a}</style></head><body><nav><a href="/">Admin home</a> | <a href="/payment-settings">Payment Settings</a></nav><h1>One-time beneficiary verification</h1><p>Review an authenticated provider/bank record and compare its exact Garden Shop beneficiary to the currently configured QR destination in Payment Settings. Owner confirmation alone is not sufficient. Never paste account numbers, customer data, credentials, or document contents here; use only an opaque provider record reference.</p><p>Submitting records one approval for the unchanged QR hash and enables that method only if its current EN/UR instructions and private QR integrity also pass. Recipient or QR changes revoke the approval automatically.</p><div id="methods">Loading payment methods...</div><script>
const csrf=${csrf};const labels={JAZZCASH:'JazzCash',EASYPAISA:'Easypaisa',BANK_TRANSFER:'Bank Alfalah'};const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(){
  const r=await fetch('/api/payment-methods',{cache:'no-store'});const d=await r.json();if(!r.ok)throw new Error(d.error||'Payment configuration unavailable');
  const methods=d.paymentMethods||[];const root=document.querySelector('#methods');
  root.innerHTML=methods.map(m=>'<article data-method="'+esc(m.method)+'"><h2>'+esc(labels[m.method])+'</h2><p>'+esc(m.recipientName)+' / '+esc(m.tillId)+'</p><p class="muted">QR SHA-256: '+esc(m.qrSha256)+'</p>'+(m.qrR2Key?'<img width="240" src="/api/payment-methods/'+encodeURIComponent(m.method)+'/qr" alt="Private QR for independent beneficiary review">':'')+'<p>'+(m.qrDeliveryStatus==='READY'?'Beneficiary already approved.':'Independent evidence required.')+'</p>'+(m.qrDeliveryStatus==='READY'?'':'<label>Opaque provider record reference<input type="text" maxlength="128" data-evidence-ref autocomplete="off"></label><label><input type="checkbox" data-confirm> I reviewed an authenticated provider record and confirmed this exact recipient and QR beneficiary match Garden Shop.</label><button type="button" data-approve '+(!m.qrR2Key||!m.qrSha256||!m.reviewSnapshot?'disabled':'')+'>Approve and enable this method</button>')+'<p data-result aria-live="polite"></p></article>').join('')||'<p>No payment methods are configured.</p>';
  for(const card of root.querySelectorAll('article[data-method]')){
    const button=card.querySelector('[data-approve]');if(!button)continue;
    const reviewed=methods.find(m=>m.method===card.dataset.method);
    button.onclick=async()=>{
      const result=card.querySelector('[data-result]');const evidenceRef=card.querySelector('[data-evidence-ref]').value.trim();
      if(!card.querySelector('[data-confirm]').checked){result.className='error';result.textContent='Confirm independent provider verification before approval.';return}
      button.disabled=true;
      try{
        const response=await fetch('/api/payment-methods/'+encodeURIComponent(card.dataset.method)+'/beneficiary-approval',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({evidenceRef,confirmed:true,reviewSnapshot:reviewed.reviewSnapshot})});
        const data=await response.json();if(!response.ok)throw new Error(data.error||'Approval failed');
        await load();
      }catch(error){result.className='error';result.textContent=(error instanceof Error?error.message:'Approval failed')+'. Reload and review the current destination before retrying.';card.querySelector('[data-confirm]').checked=false}
      finally{button.disabled=false}
    }
  }
}
load().catch(error=>document.querySelector('#methods').textContent=error.message||'Payment configuration unavailable');
</script></body></html>`;
}

function analyticsPageHtml(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Inbound Analytics | Get Free Seeds</title><style>body{font:15px/1.45 system-ui,sans-serif;max-width:1250px;margin:2rem auto;padding:0 1rem;color:#172018}.top{display:flex;justify-content:space-between;gap:1rem;align-items:start}.top h1{margin-bottom:.25rem}.muted{color:#59635a}.controls,.card{border:1px solid #ccd5cc;border-radius:10px;padding:1rem;margin:1rem 0;background:#fff}.controls{display:flex;flex-wrap:wrap;gap:.7rem;align-items:end}.controls label{display:flex;flex-direction:column;gap:.25rem;font-size:.8rem;font-weight:700}.controls input,.controls select,.controls button{font:inherit;padding:.45rem}.controls button{cursor:pointer}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:.7rem}.metric{border:1px solid #d9dfd9;border-radius:8px;padding:.8rem}.metric strong{display:block;font-size:1.55rem;color:#174d31}.metric span{color:#59635a;font-size:.82rem}.error{color:#a40019}.ok{color:#176b36}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #d9dfd9;padding:.5rem;text-align:left}code{font-size:.8em}nav a{color:#174d31;font-weight:700;text-decoration:none}@media(max-width:700px){.top{display:block}.controls label{width:100%}}</style></head><body><header class="top"><div><p class="muted">Protected operations console</p><h1>Inbound analytics & abandoned checkouts</h1><p class="muted">Read-only, privacy-safe aggregates. No sends, resends, payment changes, or customer identifiers.</p><nav><a href="/">Admin home</a> · <a href="/orders">Orders</a> · <a href="/analytics">Analytics</a></nav></div><p><a id="csv" href="#">Download summary CSV</a></p></header><form id="controls" class="controls"><label>From<input name="from" type="date" required></label><label>To<input name="to" type="date" required></label><label>Checkout status<select name="status"><option>ALL</option><option>PRE_ORDER</option><option>POST_ORDER</option><option>ADVANCE_PENDING</option><option>COD_CONFIRMED</option><option>ACTIVE</option></select></label><button>Refresh</button><button id="today" type="button">Today</button><button id="yesterday" type="button">Yesterday</button><button id="last7" type="button">Last 7 days</button><span id="status" class="muted" role="status"></span></form><section id="metrics" class="grid"></section><section class="card"><h2>Daily inbound events</h2><p class="muted">MESSAGE=text/other inbound, INTERACTIVE=button/list/Flow, MEDIA=media. STATUS callbacks are shown separately and excluded from customer inbound.</p><div id="daily"></div></section><section class="card"><h2>Abandoned checkout classification</h2><p class="muted">A 24-hour inactivity threshold is used. Advance-pending is deliberately separate and is never labelled abandoned.</p><div id="abandoned"></div></section><section class="card"><h2>Definitions and read cost</h2><ul id="definitions"></ul><div id="costs"></div></section><script>
const form=document.querySelector('#controls'),status=document.querySelector('#status'),metrics=document.querySelector('#metrics'),daily=document.querySelector('#daily'),abandoned=document.querySelector('#abandoned'),definitions=document.querySelector('#definitions'),costs=document.querySelector('#costs'),csv=document.querySelector('#csv');const reliability=document.createElement('section');reliability.className='card';reliability.innerHTML='<h2>WhatsApp reliability</h2><div class="grid"></div><div class="reliability-details"></div>';metrics.after(reliability);
const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
for(const [container,label] of [[daily,'Daily inbound events table'],[abandoned,'Abandoned checkout classification table']]){container.style.maxWidth='100%';container.style.overflowX='auto';container.style.overflowY='hidden';container.style.webkitOverflowScrolling='touch';container.style.touchAction='pan-x';container.style.overscrollBehaviorInline='contain';container.tabIndex=0;container.setAttribute('role','region');container.setAttribute('aria-label',label)}
const iso=(d)=>d.toISOString().slice(0,10);const today=new Date();const prior=new Date(today);prior.setUTCDate(prior.getUTCDate()-6);form.elements.from.value=iso(prior);form.elements.to.value=iso(today);
const params=()=>new URLSearchParams(new FormData(form));
function card(label,value,note){return '<article class="metric"><span>'+esc(label)+'</span><strong>'+esc(Number(value||0).toLocaleString('en-PK'))+'</strong><span>'+esc(note)+'</span></article>'}
function render(data){const i=data.inbound,o=data.orders,a=data.abandonment,r=data.reminders;metrics.innerHTML=[card('Customer inbound',i.customerMessages,'distinct non-status events'),card('Unique contacts',i.uniqueContacts,'SNAPSHOT estimate'),card('New conversations',i.newConversations,'SNAPSHOT estimate'),card('Returning contacts',i.returningContacts,'SNAPSHOT estimate'),card('Submitted orders',o.submitted,'created in UTC window'),card('PAID / fulfilled',o.paidOrFulfilled,'lifecycle state; not conversion'),card('Orders / inbound messages',o.conversionPct+'%','submitted ÷ inbound; not unique-lead conversion'),card('Advance pending',o.advancePending,'lifecycle snapshot; not abandoned'),card('COD confirmed',o.codConfirmed,'lifecycle snapshot; may overlap paid'),card('+15 SENT/provider accepted',r.available?r.sent15:'Unavailable','status SENT'),card('+15 DELIVERED',r.available?r.delivered15:'Unavailable','status DELIVERED'),card('+15 READ',r.available?r.read15:'Unavailable','status READ'),card('+210 SENT/provider accepted',r.available?r.sent210:'Unavailable','status SENT'),card('+210 DELIVERED',r.available?r.delivered210:'Unavailable','status DELIVERED'),card('+210 READ',r.available?r.read210:'Unavailable','status READ')].join('');daily.innerHTML='<table><thead><tr><th>Date (UTC)</th><th>Inbound</th><th>Text</th><th>Interactive</th><th>Media</th><th>Status callbacks</th></tr></thead><tbody>'+i.daily.map(x=>'<tr><td>'+esc(x.day)+'</td><td>'+x.customerMessages+'</td><td>'+x.textMessages+'</td><td>'+x.interactiveMessages+'</td><td>'+x.mediaMessages+'</td><td>'+x.statusCallbacks+'</td></tr>').join('')+'</tbody></table>';abandoned.innerHTML='<p class="muted">Lifecycle snapshots overlap by design; rows are not mutually exclusive. A same-day zero is not proof of zero drop-off because historical stage transitions are unavailable.</p><table><thead><tr><th>Class</th><th>Count</th><th>Meaning</th></tr></thead><tbody>'+a.filtered.map(x=>'<tr><td>'+esc(x.status)+'</td><td>'+x.count+'</td><td>'+esc({PRE_ORDER:'Started but never submitted an order',POST_ORDER:'Order/payment choice sent with no method and inactive',ADVANCE_PENDING:'Advance selected but unpaid/review',COD_CONFIRMED:'COD pending/collection/paid',ACTIVE:'Still active within 24 hours'}[x.status])+'</td></tr>').join('')+'</tbody></table>';definitions.innerHTML=data.definitions.map(x=>'<li>'+esc(x)+'</li>').join('');costs.innerHTML='<p class="muted">Date windows and daily buckets are UTC (Pakistan local time is UTC+5). Measured D1 rows_read metadata by query (0 means the provider did not return metadata):</p><ul>'+data.queryCosts.map(x=>'<li><code>'+esc(x.query)+'</code>: '+x.rowsRead+' rows</li>').join('')+'</ul>';csv.href='/api/analytics/export?'+params()}
const renderLegacyAnalytics=render;render=function(data){renderLegacyAnalytics(data);const w=data.whatsappReliability,grid=reliability.querySelector('.grid'),details=reliability.querySelector('.reliability-details');if(!w.available){grid.innerHTML='';details.textContent='Unavailable: migration 0052 WhatsApp accounting schema is not present. Existing analytics remain available.';return}grid.innerHTML=[card('Received',w.received,'accounted inbound events'),card('Eligible',w.eligible,'accounting eligible flag'),card('Queued',w.queued,'initial response outbox backlog'),card('Accepted',w.accepted,'provider accepted; not delivered'),card('Delivered',w.delivered,'provider delivery status'),card('Read',w.read,'provider read status'),card('Failed',w.failed,'provider rejection outcomes'),card('Suppressed',w.suppressed,'policy suppression outcomes'),card('Unresolved',w.unresolved,'unresolved outcomes'),card('Response coverage',w.responseCoveragePct+'%','provider accepted ÷ received'),card('Duplicate response attempts',w.duplicateResponseAttempts,'excess attempts after first'),card('Latency p50 / p95',w.p50LatencyMs===null?'Unavailable':w.p50LatencyMs+' / '+w.p95LatencyMs+' ms','accepted responses only'),card('Queue backlog / DLQ',w.queueBacklog+' / '+w.deadLetter,'outbox jobs created in date window'),card('Active billing incidents',w.activeBillingIncidents,'unresolved incidents detected in window'),card('Reconciliation',w.reconciliation.classified+' / '+w.reconciliation.received,w.reconciliation.balanced?'balanced':'UNBALANCED')].join('');details.innerHTML='<h3>Exact suppression reasons</h3>'+(w.suppressionReasons.length?'<table><thead><tr><th>Reason code</th><th>Count</th></tr></thead><tbody>'+w.suppressionReasons.map(x=>'<tr><td>'+esc(x.reasonCode)+'</td><td>'+Number(x.count).toLocaleString('en-PK')+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No suppressed outcomes in this window.</p>')};
 const renderReliability=render;render=function(data){renderReliability(data);const w=data.whatsappReliability,grid=reliability.querySelector('.grid');if(!w.available)return;grid.insertAdjacentHTML('beforeend',card('Duplicate accepted responses',w.duplicateAcceptedResponses,'extra distinct provider-accepted initial replies'));for(const metric of grid.children)if(metric.firstElementChild?.textContent==='Response coverage'&&metric.lastElementChild)metric.lastElementChild.textContent='provider accepted ÷ eligible';let alert=reliability.querySelector('#billing-incident-alert');if(!alert){alert=document.createElement('p');alert.id='billing-incident-alert';alert.className='error';alert.setAttribute('role','alert');reliability.insertBefore(alert,grid)}alert.textContent=w.activeBillingIncidents?'Confirmed billable delivery triggered a WABA-wide WhatsApp send pause; the affected recipient is also blocked. No paid fallback or automatic resumption; review the incident. Order, payment, COD and fulfillment processing continue.':'';alert.hidden=!w.activeBillingIncidents};
 const renderLeadEvents=render;render=function(data){renderLeadEvents(data);const w=data.whatsappReliability,grid=reliability.querySelector('.grid');if(!w.available)return;grid.insertAdjacentHTML('afterbegin',card('Inbound events',w.inboundEvents,'unique provider message IDs'));grid.insertAdjacentHTML('beforeend',card('Failed inbound events',w.failedEvents,'provider failures')+card('Suppressed inbound events',w.suppressedEvents,'free-only/policy blocks')+card('Unresolved inbound events',w.unresolvedEvents,'reason-coded pending events'));for(const metric of grid.children)if(metric.firstElementChild?.textContent==='Received'&&metric.lastElementChild){metric.firstElementChild.textContent='Unique leads';metric.lastElementChild.textContent='distinct recipient hashes'} };
 async function load(){status.textContent='Loading…';try{const response=await fetch('/api/analytics?'+params(),{cache:'no-store'});const data=await response.json();if(!response.ok)throw new Error(data.error||'Analytics unavailable');render(data);status.className='ok';status.textContent='Read-only aggregate loaded'}catch(error){status.className='error';status.textContent=error instanceof Error?error.message:'Analytics unavailable'}}
form.onsubmit=(event)=>{event.preventDefault();load()};const setRange=(daysBack)=>{const end=new Date();const start=new Date(end);start.setUTCDate(start.getUTCDate()-daysBack);form.elements.from.value=iso(start);form.elements.to.value=iso(end);load()};document.querySelector('#today').onclick=()=>setRange(0);document.querySelector('#yesterday').onclick=()=>{const end=new Date();end.setUTCDate(end.getUTCDate()-1);form.elements.from.value=iso(end);form.elements.to.value=iso(end);load()};document.querySelector('#last7').onclick=()=>setRange(6);load();
</script></body></html>`;
}

function adminHomePageHtml(): string {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin Home | Get Free Seeds</title><style>
:root{color-scheme:light;--ink:#17231c;--muted:#657269;--line:#dbe3dc;--paper:#fff;--wash:#edf2ed;--green:#174d31;--green-2:#dcecdf;--amber:#8a5b00;--shadow:0 12px 32px rgba(23,35,28,.08)}*{box-sizing:border-box}body{margin:0;background:var(--wash);color:var(--ink);font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.shell{max-width:1320px;margin:auto;padding:clamp(18px,4vw,42px)}.top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:28px}.eyebrow{color:var(--green);font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}.top h1{font:700 clamp(32px,5vw,54px)/1 Georgia,serif;margin:7px 0 10px}.top p{max-width:650px;color:var(--muted);margin:0}.status{border:1px solid var(--line);border-radius:14px;background:var(--paper);padding:14px 16px;min-width:220px;box-shadow:var(--shadow)}.status strong{display:block;color:var(--green)}.status span{display:block;color:var(--muted);font-size:13px;margin-top:3px}.hero{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(260px,1fr);gap:16px;margin-bottom:30px}.hero-card,.notice,.module{border:1px solid var(--line);border-radius:16px;background:var(--paper);box-shadow:var(--shadow)}.hero-card{padding:clamp(22px,4vw,38px);background:linear-gradient(135deg,#174d31,#286a48);color:#fff}.hero-card h2{font:700 clamp(25px,3vw,38px)/1.1 Georgia,serif;margin:0 0 12px}.hero-card p{max-width:620px;color:#e7f2e9;margin:0 0 22px}.button{display:inline-block;border-radius:9px;padding:10px 15px;background:#fff;color:var(--green);font-weight:800;text-decoration:none}.notice{padding:22px}.notice h2{font-size:18px;margin:0 0 8px}.notice p{color:var(--muted);margin:0}.section-title{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 12px}.section-title h2{font:700 25px Georgia,serif;margin:0}.section-title span{color:var(--muted);font-size:13px}.modules{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.module{display:block;padding:18px;text-decoration:none;color:inherit;transition:transform .15s ease,box-shadow .15s ease}.module:hover,.module:focus-visible{transform:translateY(-2px);box-shadow:0 16px 36px rgba(23,35,28,.12);outline:2px solid var(--green);outline-offset:2px}.module strong{display:block;color:var(--green);font-size:16px}.module span{display:block;color:var(--muted);font-size:13px;margin-top:5px}.footer{margin-top:28px;color:var(--muted);font-size:12px}@media(max-width:950px){.modules{grid-template-columns:repeat(2,minmax(0,1fr))}.hero{grid-template-columns:1fr}}@media(max-width:560px){.shell{padding:16px}.top{display:block}.status{margin-top:18px;min-width:0}.modules{grid-template-columns:1fr}.hero-card,.notice,.module{border-radius:12px}.section-title{display:block}.section-title span{display:block;margin-top:4px}}
</style></head><body><main class="shell"><header class="top"><div><div class="eyebrow">Protected operations console</div><h1>Get Free Seeds Admin</h1><p>Payment review, fulfillment, WhatsApp operations and read-only performance insights in one protected workspace.</p></div><div class="status"><strong>Admin workspace</strong><span>Access-controlled · changes require confirmation</span></div></header><section class="hero"><article class="hero-card"><h2>Keep every order moving.</h2><p>Start with Orders for payment review and fulfillment. Use Analytics and Conversations for privacy-safe operational context.</p><a class="button" href="/orders">Open Orders &amp; Fulfillment</a></article><aside class="notice"><h2>Protected workspace</h2><p>Customer data is available only inside authorized modules. This home page performs no data reads and exposes no private records.</p></aside></section><section aria-labelledby="operations-title"><div class="section-title"><h2 id="operations-title">Operations</h2><span>Authorized modules</span></div><div class="modules"><a class="module" href="/orders"><strong>Orders &amp; Fulfillment</strong><span>Review payments, COD and dispatch queues.</span></a><a class="module" href="/payments/verify"><strong>Confirm Received Payments</strong><span>Tick the payments on your statement and mark them paid.</span></a><a class="module" href="/payments/historical"><strong>Historical Orders</strong><span>Owner confirmation of past payment, dispatch and delivery.</span></a><a class="module" href="/cod-sync"><strong>COD Sync</strong><span>Daily received-money synchronisation from the dispatch workbook.</span></a><a class="module" href="/postal"><strong>Postal Tracking</strong><span>Record what the Pakistan Post page shows for each parcel.</span></a><a class="module" href="/lead-analytics"><strong>Lead Analytics</strong><span>Order-form funnel, delivery, drop-off and reminder results.</span></a><a class="module" href="/analytics"><strong>Inbound Analytics</strong><span>Read-only funnel and recovery aggregates.</span></a><a class="module" href="/messaging"><strong>Messaging</strong><span>Free-window labels, quota and PAID BLOCKED queue.</span></a><a class="module" href="/responses"><strong>Intelligent Responses</strong><span>Approved voice and text answers, questions and staff review.</span></a><a class="module" href="/conversations"><strong>Conversations</strong><span>Privacy-safe WhatsApp conversation viewer.</span></a><a class="module" href="/payment-settings"><strong>Payment Settings</strong><span>Review configured payment methods.</span></a><a class="module" href="/cod-settings"><strong>COD Settings</strong><span>Review controlled COD policy state.</span></a><a class="module" href="/payment-beneficiary-review"><strong>Payment Verification</strong><span>Review beneficiary and payment controls.</span></a><a class="module" href="/whatsapp-content"><strong>WhatsApp Content</strong><span>Manage approved EN/UR content workflows.</span></a><a class="module" href="/payment-reminders"><strong>Payment Reminders</strong><span>Review recovery templates and delivery state.</span></a><a class="module" href="/catalog"><strong>Catalog &amp; Delivery</strong><span>Review products and province rates.</span></a><a class="module" href="/tariff"><strong>Tariff Management</strong><span>Review authoritative quote inputs.</span></a><a class="module" href="/meta-activation"><strong>Meta Activation</strong><span>Status and controlled activation tools.</span></a><a class="module" href="/test-controls"><strong>Test Controls</strong><span>Authorized operational diagnostics.</span></a></div></section><p class="footer">Get Free Seeds · Protected operations console · No public customer actions are available here.</p></main></body></html>`;
  return html.replace('<a class="module" href="/payment-settings">', '<a class="module" href="/cancellations"><strong>Cancellation Analytics</strong><span>Offer/order stages, reasons and optional feedback.</span></a><a class="module" href="/payment-settings">');
}

app.get("/", (c) => c.html(adminHomePageHtml()));

app.get("/analytics", (c) => c.html(analyticsPageHtml()));
app.get("/lead-analytics", async (c) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  const query = leadQuery(c.req.query("days"), c.req.query("spend"));
  try {
    if (!c.env.DB) throw new Error("NO_DATABASE");
    return c.html(leadAnalyticsPageHtml(await readLeadAnalytics(c.env.DB, query), query));
  } catch {
    // eslint-disable-next-line no-console -- must be visible; no customer data
    console.error("LEAD_ANALYTICS_UNAVAILABLE");
    return c.html(leadAnalyticsPageHtml(undefined, query), 503);
  }
});
app.get("/conversations", (c) => c.html(conversationsDashboardPageHtml()));
app.get("/cancellations", (c) => c.html(cancellationDashboardPageHtml()));

app.get("/api/cancellations", async (c) => {
  if (!c.env.DB) return c.json({ error: "CANCELLATION_ANALYTICS_UNAVAILABLE" }, 503);
  try {
    const filters = parseCancellationFilters({ from: c.req.query("from"), to: c.req.query("to"), stage: c.req.query("stage"), reason: c.req.query("reason") });
    return c.json(await readCancellationReport(c.env.DB, filters), 200, { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  } catch (error) {
    if (error instanceof CancellationInputError) return c.json({ error: error.message }, 400);
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "CANCELLATION_ANALYTICS_UNAVAILABLE");
    throw error;
  }
});

async function conversationsResponse(c: AdminContext, detailId?: string) {
  if (!c.env.DB) return c.json({ error: "CONVERSATIONS_UNAVAILABLE" }, 503);
  try {
    if (detailId !== undefined) return c.json(await readConversation(c.env.DB, detailId), 200, { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    const result = await readConversations(c.env.DB, parseConversationFilters({ q: c.req.query("q"), state: c.req.query("state"), paymentStatus: c.req.query("paymentStatus"), form: c.req.query("form"), page: c.req.query("page"), pageSize: c.req.query("pageSize") }));
    return c.json(result, 200, { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  } catch (error) {
    if (error instanceof ConversationInputError) return c.json({ error: error.message }, error.message === "CONVERSATION_NOT_FOUND" ? 404 : 400);
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "CONVERSATIONS_UNAVAILABLE");
    throw error;
  }
}

app.get("/api/conversations", (c) => conversationsResponse(c));
app.get("/api/conversations/summary", async (c) => {
  if (!c.env.DB) return c.json({ error: "CONVERSATIONS_UNAVAILABLE" }, 503);
  try { return c.json(await readConversationSummary(c.env.DB), 200, { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }); }
  catch (error) { if (isD1QuotaError(error)) return d1QuotaResponse(c, "CONVERSATIONS_UNAVAILABLE"); throw error; }
});
app.get("/api/conversations/:id", (c) => conversationsResponse(c, c.req.param("id")));

async function analyticsResponse(c: AdminContext, exportResponse = false) {
  if (!c.env.DB) return c.json({ error: "ANALYTICS_UNAVAILABLE" }, 503);
  try {
    const filters = parseAnalyticsFilters({ from: c.req.query("from"), to: c.req.query("to"), status: c.req.query("status") });
    const result = await readInboundAnalytics(c.env.DB, filters);
    if (exportResponse) return new Response(analyticsCsv(result), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=\"inbound-analytics.csv\"", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    return c.json(result, 200, { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  } catch (error) {
    if (error instanceof AnalyticsInputError) return c.json({ error: error.message }, 400);
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "ANALYTICS_UNAVAILABLE");
    throw error;
  }
}

app.get("/api/analytics", (c) => analyticsResponse(c));
app.get("/api/analytics/export", (c) => analyticsResponse(c, true));

app.get("/api/attribution-report", async (c) => {
  if (!c.env.DB) return c.json({ error: "ATTRIBUTION_REPORT_UNAVAILABLE" }, 503);
  try {
    const filters = parseAnalyticsFilters({ from: c.req.query("from"), to: c.req.query("to") });
    return c.json(await readAttributionReport(c.env.DB, filters), 200, { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  } catch (error) {
    if (error instanceof AnalyticsInputError) return c.json({ error: error.message }, 400);
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "ATTRIBUTION_REPORT_UNAVAILABLE");
    throw error;
  }
});

app.get("/api/csrf", (c) => c.json({ csrfToken: issueCsrfToken(c) }));

app.get("/cod-settings", (c) => {
  const csrf = issueCsrfToken(c);
  return c.html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cash on Delivery</title></head><body><nav><a href="/">Admin home</a> | <a href="/orders">Orders</a></nav><h1>Cash on Delivery</h1><p>COD adds the collection fee once to the existing province-priced order. Confirmed orders stay COD_PENDING and TEST ONLY / DO NOT SHIP. COD is never marked paid at confirmation.</p><p id="status" role="status">Loading…</p><form id="form"><label><input name="enabled" type="checkbox"> Enable COD intake</label><p>COD collection fee: PKR <span id="fee">…</span></p><button>Save audited setting</button></form><h2>Price schedule</h2><p>V1: COD fee PKR 125, fertilizer PKR 250. V2: COD fee PKR 100, fertilizer PKR 350. Orders already quoted keep their price. Update ads and the business greeting before activating.</p><p id="schedule">Loading…</p><p><button type="button" data-version="V2">Activate V2</button> <button type="button" data-version="V1">Return to V1</button></p><script>
const csrf=${JSON.stringify(csrf)};const form=document.querySelector('#form'),status=document.querySelector('#status');let expectedRevision='',feePkr=0;
async function json(r){const d=await r.json();if(!r.ok)throw new Error(d.error||'Request failed');return d}
async function schedule(){const s=await json(await fetch('/api/price-schedule',{cache:'no-store'}));document.querySelector('#schedule').textContent='Active: '+s.version+' (COD fee PKR '+s.codFeePkr+', fertilizer PKR '+s.fertilizerPricePkr+')';return s}
for(const b of document.querySelectorAll('[data-version]'))b.onclick=async()=>{const version=b.dataset.version;if(prompt('Type ACTIVATE '+version+' to confirm')!=='ACTIVATE '+version)return;try{const s=await schedule();await json(await fetch('/api/price-schedule',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({version,confirmation:'ACTIVATE '+version,expectedRevision:s.revision})}));await load()}catch(error){status.textContent=error.message||'Activation failed'}};
async function load(){await schedule().catch(()=>{document.querySelector('#schedule').textContent='Unavailable'});const d=await json(await fetch('/api/cod-configuration',{cache:'no-store'}));expectedRevision=d.revision;form.elements.enabled.checked=d.enabled;feePkr=d.feePkr;document.querySelector('#fee').textContent=d.feePkr;status.textContent='COD intake is '+(d.enabled?'enabled in D1':'disabled in D1')+'; the Worker intake flag is separately controlled.'}
form.onsubmit=async(e)=>{e.preventDefault();if(form.elements.enabled.checked&&!confirm('Enable COD intake with the PKR '+feePkr+' fee? TEST ONLY / DO NOT SHIP remains enforced.'))return;const button=form.querySelector('button');button.disabled=true;try{await json(await fetch('/api/cod-configuration',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({enabled:form.elements.enabled.checked,feePkr,expectedRevision})}));await load()}catch(error){status.textContent=error.message||'Save failed'}finally{button.disabled=false}};load().catch(error=>{status.textContent=error.message||'Settings unavailable'});
</script></body></html>`);
});

app.get("/api/cod-configuration", async (c) => {
  if (!c.env.DB) return c.json({ error: "COD_CONFIGURATION_UNAVAILABLE" }, 503);
  try {
    const row = await c.env.DB.prepare("SELECT enabled,fee_pkr,collection_policy_hash,remittance_policy_hash,revision,updated_at FROM cod_configuration WHERE id='default'").first<{ enabled: number; fee_pkr: number; collection_policy_hash: string | null; remittance_policy_hash: string | null; revision: string; updated_at: string }>();
    if (!row) return c.json({ error: "COD_CONFIGURATION_MISSING" }, 503);
    return c.json({ enabled: Number(row.enabled) === 1, feePkr: Number(row.fee_pkr), collectionPolicyConfigured: Boolean(row.collection_policy_hash), remittancePolicyConfigured: Boolean(row.remittance_policy_hash), revision: row.revision, updatedAt: row.updated_at });
  } catch {
    return c.json({ error: "COD_MIGRATION_REQUIRED" }, 503);
  }
});

app.post("/api/cod-configuration", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "COD_CONFIGURATION_UNAVAILABLE" }, 503);
  let body: { enabled?: unknown; feePkr?: unknown; expectedRevision?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (typeof body.enabled !== "boolean" || !isScheduledCodFee(Number(body.feePkr))) return c.json({ error: "COD_CONFIGURATION_INVALID" }, 400);
  if (typeof body.expectedRevision !== "string" || !body.expectedRevision) return c.json({ error: "COD_CONFIGURATION_CONFLICT" }, 409);
  const previous = await c.env.DB.prepare("SELECT fee_pkr,revision,collection_policy_hash,remittance_policy_hash FROM cod_configuration WHERE id='default'").first<{ fee_pkr: number; revision: string; collection_policy_hash: string | null; remittance_policy_hash: string | null }>();
  if (!previous) return c.json({ error: "COD_CONFIGURATION_MISSING" }, 503);
  if (Number(body.feePkr) !== Number(previous.fee_pkr)) return c.json({ error: "COD_CONFIGURATION_INVALID" }, 400);
  if (body.expectedRevision !== previous.revision) return c.json({ error: "COD_CONFIGURATION_CONFLICT" }, 409);
  // Basic COD checkout records an audited intake toggle and the fixed fee only.
  // Optional cash evidence/reconciliation remains a separate financial operation.
  const collectionHash = previous.collection_policy_hash;
  const remittanceHash = previous.remittance_policy_hash;
  const now = new Date().toISOString();
  const revision = crypto.randomUUID();
  try {
    const results = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE cod_configuration SET enabled=?,fee_pkr=?,collection_policy_hash=?,remittance_policy_hash=?,updated_by=?,updated_at=?,revision=? WHERE id='default' AND revision=?").bind(body.enabled ? 1 : 0, Number(body.feePkr), collectionHash, remittanceHash, c.env.ADMIN_EMAIL, now, revision, body.expectedRevision),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM cod_configuration WHERE id='default' AND revision=?)").bind(revision, "COD_CONFIGURATION_UPDATED", "ADMIN", c.env.ADMIN_EMAIL, "COD_CONFIGURATION", "default", crypto.randomUUID(), JSON.stringify({ enabled: body.enabled, feePkr: Number(body.feePkr), collectionPolicyHash: collectionHash, remittancePolicyHash: remittanceHash }), now, revision)
    ]);
    if (Number(results[0].meta?.changes ?? 0) < 1 || Number(results[1].meta?.changes ?? 0) < 1) return c.json({ error: "COD_CONFIGURATION_CONFLICT" }, 409);
    return c.json({ ok: true, enabled: body.enabled, feePkr: Number(body.feePkr), collectionPolicyConfigured: Boolean(collectionHash), remittancePolicyConfigured: Boolean(remittanceHash), revision });
  } catch {
    return c.json({ error: "COD_MIGRATION_REQUIRED" }, 503);
  }
});

async function reconcileCodEvidence(c: AdminContext, kind: "collection" | "remittance") {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "COD_RECONCILIATION_UNAVAILABLE" }, 503);
  if (!c.env.COD_REFERENCE_HMAC_KEY?.trim() || c.env.COD_REFERENCE_HMAC_KEY.trim().length < 32) return c.json({ error: "COD_REFERENCE_HMAC_KEY_REQUIRED" }, 503);
  let body: { confirmation?: unknown; amountPkr?: unknown; evidenceReference?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const orderId = c.req.param("id");
  const current = await c.env.DB.prepare("SELECT o.order_number,o.state,o.archived_at,o.total_payable,cod.base_amount_pkr,cod.status,cod.quoted_total_pkr,cod.collection_ref_hmac,cod.collection_amount_pkr,cod.remittance_ref_hmac,cod.remittance_amount_pkr,cod.policy_revision,cod.collection_policy_hash,cod.remittance_policy_hash,cod.test_hold FROM orders o JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=?").bind(orderId).first<{ order_number: string; state: string; archived_at: string | null; total_payable: number; base_amount_pkr: number; status: string; quoted_total_pkr: number; collection_ref_hmac: string | null; collection_amount_pkr: number | null; remittance_ref_hmac: string | null; remittance_amount_pkr: number | null; policy_revision: string | null; collection_policy_hash: string | null; remittance_policy_hash: string | null; test_hold: number }>();
  if (!current) return c.json({ error: "COD_ORDER_NOT_FOUND" }, 404);
  if (current.order_number === "FS-261019-000001") return c.json({ error: "FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED" }, 409);
  if (Number(current.test_hold) !== 0) return c.json({ error: "COD_TEST_HOLD_DO_NOT_SHIP" }, 409);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const isCollection = kind === "collection";
  const referenceColumn = isCollection ? "collection_ref_hmac" : "remittance_ref_hmac";
  const amountColumn = isCollection ? "collection_amount_pkr" : "remittance_amount_pkr";
  const actorColumn = isCollection ? "collection_actor" : "remittance_actor";
  const timeColumn = isCollection ? "collection_at" : "remittance_at";
  const action = isCollection ? "COD_COLLECTION_RECONCILED" : "COD_REMITTANCE_RECONCILED";
  if (current.archived_at) return c.json({ error: "COD_ORDER_NOT_PENDING" }, 409);
  if (!current.policy_revision || current.policy_revision === "unconfigured" || !/^[a-f0-9]{64}$/.test(current.collection_policy_hash ?? "") || !/^[a-f0-9]{64}$/.test(current.remittance_policy_hash ?? "")) return c.json({ error: "COD_POLICY_SNAPSHOT_REQUIRED" }, 409);
  if (!Number.isSafeInteger(body.amountPkr) || Number(body.amountPkr) !== Number(current.quoted_total_pkr) || Number(current.total_payable) !== Number(current.base_amount_pkr)) return c.json({ error: kind === "collection" ? "COD_COLLECTION_AMOUNT_MISMATCH" : "COD_REMITTANCE_AMOUNT_MISMATCH" }, 409);
  const reference = normalizeCodEvidenceReference(body.evidenceReference);
  if (!reference) return c.json({ error: "COD_EVIDENCE_REFERENCE_INVALID" }, 400);
  const evidenceHash = await codReferenceHmac(reference, c.env.COD_REFERENCE_HMAC_KEY);
  const existingHash = isCollection ? current.collection_ref_hmac : current.remittance_ref_hmac;
  const existingAmount = isCollection ? current.collection_amount_pkr : current.remittance_amount_pkr;
  if (existingHash) return existingHash === evidenceHash && Number(existingAmount) === Number(body.amountPkr) ? c.json({ ok: true, alreadyRecorded: true, status: current.status }) : c.json({ error: "COD_EVIDENCE_ALREADY_RECORDED" }, 409);
  if (current.status !== "COLLECTION_PENDING" || current.state !== "COLLECTION_PENDING") return c.json({ error: "COD_ORDER_NOT_READY_FOR_COLLECTION_RECONCILIATION" }, 409);
  const now = new Date().toISOString();
  // Every later write is gated by the preceding winner, within the same D1 transaction.
  let result: D1Result[];
  try {
    result = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE cod_order_details SET ${referenceColumn}=?,${amountColumn}=?,${actorColumn}=?,${timeColumn}=?,updated_at=? WHERE order_id=? AND status='COLLECTION_PENDING' AND test_hold=0 AND ${referenceColumn} IS NULL AND quoted_total_pkr=? AND policy_revision=? AND collection_policy_hash=? AND remittance_policy_hash=? AND EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=cod_order_details.order_id AND o.archived_at IS NULL AND o.state='COLLECTION_PENDING' AND o.payment_status='COD_PENDING' AND o.total_payable=cod_order_details.base_amount_pkr AND p.review_state='COD_PENDING' AND p.approved_amount IS NULL AND p.expected_amount=cod_order_details.base_amount_pkr AND p.method IS NULL)`).bind(evidenceHash, Number(body.amountPkr), c.env.ADMIN_EMAIL, now, now, orderId, current.quoted_total_pkr, current.policy_revision, current.collection_policy_hash, current.remittance_policy_hash),
      c.env.DB.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,json_object('orderId',order_id,'amountPkr',${amountColumn},'evidenceReferenceHmac',${referenceColumn},'policyRevision',policy_revision),? FROM cod_order_details WHERE order_id=? AND changes()=1`).bind(`cod_${kind}_${orderId}`, action, "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), now, orderId),
      c.env.DB.prepare("UPDATE cod_order_details SET status='PAID',updated_at=? WHERE order_id=? AND changes()=1 AND status='COLLECTION_PENDING' AND test_hold=0 AND collection_ref_hmac IS NOT NULL AND collection_amount_pkr=quoted_total_pkr AND remittance_ref_hmac IS NOT NULL AND remittance_amount_pkr=quoted_total_pkr").bind(now, orderId),
      c.env.DB.prepare("UPDATE payments SET review_state='COD_PAID',approved_amount=?,approved_by=?,approved_at=?,updated_at=? WHERE order_id=? AND changes()=1 AND review_state='COD_PENDING' AND approved_amount IS NULL AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=payments.order_id AND cod.status='PAID')").bind(current.quoted_total_pkr, c.env.ADMIN_EMAIL, now, now, orderId),
      c.env.DB.prepare("UPDATE orders SET state='PAID',payment_status='PAID',updated_at=? WHERE id=? AND changes()=1 AND state='COLLECTION_PENDING' AND payment_status='COD_PENDING' AND total_payable=? AND archived_at IS NULL AND EXISTS(SELECT 1 FROM cod_order_details cod JOIN payments p ON p.order_id=cod.order_id WHERE cod.order_id=orders.id AND cod.status='PAID' AND p.review_state='COD_PAID' AND p.approved_amount=cod.quoted_total_pkr)").bind(now, orderId, current.base_amount_pkr),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,json_object('orderId',cod.order_id,'amountPkr',cod.quoted_total_pkr,'collectionReferenceHmac',cod.collection_ref_hmac,'remittanceReferenceHmac',cod.remittance_ref_hmac,'policyRevision',cod.policy_revision),? FROM cod_order_details cod JOIN orders o ON o.id=cod.order_id WHERE o.id=? AND changes()=1 AND o.state='PAID' AND o.payment_status='PAID' AND cod.status='PAID' AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_amount_pkr=cod.quoted_total_pkr").bind(`cod_paid_${orderId}`, "COD_PAYMENT_RECONCILED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), now, orderId)
    ]);
  } catch {
    return c.json({ error: "COD_RECONCILIATION_FAILED" }, 409);
  }
  if (Number(result[0].meta?.changes ?? 0) < 1 || Number(result[1].meta?.changes ?? 0) < 1) return c.json({ error: "COD_RECONCILIATION_STALE" }, 409);
  return c.json({ ok: true, recorded: true, paid: Number(result[4].meta?.changes ?? 0) >= 1, status: Number(result[4].meta?.changes ?? 0) >= 1 ? "PAID" : "COLLECTION_PENDING" });
}

async function markCodPaymentReceived(c: AdminContext) {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "COD_RECONCILIATION_UNAVAILABLE" }, 503);
  const hmacKey = c.env.COD_REFERENCE_HMAC_KEY?.trim();
  if (!hmacKey || hmacKey.length < 32) return c.json({ error: "COD_REFERENCE_HMAC_KEY_REQUIRED" }, 503);
  let body: { confirmation?: unknown; amountPkr?: unknown; moNumber?: unknown; confirmed?: unknown; collectedAmountPkr?: unknown; commissionPkr?: unknown; otherDeductionsPkr?: unknown; otherDeductionsReason?: unknown; trackingNumber?: unknown; evidenceReference?: unknown; basisReviewNote?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const orderId = c.req.param("id");
  const current = await c.env.DB.prepare("SELECT o.order_number,o.state,o.payment_status,o.archived_at,o.total_payable,cod.base_amount_pkr,cod.status,cod.quoted_total_pkr,cod.cod_fee_pkr,cod.test_hold,p.expected_amount,p.review_state,mo.mo_reference_hmac,mo.mo_amount_pkr,mo.received_at AS mo_received_at FROM orders o JOIN payments p ON p.order_id=o.id JOIN cod_order_details cod ON cod.order_id=o.id LEFT JOIN cod_mo_receipts mo ON mo.order_id=o.id WHERE o.id=?").bind(orderId).first<{ order_number: string; state: string; payment_status: string; archived_at: string | null; total_payable: number; base_amount_pkr: number; status: string; quoted_total_pkr: number; cod_fee_pkr: number; test_hold: number; expected_amount: number; review_state: string; mo_reference_hmac: string | null; mo_amount_pkr: number | null; mo_received_at: string | null }>();
  if (!current) return c.json({ error: "COD_ORDER_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const moNumber = normalizeCodEvidenceReference(body.moNumber);
  if (!moNumber) return c.json({ error: "COD_MO_NUMBER_REQUIRED" }, 400);
  const gross = Number(current.quoted_total_pkr);
  const received = Number(body.amountPkr);
  // A smaller money order is accepted only with its full breakdown (GFS-VP-MONEY-ORDER-SETTLEMENT-001).
  const net = received > 0 && received < gross && body.commissionPkr !== undefined;
  if (!Number.isSafeInteger(body.amountPkr) || (received !== gross && !net) || Number(current.total_payable) !== Number(current.base_amount_pkr) || Number(current.expected_amount) !== Number(current.base_amount_pkr)) return c.json({ error: "COD_MO_AMOUNT_MISMATCH" }, 409);
  if (body.confirmed !== true) return c.json({ error: "COD_PAYMENT_CONFIRMATION_REQUIRED" }, 400);
  if (current.order_number === "FS-261019-000001") return c.json({ error: "FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED" }, 409);
  if (Number(current.test_hold) !== 0) return c.json({ error: "COD_TEST_HOLD_DO_NOT_SHIP" }, 409);
  const moReferenceHmac = await codReferenceHmac(moNumber, hmacKey);
  if (current.state === "PAID" && current.payment_status === "PAID" && current.status === "PAID" && current.review_state === "COD_PAID") {
    return current.mo_reference_hmac === moReferenceHmac && Number(current.mo_amount_pkr) === Number(body.amountPkr)
      ? c.json({ ok: true, alreadyPaid: true, paymentStatus: "PAID", capiQueue: "UNCHANGED" })
      : c.json({ error: "COD_MO_ALREADY_RECORDED" }, 409);
  }
  if (current.mo_reference_hmac) return c.json({ error: "COD_MO_ALREADY_RECORDED" }, 409);
  if (current.archived_at || current.state !== "COLLECTION_PENDING" || current.status !== "COLLECTION_PENDING" || current.payment_status !== "COD_PENDING" || current.review_state !== "COD_PENDING") return c.json({ error: "COD_PAYMENT_NOT_READY" }, 409);
  const duplicateMo = await c.env.DB.prepare("SELECT 1 AS present FROM cod_mo_receipts WHERE mo_reference_hmac=? UNION ALL SELECT 1 AS present FROM cod_historical_mo_receipts WHERE mo_reference_hmac=? LIMIT 1").bind(moReferenceHmac, moReferenceHmac).first<{ present: number }>();
  if (duplicateMo) {
    const sameOrder = await c.env.DB.prepare("SELECT mo.mo_reference_hmac,mo.mo_amount_pkr,cod.status,o.state,o.payment_status FROM cod_mo_receipts mo JOIN cod_order_details cod ON cod.order_id=mo.order_id JOIN orders o ON o.id=mo.order_id WHERE mo.order_id=?").bind(orderId).first<{ mo_reference_hmac: string; mo_amount_pkr: number; status: string; state: string; payment_status: string }>();
    if (sameOrder) return sameOrder.mo_reference_hmac === moReferenceHmac && Number(sameOrder.mo_amount_pkr) === Number(body.amountPkr) && sameOrder.status === "PAID" && sameOrder.state === "PAID" && sameOrder.payment_status === "PAID"
      ? c.json({ ok: true, alreadyPaid: true, paymentStatus: "PAID", capiQueue: "UNCHANGED" })
      : c.json({ error: "COD_MO_ALREADY_RECORDED" }, 409);
    return c.json({ error: "COD_MO_ALREADY_USED" }, 409);
  }
  let settlement: { commission: number; other: number; reason: string | null; tariffVersion: string; tracking: string; evidenceHmac: string } | null = null;
  let basisReview: { note: string; candidatesPkr: number[] } | null = null;
  if (net) {
    const tariff = parsePostalTariff(c.env.POSTAL_TARIFF);
    if (!tariff) return c.json({ error: "COD_MO_TARIFF_REQUIRED" }, 409);
    if (body.collectedAmountPkr !== gross) return c.json({ error: "COD_COLLECTED_AMOUNT_MISMATCH" }, 409);
    const commission = Number(body.commissionPkr);
    const other = body.otherDeductionsPkr === undefined ? 0 : Number(body.otherDeductionsPkr);
    if (!Number.isSafeInteger(body.commissionPkr) || commission < 0 || !Number.isSafeInteger(other) || other < 0) return c.json({ error: "COD_DEDUCTION_INVALID" }, 400);
    const reason = other > 0 ? requiredReason(body.otherDeductionsReason) ?? null : null;
    if (other > 0 && (!reason || reason.length < 10 || reason.length > 300)) return c.json({ error: "COD_DEDUCTION_REASON_REQUIRED" }, 400);
    const expectedNet = gross - commission - other;
    if (received !== expectedNet) return c.json({ error: "COD_MO_UNEXPLAINED_SHORTFALL", message: `Nothing was recorded. The money order should be PKR ${expectedNet} for the deductions entered; it is PKR ${received}.`, expectedNetPkr: expectedNet, variancePkr: received - expectedNet }, 409);
    const tariffCommission = commissionFor(received, gross, tariff);
    if (tariffCommission === null) {
      // The basis is unsettled here, so the receipt decides between the two tariff readings, with a written note.
      const candidates = tariff.basis === "UNCONFIRMED" ? [...new Set((["MO_PRINCIPAL", "GROSS_COLLECTED"] as const).map((basis) => commissionFor(received, gross, { ...tariff, basis })).filter((value): value is number => value !== null))] : [];
      const note = requiredReason(body.basisReviewNote);
      if (!candidates.includes(commission) || !note || note.length < 10 || note.length > 300) return c.json({ error: "COD_COMMISSION_BASIS_UNCONFIRMED", message: candidates.length ? `Nothing was recorded. The commission basis for this amount is not confirmed. Enter the commission printed on the postal receipt (PKR ${candidates.join(" or ")}) and a review note of at least 10 characters.` : "Nothing was recorded. There is no tariff rate for this amount; ask the owner.", candidatesPkr: candidates }, 409);
      basisReview = { note, candidatesPkr: candidates };
    }
    if (!basisReview && tariffCommission !== commission) return c.json({ error: "COD_COMMISSION_NOT_TARIFF", message: `Nothing was recorded. The tariff commission for this money order is PKR ${tariffCommission}.`, tariffCommissionPkr: tariffCommission }, 409);
    const tracking = await assignedTrackingNumber(c.env.DB, orderId ?? "");
    const stated = typeof body.trackingNumber === "string" ? body.trackingNumber.trim().toUpperCase() : "";
    if (!tracking || stated !== tracking.trim().toUpperCase()) return c.json({ error: "COD_TRACKING_MISMATCH", message: "Nothing was recorded. The tracking number does not match this order." }, 409);
    const evidence = settlementEvidenceReference(body.evidenceReference);
    if (!evidence) return c.json({ error: "COD_EVIDENCE_REFERENCE_INVALID" }, 400);
    settlement = { commission, other, reason, tariffVersion: basisReview ? `${tariff.version}+BASIS_FROM_EVIDENCE` : tariff.version, tracking: tracking.trim(), evidenceHmac: await codReferenceHmac(evidence, hmacKey) };
  }
  let customer: { customer_id: string; ctwa_clid: string | null } | null = null;
  const eventEnabled = RELEASE_CAPI_TRANSMISSION_ENABLED && c.env.META_CAPI_ENABLED === "true";
  if (eventEnabled) {
    try { customer = await c.env.DB.prepare("SELECT c.id AS customer_id,ma.ctwa_clid FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN meta_attribution ma ON ma.order_id=o.id WHERE o.id=?").bind(orderId).first<{ customer_id: string; ctwa_clid: string | null }>(); } catch { return c.json({ error: "COD_CAPI_SOURCE_UNAVAILABLE" }, 503); }
    if (!customer) return c.json({ error: "COD_CAPI_SOURCE_UNAVAILABLE" }, 503);
  }
  const amount = gross;
  const settledBy = (quoted: string) => settlement ? "EXISTS(SELECT 1 FROM cod_mo_settlements s WHERE s.order_id=mo.order_id AND s.mo_amount_pkr=mo.mo_amount_pkr)" : `mo.mo_amount_pkr=${quoted}`;
  const now = new Date().toISOString();
  const event = eventEnabled ? createPurchaseEvent(current.order_number, approvedPurchaseValue(amount, amount), customer?.ctwa_clid ? { ctwaClid: customer.ctwa_clid } : undefined) : undefined;
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare("INSERT INTO cod_mo_receipts(order_id,mo_reference_hmac,mo_amount_pkr,operator_id,received_at) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM cod_mo_receipts WHERE mo_reference_hmac=?) AND EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=? AND o.state='COLLECTION_PENDING' AND o.payment_status='COD_PENDING' AND o.archived_at IS NULL AND o.total_payable=cod.base_amount_pkr AND cod.status='COLLECTION_PENDING' AND cod.test_hold=0 AND cod.quoted_total_pkr=? AND p.review_state='COD_PENDING' AND p.approved_amount IS NULL AND p.expected_amount=cod.base_amount_pkr)").bind(orderId, moReferenceHmac, received, c.env.ADMIN_EMAIL, now, moReferenceHmac, orderId, current.quoted_total_pkr),
    c.env.DB.prepare(`UPDATE cod_order_details SET status='PAID',updated_at=? WHERE order_id=? AND changes()=1 AND status='COLLECTION_PENDING' AND test_hold=0 AND EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod_order_details.order_id AND ${settledBy("cod_order_details.quoted_total_pkr")})`).bind(now, orderId),
    c.env.DB.prepare("UPDATE payments SET review_state='COD_PAID',approved_amount=?,approved_by=?,approved_at=?,updated_at=? WHERE order_id=? AND changes()=1 AND review_state='COD_PENDING' AND approved_amount IS NULL AND expected_amount=? AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=payments.order_id AND cod.status='PAID' AND cod.quoted_total_pkr=?)").bind(amount, c.env.ADMIN_EMAIL, now, now, orderId, current.base_amount_pkr, amount),
    c.env.DB.prepare(`UPDATE orders SET state='PAID',payment_status='PAID',updated_at=? WHERE id=? AND changes()=1 AND state='COLLECTION_PENDING' AND payment_status='COD_PENDING' AND total_payable=? AND EXISTS(SELECT 1 FROM payments p JOIN cod_order_details cod ON cod.order_id=p.order_id JOIN cod_mo_receipts mo ON mo.order_id=cod.order_id WHERE p.order_id=orders.id AND p.review_state='COD_PAID' AND p.approved_amount=cod.quoted_total_pkr AND cod.status='PAID' AND ${settledBy("cod.quoted_total_pkr")})`).bind(now, orderId, current.base_amount_pkr),
    c.env.DB.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,json_object('orderId',o.id,'amountPkr',cod.quoted_total_pkr,'moAmountPkr',mo.mo_amount_pkr,'settlementMode','PAKISTAN_POST_MO','moReferenceHmac',mo.mo_reference_hmac,'receivedAt',mo.received_at,'basisReview',json(?)),? FROM orders o JOIN cod_order_details cod ON cod.order_id=o.id JOIN cod_mo_receipts mo ON mo.order_id=cod.order_id WHERE o.id=? AND changes()=1 AND o.state='PAID' AND o.payment_status='PAID' AND cod.status='PAID' AND ${settledBy("cod.quoted_total_pkr")}`).bind(`cod_mo_paid_${orderId}`, "COD_MO_RECEIVED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), JSON.stringify(basisReview), now, orderId)
  ];
  if (settlement) statements.splice(1, 0, c.env.DB.prepare("INSERT INTO cod_mo_settlements(order_id,advance_amount_pkr,cod_fee_pkr,gross_payable_pkr,collected_amount_pkr,commission_pkr,other_deductions_pkr,other_deductions_reason,expected_net_pkr,mo_amount_pkr,variance_pkr,tariff_version,tracking_number,evidence_reference_hmac,operator_id,recorded_at) SELECT ?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,? WHERE changes()=1").bind(orderId, current.base_amount_pkr, current.cod_fee_pkr, gross, gross, settlement.commission, settlement.other, settlement.reason, received, received, settlement.tariffVersion, settlement.tracking, settlement.evidenceHmac, c.env.ADMIN_EMAIL, now));
  if (event && customer) {
    statements.push(c.env.DB.prepare("INSERT OR IGNORE INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? FROM orders o WHERE o.id=? AND changes()=1 AND o.state='PAID'").bind(crypto.randomUUID(), event.eventId, event.eventName, orderId, customer.customer_id, "PENDING", now, now, orderId));
    statements.push(c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,? FROM orders o WHERE o.id=? AND changes()=1 AND o.state='PAID'").bind(crypto.randomUUID(), event.eventId, "CAPI_PURCHASE", orderId, JSON.stringify(event), "PENDING", now, now, now, orderId));
  }
  let result: D1Result[];
  try { result = await c.env.DB.batch(statements); } catch (error) {
    if (error instanceof Error && /COD_MO_ALREADY_USED|cod_mo_reference_claims\.mo_reference_hmac/i.test(error.message)) return c.json({ error: "COD_MO_ALREADY_USED" }, 409);
    if (error instanceof Error && /cod_mo_receipts\.order_id/i.test(error.message)) return c.json({ error: "COD_MO_ALREADY_RECORDED" }, 409);
    if (error instanceof Error && /no such table: cod_mo_settlements/i.test(error.message)) return c.json({ error: "COD_MIGRATION_REQUIRED" }, 503);
    return c.json({ error: "COD_PAYMENT_CONFIRMATION_FAILED" }, 409);
  }
  if (Number(result[0].meta?.changes ?? 0) < 1) {
    const recorded = await c.env.DB.prepare("SELECT mo.mo_reference_hmac,mo.mo_amount_pkr,cod.status,o.state,o.payment_status FROM cod_mo_receipts mo JOIN cod_order_details cod ON cod.order_id=mo.order_id JOIN orders o ON o.id=mo.order_id WHERE mo.order_id=?").bind(orderId).first<{ mo_reference_hmac: string; mo_amount_pkr: number; status: string; state: string; payment_status: string }>();
    if (recorded) return recorded.mo_reference_hmac === moReferenceHmac && Number(recorded.mo_amount_pkr) === Number(body.amountPkr) && recorded.status === "PAID" && recorded.state === "PAID" && recorded.payment_status === "PAID"
      ? c.json({ ok: true, alreadyPaid: true, paymentStatus: "PAID", capiQueue: "UNCHANGED" })
      : c.json({ error: "COD_MO_ALREADY_RECORDED" }, 409);
    const claimed = await c.env.DB.prepare("SELECT 1 AS present FROM cod_mo_reference_claims WHERE mo_reference_hmac=?").bind(moReferenceHmac).first<{ present: number }>();
    if (claimed) return c.json({ error: "COD_MO_ALREADY_USED" }, 409);
    return c.json({ error: "COD_MO_CONFIRMATION_STALE" }, 409);
  }
  if (result.slice(1, settlement ? 6 : 5).some((item) => Number(item.meta?.changes ?? 0) < 1)) return c.json({ error: "COD_MO_CONFIRMATION_STALE" }, 409);
  let queued = false;
  try { if (event && c.env.EVENTS) { await c.env.EVENTS.send({ kind: "CAPI_PURCHASE", idempotencyKey: event.eventId, entityId: orderId, schemaVersion: 1 }); queued = true; } } catch { /* Durable outbox remains authoritative. */ }
  return c.json({ ok: true, paymentStatus: "PAID", moReceivedAt: now, capiQueue: event ? queued ? "QUEUED" : "DEFERRED" : "DISABLED" });
}

async function markHistoricalCodPaymentReceived(c: AdminContext) {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "HISTORICAL_COD_UNAVAILABLE" }, 503);
  const hmacKey = c.env.COD_REFERENCE_HMAC_KEY?.trim();
  if (!hmacKey || hmacKey.length < 32) return c.json({ error: "COD_REFERENCE_HMAC_KEY_REQUIRED" }, 503);
  let body: { confirmation?: unknown; amountPkr?: unknown; moNumber?: unknown; receiptDate?: unknown; evidenceReference?: unknown; reason?: unknown; confirmed?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const orderId = c.req.param("id");
  const moNumber = normalizeCodEvidenceReference(body.moNumber);
  const evidenceReference = settlementEvidenceReference(body.evidenceReference);
  const reason = requiredReason(body.reason);
  const receiptDate = typeof body.receiptDate === "string" && validOrderDate(body.receiptDate.trim()) ? body.receiptDate.trim() : undefined;
  if (!moNumber) return c.json({ error: "COD_MO_NUMBER_REQUIRED" }, 400);
  if (!receiptDate) return c.json({ error: "COD_RECEIPT_DATE_REQUIRED" }, 400);
  if (!evidenceReference) return c.json({ error: "COD_EVIDENCE_REFERENCE_INVALID" }, 400);
  if (!reason) return c.json({ error: "COD_HISTORICAL_REASON_REQUIRED" }, 400);
  if (body.confirmation === undefined || body.confirmed !== true) return c.json({ error: "COD_PAYMENT_CONFIRMATION_REQUIRED" }, 400);
  const current = await c.env.DB.prepare(`SELECT o.order_number,o.customer_id,o.state,o.payment_status,o.archived_at,o.total_payable,ma.ctwa_clid,p.method,p.review_state,p.approved_amount,p.approved_at,
    (SELECT COUNT(*) FROM cod_order_details cod WHERE cod.order_id=o.id) AS cod_sidecar_count,
     (SELECT COUNT(*) FROM cod_historical_mo_receipts mo WHERE mo.order_id=o.id) AS historical_count,
     (SELECT mo_reference_hmac FROM cod_historical_mo_receipts mo WHERE mo.order_id=o.id) AS historical_mo_reference_hmac,
     (SELECT received_amount_pkr FROM cod_historical_mo_receipts mo WHERE mo.order_id=o.id) AS historical_mo_amount_pkr,
    (SELECT COUNT(*) FROM payment_receipts receipt WHERE receipt.order_id=o.id) AS receipt_count,
    EXISTS(SELECT 1 FROM audit_log tracking WHERE tracking.entity_type='ORDER' AND tracking.entity_id=o.id AND tracking.action='ORDER_TRACKING_ASSIGNED') AS tracking_assigned
   FROM orders o JOIN payments p ON p.order_id=o.id LEFT JOIN meta_attribution ma ON ma.order_id=o.id WHERE o.id=?`).bind(orderId).first<{ order_number:string; customer_id:string|null; state:string; payment_status:string; archived_at:string|null; total_payable:number; ctwa_clid:string|null; method:string|null; review_state:string; approved_amount:number|null; approved_at:string|null; cod_sidecar_count:number; historical_count:number; historical_mo_reference_hmac:string|null; historical_mo_amount_pkr:number|null; receipt_count:number; tracking_assigned:number }>();
  if (!current) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (current.order_number === "FS-261019-000001") return c.json({ error: "FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED" }, 409);
  if (!Number.isSafeInteger(body.amountPkr) || Number(body.amountPkr) !== Number(current.total_payable)) return c.json({ error: "COD_HISTORICAL_AMOUNT_MISMATCH" }, 409);
  const moReferenceHmac = await codReferenceHmac(moNumber, hmacKey);
  if (Number(current.historical_count) !== 0) return current.historical_mo_reference_hmac === moReferenceHmac && Number(current.historical_mo_amount_pkr) === Number(body.amountPkr) && current.state === "PAID" && current.payment_status === "PAID"
    ? c.json({ ok: true, alreadyRecorded: true, historical: true, paymentStatus: "PAID", capiQueue: "UNCHANGED" })
    : c.json({ error: "HISTORICAL_COD_ALREADY_RECORDED" }, 409);
  if (Number(current.cod_sidecar_count) !== 0) return c.json({ error: "COD_NORMAL_SETTLEMENT_REQUIRED" }, 409);
  if (current.state === "PAID" || current.payment_status === "PAID" || current.approved_amount != null || current.approved_at != null || current.review_state === "APPROVED" || current.review_state === "COD_PAID") return c.json({ error: "HISTORICAL_COD_ALREADY_SETTLED" }, 409);
  if (current.archived_at || current.state === "CANCELLED") return c.json({ error: "HISTORICAL_COD_ORDER_NOT_SETTLEABLE" }, 409);
  if (current.state !== "DELIVERED" || Number(current.tracking_assigned) !== 1) return c.json({ error: "HISTORICAL_COD_DELIVERY_REQUIRED" }, 409);
  if (current.method !== null && Number(current.receipt_count) > 0) return c.json({ error: "HISTORICAL_ADVANCE_RECEIPT_RECONCILIATION_REQUIRED" }, 409);
  const eventEnabled = RELEASE_CAPI_TRANSMISSION_ENABLED && c.env.META_CAPI_ENABLED === "true";
  if (eventEnabled && !current.customer_id) return c.json({ error: "COD_CAPI_SOURCE_UNAVAILABLE" }, 503);
  const evidenceReferenceHmac = await codReferenceHmac(evidenceReference, hmacKey);
  const duplicate = await c.env.DB.prepare("SELECT 1 AS present FROM cod_historical_mo_receipts WHERE mo_reference_hmac=? UNION ALL SELECT 1 AS present FROM cod_mo_receipts WHERE mo_reference_hmac=? LIMIT 1").bind(moReferenceHmac, moReferenceHmac).first<{ present:number }>();
  if (duplicate) {
    const sameOrder = await c.env.DB.prepare("SELECT mo.mo_reference_hmac,mo.received_amount_pkr,o.state,o.payment_status FROM cod_historical_mo_receipts mo JOIN orders o ON o.id=mo.order_id WHERE mo.order_id=?").bind(orderId).first<{ mo_reference_hmac: string; received_amount_pkr: number; state: string; payment_status: string }>();
    if (sameOrder) return sameOrder.mo_reference_hmac === moReferenceHmac && Number(sameOrder.received_amount_pkr) === Number(body.amountPkr) && sameOrder.state === "PAID" && sameOrder.payment_status === "PAID"
      ? c.json({ ok: true, alreadyRecorded: true, historical: true, paymentStatus: "PAID", capiQueue: "UNCHANGED" })
      : c.json({ error: "HISTORICAL_COD_ALREADY_RECORDED" }, 409);
    return c.json({ error: "COD_MO_ALREADY_USED" }, 409);
  }
  const now = new Date().toISOString();
  const event = eventEnabled ? createPurchaseEvent(current.order_number, approvedPurchaseValue(Number(body.amountPkr), Number(current.total_payable)), current.ctwa_clid ? { ctwaClid: current.ctwa_clid } : undefined) : undefined;
  try {
    const statements: D1PreparedStatement[] = [
       c.env.DB.prepare("INSERT INTO cod_historical_mo_receipts(order_id,mo_reference_hmac,received_amount_pkr,receipt_date,evidence_reference_hmac,settlement_reason,operator_id,received_at) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM cod_historical_mo_receipts WHERE order_id=?) AND EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.order_number=? AND o.order_number<>'FS-261019-000001' AND o.state='DELIVERED' AND o.payment_status<>'PAID' AND o.archived_at IS NULL AND o.total_payable=? AND p.approved_amount IS NULL AND p.approved_at IS NULL AND p.review_state NOT IN ('APPROVED','COD_PAID') AND NOT (p.method IS NOT NULL AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id)) AND EXISTS(SELECT 1 FROM audit_log tracking WHERE tracking.entity_type='ORDER' AND tracking.entity_id=o.id AND tracking.action='ORDER_TRACKING_ASSIGNED') AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id))").bind(orderId, moReferenceHmac, Number(body.amountPkr), receiptDate, evidenceReferenceHmac, reason, c.env.ADMIN_EMAIL, now, orderId, orderId, current.order_number, Number(body.amountPkr)),
       c.env.DB.prepare("UPDATE orders SET state='PAID',payment_status='PAID',updated_at=? WHERE id=? AND changes()=1 AND order_number=? AND order_number<>'FS-261019-000001' AND state='DELIVERED' AND payment_status<>'PAID' AND archived_at IS NULL AND total_payable=? AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.approved_amount IS NULL AND p.approved_at IS NULL AND p.review_state NOT IN ('APPROVED','COD_PAID') AND NOT (p.method IS NOT NULL AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=orders.id AND r.payment_id=p.id))) AND EXISTS(SELECT 1 FROM audit_log tracking WHERE tracking.entity_type='ORDER' AND tracking.entity_id=orders.id AND tracking.action='ORDER_TRACKING_ASSIGNED') AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id)").bind(now, orderId, current.order_number, Number(body.amountPkr)),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM orders WHERE id=? AND state='PAID' AND payment_status='PAID')").bind(`historical_cod_mo_${orderId}`, "COD_HISTORICAL_MO_RECEIVED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ orderId, amountPkr: Number(body.amountPkr), receiptDate, evidenceReferenceHmac, settlementMode: "HISTORICAL_PAKISTAN_POST_MO", reason }), now, orderId)
    ];
    if (event && current.customer_id) {
      statements.push(c.env.DB.prepare("INSERT OR IGNORE INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? FROM orders o WHERE o.id=? AND changes()=1 AND o.state='PAID'").bind(crypto.randomUUID(), event.eventId, event.eventName, orderId, current.customer_id, "PENDING", now, now, orderId));
      statements.push(c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,? FROM orders o WHERE o.id=? AND changes()=1 AND o.state='PAID'").bind(crypto.randomUUID(), event.eventId, "CAPI_PURCHASE", orderId, JSON.stringify(event), "PENDING", now, now, now, orderId));
    }
     const result = await c.env.DB.batch(statements);
     if (Number(result[0]?.meta?.changes ?? 0) < 1) {
       const recorded = await c.env.DB.prepare("SELECT mo.mo_reference_hmac,mo.received_amount_pkr,o.state,o.payment_status FROM cod_historical_mo_receipts mo JOIN orders o ON o.id=mo.order_id WHERE mo.order_id=?").bind(orderId).first<{ mo_reference_hmac: string; received_amount_pkr: number; state: string; payment_status: string }>();
       if (recorded) return recorded.mo_reference_hmac === moReferenceHmac && Number(recorded.received_amount_pkr) === Number(body.amountPkr) && recorded.state === "PAID" && recorded.payment_status === "PAID"
         ? c.json({ ok: true, alreadyRecorded: true, historical: true, paymentStatus: "PAID", capiQueue: "UNCHANGED" })
         : c.json({ error: "HISTORICAL_COD_ALREADY_RECORDED" }, 409);
       const claimed = await c.env.DB.prepare("SELECT 1 AS present FROM cod_mo_reference_claims WHERE mo_reference_hmac=?").bind(moReferenceHmac).first<{ present: number }>();
       if (claimed) return c.json({ error: "COD_MO_ALREADY_USED" }, 409);
       return c.json({ error: "COD_HISTORICAL_CONFIRMATION_STALE" }, 409);
     }
     if (result.slice(1).some((item) => Number(item.meta?.changes ?? 0) < 1)) return c.json({ error: "COD_HISTORICAL_CONFIRMATION_STALE" }, 409);
    let queued = false;
    try { if (event && c.env.EVENTS) { await c.env.EVENTS.send({ kind: "CAPI_PURCHASE", idempotencyKey: event.eventId, entityId: orderId, schemaVersion: 1 }); queued = true; } } catch { /* Durable outbox remains authoritative. */ }
    return c.json({ ok: true, paymentStatus: "PAID", historical: true, capiQueue: event ? queued ? "QUEUED" : "DEFERRED" : "DISABLED" });
  } catch (error) {
    if (error instanceof Error && /COD_MO_ALREADY_USED|cod_mo_reference_claims\.mo_reference_hmac/i.test(error.message)) return c.json({ error: "COD_MO_ALREADY_USED" }, 409);
    return c.json({ error: "COD_HISTORICAL_CONFIRMATION_FAILED" }, 409);
  }
}

app.post("/api/orders/:id/cod-collection", (c) => reconcileCodEvidence(c, "collection"));
app.post("/api/orders/:id/cod-remittance", (c) => reconcileCodEvidence(c, "remittance"));
app.post("/api/orders/:id/mark-payment-received", markCodPaymentReceived);
app.post("/api/orders/:id/mark-historical-cod-received", markHistoricalCodPaymentReceived);
app.get("/cod-settings", (c) => {
  const csrf = issueCsrfToken(c);
  return c.html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>COD Settings</title><style>body{font:16px system-ui;max-width:760px;margin:2rem auto;padding:0 1rem;color:#17231c}label{display:block;margin:1rem 0}input,button{font:inherit;padding:.55rem}input[type=text],input[type=number],input[type=password]{display:block;width:100%;box-sizing:border-box}button{cursor:pointer}.muted{color:#59635a}.error{color:#a40019}</style></head><body><nav><a href="/">Admin home</a> | <a href="/orders">Orders</a></nav><h1>Cash on Delivery</h1><p class="muted">COD is disabled unless explicitly enabled with verified collection and remittance policy references. Evidence references are HMACed before storage; raw references are not persisted.</p><p id="status" role="status" class="muted">Loading settings…</p><form id="form"><label><input name="enabled" type="checkbox"> Enable COD intake</label><label>COD fee (PKR)<input name="feePkr" type="number" min="0" max="100000" step="1" value="125" required></label><label>Verified courier collection policy evidence reference<input name="collectionPolicyReference" type="password" autocomplete="off"></label><label>Verified exact-remittance policy evidence reference<input name="remittancePolicyReference" type="password" autocomplete="off"></label><button>Save audited settings</button></form><script>
const csrf=${JSON.stringify(csrf)};
const form=document.querySelector('#form'),status=document.querySelector('#status');let expectedRevision='';
async function json(r){const d=await r.json();if(!r.ok)throw new Error(d.error||'Request failed');return d}
async function load(){const d=await json(await fetch('/api/cod-configuration',{cache:'no-store'}));expectedRevision=d.revision;form.elements.enabled.checked=d.enabled;form.elements.feePkr.value=d.feePkr;status.textContent='COD '+(d.enabled?'enabled in D1 (runtime flag still separately required)':'disabled')+'; collection policy '+(d.collectionPolicyConfigured?'configured':'missing')+'; remittance policy '+(d.remittancePolicyConfigured?'configured':'missing')+'. TEST ONLY / DO NOT SHIP: all new candidate COD orders remain held.'}
form.onsubmit=async(e)=>{e.preventDefault();if(form.elements.enabled.checked&&!confirm('Enable COD intake using the independently verified collection and remittance policies? Candidate orders remain TEST ONLY / DO NOT SHIP.'))return;const save=form.querySelector('button');save.disabled=true;status.className='muted';status.textContent='Saving...';try{await json(await fetch('/api/cod-configuration',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({enabled:form.elements.enabled.checked,feePkr:Number(form.elements.feePkr.value),collectionPolicyReference:form.elements.collectionPolicyReference.value,remittancePolicyReference:form.elements.remittancePolicyReference.value,expectedRevision})}));form.elements.collectionPolicyReference.value='';form.elements.remittancePolicyReference.value='';await load()}catch(error){status.className='error';status.textContent=(error.message||'Save failed')+'. Reload saved settings before retrying a conflict.'}finally{save.disabled=false}};load().catch(error=>{status.className='error';status.textContent=error.message||'COD settings unavailable'});
</script></body></html>`);
});
const COD_ORDERS_SCRIPT = String.raw`const addOrdinaryCodActions=addActions;addActions=(order)=>{addOrdinaryCodActions(order);if(!order.codOrder||order.archivedAt)return;const root=detail.querySelector('.actions');if(!root)return;const notice=[...root.querySelectorAll('p')].find((node)=>node.textContent.startsWith('COD only.'));if(notice)notice.textContent='COD only. Stored V1 advance amount '+money(order.codBaseAmountPkr)+' is unchanged; COD amount due '+money(order.codQuotedTotalPkr)+' includes fee '+money(order.codFeePkr)+'. Pakistan Post Money Order receipt is the COD settlement evidence; COD is not advance approval.';for(const button of root.querySelectorAll('button'))if(['Record courier collection','Reconcile exact remittance'].includes(button.textContent.trim()))button.remove();const next={COD_PENDING:['PACKING','Mark packing'],PACKING:['DISPATCHED','Mark dispatched'],DISPATCHED:['DELIVERED','Move to collection pending'],DELIVERED:['COLLECTION_PENDING','Move to collection pending']}[order.state];if(next&&(order.state!=='PACKING'||order.trackingNumber))root.append(actionButton(next[1],async()=>{if(confirmAction(order,next[1]))await run('/api/orders/'+encodeURIComponent(order.id)+'/transition',{from:order.state,to:next[0],confirmation:order.orderNumber})},'primary'));if(order.state==='COD_PENDING'&&!order.trackingNumber&&!root.querySelector('[data-cod-tracking]')){const button=actionButton('Assign Tracking',async()=>{const value=prompt('Tracking number');if(value&&confirmAction(order,'Assign tracking number'))await run('/api/orders/'+encodeURIComponent(order.id)+'/tracking',{trackingNumber:value,confirmation:order.orderNumber})});button.dataset.codTracking='true';root.append(button)}};`;
const COD_HOLD_SCRIPT = String.raw`const addUnheldOrderActions=addActions;
const addHistoricalMoInfo=(order,actionRoot)=>{
  if(!actionRoot||order.codOrder)return;
  const settled=order.historicalMoSettled||order.state==='PAID'||order.paymentStatus==='PAID'||order.paymentReviewState==='APPROVED';
  if(settled)return;
  const eligible=order.state==='DELIVERED'&&!!order.trackingNumber&&!order.fulfillmentHold&&!order.archivedAt;
  const explanation=eligible?'Eligible for historical review: enter the genuine Pakistan Post MO, exact original payable, receipt date, private evidence reference and reason.':order.fulfillmentHold?'Read-only: fulfillment hold blocks historical settlement.':order.archivedAt||order.state==='CANCELLED'?'Read-only: cancelled or archived orders cannot be settled.':'Read-only: historical settlement requires verified DELIVERED state and assigned tracking; original payment history remains unchanged.';
  const panel=document.createElement('section');panel.className='historical-cod-mo-info';panel.style.cssText='display:flex;flex-wrap:wrap;gap:7px 12px;flex:1 1 100%;padding:10px 12px;border:1px solid var(--line);border-radius:9px;background:var(--wash)';
  const title=document.createElement('strong');title.textContent='Record historical MO Received';panel.append(title);
  const amount=document.createElement('p');amount.textContent='Original payable: '+money(order.totalPayablePkr);panel.append(amount);
  const note=document.createElement('p');note.textContent='Actual MO amount must match exactly; any difference remains under review.';panel.append(note);
  const status=document.createElement('p');status.textContent=explanation;panel.append(status);
  if(!eligible){const button=actionButton('Record MO Received',()=>alert(explanation), '');button.disabled=true;button.title='Read-only until historical delivery and tracking evidence are present.';panel.append(button);actionRoot.append(panel);return}
  panel.insertAdjacentHTML('beforeend','<form data-historical-cod-form style="display:grid;gap:6px;flex:1 1 100%"><label>MO number <input name="moNumber" required maxlength="128" autocomplete="off"></label><label>Actual amount received (PKR) <input name="amountPkr" type="number" min="0" step="1" required></label><label>Receipt date <input name="receiptDate" type="date" required></label><label>Private evidence reference <input name="evidenceReference" required maxlength="128" autocomplete="off"></label><label>Historical COD reason <textarea name="reason" required maxlength="500"></textarea></label><label>Operator confirmation <input name="confirmation" required autocomplete="off"></label><button type="submit" class="primary">Confirm historical MO Received</button><p class="action-status muted" role="status"></p></form>');
  const form=panel.querySelector('[data-historical-cod-form]');if(!form)return;form.elements.amountPkr.value=String(order.totalPayablePkr);form.elements.confirmation.placeholder=order.orderNumber;form.addEventListener('submit',async(event)=>{event.preventDefault();const data=new FormData(form);if(data.get('confirmation')!==order.orderNumber)return alert('Enter the exact order number for confirmation.');if(!confirm('Record historical Pakistan Post MO for '+order.orderNumber+'? Original payable: PKR '+order.totalPayablePkr+'.'))return;const button=form.querySelector('button[type="submit"]');button.disabled=true;try{await run('/api/orders/'+encodeURIComponent(order.id)+'/mark-historical-cod-received',{confirmation:order.orderNumber,amountPkr:Number(data.get('amountPkr')),moNumber:data.get('moNumber'),receiptDate:data.get('receiptDate'),evidenceReference:data.get('evidenceReference'),reason:data.get('reason'),confirmed:true})}catch(error){form.querySelector('.action-status').textContent=error instanceof Error?error.message:'Historical settlement failed';button.disabled=false}});actionRoot.append(panel);
};
const addCodMoInfo=(order,actionRoot)=>{
  if(!actionRoot||!order.codOrder)return;
  const eligible=order.state==='COLLECTION_PENDING'&&order.codStatus==='COLLECTION_PENDING'&&!order.codMoReceivedAt&&!order.fulfillmentHold&&!order.archivedAt;
  const status=order.codMoReceivedAt?'PAID / MO received':String(order.codStatus||order.state||'UNAVAILABLE');
  const explanation=eligible?'Eligible: enter the Pakistan Post MO exactly as received. A smaller amount needs the postal commission and tracking number.':order.fulfillmentHold?'Read-only: fulfillment hold blocks MO settlement.':order.archivedAt||order.state==='CANCELLED'?'Read-only: cancelled or archived orders cannot be settled.':'Read-only: MO settlement unlocks after delivery reaches COLLECTION_PENDING; no payment submission is available in this state.';
  const panel=document.createElement('div');panel.className='cod-mo-info';panel.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:7px 12px;flex:1 1 100%;padding:10px 12px;border:1px solid var(--line);border-radius:9px;background:var(--wash)';
  const title=document.createElement('strong');title.textContent='MO Received';panel.append(title);
  const amount=document.createElement('p');amount.textContent='COD amount: '+money(order.codQuotedTotalPkr);panel.append(amount);
  const state=document.createElement('p');state.textContent='MO settlement status: '+status;panel.append(state);
  const reason=document.createElement('p');reason.textContent=explanation;panel.append(reason);
  if(order.codMoSettlement){const s=order.codMoSettlement;const line=document.createElement('p');line.textContent='Collected '+money(s.gross_payable_pkr)+', postal commission '+money(s.commission_pkr)+', other deductions '+money(s.other_deductions_pkr)+', money order '+money(s.mo_amount_pkr)+', variance '+money(s.variance_pkr);panel.append(line)}
  const openForm=()=>{if(panel.querySelector('[data-cod-mo-form]'))return;panel.insertAdjacentHTML('beforeend','<form data-cod-mo-form style="display:grid;gap:6px;flex:1 1 100%"><label>Pakistan Post MO number <input name="moNumber" required maxlength="128" autocomplete="off"></label><label>Money order amount received (PKR) <input name="amountPkr" type="number" min="1" step="1" required></label><p class="muted">Fill the lines below only when the money order is less than the COD amount.</p><label>Amount collected from customer (PKR) <input name="collectedAmountPkr" type="number" min="1" step="1"></label><label>Postal commission shown (PKR) <input name="commissionPkr" type="number" min="0" step="1"></label><label>Other deductions (PKR) <input name="otherDeductionsPkr" type="number" min="0" step="1"></label><label>Reason for other deductions <input name="otherDeductionsReason" maxlength="300"></label><label>Tracking number on the parcel <input name="trackingNumber" maxlength="64" autocomplete="off"></label><label>Private evidence reference <input name="evidenceReference" maxlength="128" autocomplete="off"></label><label>Review note (only if the commission basis is unclear) <input name="basisReviewNote" maxlength="300" autocomplete="off"></label><button type="submit" class="primary">Confirm money order</button></form>');const form=panel.querySelector('[data-cod-mo-form]');form.addEventListener('submit',async(event)=>{event.preventDefault();const data=new FormData(form);const amountPkr=Number(data.get('amountPkr'));const body={confirmation:order.orderNumber,amountPkr,moNumber:data.get('moNumber'),confirmed:true};if(amountPkr<Number(order.codQuotedTotalPkr)){body.collectedAmountPkr=Number(data.get('collectedAmountPkr'));body.commissionPkr=data.get('commissionPkr')===''?undefined:Number(data.get('commissionPkr'));body.otherDeductionsPkr=Number(data.get('otherDeductionsPkr')||0);body.otherDeductionsReason=data.get('otherDeductionsReason');body.trackingNumber=data.get('trackingNumber');body.evidenceReference=data.get('evidenceReference');body.basisReviewNote=data.get('basisReviewNote')||undefined;}if(!confirm('Record Pakistan Post MO for '+order.orderNumber+'? Original COD amount: PKR '+order.codQuotedTotalPkr+', money order PKR '+amountPkr+'. Confirm the MO was received.'))return;const submit=form.querySelector('button[type="submit"]');submit.disabled=true;try{await run('/api/orders/'+encodeURIComponent(order.id)+'/mark-payment-received',body)}catch(error){showActionError(error);submit.disabled=false}})};
  const button=actionButton('MO Received',eligible?openForm:()=>{alert(explanation+' Current COD amount: '+money(order.codQuotedTotalPkr))},eligible?'primary':'');
  button.dataset.codMoReceived='true';if(!eligible)button.title='Read-only MO information; payment submission is disabled until the order is eligible.';panel.append(button);actionRoot.append(panel);
};
addActions=(order)=>{
  if(order.fulfillmentHold){
    const root=detail.querySelector('.actions');
    if(root){const notice=document.createElement('p');notice.className='error';notice.textContent=order.fulfillmentHoldReason||'DO NOT SHIP. Fulfillment hold.';root.replaceChildren(notice);if(order.codOrder&&order.codStatus==='COD_PENDING'){const button=actionButton('Release verified public COD hold',async()=>{const provenanceReference=prompt('Opaque provenance evidence reference');const reason=prompt('Reason for release');if(provenanceReference&&reason&&confirmAction(order,'Release this hold only after verifying public provenance'))await run('/api/orders/'+encodeURIComponent(order.id)+'/cod-hold-release',{confirmation:order.orderNumber,provenanceVerified:true,provenanceReference,reason})},'primary');root.append(button)}if(order.codOrder)addCodMoInfo(order,root)}
    return;
  }
  addUnheldOrderActions(order);
  const actionRoot=detail.querySelector('.actions');
  if(!actionRoot)return;
  if(!order.codOrder){addHistoricalMoInfo(order,actionRoot);return}
  const notice=[...actionRoot.querySelectorAll('p')].find((node)=>node.textContent.startsWith('COD only.'));
  if(notice)notice.textContent='COD only. Original payable amount '+money(order.codQuotedTotalPkr)+' includes the PKR125 Pakistan Post COD fee. MO receipt is the settlement evidence; Advance approval is not used.';
  for(const button of actionRoot.querySelectorAll('button'))if(['Record courier collection','Reconcile exact remittance','Mark Payment Received'].includes(button.textContent.trim()))button.remove();
  if(!actionRoot.querySelector('[data-cod-mo-received]'))addCodMoInfo(order,actionRoot);
};`;
const PENDING_RECONCILIATION_SCRIPT = `const pendingReconTab=document.querySelector('[data-tab="reconcile"]');if(pendingReconTab)pendingReconTab.addEventListener('click',()=>{filters.elements.archived.value='all'},true);document.querySelector('#clear')?.addEventListener('click',()=>{if(tab==='reconcile')filters.elements.archived.value='all'},true);const pendingReconOrderCard=orderCard;orderCard=function(order){const html=pendingReconOrderCard(order);if(tab!=='reconcile'||!order.reconciliation)return html;const r=order.reconciliation;const detail='<span class="order-bottom"><span>Reconciliation: '+esc(r.paymentClass)+' · COD consent: '+esc(r.codConsent)+' · Group '+esc(r.group)+'</span><span>Sequence: '+esc(r.sequenceDisposition)+' · Dispatch: '+esc(r.dispatchDisposition)+'</span></span>';return html.replace('</button>',detail+'</button>')};const pendingReconRenderList=renderList;renderList=function(data){const id=pendingReconRenderList(data);if(tab!=='reconcile')return id;const c=data.reconciliationCounts||{};const value=(name)=>c[name]===null||c[name]===undefined?'unavailable':Number(c[name]).toLocaleString('en-PK');const g=c.groups||{};listStatus.textContent+=' · groups (each order in exactly one): '+['A','B','C','D','E','F','G'].map((k)=>k+' '+Number(g[k]||0).toLocaleString('en-PK')).join(' · ')+' · read-only overlapping counts: paid recorded '+value('paidRecorded')+' · confirmed COD '+value('confirmedCod')+' · payment review '+value('paymentReview')+' · unresolved '+value('unresolved')+' · COD consent unknown '+value('codConfirmationUnknown')+' · payment state conflicts '+value('paymentStateConflict')+' · expired '+value('expired')+' · cancelled '+value('cancelled')+' · no valid WhatsApp ID '+value('unreachable')+' · fulfillment conflicts '+value('fulfillmentConflict')+' · active intents '+value('activeIntent')+' (guarded at send) · as of '+esc(data.countsAsOf||'unknown')+'; no bank re-verification, writes, or messages';return id};`;
const PENDING_RECONCILIATION_EXPORT_SCRIPT = `const reconciliationExportButton=document.querySelector('#download-export');if(reconciliationExportButton){if(tab==='reconcile')reconciliationExportButton.hidden=true;for(const button of document.querySelectorAll('[data-tab]'))button.addEventListener('click',()=>{reconciliationExportButton.hidden=button.dataset.tab==='reconcile'},true);document.querySelector('#clear')?.addEventListener('click',()=>{reconciliationExportButton.hidden=false},true)}`;

// Orders the owner confirmed as tests (Task060, Task101, AUTH-028R11 live acceptance checkouts).
const OWNER_CONFIRMED_TEST_ORDERS = ["FS-261019-000001", "FS-K140-XEXQ-CDBD", "FS-48JS-C4EH-2Y6W", "FS-1A8E-ZHCD-TF17", "FS-WA28-WADD-RRQK", "FS-QGBN-GZS0-HK89", "FS-PKT2-9XZK-QDEF", "FS-FQFJ-EJ1W-WVTH", "FS-NA5M-GG10-8V1R", "FS-ASEW-39BJ-P38F", "FS-4YT1-0GG4-BM1R","FS-MK7J-3PWP-BPXN","FS-JS9J-HGEY-9WNM","FS-C5GY-4QT1-Z5TP","FS-D130-MZG5-AW7D", "FS-58G3-XP4B-CWZ2", "FS-9BHB-1JP9-PRRA", "FS-YR3Z-CTJK-7JYW","FS-V6K9-KV6P-G4SS"];

// Offered only for the order the owner confirmed as a test, and only until it carries the hold.
const CLASSIFY_TEST_SCRIPT = `const classifyActions=addActions;addActions=(order)=>{classifyActions(order);const root=detail.querySelector('.actions');if(!root||order.classifiedTest||!${JSON.stringify(OWNER_CONFIRMED_TEST_ORDERS)}.includes(order.orderNumber))return;const button=document.createElement('button');button.type='button';button.textContent='Classify as test order';button.onclick=async()=>{if(!confirm('Classify '+order.orderNumber+' as a test order? It is excluded from payment and fulfillment queues and cannot be undone.'))return;button.disabled=true;try{await run('/api/orders/'+encodeURIComponent(order.id)+'/classify-test',{confirmation:'CLASSIFY '+order.orderNumber+' AS TEST'})}catch(error){showActionError(error);button.disabled=false}};root.append(button)};`;

const TRACKING_REFERENCE_SCRIPT = `const referenceActions=addActions;addActions=(order)=>{referenceActions(order);const root=detail.querySelector('.actions');if(!root||order.archivedAt||order.fulfillmentHold||!['COD_PENDING','PAID','PACKING'].includes(order.state))return;const button=document.createElement('button');button.type='button';button.textContent='Allocate internal VPL/RGL reference';button.onclick=async()=>{if(!window.confirm('Allocate an internal reference? This is not a postal booking.'))return;button.disabled=true;const response=await fetch('/api/tracking-references',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({orderIds:[order.id],confirmation:'ALLOCATE 1'})});const data=await response.json().catch(()=>({}));const result=(data.results||[])[0];button.textContent=result&&result.reference?'Internal reference '+result.reference:'Not allocated: '+(result?result.status:data.error||'unavailable')};root.appendChild(button)};`;
app.get("/orders", (c) => {
  const page=professionalOrdersPageHtml(issueCsrfToken(c)).replace("function renderDetail(data){", `${COD_ORDERS_SCRIPT}\n${COD_HOLD_SCRIPT}\nfunction renderDetail(data){`).replace('<option value="REJECTED">Rejected</option>', '<option value="REJECTED">Rejected</option><option value="COD_PENDING">COD pending</option><option value="COD_PAID">COD paid</option>').replace('<option value="NOT_STARTED">Ready to pack</option>', '<option value="NOT_STARTED">Ready to pack</option><option value="COD_PENDING">COD pending</option><option value="COLLECTION_PENDING">Collection pending</option>').replace('<label>Source<select name="source"><option value="">All numbers</option><option value="PRIMARY">Original WhatsApp</option><option value="COEX">Coexistence</option></select></label><label>Archive<select name="archived">', '<label>Reconciliation group<select name="group"><option value="">All groups</option><option value="A">A verified paid</option><option value="B">B confirmed COD</option><option value="C">C awaiting verification</option><option value="D">D unconfirmed, free-eligible</option><option value="E">E unconfirmed, excluded</option><option value="F">F shipped</option><option value="G">G conflict</option></select></label><label>Payment stage<select name="paymentStage"><option value="">Any payment stage</option><option value="no-method">No method selected</option><option value="payment-not-sent">Instructions not sent</option><option value="delivery-failed">Delivery failed</option><option value="unpaid-after-delivery">Unpaid after delivery</option></select></label><label>Source<select name="source"><option value="">All numbers</option><option value="PRIMARY">Original WhatsApp</option><option value="COEX">Coexistence</option></select></label><label>Archive<select name="archived">').replace("['q','date','paymentStatus','fulfillment','archived','pageSize']", "['q','date','paymentStatus','paymentStage','fulfillment','archived','group','pageSize']").replace("listStatus.textContent=Number(data.total).toLocaleString('en-PK')+' total';", "listStatus.textContent=Number(data.total).toLocaleString('en-PK')+' total · no method '+Number(data.counts?.noMethod||0).toLocaleString('en-PK')+' · failed '+Number(data.counts?.deliveryFailed||0).toLocaleString('en-PK')+' · unpaid after delivery '+Number(data.counts?.unpaidAfterDelivery||0).toLocaleString('en-PK');").replace("['Status',text(order.paymentReviewState||order.paymentStatus)]", "['Status',text(order.paymentReviewState||order.paymentStatus)],['Instruction delivery',text(order.paymentInstructionStatus)]").replace("Request the transaction reference in the customer's selected language", "Request a transaction reference in the selected language");
  const reconciliationPage = page
    .replace('<button class="tab" data-tab="fulfillment" type="button"><span>Fulfillment</span><strong data-count="fulfillment">-</strong></button></section>', '<button class="tab" data-tab="fulfillment" type="button"><span>Fulfillment</span><strong data-count="fulfillment">-</strong></button><button class="tab" data-tab="reconcile" type="button"><span>Order Reconciliation</span><strong data-count="reconcile">-</strong></button></section>')
    .replace("const tabNames={all:'All Orders'", "const tabNames={reconcile:'Order Reconciliation',all:'All Orders'")
    .replace('.tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));', '.tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));')
    .replace('function params(){const result=new URLSearchParams(new FormData(filters));', "function params(){if(tab==='reconcile'&&!new URLSearchParams(location.search).has('archived'))filters.elements.archived.value='all';const result=new URLSearchParams(new FormData(filters));");
  const securedReconciliationPage = enhanceTidApprovalMarkup(reconciliationPage).replace("</script></body></html>", `${PENDING_RECONCILIATION_SCRIPT}${PENDING_RECONCILIATION_EXPORT_SCRIPT}${TRACKING_REFERENCE_SCRIPT}${CLASSIFY_TEST_SCRIPT}</script></body></html>`);
  return c.html(securedReconciliationPage);
});
app.get("/payment-reminders", (c) => {
  const csrf = issueCsrfToken(c);
  return c.html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment reminders</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;color:#17231c}.card{border:1px solid #ccd5cc;border-radius:10px;padding:1rem;margin:1rem 0}label{display:block;margin:.6rem 0}select,textarea,button{font:inherit;padding:.5rem;box-sizing:border-box;width:100%}textarea{min-height:9rem}.grid{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.muted{color:#59635a}.error{color:#a40019}.ok{color:#176b36}@media(max-width:700px){.grid{grid-template-columns:1fr}}</style></head><body><nav><a href="/">Admin home</a> | <a href="/orders">Orders</a></nav><h1>Payment reminder CMS / timeline</h1><p class="muted">Synthetic previews only in source. Publishing requires an approved EN/UR service copy; Meta utility approval is recorded separately and never inferred by this page. No historical schedule backfill is available here.</p><section class="card"><div class="grid"><label>Stage<select id="key"><option>REMINDER_15M</option><option>REMINDER_30M</option><option>REMINDER_60M</option><option>FINAL_WARNING_210M</option><option>GRACE_NOTICE_240M</option></select></label><label>Locale<select id="locale"><option value="en">English</option><option value="ur">Urdu</option></select></label></div><textarea id="body" placeholder="Draft body"></textarea><button id="save">Save draft</button><button id="publish">Publish selected draft</button><p id="result" role="status"></p></section>${UNMATCHED_RECEIPTS_MARKUP}${INTENT_TIMELINE_MARKUP}<section class="card"><h2>Legacy recovery history (+15/+210; not used for current 30-minute orders)</h2><div id="timeline">Loading…</div></section><script>
const csrf=${JSON.stringify(csrf)},key=document.querySelector('#key'),locale=document.querySelector('#locale'),body=document.querySelector('#body'),result=document.querySelector('#result'),timeline=document.querySelector('#timeline');let selected;
const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(){const r=await fetch('/api/payment-reminders',{cache:'no-store'}),d=await r.json();if(!r.ok)throw new Error(d.error||'Payment reminders unavailable');selected=d.templates.find(x=>x.templateKey===key.value&&x.locale===locale.value);body.value=selected?.body||'';timeline.innerHTML=(d.timeline||[]).length?'<table><tr><th>Order</th><th>Stage</th><th>Status</th><th>Due</th><th>Provider</th><th>Reason</th><th>Updated</th></tr>'+(d.timeline||[]).map(x=>'<tr><td>'+esc(x.orderNumber)+'</td><td>'+esc(x.stageMinutes)+'m</td><td>'+esc(x.status)+'</td><td>'+esc(x.dueAt||'—')+'</td><td>'+esc(x.providerMessageIdPresent?'ACK present':'—')+'</td><td>'+esc(x.reason||'—')+'</td><td>'+esc(x.updatedAt)+'</td></tr>').join('')+'</table>':'<p class="muted">No reminder schedules or deliveries.</p>'}
async function save(path, payload){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)}),d=await r.json();if(!r.ok)throw new Error(d.error||'Save failed');return d}
key.onchange=locale.onchange=()=>load().catch(e=>result.textContent=e.message);document.querySelector('#save').onclick=async()=>{try{await save('/api/payment-reminders/'+encodeURIComponent(key.value)+'/draft',{locale:locale.value,body:body.value});result.className='ok';result.textContent='Draft saved';await load()}catch(e){result.className='error';result.textContent=e.message}};document.querySelector('#publish').onclick=async()=>{try{await save('/api/payment-reminders/'+encodeURIComponent(key.value)+'/publish',{locale:locale.value,version:selected?.version});result.className='ok';result.textContent='Draft published; utility approval remains separate';await load()}catch(e){result.className='error';result.textContent=e.message}};load().catch(e=>result.textContent=e.message);
${INTENT_TIMELINE_SCRIPT}
${UNMATCHED_RECEIPTS_SCRIPT}
</script></body></html>`.replace('<option>GRACE_NOTICE_240M</option>', '<option>GRACE_NOTICE_240M</option><option>PAYMENT_CHOICE_15M</option><option>PAYMENT_CHOICE_210M</option>'));
});

function recoveryTemplateStage(key: string): 15 | 210 | null {
  return key === "PAYMENT_CHOICE_15M" ? 15 : key === "PAYMENT_CHOICE_210M" ? 210 : null;
}
function validRecoveryTemplateBody(value: string): boolean {
  return value.trim().length >= 20 && value.length <= 1200 && !/<\/?[A-Za-z][^>]*>/i.test(value) && [...value.matchAll(/\{([^{}]+)\}/g)].every((match) => ["orderNumber", "amount", "deliveryFee", "codFee"].includes(match[1]));
}

app.get("/api/payment-reminders", async (c) => {
  if (!c.env.DB) return c.json({ error: "REMINDERS_NOT_DEPLOYED", message: "Reminder migrations are not deployed on this database; no schedules, templates, or deliveries are available." }, 503);
  try {
    const templates = await c.env.DB.prepare("SELECT template_key,locale,version,body,state,utility_template_name,utility_approved_at,created_at,created_by FROM payment_v2_template_versions ORDER BY template_key,locale,version DESC").all<Record<string, unknown>>();
    const timeline = await c.env.DB.prepare(`SELECT o.order_number,st.stage_minutes,st.status,st.updated_at,
        NULL AS due_at,NULL AS provider_message_id,NULL AS last_error
      FROM payment_reminder_v2_stages st JOIN payment_reminder_v2_schedules s ON s.id=st.schedule_id JOIN orders o ON o.id=s.order_id
      ORDER BY st.updated_at DESC LIMIT 200`).all<{ order_number:string; stage_minutes:number; status:string; updated_at:string }>();
    let recoveryTemplates: Record<string, unknown>[] = [];
    let recoveryTimeline: Record<string, unknown>[] = [];
    try {
      const recovery = await c.env.DB.prepare("SELECT stage_minutes,locale,version,body,state,created_at,created_by FROM payment_choice_recovery_template_versions ORDER BY stage_minutes,locale,version DESC").all<Record<string, unknown>>();
      recoveryTemplates = (recovery.results ?? []).map((row) => ({ templateKey: `PAYMENT_CHOICE_${row.stage_minutes}M`, locale: String(row.locale), version: Number(row.version), body: String(row.body), state: String(row.state), utilityTemplateName: null, utilityApprovedAt: null }));
      const stages = await c.env.DB.prepare(`SELECT o.order_number,s.stage_minutes,s.status,s.due_at,s.updated_at,s.provider_message_id,s.last_error
        FROM payment_choice_recovery_stages s JOIN orders o ON o.id=s.order_id
        ORDER BY s.updated_at DESC LIMIT 200`).all<Record<string, unknown>>();
      recoveryTimeline = (stages.results ?? []).map((row) => ({ orderNumber: String(row.order_number), stageMinutes: Number(row.stage_minutes), status: String(row.status), dueAt: String(row.due_at), updatedAt: String(row.updated_at), providerMessageIdPresent: row.provider_message_id != null && String(row.provider_message_id) !== "", reason: row.last_error == null ? null : String(row.last_error) }));
    } catch { /* 0042 is not deployed; preserve the truthful legacy response */ }
    let intentTimeline: unknown[] = [];
    let intentTimelineError: string | null = null;
    // A failed read is reported, never shown as an empty successful timeline (GFS-DATABASE-PERFORMANCE-001).
    try { intentTimeline = await readIntentTimeline(c.env.DB); } catch (error) { intentTimelineError = isD1QuotaError(error) ? "DATABASE_BUSY" : "TIMELINE_QUERY_FAILED"; }
    let unmatchedReceipts: unknown[] = [];
    try { unmatchedReceipts = await readUnmatchedReceipts(c.env.DB); } catch { /* 0062 is not deployed */ }
    return c.json({ intentTimeline, intentTimelineError, unmatchedReceipts, templates: [...(templates.results ?? []).map((row) => ({ templateKey: String(row.template_key), locale: String(row.locale), version: Number(row.version), body: String(row.body), state: String(row.state), utilityTemplateName: row.utility_template_name == null ? null : String(row.utility_template_name), utilityApprovedAt: row.utility_approved_at == null ? null : String(row.utility_approved_at) })), ...recoveryTemplates], timeline: [...(timeline.results ?? []).map((row) => ({ orderNumber: row.order_number, stageMinutes: Number(row.stage_minutes), status: row.status, dueAt: null, updatedAt: row.updated_at, providerMessageIdPresent: false, reason: null })), ...recoveryTimeline] });
  } catch {
    return c.json({ error: "REMINDERS_NOT_DEPLOYED", message: "Reminder migrations are not deployed on this database; no schedules, templates, or deliveries are available." }, 503);
  }
});

app.post("/api/payment-reminders/:key/draft", async (c) => {
  if (!validCsrf(c) || !c.env.DB) return c.json({ error: !validCsrf(c) ? "CSRF_VALIDATION_FAILED" : "PAYMENT_REMINDERS_UNAVAILABLE" }, 403);
  const key = c.req.param("key");
  const recoveryStage = recoveryTemplateStage(key);
  if (recoveryStage == null && !["REMINDER_15M","REMINDER_30M","REMINDER_60M","FINAL_WARNING_210M","GRACE_NOTICE_240M"].includes(key)) return c.json({ error: "PAYMENT_REMINDER_TEMPLATE_INVALID" }, 400);
  const body = await c.req.json<{ locale?: string; body?: string }>();
  if ((body.locale !== "en" && body.locale !== "ur") || typeof body.body !== "string" || (recoveryStage != null ? !validRecoveryTemplateBody(body.body) : body.body.trim().length < 20 || body.body.length > 1200)) return c.json({ error: "PAYMENT_REMINDER_DRAFT_INVALID" }, 400);
  const now = new Date().toISOString();
  if (recoveryStage != null) {
    const latest = await c.env.DB.prepare("SELECT COALESCE(MAX(version),0) AS version FROM payment_choice_recovery_template_versions WHERE stage_minutes=? AND locale=?").bind(recoveryStage, body.locale).first<{ version:number }>();
    const version = Number(latest?.version ?? 0) + 1;
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO payment_choice_recovery_template_versions(stage_minutes,locale,version,body,state,created_at,created_by) VALUES(?,?,?,?,?,?,?)").bind(recoveryStage, body.locale, version, body.body.trim(), "DRAFT", now, c.env.ADMIN_EMAIL),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_CHOICE_RECOVERY_TEMPLATE_DRAFT_SAVED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_CHOICE_RECOVERY_TEMPLATE", `${key}:${body.locale}`, crypto.randomUUID(), JSON.stringify({ key, locale: body.locale, version }), now)
    ]);
    return c.json({ ok: true, version });
  }
  const latest = await c.env.DB.prepare("SELECT COALESCE(MAX(version),0) AS version FROM payment_v2_template_versions WHERE template_key=? AND locale=?").bind(key, body.locale).first<{ version:number }>();
  const version = Number(latest?.version ?? 0) + 1;
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO payment_v2_template_versions(template_key,locale,version,body,state,utility_template_name,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)").bind(key, body.locale, version, body.body.trim(), "DRAFT", null, now, c.env.ADMIN_EMAIL),
    c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_REMINDER_DRAFT_SAVED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_REMINDER_TEMPLATE", `${key}:${body.locale}`, crypto.randomUUID(), JSON.stringify({ key, locale: body.locale, version }), now)
  ]);
  return c.json({ ok: true, version });
});

app.post("/api/payment-reminders/:key/publish", async (c) => {
  if (!validCsrf(c) || !c.env.DB) return c.json({ error: !validCsrf(c) ? "CSRF_VALIDATION_FAILED" : "PAYMENT_REMINDERS_UNAVAILABLE" }, 403);
  const key = c.req.param("key");
  const body = await c.req.json<{ locale?: string; version?: number }>();
  const recoveryStage = recoveryTemplateStage(key);
  if ((recoveryStage == null && !["REMINDER_15M","REMINDER_30M","REMINDER_60M","FINAL_WARNING_210M","GRACE_NOTICE_240M"].includes(key)) || (body.locale !== "en" && body.locale !== "ur") || !Number.isInteger(body.version)) return c.json({ error: "PAYMENT_REMINDER_PUBLISH_INVALID" }, 400);
  const now = new Date().toISOString();
  if (recoveryStage != null) {
    const target = await c.env.DB.prepare("SELECT body FROM payment_choice_recovery_template_versions WHERE stage_minutes=? AND locale=? AND version=? AND state='DRAFT'").bind(recoveryStage, body.locale, body.version).first<{ body:string }>();
    if (!target) return c.json({ error: "PAYMENT_REMINDER_DRAFT_NOT_FOUND" }, 404);
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE payment_choice_recovery_template_versions SET state='SUPERSEDED' WHERE stage_minutes=? AND locale=? AND state='PUBLISHED'").bind(recoveryStage, body.locale),
      c.env.DB.prepare("UPDATE payment_choice_recovery_template_versions SET state='PUBLISHED',published_at=?,published_by=? WHERE stage_minutes=? AND locale=? AND version=? AND state='DRAFT'").bind(now, c.env.ADMIN_EMAIL, recoveryStage, body.locale, body.version),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_CHOICE_RECOVERY_TEMPLATE_PUBLISHED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_CHOICE_RECOVERY_TEMPLATE", `${key}:${body.locale}`, crypto.randomUUID(), JSON.stringify({ key, locale: body.locale, version: body.version }), now)
    ]);
    return c.json({ ok: true, version: body.version });
  }
  const target = await c.env.DB.prepare("SELECT body FROM payment_v2_template_versions WHERE template_key=? AND locale=? AND version=? AND state='DRAFT'").bind(key, body.locale, body.version).first<{ body:string }>();
  if (!target) return c.json({ error: "PAYMENT_REMINDER_DRAFT_NOT_FOUND" }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE payment_v2_template_versions SET state='SUPERSEDED' WHERE template_key=? AND locale=? AND state='PUBLISHED'").bind(key, body.locale),
    c.env.DB.prepare("UPDATE payment_v2_template_versions SET state='PUBLISHED',published_at=?,published_by=? WHERE template_key=? AND locale=? AND version=? AND state='DRAFT'").bind(now, c.env.ADMIN_EMAIL, key, body.locale, body.version),
    c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_REMINDER_TEMPLATE_PUBLISHED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_REMINDER_TEMPLATE", `${key}:${body.locale}`, crypto.randomUUID(), JSON.stringify({ key, locale: body.locale, version: body.version }), now)
  ]);
  return c.json({ ok: true, version: body.version });
});

app.get("/test-controls", (c) => c.html(testControlsPageHtml(issueCsrfToken(c))));
app.get("/messaging", async (c) => {
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  c.header("Cache-Control", "private, no-store, max-age=0");
  return c.html(messagingPageHtml(await messagingView(c.env.DB), issueCsrfToken(c)));
});
app.post("/api/messaging/blocks/:id/handled", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const result = await c.env.DB.prepare("UPDATE messaging_blocks SET handled_at=?,handled_by=? WHERE id=? AND handled_at IS NULL")
    .bind(new Date().toISOString(), c.env.ADMIN_EMAIL ?? "", c.req.param("id")).run();
  return Number(result.meta.changes) ? c.json({ ok: true }) : c.json({ error: "NOT_FOUND" }, 404);
});
// GFS-INTELLIGENT-RESPONSE-LOCK-001
app.get("/responses", (c) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
  return c.html(responseBankPageHtml(issueCsrfToken(c)));
});
registerResponseBankRoutes(app, { validCsrf });
app.get("/whatsapp-content", (c) => c.html(whatsappContentJourneyPageHtml(issueCsrfToken(c))));
app.get("/payment-settings", (c) => {
  c.header("Cache-Control", "no-store, max-age=0");
  return c.html(paymentSettingsPageHtml(issueCsrfToken(c)));
});
app.get("/payment-beneficiary-review", (c) => {
  c.header("Cache-Control", "no-store, max-age=0");
  return c.html(paymentBeneficiaryReviewPageHtml(issueCsrfToken(c)));
});

app.get("/api/whatsapp-content", async (c) => {
  if (!c.env.DB) return c.json({ templates: [] });
  const [result, gallery, actionLabels] = await Promise.all([
    c.env.DB.prepare("SELECT t.template_key,t.flow_order,t.section,t.draft_version,t.published_version,d.content_en_json AS draft_en,d.content_ur_json AS draft_ur,d.media_r2_key AS draft_media,p.content_en_json AS published_en,p.content_ur_json AS published_ur,p.media_r2_key AS published_media FROM whatsapp_content_templates t LEFT JOIN whatsapp_content_template_versions d ON d.template_key=t.template_key AND d.version=t.draft_version LEFT JOIN whatsapp_content_template_versions p ON p.template_key=t.template_key AND p.version=t.published_version ORDER BY t.flow_order,t.template_key").all<Record<string, unknown>>(),
    c.env.DB.prepare("SELECT m.id,m.template_key,m.mime_type,m.size_bytes,m.sha256,m.master_mime_type,m.master_size_bytes,m.enabled,m.active,m.sort_order,m.created_at,m.created_by,m.updated_at,m.updated_by,EXISTS(SELECT 1 FROM whatsapp_content_version_media vm WHERE vm.media_id=m.id) AS referenced FROM whatsapp_content_media m ORDER BY m.template_key,m.sort_order,m.created_at,m.id").all<Record<string, unknown>>().catch(() => ({ results: [] })),
    c.env.DB.prepare("SELECT template_key,version,action_id,label_en,label_ur FROM whatsapp_content_version_action_labels ORDER BY template_key,version,action_id").all<{ template_key: string; version: number; action_id: string; label_en: string; label_ur: string }>()
  ]);
  const labelsByVersion = new Map<string, { en: Partial<Record<WhatsAppActionId, string>>; ur: Partial<Record<WhatsAppActionId, string>> }>();
  for (const row of actionLabels.results ?? []) {
    const mapKey = `${row.template_key}:${row.version}`;
    const labels = labelsByVersion.get(mapKey) ?? { en: {}, ur: {} };
    const actionId = runtimeWhatsAppActionId(WhatsAppTemplateKey.parse(row.template_key), row.action_id);
    if (!actionId) continue;
    labels.en[actionId] = row.label_en;
    labels.ur[actionId] = row.label_ur;
    labelsByVersion.set(mapKey, labels);
  }
  const galleryByTemplate = new Map<string, Array<Record<string, unknown>>>();
  for (const row of gallery.results ?? []) {
    const templateKey = String(row.template_key);
    const items = galleryByTemplate.get(templateKey) ?? [];
    items.push({ id: String(row.id), mimeType: String(row.mime_type), sizeBytes: Number(row.size_bytes), sha256: String(row.sha256), masterMimeType: String(row.master_mime_type), masterSizeBytes: Number(row.master_size_bytes), enabled: Number(row.enabled) === 1, active: Number(row.active) === 1, sortOrder: Number(row.sort_order), referenced: Number(row.referenced) === 1, createdAt: String(row.created_at), createdBy: String(row.created_by), updatedAt: String(row.updated_at), updatedBy: String(row.updated_by), previewUrl: `/api/whatsapp-content/${encodeURIComponent(templateKey)}/media/${encodeURIComponent(String(row.id))}/preview` });
    galleryByTemplate.set(templateKey, items);
  }
  const templates = result.results.map((row) => {
    const parse = (en: unknown, ur: unknown, media: unknown, version: number | null) => {
      if (typeof en !== "string" || typeof ur !== "string") return undefined;
      try {
        const labels = version == null ? undefined : labelsByVersion.get(`${String(row.template_key)}:${version}`);
        return { contentEn: { ...JSON.parse(en), ...(labels && Object.keys(labels.en).length ? { actionLabels: labels.en } : {}) }, contentUr: { ...JSON.parse(ur), ...(labels && Object.keys(labels.ur).length ? { actionLabels: labels.ur } : {}) }, ...(typeof media === "string" ? { mediaR2Key: media } : {}) };
      } catch { return undefined; }
    };
    const templateKey = String(row.template_key);
    const draftVersion = row.draft_version == null ? null : Number(row.draft_version);
    const publishedVersion = row.published_version == null ? null : Number(row.published_version);
    return { templateKey, actionIds: whatsAppActionIdsForTemplate(WhatsAppTemplateKey.parse(templateKey)), flowOrder: row.flow_order == null ? null : Number(row.flow_order), section: row.section == null ? "Other" : String(row.section), draftVersion, publishedVersion, draft: parse(row.draft_en, row.draft_ur, row.draft_media, draftVersion), published: parse(row.published_en, row.published_ur, row.published_media, publishedVersion), media: galleryByTemplate.get(templateKey) ?? [] };
  });
  return c.json({ templates });
});

function mediaError(error: unknown): string {
  return error instanceof Error && /^WHATSAPP_CONTENT_[A-Z0-9_]+$/.test(error.message) ? error.message : "WHATSAPP_CONTENT_MEDIA_INVALID";
}

async function uploadContentMedia(c: AdminContext, key: ReturnType<typeof WhatsAppTemplateKey.parse>, master: { body: ArrayBuffer; mimeType: string }, variant: { body: ArrayBuffer; mimeType: string }) {
  if (!c.env.DB || !c.env.RECEIPTS) return c.json({ error: "WHATSAPP_CONTENT_UNAVAILABLE" }, 503);
  const template = await c.env.DB.prepare("SELECT template_key FROM whatsapp_content_templates WHERE template_key=?").bind(key).first();
  if (!template) return c.json({ error: "WHATSAPP_TEMPLATE_NOT_FOUND" }, 404);
  try {
    validateWhatsAppContentImage(master.body, master.mimeType, "master");
    validateWhatsAppContentImage(variant.body, variant.mimeType, "variant");
  } catch (error) {
    return c.json({ error: mediaError(error) }, 400);
  }
  const id = crypto.randomUUID();
  let stored: Awaited<ReturnType<typeof storeWhatsAppContentMedia>>;
  try { stored = await storeWhatsAppContentMedia(c.env.RECEIPTS, key, id, master, variant); } catch (error) { return c.json({ error: mediaError(error) }, 400); }
  const state = await c.env.DB.prepare("SELECT COALESCE(MAX(sort_order),-10)+10 AS sort_order,COALESCE(SUM(active),0) AS active_count FROM whatsapp_content_media WHERE template_key=?").bind(key).first<{ sort_order: number; active_count: number }>();
  const now = new Date().toISOString();
  const sortOrder = Math.max(0, Number(state?.sort_order ?? 0));
  const active = Number(state?.active_count ?? 0) === 0 ? 1 : 0;
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO whatsapp_content_media (id,template_key,r2_key,master_r2_key,mime_type,size_bytes,sha256,master_mime_type,master_size_bytes,master_sha256,enabled,active,sort_order,created_at,created_by,updated_at,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id, key, stored.r2Key, stored.masterR2Key, variant.mimeType, stored.sizeBytes, stored.sha256, master.mimeType, stored.masterSizeBytes, stored.masterSha256, 1, active, sortOrder, now, c.env.ADMIN_EMAIL, now, c.env.ADMIN_EMAIL),
      auditStatement(c.env.DB, "WHATSAPP_CONTENT_MEDIA_UPLOADED", "WHATSAPP_CONTENT_MEDIA", id, { templateKey: key, mimeType: variant.mimeType, sizeBytes: stored.sizeBytes, sha256: stored.sha256, masterMimeType: master.mimeType, masterSizeBytes: stored.masterSizeBytes, masterSha256: stored.masterSha256 }, now, c.env.ADMIN_EMAIL)
    ]);
  } catch (error) {
    await Promise.allSettled([c.env.RECEIPTS.delete(stored.r2Key), c.env.RECEIPTS.delete(stored.masterR2Key)]);
    throw error;
  }
  return c.json({ ok: true, id, mediaR2Key: stored.r2Key, mimeType: variant.mimeType, sizeBytes: stored.sizeBytes, sha256: stored.sha256, active: active === 1, enabled: true, sortOrder }, 201);
}

app.post("/api/whatsapp-content/:key/media", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.param("key"));
  if (!key) return c.json({ error: "WHATSAPP_TEMPLATE_KEY_INVALID" }, 400);
  let form: FormData;
  try { form = await c.req.formData(); } catch { return c.json({ error: "WHATSAPP_CONTENT_MEDIA_FORM_INVALID" }, 400); }
  const masterFile = form.get("master");
  const variantFile = form.get("variant");
  if (!(masterFile instanceof File) || !(variantFile instanceof File)) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_FILES_REQUIRED" }, 400);
  return uploadContentMedia(c, key, { body: await masterFile.arrayBuffer(), mimeType: masterFile.type.toLowerCase() }, { body: await variantFile.arrayBuffer(), mimeType: variantFile.type.toLowerCase() });
});

// Compatibility path for existing callers; a template key is now mandatory and the
// original can only double as the WhatsApp variant when it is already compatible.
app.post("/api/whatsapp-content/media", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.header("x-whatsapp-template-key"));
  if (!key) return c.json({ error: "WHATSAPP_TEMPLATE_KEY_INVALID" }, 400);
  const mimeType = c.req.header("content-type")?.split(";", 1)[0].toLowerCase() ?? "";
  const body = await c.req.arrayBuffer();
  return uploadContentMedia(c, key, { body, mimeType }, { body, mimeType });
});

app.get("/api/whatsapp-content/:key/media/:id/preview", async (c) => {
  const key = contentKey(c.req.param("key"));
  if (!key || !c.env.DB || !c.env.RECEIPTS) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_NOT_FOUND" }, 404);
  const row = await c.env.DB.prepare("SELECT r2_key,mime_type FROM whatsapp_content_media WHERE id=? AND template_key=?").bind(c.req.param("id"), key).first<{ r2_key: string; mime_type: string }>();
  if (!row) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_NOT_FOUND" }, 404);
  const object = await c.env.RECEIPTS.get(row.r2_key);
  if (!object) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_NOT_FOUND" }, 404);
  return new Response(object.body, { headers: { "Content-Type": row.mime_type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
});

app.post("/api/whatsapp-content/:key/media/:id/enabled", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.param("key"));
  if (!key || !c.env.DB) return c.json({ error: key ? "WHATSAPP_CONTENT_UNAVAILABLE" : "WHATSAPP_TEMPLATE_KEY_INVALID" }, key ? 503 : 400);
  let body: { enabled?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (typeof body.enabled !== "boolean") return c.json({ error: "WHATSAPP_CONTENT_MEDIA_ENABLED_INVALID" }, 400);
  const now = new Date().toISOString();
  const found = await c.env.DB.prepare("SELECT id FROM whatsapp_content_media WHERE id=? AND template_key=?").bind(c.req.param("id"), key).first();
  if (!found) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_NOT_FOUND" }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE whatsapp_content_media SET enabled=?,active=CASE WHEN ?=0 THEN 0 ELSE active END,disabled_at=CASE WHEN ?=0 THEN ? ELSE NULL END,disabled_by=CASE WHEN ?=0 THEN ? ELSE NULL END,updated_at=?,updated_by=? WHERE id=? AND template_key=?").bind(body.enabled ? 1 : 0, body.enabled ? 1 : 0, body.enabled ? 1 : 0, now, body.enabled ? 1 : 0, c.env.ADMIN_EMAIL, now, c.env.ADMIN_EMAIL, c.req.param("id"), key),
    auditStatement(c.env.DB, body.enabled ? "WHATSAPP_CONTENT_MEDIA_ENABLED" : "WHATSAPP_CONTENT_MEDIA_DISABLED", "WHATSAPP_CONTENT_MEDIA", c.req.param("id"), { templateKey: key }, now, c.env.ADMIN_EMAIL)
  ]);
  return c.json({ ok: true, enabled: body.enabled });
});

app.post("/api/whatsapp-content/:key/media/:id/active", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.param("key"));
  if (!key || !c.env.DB) return c.json({ error: key ? "WHATSAPP_CONTENT_UNAVAILABLE" : "WHATSAPP_TEMPLATE_KEY_INVALID" }, key ? 503 : 400);
  let body: { active?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (typeof body.active !== "boolean") return c.json({ error: "WHATSAPP_CONTENT_MEDIA_ACTIVE_INVALID" }, 400);
  const found = await c.env.DB.prepare("SELECT id FROM whatsapp_content_media WHERE id=? AND template_key=?").bind(c.req.param("id"), key).first();
  if (!found) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_NOT_FOUND" }, 404);
  const now = new Date().toISOString();
  const statements = body.active ? [
    c.env.DB.prepare("UPDATE whatsapp_content_media SET active=0,updated_at=?,updated_by=? WHERE template_key=? AND active=1").bind(now, c.env.ADMIN_EMAIL, key),
    c.env.DB.prepare("UPDATE whatsapp_content_media SET active=1,enabled=1,disabled_at=NULL,disabled_by=NULL,updated_at=?,updated_by=? WHERE id=? AND template_key=?").bind(now, c.env.ADMIN_EMAIL, c.req.param("id"), key)
  ] : [c.env.DB.prepare("UPDATE whatsapp_content_media SET active=0,updated_at=?,updated_by=? WHERE id=? AND template_key=?").bind(now, c.env.ADMIN_EMAIL, c.req.param("id"), key)];
  await c.env.DB.batch([...statements, auditStatement(c.env.DB, body.active ? "WHATSAPP_CONTENT_MEDIA_ACTIVATED" : "WHATSAPP_CONTENT_MEDIA_ROTATION_ENABLED", "WHATSAPP_CONTENT_MEDIA", c.req.param("id"), { templateKey: key }, now, c.env.ADMIN_EMAIL)]);
  return c.json({ ok: true, active: body.active });
});

app.post("/api/whatsapp-content/:key/media/order", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.param("key"));
  if (!key || !c.env.DB) return c.json({ error: key ? "WHATSAPP_CONTENT_UNAVAILABLE" : "WHATSAPP_TEMPLATE_KEY_INVALID" }, key ? 503 : 400);
  let body: { ids?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(id)) || new Set(body.ids).size !== body.ids.length) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_ORDER_INVALID" }, 400);
  const ids = body.ids as string[];
  const existing = await c.env.DB.prepare("SELECT id FROM whatsapp_content_media WHERE template_key=? ORDER BY sort_order,created_at,id").bind(key).all<{ id: string }>();
  if (existing.results.length !== ids.length || existing.results.some((row) => !ids.includes(row.id))) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_ORDER_MISMATCH" }, 409);
  const now = new Date().toISOString();
  await c.env.DB.batch([...ids.map((id, index) => c.env.DB.prepare("UPDATE whatsapp_content_media SET sort_order=?,updated_at=?,updated_by=? WHERE id=? AND template_key=?").bind(index * 10, now, c.env.ADMIN_EMAIL, id, key)), auditStatement(c.env.DB, "WHATSAPP_CONTENT_MEDIA_REORDERED", "WHATSAPP_CONTENT_TEMPLATE", key, { ids }, now, c.env.ADMIN_EMAIL)]);
  return c.json({ ok: true });
});

app.delete("/api/whatsapp-content/:key/media/:id", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.param("key"));
  if (!key || !c.env.DB || !c.env.RECEIPTS) return c.json({ error: key ? "WHATSAPP_CONTENT_UNAVAILABLE" : "WHATSAPP_TEMPLATE_KEY_INVALID" }, key ? 503 : 400);
  const row = await c.env.DB.prepare("SELECT id,r2_key,master_r2_key FROM whatsapp_content_media WHERE id=? AND template_key=?").bind(c.req.param("id"), key).first<{ id: string; r2_key: string; master_r2_key: string }>();
  if (!row) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_NOT_FOUND" }, 404);
  const references = await c.env.DB.prepare("SELECT (SELECT COUNT(*) FROM whatsapp_content_version_media WHERE media_id=?) + (SELECT COUNT(*) FROM whatsapp_content_media_selections WHERE media_id=?) AS count").bind(row.id, row.id).first<{ count: number }>();
  const now = new Date().toISOString();
  if (Number(references?.count ?? 0) > 0) {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE whatsapp_content_media SET enabled=0,active=0,disabled_at=?,disabled_by=?,updated_at=?,updated_by=? WHERE id=?").bind(now, c.env.ADMIN_EMAIL, now, c.env.ADMIN_EMAIL, row.id),
      auditStatement(c.env.DB, "WHATSAPP_CONTENT_MEDIA_SOFT_DISABLED", "WHATSAPP_CONTENT_MEDIA", row.id, { templateKey: key, reason: "REFERENCED" }, now, c.env.ADMIN_EMAIL)
    ]);
    return c.json({ ok: true, removed: false, softDisabled: true });
  }
  await Promise.all([c.env.RECEIPTS.delete(row.r2_key), c.env.RECEIPTS.delete(row.master_r2_key)]);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM whatsapp_content_media WHERE id=? AND template_key=?").bind(row.id, key),
    auditStatement(c.env.DB, "WHATSAPP_CONTENT_MEDIA_REMOVED", "WHATSAPP_CONTENT_MEDIA", row.id, { templateKey: key }, now, c.env.ADMIN_EMAIL)
  ]);
  return c.json({ ok: true, removed: true, softDisabled: false });
});

app.get("/api/whatsapp-content/:key", async (c) => {
  const key = contentKey(c.req.param("key"));
  if (!key) return c.json({ error: "WHATSAPP_TEMPLATE_KEY_INVALID" }, 400);
  if (!c.env.DB) return c.json({ error: "WHATSAPP_CONTENT_UNAVAILABLE" }, 503);
  const versions = await c.env.DB.prepare("SELECT version,status,content_en_json,content_ur_json,media_r2_key,created_at,created_by FROM whatsapp_content_template_versions WHERE template_key=? ORDER BY version DESC").bind(key).all();
  return c.json({ templateKey: key, versions: versions.results });
});

app.post("/api/whatsapp-content/:key/draft", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.param("key"));
  if (!key) return c.json({ error: "WHATSAPP_TEMPLATE_KEY_INVALID" }, 400);
  if (!c.env.DB) return c.json({ error: "WHATSAPP_CONTENT_UNAVAILABLE" }, 503);
  let body: { confirmation?: unknown; contentEn?: unknown; contentUr?: unknown; mediaR2Key?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (body.confirmation !== key) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  let draft;
  try { draft = parseWhatsAppContentDraft({ contentEn: body.contentEn, contentUr: body.contentUr, ...(body.mediaR2Key === undefined ? {} : { mediaR2Key: body.mediaR2Key }) }, key); } catch (error) { return c.json({ error: error instanceof Error && /^WHATSAPP_CONTENT_/.test(error.message) ? error.message : "WHATSAPP_CONTENT_INVALID" }, 400); }
  if (draft.mediaR2Key) {
    if (!c.env.RECEIPTS || !await c.env.RECEIPTS.head(draft.mediaR2Key)) return c.json({ error: "WHATSAPP_CONTENT_MEDIA_NOT_FOUND" }, 400);
  }
  const template = await c.env.DB.prepare("SELECT template_key FROM whatsapp_content_templates WHERE template_key=?").bind(key).first<{ template_key: string }>();
  if (!template) return c.json({ error: "WHATSAPP_TEMPLATE_NOT_FOUND" }, 404);
  const latest = await c.env.DB.prepare("SELECT COALESCE(MAX(version),0) AS version FROM whatsapp_content_template_versions WHERE template_key=?").bind(key).first<{ version: number }>();
  const version = Number(latest?.version ?? 0) + 1;
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO whatsapp_content_template_versions (id,template_key,version,status,content_en_json,content_ur_json,media_r2_key,created_at,created_by) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), key, version, "DRAFT", JSON.stringify(contentWithoutActionLabels(draft.contentEn)), JSON.stringify(contentWithoutActionLabels(draft.contentUr)), draft.mediaR2Key ?? null, now, c.env.ADMIN_EMAIL),
    ...actionLabelStatements(c.env.DB, key, version, draft.contentEn, draft.contentUr, now, c.env.ADMIN_EMAIL),
    c.env.DB.prepare("UPDATE whatsapp_content_templates SET draft_version=?,updated_at=?,updated_by=? WHERE template_key=?").bind(version, now, c.env.ADMIN_EMAIL, key),
    auditStatement(c.env.DB, "WHATSAPP_CONTENT_DRAFT_SAVED", "WHATSAPP_CONTENT_TEMPLATE", key, { version, hasPrivateMedia: Boolean(draft.mediaR2Key) }, now, c.env.ADMIN_EMAIL)
  ]);
  return c.json({ ok: true, templateKey: key, version }, 201);
});

export function whatsappContentMediaSnapshotMatches(current: Array<{ id: string; active: number; sort_order: number }>, published: Array<{ id: string; active: number; sort_order: number }>): boolean {
  const signature = (rows: Array<{ id: string; active: number; sort_order: number }>) => rows.map((row) => `${row.id}:${Number(row.active) === 1 ? 1 : 0}:${Number(row.sort_order)}`).join("|");
  return signature(current) === signature(published);
}

async function publishWhatsAppContent(c: AdminContext, rollback: boolean) {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const key = contentKey(c.req.param("key"));
  if (!key) return c.json({ error: "WHATSAPP_TEMPLATE_KEY_INVALID" }, 400);
  if (!c.env.DB) return c.json({ error: "WHATSAPP_CONTENT_UNAVAILABLE" }, 503);
  let body: { version?: unknown; confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const version = typeof body.version === "number" && Number.isInteger(body.version) && body.version > 0 ? body.version : 0;
  if (!version || body.confirmation !== `${key}:${version}`) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const [template, target, targetLabels] = await Promise.all([
    c.env.DB.prepare("SELECT published_version,draft_version FROM whatsapp_content_templates WHERE template_key=?").bind(key).first<{ published_version: number | null; draft_version: number | null }>(),
    c.env.DB.prepare("SELECT status,content_en_json,content_ur_json,media_r2_key FROM whatsapp_content_template_versions WHERE template_key=? AND version=?").bind(key, version).first<{ status: string; content_en_json: string; content_ur_json: string; media_r2_key: string | null }>(),
    c.env.DB.prepare("SELECT action_id,label_en,label_ur FROM whatsapp_content_version_action_labels WHERE template_key=? AND version=? ORDER BY action_id").bind(key, version).all<{ action_id: string; label_en: string; label_ur: string }>()
  ]);
  if (!template || !target) return c.json({ error: "WHATSAPP_TEMPLATE_VERSION_NOT_FOUND" }, 404);
  const enActionLabels: Partial<Record<WhatsAppActionId, string>> = {};
  const urActionLabels: Partial<Record<WhatsAppActionId, string>> = {};
  for (const label of targetLabels.results ?? []) {
    const actionId = runtimeWhatsAppActionId(key, label.action_id);
    if (!actionId) continue;
    enActionLabels[actionId] = label.label_en;
    urActionLabels[actionId] = label.label_ur;
  }
  try { parseWhatsAppContentDraft({ contentEn: { ...JSON.parse(target.content_en_json), ...(Object.keys(enActionLabels).length ? { actionLabels: enActionLabels } : {}) }, contentUr: { ...JSON.parse(target.content_ur_json), ...(Object.keys(urActionLabels).length ? { actionLabels: urActionLabels } : {}) }, ...(target.media_r2_key ? { mediaR2Key: target.media_r2_key } : {}) }, key); } catch { return c.json({ error: "WHATSAPP_CONTENT_INVALID" }, 409); }
  const now = new Date().toISOString();
  const gallery = rollback ? { results: [] as Array<{ id: string; active: number; sort_order: number }> } : await c.env.DB.prepare("SELECT id,active,sort_order FROM whatsapp_content_media WHERE template_key=? AND enabled=1 ORDER BY active DESC,sort_order,created_at,id").bind(key).all<{ id: string; active: number; sort_order: number }>();
  let publishVersion = version;
  const cloneStatements = [];
  if (!rollback && target.status === "PUBLISHED" && template.published_version === version && template.draft_version === version) {
    const publishedGallery = await c.env.DB.prepare("SELECT media_id AS id,active,sort_order FROM whatsapp_content_version_media WHERE template_key=? AND version=? ORDER BY active DESC,sort_order,media_id").bind(key, version).all<{ id: string; active: number; sort_order: number }>();
    if (whatsappContentMediaSnapshotMatches(gallery.results, publishedGallery.results)) return c.json({ ok: true, templateKey: key, version, upToDate: true });
    const latest = await c.env.DB.prepare("SELECT COALESCE(MAX(version),0) AS version FROM whatsapp_content_template_versions WHERE template_key=?").bind(key).first<{ version: number }>();
    publishVersion = Number(latest?.version ?? 0) + 1;
    cloneStatements.push(
      c.env.DB.prepare("INSERT INTO whatsapp_content_template_versions (id,template_key,version,status,content_en_json,content_ur_json,media_r2_key,created_at,created_by) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), key, publishVersion, "DRAFT", target.content_en_json, target.content_ur_json, target.media_r2_key, now, c.env.ADMIN_EMAIL),
      c.env.DB.prepare("INSERT INTO whatsapp_content_version_action_labels (template_key,version,action_id,label_en,label_ur,created_at,created_by) SELECT template_key,?,action_id,label_en,label_ur,?,? FROM whatsapp_content_version_action_labels WHERE template_key=? AND version=?").bind(publishVersion, now, c.env.ADMIN_EMAIL, key, version),
      c.env.DB.prepare("UPDATE whatsapp_content_templates SET draft_version=?,updated_at=?,updated_by=? WHERE template_key=?").bind(publishVersion, now, c.env.ADMIN_EMAIL, key)
    );
  } else if ((!rollback && target.status !== "DRAFT") || (rollback && !["PUBLISHED", "ARCHIVED"].includes(target.status))) {
    return c.json({ error: rollback ? "WHATSAPP_CONTENT_ROLLBACK_NOT_ALLOWED" : "WHATSAPP_CONTENT_PUBLISH_REQUIRES_DRAFT" }, 409);
  }
  const snapshotStatements = rollback ? [] : [
    c.env.DB.prepare("DELETE FROM whatsapp_content_version_media WHERE template_key=? AND version=?").bind(key, publishVersion),
    ...gallery.results.map((media) => c.env.DB.prepare("INSERT INTO whatsapp_content_version_media (template_key,version,media_id,active,sort_order,created_at,created_by) VALUES (?,?,?,?,?,?,?)").bind(key, publishVersion, media.id, Number(media.active) === 1 ? 1 : 0, Number(media.sort_order), now, c.env.ADMIN_EMAIL))
  ];
  const legacyMediaStatement = !rollback && gallery.results.length ? [c.env.DB.prepare("UPDATE whatsapp_content_template_versions SET media_r2_key=(SELECT r2_key FROM whatsapp_content_media WHERE id=?) WHERE template_key=? AND version=?").bind(gallery.results[0].id, key, publishVersion)] : [];
  const templatePublishStatement = rollback
    ? c.env.DB.prepare("UPDATE whatsapp_content_templates SET published_version=?,updated_at=?,updated_by=? WHERE template_key=?").bind(publishVersion, now, c.env.ADMIN_EMAIL, key)
    : c.env.DB.prepare("UPDATE whatsapp_content_templates SET published_version=?,draft_version=?,updated_at=?,updated_by=? WHERE template_key=?").bind(publishVersion, publishVersion, now, c.env.ADMIN_EMAIL, key);
  await c.env.DB.batch([
    ...cloneStatements,
    ...snapshotStatements,
    ...legacyMediaStatement,
    c.env.DB.prepare("UPDATE whatsapp_content_template_versions SET status='ARCHIVED' WHERE template_key=? AND status='PUBLISHED' AND version<>?").bind(key, publishVersion),
    c.env.DB.prepare("UPDATE whatsapp_content_template_versions SET status='PUBLISHED' WHERE template_key=? AND version=?").bind(key, publishVersion),
    templatePublishStatement,
    auditStatement(c.env.DB, rollback ? "WHATSAPP_CONTENT_ROLLED_BACK" : "WHATSAPP_CONTENT_PUBLISHED", "WHATSAPP_CONTENT_TEMPLATE", key, { version: publishVersion, sourceVersion: publishVersion === version ? undefined : version, previousPublishedVersion: template.published_version, mediaCount: rollback ? undefined : gallery.results.length }, now, c.env.ADMIN_EMAIL)
  ]);
  return c.json({ ok: true, templateKey: key, publishedVersion: publishVersion, rolledBack: rollback });
}

app.post("/api/whatsapp-content/:key/publish", (c) => publishWhatsAppContent(c, false));
app.post("/api/whatsapp-content/:key/rollback", (c) => publishWhatsAppContent(c, true));

 app.get("/meta-activation", (c) => c.html(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Meta Activation | Get Free Seeds</title><style>body{font:16px system-ui;max-width:900px;margin:2rem auto;padding:0 1rem}nav{margin-bottom:1rem}.card{border:1px solid #ccc;border-radius:8px;padding:1rem;margin:1rem 0}pre{white-space:pre-wrap;background:#f6f6f6;padding:1rem}label{display:block;margin:.7rem 0}input,select{box-sizing:border-box;width:100%;padding:.5rem}button{padding:.5rem .8rem;margin:.2rem}.muted{color:#666}.warning{color:#8a4b00}</style></head><body><nav><a href='/'>Admin home</a></nav><h1>Meta activation</h1><p class="muted">Status is safe to reread. Graph actions use only the configured server token; OTP and PIN fields are transient and cleared after each attempt.</p><pre id="status">Loading...</pre><section class="card"><h2>Phone verification</h2><button id="request-code">Request SMS code (once)</button><label>OTP<input id="otp" type="password" inputmode="numeric" autocomplete="one-time-code"></label><button id="verify-code">Verify OTP</button></section><section class="card"><h2>Phone registration and app subscription</h2><label>Two-step PIN<input id="pin" type="password" inputmode="numeric" autocomplete="off"></label><button id="register">Register phone</button><button id="subscribe-app">Subscribe App to WABA</button></section><section class="card"><h2>Status-only checks</h2><button id="refresh">Refresh status</button><button id="controlled-test">Run controlled test</button><button id="send-test">Send fixed test message</button><p class="warning">The test message has one fixed recipient and message. No recipient input is accepted.</p></section><p id="result" role="status"></p><script>
 const status=document.querySelector('#status');const result=document.querySelector('#result');
 async function load(){const response=await fetch('/api/meta-activation/status');status.textContent=JSON.stringify(await response.json(),null,2)}
  async function action(name,payload={}){try{const response=await fetch('/api/meta-activation/actions/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const data=await response.json();const failure=data.error||{};const detail=[failure.code||data.reason||'unknown',failure.subcode?'subcode='+failure.subcode:'',failure.status?'HTTP='+failure.status:'',failure.message||'',failure.fbtraceId?'trace='+failure.fbtraceId:''].filter(Boolean).join(' ');result.textContent=response.ok?(data.executed?('Action '+name+' applied; status reread safely.'):('Action '+name+' not applied: '+detail)):('Action '+name+' failed: '+detail);await load()}catch{result.textContent='Activation action unavailable'}}
 document.querySelector('#request-code').onclick=()=>action('request-code',{codeMethod:'SMS'});
 document.querySelector('#verify-code').onclick=async()=>{const input=document.querySelector('#otp');try{await action('verify-code',{otp:input.value})}finally{input.value=''}};
 document.querySelector('#register').onclick=async()=>{const input=document.querySelector('#pin');try{await action('register',{pin:input.value})}finally{input.value=''}};
  document.querySelector('#subscribe-app').onclick=()=>action('subscribe-app');
  const flowKeyButton=document.createElement('button');flowKeyButton.textContent='Register Flow public key';flowKeyButton.onclick=()=>action('flow-key');document.querySelector('#subscribe-app').after(flowKeyButton);
 document.querySelector('#refresh').onclick=load;
 document.querySelector('#controlled-test').onclick=()=>action('controlled-test');
  document.querySelector('#send-test').onclick=()=>action('send-test');
 load().catch(()=>status.textContent='Activation status unavailable');</script></body></html>`));

app.get("/api/meta-activation/status", async (c) => c.json(await metaActivation(c).status()));

app.get("/api/meta-activation/flows", async (c) => {
  if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
  if (!c.env.META_ACCESS_TOKEN || !c.env.META_WABA_ID) return c.json({ error: "META_GRAPH_NOT_CONFIGURED" }, 503);
  const version = c.env.META_GRAPH_VERSION ?? "v26.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(c.env.META_WABA_ID)}/flows?fields=id,name,status,validation_errors,health_status,data_channel_uri,whatsapp_business_account,application`, { headers: { Authorization: `Bearer ${c.env.META_ACCESS_TOKEN}` } });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  const data = Array.isArray(body.data) ? body.data.filter((item) => item && typeof item === "object").map((item) => { const flow = item as Record<string, unknown>; return { id: typeof flow.id === "string" ? flow.id : undefined, name: typeof flow.name === "string" ? flow.name : undefined, status: typeof flow.status === "string" ? flow.status : undefined, health_status: typeof flow.health_status === "string" ? flow.health_status : undefined, data_channel_uri: typeof flow.data_channel_uri === "string" ? flow.data_channel_uri : undefined, validation_errors: Array.isArray(flow.validation_errors) ? flow.validation_errors : [] }; }) : [];
  return c.json({ httpStatus: response.status, data, paging: body.paging ?? null, error: body.error && typeof body.error === "object" ? { code: (body.error as Record<string, unknown>).code, message: (body.error as Record<string, unknown>).message } : undefined }, response.ok ? 200 : 400);
});

app.get("/api/meta-activation/phone-coexistence", async (c) => {
  if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
  if (!c.env.META_ACCESS_TOKEN || !c.env.META_PHONE_NUMBER_ID) return c.json({ error: "META_GRAPH_NOT_CONFIGURED" }, 503);
  const version = c.env.META_GRAPH_VERSION ?? "v26.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(c.env.META_PHONE_NUMBER_ID)}?fields=is_on_biz_app,platform_type`, { headers: { Authorization: `Bearer ${c.env.META_ACCESS_TOKEN}` } });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  return c.json({ httpStatus: response.status, is_on_biz_app: body.is_on_biz_app ?? null, platform_type: body.platform_type ?? null, error: body.error && typeof body.error === "object" ? { code: (body.error as Record<string, unknown>).code, message: (body.error as Record<string, unknown>).message } : undefined }, response.ok ? 200 : 400);
});

// GFS-ADS-READONLY-001: the flow routes write to the object named in the URL. Only a flow listed on this WhatsApp
// account is accepted, so the Meta token can never be pointed at a campaign, ad set, ad or any other object.
async function isOwnFlow(env: Env["Bindings"], id: string): Promise<boolean> {
  if (!/^\d{5,32}$/.test(id) || !env.META_ACCESS_TOKEN || !env.META_WABA_ID) return false;
  const version = env.META_GRAPH_VERSION ?? "v26.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(env.META_WABA_ID)}/flows?fields=id&limit=200`, { headers: { Authorization: `Bearer ${env.META_ACCESS_TOKEN}` } });
  const body = await response.json().catch(() => ({})) as { data?: Array<{ id?: unknown }> };
  return response.ok && Array.isArray(body.data) && body.data.some((flow) => flow?.id === id);
}

app.post("/api/meta-activation/flows/create", async (c) => {
  if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
  if (!c.env.META_ACCESS_TOKEN || !c.env.META_WABA_ID) return c.json({ error: "META_GRAPH_NOT_CONFIGURED" }, 503);
  const request = await c.req.json().catch(() => ({})) as { name?: string };
  const name = typeof request.name === "string" && /^[A-Za-z0-9 _-]{3,80}$/.test(request.name) ? request.name : "Get Free Seeds Commerce";
  const version = c.env.META_GRAPH_VERSION ?? "v26.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(c.env.META_WABA_ID)}/flows`, { method: "POST", headers: { Authorization: `Bearer ${c.env.META_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ name, categories: ["OTHER"] }) });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  return c.json({ httpStatus: response.status, id: typeof body.id === "string" ? body.id : undefined, error: body.error && typeof body.error === "object" ? { code: (body.error as Record<string, unknown>).code, subcode: (body.error as Record<string, unknown>).error_subcode, message: (body.error as Record<string, unknown>).message, trace: (body.error as Record<string, unknown>).fbtrace_id } : undefined }, response.ok ? 200 : 400);
});

app.post("/api/meta-activation/flows/:id/assets", async (c) => {
  if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
  const flowId = c.req.param("id");
  if (!(await isOwnFlow(c.env, flowId))) return c.json({ error: "FLOW_NOT_IN_ACCOUNT" }, 404);
  const body = await c.req.json().catch(() => ({})) as { flowJson?: unknown };
  if (!body.flowJson || typeof body.flowJson !== "object") return c.json({ error: "FLOW_JSON_REQUIRED" }, 400);
  const form = new FormData();
  form.append("asset_type", "FLOW_JSON");
  form.append("name", "flow.json");
  form.append("file", new Blob([JSON.stringify(body.flowJson)], { type: "application/json" }), "flow.json");
  const version = c.env.META_GRAPH_VERSION ?? "v26.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(flowId)}/assets`, { method: "POST", headers: { Authorization: `Bearer ${c.env.META_ACCESS_TOKEN}` }, body: form });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  return c.json({ httpStatus: response.status, result, error: result.error && typeof result.error === "object" ? { code: (result.error as Record<string, unknown>).code, message: (result.error as Record<string, unknown>).message, validation_errors: (result.error as Record<string, unknown>).error_data } : undefined }, response.ok ? 200 : 400);
});

app.post("/api/meta-activation/flows/:id/publish", async (c) => {
  if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
  if (!(await isOwnFlow(c.env, c.req.param("id")))) return c.json({ error: "FLOW_NOT_IN_ACCOUNT" }, 404);
  const version = c.env.META_GRAPH_VERSION ?? "v26.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(c.req.param("id"))}/publish`, { method: "POST", headers: { Authorization: `Bearer ${c.env.META_ACCESS_TOKEN}` } });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  return c.json({ httpStatus: response.status, result, error: result.error && typeof result.error === "object" ? { code: (result.error as Record<string, unknown>).code, message: (result.error as Record<string, unknown>).message, validation_errors: (result.error as Record<string, unknown>).error_data } : undefined }, response.ok ? 200 : 400);
});

app.post("/api/meta-activation/flows/:id/endpoint", async (c) => {
  if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
  if (!(await isOwnFlow(c.env, c.req.param("id")))) return c.json({ error: "FLOW_NOT_IN_ACCOUNT" }, 404);
  const version = c.env.META_GRAPH_VERSION ?? "v26.0";
  const endpointUri = "https://getfreeseeds-api-staging.get-free-seeds.workers.dev/webhooks/whatsapp/flows";
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(c.req.param("id"))}`, { method: "POST", headers: { Authorization: `Bearer ${c.env.META_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint_uri: endpointUri }) });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  return c.json({ httpStatus: response.status, endpointUri, result, error: result.error && typeof result.error === "object" ? { code: (result.error as Record<string, unknown>).code, subcode: (result.error as Record<string, unknown>).error_subcode, message: (result.error as Record<string, unknown>).message, trace: (result.error as Record<string, unknown>).fbtrace_id } : undefined }, response.ok ? 200 : 400);
});

app.post("/api/meta-activation/actions/:action", async (c) => {
  const rawAction = c.req.param("action");
  if (rawAction === "send-welcome-media-test") {
    if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
    if (c.env.WHATSAPP_TEST_RELAY_ENABLED === "true") return c.json({ error: "META_DIAGNOSTIC_SEND_DISABLED_DURING_RELAY" }, 503);
    const recipient = c.env.WHATSAPP_TEST_RECIPIENT;
    if (!recipient) return c.json({ executed: false, reason: "META_TEST_RECIPIENT_REQUIRED" }, 409);
    const key = "welcome_media_test:v7";
    const existing = await c.env.DB.prepare("SELECT status,provider_message_id FROM outbound_messages WHERE idempotency_key=?").bind(key).first<{ status: string; provider_message_id: string | null }>();
    if (existing) return c.json({ executed: false, status: existing.status, messageId: existing.provider_message_id });
    const decision = await evaluateStoredFreeWhatsAppOutbound(c.env.DB, recipient.replace(/\D/g, ""));
    if (!decision.eligible) return c.json({ executed: false, reason: "WHATSAPP_FREE_MESSAGE_SUPPRESSED", detail: decision.reason }, 409);
    const content = await publishedWhatsAppContent(c.env.DB, "WELCOME", decision.locale, `WELCOME_TEST:${recipient}`);
    if (!content || !content.mediaR2Key || !content.mediaMimeType || !["image/jpeg", "image/png"].includes(content.mediaMimeType)) return c.json({ executed: false, reason: "WELCOME_PUBLISHED_MEDIA_REQUIRED" }, 409);
    const object = await c.env.RECEIPTS.get(content.mediaR2Key);
    if (!object) return c.json({ executed: false, reason: "WELCOME_R2_MEDIA_MISSING" }, 409);
    const provider = adminWhatsAppProvider(c.env);
    const now = new Date().toISOString();
    await c.env.DB.prepare("INSERT INTO outbound_messages (id,idempotency_key,kind,status,attempt_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(crypto.randomUUID(), key, "WELCOME_MEDIA_TEST", "PENDING", 0, now, now).run();
    try { const sent = await provider.sendInteractive(recipient, formatWhatsAppText(content.text,decision.locale), [{ id: "GET_FREE_PACKS", title: content.buttonLabel ?? (decision.locale === "ur" ? "بیجوں کے پیک حاصل کریں" : "Get seed packs") }], { body: await object.arrayBuffer(), mimeType: content.mediaMimeType as "image/jpeg" | "image/png", filename: "welcome.jpg" }); await c.env.DB.prepare("UPDATE outbound_messages SET status='SENT',provider_message_id=?,attempt_count=1,updated_at=? WHERE idempotency_key=?").bind(sent.providerMessageId, new Date().toISOString(), key).run(); return c.json({ executed: true, messageId: sent.providerMessageId }); } catch (error) { const safe = error instanceof Error ? error.message.slice(0, 160) : "WELCOME_MEDIA_SEND_FAILED"; await c.env.DB.prepare("UPDATE outbound_messages SET status='FAILED',attempt_count=1,last_error=?,updated_at=? WHERE idempotency_key=?").bind(safe, new Date().toISOString(), key).run(); return c.json({ executed: false, reason: safe }, 502); }
  }
  if (rawAction === "retry-failed-reply") {
    if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
    if (c.env.WHATSAPP_TEST_RELAY_ENABLED === "true") return c.json({ error: "META_DIAGNOSTIC_SEND_DISABLED_DURING_RELAY" }, 503);
    const recipient = c.env.WHATSAPP_TEST_RECIPIENT;
    if (!recipient) return c.json({ executed: false, reason: "META_TEST_RECIPIENT_REQUIRED" }, 409);
    const row = await c.env.DB.prepare("SELECT id,idempotency_key FROM outbound_messages WHERE idempotency_key LIKE 'welcome_reply:%' AND status='FAILED' AND provider_message_id IS NULL ORDER BY updated_at ASC LIMIT 1").first<{ id: string; idempotency_key: string }>();
    if (!row) return c.json({ executed: false, reason: "NO_FAILED_REPLY_ELIGIBLE" });
    const decision = await evaluateStoredFreeWhatsAppOutbound(c.env.DB, recipient.replace(/\D/g, ""));
    if (!decision.eligible) {
      const reason = `FREE_MESSAGE_BLOCKED:${decision.reason}`;
      await c.env.DB.prepare("UPDATE outbound_messages SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE id=? AND status='FAILED' AND provider_message_id IS NULL").bind(reason,new Date().toISOString(),row.id).run();
      return c.json({ executed: false, reason: "WHATSAPP_FREE_MESSAGE_SUPPRESSED", detail: decision.reason }, 409);
    }
    const claim = await c.env.DB.prepare("UPDATE outbound_messages SET status='RETRYING',attempt_count=attempt_count+1,updated_at=? WHERE id=? AND status='FAILED' AND provider_message_id IS NULL").bind(new Date().toISOString(), row.id).run();
    if (!claim.meta.changes) return c.json({ executed: false, reason: "REPLY_ALREADY_CLAIMED" });
    const provider = adminWhatsAppProvider(c.env);
    try {
      const text = decision.locale === "ur" ? "گارڈن شاپ میں خوش آمدید۔ آرڈر شروع کرنے کے لیے START لکھیں۔" : "Welcome to Garden Shop. Reply START to begin your order.";
      const sent = await provider.sendText(recipient, formatWhatsAppText(text,decision.locale));
      await c.env.DB.prepare("UPDATE outbound_messages SET status='SENT',provider_message_id=?,updated_at=? WHERE id=?").bind(sent.providerMessageId, new Date().toISOString(), row.id).run();
      return c.json({ executed: true, messageId: sent.providerMessageId, idempotencyKey: row.idempotency_key });
    } catch (error) {
      const safe = error instanceof Error ? error.message.slice(0, 180) : "META_REPLY_FAILED";
      await c.env.DB.prepare("UPDATE outbound_messages SET status='FAILED',last_error=?,updated_at=? WHERE id=?").bind(safe, new Date().toISOString(), row.id).run();
      return c.json({ executed: false, reason: safe, idempotencyKey: row.idempotency_key }, 502);
    }
  }
  if (rawAction === "send-flow-test") {
    if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
    if (c.env.WHATSAPP_TEST_RELAY_ENABLED === "true") return c.json({ error: "META_DIAGNOSTIC_SEND_DISABLED_DURING_RELAY" }, 503);
    const recipient = c.env.WHATSAPP_TEST_RECIPIENT;
    if (!recipient) return c.json({ executed: false, reason: "META_TEST_RECIPIENT_REQUIRED" }, 409);
    const decision = await evaluateStoredFreeWhatsAppOutbound(c.env.DB, recipient.replace(/\D/g, ""));
    if (!decision.eligible) return c.json({ executed: false, reason: "WHATSAPP_FREE_MESSAGE_SUPPRESSED", detail: decision.reason }, 409);
    return c.json({ executed: false, reason: "FLOW_LOCALE_VARIANT_UNVERIFIED" }, 409);
  }
  const action = rawAction as MetaActivationAction;
  if ((c.env.WHATSAPP_TEST_MODE === "true" || c.env.DEPLOYMENT_STATE === "ISOLATED_WHATSAPP_TEST") && action !== "send-test") return c.json({ error: "ISOLATED_WHATSAPP_TEST_PATH_ONLY" }, 404);
  const allowed: MetaActivationAction[] = ["phone-state", "waba-subscription", "webhook", "provider", "flow-key", "controlled-test", "send-test", "request-code", "request_code", "verify-code", "verify_code", "register", "subscribe-app"];
  if (!allowed.includes(action)) return c.json({ error: "META_ACTIVATION_ACTION_NOT_FOUND" }, 404);
  if (c.env.WHATSAPP_TEST_RELAY_ENABLED === "true") return c.json({ error: "META_ACTIONS_DISABLED_DURING_RELAY" }, 503);
  let body: Record<string, unknown> = {};
  try {
    const parsed = await c.req.json<unknown>();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return c.json({ error: "META_ACTIVATION_INVALID_REQUEST" }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json({ error: "META_ACTIVATION_INVALID_REQUEST" }, 400);
  }
  if (action === "send-test" && (Object.prototype.hasOwnProperty.call(body, "to") || Object.prototype.hasOwnProperty.call(body, "recipient"))) return c.json({ error: "META_SEND_TEST_RECIPIENT_FIXED" }, 400);
  let messageLocale: "en" | "ur" | undefined;
  if (action === "send-test") {
    const recipient = c.env.WHATSAPP_TEST_RECIPIENT;
    if (!recipient) return c.json({ error: "META_TEST_RECIPIENT_REQUIRED" }, 409);
    const decision = await evaluateStoredFreeWhatsAppOutbound(c.env.DB, recipient.replace(/\D/g, ""));
    if (!decision.eligible) return c.json({ error: "WHATSAPP_FREE_MESSAGE_SUPPRESSED", reason: decision.reason }, 409);
    messageLocale = decision.locale;
  }
  // Only the narrow action inputs below reach the service. Secrets never reach logs, audits, or responses.
  const otp = typeof body.otp === "string" ? body.otp : typeof body.code === "string" ? body.code : undefined;
  const input = (action === "request-code" || action === "request_code")
    ? { codeMethod: body.codeMethod === "VOICE" ? "VOICE" as const : body.codeMethod === "SMS" ? "SMS" as const : undefined, language: typeof body.language === "string" ? body.language : undefined }
    : (action === "verify-code" || action === "verify_code")
      ? { otp }
        : action === "send-test"
          ? { locale: messageLocale, freeMessageEligibilityVerified: true }
          : action === "register"
        ? { pin: typeof body.pin === "string" ? body.pin : undefined }
        : {};
  return c.json(await metaActivation(c).action(action, input));
});

app.post("/api/meta-activation/actions/retry-failed-reply", async (c) => {
  if (!authorized(c)) return c.json({ error: "UNAUTHORIZED" }, 401);
  if (c.env.WHATSAPP_TEST_RELAY_ENABLED === "true") return c.json({ error: "META_DIAGNOSTIC_SEND_DISABLED_DURING_RELAY" }, 503);
  const row = await c.env.DB.prepare("SELECT id,idempotency_key FROM outbound_messages WHERE idempotency_key LIKE 'welcome_reply:%' AND status='FAILED' AND provider_message_id IS NULL ORDER BY updated_at ASC LIMIT 1").first<{ id: string; idempotency_key: string }>();
  if (!row) return c.json({ executed: false, reason: "NO_FAILED_REPLY_ELIGIBLE" });
   const recipient=c.env.WHATSAPP_TEST_RECIPIENT;
   if(!recipient)return c.json({executed:false,reason:"META_TEST_RECIPIENT_REQUIRED"},409);
  const decision=await evaluateStoredFreeWhatsAppOutbound(c.env.DB,recipient.replace(/\D/g,""));
  if(!decision.eligible){
    const reason=`FREE_MESSAGE_BLOCKED:${decision.reason}`;
    await c.env.DB.prepare("UPDATE outbound_messages SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE id=? AND status='FAILED' AND provider_message_id IS NULL").bind(reason,new Date().toISOString(),row.id).run();
    return c.json({executed:false,reason:"WHATSAPP_FREE_MESSAGE_SUPPRESSED",detail:decision.reason},409);
  }
  const claim = await c.env.DB.prepare("UPDATE outbound_messages SET status='RETRYING',attempt_count=attempt_count+1,updated_at=? WHERE id=? AND status='FAILED' AND provider_message_id IS NULL").bind(new Date().toISOString(), row.id).run();
  if (!claim.meta.changes) return c.json({ executed: false, reason: "REPLY_ALREADY_CLAIMED" });
   const provider = adminWhatsAppProvider(c.env);
  try {
    const body=decision.locale==="ur"?"گارڈن شاپ میں خوش آمدید۔ آرڈر شروع کرنے کے لیے START لکھیں۔":"Welcome to Garden Shop. Reply START to begin your order.";
    const sent = await provider.sendText(recipient, formatWhatsAppText(body,decision.locale));
    await c.env.DB.prepare("UPDATE outbound_messages SET status='SENT',provider_message_id=?,updated_at=? WHERE id=?").bind(sent.providerMessageId, new Date().toISOString(), row.id).run();
    return c.json({ executed: true, messageId: sent.providerMessageId, idempotencyKey: row.idempotency_key });
  } catch (error) {
    const safe = error instanceof Error ? error.message.slice(0, 180) : "META_REPLY_FAILED";
    await c.env.DB.prepare("UPDATE outbound_messages SET status='FAILED',last_error=?,updated_at=? WHERE id=?").bind(safe, new Date().toISOString(), row.id).run();
    return c.json({ executed: false, reason: safe, idempotencyKey: row.idempotency_key }, 502);
  }
});

app.get("/payment-amount", (c) => c.html(`<!doctype html><html><head><meta charset="utf-8"><title>Advance Amount | Get Free Seeds</title><style>body{font:16px system-ui;max-width:700px;margin:2rem auto;padding:0 1rem}label{display:block;margin:1rem 0}input{box-sizing:border-box;width:100%;padding:.6rem}button{padding:.6rem .9rem}.status{margin:1rem 0}.error{color:#b00020}.ok{color:green}</style></head><body><nav><a href='/'>Admin home</a> | <a href='/payment-settings'>Payment methods</a></nav><h1>Authoritative advance payment</h1><p>Set the positive PKR delivery/advance amount used for new payment requests. At least one complete enabled payment method is required.</p><label>Amount (PKR)<input id="amount" type="number" min="1" step="1" inputmode="numeric"></label><button id="save">Save amount</button><div id="status" class="status"></div><script>
 const amount=document.querySelector('#amount');const status=document.querySelector('#status');
 async function load(){const r=await fetch('/api/payment-configuration');const d=await r.json();amount.value=d.advanceAmountPkr??'';status.textContent=d.paymentMethodsConfigured?'':'Configure a complete enabled payment method before saving an amount.';status.className='status '+(d.paymentMethodsConfigured?'':'error')}
 document.querySelector('#save').onclick=async()=>{const value=Number(amount.value);const r=await fetch('/api/payment-configuration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({advanceAmountPkr:value})});const d=await r.json();status.textContent=r.ok?'Saved':'Unable to save: '+(d.error||'validation failed');status.className='status '+(r.ok?'ok':'error');if(r.ok)await load()};load().catch(()=>status.textContent='Payment configuration unavailable');</script></body></html>`));

app.get("/catalog", (c) => c.html(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Catalog | Get Free Seeds</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem}nav{margin-bottom:1rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:1rem}.card{border:1px solid #ccc;border-radius:8px;padding:1rem}.card h2{margin-top:0}label{display:block;margin:.6rem 0}input{box-sizing:border-box;width:100%;padding:.5rem}button{padding:.5rem .8rem}.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:.5rem;align-items:end;border-top:1px solid #ddd;padding:1rem 0}.status{margin:.5rem 0}.error{color:#b00020}.ok{color:green}</style></head><body><nav><a href='/'>Admin home</a> | <a href='/payment-settings'>Payment methods</a></nav><h1>Catalog and delivery rates</h1><p>Only values saved here are used for dynamic quotes. New entries start disabled.</p><div class="grid"><section class="card"><h2>Products</h2><form id="product-form"><label>Code<input name="code" required></label><label>Name<input name="name" required></label><label>Category<input name="category" required></label><label>Price (PKR)<input name="pricePkr" type="number" min="1" step="1" required></label><label>Fertilizer price (PKR, optional)<input name="fertilizerPricePkr" type="number" min="1" step="1"></label><label><input name="active" type="checkbox"> Active</label><button>Save new product</button></form><div id="products" class="status">Loading...</div></section><section class="card"><h2>Province delivery rates</h2><form id="rate-form"><label>Province<input name="province" required></label><label>Delivery fee (PKR)<input name="deliveryFeePkr" type="number" min="1" step="1" required></label><label><input name="active" type="checkbox"> Active</label><button>Save new rate</button></form><div id="rates" class="status">Loading...</div></section></div><script>
 const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const value=(form,name)=>form.elements[name].type==='checkbox'?form.elements[name].checked:form.elements[name].value;
 const payload=(form,names)=>Object.fromEntries(names.map((name)=>[name,value(form,name)]));
 async function request(url,method,body){const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(d.error||'Save failed');return d}
  function productForm(item){return '<form class="row" data-product="'+esc(item.id)+'"><input name="code" value="'+esc(item.code)+'" required><input name="name" value="'+esc(item.name)+'" required><input name="category" value="'+esc(item.category)+'" required><input name="pricePkr" type="number" min="1" step="1" value="'+item.pricePkr+'" required><input name="fertilizerPricePkr" type="number" min="1" step="1" value="'+(item.fertilizerPricePkr??'')+'"><label><input name="active" type="checkbox" '+(item.active?'checked':'')+'> Active</label><button>Save</button><button type="button" data-toggle>'+(item.active?'Disable':'Enable')+'</button><span data-status></span></form>'}
  function rateForm(item){return '<form class="row" data-rate="'+esc(item.id)+'"><input name="province" value="'+esc(item.province)+'" required><input name="deliveryFeePkr" type="number" min="1" step="1" value="'+item.deliveryFeePkr+'" required><label><input name="active" type="checkbox" '+(item.active?'checked':'')+'> Active</label><button>Save</button><button type="button" data-toggle>'+(item.active?'Disable':'Enable')+'</button><span data-status></span></form>'}
 async function load(){const [products,rates]=await Promise.all([fetch('/api/catalog/products').then((r)=>r.json()),fetch('/api/catalog/province-delivery-rates').then((r)=>r.json())]);document.querySelector('#products').innerHTML=(products.products||[]).map(productForm).join('')||'No products configured.';document.querySelector('#rates').innerHTML=(rates.rates||[]).map(rateForm).join('')||'No delivery rates configured.';for(const form of document.querySelectorAll('[data-product]'))bind(form,'product');for(const form of document.querySelectorAll('[data-rate]'))bind(form,'rate')}
  function bind(form,type){const names=type==='product'?['code','name','category','pricePkr','fertilizerPricePkr','active']:['province','deliveryFeePkr','active'];const status=form.querySelector('[data-status]');const toggle=form.querySelector('[data-toggle]');form.onsubmit=async(e)=>{e.preventDefault();try{await request('/api/catalog/'+(type==='product'?'products/':'province-delivery-rates/')+form.dataset[type], 'PUT', payload(form,names));status.textContent='Saved';status.className='ok';toggle.textContent=form.elements.active.checked?'Disable':'Enable';}catch(error){status.textContent=error.message;status.className='error'}};toggle.onclick=()=>{form.elements.active.checked=!form.elements.active.checked;form.requestSubmit()}}
 document.querySelector('#product-form').onsubmit=async(e)=>{e.preventDefault();const form=e.currentTarget;try{await request('/api/catalog/products','POST',payload(form,['code','name','category','pricePkr','fertilizerPricePkr','active']));form.reset();await load()}catch(error){alert(error.message)}};
 document.querySelector('#rate-form').onsubmit=async(e)=>{e.preventDefault();const form=e.currentTarget;try{await request('/api/catalog/province-delivery-rates','POST',payload(form,['province','deliveryFeePkr','active']));form.reset();await load()}catch(error){alert(error.message)}};load().catch(()=>{document.querySelector('#products').textContent='Catalog unavailable';document.querySelector('#rates').textContent='Catalog unavailable'});
 </script></body></html>`));
app.get("/api/catalog/products", async (c) => {
  if (!c.env.DB) return c.json({ products: [] });
  const result = await c.env.DB.prepare("SELECT id,code,name,category,price_pkr,fertilizer_price_pkr,pack_quantity,enabled FROM products ORDER BY category,name,code").all();
  return c.json({ products: result.results.map((row) => productView(row as Record<string, unknown>)) });
});

app.get("/api/catalog/province-delivery-rates", async (c) => {
  if (!c.env.DB) return c.json({ rates: [] });
  const result = await c.env.DB.prepare("SELECT id,province,delivery_fee_pkr,enabled FROM province_delivery_rates ORDER BY province").all();
  return c.json({ rates: result.results.map((row) => rateView(row as Record<string, unknown>)) });
});

app.post("/api/catalog/products", async (c) => {
  let product;
  try {
    product = parseProductInput(await c.req.json<Record<string, unknown>>());
  } catch (error) {
    return c.json({ error: catalogError(error) }, 400);
  }
  const id = crypto.randomUUID();
  if (!c.env.DB) return c.json({ ok: true, simulated: true, product: { id, ...product } });
  const now = new Date().toISOString();
  try {
    await c.env.DB.batch([
       c.env.DB.prepare("INSERT INTO products (id,code,name,category,price_pkr,fertilizer_price_pkr,pack_quantity,enabled,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id, product.code, product.name, product.category, product.pricePkr, product.fertilizerPricePkr, product.packQuantity, product.active ? 1 : 0, now, now),
      auditStatement(c.env.DB, "PRODUCT_CREATED", "PRODUCT", id, { code: product.code, category: product.category, pricePkr: product.pricePkr, fertilizerPricePkr: product.fertilizerPricePkr, active: product.active }, now, c.env.ADMIN_EMAIL)
    ]);
  } catch {
    return c.json({ error: "PRODUCT_ALREADY_EXISTS_OR_WRITE_FAILED" }, 409);
  }
  return c.json({ ok: true, product: { id, ...product } });
});

app.on(["POST", "PUT"], "/api/catalog/products/:id", async (c) => {
  if (!c.env.DB) return c.json({ error: "CATALOG_UNAVAILABLE" }, 503);
  const id = c.req.param("id");
   const existing = await c.env.DB.prepare("SELECT id,code,name,category,price_pkr,fertilizer_price_pkr,pack_quantity,enabled FROM products WHERE id=?").bind(id).first<Record<string, unknown>>();
  if (!existing) return c.json({ error: "PRODUCT_NOT_FOUND" }, 404);
  try {
    const body = await c.req.json<Record<string, unknown>>();
    const product = parseProductInput({
      code: body.code ?? existing.code,
      name: body.name ?? existing.name,
      category: body.category ?? existing.category,
      pricePkr: body.pricePkr ?? body.price_pkr ?? existing.price_pkr,
       fertilizerPricePkr: Object.prototype.hasOwnProperty.call(body, "fertilizerPricePkr") ? body.fertilizerPricePkr : Object.prototype.hasOwnProperty.call(body, "fertilizer_price_pkr") ? body.fertilizer_price_pkr : existing.fertilizer_price_pkr,
       packQuantity: body.packQuantity ?? body.pack_quantity ?? existing.pack_quantity,
      active: body.active ?? body.enabled ?? Number(existing.enabled) === 1
    });
    const now = new Date().toISOString();
    await c.env.DB.batch([
       c.env.DB.prepare("UPDATE products SET code=?,name=?,category=?,price_pkr=?,fertilizer_price_pkr=?,pack_quantity=?,enabled=?,updated_at=? WHERE id=?").bind(product.code, product.name, product.category, product.pricePkr, product.fertilizerPricePkr, product.packQuantity, product.active ? 1 : 0, now, id),
      auditStatement(c.env.DB, "PRODUCT_UPDATED", "PRODUCT", id, { code: product.code, category: product.category, pricePkr: product.pricePkr, fertilizerPricePkr: product.fertilizerPricePkr, active: product.active }, now, c.env.ADMIN_EMAIL)
    ]);
    return c.json({ ok: true, product: { id, ...product } });
  } catch (error) {
    if (error instanceof Error && /^CATALOG_|^PRODUCT_|^FERTILIZER_/.test(error.message)) return c.json({ error: catalogError(error) }, 400);
    return c.json({ error: "PRODUCT_ALREADY_EXISTS_OR_WRITE_FAILED" }, 409);
  }
});

app.post("/api/catalog/province-delivery-rates", async (c) => {
  let rate;
  try {
    rate = parseProvinceDeliveryRateInput(await c.req.json<Record<string, unknown>>());
  } catch (error) {
    return c.json({ error: catalogError(error) }, 400);
  }
  const id = crypto.randomUUID();
  if (!c.env.DB) return c.json({ ok: true, simulated: true, rate: { id, ...rate } });
  const now = new Date().toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO province_delivery_rates (id,province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES (?,?,?,?,?,?)").bind(id, rate.province, rate.deliveryFeePkr, rate.active ? 1 : 0, now, now),
      auditStatement(c.env.DB, "PROVINCE_DELIVERY_RATE_CREATED", "PROVINCE_DELIVERY_RATE", id, { province: rate.province, deliveryFeePkr: rate.deliveryFeePkr, active: rate.active }, now, c.env.ADMIN_EMAIL)
    ]);
  } catch {
    return c.json({ error: "PROVINCE_ALREADY_EXISTS_OR_WRITE_FAILED" }, 409);
  }
  return c.json({ ok: true, rate: { id, ...rate } });
});

app.on(["POST", "PUT"], "/api/catalog/province-delivery-rates/:id", async (c) => {
  if (!c.env.DB) return c.json({ error: "CATALOG_UNAVAILABLE" }, 503);
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT id,province,delivery_fee_pkr,enabled FROM province_delivery_rates WHERE id=?").bind(id).first<Record<string, unknown>>();
  if (!existing) return c.json({ error: "PROVINCE_DELIVERY_RATE_NOT_FOUND" }, 404);
  try {
    const body = await c.req.json<Record<string, unknown>>();
    const rate = parseProvinceDeliveryRateInput({
      province: body.province ?? existing.province,
      deliveryFeePkr: body.deliveryFeePkr ?? body.delivery_fee_pkr ?? existing.delivery_fee_pkr,
      active: body.active ?? body.enabled ?? Number(existing.enabled) === 1
    });
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE province_delivery_rates SET province=?,delivery_fee_pkr=?,enabled=?,updated_at=? WHERE id=?").bind(rate.province, rate.deliveryFeePkr, rate.active ? 1 : 0, now, id),
      auditStatement(c.env.DB, "PROVINCE_DELIVERY_RATE_UPDATED", "PROVINCE_DELIVERY_RATE", id, { province: rate.province, deliveryFeePkr: rate.deliveryFeePkr, active: rate.active }, now, c.env.ADMIN_EMAIL)
    ]);
    return c.json({ ok: true, rate: { id, ...rate } });
  } catch (error) {
    if (error instanceof Error && /^CATALOG_|^DELIVERY_|^PROVINCE_/.test(error.message)) return c.json({ error: catalogError(error) }, 400);
    return c.json({ error: "PROVINCE_ALREADY_EXISTS_OR_WRITE_FAILED" }, 409);
  }
});

app.get("/api/leads", async (c) => {
  if (!c.env.DB) return c.json({ leads: [] });
  const source = c.req.query("source");
  const query = "SELECT l.id AS lead_id, l.status, l.capi_event_id, o.id AS order_id, o.order_number, o.state AS order_state, c.full_name, c.city, ls.source, ls.provider_lead_id, ls.meta_form_id, ls.provider_created_time, ls.campaign_id, ls.ad_set_id, ls.ad_id FROM leads l JOIN orders o ON o.id=l.order_id JOIN customers c ON c.id=l.customer_id LEFT JOIN lead_sources ls ON ls.lead_id=l.id" + (source ? " WHERE ls.source=?" : "") + " ORDER BY l.created_at DESC";
  try {
    const result = source ? await c.env.DB.prepare(query).bind(source).all() : await c.env.DB.prepare(query).all();
    return c.json({ leads: result.results });
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "LEADS_UNAVAILABLE");
    throw error;
  }
});

app.get("/api/payment-methods", async (c) => {
  if (!c.env.DB) return c.json({ paymentMethods: [] });
  c.header("Cache-Control", "private, no-store");
  try {
    const result = await c.env.DB.prepare("SELECT pm.*,EXISTS(SELECT 1 FROM payment_qr_assets qa WHERE qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND TRIM(qa.independent_evidence_ref)<>'') AS qr_asset_verified FROM payment_methods pm ORDER BY pm.sort_order, pm.method").all();
    return c.json({ paymentMethods: await Promise.all(result.results.map(async (row) => { const values = row as Record<string, unknown>; const method = normalizePaymentMethodRow(values); const translationWarnings: string[] = []; const englishCopy = [method.heading, method.instructions, method.referenceInstruction, method.shortInstructions, method.receiptInstructions, method.paymentHelpCopy, method.statusCopy]; if (englishCopy.some((value) => value && /[\u0600-\u06ff]/u.test(value))) translationWarnings.push("PAYMENT_COPY_LANGUAGE_MIXED"); if (!method.instructions?.trim() || !method.receiptInstructions?.trim()) translationWarnings.push("PAYMENT_ENGLISH_TRANSLATION_MISSING"); if (!hasPaymentMessagePlaceholders(method, "en") || !hasPaymentMessagePlaceholders(method, "ur")) translationWarnings.push("PAYMENT_COPY_PLACEHOLDER_MISSING"); if (!method.headingUr?.trim() || !method.instructionsUr?.trim() || !method.referenceInstructionUr?.trim() || !method.receiptInstructionsUr?.trim()) translationWarnings.push("PAYMENT_URDU_TRANSLATION_MISSING"); return { ...method, reviewSnapshot: await paymentReviewSnapshot(values), translationWarnings, qrDeliveryStatus: method.qrR2Key ? (method.qrOwnerVerified && Number(values.qr_asset_verified) === 1 ? "READY" : "BLOCKED_OWNERSHIP_UNVERIFIED") : "TEXT_ONLY" }; })) });
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "PAYMENT_SETTINGS_UNAVAILABLE");
    throw error;
  }
});

app.get("/api/payment-configuration", async (c) => {
  if (!c.env.DB) return c.json({ advanceAmountPkr: null, paymentMethodsConfigured: false });
  try {
    const [configuration, methods] = await Promise.all([
      c.env.DB.prepare("SELECT advance_amount_pkr FROM payment_configuration WHERE id=1").first<{ advance_amount_pkr?: number | null }>(),
      c.env.DB.prepare("SELECT pm.* FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND TRIM(qa.independent_evidence_ref)<>'' WHERE pm.enabled=1 AND pm.qr_owner_verified=1 ORDER BY pm.sort_order, pm.method").all()
    ]);
    const configs = methods.results.map((row) => normalizePaymentMethodRow(row as Record<string, unknown>));
    return c.json({ advanceAmountPkr: configuration?.advance_amount_pkr == null ? null : Number(configuration.advance_amount_pkr), paymentMethodsConfigured: hasCompleteEnabledPaymentMethod(configs) });
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "PAYMENT_CONFIGURATION_UNAVAILABLE");
    throw error;
  }
});

app.post("/api/payment-configuration", async (c) => {
  let amount: number;
  try {
    const body = await c.req.json<{ advanceAmountPkr?: unknown }>();
    amount = validatePaymentAmount(body.advanceAmountPkr);
  } catch (error) {
    return c.json({ error: error instanceof Error && error.message === "PAYMENT_AMOUNT_INVALID" ? error.message : "PAYMENT_AMOUNT_INVALID" }, 400);
  }
  if (!c.env.DB) return c.json({ ok: true, simulated: true, advanceAmountPkr: amount });
  const methods = await c.env.DB.prepare("SELECT pm.* FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND TRIM(qa.independent_evidence_ref)<>'' WHERE pm.enabled=1 AND pm.qr_owner_verified=1").all();
  const configs = methods.results.map((row) => normalizePaymentMethodRow(row as Record<string, unknown>));
  if (!hasCompleteEnabledPaymentMethod(configs)) return c.json({ error: "PAYMENT_METHOD_NOT_CONFIGURED" }, 400);
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO payment_configuration (id,advance_amount_pkr,updated_at,updated_by) VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET advance_amount_pkr=excluded.advance_amount_pkr,updated_at=excluded.updated_at,updated_by=excluded.updated_by").bind(amount, now, c.env.ADMIN_EMAIL),
    c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_CONFIGURATION_UPDATED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_CONFIGURATION", "1", crypto.randomUUID(), JSON.stringify({ advanceAmountPkr: amount }), now)
  ]);
  return c.json({ ok: true, advanceAmountPkr: amount });
});

app.post("/api/payment-methods/:method/beneficiary-approval", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!authorized(c) || !c.env.DB) return c.json({ error: "PAYMENT_CONFIGURATION_UNAVAILABLE" }, 503);
  const methodResult = PaymentMethod.safeParse(c.req.param("method").toUpperCase());
  if (!methodResult.success) return c.json({ error: "PAYMENT_METHOD_INVALID" }, 400);
  let body: { evidenceRef?: unknown; confirmed?: unknown; reviewSnapshot?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: "INVALID_REQUEST" }, 400);
  const evidenceRef = typeof body.evidenceRef === "string" ? body.evidenceRef.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{5,127}$/.test(evidenceRef) || body.confirmed !== true) return c.json({ error: "INDEPENDENT_PROVIDER_EVIDENCE_REQUIRED" }, 400);
  const method = methodResult.data;
  const current = await c.env.DB.prepare("SELECT * FROM payment_methods WHERE method=?").bind(method).first<Record<string, unknown>>();
  if (!current) return c.json({ error: "PAYMENT_METHOD_NOT_FOUND" }, 404);
  if (typeof body.reviewSnapshot !== "string" || body.reviewSnapshot !== await paymentReviewSnapshot(current)) return c.json({ error: "PAYMENT_BENEFICIARY_REVIEW_STALE" }, 409);
  if (Number(current.enabled) === 1 || Number(current.qr_owner_verified) === 1) return c.json({ error: "PAYMENT_BENEFICIARY_ALREADY_REVIEWED" }, 409);
  const qrR2Key = String(current.qr_r2_key ?? "");
  const qrSha256 = String(current.qr_sha256 ?? "");
  if (!qrR2Key || !/^[a-f0-9]{64}$/i.test(qrSha256)) return c.json({ error: "PAYMENT_QR_INTEGRITY_NOT_READY" }, 409);
  const asset = await c.env.DB.prepare("SELECT derivative_r2_key,derivative_sha256,derivative_mime_type,derivative_size_bytes,active,decoder_agreement,payload_match,scan_pass,independent_ownership_verified,independent_evidence_ref FROM payment_qr_assets WHERE method=? AND active=1").bind(method).first<Record<string, unknown>>();
  if (!asset || asset.derivative_r2_key !== qrR2Key || asset.derivative_sha256 !== qrSha256 || asset.derivative_mime_type !== current.qr_mime_type || Number(asset.derivative_size_bytes) !== Number(current.qr_size_bytes) || Number(asset.decoder_agreement) !== 1 || Number(asset.payload_match) !== 1 || Number(asset.scan_pass) !== 1 || Number(asset.independent_ownership_verified) !== 0 || asset.independent_evidence_ref != null || Number(current.enabled) !== 0 || Number(current.qr_owner_verified) !== 0) return c.json({ error: "PAYMENT_QR_INTEGRITY_NOT_READY" }, 409);
  const config = normalizePaymentMethodRow({ ...current, enabled: 1 });
  try { validatePaymentLocaleCopy(config); } catch { return c.json({ error: "PAYMENT_METHOD_COPY_INCOMPLETE" }, 409); }
  if (!isPaymentMethodComplete(config) || !isPaymentMethodLocaleComplete(config, "en") || !isPaymentMethodLocaleComplete(config, "ur")) return c.json({ error: "PAYMENT_METHOD_COPY_INCOMPLETE" }, 409);
  const reviewer = c.req.header("cf-access-authenticated-user-email")!;
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  const correlationId = crypto.randomUUID();
  const metadata = JSON.stringify({ method, evidenceRef, qrSha256, reviewSnapshot: body.reviewSnapshot, enabledAfterApproval: true });
  const unchanged = paymentReviewColumns.map((column) => `pm.${column} IS ?`).join(" AND ");
  const reviewedValues = paymentReviewColumns.map((column) => current[column] ?? null);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE payment_qr_assets SET independent_ownership_verified=1,independent_evidence_ref=? WHERE method=? AND derivative_r2_key=? AND derivative_sha256=? AND derivative_mime_type IS ? AND derivative_size_bytes IS ? AND active=1 AND decoder_agreement=1 AND payload_match=1 AND scan_pass=1 AND independent_ownership_verified=0 AND independent_evidence_ref IS NULL AND EXISTS (SELECT 1 FROM payment_methods pm WHERE ${unchanged})`).bind(evidenceRef, method, qrR2Key, qrSha256, current.qr_mime_type, current.qr_size_bytes, ...reviewedValues),
      c.env.DB.prepare("UPDATE payment_methods SET qr_owner_verified=1,enabled=1,updated_at=?,updated_by=? WHERE method=? AND changes()=1 AND enabled=0 AND qr_owner_verified=0 AND EXISTS (SELECT 1 FROM payment_qr_assets qa WHERE qa.method=payment_methods.method AND qa.derivative_r2_key=payment_methods.qr_r2_key AND qa.derivative_sha256=payment_methods.qr_sha256 AND qa.derivative_mime_type=payment_methods.qr_mime_type AND qa.derivative_size_bytes=payment_methods.qr_size_bytes AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref=?)").bind(now, reviewer, method, evidenceRef),
      // json() deliberately aborts the transactional batch if this request did not enable exactly one method.
      // A zero-row update is not a SQL error by itself and must not commit partial evidence or a losing audit.
      c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'PAYMENT_BENEFICIARY_REVIEW_STALE' END),?)").bind(auditId, "PAYMENT_BENEFICIARY_APPROVED_AND_ENABLED", "ADMIN", reviewer, "PAYMENT_METHOD", method, correlationId, metadata, now)
    ]);
  } catch {
    return c.json({ error: "PAYMENT_BENEFICIARY_REVIEW_STALE" }, 409);
  }
  return c.json({ ok: true, method, enabled: true, reviewer, approvedAt: now, qrSha256 });
});

app.get("/api/configuration", async (c) => {
  try {
    const methods = c.env.DB ? (await c.env.DB.prepare("SELECT * FROM payment_methods ORDER BY sort_order, method").all()).results.map((row) => normalizePaymentMethodRow(row as Record<string, unknown>)) : [];
    const amount = c.env.DB ? await c.env.DB.prepare("SELECT advance_amount_pkr FROM payment_configuration WHERE id=1").first<{ advance_amount_pkr?: number | null }>() : null;
    const advanceAmountPkr = amount?.advance_amount_pkr == null ? null : Number(amount.advance_amount_pkr);
    return c.json({ advanceAmountPkr, paymentMethods: methods.map((method) => paymentInstructions(method)), whatsappState: c.env.DEPLOYMENT_STATE, metaProviderEnabled: false });
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "PAYMENT_CONFIGURATION_UNAVAILABLE");
    throw error;
  }
});

app.post("/api/payment-methods/:method", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const method = PaymentMethod.parse(c.req.param("method").toUpperCase());
  const body = await c.req.json<{ recipientName?: unknown; tillId?: unknown; instructions?: unknown; instructionsUr?: unknown; referenceInstruction?: unknown; referenceInstructionUr?: unknown; heading?: unknown; headingUr?: unknown; qrCaption?: unknown; qrCaptionUr?: unknown; shortInstructions?: unknown; shortInstructionsUr?: unknown; receiptInstructions?: unknown; receiptInstructionsUr?: unknown; paymentHelpCopy?: unknown; paymentHelpCopyUr?: unknown; statusCopy?: unknown; statusCopyUr?: unknown; enabled?: unknown; sortOrder?: unknown; qrOwnerVerified?: unknown }>();
  if (Object.hasOwn(body, "qrOwnerVerified")) return c.json({ error: "QR_OWNERSHIP_REQUIRES_INDEPENDENT_EVIDENCE" }, 400);
  const current = c.env.DB ? await c.env.DB.prepare("SELECT * FROM payment_methods WHERE method=?").bind(method).first<Record<string, unknown>>() : undefined;
  try {
    const candidate = {
      id: String(current?.id ?? `payment-method-${method.toLowerCase()}`),
      method,
      displayName: String(current?.display_name ?? (method === "BANK_TRANSFER" ? "Bank Transfer" : method === "EASYPAISA" ? "Easypaisa" : "JazzCash")),
      recipientName: paymentCopy(body.recipientName, current?.recipient_name),
      tillId: paymentCopy(body.tillId, current?.till_id),
      instructions: paymentCopy(body.instructions, current?.instructions),
      instructionsUr: paymentCopy(body.instructionsUr, current?.instructions_ur),
      referenceInstruction: paymentCopy(body.referenceInstruction, current?.reference_instruction),
      referenceInstructionUr: paymentCopy(body.referenceInstructionUr, current?.reference_instruction_ur),
      heading: paymentCopy(body.heading, current?.heading),
      headingUr: paymentCopy(body.headingUr, current?.heading_ur),
      qrCaption: paymentCopy(body.qrCaption, current?.qr_caption),
      qrCaptionUr: paymentCopy(body.qrCaptionUr, current?.qr_caption_ur),
      shortInstructions: paymentCopy(body.shortInstructions, current?.short_instructions),
      shortInstructionsUr: paymentCopy(body.shortInstructionsUr, current?.short_instructions_ur),
      receiptInstructions: paymentCopy(body.receiptInstructions, current?.receipt_instructions),
      receiptInstructionsUr: paymentCopy(body.receiptInstructionsUr, current?.receipt_instructions_ur),
      paymentHelpCopy: paymentCopy(body.paymentHelpCopy, current?.payment_help_copy),
      paymentHelpCopyUr: paymentCopy(body.paymentHelpCopyUr, current?.payment_help_copy_ur),
      statusCopy: paymentCopy(body.statusCopy, current?.status_copy),
      statusCopyUr: paymentCopy(body.statusCopyUr, current?.status_copy_ur),
      enabled: body.enabled === undefined ? Number(current?.enabled ?? 0) === 1 : body.enabled === true,
      sortOrder: body.sortOrder === undefined ? Number(current?.sort_order ?? 100) : Number.isInteger(body.sortOrder) ? Number(body.sortOrder) : 100,
    };
    const recipientChanged = Boolean(current) && ((candidate.recipientName ?? null) !== (current?.recipient_name ?? null) || (candidate.tillId ?? null) !== (current?.till_id ?? null));
    if (recipientChanged) candidate.enabled = false;
    validatePaymentLocaleCopy(candidate);
   if (candidate.enabled && !isPaymentMethodComplete(candidate)) return c.json({ error: "PAYMENT_METHOD_INCOMPLETE", message: "Enabled payment methods require a recipient name and instructions." }, 400);
   if (candidate.enabled && (!candidate.headingUr?.trim() || !candidate.instructionsUr?.trim() || !candidate.referenceInstructionUr?.trim() || !candidate.receiptInstructionsUr?.trim())) return c.json({ error: "PAYMENT_URDU_TRANSLATION_MISSING", message: "Add a distinct Urdu heading, payment instruction, reference instruction, and receipt instruction before enabling this method." }, 400);
   if (candidate.enabled && (!hasPaymentMessagePlaceholders(candidate, "en") || !hasPaymentMessagePlaceholders(candidate, "ur"))) return c.json({ error: "PAYMENT_COPY_PLACEHOLDER_MISSING", message: "English and Urdu instructions must include {amount}, {recipientName}, {orderNumber}, and {tillId} when an account identifier is configured." }, 400);
   if (candidate.enabled && !isPaymentMethodLocaleComplete(candidate, "ur")) return c.json({ error: "PAYMENT_URDU_TRANSLATION_MISSING", message: "Complete the Urdu copy before enabling this method." }, 400);
   if (candidate.enabled) {
     const ownership = current && Number(current.qr_owner_verified) === 1 && current.qr_r2_key
       ? await c.env.DB?.prepare("SELECT 1 FROM payment_qr_assets WHERE method=? AND derivative_r2_key=? AND active=1 AND decoder_agreement=1 AND payload_match=1 AND scan_pass=1 AND independent_ownership_verified=1 AND independent_evidence_ref IS NOT NULL AND TRIM(independent_evidence_ref)<>''").bind(method, current.qr_r2_key).first()
       : undefined;
     if (!ownership) return c.json({ error: "PAYMENT_RECIPIENT_OWNERSHIP_UNVERIFIED", message: "Do not enable this payment method until independent recipient evidence is recorded for its QR asset." }, 400);
   }
    if (!c.env.DB) return c.json({ ok: true, simulated: true, configured: isPaymentMethodComplete(candidate) });
    const now = new Date().toISOString();
    if (recipientChanged) {
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE payment_methods SET enabled=0,qr_owner_verified=0,updated_at=?,updated_by=? WHERE method=?").bind(now, c.env.ADMIN_EMAIL, method),
        c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_RECIPIENT_CHANGE_REVERIFICATION_STARTED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_METHOD", method, crypto.randomUUID(), JSON.stringify({ method, methodDisabled: true, independentReverificationRequired: true }), now)
      ]);
    }
    const enabledChanged = current && body.enabled !== undefined && candidate.enabled !== (Number(current.enabled ?? 0) === 1);
    if (current && !recipientChanged && !enabledChanged) {
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE payment_methods SET instructions=?,instructions_ur=?,reference_instruction=?,reference_instruction_ur=?,heading=?,heading_ur=?,qr_caption=?,qr_caption_ur=?,short_instructions=?,short_instructions_ur=?,receipt_instructions=?,receipt_instructions_ur=?,payment_help_copy=?,payment_help_copy_ur=?,status_copy=?,status_copy_ur=?,sort_order=?,updated_at=?,updated_by=? WHERE method=?").bind(candidate.instructions ?? null, candidate.instructionsUr ?? null, candidate.referenceInstruction ?? null, candidate.referenceInstructionUr ?? null, candidate.heading ?? null, candidate.headingUr ?? null, candidate.qrCaption ?? null, candidate.qrCaptionUr ?? null, candidate.shortInstructions ?? null, candidate.shortInstructionsUr ?? null, candidate.receiptInstructions ?? null, candidate.receiptInstructionsUr ?? null, candidate.paymentHelpCopy ?? null, candidate.paymentHelpCopyUr ?? null, candidate.statusCopy ?? null, candidate.statusCopyUr ?? null, candidate.sortOrder, now, c.env.ADMIN_EMAIL, method),
        c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_METHOD_UPDATED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_METHOD", method, crypto.randomUUID(), JSON.stringify({ method, requestedEnabled: candidate.enabled, sortOrder: candidate.sortOrder }), now)
      ]);
      const saved = await c.env.DB.prepare("SELECT enabled,qr_owner_verified FROM payment_methods WHERE method=?").bind(method).first<{ enabled: number; qr_owner_verified: number }>();
      const enabled = Number(saved?.enabled ?? 0) === 1;
      const qrOwnerVerified = Number(saved?.qr_owner_verified ?? 0) === 1;
      return c.json({ ok: true, configured: enabled && qrOwnerVerified && isPaymentMethodComplete(candidate), enabled, qrOwnerVerified, reverificationRequired: false });
    }
   await c.env.DB.batch([
     c.env.DB.prepare("INSERT INTO payment_methods (id,method,display_name,recipient_name,till_id,instructions,instructions_ur,reference_instruction,reference_instruction_ur,heading,heading_ur,qr_caption,qr_caption_ur,short_instructions,short_instructions_ur,receipt_instructions,receipt_instructions_ur,payment_help_copy,payment_help_copy_ur,status_copy,status_copy_ur,enabled,sort_order,updated_at,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(method) DO UPDATE SET recipient_name=excluded.recipient_name,till_id=excluded.till_id,instructions=excluded.instructions,instructions_ur=excluded.instructions_ur,reference_instruction=excluded.reference_instruction,reference_instruction_ur=excluded.reference_instruction_ur,heading=excluded.heading,heading_ur=excluded.heading_ur,qr_caption=excluded.qr_caption,qr_caption_ur=excluded.qr_caption_ur,short_instructions=excluded.short_instructions,short_instructions_ur=excluded.short_instructions_ur,receipt_instructions=excluded.receipt_instructions,receipt_instructions_ur=excluded.receipt_instructions_ur,payment_help_copy=excluded.payment_help_copy,payment_help_copy_ur=excluded.payment_help_copy_ur,status_copy=excluded.status_copy,status_copy_ur=excluded.status_copy_ur,enabled=excluded.enabled,sort_order=excluded.sort_order,updated_at=excluded.updated_at,updated_by=excluded.updated_by").bind(candidate.id, candidate.method, candidate.displayName, candidate.recipientName ?? null, candidate.tillId ?? null, candidate.instructions ?? null, candidate.instructionsUr ?? null, candidate.referenceInstruction ?? null, candidate.referenceInstructionUr ?? null, candidate.heading ?? null, candidate.headingUr ?? null, candidate.qrCaption ?? null, candidate.qrCaptionUr ?? null, candidate.shortInstructions ?? null, candidate.shortInstructionsUr ?? null, candidate.receiptInstructions ?? null, candidate.receiptInstructionsUr ?? null, candidate.paymentHelpCopy ?? null, candidate.paymentHelpCopyUr ?? null, candidate.statusCopy ?? null, candidate.statusCopyUr ?? null, candidate.enabled ? 1 : 0, candidate.sortOrder, now, c.env.ADMIN_EMAIL),
      c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_METHOD_UPDATED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_METHOD", method, crypto.randomUUID(), JSON.stringify({ method, requestedEnabled: candidate.enabled, sortOrder: candidate.sortOrder }), now)
   ]);
    const saved = await c.env.DB.prepare("SELECT enabled,qr_owner_verified FROM payment_methods WHERE method=?").bind(method).first<{ enabled: number; qr_owner_verified: number }>();
    const enabled = Number(saved?.enabled ?? 0) === 1;
    const qrOwnerVerified = Number(saved?.qr_owner_verified ?? 0) === 1;
    return c.json({ ok: true, configured: enabled && qrOwnerVerified && isPaymentMethodComplete(candidate), enabled, qrOwnerVerified, reverificationRequired: recipientChanged });
   } catch (error) {
      const code = error instanceof Error && ["PAYMENT_COPY_INVALID", "PAYMENT_COPY_LANGUAGE_MIXED", "PAYMENT_URDU_TRANSLATION_DUPLICATED", "PAYMENT_URDU_TRANSLATION_MISSING"].includes(error.message) ? error.message : "PAYMENT_METHOD_INVALID";
      const message = code === "PAYMENT_COPY_LANGUAGE_MIXED" ? "Move Urdu text to its matching Urdu field; English fields must use English text." : code === "PAYMENT_URDU_TRANSLATION_DUPLICATED" ? "Enter an Urdu translation instead of repeating the English field." : code === "PAYMENT_URDU_TRANSLATION_MISSING" ? "Enter Urdu-script copy in the matching Urdu field." : "Check the payment settings and try again.";
      return c.json({ error: code, message }, 400);
   }
});

app.post("/api/payment-methods/:method/qr", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  const method = PaymentMethod.parse(c.req.param("method").toUpperCase());
  if (!c.env.DB || !c.env.RECEIPTS) return c.json({ error: "PAYMENT_CONFIGURATION_UNAVAILABLE" }, 503);
  const mimeType = c.req.header("content-type")?.split(";", 1)[0] ?? "";
  const body = await c.req.arrayBuffer();
  try {
    const stored = await storePaymentQr(c.env.RECEIPTS, method, body, mimeType);
    const now = new Date().toISOString();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE payment_methods SET qr_r2_key=?, qr_sha256=?, qr_mime_type=?, qr_size_bytes=?, qr_owner_verified=0, updated_at=?, updated_by=? WHERE method=?").bind(stored.objectKey, stored.sha256, mimeType, stored.sizeBytes, now, c.env.ADMIN_EMAIL, method),
        c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_QR_REPLACED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT_METHOD", method, crypto.randomUUID(), JSON.stringify({ method, sha256: stored.sha256, sizeBytes: stored.sizeBytes }), now)
      ]);
    } catch (error) {
      throw error;
    }
    return c.json({ ok: true, method, qrR2Key: stored.objectKey, sha256: stored.sha256, sizeBytes: stored.sizeBytes });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "PAYMENT_QR_UPLOAD_FAILED" }, 400);
  }
});

app.get("/api/payment-methods/:method/qr", async (c) => {
  const method = PaymentMethod.parse(c.req.param("method").toUpperCase());
  if (!c.env.DB || !c.env.RECEIPTS) return c.json({ error: "PAYMENT_CONFIGURATION_UNAVAILABLE" }, 503);
  try {
    const row = await c.env.DB.prepare("SELECT qr_r2_key, qr_mime_type FROM payment_methods WHERE method=?").bind(method).first<{ qr_r2_key?: string; qr_mime_type?: string }>();
    if (!row?.qr_r2_key) return c.json({ error: "PAYMENT_QR_NOT_CONFIGURED" }, 404);
    const object = await c.env.RECEIPTS.get(row.qr_r2_key);
    if (!object) return c.json({ error: "PAYMENT_QR_NOT_FOUND" }, 404);
    return new Response(object.body, { headers: { "Content-Type": row.qr_mime_type ?? "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "PAYMENT_QR_UNAVAILABLE");
    throw error;
  }
});

function fulfillmentEvidenceSql(orderAlias: string): string {
  return `(${orderAlias}.order_number<>'FS-261019-000001' AND NOT EXISTS(SELECT 1 FROM cod_order_details held WHERE held.order_id=${orderAlias}.id AND held.test_hold<>0) AND (
    (NOT EXISTS(SELECT 1 FROM cod_order_details sidecar WHERE sidecar.order_id=${orderAlias}.id) AND EXISTS(SELECT 1 FROM payments approved WHERE approved.order_id=${orderAlias}.id AND ${advanceFulfillmentEvidenceSql(orderAlias, "approved")}))
    OR EXISTS(SELECT 1 FROM cod_order_details confirmed_cod WHERE confirmed_cod.order_id=${orderAlias}.id AND confirmed_cod.test_hold=0 AND confirmed_cod.status=${orderAlias}.state AND ${orderAlias}.payment_status='COD_PENDING' AND ${codConfirmationEvidenceSql(orderAlias, "confirmed_cod")})
    OR (${orderAlias}.payment_status='PAID' AND EXISTS(SELECT 1 FROM cod_historical_mo_receipts historical WHERE historical.order_id=${orderAlias}.id AND historical.received_amount_pkr=${orderAlias}.total_payable))
    OR (${orderAlias}.payment_status='PAID' AND EXISTS(SELECT 1 FROM cod_order_details settled JOIN cod_mo_receipts mo ON mo.order_id=settled.order_id WHERE settled.order_id=${orderAlias}.id AND settled.status='PAID'))
  ))`;
}

const ORDER_ADMIN_SELECT = `SELECT o.id,o.order_number,o.state,o.payment_status,o.internal_sequence,o.internal_sequence_date,o.total_payable,o.province,o.created_at,o.updated_at,
  o.cancelled_at,o.cancelled_by,o.cancellation_reason,o.archived_at,o.archived_by,o.archive_reason,
  (SELECT created_at FROM audit_log confirmation WHERE confirmation.entity_type='ORDER' AND confirmation.entity_id=o.id AND confirmation.action='ORDER_CONFIRMED' ORDER BY confirmation.created_at DESC LIMIT 1) AS order_confirmed_at,
  (SELECT last_inbound_at FROM whatsapp_conversations wc WHERE wc.wa_id=c.wa_id) AS last_inbound_at,
  CASE WHEN cod.order_id IS NOT NULL OR p.method IS NOT NULL THEN 'SELECTED' WHEN EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND j.status IN ('DEAD_LETTER','PERMANENT_FAILURE')) OR EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status IN ('FAILED','PERMANENT_FAILURE')) THEN 'FAILED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status='READ') THEN 'READ' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status='DELIVERED') THEN 'DELIVERED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status IN ('SENT','SENDING')) OR EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND j.status='SENT') THEN 'SENT' WHEN EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND j.status IN ('PENDING','RETRY','QUEUED')) THEN 'PENDING' ELSE 'UNKNOWN' END AS payment_choice_status,
  CASE WHEN cod.order_id IS NOT NULL THEN 'NOT_APPLICABLE' WHEN EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND j.status IN ('DEAD_LETTER','PERMANENT_FAILURE')) THEN 'FAILED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status='READ') THEN 'READ' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status='DELIVERED') THEN 'DELIVERED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status IN ('SENT','SENDING')) OR EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND j.status='SENT') THEN 'SENT' ELSE 'NOT_SENT' END AS payment_instruction_status,
  c.full_name,c.delivery_address,c.nearby_place,c.city,c.contact_number,c.normalized_phone,c.normalized_contact_number,c.whatsapp_number,c.normalized_whatsapp_number,c.wa_id,c.whatsapp_username,
  p.id AS payment_id,p.method,p.expected_amount,p.approved_amount,p.review_state,p.submitted_at,p.approved_by,p.approved_at,p.rejection_reason,p.customer_transaction_reference,p.created_at AS payment_created_at,p.updated_at AS payment_updated_at,
  cod.status AS cod_status,cod.test_hold AS cod_test_hold,cod.base_amount_pkr AS cod_base_amount_pkr,cod.cod_fee_pkr,cod.quoted_total_pkr AS cod_quoted_total_pkr,cod.collection_at AS cod_collection_at,cod.remittance_at AS cod_remittance_at,mo.received_at AS cod_mo_received_at,historical_mo.order_id AS historical_mo_order_id,historical_mo.received_at AS historical_mo_received_at,historical_mo.receipt_date AS historical_mo_receipt_date,historical_mo.received_amount_pkr AS historical_mo_amount_pkr,
  EXISTS(SELECT 1 FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.derivative_sha256=pm.qr_sha256 AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND trim(qa.independent_evidence_ref)<>'' WHERE pm.method=p.method AND pm.enabled=1 AND pm.qr_owner_verified=1) AS payment_method_verified,
  EXISTS(SELECT 1 FROM outbox_jobs ref_request WHERE ref_request.entity_id=p.id AND ref_request.kind='WHATSAPP_TRANSACTION_REFERENCE_REQUEST' AND ref_request.status IN ('SENT','PENDING','RETRY')) AS reference_request_sent,
  EXISTS(SELECT 1 FROM audit_log tracking WHERE tracking.entity_type='ORDER' AND tracking.entity_id=o.id AND tracking.action='ORDER_TRACKING_ASSIGNED') AS has_tracking_number,
  (SELECT COUNT(*) FROM payment_receipts receipt_count WHERE receipt_count.order_id=o.id) AS receipt_count,
   COALESCE((SELECT json_group_array(json_object('id',items.id,'itemType',items.item_type,'productCode',items.product_code,'description',items.description,'quantity',items.quantity,'unitPricePkr',items.unit_price_pkr,'lineTotalPkr',items.line_total_pkr,'createdAt',items.created_at)) FROM order_items items WHERE items.order_id=o.id),'[]') AS items_json,
   COALESCE((SELECT json_group_array(json_object('id',receipts.id,'paymentId',receipts.payment_id,'objectKey',receipts.r2_object_key,'mimeType',receipts.mime_type,'sizeBytes',receipts.size_bytes,'submittedAt',receipts.submitted_at,'createdAt',receipts.created_at)) FROM payment_receipts receipts WHERE receipts.order_id=o.id),'[]') AS receipts_json,
   ${codConfirmationEvidenceSql("o", "cod")} AS cod_confirmation_verified,
   ${paymentApprovalEvidenceSql("o", "p")} AS payment_approval_evidence_verified,
    ${fulfillmentEvidenceSql("o")} AS fulfillment_evidence_verified,
    1 AS tracking_evidence_available
  FROM orders o JOIN customers c ON c.id=o.customer_id
  LEFT JOIN payments p ON p.order_id=o.id
  LEFT JOIN cod_order_details cod ON cod.order_id=o.id
  LEFT JOIN cod_mo_receipts mo ON mo.order_id=o.id
  LEFT JOIN cod_historical_mo_receipts historical_mo ON historical_mo.order_id=o.id`;

// The list endpoint must not run the detail projection for every row. The detail
// projection contains correlated audit, receipt, outbox, and JSON subqueries;
// using it for a 25/50/100-row page can exhaust D1's row-read budget before the
// response is returned. Detail remains authoritative and is loaded on selection.
const ORDER_ADMIN_LIST_SELECT = `SELECT o.id,o.order_number,o.state,o.payment_status,o.internal_sequence,o.internal_sequence_date,o.total_payable,o.province,o.created_at,o.updated_at,
  o.cancelled_at,o.cancelled_by,o.cancellation_reason,o.archived_at,o.archived_by,o.archive_reason,
  c.full_name,c.delivery_address,c.nearby_place,c.city,c.contact_number,c.normalized_phone,c.normalized_contact_number,c.whatsapp_number,c.normalized_whatsapp_number,c.wa_id,c.whatsapp_username,
  p.id AS payment_id,p.method,p.expected_amount,p.approved_amount,p.review_state,p.submitted_at,p.approved_by,p.approved_at,p.rejection_reason,p.customer_transaction_reference,p.created_at AS payment_created_at,p.updated_at AS payment_updated_at,
  cod.status AS cod_status,cod.test_hold AS cod_test_hold,cod.base_amount_pkr AS cod_base_amount_pkr,cod.cod_fee_pkr,cod.quoted_total_pkr AS cod_quoted_total_pkr,cod.collection_at AS cod_collection_at,cod.remittance_at AS cod_remittance_at,mo.received_at AS cod_mo_received_at,historical_mo.order_id AS historical_mo_order_id,historical_mo.received_at AS historical_mo_received_at,historical_mo.receipt_date AS historical_mo_receipt_date,historical_mo.received_amount_pkr AS historical_mo_amount_pkr,
  CASE WHEN cod.order_id IS NOT NULL OR p.method IS NOT NULL THEN 'SELECTED' WHEN EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND j.status IN ('DEAD_LETTER','PERMANENT_FAILURE')) OR EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status IN ('FAILED','PERMANENT_FAILURE')) THEN 'FAILED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status='READ') THEN 'READ' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status='DELIVERED') THEN 'DELIVERED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind='PAYMENT_CHOICE_RECOVERY' AND m.status IN ('SENT','SENDING')) OR EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND j.status='SENT') THEN 'SENT' WHEN EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND j.status IN ('PENDING','RETRY','QUEUED')) THEN 'PENDING' ELSE 'UNKNOWN' END AS payment_choice_status,
  CASE WHEN cod.order_id IS NOT NULL THEN 'NOT_APPLICABLE' WHEN EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND j.status IN ('DEAD_LETTER','PERMANENT_FAILURE')) THEN 'FAILED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status='READ') THEN 'READ' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status='DELIVERED') THEN 'DELIVERED' WHEN EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status IN ('SENT','SENDING')) OR EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND j.status='SENT') THEN 'SENT' ELSE 'NOT_SENT' END AS payment_instruction_status,
  COALESCE((SELECT group_concat(items.description || ' x ' || items.quantity, ', ') FROM order_items items WHERE items.order_id=o.id),'') AS item_summary,
   0 AS payment_method_verified,0 AS reference_request_sent,0 AS has_tracking_number,0 AS receipt_count,
   ${codConfirmationEvidenceSql("o", "cod")} AS cod_confirmation_verified,
   ${paymentApprovalEvidenceSql("o", "p")} AS payment_approval_evidence_verified,
    ${fulfillmentEvidenceSql("o")} AS fulfillment_evidence_verified,
    0 AS tracking_evidence_available,
   '[]' AS items_json,'[]' AS receipts_json
  FROM orders o JOIN customers c ON c.id=o.customer_id
  LEFT JOIN payments p ON p.order_id=o.id
  LEFT JOIN cod_order_details cod ON cod.order_id=o.id
  LEFT JOIN cod_mo_receipts mo ON mo.order_id=o.id
  LEFT JOIN cod_historical_mo_receipts historical_mo ON historical_mo.order_id=o.id`;

const ORDER_ADMIN_EXPORT_SELECT = `SELECT o.id,o.order_number,o.state,o.payment_status,o.pack_quantity,o.delivery_fee,o.fertilizer_fee,o.total_payable,o.province,o.created_at,o.archived_at,
  c.full_name,c.delivery_address,c.nearby_place,c.city,c.contact_number,c.whatsapp_number,c.wa_id,
  (SELECT CASE WHEN json_valid(t.metadata_json) THEN json_extract(t.metadata_json,'$.trackingNumber') END FROM audit_log t WHERE t.entity_type='ORDER' AND t.entity_id=o.id AND t.action='ORDER_TRACKING_ASSIGNED' ORDER BY t.created_at DESC LIMIT 1) AS tracking_number,
  p.method,p.approved_amount,p.review_state,
   cod.status AS cod_status,cod.test_hold AS cod_test_hold,cod.cod_fee_pkr,cod.quoted_total_pkr AS cod_quoted_total_pkr,
   ${fulfillmentEvidenceSql("o")} AS fulfillment_evidence_verified,
  COALESCE((SELECT json_group_array(json_object('itemType',items.item_type,'description',items.description,'quantity',items.quantity,'unitPricePkr',items.unit_price_pkr)) FROM order_items items WHERE items.order_id=o.id),'[]') AS items_json
  FROM orders o JOIN customers c ON c.id=o.customer_id
  LEFT JOIN payments p ON p.order_id=o.id
  LEFT JOIN cod_order_details cod ON cod.order_id=o.id`;

// Owner-confirmed test orders stay visible under All Orders but are no part of the payment or fulfillment queues.
// Read from the audit trail: held test orders created by the 0053 path cannot enter these queues, and this
// form also runs on the older schema stages the compatibility tests keep.
const GENUINE_ORDER_SQL = "NOT EXISTS(SELECT 1 FROM audit_log t WHERE t.entity_type='ORDER' AND t.entity_id=o.id AND t.action='ORDER_CLASSIFIED_TEST')";
const ORDER_TAB_SQL: Record<string, string> = {
  all: "1=1",
  verify: `o.state='PAYMENT_REVIEW' AND p.review_state='REVIEW' AND ${notHistoricallyConfirmedSql("o")} AND ${GENUINE_ORDER_SQL}`,
  confirmed: `(p.review_state='APPROVED' OR o.payment_status='PAID') AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AND ${GENUINE_ORDER_SQL}`,
  fulfillment: `o.state IN ('COD_PENDING','PAID','PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND ${notHistoricallyConfirmedSql("o")} AND ${GENUINE_ORDER_SQL}`,
  reconcile: "1=1"
};

const ADVANCE_UNPAID_SQL = "o.archived_at IS NULL AND o.state NOT IN ('PAID','CANCELLED') AND o.payment_status NOT IN ('PAID','COD_PENDING','COD_PAID') AND p.method IS NOT 'COD' AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id)";
const PAYMENT_STAGE_SQL: Record<string, string> = {
  "no-method": `${ADVANCE_UNPAID_SQL} AND p.method IS NULL`,
  "payment-choice-pending": `${ADVANCE_UNPAID_SQL} AND p.method IS NULL`,
  "payment-not-sent": `${ADVANCE_UNPAID_SQL} AND p.method IS NOT NULL AND NOT EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND j.status IN ('SENT','DEAD_LETTER','PERMANENT_FAILURE')) AND NOT EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR'))`,
  "delivery-failed": `${ADVANCE_UNPAID_SQL} AND (EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND j.status IN ('DEAD_LETTER','PERMANENT_FAILURE')) OR EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status IN ('FAILED','PERMANENT_FAILURE')))` ,
  "unpaid-after-delivery": `${ADVANCE_UNPAID_SQL} AND EXISTS(SELECT 1 FROM outbound_messages m WHERE m.order_id=o.id AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND m.status IN ('DELIVERED','READ'))`
};

type OrderFilterPlan = {
  tab: string;
  commonWhere: string[];
  commonBindings: unknown[];
  commonSql: string;
  tabSql: string;
  selectedSql: string;
  page: number;
  pageSize: number;
};

function parseOrderFilterPlan(c: AdminContext): OrderFilterPlan | { error: string } {
  const tab = c.req.query("tab")?.trim() || "all";
  if (!ORDER_TAB_SQL[tab]) return { error: "ORDER_TAB_INVALID" };
  const archived = c.req.query("archived") ?? (tab === "reconcile" ? "all" : "active");
  if (!["active", "only", "all"].includes(archived)) return { error: "ARCHIVED_FILTER_INVALID" };
  const paymentStatus = c.req.query("paymentStatus")?.trim();
  if (paymentStatus && !["PENDING", "REVIEW", "APPROVED", "REJECTED", "COD_PENDING", "COD_PAID"].includes(paymentStatus)) return { error: "PAYMENT_STATUS_INVALID" };
  const paymentStage = c.req.query("paymentStage")?.trim();
  if (paymentStage && !PAYMENT_STAGE_SQL[paymentStage]) return { error: "PAYMENT_STAGE_INVALID" };
  const fulfillment = c.req.query("fulfillment")?.trim();
  if (fulfillment && !["NOT_STARTED", "COD_PENDING", "PACKING", "DISPATCHED", "DELIVERED", "COLLECTION_PENDING", "CANCELLED"].includes(fulfillment)) return { error: "FULFILLMENT_FILTER_INVALID" };
  const source = c.req.query("source")?.trim();
  if (source && !["PRIMARY", "COEX"].includes(source)) return { error: "SOURCE_FILTER_INVALID" };
  const date = c.req.query("date")?.trim();
  if (date && !validOrderDate(date)) return { error: "ORDER_DATE_INVALID" };
  const page = Number(c.req.query("page") ?? "1");
  const pageSize = Number(c.req.query("pageSize") ?? "25");
  if (!Number.isInteger(page) || page < 1) return { error: "PAGE_INVALID" };
  if (![25, 50, 100].includes(pageSize)) return { error: "PAGE_SIZE_INVALID" };
  const search = c.req.query("q")?.trim().slice(0, 100);
  const commonWhere: string[] = [];
  const commonBindings: unknown[] = [];
  if (paymentStatus === "PENDING") commonWhere.push("p.review_state='PENDING'");
  if (paymentStatus === "REVIEW") commonWhere.push("p.review_state='REVIEW'");
  if (paymentStatus === "APPROVED") commonWhere.push("(p.review_state='APPROVED' OR o.payment_status='PAID') AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id)");
  if (paymentStatus === "REJECTED") commonWhere.push("(p.review_state='REJECTED' OR o.payment_status='REJECTED')");
  if (paymentStatus === "COD_PENDING") commonWhere.push("o.payment_status='COD_PENDING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id AND cod.status<>'PAID')");
  if (paymentStatus === "COD_PAID") commonWhere.push("p.review_state='COD_PAID' AND o.payment_status='PAID' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id AND cod.status='PAID')");
  if (paymentStage) commonWhere.push(PAYMENT_STAGE_SQL[paymentStage]);
  if (fulfillment === "NOT_STARTED") commonWhere.push(`o.state='PAID' AND ${notHistoricallyConfirmedSql("o")}`);
  if (fulfillment && fulfillment !== "NOT_STARTED") { commonWhere.push("o.state=?"); commonBindings.push(fulfillment); }
  if (date) {
    const nextDate = new Date(`${date}T00:00:00.000Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    commonWhere.push("o.created_at>=? AND o.created_at<?");
    commonBindings.push(`${date}T00:00:00.000Z`, nextDate.toISOString());
  }
  if (source) commonWhere.push(`${source === "COEX" ? "" : "NOT "}EXISTS(SELECT 1 FROM order_channels oc WHERE oc.order_id=o.id AND oc.channel='COEX')`);
  if (archived === "active") commonWhere.push("o.archived_at IS NULL");
  if (archived === "only") commonWhere.push("o.archived_at IS NOT NULL");
  const articleSearch = search ? /^(VPL|RGL)([0-9]{4})([0-9]{4})$/.exec(search.replace(/[\s-]/g, "").toUpperCase()) : null;
  if (articleSearch) {
    // Task131: an allocated VPL/RGL article is found by exact, indexed lookup (UNIQUE prefix,month,sequence).
    commonWhere.push("o.id=(SELECT tr.order_id FROM tracking_references tr WHERE tr.prefix=? AND tr.month=? AND tr.sequence=?)");
    commonBindings.push(articleSearch[1], articleSearch[2], Number(articleSearch[3]));
  } else if (search) {
    const normalizedPhone = normalizeWhatsAppWaId(search);
    const pattern = `%${search}%`;
    if (normalizedPhone) {
      commonWhere.push("(o.order_number LIKE ? OR CAST(o.internal_sequence AS TEXT) LIKE ? OR c.full_name LIKE ? OR c.city LIKE ? OR c.wa_id LIKE ? OR c.normalized_phone LIKE ? OR c.normalized_contact_number LIKE ? OR c.normalized_whatsapp_number LIKE ?)");
      const digitsPattern = `%${normalizedPhone}%`;
      const internationalPattern = `%+${normalizedPhone}%`;
      commonBindings.push(pattern, pattern, pattern, pattern, digitsPattern, internationalPattern, internationalPattern, internationalPattern);
    } else {
      commonWhere.push("(o.order_number LIKE ? OR CAST(o.internal_sequence AS TEXT) LIKE ? OR c.full_name LIKE ? OR c.city LIKE ?)");
      commonBindings.push(pattern, pattern, pattern, pattern);
    }
  }
  const commonSql = commonWhere.length ? ` WHERE ${commonWhere.join(" AND ")}` : "";
  const group = tab === "reconcile" ? c.req.query("group")?.trim() : undefined;
  if (group && !/^[A-G]$/.test(group)) return { error: "RECONCILIATION_GROUP_INVALID" };
  const selectedSql = group ? `${ORDER_TAB_SQL[tab]} AND (${RECONCILIATION_GROUP_SQL})='${group}'` : ORDER_TAB_SQL[tab];
  const tabSql = ` WHERE ${[...commonWhere, selectedSql].join(" AND ")}`;
  return { tab, commonWhere, commonBindings, commonSql, tabSql, selectedSql, page, pageSize };
}

const ORDER_EXPORT_HEADERS = [
  "Order Reference/ID", "Order Date", "Customer Name", "Full Delivery Address", "Nearby Landmark", "City", "Contact Number", "Province",
  "Seeds Product/Quantity", "Fertilizer Product/Quantity/Price", "Delivery Charges PKR", "COD Collection Fee PKR", "Total Payable PKR",
  "Payment Type", "Payment Method", "Payment State", "Independently Approved Paid Amount PKR", "Fulfillment/Hold Status",
  "WhatsApp Number", "Tracking Number"
];

/** Local Pakistani form with a hyphen, so a spreadsheet keeps the leading zero and does not turn it into 9.2E+11. */
function exportPhone(value: unknown): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  const local = /^92\d{10}$/.test(digits) ? `0${digits.slice(2)}` : digits;
  return /^0\d{10}$/.test(local) ? `${local.slice(0, 4)}-${local.slice(4)}` : local;
}

function exportCsvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  const safe = /^\s*[=+\-@]/u.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function exportItemText(row: Record<string, unknown>, itemType: string, includePrice: boolean): string {
  const items = jsonRecords(row.items_json).filter((item) => String(item.itemType) === itemType);
  return items.map((item) => {
    const value = `${String(item.description ?? "")} x ${Number(item.quantity ?? 0)}`;
    return includePrice ? `${value} @ PKR ${Number(item.unitPricePkr ?? 0)}` : value;
  }).join("; ");
}

function orderExportRow(row: Record<string, unknown>): unknown[] {
  const cod = row.cod_status != null;
  const paymentType = cod ? "COD" : row.method == null ? "Not Selected" : "Advance";
  const methodMap: Record<string, string> = { JAZZCASH: "JazzCash", EASYPAISA: "Easypaisa", BANK_TRANSFER: "Bank" };
  const paymentMethod = cod ? "COD" : row.method == null ? "" : methodMap[String(row.method)] ?? String(row.method);
  const paymentState = cod && String(row.cod_status) !== "PAID" ? "COD Pending" : String(row.payment_status) === "PAID" || String(row.review_state) === "APPROVED" ? "PAID" : String(row.review_state) === "REVIEW" ? "Review" : "Pending";
  const hold = String(row.order_number) === "FS-261019-000001" || Number(row.cod_test_hold ?? 0) !== 0 || (["COD_PENDING", "PAID", "PACKING", "DISPATCHED", "DELIVERED", "COLLECTION_PENDING"].includes(String(row.state)) && Number(row.fulfillment_evidence_verified ?? 0) !== 1);
  return [
    row.order_number ?? row.id, row.created_at, row.full_name, row.delivery_address, row.nearby_place, row.city, row.contact_number, row.province,
    exportItemText(row, "PRODUCT", false) || `Free Seeds x ${Number(row.pack_quantity ?? 0)}`,
    exportItemText(row, "FERTILIZER", true), row.delivery_fee, cod ? row.cod_fee_pkr ?? 0 : 0,
    cod ? row.cod_quoted_total_pkr ?? row.total_payable : row.total_payable, paymentType, paymentMethod, paymentState,
    row.approved_amount, `${String(row.state)}${hold ? " / HOLD" : ""}${row.archived_at ? " / ARCHIVED" : ""}`,
    exportPhone(/^\+?\d{10,15}$/.test(String(row.wa_id ?? "")) ? row.wa_id : row.whatsapp_number), trackingNumber(row.tracking_number) ?? row.assigned_article ?? ""
  ];
}

function exportCsv(rows: Record<string, unknown>[]): string {
  return `\uFEFF${[ORDER_EXPORT_HEADERS, ...rows.map(orderExportRow)].map((row) => row.map(exportCsvCell).join(",")).join("\r\n")}\r\n`;
}

const ORDER_ADMIN_JOINS = " FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN payments p ON p.order_id=o.id";
const ORDER_RECONCILIATION_JOINS = `${ORDER_ADMIN_JOINS} LEFT JOIN cod_order_details cod ON cod.order_id=o.id LEFT JOIN cod_mo_receipts mo ON mo.order_id=o.id LEFT JOIN cod_historical_mo_receipts historical_mo ON historical_mo.order_id=o.id`;

const PAYMENT_APPROVAL_EVIDENCE_SQL = paymentApprovalEvidenceSql("o", "p");
const PAID_RECORDED_SQL = `(
  (o.state IN ('PAID','PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND o.payment_status='PAID' AND p.review_state='APPROVED' AND p.approved_amount=o.total_payable AND p.expected_amount=o.total_payable AND p.approved_at IS NOT NULL AND ${PAYMENT_APPROVAL_EVIDENCE_SQL})
  OR (o.state='PAID' AND o.payment_status='PAID' AND p.review_state='COD_PAID' AND cod.status='PAID' AND p.approved_amount=cod.quoted_total_pkr AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_amount_pkr=cod.quoted_total_pkr AND p.approved_at IS NOT NULL)
  OR (o.state='PAID' AND o.payment_status='PAID' AND historical_mo.order_id IS NOT NULL AND historical_mo.received_amount_pkr=o.total_payable)
  OR (o.state='PAID' AND o.payment_status='PAID' AND EXISTS(SELECT 1 FROM audit_log rcv WHERE rcv.entity_type='ORDER' AND rcv.entity_id=o.id AND rcv.action='COD_HISTORICAL_RCV_SETTLED'))
)`;
const PAYMENT_STATE_CONFLICT_SQL = `((o.state='PAID' OR o.payment_status='PAID') AND NOT ${PAID_RECORDED_SQL})`;
const PAYMENT_REVIEW_SQL = `(NOT ${PAID_RECORDED_SQL} AND NOT ${PAYMENT_STATE_CONFLICT_SQL} AND (o.state='PAYMENT_REVIEW' OR p.review_state='REVIEW' OR EXISTS(SELECT 1 FROM payment_receipts evidence WHERE evidence.order_id=o.id) OR trim(COALESCE(p.customer_transaction_reference,''))<>''))`;
const COD_CONFIRMATION_SQL = codConfirmationEvidenceSql("o", "cod");
const CONFIRMED_COD_SQL = `(cod.order_id IS NOT NULL AND cod.status<>'PAID' AND o.payment_status='COD_PENDING' AND ${COD_CONFIRMATION_SQL})`;
/** SQL form of reconciliationGroup(); no persisted free-eligibility evidence exists, so D is never counted. */
const PAID_FOR_GROUP_SQL = `COALESCE(${PAID_RECORDED_SQL},0)`;
const REVIEW_FOR_GROUP_SQL = `(o.state='PAYMENT_REVIEW' OR COALESCE(p.review_state,'')='REVIEW' OR EXISTS(SELECT 1 FROM payment_receipts group_receipt WHERE group_receipt.order_id=o.id) OR trim(COALESCE(p.customer_transaction_reference,''))<>'')`;
const RECONCILIATION_GROUP_SQL = `CASE
  WHEN COALESCE(o.test_order,0)=1 THEN 'T'
  WHEN ((o.state='PAID' OR o.payment_status='PAID') AND NOT ${PAID_FOR_GROUP_SQL})
    OR (o.state IN ('PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND NOT ${PAID_FOR_GROUP_SQL} AND (NOT COALESCE(${CONFIRMED_COD_SQL},0) OR ${REVIEW_FOR_GROUP_SQL})) THEN 'G'
  WHEN o.state IN ('DISPATCHED','DELIVERED','COLLECTION_PENDING') THEN 'F'
  WHEN ${PAID_FOR_GROUP_SQL} THEN 'A'
  WHEN ${REVIEW_FOR_GROUP_SQL} THEN 'C'
  WHEN ${CONFIRMED_COD_SQL} THEN 'B'
  ELSE 'E' END`;
const RECONCILIATION_GROUPS = ["A", "B", "C", "E", "F", "G"] as const;
const RECONCILIATION_COUNT_COLUMNS = `${RECONCILIATION_GROUPS.map((group) => `,SUM(CASE WHEN (${RECONCILIATION_GROUP_SQL})='${group}' THEN 1 ELSE 0 END) AS reconciliation_group_${group.toLowerCase()}_count`).join("")},SUM(CASE WHEN COALESCE(o.test_order,0)=0 AND ${PAID_RECORDED_SQL} THEN 1 ELSE 0 END) AS reconciliation_paid_recorded_count,
  SUM(CASE WHEN COALESCE(o.test_order,0)=0 AND ${CONFIRMED_COD_SQL} THEN 1 ELSE 0 END) AS reconciliation_confirmed_cod_count,
  SUM(CASE WHEN COALESCE(o.test_order,0)=0 AND ${PAYMENT_REVIEW_SQL} THEN 1 ELSE 0 END) AS reconciliation_payment_review_count,
  SUM(CASE WHEN o.state IN ('NEW','DETAILS_COMPLETED','PAYMENT_PENDING','PAYMENT_REJECTED') AND o.payment_status NOT IN ('PAID','COD_PENDING','COD_PAID','EXPIRED','CANCELLED') AND COALESCE(p.review_state,'PENDING') NOT IN ('REVIEW','APPROVED','COD_PAID','CANCELLED') AND cod.order_id IS NULL AND NOT EXISTS(SELECT 1 FROM payment_receipts pending_receipt WHERE pending_receipt.order_id=o.id) AND trim(COALESCE(p.customer_transaction_reference,''))='' THEN 1 ELSE 0 END) AS reconciliation_unresolved_count,
  SUM(CASE WHEN cod.order_id IS NOT NULL AND cod.status<>'PAID' AND NOT ${COD_CONFIRMATION_SQL} THEN 1 ELSE 0 END) AS reconciliation_cod_confirmation_unknown_count,
  SUM(CASE WHEN ${PAYMENT_STATE_CONFLICT_SQL} THEN 1 ELSE 0 END) AS reconciliation_payment_state_conflict_count,
  SUM(CASE WHEN o.state='EXPIRED' OR o.payment_status='EXPIRED' THEN 1 ELSE 0 END) AS reconciliation_expired_count,
  SUM(CASE WHEN o.state='CANCELLED' OR o.payment_status='CANCELLED' THEN 1 ELSE 0 END) AS reconciliation_cancelled_count,
  SUM(CASE WHEN c.wa_id IS NULL OR length(trim(c.wa_id)) NOT BETWEEN 8 AND 15 OR trim(c.wa_id) GLOB '*[^0-9]*' THEN 1 ELSE 0 END) AS reconciliation_unreachable_count,
  SUM(CASE WHEN o.state IN ('PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND NOT ${PAID_RECORDED_SQL} AND NOT ${CONFIRMED_COD_SQL} THEN 1 ELSE 0 END) AS reconciliation_fulfillment_conflict_count,
  SUM(CASE WHEN o.state IN ('DISPATCHED','DELIVERED','COLLECTION_PENDING') THEN 1 ELSE 0 END) AS reconciliation_fulfillment_started_count`;


// The Workers runtime refuses to start an entry module that exports plain values, so tests read these through a function.
export function adminSqlContracts() {
  return { groupSql: RECONCILIATION_GROUP_SQL, joins: ORDER_RECONCILIATION_JOINS, trackingEligibility: TRACKING_ELIGIBILITY_SQL };
}

async function readOrderCounts(db: D1Database, plan: OrderFilterPlan): Promise<Record<string, unknown> | null> {
  const reconciliationColumns = plan.tab === "reconcile" ? RECONCILIATION_COUNT_COLUMNS : ",NULL AS reconciliation_paid_recorded_count,NULL AS reconciliation_confirmed_cod_count,NULL AS reconciliation_payment_review_count,NULL AS reconciliation_unresolved_count,NULL AS reconciliation_cod_confirmation_unknown_count,NULL AS reconciliation_payment_state_conflict_count,NULL AS reconciliation_expired_count,NULL AS reconciliation_cancelled_count,NULL AS reconciliation_unreachable_count,NULL AS reconciliation_fulfillment_conflict_count,NULL AS reconciliation_fulfillment_started_count";
  const joins = plan.tab === "reconcile" ? ORDER_RECONCILIATION_JOINS : ORDER_ADMIN_JOINS;
  const countsSql = `SELECT COUNT(*) AS all_count,SUM(CASE WHEN ${ORDER_TAB_SQL.verify} THEN 1 ELSE 0 END) AS verify_count,SUM(CASE WHEN ${ORDER_TAB_SQL.confirmed} THEN 1 ELSE 0 END) AS confirmed_count,SUM(CASE WHEN ${ORDER_TAB_SQL.fulfillment} THEN 1 ELSE 0 END) AS fulfillment_count,SUM(CASE WHEN ${plan.selectedSql} THEN 1 ELSE 0 END) AS total_count${Object.entries(PAYMENT_STAGE_SQL).map(([key, sql]) => `,SUM(CASE WHEN ${sql} THEN 1 ELSE 0 END) AS ${key.replaceAll('-', '_')}_count`).join('')}${reconciliationColumns}${joins}${plan.commonSql}`;
  return db.prepare(countsSql).bind(...plan.commonBindings).first<Record<string, unknown>>();
}

type OrderIntentSnapshot = { state: string; presented_at: string | null; deadline_at: string | null };
type OrderIntentSnapshots = { available: boolean | null; rows: Map<string, OrderIntentSnapshot> };

type AssignedArticles = Map<string, { article: string; quarantined: boolean }>;
// Task131: the allocated internal VPL/RGL article per order (primary-key lookups, 50 ids per statement). Not a postal booking.
/** Ids of orders taken on the coexistence number. A database without the channel table holds none. */
async function readCoexOrderIds(db: D1Database, orderIds: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  try {
    for (let start = 0; start < orderIds.length; start += 50) {
      const chunk = orderIds.slice(start, start + 50);
      const result = await db.prepare(`SELECT order_id FROM order_channels WHERE channel='COEX' AND order_id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all<{ order_id: string }>();
      for (const row of result.results ?? []) found.add(String(row.order_id));
    }
  } catch (error) {
    if (!/no such table.*order_channels/i.test(error instanceof Error ? error.message : String(error))) throw error;
  }
  return found;
}

async function readAssignedArticles(db: D1Database, orderIds: string[]): Promise<AssignedArticles> {
  const rows: AssignedArticles = new Map();
  try {
    for (let index = 0; index < orderIds.length; index += 50) {
      const chunk = orderIds.slice(index, index + 50);
      const result = await db.prepare(`SELECT order_id,prefix||month||printf('%04d',sequence) AS article,sequence FROM tracking_references WHERE order_id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all<{ order_id: string; article: string; sequence: number }>();
      for (const row of result.results ?? []) rows.set(String(row.order_id), { article: String(row.article), quarantined: Number(row.sequence) < 1000 });
    }
  } catch (error) {
    if (!/no such table.*tracking_references/i.test(error instanceof Error ? error.message : String(error))) throw error;
  }
  return rows;
}
const articleFields = (articles: AssignedArticles, id: unknown) => { const entry = articles.get(String(id)); return { assigned_article: entry?.article ?? null, article_quarantined: entry ? (entry.quarantined ? 1 : 0) : null }; };

async function readOrderIntentSnapshots(db: D1Database, orderIds: string[]): Promise<OrderIntentSnapshots> {
  if (orderIds.length === 0) return { available: null, rows: new Map() };
  const placeholders = orderIds.map(() => "?").join(",");
  try {
    const result = await db.prepare(`SELECT order_id,state,presented_at,deadline_at FROM order_confirmation_intents WHERE order_id IN (${placeholders})`).bind(...orderIds).all<OrderIntentSnapshot & { order_id: string }>();
    return { available: true, rows: new Map((result.results ?? []).map((row) => [String(row.order_id), row])) };
  } catch (error) {
    if (/no such table.*order_confirmation_intents|order_confirmation_intents.*no such table/i.test(error instanceof Error ? error.message : String(error))) {
      return { available: false, rows: new Map() };
    }
    throw error;
  }
}

async function readActiveOrderIntentCount(db: D1Database, plan: OrderFilterPlan): Promise<{ available: boolean; count: number | null }> {
  try {
    const separator = plan.commonWhere.length ? " AND " : " WHERE ";
    const result = await db.prepare(`SELECT COUNT(*) AS active_intent_count${ORDER_RECONCILIATION_JOINS} JOIN order_confirmation_intents active_intent ON active_intent.order_id=o.id JOIN whatsapp_conversations intent_conversation ON intent_conversation.id=active_intent.conversation_id${plan.commonSql}${separator}active_intent.workflow_version='GFS-ORDERFLOW-INTENT-030-V1' AND active_intent.state IN ('AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING') AND active_intent.presented_at IS NOT NULL AND active_intent.deadline_at>? AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING') AND o.payment_status IN ('PENDING','COD_PENDING') AND COALESCE(p.review_state,'PENDING') IN ('PENDING','COD_PENDING') AND (cod.order_id IS NULL OR (cod.status<>'PAID' AND NOT ${COD_CONFIRMATION_SQL})) AND length(intent_conversation.wa_id) BETWEEN 8 AND 15 AND intent_conversation.wa_id NOT GLOB '*[^0-9]*'`).bind(...plan.commonBindings, new Date().toISOString()).first<{ active_intent_count: number }>();
    return { available: true, count: Number(result?.active_intent_count ?? 0) };
  } catch (error) {
    if (/no such table.*order_confirmation_intents|order_confirmation_intents.*no such table/i.test(error instanceof Error ? error.message : String(error))) {
      return { available: false, count: null };
    }
    throw error;
  }
}

async function readOrderSyncCursor(db: D1Database): Promise<{ updatedAt: string; id: string } | null> {
  const row = await db.prepare(`SELECT updated_at,id FROM (
    SELECT updated_at,id FROM orders
    UNION ALL SELECT updated_at,order_id AS id FROM payments
    UNION ALL SELECT updated_at,order_id AS id FROM cod_order_details
    UNION ALL SELECT updated_at,order_id AS id FROM outbound_messages WHERE order_id IS NOT NULL
    UNION ALL SELECT updated_at,entity_id AS id FROM outbox_jobs WHERE entity_id IS NOT NULL
  ) sync_events ORDER BY updated_at DESC,id DESC LIMIT 1`).first<{ updated_at: string; id: string }>();
  return row?.updated_at && row.id ? { updatedAt: String(row.updated_at), id: String(row.id) } : null;
}

function parseOrderSyncCursor(c: AdminContext): { updatedAt: string; id: string } | { error: string } | null {
  const updatedAt = c.req.query("sinceUpdatedAt")?.trim();
  const id = c.req.query("sinceId")?.trim();
  if (!updatedAt && !id) return null;
  if (!updatedAt || !id || updatedAt.length > 40 || id.length > 128 || !Number.isFinite(Date.parse(updatedAt))) return { error: "ORDER_SYNC_CURSOR_INVALID" };
  return { updatedAt, id };
}

app.get("/api/orders", async (c) => {
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const plan = parseOrderFilterPlan(c);
  if ("error" in plan) return c.json({ error: plan.error }, 400);
  const { page, pageSize } = plan;
  const offset = (page - 1) * pageSize;
  let countsRow: Record<string, unknown> | null;
  let result: D1Result<unknown>;
  let syncCursor: { updatedAt: string; id: string } | null;
  let intentCount: { available: boolean; count: number | null } = { available: false, count: null };
  let intentSnapshots: OrderIntentSnapshots = { available: null, rows: new Map() };
  let articles: AssignedArticles = new Map();
  let coexOrders = new Set<string>();
  try {
    [countsRow, result, syncCursor, intentCount] = await Promise.all([
      readOrderCounts(c.env.DB, plan),
      c.env.DB.prepare(`${ORDER_ADMIN_LIST_SELECT}${plan.tabSql} ORDER BY o.created_at DESC,o.id DESC LIMIT ? OFFSET ?`).bind(...plan.commonBindings, pageSize, offset).all(),
      readOrderSyncCursor(c.env.DB),
      plan.tab === "reconcile" ? readActiveOrderIntentCount(c.env.DB, plan) : Promise.resolve(intentCount)
    ]);
    intentSnapshots = await readOrderIntentSnapshots(c.env.DB, (result.results ?? []).map((row) => String((row as Record<string, unknown>).id)));
    articles = await readAssignedArticles(c.env.DB, (result.results ?? []).map((row) => String((row as Record<string, unknown>).id)));
    coexOrders = await readCoexOrderIds(c.env.DB, (result.results ?? []).map((row) => String((row as Record<string, unknown>).id)));
  } catch {
    return c.json({ error: "ORDER_ADMIN_QUERY_FAILED", message: "Orders are temporarily unavailable. No counts or records were returned; retry shortly." }, 503);
  }
  const total = Number(countsRow?.total_count ?? 0);
  const reconciliationCounts = plan.tab === "reconcile" ? {
    paidRecorded: Number(countsRow?.reconciliation_paid_recorded_count ?? 0),
    confirmedCod: Number(countsRow?.reconciliation_confirmed_cod_count ?? 0),
    paymentReview: Number(countsRow?.reconciliation_payment_review_count ?? 0),
    unresolved: Number(countsRow?.reconciliation_unresolved_count ?? 0),
    codConfirmationUnknown: Number(countsRow?.reconciliation_cod_confirmation_unknown_count ?? 0),
    paymentStateConflict: Number(countsRow?.reconciliation_payment_state_conflict_count ?? 0),
    expired: Number(countsRow?.reconciliation_expired_count ?? 0),
    cancelled: Number(countsRow?.reconciliation_cancelled_count ?? 0),
    unreachable: Number(countsRow?.reconciliation_unreachable_count ?? 0),
    fulfillmentConflict: Number(countsRow?.reconciliation_fulfillment_conflict_count ?? 0),
    fulfillmentStarted: Number(countsRow?.reconciliation_fulfillment_started_count ?? 0),
    groups: { ...Object.fromEntries(RECONCILIATION_GROUPS.map((group) => [group, Number(countsRow?.[`reconciliation_group_${group.toLowerCase()}_count`] ?? 0)])), D: 0 },
    activeIntent: intentCount.count,
    intentSchemaAvailable: intentCount.available
  } : null;
  return c.json({
    orders: result.results.map((value) => {
      const row = value as Record<string, unknown>;
      const intent = intentSnapshots.rows.get(String(row.id));
      return orderView({
        ...row,
        order_channel: coexOrders.has(String(row.id)) ? "COEX" : null,
        ...articleFields(articles, row.id),
        intent_state: intent?.state ?? null,
        intent_presented_at: intent?.presented_at ?? null,
        intent_deadline_at: intent?.deadline_at ?? null,
        intent_schema_available: intentSnapshots.available === null ? null : intentSnapshots.available ? 1 : 0
      }, c.env.REFERENCE_REQUESTS_ENABLED === "true");
    }),
    counts: { all: Number(countsRow?.all_count ?? 0), verify: Number(countsRow?.verify_count ?? 0), confirmed: Number(countsRow?.confirmed_count ?? 0), fulfillment: Number(countsRow?.fulfillment_count ?? 0), reconcile: Number(countsRow?.all_count ?? 0), noMethod: Number(countsRow?.no_method_count ?? 0), paymentChoicePending: Number(countsRow?.payment_choice_pending_count ?? 0), paymentNotSent: Number(countsRow?.payment_not_sent_count ?? 0), deliveryFailed: Number(countsRow?.delivery_failed_count ?? 0), unpaidAfterDelivery: Number(countsRow?.unpaid_after_delivery_count ?? 0) },
    reconciliationCounts,
    countsAsOf: new Date().toISOString(),
    total,
    pagination: { page, pageSize, totalPages: Math.ceil(total / pageSize) },
    syncCursor
  });
});

// Refresh probes only the indexed updated_at/id tail. If anything changed, the
// response includes the changed rows/tombstones and asks the client to perform
// one authoritative reload so page boundaries and counts cannot go stale.
app.get("/api/orders/changes", async (c) => {
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const plan = parseOrderFilterPlan(c);
  if ("error" in plan) return c.json({ error: plan.error }, 400);
  const cursor = parseOrderSyncCursor(c);
  if (cursor && "error" in cursor) return c.json({ error: cursor.error }, 400);
  if (!cursor) return c.json({ error: "ORDER_SYNC_CURSOR_REQUIRED" }, 400);
  try {
    const changed = await c.env.DB.prepare(`SELECT id,MAX(updated_at) AS updated_at FROM (
      SELECT id,updated_at FROM orders WHERE updated_at>? OR (updated_at=? AND id>?)
      UNION ALL SELECT order_id AS id,updated_at FROM payments WHERE updated_at>? OR (updated_at=? AND order_id>?)
      UNION ALL SELECT order_id AS id,updated_at FROM cod_order_details WHERE updated_at>? OR (updated_at=? AND order_id>?)
      UNION ALL SELECT order_id AS id,updated_at FROM outbound_messages WHERE order_id IS NOT NULL AND (updated_at>? OR (updated_at=? AND order_id>?))
      UNION ALL SELECT entity_id AS id,updated_at FROM outbox_jobs WHERE entity_id IS NOT NULL AND (updated_at>? OR (updated_at=? AND entity_id>?))
    ) sync_events GROUP BY id ORDER BY updated_at ASC,id ASC LIMIT 51`).bind(
      cursor.updatedAt,cursor.updatedAt,cursor.id,
      cursor.updatedAt,cursor.updatedAt,cursor.id,
      cursor.updatedAt,cursor.updatedAt,cursor.id,
      cursor.updatedAt,cursor.updatedAt,cursor.id,
      cursor.updatedAt,cursor.updatedAt,cursor.id
    ).all<{ id: string; updated_at: string }>();
    const changedRows = changed.results ?? [];
    if (changedRows.length === 0) return c.json({ changed: [], removedIds: [], requiresFullReload: false, syncCursor: await readOrderSyncCursor(c.env.DB) });
    const limited = changedRows.slice(0, 50); // ids plus filter bindings must stay within D1's 100 bound parameters
    const ids = limited.map((row) => String(row.id));
    const placeholders = ids.map(() => "?").join(",");
    const visible = await c.env.DB.prepare(`${ORDER_ADMIN_LIST_SELECT} WHERE o.id IN (${placeholders}) AND ${[...plan.commonWhere, ORDER_TAB_SQL[plan.tab]].join(" AND ")}`).bind(...ids, ...plan.commonBindings).all<Record<string, unknown>>();
    const intentSnapshots = await readOrderIntentSnapshots(c.env.DB, (visible.results ?? []).map((row) => String(row.id)));
    const articles = await readAssignedArticles(c.env.DB, (visible.results ?? []).map((row) => String(row.id)));
    const coexOrders = await readCoexOrderIds(c.env.DB, (visible.results ?? []).map((row) => String(row.id)));
    const visibleIds = new Set((visible.results ?? []).map((row) => String(row.id)));
    const removedIds = ids.filter((id) => !visibleIds.has(id));
    const next = limited[limited.length - 1];
    return c.json({
      changed: (visible.results ?? []).map((row) => {
        const intent = intentSnapshots.rows.get(String(row.id));
        return orderView({ ...row, order_channel: coexOrders.has(String(row.id)) ? "COEX" : null, ...articleFields(articles, row.id), intent_state: intent?.state ?? null, intent_presented_at: intent?.presented_at ?? null, intent_deadline_at: intent?.deadline_at ?? null, intent_schema_available: intentSnapshots.available === null ? null : intentSnapshots.available ? 1 : 0 }, c.env.REFERENCE_REQUESTS_ENABLED === "true");
      }),
      removedIds,
      requiresFullReload: true,
      hasMore: changedRows.length > 50,
      syncCursor: next ? { updatedAt: String(next.updated_at), id: String(next.id) } : await readOrderSyncCursor(c.env.DB)
    });
  } catch {
    return c.json({ error: "ORDER_SYNC_QUERY_FAILED", message: "Order changes are temporarily unavailable; use Full reload to retry." }, 503);
  }
});

app.get("/api/orders/export", async (c) => {
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const plan = parseOrderFilterPlan(c);
  if ("error" in plan) return c.json({ error: plan.error }, 400);
  if (plan.tab === "reconcile") return c.json({ error: "RECONCILIATION_EXPORT_DISABLED" }, 409);
  const rows: Record<string, unknown>[] = [];
  let cursor: { createdAt: string; id: string } | undefined;
  const exportPageSize = 100;
  try {
    while (true) {
      const cursorSql = cursor ? " AND (o.created_at < ? OR (o.created_at=? AND o.id<?))" : "";
      const cursorBindings = cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : [];
      const result = await c.env.DB.prepare(`${ORDER_ADMIN_EXPORT_SELECT}${plan.tabSql}${cursorSql} ORDER BY o.created_at DESC,o.id DESC LIMIT ?`).bind(...plan.commonBindings, ...cursorBindings, exportPageSize).all<Record<string, unknown>>();
      rows.push(...result.results);
      if (result.results.length < exportPageSize) break;
      const last = result.results[result.results.length - 1];
      if (last.created_at == null || last.id == null) break;
      cursor = { createdAt: String(last.created_at), id: String(last.id) };
    }
  } catch {
    return c.json({ error: "ORDER_EXPORT_QUERY_FAILED", message: "Orders are temporarily unavailable. No export was returned; retry shortly." }, 503);
  }
  try {
    const articles = await readAssignedArticles(c.env.DB, rows.map((row) => String(row.id)));
    // A quarantined article number must not be shipped under, so it is left out.
    for (const row of rows) { const entry = articles.get(String(row.id)); row.assigned_article = entry && !entry.quarantined ? entry.article : null; }
  } catch {
    return c.json({ error: "ORDER_EXPORT_QUERY_FAILED", message: "Orders are temporarily unavailable. No export was returned; retry shortly." }, 503);
  }
  return new Response(exportCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"orders-export.csv\"",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Referrer-Policy": "no-referrer"
    }
  });
});

app.post("/api/orders/:id/payment-choice-recovery", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB || !c.env.EVENTS) return c.json({ error: "PAYMENT_CHOICE_RECOVERY_UNAVAILABLE" }, 503);
  if (c.env.PAYMENT_CHOICE_RECOVERY_ENABLED !== "true") return c.json({ error: "PAYMENT_CHOICE_RECOVERY_DISABLED", message: "Recovery is not enabled; no customer message was queued." }, 409);
  const orderId = c.req.param("id");
  try {
    const intentOwner = await c.env.DB.prepare("SELECT 1 AS present FROM order_confirmation_intents WHERE order_id=? AND workflow_version='GFS-ORDERFLOW-INTENT-030-V1' LIMIT 1").bind(orderId).first<{present:number}>();
    if (intentOwner) return c.json({ error: "ORDER_INTENT_030_OWNS_ORDER" }, 409);
    const current = await c.env.DB.prepare(`SELECT o.id,o.order_number,o.state,o.payment_status,o.archived_at,p.method,p.review_state,c.id AS customer_id,c.wa_id,wc.state_data,wc.last_inbound_message_id,wc.last_inbound_at,
        EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AS has_receipt,
        EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS is_cod,
        EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs x WHERE x.customer_id=c.id OR x.wa_id=c.wa_id) AS opted_out
      FROM orders o JOIN payments p ON p.order_id=o.id JOIN customers c ON c.id=o.customer_id
      LEFT JOIN whatsapp_conversations wc ON wc.wa_id=c.wa_id
      WHERE o.id=?`).bind(orderId).first<{ id:string;order_number:string;state:string;payment_status:string;archived_at:string|null;method:string|null;review_state:string;customer_id:string;wa_id:string|null;state_data:string|null;last_inbound_message_id:string|null;last_inbound_at:string|null;has_receipt:number;is_cod:number;opted_out:number }>();
    if (!current) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
    if (current.archived_at || !["DETAILS_COMPLETED", "PAYMENT_PENDING"].includes(current.state) || current.payment_status !== "PENDING" || current.method != null || current.review_state !== "PENDING" || Number(current.has_receipt) === 1 || Number(current.is_cod) === 1 || Number(current.opted_out) === 1) return c.json({ error: "PAYMENT_CHOICE_RECOVERY_NOT_ELIGIBLE" }, 409);
    const recipient = current.wa_id ? normalizeWhatsAppWaId(current.wa_id) : "";
    if (!recipient || !current.last_inbound_message_id || !isInsideWhatsAppServiceWindow(current.last_inbound_at)) return c.json({ error: "PAYMENT_CHOICE_RECOVERY_WINDOW_CLOSED" }, 409);
    const existing = await c.env.DB.prepare("SELECT status FROM payment_choice_recoveries WHERE order_id=?").bind(orderId).first<{ status:string }>();
    if (existing) return c.json({ error: "PAYMENT_CHOICE_RECOVERY_ALREADY_REQUESTED", status: existing.status }, 409);
    const existingRecovery = await c.env.DB.prepare("SELECT status FROM outbound_messages WHERE order_id=? AND kind='PAYMENT_CHOICE_RECOVERY' AND status IN ('SENT','DELIVERED','READ','SENDING') LIMIT 1").bind(orderId).first<{ status:string }>();
    if (existingRecovery) return c.json({ error: "PAYMENT_CHOICE_RECOVERY_ALREADY_SENT" }, 409);
    let locale: "en" | "ur" = "en";
    try { locale = JSON.parse(current.state_data ?? "{}").language === "ur" ? "ur" : "en"; } catch { /* default to English */ }
    const now = new Date().toISOString();
    const idempotencyKey = `payment_choice_recovery:${orderId}`;
    const result = await c.env.DB.batch([
      c.env.DB.prepare("INSERT OR IGNORE INTO payment_choice_recoveries(order_id,status,locale,inbound_message_id,inbound_at,outbound_idempotency_key,requested_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(orderId, "PENDING", locale, current.last_inbound_message_id, current.last_inbound_at, idempotencyKey, c.env.ADMIN_EMAIL, now, now),
      c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING',0,?,?,?)").bind(crypto.randomUUID(), idempotencyKey, "WHATSAPP_PAYMENT_CHOICE_RECOVERY", orderId, JSON.stringify({ orderId, orderNumber: current.order_number, locale }), now, now, now),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_CHOICE_RECOVERY_REQUESTED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ stage: "PAYMENT_CHOICE_PENDING", locale }), now)
    ]);
    if (Number(result[0].meta?.changes ?? 0) < 1) return c.json({ error: "PAYMENT_CHOICE_RECOVERY_ALREADY_REQUESTED" }, 409);
    try { await c.env.EVENTS.send({ kind: "WHATSAPP_PAYMENT_CHOICE_RECOVERY", idempotencyKey, entityId: orderId, schemaVersion: 1 }); } catch { /* durable outbox remains authoritative */ }
    return c.json({ ok: true, status: "PENDING" }, 202);
  } catch (error) {
    if (/no such table|PAYMENT_CHOICE_RECOVER/i.test(error instanceof Error ? error.message : String(error))) return c.json({ error: "PAYMENT_CHOICE_RECOVERY_NOT_DEPLOYED", message: "Recovery migration is not deployed; no customer message was queued." }, 503);
    throw error;
  }
});

app.get("/api/orders/:id", async (c) => {
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  try {
    const row = await c.env.DB.prepare(`${ORDER_ADMIN_SELECT} WHERE o.id=?`).bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!row) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
    const audit = await c.env.DB.prepare("SELECT id,action,actor_type,actor_id,metadata_json,created_at FROM audit_log WHERE (entity_type='ORDER' AND entity_id=?) OR (entity_type='PAYMENT' AND entity_id=(SELECT id FROM payments WHERE order_id=?)) ORDER BY created_at DESC LIMIT 100").bind(c.req.param("id"), c.req.param("id")).all();
    const intentSnapshots = await readOrderIntentSnapshots(c.env.DB, [String(row.id)]);
    const intent = intentSnapshots.rows.get(String(row.id));
    const coexOrders = await readCoexOrderIds(c.env.DB, [String(row.id)]);
    const order = orderView({ ...row, order_channel: coexOrders.has(String(row.id)) ? "COEX" : null, ...articleFields(await readAssignedArticles(c.env.DB, [String(row.id)]), row.id), intent_state: intent?.state ?? null, intent_presented_at: intent?.presented_at ?? null, intent_deadline_at: intent?.deadline_at ?? null, intent_schema_available: intentSnapshots.available === null ? null : intentSnapshots.available ? 1 : 0 }, c.env.REFERENCE_REQUESTS_ENABLED === "true");
    order.trackingNumber = await assignedTrackingNumber(c.env.DB, c.req.param("id")) ?? order.trackingNumber;
    const classifiedTest = (audit.results ?? []).some((entry) => (entry as { action?: string }).action === "ORDER_CLASSIFIED_TEST");
    let codMoSettlement: Record<string, unknown> | null = null;
    if (order.codMoReceivedAt) {
      try { codMoSettlement = await c.env.DB.prepare("SELECT gross_payable_pkr,commission_pkr,other_deductions_pkr,expected_net_pkr,mo_amount_pkr,variance_pkr,tariff_version FROM cod_mo_settlements WHERE order_id=?").bind(c.req.param("id")).first<Record<string, unknown>>(); } catch { codMoSettlement = null; }
    }
    return c.json({ order: { ...order, classifiedTest, codMoSettlement }, items: order.items, receipts: order.receipts, audit: audit.results });
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "ORDER_DETAIL_UNAVAILABLE");
    throw error;
  }
});

app.get("/api/test-controls/conversations", async (c) => {
  if (!c.env.DB) return c.json({ conversations: [] });
  const search = c.req.query("q")?.trim().slice(0, 40);
  const result = search
    ? await c.env.DB.prepare("SELECT wa_id,state,last_inbound_message_id,last_inbound_at,created_at,updated_at FROM whatsapp_conversations WHERE wa_id LIKE ? ORDER BY updated_at DESC LIMIT 100").bind(`%${search}%`).all()
    : await c.env.DB.prepare("SELECT wa_id,state,last_inbound_message_id,last_inbound_at,created_at,updated_at FROM whatsapp_conversations ORDER BY updated_at DESC LIMIT 100").all();
  return c.json({ conversations: result.results });
});

app.get("/api/test-controls/conversations/:waId", async (c) => {
  if (!c.env.DB) return c.json({ error: "TEST_CONTROLS_UNAVAILABLE" }, 503);
  const waId = strictWaId(c.req.param("waId"));
  if (!waId) return c.json({ error: "WA_ID_INVALID" }, 400);
  const conversation = await c.env.DB.prepare("SELECT wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at FROM whatsapp_conversations WHERE wa_id IN (?,?) ORDER BY CASE WHEN wa_id=? THEN 0 ELSE 1 END LIMIT 1").bind(waId, `+${waId}`, waId).first<{ wa_id: string; state: string; state_data: string; last_inbound_message_id: string | null; last_inbound_at: string | null; created_at: string; updated_at: string }>();
  if (!conversation) return c.json({ error: "CONVERSATION_NOT_FOUND" }, 404);
  let preferredOrderId: string | undefined;
  try {
    const stateData = JSON.parse(conversation.state_data) as { orderId?: unknown };
    if (typeof stateData.orderId === "string") preferredOrderId = stateData.orderId;
  } catch {
    // Corrupt legacy state is not returned to the browser and does not block safe inspection/reset.
  }
  const [latestOrder, exemption] = await Promise.all([
    getLatestOrderForWaId(c.env.DB, waId, preferredOrderId),
    c.env.DB.prepare("SELECT wa_id,reason,created_by,created_at FROM cooldown_exemptions WHERE wa_id=?").bind(waId).first<Record<string, unknown>>()
  ]);
  const lock = latestOrder ? await c.env.DB.prepare("SELECT order_id,order_number,last_order_at FROM order_eligibility_locks WHERE household_key=?").bind(latestOrder.householdKey).first<{ order_id: string; order_number: string | null; last_order_at: string }>() : undefined;
  const nextEligibleAt = lock ? new Date(new Date(lock.last_order_at).getTime() + 14 * 24 * 60 * 60 * 1000).toISOString() : null;
  const exempt = Boolean(exemption);
  return c.json({
    conversation: { waId: conversation.wa_id, state: conversation.state, lastInboundMessageId: conversation.last_inbound_message_id, lastInboundAt: conversation.last_inbound_at, createdAt: conversation.created_at, updatedAt: conversation.updated_at },
    latestOrder: latestOrder ? { ...latestOrder, householdKey: undefined } : null,
    cooldown: { exempt, lastOrderAt: lock?.last_order_at ?? null, orderNumber: lock?.order_number ?? null, nextEligibleAt, active: !exempt && Boolean(nextEligibleAt && nextEligibleAt > new Date().toISOString()) }
  });
});

app.post("/api/test-controls/conversations/:waId/reset", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "TEST_CONTROLS_UNAVAILABLE" }, 503);
  const waId = strictWaId(c.req.param("waId"));
  if (!waId) return c.json({ error: "WA_ID_INVALID" }, 400);
  let body: { confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (body.confirmation !== waId) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const current = await c.env.DB.prepare("SELECT wa_id,state FROM whatsapp_conversations WHERE wa_id IN (?,?) ORDER BY CASE WHEN wa_id=? THEN 0 ELSE 1 END LIMIT 1").bind(waId, `+${waId}`, waId).first<{ wa_id: string; state: string }>();
  if (!current) return c.json({ error: "CONVERSATION_NOT_FOUND" }, 404);
  const now = new Date().toISOString();
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE whatsapp_conversations SET state='NEW',state_data=CASE WHEN json_valid(state_data) AND json_type(state_data,'$.freeMessagingEvidence')='object' THEN json_object('freeMessagingEvidence',json(json_extract(state_data,'$.freeMessagingEvidence'))) ELSE '{}' END,last_inbound_message_id=NULL,last_inbound_at=NULL,updated_at=? WHERE wa_id=?").bind(now, current.wa_id),
    auditStatement(c.env.DB, "WHATSAPP_CONVERSATION_RESET", "WHATSAPP_CONVERSATION", current.wa_id, { previousState: current.state, preservedHistory: true }, now, c.env.ADMIN_EMAIL)
  ]);
  return result[0].meta.changes >= 1 ? c.json({ ok: true, waId: current.wa_id, state: "NEW", historyPreserved: true }) : c.json({ error: "CONVERSATION_STATE_CONFLICT" }, 409);
});

app.get("/api/test-controls/cooldown-exemptions", async (c) => {
  const result = c.env.DB ? await c.env.DB.prepare("SELECT wa_id,reason,created_by,created_at FROM cooldown_exemptions ORDER BY created_at,wa_id").all() : { results: [] };
  return c.json({ exemptions: result.results.map((row) => ({ waId: String(row.wa_id), reason: String(row.reason), createdBy: String(row.created_by), createdAt: String(row.created_at) })) });
});

app.post("/api/test-controls/cooldown-exemptions", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "TEST_CONTROLS_UNAVAILABLE" }, 503);
  let body: { waId?: unknown; confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const waId = strictWaId(body.waId);
  if (!waId) return c.json({ error: "WA_ID_INVALID" }, 400);
  if (body.confirmation !== waId) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const now = new Date().toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO cooldown_exemptions (wa_id,reason,created_by,created_at) VALUES (?,?,?,?)").bind(waId, "ADMIN_TEST_EXEMPTION", c.env.ADMIN_EMAIL, now),
      auditStatement(c.env.DB, "COOLDOWN_EXEMPTION_ADDED", "COOLDOWN_EXEMPTION", waId, { waId }, now, c.env.ADMIN_EMAIL)
    ]);
  } catch {
    return c.json({ error: "COOLDOWN_EXEMPTION_ALREADY_EXISTS" }, 409);
  }
  return c.json({ ok: true, waId }, 201);
});

app.delete("/api/test-controls/cooldown-exemptions/:waId", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "TEST_CONTROLS_UNAVAILABLE" }, 503);
  const waId = strictWaId(c.req.param("waId"));
  if (!waId) return c.json({ error: "WA_ID_INVALID" }, 400);
  let body: { confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (body.confirmation !== waId) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const now = new Date().toISOString();
  const result = await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM cooldown_exemptions WHERE wa_id=?").bind(waId),
    c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(), "COOLDOWN_EXEMPTION_REMOVED", "ADMIN", c.env.ADMIN_EMAIL, "COOLDOWN_EXEMPTION", waId, crypto.randomUUID(), JSON.stringify({ waId }), now)
  ]);
  return result[0].meta.changes >= 1 ? c.json({ ok: true, waId }) : c.json({ error: "COOLDOWN_EXEMPTION_NOT_FOUND" }, 404);
});

app.post("/api/orders/:id/cod-hold-release", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "COD_HOLD_RELEASE_UNAVAILABLE" }, 503);
  let body: { confirmation?: unknown; provenanceVerified?: unknown; provenanceReference?: unknown; reason?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const reference = settlementEvidenceReference(body.provenanceReference);
  const reason = requiredReason(body.reason);
  if (body.provenanceVerified !== true || !reference || !reason) return c.json({ error: "COD_PROVENANCE_CONFIRMATION_REQUIRED" }, 400);
  const orderId = c.req.param("id");
  const current = await c.env.DB.prepare(`SELECT o.order_number,o.state,o.payment_status,cod.status AS cod_status,cod.test_hold,
    EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='COD_ORDER_CONFIRMED' AND a.actor_type='CUSTOMER') AS customer_confirmation,
    EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='COD_ORDER_CONFIRMED' AND json_extract(a.metadata_json,'$.admission')='TESTER_ONLY') AS registered_test
    FROM orders o JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=?`).bind(orderId).first<{ order_number: string; state: string; payment_status: string; cod_status: string; test_hold: number; customer_confirmation: number; registered_test: number }>();
  if (!current) return c.json({ error: "COD_ORDER_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (Number(current.test_hold) === 0) return c.json({ ok: true, alreadyReleased: true, orderNumber: current.order_number });
  if (current.state !== "COD_PENDING" || current.payment_status !== "COD_PENDING" || current.cod_status !== "COD_PENDING") return c.json({ error: "COD_HOLD_RELEASE_REQUIRES_PENDING_ORDER" }, 409);
  if (Number(current.customer_confirmation) !== 1 || Number(current.registered_test) === 1) return c.json({ error: "COD_PROVENANCE_NOT_ELIGIBLE" }, 409);
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  try {
    const result = await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO cod_hold_release_authorizations(order_id,audit_id,actor_id,created_at) VALUES(?,?,?,?)").bind(orderId, auditId, c.env.ADMIN_EMAIL, now),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(auditId, "COD_TEST_HOLD_RELEASE_APPROVED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ orderNumber: current.order_number, provenanceVerified: true, provenanceReference: reference, reason, financialStateUnchanged: true }), now),
      c.env.DB.prepare("UPDATE cod_order_details SET test_hold=0,updated_at=? WHERE order_id=? AND test_hold=1 AND status='COD_PENDING'").bind(now, orderId),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(), "COD_TEST_HOLD_RELEASED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ orderNumber: current.order_number, previousTestHold: 1, testHold: 0, financialStateUnchanged: true }), now)
    ]);
    if (Number(result[2].meta?.changes ?? 0) < 1) {
      // D1 may report zero changes for an UPDATE that committed through a trigger.
      // Re-read the authoritative row before reporting a conflict so a committed
      // audited release is never presented to Admin as failed.
      const released = await c.env.DB.prepare("SELECT test_hold FROM cod_order_details WHERE order_id=?").bind(orderId).first<{ test_hold: number }>();
      if (!released || Number(released.test_hold) !== 0) return c.json({ error: "COD_HOLD_RELEASE_CONFLICT" }, 409);
    }
    return c.json({ ok: true, released: true, orderNumber: current.order_number, status: "COD_PENDING" });
  } catch {
    return c.json({ error: "COD_HOLD_RELEASE_FAILED" }, 409);
  }
});

async function orderRetentionAction(c: AdminContext, action: "cancel" | "archive") {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { reason?: unknown; confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const orderId = c.req.param("id");
  const holdMigration = await c.env.DB.prepare("SELECT 1 FROM cod_schema_migrations WHERE version='0053'").first<{ 1: number }>();
  const orderRow = holdMigration
    ? await c.env.DB.prepare("SELECT order_number,financial_fulfillment_hold FROM orders WHERE id=?").bind(orderId).first<{ order_number: string; financial_fulfillment_hold?: number }>()
    : await c.env.DB.prepare("SELECT order_number FROM orders WHERE id=?").bind(orderId).first<{ order_number: string; financial_fulfillment_hold?: number }>();
  const order = orderRow ? { ...orderRow, financial_fulfillment_hold: holdMigration ? Number(orderRow.financial_fulfillment_hold) : 0 } : null;
  if (!order) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
  if (body.confirmation !== order.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const reason = requiredReason(body.reason);
  if (!reason) return c.json({ error: "REASON_REQUIRED" }, 400);
  const now = new Date().toISOString();
  const eligible = "state IN ('NEW','DETAILS_COMPLETED','PAYMENT_PENDING','PAYMENT_REJECTED','CANCELLED') AND payment_status<>'PAID' AND NOT EXISTS (SELECT 1 FROM payment_receipts r WHERE r.order_id=orders.id) AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=orders.id AND (p.review_state='APPROVED' OR p.approved_at IS NOT NULL OR p.approved_amount IS NOT NULL))";
  const update = action === "cancel"
    ? c.env.DB.prepare(`UPDATE orders SET state='CANCELLED',cancelled_at=?,cancelled_by=?,cancellation_reason=?,updated_at=? WHERE id=? AND archived_at IS NULL AND state<>'CANCELLED' AND ${eligible}`).bind(now, c.env.ADMIN_EMAIL, reason, now, orderId)
    : c.env.DB.prepare(`UPDATE orders SET archived_at=?,archived_by=?,archive_reason=?,updated_at=? WHERE id=? AND archived_at IS NULL AND ${eligible}`).bind(now, c.env.ADMIN_EMAIL, reason, now, orderId);
  const auditId = crypto.randomUUID();
  // Confirm by what was committed: the reported change count also counts trigger writes.
  const committed = async (id: string) => Boolean(await c.env.DB!.prepare(`SELECT 1 AS done FROM orders WHERE id=? AND ${action === "cancel" ? "cancelled_at" : "archived_at"}=? AND EXISTS(SELECT 1 FROM audit_log WHERE id=? AND entity_id=orders.id)`).bind(orderId, now, id).first());
  const audit = c.env.DB.prepare(`INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? FROM orders WHERE id=? AND ${action === "cancel" ? "cancelled_at" : "archived_at"}=?`).bind(auditId, action === "cancel" ? "ORDER_CANCELLED" : "ORDER_ARCHIVED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ orderNumber: order.order_number, reason, financialHistoryPreserved: true }), now, orderId, now);
  if (Number(order.financial_fulfillment_hold ?? 0) !== 0) {
    if (action !== "cancel") return c.json({ error: "TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD" }, 409);
    const cancelAuditId = crypto.randomUUID();
    const heldAudit = c.env.DB.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?, 'ORDER_CANCELLED','ADMIN',?,'ORDER',?,?,?,? FROM orders WHERE id=? AND financial_fulfillment_hold=1
       AND archived_at IS NULL AND state<>'CANCELLED' AND ${eligible}`)
      .bind(cancelAuditId, c.env.ADMIN_EMAIL, orderId, crypto.randomUUID(), JSON.stringify({ orderNumber: order.order_number, reason, financialHistoryPreserved: true }), now, orderId);
    const heldUpdate = c.env.DB.prepare(`UPDATE orders SET state='CANCELLED',cancelled_at=?,cancelled_by=?,cancellation_reason=?,updated_at=?
      WHERE id=? AND financial_fulfillment_hold=1 AND archived_at IS NULL AND state<>'CANCELLED' AND ${eligible}
       AND EXISTS(SELECT 1 FROM audit_log WHERE id=? AND action='ORDER_CANCELLED' AND actor_id=? AND entity_id=orders.id AND created_at=?)`)
      .bind(now, c.env.ADMIN_EMAIL, reason, now, orderId, cancelAuditId, c.env.ADMIN_EMAIL, now);
    await c.env.DB.batch([heldAudit, heldUpdate]);
    if (!await committed(cancelAuditId)) return c.json({ error: "ORDER_NOT_ELIGIBLE_FOR_CANCELLATION" }, 409);
    return c.json({ ok: true, orderId, orderNumber: order.order_number, action, historyPreserved: true });
  }
  await c.env.DB.batch([update, audit]);
  if (!await committed(auditId)) return c.json({ error: action === "cancel" ? "ORDER_NOT_ELIGIBLE_FOR_CANCELLATION" : "ORDER_NOT_ELIGIBLE_FOR_ARCHIVE" }, 409);
  return c.json({ ok: true, orderId, orderNumber: order.order_number, action, historyPreserved: true });
}

// Task106/107 (GFS-RECEIPT-INGESTION-001): the operator attaches a retained receipt file to one eligible Advance order.
// It moves the order to payment review and pauses reminders and COD fallback; it never approves or marks anything PAID.
app.post("/api/unmatched-receipts/:id/attach", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { orderNumber?: unknown; confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const orderNumber = typeof body.orderNumber === "string" ? body.orderNumber.trim() : "";
  if (!orderNumber || body.confirmation !== orderNumber) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const db = c.env.DB;
  if (!await db.prepare("SELECT 1 AS yes FROM sqlite_master WHERE type='table' AND name='unmatched_payment_receipts'").first()) return c.json({ error: "RECEIPT_REVIEW_UNAVAILABLE" }, 503);
  const receipt = await db.prepare("SELECT id,wa_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,status FROM unmatched_payment_receipts WHERE id=?").bind(c.req.param("id")).first<{ id: string; wa_id: string; provider_media_id: string; r2_object_key: string; sha256: string; mime_type: string; size_bytes: number; status: string }>();
  if (!receipt) return c.json({ error: "RECEIPT_NOT_FOUND" }, 404);
  if (receipt.status !== "OPEN") return c.json({ error: "RECEIPT_ALREADY_RESOLVED" }, 409);
  const digits = receipt.wa_id.replace(/^\+/, "");
  const order = await db.prepare(`SELECT o.id,o.order_number,p.id AS payment_id,
      EXISTS(SELECT 1 FROM payment_receipts r WHERE r.sha256=? OR r.provider_media_id=?) AS duplicate
    FROM orders o JOIN payments p ON p.order_id=o.id JOIN customers cu ON cu.id=o.customer_id
    WHERE o.order_number=? AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND o.archived_at IS NULL AND o.cancelled_at IS NULL AND o.payment_status<>'PAID'
      AND o.state IN ('PAYMENT_PENDING','PAYMENT_REVIEW') AND p.method IN ('JAZZCASH','EASYPAISA','BANK_TRANSFER') AND p.review_state IN ('PENDING','REJECTED','REVIEW')
      AND NOT EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=o.id)
      AND (cu.wa_id IN (?,?) OR (cu.wa_id IS NULL AND (cu.normalized_whatsapp_number IN (?,?) OR cu.whatsapp_number IN (?,?))))`)
    .bind(receipt.sha256, receipt.provider_media_id, orderNumber, digits, `+${digits}`, digits, `+${digits}`, digits, `+${digits}`).first<{ id: string; order_number: string; payment_id: string; duplicate: number }>();
  if (!order) return c.json({ error: "ORDER_NOT_ELIGIBLE_FOR_THIS_RECEIPT", message: "The order must belong to the sender, be an unpaid non-COD Advance order and not test, archived or cancelled." }, 409);
  if (Number(order.duplicate)) return c.json({ error: "RECEIPT_ALREADY_ATTACHED_ELSEWHERE" }, 409);
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  await db.batch([
    db.prepare("UPDATE unmatched_payment_receipts SET status='ATTACHED',candidate_order_id=?,resolved_at=?,resolved_by=? WHERE id=? AND status='OPEN'").bind(order.id, now, c.env.ADMIN_EMAIL, receipt.id),
    db.prepare("INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(), order.payment_id, order.id, receipt.provider_media_id, receipt.r2_object_key, receipt.sha256, receipt.mime_type, receipt.size_bytes, now, now),
    db.prepare("UPDATE payments SET review_state='REVIEW',submitted_at=COALESCE(submitted_at,?),updated_at=? WHERE id=? AND review_state IN ('PENDING','REJECTED','REVIEW') AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=payments.id AND r.provider_media_id=?)").bind(now, now, order.payment_id, receipt.provider_media_id),
    db.prepare("UPDATE orders SET state='PAYMENT_REVIEW',updated_at=? WHERE id=? AND state IN ('PAYMENT_PENDING','PAYMENT_REVIEW') AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=orders.id AND r.provider_media_id=?)").bind(now, order.id, receipt.provider_media_id),
    db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'RECEIPT_ATTACHED_BY_OPERATOR','ADMIN',?,'ORDER',?,?,?,? WHERE EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=? AND r.provider_media_id=?)")
      .bind(auditId, c.env.ADMIN_EMAIL, order.id, receipt.id, JSON.stringify({ unmatchedReceiptId: receipt.id, orderNumber: order.order_number, sha256: receipt.sha256, mime: receipt.mime_type, paidMarked: false }), now, order.id, receipt.provider_media_id)
  ]);
  const attached = await db.prepare("SELECT 1 AS done FROM audit_log WHERE id=?").bind(auditId).first();
  if (!attached) return c.json({ error: "ATTACH_NOT_COMMITTED" }, 409);
  return c.json({ ok: true, orderNumber: order.order_number, state: "PAYMENT_REVIEW", paid: false });
});
app.post("/api/orders/:id/cancel", (c) => orderRetentionAction(c, "cancel"));
app.post("/api/orders/:id/archive", (c) => orderRetentionAction(c, "archive"));

app.post("/api/orders/:id/transition", async (c) => {
  let body: { from?: unknown; to?: unknown; confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const from = OrderState.safeParse(body.from);
  const to = OrderState.safeParse(body.to);
  if (!from.success || !to.success) return c.json({ error: "ORDER_STATE_INVALID" }, 400);
  const fulfillmentTransition = from.data === "PAID" && to.data === "PACKING"
    || from.data === "PACKING" && to.data === "DISPATCHED"
    || from.data === "DISPATCHED" && to.data === "DELIVERED"
    || from.data === "COD_PENDING" && to.data === "PACKING"
    || from.data === "DELIVERED" && to.data === "COLLECTION_PENDING";
  if (!fulfillmentTransition) return c.json({ error: to.data === "CANCELLED" ? "USE_EXPLICIT_CANCELLATION" : "FULFILLMENT_TRANSITION_INVALID" }, 409);
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!canTransition(from.data, to.data)) return c.json({ error: "INVALID_STATE_TRANSITION" }, 409);
  if (!c.env.DB) return c.json({ ok: true, simulated: true });
  const holdMigration = await c.env.DB.prepare("SELECT 1 FROM cod_schema_migrations WHERE version='0053'").first<{ 1: number }>();
  const holdColumn = holdMigration ? "o.financial_fulfillment_hold" : "0";
  const current = await c.env.DB.prepare(`SELECT o.order_number,o.state,o.payment_status,o.total_payable,o.archived_at,${holdColumn} AS financial_fulfillment_hold,p.id AS payment_id,p.review_state,p.expected_amount,p.approved_amount,p.approved_at,cod.status AS cod_status,cod.test_hold,
    EXISTS(SELECT 1 FROM payment_receipts verified_receipt WHERE verified_receipt.order_id=o.id AND verified_receipt.payment_id=p.id AND verified_receipt.r2_object_key<>'' AND verified_receipt.sha256<>'') AS verified_receipt,
    ${paymentApprovalEvidenceSql("o", "p")} AS payment_approval_evidence_verified
    FROM orders o LEFT JOIN payments p ON p.order_id=o.id LEFT JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=?`).bind(c.req.param("id")).first<{ order_number: string; state: OrderState; payment_status: string; total_payable: number; review_state: string | null; expected_amount: number | null; approved_amount: number | null; approved_at: string | null; payment_id: string | null; verified_receipt: number; payment_approval_evidence_verified: number; archived_at: string | null; cod_status: string | null; test_hold: number | null; financial_fulfillment_hold: number }>();
  if (!current) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (current.order_number === "FS-261019-000001") return c.json({ error: "FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED" }, 409);
  if (Number(current.financial_fulfillment_hold ?? 0) !== 0) return c.json({ error: "TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD" }, 409);
  if (current.cod_status != null && Number(current.test_hold) !== 0) return c.json({ error: "COD_TEST_HOLD_DO_NOT_SHIP" }, 409);
  if (current.archived_at != null || current.state !== from.data) return c.json({ error: "STATE_CONFLICT" }, 409);
  const cod = current.cod_status != null;
  const codTransition = (from.data === "COD_PENDING" && to.data === "PACKING")
    || (from.data === "PACKING" && to.data === "DISPATCHED")
    || (from.data === "DISPATCHED" && to.data === "DELIVERED")
    || (from.data === "DELIVERED" && to.data === "COLLECTION_PENDING");
  if (cod && (!codTransition || current.cod_status !== from.data || current.payment_status !== "COD_PENDING")) return c.json({ error: "COD_STATE_CONFLICT" }, 409);
  if (cod) {
    const confirmation = await c.env.DB.prepare(`SELECT ${codConfirmationEvidenceSql("o", "cod")} AS verified FROM orders o JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=?`).bind(c.req.param("id")).first<{ verified: number }>();
    if (Number(confirmation?.verified ?? 0) !== 1) return c.json({ error: "COD_CUSTOMER_CONFIRMATION_REQUIRED" }, 409);
  }
  const advancePaymentApproved = current.payment_status === "PAID"
    && current.review_state === "APPROVED"
    && Number(current.expected_amount) === Number(current.total_payable)
    && Number(current.approved_amount) === Number(current.total_payable)
    && current.approved_at !== null
    && Number(current.verified_receipt) === 1
    && Number(current.payment_approval_evidence_verified) === 1;
  if (!cod && (from.data === "COD_PENDING" || to.data === "COLLECTION_PENDING" || !advancePaymentApproved)) return c.json({ error: "FULFILLMENT_PAYMENT_NOT_APPROVED" }, 409);
  if (cod && from.data === "PACKING" && to.data === "DISPATCHED" && !(await assignedTrackingNumber(c.env.DB, c.req.param("id")))) return c.json({ error: "COD_TRACKING_REQUIRED_BEFORE_DISPATCH" }, 409);
  const now = new Date().toISOString();
  const update = cod
    ? c.env.DB.prepare(`UPDATE orders SET state=?,updated_at=? WHERE id=? AND state=? AND payment_status='COD_PENDING' AND archived_at IS NULL AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id AND cod.status=? AND cod.test_hold=0 AND ${codConfirmationEvidenceSql("orders", "cod")})`).bind(to.data, now, c.req.param("id"), from.data, from.data)
    : c.env.DB.prepare(`UPDATE orders SET state=?,updated_at=? WHERE id=? AND state=? AND archived_at IS NULL AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND ${advanceFulfillmentEvidenceSql("orders", "p")})`).bind(to.data, now, c.req.param("id"), from.data);
  const result = await c.env.DB.batch([
    update,
    c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(), "ORDER_STATE_TRANSITIONED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", c.req.param("id"), crypto.randomUUID(), JSON.stringify({ from: from.data, to: to.data, orderNumber: current.order_number }), now)
  ]);
  return result[0].meta.changes >= 1 ? c.json({ ok: true, from: from.data, to: to.data }) : c.json({ error: "STATE_CONFLICT" }, 409);
});

// Owner decision (Task060): this order was a test. Classification only; no payment, state or history changes.
app.post("/api/orders/:id/classify-test", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const body = await c.req.json().catch(() => ({})) as { confirmation?: unknown };
  const order = await c.env.DB.prepare("SELECT order_number,test_order FROM orders WHERE id=?").bind(c.req.param("id")).first<{ order_number: string; test_order: number }>();
  if (!order) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
  if (!OWNER_CONFIRMED_TEST_ORDERS.includes(order.order_number)) return c.json({ error: "NOT_AN_OWNER_CONFIRMED_TEST_ORDER" }, 409);
  if (body.confirmation !== `CLASSIFY ${order.order_number} AS TEST`) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (Number(order.test_order)) return c.json({ ok: true, alreadyClassified: true });
  const now = new Date().toISOString();
  const result = await c.env.DB.batch([
    // The hold reason is the only value the 0053 safeguard accepts for a test order.
    c.env.DB.prepare("UPDATE orders SET test_order=1,financial_fulfillment_hold=1,financial_fulfillment_hold_reason='RECIPIENT_SCOPED_TEST_ORDER',updated_at=? WHERE id=? AND test_order=0").bind(now, c.req.param("id")),
    c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'ORDER_CLASSIFIED_TEST','ADMIN',?,'ORDER',?,?,?,? WHERE changes()=1")
      .bind(crypto.randomUUID(), String(c.env.ADMIN_EMAIL), c.req.param("id"), crypto.randomUUID(), JSON.stringify({ basis: "OWNER_CONFIRMED_TEST_ORDER", financialRecordsChanged: false }), now)
  ]);
  return result[0].meta.changes >= 1 ? c.json({ ok: true }) : c.json({ error: "STATE_CONFLICT" }, 409);
});

app.post("/api/orders/:id/confirm", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const current = await c.env.DB.prepare(`SELECT o.order_number,o.state,o.payment_status,o.archived_at,p.review_state,${fulfillmentEvidenceSql("o")} AS fulfillment_evidence_verified,EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id AND cod.test_hold<>0) AS cod_test_hold FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.id=?`).bind(c.req.param("id")).first<{ order_number: string; state: OrderState; payment_status: string; review_state: string | null; archived_at: string | null; cod_test_hold: number; fulfillment_evidence_verified: number }>();
  if (!current) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (current.order_number === "FS-261019-000001") return c.json({ error: "FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED" }, 409);
  if (Number(current.cod_test_hold)) return c.json({ error: "COD_TEST_HOLD_DO_NOT_SHIP" }, 409);
  if (current.archived_at != null) return c.json({ error: "ORDER_ARCHIVED" }, 409);
  if (Number(current.fulfillment_evidence_verified) !== 1) return c.json({ error: "FULFILLMENT_EVIDENCE_REQUIRED" }, 409);
  if (current.payment_status !== "PAID" && current.review_state !== "APPROVED") return c.json({ error: "ORDER_CONFIRMATION_REQUIRES_APPROVED_PAYMENT" }, 409);
  if (!["PAID", "PACKING", "DISPATCHED", "DELIVERED"].includes(current.state)) return c.json({ error: "ORDER_CONFIRMATION_NOT_READY" }, 409);
  const existing = await c.env.DB.prepare("SELECT created_at FROM audit_log WHERE entity_type='ORDER' AND entity_id=? AND action='ORDER_CONFIRMED' ORDER BY created_at DESC LIMIT 1").bind(c.req.param("id")).first<{ created_at: string }>();
  if (existing) return c.json({ ok: true, alreadyConfirmed: true, confirmedAt: existing.created_at });
  const now = new Date().toISOString();
  const result = await c.env.DB.batch([
    fulfillmentAuditStatement(c, "ORDER_CONFIRMED", { orderNumber: current.order_number, operationalOnly: true, financialStateUnchanged: true }, now, current.state)
  ]);
  return result[0].meta.changes >= 1 ? c.json({ ok: true, confirmedAt: now }) : c.json({ error: "ORDER_CONFIRMATION_FAILED" }, 409);
});

function fulfillmentAuditStatement(c: AdminContext, action: string, metadata: Record<string, unknown>, now: string, state: string) {
  return c.env.DB.prepare(`INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? FROM orders o WHERE o.id=? AND o.state=? AND o.archived_at IS NULL AND ${fulfillmentEvidenceSql("o")}`).bind(crypto.randomUUID(), action, "ADMIN", c.env.ADMIN_EMAIL, "ORDER", c.req.param("id"), crypto.randomUUID(), JSON.stringify(metadata), now, c.req.param("id"), state);
}

// Internal order and shipment references are never postal tracking.
const INTERNAL_REFERENCE = /^\s*(GFS|FS)[\s-]/i;

type TrackingAssignment = { ok: true; orderNumber: string; trackingNumber: string; unchanged?: boolean } | { ok: false; error: string; status: 400 | 404 | 409; message?: string };

/** Records a postal article number the operator holds. `write: false` only checks. */
async function assignTracking(c: AdminContext, orderId: string, input: unknown, source: "OPERATOR_ENTRY" | "IMPORT", write: boolean, confirmation?: unknown, bookingEvidence?: unknown): Promise<TrackingAssignment> {
  const fail = (error: string, status: 400 | 404 | 409, message?: string) => ({ ok: false as const, error, status, message });
  const value = trackingNumber(input);
  if (!value) return fail("TRACKING_NUMBER_INVALID", 400);
  if (INTERNAL_REFERENCE.test(value)) return fail("INTERNAL_REFERENCE_NOT_TRACKING", 400, "This is a GFS reference, not a postal tracking number.");
  // Task105/107: an assigned VPL/RGL number is local. It becomes the verified postal article only for its OWN order and only with
  // the operator's booking evidence (the postal receipt or booking reference); never for another order, never without evidence.
  const assignedOwner = await c.env.DB.prepare("SELECT 1 AS yes FROM sqlite_master WHERE type='table' AND name='tracking_references'").first()
    ? await c.env.DB.prepare("SELECT order_id FROM tracking_references WHERE prefix||month||printf('%04d',sequence)=?").bind(value.toUpperCase()).first<{ order_id: string }>() : null;
  let bookingEvidenceRef: string | undefined;
  if (assignedOwner) {
    if (assignedOwner.order_id !== orderId) return fail("ARTICLE_NUMBER_BELONGS_TO_ANOTHER_ORDER", 409, "This assigned article number belongs to a different order.");
    bookingEvidenceRef = typeof bookingEvidence === "string" && /^[A-Za-z0-9][A-Za-z0-9 ._\/-]{5,79}$/.test(bookingEvidence.trim()) ? bookingEvidence.trim() : undefined;
    if (!bookingEvidenceRef) return fail("ASSIGNED_ARTICLE_NOT_POSTAL_BOOKING", 400, "This is a locally assigned article number. Enter the Pakistan Post booking receipt or reference to record the booking.");
  }
  const current = await c.env.DB.prepare(`SELECT order_number,state,archived_at,${fulfillmentEvidenceSql("orders")} AS fulfillment_evidence_verified,EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id AND cod.test_hold<>0) AS cod_test_hold FROM orders WHERE id=?`).bind(orderId).first<{ order_number: string; state: OrderState; archived_at: string | null; cod_test_hold: number; fulfillment_evidence_verified: number }>();
  if (!current) return fail("ORDER_NOT_FOUND", 404);
  if (confirmation !== undefined && confirmation !== current.order_number) return fail("CONFIRMATION_REQUIRED", 400);
  if (current.order_number === "FS-261019-000001") return fail("FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED", 409);
  if (Number(current.cod_test_hold)) return fail("COD_TEST_HOLD_DO_NOT_SHIP", 409);
  if (current.archived_at != null) return fail("ORDER_ARCHIVED", 409);
  if (!["PAID", "PACKING", "DISPATCHED", "DELIVERED", "COD_PENDING"].includes(current.state)) return fail("TRACKING_NOT_READY", 409);
  if (Number(current.fulfillment_evidence_verified) !== 1) return fail("FULFILLMENT_EVIDENCE_REQUIRED", 409);
  if (await c.env.DB.prepare(`SELECT 1 WHERE ${historicallyConfirmedSql("?")}`).bind(orderId).first()) return fail("HISTORICAL_OWNER_CONFIRMED_ORDER_LOCKED", 409);
  const done = { ok: true as const, orderNumber: current.order_number, trackingNumber: value };
  if (await assignedTrackingNumber(c.env.DB, orderId) === value) return { ...done, unchanged: true };
  if (!write) {
    const other = await c.env.DB.prepare("SELECT 1 FROM audit_log WHERE action='ORDER_TRACKING_ASSIGNED' AND entity_id<>? AND upper(replace(json_extract(metadata_json,'$.trackingNumber'),' ',''))=upper(replace(?,' ','')) LIMIT 1").bind(orderId, value).first();
    return other ? fail("TRACKING_NUMBER_DUPLICATE", 409) : done;
  }
  const now = new Date().toISOString();
  let result: D1Result[];
  try {
    result = await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? FROM orders o WHERE o.id=? AND o.state=? AND o.archived_at IS NULL AND ${fulfillmentEvidenceSql("o")}`)
        .bind(crypto.randomUUID(), "ORDER_TRACKING_ASSIGNED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ orderNumber: current.order_number, trackingNumber: value, source, ...(bookingEvidenceRef ? { assignedArticleBooked: true, bookingEvidenceRef } : {}) }), now, orderId, current.state)
    ]);
  } catch (error) {
    if (String(error instanceof Error ? error.message : error).includes("TRACKING_NUMBER_DUPLICATE")) return fail("TRACKING_NUMBER_DUPLICATE", 409, "This tracking number is already on another order.");
    throw error;
  }
  return result[0].meta.changes >= 1 ? done : fail("FULFILLMENT_EVIDENCE_REQUIRED", 409);
}

app.post("/api/orders/:id/tracking", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { trackingNumber?: unknown; confirmation?: unknown; bookingEvidence?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const result = await assignTracking(c, c.req.param("id"), body.trackingNumber, "OPERATOR_ENTRY", true, body.confirmation ?? null, body.bookingEvidence);
  return result.ok ? c.json({ ok: true, trackingNumber: result.trackingNumber }) : c.json({ error: result.error, ...(result.message ? { message: result.message } : {}) }, result.status);
});

// Article numbers from the operator's list: preview writes nothing; each recorded row has its own audit.
app.post("/api/tracking-import", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const body = await c.req.json().catch(() => ({})) as { text?: unknown; mode?: unknown; confirmation?: unknown };
  const lines = String(body.text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length || lines.length > 50) return c.json({ error: "IMPORT_NEEDS_1_TO_50_LINES" }, 400);
  const write = body.mode === "record";
  if (write && body.confirmation !== `IMPORT ${lines.length}`) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const rows = lines.map((line) => { const [orderNumber = "", article = "", ...extra] = line.split(/[,\t;]/).map((part) => part.trim()); return { orderNumber, article, malformed: !orderNumber || !article || extra.length > 0 }; });
  const repeated = (values: string[]) => new Set(values.filter((value, index) => value && values.indexOf(value) !== index));
  const orders = repeated(rows.map((row) => row.orderNumber));
  const articles = repeated(rows.map((row) => row.article.replace(/\s/g, "").toUpperCase()));
  const results: Array<{ line: number; orderNumber: string; result: string }> = [];
  for (const [index, row] of rows.entries()) {
    const push = (result: string) => results.push({ line: index + 1, orderNumber: row.orderNumber, result });
    if (row.malformed) { push("LINE_FORMAT"); continue; }
    if (orders.has(row.orderNumber) || articles.has(row.article.replace(/\s/g, "").toUpperCase())) { push("REPEATED_IN_LIST"); continue; }
    const order = await c.env.DB.prepare("SELECT id FROM orders WHERE order_number=?").bind(row.orderNumber).first<{ id: string }>();
    if (!order) { push("ORDER_NOT_FOUND"); continue; }
    const outcome = await assignTracking(c, order.id, row.article, "IMPORT", write);
    push(!outcome.ok ? outcome.error : outcome.unchanged ? "UNCHANGED" : write ? "RECORDED" : "READY");
  }
  return c.json({ ok: true, recorded: write, results });
});

async function shippingLabelResponse(c: AdminContext, kind: "print" | "image" = "print") {
  if (c.env.RECOVERY_MODE !== undefined && c.env.RECOVERY_MODE !== "false") return c.json({ error: "RECOVERY_MODE_FULFILLMENT_PAUSED" }, 503);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const hold = await c.env.DB.prepare("SELECT test_hold FROM cod_order_details WHERE order_id=?").bind(c.req.param("id")).first<{ test_hold: number }>();
  if (hold && Number(hold.test_hold) !== 0) return c.json({ error: "COD_TEST_HOLD_DO_NOT_SHIP" }, 409);
  if (await c.env.DB.prepare(`SELECT 1 WHERE ${historicallyConfirmedSql("?")}`).bind(c.req.param("id")).first()) return c.json({ error: "HISTORICAL_OWNER_CONFIRMED_ORDER_LOCKED" }, 409);
  const format = parseShippingLabelFormat(c.req.query("format") ?? c.req.query("size") ?? "4x6");
  if (!format) return c.json({ error: "SHIPPING_LABEL_FORMAT_INVALID" }, 400);
  const row = await c.env.DB.prepare(`${ORDER_ADMIN_SELECT} WHERE o.id=?`).bind(c.req.param("id")).first<Record<string, unknown>>();
  if (!row) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
  const order = orderView(row);
  if (!order.canPrintShippingLabel) return c.json({ error: "SHIPPING_LABEL_NOT_READY" }, 409);
  const tracking = await assignedTrackingNumber(c.env.DB, c.req.param("id") ?? "");
  if (order.paymentMethod === "COD" && !(Number(order.codQuotedTotalPkr) > 0)) return c.json({ error: "SHIPPING_LABEL_AMOUNT_UNAVAILABLE" }, 409);
  const prints = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE entity_type='ORDER' AND entity_id=? AND action IN ('ORDER_LABEL_PRINTED','ORDER_LABEL_IMAGE_STORED')").bind(c.req.param("id")).first<{ count: number }>();
  let moneyOrder: string | undefined;
  const tariff = parsePostalTariff(c.env.POSTAL_TARIFF);
  if (tariff && order.paymentMethod === "COD" && /^\s*VP[LP]/i.test(tracking ?? "")) {
    const amounts = moneyOrderAmounts(Number(order.codQuotedTotalPkr), tariff);
    if (!amounts.ok) return c.json({ error: "POSTAL_AMOUNT_UNRECONCILED", reason: amounts.reason }, 409);
    moneyOrder = `${(tracking ?? "").trim().slice(0, 3).toUpperCase()} ${amounts.principal}+${amounts.commission}`;
  }
  if (kind === "image") {
    // Private copy first: no image leaves without a stored digest and an audit row for this order.
    if (!c.env.RECEIPTS) return c.json({ error: "PRIVATE_STORAGE_UNAVAILABLE" }, 503);
    const svg = renderShippingLabelSvg(order, { moneyOrder, sender: c.env.LABEL_SENDER, tracking, internalReference: await internalTrackingReference(c.env.DB, c.req.param("id") ?? ""), priorPrints: Number(prints?.count ?? 0) });
    const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(svg)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    await c.env.RECEIPTS.put(`labels/${c.req.param("id")}/${sha256}.svg`, svg, { httpMetadata: { contentType: "image/svg+xml" } });
    await c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "ORDER_LABEL_IMAGE_STORED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", c.req.param("id"), crypto.randomUUID(), JSON.stringify({ sha256 }), new Date().toISOString()).run();
    return new Response(svg, { headers: { "Content-Type": "image/svg+xml; charset=UTF-8", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff", "Content-Disposition": `attachment; filename="${order.orderNumber}-label.svg"` } });
  }
  const html = renderShippingLabelHtml(order, format, tracking, await internalTrackingReference(c.env.DB, c.req.param("id") ?? ""), { moneyOrder, sender: c.env.LABEL_SENDER, priorPrints: Number(prints?.count ?? 0) });
  await c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "ORDER_LABEL_PRINTED", "ADMIN", c.env.ADMIN_EMAIL, "ORDER", c.req.param("id"), crypto.randomUUID(), JSON.stringify({ format }), new Date().toISOString()).run();
  return new Response(html, { headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; frame-ancestors 'none';", "X-Content-Type-Options": "nosniff", "Content-Disposition": `inline; filename="${order.orderNumber}-${format}.html"` } });
}

// Internal VPL/RGL references for one order or a batch. This books nothing with Pakistan Post
// and does not satisfy the tracking requirement for dispatch.
// Task087 (GFS-REMINDER-DELIVERY-001): orders held for review instead of a silent expiry or a COD fallback.
// Aggregate fields only; nothing here sends a message.
app.get("/api/order-intent-reviews", async (c) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  if (!await c.env.DB.prepare("SELECT 1 FROM cod_schema_migrations WHERE version='0061'").first()) return c.json({ ok: true, available: false, reviews: [] });
  const rows = await c.env.DB.prepare(`SELECT r.intent_id,o.order_number,o.state,r.reason,r.opened_at,i.deadline_at,
      EXISTS(SELECT 1 FROM order_intent_cod_authorizations_all a WHERE a.intent_id=r.intent_id) AS fallback_authorized
    FROM order_intent_reviews r JOIN orders o ON o.id=r.order_id JOIN order_confirmation_intents i ON i.intent_id=r.intent_id
    WHERE r.resolved_at IS NULL ORDER BY r.opened_at LIMIT 200`).all<{ intent_id: string; order_number: string; state: string; reason: string; opened_at: string; deadline_at: string | null; fallback_authorized: number }>();
  return c.json({ ok: true, available: true, reviews: (rows.results ?? []).map((row) => ({ intentId: row.intent_id, orderNumber: row.order_number, orderState: row.state, reason: row.reason, openedAt: row.opened_at, deadlineAt: row.deadline_at, fallbackAuthorized: Number(row.fallback_authorized) === 1 })) });
});

// The operator closes a review. An order that is still unpaid, without receipt and not COD is expired; one that
// moved on (paid, receipt, COD, cancelled) is closed with that outcome. No customer message is sent.
app.post("/api/order-intent-reviews/:intentId/resolve", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const intentId = c.req.param("intentId");
  const current = await c.env.DB.prepare(`SELECT r.order_id,r.resolved_at,o.order_number,o.state,o.payment_status FROM order_intent_reviews r JOIN orders o ON o.id=r.order_id WHERE r.intent_id=?`).bind(intentId).first<{ order_id: string; resolved_at: string | null; order_number: string; state: string; payment_status: string }>();
  if (!current) return c.json({ error: "ORDER_INTENT_REVIEW_NOT_FOUND" }, 404);
  if (current.resolved_at) return c.json({ ok: true, alreadyResolved: true });
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  const now = new Date().toISOString(), actor = String(c.env.ADMIN_EMAIL);
  const movedOn = current.state === "PAID" ? "PAID" : current.state === "COD_PENDING" ? "CUSTOMER_CONFIRMED" : current.state === "CANCELLED" ? "CANCELLED_BY_CUSTOMER" : current.state === "PAYMENT_REVIEW" ? "PAID" : null;
  if (movedOn) {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE order_intent_reviews SET resolved_at=?,resolved_by=?,resolution=? WHERE intent_id=? AND resolved_at IS NULL").bind(now, actor, movedOn, intentId),
      c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'ORDER_INTENT_REVIEW_RESOLVED','ADMIN',?,'ORDER',?,?,?,? WHERE changes()>0").bind(crypto.randomUUID(), actor, current.order_id, crypto.randomUUID(), JSON.stringify({ intentId, resolution: movedOn, orderState: current.state }), now)
    ]);
    return c.json({ ok: true, resolution: movedOn });
  }
  const results = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE orders SET state='EXPIRED',payment_status='EXPIRED',updated_at=? WHERE id=? AND state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND payment_status='PENDING' AND archived_at IS NULL
      AND EXISTS(SELECT 1 FROM order_intent_reviews r JOIN order_confirmation_intents i ON i.intent_id=r.intent_id WHERE r.intent_id=? AND r.order_id=orders.id AND r.resolved_at IS NULL AND i.deadline_at<=?)
      AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.review_state IN ('PENDING','REJECTED') AND p.approved_amount IS NULL AND p.approved_at IS NULL AND p.submitted_at IS NULL AND p.customer_transaction_reference IS NULL)
      AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=orders.id)
      AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=orders.id)`).bind(now, current.order_id, intentId, now),
    c.env.DB.prepare("UPDATE order_confirmation_intents SET state='EXPIRED',updated_at=? WHERE intent_id=? AND changes()>0 AND state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING')").bind(now, intentId),
    c.env.DB.prepare("UPDATE order_intent_reviews SET resolved_at=?,resolved_by=?,resolution='EXPIRED_BY_OPERATOR' WHERE intent_id=? AND resolved_at IS NULL AND EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND o.state='EXPIRED')").bind(now, actor, intentId, current.order_id),
    c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'ORDER_INTENT_REVIEW_RESOLVED','ADMIN',?,'ORDER',?,?,?,? WHERE changes()>0").bind(crypto.randomUUID(), actor, current.order_id, crypto.randomUUID(), JSON.stringify({ intentId, resolution: "EXPIRED_BY_OPERATOR" }), now)
  ]);
  if (Number(results[0]?.meta?.changes ?? 0) === 0) return c.json({ error: "ORDER_INTENT_REVIEW_ORDER_CHANGED", message: "The order changed; reload and review it again." }, 409);
  return c.json({ ok: true, resolution: "EXPIRED_BY_OPERATOR" });
});

app.post("/api/tracking-references", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { orderIds?: unknown; confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const orderIds = Array.isArray(body.orderIds) ? [...new Set(body.orderIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 128))] : [];
  if (!orderIds.length || orderIds.length > 50) return c.json({ error: "ORDER_BATCH_INVALID" }, 400);
  if (body.confirmation !== `ALLOCATE ${orderIds.length}`) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (!await c.env.DB.prepare("SELECT 1 FROM cod_schema_migrations WHERE version='0054'").first()) return c.json({ error: "TRACKING_REFERENCES_NOT_AVAILABLE" }, 503);
  const results: Array<{ orderId: string; status: string; reference?: string }> = [];
  for (const orderId of orderIds) {
    const cod = await c.env.DB.prepare("SELECT 1 FROM cod_order_details WHERE order_id=?").bind(orderId).first();
    const prefix = cod ? "VPL" : "RGL";
    const allocation = await allocateTrackingReference(c.env.DB, { orderId, prefix, actor: String(c.env.ADMIN_EMAIL), eligibilitySql: `o.order_number<>'FS-261019-000001' AND ${notHistoricallyConfirmedSql("o")} AND ${TRACKING_ELIGIBILITY_SQL[prefix]}` });
    results.push({ orderId, ...allocation });
  }
  return c.json({ ok: true, postalBooking: false, results });
});

// Parcels ready to hand over: packed, with fulfillment evidence and a postal tracking number.
app.get("/api/dispatch-manifest", async (c) => {
  if (c.env.RECOVERY_MODE !== undefined && c.env.RECOVERY_MODE !== "false") return c.json({ error: "RECOVERY_MODE_FULFILLMENT_PAUSED" }, 503);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const rows = await c.env.DB.prepare(`SELECT o.order_number,c.city,o.province,cod.quoted_total_pkr,cod.cod_fee_pkr,
    (SELECT json_extract(t.metadata_json,'$.trackingNumber') FROM audit_log t WHERE t.entity_type='ORDER' AND t.entity_id=o.id AND t.action='ORDER_TRACKING_ASSIGNED' ORDER BY t.created_at DESC LIMIT 1) AS tracking
    FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN cod_order_details cod ON cod.order_id=o.id
    WHERE o.state='PACKING' AND o.archived_at IS NULL AND ${notHistoricallyConfirmedSql("o")} AND ${fulfillmentEvidenceSql("o")} ORDER BY o.created_at,o.id LIMIT 500`).all<{ order_number: string; city: string | null; province: string | null; quoted_total_pkr: number | null; cod_fee_pkr: number | null; tracking: string | null }>();
  const ready = (rows.results ?? []).filter((row) => row.tracking);
  // The COD fee is shown apart from the goods amount. Money-order figures appear only from the configured, sourced tariff.
  const tariff = parsePostalTariff(c.env.POSTAL_TARIFF);
  const moneyOrder = (total: number, tracking: string): Array<string | number> => {
    if (!total) return ["", ""];
    if (!tariff) return ["TARIFF NOT VERIFIED", ""];
    if (!/^s*VP[LP]/i.test(tracking)) return ["", ""];
    const amounts = moneyOrderAmounts(total, tariff);
    return amounts.ok ? [amounts.commission, amounts.principal] : [amounts.reason, ""];
  };
  const lines = [["Sr", "Order", "Tracking", "City", "Province", "Collect Rs.", "COD fee Rs.", "Amount before COD fee Rs.", "Money order commission", "Money order Rs."], ...ready.map((row, index) => {
    const total = Number(row.quoted_total_pkr ?? 0), fee = total ? Number(row.cod_fee_pkr ?? 0) : 0;
    return [index + 1, row.order_number, row.tracking, row.city, row.province, total, fee, total - fee, ...moneyOrder(total, String(row.tracking))];
  })];
  return new Response(`\uFEFF${lines.map((line) => line.map(exportCsvCell).join(",")).join("\r\n")}\r\n`, { headers: { "Content-Type": "text/csv; charset=UTF-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": 'attachment; filename="dispatch-manifest.csv"' } });
});

app.get("/api/orders/:id/shipping-label", (c) => shippingLabelResponse(c));
app.get("/api/orders/:id/label", (c) => shippingLabelResponse(c));
app.get("/api/orders/:id/label-image", (c) => shippingLabelResponse(c, "image"));

// GFS-CUSTOMER-LABEL-001: the customer's picture. It shares no input with the parcel label or settlement.
async function customerLabel(c: AdminContext, orderId: string): Promise<{ svg: string; sha256: string; tracking: string } | { error: string; status: 404 | 409 | 503 }> {
  if (c.env.RECOVERY_MODE !== undefined && c.env.RECOVERY_MODE !== "false") return { error: "RECOVERY_MODE_FULFILLMENT_PAUSED", status: 503 };
  if (!c.env.DB) return { error: "ORDER_ADMIN_UNAVAILABLE", status: 503 };
  const hold = await c.env.DB.prepare("SELECT test_hold FROM cod_order_details WHERE order_id=?").bind(orderId).first<{ test_hold: number }>();
  if (hold && Number(hold.test_hold) !== 0) return { error: "COD_TEST_HOLD_DO_NOT_SHIP", status: 409 };
  if (await c.env.DB.prepare(`SELECT 1 WHERE ${historicallyConfirmedSql("?")}`).bind(orderId).first()) return { error: "HISTORICAL_OWNER_CONFIRMED_ORDER_LOCKED", status: 409 };
  const row = await c.env.DB.prepare(`${ORDER_ADMIN_SELECT} WHERE o.id=?`).bind(orderId).first<Record<string, unknown>>();
  if (!row) return { error: "ORDER_NOT_FOUND", status: 404 };
  const order = orderView(row);
  if (!order.canPrintShippingLabel || order.state === "DELIVERED" || order.state === "CANCELLED") return { error: "SHIPMENT_NOT_ELIGIBLE", status: 409 };
  if (!order.codOrder && order.paymentStatus !== "PAID") return { error: "PAYMENT_NOT_VERIFIED", status: 409 };
  const collectPkr = order.codOrder ? Number(order.codQuotedTotalPkr) : null;
  if (collectPkr !== null && !(collectPkr > 0)) return { error: "SHIPPING_LABEL_AMOUNT_UNAVAILABLE", status: 409 };
  const assigned = await assignedTrackingNumber(c.env.DB, orderId);
  const tracking = /^\s*GFS-/i.test(assigned ?? "") ? null : normalizeArticleId(assigned);
  if (!tracking) return { error: "POSTAL_TRACKING_NOT_VERIFIED", status: 409 };
  const sender = c.env.LABEL_SENDER?.trim();
  if (!sender) return { error: "LABEL_SENDER_UNAVAILABLE", status: 409 };
  const chat = await c.env.DB.prepare("SELECT COALESCE(json_extract(w.state_data,'$.language'),json_extract(w.state_data,'$.previousLanguage')) AS language FROM orders o JOIN customers c ON c.id=o.customer_id JOIN whatsapp_conversations w ON w.wa_id=" + orderChatWaIdSql("c") + " WHERE o.id=?").bind(orderId).first<{ language: string | null }>();
  const field = (key: string) => String((order as Record<string, unknown>)[key] ?? "").trim();
  const svg = renderCustomerLabelSvg({
    locale: chat?.language === "ur" ? "ur" : "en", orderNumber: field("orderNumber"), receiverName: field("customerName"), address: field("deliveryAddress"),
    landmark: field("landmark") || undefined, city: field("city"), province: field("province"), contact: field("contactNumber"), collectPkr, tracking, sender
  });
  const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(svg)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { svg, sha256, tracking };
}

// Task113: stored server-rendered PNG; viewable for allocated, unbooked orders. Booking and shipment eligibility are unchanged.
app.get("/api/orders/:id/label-png", async (c) => labelPreviewResponse(await readStoredLabel(c.env.DB, c.env.RECEIPTS, c.req.param("id")), c.req.query("download") === "1"));

app.get("/api/orders/:id/customer-label", async (c) => {
  const label = await customerLabel(c, c.req.param("id"));
  if ("error" in label) return c.json({ error: label.error }, label.status);
  return new Response(label.svg, { headers: { "Content-Type": "image/svg+xml; charset=UTF-8", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff", "x-customer-label-sha256": label.sha256 } });
});

app.post("/api/payments/:id/transaction-reference", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED", message: "Reload Admin and try again." }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE", message: "Payment records are unavailable." }, 503);
  let body: { orderId?: unknown; confirmation?: unknown; reference?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST", message: "Enter the transaction reference from the receipt or provider record." }, 400); }
  const current = await c.env.DB.prepare("SELECT p.id,p.method,p.review_state,p.expected_amount,p.customer_transaction_reference,o.id AS order_id,o.order_number,o.state,o.archived_at,o.total_payable,(SELECT COUNT(*) FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'') AS receipt_count FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND o.id=?").bind(c.req.param("id"), body.orderId).first<{ id:string;method:string|null;review_state:string;expected_amount:number;customer_transaction_reference:string|null;order_id:string;order_number:string;state:string;archived_at:string|null;total_payable:number;receipt_count:number }>();
  if (!current) return c.json({ error: "PAYMENT_NOT_FOUND", message: "This payment is no longer available for review." }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED", message: "Confirm the order in Admin before saving its reference." }, 400);
  if (current.order_number === "FS-261019-000001" || current.archived_at || current.review_state !== "REVIEW" || current.state !== "PAYMENT_REVIEW") return c.json({ error: "PAYMENT_NOT_IN_REVIEW", message: "Only an active payment under Admin review may have its reference updated." }, 409);
  if (!current.method || Number(current.receipt_count)<1 || Number(current.expected_amount)!==Number(current.total_payable) || Number(current.expected_amount)<=0) return c.json({ error: "PAYMENT_RECORD_INCOMPLETE", message: "Verify the selected method, submitted receipt and persisted order total before saving a reference." }, 409);
  const reference = normalizeCustomerTransactionReference(body.reference, current.order_number);
  if (!reference) return c.json({ error: "TRANSACTION_REFERENCE_INVALID", message: "Enter the genuine 4-80 character transaction reference from the receipt or provider record. The order number is not a transaction reference." }, 400);
  const referenceHash=await customerTransactionReferenceHash(reference);
  const priorReference=current.customer_transaction_reference;
  const normalizedReference=reference.replace(/[ \t\r\n\f\v]/g,"").toUpperCase();
  const sameOrderReplay=Boolean(priorReference&&priorReference.replace(/[ \t\r\n\f\v]/g,"").toUpperCase()===normalizedReference);
  if(priorReference&&!sameOrderReplay)return c.json({error:"TRANSACTION_REFERENCE_ALREADY_SAVED",message:"A different reference is already saved. Do not overwrite it without an audited correction."},409);
  const duplicate=sameOrderReplay?undefined:await findTransactionReferenceConflict(c.env.DB,current.id,current.method,reference,"same-method");
  if (duplicate) {
    try{await auditTransactionReferenceConflict(c.env.DB,"PAYMENT_TRANSACTION_REFERENCE_DUPLICATE_REJECTED",c.env.ADMIN_EMAIL,current.id,current.order_id,current.method,reference,"same-method",duplicate);}catch{return c.json({error:"TRANSACTION_REFERENCE_AUDIT_FAILED",message:"The duplicate reference was rejected, but its audit record could not be written. No financial state changed."},503);}
    return c.json({ error:"TRANSACTION_REFERENCE_DUPLICATE", message:`This reference is already associated with order ${duplicate.order_number} using the same payment method. Approval was rejected.`,conflictingOrderId:duplicate.order_id,conflictingOrderNumber:duplicate.order_number,conflictingMethod:duplicate.method },409);
  }
  const crossMethodDuplicate=await findTransactionReferenceConflict(c.env.DB,current.id,current.method,reference,"cross-method");
const crossMethodWarning=crossMethodDuplicate?{code:"REFERENCE_REUSED_ACROSS_METHODS",conflictingPaymentId:crossMethodDuplicate.payment_id,conflictingOrderId:crossMethodDuplicate.order_id,conflictingOrderNumber:crossMethodDuplicate.order_number,conflictingMethod:crossMethodDuplicate.method,message:`Matching normalized reference is recorded for order ${crossMethodDuplicate.order_number} under ${crossMethodDuplicate.method}. Verify the provider and receiving account before approving.`}:undefined;
  if(sameOrderReplay)return c.json({ok:true,alreadySaved:true,reference:priorReference,...(crossMethodWarning?{crossMethodWarning}:{})});
  if(crossMethodDuplicate){try{await auditTransactionReferenceConflict(c.env.DB,"PAYMENT_TRANSACTION_REFERENCE_CROSS_METHOD_WARNING",c.env.ADMIN_EMAIL,current.id,current.order_id,current.method,reference,"cross-method",crossMethodDuplicate);}catch{return c.json({error:"TRANSACTION_REFERENCE_AUDIT_FAILED",message:"The cross-method match was detected but its audit record could not be written. Reference was not saved."},503);}}
  const now = new Date().toISOString();
  try {
    const results = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE payments SET customer_transaction_reference=?,updated_at=? WHERE id=? AND order_id=? AND method=? AND review_state='REVIEW' AND (customer_transaction_reference IS NULL OR trim(customer_transaction_reference)='') AND expected_amount=? AND EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND o.state='PAYMENT_REVIEW' AND o.archived_at IS NULL AND o.total_payable=?) AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=payments.id AND r.order_id=payments.order_id AND r.r2_object_key<>'' AND r.sha256<>'')").bind(reference,now,current.id,current.order_id,current.method,current.expected_amount,current.order_id,current.total_payable),
      c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND p.order_id=? AND p.customer_transaction_reference=? AND p.review_state='REVIEW' AND o.state='PAYMENT_REVIEW')").bind(crypto.randomUUID(),"PAYMENT_TRANSACTION_REFERENCE_SAVED","ADMIN",c.env.ADMIN_EMAIL,"PAYMENT",current.id,crypto.randomUUID(),JSON.stringify({orderId:current.order_id,method:current.method,referenceHash,source:"ADMIN_RECEIPT_OR_PROVIDER_HISTORY"}),now,current.id,current.order_id,reference)
    ]);
    if(Number(results[0].meta?.changes??0)<1||Number(results[1].meta?.changes??0)<1)return c.json({error:"TRANSACTION_REFERENCE_SAVE_STALE",message:"Payment state changed. Reload the order before saving its reference."},409);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      const conflict=await findTransactionReferenceConflict(c.env.DB,current.id,current.method,reference,"same-method");
      if(conflict){try{await auditTransactionReferenceConflict(c.env.DB,"PAYMENT_TRANSACTION_REFERENCE_DUPLICATE_REJECTED",c.env.ADMIN_EMAIL,current.id,current.order_id,current.method,reference,"same-method",conflict);}catch{return c.json({error:"TRANSACTION_REFERENCE_AUDIT_FAILED",message:"The duplicate reference was rejected, but its audit record could not be written. No financial state changed."},503);}return c.json({error:"TRANSACTION_REFERENCE_DUPLICATE",message:`This reference is already associated with order ${conflict.order_number} using the same payment method. Approval was rejected.`,conflictingOrderId:conflict.order_id,conflictingOrderNumber:conflict.order_number,conflictingMethod:conflict.method},409);}
    }
    return c.json({ error:"TRANSACTION_REFERENCE_SAVE_FAILED", message:"Reference was not saved; reload the order and retry." },409);
  }
  return c.json({ ok:true, saved:true, paymentRemainsUnderReview:true, reference, ...(crossMethodWarning?{crossMethodWarning}:{}) });
});

app.post("/api/payments/:id/request-transaction-reference", async (c) => {
  if (!validCsrf(c)) return c.json({ error:"CSRF_VALIDATION_FAILED", message:"Reload Admin and try again." },403);
  if (c.env.REFERENCE_REQUESTS_ENABLED !== "true") return c.json({ error:"REFERENCE_REQUEST_API_NOT_DEPLOYED", message:"The API queue handler is not deployed yet. No customer message was sent." },503);
  if (!c.env.DB || !c.env.EVENTS) return c.json({ error:"REFERENCE_REQUEST_UNAVAILABLE", message:"The authenticated message queue is unavailable." },503);
  let body: { orderId?: unknown; confirmation?: unknown };
  try { body=await c.req.json(); } catch { return c.json({ error:"INVALID_REQUEST",message:"Reload the order and try again." },400); }
  const current=await c.env.DB.prepare("SELECT p.id,p.method,p.review_state,p.customer_transaction_reference,p.expected_amount,o.id AS order_id,o.order_number,o.state,o.archived_at,o.total_payable,c.wa_id,wc.last_inbound_at,wc.last_inbound_message_id,wc.state_data,(SELECT COUNT(*) FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'') AS receipt_count FROM payments p JOIN orders o ON o.id=p.order_id JOIN customers c ON c.id=o.customer_id JOIN whatsapp_conversations wc ON wc.wa_id=c.wa_id WHERE p.id=? AND o.id=?").bind(c.req.param("id"),body.orderId).first<{id:string;method:string|null;review_state:string;customer_transaction_reference:string|null;expected_amount:number;order_id:string;order_number:string;state:string;archived_at:string|null;total_payable:number;wa_id:string;last_inbound_at:string|null;last_inbound_message_id:string|null;state_data:string|null;receipt_count:number}>();
  if (!current) return c.json({ error:"PAYMENT_NOT_FOUND",message:"This payment is no longer available for review." },404);
  if (body.confirmation!==current.order_number) return c.json({ error:"CONFIRMATION_REQUIRED",message:"Confirm the order in Admin before requesting a reference." },400);
  if (current.order_number==="FS-261019-000001"||current.archived_at||current.review_state!=="REVIEW"||current.state!=="PAYMENT_REVIEW"||!current.method||Number(current.receipt_count)<1||Number(current.expected_amount)!==Number(current.total_payable)||Number(current.expected_amount)<=0) return c.json({ error:"PAYMENT_NOT_IN_REVIEW",message:"Reference can only be requested for an active receipt-backed payment under review." },409);
  if (current.customer_transaction_reference?.trim()) return c.json({ error:"TRANSACTION_REFERENCE_ALREADY_SAVED",message:"A transaction reference is already saved. Do not send a duplicate request." },409);
  if (!current.last_inbound_message_id||!isInsideWhatsAppServiceWindow(current.last_inbound_at)) return c.json({ error:"WHATSAPP_SERVICE_WINDOW_CLOSED_TEMPLATE_REQUIRED",message:"The customer's 24-hour WhatsApp window is not proven open. Use only an approved utility template; none was sent." },409);
  let data: Record<string,unknown>={};
  try { const parsed=JSON.parse(current.state_data??"{}");if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))data=parsed as Record<string,unknown>; } catch { /* The order is authoritative when conversation fields are malformed. */ }
  data.orderId=current.order_id;data.orderNumber=current.order_number;
  const locale=data.language==="ur"?"ur":"en";
  const idempotencyKey=`transaction_reference_request_${current.id}_${current.last_inbound_message_id}`;
  const existing=await c.env.DB.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").bind(idempotencyKey).first<{status:string}>();
  if(existing)return c.json({error:"REFERENCE_REQUEST_ALREADY_QUEUED",message:"A reference request is already queued or was sent for this inbound message."},409);
  const now=new Date().toISOString();
  const job={kind:"WHATSAPP_TRANSACTION_REFERENCE_REQUEST",idempotencyKey,entityId:current.id,schemaVersion:1};
  const results=await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),idempotencyKey,job.kind,current.id,JSON.stringify({paymentId:current.id,orderId:current.order_id,orderNumber:current.order_number,waId:current.wa_id,locale,windowMessageId:current.last_inbound_message_id}),"PENDING",now,now,now),
    c.env.DB.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_REFERENCE',state_data=?,updated_at=? WHERE wa_id=? AND last_inbound_message_id=? AND changes()=1 AND EXISTS(SELECT 1 FROM outbox_jobs WHERE idempotency_key=? AND status='PENDING')").bind(JSON.stringify(data),now,current.wa_id,current.last_inbound_message_id,idempotencyKey),
    c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM outbox_jobs WHERE idempotency_key=? AND status='PENDING')").bind(crypto.randomUUID(),"PAYMENT_TRANSACTION_REFERENCE_REQUESTED","ADMIN",c.env.ADMIN_EMAIL,"PAYMENT",current.id,crypto.randomUUID(),JSON.stringify({orderId:current.order_id,locale,serviceWindowVerified:true}),now,idempotencyKey)
  ]);
  if(results.some(x=>Number(x.meta?.changes??0)<1))return c.json({error:"REFERENCE_REQUEST_NOT_QUEUED",message:"No message was queued. Reload the order and check its current reference and service window."},409);
  try { await c.env.EVENTS.send(job); } catch {
    await c.env.DB.prepare("UPDATE outbox_jobs SET last_error='QUEUE_DISPATCH_DEFERRED',updated_at=? WHERE idempotency_key=? AND status='PENDING'").bind(new Date().toISOString(),idempotencyKey).run();
    return c.json({ok:true,queued:true,dispatch:"DEFERRED",message:"The reference request is safely queued but not yet delivered."},202);
  }
  return c.json({ok:true,queued:true,message:"The localized reference request was queued once. Check its delivery status before retrying."},202);
});

app.post("/api/payments/:id/approve", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  let body: { orderId?: unknown; confirmation?: unknown; settlementEvidenceRef?: unknown; settlementConfirmed?: unknown; crossMethodConfirmed?: unknown; crossMethodPaymentId?: unknown; crossMethodMethod?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  try {
    const current = await c.env.DB.prepare("SELECT p.review_state,p.method,p.expected_amount,p.approved_amount,p.customer_transaction_reference,o.id AS order_id,o.order_number,o.state,o.archived_at,o.total_payable,c.id AS customer_id,ma.ctwa_clid,COUNT(pr.id) AS receipt_count,(SELECT pm.qr_sha256 FROM payment_methods pm WHERE pm.method=p.method) AS qr_sha256,EXISTS(SELECT 1 FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.derivative_sha256=pm.qr_sha256 AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND trim(qa.independent_evidence_ref)<>'' WHERE pm.method=p.method AND pm.enabled=1 AND pm.qr_owner_verified=1) AS payment_method_verified,EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS cod_order FROM payments p JOIN orders o ON o.id=p.order_id JOIN customers c ON c.id=o.customer_id LEFT JOIN meta_attribution ma ON ma.order_id=o.id LEFT JOIN payment_receipts pr ON pr.payment_id=p.id AND pr.order_id=o.id AND pr.r2_object_key<>'' AND pr.sha256<>'' WHERE p.id=? AND o.id=? GROUP BY p.id,o.id,c.id,ma.id").bind(c.req.param("id"), body.orderId).first<{ review_state: string;method:string|null;expected_amount: number; approved_amount: number | null; customer_transaction_reference: string | null; order_id: string; order_number: string; state: OrderState; archived_at: string | null;total_payable:number; customer_id: string; ctwa_clid?: string; receipt_count: number;qr_sha256:string|null;payment_method_verified:number;cod_order:number }>();
    if (!current) return c.json({ error: "PAYMENT_NOT_FOUND" }, 404);
    if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
    if (Number(current.cod_order)) return c.json({ error: "COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION" }, 409);
    if (current.review_state === "APPROVED" && current.state === "PAID") {
      const notification=await queuePaymentConfirmation(c.env.DB,c.env.EVENTS,{paymentId:c.req.param("id"),orderId:current.order_id,orderNumber:current.order_number,amountPkr:Number(current.approved_amount)});
      return c.json({ ok: true, alreadyApproved: true, paymentConfirmationQueue:notification });
    }
    if (current.archived_at != null || current.review_state !== "REVIEW" || current.state !== "PAYMENT_REVIEW") return c.json({ error: "PAYMENT_NOT_IN_REVIEW" }, 409);
    if (current.order_number === "FS-261019-000001") return c.json({ error:"FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED",message:"This payment is on the protected incident hold." },409);
    if (Number(current.receipt_count) < 1) return c.json({ error: "PAYMENT_RECEIPT_REQUIRED",message:"A receipt associated with this order and payment is required before settlement review." }, 409);
    const transactionReference=normalizeCustomerTransactionReference(current.customer_transaction_reference,current.order_number);
    if (!transactionReference) return c.json({ error: "PAYMENT_TRANSACTION_REFERENCE_REQUIRED",message:"Save the genuine customer transaction reference first. Do not use the order number as a reference." }, 409);
    if (!current.method || !Number(current.payment_method_verified)) return c.json({ error:"PAYMENT_METHOD_NOT_VERIFIED",message:"The receiving method and destination are not independently verified. Keep this payment under review." },409);
    if (!Number.isSafeInteger(Number(current.expected_amount)) || Number(current.expected_amount) <= 0 || Number(current.expected_amount)!==Number(current.total_payable)) return c.json({ error: "PAYMENT_AMOUNT_MISMATCH",message:"Persisted order total does not match the selected payment amount." }, 409);
    const sameMethodConflict=await findTransactionReferenceConflict(c.env.DB,c.req.param("id"),current.method,transactionReference,"same-method");
    if(sameMethodConflict){
      try{await auditTransactionReferenceConflict(c.env.DB,"PAYMENT_APPROVAL_DUPLICATE_REFERENCE_REJECTED",c.env.ADMIN_EMAIL,c.req.param("id"),current.order_id,current.method,transactionReference,"same-method",sameMethodConflict);}catch{return c.json({error:"TRANSACTION_REFERENCE_AUDIT_FAILED",message:"The duplicate reference could not be audited. Payment remains under review."},503);}
      return c.json({error:"TRANSACTION_REFERENCE_DUPLICATE",message:`This reference is already associated with order ${sameMethodConflict.order_number} using the same payment method. Approval was rejected.`,conflictingPaymentId:sameMethodConflict.payment_id,conflictingOrderId:sameMethodConflict.order_id,conflictingOrderNumber:sameMethodConflict.order_number,conflictingMethod:sameMethodConflict.method},409);
    }
    const crossMethodConflict=await findTransactionReferenceConflict(c.env.DB,c.req.param("id"),current.method,transactionReference,"cross-method");
    const refHash=await customerTransactionReferenceHash(transactionReference);
    if(crossMethodConflict&&(body.crossMethodConfirmed!==true||body.crossMethodPaymentId!==crossMethodConflict.payment_id||body.crossMethodMethod!==crossMethodConflict.method)){
      try{await auditTransactionReferenceConflict(c.env.DB,"PAYMENT_APPROVAL_CROSS_METHOD_REJECTED",c.env.ADMIN_EMAIL,c.req.param("id"),current.order_id,current.method,transactionReference,"cross-method",crossMethodConflict);}catch{return c.json({error:"TRANSACTION_REFERENCE_AUDIT_FAILED",message:"Cross-method warning could not be audited. Payment remains under review."},503);}
      return c.json({error:"CROSS_METHOD_REFERENCE_REVIEW_REQUIRED",message:`Matching normalized reference appears on order ${crossMethodConflict.order_number} under ${crossMethodConflict.method}. Verify the provider and authorized receiving account before confirming.`,conflictingPaymentId:crossMethodConflict.payment_id,conflictingOrderId:crossMethodConflict.order_id,conflictingOrderNumber:crossMethodConflict.order_number,conflictingMethod:crossMethodConflict.method},409);
    }
    const settlementEvidenceRef=settlementEvidenceReference(body.settlementEvidenceRef);
    if(body.settlementConfirmed!==true||!settlementEvidenceRef)return c.json({error:"SETTLEMENT_EVIDENCE_REQUIRED",message:"Review the authorized receiving-account history, confirm the exact credit and enter its non-sensitive evidence reference before approval."},409);
    const amount = approvedPurchaseValue(Number(current.expected_amount), Number(current.total_payable));
    const event = RELEASE_CAPI_TRANSMISSION_ENABLED && c.env.META_CAPI_ENABLED === "true" ? createPurchaseEvent(current.order_number, amount, current.ctwa_clid ? { ctwaClid: current.ctwa_clid } : undefined) : undefined;
    const now = new Date().toISOString();
    const statements=[
      c.env.DB.prepare("UPDATE payments SET review_state='APPROVED',approved_amount=?,approved_by=?,approved_at=?,updated_at=? WHERE id=? AND order_id=? AND method=? AND review_state='REVIEW' AND approved_amount IS NULL AND approved_by IS NULL AND approved_at IS NULL AND customer_transaction_reference=? AND expected_amount=? AND NOT EXISTS(SELECT 1 FROM payments s WHERE s.id<>payments.id AND s.method=payments.method AND upper(replace(replace(replace(replace(replace(replace(trim(s.customer_transaction_reference),' ',''),char(9),''),char(10),''),char(11),''),char(12),''),char(13),''))=upper(?)) AND NOT EXISTS(SELECT 1 FROM payments d WHERE d.id<>payments.id AND d.method<>payments.method AND upper(replace(replace(replace(replace(replace(replace(trim(d.customer_transaction_reference),' ',''),char(9),''),char(10),''),char(11),''),char(12),''),char(13),''))=upper(?) AND NOT (?=1 AND d.id=? AND d.method=?)) AND EXISTS(SELECT 1 FROM orders o WHERE o.id=payments.order_id AND o.id=? AND o.order_number=? AND o.state='PAYMENT_REVIEW' AND o.archived_at IS NULL AND o.total_payable=payments.expected_amount AND o.total_payable=?) AND EXISTS(SELECT 1 FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.derivative_sha256=pm.qr_sha256 WHERE pm.method=payments.method AND pm.method=? AND pm.enabled=1 AND pm.qr_owner_verified=1 AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND trim(qa.independent_evidence_ref)<>'') AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=payments.id AND r.order_id=payments.order_id AND r.r2_object_key<>'' AND r.sha256<>'')").bind(amount,c.env.ADMIN_EMAIL,now,now,c.req.param("id"),current.order_id,current.method,transactionReference,current.expected_amount,transactionReference.replace(/[ \t\r\n\f\v]/g,"").toUpperCase(),transactionReference.replace(/[ \t\r\n\f\v]/g,"").toUpperCase(),body.crossMethodConfirmed===true?1:0,body.crossMethodPaymentId??"",body.crossMethodMethod??"",current.order_id,current.order_number,current.total_payable,current.method),
      c.env.DB.prepare("UPDATE orders SET state='PAID',payment_status='PAID',updated_at=? WHERE id=? AND changes()=1 AND order_number=? AND state='PAYMENT_REVIEW' AND archived_at IS NULL AND total_payable=? AND EXISTS(SELECT 1 FROM payments p WHERE p.id=? AND p.order_id=orders.id AND p.review_state='APPROVED' AND p.approved_amount=orders.total_payable AND p.customer_transaction_reference=? AND p.method=? ) AND EXISTS(SELECT 1 FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.derivative_sha256=pm.qr_sha256 WHERE pm.method=? AND pm.enabled=1 AND pm.qr_owner_verified=1 AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND trim(qa.independent_evidence_ref)<>'') AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=? AND r.order_id=orders.id AND r.r2_object_key<>'' AND r.sha256<>'')").bind(now,current.order_id,current.order_number,current.total_payable,c.req.param("id"),transactionReference,current.method,current.method,c.req.param("id")),
      c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.state='PAID' AND p.id=? AND p.review_state='APPROVED' AND p.approved_by=? AND p.approved_at=? AND p.customer_transaction_reference=? AND p.approved_amount=o.total_payable)").bind(crypto.randomUUID(),"PAYMENT_APPROVED","ADMIN",c.env.ADMIN_EMAIL,"PAYMENT",c.req.param("id"),crypto.randomUUID(),JSON.stringify({orderId:current.order_id,orderNumber:current.order_number,method:current.method,amountPkr:amount,transactionReferenceHash:refHash,settlementEvidenceRef,qrSha256:current.qr_sha256,crossMethodConfirmed:body.crossMethodConfirmed===true,crossMethodConflictPaymentId:crossMethodConflict?.payment_id,crossMethodConflictOrderId:crossMethodConflict?.order_id,crossMethodConflict:crossMethodConflict?.method}),now,current.order_id,c.req.param("id"),c.env.ADMIN_EMAIL,now,transactionReference),
      c.env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error='PAYMENT_APPROVED',updated_at=? WHERE entity_id=? AND kind IN ('WHATSAPP_PAYMENT_INSTRUCTIONS','WHATSAPP_PAYMENT_REMINDER','WHATSAPP_PAYMENT_CHOICE_RECOVERY','WHATSAPP_ORDER_INTENT_STAGE') AND status IN ('PENDING','RETRY','QUEUED') AND EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.state='PAID' AND p.id=? AND p.review_state='APPROVED')").bind(now,current.order_id,current.order_id,c.req.param("id"))
    ];
    if(event){
      statements.push(c.env.DB.prepare("INSERT OR IGNORE INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.state='PAID' AND p.id=? AND p.review_state='APPROVED'").bind(crypto.randomUUID(),event.eventId,event.eventName,current.order_id,current.customer_id,"PENDING",now,now,current.order_id,c.req.param("id")));
      statements.push(c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,? FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.state='PAID' AND p.id=? AND p.review_state='APPROVED'").bind(crypto.randomUUID(),event.eventId,"CAPI_PURCHASE",current.order_id,JSON.stringify(event),"PENDING",now,now,now,current.order_id,c.req.param("id")));
    }
    const result=await c.env.DB.batch(statements);
    if(Number(result[0]?.meta?.changes??0)<1){
      const racedSameMethod=await findTransactionReferenceConflict(c.env.DB,c.req.param("id"),current.method,transactionReference,"same-method");
      if(racedSameMethod){
        try{await auditTransactionReferenceConflict(c.env.DB,"PAYMENT_APPROVAL_DUPLICATE_REFERENCE_REJECTED",c.env.ADMIN_EMAIL,c.req.param("id"),current.order_id,current.method,transactionReference,"same-method",racedSameMethod);}catch{return c.json({error:"TRANSACTION_REFERENCE_AUDIT_FAILED",message:"The duplicate reference could not be audited. Payment remains under review."},503);}
        return c.json({error:"TRANSACTION_REFERENCE_DUPLICATE",message:`This reference is already associated with order ${racedSameMethod.order_number} using the same payment method. Approval was rejected.`,conflictingPaymentId:racedSameMethod.payment_id,conflictingOrderId:racedSameMethod.order_id,conflictingOrderNumber:racedSameMethod.order_number,conflictingMethod:racedSameMethod.method},409);
      }
      const racedConflict=await findTransactionReferenceConflict(c.env.DB,c.req.param("id"),current.method,transactionReference,"cross-method");
      if(racedConflict&&(body.crossMethodConfirmed!==true||body.crossMethodPaymentId!==racedConflict.payment_id||body.crossMethodMethod!==racedConflict.method)){
        try{await auditTransactionReferenceConflict(c.env.DB,"PAYMENT_APPROVAL_CROSS_METHOD_REJECTED",c.env.ADMIN_EMAIL,c.req.param("id"),current.order_id,current.method,transactionReference,"cross-method",racedConflict);}catch{return c.json({error:"TRANSACTION_REFERENCE_AUDIT_FAILED",message:"Cross-method warning could not be audited. Payment remains under review."},503);}
        return c.json({error:"CROSS_METHOD_REFERENCE_REVIEW_REQUIRED",message:`A matching reference appeared on order ${racedConflict.order_number} under ${racedConflict.method}. Verify the provider and authorized receiving account before confirming.`,conflictingPaymentId:racedConflict.payment_id,conflictingOrderId:racedConflict.order_id,conflictingOrderNumber:racedConflict.order_number,conflictingMethod:racedConflict.method},409);
      }
    }
    if(result.slice(0,3).some(item=>Number(item.meta?.changes??0)<1))return c.json({error:"PAYMENT_APPROVAL_STALE",message:"Payment state changed during verification; it remains under review. Reload and verify again."},409);
    let queued = false;
    try {
      if (event && c.env.EVENTS) {
        await c.env.EVENTS.send({ kind: "CAPI_PURCHASE", idempotencyKey: event.eventId, entityId: current.order_id, schemaVersion: 1 });
        queued = true;
      }
    } catch {
      // The durable outbox remains authoritative when Queue delivery is temporarily unavailable.
    }
    const paymentConfirmationQueue=await queuePaymentConfirmation(c.env.DB,c.env.EVENTS,{paymentId:c.req.param("id"),orderId:current.order_id,orderNumber:current.order_number,amountPkr:amount});
    return c.json({ ok: true, paymentStatus: "PAID", capiQueue: event ? queued ? "QUEUED" : "DEFERRED" : "DISABLED", paymentConfirmationQueue });
  } catch { return c.json({ error:"APPROVAL_FAILED",message:"Payment remains under review. Recheck the saved reference, settlement evidence and receiving-account credit." },400); }
});

const VERIFIED_RECEIVING_METHOD_SQL = (method: string) => `EXISTS(SELECT 1 FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.derivative_sha256=pm.qr_sha256 WHERE pm.method=${method} AND pm.enabled=1 AND pm.qr_owner_verified=1 AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND trim(qa.independent_evidence_ref)<>'')`;
const NORMALIZED_REFERENCE_SQL = (column: string) => `upper(replace(replace(replace(replace(replace(replace(trim(${column}),' ',''),char(9),''),char(10),''),char(11),''),char(12),''),char(13),''))`;

// Adds missing evidence to a payment already approved. It creates no payment, approval, order change or message.
app.post("/api/payments/:id/attach-evidence", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { orderId?: unknown; confirmation?: unknown; reference?: unknown; amountPkr?: unknown; settlementEvidenceRef?: unknown; settlementConfirmed?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const paymentId = c.req.param("id");
  const current = await c.env.DB.prepare(`SELECT p.method,p.review_state,p.approved_amount,p.expected_amount,p.approved_at,p.customer_transaction_reference,o.id AS order_id,o.order_number,o.state,o.payment_status,o.total_payable,o.archived_at,
    EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'') AS has_receipt,
    EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS cod_order,
    ${VERIFIED_RECEIVING_METHOD_SQL("p.method")} AS method_verified,
    ${historicallyConfirmedSql("o.id", "'PAYMENT_HISTORICAL_OWNER_CONFIRMED'")} AS owner_attested,
    ${paymentApprovalEvidenceSql("o", "p")} AS has_evidence
    FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND o.id=?`).bind(paymentId, body.orderId).first<{ method: string | null; review_state: string; approved_amount: number | null; expected_amount: number; approved_at: string | null; customer_transaction_reference: string | null; order_id: string; order_number: string; state: string; payment_status: string; total_payable: number; archived_at: string | null; has_receipt: number; cod_order: number; method_verified: number; has_evidence: number; owner_attested: number }>();
  if (!current) return c.json({ error: "PAYMENT_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (Number(current.has_evidence)) return c.json({ ok: true, alreadyAttached: true });
  if (current.order_number === "FS-261019-000001" || current.archived_at || current.state === "CANCELLED" || Number(current.cod_order) || (!Number(current.owner_attested) && (current.review_state !== "APPROVED" || current.payment_status !== "PAID" || !current.approved_at))) return c.json({ error: "PAYMENT_NOT_APPROVED", message: "Evidence can be attached only to an active approved advance payment." }, 409);
  if (!Number(current.has_receipt)) return c.json({ error: "PAYMENT_RECEIPT_REQUIRED", message: "No receipt is bound to this payment." }, 409);
  if (!current.method || !Number(current.method_verified)) return c.json({ error: "PAYMENT_METHOD_NOT_VERIFIED", message: "The receiving account for this method is not independently verified." }, 409);
  const amount = Number(current.total_payable);
  if (Number(body.amountPkr) !== amount || (!Number(current.owner_attested) && Number(current.approved_amount) !== amount) || Number(current.expected_amount) !== amount) return c.json({ error: "PAYMENT_AMOUNT_MISMATCH", message: "The received amount must equal the order total." }, 409);
  const reference = normalizeCustomerTransactionReference(body.reference, current.order_number);
  if (!reference) return c.json({ error: "TRANSACTION_REFERENCE_INVALID", message: "Enter the transaction ID from the receipt." }, 400);
  const normalized = reference.replace(/[ \t\r\n\f\v]/g, "").toUpperCase();
  if (current.customer_transaction_reference && current.customer_transaction_reference.replace(/[ \t\r\n\f\v]/g, "").toUpperCase() !== normalized) return c.json({ error: "TRANSACTION_REFERENCE_ALREADY_SAVED", message: "A different transaction ID is already saved." }, 409);
  const settlementEvidenceRef = settlementEvidenceReference(body.settlementEvidenceRef);
  if (body.settlementConfirmed !== true || !settlementEvidenceRef) return c.json({ error: "SETTLEMENT_EVIDENCE_REQUIRED", message: "Confirm the credit in the receiving account and name the statement checked." }, 409);
  for (const scope of ["same-method", "cross-method"] as const) {
    const conflict = await findTransactionReferenceConflict(c.env.DB, paymentId, current.method, reference, scope);
    if (!conflict) continue;
    await auditTransactionReferenceConflict(c.env.DB, "PAYMENT_EVIDENCE_DUPLICATE_REFERENCE_REJECTED", c.env.ADMIN_EMAIL, paymentId, current.order_id, current.method, reference, scope, conflict);
    return c.json({ error: "TRANSACTION_REFERENCE_DUPLICATE", message: `This transaction ID is already on order ${conflict.order_number}.` }, 409);
  }
  const now = new Date().toISOString();
  const results = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE payments SET customer_transaction_reference=COALESCE(NULLIF(trim(customer_transaction_reference),''),?),updated_at=? WHERE id=? AND expected_amount=? AND (review_state='APPROVED' OR ${historicallyConfirmedSql("payments.order_id", "'PAYMENT_HISTORICAL_OWNER_CONFIRMED'")}) AND NOT EXISTS(SELECT 1 FROM payments other WHERE other.id<>payments.id AND ${NORMALIZED_REFERENCE_SQL("other.customer_transaction_reference")}=?)`).bind(reference, now, paymentId, amount, normalized),
    c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(), "PAYMENT_EVIDENCE_ATTACHED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT", paymentId, crypto.randomUUID(), JSON.stringify({ orderId: current.order_id, method: current.method, amountPkr: amount, transactionReferenceHash: await customerTransactionReferenceHash(reference), settlementEvidenceRef }), now)
  ]);
  if (results.some((result) => Number(result.meta?.changes ?? 0) < 1)) return c.json({ error: "PAYMENT_EVIDENCE_STALE", message: "The payment changed. Reload and verify again." }, 409);
  return c.json({ ok: true, attached: true });
});

// GFS-SIMPLE-PAYMENT-001. One TID and one click. Clicking is the authenticated administrator's attestation that the credit, amount and method were
// checked; the server still applies every guard (receipt, verified destination, exact payable, duplicate TID in any method, idempotency).
// It claims no automatic bank verification: the audit records ADMIN_CLICK_ATTESTATION and bankVerifiedByProvider=false.
function adminAttestationReference(now: Date): string {
  return `AdminAttested:${now.toISOString().slice(0, 19).replace(/[T:]/g, "-")}Z`;
}

app.post("/api/payments/:id/confirm", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED", message: "Reload Admin and try again." }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE", message: "Payment records are unavailable." }, 503);
  let body: { orderId?: unknown; reference?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST", message: "Enter the Transaction ID." }, 400); }
  const paymentId = c.req.param("id");
  const current = await c.env.DB.prepare(`SELECT p.method,p.review_state,p.customer_transaction_reference,p.expected_amount,o.id AS order_id,o.order_number,o.state,o.total_payable,o.archived_at,
    EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS cod_order,
    (SELECT COUNT(*) FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id) AS receipt_count,
    (SELECT pm.qr_sha256 FROM payment_methods pm WHERE pm.method=p.method) AS qr_sha256
    FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND o.id=?`).bind(paymentId, String(body.orderId ?? "")).first<{ method: string | null; review_state: string; customer_transaction_reference: string | null; expected_amount: number; order_id: string; order_number: string; state: string; total_payable: number; archived_at: string | null; cod_order: number; receipt_count: number; qr_sha256: string | null }>();
  if (!current) return c.json({ error: "PAYMENT_NOT_FOUND", message: "This payment is no longer available." }, 404);
  if (Number(current.cod_order)) return c.json({ error: "COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION", message: "Cash on Delivery is settled from collection records, never from an advance confirmation." }, 409);
  const reference = normalizeCustomerTransactionReference(body.reference, current.order_number);
  if (!reference) return c.json({ error: "TRANSACTION_REFERENCE_INVALID", message: "Enter the genuine Transaction ID (4 to 80 characters) from the receipt or your account history. The order number is not a Transaction ID." }, 400);
  if (!current.method) return c.json({ error: "PAYMENT_METHOD_NOT_VERIFIED", message: "No payment method is selected for this order." }, 409);
  if (Number(current.total_payable) <= 0 || Number(current.expected_amount) !== Number(current.total_payable)) return c.json({ error: "PAYMENT_AMOUNT_MISMATCH", message: "The saved payment amount does not match the order total." }, 409);
  const normalized = reference.replace(/[ \t\r\n\f\v]/g, "").toUpperCase();
  const saved = current.customer_transaction_reference;
  if (saved && saved.replace(/[ \t\r\n\f\v]/g, "").toUpperCase() !== normalized) return c.json({ error: "TRANSACTION_REFERENCE_ALREADY_SAVED", message: "A different Transaction ID is already saved for this order." }, 409);
  // A duplicate in any method is refused here, before anything is saved.
  if (!saved) for (const scope of ["same-method", "cross-method"] as const) {
    const conflict = await findTransactionReferenceConflict(c.env.DB, paymentId, current.method, reference, scope);
    if (!conflict) continue;
    try { await auditTransactionReferenceConflict(c.env.DB, "PAYMENT_CONFIRM_DUPLICATE_REFERENCE_REJECTED", c.env.ADMIN_EMAIL, paymentId, current.order_id, current.method, reference, scope, conflict); } catch { return c.json({ error: "TRANSACTION_REFERENCE_AUDIT_FAILED", message: "The duplicate could not be recorded; nothing was changed." }, 409); }
    return c.json({ error: "TRANSACTION_REFERENCE_DUPLICATE", message: `This Transaction ID is already on order ${conflict.order_number}. Payment was not confirmed.` }, 409);
  }
  const now = new Date();
  const evidence = adminAttestationReference(now);
  const call = async (path: string, payload: Record<string, unknown>) => {
    const headers = new Headers(c.req.raw.headers);
    headers.delete("content-length");
    const response = await app.request(new URL(path, c.req.url).toString(), { method: "POST", headers, body: JSON.stringify(payload) }, c.env);
    return { status: response.status, ...(await response.json() as { ok?: boolean; error?: string; message?: string; [key: string]: unknown }) };
  };
  const base = { orderId: current.order_id, confirmation: current.order_number };
  const path = `/api/payments/${encodeURIComponent(paymentId)}`;
  let outcome: { status: number; ok?: boolean; error?: string; message?: string; [key: string]: unknown };
  if (current.review_state === "APPROVED") outcome = await call(`${path}/attach-evidence`, { ...base, reference, amountPkr: Number(current.total_payable), settlementEvidenceRef: evidence, settlementConfirmed: true });
  else {
    outcome = saved ? { status: 200, ok: true } : await call(`${path}/transaction-reference`, { ...base, reference });
    if (outcome.ok) outcome = await call(`${path}/approve`, { ...base, settlementEvidenceRef: evidence, settlementConfirmed: true });
  }
  if (!outcome.ok) return c.json({ error: outcome.error ?? "PAYMENT_CONFIRM_FAILED", message: outcome.message ?? "Payment was not confirmed; it remains under review." }, (outcome.status >= 400 && outcome.status < 600 ? outcome.status : 409) as 409);
  // Supplemental audit row, written after the guarded approval: who clicked, what they attested, and what was not verified by a provider.
  try {
    await c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), "PAYMENT_ADMIN_ATTESTATION", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT", paymentId, crypto.randomUUID(), JSON.stringify({ orderId: current.order_id, orderNumber: current.order_number, method: current.method, amountPkr: Number(current.total_payable), receiptCount: Number(current.receipt_count), qrSha256: current.qr_sha256, transactionReferenceHash: await customerTransactionReferenceHash(reference), attestation: "ADMIN_CLICK_ATTESTATION", bankVerifiedByProvider: false, settlementEvidenceRef: evidence }), now.toISOString()).run();
  } catch { /* the guarded approval already recorded PAYMENT_APPROVED with the same evidence reference */ }
  return c.json({ ok: true, paymentStatus: "PAID", ...(outcome.alreadyApproved ? { alreadyApproved: true } : {}), ...(outcome.paymentConfirmationQueue ? { paymentConfirmationQueue: outcome.paymentConfirmationQueue } : {}) });
});

app.get("/payments/verify", (c) => c.html(PAYMENT_VERIFY_PAGE));

app.get("/api/payments/verify-queue", async (c) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  const rows = await c.env.DB.prepare(`SELECT p.id AS paymentId,o.id AS orderId,o.order_number AS orderNumber,p.method,o.total_payable AS amountPkr,p.customer_transaction_reference AS reference,
    (SELECT r.id FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' ORDER BY r.created_at DESC LIMIT 1) AS receiptId,
    CASE WHEN p.review_state='REVIEW' THEN 'REVIEW' ELSE 'EVIDENCE_MISSING' END AS kind,${VERIFIED_RECEIVING_METHOD_SQL("p.method")} AS methodVerified
    FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE o.archived_at IS NULL AND o.order_number<>'FS-261019-000001' AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AND ${notHistoricallyConfirmedSql("o")}
      AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'')
      AND ((p.review_state='REVIEW' AND o.state='PAYMENT_REVIEW') OR (p.review_state='APPROVED' AND o.payment_status='PAID' AND o.state<>'CANCELLED' AND NOT ${paymentApprovalEvidenceSql("o", "p")}))
    ORDER BY o.created_at,o.id LIMIT 200`).all<Record<string, unknown>>();
  // A receipt sent after the request expired is not stored or attached; the operator checks these by hand.
  const late = await c.env.DB.prepare(`SELECT o.order_number AS orderNumber,o.total_payable AS amountPkr,MAX(m.created_at) AS sentAt FROM outbound_messages m JOIN orders o ON o.id=m.order_id
    WHERE m.kind='PAYMENT_RECEIPT_AFTER_EXPIRY' AND o.archived_at IS NULL AND COALESCE(o.test_order,0)=0 AND o.payment_status<>'PAID' GROUP BY o.id ORDER BY sentAt DESC LIMIT 50`).all<Record<string, unknown>>();
  return c.json({ payments: (rows.results ?? []).map((row) => ({ ...row, amountPkr: Number(row.amountPkr), methodVerified: Boolean(Number(row.methodVerified)) })), lateReceipts: late.results ?? [] });
});

// Each row goes through the same routes, and so the same guards, as a single manual approval.
app.post("/api/payments/verify-received", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  if (!c.env.DB) return c.json({ error: "ORDER_ADMIN_UNAVAILABLE" }, 503);
  let body: { statementRef?: unknown; confirmation?: unknown; items?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const items = Array.isArray(body.items) ? body.items as Array<{ paymentId?: unknown; orderId?: unknown; reference?: unknown; amountPkr?: unknown }> : [];
  if (items.length < 1 || items.length > 50 || body.confirmation !== `RECEIVED ${items.length}`) return c.json({ error: "CONFIRMATION_REQUIRED", message: "Select 1 to 50 payments and confirm the count." }, 400);
  // GFS-SIMPLE-PAYMENT-001: a named statement is optional; without one the confirmation is recorded as an administrator attestation.
  const settlementEvidenceRef = body.statementRef === undefined || body.statementRef === "" ? adminAttestationReference(new Date()) : settlementEvidenceReference(body.statementRef);
  if (!settlementEvidenceRef) return c.json({ error: "SETTLEMENT_EVIDENCE_REQUIRED", message: "The statement name must be 6 to 128 letters, digits or . _ : - characters, or leave it empty." }, 400);
  const headers = new Headers(c.req.raw.headers);
  headers.delete("content-length");
  const call = async (path: string, payload: Record<string, unknown>) => {
    const response = await app.request(new URL(path, c.req.url).toString(), { method: "POST", headers, body: JSON.stringify(payload) }, c.env);
    return { ok: response.ok, ...(await response.json() as { error?: string; message?: string }) };
  };
  const results: Array<{ paymentId: string; ok: boolean; error?: string; message?: string }> = [];
  for (const item of items) {
    const paymentId = String(item.paymentId ?? "");
    const current = await c.env.DB.prepare("SELECT o.id AS order_id,o.order_number,o.total_payable,p.review_state,p.customer_transaction_reference FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND o.id=?").bind(paymentId, String(item.orderId ?? "")).first<{ order_id: string; order_number: string; total_payable: number; review_state: string; customer_transaction_reference: string | null }>();
    if (!current) { results.push({ paymentId, ok: false, error: "PAYMENT_NOT_FOUND" }); continue; }
    if (Number(item.amountPkr) !== Number(current.total_payable)) { results.push({ paymentId, ok: false, error: "PAYMENT_AMOUNT_MISMATCH" }); continue; }
    const base = { orderId: current.order_id, confirmation: current.order_number };
    const path = `/api/payments/${encodeURIComponent(paymentId)}`;
    let outcome: { ok: boolean; error?: string; message?: string };
    if (current.review_state === "APPROVED") outcome = await call(`${path}/attach-evidence`, { ...base, reference: item.reference, amountPkr: item.amountPkr, settlementEvidenceRef, settlementConfirmed: true });
    else {
      outcome = current.customer_transaction_reference ? { ok: true } : await call(`${path}/transaction-reference`, { ...base, reference: item.reference });
      if (outcome.ok) outcome = await call(`${path}/approve`, { ...base, settlementEvidenceRef, settlementConfirmed: true });
    }
    results.push({ paymentId, ok: outcome.ok, ...(outcome.ok ? {} : { error: outcome.error, message: outcome.message }) });
  }
  return c.json({ results });
});

app.post("/api/payments/:id/reject", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  let body: { orderId?: unknown; reason?: unknown; confirmation?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const reason = requiredReason(body.reason);
  if (!reason) return c.json({ error: "REJECTION_REASON_REQUIRED" }, 400);
  if (!c.env.DB) return c.json({ ok: true, simulated: true });
  const current = await c.env.DB.prepare("SELECT p.review_state,o.id AS order_id,o.order_number,o.state,o.archived_at,EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS cod_order FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND o.id=?").bind(c.req.param("id"), body.orderId).first<{ review_state: string; order_id: string; order_number: string; state: OrderState; archived_at: string | null; cod_order: number }>();
  if (!current) return c.json({ error: "PAYMENT_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (Number(current.cod_order)) return c.json({ error: "COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION" }, 409);
  if (current.archived_at != null || current.review_state !== "REVIEW" || current.state !== "PAYMENT_REVIEW") return c.json({ error: "PAYMENT_NOT_IN_REVIEW" }, 409);
  const now = new Date().toISOString();
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE payments SET review_state='REJECTED', rejection_reason=?, approved_by=?, updated_at=? WHERE id=? AND review_state='REVIEW'").bind(reason, c.env.ADMIN_EMAIL, now, c.req.param("id")),
    c.env.DB.prepare("UPDATE orders SET state='PAYMENT_REJECTED', payment_status='REJECTED', updated_at=? WHERE id=? AND state='PAYMENT_REVIEW' AND archived_at IS NULL AND EXISTS (SELECT 1 FROM payments WHERE id=? AND review_state='REJECTED')").bind(now, current.order_id, c.req.param("id")),
    c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? FROM orders WHERE id=? AND state='PAYMENT_REJECTED'").bind(crypto.randomUUID(), "PAYMENT_REJECTED", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT", c.req.param("id"), crypto.randomUUID(), JSON.stringify({ reason }), now, current.order_id)
  ]);
  return result[1].meta.changes >= 1 ? c.json({ ok: true }) : c.json({ error: "PAYMENT_NOT_IN_REVIEW" }, 409);
});

app.post("/api/payments/:id/request-clearer-receipt", async (c) => {
  if (!validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
  let body: { orderId?: unknown; confirmation?: unknown; reasonCode?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (!c.env.DB || !c.env.EVENTS) return c.json({ error: "CLEARER_RECEIPT_OUTBOX_UNAVAILABLE" }, 503);
  const reasonCode = body.reasonCode;
  if (reasonCode !== "TEST_IMAGE_NOT_PAYMENT_PROOF" && reasonCode !== "INSUFFICIENT_OR_UNCLEAR_RECEIPT") return c.json({ error: "CLEARER_RECEIPT_REASON_REQUIRED" }, 400);
  const current = await c.env.DB.prepare("SELECT p.review_state,o.id AS order_id,o.order_number,o.state,o.archived_at,c.id AS customer_id,c.wa_id,c.normalized_whatsapp_number,c.whatsapp_number,COUNT(pr.id) AS receipt_count,(SELECT r.id FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'' ORDER BY r.submitted_at DESC,r.id DESC LIMIT 1) AS receipt_id FROM payments p JOIN orders o ON o.id=p.order_id JOIN customers c ON c.id=o.customer_id LEFT JOIN payment_receipts pr ON pr.payment_id=p.id AND pr.order_id=o.id WHERE p.id=? AND o.id=? GROUP BY p.id,o.id,c.id").bind(c.req.param("id"), body.orderId).first<{ review_state: string; order_id: string; order_number: string; state: OrderState; archived_at: string | null; customer_id: string; wa_id: string | null; normalized_whatsapp_number: string | null; whatsapp_number: string | null; receipt_count: number; receipt_id: string | null }>();
  if (!current) return c.json({ error: "PAYMENT_NOT_FOUND" }, 404);
  if (body.confirmation !== current.order_number) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
  if (current.archived_at != null || current.review_state !== "REVIEW" || current.state !== "PAYMENT_REVIEW" || Number(current.receipt_count) < 1) return c.json({ error: "PAYMENT_NOT_IN_REVIEW" }, 409);
  if (!current.receipt_id) return c.json({ error: "PRIVATE_RECEIPT_NOT_FOUND" }, 409);
  const recipientValue = current.wa_id?.trim() || current.normalized_whatsapp_number || current.whatsapp_number || "";
  const recipient = normalizeWhatsAppWaId(recipientValue);
  if (!recipient) return c.json({ error: "CUSTOMER_WHATSAPP_IDENTITY_UNAVAILABLE" }, 409);
  const conversation = await c.env.DB.prepare("SELECT last_inbound_at,last_inbound_message_id FROM whatsapp_conversations WHERE wa_id IN (?,?) ORDER BY CASE WHEN wa_id=? THEN 0 ELSE 1 END LIMIT 1").bind(recipient, `+${recipient}`, recipient).first<{ last_inbound_at: string | null; last_inbound_message_id: string | null }>();
  if (!conversation?.last_inbound_message_id || !isInsideWhatsAppServiceWindow(conversation.last_inbound_at)) return c.json({ error: "WHATSAPP_SERVICE_WINDOW_CLOSED_TEMPLATE_REQUIRED" }, 409);
  const now = new Date().toISOString();
  const idempotencyKey = `clearer_receipt_${c.req.param("id")}_${current.receipt_id}`;
  const existing = await c.env.DB.prepare("SELECT status,payload_json FROM outbox_jobs WHERE idempotency_key=?").bind(idempotencyKey).first<{ status: string; payload_json: string }>();
  if (existing?.status === "SENT") return c.json({ ok: true, alreadySent: true });
  if (existing && ["QUEUED", "PERMANENT_FAILURE", "DEAD_LETTER"].includes(existing.status)) return c.json({ error: "CLEARER_RECEIPT_ALREADY_QUEUED_OR_TERMINAL", status: existing.status }, 409);
  const payload = existing?.payload_json ?? JSON.stringify({ paymentId: c.req.param("id"), orderId: current.order_id, receiptId: current.receipt_id, reasonCode });
  if (!existing) {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES (?,?,?,?,?,'PENDING',0,?,?,?)").bind(crypto.randomUUID(), idempotencyKey, "WHATSAPP_CLEARER_RECEIPT", current.order_id, payload, now, now, now),
      c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(), "REQUEST_CLEARER_RECEIPT", "ADMIN", c.env.ADMIN_EMAIL, "PAYMENT", c.req.param("id"), crypto.randomUUID(), JSON.stringify({ orderId: current.order_id, receiptId: current.receipt_id, reasonCode }), now)
    ]);
  }
  try {
    await c.env.EVENTS.send({ kind: "WHATSAPP_CLEARER_RECEIPT", idempotencyKey, entityId: current.order_id, schemaVersion: 1 });
    await c.env.DB.prepare("UPDATE outbox_jobs SET status='QUEUED',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY')").bind(now, idempotencyKey).run();
  } catch {
    await c.env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_FAILED',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY')").bind(new Date().toISOString(), idempotencyKey).run();
    return c.json({ error: "CLEARER_RECEIPT_QUEUE_DISPATCH_FAILED" }, 503);
  }
  return c.json({ ok: true, queued: true, reasonCode }, 202);
});

app.get("/api/orders/:id/receipts/:receiptId/preview", async (c) => {
  if (!c.env.DB || !c.env.RECEIPTS) return c.json({ error: "RECEIPT_PREVIEW_UNAVAILABLE" }, 503);
  try {
    const receipt = await c.env.DB.prepare("SELECT r2_object_key,mime_type FROM payment_receipts WHERE id=? AND order_id=?").bind(c.req.param("receiptId"), c.req.param("id")).first<{ r2_object_key: string; mime_type: string }>();
    if (!receipt) return c.json({ error: "RECEIPT_NOT_FOUND" }, 404);
    const object = await c.env.RECEIPTS.get(receipt.r2_object_key);
    if (!object) return c.json({ error: "RECEIPT_NOT_FOUND" }, 404);
    return new Response(object.body, { headers: { "Content-Type": receipt.mime_type ?? object.httpMetadata?.contentType ?? "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "RECEIPT_PREVIEW_UNAVAILABLE");
    throw error;
  }
});

app.get("/api/receipts/:key{.+}", async (c) => {
  const object = await c.env.RECEIPTS.get(c.req.param("key"));
  if (!object) return c.json({ error: "RECEIPT_NOT_FOUND" }, 404);
  return new Response(object.body, { headers: { "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
});

app.get("/api/payment-instructions/:method", async (c) => {
  if (!c.env.DB) return c.json({ error: "PAYMENT_METHOD_NOT_CONFIGURED" }, 503);
  try {
    const row = await c.env.DB.prepare("SELECT * FROM payment_methods WHERE method=?").bind(c.req.param("method").toUpperCase()).first();
    if (!row) return c.json({ error: "PAYMENT_METHOD_NOT_FOUND" }, 404);
    return c.json(paymentInstructions(normalizePaymentMethodRow(row as Record<string, unknown>)));
  } catch (error) {
    if (isD1QuotaError(error)) return d1QuotaResponse(c, "PAYMENT_INSTRUCTIONS_UNAVAILABLE");
    throw error;
  }
});

app.get("/tariff", (c) => c.html(tariffPageHtml()));

registerPostalRoutes(app, { validCsrf, customerLabel: (c, orderId) => customerLabel(c as unknown as AdminContext, orderId) });
registerHistoricalRoutes(app, { verifiedPaidSql: PAID_RECORDED_SQL, joins: ORDER_RECONCILIATION_JOINS, groupSql: RECONCILIATION_GROUP_SQL, validCsrf });
app.get("/payments/historical", (c) => c.html(HISTORICAL_PAGE));
registerCodSyncAdminRoutes(app, { validCsrf });
registerPriceScheduleRoutes(app, { validCsrf });

app.all("*", (c) => c.json({ error: "NOT_FOUND" }, 404));

export default app;
