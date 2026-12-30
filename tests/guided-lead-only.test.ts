import { d1Changes } from "./helpers/d1-changes.js";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureFlowV2, isFlowV2User } from "../packages/core/src/flow-v2";
import api, { guidedReplyMediaKey, syncPaymentReminderDeliveryStatuses } from "../apps/api/src/index";
import admin from "../apps/admin/src/index";
import { anonymizeTestWebhookPayload, codReferenceHmac, createSignedTestRelayRequest, evaluateStoredFreeWhatsAppOutbound, formatCustomerOrderStatus, formatPaymentMessage, getLatestOrderForWaId, isolatedTestConversationKey, isInsideWhatsAppServiceWindow, karachiOrderDate, MockWhatsAppProvider, persistFlowSubmission, persistInboundLeadAccounting, selectPaymentMethod, storeReceipt, whatsappIdentityHash } from "@gfs/core";
import { expireDueOrderIntents, queueDueOrderIntentReminders } from "../apps/api/src/order-intent";
import { defaultPaymentChoiceRecoveryCopy, enqueueDuePaymentChoiceRecoveryStages, paymentChoiceRecoveryCopy } from "../apps/api/src/payment-choice-recovery";

import { configureCtwaAttribution, minimizeCtwaReferral } from "../packages/core/src/ctwa-attribution";
import { evaluateHistorical } from "../apps/admin/src/historical";
// Synthetic fixtures only. SQLite executes the real migrations and journey SQL.
const sender = "923001234567";
const phoneId = "1323932417479627";
const secret = "synthetic-webhook-secret";
const relaySecret = "synthetic-test-relay-secret-for-guided-tests-012345";
const relayUrl = "https://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp";
let sqlite: DatabaseSync;
let db: D1Database;
let sequence: number;
let sends: Array<Record<string, unknown>>;
let failNextSend: boolean;
let timeoutNextSend: boolean;
let queueSend: ReturnType<typeof vi.fn>;
let receiptPuts: number;
let codEnabled: boolean;
let visualOn: boolean | "TESTER_ONLY" = false;
let provinceButtonsOn: boolean | "TESTER_ONLY" = false;
let codRolloutMode: "OFF" | "TESTER_ONLY" | "PUBLIC";
let codTesterWaId: string;
const codHmacKey = "synthetic-guided-cod-hmac-key-v1-2026-synthetic";
let codRuntimeHmacKey = codHmacKey;
let beforeBatch: ((sql: string[]) => Promise<void> | void) | undefined;
let beforeRun: ((sql: string) => Promise<void> | void) | undefined;
let injectSyntheticFreeEvidence: boolean;
let qrAvailable: boolean;
let qrReads: number;
let remindersEnabled: boolean;
let reminderAutomationEnabled: boolean;
let recoveryEnabled: boolean;
let intentEnabled = false;
let codFallbackOn = false;
let chatTurnWaitMs = "300";
let lastSqliteFailure: string | null;
// NON-PAYABLE PNG signature only, not an encoded or scannable payment QR.
const syntheticQrBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

export const d1Log: string[] = [];
function statement(sql: string) {
  let values: SQLInputValue[] = [];
  const prepared = {
    sql,
    bind: (...args: SQLInputValue[]) => { values = args; return prepared; },
    first: async () => (d1Log.push(sql), sqlite.prepare(sql).get(...values) ?? null),
    all: async () => (d1Log.push(sql), { results: sqlite.prepare(sql).all(...values), success: true }),
    run: async () => { d1Log.push(sql); await beforeRun?.(sql); try { return { meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) }, success: true }; } catch (error) { const kind = sql.includes("INSERT OR IGNORE INTO outbound_messages") ? String(values[3] ?? "") : ""; lastSqliteFailure = `${error instanceof Error ? error.message : "SYNTHETIC_SQLITE_FAILURE"}|kind=${kind}|${sql}`; throw error; } }
  };
  return prepared;
}

function conversation(waId = sender) {
  const row = sqlite.prepare("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?").get(waId);
  return row ? { state: row.state, data: JSON.parse(String(row.state_data)) as Record<string, unknown> } : undefined;
}

function lastInboundAt() {
  return sqlite.prepare("SELECT last_inbound_at FROM whatsapp_conversations WHERE wa_id=?").get(sender)?.last_inbound_at as string | null | undefined;
}

function visibleWhatsAppText(text: string): string {
  return text.replace(/[\u200e\u200f\u2066\u2067\u2069]/g, "");
}

function body() {
  const sent = sends.at(-1)!;
  const text = sent.type === "text" ? String((sent.text as { body: string }).body) : String((sent.interactive as { body: { text: string } }).body.text);
  return visibleWhatsAppText(text);
}

function buttons() {
  return (sends.at(-1)?.interactive as { action?: { buttons?: Array<{ reply: { id: string } }> } } | undefined)?.action?.buttons?.map((button) => button.reply.id) ?? [];
}

function buttonTitles() {
  return (sends.at(-1)?.interactive as { action?: { buttons?: Array<{ reply: { title: string } }> } } | undefined)?.action?.buttons?.map((button) => button.reply.title) ?? [];
}

function listRows() {
  return (sends.at(-1)?.interactive as { action?: { sections?: Array<{ rows?: Array<{ id: string; title: string }> }> } } | undefined)?.action?.sections?.flatMap((section) => section.rows ?? []) ?? [];
}

function env() {
  return { DB: db, RECEIPTS: { get: vi.fn(async () => { qrReads++; return qrAvailable ? { httpMetadata: { contentType: "image/png" }, arrayBuffer: async () => syntheticQrBytes.buffer } : null; }), put: vi.fn(async () => { receiptPuts++; }), delete: vi.fn(async () => undefined) }, EVENTS: { send: queueSend }, DEPLOYMENT_STATE: "LOCAL", WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: phoneId, META_ACCESS_TOKEN: "synthetic-token", META_APP_SECRET: secret, META_CAPI_ENABLED: "false", WHATSAPP_CHECKOUT_MODE: "guided", COD_V1_ENABLED: codEnabled ? "true" : "false", COD_ROLLOUT_MODE: codRolloutMode, COD_TESTER_WA_ID: codTesterWaId, COD_REFERENCE_HMAC_KEY: codRuntimeHmacKey, PAYMENT_REMINDERS_V2_ENABLED: remindersEnabled ? "true" : "false", PAYMENT_AUTOMATION_V2_ENABLED: reminderAutomationEnabled ? "true" : "false", PAYMENT_UTILITY_TEMPLATES_APPROVED: "false", PAYMENT_CHOICE_RECOVERY_ENABLED: recoveryEnabled ? "true" : "false", CF_VERSION_METADATA: { id: "synthetic-worker-version" }, ORDER_INTENT_ROLLOUT_MODE: "PUBLIC", ORDER_INTENT_AUTOMATION_ENABLED: intentEnabled ? "true" : "false", ORDER_INTENT_COD_FALLBACK_ENABLED: codFallbackOn ? "true" : "false", CHAT_TURN_WAIT_MS: chatTurnWaitMs, VISUAL_CHECKOUT_ENABLED: visualOn === "TESTER_ONLY" ? "TESTER_ONLY" : visualOn ? "true" : "false", PROVINCE_BUTTONS_ENABLED: provinceButtonsOn === "TESTER_ONLY" ? "TESTER_ONLY" : provinceButtonsOn ? "true" : "false" } as never;
}

async function callback(messages: Record<string, unknown>[], extraChanges: unknown[] = [], runtime = env()) {
  const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneId }, messages } }, ...extraChanges] }] });
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const signature = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` }, body: payload }), runtime);
}

async function relayCallback(messages: Record<string, unknown>[], extraChanges: unknown[] = [], runtime: Record<string, unknown> = env() as unknown as Record<string, unknown>) {
  const recipient = String(runtime.WHATSAPP_TEST_RECIPIENT ?? "");
  const configuredRelaySecret = String(runtime.WHATSAPP_TEST_RELAY_SECRET ?? "");
  const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneId }, messages } }, ...extraChanges] }] });
  const conversationKey = await isolatedTestConversationKey(recipient, configuredRelaySecret);
  const anonymized = anonymizeTestWebhookPayload(JSON.parse(payload), recipient, conversationKey);
  if (!anonymized) throw new Error("SYNTHETIC_RELAY_PAYLOAD_REDACTION_FAILED");
  const relayRequest = await createSignedTestRelayRequest({ url: relayUrl, payload: anonymized, relaySecret: configuredRelaySecret, accessClientId: "synthetic-access-client-id", accessClientSecret: "synthetic-access-client-secret" });
  if (!relayRequest) throw new Error("SYNTHETIC_RELAY_REQUEST_SIGNING_FAILED");
  return api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: relayRequest.init.headers, body: String(relayRequest.init.body) }), runtime);
}

async function adminPost(path: string, body: Record<string, unknown>, referenceRequestsEnabled = "true", events: { send: typeof queueSend } = { send: vi.fn(async () => undefined) }) {
  const adminEnv = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", REFERENCE_REQUESTS_ENABLED: referenceRequestsEnabled, EVENTS: events } as never;
  const identity = { "cf-access-authenticated-user-email": "admin@example.test" };
  const csrfResponse = await admin.fetch(new Request("https://admin.example.test/api/csrf", { headers: identity }), adminEnv);
  const csrf = await csrfResponse.json() as { csrfToken: string };
  const cookie = `__Host-gfs_admin_csrf=${csrf.csrfToken}`;
  return admin.fetch(new Request(`https://admin.example.test${path}`, { method: "POST", headers: { ...identity, origin:"https://admin.example.test", cookie, "x-csrf-token": csrf.csrfToken, "content-type": "application/json" }, body: JSON.stringify(body) }), adminEnv);
}

// Task141: an OFFER sent before the single-button release still carries CANCEL_OFFER; simulate that stored prompt.
function legacyTwoButtonOffer(waId = sender) {
  sqlite.prepare(`UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.currentPromptActionIds',json('["CONTINUE_ORDER","CANCEL_OFFER"]')) WHERE wa_id=? AND state='OFFER'`).run(waId);
}

async function inbound(input: string | Record<string, unknown>, id = `synthetic-inbound-${++sequence}`, waId = sender, runtime: unknown = env()) {
  if (typeof input !== "string" && "type" in input && input.type === "button_reply") {
    const button = input as { button_reply: { id: string; title?: string } };
    const currentState = conversation(waId)?.state;
    if (button.button_reply.id === "PLACE_ORDER") button.button_reply.id = "CONFIRM_ORDER";
    if (button.button_reply.id === "CANCEL_ORDER" && currentState === "OFFER") button.button_reply.id = "CANCEL_OFFER";
  }
  const stateRow = conversation(waId);
  const expectedPromptHash = stateRow?.data.currentPromptHash;
  const candidates = typeof input === "string" ? [] : sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL AND status IN ('SENT','DELIVERED','READ') ORDER BY updated_at DESC,id DESC").all() as Array<{ provider_message_id: string }>;
  let currentPrompt: { provider_message_id: string } | undefined;
  for (const candidate of candidates) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(candidate.provider_message_id));
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    if (hash === expectedPromptHash) { currentPrompt = candidate; break; }
  }
  const message = { from: waId, id, timestamp: String(Math.floor(Date.now() / 1000)), ...(typeof input === "string" ? { type: "text", text: { body: input } } : { type: "interactive", interactive: input, ...(currentPrompt ? { context: { id: currentPrompt.provider_message_id } } : {}) }) };
  const response = await callback([message], [], runtime as never);
  expect(response.status, `synthetic webhook DB failure: ${lastSqliteFailure ?? "none"}`).toBe(200);
  return message;
}

const tap = (id: string) => ({ type: "button_reply", button_reply: { id, title: "Synthetic button" } });

async function reachReview(locale: "en" | "ur", fertilizer = false, waId = sender) {
  await inbound("START", undefined, waId);
  expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
  await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"), undefined, waId);
  expect(conversation(waId)?.state).toBe("OFFER");
  expect(buttons()).toEqual(["CONTINUE_ORDER"]);
  await inbound(tap("CONTINUE_ORDER"), undefined, waId);
  expect(conversation(waId)?.state).toBe("FERTILIZER");
  expect(buttons()).toEqual(["ADD_FERTILIZER", "SEEDS_ONLY"]);
  await inbound(tap(fertilizer ? "ADD_FERTILIZER" : "SEEDS_ONLY"), undefined, waId);
  expect(sends.at(-1)).toMatchObject({ interactive: { type: "list", action: { sections: [{ rows: [{ id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" }] }] } } });
  await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } }, undefined, waId);
  for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await inbound(value, undefined, waId);
  expect(conversation(waId)?.state).toBe("REVIEW");
}

async function enableAuditedCodPolicy(feePkr = 125) {
  const updatedAt = new Date(Date.now() + 1).toISOString();
  const revision = crypto.randomUUID();
  sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").run(revision, "COD_CONFIGURATION_UPDATED", "ADMIN", "admin@example.test", "COD_CONFIGURATION", "default", crypto.randomUUID(), JSON.stringify({ enabled: true, feePkr, collectionPolicyHash: null, remittancePolicyHash: null }), updatedAt);
  sqlite.prepare("UPDATE cod_configuration SET enabled=1,fee_pkr=?,collection_policy_hash=NULL,remittance_policy_hash=NULL,revision=?,updated_by=?,updated_at=? WHERE id='default'").run(feePkr, revision, "admin@example.test", updatedAt);
}

async function enableSyntheticPaymentMethod(method: "JAZZCASH" | "EASYPAISA" | "BANK_TRANSFER" = "JAZZCASH") {
  const key = `synthetic-nonpayable/${method}.png`;
  const digest = await crypto.subtle.digest("SHA-256", syntheticQrBytes);
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  sqlite.prepare("UPDATE payment_methods SET recipient_name=?,till_id=?,qr_r2_key=?,qr_sha256=?,qr_mime_type='image/png',qr_size_bytes=8,instructions=?,instructions_ur=?,reference_instruction=?,reference_instruction_ur=?,heading_ur=?,receipt_instructions=?,receipt_instructions_ur=? WHERE method=?")
    .run(`NON-PAYABLE ${method}`, `TEST-ONLY-${method}`, key, hash, "NON-PAYABLE TEST {amount} {recipientName} {tillId}", "NON-PAYABLE TEST {amount} {recipientName} {tillId}", "TEST {orderNumber}", "TEST {orderNumber}", "NON-PAYABLE TEST", "NON-PAYABLE TEST RECEIPT", "NON-PAYABLE TEST RECEIPT", method);
  sqlite.prepare(`INSERT INTO payment_qr_assets(id,method,source_r2_key,source_sha256,source_mime_type,source_size_bytes,derivative_r2_key,derivative_sha256,derivative_mime_type,derivative_size_bytes,derivative_width,derivative_height,payload_sha256,decoder_agreement,payload_match,scan_pass,decoder_versions,extractor_version,independent_ownership_verified,independent_evidence_ref,created_at,created_by)
    VALUES(?,?,?,?,'image/png',8,?,?,'image/png',8,1,1,?,1,1,1,'SYNTHETIC-NOT-SCANNABLE','SYNTHETIC',1,'SYNTHETIC-NON-PAYABLE',?,'TEST_FIXTURE')`).run(crypto.randomUUID(), method, key, hash, key, hash, hash, new Date().toISOString());
  sqlite.prepare("UPDATE payment_methods SET qr_owner_verified=1,enabled=1 WHERE method=?").run(method);
}

async function pendingPaymentFixture(method: "JAZZCASH" | "EASYPAISA" | "BANK_TRANSFER" = "JAZZCASH", locale: "en" | "ur" = "en") {
  await enableSyntheticPaymentMethod(method);
  const order = await persistFlowSubmission(db, { fullName: "NON-PAYABLE Synthetic", deliveryAddress: "SYNTHETIC PAYMENT DELIVERY TEST", nearbyPlace: "SYNTHETIC ONLY", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false }, undefined, "SYNTHETIC-PAYMENT-DELIVERY", sender);
  const now = new Date().toISOString();
  sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_at,created_at,updated_at) VALUES('SYNTHETIC-PAYMENT-CONVERSATION',?,'PAYMENT_PENDING',?,?,?,?)").run(sender, JSON.stringify({ language: locale, orderId: order.orderId, orderNumber: order.orderNumber }), now, now, now);
  return { order, selected: await selectPaymentMethod(db, order.orderId, method, locale, sender, "SYNTHETIC-PAYMENT-DELIVERY-REQUEST") };
}

async function runPaymentJob(orderId: string, idempotencyKey: string, runtime: unknown = env()) {
  const message = { body: { kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", idempotencyKey, entityId: orderId, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
  await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, runtime as never);
  return message;
}

async function createSyntheticPaymentReviewOrder(waId: string, idempotencyKey: string) {
  sqlite.prepare("INSERT OR IGNORE INTO cooldown_exemptions(wa_id,reason,created_by,created_at) VALUES(?,?,?,?)").run(waId,"SYNTHETIC_TEST_ONLY","TEST_FIXTURE",new Date().toISOString());
  const order = await persistFlowSubmission(db, { fullName: "NON-PAYABLE Synthetic", deliveryAddress: `SYNTHETIC ${idempotencyKey}`, nearbyPlace: `SYNTHETIC ${idempotencyKey}`, city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false }, undefined, idempotencyKey, waId);
  if(!order.quote)throw new Error("SYNTHETIC_QUOTE_MISSING");
  const payment = sqlite.prepare("SELECT id FROM payments WHERE order_id=?").get(order.orderId) as { id: string };
  sqlite.prepare("UPDATE payments SET method='JAZZCASH',review_state='REVIEW',expected_amount=? WHERE id=?").run(order.quote.totalPayablePkr,payment.id);
  sqlite.prepare("UPDATE orders SET state='PAYMENT_REVIEW' WHERE id=?").run(order.orderId);
  const receipt=await storeReceipt({put:vi.fn(async(_key:string,_body:ArrayBuffer,options:R2PutOptions)=>options)} as unknown as R2Bucket,order.orderNumber,{body:new Uint8Array([4,5,6]).buffer,size:3,mimeType:"image/png",mediaId:`SYNTHETIC-${idempotencyKey}`});
  const now=new Date().toISOString();
  sqlite.prepare("INSERT INTO payment_receipts(id,order_id,payment_id,provider_media_id,r2_object_key,mime_type,size_bytes,sha256,submitted_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(`receipt-${idempotencyKey}`,order.orderId,payment.id,`SYNTHETIC-${idempotencyKey}`,receipt.objectKey,"image/png",3,receipt.sha256,now,now);
  sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(`conversation-${idempotencyKey}`,waId,"PAYMENT_REFERENCE",JSON.stringify({language:"en",orderId:order.orderId,orderNumber:order.orderNumber,amountPkr:order.quote.totalPayablePkr}),null,null,now,now);
  return {order,paymentId:payment.id,amount:order.quote.totalPayablePkr};
}

describe("a payment receipt is always acknowledged", () => {
  afterEach(() => { injectSyntheticFreeEvidence = true; });

  it.each(["en", "ur"] as const)("answers a receipt through the reply budget when no free window is proven (%s)", async (locale) => {
    injectSyntheticFreeEvidence = false;
    const { order } = await pendingPaymentFixture("JAZZCASH", locale);
    const runtime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_REACTIVE_RESPONSE_ENABLED: "true", WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID: "GFS-REACTIVE-RESPONSE-001", WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS: "500", WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS: "2" };
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes("synthetic-unproven-media")) return Response.json({ url: "https://synthetic-media.test/unproven.png", mime_type: "image/png", file_size: 3 });
      if (url === "https://synthetic-media.test/unproven.png") return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
      return send(input, init);
    }));
    const image = { from: sender, id: "synthetic-unproven-receipt", timestamp: String(Math.floor(Date.now() / 1000)), type: "image", image: { id: "synthetic-unproven-media", mime_type: "image/png" } };
    expect((await callback([image], [], runtime as never)).status).toBe(200);
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(order.orderId)).toEqual({ state: "PAYMENT_REVIEW" });
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE kind='PAYMENT_RECEIPT_ACKNOWLEDGEMENT'").get()).toEqual({ status: "SENT", last_error: null });
  });

  // GFS-TESTER-ALLOWANCE-001: with the global budget off, only a configured tester is answered, from the capped allowance.
  it.each([
    ["registered tester", sender, "SENT"],
    ["anyone else", "920000000999", "PERMANENT_FAILURE"]
  ] as const)("uses the tester allowance only for the %s", async (_label, testers, expected) => {
    injectSyntheticFreeEvidence = false;
    await pendingPaymentFixture("JAZZCASH", "en");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const runtime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_REACTIVE_RESPONSE_ENABLED: "false", TESTER_PAID_ALLOWANCE_ENABLED: "true", TESTER_PAID_ALLOWANCE_ID: "SYNTHETIC-W1", TESTER_PAID_ALLOWANCE_RECIPIENTS: testers, TESTER_PAID_ALLOWANCE_EXPIRES_AT: expiresAt, TESTER_PAID_ALLOWANCE_UNIT_MILLI_USD: "20", TESTER_PAID_ALLOWANCE_CAP_MILLI_USD: "1000" };
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes("synthetic-tester-media")) return Response.json({ url: "https://synthetic-media.test/tester.png", mime_type: "image/png", file_size: 3 });
      if (url === "https://synthetic-media.test/tester.png") return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
      return send(input, init);
    }));
    const image = { from: sender, id: "synthetic-tester-receipt", timestamp: String(Math.floor(Date.now() / 1000)), type: "image", image: { id: "synthetic-tester-media", mime_type: "image/png" } };
    expect((await callback([image], [], runtime as never)).status).toBe(200);
    expect(sqlite.prepare("SELECT status FROM outbound_messages WHERE kind='PAYMENT_RECEIPT_ACKNOWLEDGEMENT'").get()).toEqual({ status: expected });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind='WHATSAPP_REACTIVE_RESERVATION'").get()).toEqual({ n: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(attempt_count),0) AS used FROM outbound_messages WHERE kind='WHATSAPP_TESTER_PAID_RESERVATION'").get()).toEqual(expected === "SENT" ? { n: 1, used: 20 } : { n: 0, used: 0 });
    if (expected !== "SENT") return;
    // Meta's charge for the authorized tester reply is recorded as tester spend, never as a billing incident or pause.
    const reply = sqlite.prepare("SELECT provider_message_id AS id FROM outbound_messages WHERE kind='PAYMENT_RECEIPT_ACKNOWLEDGEMENT'").get() as { id: string };
    expect(sqlite.prepare("SELECT provider_message_id AS id, status FROM outbound_messages WHERE kind='WHATSAPP_TESTER_PAID_RESERVATION'").get()).toEqual({ id: reply.id, status: "SENT" });
    const charged = (id: string, category: string) => ({ field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id, recipient_id: sender, status: "delivered", timestamp: String(Math.floor(Date.now() / 1000)), pricing: { billable: true, category, pricing_model: "PMP", type: "regular" } }] } });
    expect((await callback([], [charged(reply.id, "service")], runtime as never)).status).toBe(200);
    expect((await callback([], [charged(reply.id, "service")], runtime as never)).status).toBe(200);
    expect(sqlite.prepare("SELECT (SELECT COUNT(*) FROM whatsapp_billing_incidents) AS incidents, (SELECT COUNT(*) FROM whatsapp_send_blocks) AS blocks, (SELECT COUNT(*) FROM whatsapp_system_send_pauses) AS pauses, (SELECT COUNT(*) FROM audit_log WHERE action='WHATSAPP_TESTER_PAID_DELIVERY') AS spend").get()).toEqual({ incidents: 0, blocks: 0, pauses: 0, spend: 1 });
    // Any other charge (wrong category, or a message without a tester reservation) still fails closed.
    expect((await callback([], [charged(reply.id, "utility")], runtime as never)).status).toBe(200);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM whatsapp_system_send_pauses WHERE pause_key='WABA_GLOBAL' AND status='ACTIVE'").get()).toEqual({ n: 1 });
  });
});

describe("receipt files", () => {
  function stubMedia(files: Record<string, string>) {
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const id = Object.keys(files).find((key) => url.includes(key));
      if (!id) return send(input, init);
      return url.startsWith("https://synthetic-media.test/") ? new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": files[id] } }) : Response.json({ url: `https://synthetic-media.test/${id}`, mime_type: files[id], file_size: 3 });
    }));
  }
  const media = (id: string, kind: "image" | "document", mime: string, ageSeconds = 0) => ({ from: sender, id: `wamid-${id}`, timestamp: String(Math.floor(Date.now() / 1000) - ageSeconds), type: kind, [kind]: { id, mime_type: mime } });
  const order = (id: string) => sqlite.prepare("SELECT o.state,p.review_state,o.payment_status FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=?").get(id);
  const receipts = () => Number((sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts").get() as { count: number }).count);

  it.each([["en", "JPG"], ["ur", "تصویر"]] as const)("asks for a photo or PDF when the file cannot be read, without failing the webhook (%s)", async (locale, expected) => {
    const fixture = await pendingPaymentFixture("JAZZCASH", locale);
    stubMedia({ "synthetic-word-file": "application/msword" });
    const before = sends.length;
    expect((await callback([media("synthetic-word-file", "document", "application/msword")])).status).toBe(200);
    expect(receipts()).toBe(0);
    expect(order(fixture.order.orderId)).toEqual({ state: "PAYMENT_PENDING", review_state: "PENDING", payment_status: "PENDING" });
    expect(sends).toHaveLength(before + 1);
    expect(JSON.stringify(sends.at(-1))).toContain(expected);
  });

  it("keeps repeated and late receipts in review, answering each once and approving none", async () => {
    const fixture = await pendingPaymentFixture("JAZZCASH", "en");
    stubMedia({ "synthetic-first": "image/png", "synthetic-second": "image/png" });
    const first = media("synthetic-first", "image", "image/png", 6 * 3600);
    for (const message of [first, media("synthetic-second", "image", "image/png"), first]) expect((await callback([message])).status).toBe(200);
    expect(receipts()).toBe(2);
    expect(order(fixture.order.orderId)).toEqual({ state: "PAYMENT_REVIEW", review_state: "REVIEW", payment_status: "PENDING" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE kind='PAYMENT_RECEIPT_ACKNOWLEDGEMENT'").get()).toEqual({ count: 2 });
  });
});

describe("Task056 one-tap COD inside the 30-minute workflow", () => {
  afterEach(() => { intentEnabled = false; vi.useRealTimers(); });

  const count = (sql: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS count FROM ${sql}`).get() as { count: number }).count);
  const intent = () => sqlite.prepare("SELECT intent_id,order_id,state,deadline_at,presentation_message_id FROM order_confirmation_intents").get() as { intent_id: string; order_id: string; state: string; deadline_at: string | null; presentation_message_id: string };
  // Task123: no automatic expiry. An unconsented request is held for review; only the operator expires it (mirrors the audited Admin path).
  const operatorExpire = async () => {
    expect(await expireDueOrderIntents(db, new Date())).toBe(0);
    expect(sqlite.prepare("SELECT COUNT(*) AS c FROM order_intent_reviews WHERE resolved_at IS NULL").get()).toEqual({ c: 1 });
    const row = intent();
    sqlite.prepare("UPDATE orders SET state='EXPIRED',payment_status='EXPIRED' WHERE id=?").run(row.order_id);
    sqlite.prepare("UPDATE order_confirmation_intents SET state='EXPIRED' WHERE intent_id=?").run(row.intent_id);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='EXPIRED' WHERE state IN ('REVIEW','PAYMENT_METHOD','PAYMENT_PENDING','COD_CONFIRM')").run();
    sqlite.prepare("UPDATE order_intent_reviews SET resolved_at=?,resolved_by='synthetic-admin',resolution='EXPIRED_BY_OPERATOR' WHERE intent_id=?").run(new Date().toISOString(), row.intent_id);
  };

  async function reachOptions(locale: "en" | "ur") {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    intentEnabled = true;
    await reachReview(locale);
    expect(buttons()).toEqual(["CONFIRM_ORDER"]);
    await inbound(tap("CONFIRM_ORDER"));
    const status = { field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id: intent().presentation_message_id, recipient_id: sender, status: "delivered", timestamp: String(Math.ceil(Date.now() / 1000)) }] } };
    expect((await callback([], [status])).status).toBe(200);
    expect(intent().deadline_at).not.toBeNull();
  }

  async function sendReminder() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect(await queueDueOrderIntentReminders(db, new Date())).toBe(1);
    const job = sqlite.prepare("SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_ORDER_INTENT_STAGE'").get() as { idempotency_key: string; entity_id: string };
    sqlite.prepare("UPDATE outbox_jobs SET status='QUEUED' WHERE idempotency_key=?").run(job.idempotency_key);
    const message = { body: { kind: "WHATSAPP_ORDER_INTENT_STAGE", idempotencyKey: job.idempotency_key, entityId: job.entity_id, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, env());
    expect(sqlite.prepare("SELECT status,last_error FROM order_confirmation_intent_stages WHERE stage_minutes=10").get()).toEqual({ status: "SENT", last_error: null });
  }

  const confirmedOnce = (deadline: string | null) => {
    expect(conversation()?.state).toBe("COD_PENDING");
    expect(count("cod_order_details")).toBe(1);
    expect(count("audit_log WHERE action='COD_ORDER_CONFIRMED'")).toBe(1);
    expect(sqlite.prepare("SELECT base_amount_pkr,cod_fee_pkr,quoted_total_pkr FROM cod_order_details").get()).toEqual({ base_amount_pkr: 125, cod_fee_pkr: 125, quoted_total_pkr: 250 });
    expect(intent()).toMatchObject({ state: "CONFIRMED_COD", deadline_at: deadline });
  };

  it.each(["en", "ur"] as const)("Task087: discloses the fallback, authorizes only at the method tap after the separate consent and converts at T+30 with one notice (%s)", async (locale) => {
    codFallbackOn = true;
    try {
      await reachOptions(locale);
      expect(body()).not.toContain(locale === "ur" ? "30 منٹ" : "30 minutes"); // GFS-CHECKOUT-CONTENT-FREEZE-001: no 30-minute paragraph on the payment options
      expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD"]);
      await inbound(tap("PAY_ADVANCE"));
      // Task120: the Advance prompt carries the separate concise consent; nothing is authorized until a method is tapped.
      // Task120 final payment content (exact), shown only on the Advance method screen.
      expect(body()).toBe(locale === "ur"
        ? "💳 *ایڈوانس ادائیگی*\n\n*رقم: 125 روپے*\n\nادائیگی کا طریقہ منتخب کریں۔\n\n*⚠️ خصوصی نوٹ:*\n\nاگر 30 منٹ کے اندر ایڈوانس ادائیگی نہ کی گئی تو آپ کا آرڈر کیش آن ڈیلیوری پر بھیج دیا جائے گا، جس میں 125 روپے اضافی کیش کلیکشن فیس شامل ہوگی۔\n\n*ڈلیوری پر کل ادائیگی: 250 روپے*"
        : "💳 *Advance Payment*\n\n*Amount: Rs.125*\n\nSelect your payment method.\n\n*⚠️ Special Note:*\n\nIf payment is not made within 30 minutes, your order will be dispatched on Cash on Delivery with an additional Rs.125 cash collection fee.\n\n*Total COD amount: Rs.250*");
      expect(buttons().sort()).toEqual(expect.arrayContaining([expect.stringMatching(/^PAY_/)]));
      expect(count("order_intent_cod_fallback_authorizations")).toBe(0);
      await inbound({ type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
      expect(sqlite.prepare("SELECT cod_total_pkr,advance_total_pkr,consent_action,locale FROM order_intent_cod_fallback_authorizations").all()).toEqual([{ cod_total_pkr: 250, advance_total_pkr: 125, consent_action: "PAY_ADVANCE", locale }]);
      expect(conversation()?.state).toBe("PAYMENT_PENDING");
      const deadline = intent().deadline_at;
      await sendReminder();
      expect(body()).toContain(locale === "ur" ? "COD 250 روپے" : "⏳");
      expect(body()).toContain(locale === "ur" ? "ڈلیوری پر ادائیگی کے طور پر کنفرم" : "confirmed as Cash on Delivery for Rs.250");
      vi.setSystemTime(Date.now() + 20 * 60_000);
      expect(await expireDueOrderIntents(db, new Date(), { codFallbackEnabled: true })).toBe(1);
      expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });
      expect(sqlite.prepare("SELECT quoted_total_pkr FROM cod_order_details").get()).toEqual({ quoted_total_pkr: 250 });
      expect(intent()).toMatchObject({ state: "CONFIRMED_COD", deadline_at: deadline });
      const job = sqlite.prepare("SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_ORDER_INTENT_STAGE' AND idempotency_key LIKE '%:T30'").get() as { idempotency_key: string; entity_id: string };
      sqlite.prepare("UPDATE outbox_jobs SET status='QUEUED' WHERE idempotency_key=?").run(job.idempotency_key);
      const message = { body: { kind: "WHATSAPP_ORDER_INTENT_STAGE", idempotencyKey: job.idempotency_key, entityId: job.entity_id, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
      const sentBefore = sends.length;
      await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, env());
      expect(sends).toHaveLength(sentBefore + 1);
      expect(body()).toContain(locale === "ur" ? "250 روپے" : "Rs.250");
      expect(sqlite.prepare("SELECT status FROM order_confirmation_intent_stages WHERE stage_minutes=30").get()).toEqual({ status: "SENT" });
      await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, env());
      expect(sends).toHaveLength(sentBefore + 1);
      expect([count("orders"), count("cod_order_details"), count("audit_log WHERE action='COD_ORDER_CONFIRMED'")]).toEqual([1, 1, 1]);
    } finally { codFallbackOn = false; }
  });

  it.each(["en", "ur"] as const)("Task123: the T+10 reminder offers explicit consent; the tap records it against the exact text and converts at T+30 (%s)", async (locale) => {
    codFallbackOn = true;
    try {
      await reachOptions(locale);
      await sendReminder();
      const reminderBody = body();
      expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD", "ACCEPT_COD_FALLBACK"]);
      expect(reminderBody).toContain(locale === "ur" ? "COD کی اجازت" : "tap \"Allow COD\"");
      expect(reminderBody).toContain(locale === "ur" ? "250 روپے" : "Rs.250");
      if (locale === "ur") expect(reminderBody).not.toMatch(/Rs\.|PKR/);
      expect(count("order_intent_cod_fallback_authorizations")).toBe(0);
      await inbound(tap("ACCEPT_COD_FALLBACK"));
      expect(sqlite.prepare("SELECT cod_total_pkr,advance_total_pkr,consent_action,locale,disclosure_sha256 FROM order_intent_cod_fallback_authorizations").all()).toEqual([{ cod_total_pkr: 250, advance_total_pkr: 125, consent_action: "PAY_ADVANCE", locale, disclosure_sha256: createHash("sha256").update(reminderBody).digest("hex") }]);
      expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD"]);
      expect(count("cod_order_details")).toBe(0);
      vi.setSystemTime(Date.now() + 20 * 60_000);
      expect(await expireDueOrderIntents(db, new Date(), { codFallbackEnabled: true })).toBe(1);
      expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });
    } finally { codFallbackOn = false; }
  });

  it("Task087: with the fallback switch off the options and consent are unchanged", async () => {
    await reachOptions("en");
    expect(body()).not.toContain("automatically");
    await inbound(tap("PAY_ADVANCE"));
    expect(count("order_intent_cod_fallback_authorizations")).toBe(0);
  });

  it.each(["en", "ur"] as const)("confirms once on the first COD amount tap with no second screen (%s)", async (locale) => {
    await reachOptions(locale);
    expect(buttonTitles().slice(0, 2)).toEqual(locale === "ur" ? ["ایڈوانس 125 روپے", "COD 250 روپے"] : ["Pay Advance Rs.125", "Pay COD Rs.250"]);
    const deadline = intent().deadline_at;
    const sentBefore = sends.length;
    const event = await inbound(tap("PAY_COD"));
    confirmedOnce(deadline);
    expect(sends).toHaveLength(sentBefore + 1);
    expect(body()).toContain(locale === "ur" ? "250 روپے" : "Rs.250");
    expect(buttons()).toEqual(["CHECK_ORDER"]);
    await callback([event]);
    await callback([{ ...event, id: "synthetic-second-tap" }]);
    expect(sends).toHaveLength(sentBefore + 1);
    confirmedOnce(deadline);
  });

  async function reachOptionsWithoutFreeWindow(locale: "en" | "ur") {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    intentEnabled = true;
    injectSyntheticFreeEvidence = false;
    const runtime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_REACTIVE_RESPONSE_ENABLED: "true", WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID: "GFS-REACTIVE-RESPONSE-001", WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS: "500", WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS: "2" };
    const say = (input: string | Record<string, unknown>) => inbound(input, undefined, sender, runtime);
    await say("START");
    await say(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    await say(tap("CONTINUE_ORDER"));
    await say(tap("SEEDS_ONLY"));
    await say({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await say(value);
    expect(buttons()).toEqual(["CONFIRM_ORDER"]);
    await say(tap("CONFIRM_ORDER"));
    expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD"]);
    const status = { field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id: intent().presentation_message_id, recipient_id: sender, status: "delivered", timestamp: String(Math.ceil(Date.now() / 1000)) }] } };
    expect((await callback([], [status], runtime as never)).status).toBe(200);
    expect(intent().deadline_at).not.toBeNull();
    return { runtime, say };
  }

  it.each(["en", "ur"] as const)("Task120: the summary carries no COD paragraph; consent is a separate prompt and the method tap authorizes (%s)", async (locale) => {
    codFallbackOn = true;
    try {
      await enableAuditedCodPolicy();
      await enableSyntheticPaymentMethod();
      codEnabled = true;
      intentEnabled = true;
      await reachReview(locale);
      expect(buttons()).toEqual(["CONFIRM_ORDER"]);
      expect(body()).not.toContain(locale === "ur" ? "30 منٹ" : "30 minutes");
      expect(body()).not.toContain(locale === "ur" ? "کیش آن ڈیلیوری" : "COD");
      // Nothing is created or authorized before Confirm Order; typed text never confirms.
      expect([count("orders"), count("order_intent_cod_fallback_authorizations")]).toEqual([0, 0]);
      await inbound("hello");
      expect([count("orders"), count("order_intent_cod_fallback_authorizations")]).toEqual([0, 0]);
      await inbound(tap("CONFIRM_ORDER"));
      expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD"]);
      expect(count("order_intent_cod_fallback_authorizations")).toBe(0); // Confirm Order never authorizes COD
      await inbound(tap("PAY_ADVANCE"));
      expect(count("order_intent_cod_fallback_authorizations")).toBe(0);
      await inbound({ type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
      expect(sqlite.prepare("SELECT cod_total_pkr,advance_total_pkr,consent_action,locale,terms_version FROM order_intent_cod_fallback_authorizations").all()).toEqual([{ cod_total_pkr: 250, advance_total_pkr: 125, consent_action: "PAY_ADVANCE", locale, terms_version: "GFS-COD-FALLBACK-001-V1" }]);
      expect(String((sqlite.prepare("SELECT disclosure_sha256 AS h FROM order_intent_cod_fallback_authorizations").get() as { h: string }).h)).toMatch(/^[0-9a-f]{64}$/);
      await inbound(tap("CONFIRM_ORDER"));
      expect([count("orders"), count("order_intent_cod_fallback_authorizations")]).toEqual([1, 1]);
      // A reminder was delivered, no method was ever chosen, and the order converts at T+30.
      const status = { field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id: intent().presentation_message_id, recipient_id: sender, status: "delivered", timestamp: String(Math.ceil(Date.now() / 1000)) }] } };
      expect((await callback([], [status])).status).toBe(200);
      sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE stage_minutes=10").run();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 31 * 60_000);
      expect(await expireDueOrderIntents(db, new Date(), { codFallbackEnabled: true })).toBe(1);
      expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });
      expect(intent().state).toBe("CONFIRMED_COD");
    } finally {
      codFallbackOn = false;
    }
  });

  it("Task105: with the fallback switch off the summary carries no COD terms and nothing is authorized", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    intentEnabled = true;
    await reachReview("en");
    expect(body()).not.toContain("If you choose no payment method");
    await inbound(tap("CONFIRM_ORDER"));
    expect(count("order_intent_cod_fallback_authorizations")).toBe(0);
  });

  function stubReceiptMedia(files: Record<string, string>) {
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const id = Object.keys(files).find((key) => url.includes(key));
      if (!id) return send(input, init);
      return url.startsWith("https://synthetic-media.test/") ? new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": files[id] } }) : Response.json({ url: `https://synthetic-media.test/${id}`, mime_type: files[id], file_size: 3 });
    }));
  }
  const receiptMedia = (id: string, kind: "image" | "document", mime: string, context?: string) => ({ from: sender, id: `wamid-${id}`, timestamp: String(Math.floor(Date.now() / 1000)), type: kind, [kind]: { id, mime_type: mime }, ...(context ? { context: { id: context } } : {}) });

  it.each([["image", "image/png", false], ["image", "image/png", true], ["document", "application/pdf", false], ["document", "application/pdf", true]] as const)("Task106: a %s %s receipt inside the 30-minute workflow is stored (reply context: %s)", async (kind, mime, reply) => {
    await reachOptions("en");
    await inbound(tap("PAY_ADVANCE"));
    await inbound({ type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
    expect(conversation()?.state).toBe("PAYMENT_PENDING");
    const instruction = sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE kind='WHATSAPP_PAYMENT_TEXT'").get() as { provider_message_id: string } | undefined;
    stubReceiptMedia({ "synthetic-intent-receipt": mime });
    expect((await callback([receiptMedia("synthetic-intent-receipt", kind, mime, reply ? instruction?.provider_message_id : undefined)])).status).toBe(200);
    expect(count("payment_receipts")).toBe(1);
    expect(sqlite.prepare("SELECT o.state,p.review_state FROM orders o JOIN payments p ON p.order_id=o.id").get()).toEqual({ state: "PAYMENT_REVIEW", review_state: "REVIEW" });
    vi.unstubAllGlobals();
  });

  it.each(["en", "ur"] as const)("starts again after expiry with a fresh quote and consent, and one new order (%s)", async (locale) => {
    await reachOptions(locale);
    // Task087: the customer received a reminder, so expiry (not operator review) applies.
    sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE stage_minutes=10").run();
    const first = intent();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);
    await operatorExpire();
    expect(intent().state).toBe("EXPIRED");
    await inbound(tap("PAY_COD"));
    expect(buttons()).toEqual(["START"]);
    expect([count("orders"), count("cod_order_details")]).toEqual([1, 0]);
    await reachReview(locale);
    await inbound(tap("CONFIRM_ORDER"));
    expect(buttons().slice(0, 2)).toEqual(["PAY_ADVANCE", "PAY_COD"]);
    expect([count("orders"), count("cod_order_details")]).toEqual([2, 0]);
    const event = await inbound(tap("PAY_COD"));
    await callback([event]);
    await callback([{ ...event, id: "synthetic-reopened-second-tap" }]);
    expect([count("orders"), count("cod_order_details")]).toEqual([2, 1]);
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(first.order_id)).toEqual({ state: "EXPIRED" });
  });

  // GFS-UNIFIED-CUSTOMER-FLOW-001 (Task090): every entry to the checkout shows the published WELCOME in both
  // languages, then the published OFFER, then the fertilizer step without a routine Cancel Order button.
  const publishSyntheticWelcome = () => sqlite.prepare("UPDATE whatsapp_content_template_versions SET content_en_json=?,content_ur_json=? WHERE template_key='WELCOME' AND status='PUBLISHED'")
    .run(JSON.stringify({ text: "Synthetic welcome EN line" }), JSON.stringify({ text: "مصنوعی خوش آمدید" }));
  const expectWelcome = () => {
    expect(conversation()?.state).toBe("LANGUAGE");
    expect(body()).toContain("Synthetic welcome EN line");
    expect(body()).toContain("مصنوعی خوش آمدید");
    expect(body()).not.toContain("Choose your language");
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
  };
  const expectOfferThenFertilizer = async (locale: "en" | "ur") => {
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    expect(conversation()?.state).toBe("OFFER");
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);
    await inbound(tap("CONTINUE_ORDER"));
    expect(conversation()?.state).toBe("FERTILIZER");
    expect(buttons()).toEqual(["ADD_FERTILIZER", "SEEDS_ONLY"]);
  };

  it.each(["en", "ur"] as const)("Task090 route matrix: new customer and language re-prompt show the welcome, then the offer (%s)", async (locale) => {
    publishSyntheticWelcome();
    await inbound("hello");
    expectWelcome();
    expect(guidedReplyMediaKey("hello", "NEW", "LANGUAGE")).toBe("WELCOME");
    await inbound("not a language");
    expectWelcome();
    expect(guidedReplyMediaKey("not a language", "LANGUAGE", "LANGUAGE")).toBeUndefined();
    await expectOfferThenFertilizer(locale);
  });

  it.each(["en", "ur"] as const)("Task090 route matrix: restart after expiry shows the welcome and the offer, with one new order (%s)", async (locale) => {
    await reachOptions(locale);
    // The options message carries the order reference and the compact options, not a second copy of the summary.
    // GFS-PAYMENT-MESSAGE-DESIGN-001: the approved payment message, not a second copy of the summary.
    expect(body()).toMatch(locale === "ur" ? /^\*آرڈر کی تفصیلات کی تصدیق ہو گئی!\* ✅\nآرڈر: FS-/ : /^\*Order Details Confirmed!\* ✅\nOrder: FS-/);
    expect(body()).toContain(locale === "ur" ? "*اس میں 125 روپے کیش کلیکشن فیس شامل ہے۔*" : "*Includes Rs.125 Cash Collection Fee.*");
    expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD"]);
    expect(body()).not.toContain("Order Summary");
    sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE stage_minutes=10").run();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);
    await operatorExpire();
    expect(intent().state).toBe("EXPIRED");
    publishSyntheticWelcome();
    await inbound(tap("START"));
    expectWelcome();
    expect(guidedReplyMediaKey("START", "PAYMENT_METHOD", "LANGUAGE")).toBe("WELCOME");
    await expectOfferThenFertilizer(locale);
    expect([count("orders"), count("cod_order_details")]).toEqual([1, 0]);
  });

  it.each(["en", "ur"] as const)("Task090 route matrix: restart after a cancellation shows the welcome and the offer (%s)", async (locale) => {
    publishSyntheticWelcome();
    await inbound("START");
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    await inbound(locale === "ur" ? "منسوخ" : "CANCEL");
    expect(conversation()?.state).toBe("CANCELLED");
    await inbound({ type: "list_reply", list_reply: { id: "SKIP_FEEDBACK", title: "Skip" } });
    await inbound("START");
    expectWelcome();
    expect(guidedReplyMediaKey("START", "CANCELLED", "LANGUAGE")).toBe("WELCOME");
    await expectOfferThenFertilizer(locale);
    expect(count("orders")).toBe(0);
  });

  it("Task090 route matrix: an abandoned checkout resumes at its step and typed CANCEL still cancels", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    await inbound(tap("CONTINUE_ORDER"));
    await inbound(tap("SEEDS_ONLY"));
    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    expect(conversation()?.state).toBe("FULL_NAME");
    await inbound("CANCEL");
    expect(conversation()?.state).toBe("CANCELLED");
    expect(count("orders")).toBe(0);
  });

  // Task091: a chat whose order was cancelled in Admin is closed: no payment prompt for the closed order, typed CANCEL
  // is answered, and "Place a new order" leads to the welcome and the offer.
  it.each(["en", "ur"] as const)("Task091 route matrix: a chat whose order was cancelled in Admin restarts with the welcome (%s)", async (locale) => {
    await reachOptions(locale);
    const orderId = intent().order_id;
    sqlite.prepare("UPDATE orders SET state='CANCELLED',cancelled_at=? WHERE id=?").run(new Date().toISOString(), orderId);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_METHOD',state_data=json_remove(state_data,'$.lastTypedInput')").run();
    publishSyntheticWelcome();
    await inbound("Hi");
    expect(conversation()?.state).toBe("CANCELLED");
    expect(buttons()).toEqual(["START"]);
    expect(body()).not.toMatch(/JazzCash|Easypaisa|payment method|ادائیگی کا طریقہ/i);
    await inbound("CANCEL");
    expect(conversation()?.state).toBe("CANCELLED");
    expect(buttons()).toEqual(["START"]);
    await inbound(tap("START"));
    expectWelcome();
    await expectOfferThenFertilizer(locale);
    expect(count("orders")).toBe(1);
  });

  // Task094: an order expired by an operator in Admin (EXPIRED_BY_OPERATOR) also closes the chat; it must not stay on a status loop.
  it.each(["en", "ur"] as const)("Task094: a chat whose order an operator expired in Admin restarts with the welcome (%s)", async (locale) => {
    await reachOptions(locale);
    const orderId = intent().order_id;
    sqlite.prepare("UPDATE orders SET state='EXPIRED',payment_status='EXPIRED' WHERE id=?").run(orderId);
    sqlite.prepare("UPDATE order_confirmation_intents SET state='EXPIRED' WHERE order_id=?").run(orderId);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_PENDING',state_data=json_remove(state_data,'$.lastTypedInput')").run();
    publishSyntheticWelcome();
    await inbound("Hi");
    expect(conversation()?.state).toBe("CANCELLED");
    expect(buttons()).toEqual(["START"]);
    expect(body()).not.toMatch(/JazzCash|Easypaisa|payment method|ادائیگی کا طریقہ/i);
    await inbound(tap("START"));
    expectWelcome();
    await expectOfferThenFertilizer(locale);
    expect(count("orders")).toBe(1);
  });

  // Task095 state matrix: an archived order closes the chat too, and a receipt under review never does.
  it.each(["en", "ur"] as const)("Task095: a chat whose order was archived in Admin restarts with the welcome (%s)", async (locale) => {
    await reachOptions(locale);
    sqlite.prepare("UPDATE orders SET archived_at=? WHERE id=?").run(new Date().toISOString(), intent().order_id);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_PENDING',state_data=json_remove(state_data,'$.lastTypedInput')").run();
    publishSyntheticWelcome();
    await inbound("Hi");
    expect(conversation()?.state).toBe("CANCELLED");
    expect(buttons()).toEqual(["START"]);
    await inbound(tap("START"));
    expectWelcome();
    await expectOfferThenFertilizer(locale);
    expect(count("orders")).toBe(1);
  });

  it("Task095: an order in payment review is never treated as closed by an expiry reset", async () => {
    await reachOptions("en");
    sqlite.prepare("UPDATE orders SET state='PAYMENT_REVIEW' WHERE id=?").run(intent().order_id);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_REVIEW',state_data=json_remove(state_data,'$.lastTypedInput')").run();
    await inbound("Hi");
    expect(conversation()?.state).toBe("PAYMENT_REVIEW");
    expect(sqlite.prepare("SELECT state FROM orders").get()).toMatchObject({ state: "PAYMENT_REVIEW" });
    expect(count("orders")).toBe(1);
  });

  it.each(["en", "ur"] as const)("Task091 route matrix: a completed customer keeps order status and can place a new order (%s)", async (locale) => {
    await inbound("START");
    sqlite.prepare("UPDATE whatsapp_conversations SET state='COMPLETE',state_data=?").run(JSON.stringify({ language: locale }));
    await inbound("START");
    expect(conversation()?.state).toBe("COMPLETE");
    expect(buttons()).toEqual(["CHECK_ORDER", "NEW_ORDER"]);
    publishSyntheticWelcome();
    await inbound(tap("NEW_ORDER"));
    expectWelcome();
    await expectOfferThenFertilizer(locale);
  });

  it.each(["en", "ur"] as const)("takes one COD tap without any free window (%s)", async (locale) => {
    const { say } = await reachOptionsWithoutFreeWindow(locale);
    const deadline = intent().deadline_at;
    await say(tap("PAY_COD"));
    confirmedOnce(deadline);
  });

  it.each(["en", "ur"] as const)("skips reminders with a recorded reason and is held for review, never expired, without a free window (%s)", async (locale) => {
    const { runtime, say } = await reachOptionsWithoutFreeWindow(locale);
    const accounting = () => sqlite.prepare("SELECT inbound_event_hash,outcome,reason_code FROM whatsapp_lead_accounting ORDER BY inbound_event_hash").all();
    const answered = accounting();
    const sentBefore = sends.length;
    const started = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const minutes of [11, 26]) {
      vi.setSystemTime(started + minutes * 60_000);
      expect(await queueDueOrderIntentReminders(db, new Date())).toBe(1);
      const job = sqlite.prepare("SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_ORDER_INTENT_STAGE' AND status='PENDING'").get() as { idempotency_key: string; entity_id: string };
      sqlite.prepare("UPDATE outbox_jobs SET status='QUEUED' WHERE idempotency_key=?").run(job.idempotency_key);
      const message = { body: { kind: "WHATSAPP_ORDER_INTENT_STAGE", idempotencyKey: job.idempotency_key, entityId: job.entity_id, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
      await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, runtime as never);
      expect(message.ack).toHaveBeenCalled();
    }
    const stages = sqlite.prepare("SELECT status,last_error FROM order_confirmation_intent_stages WHERE stage_minutes IN (10,25) ORDER BY stage_minutes").all() as Array<{ status: string; last_error: string }>;
    for (const stage of stages) expect(stage).toEqual({ status: "SUPPRESSED", last_error: "FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED" });
    expect(stages).toHaveLength(2);
    expect(sends).toHaveLength(sentBefore);
    expect(accounting()).toEqual(answered);
    vi.setSystemTime(started + 31 * 60_000);
    // Task087 (GFS-REMINDER-DELIVERY-001): a customer nobody could warn is held for operator review, not expired.
    expect(await expireDueOrderIntents(db, new Date())).toBe(0);
    expect(intent().state).toBe("AWAITING_DECISION");
    expect(sqlite.prepare("SELECT reason,resolved_at FROM order_intent_reviews").all()).toEqual([{ reason: "NO_REMINDER_DELIVERED", resolved_at: null }]);
    expect(count("audit_log WHERE action='ORDER_INTENT_REVIEW_OPENED'")).toBe(1);
    expect(sqlite.prepare("SELECT status,last_error FROM order_confirmation_intent_stages WHERE stage_minutes=30").get()).toEqual({ status: "SUPPRESSED", last_error: "ORDER_INTENT_UNDER_REVIEW" });
    expect(await expireDueOrderIntents(db, new Date())).toBe(0);
    // Task123: the held order is still alive, so the customer's own COD amount tap is explicit consent and confirms once.
    await say(tap("PAY_COD"));
    expect(count("cod_order_details")).toBe(1);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });
    expect(sends.length).toBeGreaterThan(sentBefore);
  });

  it("never confirms from typed text or a button from another message", async () => {
    await reachOptions("en");
    await inbound("PAY_COD");
    await callback([{ from: sender, id: "synthetic-foreign-tap", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: "synthetic-unknown-message" }, interactive: tap("PAY_COD") }]);
    expect(count("cod_order_details")).toBe(0);
    expect(conversation()?.state).toBe("REVIEW");
    expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD"]);
    expect(body()).toContain("Nothing was changed");
  });

  // GFS-DIRECT-PAYMENT-BUTTONS-001 (Task096): Advance methods are direct reply buttons, never a list, and never include COD.
  it.each(["en", "ur"] as const)("Task096: Advance shows direct JazzCash, Easypaisa and Bank Transfer buttons with the amount, no list and no COD (%s)", async (locale) => {
    await reachOptions(locale);
    await enableSyntheticPaymentMethod("EASYPAISA");
    await enableSyntheticPaymentMethod("BANK_TRANSFER");
    const deadline = intent().deadline_at;
    await inbound(tap("PAY_ADVANCE"));
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(body()).toBe(locale === "ur" ? "💳 *ایڈوانس ادائیگی*\n*رقم: 125 روپے*\nادائیگی کا طریقہ منتخب کریں۔" : "💳 *Advance Payment*\n*Amount: Rs.125*\nSelect your payment method.");
    expect(buttons()).toEqual(["PAY_JAZZCASH", "PAY_EASYPAISA", "PAY_BANK_TRANSFER"]);
    expect(buttonTitles()).toEqual(locale === "ur" ? ["جاز کیش", "ایزی پیسہ", "بینک ٹرانسفر"] : ["JazzCash", "Easypaisa", "Bank Transfer"]);
    for (const title of buttonTitles()) expect([...title].length).toBeLessThanOrEqual(20);
    expect(listRows()).toEqual([]);
    expect(buttons()).not.toContain("PAY_COD");
    expect(intent().deadline_at).toBe(deadline);
  });

  it("Task096: Bank Transfer is offered only when enabled and verified; JazzCash and Easypaisa stay", async () => {
    await reachOptions("en");
    await enableSyntheticPaymentMethod("EASYPAISA");
    await inbound(tap("PAY_ADVANCE"));
    expect(buttons()).toEqual(["PAY_JAZZCASH", "PAY_EASYPAISA"]);
    expect(buttons()).not.toContain("PAY_BANK_TRANSFER");
  });

  it("Task096: choosing a method keeps the original deadline", async () => {
    await reachOptions("en");
    const deadline = intent().deadline_at;
    await inbound(tap("PAY_ADVANCE"));
    await inbound(tap("PAY_JAZZCASH"));
    expect(conversation()?.state).toBe("PAYMENT_PENDING");
    expect(sqlite.prepare("SELECT method FROM payments").get()).toMatchObject({ method: "JAZZCASH" });
    expect(intent().deadline_at).toBe(deadline);
    expect(count("orders")).toBe(1);
  });

  it("Task096: COD is not accepted from the Advance-method buttons message and nothing changes", async () => {
    await reachOptions("en");
    const deadline = intent().deadline_at;
    await inbound(tap("PAY_ADVANCE"));
    await inbound({ type: "list_reply", list_reply: { id: "PAY_COD", title: "Pay COD Rs.250" } });
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(count("cod_order_details")).toBe(0);
    expect(buttons()).toEqual(["PAY_JAZZCASH"]);
    expect(intent().deadline_at).toBe(deadline);
  });

  it("Task097: reminders reach a customer whose customer row has no stored wa_id (conversation wa_id only)", async () => {
    await reachOptions("en");
    await inbound(tap("PAY_ADVANCE"));
    await inbound(tap("PAY_JAZZCASH"));
    sqlite.prepare("UPDATE customers SET wa_id=NULL").run();
    await sendReminder();
  });

  // GFS-WA-COEX-006: with coexistence on, a reminder never reaches a chat a human owns; it closes once with a named reason.
  it.each(["BOT_PAUSED", "HUMAN_ACTIVE", "CONVERSATION_CLOSED"] as const)("GFS-WA-COEX-006: no reminder reaches a human-owned chat (%s)", async (state) => {
    await reachOptions("en");
    await inbound(tap("PAY_ADVANCE"));
    await inbound(tap("PAY_JAZZCASH"));
    const sentBefore = sends.length;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * 60_000);
    sqlite.prepare("INSERT INTO coex_conversation_control(wa_id,state,version,human_until,updated_at) VALUES(?,?,1,?,?)").run(sender, state, new Date(Date.now() + 30 * 60_000).toISOString(), new Date().toISOString());
    expect(await queueDueOrderIntentReminders(db, new Date())).toBe(1);
    const job = sqlite.prepare("SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_ORDER_INTENT_STAGE'").get() as { idempotency_key: string; entity_id: string };
    sqlite.prepare("UPDATE outbox_jobs SET status='QUEUED' WHERE idempotency_key=?").run(job.idempotency_key);
    const message = { body: { kind: "WHATSAPP_ORDER_INTENT_STAGE", idempotencyKey: job.idempotency_key, entityId: job.entity_id, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    const runtime = { ...(env() as unknown as Record<string, unknown>), COEX_ENABLED: "true", COEX_TEST_CONTACTS: sender };
    await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, runtime as never);
    expect(sends.length).toBe(sentBefore);
    expect((sqlite.prepare("SELECT last_error FROM order_confirmation_intent_stages WHERE stage_minutes=10").get() as { last_error: string }).last_error).toBe("COEX_HUMAN_OWNED_NO_BOT_REPLY");
    expect(message.ack).toHaveBeenCalledTimes(1);
    expect(message.retry).not.toHaveBeenCalled();
  });

  it("GFS-WA-COEX-006: with coexistence on and the chat bot-owned, the reminder is sent exactly as before", async () => {
    await reachOptions("en");
    await inbound(tap("PAY_ADVANCE"));
    await inbound(tap("PAY_JAZZCASH"));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect(await queueDueOrderIntentReminders(db, new Date())).toBe(1);
    const job = sqlite.prepare("SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_ORDER_INTENT_STAGE'").get() as { idempotency_key: string; entity_id: string };
    sqlite.prepare("UPDATE outbox_jobs SET status='QUEUED' WHERE idempotency_key=?").run(job.idempotency_key);
    const message = { body: { kind: "WHATSAPP_ORDER_INTENT_STAGE", idempotencyKey: job.idempotency_key, entityId: job.entity_id, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    const runtime = { ...(env() as unknown as Record<string, unknown>), COEX_ENABLED: "true", COEX_TEST_CONTACTS: sender };
    await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, runtime as never);
    expect(sqlite.prepare("SELECT status,last_error FROM order_confirmation_intent_stages WHERE stage_minutes=10").get()).toEqual({ status: "SENT", last_error: null });
  });

  // GFS-URDU-CURRENCY-001: scan every rendered outbound payload of an Urdu journey (options, Advance buttons, QR/instructions, reminder, COD).
  it("Task097: no Rs. or PKR reaches an Urdu customer anywhere in the rendered journey", async () => {
    await reachOptions("ur");
    await inbound(tap("PAY_ADVANCE"));
    await inbound(tap("PAY_JAZZCASH"));
    await sendReminder();
    const texts: string[] = [];
    for (const sent of sends) {
      const interactive = sent.interactive as { body?: { text?: string }; action?: { buttons?: Array<{ reply: { title: string } }>; button?: string; sections?: Array<{ rows?: Array<{ title: string; description?: string }> }> } } | undefined;
      texts.push(String((sent.text as { body?: string } | undefined)?.body ?? ""), String((sent.image as { caption?: string } | undefined)?.caption ?? ""), String(interactive?.body?.text ?? ""), String(interactive?.action?.button ?? ""));
      for (const button of interactive?.action?.buttons ?? []) texts.push(button.reply.title);
      for (const row of interactive?.action?.sections?.flatMap((section) => section.rows ?? []) ?? []) texts.push(row.title, row.description ?? "");
    }
    const urduTexts = texts.filter((text) => /[\u0600-\u06FF]/.test(text));
    expect(urduTexts.length).toBeGreaterThan(5);
    for (const text of urduTexts) expect(text, text).not.toMatch(/(?<![A-Za-z0-9-])(Rs\.|PKR)(?![A-Za-z0-9-])/);
    expect(urduTexts.join("\n")).toContain("روپے");
  });

  it.each([false, true])("keeps reminder amount buttons live (method already chosen: %s)", async (methodChosen) => {
    await reachOptions("en");
    const deadline = intent().deadline_at;
    if (methodChosen) {
      await inbound(tap("PAY_ADVANCE"));
      await inbound({ type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
      expect(conversation()?.state).toBe("PAYMENT_PENDING");
    }
    await sendReminder();
    expect(buttonTitles().slice(0, 2)).toEqual(["Pay Advance Rs.125", "Pay COD Rs.250"]);
    await inbound(tap("PAY_COD"));
    confirmedOnce(deadline);
  });

  it.each(["en", "ur"] as const)("Task123: a COD tap after T+30 on an unexpired request is honoured once as explicit consent (%s)", async (locale) => {
    await reachOptions(locale);
    sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE stage_minutes=10").run();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);
    await inbound(tap("PAY_COD"));
    await inbound(tap("PAY_COD"));
    expect(body()).not.toContain(locale === "ur" ? "میعاد ختم" : "has expired");
    expect(count("cod_order_details")).toBe(1);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });
  });

  it.each(["en", "ur"] as const)("Task123: after the operator expires a held request a COD tap gets the expiry notice and changes nothing (%s)", async (locale) => {
    await reachOptions(locale);
    sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE stage_minutes=10").run();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);
    await operatorExpire();
    await inbound(tap("PAY_COD"));
    expect(body()).toContain(locale === "ur" ? "میعاد ختم" : "has expired");
    expect(buttons()).toEqual(["START"]);
    expect(count("cod_order_details")).toBe(0);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "EXPIRED", payment_status: "EXPIRED" });
    await inbound(tap("START"));
    expect(conversation()?.state).toBe("LANGUAGE");
  });

  it.each([["en", false], ["ur", true]] as const)("answers a receipt sent after T+30 without attaching it (%s, as a reply: %s)", async (locale, asReply) => {
    await reachOptions(locale);
    // Task087: the customer received a reminder, so expiry (not operator review) applies.
    sqlite.prepare("UPDATE order_confirmation_intent_stages SET status='SENT' WHERE stage_minutes=10").run();
    await inbound(tap("PAY_ADVANCE"));
    await inbound({ type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);
    await operatorExpire();
    const sentBefore = sends.length;
    const image = { from: sender, id: "synthetic-late-receipt", timestamp: String(Math.floor(Date.now() / 1000)), type: "image", image: { id: "synthetic-late-media", mime_type: "image/png" }, ...(asReply ? { context: { id: "synthetic-payment-message" } } : {}) };
    expect((await callback([image])).status).toBe(200);
    expect(sends).toHaveLength(sentBefore + 1);
    expect(body()).toContain(locale === "ur" ? "کوئی ادائیگی درج نہیں ہوئی" : "no payment was recorded");
    expect(buttons()).toEqual(["START"]);
    expect(count("payment_receipts")).toBe(0);
    expect(receiptPuts).toBe(0);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "EXPIRED", payment_status: "EXPIRED" });
    expect(count("audit_log WHERE action='RECEIPT_INGESTION_BLOCKED' AND json_extract(metadata_json,'$.reason')='REQUEST_EXPIRED'")).toBe(1);
    await callback([image]);
    expect(sends).toHaveLength(sentBefore + 1);
    // The operator can see which order a late payment may belong to. Nothing is attached or approved.
    const listed = await (await admin.fetch(new Request("https://admin.example.test/api/payments/verify-queue", { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never)).json() as { payments: unknown[]; lateReceipts: Array<{ orderNumber: string }> };
    expect(listed.payments).toEqual([]);
    expect(listed.lateReceipts).toEqual([expect.objectContaining({ orderNumber: (sqlite.prepare("SELECT order_number FROM orders").get() as { order_number: string }).order_number })]);
  });

  it("does not confirm after the customer cancels", async () => {
    await reachOptions("en");
    await inbound("CANCEL");
    await inbound(tap("PAY_COD"));
    expect(count("cod_order_details")).toBe(0);
    expect(sqlite.prepare("SELECT state FROM orders").get()).toEqual({ state: "CANCELLED" });
  });

  it("does not convert a payment under review to COD", async () => {
    await reachOptions("en");
    await inbound(tap("PAY_ADVANCE"));
    await inbound({ type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
    await sendReminder();
    sqlite.prepare("UPDATE payments SET review_state='REVIEW',submitted_at=?").run(new Date().toISOString());
    sqlite.prepare("UPDATE orders SET state='PAYMENT_REVIEW'").run();
    await inbound(tap("PAY_COD"));
    expect(count("cod_order_details")).toBe(0);
    expect(body()).toContain("under Admin review");
  });
});

describe("Task056 Admin groups, internal references and labels", () => {
  const identity = { "cf-access-authenticated-user-email": "admin@example.test" };
  const adminGet = (path: string) => admin.fetch(new Request(`https://admin.example.test${path}`, { headers: identity }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);

  it("filters by group, allocates one VPL reference per order and prints the amount including the COD fee", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("en", true);
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("COD"));
    const orderId = String(conversation()?.data.orderId);
    const orderNumber = String(conversation()?.data.orderNumber);

    const listed = async (group: string) => (await (await adminGet(`/api/orders?tab=reconcile&group=${group}`)).json()) as { total: number; orders: Array<{ id: string }>; reconciliationCounts: { groups: Record<string, number> } };
    const confirmed = await listed("B");
    expect(confirmed.orders.map((order) => order.id)).toEqual([orderId]);
    expect(confirmed.total).toBe(1);
    expect(Object.values(confirmed.reconciliationCounts.groups).reduce((sum, value) => sum + value, 0)).toBe(1);
    for (const group of ["A", "C", "D", "E", "F", "G"]) expect((await listed(group)).orders).toEqual([]);
    expect((await adminGet("/api/orders?tab=reconcile&group=Z")).status).toBe(400);

    const allocate = async () => (await (await adminPost("/api/tracking-references", { orderIds: [orderId, orderId, "missing-order"], confirmation: "ALLOCATE 2" })).json()) as { postalBooking: boolean; results: Array<{ status: string; reference?: string }> };
    const first = await allocate();
    expect(first.postalBooking).toBe(false);
    expect(first.results).toMatchObject([{ status: "ALLOCATED", reference: expect.stringMatching(/^VPL[0-9]{8}$/) }, { status: "NOT_ELIGIBLE" }]);
    expect((await allocate()).results[0]).toMatchObject({ status: "EXISTING", reference: first.results[0]!.reference });

    const move = (from: string, to: string) => adminPost(`/api/orders/${orderId}/transition`, { from, to, confirmation: orderNumber });
    expect((await move("COD_PENDING", "PACKING")).status).toBe(200);
    // An internal reference is not a postal booking.
    expect((await move("PACKING", "DISPATCHED")).status).toBe(409);
    // Task107: the assigned number is not a postal booking without evidence, never another order's, and becomes the verified article only with booking evidence for its own order.
    const assigned = first.results[0]!.reference!;
    const refusal = await adminPost(`/api/orders/${orderId}/tracking`, { trackingNumber: assigned, confirmation: orderNumber });
    expect([refusal.status, ((await refusal.json()) as { error: string }).error]).toEqual([400, "ASSIGNED_ARTICLE_NOT_POSTAL_BOOKING"]);
    expect((await adminPost(`/api/orders/${orderId}/tracking`, { trackingNumber: assigned, confirmation: orderNumber, bookingEvidence: "abc" })).status).toBe(400);
    expect((await adminPost(`/api/orders/${orderId}/tracking`, { trackingNumber: assigned, confirmation: orderNumber, bookingEvidence: "POSTAL-RECEIPT-0001" })).status).toBe(200);
    expect(sqlite.prepare("SELECT json_extract(metadata_json,'$.assignedArticleBooked') AS booked,json_extract(metadata_json,'$.trackingNumber') AS t FROM audit_log WHERE action='ORDER_TRACKING_ASSIGNED'").get()).toEqual({ booked: 1, t: assigned });
    expect((await adminPost(`/api/orders/${orderId}/tracking`, { trackingNumber: "SYNTHETIC-TRACK-001", confirmation: orderNumber })).status).toBe(200);
    const label = await (await adminGet(`/api/orders/${orderId}/shipping-label?format=4x6`)).text();
    expect(label).toContain("Collect Rs.325 (includes COD fee)");
    expect(label).toContain(first.results[0]!.reference!);
    expect(label).toContain("Tracking: SYNTHETIC-TRACK-001");
    expect(label).toContain('class="barcode"');
    expect(label).not.toContain("REPRINT");
    expect(await (await adminGet(`/api/orders/${orderId}/shipping-label?format=a6`)).text()).toContain("REPRINT 1");
    const manifest = await (await adminGet("/api/dispatch-manifest")).text();
    expect(manifest).toContain(`"1","${orderNumber}","SYNTHETIC-TRACK-001"`);
    expect(manifest).toContain('"325"');
    expect(manifest).toContain('"125","200","TARIFF NOT VERIFIED"');
    const stored: string[] = [];
    const image = await admin.fetch(new Request(`https://admin.example.test/api/orders/${orderId}/label-image`, { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", RECEIPTS: { put: async (key: string) => { stored.push(key); } } } as never);
    expect(image.headers.get("cache-control")).toContain("no-store");
    const svg = await image.text();
    expect(svg).toContain("Collect Rs.325 (includes COD fee)");
    expect(svg).toContain("Tracking: SYNTHETIC-TRACK-001");
    expect(stored).toEqual([expect.stringMatching(new RegExp(`^labels/${orderId}/[0-9a-f]{64}\.svg$`))]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='ORDER_LABEL_IMAGE_STORED'").get()).toEqual({ count: 1 });
    expect((await adminGet(`/api/orders/${orderId}/label-image`)).status).toBe(503);
    expect(() => sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('dup','ORDER_TRACKING_ASSIGNED','ADMIN','ORDER','another-order','x','{\"trackingNumber\":\"synthetic-track-001\"}','2026-01-01')").run()).toThrow("TRACKING_NUMBER_DUPLICATE");
    expect(sqlite.prepare("SELECT base_amount_pkr FROM cod_order_details").get()).toEqual({ base_amount_pkr: 200 });
    expect(() => sqlite.prepare("DELETE FROM audit_log WHERE action='COD_ORDER_CONFIRMED'").run()).toThrow("FINANCIAL_AUDIT_IMMUTABLE");
    expect(() => sqlite.prepare("UPDATE audit_log SET metadata_json='{}' WHERE action='COD_ORDER_CONFIRMED'").run()).toThrow("FINANCIAL_AUDIT_IMMUTABLE");
  });

  it("allocates nothing for an unconfirmed order", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    const response = await adminPost("/api/tracking-references", { orderIds: [String(conversation()?.data.orderId)], confirmation: "ALLOCATE 1" });
    expect((await response.json() as { results: unknown[] }).results).toMatchObject([{ status: "NOT_ELIGIBLE" }]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM tracking_references").get()).toEqual({ count: 0 });
  });
});

describe("Task057 late-arriving typed answers", () => {
  it.each(["en", "ur"] as const)("does not put an older answer into the next field (%s)", async (locale) => {
    await reachReview(locale);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='FULL_NAME',state_data=json_remove(state_data,'$.lastTypedInput')").run();
    const now = Math.floor(Date.now() / 1000);
    const typed = (id: string, text: string, at: number) => callback([{ from: sender, id, timestamp: String(at), type: "text", text: { body: text } }]);
    await typed("synthetic-newer", "Synthetic Customer", now);
    const before = conversation();
    const sentBefore = sends.length;
    await typed("synthetic-older", "123 Synthetic Street", now - 20);
    await typed("synthetic-older", "123 Synthetic Street", now - 20);
    expect(conversation()).toEqual(before);
    // One localized notice, even when the webhook is delivered twice.
    expect(sends).toHaveLength(sentBefore + 1);
    expect(JSON.stringify(sends.at(-1))).toContain(locale === "ur" ? "دیر سے پہنچا" : "arrived late");
    expect(sqlite.prepare("SELECT status,COUNT(*) AS count FROM outbound_messages WHERE kind='LATE_INPUT_NOTICE'").get()).toEqual({ status: "SENT", count: 1 });
    await typed("synthetic-same-second", "456 Synthetic Avenue", now);
    expect(conversation()?.data).toMatchObject({ deliveryAddress: "456 Synthetic Avenue" });
  });
});

describe("Task070 customer shipment picture", () => {
  const get = (orderId: string) => admin.fetch(new Request(`https://admin.example.test/api/orders/${orderId}/customer-label`, { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }),
    { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", LABEL_SENDER: "Garden Shop, C/o City Post Office, Sahiwal" } as never);
  const error = async (response: Response) => [response.status, ((await response.json()) as { error: string }).error];

  it.each(["en", "ur"] as const)("%s cash on delivery: only with a postal tracking number, with the quoted total and no internal figures", async (locale) => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview(locale, true);
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("COD"));
    const orderId = String(conversation()?.data.orderId), orderNumber = String(conversation()?.data.orderNumber);
    expect(await error(await get(orderId))).toEqual([409, "SHIPMENT_NOT_ELIGIBLE"]);
    expect((await adminPost(`/api/orders/${orderId}/transition`, { from: "COD_PENDING", to: "PACKING", confirmation: orderNumber })).status).toBe(200);
    expect((await adminPost(`/api/orders/${orderId}/tracking`, { trackingNumber: "SYNTHETIC-TRACK-070", confirmation: orderNumber })).status).toBe(200);
    expect(await error(await get(orderId))).toEqual([409, "POSTAL_TRACKING_NOT_VERIFIED"]);
    expect((await adminPost(`/api/orders/${orderId}/tracking`, { trackingNumber: "VPL00000070", confirmation: orderNumber })).status).toBe(200);
    expect(await (await get(orderId)).text()).toContain(locale === "ur" ? "وصول کنندہ" : "Receiver");
    // As for a returning customer: the order's record carries the number, an earlier record the chat identity.
    const own = sqlite.prepare("SELECT c.id,c.wa_id FROM customers c JOIN orders o ON o.customer_id=c.id WHERE o.id=?").get(orderId) as { id: string; wa_id: string };
    sqlite.prepare("UPDATE customers SET wa_id=NULL,whatsapp_number=?,normalized_whatsapp_number=? WHERE id=?").run(own.wa_id, own.wa_id, own.id);
    sqlite.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES('earlier-record','Synthetic','1 S','Park','City','0','earlier','earlier',?,'2026-11-01','2026-11-01')").run(own.wa_id);
    const response = await get(orderId);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-customer-label-sha256")).toMatch(/^[0-9a-f]{64}$/);
    const svg = await response.text();
    expect(svg).toContain("325");
    expect(svg).toContain(locale === "ur" ? "وصول کنندہ" : "Receiver");
    expect(svg).toContain("VPL00000070");
    expect(svg).not.toMatch(/GFS-|SYNTHETIC-TRACK|\+75|commission/i);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE kind='SHIPMENT_NOTICE'").get()).toEqual({ count: 0 });
  });

  it.each([["en", "new"], ["en", "returning"], ["ur", "new"], ["ur", "returning"]] as const)("%s prepaid, %s customer: refused until verified, then nothing to collect", async (locale, kind) => {
    await enableSyntheticPaymentMethod();
    const waId = "923001110070";
    const fixture = await createSyntheticPaymentReviewOrder(waId, "task070-a");
    const orderId = fixture.order.orderId;
    expect(await error(await get(orderId))).toEqual([409, "SHIPMENT_NOT_ELIGIBLE"]);
    const paid = await (await adminPost("/api/payments/verify-received", { statementRef: "JazzCash-statement-070", confirmation: "RECEIVED 1", items: [{ paymentId: fixture.paymentId, orderId, reference: "000070070070", amountPkr: fixture.amount }] })).json() as { results: Array<{ ok: boolean }> };
    expect(paid.results[0]!.ok).toBe(true);
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('t070','ORDER_TRACKING_ASSIGNED','ADMIN','ORDER',?,'t070','{\"trackingNumber\":\"RGL00000070\"}',?)").run(orderId, new Date().toISOString());
    const own = sqlite.prepare("SELECT c.id,c.wa_id FROM customers c JOIN orders o ON o.customer_id=c.id WHERE o.id=?").get(orderId) as { id: string; wa_id: string };
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_at,created_at,updated_at) VALUES('t070-chat',?,'COMPLETE',?,?,?,?) ON CONFLICT(wa_id) DO UPDATE SET state_data=excluded.state_data").run(own.wa_id, JSON.stringify({ language: locale }), new Date().toISOString(), new Date().toISOString(), new Date().toISOString());
    if (kind === "returning") {
      sqlite.prepare("UPDATE customers SET wa_id=NULL,whatsapp_number=?,normalized_whatsapp_number=? WHERE id=?").run(own.wa_id, own.wa_id, own.id);
      sqlite.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,wa_id,created_at,updated_at) VALUES('earlier-record','Synthetic','1 S','Park','City','0','earlier','earlier',?,'2026-11-01','2026-11-01')").run(own.wa_id);
    }
    const svg = await (await get(orderId)).text();
    expect(svg).toContain(locale === "ur" ? "کچھ وصول نہیں کرنا۔" : "Nothing to collect.");
    expect(svg).toContain("RGL00000070");
    expect(svg).not.toMatch(/\bRs\.|PKR|روپے|GFS-|commission/i);
  });
});

describe("Task057 confirm received payments", () => {
  const identity = { "cf-access-authenticated-user-email": "admin@example.test" };
  const queue = async () => (await (await admin.fetch(new Request("https://admin.example.test/api/payments/verify-queue", { headers: identity }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never)).json()) as { payments: Array<{ paymentId: string; orderId: string; kind: string; methodVerified: boolean }> };
  const rows = (sql: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS count FROM ${sql}`).get() as { count: number }).count);
  const markPaid = async (items: Array<Record<string, unknown>>) => (await (await adminPost("/api/payments/verify-received", { statementRef: "JazzCash-statement-2026-12-08", confirmation: `RECEIVED ${items.length}`, items })).json()) as { results: Array<{ ok: boolean; error?: string }> };

  it("marks several ticked payments paid, keeping leading zeros and every guard", async () => {
    await enableSyntheticPaymentMethod();
    const first = await createSyntheticPaymentReviewOrder("923001110001", "task057-a");
    const second = await createSyntheticPaymentReviewOrder("923001110002", "task057-b");
    const third = await createSyntheticPaymentReviewOrder("923001110003", "task057-c");
    expect((await queue()).payments).toHaveLength(3);
    const item = (fixture: typeof first, reference: string, amountPkr = fixture.amount) => ({ paymentId: fixture.paymentId, orderId: fixture.order.orderId, reference, amountPkr });
    const { results } = await markPaid([item(first, "000123456789"), item(second, "000123456789"), item(third, "000999", third.amount + 1)]);
    expect(results.map((result) => result.ok)).toEqual([true, false, false]);
    expect(results.map((result) => result.error)).toEqual([undefined, "TRANSACTION_REFERENCE_DUPLICATE", "PAYMENT_AMOUNT_MISMATCH"]);
    expect(sqlite.prepare("SELECT customer_transaction_reference AS reference,review_state FROM payments WHERE id=?").get(first.paymentId)).toEqual({ reference: "000123456789", review_state: "APPROVED" });
    expect(rows("orders WHERE state='PAID'")).toBe(1);
    expect(rows("audit_log WHERE action='PAYMENT_APPROVED'")).toBe(1);
  });

  it("marks nothing without a receipt in the queue or a verified receiving account", async () => {
    const fixture = await createSyntheticPaymentReviewOrder("923001110004", "task057-d");
    expect((await queue()).payments[0]).toMatchObject({ methodVerified: false });
    const { results } = await markPaid([{ paymentId: fixture.paymentId, orderId: fixture.order.orderId, reference: "000555", amountPkr: fixture.amount }]);
    expect(results[0]).toMatchObject({ ok: false, error: "PAYMENT_METHOD_NOT_VERIFIED" });
    expect(rows("orders WHERE state='PAID'")).toBe(0);
  });

  it("attaches missing evidence to an approved payment without a second approval or message", async () => {
    await enableSyntheticPaymentMethod();
    const fixture = await createSyntheticPaymentReviewOrder("923001110005", "task057-e");
    const now = new Date().toISOString();
    sqlite.prepare("UPDATE payments SET review_state='APPROVED',approved_amount=?,approved_by='admin@example.test',approved_at=? WHERE id=?").run(fixture.amount, now, fixture.paymentId);
    sqlite.prepare("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id=?").run(fixture.order.orderId);
    expect((await queue()).payments[0]).toMatchObject({ kind: "EVIDENCE_MISSING" });
    const before = { jobs: rows("outbox_jobs"), outbound: rows("outbound_messages"), sent: sends.length };
    const item = { paymentId: fixture.paymentId, orderId: fixture.order.orderId, reference: "000777", amountPkr: fixture.amount };
    expect((await markPaid([item])).results[0]).toMatchObject({ ok: true });
    expect((await markPaid([item])).results[0]).toMatchObject({ ok: true });
    expect((await queue()).payments).toEqual([]);
    expect(rows("audit_log WHERE action='PAYMENT_EVIDENCE_ATTACHED'")).toBe(1);
    expect(rows("audit_log WHERE action='PAYMENT_APPROVED'")).toBe(0);
    expect({ jobs: rows("outbox_jobs"), outbound: rows("outbound_messages"), sent: sends.length }).toEqual(before);
    expect(() => sqlite.prepare("DELETE FROM audit_log WHERE action='PAYMENT_EVIDENCE_ATTACHED'").run()).toThrow("FINANCIAL_AUDIT_IMMUTABLE");
  });
});

describe("GFS-SIMPLE-PAYMENT-001 one Transaction ID and one Confirm Payment click", () => {
  const rows = (sql: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS count FROM ${sql}`).get() as { count: number }).count);
  const confirm = async (fixture: { paymentId: string; order: { orderId: string } }, reference: unknown) => adminPost(`/api/payments/${fixture.paymentId}/confirm`, { orderId: fixture.order.orderId, reference });
  const easypaisa300 = async (waId: string, key: string, method: "EASYPAISA" | "JAZZCASH" = "EASYPAISA") => {
    const fixture = await createSyntheticPaymentReviewOrder(waId, key);
    // Synthetic Easypaisa order (non-payable fixture; no real account or funds). The database fixes the total from the tariff, so it is not forced to PKR 300.
    sqlite.prepare("UPDATE payments SET method=? WHERE id=?").run(method, fixture.paymentId);
    return fixture;
  };

  it("confirms with only the Transaction ID: PAID, leading zeros kept, audited as an attestation, reminders stopped, notice queued", async () => {
    await enableSyntheticPaymentMethod("EASYPAISA");
    const fixture = await easypaisa300("923001110101", "simple-a");
    const now = new Date().toISOString();
    sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES('simple-reminder','simple-reminder','WHATSAPP_ORDER_INTENT_STAGE',?,'{}','PENDING',0,?,?,?)").run(fixture.order.orderId, now, now, now);
    const response = await confirm(fixture, "000300123456");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, paymentStatus: "PAID" });
    expect(sqlite.prepare("SELECT customer_transaction_reference AS reference,review_state,approved_amount FROM payments WHERE id=?").get(fixture.paymentId)).toEqual({ reference: "000300123456", review_state: "APPROVED", approved_amount: fixture.amount });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(fixture.order.orderId)).toEqual({ state: "PAID", payment_status: "PAID" });
    expect(rows("audit_log WHERE action='PAYMENT_APPROVED'")).toBe(1);
    const attestation = JSON.parse((sqlite.prepare("SELECT metadata_json AS m FROM audit_log WHERE action='PAYMENT_ADMIN_ATTESTATION'").get() as { m: string }).m);
    expect(attestation).toMatchObject({ method: "EASYPAISA", amountPkr: fixture.amount, attestation: "ADMIN_CLICK_ATTESTATION", bankVerifiedByProvider: false });
    expect(attestation.settlementEvidenceRef).toMatch(/^AdminAttested:/);
    expect(JSON.stringify(attestation)).not.toContain("000300123456");
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE id='simple-reminder'").get()).toEqual({ status: "PERMANENT_FAILURE" });
    expect(rows("outbox_jobs WHERE kind='WHATSAPP_PAYMENT_CONFIRMED'")).toBe(1);
  });

  it.each([["en"], ["ur"]] as const)("queues the Payment Received notice in the customer's language (%s)", async (locale) => {
    await enableSyntheticPaymentMethod("EASYPAISA");
    const fixture = await easypaisa300("923001110102", `simple-${locale}`);
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.language',?) WHERE wa_id=?").run(locale, "923001110102");
    expect((await confirm(fixture, "000300777")).status).toBe(200);
    const job = sqlite.prepare("SELECT payload_json AS p FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_CONFIRMED'").get() as { p: string };
    expect(JSON.parse(job.p)).toMatchObject({ locale, amountPkr: fixture.amount });
  });

  it("refuses a missing, malformed or order-number Transaction ID without changing anything", async () => {
    await enableSyntheticPaymentMethod("EASYPAISA");
    const fixture = await easypaisa300("923001110103", "simple-b");
    const orderNumber = (sqlite.prepare("SELECT order_number AS n FROM orders WHERE id=?").get(fixture.order.orderId) as { n: string }).n;
    for (const reference of [undefined, "", "ab", "   ", "a".repeat(81), orderNumber, "bad ref!"]) {
      const response = await confirm(fixture, reference);
      expect([response.status, (await response.json() as { error: string }).error]).toEqual([400, "TRANSACTION_REFERENCE_INVALID"]);
    }
    expect(sqlite.prepare("SELECT customer_transaction_reference AS r,review_state FROM payments WHERE id=?").get(fixture.paymentId)).toEqual({ r: null, review_state: "REVIEW" });
    expect(rows("orders WHERE state='PAID'")).toBe(0);
  });

  it("rejects a duplicate Transaction ID on another order, in the same or another method, and saves nothing", async () => {
    await enableSyntheticPaymentMethod("EASYPAISA");
    await enableSyntheticPaymentMethod("JAZZCASH");
    const first = await easypaisa300("923001110104", "simple-c");
    const sameMethod = await easypaisa300("923001110105", "simple-d");
    const otherMethod = await easypaisa300("923001110106", "simple-e", "JAZZCASH");
    expect((await confirm(first, "000300555")).status).toBe(200);
    for (const fixture of [sameMethod, otherMethod]) {
      const response = await confirm(fixture, "000300555");
      expect([response.status, (await response.json() as { error: string }).error]).toEqual([409, "TRANSACTION_REFERENCE_DUPLICATE"]);
      expect(sqlite.prepare("SELECT customer_transaction_reference AS r,review_state FROM payments WHERE id=?").get(fixture.paymentId)).toEqual({ r: null, review_state: "REVIEW" });
    }
    expect(rows("orders WHERE state='PAID'")).toBe(1);
  });

  it("rejects an unverified receiving method, a wrong amount, a missing payment and a COD order", async () => {
    const unverified = await easypaisa300("923001110107", "simple-f");
    expect((await (await confirm(unverified, "000300888")).json() as { error: string }).error).toBe("PAYMENT_METHOD_NOT_VERIFIED");
    await enableSyntheticPaymentMethod("EASYPAISA");
    const wrong = await createSyntheticPaymentReviewOrder("923001110108", "simple-g");
    sqlite.prepare("UPDATE payments SET method='EASYPAISA' WHERE id=?").run(wrong.paymentId);
    sqlite.prepare("UPDATE payments SET expected_amount=expected_amount+1 WHERE id=?").run(wrong.paymentId);
    expect((await (await confirm(wrong, "000300889")).json() as { error: string }).error).toBe("PAYMENT_AMOUNT_MISMATCH");
    expect((await (await adminPost("/api/payments/no-such-payment/confirm", { orderId: "x", reference: "000300890" })).json() as { error: string }).error).toBe("PAYMENT_NOT_FOUND");
    const cod = await easypaisa300("923001110109", "simple-h");
    sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,status,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,created_at,updated_at) VALUES(?,175,125,300,'COLLECTION_PENDING','synthetic-policy','a','b',0,'synthetic','synthetic')").run(cod.order.orderId);
    expect((await (await confirm(cod, "000300891")).json() as { error: string }).error).toBe("COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION");
    expect(rows("orders WHERE state='PAID'")).toBe(0);
  });

  it("requires Admin Access and a CSRF token", async () => {
    await enableSyntheticPaymentMethod("EASYPAISA");
    const fixture = await easypaisa300("923001110110", "simple-i");
    const noAccess = await admin.fetch(new Request(`https://admin.example.test/api/payments/${fixture.paymentId}/confirm`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId: fixture.order.orderId, reference: "000300892" }) }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
    expect(noAccess.status).toBe(403);
    const noCsrf = await admin.fetch(new Request(`https://admin.example.test/api/payments/${fixture.paymentId}/confirm`, { method: "POST", headers: { "cf-access-authenticated-user-email": "admin@example.test", "content-type": "application/json" }, body: JSON.stringify({ orderId: fixture.order.orderId, reference: "000300892" }) }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
    expect(noCsrf.status).toBe(403);
    expect(rows("orders WHERE state='PAID'")).toBe(0);
  });

  it("confirms exactly once under concurrent clicks and treats a repeat as already paid", async () => {
    await enableSyntheticPaymentMethod("EASYPAISA");
    const fixture = await easypaisa300("923001110111", "simple-j");
    const results = await Promise.all([confirm(fixture, "000300999"), confirm(fixture, "000300999")]);
    expect(results.filter((response) => response.status === 200).length).toBeGreaterThanOrEqual(1);
    expect(rows("audit_log WHERE action='PAYMENT_APPROVED'")).toBe(1);
    expect(rows("outbox_jobs WHERE kind='WHATSAPP_PAYMENT_CONFIRMED'")).toBe(1);
    const repeat = await confirm(fixture, "000300999");
    expect(repeat.status).toBe(200);
    expect(rows("audit_log WHERE action='PAYMENT_APPROVED'")).toBe(1);
    expect(rows("outbox_jobs WHERE kind='WHATSAPP_PAYMENT_CONFIRMED'")).toBe(1);
  });

  it("keeps the old two-step endpoints and the bulk page compatible", async () => {
    await enableSyntheticPaymentMethod("JAZZCASH");
    const fixture = await createSyntheticPaymentReviewOrder("923001110112", "simple-k");
    const bulk = await (await adminPost("/api/payments/verify-received", { statementRef: "JazzCash-statement-2026-12-09", confirmation: "RECEIVED 1", items: [{ paymentId: fixture.paymentId, orderId: fixture.order.orderId, reference: "000400100", amountPkr: fixture.amount }] })).json() as { results: Array<{ ok: boolean }> };
    expect(bulk.results[0]!.ok).toBe(true);
  });
});

describe("Task056 reply cost and per-chat ordering", () => {
  afterEach(() => { chatTurnWaitMs = "300"; });

  it("keeps an ordinary typed reply within its D1 call budget", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en");
    sqlite.prepare("UPDATE whatsapp_conversations SET state='ADDRESS'").run();
    d1Log.length = 0;
    await inbound("123 Synthetic Street");
    expect(conversation()?.state).toBe("NEARBY");
    expect(d1Log.length).toBeLessThanOrEqual(37);
  });

  it("makes a later message wait for an earlier one still being handled", async () => {
    chatTurnWaitMs = "3000";
    await reachReview("en");
    sqlite.prepare("UPDATE whatsapp_conversations SET state='FULL_NAME'").run();
    let release: () => void = () => undefined;
    let reached: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const earlierIsSaving = new Promise<void>((resolve) => { reached = resolve; });
    beforeRun = async (sql) => {
      if (!sql.includes("WHERE whatsapp_conversations.state=?")) return;
      beforeRun = undefined;
      reached();
      await held;
    };
    const earlier = inbound("Synthetic Customer", "synthetic-order-first");
    await earlierIsSaving;
    const later = inbound("456 Synthetic Avenue", "synthetic-order-second");
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(conversation()?.state).toBe("FULL_NAME");
    release();
    await Promise.all([earlier, later]);
    expect(conversation()?.state).toBe("NEARBY");
    expect(conversation()?.data).toMatchObject({ fullName: "Synthetic Customer", deliveryAddress: "456 Synthetic Avenue" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_chat_turns").get()).toEqual({ count: 0 });
  });
});

describe("frozen V1 receipt hotfix", () => {
  it("allows a signed CTWA opening through the authenticated relay without device fields", async () => {
    const testRuntime = { ...(env() as unknown as Record<string, unknown>), DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", RECOVERY_MODE: "true", WHATSAPP_TEST_MODE: "true", WHATSAPP_TEST_RECIPIENT: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 1_000).toISOString(), WHATSAPP_TEST_RELAY_SECRET: relaySecret } as never;
    const opening = { from: sender, id: "synthetic-unattested-ctwa-opening", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Hello from the synthetic ad" }, referral: { ctwa_clid: "synthetic-unattested-click", source_type: "ad" } };
    injectSyntheticFreeEvidence = false;
    let response: Response;
    try { response = await relayCallback([opening], [], testRuntime as unknown as Record<string, unknown>); } finally { injectSyntheticFreeEvidence = true; }
    expect(response.status).toBe(200);
    expect(sends).toHaveLength(1);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ count: 1 });
    const conversationKey = await isolatedTestConversationKey(sender, relaySecret);
    if (!conversationKey) throw new Error("SYNTHETIC_TEST_CONVERSATION_KEY_MISSING");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(sender)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(conversationKey)).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events").get()).toEqual({ count: 0 });
  });

  it("keeps isolated CTWA test turns on the allowlisted bilingual path with no order, payment, or CAPI writes", async () => {
    const testRuntime = { ...(env() as unknown as Record<string, unknown>), DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", RECOVERY_MODE: "true", WHATSAPP_TEST_MODE: "true", WHATSAPP_TEST_RECIPIENT: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 1_000).toISOString(), WHATSAPP_TEST_RELAY_SECRET: relaySecret } as never;
    const conversationKey = await isolatedTestConversationKey(sender, relaySecret);
    if (!conversationKey) throw new Error("SYNTHETIC_TEST_CONVERSATION_KEY_MISSING");
    const opening = { from: sender, id: "synthetic-isolated-ctwa-opening", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Hello from the synthetic ad" }, referral: { ctwa_clid: "synthetic-isolated-click", source_type: "ad" } };
    expect((await callback([opening], [], testRuntime)).status).toBe(403);
    const openingResponse = await relayCallback([opening], [], testRuntime as unknown as Record<string, unknown>);
    expect(openingResponse.status).toBe(200);
    expect(sends).toHaveLength(1);
    expect(sends[0]!.to).toBe(sender);
    expect(buttonTitles()).toEqual(["English", "اردو"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(sender)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT state FROM whatsapp_conversations WHERE wa_id=?").get(conversationKey)).toEqual({ state: "NEW" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_lead_accounting WHERE recipient_hash=?").get(await whatsappIdentityHash(sender))).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events").get()).toEqual({ count: 0 });

    const responseSeconds = Math.floor(Date.now() / 1000);
    const expirySeconds = responseSeconds + 6 * 24 * 60 * 60;
    const sentFepStatus = { field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id: "synthetic-outbound-1", recipient_id: sender, status: "sent", timestamp: String(responseSeconds), conversation: { id: "synthetic-conversation-id", expiration_timestamp: String(expirySeconds), origin: { type: "referral_conversion" } } }] } };
    const deliveredFepStatus = { field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id: "synthetic-outbound-1", recipient_id: sender, status: "delivered", timestamp: String(Math.floor(Date.now() / 1000)), pricing: { pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" } }] } };
    expect((await relayCallback([], [sentFepStatus], testRuntime as unknown as Record<string, unknown>)).status).toBe(200);
    expect((await relayCallback([], [deliveredFepStatus], testRuntime as unknown as Record<string, unknown>)).status).toBe(200);
    const fepRow = sqlite.prepare("SELECT state_data FROM whatsapp_conversations WHERE wa_id=?").get(conversationKey) as { state_data: string | null } | undefined;
    if (!fepRow?.state_data) throw new Error("SYNTHETIC_FEP_STATE_MISSING");
    const fepState = JSON.parse(fepRow.state_data) as { freeMessagingEvidence: { fep: { platform?: string; expiryVerified: boolean; verifiedExpiresAt: string; firstBusinessResponseAt: string; conversationIdHash?: string }; pricing: { type: string; category: string; billable?: boolean } } };
    expect(fepState.freeMessagingEvidence.fep).toMatchObject({ expiryVerified: true, verifiedExpiresAt: new Date(expirySeconds * 1000).toISOString(), conversationIdHash: expect.any(String) });
    expect(fepState.freeMessagingEvidence.fep.platform).toBeUndefined();
    expect(fepState.freeMessagingEvidence.pricing).toMatchObject({ type: "free_entry_point", category: "REFERRAL_CONVERSION" });
    expect(fepState.freeMessagingEvidence.pricing.billable).toBeUndefined();
    expect(Date.parse(fepState.freeMessagingEvidence.fep.verifiedExpiresAt) - Date.parse(fepState.freeMessagingEvidence.fep.firstBusinessResponseAt)).toBe(6 * 24 * 60 * 60 * 1000);

    const chooseEnglish = { from: sender, id: "synthetic-isolated-language-en", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: "synthetic-outbound-1" }, interactive: tap("LANG_EN") };
    expect((await relayCallback([chooseEnglish], [], testRuntime as unknown as Record<string, unknown>)).status).toBe(200);
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").get("whatsapp_test_locale:synthetic-isolated-language-en")).toEqual({ status: "SENT", last_error: null });
    expect(visibleWhatsAppText(String((sends.at(-1)?.interactive as { body: { text: string } }).body.text))).toContain("No order or payment was created");
    const sendsAfterEnglish = sends.length;
    expect((await relayCallback([chooseEnglish], [], testRuntime as unknown as Record<string, unknown>)).status).toBe(200);
    expect(sends).toHaveLength(sendsAfterEnglish);

    const chooseUrdu = { from: sender, id: "synthetic-isolated-language-ur", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", interactive: tap("LANG_UR") };
    expect((await relayCallback([chooseUrdu], [], testRuntime as unknown as Record<string, unknown>)).status).toBe(200);
    expect(visibleWhatsAppText(String((sends.at(-1)?.interactive as { body: { text: string } }).body.text))).toContain("کوئی آرڈر یا ادائیگی نہیں بنائی گئی");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ count: 3 });

    const forgedConversationKey = `ISOLATED_TEST:${"f".repeat(64)}`;
    const wrongPayload = { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneId }, messages: [{ id: "synthetic-wrong-session", from: forgedConversationKey, type: "text", text: { body: "Synthetic wrong session" } }] } }] }] };
    const wrongRequest = await createSignedTestRelayRequest({ url: relayUrl, payload: wrongPayload, relaySecret, accessClientId: "synthetic-access-client-id", accessClientSecret: "synthetic-access-client-secret" });
    if (!wrongRequest) throw new Error("SYNTHETIC_WRONG_RELAY_REQUEST_MISSING");
    expect((await api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: wrongRequest.init.headers, body: String(wrongRequest.init.body) }), testRuntime)).status).toBe(403);
    expect(sends).toHaveLength(3);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(sender)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(conversationKey)).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events").get()).toEqual({ count: 0 });
  });

  it("checks billing blocks against the real provider recipient while keeping conversation state in the synthetic namespace", async () => {
    const testRuntime = { ...(env() as unknown as Record<string, unknown>), DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", RECOVERY_MODE: "true", WHATSAPP_TEST_MODE: "true", WHATSAPP_TEST_RECIPIENT: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 1_000).toISOString(), WHATSAPP_TEST_RELAY_SECRET: relaySecret } as never;
    const recipientHash = await whatsappIdentityHash(sender);
    const incidentHash = "a".repeat(64);
    const now = new Date().toISOString();
    sqlite.prepare("INSERT INTO whatsapp_billing_incidents(provider_message_hash,recipient_hash,category_hash,evidence_hash,detected_at,status) VALUES(?,?,?,?,?,'ACTIVE')").run(incidentHash, recipientHash, "b".repeat(64), "c".repeat(64), now);
    sqlite.prepare("INSERT INTO whatsapp_send_blocks(recipient_hash,incident_provider_message_hash,status,created_at) VALUES(?,?,'ACTIVE',?)").run(recipientHash, incidentHash, now);
    const opening = { from: sender, id: "synthetic-blocked-ctwa-opening", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Synthetic greeting" }, referral: { ctwa_clid: "synthetic-blocked-click", source_type: "ad" } };
    const response = await relayCallback([opening], [], testRuntime as unknown as Record<string, unknown>);
    expect(response.status).toBe(200);
    expect(sends).toHaveLength(0);
    const conversationKey = await isolatedTestConversationKey(sender, relaySecret);
    if (!conversationKey) throw new Error("SYNTHETIC_TEST_CONVERSATION_KEY_MISSING");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(sender)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(conversationKey)).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").get("welcome_reply:synthetic-blocked-ctwa-opening")).toMatchObject({ status: "PERMANENT_FAILURE", last_error: "FREE_MESSAGE_BLOCKED:UNEXPECTED_BILLABLE_MESSAGE_PAUSE" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events").get()).toEqual({ count: 0 });
  });

  it("lets the free ad opening reply through an active WABA-wide billing pause and leaves the pause in place", async () => {
    const testRuntime = { ...(env() as unknown as Record<string, unknown>), DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", RECOVERY_MODE: "true", WHATSAPP_TEST_MODE: "true", WHATSAPP_TEST_RECIPIENT: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 1_000).toISOString(), WHATSAPP_TEST_RELAY_SECRET: relaySecret } as never;
    const incidentHash = "d".repeat(64);
    const now = new Date().toISOString();
    sqlite.prepare("INSERT INTO whatsapp_billing_incidents(provider_message_hash,recipient_hash,category_hash,evidence_hash,detected_at,status) VALUES(?,NULL,?,?,?,'ACTIVE')").run(incidentHash, "e".repeat(64), "f".repeat(64), now);
    sqlite.prepare("INSERT INTO whatsapp_system_send_pauses(pause_key,incident_provider_message_hash,reason_code,status,created_at) VALUES('WABA_GLOBAL',?,'CONFIRMED_BILLABLE_DELIVERY_REQUIRES_OWNER_REVIEW','ACTIVE',?)").run(incidentHash, now);
    const opening = { from: sender, id: "synthetic-global-pause-opening", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Synthetic greeting" }, referral: { ctwa_clid: "synthetic-global-pause-click", source_type: "ad" } };
    const response = await relayCallback([opening], [], testRuntime as unknown as Record<string, unknown>);
    expect(response.status).toBe(200);
    expect(sends).toHaveLength(1);
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").get("welcome_reply:synthetic-global-pause-opening")).not.toMatchObject({ last_error: "FREE_MESSAGE_BLOCKED:GLOBAL_BILLING_INCIDENT_PAUSE" });
    expect(sqlite.prepare("SELECT status FROM whatsapp_system_send_pauses WHERE pause_key='WABA_GLOBAL'").get()).toEqual({ status: "ACTIVE" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments").get()).toEqual({ count: 0 });
  });

  it("uses only signed referral evidence when device fields are absent in production", async () => {
    const id="synthetic-ctwa-opening-response";
    const timestamp=String(Math.floor(Date.now()/1000));
    const message={from:sender,id,timestamp,type:"text",text:{body:"Hello"},referral:{ctwa_clid:"synthetic-ctwa-click-id",source_type:"ad"}};
    injectSyntheticFreeEvidence=false;
    let response: Response;
    try { response=await callback([message]); } finally { injectSyntheticFreeEvidence=true; }
    expect(response.status).toBe(200);
    expect(sends).toHaveLength(1);
    const stateRow=sqlite.prepare("SELECT state_data FROM whatsapp_conversations WHERE wa_id=?").get(sender) as {state_data:string};
    const state=JSON.parse(stateRow.state_data) as {freeMessagingEvidence:{openingResponse:Record<string,unknown>;fep?:unknown;pricing?:unknown}};
    expect(state.freeMessagingEvidence?.openingResponse).toMatchObject({sourceType:"CTWA_AD",policyVerified:true,clickIdHash:expect.any(String)});
    expect(state.freeMessagingEvidence.openingResponse.platform).toBeUndefined();
    expect(state.freeMessagingEvidence.openingResponse.mobileOriginAttestation).toBeUndefined();
    expect(state.freeMessagingEvidence?.fep).toBeUndefined();
    expect(state.freeMessagingEvidence?.pricing).toBeUndefined();
  });

  it("compares legacy b426 service-window attempts with candidate coverage on identical sanitized lead fixtures", async () => {
    const now = new Date();
    const leadMessages = Array.from({ length: 8 }, (_, index) => ({
      from: String(923000000001 + (index === 6 ? 0 : index)),
      id: `synthetic-coverage-${index + 1}`,
      timestamp: String(Math.floor(now.getTime() / 1000)),
      type: "text",
      text: { body: "START" },
      ...(index < 5 ? { referral: { ctwa_clid: `synthetic-click-${index + 1}`, source_type: "ad" } } : {})
    }));
    const returningWithoutProof=leadMessages[7];
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at) VALUES('synthetic-returning-no-proof',?,'LANGUAGE',?,'synthetic-prior-no-proof',?,?,?)")
      .run(returningWithoutProof.from,JSON.stringify({language:"en"}),new Date(now.getTime()-5*60_000).toISOString(),now.toISOString(),now.toISOString());
    const legacyAttempts = leadMessages.filter((message) => isInsideWhatsAppServiceWindow(new Date(Number(message.timestamp) * 1000).toISOString())).length;
    expect(legacyAttempts).toBe(8);

    const originalBatch=db.batch;
    let batchQueue=Promise.resolve();
    db.batch=(async (statements:Parameters<typeof db.batch>[0])=>{
      const next=batchQueue.then(()=>originalBatch(statements));
      batchQueue=next.then(()=>undefined,()=>undefined);
      return next;
    }) as typeof db.batch;
    injectSyntheticFreeEvidence=false;
    try {
      const concurrentOpenings=await Promise.all(leadMessages.slice(0,5).map((message)=>callback([message])));
      expect(concurrentOpenings.every((response)=>response.status===200)).toBe(true);
      const firstReply=sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE kind='LANGUAGE_SELECTION' AND idempotency_key IN (?,?) AND provider_message_id IS NOT NULL").get(`welcome_reply:${leadMessages[0].id}`,`conversation_reply:${leadMessages[0].id}`) as {provider_message_id:string};
      const responseSeconds=Math.floor(now.getTime()/1000);
      const expirySeconds=responseSeconds+6*24*60*60;
      const sentStatus={field:"messages",value:{metadata:{phone_number_id:phoneId},statuses:[{id:firstReply.provider_message_id,recipient_id:leadMessages[0].from,status:"sent",timestamp:String(responseSeconds),conversation:{id:"synthetic-existing-conversation",expiration_timestamp:String(expirySeconds),origin:{type:"referral_conversion"}}}]}};
      const deliveredStatus={field:"messages",value:{metadata:{phone_number_id:phoneId},statuses:[{id:firstReply.provider_message_id,recipient_id:leadMessages[0].from,status:"delivered",timestamp:String(Math.floor(Date.now()/1000)),pricing:{pricing_model:"PMP",type:"free_entry_point",category:"referral_conversion"}}]}};
      expect((await callback([], [sentStatus,deliveredStatus])).status).toBe(200);
      const priorConversation=sqlite.prepare("SELECT state_data FROM whatsapp_conversations WHERE wa_id=?").get(leadMessages[0].from) as {state_data:string};
      expect(JSON.parse(priorConversation.state_data).freeMessagingEvidence.fep).toMatchObject({sourceType:"CTWA_AD",expiryVerified:true,verifiedExpiresAt:new Date(expirySeconds*1000).toISOString()});
      const storedPricing=JSON.parse(priorConversation.state_data).freeMessagingEvidence.pricing;
      expect(storedPricing).toMatchObject({verified:true,basis:"FEP",type:"free_entry_point",category:"REFERRAL_CONVERSION",pricingModel:"PMP",form:"FREEFORM",messageCategory:"SERVICE"});
      expect(storedPricing.billable).toBeUndefined();
      expect(Date.parse(storedPricing.observedAt)).toBeLessThanOrEqual(Date.now());
      expect(Date.parse(storedPricing.verifiedAt)).toBeLessThanOrEqual(Date.now());
      expect(Date.parse(storedPricing.validUntil)).toBeGreaterThan(Date.now()+60_000);
      expect(await evaluateStoredFreeWhatsAppOutbound(db,leadMessages[0].from,"en")).toMatchObject({eligible:true,basis:"FEP"});
      expect((await callback([leadMessages[5]])).status).toBe(200);
      expect(sends).toHaveLength(5);
      expect(await evaluateStoredFreeWhatsAppOutbound(db,leadMessages[0].from,"en")).toMatchObject({eligible:true,basis:"FEP"});
      expect((await callback([leadMessages[6]])).status).toBe(200);
      const returningHash=await whatsappIdentityHash(leadMessages[6].id);
      expect(sqlite.prepare("SELECT outcome,reason_code FROM whatsapp_lead_accounting WHERE inbound_event_hash=?").get(returningHash)).toEqual({outcome:"RESPONSE_ACCEPTED",reason_code:"RESPONSE_ACCEPTED"});
      expect((await callback([leadMessages[7]])).status).toBe(200);
      expect(sends).toHaveLength(6);
    }
    finally { injectSyntheticFreeEvidence=true; db.batch=originalBatch; }
    expect(sends).toHaveLength(6);
    // The b426ba47 Worker (source commit 901f3f6) attempted the same CSW-open welcome path without a free-pricing gate.
    expect(sqlite.prepare(`SELECT COUNT(*) AS received,SUM(eligible) AS eligible,SUM(attempted) AS attempted,SUM(accepted) AS accepted,
      SUM(delivered) AS delivered,SUM(read) AS read,SUM(outcome LIKE 'SUPPRESSED%') AS suppressed,SUM(outcome LIKE 'UNRESOLVED%') AS unresolved
      FROM whatsapp_lead_accounting`).get()).toEqual({ received: 8, eligible: 6, attempted: 6, accepted: 6, delivered: 1, read: 0, suppressed: 0, unresolved: 2 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_lead_accounting WHERE outcome='UNRESOLVED_FREE_ELIGIBILITY' AND reason_code='FREE_BILLING_UNKNOWN_OR_MISMATCHED'").get()).toEqual({ count: 2 });

    injectSyntheticFreeEvidence=false;
    try { await callback([leadMessages[0]]); }
    finally { injectSyntheticFreeEvidence=true; }
    expect(sends).toHaveLength(6);
    const replies = sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE kind='LANGUAGE_SELECTION' AND provider_message_id IS NOT NULL ORDER BY created_at,id").all() as Array<{ provider_message_id: string }>;
    expect(replies).toHaveLength(6);
    expect(new Set(replies.map(({ provider_message_id }) => provider_message_id)).size).toBe(6);
    const statusCallback=await callback([], [{ field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: replies.map(({ provider_message_id }, index) => ({ id: provider_message_id, recipient_id: leadMessages[index].from, status: index < 2 ? "read" : "delivered", timestamp: String(Math.floor(Date.now() / 1000)) })) } }]);
    expect(statusCallback.status).toBe(200);
    expect(await statusCallback.json()).toMatchObject({ eventCount: 5 });
    expect(sqlite.prepare("SELECT status,COUNT(*) AS count FROM outbound_messages WHERE kind='LANGUAGE_SELECTION' AND provider_message_id IS NOT NULL GROUP BY status").all()).toEqual([{ status: "DELIVERED", count: 4 }, { status: "READ", count: 2 }]);
    expect(sqlite.prepare("SELECT SUM(accepted) AS accepted,SUM(delivered) AS delivered,SUM(read) AS read FROM whatsapp_lead_accounting").get()).toEqual({ accepted: 6, delivered: 6, read: 2 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE status IN ('RESPONSE_DELIVERED','RESPONSE_READ') AND event_type<>'STATUS'").get()).toEqual({ count: 6 });
    expect(sqlite.prepare("SELECT COUNT(*) AS responses FROM whatsapp_lead_responses").get()).toEqual({ responses: 6 });
    expect(sqlite.prepare("SELECT COUNT(*) AS duplicate_leads FROM (SELECT inbound_event_hash FROM whatsapp_lead_responses GROUP BY inbound_event_hash HAVING COUNT(*)>1)").get()).toEqual({ duplicate_leads: 0 });
  });

  it.each(["en", "ur"] as const)("keeps CONTACT for invalid mobile input and normalizes a valid hyphenated number (%s)", async (language) => {
    await inbound("START");
    await inbound(tap(language === "ur" ? "LANG_UR" : "LANG_EN"));
    await inbound(tap("CONTINUE_ORDER"));
    await inbound(tap("SEEDS_ONLY"));
    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City"]) await inbound(value);
    await inbound("0300 1234567");
    expect(conversation()?.state).toBe("CONTACT");
    expect(body()).toContain("03XX");
    await inbound("0300-1234567");
    expect(conversation()).toMatchObject({ state: "REVIEW", data: { contactNumber: "03001234567" } });
  });

  it("attaches a new inbound image to the sender's only eligible payment when the webhook creates a NEW conversation", async () => {
    const idempotencyKey="gfs206-v1-new-conversation-receipt";
    const order=await persistFlowSubmission(db,{fullName:"NON-PAYABLE Synthetic",deliveryAddress:"SYNTHETIC GFS206 RECEIPT TEST",nearbyPlace:"SYNTHETIC ONLY",city:"Synthetic City",contactNumber:"03001234567",productCode:"FREE_5_PACK_VEGETABLE_SEEDS",province:"Synthetic Province",fertilizerSelected:false},undefined,idempotencyKey,sender);
    if(!order.quote)throw new Error("SYNTHETIC_QUOTE_MISSING");
    const payment=sqlite.prepare("SELECT id FROM payments WHERE order_id=?").get(order.orderId) as {id:string};
    sqlite.prepare("UPDATE orders SET state='PAYMENT_PENDING',payment_status='PENDING' WHERE id=?").run(order.orderId);
    sqlite.prepare("UPDATE payments SET method='JAZZCASH',review_state='PENDING',customer_transaction_reference=NULL,expected_amount=? WHERE id=?").run(order.quote.totalPayablePkr,payment.id);
    expect(conversation(sender)).toBeUndefined();
    const sendFetch=globalThis.fetch;
    vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init:RequestInit={})=>{
      const url=String(input);
      if(url.includes("synthetic-v1-media-id"))return Response.json({url:"https://synthetic-media.test/receipt.png",mime_type:"image/png",file_size:3});
      if(url==="https://synthetic-media.test/receipt.png")return new Response(new Uint8Array([1,2,3]),{headers:{"content-type":"image/png"}});
      return sendFetch(input,init);
    }));

    const response=await callback([{from:sender,id:"synthetic-v1-image-event",timestamp:String(Math.floor(Date.now()/1000)),type:"image",image:{id:"synthetic-v1-media-id",mime_type:"image/png"}}]);

    expect(response.status).toBe(200);
    expect(conversation(sender)).toMatchObject({state:"PAYMENT_REFERENCE",data:{orderId:order.orderId,orderNumber:order.orderNumber}});
    expect(sqlite.prepare("SELECT order_id,payment_id FROM payment_receipts WHERE provider_media_id='synthetic-v1-media-id'").get()).toEqual({order_id:order.orderId,payment_id:payment.id});
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(order.orderId)).toEqual({state:"PAYMENT_REVIEW",payment_status:"PENDING"});
    expect(sqlite.prepare("SELECT review_state,customer_transaction_reference FROM payments WHERE id=?").get(payment.id)).toEqual({review_state:"REVIEW",customer_transaction_reference:null});
    expect(receiptPuts).toBe(1);
    const audit=sqlite.prepare("SELECT correlation_id,metadata_json FROM audit_log WHERE action='RECEIPT_SUBMITTED' AND entity_id=?").get(payment.id) as {correlation_id:string;metadata_json:string};
    expect(audit.metadata_json).toContain('"associationEvidence":"UNIQUE_SENDER_PAYMENT"');
    expect(audit.metadata_json).not.toContain("synthetic-v1-media-id");
    expect(audit.metadata_json).not.toContain("synthetic-v1-image-event");
  });

  it("accepts a supported image document replying to an unrelated message and deduplicates the media id", async () => {
    const { order } = await pendingPaymentFixture("JAZZCASH", "en");
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes("synthetic-document-media")) return Response.json({ url: "https://synthetic-media.test/document.jpg", mime_type: "image/jpeg", file_size: 3 });
      if (url === "https://synthetic-media.test/document.jpg") return new Response(new Uint8Array([9, 8, 7]), { headers: { "content-type": "image/jpeg" } });
      return originalFetch(input, init);
    }));
    const document = { from: sender, id: "synthetic-document-event", timestamp: String(Math.floor(Date.now()/1000)), type: "document", document: { id: "synthetic-document-media", mime_type: "image/jpeg" }, context: { id: "synthetic-unrelated-chat-message" } };
    expect((await callback([document])).status).toBe(200);
    expect(sqlite.prepare("SELECT order_id,mime_type FROM payment_receipts WHERE provider_media_id=?").get("synthetic-document-media")).toEqual({ order_id: order.orderId, mime_type: "image/jpeg" });
    const audit = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='RECEIPT_SUBMITTED' AND entity_id=(SELECT id FROM payments WHERE order_id=?)").get(order.orderId) as { metadata_json: string };
    expect(audit.metadata_json).toContain('"associationEvidence":"UNMATCHED_REPLY_UNIQUE_SENDER_PAYMENT"');
    const sendsAfterReceipt = sends.length;
    // Whether a repeat is older than the chat depends on its provider timestamp. State it, so the clock second cannot.
    const repeat = { ...document, id: "synthetic-document-duplicate-event", timestamp: String(Number(document.timestamp) - 60) };
    expect((await callback([repeat])).status).toBe(200);
    expect(sends).toHaveLength(sendsAfterReceipt);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(order.orderId)).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(order.orderId)).toEqual({ state: "PAYMENT_REVIEW", payment_status: "PENDING" });
  });

  it.each(["en", "ur"] as const)("accepts an exact payment reply for a customer with no stored Meta wa_id and sends the %s review acknowledgement once", async (language) => {
    const waId="923000000001",idempotencyKey=`gfs208-missing-wa-id-${language}`,paymentMessageId=`synthetic-payment-message-${language}`;
    const order=await persistFlowSubmission(db,{fullName:"NON-PAYABLE Synthetic",deliveryAddress:`SYNTHETIC ${idempotencyKey}`,nearbyPlace:"SYNTHETIC ONLY",city:"Synthetic City",contactNumber:"03000000001",productCode:"FREE_5_PACK_VEGETABLE_SEEDS",province:"Synthetic Province",fertilizerSelected:false},undefined,idempotencyKey,waId);
    if(!order.quote)throw new Error("SYNTHETIC_QUOTE_MISSING");
    const payment=sqlite.prepare("SELECT id FROM payments WHERE order_id=?").get(order.orderId) as {id:string};
    sqlite.prepare("UPDATE customers SET wa_id=NULL,whatsapp_number=?,normalized_whatsapp_number=NULL WHERE id=?").run(waId,order.customerId);
    sqlite.prepare("UPDATE orders SET state='PAYMENT_PENDING',payment_status='PENDING' WHERE id=?").run(order.orderId);
    sqlite.prepare("UPDATE payments SET method='EASYPAISA',review_state='PENDING',expected_amount=? WHERE id=?").run(order.quote.totalPayablePkr,payment.id);
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,customer_id,kind,provider_message_id,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(`outbound-${idempotencyKey}`,idempotencyKey,order.orderId,order.customerId,"WHATSAPP_PAYMENT_TEXT",paymentMessageId,"SENT",1,new Date().toISOString(),new Date().toISOString());
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(`conversation-${idempotencyKey}`,waId,"PAYMENT_PENDING",JSON.stringify({language,orderId:order.orderId,orderNumber:order.orderNumber}),new Date().toISOString(),new Date().toISOString());
    const sendFetch=globalThis.fetch;
    vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init:RequestInit={})=>{
      const url=String(input);
      if(url.includes("synthetic-wamid-media-id")||url.includes("synthetic-unassociated-media-id"))return Response.json({url:"https://synthetic-media.test/non-payment.png",mime_type:"image/png",file_size:4});
      if(url==="https://synthetic-media.test/non-payment.png")return new Response(new Uint8Array([0x89,0x50,0x4e,0x47]),{headers:{"content-type":"image/png"}});
      return sendFetch(input,init);
    }));
    const image={from:waId,id:`synthetic-image-event-${language}`,timestamp:String(Math.floor(Date.now()/1000)),type:"image",image:{id:`synthetic-wamid-media-id-${language}`,mime_type:"image/png"},context:{id:paymentMessageId}};

    expect((await callback([image])).status).toBe(200);
    expect(body()).toBe(language === "ur" ? `آرڈر ${order.orderNumber} کی رسید موصول ہو گئی۔ ادائیگی ایڈمن کے جائزے میں ہے۔ تصدیق کے بعد اطلاع دی جائے گی۔` : `Receipt received for order ${order.orderNumber}. Your payment is under Admin review. We will notify you after verification.`);
    expect(sqlite.prepare("SELECT order_id,payment_id FROM payment_receipts WHERE provider_media_id=?").get(`synthetic-wamid-media-id-${language}`)).toEqual({order_id:order.orderId,payment_id:payment.id});
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(order.orderId)).toEqual({state:"PAYMENT_REVIEW",payment_status:"PENDING"});
    expect(sqlite.prepare("SELECT review_state FROM payments WHERE id=?").get(payment.id)).toEqual({review_state:"REVIEW"});
    expect(receiptPuts).toBe(1);
    const outboundCount=sends.length;
    expect((await callback([image])).status).toBe(200);
    expect(sends).toHaveLength(outboundCount);
    expect(receiptPuts).toBe(1);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(order.orderId)).toEqual({count:1});
    const audit=sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='RECEIPT_SUBMITTED' AND entity_id=?").get(payment.id) as {metadata_json:string};
    expect(audit.metadata_json).toContain('"associationEvidence":"PAYMENT_REPLY_WAMID"');
    expect(audit.metadata_json).not.toContain(paymentMessageId);

    const ambiguousOrder=await persistFlowSubmission(db,{fullName:"NON-PAYABLE Synthetic",deliveryAddress:`SYNTHETIC ${idempotencyKey} SECOND`,nearbyPlace:"SYNTHETIC ONLY",city:"Synthetic City",contactNumber:"03000000001",productCode:"FREE_5_PACK_VEGETABLE_SEEDS",province:"Synthetic Province",fertilizerSelected:false},undefined,`${idempotencyKey}-second`,waId);
    if(!ambiguousOrder.quote)throw new Error("SYNTHETIC_SECOND_QUOTE_MISSING");
    const secondPayment=sqlite.prepare("SELECT id FROM payments WHERE order_id=?").get(ambiguousOrder.orderId) as {id:string};
    sqlite.prepare("UPDATE customers SET wa_id=NULL,whatsapp_number=?,normalized_whatsapp_number=NULL WHERE id=?").run(waId,ambiguousOrder.customerId);
    sqlite.prepare("UPDATE orders SET state='PAYMENT_PENDING',payment_status='PENDING' WHERE id=?").run(ambiguousOrder.orderId);
    sqlite.prepare("UPDATE payments SET review_state='PENDING' WHERE id=?").run(secondPayment.id);
    const unassociatedImage={from:waId,id:`synthetic-ambiguous-image-event-${language}`,timestamp:String(Math.floor(Date.now()/1000)),type:"image",image:{id:`synthetic-unassociated-media-id-${language}`,mime_type:"image/png"}};
    expect((await callback([unassociatedImage])).status).toBe(200);
    // Owner (2026-12-30): with several unpaid orders the file goes to the order this chat is paying; no order number is asked.
    expect(sends).toHaveLength(outboundCount + 1);
    expect(body()).not.toMatch(/order number it is for|کا نمبر لکھ کر/);
    expect(receiptPuts).toBe(2);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM unmatched_payment_receipts").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(order.orderId)).toEqual({ count: 2 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(ambiguousOrder.orderId)).toEqual({ count: 0 });

    // With no order on the chat, the newest payable order receives it.
    sqlite.prepare("UPDATE orders SET created_at='2099-01-01T00:00:00.000Z' WHERE id=?").run(ambiguousOrder.orderId);
    sqlite.prepare("UPDATE payments SET method='JAZZCASH' WHERE id=?").run(secondPayment.id);
    sqlite.prepare("DELETE FROM whatsapp_conversations WHERE wa_id=?").run(waId);
    const later = { ...unassociatedImage, id: `synthetic-newest-image-event-${language}`, image: { id: `synthetic-unassociated-media-id-newest-${language}`, mime_type: "image/png" } };
    const beforeNewest = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes("media-id-newest")) return Response.json({ url: "https://synthetic-media.test/newest.png", mime_type: "image/png", file_size: 5 });
      if (url === "https://synthetic-media.test/newest.png") return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]), { headers: { "content-type": "image/png" } });
      return beforeNewest(input, init);
    }));
    expect((await callback([later])).status).toBe(200);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(ambiguousOrder.orderId)).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT payment_status FROM orders WHERE id=?").get(ambiguousOrder.orderId)).toEqual({ payment_status: "PENDING" });
    sqlite.prepare("UPDATE customers SET wa_id=? WHERE id=?").run(waId,order.customerId);
    // START while the receipt is under review answers with the order's status, not "choose an option".
    expect((await callback([{from:waId,id:`synthetic-start-in-review-${language}`,timestamp:String(Math.floor(Date.now()/1000)),type:"text",text:{body:"START"}}])).status).toBe(200);
    expect(body()).toContain(order.orderNumber);
    expect(body()).not.toContain(language === "ur" ? "دیے گئے اختیارات" : "listed options");
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(order.orderId)).toEqual({state:"PAYMENT_REVIEW"});
  });
});

describe("GFS-221 additive V1-compatible COD path", () => {
  it("creates only the bounded +15/+210 recovery stages for a new no-method order", async () => {
    const base = new Date(Date.now() - 16 * 60_000);
    const order = await persistFlowSubmission(db, { fullName: "NON-PAYABLE Synthetic", deliveryAddress: "SYNTHETIC RECOVERY", nearbyPlace: "SYNTHETIC ONLY", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false }, undefined, "SYNTHETIC-PAYMENT-CHOICE-RECOVERY", sender);
    const payment = sqlite.prepare("SELECT id FROM payments WHERE order_id=?").get(order.orderId) as { id: string };
    sqlite.prepare("UPDATE orders SET created_at=?,state='DETAILS_COMPLETED',payment_status='PENDING' WHERE id=?").run(base.toISOString(), order.orderId);
    sqlite.prepare("UPDATE payments SET method=NULL,review_state='PENDING' WHERE id=?").run(payment.id);
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("synthetic-recovery-conversation", sender, "PAYMENT_METHOD", JSON.stringify({ language: "en", orderId: order.orderId, orderNumber: order.orderNumber }), "synthetic-recovery-inbound", base.toISOString(), base.toISOString(), base.toISOString());
    const first = await enqueueDuePaymentChoiceRecoveryStages(db, new Date(base.getTime() + 16 * 60_000), true, new Date(base.getTime() - 60_000).toISOString());
    expect(first.queued).toBe(1);
    expect(sqlite.prepare("SELECT stage_minutes,status FROM payment_choice_recovery_stages WHERE order_id=? ORDER BY stage_minutes").all(order.orderId)).toEqual([{ stage_minutes: 15, status: "QUEUED" }, { stage_minutes: 210, status: "PENDING" }]);
    const second = await enqueueDuePaymentChoiceRecoveryStages(db, new Date(base.getTime() + 211 * 60_000), true, new Date(base.getTime() - 60_000).toISOString());
    expect(second.queued).toBe(1);
    expect(sqlite.prepare("SELECT stage_minutes,status FROM payment_choice_recovery_stages WHERE order_id=? ORDER BY stage_minutes").all(order.orderId)).toEqual([{ stage_minutes: 15, status: "QUEUED" }, { stage_minutes: 210, status: "QUEUED" }]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND entity_id=?").get(order.orderId)).toEqual({ count: 2 });
  });

  it("reconciles recovery stage delivery from the order-linked provider status", async () => {
    const order = await persistFlowSubmission(db, { fullName: "NON-PAYABLE Synthetic", deliveryAddress: "SYNTHETIC DELIVERY SYNC", nearbyPlace: "SYNTHETIC ONLY", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false }, undefined, "SYNTHETIC-RECOVERY-DELIVERY-SYNC", sender);
    const now = new Date().toISOString();
    sqlite.prepare("INSERT INTO payment_choice_recovery_stages(order_id,stage_minutes,status,due_at,locale,outbound_idempotency_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(order.orderId, 15, "SENT", now, "en", "payment-choice-recovery:synthetic:15", now, now);
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,kind,provider_message_id,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run("synthetic-recovery-outbound", "payment-choice-recovery:synthetic:15", order.orderId, "PAYMENT_CHOICE_RECOVERY", "synthetic-provider-wamid", "READ", 0, now, now);
    await syncPaymentReminderDeliveryStatuses(db);
    expect(sqlite.prepare("SELECT status,last_error FROM payment_choice_recovery_stages WHERE order_id=? AND stage_minutes=15").get(order.orderId)).toEqual({ status: "READ", last_error: null });
  });

  it("keeps the +15 and +210 recovery copy distinct in both locales and renders only approved values", async () => {
    const values = { orderNumber: "SYNTHETIC-302", amount: 500, deliveryFee: 250, codFee: 125 };
    const firstEn = await paymentChoiceRecoveryCopy(db, 15, "en", values);
    const finalEn = await paymentChoiceRecoveryCopy(db, 210, "en", values);
    const finalUr = await paymentChoiceRecoveryCopy(db, 210, "ur", values);
    const noCod = await paymentChoiceRecoveryCopy(db, 210, "en", { orderNumber: "SYNTHETIC-302", amount: 500, deliveryFee: 250 });
    expect(firstEn.text).toContain("Your Free Seeds Order Is Almost Ready");
    expect(finalEn.text).toContain("Your Free Seeds Order Is Still Awaiting Your Choice");
    expect(finalEn.text).toContain("PKR 125");
    expect(finalUr.text).toContain("آپ کے مفت بیجوں کے آرڈر");
    expect(noCod.text).not.toContain("COD adds");
    expect(firstEn.text).not.toBe(finalEn.text);
    expect(firstEn.text).not.toContain("{orderNumber}");
    expect(defaultPaymentChoiceRecoveryCopy(15, "en")).toContain("{deliveryFee}");
  });

  // GFS-VISUAL-CHECKOUT-001 (Task118). The header image is the only difference: text, buttons, action IDs and consent are unchanged.
  it.each(["en", "ur"] as const)("visual checkout: renderer unavailable falls back to the approved text and native buttons (%s)", async (locale) => {
    await enableAuditedCodPolicy(); await enableSyntheticPaymentMethod(); codEnabled = true; codRolloutMode = "PUBLIC"; visualOn = true;
    await reachReview(locale);
    expect(sends.at(-1)).toMatchObject({ interactive: { type: "button", action: { buttons: [{ reply: { id: "CONFIRM_ORDER" } }] } } });
    expect((sends.at(-1)!.interactive as { header?: unknown }).header).toBeUndefined();
    await inbound(tap("CONFIRM_ORDER"));
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    expect((sends.at(-1)!.interactive as { header?: unknown }).header).toBeUndefined();
  });
  it.each(["en", "ur"] as const)("Task121: OFFER and ORDER SUMMARY carry no image; only PAYMENT OPTIONS carries the rendered card (%s)", async (locale) => {
    const { prepareLabelRenderer } = await import("../apps/api/src/label-render");
    await prepareLabelRenderer(readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm"));
    await enableAuditedCodPolicy(); await enableSyntheticPaymentMethod(); codEnabled = true; codRolloutMode = "PUBLIC";
    visualOn = true;
    const seen: Array<{ screen: string; header: boolean; body: string; buttons: string[] }> = [];
    const snap = (screen: string) => { const interactive = sends.at(-1)!.interactive as { header?: { type?: string; image?: { id?: string } }; body: { text: string }; action: { buttons?: Array<{ reply: { id: string } }> } }; seen.push({ screen, header: interactive.header?.type === "image" && Boolean(interactive.header.image?.id), body: interactive.body.text, buttons: (interactive.action.buttons ?? []).map((button) => button.reply.id) }); };
    await inbound("START"); await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN")); snap("OFFER");
    await inbound(tap("CONTINUE_ORDER")); await inbound(tap("SEEDS_ONLY"));
    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await inbound(value);
    snap("SUMMARY");
    await inbound(tap("CONFIRM_ORDER")); snap("PAYMENT");
    expect(seen.map((item) => item.screen)).toEqual(["OFFER", "SUMMARY", "PAYMENT"]);
    expect(seen.map((item) => item.header)).toEqual([false, false, true]);
    expect(seen[0]!.buttons).toEqual(["CONTINUE_ORDER"]);
    expect(seen[1]!.buttons).toEqual(["CONFIRM_ORDER"]);
    expect(seen[2]!.buttons).toEqual(["ADVANCE_PAYMENT", "COD"]);
    // Task144: the card carries the payment details; the text keeps only the order reference and the buttons keep the amounts.
    expect(visibleWhatsAppText(seen[2]!.body).trim()).toMatch(locale === "ur" ? /^آرڈر: FS-[A-Z0-9-]+$/ : /^Order: FS-[A-Z0-9-]+$/);
    expect(seen[2]!.body).not.toMatch(/Rs\.|روپے|125/);
    expect(buttonTitles()).toEqual(locale === "ur" ? ["ایڈوانس 125 روپے", "COD 250 روپے"] : ["Pay Advance Rs.125", "Pay COD Rs.250"]);
  });

  it.each([["tester", true], ["unset", false], ["other", false]] as const)("visual checkout: TESTER_ONLY gives the payment card only to the configured tester (%s)", async (who, expected) => {
    const { prepareLabelRenderer } = await import("../apps/api/src/label-render");
    await prepareLabelRenderer(readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm"));
    await enableAuditedCodPolicy(); await enableSyntheticPaymentMethod(); codEnabled = true; codRolloutMode = "PUBLIC";
    visualOn = "TESTER_ONLY";
    const header = () => (sends.at(-1)!.interactive as { header?: unknown }).header;
    const toPayment = async () => {
      await inbound("START"); await inbound(tap("LANG_EN")); await inbound(tap("CONTINUE_ORDER")); await inbound(tap("SEEDS_ONLY"));
      await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
      for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await inbound(value);
      await inbound(tap("CONFIRM_ORDER"));
    };
    codTesterWaId = who === "tester" ? sender : who === "other" ? "923009999999" : "";
    await toPayment();
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    expect(Boolean(header())).toBe(expected);
  });

  it("shows dynamic Image1 before payment selection and preserves separate COD consent", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("en");
    expect(buttons()).toEqual(["CONFIRM_ORDER"]);
    const before = Number((sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get() as { count: number }).count);
    await inbound(tap("CONFIRM_ORDER"));
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(Number((sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get() as { count: number }).count)).toBe(before + 1);
    expect(body()).toContain("🟢 *ADVANCE PAYMENT*\n*Rs.125*");
    expect(body()).not.toMatch(/save Rs/i);
    expect(body()).toContain("🚚 *CASH ON DELIVERY*\n*Rs.250*");
    expect(body()).toContain("*Includes Rs.125 Cash Collection Fee.*\nPay when you receive your parcel.");
    expect(body()).toMatch(/^\*Order Details Confirmed!\* ✅\nOrder: FS-/);
    // The held/legacy path never discloses COD fallback.
    expect(body()).not.toContain("By choosing Advance");
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    expect(buttonTitles()).toEqual(["Pay Advance Rs.125", "Pay COD Rs.250"]);
    const order = sqlite.prepare("SELECT id,order_number FROM orders").get() as { id: string; order_number: string };
    expect(conversation()?.data.orderId).toBe(order.id);
    expect(conversation()?.data.orderNumber).toBe(order.order_number);
    await inbound("COD");
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
    await inbound(tap("ADVANCE_PAYMENT"));
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(buttons()).not.toContain("ADVANCE_PAYMENT");
    expect(buttons()).not.toContain("COD");
    expect(buttons()).toContain("PAY_JAZZCASH");
    expect(body()).toMatch(/^💳 \*Advance Payment\*\n\*Amount: Rs\.\d+\*\nSelect your payment method\.$/);
    expect(body()).not.toContain("Choose payment method: Advance Payment or Cash on Delivery");
  });

  // Task092: typed cancel (English or Urdu) cancels a genuinely cancellable open order once and offers a new order;
  // a confirmed COD order is not cancelled, and the request is recorded for review.
  it.each([["en", "CANCEL"], ["ur", "منسوخ کریں"]] as const)("Task092: typed cancel on an open order cancels it once and offers a new order (%s)", async (locale, typed) => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview(locale);
    await inbound(tap("CONFIRM_ORDER"));
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    await inbound(typed);
    expect(conversation()?.state).toBe("CANCELLED");
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "CANCELLED", payment_status: "CANCELLED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='ORDER_CUSTOMER_CANCELLED'").get()).toEqual({ count: 1 });
    expect(buttons()).toEqual(["START"]);
    await inbound(typed);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='ORDER_CUSTOMER_CANCELLED'").get()).toEqual({ count: 1 });
    expect(buttons()).toEqual(["START"]);
  });

  it("stays quiet when a customer writes after the order, and still answers START", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("en");
    await inbound(tap("CONFIRM_ORDER"));
    await inbound(tap("COD"));
    expect(conversation()?.state).toBe("COD_PENDING");
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.lastTypedInput')").run();
    const sends = () => (sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages").get() as { n: number }).n;
    const before = sends();
    await inbound("Ok");
    await inbound("thank you");
    expect(sends()).toBe(before);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM whatsapp_lead_accounting WHERE reason_code='ORDER_PLACED_NO_BOT_REPLY'").get()).toEqual({ n: 2 });
    await inbound("START");
    expect(sends()).toBe(before + 1);
    expect(conversation()?.state).toBe("COD_PENDING");
  });

  it("Task092: typed cancel on a confirmed COD order is recorded for review and changes nothing", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("en");
    await inbound(tap("CONFIRM_ORDER"));
    await inbound(tap("COD"));
    expect(conversation()?.state).toBe("COD_PENDING");
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.lastTypedInput')").run();
    await inbound("CANCEL");
    expect(conversation()?.state).toBe("COD_PENDING");
    expect(sqlite.prepare("SELECT state FROM orders").get()).toEqual({ state: "COD_PENDING" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='ORDER_CANCELLATION_REVIEW_REQUESTED'").get()).toEqual({ count: 1 });
    expect(body()).toContain("recorded for review");
    expect(buttons()).toEqual(["CHECK_ORDER"]);
  });

  it("localizes Image1 and both dynamic payment buttons for Urdu conversations", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("ur");
    await inbound(tap("CONFIRM_ORDER"));
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(body()).toContain("🟢 *ایڈوانس ادائیگی*\n*125 روپے*");
    expect(body()).not.toContain("بچائیں");
    expect(body()).toContain("🚚 *ڈلیوری پر ادائیگی*\n*250 روپے*");
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    expect(buttonTitles()).toEqual(["ایڈوانس 125 روپے", "COD 250 روپے"]);
  });

  it("cancels from review without creating an order or payment", async () => {
    await reachReview("en");
    expect(buttons()).toEqual(["CONFIRM_ORDER"]);
    await inbound("CANCEL");
    expect(conversation()?.state).toBe("CANCELLED");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments").get()).toEqual({ count: 0 });
  });

  it("uses two review payment choices and creates one unheld public COD order", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("en", true);
    expect(buttons()).toEqual(["CONFIRM_ORDER"]);
    expect(body()).toContain("🛒 *Order Summary*");
    expect(body()).toContain("Free Vegetables Seeds (5 Packs): FREE");
    expect(body()).toContain("Micronutrients Fertilizer (25g): Rs.75");
    expect(body()).toContain("Delivery Fee: Rs.125");
    expect(body()).toContain("*Order Total: Rs.200*");
    // The summary wording comes only from the published REVIEW content (here the seeded version).
    expect(body()).toContain("Please select your payment method below to continue.");
    expect(body()).not.toContain("Choose payment:");
    expect(body()).not.toContain("additional Rs.125 collection fee");
    expect(body()).not.toContain("Advance total");
    expect(body()).not.toContain("COD fee: Rs.125");
    expect(body()).not.toContain("COD total");
    expect(body()).not.toContain("Place Order");
    await inbound(tap("CONFIRM_ORDER"), "synthetic-public-confirm-order");
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    expect(body()).not.toMatch(/save Rs/i);
    expect(buttonTitles()).toEqual(["Pay Advance Rs.200", "Pay COD Rs.325"]);
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    await inbound(tap("COD"), "synthetic-public-cod-choice");
    expect(conversation()?.state).toBe("COD_PENDING");
    expect(body()).toContain("Total Payable: Rs.325");
    const order = sqlite.prepare("SELECT order_number,internal_sequence,internal_sequence_date FROM orders").get() as { order_number: string; internal_sequence: number; internal_sequence_date: string };
    expect(order.order_number).toMatch(/^FS-[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){2}$/);
    expect(order.internal_sequence).toBe(1);
    expect(order.internal_sequence_date).toBe(karachiOrderDate(new Date()));
    expect(sqlite.prepare("SELECT test_hold FROM cod_order_details").get()).toEqual({ test_hold: 0 });
  });

  it("keeps registered tester COD blocked but permits one audited legacy-public release", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("COD"), "synthetic-held-cod-confirm");
    const held = sqlite.prepare("SELECT id,order_number FROM orders").get() as { id: string; order_number: string };
    const blocked = await adminPost(`/api/orders/${held.id}/cod-hold-release`, { confirmation: held.order_number, provenanceVerified: true, provenanceReference: "PUBLIC-COD-TEST-001", reason: "Synthetic tester must remain held" });
    expect(blocked.status).toBe(409);
    sqlite.exec("DROP TRIGGER financial_audit_append_only_update"); // builds a pre-ledger legacy fixture
    sqlite.prepare("UPDATE audit_log SET metadata_json=json_remove(metadata_json,'$.admission','$.testHold') WHERE entity_type='ORDER' AND entity_id=? AND action='COD_ORDER_CONFIRMED'").run(held.id);
    const released = await adminPost(`/api/orders/${held.id}/cod-hold-release`, { confirmation: held.order_number, provenanceVerified: true, provenanceReference: "PUBLIC-COD-LEGACY-001", reason: "Synthetic legacy public provenance verified" });
    expect(released.status).toBe(200);
    expect(sqlite.prepare("SELECT test_hold FROM cod_order_details WHERE order_id=?").get(held.id)).toEqual({ test_hold: 0 });
    const packing = await adminPost(`/api/orders/${held.id}/transition`, { from: "COD_PENDING", to: "PACKING", confirmation: held.order_number });
    expect(packing.status).toBe(200);
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(held.id)).toEqual({ state: "PACKING" });
  });

  it("keeps COD off even for the configured tester when rollout mode is OFF", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "OFF";
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    expect(buttons()).toEqual(["PAY_JAZZCASH"]);
    expect(body()).not.toContain("Cash on Delivery");
  });

  it("admits non-testers only when rollout mode is PUBLIC", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    const nonTester = "923001234568";
    await reachReview("en", false, nonTester);
    await inbound(tap("PLACE_ORDER"), "synthetic-public-place-order", nonTester);
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    await inbound(tap("COD"), "synthetic-public-nontester-cod-choice", nonTester);
    expect(conversation(nonTester)?.state).toBe("COD_PENDING");
  });

  it("normalizes the configured tester identity before admitting COD", async () => {
    await enableAuditedCodPolicy();
    codTesterWaId = `+${sender}`;
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
  });

  it("fails closed for non-allowlisted customers while preserving Advance checkout", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    const nonTester = "923001234568";
    await reachReview("en", false, nonTester);
    await inbound(tap("PLACE_ORDER"), "synthetic-non-tester-place-order", nonTester);
    expect(conversation(nonTester)?.state).toBe("PAYMENT_METHOD");
    expect(buttons()).toEqual(["PAY_JAZZCASH"]);
    expect(body()).not.toContain("Cash on Delivery");
    await inbound(tap("COD"), "synthetic-non-tester-cod", nonTester);
    expect(conversation(nonTester)?.state).toBe("PAYMENT_METHOD");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
  });

  it("fails closed when the protected tester configuration is absent", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codTesterWaId = "";
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    expect(buttons()).toEqual(["PAY_JAZZCASH"]);
    expect(body()).not.toContain("Cash on Delivery");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
  });

  it.each([
    { locale: "en", intakeEnabled: true },
    { locale: "en", intakeEnabled: false },
    { locale: "ur", intakeEnabled: true },
    { locale: "ur", intakeEnabled: false }
  ] as const)("does not replay a consumed COD confirmation after a blocked reply in $locale with intake $intakeEnabled", async ({ locale, intakeEnabled }) => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview(locale, true);
    await inbound(tap("PLACE_ORDER"));
    const sendsBeforeConfirmation = sends.length;
    failNextSend = true;
    const confirmation = await inbound(tap("COD"), `synthetic-failed-cod-confirmation-${locale}-${intakeEnabled}`);
    const orderId = String(conversation()?.data.orderId);
    expect(sends).toHaveLength(sendsBeforeConfirmation);
    expect(conversation()?.state).toBe("COD_PENDING");
    const persistedCod = sqlite.prepare("SELECT * FROM cod_order_details WHERE order_id=?").get(orderId);
    const confirmationAudit = sqlite.prepare("SELECT * FROM audit_log WHERE action='COD_ORDER_CONFIRMED' AND entity_id=?").get(orderId);
    expect(sqlite.prepare("SELECT status,attempt_count,provider_message_id FROM outbound_messages WHERE idempotency_key=?").get(`conversation_reply:${confirmation.id}`)).toEqual({ status: "FAILED", attempt_count: 1, provider_message_id: null });

    // Recovery must use the immutable saved order/quote, not stale conversation display fields.
    const cachedData: Record<string, unknown> = { ...conversation()!.data, orderNumber: "SYNTHETIC-STALE-DISPLAY", amountPkr: 1 };
    delete cachedData.codQuote;
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=? WHERE wa_id=?").run(JSON.stringify(cachedData), sender);
    const winningConversation = conversation();
    codEnabled = intakeEnabled;
    if (!intakeEnabled) codRuntimeHmacKey = "";
    expect((await callback([confirmation])).status).toBe(200);
    expect(sends).toHaveLength(sendsBeforeConfirmation);
    expect(conversation()).toEqual(winningConversation);
    expect(sqlite.prepare("SELECT * FROM cod_order_details WHERE order_id=?").get(orderId)).toEqual(persistedCod);
    expect(sqlite.prepare("SELECT * FROM audit_log WHERE action='COD_ORDER_CONFIRMED' AND entity_id=?").get(orderId)).toEqual(confirmationAudit);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_ORDER_CONFIRMED'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT status,attempt_count FROM outbound_messages WHERE idempotency_key=?").get(`conversation_reply:${confirmation.id}`)).toEqual({ status: "FAILED", attempt_count: 1 });

  });

  it("does not confirm an undisplayed COD fee after the policy changes", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en", true);
    await inbound(tap("PLACE_ORDER"));
    await enableAuditedCodPolicy(); // Same fee; a new audited revision invalidates the displayed quote.
    await inbound(tap("COD"));
    const orderId = (conversation()?.data as { orderId: string }).orderId;
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details WHERE order_id=?").get(orderId)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(orderId)).toEqual({ state: "DETAILS_COMPLETED" });
    expect(body()).toContain("fresh quote");
    expect(buttonTitles()).toEqual(["Pay Advance Rs.200", "Pay COD Rs.325"]);
    await inbound(tap("COD"));
    expect(sqlite.prepare("SELECT quoted_total_pkr FROM cod_order_details WHERE order_id=?").get(orderId)).toEqual({ quoted_total_pkr: 325 });
  });

  it("does not admit COD after the order's province is disabled", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en", true);
    await inbound(tap("PLACE_ORDER"));
    sqlite.prepare("UPDATE province_delivery_rates SET enabled=0 WHERE province='Synthetic Province'").run();
    await inbound(tap("COD"));
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
  });

  it.each(["policy revision", "province"])("rechecks %s inside the winning COD INSERT, after the pre-read", async (change) => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en", true);
    await inbound(tap("PLACE_ORDER"));
    beforeBatch = async (sql) => {
      if (!sql[0]?.startsWith("INSERT OR IGNORE INTO cod_order_details")) return;
      beforeBatch = undefined;
      if (change === "province") sqlite.prepare("UPDATE province_delivery_rates SET enabled=0").run();
      else await enableAuditedCodPolicy(); // Same price, different authorization revision.
    };
    await inbound(tap("COD"));
    const orderId = String(conversation()?.data.orderId);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_ORDER_CONFIRMED'").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(orderId)).toEqual({ state: "DETAILS_COMPLETED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind LIKE '%PAYMENT%'").get()).toEqual({ count: 0 });
  });

  it.each(["advance method", "advance audit", "receipt", "approval"])("refuses COD over inherited %s history", async (history) => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("ADVANCE_PAYMENT"));
    const orderId = String(conversation()?.data.orderId);
    const paymentId = String(sqlite.prepare("SELECT id FROM payments WHERE order_id=?").get(orderId)!.id);
    if (history === "advance method") sqlite.prepare("UPDATE payments SET method='JAZZCASH' WHERE id=?").run(paymentId);
    if (history === "approval") sqlite.prepare("UPDATE payments SET approved_amount=125,approved_by='SYNTHETIC',approved_at='2026-01-01' WHERE id=?").run(paymentId);
    if (history === "advance audit") sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'PAYMENT_METHOD_SELECTED','CUSTOMER','ORDER',?,'SYNTHETIC','{}','2026-01-01')").run(crypto.randomUUID(), orderId);
    if (history === "receipt") sqlite.prepare("INSERT INTO payment_receipts(id,order_id,payment_id,provider_media_id,r2_object_key,mime_type,size_bytes,sha256,submitted_at,created_at) VALUES('SYNTHETIC-RECEIPT',?,?,'SYNTHETIC-MEDIA','NON-PAYABLE','image/png',8,?,'2026-01-01','2026-01-01')").run(orderId, paymentId, "a".repeat(64));
    await inbound(tap("COD"));
    await inbound(tap("CONFIRM_COD_ORDER"));
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_ORDER_CONFIRMED'").get()).toEqual({ count: 0 });
    expect(receiptPuts).toBe(0);
  });

  it("has exactly one confirmation winner and terminal audit under concurrent confirmations", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    const quote = conversation()?.data.codQuote as Record<string, unknown>;
    expect(quote).toMatchObject({ baseAmountPkr: 125, feePkr: 125, totalPkr: 250 });
    const sentBefore = sends.length;
    beforeBatch = async (sql) => {
      if (!sql[0]?.startsWith("INSERT OR IGNORE INTO cod_order_details")) return;
      beforeBatch = undefined;
      await inbound(tap("COD"), "synthetic-winning-confirmation");
    };
    await inbound(tap("COD"), "synthetic-losing-confirmation");
    expect(conversation()?.state).toBe("COD_PENDING");
    expect(sends).toHaveLength(sentBefore + 1);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_ORDER_CONFIRMED'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT policy_revision,collection_policy_hash,remittance_policy_hash,test_hold FROM cod_order_details").get()).toEqual({ policy_revision: quote.policyRevision, collection_policy_hash: null, remittance_policy_hash: null, test_hold: 1 });
  });

  it("consumes only the first action when two decisions race on one COD prompt", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    beforeRun = async (sql) => {
      if (!sql.includes("WHERE whatsapp_conversations.state=?")) return;
      beforeRun = undefined;
      await inbound(tap("COD"), "synthetic-cod-wins-back-race");
    };
    await inbound(tap("ADVANCE_PAYMENT"), "synthetic-stale-back");
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_lead_accounting WHERE outcome='UNRESOLVED_NO_RESPONSE' AND reason_code='NO_RESPONSE_OUTCOME_RECORDED'").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_ORDER_CONFIRMED'").get()).toEqual({ count: 0 });
  });

  it("makes advance selection lose atomically to COD without payment writes, outbox, QR or audit", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("COD"));
    const orderId = String(conversation()?.data.orderId);
    await expect(selectPaymentMethod(db, orderId, "JAZZCASH", "en", sender, "SYNTHETIC-LOSING-ADVANCE")).rejects.toThrow("ORDER_NOT_ACCEPTING_ADVANCE_PAYMENT");
    expect(sqlite.prepare("SELECT method,review_state FROM payments WHERE order_id=?").get(orderId)).toEqual({ method: null, review_state: "COD_PENDING" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_METHOD_SELECTED'").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get()).toEqual({ count: 0 });
    expect(qrReads).toBe(0);
  });

  it("makes COD lose atomically to an advance selection", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("ADVANCE_PAYMENT"));
    const orderId = String(conversation()?.data.orderId);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(orderId)).toEqual({ state: "DETAILS_COMPLETED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='COD_ORDER_CONFIRMED'").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get()).toEqual({ count: 0 });
    expect(qrReads).toBe(0);
  });

  it("retains COD obligation status and blocks advance/receipt when intake is disabled", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("COD"));
    codEnabled = false;
    await inbound(tap("CHECK_ORDER"));
    expect(body()).toContain("Total Payable: Rs.250");
    await inbound(tap("PAY_JAZZCASH"));
    await callback([{ from: sender, id: "synthetic-disabled-cod-receipt", type: "image", image: { id: "synthetic-media", mime_type: "image/png" } }]);
    expect(conversation()?.state).toBe("COD_PENDING");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get()).toEqual({ count: 0 });
    expect(receiptPuts).toBe(0);
    expect(qrReads).toBe(0);
  });

  it("uses the audit referenced by the revision rather than the latest timestamp", async () => {
    await enableAuditedCodPolicy();
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_CONFIGURATION_UPDATED','ADMIN','admin@example.test','COD_CONFIGURATION','default','SYNTHETIC','{}','2099-01-01')").run(crypto.randomUUID());
    codEnabled = true;
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"));
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    await inbound(tap("COD"));
    expect(conversation()?.state).toBe("COD_PENDING");
  });

  it("quotes COD on the existing order, confirms once, and refuses advance receipts", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en", true);
    expect(body()).toContain("🛒 *Order Summary*");
    expect(body()).toContain("Free Vegetables Seeds (5 Packs): FREE");
    expect(body()).toContain("Micronutrients Fertilizer (25g): Rs.75");
    expect(body()).toContain("Delivery Fee: Rs.125");
    expect(body()).toContain("*Order Total: Rs.200*");
    // The summary wording comes only from the published REVIEW content (here the seeded version).
    expect(body()).toContain("Please select your payment method below to continue.");
    expect(body()).not.toContain("Choose payment:");
    expect(body()).not.toContain("additional Rs.125 collection fee");
    expect(body()).not.toContain("COD total");
    const countBefore = Number((sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get() as { count: number }).count);
    await inbound(tap("PLACE_ORDER"));
    const sendCountBeforeConfirmation = sends.length;

    const confirmedEvent = await inbound(tap("COD"), "synthetic-cod-confirmation-retry");
    const confirmedData = conversation()?.data as { orderId: string; orderNumber: string };

    expect(conversation()?.state).toBe("COD_PENDING");
    expect(body()).toContain("COD Order Confirmed!");
    expect(body()).toContain("Do not pay more than Rs.325.");
    expect(body()).toContain(confirmedData.orderNumber);
    expect(sends).toHaveLength(sendCountBeforeConfirmation + 1);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: countBefore + 1 });
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id=?").get(confirmedData.orderId)).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING", total_payable: 200 });
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(confirmedData.orderId)).toEqual({ method: null, review_state: "COD_PENDING", expected_amount: 200 });
    expect(sqlite.prepare("SELECT base_amount_pkr,cod_fee_pkr,quoted_total_pkr,status FROM cod_order_details WHERE order_id=?").get(confirmedData.orderId)).toEqual({ base_amount_pkr: 200, cod_fee_pkr: 125, quoted_total_pkr: 325, status: "COD_PENDING" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(confirmedData.orderId)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE entity_id=? AND kind LIKE '%PAYMENT%'").get(confirmedData.orderId)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE entity_id=? AND (kind LIKE '%REMINDER%' OR kind LIKE '%QR%')").get(confirmedData.orderId)).toEqual({ count: 0 });
    const audit = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='COD_ORDER_CONFIRMED' AND entity_id=?").get(confirmedData.orderId) as { metadata_json: string };
    expect(audit.metadata_json).toContain('"codFeePkr":125');
    expect(audit.metadata_json).toContain('"consentSource":"WHATSAPP_INTERACTIVE"');
    expect(audit.metadata_json).not.toContain(codHmacKey);

    const adminResponse = await admin.fetch(new Request("https://admin.example.test/api/orders?tab=all", { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
    const adminOrders = await adminResponse.json() as { orders: Array<{ id: string; paymentStatus: string; paymentReviewState: string; expectedAmountPkr: number; totalPayablePkr: number; codBaseAmountPkr: number; codQuotedTotalPkr: number; reconciliation: { paymentClass: string; codConsent: string; sequenceDisposition: string; dispatchDisposition: string } }> };
    const adminOrder = adminOrders.orders.find((item) => item.id === confirmedData.orderId)!;
    expect(adminOrder).toMatchObject({ paymentMethod: "COD", paymentStatus: "COD_PENDING", paymentReviewState: "COD_PENDING", expectedAmountPkr: 325, totalPayablePkr: 325, codBaseAmountPkr: 200, codQuotedTotalPkr: 325, reconciliation: { paymentClass: "CONFIRMED_COD", codConsent: "CUSTOMER_CONFIRMED", sequenceDisposition: "RESOLVED_NO_SEND", dispatchDisposition: "BLOCKED_HOLD" } });
    const sendsBeforeReconciliation = sends.length;
    const reconciliationResponse = await admin.fetch(new Request("https://admin.example.test/api/orders?tab=reconcile", { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
    expect(reconciliationResponse.status).toBe(200);
    const reconciliation = await reconciliationResponse.json() as { reconciliationCounts: Record<string, unknown>; orders: Array<{ id: string }> };
    expect(reconciliation.reconciliationCounts).toMatchObject({ confirmedCod: 1, intentSchemaAvailable: true });
    expect(reconciliation.orders.some((item) => item.id === confirmedData.orderId)).toBe(true);
    expect(sends).toHaveLength(sendsBeforeReconciliation);

    const sendsAfterConfirmation = sends.length;
    await callback([confirmedEvent]);
    expect(sends).toHaveLength(sendsAfterConfirmation);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details WHERE order_id=?").get(confirmedData.orderId)).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT base_amount_pkr,cod_fee_pkr,quoted_total_pkr FROM cod_order_details WHERE order_id=?").get(confirmedData.orderId)).toEqual({ base_amount_pkr: 200, cod_fee_pkr: 125, quoted_total_pkr: 325 });

    const sendsBeforeStaleAction = sends.length;
    await inbound(tap("ADVANCE_PAYMENT"), "synthetic-stale-advance-after-cod");
    expect(sends).toHaveLength(sendsBeforeStaleAction);
    expect(conversation()?.state).toBe("COD_PENDING");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details WHERE order_id=?").get(confirmedData.orderId)).toEqual({ count: 1 });

    await inbound(tap("CHECK_ORDER"));
    expect(body()).toContain("Order Number:");
    expect(body()).toContain("Payment Method: COD");
    expect(body()).toContain("Order Status: COD Confirmed/Pending Dispatch");
    expect(body()).toContain("Total Payable: Rs.325");

    await callback([{ from: sender, id: "synthetic-start-after-cod", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" } }]);
    expect(body()).toContain("Payment Method: COD");
    expect(body()).not.toContain("no payment request was sent");

    const image = { from: sender, id: "synthetic-cod-receipt-image", timestamp: String(Math.floor(Date.now()/1000)), type: "image", image: { id: "synthetic-cod-media-id", mime_type: "image/png" } };
    const sentBeforeImage = sends.length;
    const sendFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes("synthetic-cod-media-id")) return Response.json({ url: "https://synthetic-media.test/cod.png", mime_type: "image/png", file_size: 4 });
      if (url === "https://synthetic-media.test/cod.png") return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { headers: { "content-type": "image/png" } });
      return sendFetch(input, init);
    }));
    expect((await callback([image])).status).toBe(200);
    // Task106: a receipt after COD was confirmed is retained and flagged as a payment conflict; it is never attached or approved.
    expect(sends).toHaveLength(sentBeforeImage + 1);
    expect(receiptPuts).toBe(1);
    expect(sqlite.prepare("SELECT status,conflict FROM unmatched_payment_receipts").all()).toEqual([{ status: "OPEN", conflict: "COD_ALREADY_CONFIRMED" }]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_CONFLICT_RECEIPT_AFTER_COD'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(confirmedData.orderId)).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(confirmedData.orderId)).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING" });

    const adminEnv = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
    const identity = { "cf-access-authenticated-user-email": "admin@example.test" };
    const detailBefore = await admin.fetch(new Request(`https://admin.example.test/api/orders/${confirmedData.orderId}`, { headers: identity }), adminEnv);
    expect((await detailBefore.json() as { order: { canPrintShippingLabel: boolean } }).order.canPrintShippingLabel).toBe(false);
    expect((await admin.fetch(new Request(`https://admin.example.test/api/orders/${confirmedData.orderId}/shipping-label?format=4x6`, { headers: identity }), adminEnv)).status).toBe(409);
    expect(sqlite.prepare("SELECT test_hold FROM cod_order_details WHERE order_id=?").get(confirmedData.orderId)).toEqual({ test_hold: 1 });
    expect((await adminPost(`/api/orders/${confirmedData.orderId}/transition`, { from: "COD_PENDING", to: "PACKING", confirmation: confirmedData.orderNumber })).status).toBe(409);
    expect((await admin.fetch(new Request(`https://admin.example.test/api/orders/${confirmedData.orderId}/shipping-label?format=4x6`, { headers: identity }), adminEnv)).status).toBe(409);
    expect((await adminPost(`/api/orders/${confirmedData.orderId}/tracking`, { trackingNumber: "SYNTHETIC-TRACK-001", confirmation: confirmedData.orderNumber })).status).toBe(409);
    const detailWithTracking = await admin.fetch(new Request(`https://admin.example.test/api/orders/${confirmedData.orderId}`, { headers: identity }), adminEnv);
    expect((await detailWithTracking.json() as { order: { paymentMethod: string; expectedAmountPkr: number; codBaseAmountPkr: number; canPrintShippingLabel: boolean } }).order).toMatchObject({ paymentMethod: "COD", expectedAmountPkr: 325, codBaseAmountPkr: 200, canPrintShippingLabel: false });
    expect((await admin.fetch(new Request(`https://admin.example.test/api/orders/${confirmedData.orderId}/shipping-label?format=4x6`, { headers: identity }), adminEnv)).status).toBe(409);
  });

  it("drops the previewed COD fee when the customer selects Advance Payment", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en", true);
    await inbound(tap("PLACE_ORDER"));
    expect(body()).toContain("CASH ON DELIVERY*\n*Rs.325*");
    await inbound(tap("ADVANCE_PAYMENT"));
    const orderId = (conversation()?.data as { orderId: string }).orderId;
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id=?").get(orderId)).toEqual({ state: "DETAILS_COMPLETED", payment_status: "PENDING", total_payable: 200 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details WHERE order_id=?").get(orderId)).toEqual({ count: 0 });
  });

  it("uses the default COD quote path for Urdu without creating a no-method order", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("ur", true);
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("COD"));
    expect(conversation()?.state).toBe("COD_PENDING");
    expect(body()).toContain("325 روپے ادا کریں");
    expect(body()).toContain("325 روپے سے زیادہ ادائیگی نہ کریں");
    expect(buttons()).toEqual(["CHECK_ORDER"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
  });

  it.each(["en", "ur"] as const)("shows only verified methods, without repeated reference or amount, when COD is unavailable (%s)", async (locale) => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "OFF";
    await reachReview(locale);
    await inbound(tap("PLACE_ORDER"));
    const orderNumber = String(conversation()?.data.orderNumber);
    expect(buttons()).toEqual(["PAY_JAZZCASH"]);
    expect(body().split(orderNumber)).toHaveLength(2);
    expect(body().split(locale === "ur" ? "125 روپے" : "Rs.125")).toHaveLength(2);
    expect(body()).not.toContain("PKR");
    expect(body()).not.toContain("COD");
  });

  it.each(["en", "ur"] as const)("answers a used COD button after Advance was chosen, without confirming COD (%s)", async (locale) => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview(locale);
    await inbound(tap("PLACE_ORDER"));
    const image1 = String((sqlite.prepare("SELECT provider_message_id AS id FROM outbound_messages WHERE kind='PAYMENT_CHOICE' ORDER BY rowid DESC LIMIT 1").get() as { id: string }).id);
    await inbound(tap("ADVANCE_PAYMENT"));
    expect(body()).not.toContain(String(conversation()?.data.orderNumber));
    const before = sends.length;
    await callback([{ from: sender, id: `synthetic-used-cod-${locale}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", interactive: tap("COD"), context: { id: image1 } }]);
    expect(sends).toHaveLength(before + 1);
    expect(body()).toContain(String(conversation()?.data.orderNumber));
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
  });

  it.each(["en", "ur"] as const)("keeps recovery-message payment buttons live and shows the total before COD consent (%s)", async (locale) => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    recoveryEnabled = true;
    await reachReview(locale);
    await inbound(tap("PLACE_ORDER"));
    const orderId = String(conversation()?.data.orderId);
    sqlite.prepare("UPDATE orders SET created_at=? WHERE id=?").run(new Date(Date.now() - 16 * 60_000).toISOString(), orderId);
    await enqueueDuePaymentChoiceRecoveryStages(db, new Date(), true, new Date(Date.now() - 60 * 60_000).toISOString());
    const message = { body: { kind: "WHATSAPP_PAYMENT_CHOICE_RECOVERY", idempotencyKey: `payment-choice-recovery:${orderId}:15`, entityId: orderId, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    const before = sends.length;
    await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, env());
    expect(sends).toHaveLength(before + 1);
    expect(buttons()).toEqual(["ADVANCE_PAYMENT", "COD"]);
    await inbound(tap("COD"));
    expect(buttonTitles()[1]).toBe(locale === "ur" ? "COD 250 روپے" : "Pay COD Rs.250");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
    await inbound(tap("COD"));
    expect(conversation()?.state).toBe("COD_PENDING");
  });

  async function dueRecovery(locale: "en" | "ur" = "en") {
    await enableAuditedCodPolicy();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    recoveryEnabled = true;
    await reachReview(locale);
    await inbound(tap("PLACE_ORDER"));
    const orderId = String(conversation()?.data.orderId);
    sqlite.prepare("UPDATE orders SET created_at=? WHERE id=?").run(new Date(Date.now() - 16 * 60_000).toISOString(), orderId);
    await enqueueDuePaymentChoiceRecoveryStages(db, new Date(), true, new Date(Date.now() - 60 * 60_000).toISOString());
    const message = { body: { kind: "WHATSAPP_PAYMENT_CHOICE_RECOVERY", idempotencyKey: `payment-choice-recovery:${orderId}:15`, entityId: orderId, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    const deliver = () => api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, env());
    const stage = () => sqlite.prepare("SELECT status,last_error FROM payment_choice_recovery_stages WHERE order_id=? AND stage_minutes=15").get(orderId) as { status: string; last_error: string | null };
    return { orderId, message, deliver, stage };
  }

  it.each(["en", "ur"] as const)("sends the reminder with real line breaks, not the typed characters in the stored wording (%s)", async (locale) => {
    const { deliver, stage } = await dueRecovery(locale);
    await deliver();
    expect(stage().status).toBe("SENT");
    const text = String((sends.at(-1) as { interactive: { body: { text: string } } }).interactive.body.text);
    expect(text.split("\n").length).toBeGreaterThan(5);
    expect(text).not.toContain("\\");
  });

  it("closes a reminder that is not free, without crashing the queue or relabelling the customer's answered message", async () => {
    const { message, deliver, stage } = await dueRecovery();
    injectSyntheticFreeEvidence = false;
    sqlite.exec("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.freeMessagingEvidence')");
    const accounting = () => sqlite.prepare("SELECT inbound_event_hash,outcome,reason_code FROM whatsapp_lead_accounting ORDER BY inbound_event_hash").all();
    const answered = accounting();
    const before = sends.length;
    try {
      await deliver();
    } finally { injectSyntheticFreeEvidence = true; }
    expect(sends).toHaveLength(before);
    expect(message.ack).toHaveBeenCalled();
    expect(stage()).toEqual({ status: "FAILED", last_error: "FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_CHOICE_RECOVERY_SUPPRESSED'").get()).toEqual({ count: 1 });
    expect(accounting()).toEqual(answered);
  });

  it.each([
    ["the chat has moved to another order", (orderId: string) => sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.orderId',?)").run(`newer-than-${orderId}`)],
    ["the owner confirmed it as a historical order", (orderId: string) => sqlite.prepare("INSERT INTO historical_owner_confirmations(order_id,dimension,amount_pkr,reason,attested_by,attested_at,batch_id) VALUES(?,'PAYMENT',125,'Synthetic owner confirmation','admin@example.test',?,'synthetic-batch')").run(orderId, new Date().toISOString())]
  ])("sends no reminder when %s", async (_name, change) => {
    const { orderId, message, deliver, stage } = await dueRecovery();
    change(orderId);
    const before = sends.length;
    await deliver();
    expect(sends).toHaveLength(before);
    expect(message.ack).toHaveBeenCalled();
    expect(stage()).toEqual({ status: "SKIPPED", last_error: "PAYMENT_CHOICE_RECOVERY_NO_LONGER_ELIGIBLE" });
  });

  it("accepts COD_PENDING with fixed PKR 125 and no collection HMAC secret", async () => {
    await enableAuditedCodPolicy();
    codRuntimeHmacKey = "";
    codEnabled = true;
    await reachReview("en", true);
    await inbound(tap("PLACE_ORDER"));
    await inbound(tap("COD"));
    const orderId = (conversation()?.data as { orderId: string }).orderId;
    expect(body()).toContain("Total Payable: Rs.325");
    expect(sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id=?").get(orderId)).toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING", total_payable: 200 });
    expect(sqlite.prepare("SELECT cod_fee_pkr,quoted_total_pkr,test_hold,collection_policy_hash,remittance_policy_hash FROM cod_order_details WHERE order_id=?").get(orderId)).toEqual({ cod_fee_pkr: 125, quoted_total_pkr: 325, test_hold: 1, collection_policy_hash: null, remittance_policy_hash: null });
  });

  it("fails closed when D1 COD settings are enabled without matching latest audit provenance", async () => {
    const collectionPolicyHash = await codReferenceHmac("SYNTHETIC-COURIER-POLICY", codHmacKey);
    const remittancePolicyHash = await codReferenceHmac("SYNTHETIC-REMITTANCE-POLICY", codHmacKey);
    const updatedAt = new Date().toISOString();
    sqlite.prepare("UPDATE cod_configuration SET enabled=1,fee_pkr=125,collection_policy_hash=?,remittance_policy_hash=?,updated_by=?,updated_at=? WHERE id='default'").run(collectionPolicyHash, remittancePolicyHash, "admin@example.test", updatedAt);
    codEnabled = true;
    await reachReview("en", true);
    await inbound(tap("PLACE_ORDER"));
    expect(buttons()).not.toContain("COD");
    expect(body()).not.toContain("Cash on Delivery");
    expect(body()).not.toContain("{codFee}");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
  });
});

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  sqlite.exec("INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES('synthetic-seeds','FREE_5_PACK_VEGETABLE_SEEDS','Synthetic seeds',0,1,'2026-01-01','2026-01-01'),('synthetic-fertilizer','MICRO_NUTRIENTS_FERTILIZER','Synthetic fertilizer',75,1,'2026-01-01','2026-01-01');");
  sqlite.exec("INSERT INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES('Synthetic Province',125,1,'2026-01-01','2026-01-01');");
  db = { prepare: statement, batch: async (statements: Array<{ sql: string; run: () => Promise<unknown> }>) => {
    await beforeBatch?.(statements.map((item) => item.sql));
    sqlite.exec("BEGIN");
    try {
      const results = []; for (const item of statements) results.push(await item.run()); sqlite.exec("COMMIT");
      const checkedAt = Date.now();
      const syntheticFreeEvidence = {
        fep: { sourceType: "CTWA_AD", platform: "ANDROID", clickIdHash: "d".repeat(64), referralAt: new Date(checkedAt - 2 * 60_000).toISOString(), firstBusinessResponseAt: new Date(checkedAt - 60_000).toISOString(), expiryVerified: true, verifiedAt: new Date(checkedAt - 30_000).toISOString(), verifiedExpiresAt: new Date(checkedAt + 6 * 24 * 60 * 60_000).toISOString(), expiryEvidenceRef: "synthetic-meta-expiry-evidence" },
        pricing: { verified: true, billable: false, basis: "FEP", type: "free_entry_point", category: "REFERRAL_CONVERSION", messageCategory: "SERVICE", pricingModel: "PMP", form: "FREEFORM", evidenceRef: "synthetic-meta-pricing-evidence", observedAt: new Date(checkedAt - 30_000).toISOString(), verifiedAt: new Date(checkedAt - 30_000).toISOString(), validUntil: new Date(checkedAt + 60 * 60_000).toISOString() }
      };
      if (injectSyntheticFreeEvidence) for (const row of sqlite.prepare("SELECT id,state_data FROM whatsapp_conversations").all() as Array<{ id: string; state_data: string | null }>) {
        try {
          const state = JSON.parse(row.state_data ?? "{}") as Record<string, unknown>;
          state.freeMessagingEvidence ??= syntheticFreeEvidence;
          sqlite.prepare("UPDATE whatsapp_conversations SET state_data=? WHERE id=?").run(JSON.stringify(state), row.id);
        } catch { /* Malformed fixture state remains fail-closed. */ }
      }
      return results;
    }
    catch (error) { sqlite.exec("ROLLBACK"); lastSqliteFailure = `${error instanceof Error ? error.message : "SYNTHETIC_SQLITE_BATCH_FAILURE"}|${lastSqliteFailure ?? statements.map((item) => item.sql).join(";")}`; throw error; }
  } } as unknown as D1Database;
  sequence = 0;
  sends = [];
  failNextSend = false;
  timeoutNextSend = false;
  receiptPuts = 0;
  codEnabled = false;
  codRolloutMode = "TESTER_ONLY";
  codTesterWaId = sender;
  codRuntimeHmacKey = codHmacKey;
  beforeBatch = undefined;
  beforeRun = undefined;
  injectSyntheticFreeEvidence = true;
  qrAvailable = false;
  qrReads = 0;
  remindersEnabled = false;
  reminderAutomationEnabled = false;
  recoveryEnabled = false;
  visualOn = false;
  provinceButtonsOn = false;
  lastSqliteFailure = null;
  queueSend = vi.fn(async () => undefined);
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init: RequestInit) => {
    if (timeoutNextSend) { timeoutNextSend = false; throw new DOMException("Synthetic timeout", "AbortError"); }
    if (failNextSend) { failNextSend = false; return new Response("{}", { status: 429 }); }
    if (init.body instanceof FormData) return Response.json({ id: "synthetic-nonpayable-media" });
    sends.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return Response.json({ messages: [{ id: `synthetic-outbound-${sends.length}` }] });
  }));
});

afterEach(() => { sqlite.close(); vi.unstubAllGlobals(); });

describe("durable WhatsApp billable-delivery protection", () => {
  function status(id: string, state: string, billable: boolean | undefined, recipient = sender) {
    return { field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id, recipient_id: recipient, status: state, timestamp: String(Math.floor(Date.now() / 1000)), ...(billable === undefined ? {} : { pricing: { billable, category: "utility", pricing_model: "PMP", type: "regular" } }) }] } };
  }

  it("records only explicit billable delivered/read callbacks idempotently without raw identities", async () => {
    const order = await persistFlowSubmission(db, { fullName: "NON-PAYABLE Synthetic", deliveryAddress: "SYNTHETIC BILLING INCIDENT", nearbyPlace: "SYNTHETIC ONLY", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false }, undefined, "SYNTHETIC-BILLING-INCIDENT-ORDER", sender);
    const paymentBefore = sqlite.prepare("SELECT * FROM payments").all();
    const orderBefore = sqlite.prepare("SELECT * FROM orders").all();
    await callback([], [status("synthetic-sent-billable", "sent", true), status("synthetic-unknown-billable", "delivered", true, ""), status("synthetic-nonbillable", "read", false), status("synthetic-unknown", "delivered", undefined), status("synthetic-failed", "failed", true), { field:"messages",value:{metadata:{phone_number_id:phoneId},statuses:[{id:"synthetic-billable-no-timestamp",status:"delivered",pricing:{billable:true,category:"utility",pricing_model:"PMP",type:"regular"}}] } }]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_billing_incidents").get()).toEqual({ count: 2 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_billing_incidents WHERE recipient_hash IS NULL").get()).toEqual({ count: 2 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_system_send_pauses WHERE status='ACTIVE'").get()).toEqual({ count: 1 });
    const billable = status("synthetic-billable-delivered-id", "delivered", true);
    expect((await callback([], [billable])).status).toBe(200);
    expect((await callback([], [billable])).status).toBe(200);
    const read = status("synthetic-billable-read-id", "read", true);
    expect((await callback([], [read])).status).toBe(200);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_billing_incidents").get()).toEqual({ count: 4 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_send_blocks WHERE status='ACTIVE'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_system_send_pauses WHERE status='ACTIVE'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='WHATSAPP_BILLABLE_DELIVERY_INCIDENT'").get()).toEqual({ count: 4 });
    const incidentData = JSON.stringify({ incidents: sqlite.prepare("SELECT * FROM whatsapp_billing_incidents").all(), blocks: sqlite.prepare("SELECT * FROM whatsapp_send_blocks").all(), globalPause:sqlite.prepare("SELECT * FROM whatsapp_system_send_pauses").all(), audit: sqlite.prepare("SELECT entity_id,metadata_json FROM audit_log WHERE action='WHATSAPP_BILLABLE_DELIVERY_INCIDENT'").all() });
    expect(incidentData).not.toContain("synthetic-billable-delivered-id");
    expect(incidentData).not.toContain(sender);
    expect(sqlite.prepare("SELECT * FROM orders").all()).toEqual(orderBefore);
    expect(sqlite.prepare("SELECT * FROM payments").all()).toEqual(paymentBefore);
    expect(order.orderId).toBeTruthy();
    expect(await evaluateStoredFreeWhatsAppOutbound(db, sender)).toMatchObject({ eligible: false, reason: "GLOBAL_BILLING_INCIDENT_PAUSE" });
    expect(await evaluateStoredFreeWhatsAppOutbound(db, "923001234568")).toMatchObject({ eligible: false, reason: "GLOBAL_BILLING_INCIDENT_PAUSE" });
  });

  it("blocks subsequent API sends across inbound callbacks and fails closed if the durable block table is missing", async () => {
    await callback([{ from: sender, id: "synthetic-blocked-inbound", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" } }]);
    expect(sends).toHaveLength(1);
    await callback([{ from: sender, id: "synthetic-blocked-inbound", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" } }]);
    expect(sends).toHaveLength(1);
    await callback([], [status("synthetic-outbound-1", "read", false)]);
    expect(sqlite.prepare("SELECT idempotency_key,kind,provider_message_id,status FROM outbound_messages").all()).toEqual(expect.arrayContaining([expect.objectContaining({ idempotency_key: "conversation_reply:synthetic-blocked-inbound", kind: "LANGUAGE_SELECTION", provider_message_id: "synthetic-outbound-1", status: "READ" })]));
    expect(sqlite.prepare("SELECT delivered,read FROM whatsapp_lead_accounting WHERE inbound_event_hash=(SELECT inbound_event_hash FROM whatsapp_lead_accounting LIMIT 1)").get()).toEqual({ delivered: 1, read: 1 });
    await callback([], [status("synthetic-delivered-billable-for-send", "delivered", true)]);
    await callback([{ from: sender, id: "synthetic-blocked-followup", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" } }]);
    expect(sends).toHaveLength(1);
    expect(sqlite.prepare("SELECT outcome,reason_code,eligible,attempted,accepted,delivered,read FROM whatsapp_lead_accounting WHERE inbound_event_hash=(SELECT inbound_event_hash FROM whatsapp_lead_accounting LIMIT 1)").get()).toMatchObject({ outcome: "RESPONSE_READ", reason_code: "RESPONSE_ACCEPTED", eligible: 1, attempted: 1, accepted: 1, delivered: 1, read: 1 });
    sqlite.exec("DROP TABLE whatsapp_send_blocks");
    sqlite.exec("DROP TABLE whatsapp_system_send_pauses");
    expect(await evaluateStoredFreeWhatsAppOutbound(db, "923001234568")).toMatchObject({ eligible: false, reason: "BILLING_BLOCK_STORAGE_UNAVAILABLE" });
  });
});

describe("GFS-474 interrupted checkout resume", () => {
  it.each(["en", "ur"] as const)("re-presents the current interactive step without losing %s checkout data", async (locale) => {
    await inbound("START");
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));

    await inbound("resume offer");
    expect(conversation()).toMatchObject({ state: "OFFER", data: { language: locale } });
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);

    await inbound(tap("CONTINUE_ORDER"));
    await inbound("resume fertilizer");
    expect(conversation()).toMatchObject({ state: "FERTILIZER", data: { language: locale } });
    expect(buttons()).toEqual(["ADD_FERTILIZER", "SEEDS_ONLY"]);

    await inbound(tap("SEEDS_ONLY"));
    await inbound("not a listed province");
    expect(conversation()).toMatchObject({ state: "PROVINCE", data: { language: locale, fertilizerSelected: false } });
    expect(listRows().map((row) => row.id)).toContain("PROVINCE_SYNTHETIC_PROVINCE");

    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await inbound(value);
    const reviewResume = await inbound("resume review", `gfs474-review-resume-${locale}`);
    expect(conversation()).toMatchObject({ state: "REVIEW", data: { language: locale, province: "Synthetic Province", contactNumber: "03001234567" } });
    expect(buttons()).toEqual(["CONFIRM_ORDER"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });

    const sendsAfterResume = sends.length;
    await callback([reviewResume]);
    expect(sends).toHaveLength(sendsAfterResume);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
  });
});

describe("GFS-222 local advance and payment delivery repairs", () => {
  it("gates a concurrent same-method loser by the winning selection audit", async () => {
    const { order, selected } = await pendingPaymentFixture();
    beforeBatch = async (sql) => {
      if (!sql[0]?.startsWith("UPDATE payments SET method=")) return;
      beforeBatch = undefined;
      await selectPaymentMethod(db, order.orderId, "JAZZCASH", "en", sender, "SYNTHETIC-CONCURRENT-WINNER");
    };
    await expect(selectPaymentMethod(db, order.orderId, "JAZZCASH", "en", sender, "SYNTHETIC-CONCURRENT-LOSER")).rejects.toThrow("PAYMENT_SELECTION_CONFLICT");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_METHOD_SELECTED'").get()).toEqual({ count: 2 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get()).toEqual({ count: 2 });
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({ status: "PENDING" });
    expect(sends).toHaveLength(0);
  });

  it("returns HTTP409 without partial selection when review wins the race", async () => {
    const { order } = await pendingPaymentFixture();
    beforeBatch = (sql) => {
      if (!sql[0]?.startsWith("UPDATE payments SET method=")) return;
      beforeBatch = undefined;
      sqlite.prepare("UPDATE payments SET review_state='REVIEW',submitted_at='2026-01-01' WHERE order_id=?").run(order.orderId);
      sqlite.prepare("UPDATE orders SET state='PAYMENT_REVIEW' WHERE id=?").run(order.orderId);
    };
    const response = await api.fetch(new Request(`https://api.example.test/payments/${order.orderId}/select`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method: "JAZZCASH" }) }), env());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "PAYMENT_SELECTION_CONFLICT" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_METHOD_SELECTED'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(order.orderId)).toEqual({ state: "PAYMENT_REVIEW" });
  });

  it("rolls back the advance claim if the winner audit fails", async () => {
    const { order } = await pendingPaymentFixture();
    await enableSyntheticPaymentMethod("EASYPAISA");
    beforeRun = (sql) => {
      if (!sql.startsWith("INSERT INTO audit_log") || !sql.includes("changes()=1")) return;
      beforeRun = undefined;
      throw new Error("SYNTHETIC_AUDIT_FAILURE");
    };
    await expect(selectPaymentMethod(db, order.orderId, "EASYPAISA", "en", sender, "SYNTHETIC-FAILED-AUDIT")).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    expect(sqlite.prepare("SELECT method FROM payments WHERE order_id=?").get(order.orderId)).toEqual({ method: "JAZZCASH" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_METHOD_SELECTED'").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get()).toEqual({ count: 1 });
  });

  it.each(["SENT", "DELIVERED", "READ", "PROVIDER_ID_ONLY"])("treats %s children as delivered success without provider replay or R2 reads", async (status) => {
    const { order, selected } = await pendingPaymentFixture();
    for (const part of ["text", "qr"]) sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,kind,provider_message_id,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,1,'2026-01-01','2026-01-01')").run(`synthetic-${part}`, `${selected.idempotencyKey}:${part}`, order.orderId, part === "qr" ? "WHATSAPP_PAYMENT_QR" : "WHATSAPP_PAYMENT_TEXT", `synthetic-provider-${part}`, status === "PROVIDER_ID_ONLY" ? "FAILED" : status);
    const message = await runPaymentJob(order.orderId, selected.idempotencyKey);
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(sends).toHaveLength(0);
    expect(qrReads).toBe(0);
    expect(sqlite.prepare("SELECT status,last_error FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({ status: "SENT", last_error: null });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_QR_DELIVERY_BLOCKED'").get()).toEqual({ count: 0 });
  });

  it("records a missing QR error with correct SQL bindings and does not resend the successful text", async () => {
    const { order, selected } = await pendingPaymentFixture();
    const queuedPayload=JSON.parse((sqlite.prepare("SELECT payload_json FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey) as {payload_json:string}).payload_json);
    expect(queuedPayload).toMatchObject({orderId:order.orderId,requestKey:selected.idempotencyKey,method:"JAZZCASH"});
    const first = await runPaymentJob(order.orderId, selected.idempotencyKey);
    expect(sqlite.prepare("SELECT status,last_error FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({status:"RETRY",last_error:"PAYMENT_QR_NOT_FOUND"});
    expect(first.retry).toHaveBeenCalledOnce();
    expect(sends).toHaveLength(1);
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").get(`${selected.idempotencyKey}:qr`)).toEqual({ status: "FAILED", last_error: "PAYMENT_QR_NOT_FOUND" });
    expect(sqlite.prepare("SELECT last_error FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({ last_error: "PAYMENT_QR_NOT_FOUND" });
    qrAvailable = true;
    const retry = await runPaymentJob(order.orderId, selected.idempotencyKey);
    expect(retry.ack).toHaveBeenCalledOnce();
    expect(retry.retry).not.toHaveBeenCalled();
    expect(sends).toHaveLength(2);
    expect(sends[1]?.type).toBe("image");
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({ status: "SENT" });
  });

  it("switches payment method before receipt and quarantines the stale method delivery", async () => {
    const { order, selected } = await pendingPaymentFixture("JAZZCASH");
    await enableSyntheticPaymentMethod("EASYPAISA");
    const switched = await selectPaymentMethod(db, order.orderId, "EASYPAISA", "en", sender, "SYNTHETIC-SWITCH-TO-EASYPAISA");
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(order.orderId)).toEqual({ method: "EASYPAISA", review_state: "PENDING", expected_amount: 125 });
    const stale = await runPaymentJob(order.orderId, selected.idempotencyKey);
    expect(stale.ack).toHaveBeenCalledOnce();
    expect(stale.retry).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({ status: "QUARANTINED_PAYMENT_METHOD_SUPERSEDED" });
    expect(sends).toHaveLength(0);
    expect(switched.message).toContain("NON-PAYABLE EASYPAISA");
  });

  it("redispatches one pending payment instruction only after current free/order checks and keeps both parts idempotent", async () => {
    const {order,selected}=await pendingPaymentFixture();
    qrAvailable=true;
    expect(sqlite.prepare(`SELECT o.order_number,o.total_payable,o.state,o.payment_status,o.archived_at,p.method AS selected_method,p.review_state,p.customer_transaction_reference,
      EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AS has_receipt,
      EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS is_cod FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=?`).get(order.orderId)).toBeTruthy();
    expect(await evaluateStoredFreeWhatsAppOutbound(db,sender,"en")).toMatchObject({eligible:true});
    const sentBefore=sends.length;
    await api.scheduled({scheduledTime:Date.now()} as ScheduledController,env());
    expect(queueSend).toHaveBeenCalledWith(expect.objectContaining({kind:"WHATSAPP_PAYMENT_INSTRUCTIONS",idempotencyKey:selected.idempotencyKey,entityId:order.orderId}));
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({status:"QUEUED"});

    const queued=queueSend.mock.calls.at(-1)?.[0] as {kind:string;idempotencyKey:string;entityId:string;schemaVersion:1};
    const first={body:queued,attempts:0,ack:vi.fn(),retry:vi.fn()};
    await api.queue({messages:[first]} as never,env());
    expect(sqlite.prepare("SELECT status,last_error FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({status:"SENT",last_error:null});
    expect(first.ack).toHaveBeenCalledOnce();
    expect(first.retry).not.toHaveBeenCalled();
    expect(sends.length-sentBefore).toBe(2);

    const duplicate={body:queued,attempts:1,ack:vi.fn(),retry:vi.fn()};
    await api.queue({messages:[duplicate]} as never,env());
    expect(duplicate.ack).toHaveBeenCalledOnce();
    expect(duplicate.retry).not.toHaveBeenCalled();
    expect(sends.length-sentBefore).toBe(2);
  });

  it.each(["JAZZCASH", "EASYPAISA", "BANK_TRANSFER"] as const)("preserves %s legacy text and QR delivery in both locales", async (method) => {
    const { order, selected } = await pendingPaymentFixture(method, "ur");
    qrAvailable = true;
    const message = await runPaymentJob(order.orderId, selected.idempotencyKey);
    expect(message.ack).toHaveBeenCalledOnce();
    expect(sends).toHaveLength(2);
    const sentText=String((sends[0]?.text as {body:string}).body);
    expect(visibleWhatsAppText(sentText)).toBe(visibleWhatsAppText(selected.message));
    expect(sentText).toContain("\u200f\u2067");
    expect(sends[1]?.type).toBe("image");
    expect(selected.message).toContain("125");
    expect(selected.message).toContain(`NON-PAYABLE ${method}`);
    await selectPaymentMethod(db, order.orderId, method, "en", sender, "SYNTHETIC-EN-METHOD-RESELECT");
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(order.orderId)).toEqual({ method, review_state: "PENDING", expected_amount: 125 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM cod_order_details").get()).toEqual({ count: 0 });
  });

  it.each(["SENT", "SUCCEEDED", "PERMANENT_FAILURE", "DEAD_LETTER"])("does not replay a terminal %s payment job", async (status) => {
    const { order, selected } = await pendingPaymentFixture();
    sqlite.prepare("UPDATE outbox_jobs SET status=? WHERE idempotency_key=?").run(status, selected.idempotencyKey);
    const message = await runPaymentJob(order.orderId, selected.idempotencyKey);
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(qrReads).toBe(0);
    expect(sends).toHaveLength(0);
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({ status });
  });

  it.each(["en", "ur"] as const)("formats reconciled COD PAID with the quoted amount and delivered context in %s", async (locale) => {
    const { order } = await pendingPaymentFixture();
    const details = (await getLatestOrderForWaId(db, sender, order.orderId))!;
    const formatted = formatCustomerOrderStatus({ ...details, state: "PAID", paymentStatus: "PAID", paymentReviewState: "COD_PAID", codQuotedTotalPkr: 250 }, locale);
    expect(formatted).toContain(locale === "ur" ? "250 روپے" : "Rs.250");
    expect(formatted).not.toContain("Rs.125");
    expect(formatted).not.toMatch(/packing has not started|پیکنگ شروع نہیں ہوئی/);
    expect(formatted).toContain(locale === "en" ? "Order Status: COD Paid" : "آرڈر کی حالت: COD ادا ہو گیا");
  });

  it("keeps legacy PAID status replies available without reopening payment selection", async () => {
    const { order } = await pendingPaymentFixture();
    sqlite.prepare("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id=?").run(order.orderId);
    sqlite.prepare("UPDATE payments SET review_state='APPROVED',approved_amount=125,approved_by='SYNTHETIC',approved_at='2026-01-01' WHERE order_id=?").run(order.orderId);
    await inbound("CHECK_ORDER");
    expect(body()).toContain("Payment approved");
    expect(body()).toContain("Total Payable: Rs.125");
    expect(buttons()).toEqual(["CHECK_ORDER"]);
    expect(conversation()?.state).toBe("PAYMENT_PENDING");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PAYMENT_METHOD_SELECTED'").get()).toEqual({ count: 1 });
  });
});

describe("GFS-178 simulated signed-webhook lead-only journey", () => {
  it("rejects stale and cross-conversation structured actions without advancing, then refreshes safe state controls", async () => {
    await inbound("START");
    const current = conversation()!;
    const sendsBeforeStale = sends.length;
    const currentPromptId = (sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL ORDER BY updated_at DESC,id DESC LIMIT 1").get() as { provider_message_id: string }).provider_message_id;
    const stale = { from: sender, id: "synthetic-stale-action", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: "synthetic-unrelated-provider-message" }, interactive: tap("LANG_EN") };
    expect((await callback([stale])).status).toBe(200);
    expect(conversation()?.state).toBe(current.state);
    expect(sends.length).toBe(sendsBeforeStale + 1);
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
    const unrelated = { from: sender, id: "synthetic-unrelated-action", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: currentPromptId }, interactive: tap("COD") };
    expect((await callback([unrelated])).status).toBe(200);
    expect(conversation()?.state).toBe(current.state);
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
    await inbound(tap("LANG_EN"), "synthetic-refreshed-language-action");
    expect(conversation()?.state).toBe("OFFER");
    const otherWa = "923001234568";
    await inbound("START", "synthetic-other-start", otherWa);
    const crossConversation = { from: otherWa, id: "synthetic-cross-conversation-action", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: currentPromptId }, interactive: tap("LANG_EN") };
    expect((await callback([crossConversation])).status).toBe(200);
    expect(conversation(otherWa)?.state).toBe("LANGUAGE");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
  });

  it("atomically consumes duplicate concurrent action IDs once", async () => {
    await inbound("START");
    const promptId = (sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL ORDER BY updated_at DESC,id DESC LIMIT 1").get() as { provider_message_id: string }).provider_message_id;
    const action = { from: sender, id: "synthetic-concurrent-language-action", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: promptId }, interactive: tap("LANG_EN") };
    const results = await Promise.all([callback([action]), callback([action])]);
    expect(results.every((result) => result.status === 200)).toBe(true);
    expect(conversation()?.state).toBe("OFFER");
    expect(sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get("message:synthetic-concurrent-language-action")).toEqual({ status: "RESPONSE_ACCEPTED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE idempotency_key LIKE 'conversation_reply:synthetic-concurrent-language-action%'").get()).toEqual({ count: 1 });
  });

  it("allows only one of two different events to consume the same presented prompt", async () => {
    await inbound("START");
    const promptId = (sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL ORDER BY updated_at DESC,id DESC LIMIT 1").get() as { provider_message_id: string }).provider_message_id;
    const promptDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(promptId));
    const oldPromptHash = [...new Uint8Array(promptDigest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const action = (id: string) => ({ from: sender, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: promptId }, interactive: tap("LANG_EN") });
    await Promise.all([callback([action("synthetic-prompt-race-a")]), callback([action("synthetic-prompt-race-b")])]);
    expect(conversation()?.state).toBe("OFFER");
    expect(conversation()?.data.consumedPromptHash).toMatch(/^[a-f0-9]{64}$/);
    expect(conversation()?.data.currentPromptHash).not.toBe(oldPromptHash);
    expect(conversation()?.data.currentPromptState).toBe("OFFER");
  });

  it("rejects a correctly contextualized action after its prompt expires and refreshes the current prompt", async () => {
    await inbound("START");
    const promptId = (sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL ORDER BY updated_at DESC,id DESC LIMIT 1").get() as { provider_message_id: string }).provider_message_id;
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.currentPromptPresentedAt',?) WHERE wa_id=?").run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), sender);
    const before = conversation();
    const sendsBeforeExpired = sends.length;
    const expired = { from: sender, id: "synthetic-expired-prompt-action", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: promptId }, interactive: tap("LANG_EN") };
    await callback([expired]);
    expect(conversation()?.state).toBe(before?.state);
    expect(conversation()?.data.language).toBeUndefined();
    expect(sends.length).toBe(sendsBeforeExpired + 1);
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
  });

  it("preserves valid text-driven state when the free-message gate blocks only the reply", async () => {
    injectSyntheticFreeEvidence = false;
    try {
      await inbound("START", "synthetic-free-blocked-start");
      expect(conversation()?.state).toBe("LANGUAGE");
      expect(sends).toHaveLength(0);
      expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").get("conversation_reply:synthetic-free-blocked-start")).toMatchObject({ status: "PERMANENT_FAILURE", last_error: "FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED" });
      await inbound("LANG_EN", "synthetic-free-blocked-language");
      expect(conversation()?.state).toBe("OFFER");
      expect(sends).toHaveLength(0);
    } finally {
      injectSyntheticFreeEvidence = true;
    }
  });

  it("uses the owner-authorized reactive budget for a genuine service-window journey when free allowance is unknown", async () => {
    injectSyntheticFreeEvidence = false;
    const reactiveRuntime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_REACTIVE_RESPONSE_ENABLED: "true", WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID: "GFS-REACTIVE-RESPONSE-001", WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS: "500", WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS: "2" } as never;
    try {
      const startResponse = await callback([{ from: sender, id: "synthetic-reactive-start", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" } }], [], reactiveRuntime);
      expect(startResponse.status).toBe(200);
      expect(conversation()?.state).toBe("LANGUAGE");
      expect(sends).toHaveLength(1);
      const providerMessageId = String(sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL ORDER BY updated_at DESC,id DESC LIMIT 1").get()?.provider_message_id);
      const languageResponse = await callback([{ from: sender, id: "synthetic-reactive-language", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: providerMessageId }, interactive: tap("LANG_EN") }], [], reactiveRuntime);
      expect(languageResponse.status).toBe(200);
      expect(conversation()?.state).toBe("OFFER");
      expect(sends).toHaveLength(2);
      expect(sqlite.prepare("SELECT COUNT(*) AS n,SUM(attempt_count) AS cents FROM outbound_messages WHERE kind='WHATSAPP_REACTIVE_RESERVATION'").get()).toEqual({ n: 2, cents: 4 });
    } finally {
      injectSyntheticFreeEvidence = true;
    }
  });

  it.each(["JAZZCASH", "EASYPAISA"] as const)("uses a separate warning-only reservation for the %s payment QR after reactive text", async (method) => {
    injectSyntheticFreeEvidence = false;
    qrAvailable = true;
    const reactiveRuntime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_REACTIVE_RESPONSE_ENABLED: "true", WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID: "GFS-TASK050-SYNTHETIC-QR", WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS: "500", WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS: "2" };
    try {
      const { order, selected } = await pendingPaymentFixture(method);
      const job = await runPaymentJob(order.orderId, selected.idempotencyKey, reactiveRuntime);
      expect(job.ack).toHaveBeenCalledOnce();
      expect(job.retry).not.toHaveBeenCalled();
      expect(qrReads).toBe(1);
      expect(sends).toHaveLength(2);
      expect(sends[1]).toMatchObject({ type: "image", image: { caption: "Payment QR" } });
      expect(sqlite.prepare("SELECT kind,status,provider_message_id FROM outbound_messages WHERE idempotency_key IN (?,?) ORDER BY kind").all(`${selected.idempotencyKey}:text`, `${selected.idempotencyKey}:qr`)).toMatchObject([
        { kind: "WHATSAPP_PAYMENT_QR", status: "SENT", provider_message_id: expect.any(String) },
        { kind: "WHATSAPP_PAYMENT_TEXT", status: "SENT", provider_message_id: expect.any(String) }
      ]);
      expect(sqlite.prepare("SELECT COUNT(*) AS reservations,SUM(attempt_count) AS estimated_cents,SUM(CASE WHEN status='SENT' THEN 1 ELSE 0 END) AS settled FROM outbound_messages WHERE kind='WHATSAPP_REACTIVE_RESERVATION'").get()).toEqual({ reservations: 2, estimated_cents: 4, settled: 2 });
    } finally {
      injectSyntheticFreeEvidence = true;
      qrAvailable = false;
    }
  });

  it("retains a valid selection on blocked follow-up and refreshes current controls", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    const oldPromptId = String(conversation()?.data.currentPromptHash);
    const currentOutbound = sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL ORDER BY updated_at DESC,id DESC LIMIT 1").get() as { provider_message_id: string };
    failNextSend = true;
    await inbound(tap("CONTINUE_ORDER"), "synthetic-blocked-follow-up");
    const selected = conversation();
    expect(selected?.state).toBe("FERTILIZER");
    // The fertilizer prompt was never delivered, so no new prompt is recorded and no Cancel Order is offered.
    expect(selected?.data.currentPromptActionIds ?? []).not.toContain("CANCEL_ORDER");
    const replay = { from: sender, id: "synthetic-unpresented-next-action", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: currentOutbound.provider_message_id }, interactive: tap("CONTINUE_ORDER") };
    expect(oldPromptId).toMatch(/^[a-f0-9]{64}$/);
    sends.length = 0;
    await callback([replay]);
    // Re-tapping Continue on the delivered offer re-presents the fertilizer step, without Cancel Order.
    expect(conversation()?.state).toBe("FERTILIZER");
    expect(buttons()).toEqual(["ADD_FERTILIZER", "SEEDS_ONLY"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
  });

  it.each(["en", "ur"] as const)("offers the single Continue button and safely restarts after typed $language cancellation", async (language) => {
    await inbound("START");
    await inbound(tap(language === "ur" ? "LANG_UR" : "LANG_EN"));
    expect(conversation()?.state).toBe("OFFER");
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);
    const cancel = await inbound(language === "ur" ? "منسوخ" : "CANCEL", `synthetic-cancel-${language}`);
    expect(conversation()?.state).toBe("CANCELLED");
    expect(body()).toContain(language === "ur" ? "منسوخ" : "cancelled");
    expect(sqlite.prepare("SELECT count(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT count(*) AS count FROM payments").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT count(*) AS count FROM capi_events").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE kind='WHATSAPP_INITIAL_LEAD_REPLY'").get()).toEqual({ status: "SENT" });
    const sendsAfterCancel = sends.length;
    await callback([cancel]);
    expect(sends).toHaveLength(sendsAfterCancel);
    await inbound(tap("CONTINUE_ORDER"), `synthetic-stale-continue-${language}`);
    expect(conversation()?.state).toBe("CANCELLED");
    expect(sqlite.prepare("SELECT count(*) AS count FROM orders").get()).toEqual({ count: 0 });
    await inbound("START", `synthetic-restart-${language}`);
    expect(conversation()?.state).toBe("LANGUAGE");
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
    expect(sqlite.prepare("SELECT count(*) AS count FROM orders").get()).toEqual({ count: 0 });
  });

  it("captures a signed customer transaction reference and rejects reuse on another payment", async () => {
    const first=await createSyntheticPaymentReviewOrder(sender,"reference-order-one");
    await inbound("SYNTHETIC-TXN-192001","synthetic-customer-reference-one",sender);
    expect(sqlite.prepare("SELECT customer_transaction_reference,review_state FROM payments WHERE id=?").get(first.paymentId)).toEqual({customer_transaction_reference:"SYNTHETIC-TXN-192001",review_state:"REVIEW"});
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(first.order.orderId)).toEqual({state:"PAYMENT_REVIEW"});
    const referenceAudit=sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='CUSTOMER_TRANSACTION_REFERENCE_SAVED'").get() as {metadata_json:string};
    expect(referenceAudit.metadata_json).toContain('"referenceHash"');
    expect(referenceAudit.metadata_json).not.toContain("SYNTHETIC-TXN-192001");
    sqlite.prepare("UPDATE payments SET customer_transaction_reference=? WHERE id=?").run("SYNTHETIC-TXN -192001",first.paymentId);

    const secondWa="923001234568";
    const second=await createSyntheticPaymentReviewOrder(secondWa,"reference-order-two");
    await inbound("SYNTHETIC-TXN-192001","synthetic-customer-reference-two",secondWa);
    expect(body()).toContain("already used");
    expect(sqlite.prepare("SELECT customer_transaction_reference,review_state FROM payments WHERE id=?").get(second.paymentId)).toEqual({customer_transaction_reference:null,review_state:"REVIEW"});
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(second.order.orderId)).toEqual({state:"PAYMENT_REVIEW"});
    expect(sqlite.prepare("SELECT count(*) AS count FROM capi_events WHERE event_name='Purchase'").get()).toEqual({count:0});
  });

  it("saves Admin reference with a hash audit, keeps REVIEW, and blocks PAID without verified settlement method", async () => {
    const testOrder=await createSyntheticPaymentReviewOrder(sender,"admin-reference-order");
    const disabledApiRequest=await adminPost(`/api/payments/${testOrder.paymentId}/request-transaction-reference`,{orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber},"false");
    expect(disabledApiRequest.status).toBe(503);
    expect(await disabledApiRequest.json()).toMatchObject({error:"REFERENCE_REQUEST_API_NOT_DEPLOYED"});
    expect(sqlite.prepare("SELECT count(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_TRANSACTION_REFERENCE_REQUEST'").get()).toEqual({count:0});
    const closedWindowRequest=await adminPost(`/api/payments/${testOrder.paymentId}/request-transaction-reference`,{orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber},"true");
    expect(closedWindowRequest.status).toBe(409);
    expect(await closedWindowRequest.json()).toMatchObject({error:"WHATSAPP_SERVICE_WINDOW_CLOSED_TEMPLATE_REQUIRED"});
    expect(sqlite.prepare("SELECT count(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_TRANSACTION_REFERENCE_REQUEST'").get()).toEqual({count:0});
    const saved=await adminPost(`/api/payments/${testOrder.paymentId}/transaction-reference`,{orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber,reference:"SYNTHETIC-ADMIN-TXN-192"});
    expect(saved.status, JSON.stringify({error:await saved.clone().json(),payment:sqlite.prepare("SELECT customer_transaction_reference,review_state FROM payments WHERE id=?").get(testOrder.paymentId),auditCount:sqlite.prepare("SELECT count(*) AS count FROM audit_log WHERE action='PAYMENT_TRANSACTION_REFERENCE_SAVED'").get()})).toBe(200);
    expect(await saved.json()).toMatchObject({ok:true,saved:true,paymentRemainsUnderReview:true,reference:"SYNTHETIC-ADMIN-TXN-192"});
    const audit=sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='PAYMENT_TRANSACTION_REFERENCE_SAVED'").get() as {metadata_json:string};
    expect(audit.metadata_json).toContain('"referenceHash"');
    expect(audit.metadata_json).not.toContain("SYNTHETIC-ADMIN-TXN-192");

    const approval=await adminPost(`/api/payments/${testOrder.paymentId}/approve`,{orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber,settlementEvidenceRef:"SYNTHETIC-BANK-RECORD-192",settlementConfirmed:true});
    expect(approval.status).toBe(409);
    expect(await approval.json()).toMatchObject({error:"PAYMENT_METHOD_NOT_VERIFIED"});
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(testOrder.order.orderId)).toEqual({state:"PAYMENT_REVIEW",payment_status:"PENDING"});
    expect(sqlite.prepare("SELECT review_state,customer_transaction_reference FROM payments WHERE id=?").get(testOrder.paymentId)).toEqual({review_state:"REVIEW",customer_transaction_reference:"SYNTHETIC-ADMIN-TXN-192"});

    const request=await adminPost(`/api/payments/${testOrder.paymentId}/request-transaction-reference`,{orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber});
    expect(request.status).toBe(409);
    expect(await request.json()).toMatchObject({error:"TRANSACTION_REFERENCE_ALREADY_SAVED"});
    expect(sqlite.prepare("SELECT count(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_TRANSACTION_REFERENCE_REQUEST'").get()).toEqual({count:0});
    expect(sqlite.prepare("SELECT count(*) AS count FROM capi_events WHERE event_name='Purchase'").get()).toEqual({count:0});
  });

  it("stores the provider inbound timestamp and leaves it unchanged for status-only callbacks", async () => {
    const message = await inbound("START", "synthetic-window-inbound");
    expect(lastInboundAt()).toBe(new Date(Number(message.timestamp)*1000).toISOString());
    const recordedAt = lastInboundAt();
    await callback([], [{ field: "messages", value: { metadata: { phone_number_id: phoneId }, statuses: [{ id: "synthetic-provider-status", status: "delivered" }] } }]);
    expect(lastInboundAt()).toBe(recordedAt);
  });

  it("keeps reminder delivery reconciliation off the customer webhook path", async () => {
    remindersEnabled = true;
    reminderAutomationEnabled = true;
    let syncAttempts = 0;
    beforeRun = async (sql) => {
      if (!sql.startsWith("UPDATE payment_reminder_v2_stages")) return;
      syncAttempts++;
      throw new Error("SYNTHETIC_REMINDER_SYNC_UNAVAILABLE");
    };

    await inbound("START", "synthetic-reminder-isolation-inbound");
    expect(conversation()?.state).toBe("LANGUAGE");
    expect(sends).toHaveLength(1);
    expect(syncAttempts).toBe(0);

    await expect(api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: vi.fn() } as unknown as ScheduledController, env())).rejects.toThrow("SYNTHETIC_REMINDER_SYNC_UNAVAILABLE");
    expect(syncAttempts).toBe(1);
  });

  it("runs the qualified reminder delivery reconciliation from Cron", async () => {
    remindersEnabled = true;
    reminderAutomationEnabled = true;
    await expect(api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: vi.fn() } as unknown as ScheduledController, env())).resolves.toBeUndefined();
  });

  it("reconciles recovery delivery from Cron while five-stage reminders are disabled", async () => {
    remindersEnabled = false;
    reminderAutomationEnabled = false;
    recoveryEnabled = true;
    let recoverySyncAttempts = 0;
    beforeRun = async (sql) => {
      if (sql.startsWith("UPDATE payment_choice_recovery_stages")) recoverySyncAttempts++;
    };
    await expect(api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: vi.fn() } as unknown as ScheduledController, env())).resolves.toBeUndefined();
    expect(recoverySyncAttempts).toBe(1);
  });

  it("marks stale initial reply processing as unresolved unknown acceptance without replay", async () => {
    const inboundId="synthetic-stale-initial-reply";
    const idempotencyKey=`welcome_reply:${inboundId}`;
    const staleAt=new Date(Date.now()-10*60_000).toISOString();
    await persistInboundLeadAccounting(db,inboundId,"ELIGIBLE_RESPONSE_ATTEMPTED","TEST_FIXTURE_ELIGIBLE",staleAt);
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,customer_id,kind,status,attempt_count,provider_message_id,last_error,created_at,updated_at) VALUES('synthetic-stale-outbound',?,NULL,NULL,'LANGUAGE_SELECTION','SENDING',1,NULL,NULL,?,?)").run(idempotencyKey,staleAt,staleAt);
    sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,last_error,available_at,created_at,updated_at) VALUES('synthetic-stale-job',?,'WHATSAPP_INITIAL_LEAD_REPLY','synthetic-stale-outbound',?,'PROCESSING',0,NULL,?,?,?)")
      .run(idempotencyKey,JSON.stringify({inboundId,locale:"en"}),staleAt,staleAt,staleAt);
    const sendsBefore=sends.length;
    await api.scheduled({scheduledTime:Date.now(),cron:"* * * * *",noRetry:vi.fn()} as unknown as ScheduledController,env());
    expect(sqlite.prepare("SELECT status,last_error FROM outbox_jobs WHERE id='synthetic-stale-job'").get()).toEqual({status:"UNKNOWN_ACCEPTANCE",last_error:"INITIAL_REPLY_PROCESSING_STALE"});
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE id='synthetic-stale-outbound'").get()).toEqual({status:"UNKNOWN_ACCEPTANCE",last_error:"INITIAL_REPLY_PROCESSING_STALE"});
    expect(sqlite.prepare("SELECT outcome,reason_code,accepted FROM whatsapp_lead_accounting").get()).toEqual({outcome:"UNRESOLVED_UNKNOWN_ACCEPTANCE",reason_code:"INITIAL_REPLY_PROCESSING_STALE",accepted:0});
    expect(sends).toHaveLength(sendsBefore);
  });

  it("accounts for an orphan initial-reply Queue message before acknowledging it", async () => {
    const inboundId="synthetic-orphan-initial-reply";
    await persistInboundLeadAccounting(db,inboundId,"ELIGIBLE_RESPONSE_ATTEMPTED","TEST_FIXTURE_ELIGIBLE");
    const message={body:{kind:"WHATSAPP_INITIAL_LEAD_REPLY",idempotencyKey:`welcome_reply:${inboundId}`,entityId:"synthetic-orphan-outbound",schemaVersion:1 as const},attempts:1,ack:vi.fn(),retry:vi.fn()};
    await api.queue({messages:[message]} as unknown as MessageBatch<typeof message.body>,env());
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT outcome,reason_code FROM whatsapp_lead_accounting").get()).toEqual({outcome:"UNRESOLVED_INITIAL_REPLY_CONTEXT",reason_code:"ORPHANED_OUTBOX_JOB"});
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='QUEUE_ORPHANED_OUTBOX_MESSAGE'").get()).toEqual({count:1});
  });

  it("permanently blocks a free-form reply retry after the original inbound event leaves the 24-hour window", async () => {
    const oldAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const inboundId = "synthetic-stale-reply";
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-old-event", `message:${inboundId}`, "MESSAGE", "synthetic-hash", "RECEIVED", "synthetic-correlation", oldAt);
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("synthetic-stale-conversation", sender, "LANGUAGE", "{}", inboundId, oldAt, oldAt, oldAt);
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,kind,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-stale-outbound", `conversation_reply:${inboundId}`, "CONVERSATION_REPLY", "FAILED", 1, oldAt, oldAt);
    const sentBefore = sends.length;
    const response = await callback([{ from: sender, id: inboundId, timestamp:String(Math.floor(Date.parse(oldAt)/1000)),type: "text", text: { body: "invalid-language" } }]);
    expect(response.status).toBe(200);
    expect(sends).toHaveLength(sentBefore);
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").get(`conversation_reply:${inboundId}`)).toEqual({ status: "PERMANENT_FAILURE", last_error: "WHATSAPP_SERVICE_WINDOW_CLOSED" });
    expect(lastInboundAt()).toBe(oldAt);
  });

  it("terminally blocks expired queued payment instructions without calling the provider", async () => {
    const oldAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const {order,selected}=await pendingPaymentFixture();
    sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(oldAt,sender);
    const message = { body: { kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", idempotencyKey: selected.idempotencyKey, entityId: order.orderId, schemaVersion: 1 as const }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    const sentBefore = sends.length;
    await api.queue({ messages: [message] } as unknown as MessageBatch<typeof message.body>, env());
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(sends).toHaveLength(sentBefore);
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").get(selected.idempotencyKey)).toEqual({ status: "QUARANTINED_NOT_FREE_ELIGIBLE" });
  });

  it("returns retryable 429 before mutation and accepts the signed retry after the durable window", async () => {
    const first = await inbound("START");
    for (let i = 1; i < 30; i++) await inbound("START");
    expect((await callback([first])).status).toBe(200);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_sender_admissions").get()).toEqual({ count: 30 });
    const before = conversation();
    const retry = { from: sender, id: "synthetic-throttled-retry", type: "text", text: { body: "START" } };
    const limited = await callback([retry]);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(conversation()).toEqual(before);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE provider_event_id=?").get(retry.id)).toEqual({ count: 0 });
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61000);
    try { expect((await callback([retry])).status).toBe(200); } finally { clock.mockRestore(); }
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_sender_admissions").get()).toEqual({ count: 31 });
  });

  it("exercises NON-PAYABLE bilingual composition, private receipt storage and Admin rejection without enabling a method or PAID", async () => {
    const order = await persistFlowSubmission(db, { fullName: "NON-PAYABLE Synthetic", deliveryAddress: "Synthetic test lane", nearbyPlace: "Synthetic Park", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false }, undefined, "synthetic-non-payable-tail", sender);
    const provider = new MockWhatsAppProvider();
    for (const method of ["JAZZCASH", "EASYPAISA", "BANK_TRANSFER"] as const) {
      await expect(selectPaymentMethod(db, order.orderId, method)).rejects.toThrow("PAYMENT_METHOD_NOT_ELIGIBLE");
      // Pure formatter input only: never persisted as a payable method or ownership proof.
      const config = { id: "NON-PAYABLE", method, displayName: method, enabled: true, sortOrder: 0, qrOwnerVerified: false, recipientName: "NON-PAYABLE FIXTURE", tillId: "NOT-AN-ACCOUNT", heading: "NON-PAYABLE TEST", headingUr: "NON-PAYABLE TEST", instructions: "TEST {amount} {recipientName} {tillId} {orderNumber}", instructionsUr: "ٹیسٹ {amount} {recipientName} {tillId} {orderNumber}", referenceInstruction: "TEST {orderNumber}", referenceInstructionUr: "ٹیسٹ {orderNumber}", receiptInstructions: "TEST ONLY", receiptInstructionsUr: "صرف ٹیسٹ" };
      for (const locale of ["en", "ur"] as const) {
        const copy = formatPaymentMessage(order.orderNumber, 125, config, locale);
        expect(copy).toContain("125");
        expect(copy).toContain("NON-PAYABLE");
        expect(copy).not.toMatch(/\{(amount|orderNumber|recipientName|tillId)\}/);
        await provider.sendPaymentInstructions("synthetic-only", copy, { body: new Uint8Array([1, 2, 3]).buffer, mimeType: "image/png" });
      }
    }
    expect(provider.sent.filter((item) => item.kind === "payment-qr")).toHaveLength(6);
    const put = vi.fn(async (_key: string, _body: ArrayBuffer, options: R2PutOptions) => options);
    const receipt = await storeReceipt({ put } as unknown as R2Bucket, order.orderNumber, { body: new Uint8Array([1, 2, 3]).buffer, size: 3, mimeType: "image/png", mediaId: "NON-PAYABLE-SYNTHETIC" });
    expect(put.mock.calls[0]?.[2]).toMatchObject({ httpMetadata: { cacheControl: "private, no-store" } });
    const payment = sqlite.prepare("SELECT id FROM payments WHERE order_id=?").get(order.orderId)!;
    sqlite.prepare("UPDATE orders SET state='PAYMENT_REVIEW' WHERE id=?").run(order.orderId);
    sqlite.prepare("UPDATE payments SET review_state='REVIEW' WHERE id=?").run(payment.id);
    sqlite.prepare("INSERT INTO payment_receipts(id,order_id,payment_id,provider_media_id,r2_object_key,mime_type,size_bytes,sha256,submitted_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run("synthetic-receipt", order.orderId, payment.id, "NON-PAYABLE-SYNTHETIC", receipt.objectKey, "image/png", 3, receipt.sha256, "2026-01-01", "2026-01-01");
    const adminEnv = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
    const headers = { "cf-access-authenticated-user-email": "admin@example.test" };
    const csrf = await admin.fetch(new Request("https://admin.example.test/api/csrf", { headers }), adminEnv);
    const { csrfToken } = await csrf.json() as { csrfToken: string };
    const response = await admin.fetch(new Request(`https://admin.example.test/api/payments/${payment.id}/reject`, { method: "POST", headers: { ...headers, "content-type": "application/json", origin: "https://admin.example.test", cookie: `__Host-gfs_admin_csrf=${csrfToken}`, "x-csrf-token": csrfToken }, body: JSON.stringify({ orderId: order.orderId, confirmation: order.orderNumber, reason: "NON-PAYABLE SYNTHETIC TEST - no funds" }) }), adminEnv);
    expect(response.status).toBe(200);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(order.orderId)).toEqual({ state: "PAYMENT_REJECTED", payment_status: "REJECTED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events WHERE event_name='Purchase'").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_methods WHERE enabled=1 OR qr_owner_verified=1").get()).toEqual({ count: 0 });
  });

  it("allows a returning exempt tester order without rewriting historical delivery details", async () => {
    sqlite.prepare("INSERT INTO cooldown_exemptions(wa_id,reason,created_by,created_at) VALUES (?,?,?,?)").run(sender, "SYNTHETIC_TEST", "synthetic-admin", "2026-01-01");
    const submission = { fullName: "Synthetic First", deliveryAddress: "First synthetic street", nearbyPlace: "Synthetic Park", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false };
    const first = await persistFlowSubmission(db, submission, undefined, "synthetic-first-order", sender);
    const second = await persistFlowSubmission(db, { ...submission, fullName: "Synthetic Second", deliveryAddress: "Second synthetic street" }, undefined, "synthetic-second-order", sender);
    expect(second.orderId).not.toBe(first.orderId);
    expect(sqlite.prepare("SELECT full_name,delivery_address,wa_id FROM customers WHERE id=?").get(first.customerId)).toEqual({ full_name: "Synthetic First", delivery_address: "First synthetic street", wa_id: sender });
    expect(sqlite.prepare("SELECT full_name,delivery_address,normalized_whatsapp_number FROM customers WHERE id=?").get(second.customerId)).toEqual({ full_name: "Synthetic Second", delivery_address: "Second synthetic street", normalized_whatsapp_number: `+${sender}` });
    expect((await getLatestOrderForWaId(db, sender, second.orderId))?.id).toBe(second.orderId);
    expect((await getLatestOrderForWaId(db, "923009999999", second.orderId))).toBeUndefined();
  });
  it.each(["en", "ur"] as const)("persists one %s lead/order with every payment method disabled", async (locale) => {
    await reachReview(locale, true);
    if (locale === "ur") expect(body()).not.toMatch(/Delivery:|TOTAL:|Synthetic seeds|Synthetic fertilizer/);
    const confirmation = await inbound(tap("PLACE_ORDER"));
    expect(conversation()?.state).toBe("COMPLETE");
    const order = sqlite.prepare("SELECT * FROM orders").get()!;
    expect(order).toMatchObject({ state: "DETAILS_COMPLETED", payment_status: "PENDING", total_payable: 200 });
    expect(conversation()?.data.amountPkr).toBe(order.total_payable);
    expect(body()).toContain(String(order.order_number));
    expect(body()).toContain("200");
    expect(body()).toContain(locale === "ur" ? "کوئی ادائیگی کی درخواست نہیں بھیجی گئی" : "no payment request was sent");
    expect(buttons()).toEqual(["CHECK_ORDER"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM leads").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT wa_id FROM customers").get()).toEqual({ wa_id: sender });
    expect(sqlite.prepare("SELECT method,review_state FROM payments").get()).toEqual({ method: null, review_state: "PENDING" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_methods WHERE enabled=1 OR qr_owner_verified=1").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT kind,status FROM outbox_jobs ORDER BY kind").all()).toEqual([{ kind: "CAPI_LEAD", status: "QUARANTINED_CAPI_RELEASE_OFF" }, { kind: "WHATSAPP_INITIAL_LEAD_REPLY", status: "SENT" }]);
    expect(queueSend).not.toHaveBeenCalled();
    const beforeReplay = sends.length;
    await callback([confirmation]);
    expect(sends).toHaveLength(beforeReplay);
    for (const id of ["PAY_JAZZCASH", "PAY_EASYPAISA", "PAY_BANK_TRANSFER", "PAYMENT_HELP", "UNKNOWN_CALLBACK"]) {
      const before = conversation();
      await inbound(tap(id));
      expect(conversation()).toEqual(before);
      expect(buttons()).toEqual(["CHECK_ORDER"]);
      expect(body()).not.toMatch(/Choose a verified|JazzCash|Easypaisa|Bank Transfer/);
    }
    await inbound(tap("CHECK_ORDER"));
    expect(body()).toContain(String(order.order_number));
    if (locale === "ur") expect(body()).not.toMatch(/Payment|Order status/);
    await inbound("START");
    expect(conversation()?.data.language).toBe(locale);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
  });

  it("does not reinterpret a delivered field callback after later progress", async () => {
    await inbound("START"); await inbound("2"); await inbound("2");
    await inbound("Synthetic Province");
    const name = await inbound("Synthetic Customer");
    await inbound("123 Synthetic Street");
    const before = conversation();
    const count = sends.length;
    await callback([name]);
    expect(conversation()).toEqual(before);
    expect(sends).toHaveLength(count);
  });

  it.each([tap("PAY_JAZZCASH"), tap("UNKNOWN_CALLBACK"), tap(""), "JAZZCASH", "START", { type: "nfm_reply", nfm_reply: { response_json: '{"orderId":"untrusted-order","orderNumber":"FS-UNTRUSTED"}' } }])("rejects stale/invalid callback %j without treating it as a name", async (input) => {
    await inbound("START"); await inbound("1"); await inbound("2"); await inbound("Synthetic Province");
    const before = conversation();
    await inbound(input);
    expect(conversation()?.state).toBe(before?.state);
    const actualData = { ...conversation()!.data }, expectedData = { ...before!.data };
    delete actualData.currentPromptHash; delete actualData.currentPromptActionIds;
    delete expectedData.currentPromptHash; delete expectedData.currentPromptActionIds;
    delete actualData.currentPromptPresentedAt; delete expectedData.currentPromptPresentedAt;
    expect(actualData).toEqual(expectedData);
    expect(body()).toContain("انتخاب");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(queueSend).not.toHaveBeenCalled();
  });

  it("retains a valid order selection after its confirmation reply is blocked", async () => {
    await reachReview("ur");
    failNextSend = true;
    const confirmation = await inbound(tap("PLACE_ORDER"));
    expect(conversation()?.state).toBe("COMPLETE");
    expect(conversation()?.data.currentPromptHash).toBeUndefined();
    expect(sqlite.prepare("SELECT status FROM outbound_messages WHERE idempotency_key=?").get(`conversation_reply:${confirmation.id}`)).toEqual({ status: "FAILED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events").get()).toEqual({ count: 1 });
  });

  it("keeps a timed-out send unresolved and never retries unknown acceptance", async () => {
    await reachReview("en");
    const sentBefore = sends.length;
    timeoutNextSend = true;
    const confirmation = await inbound(tap("PLACE_ORDER"), "synthetic-meta-timeout");
    expect(conversation()?.state).toBe("COMPLETE");
    expect(sends).toHaveLength(sentBefore);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
    await callback([confirmation]);
    expect(conversation()?.state).toBe("COMPLETE");
    expect(sends).toHaveLength(sentBefore);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
  });

  it("does not make the next COD prompt actionable after its reply is blocked", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en");
    failNextSend = true;
    await inbound(tap("PLACE_ORDER"), "synthetic-place-order-send-failure");
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(conversation()?.data.currentPromptHash).toBeUndefined();
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
    await inbound(tap("CONFIRM_COD_ORDER"), "synthetic-unpresented-cod-confirmation");
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(conversation()?.data.currentPromptHash).toBeUndefined();
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM leads").get()).toEqual({ count: 1 });
  });

  it("does not roll back or duplicate Image1 when Meta accepts before the D1 acknowledgement write retries", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en");
    const sentBefore = sends.length;
    const confirmation = await inbound(tap("PLACE_ORDER"), "synthetic-provider-accepted-d1-ack-failure");
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(sends).toHaveLength(sentBefore + 1);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE kind='PAYMENT_CHOICE'").get()).toEqual({ count: 1 });
    await callback([confirmation]);
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(sends).toHaveLength(sentBefore + 1);
  });

  it("fails closed against duplicate Image1 sends when all acknowledgement retries fail after provider acceptance", async () => {
    await enableAuditedCodPolicy();
    codEnabled = true;
    await reachReview("en");
    const sentBefore = sends.length;
    const confirmation = await inbound(tap("PLACE_ORDER"), "synthetic-provider-accepted-persistent-d1-ack-failure");
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(sends).toHaveLength(sentBefore + 1);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE kind='PAYMENT_CHOICE'").get()).toEqual({ count: 1 });
    await callback([confirmation]);
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(sends).toHaveLength(sentBefore + 1);
  });

  it("rejects a signed batch containing a callback without its phone identity", async () => {
    const response = await callback([], [{ field: "messages", value: { messages: [{ from: sender, id: "synthetic-missing-phone", type: "text", text: { body: "START" } }] } }]);
    expect(response.status).toBe(403);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT action FROM audit_log").all()).toEqual([{ action: "WHATSAPP_CALLBACK_REJECTED" }]);
    expect(sends).toHaveLength(0);
  });

  it("records only privacy-safe version-attributed webhook outcomes", async () => {
    await inbound("START", "synthetic-version-observation");
    const row = sqlite.prepare("SELECT entity_id,correlation_id,metadata_json FROM audit_log WHERE action='WHATSAPP_WEBHOOK_RUNTIME_OBSERVED'").get() as { entity_id: string; correlation_id: string; metadata_json: string };
    const metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
    expect(row.entity_id).toBe("synthetic-worker-version");
    expect(row.correlation_id).toMatch(/^[0-9a-f]{64}$/);
    expect(metadata).toMatchObject({ workerVersion: "synthetic-worker-version", resultCode: "ACCEPTED", eventCount: 1, handledEvents: 1, autoReplies: 0, webhooks: 1 });
    expect(JSON.stringify(row)).not.toContain(sender);
    expect(JSON.stringify(row)).not.toContain("synthetic-version-observation");
  });

  it("Task119: webhook runtime observations are one bounded aggregate row per version and hour, with exact totals", async () => {
    for (let index = 0; index < 4; index += 1) await inbound("START", `synthetic-aggregate-${index}`, `92300555000${index}`);
    const rows = sqlite.prepare("SELECT id,created_at,metadata_json FROM audit_log WHERE action='WHATSAPP_WEBHOOK_RUNTIME_OBSERVED'").all() as Array<{ id: string; created_at: string; metadata_json: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toMatch(/^wrt:synthetic-worker-version:\d{4}-\d{2}-\d{2}T\d{2}$/);
    const metadata = JSON.parse(rows[0]!.metadata_json) as { webhooks: number; eventCount: number; handledEvents: number; lastAt: string };
    expect(metadata).toMatchObject({ webhooks: 4, eventCount: 4, handledEvents: 4 });
    expect(Date.parse(metadata.lastAt)).toBeGreaterThanOrEqual(Date.parse(rows[0]!.created_at));
  });

  it("keeps invalid contact input and stale review buttons from advancing the entry", async () => {
    await reachReview("ur");
    await inbound("BACK");
    expect(conversation()?.state).toBe("CONTACT");
    for (const value of ["not a number", tap("PLACE_ORDER")]) {
      const before = conversation();
      await inbound(value);
      expect(conversation()?.state).toBe(before?.state);
      const actualData = { ...conversation()!.data }, expectedData = { ...before!.data };
      delete actualData.currentPromptHash; delete actualData.currentPromptActionIds;
      delete expectedData.currentPromptHash; delete expectedData.currentPromptActionIds;
      delete actualData.currentPromptPresentedAt; delete expectedData.currentPromptPresentedAt;
      expect(actualData).toEqual(expectedData);
      expect(buttons()).toEqual([]);
    }
  });

  it.each(["PAYMENT_METHOD", "PAYMENT_PENDING"])("rejects historical payment taps in %s with disabled methods", async (state) => {
    await reachReview("ur"); await inbound(tap("PLACE_ORDER"));
    sqlite.prepare("UPDATE whatsapp_conversations SET state=? WHERE wa_id=?").run(state, sender);
    const order = sqlite.prepare("SELECT * FROM orders").get();
    const payment = sqlite.prepare("SELECT * FROM payments").get();
    for (const id of ["PAY_JAZZCASH", "PAY_EASYPAISA", "PAY_BANK_TRANSFER", "PAYMENT_HELP"]) {
      await inbound(tap(id));
      expect(body()).not.toContain("تصدیق شدہ ادائیگی کا طریقہ منتخب");
      expect(buttons()).toEqual(["CHECK_ORDER"]);
      expect(sqlite.prepare("SELECT * FROM orders").get()).toEqual(order);
      expect(sqlite.prepare("SELECT * FROM payments").get()).toEqual(payment);
      expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind LIKE 'WHATSAPP_PAYMENT%'").get()).toEqual({ count: 0 });
    }
  });

  it.each(["en", "ur"] as const)("queues a reasoned clearer-receipt notice, sends it once in the %s service window, and preserves REVIEW", async (locale) => {
    const testOrder = await createSyntheticPaymentReviewOrder(sender, `clearer-receipt-${locale}`);
    const inboundId = `synthetic-clearer-window-${locale}`;
    const now = new Date().toISOString();
    sqlite.prepare("UPDATE customers SET wa_id=NULL,whatsapp_number=?,normalized_whatsapp_number=NULL WHERE id=?").run(sender, testOrder.order.customerId);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_REVIEW',state_data=?,last_inbound_message_id=?,last_inbound_at=?,updated_at=? WHERE wa_id=?").run(JSON.stringify({ language: locale, orderId: testOrder.order.orderId, orderNumber: testOrder.order.orderNumber }), inboundId, now, now, sender);
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run(`event-${locale}`, `message:${inboundId}`, "MESSAGE", "synthetic-payload-hash", "RECEIVED", `correlation-${locale}`, now);
    const receiptId = `receipt-clearer-receipt-${locale}`;

    const response = await adminPost(`/api/payments/${testOrder.paymentId}/request-clearer-receipt`, { orderId: testOrder.order.orderId, confirmation: testOrder.order.orderNumber, reasonCode: "TEST_IMAGE_NOT_PAYMENT_PROOF" }, "true", { send: queueSend });
    expect(response.status).toBe(202);
    expect(queueSend).toHaveBeenCalledOnce();
    const job = sqlite.prepare("SELECT idempotency_key,kind,status,payload_json FROM outbox_jobs WHERE entity_id=? AND kind='WHATSAPP_CLEARER_RECEIPT'").get(testOrder.order.orderId) as { idempotency_key:string;kind:string;status:string;payload_json:string };
    expect(job).toMatchObject({ kind:"WHATSAPP_CLEARER_RECEIPT",status:"QUEUED" });
    expect(JSON.parse(job.payload_json)).toMatchObject({ orderId:testOrder.order.orderId,paymentId:testOrder.paymentId,receiptId,reasonCode:"TEST_IMAGE_NOT_PAYMENT_PROOF" });
    const audit = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='REQUEST_CLEARER_RECEIPT' AND entity_id=?").get(testOrder.paymentId) as { metadata_json:string };
    expect(audit.metadata_json).toContain('"reasonCode":"TEST_IMAGE_NOT_PAYMENT_PROOF"');

    const queued = queueSend.mock.calls[0]?.[0] as { kind:string;idempotencyKey:string;entityId:string;schemaVersion:1 };
    const queuedMessage = { body:queued,attempts:1,ack:vi.fn(),retry:vi.fn() };
    const sendCount = sends.length;
    await api.queue({ messages:[queuedMessage] } as never,env());
    expect(queuedMessage.ack).toHaveBeenCalledOnce();
    expect(queuedMessage.retry).not.toHaveBeenCalled();
    expect(sends).toHaveLength(sendCount+1);
    expect(body()).toBe(locale === "ur"
      ? `آپ نے آرڈر ${testOrder.order.orderNumber} کے لیے جو تصویر بھیجی ہے وہ ٹیسٹ تصویر ہے، ادائیگی کا ثبوت نہیں۔ کوئی ادائیگی تصدیق شدہ نہیں ہے۔ اگر آپ نے ادائیگی کی ہے تو براہِ کرم اس آرڈر کی واضح اور اصل رسید اپ لوڈ کریں۔ آپ کی ادائیگی ایڈمن کے جائزے میں رہے گی۔`
      : `The image you sent for order ${testOrder.order.orderNumber} is a test image, not payment proof. No payment has been confirmed. If you have paid, please upload a clear genuine receipt for this order. Your payment remains under Admin review.`);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(testOrder.order.orderId)).toEqual({ state:"PAYMENT_REVIEW",payment_status:"PENDING" });
    expect(sqlite.prepare("SELECT review_state FROM payments WHERE id=?").get(testOrder.paymentId)).toEqual({ review_state:"REVIEW" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE id=?").get(receiptId)).toEqual({ count:1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(testOrder.order.orderId)).toEqual({ count:1 });
    expect(sqlite.prepare("SELECT status,provider_message_id FROM outbound_messages WHERE idempotency_key=?").get(job.idempotency_key)).toMatchObject({ status:"SENT",provider_message_id:"synthetic-outbound-1" });
    expect(sqlite.prepare("SELECT status,attempts FROM outbox_jobs WHERE idempotency_key=?").get(job.idempotency_key)).toEqual({ status:"SENT",attempts:1 });

    const replay = { body:queued,attempts:2,ack:vi.fn(),retry:vi.fn() };
    await api.queue({ messages:[replay] } as never,env());
    expect(replay.ack).toHaveBeenCalledOnce();
    expect(replay.retry).not.toHaveBeenCalled();
    expect(sends).toHaveLength(sendCount+1);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(testOrder.order.orderId)).toEqual({ count:1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE idempotency_key=?").get(job.idempotency_key)).toEqual({ count:1 });
  });

  it("requires the test-image reason and refuses clearer-receipt sending after the service window", async () => {
    const testOrder = await createSyntheticPaymentReviewOrder(sender, "clearer-receipt-expired-window");
    const oldAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const inboundId = "synthetic-clearer-expired-window";
    sqlite.prepare("UPDATE customers SET wa_id=NULL,whatsapp_number=?,normalized_whatsapp_number=NULL WHERE id=?").run(sender, testOrder.order.customerId);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_REVIEW',last_inbound_message_id=?,last_inbound_at=?,updated_at=? WHERE wa_id=?").run(inboundId, oldAt, oldAt, sender);
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("event-clearer-expired", `message:${inboundId}`, "MESSAGE", "synthetic-expired-payload", "RECEIVED", "correlation-clearer-expired", oldAt);
    const invalidReason = await adminPost(`/api/payments/${testOrder.paymentId}/request-clearer-receipt`, { orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber,reasonCode:"FREE_TEXT_NOT_ALLOWED" }, "true", { send:queueSend });
    expect(invalidReason.status).toBe(400);
    const closedWindow = await adminPost(`/api/payments/${testOrder.paymentId}/request-clearer-receipt`, { orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber,reasonCode:"TEST_IMAGE_NOT_PAYMENT_PROOF" }, "true", { send:queueSend });
    expect(closedWindow.status).toBe(409);
    expect(await closedWindow.json()).toMatchObject({ error:"WHATSAPP_SERVICE_WINDOW_CLOSED_TEMPLATE_REQUIRED" });
    expect(queueSend).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs WHERE kind='WHATSAPP_CLEARER_RECEIPT'").get()).toEqual({ count:0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='REQUEST_CLEARER_RECEIPT'").get()).toEqual({ count:0 });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id=?").get(testOrder.order.orderId)).toEqual({ state:"PAYMENT_REVIEW",payment_status:"PENDING" });
    expect(sqlite.prepare("SELECT review_state FROM payments WHERE id=?").get(testOrder.paymentId)).toEqual({ review_state:"REVIEW" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts WHERE order_id=?").get(testOrder.order.orderId)).toEqual({ count:1 });
  });

  it("retries a failed queue publish without duplicate audit and keeps the original reason code", async () => {
    const testOrder = await createSyntheticPaymentReviewOrder(sender, "clearer-receipt-queue-retry");
    const now = new Date().toISOString();
    const inboundId = "synthetic-clearer-queue-retry";
    sqlite.prepare("UPDATE customers SET wa_id=NULL,whatsapp_number=?,normalized_whatsapp_number=NULL WHERE id=?").run(sender, testOrder.order.customerId);
    sqlite.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_REVIEW',last_inbound_message_id=?,last_inbound_at=?,updated_at=? WHERE wa_id=?").run(inboundId, now, now, sender);
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("event-clearer-queue-retry", `message:${inboundId}`, "MESSAGE", "synthetic-retry-payload", "RECEIVED", "correlation-clearer-queue-retry", now);
    queueSend.mockRejectedValueOnce(new Error("synthetic queue failure"));
    const request = () => adminPost(`/api/payments/${testOrder.paymentId}/request-clearer-receipt`, { orderId:testOrder.order.orderId,confirmation:testOrder.order.orderNumber,reasonCode:"TEST_IMAGE_NOT_PAYMENT_PROOF" }, "true", { send:queueSend });
    const first = await request();
    expect(first.status).toBe(503);
    expect(sqlite.prepare("SELECT status,last_error FROM outbox_jobs WHERE kind='WHATSAPP_CLEARER_RECEIPT'").get()).toEqual({ status:"RETRY",last_error:"QUEUE_DISPATCH_FAILED" });
    const second = await request();
    expect(second.status).toBe(202);
    expect(queueSend).toHaveBeenCalledTimes(2);
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE kind='WHATSAPP_CLEARER_RECEIPT'").get()).toEqual({ status:"QUEUED" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='REQUEST_CLEARER_RECEIPT'").get()).toEqual({ count:1 });
    const job = sqlite.prepare("SELECT payload_json FROM outbox_jobs WHERE kind='WHATSAPP_CLEARER_RECEIPT'").get() as { payload_json:string };
    expect(JSON.parse(job.payload_json)).toMatchObject({ reasonCode:"TEST_IMAGE_NOT_PAYMENT_PROOF" });
  });

  it("fails closed on legacy queued payment work with all methods disabled", async () => {
    await reachReview("en"); await inbound(tap("PLACE_ORDER"));
    const order = sqlite.prepare("SELECT id,order_number,total_payable FROM orders").get()!;
    const beforeOrder = sqlite.prepare("SELECT * FROM orders").get();
    const beforePayment = sqlite.prepare("SELECT * FROM payments").get();
    const now = new Date().toISOString();
    const key = "synthetic-legacy-payment-job";
    sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING',?,?,?)").run(key, key, "WHATSAPP_PAYMENT_INSTRUCTIONS", String(order.id), JSON.stringify({ orderId: order.id, orderNumber: order.order_number, amount: order.total_payable, method: "JAZZCASH", locale: "en", recipient: sender, message: "Synthetic stale payment text" }), now, now, now);
    const count = sends.length;
    const ack = vi.fn(); const retry = vi.fn();
    const message = { body: { kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", idempotencyKey: key, entityId: order.id, schemaVersion: 1 }, attempts: 1, ack, retry };
    await api.queue({ messages: [message] } as never, env());
    expect(sends).toHaveLength(count);
    expect(ack).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").get(key)).toEqual({ status: "QUARANTINED_ORDER_NOT_PENDING" });
    expect(sends).toHaveLength(count);
    expect(sqlite.prepare("SELECT * FROM orders").get()).toEqual(beforeOrder);
    expect(sqlite.prepare("SELECT * FROM payments").get()).toEqual(beforePayment);
    expect(sqlite.prepare("SELECT event_name,send_status FROM capi_events").all()).toEqual([{ event_name: "Lead", send_status: "QUARANTINED_CAPI_RELEASE_OFF" }]);
  });
});

describe("GFS-403 cancellation reasons, feedback, and immutable stage facts", () => {
  it("creates the held order through a signed webhook callback for the exact test recipient", async () => {
    await enableSyntheticPaymentMethod("JAZZCASH");
    await enableSyntheticPaymentMethod("EASYPAISA");
    await reachReview("en");
    const priorCustomer = { id: "synthetic-existing-test-customer", fullName: "Existing Synthetic Test Contact", address: "Existing Synthetic Address" };
    const now = new Date().toISOString();
    sqlite.prepare("INSERT INTO customers (id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(priorCustomer.id, sender, priorCustomer.fullName, priorCustomer.address, "Synthetic Place", "Synthetic City", "03000000000", "923000000000", "synthetic-existing-address-hash", now, now);
    qrAvailable = true;
    const testRuntime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_TEST_ORDER_ENABLED: "true", COD_TESTER_WA_ID: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 60_000).toISOString() };
    await inbound(tap("CONFIRM_ORDER"), "synthetic-signed-test-order-confirm", sender, testRuntime);
    expect(conversation()?.state).toBe("PAYMENT_METHOD");
    expect(buttons()).toEqual(["PAY_JAZZCASH", "PAY_EASYPAISA"]);
    expect(buttons()).not.toContain("COD");
    expect(body()).toContain("ADVANCE PAYMENT*\n*Rs.");
    const order = sqlite.prepare("SELECT id,order_number,test_order,financial_fulfillment_hold,total_payable,state,payment_status FROM orders").get() as { id: string; order_number: string; test_order: number; financial_fulfillment_hold: number; total_payable: number; state: string; payment_status: string };
    expect(order).toMatchObject({ test_order: 1, financial_fulfillment_hold: 1, state: "DETAILS_COMPLETED", payment_status: "PENDING" });
    expect(conversation()?.data.orderId).toBe(order.id);
    expect(conversation()?.data.orderNumber).toBe(order.order_number);
    expect(sqlite.prepare("SELECT id,wa_id,full_name,delivery_address FROM customers").all()).toEqual([{ id: priorCustomer.id, wa_id: sender, full_name: priorCustomer.fullName, delivery_address: priorCustomer.address }]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM order_eligibility_locks").get()).toEqual({ count: 0 });
    await inbound(tap("PAY_JAZZCASH"), "synthetic-signed-test-order-method", sender, testRuntime);
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(order.id)).toEqual({ method: "JAZZCASH", review_state: "PENDING", expected_amount: order.total_payable });
    expect(sqlite.prepare("SELECT state,payment_status,test_order,financial_fulfillment_hold FROM orders WHERE id=?").get(order.id)).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING", test_order: 1, financial_fulfillment_hold: 1 });
    expect(sqlite.prepare("SELECT kind,status FROM outbox_jobs WHERE entity_id=? AND kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get(order.id)).toEqual({ kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", status: "SENT" });
    expect(qrReads).toBe(1);
    expect(sends.some((message) => message.type === "image")).toBe(true);
    expect(sqlite.prepare("SELECT kind,status,provider_message_id FROM outbound_messages WHERE order_id=? AND kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') ORDER BY kind").all(order.id)).toMatchObject([
      { kind: "WHATSAPP_PAYMENT_QR", status: "SENT", provider_message_id: expect.any(String) },
      { kind: "WHATSAPP_PAYMENT_TEXT", status: "SENT", provider_message_id: expect.any(String) }
    ]);
  });

  it("holds a test order across payment selection, Queue delivery, and audited Admin cancellation", async () => {
    await reachReview("en");
    const submission = { fullName: "NON-PAYABLE Synthetic", deliveryAddress: "SYNTHETIC HELD API SELECTION", nearbyPlace: "SYNTHETIC ONLY", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false };
    await expect(persistFlowSubmission(db, submission, undefined, "SYNTHETIC-MISSING-CANONICAL-RECIPIENT", undefined, undefined, true)).rejects.toThrow("TEST_ORDER_CANONICAL_RECIPIENT_REQUIRED");
    const saved = await persistFlowSubmission(db, submission, undefined, "SYNTHETIC-HELD-API-SELECTION", sender, undefined, true);
    const held = sqlite.prepare("SELECT id,order_number,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason,total_payable,state,payment_status FROM orders").get() as { id: string; order_number: string; test_order: number; financial_fulfillment_hold: number; financial_fulfillment_hold_reason: string; total_payable: number; state: string; payment_status: string };
    expect(sqlite.prepare("SELECT wa_id FROM customers WHERE id=?").get(saved.customerId)).toEqual({ wa_id: sender });
    expect(held).toMatchObject({ test_order: 1, financial_fulfillment_hold: 1, financial_fulfillment_hold_reason: "RECIPIENT_SCOPED_TEST_ORDER", state: "DETAILS_COMPLETED", payment_status: "PENDING" });
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(held.id)).toEqual({ method: null, review_state: "PENDING", expected_amount: held.total_payable });
    await enableSyntheticPaymentMethod("EASYPAISA");
    const selected = await selectPaymentMethod(db, held.id, "EASYPAISA", "en", sender, "synthetic-held-method-selection");
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(held.id)).toEqual({ method: "EASYPAISA", review_state: "PENDING", expected_amount: held.total_payable });
    expect(sqlite.prepare("SELECT state,payment_status,test_order,financial_fulfillment_hold FROM orders WHERE id=?").get(held.id)).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING", test_order: 1, financial_fulfillment_hold: 1 });
    expect(sqlite.prepare("SELECT kind,status FROM outbox_jobs WHERE entity_id=? AND kind='WHATSAPP_PAYMENT_INSTRUCTIONS'").get(held.id)).toEqual({ kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", status: expect.stringMatching(/^(PENDING|QUARANTINED_NOT_FREE_ELIGIBLE)$/) });
    qrAvailable = true;
    await runPaymentJob(held.id, selected.idempotencyKey, { ...(env() as unknown as Record<string, unknown>), WHATSAPP_TEST_ORDER_ENABLED: "true", WHATSAPP_TEST_RECIPIENT: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 60_000).toISOString() });
    expect(sqlite.prepare("SELECT kind FROM outbound_messages WHERE order_id=? AND kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') ORDER BY kind").all(held.id)).toEqual([{ kind: "WHATSAPP_PAYMENT_QR" }, { kind: "WHATSAPP_PAYMENT_TEXT" }]);
    const paymentBeforeCancel = sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(held.id);
    const cancelled = await adminPost(`/api/orders/${held.id}/cancel`, { confirmation: held.order_number, reason: "SYNTHETIC TEST COMPLETE" });
    expect(cancelled.status).toBe(200);
    expect(sqlite.prepare("SELECT state,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason FROM orders WHERE id=?").get(held.id)).toEqual({ state: "CANCELLED", test_order: 1, financial_fulfillment_hold: 1, financial_fulfillment_hold_reason: "RECIPIENT_SCOPED_TEST_ORDER" });
    expect(sqlite.prepare("SELECT method,review_state,expected_amount FROM payments WHERE order_id=?").get(held.id)).toEqual(paymentBeforeCancel);
    expect(sqlite.prepare("SELECT action,actor_type,actor_id FROM audit_log WHERE action='ORDER_CANCELLED' AND entity_id=?").get(held.id)).toEqual({ action: "ORDER_CANCELLED", actor_type: "ADMIN", actor_id: "admin@example.test" });
  });

  it.each(["en", "ur"] as const)("uses the distinct OFFER action and completes optional %s feedback without creating an order", async (locale) => {
    await inbound("START");
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);
    expect(buttonTitles()).toHaveLength(1);
    legacyTwoButtonOffer();

    await inbound(tap("CANCEL_OFFER"), `gfs403-cancel-${locale}`);
    expect(conversation()?.state).toBe("CANCELLED");
    if (locale === "ur") expect(body()).toContain("منسوخ");
    expect(listRows().map((row) => row.id)).toContain("SKIP_FEEDBACK");
    expect(sqlite.prepare("SELECT original_stage,language,order_id,masked_conversation_ref FROM checkout_cancellation_events").get()).toEqual({ original_stage: "OFFER", language: locale, order_id: null, masked_conversation_ref: "***4567" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payments").get()).toEqual({ count: 0 });

    await inbound({ type: "list_reply", list_reply: { id: "CANCEL_REASON_COD_FEE", title: "Synthetic reason" } }, `gfs403-reason-${locale}`);
    expect(buttons()).toEqual(["ADD_SUGGESTION", "SKIP_SUGGESTION"]);
    expect(body()).toContain("125");
    await inbound(tap("ADD_SUGGESTION"), `gfs403-add-${locale}`);
    await inbound("  Please add clearer delivery timing.  ", `gfs403-suggestion-${locale}`);
    expect((conversation()?.data.cancellationFeedback as { phase?: string }).phase).toBe("COMPLETE");
    expect(sqlite.prepare("SELECT reason_code FROM checkout_cancellation_feedback_events WHERE event_type='REASON'").get()).toEqual({ reason_code: "COD_COLLECTION_FEE" });
    expect(sqlite.prepare("SELECT suggestion FROM checkout_cancellation_feedback_events WHERE event_type='SUGGESTION'").get()).toEqual({ suggestion: "Please add clearer delivery timing." });
    await inbound("START", `gfs403-restart-${locale}`);
    expect(conversation()?.state).toBe("LANGUAGE");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM checkout_cancellation_events").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM checkout_cancellation_feedback_events WHERE event_type='RESTARTED'").get()).toEqual({ count: 1 });
  });

  it("accepts legacy OFFER cancellation, classifies REVIEW and other pre-submission stages, and keeps states independent", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    legacyTwoButtonOffer();
    await inbound(tap("CANCEL_ORDER"), "gfs403-legacy-offer");
    expect(sqlite.prepare("SELECT original_stage FROM checkout_cancellation_events WHERE provider_event_id='message:gfs403-legacy-offer'").get()).toEqual({ original_stage: "OFFER" });

    const reviewWa = "923001234568";
    await reachReview("en", false, reviewWa);
    expect(buttonTitles()).toEqual(["Confirm Order"]);
    await inbound("CANCEL", "gfs403-review", reviewWa);
    expect(sqlite.prepare("SELECT original_stage,order_id FROM checkout_cancellation_events WHERE provider_event_id='message:gfs403-review'").get()).toEqual({ original_stage: "REVIEW", order_id: null });

    const otherWa = "923001234569";
    await inbound("START", undefined, otherWa);
    await inbound(tap("LANG_EN"), undefined, otherWa);
    await inbound(tap("CONTINUE_ORDER"), undefined, otherWa);
    await inbound("CANCEL", "gfs403-other", otherWa);
    expect(sqlite.prepare("SELECT original_stage FROM checkout_cancellation_events WHERE provider_event_id='message:gfs403-other'").get()).toEqual({ original_stage: "OTHER_PRE_SUBMISSION" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
  });

  it("deduplicates cancellation callbacks, ignores stale cancellation actions, and allows skip without pressure", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    legacyTwoButtonOffer();
    await inbound(tap("CANCEL_ORDER"), "gfs403-dedupe");
    await inbound(tap("CANCEL_ORDER"), "gfs403-dedupe");
    await inbound(tap("CANCEL_ORDER"), "gfs403-stale-cancel");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM checkout_cancellation_events").get()).toEqual({ count: 1 });
    await inbound({ type: "list_reply", list_reply: { id: "SKIP_FEEDBACK", title: "Skip" } }, "gfs403-skip");
    expect((conversation()?.data.cancellationFeedback as { phase?: string }).phase).toBe("COMPLETE");
    await inbound("anything else", "gfs403-no-pressure");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM checkout_cancellation_feedback_events").get()).toEqual({ count: 1 });
    expect(sqlite.prepare("SELECT response_outcome FROM checkout_cancellation_feedback_events").get()).toEqual({ response_outcome: "FEEDBACK_SKIPPED" });
  });

  it("keeps cancellation effective when the original service window is closed", async () => {
    const oldAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const inboundId = "gfs403-old-window";
    const promptId = "synthetic-old-offer-prompt";
    const promptDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(promptId));
    const promptHash = [...new Uint8Array(promptDigest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    sqlite.prepare("INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES(?,?,?,?,?,?,?)").run("gfs403-old-event", `message:${inboundId}`, "INTERACTIVE", "synthetic-old-hash", "RECEIVED", "gfs403-old-correlation", oldAt);
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,kind,provider_message_id,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("gfs403-old-prompt", "gfs403-old-prompt", "CONVERSATION_OFFER", promptId, "SENT", 1, oldAt, oldAt);
    sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_message_id,last_inbound_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("gfs403-old-conversation", sender, "OFFER", JSON.stringify({ language: "en", currentPromptHash: promptHash, currentPromptActionIds: ["CONTINUE_ORDER", "CANCEL_OFFER"], currentPromptState: "OFFER", currentPromptPresentedAt: new Date().toISOString() }), inboundId, oldAt, oldAt, oldAt);
    const response = await callback([{ from: sender, id: inboundId, timestamp:String(Math.floor(Date.parse(oldAt)/1000)),type: "interactive", context: { id: promptId }, interactive: tap("CANCEL_OFFER") }]);
    expect(response.status).toBe(200);
    expect(conversation()?.state).toBe("CANCELLED");
    expect(sqlite.prepare("SELECT original_stage FROM checkout_cancellation_events").get()).toEqual({ original_stage: "OFFER" });
    expect(sqlite.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").get(`conversation_reply:${inboundId}`)).toEqual({ status: "PERMANENT_FAILURE", last_error: "WHATSAPP_SERVICE_WINDOW_CLOSED" });
  });

  it("does not alter a confirmed order when a historical cancellation action arrives", async () => {
    await reachReview("en");
    await inbound(tap("PLACE_ORDER"), "gfs403-confirm-order");
    const beforeOrder = sqlite.prepare("SELECT * FROM orders").get();
    const beforePayment = sqlite.prepare("SELECT * FROM payments").get();
    await inbound(tap("CANCEL_ORDER"), "gfs403-after-confirm");
    expect(sqlite.prepare("SELECT * FROM orders").get()).toEqual(beforeOrder);
    expect(sqlite.prepare("SELECT * FROM payments").get()).toEqual(beforePayment);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM checkout_cancellation_events").get()).toEqual({ count: 0 });
  });
});

describe("Task051 lead accounting for follow-up replies", () => {
  it("records provider acceptance for every answered inbound, not only the welcome reply", async () => {
    await reachReview("en");
    const totals = sqlite.prepare("SELECT SUM(attempted) AS attempted,SUM(accepted) AS accepted,SUM(CASE WHEN outcome='ELIGIBLE_RESPONSE_ATTEMPTED' THEN 1 ELSE 0 END) AS stuck FROM whatsapp_lead_accounting").get() as { attempted: number; accepted: number; stuck: number };
    expect(totals.attempted).toBeGreaterThan(1);
    expect(totals).toEqual({ attempted: totals.attempted, accepted: totals.attempted, stuck: 0 });
  });
});

describe("Task053 outdated and reused buttons at the payment stage", () => {
  const promptId = async () => {
    const wanted = conversation()?.data.currentPromptHash;
    for (const row of sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL").all() as Array<{ provider_message_id: string }>) {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(row.provider_message_id));
      if ([...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("") === wanted) return row.provider_message_id;
    }
    throw new Error("current prompt not found");
  };
  const press = (id: string, action: string, context: string, runtime: unknown) =>
    callback([{ from: sender, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: context }, interactive: tap(action) }], [], runtime as never);
  const method = () => (sqlite.prepare("SELECT method FROM payments").get() as { method: string }).method;
  const atPaymentChoice = async () => {
    await enableSyntheticPaymentMethod("JAZZCASH");
    await enableSyntheticPaymentMethod("EASYPAISA");
    await reachReview("en");
    qrAvailable = true;
    const runtime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_TEST_ORDER_ENABLED: "true", COD_TESTER_WA_ID: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 60_000).toISOString() };
    await inbound(tap("CONFIRM_ORDER"), "task053-confirm", sender, runtime);
    expect(buttons()).toEqual(["PAY_JAZZCASH", "PAY_EASYPAISA"]);
    return { runtime, prompt: await promptId() };
  };

  it("still answers a chat that points at a held test order, without linking the reply to it", async () => {
    const { prompt } = await atPaymentChoice();
    const runtime = env();
    await press("task054-held-jazz", "PAY_JAZZCASH", prompt, runtime);
    const sentBefore = sends.length;
    const response = await callback([{ from: sender, id: "task054-held-status", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "STATUS" } }], [], runtime as never);
    expect(response.status).toBe(200);
    expect(sends.length).toBe(sentBefore + 1);
    expect(sqlite.prepare("SELECT order_id,status FROM outbound_messages WHERE idempotency_key='conversation_reply:task054-held-status'").get()).toEqual({ order_id: null, status: "SENT" });
    expect(sqlite.prepare("SELECT financial_fulfillment_hold AS hold FROM orders").get()).toEqual({ hold: 1 });
  });

  it("lets the order's own payment buttons change the method before payment", async () => {
    const { prompt } = await atPaymentChoice();
    const runtime = env();
    await press("task053-jazz", "PAY_JAZZCASH", prompt, runtime);
    expect(method()).toBe("JAZZCASH");
    await press("task053-easy", "PAY_EASYPAISA", prompt, runtime);
    expect(method()).toBe("EASYPAISA");
    expect(sqlite.prepare("SELECT status FROM outbound_messages WHERE kind='WHATSAPP_PAYMENT_QR' AND instr(idempotency_key,'EASYPAISA')>0").get()).toEqual({ status: "SENT" });
    const sentBefore = sends.length;
    await press("task053-easy", "PAY_EASYPAISA", prompt, runtime);
    expect(sends.length).toBe(sentBefore);
  });

  it("answers an outdated button once without changing the order", async () => {
    const { runtime, prompt } = await atPaymentChoice();
    await press("task053-jazz", "PAY_JAZZCASH", prompt, runtime);
    const older = (sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE provider_message_id IS NOT NULL AND kind='CONVERSATION_REVIEW'").get() as { provider_message_id: string }).provider_message_id;
    const sentBefore = sends.length;
    await press("task053-old", "PAY_EASYPAISA", older, runtime);
    await press("task053-old", "PAY_EASYPAISA", older, runtime);
    expect(sends.length).toBe(sentBefore + 1);
    expect(method()).toBe("JAZZCASH");
    expect(conversation()?.state).toBe("PAYMENT_PENDING");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 1 });
  });
});

describe("Task055 rapid consecutive typed answers", () => {
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  const typed = (id: string, body: string, timestamp = nowSeconds()) => callback([{ from: sender, id, timestamp: String(timestamp), type: "text", text: { body } }]);
  const atFullName = async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    await inbound(tap("CONTINUE_ORDER"));
    await inbound(tap("SEEDS_ONLY"));
    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    expect(conversation()?.state).toBe("FULL_NAME");
    // The race tests back-date messages by seconds, which would otherwise predate the START above.
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.lastTypedInput')").run();
  };
  /** Processes `first` completely while `second` is between reading and saving the conversation. */
  const race = async (first: () => Promise<unknown>, second: () => Promise<unknown>) => {
    beforeRun = async (sql) => {
      if (!sql.includes("WHERE whatsapp_conversations.state=?")) return;
      beforeRun = undefined;
      await first();
    };
    await second();
  };
  const silentReason = (id: string) => sqlite.prepare("SELECT reason_code FROM whatsapp_lead_accounting WHERE outcome='UNRESOLVED_NO_RESPONSE' AND received_at IS NOT NULL AND inbound_event_hash=?").get(createHash("sha256").update(id).digest("hex"));

  it("applies the later of two racing answers to the next step", async () => {
    await atFullName();
    const sentBefore = sends.length;
    await race(() => typed("rapid-name", "Synthetic Customer"), () => typed("rapid-address", "123 Synthetic Street"));
    expect(conversation()?.state).toBe("NEARBY");
    expect(conversation()?.data).toMatchObject({ fullName: "Synthetic Customer", deliveryAddress: "123 Synthetic Street" });
    expect(sends.length).toBe(sentBefore + 2);
  });

  it("does not use a repeated message as the next answer", async () => {
    await atFullName();
    const sentBefore = sends.length;
    await race(() => typed("double-1", "Synthetic Customer"), () => typed("double-2", "Synthetic Customer"));
    expect(conversation()?.state).toBe("ADDRESS");
    expect(sends.length).toBe(sentBefore + 1);
    expect(silentReason("double-2")).toEqual({ reason_code: "DUPLICATE_TEXT_MESSAGE" });
  });

  it("does not apply an older message after a newer one was saved", async () => {
    await atFullName();
    await race(() => typed("newer", "Synthetic Customer", nowSeconds()), () => typed("older", "123 Synthetic Street", nowSeconds() - 5));
    expect(conversation()?.state).toBe("ADDRESS");
    expect(sqlite.prepare("SELECT status,COUNT(*) AS count FROM outbound_messages WHERE kind='LATE_INPUT_NOTICE'").get()).toEqual({ status: "SENT", count: 1 });
  });
});

describe("Task058 historical owner confirmation", () => {
  const reason = "Synthetic: historical receipt reference was not recorded.";
  const all = ["PAYMENT", "DISPATCH", "DELIVERY"];
  const count = (sql: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS count FROM ${sql}`).get() as { count: number }).count);
  const adminGet = (path: string) => admin.fetch(new Request(`https://admin.example.test${path}`, { headers: { "cf-access-authenticated-user-email": "admin@example.test" } }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
  const snapshot = (orderId: string) => ({ order: sqlite.prepare("SELECT state,payment_status,total_payable FROM orders WHERE id=?").get(orderId), payment: sqlite.prepare("SELECT review_state,approved_amount,customer_transaction_reference,expected_amount FROM payments WHERE order_id=?").get(orderId) });

  async function historicalOrder(waId: string, key: string) {
    const made = await createSyntheticPaymentReviewOrder(waId, key);
    sqlite.prepare("UPDATE orders SET created_at='2026-10-01T00:00:00.000Z' WHERE id=?").run(made.order.orderId);
    return made;
  }
  async function previewOf(orderIds: string[], dimensions = all) {
    const check = await adminPost("/api/historical/preview", { orderIds, dimensions });
    if (check.status !== 200) throw new Error(`PREVIEW ${check.status} ${await check.text()}`);
    return await (await adminPost("/api/historical/preview", { orderIds, dimensions })).json() as { eligibleCount: number; totalPkr: number; confirmation: string; orders: Array<{ eligible: boolean; reason?: string }> };
  }

  it("confirms a selected batch once, changes no order or amount and sends nothing", async () => {
    await enableSyntheticPaymentMethod();
    const first = await historicalOrder("923000000101", "hist-1");
    const second = await historicalOrder("923000000102", "hist-2");
    const ids = [first.order.orderId, second.order.orderId];
    const before = ids.map(snapshot);
    const jobs = count("outbox_jobs"), sent = sends.length, approvals = count("audit_log WHERE action IN ('PAYMENT_APPROVED','ORDER_PAID')");
    const plan = await previewOf(ids);
    expect(plan.eligibleCount).toBe(2);
    expect(plan.totalPkr).toBe(first.amount + second.amount);
    expect(count("historical_owner_confirmations")).toBe(0);

    const wrong = await adminPost("/api/historical/confirm", { orderIds: ids, dimensions: all, reason, confirmation: "OWNER CONFIRMS 9 ORDERS RS 1" });
    expect(wrong.status).toBe(409);
    expect((await adminPost("/api/historical/confirm", { orderIds: ids, dimensions: all, reason: "short", confirmation: plan.confirmation })).status).toBe(400);
    expect(count("historical_owner_confirmations")).toBe(0);

    const done = await adminPost("/api/historical/confirm", { orderIds: ids, dimensions: all, reason, confirmation: plan.confirmation });
    expect(await done.json()).toMatchObject({ ok: true, confirmedOrders: 2, records: 6, skipped: [] });
    expect(ids.map(snapshot)).toEqual(before);
    expect(count("audit_log WHERE action='PAYMENT_HISTORICAL_OWNER_CONFIRMED'")).toBe(2);
    expect(count("audit_log WHERE action='ORDER_HISTORICAL_OWNER_CONFIRMED'")).toBe(4);
    expect(count("audit_log WHERE action IN ('PAYMENT_APPROVED','ORDER_PAID')")).toBe(approvals);
    expect(count("outbox_jobs")).toBe(jobs);
    expect(sends.length).toBe(sent);

    expect((await previewOf(ids)).orders.map((order) => order.reason)).toEqual(["NOTHING_NEW", "NOTHING_NEW"]);
    expect((await adminPost("/api/historical/confirm", { orderIds: ids, dimensions: all, reason, confirmation: plan.confirmation })).status).toBe(409);
    expect(count("historical_owner_confirmations")).toBe(6);
  });

  it("locks the confirmed record and keeps it out of the working queues", async () => {
    await enableSyntheticPaymentMethod();
    const made = await historicalOrder("923000000103", "hist-3");
    const id = made.order.orderId;
    const plan = await previewOf([id]);
    await adminPost("/api/historical/confirm", { orderIds: [id], dimensions: all, reason, confirmation: plan.confirmation });
    expect(() => sqlite.prepare("UPDATE orders SET state='PACKING' WHERE id=?").run(id)).toThrow("HISTORICAL_OWNER_CONFIRMED_ORDER_LOCKED");
    expect(() => sqlite.prepare("UPDATE payments SET review_state='APPROVED' WHERE order_id=?").run(id)).toThrow("HISTORICAL_OWNER_CONFIRMED_ORDER_LOCKED");
    expect(() => sqlite.prepare("UPDATE historical_owner_confirmations SET amount_pkr=1").run()).toThrow("HISTORICAL_CONFIRMATION_IMMUTABLE");
    expect(() => sqlite.prepare("DELETE FROM historical_owner_confirmations").run()).toThrow("HISTORICAL_CONFIRMATION_IMMUTABLE");
    expect((await adminGet(`/api/orders/${id}/label`)).status).toBe(409);
    const queue = await (await adminGet("/api/orders?tab=verify")).json() as { orders: Array<{ id: string }> };
    expect(queue.orders.map((order) => order.id)).not.toContain(id);

    const summary = await (await adminGet("/api/historical/summary")).json() as { total: number; groups: Record<string, number>; ownerAttested: Array<{ dimension: string; amountPkr: number }>; rates: Record<string, unknown> };
    expect(summary.groups.HISTORICAL_OWNER_CONFIRMED).toBe(1);
    expect(Object.values(summary.groups).reduce((sum, value) => sum + value, 0)).toBe(count("orders"));
    expect(summary.ownerAttested.find((row) => row.dimension === "PAYMENT")?.amountPkr).toBe(made.amount);
    expect(summary.rates).toMatchObject({ denominatorOrderRequests: count("orders"), verifiedConfirmation: 0, returnToOrigin: "UNKNOWN" });
    // Only requests at least a day old are counted, and an owner-attested one is never called abandoned.
    expect(summary.rates).toMatchObject({ denominatorMaturedOrderRequests: count("orders"), abandonment: 0 });
    // A second, day-old request that was never confirmed is counted as abandoned.
    sqlite.prepare("CREATE TEMP TABLE copy AS SELECT * FROM orders WHERE id=?").run(id);
    sqlite.exec("UPDATE copy SET id='synthetic-abandoned',order_number='FS-260901-999999',state='DETAILS_COMPLETED',payment_status='PENDING',internal_sequence=999999; INSERT INTO orders SELECT * FROM copy; DROP TABLE copy");
    const later = await (await adminGet("/api/historical/summary")).json() as { rates: { abandonment: number } };
    expect(later.rates.abandonment).toBe(0.5);
  });

  it("accepts the transaction reference later without changing the attested record", async () => {
    await enableSyntheticPaymentMethod();
    const made = await historicalOrder("923000000104", "hist-4");
    const plan = await previewOf([made.order.orderId]);
    await adminPost("/api/historical/confirm", { orderIds: [made.order.orderId], dimensions: all, reason, confirmation: plan.confirmation });
    const before = snapshot(made.order.orderId);
    const attached = await adminPost(`/api/payments/${made.paymentId}/attach-evidence`, { orderId: made.order.orderId, confirmation: made.order.orderNumber, reference: "SYNTHETIC-LATE-TID-0001", amountPkr: made.amount, settlementConfirmed: true, settlementEvidenceRef: "SYNTHETIC-STATEMENT-0001" });
    expect(await attached.json()).toMatchObject({ ok: true });
    expect(snapshot(made.order.orderId)).toMatchObject({ order: before.order });
    expect(count("audit_log WHERE action IN ('PAYMENT_APPROVED','ORDER_PAID')")).toBe(0);
  });

  it("keeps a later receipt and chat message off the confirmed order without failing", async () => {
    await enableSyntheticPaymentMethod();
    const made = await historicalOrder(sender, "hist-8");
    sqlite.prepare("UPDATE orders SET state='PAYMENT_PENDING' WHERE id=?").run(made.order.orderId);
    sqlite.prepare("UPDATE payments SET review_state='PENDING' WHERE id=?").run(made.paymentId);
    const plan = await previewOf([made.order.orderId]);
    expect((await adminPost("/api/historical/confirm", { orderIds: [made.order.orderId], dimensions: all, reason, confirmation: plan.confirmation })).status).toBe(200);
    expect(conversation()).toMatchObject({ state: "NEW", data: { language: "en" } });
    expect(conversation()?.data).not.toHaveProperty("orderId");
    const receipts = count("payment_receipts"), sendFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes("synthetic-hist-media")) return Response.json({ url: "https://synthetic-media.test/hist.png", mime_type: "image/png", file_size: 3 });
      if (url === "https://synthetic-media.test/hist.png") return new Response(new Uint8Array([7, 8, 9]), { headers: { "content-type": "image/png" } });
      return sendFetch(input, init);
    }));
    const now = String(Math.floor(Date.now() / 1000));
    expect((await callback([{ from: sender, id: "synthetic-hist-image", timestamp: now, type: "image", image: { id: "synthetic-hist-media", mime_type: "image/png" } }])).status).toBe(200);
    expect((await callback([{ from: sender, id: "synthetic-hist-cancel", timestamp: now, type: "text", text: { body: "CANCEL" } }])).status).toBe(200);
    expect(count("payment_receipts")).toBe(receipts);
    expect(sqlite.prepare("SELECT state FROM orders WHERE id=?").get(made.order.orderId)).toEqual({ state: "PAYMENT_PENDING" });
  });

  it("refuses recent, closed and unconfirmed orders", async () => {
    await enableSyntheticPaymentMethod();
    const recent = await createSyntheticPaymentReviewOrder("923000000105", "hist-5");
    sqlite.prepare("UPDATE orders SET created_at='2026-12-09T00:00:00.000Z' WHERE id=?").run(recent.order.orderId);
    const closed = await historicalOrder("923000000106", "hist-6");
    sqlite.prepare("UPDATE orders SET state='CANCELLED' WHERE id=?").run(closed.order.orderId);
    const bare = await historicalOrder("923000000107", "hist-7");
    sqlite.prepare("UPDATE payments SET method=NULL,review_state='PENDING' WHERE order_id=?").run(bare.order.orderId);
    const plan = await previewOf([recent.order.orderId, closed.order.orderId, bare.order.orderId]);
    expect(plan.eligibleCount).toBe(0);
    expect(plan.orders.map((order) => order.reason).sort()).toEqual(["CLOSED", "NEVER_CONFIRMED", "NOT_HISTORICAL"]);
  });

  it("does not treat a confirmed COD order as paid unless it was delivered", () => {
    const row = { id: "c", order_number: "SYNTHETIC-COD", state: "COD_PENDING", created_at: "2026-10-01T00:00:00.000Z", total_payable: 250, archived_at: null, test_order: 0, method: "COD", review_state: null, cod_order: 1, cod_total: 375, test_hold: 0, has_receipt: 0, verified_paid: 0, attested: null };
    expect(evaluateHistorical(row, ["PAYMENT"], 1).reason).toBe("COD_PAYMENT_REQUIRES_DELIVERY");
    expect(evaluateHistorical(row, ["DELIVERY"], 1).reason).toBe("DELIVERY_REQUIRES_DISPATCH");
    expect(evaluateHistorical(row, ["DISPATCH"], 40)).toMatchObject({ eligible: true, amountPkr: 375, apply: ["DISPATCH"], ownerAttestsPayment: false });
    expect(evaluateHistorical(row, ["PAYMENT", "DISPATCH", "DELIVERY"], 40)).toMatchObject({ eligible: true, ownerAttestsPayment: true });
    expect(evaluateHistorical({ ...row, cod_order: 0, review_state: "PENDING" }, ["PAYMENT", "DISPATCH", "DELIVERY"], 2).reason).toBe("SINGLE_ORDER_ALL_THREE_REQUIRED");
    expect(evaluateHistorical({ ...row, test_hold: 1 }, ["DISPATCH"], 1).reason).toBe("HELD_OR_ARCHIVED");
  });
});

describe("Task073 voice, video, sticker, location and contact messages", () => {
  const other = (type: string, id = `synthetic-${type}-${++sequence}`, waId = sender) => ({ from: waId, id, timestamp: String(Math.floor(Date.now() / 1000)), type, [type]: { id: `synthetic-${type}-media` } });
  const accounting = (id: string) => sqlite.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").get(`message:${id}`) as { status: string };
  const post = async (...messages: Record<string, unknown>[]) => expect((await callback(messages)).status).toBe(200);

  it.each([["en", "type your answer", "Please type your message or select an available option."], ["ur", "لکھ کر", "براہ کرم اپنا پیغام لکھیں یا دستیاب آپشن منتخب کریں۔"]] as const)("guides in the chat's language without moving the step (%s)", async (locale, expected, voiceText) => {
    await inbound("START");
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    for (const type of ["audio", "video", "sticker", "location", "contacts"]) {
      sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.unsupportedGuidanceAt')").run();
      const before = sends.length;
      const message = other(type);
      await post(message);
      expect(sends).toHaveLength(before + 1);
      expect(body()).toContain(type === "audio" ? voiceText : expected);
      expect(accounting(message.id).status).toBe("RESPONSE_ACCEPTED");
      expect(conversation()?.state).toBe("OFFER");
    }
    // The question asked before still accepts its button.
    sends.length = 0;
    await post({ from: sender, id: "synthetic-prompt-probe", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", interactive: tap("CONTINUE_ORDER"), context: { id: String((sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE kind<>'UNSUPPORTED_INPUT_GUIDANCE' AND provider_message_id IS NOT NULL ORDER BY rowid DESC LIMIT 1").get() as { provider_message_id: string }).provider_message_id) } });
    expect(conversation()?.state).toBe("FERTILIZER");
  });

  it("offers the language choice when a new customer starts with a voice message", async () => {
    await post(other("audio"));
    expect(sends).toHaveLength(1);
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
    await inbound(tap("LANG_EN"));
    expect(conversation()?.state).toBe("OFFER");
  });

  it("answers a burst once and records why the rest were not answered", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    const before = sends.length;
    const second = other("sticker");
    await post(other("sticker"));
    await post(second);
    expect(sends).toHaveLength(before + 1);
    expect(accounting(second.id).status).toBe("UNRESOLVED_UNSUPPORTED_MESSAGE");
  });

  it("does not answer a reaction", async () => {
    await inbound("START");
    const before = sends.length;
    const reaction = other("reaction");
    await post(reaction);
    expect(sends).toHaveLength(before);
    expect(accounting(reaction.id).status).toBe("UNRESOLVED_UNSUPPORTED_MESSAGE");
  });

  it("asks for a photo or PDF while payment proof is expected and changes no payment", async () => {
    const fixture = await pendingPaymentFixture("JAZZCASH", "en");
    sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(new Date(Date.now() - 60_000).toISOString(), sender);
    await post(other("video"));
    expect(body()).toContain("PDF");
    expect(sqlite.prepare("SELECT o.state,p.review_state FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=?").get(fixture.order.orderId)).toEqual({ state: "PAYMENT_PENDING", review_state: "PENDING" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM payment_receipts").get()).toEqual({ count: 0 });
  });

  it("does not cost an earlier typed answer its reply when a sticker follows it", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    await inbound(tap("CONTINUE_ORDER"));
    await inbound(tap("SEEDS_ONLY"));
    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    const text = { from: sender, id: "synthetic-typed-name", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Synthetic Customer" } };
    const sticker = other("sticker");
    await Promise.all([post(text), post(sticker)]);
    expect(accounting(text.id).status).toBe("RESPONSE_ACCEPTED");
    expect(conversation()?.state).toBe("ADDRESS");
  });
});

describe("Task073 held test orders and the 30-minute workflow", () => {
  afterEach(() => { intentEnabled = false; vi.useRealTimers(); });

  it("keeps a held test order out of the workflow instead of failing at Confirm Order", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true; intentEnabled = true;
    const runtime = { ...(env() as unknown as Record<string, unknown>), WHATSAPP_TEST_ORDER_ENABLED: "true", COD_TESTER_WA_ID: sender, WHATSAPP_TEST_WINDOW_START: new Date(Date.now() - 60_000).toISOString() };
    const say = (input: string | Record<string, unknown>) => inbound(input, undefined, sender, runtime);
    await say("START"); await say(tap("LANG_EN")); await say(tap("CONTINUE_ORDER")); await say(tap("SEEDS_ONLY"));
    await say({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await say(value);
    await say(tap("CONFIRM_ORDER"));
    expect(sqlite.prepare("SELECT test_order,financial_fulfillment_hold FROM orders").get()).toEqual({ test_order: 1, financial_fulfillment_hold: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM order_confirmation_intents").get()).toEqual({ count: 0 });
  });

  it("Task123: holds every unconsented request for review and expires none", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true; intentEnabled = true;
    const second = "923001234599";
    for (const waId of [sender, second]) sqlite.prepare("INSERT OR IGNORE INTO cooldown_exemptions(wa_id,reason,created_by,created_at) VALUES(?,?,?,?)").run(waId, "SYNTHETIC_TEST_ONLY", "TEST_FIXTURE", new Date().toISOString());
    for (const waId of [sender, second]) {
      await reachReview("en", false, waId);
      await inbound(tap("PLACE_ORDER"), undefined, waId);
    }
    const intents = sqlite.prepare("SELECT intent_id,order_id,presentation_message_id FROM order_confirmation_intents ORDER BY rowid").all() as Array<{ intent_id: string; order_id: string }>;
    expect(intents).toHaveLength(2);
    const at = new Date(Date.now() - 31 * 60_000).toISOString(), due = new Date(Date.parse(at) + 30 * 60_000).toISOString();
    sqlite.prepare("UPDATE order_confirmation_intents SET presented_at=?,deadline_at=?,state='AWAITING_DECISION'").run(at, due);
    // Task087: both customers were warned, so both are due for expiry rather than review.
    for (const row of intents) sqlite.prepare("INSERT OR REPLACE INTO order_confirmation_intent_stages(intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at) VALUES(?,10,?,'SENT',?,?,?)").run(row.intent_id, at, `synthetic-sent-${row.intent_id}`, at, at);
    expect(await expireDueOrderIntents(db, new Date())).toBe(0);
    expect(sqlite.prepare("SELECT (SELECT COUNT(*) FROM orders WHERE state='EXPIRED') AS expired,(SELECT COUNT(*) FROM order_intent_reviews WHERE resolved_at IS NULL) AS reviews").get()).toEqual({ expired: 0, reviews: 2 });
  });
});

describe("cancelling an order request keeps the chat's free-window record", () => {
  afterEach(() => { intentEnabled = false; injectSyntheticFreeEvidence = true; });

  it.each(["en", "ur"] as const)("%s", async (locale) => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true; intentEnabled = true;
    await reachReview(locale);
    await inbound(tap("PLACE_ORDER"));
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM order_confirmation_intents").get()).toEqual({ count: 1 });
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.freeMessagingEvidence.marker','original') WHERE wa_id=?").run(sender);
    injectSyntheticFreeEvidence = false;
    await inbound("CANCEL");
    expect(conversation()?.state).toBe("CANCELLED");
    expect(sqlite.prepare("SELECT state FROM order_confirmation_intents").get()).toEqual({ state: "CANCELLED" });
    expect((conversation()?.data.freeMessagingEvidence as { marker?: string } | undefined)?.marker).toBe("original");
  });
});

describe("a question that could not be sent is asked again before an answer is taken", () => {
  afterEach(() => { injectSyntheticFreeEvidence = true; });

  it.each(["en", "ur"] as const)("%s", async (locale) => {
    await inbound("START");
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    await inbound(tap("CONTINUE_ORDER"));
    await inbound(tap("SEEDS_ONLY"));
    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    expect(conversation()?.state).toBe("FULL_NAME");
    injectSyntheticFreeEvidence = false;
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.freeMessagingEvidence') WHERE wa_id=?").run(sender);
    let before = sends.length;
    await inbound("Synthetic Customer");
    expect(sends).toHaveLength(before);
    expect(conversation()).toMatchObject({ state: "ADDRESS", data: { fullName: "Synthetic Customer", unseenPromptState: "ADDRESS" } });
    injectSyntheticFreeEvidence = true;
    before = sends.length;
    await inbound("Hello, can I get more info on this");
    expect(sends).toHaveLength(before + 1);
    expect(conversation()?.state).toBe("ADDRESS");
    expect(conversation()?.data.deliveryAddress).toBeUndefined();
    expect(conversation()?.data.unseenPromptState).toBeUndefined();
    await inbound("123 Synthetic Street");
    expect(conversation()).toMatchObject({ state: "NEARBY", data: { deliveryAddress: "123 Synthetic Street" } });
  });
});

describe("Task074 tester-only rollout and the language of earlier orders", () => {
  afterEach(() => { intentEnabled = false; });

  it.each([["TESTER_ONLY", sender, 1], ["TESTER_ONLY", "923009999999", 0], [undefined, "923009999999", 0], ["PUBLIC", "923009999999", 1]] as const)("rollout %s with tester %s creates %i request for the customer", async (mode, tester, expected) => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true; intentEnabled = true;
    const runtime = { ...(env() as unknown as Record<string, unknown>), ORDER_INTENT_ROLLOUT_MODE: mode, COD_TESTER_WA_ID: tester };
    const say = (input: string | Record<string, unknown>) => inbound(input, undefined, sender, runtime);
    await say("START"); await say(tap("LANG_EN")); await say(tap("CONTINUE_ORDER")); await say(tap("SEEDS_ONLY"));
    await say({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
    for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await say(value);
    await say(tap("CONFIRM_ORDER"));
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM order_confirmation_intents").get()).toEqual({ count: expected });
  });

  it("keeps the earlier language while a restarted chat has not chosen one", async () => {
    await inbound("START"); await inbound(tap("LANG_UR"));
    await inbound("CANCEL");
    expect(conversation()?.state).toBe("CANCELLED");
    await inbound("START");
    expect(conversation()).toMatchObject({ state: "LANGUAGE", data: { previousLanguage: "ur" } });
    expect(conversation()?.data.language).toBeUndefined();
    await inbound(tap("LANG_EN"));
    expect(conversation()?.data).toMatchObject({ language: "en" });
    expect(conversation()?.data.previousLanguage).toBeUndefined();
  });
});
describe("META-CTWA-ATTRIBUTION-001 first-touch referral capture", () => {
  const on = () => ({ ...(env() as unknown as Record<string, unknown>), CTWA_ATTRIBUTION_CAPTURE: "true" }) as never;
  const adMessage = (id: string, extra: Record<string, unknown> = {}) => ({ from: sender, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "synthetic hello" }, referral: { ctwa_clid: "synthetic-click-1", source_id: "synthetic-ad-111", source_type: "ad", source_url: "https://example.test/ad", headline: "Synthetic headline", body: "Synthetic ad body", ...extra } });
  const plain = (id: string) => ({ from: sender, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "synthetic follow-up" } });
  const touches = () => sqlite.prepare("SELECT touch_kind,ctwa_clid,source_id,source_type,source_url,headline,body,inbound_event_id FROM ctwa_attribution_touches WHERE wa_id=? ORDER BY touch_kind").all(sender) as Array<Record<string, string>>;
  const order = (key: string) => persistFlowSubmission(db, { fullName: "NON-PAYABLE Synthetic", deliveryAddress: "SYNTHETIC CTWA ATTRIBUTION TEST", nearbyPlace: "SYNTHETIC ONLY", city: "Synthetic City", contactNumber: "03001234567", productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: "Synthetic Province", fertilizerSelected: false }, undefined, key, sender);
  const attribution = (orderId: string) => sqlite.prepare("SELECT ctwa_clid,campaign_id,ad_set_id,ad_id,minimized_referral_json FROM meta_attribution WHERE order_id=?").get(orderId) as Record<string, string | null>;

  it("flag OFF (default): no touch rows and order attribution is exactly as before", async () => {
    expect((await callback([adMessage("synthetic-off-1")])).status).toBe(200);
    expect(touches()).toEqual([]);
    const created = await order("SYNTHETIC-CTWA-OFF");
    expect(attribution(created.orderId)).toMatchObject({ ctwa_clid: null, ad_id: null });
    expect(JSON.parse(attribution(created.orderId).minimized_referral_json as string)).toEqual({ source: "WHATSAPP" });
  });

  it("flag ON: stores FIRST and LAST from the first inbound referral and links the order", async () => {
    expect((await callback([adMessage("synthetic-on-1")], [], on())).status).toBe(200);
    expect(touches()).toEqual([
      { touch_kind: "FIRST", ctwa_clid: "synthetic-click-1", source_id: "synthetic-ad-111", source_type: "ad", source_url: "https://example.test/ad", headline: "Synthetic headline", body: "Synthetic ad body", inbound_event_id: "synthetic-on-1" },
      { touch_kind: "LAST", ctwa_clid: "synthetic-click-1", source_id: "synthetic-ad-111", source_type: "ad", source_url: "https://example.test/ad", headline: "Synthetic headline", body: "Synthetic ad body", inbound_event_id: "synthetic-on-1" }
    ]);
    configureCtwaAttribution("true");
    try {
      const created = await order("SYNTHETIC-CTWA-ON");
      const row = attribution(created.orderId);
      expect(row).toMatchObject({ ctwa_clid: "synthetic-click-1", campaign_id: null, ad_set_id: null, ad_id: null });
      expect(JSON.parse(row.minimized_referral_json as string)).toMatchObject({ source: "WHATSAPP", sourceId: "synthetic-ad-111", sourceType: "ad", touch: "FIRST" });
    } finally { configureCtwaAttribution("false"); }
  });

  it("multi-message user: later plain messages never touch the rows; a second ad updates LAST only", async () => {
    await callback([adMessage("synthetic-m-1")], [], on());
    await callback([plain("synthetic-m-2")], [], on());
    expect(touches().map((row) => [row.touch_kind, row.ctwa_clid, row.inbound_event_id])).toEqual([["FIRST", "synthetic-click-1", "synthetic-m-1"], ["LAST", "synthetic-click-1", "synthetic-m-1"]]);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await callback([adMessage("synthetic-m-3", { ctwa_clid: "synthetic-click-2", source_id: "synthetic-ad-222" })], [], on());
    expect(touches().map((row) => [row.touch_kind, row.ctwa_clid, row.source_id, row.inbound_event_id])).toEqual([["FIRST", "synthetic-click-1", "synthetic-ad-111", "synthetic-m-1"], ["LAST", "synthetic-click-2", "synthetic-ad-222", "synthetic-m-3"]]);
  });

  it("organic user (no referral) writes nothing and the order has no click id", async () => {
    await callback([plain("synthetic-organic-1")], [], on());
    expect(touches()).toEqual([]);
    configureCtwaAttribution("true");
    try { expect(attribution((await order("SYNTHETIC-CTWA-ORGANIC")).orderId)).toMatchObject({ ctwa_clid: null }); } finally { configureCtwaAttribution("false"); }
  });

  it("conversation reset/cancel does not erase the touches; replayed webhook is idempotent", async () => {
    await callback([adMessage("synthetic-r-1")], [], on());
    sqlite.prepare("UPDATE whatsapp_conversations SET state='NEW',state_data='{}' WHERE wa_id=?").run(sender);
    await callback([adMessage("synthetic-r-1")], [], on());
    await callback([plain("synthetic-r-2")], [], on());
    expect(touches().map((row) => [row.touch_kind, row.inbound_event_id])).toEqual([["FIRST", "synthetic-r-1"], ["LAST", "synthetic-r-1"]]);
  });

  it("minimizes and bounds referral fields; a referral without click id or source id is ignored", () => {
    expect(minimizeCtwaReferral({ ctwa_clid: " abc ", source_id: "1", source_type: "AD", headline: "h".repeat(900), campaign_id: "invented", ad_id: "invented" })).toEqual({ ctwaClid: "abc", sourceId: "1", sourceType: "ad", headline: "h".repeat(512), sourceUrl: undefined, body: undefined });
    expect(minimizeCtwaReferral({ headline: "only text" })).toBeUndefined();
    expect(minimizeCtwaReferral(undefined)).toBeUndefined();
  });
});

describe("FLOW_V2 offer in the first message", () => {
  const v2 = (setting = "true") => ({ ...(env() as unknown as Record<string, unknown>), FLOW_V2: setting });
  let turn = 0;
  const say = (input: string | Record<string, unknown>, runtime: unknown = v2()) => inbound(input, `synthetic-v2-${++turn}`, sender, runtime);
  const exposures = () => (sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='FLOW_V2_EXPOSED'").get() as { n: number }).n;
  const finish = async (runtime: unknown) => {
    await say(tap("SEEDS_ONLY"), runtime);
    await say({ type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } }, runtime);
    for (const value of ["Synthetic Customer", "123 Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567"]) await say(value, runtime);
    expect(conversation()?.state).toBe("REVIEW");
  };

  it.each([undefined, "false", "0", "junk"])("off for %j: the language step is unchanged", async (setting) => {
    await say("Hello", { ...(env() as unknown as Record<string, unknown>), FLOW_V2: setting });
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
    expect(conversation()?.data.flowV2).toBeUndefined();
    expect(exposures()).toBe(0);
  });

  it("shows the Urdu offer first and one tap reaches fertilizer, then the order review", async () => {
    await say("Hello");
    expect(buttons()).toEqual(["CONTINUE_ORDER", "LANG_EN"]);
    expect(JSON.stringify(sends.at(-1))).toContain("For English");
    expect(conversation()?.state).toBe("LANGUAGE");
    expect(exposures()).toBe(1);
    await say(tap("CONTINUE_ORDER"));
    expect(conversation()).toMatchObject({ state: "FERTILIZER", data: { language: "ur" } });
    expect(buttons()).toEqual(["ADD_FERTILIZER", "SEEDS_ONLY"]);
    await finish(v2());
  });

  it("keeps the English route", async () => {
    await say("Hello");
    await say(tap("LANG_EN"));
    expect(conversation()).toMatchObject({ state: "OFFER", data: { language: "en" } });
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);
    await say(tap("CONTINUE_ORDER"));
    expect(conversation()?.state).toBe("FERTILIZER");
    await finish(v2());
  });

  it("re-prompts typed text with the same first message and accepts typed 1 as Urdu", async () => {
    await say("Hello");
    await say("what is this");
    expect(conversation()?.state).toBe("LANGUAGE");
    expect(buttons()).toEqual(["CONTINUE_ORDER", "LANG_EN"]);
    await say("1");
    expect(conversation()).toMatchObject({ state: "OFFER", data: { language: "ur" } });
    expect(exposures()).toBe(1);
  });

  it("supports cancel and restart", async () => {
    await say("Hello");
    await say(tap("CONTINUE_ORDER"));
    await say("CANCEL");
    expect(conversation()?.state).toBe("CANCELLED");
    await say("START");
    expect(conversation()?.state).toBe("LANGUAGE");
    expect(buttons()).toEqual(["CONTINUE_ORDER", "LANG_EN"]);
    await say(tap("CONTINUE_ORDER"));
    expect(conversation()?.state).toBe("FERTILIZER");
  });

  it("never appends the retired advertising/privacy footer to order review", async () => {
    await say("Hello");
    await say(tap("CONTINUE_ORDER"));
    await finish(v2());
    const payload = JSON.stringify(sends);
    expect(payload).not.toContain("Your details are used only to deliver your seeds and to measure our Facebook ads. Reply STOP anytime.");
    expect(payload).not.toContain("آپ کی معلومات صرف بیج کی ترسیل اور ہمارے فیس بک اشتہارات کی پیمائش کے لیے استعمال ہوں گی۔ کسی بھی وقت STOP لکھ کر بند کریں۔");
    expect(buttons()).toEqual(["CONFIRM_ORDER"]);
  });

  it("honours a prompt already sent after the flag is turned off", async () => {
    await say("Hello");
    await say(tap("CONTINUE_ORDER"), env());
    expect(conversation()).toMatchObject({ state: "FERTILIZER", data: { language: "ur" } });
  });

  it("splits a percentage rollout stably per customer", () => {
    const users = Array.from({ length: 2000 }, (_, index) => `9230${String(10000000 + index * 7919)}`);
    configureFlowV2("10");
    const first = users.map(isFlowV2User);
    expect(users.map(isFlowV2User)).toEqual(first);
    const share = first.filter(Boolean).length / users.length;
    expect(share).toBeGreaterThan(0.07);
    expect(share).toBeLessThan(0.13);
    configureFlowV2(undefined);
    expect(users.some(isFlowV2User)).toBe(false);
  });
});

describe("ad measurement opt-out by message", () => {
  it.each([["STOP", "ad measurement"], ["اسٹاپ", "اشتہارات کی پیمائش"]])("%s is recorded and confirmed without moving the step or blocking order messages", async (word, confirmation) => {
    await inbound("START");
    const step = () => sqlite.prepare("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?").get(sender);
    const before = step() as { state: string };
    await inbound(word);
    expect((step() as { state: string }).state).toBe(before.state);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity_type='AD_MEASUREMENT_OPT_OUT' AND entity_id=?").get(sender)).toMatchObject({ n: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM payment_reminder_v2_opt_outs").get()).toMatchObject({ n: 0 });
    expect(JSON.stringify(sends.at(-1))).toContain(confirmation);
  });
// Task141 (owner): OFFER shows exactly one native button, CONTINUE_ORDER, titled by the published registry label.
  const publishOfferLabel = () => {
    const version = (sqlite.prepare("SELECT published_version AS v FROM whatsapp_content_templates WHERE template_key='OFFER'").get() as { v: number }).v;
    sqlite.prepare("INSERT OR REPLACE INTO whatsapp_content_version_action_labels(template_key,version,action_id,label_en,label_ur,created_at,created_by) VALUES('OFFER',?,'CONTINUE_ORDER',?,?,?,?)").run(version, "I Agree & Continue", "متفق ہوں، آگے بڑھیں", new Date().toISOString(), "synthetic");
  };
  it.each([["en", "I Agree & Continue"], ["ur", "متفق ہوں، آگے بڑھیں"]] as const)("Task141: OFFER has one native button with the registry label (%s); a repeated tap advances once", async (locale, title) => {
    publishOfferLabel();
    await inbound("START");
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    expect(conversation()?.state).toBe("OFFER");
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);
    expect(buttonTitles()).toEqual([title]);
    const offerPromptId = (sqlite.prepare("SELECT provider_message_id FROM outbound_messages WHERE kind='CONVERSATION_OFFER' ORDER BY created_at DESC,id DESC LIMIT 1").get() as { provider_message_id: string }).provider_message_id;
    await inbound(tap("CONTINUE_ORDER"));
    expect(conversation()?.state).toBe("FERTILIZER");
    const sendsAfterFirst = sends.length;
    // The same button tapped again on the used OFFER changes nothing; the customer is answered with the current question.
    await callback([{ from: sender, id: "task141-repeat-tap", timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive", context: { id: offerPromptId }, interactive: tap("CONTINUE_ORDER") }]);
    expect(conversation()?.state).toBe("FERTILIZER");
    expect(sends.length).toBeLessThanOrEqual(sendsAfterFirst + 1);
    expect(buttons()).toEqual(["ADD_FERTILIZER", "SEEDS_ONLY"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
  });

  it("Task141: an outdated Cancel Offer tap on the single-button OFFER cancels nothing and is answered with the OFFER", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    const before = sends.length;
    await inbound(tap("CANCEL_OFFER"), "task141-outdated-cancel");
    expect(conversation()?.state).toBe("OFFER");
    expect(sends.length).toBeGreaterThan(before);
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM checkout_cancellation_events").get()).toEqual({ count: 0 });
  });

  it.each([["en", "CANCEL"], ["ur", "منسوخ کریں"], ["ur", "کینسل"]] as const)("Task141: typed cancel still closes the OFFER (%s %s) without an order", async (locale, word) => {
    await inbound("START");
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"));
    await inbound(word);
    expect(conversation()?.state).toBe("CANCELLED");
    expect(sqlite.prepare("SELECT original_stage FROM checkout_cancellation_events").get()).toEqual({ original_stage: "OFFER" });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get()).toEqual({ count: 0 });
  });

  it("Task141: STOP at the OFFER is recorded without moving the step", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    await inbound("STOP");
    expect(conversation()?.state).toBe("OFFER");
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity_type='AD_MEASUREMENT_OPT_OUT' AND entity_id=?").get(sender)).toMatchObject({ n: 1 });
  });
});

describe("GFS-REPLY-RECOVERY-001 a message that was left without a reply", () => {
  const run = () => api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: vi.fn() } as unknown as ScheduledController, env());
  const queue = (...ids: string[]) => sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES('whatsapp.reply_recovery',?,'production',?)").run(JSON.stringify(ids), new Date().toISOString());
  const outcomes = () => sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='WHATSAPP_REPLY_RECOVERY' ORDER BY rowid").all().map((row) => (JSON.parse(String(row.metadata_json)) as { outcome: string }).outcome);
  const lastInboundId = () => String((sqlite.prepare("SELECT last_inbound_message_id AS id FROM whatsapp_conversations WHERE wa_id=?").get(sender) as { id: string }).id);
  // A recovery runs later than the message it answers.
  const age = () => sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(new Date(Date.now() - 60_000).toISOString(), sender);
  const file = (id: string) => ({ from: sender, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "image", image: { id: `${id}-media`, mime_type: "image/png" } });

  it("sends the language choice once to a new customer whose first reply was rejected", async () => {
    failNextSend = true;
    await callback([{ from: sender, id: "synthetic-rejected-start", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" } }]);
    expect(sends).toHaveLength(0);
    const id = lastInboundId();
    age();
    queue(id);
    await run();
    expect(sends).toHaveLength(1);
    expect(buttons()).toEqual(["LANG_UR", "LANG_EN"]);
    expect(outcomes()).toEqual(["REPLIED"]);
    await run();
    queue(id);
    await run();
    expect(sends).toHaveLength(1);
    await inbound(tap("LANG_EN"));
    expect(conversation()?.state).toBe("OFFER");
  });

  it("repeats the order status to a customer with a confirmed order", async () => {
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod();
    codEnabled = true;
    codRolloutMode = "PUBLIC";
    await reachReview("en");
    await inbound(tap("CONFIRM_ORDER"));
    await inbound(tap("COD"));
    expect(conversation()?.state).toBe("COD_PENDING");
    const before = sends.length;
    age();
    queue(lastInboundId());
    await run();
    expect(outcomes()).toEqual(["REPLIED"]);
    expect(sends).toHaveLength(before + 1);
    expect(conversation()?.state).toBe("COD_PENDING");
  });

  it.each([
    ["OPTED_OUT", () => sqlite.prepare("INSERT INTO payment_reminder_v2_opt_outs(wa_id,opted_out_at) VALUES(?,?)").run(sender, new Date().toISOString())],
    ["WINDOW_CLOSED", () => sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(new Date(Date.now() - 25 * 60 * 60_000).toISOString(), sender)],
    ["NOT_LATEST_MESSAGE", () => sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_message_id='synthetic-newer-message' WHERE wa_id=?").run(sender)]
  ])("sends nothing when the outcome is %s", async (outcome, arrange) => {
    await inbound("START");
    const id = lastInboundId();
    arrange();
    const before = sends.length;
    queue(id);
    await run();
    expect(sends).toHaveLength(before);
    expect(outcomes()).toEqual([outcome]);
  });

  it("does not call a rejected resend a reply", async () => {
    await inbound("START");
    age();
    failNextSend = true;
    queue(lastInboundId());
    sqlite.prepare("DELETE FROM outbound_messages").run();
    await run();
    expect(outcomes()).toEqual(["NOT_SENT"]);
  });

  it("asks for a typed answer when a file arrives at a question step", async () => {
    await inbound("START");
    await inbound(tap("LANG_EN"));
    const before = sends.length;
    await callback([file("synthetic-file-at-question")]);
    expect(sends).toHaveLength(before + 1);
    expect(body()).toContain("type your answer");
    expect(conversation()?.state).toBe("OFFER");
  });
});

describe("GFS-FREE-MESSAGING-001 a reply waiting for Meta's free-window proof", () => {
  const run = () => api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: vi.fn() } as unknown as ScheduledController, env());
  const jobs = () => sqlite.prepare("SELECT status,last_error FROM outbox_jobs WHERE kind='WHATSAPP_HELD_FREE_REPLY'").all().map((row) => ({ ...row }));
  const due = () => sqlite.prepare("UPDATE outbox_jobs SET available_at=? WHERE kind='WHATSAPP_HELD_FREE_REPLY'").run(new Date(Date.now() - 1000).toISOString());
  const prove = () => {
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.freeMessagingEvidence',json(?)) WHERE wa_id=?").run(JSON.stringify({
      fep: { sourceType: "CTWA_AD", clickIdHash: "a".repeat(64), referralAt: at(-120_000), firstBusinessResponseAt: at(-60_000), expiryVerified: true, verifiedAt: at(-30_000), verifiedExpiresAt: at(86_400_000), expiryEvidenceRef: "synthetic" },
      pricing: { verified: true, billable: false, basis: "FEP", type: "free_entry_point", category: "REFERRAL_CONVERSION", messageCategory: "SERVICE", pricingModel: "PMP", form: "FREEFORM", evidenceRef: "synthetic", observedAt: at(-30_000), verifiedAt: at(-30_000), validUntil: at(86_400_000) }
    }), sender);
  };
  const blockedOffer = async (locale: "EN" | "UR") => {
    await inbound("START");
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.freeMessagingEvidence') WHERE wa_id=?").run(sender);
    injectSyntheticFreeEvidence = false;
    const before = sends.length;
    await inbound(tap(`LANG_${locale}`));
    expect(sends).toHaveLength(before);
    expect(conversation()?.state).toBe("OFFER");
    expect(jobs()).toEqual([{ status: "PENDING", last_error: null }]);
    return before;
  };
  afterEach(() => { injectSyntheticFreeEvidence = true; });

  it.each(["EN", "UR"] as const)("sends nothing until the proof exists, then sends the offer once and its buttons work (%s)", async (locale) => {
    const before = await blockedOffer(locale);
    due();
    await run();
    expect(sends).toHaveLength(before);
    expect(jobs()).toEqual([{ status: "PENDING", last_error: null }]);
    prove();
    due();
    await run();
    expect(sends).toHaveLength(before + 1);
    expect(jobs()).toEqual([{ status: "SENT", last_error: null }]);
    expect(buttons()).toContain("CONTINUE_ORDER");
    due();
    await run();
    expect(sends).toHaveLength(before + 1);
    await inbound(tap("CONTINUE_ORDER"));
    expect(conversation()?.state).toBe("FERTILIZER");
  });

  it("is dropped, not sent late, once the customer has written again", async () => {
    const before = await blockedOffer("EN");
    sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_message_id='synthetic-newer' WHERE wa_id=?").run(sender);
    prove();
    due();
    await run();
    expect(sends).toHaveLength(before);
    expect(jobs()).toEqual([{ status: "PERMANENT_FAILURE", last_error: "HELD_REPLY_SUPERSEDED" }]);
  });
});

describe("GFS-WA-RELIABILITY-001 recovering a chat stuck at a button step", () => {
  const run = () => api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: vi.fn() } as unknown as ScheduledController, env());
  const stuck = async (taps: string[], state: string) => {
    await inbound("START");
    for (const id of taps) await inbound(tap(id));
    expect(conversation()?.state).toBe(state);
    const id = String((sqlite.prepare("SELECT last_inbound_message_id AS id FROM whatsapp_conversations WHERE wa_id=?").get(sender) as { id: string }).id);
    sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(new Date(Date.now() - 60_000).toISOString(), sender);
    sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES('whatsapp.reply_recovery',?,'production',?)").run(JSON.stringify([id]), new Date().toISOString());
    return sends.length;
  };
  it.each([
    ["EN", "OFFER", ["LANG_EN"]], ["UR", "OFFER", ["LANG_UR"]],
    ["EN", "FERTILIZER", ["LANG_EN", "CONTINUE_ORDER"]], ["UR", "FERTILIZER", ["LANG_UR", "CONTINUE_ORDER"]],
    ["EN", "PROVINCE", ["LANG_EN", "CONTINUE_ORDER", "SEEDS_ONLY"]], ["UR", "PROVINCE", ["LANG_UR", "CONTINUE_ORDER", "SEEDS_ONLY"]]
  ])("%s %s gets the same step again and stays on it", async (_locale, state, taps) => {
    const before = await stuck(taps, state);
    const shown = JSON.stringify((sends.at(-1) as { interactive?: { action?: unknown } }).interactive?.action);
    await run();
    expect(sends).toHaveLength(before + 1);
    expect(conversation()?.state).toBe(state);
    expect(JSON.stringify((sends.at(-1) as { interactive?: { action?: unknown } }).interactive?.action)).toBe(shown);
  });
});

// Task143 (owner): three native delivery-fee buttons at the province step (behind PROVINCE_BUTTONS_ENABLED).
describe("Task143 three-button delivery selection", () => {
  const LIVE_RATES: Array<[string, number]> = [["AJK", 300], ["Balochistan", 350], ["Gilgit Baltistan", 300], ["Islamabad", 300], ["KPK", 300], ["Punjab", 250], ["Sindh", 300]];
  const seedLiveRates = () => {
    sqlite.exec("DELETE FROM province_delivery_rates");
    for (const [province, fee] of LIVE_RATES) sqlite.prepare("INSERT INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES(?,?,1,'2026-01-01','2026-01-01')").run(province, fee);
  };
  const count = (sql: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get() as { n: number }).n);
  async function reachProvince(locale: "en" | "ur", waId = sender) {
    await inbound("START", undefined, waId);
    await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"), undefined, waId);
    await inbound(tap("CONTINUE_ORDER"), undefined, waId);
    await inbound(tap("SEEDS_ONLY"), undefined, waId);
    expect(conversation(waId)?.state).toBe("PROVINCE");
  }
  afterEach(() => { intentEnabled = false; codEnabled = false; });

  it.each([
    ["en", ["Punjab Rs.250", "SD/ISB/GB/KP/AJK 300", "Balochistan Rs.350"], ["Punjab: Rs.250", "Sindh, Islamabad, Gilgit-Baltistan, Khyber Pakhtunkhwa, Azad Jammu & Kashmir: Rs.300", "Balochistan: Rs.350"]],
    ["ur", ["پنجاب 250 روپے", "دیگر صوبے 300 روپے", "بلوچستان 350 روپے"], ["پنجاب: 250 روپے", "سندھ، اسلام آباد، گلگت بلتستان، خیبر پختونخوا، آزاد جموں و کشمیر: 300 روپے", "بلوچستان: 350 روپے"]]
  ] as const)("shows exactly three native buttons and the full names and fees in the body (%s)", async (locale, titles, lines) => {
    seedLiveRates(); provinceButtonsOn = true;
    await reachProvince(locale);
    expect(buttons()).toEqual(["PROVINCE_PUNJAB", "PROVINCE_GROUP_300", "PROVINCE_BALOCHISTAN"]);
    expect(buttonTitles()).toEqual(titles);
    for (const title of buttonTitles()) expect([...title].length).toBeLessThanOrEqual(20);
    for (const line of lines) expect(body()).toContain(line);
    expect(listRows()).toEqual([]);
    if (locale === "ur") expect(body() + buttonTitles().join(" ")).not.toMatch(/Rs\.|PKR/);
  });

  it("keeps the existing seven-row list while the switch is off", async () => {
    seedLiveRates();
    await reachProvince("en");
    expect(buttons()).toEqual([]);
    expect(listRows().map((row) => row.id)).toHaveLength(7);
  });

  it("shows the buttons only to the configured tester in TESTER_ONLY mode", async () => {
    seedLiveRates(); provinceButtonsOn = "TESTER_ONLY"; codTesterWaId = "923000000999";
    await reachProvince("en");
    expect(listRows()).toHaveLength(7);
    codTesterWaId = sender;
    sqlite.exec("DELETE FROM whatsapp_conversations");
    await reachProvince("en");
    expect(buttons()).toHaveLength(3);
  });

  // GFS-DELIVERY-BUTTONS-002: every region, EN and UR. A shared-fee button goes straight to the name; the city names
  // the province and the flow goes on to the contact number. Fees from the live tariffs, COD fee Rs.125.
  const REGIONS = [
    ["Punjab", "PROVINCE_PUNJAB", undefined, "Lahore", 250],
    ["Sindh", "PROVINCE_GROUP_300", "PROVINCE_SINDH", "Karachi", 300],
    ["Islamabad", "PROVINCE_GROUP_300", "PROVINCE_ISLAMABAD", "Islamabad", 300],
    ["Gilgit Baltistan", "PROVINCE_GROUP_300", "PROVINCE_GILGIT_BALTISTAN", "Skardu", 300],
    ["KPK", "PROVINCE_GROUP_300", "PROVINCE_KPK", "Peshawar", 300],
    ["AJK", "PROVINCE_GROUP_300", "PROVINCE_AJK", "Muzaffarabad", 300],
    ["Balochistan", "PROVINCE_BALOCHISTAN", undefined, "Quetta", 350]
  ] as const;
  const clarifyText = (locale: "en" | "ur") => (locale === "ur" ? "درست ڈیلیوری کے لیے براہ کرم اپنا صوبہ منتخب کریں۔" : "Please choose your province so we can deliver your parcel correctly.");
  const pick = (id: string) => inbound({ type: "list_reply", list_reply: { id, title: id } });
  const details = async (city: string, address = "123 Synthetic Street") => { for (const value of ["Synthetic Customer", address, "Synthetic Park", city]) await inbound(value); };
  const enableCheckout = async () => { seedLiveRates(); provinceButtonsOn = true; await enableAuditedCodPolicy(); await enableSyntheticPaymentMethod(); codEnabled = true; intentEnabled = true; };

  it.each((["en", "ur"] as const).flatMap((locale) => REGIONS.map((region) => [locale, ...region] as const)))("%s %s: province settled before the details, no question after the city, Advance and COD from its tariff", async (locale, province, id, exact, city, fee) => {
    await enableCheckout();
    await reachProvince(locale);
    await inbound(tap(id));
    expect(conversation()?.state).toBe("FULL_NAME");
    expect(listRows()).toEqual([]);
    if (!exact) expect(conversation()?.data).toMatchObject({ province });
    await details(city);
    expect(conversation()?.state).toBe("CONTACT");
    await inbound("03001234567");
    expect(conversation()?.state).toBe("REVIEW");
    expect(conversation()?.data).toMatchObject({ province });
    expect(conversation()?.data.provinceClarify).toBeUndefined();
    expect(conversation()?.data.provinceCorrectedFrom).toBeUndefined();
    expect(body()).not.toMatch(/based on your city|آپ کے شہر کے مطابق/);
    await inbound(tap("CONFIRM_ORDER"));
    expect(sqlite.prepare("SELECT province,total_payable FROM orders").all()).toEqual([{ province, total_payable: fee }]);
    expect(buttonTitles()).toEqual(locale === "ur" ? [`ایڈوانس ${fee} روپے`, `COD ${fee + 125} روپے`] : [`Pay Advance Rs.${fee}`, `Pay COD Rs.${fee + 125}`]);
  });

  it.each(["en", "ur"] as const)("an unrecognized city after a shared-fee button asks once, only among that fee (%s)", async (locale) => {
    seedLiveRates(); provinceButtonsOn = true;
    await reachProvince(locale);
    await inbound(tap("PROVINCE_GROUP_300"));
    await details("Synthetic Town");
    expect(conversation()?.state).toBe("PROVINCE");
    expect(body()).toBe(clarifyText(locale));
    expect(listRows().map((row) => row.id).sort()).toEqual(["PROVINCE_AJK", "PROVINCE_GILGIT_BALTISTAN", "PROVINCE_ISLAMABAD", "PROVINCE_KPK", "PROVINCE_SINDH"]);
    await pick("PROVINCE_PUNJAB");
    expect(conversation()?.state).toBe("PROVINCE");
    await pick("PROVINCE_KPK");
    expect(conversation()?.state).toBe("CONTACT");
    expect(conversation()?.data).toMatchObject({ province: "KPK", city: "Synthetic Town" });
  });

  it.each([
    ["en", "PROVINCE_GROUP_300", "PROVINCE_SINDH", "Lahore", "Punjab", 250, "Province: Punjab (based on your city)"],
    ["ur", "PROVINCE_GROUP_300", "PROVINCE_SINDH", "Lahore", "Punjab", 250, "صوبہ: پنجاب (آپ کے شہر کے مطابق)"],
    ["en", "PROVINCE_PUNJAB", undefined, "Karachi", "Sindh", 300, "Province: Sindh (based on your city)"],
    ["ur", "PROVINCE_PUNJAB", undefined, "Quetta", "Balochistan", 350, "صوبہ: بلوچستان (آپ کے شہر کے مطابق)"]
  ] as const)("%s: a recognized city in another province corrects it and the summary shows province and fee before confirmation (%s -> %s)", async (locale, id, exact, city, province, fee, line) => {
    await enableCheckout();
    await reachProvince(locale);
    await inbound(tap(id));
    await details(city);
    expect(conversation()?.state).toBe("CONTACT");
    await inbound("03001234567");
    expect(conversation()?.state).toBe("REVIEW");
    expect(conversation()?.data).toMatchObject({ province });
    expect(body()).toContain(line);
    expect(body()).toMatch(new RegExp(`${line.replace(/[()]/g, "\\$&")}\\n\\n[^\\n]*(Delivery|ڈلیوری|ڈیلیوری)[^\\n]*${fee}`));
    expect(count("orders")).toBe(0);
    await inbound(tap("CONFIRM_ORDER"));
    expect(sqlite.prepare("SELECT province,total_payable FROM orders").all()).toEqual([{ province, total_payable: fee }]);
  });

  it("an address that names another province does not override the chosen province (only a recognized city does)", async () => {
    seedLiveRates(); provinceButtonsOn = true;
    await reachProvince("en");
    await inbound(tap("PROVINCE_PUNJAB"));
    await details("Synthetic Town", "Karachi Road, Synthetic Colony");
    expect(conversation()?.state).toBe("CONTACT");
    expect(conversation()?.data).toMatchObject({ province: "Punjab" });
    expect(conversation()?.data.provinceCorrectedFrom).toBeUndefined();
  });

  it("a city naming two provinces is ambiguous and changes nothing", async () => {
    seedLiveRates(); provinceButtonsOn = true;
    await reachProvince("en");
    await inbound(tap("PROVINCE_BALOCHISTAN"));
    await details("Lahore Karachi");
    expect(conversation()?.state).toBe("CONTACT");
    expect(conversation()?.data).toMatchObject({ province: "Balochistan" });
  });

  it("a repeated group tap creates no order and keeps the fee group", async () => {
    seedLiveRates(); provinceButtonsOn = true;
    await reachProvince("en");
    const message = await inbound(tap("PROVINCE_GROUP_300"));
    await callback([message]);
    expect(conversation()?.state).toBe("FULL_NAME");
    expect(conversation()?.data.provinceGroup).toMatchObject({ feePkr: 300 });
    expect(count("orders")).toBe(0);
  });

  it.each([["Peshawar", "CONTACT", "KPK"], ["Synthetic Town", "PROVINCE", undefined]] as const)("a session started before Task149 with a fee group still finishes (%s)", async (city, state, province) => {
    seedLiveRates(); provinceButtonsOn = true;
    await reachProvince("en");
    await inbound(tap("PROVINCE_PUNJAB"));
    const data = { ...conversation()!.data, provinceGroup: { feePkr: 300, provinces: ["AJK", "Gilgit Baltistan", "Islamabad", "KPK", "Sindh"] } } as Record<string, unknown>;
    delete data.province;
    sqlite.prepare("UPDATE whatsapp_conversations SET state_data=? WHERE wa_id=?").run(JSON.stringify(data), sender);
    await details(city);
    expect(conversation()?.state).toBe(state);
    if (province) expect(conversation()?.data).toMatchObject({ province });
    else { await pick("PROVINCE_AJK"); expect(conversation()?.state).toBe("CONTACT"); expect(conversation()?.data).toMatchObject({ province: "AJK" }); }
  });

  it("an existing session with the old province list still accepts its list choice", async () => {
    seedLiveRates();
    await reachProvince("en");
    expect(listRows()).toHaveLength(7);
    provinceButtonsOn = true;
    await inbound({ type: "list_reply", list_reply: { id: "PROVINCE_SINDH", title: "Sindh" } });
    expect(conversation()?.state).toBe("FULL_NAME");
    expect(conversation()?.data).toMatchObject({ province: "Sindh" });
  });

  it("typed province names still work at the button step", async () => {
    seedLiveRates(); provinceButtonsOn = true;
    await reachProvince("en");
    await inbound("Balochistan");
    expect(conversation()?.data).toMatchObject({ province: "Balochistan" });
  });

  it("falls back to the list when the tariffs do not fit three buttons", async () => {
    seedLiveRates(); provinceButtonsOn = true;
    sqlite.prepare("UPDATE province_delivery_rates SET delivery_fee_pkr=275 WHERE province='Sindh'").run();
    await reachProvince("en");
    expect(buttons()).toEqual([]);
    expect(listRows()).toHaveLength(7);
  });
});

// Task144 (owner): graphical payment details OR the complete text, never both; text only when the card certainly failed.
describe("Task144 payment screen: card or text, never both", () => {
  const audits = (action: string) => Number((sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action=?").get(action) as { n: number }).n);
  let mediaFailure: "NONE" | "UPLOAD_400" | "UPLOAD_NETWORK" = "NONE";
  let imageSendResult: "OK" | "REJECT_400" | "UNKNOWN_500" | "NETWORK" = "OK";
  let attempts: Array<{ image: boolean }> = [];
  const stubMeta = () => vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init: RequestInit) => {
    if (init.body instanceof FormData) {
      if (mediaFailure === "UPLOAD_400") return new Response("{}", { status: 400 });
      if (mediaFailure === "UPLOAD_NETWORK") throw new TypeError("synthetic network failure");
      return Response.json({ id: "synthetic-nonpayable-media" });
    }
    const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
    const image = (payload.interactive as { header?: { type?: string } } | undefined)?.header?.type === "image";
    attempts.push({ image });
    if (image && imageSendResult === "REJECT_400") return new Response(JSON.stringify({ error: { code: 131053 } }), { status: 400 });
    if (image && imageSendResult === "UNKNOWN_500") return new Response("{}", { status: 500 });
    if (image && imageSendResult === "NETWORK") throw new TypeError("synthetic network failure");
    sends.push(payload);
    return Response.json({ messages: [{ id: `synthetic-outbound-${sends.length}` }] });
  }));
  const header = () => (sends.at(-1)?.interactive as { header?: { type?: string } } | undefined)?.header?.type;
  async function reachPayment(locale: "en" | "ur", intent: boolean) {
    const { prepareLabelRenderer } = await import("../apps/api/src/label-render");
    await prepareLabelRenderer(readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm"));
    await enableAuditedCodPolicy(); await enableSyntheticPaymentMethod(); codEnabled = true; codRolloutMode = "PUBLIC"; intentEnabled = intent; visualOn = true;
    stubMeta();
    await reachReview(locale);
    attempts = [];
    await inbound(tap("CONFIRM_ORDER"));
  }
  afterEach(() => { mediaFailure = "NONE"; imageSendResult = "OK"; intentEnabled = false; });

  it.each([["en", true], ["ur", true], ["en", false], ["ur", false]] as const)("card sent: the body is only the order reference and the buttons keep the amounts (%s, intent %s)", async (locale, intent) => {
    await reachPayment(locale, intent);
    expect(header()).toBe("image");
    expect(visibleWhatsAppText(body()).trim()).toMatch(locale === "ur" ? /^آرڈر: FS-[A-Z0-9-]+$/ : /^Order: FS-[A-Z0-9-]+$/);
    expect(buttons()).toEqual(intent ? ["PAY_ADVANCE", "PAY_COD"] : ["ADVANCE_PAYMENT", "COD"]);
    expect(buttonTitles()).toEqual(locale === "ur" ? ["ایڈوانس 125 روپے", "COD 250 روپے"] : ["Pay Advance Rs.125", "Pay COD Rs.250"]);
    expect(attempts).toEqual([{ image: true }]);
    expect(audits("WHATSAPP_IMAGE_TEXT_FALLBACK")).toBe(0);
  });

  it.each([["UPLOAD_400", "en"], ["UPLOAD_NETWORK", "ur"]] as const)("upload failure (%s): one complete text message with the same buttons, no image (%s)", async (failure, locale) => {
    mediaFailure = failure;
    await reachPayment(locale, true);
    expect(header()).toBeUndefined();
    expect(attempts).toEqual([{ image: false }]);
    expect(body()).toContain(locale === "ur" ? "125 روپے" : "Rs.125");
    expect(body()).toContain(locale === "ur" ? "250 روپے" : "Rs.250");
    expect(buttons()).toEqual(["PAY_ADVANCE", "PAY_COD"]);
    expect(audits("WHATSAPP_IMAGE_TEXT_FALLBACK")).toBe(1);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind='ORDER_INTENT_OPTIONS' AND status='SENT'").get()).toEqual({ n: 1 });
  });

  it("definitive rejection of the image message: the complete text is sent once", async () => {
    imageSendResult = "REJECT_400";
    await reachPayment("en", true);
    expect(attempts).toEqual([{ image: true }, { image: false }]);
    expect(header()).toBeUndefined();
    expect(body()).toContain("Rs.250");
    expect(audits("WHATSAPP_IMAGE_TEXT_FALLBACK")).toBe(1);
  });

  it.each(["UNKNOWN_500", "NETWORK"] as const)("uncertain send (%s): nothing is retried and no text is sent", async (result) => {
    imageSendResult = result;
    await reachPayment("en", true);
    expect(attempts).toEqual([{ image: true }]);
    expect(audits("WHATSAPP_IMAGE_TEXT_FALLBACK")).toBe(0);
    expect(sqlite.prepare("SELECT status FROM outbound_messages WHERE kind='ORDER_INTENT_OPTIONS'").get()).toEqual({ status: "UNKNOWN_ACCEPTANCE" });
  });

  it("without the card the complete text is sent as before", async () => {
    await enableAuditedCodPolicy(); await enableSyntheticPaymentMethod(); codEnabled = true; intentEnabled = true;
    stubMeta();
    await reachReview("en");
    await inbound(tap("CONFIRM_ORDER"));
    expect(header()).toBeUndefined();
    expect(body()).toContain("Rs.250");
    expect(body()).toContain("Includes Rs.125 Cash Collection Fee.");
  });

  it("a repeated Confirm Order tap after the card creates no second order or second card", async () => {
    await reachPayment("en", true);
    const before = sends.length;
    await inbound(tap("CONFIRM_ORDER"));
    expect(Number((sqlite.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n)).toBe(1);
    expect(sends.slice(before).filter((send) => (send.interactive as { header?: { type?: string } } | undefined)?.header?.type === "image").length).toBeLessThanOrEqual(1);
  });
});
