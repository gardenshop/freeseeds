import { messagingPageHtml, messagingView } from "../apps/admin/src/messaging";
import { recordFlowEvents } from "../packages/core/src/flow-analytics";
import { openedByAd, welcomeArt } from "../apps/api/src/native-flow";
import { VOICE_AUDIO, startVoiceJourney, voiceAdmits, voicePilotAdmits } from "../apps/api/src/voice-pilot";
import { readLeadAnalytics } from "../packages/core/src/flow-analytics";
import { runSmartReminders, smartReminderContent, smartReminderSwitch } from "../apps/api/src/smart-reminder";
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

// GFS-FLOW-002: the native Flow against the real Workers, migrations and SQL. Meta is mocked; this is not handset evidence.
type FlowScreenData = { status?: string; total?: string; order_number?: string; image?: string; text?: string; usage?: string; options?: { id: string; title: string; description: string }[] };
const flowPath = "https://api.example.test/webhooks/whatsapp/flows/order";
const b64 = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64");
let keys: CryptoKeyPair;
let pem = "";
const flowEnv = (overrides: Record<string, unknown> = {}) => ({ ...(env() as unknown as Record<string, unknown>), NATIVE_FLOW_ENABLED: "true", NATIVE_FLOW_ID_EN: "synthetic-flow-en", NATIVE_FLOW_ID_UR: "synthetic-flow-ur", FLOW_PRIVATE_KEY: pem, ...overrides }) as never;

async function flowCall(payload: Record<string, unknown>, options: { signature?: string; runtime?: unknown } = {}) {
  const aesBytes = crypto.getRandomValues(new Uint8Array(16));
  const aesKey = await crypto.subtle.importKey("raw", aesBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const body = JSON.stringify({ encrypted_flow_data: b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, aesKey, new TextEncoder().encode(JSON.stringify({ version: "3.0", ...payload })))), encrypted_aes_key: b64(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, keys.publicKey, aesBytes)), initial_vector: b64(iv) });
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = options.signature ?? "sha256=" + Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))).toString("hex");
  const response = await api.fetch(new Request(flowPath, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": signature }, body }), (options.runtime ?? flowEnv()) as never);
  const text = await response.text();
  if (response.status !== 200 && response.status !== 427) return { status: response.status, data: {} as FlowScreenData, screen: undefined };
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(iv, (value) => value ^ 0xff), tagLength: 128 }, aesKey, Buffer.from(text, "base64"));
  const json = JSON.parse(visibleWhatsAppText(new TextDecoder().decode(plain))) as { screen?: string; data: FlowScreenData };
  return { status: response.status, screen: json.screen, data: json.data };
}

const details = { fullName: "Synthetic Customer", contactNumber: "03001234567", deliveryAddress: "123 Synthetic Street", nearbyPlace: "Synthetic Park", city: "Synthetic City" };
const orderCount = () => Number((sqlite.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n);
const textSends = () => sends.map((sent) => visibleWhatsAppText(JSON.stringify(sent)));

async function activate(version: "V1" | "V2") {
  const row = sqlite.prepare("SELECT revision FROM cod_configuration WHERE id='default'").get() as { revision: string };
  const response = await adminPost("/api/price-schedule", { version, confirmation: "ACTIVATE " + version, expectedRevision: row.revision });
  expect(response.status, await response.clone().text()).toBe(200);
}

async function openFlow(locale: "en" | "ur", waId = sender) {
  await inbound("START", undefined, waId, flowEnv());
  await inbound(tap(locale === "ur" ? "LANG_UR" : "LANG_EN"), undefined, waId, flowEnv());
  const interactive = sends.at(-1)?.interactive as { type: string; action: { parameters: { flow_id: string; flow_token: string } } };
  expect(interactive.type).toBe("flow");
  expect(interactive.action.parameters.flow_id).toBe("synthetic-flow-" + locale);
  return interactive.action.parameters.flow_token;
}

async function walk(token: string, choice: { offer?: string; fertilizer?: boolean; payment: "ADVANCE" | "COD"; confirm?: boolean }) {
  const step = async (screen: string, data: Record<string, unknown>) => flowCall({ action: "data_exchange", screen, data, flow_token: token });
  expect((await flowCall({ action: "INIT", flow_token: token })).screen).toBe("OFFER");
  const fertilizerScreen = await step("OFFER", { offer: choice.offer ?? "MIXED10" });
  expect(fertilizerScreen.screen).toBe("FERTILIZER");
  // The record's picture and text, the usage method, and two one-tap links.
  expect(fertilizerScreen.data.image?.length).toBeGreaterThan(1000);
  expect(fertilizerScreen.data.text).toMatch(/Micronutrients Fertilizer|مائیکرو نیوٹرینٹس فرٹیلائزر/);
  expect(fertilizerScreen.data.usage).toMatch(/2–3 grams[\s\S]*every 15 days[\s\S]*20 litres|2 سے 3 گرام[\s\S]*15 دن[\s\S]*20 لیٹر/);
  expect(fertilizerScreen.data.options?.map((option) => option.id)).toEqual(["yes", "no"]);
  for (const option of fertilizerScreen.data.options ?? []) expect(visibleWhatsAppText(option.title).replace(/[\u200E\u200F]/g, "").length).toBeLessThanOrEqual(30);
  const provinces = await step("FERTILIZER", { fertilizer: choice.fertilizer === false ? "no" : "yes" });
  expect(provinces.screen).toBe("PROVINCE");
  // No running total, and the shop line is on the screen.
  // The shop line is not repeated above the options.
  expect(JSON.stringify(provinces.data)).not.toContain("03124093162");
  expect(JSON.stringify(provinces.data)).not.toMatch(/Items:|Total before|اشیاء|پیشگی/);
  expect((await step("PROVINCE", { province: "Synthetic Province" })).screen).toBe("DETAILS");
  expect((await step("DETAILS", details)).screen).toBe("PAYMENT");
  let next = await step("PAYMENT", { payment: choice.payment });
  if (choice.payment === "ADVANCE") next = await step("METHOD", { method: "JAZZCASH" });
  expect(next.screen).toBe("SUMMARY");
  return choice.confirm === false ? next : step("SUMMARY", {});
}

describe("GFS-FLOW-002 native WhatsApp Flow", () => {
  beforeEach(async () => {
    keys = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]) as CryptoKeyPair;
    pem = "-----BEGIN PRIVATE KEY-----\n" + b64(await crypto.subtle.exportKey("pkcs8", keys.privateKey) as ArrayBuffer) + "\n-----END PRIVATE KEY-----";
    intentEnabled = true; codEnabled = true; codRolloutMode = "PUBLIC"; codFallbackOn = true; qrAvailable = true;
    await enableAuditedCodPolicy();
    await enableSyntheticPaymentMethod("JAZZCASH");
  });
  afterEach(() => { intentEnabled = false; codFallbackOn = false; });

  it("keeps the classic chat until the V2 prices are active", async () => {
    await inbound("START", undefined, sender, flowEnv());
    await inbound(tap("LANG_EN"), undefined, sender, flowEnv());
    expect(buttons()).toEqual(["CONTINUE_ORDER"]);
  });

  it("uses the welcome artwork only when the stored file is the approved one", async () => {
    const bytes = readFileSync("design/welcome/invitation.jpg");
    const holding = (body: Uint8Array | null) => ({ get: async () => body && { arrayBuffer: async () => new Uint8Array(body).buffer } }) as unknown as R2Bucket;
    expect((await welcomeArt(holding(bytes)))?.mimeType).toBe("image/jpeg");
    expect(await welcomeArt(holding(new Uint8Array([1, 2, 3])))).toBeUndefined();
    expect(await welcomeArt(holding(null))).toBeUndefined();
  });

  it("greets by source: ad referral, direct, missing referral, earlier ad and a duplicate webhook", async () => {
    await activate("V2");
    const env = { ...(flowEnv() as Record<string, unknown>), NATIVE_FLOW_ID_BI: "synthetic-flow-both" };
    const bodyOf = () => visibleWhatsAppText((sends.at(-1)?.interactive as { body: { text: string } }).body.text);
    const say = async (waId: string, id: string, referral?: Record<string, string>) => {
      const message = { from: waId, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" }, ...(referral ? { referral } : {}) };
      expect((await callback([message], [], env as never)).status).toBe(200);
      return message;
    };
    const ad = { source_type: "ad", source_id: "synthetic-ad", ctwa_clid: "synthetic-click" };
    const opening = await say("923000000051", "smart-ad", ad);
    expect(bodyOf()).toBe("Tap below to place your order.\nآرڈر کرنے کے لیے نیچے بٹن دبائیں۔");
    expect((sends.at(-1)?.interactive as { type: string; action: { parameters: { flow_cta: string } } }).action.parameters.flow_cta).toBe("Order Now | آرڈر کریں");
    const sent = sends.length;
    expect((await callback([opening], [], env as never)).status).toBe(200);
    expect(sends.length).toBe(sent);
    // START shortly after the ad click is still the ad greeting; no referral on this message.
    await say("923000000051", "smart-ad-again");
    expect(bodyOf()).toContain("Tap below to place your order.");
    // The same customer writing a day after the ad click is direct again.
    const at = Date.parse("2026-12-30T00:00:00.000Z");
    const evidence = { openingResponse: { referralAt: "2026-12-30T00:00:00.000Z" } };
    expect(openedByAd(evidence, at + 23 * 3_600_000)).toBe(true);
    expect(openedByAd(evidence, at + 25 * 3_600_000)).toBe(false);
    expect(openedByAd(undefined)).toBe(false);
    expect(openedByAd({ openingResponse: {} })).toBe(false);
    await say("923000000052", "smart-direct");
    expect(bodyOf()).toContain("Welcome to Garden Shop!");
    // A referral that is not from an ad counts as direct.
    await say("923000000053", "smart-post", { source_type: "post", source_id: "synthetic-post" });
    expect(bodyOf()).toContain("Welcome to Garden Shop!");
  });

  for (const locale of ["en", "ur"] as const) {
    it("sends one bilingual invitation and takes the language inside the Flow (" + locale + ")", async () => {
      await activate("V2");
      const env = { ...(flowEnv() as Record<string, unknown>), NATIVE_FLOW_ID_BI: "synthetic-flow-both" };
      const before = sends.length;
      await inbound("hello", undefined, sender, env);
      expect(sends.length).toBe(before + 1);
      const message = sends.at(-1)?.interactive as { type: string; body: { text: string }; action: { parameters: { flow_id: string; flow_token: string; flow_cta: string } } };
      expect(message.type).toBe("flow");
      expect(message.action.parameters.flow_id).toBe("synthetic-flow-both");
      expect(message.action.parameters.flow_cta).toContain("Order Now");
      expect(message.action.parameters.flow_cta.length).toBeLessThanOrEqual(30);
      expect(message.body.text).toContain("Welcome to Garden Shop");
      expect(message.body.text).toContain("خوش آمدید");
      // Text only and short for a direct customer: no price list in the chat.
      expect((message as unknown as { header?: unknown }).header).toBeUndefined();
      expect(visibleWhatsAppText(message.body.text)).toContain("Select your seeds and place your order. Delivery charges apply.");
      expect(message.body.text).not.toMatch(/Rs\.|روپے|Tap below to place/);
      // A repeat of the opening text adds nothing; a new question gets one pointer to the button, not a second invitation.
      await inbound("hello", undefined, sender, env);
      expect(sends.length).toBe(before + 1);
      await inbound("price?", undefined, sender, env);
      expect(sends.length).toBe(before + 2);
      expect(sends.at(-1)?.type).toBe("text");
      expect(textSends().at(-1)).toContain("tap the \\\"Order Now\\\" button");
      // Anything more within five minutes stays silent.
      await inbound("??", undefined, sender, env);
      await inbound("hello", undefined, sender, env);
      expect(sends.length).toBe(before + 2);
      // Five-minute boundary: still quiet just inside it, invited again just after it.
      const invitedAgo = (ms: number) => sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.flowInvitedAt',?) WHERE wa_id=?").run(new Date(Date.now() - ms).toISOString(), sender);
      invitedAgo(5 * 60_000 - 5_000);
      await inbound("hello", undefined, sender, env);
      expect(sends.length).toBe(before + 2);
      invitedAgo(5 * 60_000 + 1_000);
      await inbound("hello", undefined, sender, env);
      expect(sends.length).toBe(before + 3);
      await inbound("START", undefined, sender, env);
      expect(sends.length).toBe(before + 4);
      const token = (sends.at(-1)?.interactive as typeof message).action.parameters.flow_token;
      const call = (action: string, screen?: string, data?: Record<string, unknown>) => flowCall({ action, screen, data, flow_token: token }, { runtime: env });
      expect((await call("INIT")).screen).toBe("LANGUAGE");
      const offer = await call("data_exchange", "LANGUAGE", { language: locale });
      expect(offer.screen).toBe("OFFER");
      expect(Object.keys(offer.data).filter((key) => /^t\d+$/.test(key)).length).toBeGreaterThan(3);
      expect((await call("data_exchange", "OFFER", { offer: "VEG5" })).screen).toBe("FERTILIZER");
      await call("data_exchange", "FERTILIZER", { fertilizer: "no" });
      await call("data_exchange", "PROVINCE", { province: "Synthetic Province" });
      await call("data_exchange", "DETAILS", details);
      expect((await call("data_exchange", "PAYMENT", { payment: "COD" })).screen).toBe("SUMMARY");
      const result = await call("data_exchange", "SUMMARY", {});
      expect(result.screen).toBe("SUCCESS");
      expect(orderCount()).toBe(1);
      // A repeated confirmation of the same form creates nothing new.
      await call("data_exchange", "SUMMARY", {});
      expect(orderCount()).toBe(1);
      // A confirmed COD customer can see the order and start again.
      await inbound("status please", undefined, sender, env);
      await inbound("START", undefined, sender, env);
      expect(buttons()).toEqual(["CHECK_ORDER", "NEW_ORDER"]);
      await inbound(tap("NEW_ORDER"), undefined, sender, env);
      // A returning customer still gets the language screen, with the earlier language first.
      const again = (sends.at(-1)?.interactive as typeof message);
      expect(again.action.parameters.flow_id).toBe("synthetic-flow-both");
      const screen = await flowCall({ action: "INIT", flow_token: again.action.parameters.flow_token }, { runtime: env });
      expect(screen.screen).toBe("LANGUAGE");
      expect((screen.data as unknown as { items: Array<{ id: string }> }).items[0]!.id).toBe(locale);
      expect(orderCount()).toBe(1);
      expect((sqlite.prepare("SELECT locale FROM whatsapp_flow_drafts WHERE order_id IS NOT NULL").get() as { locale: string }).locale).toBe(locale);
    });
  }

  for (const locale of ["en", "ur"] as const) {
    it("says an unpaid Flow order was cancelled, never that none was created (" + locale + ")", async () => {
      await activate("V2");
      const token = await openFlow(locale);
      expect((await walk(token, { payment: "ADVANCE" })).screen).toBe("SUCCESS");
      await inbound("CANCEL", undefined, sender, flowEnv());
      const said = textSends().at(-1)!;
      expect(said).toMatch(locale === "ur" ? /منسوخ کر دیا گیا ہے۔ کوئی ادائیگی درج نہیں ہوئی/ : /Your unpaid order FS-[A-Z0-9-]+ has been cancelled\. No payment was recorded/);
      expect(said).not.toMatch(/No order or payment was created|کوئی آرڈر یا ادائیگی نہیں بنائی/);
      expect((sqlite.prepare("SELECT state FROM orders").get() as { state: string }).state).toBe("CANCELLED");
      // Restarting after the cancellation opens the same one invitation, never the language buttons.
      await inbound("START", undefined, sender, flowEnv({ NATIVE_FLOW_ID_BI: "synthetic-flow-both" }));
      expect((sends.at(-1)?.interactive as { action: { parameters: { flow_id: string } } }).action.parameters.flow_id).toBe("synthetic-flow-both");
      expect(sqlite.prepare("SELECT COUNT(*) c FROM checkout_cancellation_feedback_events WHERE event_type='RESTARTED'").get()).toEqual({ c: 1 });
    });
  }

  for (const locale of ["en", "ur"] as const) {
    it("confirms a COD order once at the V2 prices (" + locale + ")", async () => {
      await activate("V2");
      const token = await openFlow(locale);
      const result = await walk(token, { payment: "COD" });
      // The confirm tap closes the form, and the confirmation is already in the chat.
      expect(result.screen).toBe("SUCCESS");
      expect((result.data as unknown as { extension_message_response: { params: { flow_token: string } } }).extension_message_response.params.flow_token).toBe(token);
      // 250 mixed packs + 350 fertilizer + 125 synthetic delivery + 100 COD fee.
      expect(sqlite.prepare("SELECT o.state,o.total_payable,d.cod_fee_pkr,d.quoted_total_pkr FROM orders o JOIN cod_order_details d ON d.order_id=o.id").get()).toEqual({ state: "COD_PENDING", total_payable: 725, cod_fee_pkr: 100, quoted_total_pkr: 825 });
      expect(conversation()?.state).toBe("COD_PENDING");
      expect(textSends().at(-1)).toContain("825");
      // GFS-WA-ORDER-SUMMARY-001: one message, itemized from the stored order.
      for (const line of locale === "ur" ? ["مکس بیج (10 پیکٹ): 250 روپے", "350 روپے", "ڈیلیوری فیس: 125 روپے", "کیش کلیکشن فیس: 100 روپے"] : ["Mixed Seeds (10 Packs): Rs.250", "Fertilizer (25g): Rs.350", "Delivery: Rs.125", "COD fee: Rs.100", "Total Payable: Rs.825"]) expect(textSends().at(-1)).toContain(line);
      expect(textSends().join()).not.toContain("NON-PAYABLE");
      const sentBefore = sends.length;
      expect((await flowCall({ action: "data_exchange", screen: "SUMMARY", data: {}, flow_token: token })).screen).toBe("SUCCESS");
      // Reopening the old button shows the stored order.
      expect((await flowCall({ action: "INIT", flow_token: token })).screen).toBe("RESULT");
      await inbound({ type: "nfm_reply", nfm_reply: { name: "flow", body: "Sent", response_json: JSON.stringify({ flow_token: token }) } }, undefined, sender, flowEnv());
      expect(orderCount()).toBe(1);
      expect(sends.length).toBe(sentBefore);
    });

    it("sends the account details and QR after an advance order, without marking it paid (" + locale + ")", async () => {
      await activate("V2");
      const result = await walk(await openFlow(locale), { payment: "ADVANCE" });
      expect(result.screen).toBe("SUCCESS");
      expect(sqlite.prepare("SELECT o.state,o.payment_status,p.method,p.review_state,p.expected_amount,p.approved_amount FROM orders o JOIN payments p ON p.order_id=o.id").get()).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING", method: "JAZZCASH", review_state: "PENDING", expected_amount: 725, approved_amount: null });
      expect(textSends().join()).toContain("TEST-ONLY-JAZZCASH");
      expect(textSends().filter((text) => text.includes(locale === "ur" ? "ابھی ادا نہیں ہوئی" : "Payment status: not paid yet"))).toHaveLength(1);
      expect(sends.some((sent) => sent.type === "image")).toBe(true);
      expect(sqlite.prepare("SELECT cod_fee_pkr,cod_total_pkr FROM order_intent_cod_fallback_authorizations_v2").all()).toEqual([{ cod_fee_pkr: 100, cod_total_pkr: 825 }]);
      expect(sqlite.prepare("SELECT completed_at IS NOT NULL AS done, state NOT LIKE '%Synthetic Street%' AS cleared FROM whatsapp_flow_drafts").get()).toEqual({ done: 1, cleared: 1 });
      // A Transaction ID typed before the receipt is answered with a request for the receipt photo.
      await inbound("TEST00000000001", undefined, sender, flowEnv());
      expect(textSends().at(-1)).toContain(locale === "ur" ? "رسید کی تصویر" : "photo or screenshot of your payment receipt");
      expect(sqlite.prepare("SELECT customer_transaction_reference AS tid, review_state FROM payments").get()).toEqual({ tid: null, review_state: "PENDING" });
    });
  }

  for (const [fertilizer, total] of [[true, 725], [false, 375]] as const) {
    it("totals exactly " + total + " when the customer chooses " + (fertilizer ? "to add fertilizer" : "seeds only"), async () => {
      await activate("V2");
      await walk(await openFlow("en"), { fertilizer, payment: "ADVANCE" });
      expect(sqlite.prepare("SELECT expected_amount FROM payments").get()).toEqual({ expected_amount: total });
      expect(sqlite.prepare("SELECT COUNT(*) AS count FROM order_items WHERE item_type='FERTILIZER'").get()).toEqual({ count: fertilizer ? 1 : 0 });
    });
  }

  // GFS-WA-VIDEO-ASSISTED-ORDERING-001. Meta and storage are mocked; this is not handset evidence.
  const guide = readFileSync("design/welcome/order-guide-ur.mp4");
  // The delivery amounts the video states.
  const videoRates = () => sqlite.exec("UPDATE province_delivery_rates SET delivery_fee_pkr=CASE WHEN lower(province) LIKE '%punjab%' THEN 250 WHEN lower(province) LIKE '%baloch%' THEN 350 ELSE 300 END");
  const videoEnv = (overrides: Record<string, unknown> = {}, stored: Uint8Array | null = guide) => {
    videoRates();
    const base = flowEnv() as Record<string, unknown>;
    const receipts = base.RECEIPTS as { get: (key: string) => Promise<unknown> };
    return { ...base, NATIVE_FLOW_ID_BI: "synthetic-flow-both", VIDEO_WELCOME_ENABLED: "true", RECEIPTS: { ...receipts, get: async (key: string) => key.startsWith("welcome/order-guide-") ? stored && { arrayBuffer: async () => new Uint8Array(stored).buffer } : receipts.get(key) }, ...overrides } as never;
  };
  type Sent = { type: string; header?: { type: string }; body: { text: string }; action: { buttons?: { reply: { id: string; title: string } }[] } };
  const last = () => sends.at(-1)?.interactive as Sent;

  it("keeps the video welcome off unless switched on, and limits tester mode to the tester", async () => {
    await activate("V2");
    await inbound("hello", undefined, sender, videoEnv({ VIDEO_WELCOME_ENABLED: undefined }));
    expect(last().type).toBe("flow");
    await inbound("hello", undefined, "923000000061", videoEnv({ VIDEO_WELCOME_ENABLED: "TESTER_ONLY" }));
    expect(last().type).toBe("flow");
  });

  const videos = () => sends.filter((sent) => (sent.interactive as Sent | undefined)?.header?.type === "video");

  it("heads the one-button order invitation with the video, again on START", async () => {
    await activate("V2");
    const env = videoEnv();
    await inbound("hello", undefined, sender, env);
    expect(sends.length).toBe(1);
    expect(last().type).toBe("flow");
    expect(last().header?.type).toBe("video");
    expect(visibleWhatsAppText(last().body.text)).toContain("Press the Order Now button below");
    await inbound("START", undefined, sender, env);
    expect(sends.length).toBe(2);
    expect(videos()).toHaveLength(2);
  });

  it("shows the video to a customer with past orders and to one with an honoured price", async () => {
    await activate("V2");
    await walk(await openFlow("en"), { payment: "COD" });
    sqlite.prepare("UPDATE whatsapp_conversations SET state='NEW',state_data='{}' WHERE wa_id=?").run(sender);
    sqlite.prepare("INSERT OR REPLACE INTO configuration(key,value,environment,updated_at) VALUES('pricing.honoured_fertilizer',?,'production',?)").run(JSON.stringify({ pricePkr: 250, ads: ["synthetic-old-ad"], until: null }), new Date().toISOString());
    sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,source_id,source_type,inbound_event_id,received_at) VALUES (?,'FIRST','synthetic-old-ad','ad','synthetic-old-click',?)").run(sender, new Date().toISOString());
    await inbound("hello", undefined, sender, videoEnv());
    expect(last().header?.type).toBe("video");
  });

  it("stops the video when a tariff no longer matches it", async () => {
    await activate("V2");
    const env = videoEnv();
    sqlite.exec("UPDATE province_delivery_rates SET delivery_fee_pkr=150");
    await inbound("hello", undefined, sender, env);
    expect(last().type).toBe("flow");
    expect(videos()).toHaveLength(0);
  });

  // GFS-WELCOME-LOCK-001. The owner's exact wording; change these only with the owner's instruction.
  const lockedEnv = (overrides: Record<string, unknown> = {}, stored: Uint8Array | null = guide) => videoEnv({ WELCOME_BUTTONS_ENABLED: "true", ...overrides }, stored);
  const tap = (id: string) => ({ type: "button_reply", button_reply: { id } });
  const flows = () => sends.filter((sent) => (sent.interactive as Sent | undefined)?.type === "flow");

  it("sends the locked welcome with the video and exactly three buttons", async () => {
    await activate("V2");
    await inbound("hello", undefined, sender, lockedEnv());
    expect(sends.length).toBe(1);
    expect(last().type).toBe("button");
    expect(last().header?.type).toBe("video");
    expect(visibleWhatsAppText(last().body.text)).toBe(["🌱 Welcome to Get Free Seeds!", "سبزیوں یا پھولوں کے 5 پیکٹ بیج مفت", "ڈیلیوری: 250 روپے سے", "اختیاری کھاد: 350 روپے", "👇 آرڈر کرنے کے لیے بٹن دبائیں"].join("\n\n"));
    expect(last().action.buttons?.map((button) => button.reply.title)).toEqual(["Order Now", "آرڈر کریں", "آرڈر کیسے کریں؟"]);
  });

  it("answers each welcome button once with the form in that language and never resends the video", async () => {
    await activate("V2");
    const env = lockedEnv();
    await inbound("hello", undefined, sender, env);
    for (const id of ["WELCOME_ORDER_EN", "WELCOME_ORDER_UR", "WELCOME_GUIDE"]) {
      await inbound(tap(id), undefined, sender, env);
      await inbound(tap(id), undefined, sender, env);
    }
    expect(flows()).toHaveLength(3);
    expect(videos()).toHaveLength(1);
    expect(sqlite.prepare("SELECT locale FROM whatsapp_flow_drafts ORDER BY rowid").all()).toEqual([{ locale: "en" }, { locale: "ur" }, { locale: "ur" }]);
  });

  it("opens the tapped language's own form, which does not ask the language again", async () => {
    await activate("V2");
    const env = lockedEnv({ NATIVE_FLOW_ID_EN: "synthetic-flow-en", NATIVE_FLOW_ID_UR: "synthetic-flow-ur" });
    await inbound("hello", undefined, sender, env);
    for (const id of ["WELCOME_ORDER_EN", "WELCOME_ORDER_UR"]) await inbound(tap(id), undefined, sender, env);
    expect(flows().map((sent) => (sent.interactive as { action: { parameters: { flow_id: string } } }).action.parameters.flow_id)).toEqual(["synthetic-flow-en", "synthetic-flow-ur"]);
    expect(sqlite.prepare("SELECT json_extract(state,'$.bilingual') AS both FROM whatsapp_flow_drafts").all()).toEqual([{ both: null }, { both: null }]);
  });

  it("sends the video with the how-to reply only when the welcome went without it", async () => {
    await activate("V2");
    await inbound("hello", undefined, sender, lockedEnv({}, null));
    expect(last().header).toBeUndefined();
    await inbound(tap("WELCOME_GUIDE"), undefined, sender, lockedEnv());
    expect(videos()).toHaveLength(1);
  });

  it("keeps the earlier welcome for everyone but the tester in tester mode, and when a tariff differs", async () => {
    await activate("V2");
    await inbound("hello", undefined, "923000000063", lockedEnv({ WELCOME_BUTTONS_ENABLED: "TESTER_ONLY" }));
    expect(last().type).toBe("flow");
    const env = lockedEnv();
    sqlite.exec("UPDATE province_delivery_rates SET delivery_fee_pkr=150");
    await inbound("hello", undefined, "923000000064", env);
    expect(last().type).toBe("flow");
  });

  it("falls back to the ordinary invitation when the stored video is missing or altered", async () => {
    await activate("V2");
    await inbound("hello", undefined, sender, videoEnv({}, null));
    expect(last().type).toBe("flow");
    await inbound("hello", undefined, "923000000062", videoEnv({}, new Uint8Array([1, 2, 3])));
    expect(last().type).toBe("flow");
  });

  it("sends the order invitation without the video when the upload fails", async () => {
    await activate("V2");
    const graph = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: unknown, init: RequestInit) => init.body instanceof FormData ? new Response("{}", { status: 500 }) : graph(url as string, init)));
    await inbound("hello", undefined, sender, videoEnv());
    expect(sends.length).toBe(1);
    expect(last().type).toBe("flow");
    expect(last().header).toBeUndefined();
  });

  it("answers a new customer's first message whatever its type, and never a reaction", async () => {
    await activate("V2");
    const env = { ...(flowEnv() as Record<string, unknown>), NATIVE_FLOW_ID_BI: "synthetic-flow-both" };
    const send = (waId: string, type: string) => callback([{ from: waId, id: "first-" + type + "-" + waId + "-" + sends.length, timestamp: String(Math.floor(Date.now() / 1000)), type }], [], env as never);
    let expected = sends.length;
    for (const [waId, type] of [["923000000071", "unsupported"], ["923000000072", "audio"], ["923000000073", "button"]] as const) {
      expect((await send(waId, type)).status).toBe(200);
      expect(sends.length).toBe(++expected);
      expect((sends.at(-1)?.interactive as { type: string }).type).toBe("flow");
    }
    await send("923000000074", "reaction");
    await send("923000000071", "unsupported");
    expect(sends.length).toBe(expected);
  });

  it("finishes an interrupted follow-up when the customer writes again", async () => {
    await activate("V2");
    const token = await openFlow("en");
    await walk(token, { payment: "COD", confirm: false });
    failNextSend = true;
    expect((await flowCall({ action: "data_exchange", screen: "SUMMARY", data: {}, flow_token: token })).screen).toBe("SUCCESS");
    expect(sqlite.prepare("SELECT completed_at FROM whatsapp_flow_drafts").get()).toEqual({ completed_at: null });
    await inbound("START", undefined, sender, flowEnv());
    expect(sqlite.prepare("SELECT completed_at IS NOT NULL AS done FROM whatsapp_flow_drafts").get()).toEqual({ done: 1 });
    expect(orderCount()).toBe(1);
  });

  it("shows the new total instead of creating an order after a price change", async () => {
    await activate("V2");
    const token = await openFlow("en");
    await walk(token, { payment: "COD", confirm: false });
    sqlite.exec("UPDATE province_delivery_rates SET delivery_fee_pkr=150");
    const again = await flowCall({ action: "data_exchange", screen: "SUMMARY", data: {}, flow_token: token });
    expect(again.screen).toBe("SUMMARY");
    expect(again.data.total).toContain("850");
    expect(orderCount()).toBe(0);
  });

  it("names only the switched-on payment methods, with no shop line above the choices", async () => {
    await activate("V2");
    const token = await openFlow("en");
    const step = (screen: string, data: Record<string, unknown>) => flowCall({ action: "data_exchange", screen, data, flow_token: token });
    await step("OFFER", { offer: "VEG5" }); await step("FERTILIZER", { fertilizer: "no" }); await step("PROVINCE", { province: "Synthetic Province" });
    const payment = await step("DETAILS", details);
    const shown = JSON.stringify(payment.data);
    expect(shown).toContain("Pay by JazzCash in advance.");
    expect(shown).not.toMatch(/Bank Transfer|Easypaisa|03124093162/);
    expect(JSON.stringify((await step("PAYMENT", { payment: "ADVANCE" })).data)).not.toContain("03124093162");
  });

  it("questions a city from another province once and never changes what was typed", async () => {
    await activate("V2");
    sqlite.prepare("INSERT OR REPLACE INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES('Punjab',250,1,'2026-01-01','2026-01-01'),('Sindh',300,1,'2026-01-01','2026-01-01')").run();
    const token = await openFlow("en");
    const step = (screen: string, data: Record<string, unknown>) => flowCall({ action: "data_exchange", screen, data, flow_token: token });
    await step("OFFER", { offer: "VEG5" }); await step("FERTILIZER", { fertilizer: "no" }); await step("PROVINCE", { province: "Punjab" });
    const questioned = await step("DETAILS", { ...details, city: "Karachi" });
    expect(questioned.screen).toBe("DETAILS");
    expect(JSON.stringify(questioned.data)).toContain("Karachi is in Sindh, but you chose Punjab");
    // The customer confirms the address as typed: it goes through unchanged, with the chosen province.
    expect((await step("DETAILS", { ...details, city: "Karachi" })).screen).toBe("PAYMENT");
    const stored = JSON.parse(String((sqlite.prepare("SELECT state FROM whatsapp_flow_drafts").get() as { state: string }).state)) as { province: string; details: { city: string } };
    expect(stored).toMatchObject({ province: "Punjab", details: { city: "Karachi" } });
    // A matching city is never questioned.
    expect((await step("DETAILS", { ...details, city: "Lahore" })).screen).toBe("PAYMENT");
  });

  it("still sends the confirmation when a newer message arrives while it is being sent", async () => {
    await activate("V2");
    const token = await openFlow("en");
    await walk(token, { payment: "COD", confirm: false });
    const real = db.prepare.bind(db);
    db.prepare = ((sql: string) => {
      if (sql.startsWith("SELECT last_inbound_message_id,last_inbound_at")) sqlite.exec("UPDATE whatsapp_conversations SET last_inbound_message_id='synthetic-newer-message'");
      return real(sql);
    }) as never;
    const before = sends.length;
    expect((await flowCall({ action: "data_exchange", screen: "SUMMARY", data: {}, flow_token: token })).screen).toBe("SUCCESS");
    db.prepare = real as never;
    expect(sends.length).toBe(before + 1);
    expect(sqlite.prepare("SELECT completed_at IS NOT NULL AS done, json_extract(state,'$.followUp') AS running FROM whatsapp_flow_drafts").get()).toEqual({ done: 1, running: null });
  });

  it("refuses a forged signature, an unknown token and a disabled Flow", async () => {
    await activate("V2");
    const token = await openFlow("en");
    expect((await flowCall({ action: "INIT", flow_token: token }, { signature: "sha256=" + "0".repeat(64) })).status).toBe(432);
    expect((await flowCall({ action: "INIT", flow_token: "nf1.forged" })).status).toBe(427);
    expect((await flowCall({ action: "INIT", flow_token: token }, { runtime: flowEnv({ NATIVE_FLOW_ENABLED: "false" }) })).status).toBe(404);
    expect((await flowCall({ action: "ping" })).data.status).toBe("active");
    expect(orderCount()).toBe(0);
  });

  // GFS-HONOURED-AD-PRICE-001: customers from the ads that promised Rs.250 keep it; everyone else pays Rs.350.
  const adClick = (source: string, at: string, waId = sender) => sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,source_id,source_type,inbound_event_id,received_at) VALUES (?,'FIRST',?,'ad',?,?)").run(waId, source, "synthetic-click-" + source, at);
  const honour = (value: unknown) => sqlite.prepare("INSERT OR REPLACE INTO configuration(key,value,environment,is_secret,updated_at) VALUES('pricing.honoured_fertilizer',?,'TEST',0,'2026-12-29')").run(typeof value === "string" ? value : JSON.stringify(value));
  const offer = { pricePkr: 250, ads: ["synthetic-old-ad"], until: null };

  for (const [name, setting, source, clickedAt, price] of [
    ["a listed ad keeps Rs.250", offer, "synthetic-old-ad", "2026-12-28T10:00:00.000Z", 250],
    ["another ad pays Rs.350", offer, "synthetic-new-ad", "2026-12-28T10:00:00.000Z", 350],
    ["a click after the ad was updated pays Rs.350", { ...offer, until: "2026-12-28T00:00:00.000Z" }, "synthetic-old-ad", "2026-12-28T10:00:00.000Z", 350],
    ["a broken setting charges the standard price", "not json", "synthetic-old-ad", "2026-12-28T10:00:00.000Z", 350]
  ] as const) {
    it("in the Flow, " + name, async () => {
      await activate("V2");
      honour(setting);
      adClick(source, clickedAt);
      const token = await openFlow("en");
      await flowCall({ action: "INIT", flow_token: token });
      const screen = await flowCall({ action: "data_exchange", screen: "OFFER", data: { offer: "MIXED10" }, flow_token: token });
      expect(screen.data.options?.[0]?.description).toContain(String(price));
      expect(screen.data.text).toContain(String(price));
      await walk(token, { payment: "COD" });
      expect(sqlite.prepare("SELECT fertilizer_fee,total_payable FROM orders").get()).toEqual({ fertilizer_fee: price, total_payable: 375 + price });
      expect(sqlite.prepare("SELECT unit_price_pkr FROM order_items WHERE item_type='FERTILIZER'").get()).toEqual({ unit_price_pkr: price });
    });
  }

  it("in the chat checkout, a listed ad keeps Rs.250 and others pay Rs.350", async () => {
    await activate("V2");
    honour(offer);
    adClick("synthetic-old-ad", "2026-12-28T10:00:00.000Z");
    await reachReview("en", true);
    await inbound(tap("CONFIRM_ORDER"));
    const other = "923001234599";
    sqlite.prepare("INSERT INTO cooldown_exemptions(wa_id,reason,created_by,created_at) VALUES(?,'SYNTHETIC','TEST','2026-01-01')").run(other);
    await reachReview("en", true, other);
    await inbound(tap("CONFIRM_ORDER"), undefined, other);
    expect(sqlite.prepare("SELECT fertilizer_fee FROM orders ORDER BY rowid").all()).toEqual([{ fertilizer_fee: 250 }, { fertilizer_fee: 350 }]);
  });

  it("keeps a price quoted before the V2 activation, and applies the new one after it", async () => {
    await reachReview("en", true);
    await inbound(tap("CONFIRM_ORDER"));
    const before = sqlite.prepare("SELECT intent_id,cod_fee_pkr,cod_total_pkr,advance_total_pkr FROM order_intents_priced").get() as Record<string, number>;
    expect(before.cod_fee_pkr).toBe(125);
    await activate("V2");
    await inbound(tap("PAY_COD"));
    expect(sqlite.prepare("SELECT cod_fee_pkr,quoted_total_pkr FROM cod_order_details").get()).toEqual({ cod_fee_pkr: 125, quoted_total_pkr: before.cod_total_pkr });
    const other = "923001234599";
    sqlite.prepare("INSERT INTO cooldown_exemptions(wa_id,reason,created_by,created_at) VALUES(?,'SYNTHETIC','TEST','2026-01-01')").run(other);
    await reachReview("en", true, other);
    await inbound(tap("CONFIRM_ORDER"), undefined, other);
    expect(sqlite.prepare("SELECT cod_fee_pkr FROM order_intents_priced WHERE state<>'CONFIRMED' ORDER BY created_at DESC LIMIT 1").get()).toBeDefined();
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM order_intent_cod_quotes_v2").get()).toEqual({ n: 1 });
    await activate("V1");
    expect(sqlite.prepare("SELECT fee_pkr FROM cod_configuration WHERE id='default'").get()).toEqual({ fee_pkr: 125 });
  });

  // GFS-INTELLIGENT-RESPONSE-LOCK-001. Real Worker, migrations and SQL; Meta, storage and Whisper are mocked.
  describe("GFS-COEX-045 response bank", () => {
    type Draft = { id: string; rules: Record<string, unknown>; ur: string; en: string; voicePrices?: Record<string, number> };
    const starter = JSON.parse(readFileSync("design/responses/starter-bank.json", "utf8")) as Draft[];
    const clip = (id: string, language: string) => new Uint8Array(readFileSync("design/responses/audio/" + id + "." + language + ".ogg"));
    const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
    let files: Map<string, Uint8Array>, heard: { text: string; logprob?: number } | Error, runs: Array<Record<string, unknown>>, note: Uint8Array;
    const ai = { run: async (_model: string, input: Record<string, unknown>) => { runs.push(input); if (heard instanceof Error) throw heard; return { text: heard.text, segments: heard.text ? [{ avg_logprob: heard.logprob ?? -0.1, no_speech_prob: 0 }] : [] }; } };
    const bankEnv = (overrides: Record<string, unknown> = {}) => {
      const base = lockedEnv({ RESPONSE_BANK_ENABLED: "TESTER_ONLY", RESPONSE_BANK_TESTERS: sender, VOICE_TRANSCRIPTION_ENABLED: "true", AI: ai, ...overrides }) as unknown as Record<string, unknown>;
      const receipts = base.RECEIPTS as { get: (key: string) => Promise<unknown> };
      return { ...base, RECEIPTS: { ...receipts, get: async (key: string) => { if (!key.startsWith("responses/")) return receipts.get(key); const stored = files.get(key); return stored ? { arrayBuffer: async () => new Uint8Array(stored).buffer } : null; } } } as never;
    };
    const release = (id: string, part: string, content: unknown, state = "ACTIVE") => {
      const json = JSON.stringify(content), key = id + part;
      sqlite.prepare("INSERT INTO response_versions(id,intent_id,part,version,content_json,content_sha256,state,created_at,created_by,state_at,state_by) VALUES(?,?,?,1,?,?,'DRAFT','2027-01-01','synthetic','2027-01-01','synthetic')").run(key, id, part, json, digest(json));
      if (state !== "DRAFT") sqlite.prepare("UPDATE response_versions SET state='APPROVED',approved_at='2027-01-01',approved_by='synthetic' WHERE id=?").run(key);
      if (state === "ACTIVE") sqlite.prepare("UPDATE response_versions SET state='ACTIVE' WHERE id=?").run(key);
    };
    const fill = (state = "ACTIVE", parts = ["UR_TEXT", "EN_TEXT", "UR_VOICE", "EN_VOICE"]) => {
      for (const item of starter) {
        sqlite.prepare("INSERT INTO response_intents(id,name,category,created_at,created_by,updated_at,updated_by) VALUES(?,?,'Synthetic','2027-01-01','synthetic','2027-01-01','synthetic')").run(item.id, item.id);
        release(item.id, "RULES", item.rules, state);
        for (const part of parts) {
          if (part.endsWith("TEXT")) { release(item.id, part, { text: part === "UR_TEXT" ? item.ur : item.en }, state); continue; }
          const body = clip(item.id, part.slice(0, 2).toLowerCase()), sha256 = digest(body);
          files.set("responses/" + sha256 + ".ogg", body);
          release(item.id, part, { key: "responses/" + sha256 + ".ogg", sha256, durationMs: 1000, script: "synthetic", ...(item.voicePrices ? { prices: item.voicePrices } : {}) }, state);
        }
      }
    };
    const turns = () => sqlite.prepare("SELECT input_kind,language,intent_id,response_part,status,reason,review_state FROM response_turns ORDER BY rowid").all() as Array<Record<string, unknown>>;
    const shape = (sent: Record<string, unknown>) => sent.type === "interactive" ? (sent.interactive as Sent).type : sent.type;
    const textOf = (sent: Record<string, unknown>) => String((sent.text as { body?: string } | undefined)?.body ?? (sent.interactive as Sent | undefined)?.body.text ?? "");
    const live = async () => {
      await activate("V2");
      sqlite.exec("DELETE FROM province_delivery_rates");
      for (const [name, fee] of [["Punjab", 250], ["Sindh", 300], ["KPK", 300], ["Balochistan", 350]] as const) sqlite.prepare("INSERT INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES(?,?,1,'2026-01-01','2026-01-01')").run(name, fee);
    };
    const start = async (env: unknown = bankEnv()) => {
      await live();
      await inbound("hello", undefined, sender, env);
      return sends.length;
    };
    const voice = (env: unknown = bankEnv(), id = "synthetic-note-" + (++sequence)) => callback([{ from: sender, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "audio", audio: { id: "synthetic-media", voice: true, mime_type: "audio/ogg; codecs=opus" } }], [], env as never);
    beforeEach(() => {
      files = new Map(); heard = { text: "" }; runs = []; note = clip("cod.info", "ur");
      const graph = globalThis.fetch;
      vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: RequestInit) => {
        if (String(url).startsWith("https://synthetic-media.invalid/")) return new Response(note as never, { headers: { "content-type": "audio/ogg" } });
        if (String(url).endsWith("/synthetic-media")) return Response.json({ url: "https://synthetic-media.invalid/note.ogg", mime_type: "audio/ogg" });
        return graph(url as string, init as RequestInit);
      }));
    });

    it("answers all four combinations: text with text and voice with a recording, in the customer's language", async () => {
      fill();
      const env = bankEnv(), before = await start(env), row = conversation(sender)?.state;
      await inbound("How can I order the seeds?", undefined, sender, env);
      await inbound("delivery charges kitne hain", undefined, sender, env);
      heard = { text: "Is cash on delivery available?" }; await voice(env);
      heard = { text: "یہ کتنے دن میں ملے گا" }; await voice(env);
      expect(sends.slice(before).map(shape)).toEqual(["flow", "flow", "audio", "flow", "audio", "flow"]);
      expect(textOf(sends[before]!)).toBe(starter.find((item) => item.id === "order.how")!.en);
      expect(textOf(sends[before + 1]!)).toContain("پنجاب: 250 روپے");
      expect(turns()).toMatchObject([
        { input_kind: "TEXT", language: "en", intent_id: "order.how", response_part: "EN_TEXT", status: "SENT" }, { input_kind: "TEXT", language: "ur", intent_id: "delivery.charges", response_part: "UR_TEXT", status: "SENT" },
        { input_kind: "VOICE", language: "en", intent_id: "cod.info", response_part: "EN_VOICE", status: "SENT" }, { input_kind: "VOICE", language: "ur", intent_id: "delivery.time", response_part: "UR_VOICE", status: "SENT" }]);
      expect(runs.map((run) => run.language)).toEqual(["ur", "ur"]);
      // The step, orders and payments are untouched.
      expect(conversation(sender)?.state).toBe(row);
      expect(orderCount()).toBe(0);
    });

    it("sends nothing from drafts, approved-only, disabled, altered or switched-off content", async () => {
      fill("DRAFT");
      const env = bankEnv(); await start(env);
      const ask = async (runtime: unknown = env) => { const from = sends.length; await inbound("price?", undefined, sender, runtime); return sends.slice(from).map(textOf).some((text) => text.includes("10-packet mix")); };
      expect(await ask()).toBe(false);
      sqlite.exec("UPDATE response_versions SET state='APPROVED',approved_at='x',approved_by='y' WHERE intent_id='price.total'");
      expect(await ask()).toBe(false);
      sqlite.exec("UPDATE response_versions SET state='ACTIVE' WHERE intent_id='price.total'");
      for (const off of [{ RESPONSE_BANK_ENABLED: undefined }, { RESPONSE_BANK_ENABLED: "true" }, { RESPONSE_BANK_TESTERS: "920000000009" }]) expect(await ask(bankEnv(off))).toBe(false);
      sqlite.exec("INSERT INTO configuration(key,value,environment,updated_at) VALUES('response.bank','OFF','TEST','x')");
      expect(await ask()).toBe(false);
      sqlite.exec("DELETE FROM configuration WHERE key='response.bank'; UPDATE response_intents SET enabled=0 WHERE id='price.total'");
      expect(await ask()).toBe(false);
      sqlite.exec("UPDATE response_intents SET enabled=1; DROP TRIGGER response_versions_content_guard; UPDATE response_versions SET content_json=replace(content_json,'free','gratis') WHERE intent_id='price.total' AND part='EN_TEXT'");
      expect(await ask()).toBe(false);
      sqlite.exec("UPDATE response_versions SET content_json=replace(content_json,'gratis','free') WHERE intent_id='price.total' AND part='EN_TEXT'");
      expect(await ask()).toBe(true);
    });

    it("sends unknown, conflicting, negated and consent-like messages to staff or the usual reply, never an answer", async () => {
      fill();
      const env = bankEnv(); await start(env);
      for (const text of ["do you sell tractors", "delivery charges and fertilizer price?", "mujhe order nahi karna hai", "yes ok do it"]) await inbound(text, undefined, sender, env);
      heard = { text: "میرا نام احمد ہے میں گلی نمبر پانچ محلہ اسلامپورا فیصل آباد میں رہتا ہوں" }; await voice(env);
      heard = { text: "جی ہاں ٹھیک ہے کر دیں" }; await voice(env);
      heard = { text: "قیمت کیا ہے", logprob: -1.4 }; await voice(env);
      heard = { text: "" }; await voice(env);
      heard = new Error("synthetic model failure"); await voice(env);
      expect(turns().map((turn) => String(turn.reason).split(":")[0])).toEqual(["NO_MATCH", "CONFLICT", "NEGATED", "NO_MATCH", "NO_MATCH", "NO_MATCH", "AUDIO_UNCLEAR", "AUDIO_UNCLEAR", "TRANSCRIPTION_FAILED"]);
      expect(turns().every((turn) => turn.status === "REVIEW" && turn.review_state === "OPEN")).toBe(true);
      expect(orderCount()).toBe(0);
    });

    it("stops before the free AI quota, limits one chat and rejects unreadable or long notes before using quota", async () => {
      fill();
      const env = bankEnv({ AI_DAILY_NEURON_CAP: "47" }); await start(env);
      note = new Uint8Array([1, 2, 3]); await voice(env);
      expect(runs).toHaveLength(0);
      note = clip("cod.info", "ur"); heard = { text: "قیمت کیا ہے" }; await voice(env);
      expect(runs).toHaveLength(1);
      await voice(env);
      expect(runs).toHaveLength(1);
      await voice(bankEnv({ VOICE_TRANSCRIPTION_ENABLED: undefined }));
      for (let i = 0; i < 4; i += 1) await voice(bankEnv());
      expect(turns().map((turn) => turn.reason)).toEqual(["AUDIO_NOT_READABLE", null, "FREE_AI_QUOTA_REACHED", "ASKED_AGAIN", "ASKED_AGAIN", "VOICE_LIMIT_FOR_CHAT", "VOICE_LIMIT_FOR_CHAT"]);
      expect(runs).toHaveLength(3);
    });

    it("answers a repeated webhook once and never resends after an unknown result", async () => {
      fill();
      const env = bankEnv(), before = await start(env);
      heard = { text: "قیمت کیا ہے" };
      await voice(env, "synthetic-same"); await voice(env, "synthetic-same");
      await inbound("delivery charges?", "synthetic-same-text", sender, env); await inbound("delivery charges?", "synthetic-same-text", sender, env);
      expect(sends.slice(before).map(shape)).toEqual(["audio", "flow", "flow"]);
      expect(runs).toHaveLength(1);
      timeoutNextSend = true;
      const from = sends.length;
      await inbound("kon kon se beej hain", "synthetic-lost", sender, env); await inbound("kon kon se beej hain", "synthetic-lost", sender, env);
      expect(sends.length).toBe(from);
      expect(turns().at(-1)).toMatchObject({ intent_id: "seeds.varieties", status: "UNKNOWN", review_state: "OPEN" });
    });

    it("gives one answer when the same voice note arrives several times at once, and falls back after an interrupted try", async () => {
      fill();
      const env = bankEnv(), before = await start(env);
      heard = { text: "قیمت کیا ہے" };
      await Promise.all([1, 2, 3].map(() => voice(env, "synthetic-burst")));
      expect(sends.slice(before).map(shape)).toEqual(["audio", "flow"]);
      expect(runs).toHaveLength(1);
      expect(turns()).toMatchObject([{ intent_id: "price.total", status: "SENT" }]);
      sqlite.prepare("INSERT INTO ai_usage_reservations(inbound_hash,day,audio_seconds,neurons,status,created_at,updated_at) VALUES(?,'2027-01-01',1,47,'RESERVED','2027-01-01T00:00:00.000Z','2027-01-01T00:00:00.000Z')").run(digest("synthetic-cut"));
      await voice(env, "synthetic-cut");
      expect(runs).toHaveLength(1);
      expect(turns().at(-1)).toMatchObject({ status: "REVIEW", reason: "TRANSCRIPTION_INTERRUPTED" });
    });

    it("drops a recording whose spoken price changed, while the text shows the new price", async () => {
      fill();
      const env = bankEnv(), before = await start(env);
      sqlite.exec("UPDATE province_delivery_rates SET delivery_fee_pkr=260 WHERE province='Punjab'");
      heard = { text: "ڈلیوری چارجز کتنے ہیں؟" }; await voice(env);
      expect(sends.slice(before).some((sent) => sent.type === "audio")).toBe(false);
      expect(turns().at(-1)).toMatchObject({ reason: "RECORDED_PRICE_OUTDATED", review_state: "OPEN" });
      await inbound("ڈلیوری چارجز کتنے ہیں؟", undefined, sender, env);
      expect(textOf(sends.at(-1)!)).toContain("260");
    });

    it("leaves an order step where it was when a question is typed there", async () => {
      fill();
      const env = bankEnv({ NATIVE_FLOW_ENABLED: "false", WELCOME_BUTTONS_ENABLED: undefined });
      const journey = async (waId: string, runtime: unknown) => {
        await inbound("START", undefined, waId, runtime);
        await inbound(tap("LANG_UR"), undefined, waId, runtime);
        const from = sends.length;
        for (const text of ["1", "price", "delivery charges"]) await inbound(text, undefined, waId, runtime);
        return { state: conversation(waId)?.state, count: sends.length - from };
      };
      await live();
      const on = await journey(sender, env);
      const off = await journey("923001234599", env);
      expect(on.state).toBe(off.state);
      // The answers are extra; the step's own messages are the same.
      expect(turns().filter((turn) => turn.status === "SENT").length).toBeGreaterThan(0);
      expect(on.count).toBe(off.count + turns().filter((turn) => turn.status === "SENT").length);
      expect(orderCount()).toBe(0);
    });

    it("stays quiet after an order and when staff took the chat over", async () => {
      fill();
      const env = bankEnv(); await start(env);
      sqlite.prepare("UPDATE whatsapp_conversations SET state='COMPLETE' WHERE wa_id=?").run(sender);
      const before = sends.length;
      heard = { text: "where is my order" }; await voice(env);
      await inbound("price?", undefined, sender, env);
      expect(sends.slice(before).some((sent) => sent.type === "audio" || textOf(sent).includes("10-packet mix"))).toBe(false);
      expect(turns()).toEqual([]);
      expect(runs).toHaveLength(0);
    });
  });

  // GFS-COEX-VOICE-PILOT-001. Meta and storage are mocked; this is not handset evidence.
  describe("GFS-COEX-043A voice reminder pilot", () => {
    const recordings = new Map(VOICE_AUDIO.map((audio) => [audio.key, readFileSync(`design/${audio.key.replace(/-[0-9a-f]{12}/, "")}`)]));
    const pilotEnv = (overrides: Record<string, unknown> = {}, audio: (key: string) => Uint8Array | undefined = (key) => recordings.get(key as never)) => {
      const base = lockedEnv({ VOICE_REMINDER_PILOT: "TESTER_ONLY", VOICE_REMINDER_TESTERS: sender, ...overrides }) as unknown as Record<string, unknown>;
      const receipts = base.RECEIPTS as { get: (key: string) => Promise<unknown> };
      return { ...base, RECEIPTS: { ...receipts, get: async (key: string) => { if (!key.startsWith("voice/")) return receipts.get(key); const stored = audio(key); return stored ? { arrayBuffer: async () => new Uint8Array(stored).buffer } : null; } } } as never;
    };
    const kinds = () => sends.slice(1).map((sent) => sent.type === "audio" ? "audio" : (sent.interactive as Sent | undefined)?.type ?? sent.type);
    const reminders = () => sqlite.prepare("SELECT episode,trigger_kind,status,reason FROM voice_reminders ORDER BY rowid").all() as Array<{ episode: number; trigger_kind: string; status: string; reason: string | null }>;
    const journey = () => sqlite.prepare("SELECT stop_reason,review_at,blocked_reason FROM voice_journeys").get() as { stop_reason: string | null; review_at: string | null; blocked_reason: string | null };
    /** Moves every pilot timestamp back, so the next step is past the cooldown or the five-minute wait. */
    const age = (minutes = 2) => {
      const back = (column: string, table: string) => sqlite.prepare(`UPDATE ${table} SET ${column}=strftime('%Y-%m-%dT%H:%M:%fZ',${column},?) WHERE ${column} IS NOT NULL`).run(`-${minutes} minutes`);
      back("started_at", "voice_journeys"); back("claimed_at", "voice_reminders"); back("last_inbound_at", "whatsapp_conversations");
    };
    const welcome = async (env = pilotEnv()) => { await activate("V2"); await inbound("hello", undefined, sender, env); return env; };
    const say = async (text: string | Record<string, unknown>, env: unknown, id?: string) => { age(); await inbound(text, id, sender, env); };
    const timer = async (env: unknown) => {
      const waits: Promise<unknown>[] = [];
      await api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: () => undefined } as never, env as never, { waitUntil: (p: Promise<unknown>) => { waits.push(p); } } as never);
      await Promise.all(waits);
    };

    it("is off by default and for anyone outside the tester list", async () => {
      const off = await welcome(pilotEnv({ VOICE_REMINDER_PILOT: undefined }));
      await say("how", off);
      await inbound("hello", undefined, "923000000071", pilotEnv());
      await inbound("how", undefined, "923000000071", pilotEnv());
      expect(sqlite.prepare("SELECT COUNT(*) AS n FROM voice_journeys").get()).toEqual({ n: 0 });
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(0);
      for (const value of ["PUBLIC", "ON", "TRUE"]) expect(voicePilotAdmits({ VOICE_REMINDER_PILOT: value, VOICE_REMINDER_TESTERS: sender }, sender)).toBe(false);
    });

    it("when public, admits second-number chats only and sends no timed reminder without a start time", async () => {
      const env = { VOICE_REMINDER_PILOT: "true" };
      const db = { prepare: () => ({ bind: (waId: string) => ({ first: async () => waId === "923000000081" ? { channel: "COEX" } : null }) }) } as unknown as D1Database;
      expect(await voiceAdmits(env, db, "923000000081")).toBe(true);
      expect(await voiceAdmits(env, db, "923000000082")).toBe(false);
      expect(await voiceAdmits({}, db, "923000000081")).toBe(false);
      const live = await welcome(pilotEnv({ VOICE_REMINDER_PILOT: "true", VOICE_REMINDER_TESTERS: undefined }));
      await say("how", live);
      // This chat is on the original number, which the public value never admits.
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(0);
      sqlite.prepare("INSERT OR REPLACE INTO conversation_channels(wa_id,channel,updated_at) VALUES(?,'COEX',?)").run(sender, new Date().toISOString());
      sqlite.prepare("INSERT INTO voice_journeys(id,wa_id,started_at) VALUES('public-1',?,?)").run(sender, new Date(Date.now() - 10 * 60_000).toISOString());
      age(10);
      await timer(live);
      expect(reminders()).toEqual([]);
    });

    it("when public, answers a second-number customer through that number's own webhook and number", async () => {
      await activate("V2");
      const COEX = "900000000000002", coexSecret = "synthetic-coex-secret";
      const urls: string[] = [];
      const graph = globalThis.fetch;
      vi.stubGlobal("fetch", vi.fn(async (url: unknown, init: RequestInit) => { urls.push(String(url)); return graph(url as string, init); }));
      const env = { ...(pilotEnv({ VOICE_REMINDER_PILOT: "true", VOICE_REMINDER_TESTERS: undefined, WELCOME_BUTTONS_ENABLED: "TESTER_ONLY" }) as unknown as Record<string, unknown>),
        COEX_PHONE_NUMBER_ID: COEX, COEX_ACCESS_TOKEN: "synthetic-coex-token", COEX_APP_SECRET: coexSecret, COEX_VERIFY_TOKEN: "synthetic-verify",
        COEX_PUBLIC_LEADS: "true", COEX_START_KEYWORDS: "*", NATIVE_FLOW_COEX_ID_BI: "synthetic-flow-coex" };
      const post = async (value: Record<string, unknown>) => {
        const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: COEX }, ...value } }] }] });
        const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(coexSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
        const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        const response = await api.fetch(new Request("https://api.example.test/webhooks/whatsapp-coex", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` }, body: payload }), env as never, { waitUntil: () => undefined, passThroughOnException: () => undefined } as never);
        expect(response.status).toBe(200);
      };
      const write = (text: string, fromAd = false) => post({ messages: [{ from: sender, id: `synthetic-coex-${++sequence}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text }, ...(fromAd ? { referral: { source_type: "ad", source_id: "synthetic-ad", ctwa_clid: "synthetic-click" } } : {}) }] });
      await write("hello", true);
      // Meta confirms the welcome as a free ad-window delivery, as it does in production.
      const at = Math.floor(Date.now() / 1000);
      for (const status of ["sent", "delivered"]) await post({ statuses: [{ id: "synthetic-outbound-1", status, timestamp: String(at), recipient_id: sender, conversation: { id: "synthetic-conversation", origin: { type: "referral_conversion" }, expiration_timestamp: String(at + 72 * 3600) }, pricing: { billable: false, pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" } }] });
      expect(sqlite.prepare("SELECT COUNT(*) AS n FROM voice_journeys").get()).toEqual({ n: 1 });
      age();
      await write("how");
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(1);
      expect(reminders()).toMatchObject([{ episode: 1, status: "SENT" }]);
      expect(urls.filter((url) => url.includes("/messages") || url.includes("/media")).every((url) => url.includes(COEX))).toBe(true);
    });

    it("when public with a start time, sends the timed V01 only to later second-number welcomes and waits longer after an opened form", async () => {
      const live = (from: string) => pilotEnv({ VOICE_REMINDER_PILOT: "true", VOICE_REMINDER_TESTERS: undefined, VOICE_TIMED_REMINDER_FROM: from, WELCOME_BUTTONS_ENABLED: undefined, NATIVE_FLOW_COEX_ID_BI: "synthetic-flow-coex" });
      const env = live(new Date(Date.now() - 20 * 60_000).toISOString());
      const onSecondNumber = async () => {
        sqlite.exec("DELETE FROM voice_reminders; DELETE FROM voice_journeys");
        await startVoiceJourney(db, sender);
        age(10);
      };
      await welcome(env);
      sqlite.prepare("INSERT OR REPLACE INTO conversation_channels(wa_id,channel,updated_at) VALUES(?,'COEX',?)").run(sender, new Date().toISOString());
      // Welcomed before the release: left alone.
      await onSecondNumber();
      await timer(live(new Date(Date.now() - 5 * 60_000).toISOString()));
      await timer(live("not a time"));
      expect(reminders()).toEqual([]);
      // The form was just opened: it may still be being filled in, so nothing is timed yet.
      await onSecondNumber();
      const draft = sqlite.prepare("SELECT token_hash FROM whatsapp_flow_drafts WHERE wa_id=? ORDER BY created_at DESC LIMIT 1").get(sender) as { token_hash: string };
      await recordFlowEvents(db, draft.token_hash, [{ event: "OPENED", screen: "" }]);
      await timer(env);
      expect(reminders()).toEqual([]);
      expect(journey().stop_reason).toBeNull();
      // Nine quiet minutes after the form is still too soon; after ten the same V01 goes once.
      const formAt = (minutes: number) => sqlite.prepare("UPDATE whatsapp_flow_events SET last_at=? WHERE event<>'INVITED'").run(new Date(Date.now() - minutes * 60_000).toISOString());
      await onSecondNumber();
      sqlite.prepare("UPDATE voice_journeys SET started_at=?").run(new Date(Date.now() - 15 * 60_000).toISOString());
      sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(new Date(Date.now() - 15 * 60_000).toISOString(), sender);
      formAt(9);
      await timer(env);
      expect(reminders()).toEqual([]);
      formAt(11);
      await timer(env);
      await timer(env);
      expect(reminders()).toMatchObject([{ episode: 1, trigger_kind: "TIMER", status: "SENT" }]);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(1);
      sends = [];
      sqlite.exec("DELETE FROM whatsapp_flow_events; DELETE FROM outbound_messages");
      await onSecondNumber();
      await timer(env);
      await timer(env);
      expect(reminders()).toMatchObject([{ episode: 1, trigger_kind: "TIMER", status: "SENT" }]);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(1);
    });

    it("leaves the welcome exactly as it was", async () => {
      await activate("V2");
      await inbound("hello", undefined, sender, lockedEnv());
      const before = structuredClone(sends[0]) as { to: string };
      sqlite.exec("DELETE FROM whatsapp_conversations; DELETE FROM outbound_messages");
      sends = [];
      await inbound("hello", undefined, sender, pilotEnv());
      expect(sends).toEqual([before]);
    });

    it("sends V01, V02 and V03 on later messages, then flags staff and stays silent", async () => {
      const env = await welcome();
      for (const text of ["how", "?", "??"]) await say(text, env);
      expect(kinds()).toEqual(["audio", "flow", "button", "audio", "flow", "button", "audio", "flow", "button"]);
      expect((sends[1] as { audio: { voice: boolean } }).audio.voice).toBe(true);
      // The form button opens the language-choosing form in one tap; the how-to buttons follow it.
      const form = sends[2]!.interactive as unknown as { action: { parameters: { flow_cta: string; flow_id: string } } };
      expect([form.action.parameters.flow_cta, form.action.parameters.flow_id]).toEqual(["Order Now|آرڈر کریں", "synthetic-flow-both"]);
      expect(form.action.parameters.flow_cta.length).toBeLessThanOrEqual(20);
      const control = sends[3]!.interactive as Sent;
      expect(control.action.buttons!.map((button) => button.reply.title)).toEqual(["آرڈر کیسے کریں؟", "How to Order?"]);
      for (const button of control.action.buttons!) expect(button.reply.title.length).toBeLessThanOrEqual(20);
      expect(reminders().map((row) => [row.episode, row.status])).toEqual([[1, "SENT"], [2, "SENT"], [3, "SENT"]]);
      expect(journey().review_at).not.toBeNull();
      const count = sends.length;
      await say("still stuck", env);
      await say("START", env);
      await say("again", env);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(3);
      expect(sends.length).toBe(count + 1); // START still sends the welcome
      expect(sqlite.prepare("SELECT COUNT(*) AS n FROM voice_journeys").get()).toEqual({ n: 1 });
      expect(sqlite.prepare("SELECT COUNT(*) AS n FROM whatsapp_lead_accounting WHERE reason_code='VOICE_STAFF_REVIEW'").get()).toEqual({ n: 2 });
    });

    it("answers a voice note with the recorded reminder", async () => {
      const env = await welcome();
      age();
      await callback([{ from: sender, id: "synthetic-voice-note", timestamp: String(Math.floor(Date.now() / 1000)), type: "audio", audio: { id: "synthetic-media" } }], [], env);
      expect(kinds()).toEqual(["audio", "flow", "button"]);
    });

    it("claims once for a repeated webhook, concurrent messages and a burst", async () => {
      const env = await welcome();
      await inbound("how", undefined, sender, env); // inside the cooldown
      expect(kinds()).toEqual([]);
      age();
      await Promise.all([inbound("one", "synthetic-same", sender, env), inbound("one", "synthetic-same", sender, env), inbound("two", "synthetic-other", sender, env)]);
      expect(reminders()).toHaveLength(1);
      await inbound("one", "synthetic-same", sender, env);
      await say("one", env, "synthetic-same");
      expect(reminders()).toHaveLength(1);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(1);
    });

    it("opens the existing order form for a clear request and stops reminding", async () => {
      const env = await welcome();
      await say("Order Now", env);
      expect(kinds()).toEqual(["flow"]);
      expect(journey().stop_reason).toBe("ORDER_BUTTON_TAPPED");
      await say("how", env);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(0);
    });

    it("answers both how-to buttons with the guide video and that language's form, without ending the journey", async () => {
      const env = await welcome();
      await say("how", env);
      for (const [id, text, flowId] of [["VOICE_HOWTO_UR", "ویڈیو دیکھیں", "synthetic-flow-ur"], ["VOICE_HOWTO_EN", "Watch the video, then", "synthetic-flow-en"]] as const) {
        await say(tap(id), env);
        const last = sends.at(-1)!.interactive as { header?: { type: string }; body: { text: string }; action: { parameters: { flow_id: string } } };
        expect(last.header?.type).toBe("video");
        expect(visibleWhatsAppText(last.body.text)).toContain(text);
        expect(last.action.parameters.flow_id).toBe(flowId);
      }
      expect(journey().stop_reason).toBeNull();
    });

    it("still answers a later message after an opened form", async () => {
      const env = await welcome();
      await say("how", env);
      const draft = sqlite.prepare("SELECT token_hash FROM whatsapp_flow_drafts ORDER BY rowid DESC LIMIT 1").get() as { token_hash: string };
      await recordFlowEvents(db, draft.token_hash, [{ event: "OPENED", screen: "" }]);
      age(6);
      await timer(env);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(1);
      await say("still", env);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(2);
      expect(journey().stop_reason).toBeNull();
    });

    for (const [name, reason, apply] of [
      ["staff replied", "STAFF_TAKEOVER", () => sqlite.prepare("INSERT INTO coex_conversation_control(wa_id,state,version,human_until,last_echo_at,updated_at) VALUES(?1,'BOT_RESUMED',1,NULL,?2,?2)").run(sender, new Date().toISOString())],
      ["the customer opted out", "OPTED_OUT", () => sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('synthetic-optout','AD_MEASUREMENT_OPTED_OUT','CUSTOMER','AD_MEASUREMENT_OPT_OUT',?,'x','{}',?)").run(sender, new Date().toISOString())],
      ["a typed step was entered", "ORDER_STEP_ENTERED", () => sqlite.prepare("UPDATE whatsapp_conversations SET state='PROVINCE' WHERE wa_id=?").run(sender)]
    ] as const) {
      it(`sends nothing once ${name}`, async () => {
        const env = await welcome();
        apply();
        age(6);
        await timer(env);
        await say("how", env);
        expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(0);
        expect(reminders()).toEqual([]);
      });
    }

    it("times V01 from the free monthly messages outside an ad window, keeping the reserve", async () => {
      for (const [used, expected] of [[600, []], [100, ["audio", "flow", "button"]]] as const) {
        sqlite.exec("DELETE FROM voice_reminders; DELETE FROM voice_journeys; DELETE FROM whatsapp_conversations; DELETE FROM outbound_messages; DELETE FROM free_service_reservations");
        injectSyntheticFreeEvidence = true;
        sends = [];
        const env = allowance(used);
        await welcome(env);
        dropAdWindow();
        age(6);
        await timer(env);
        expect(kinds()).toEqual(expected);
      }
    });

    it("sends the whole reminder even if the customer writes while it is going out", async () => {
      const env = await welcome();
      const graph = globalThis.fetch;
      vi.stubGlobal("fetch", vi.fn(async (url: unknown, init: RequestInit) => {
        if (init.body instanceof FormData) sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_message_id='synthetic-newer' WHERE wa_id=?").run(sender);
        return graph(url as string, init);
      }));
      await say("how", env);
      expect(kinds()).toEqual(["audio", "flow", "button"]);
    });

    it("stops after an order is completed", async () => {
      const env = await welcome();
      await walk(await openFlow("en"), { payment: "COD" });
      const before = sends.length;
      await timer(env);
      expect(sends.slice(before).filter((sent) => sent.type === "audio")).toHaveLength(0);
      expect(reminders()).toEqual([]);
    });

    it("sends the timed V01 once after five quiet minutes and never an automatic second", async () => {
      const env = await welcome();
      age(4);
      await timer(env);
      expect(kinds()).toEqual([]);
      age(2);
      await timer(env);
      await timer(env);
      expect(kinds()).toEqual(["audio", "flow", "button"]);
      age(60);
      await timer(env);
      expect(reminders()).toMatchObject([{ episode: 1, trigger_kind: "TIMER", status: "SENT" }]);
    });

    it("sends nothing for an old welcome, a long outage or without a free ad window", async () => {
      const off = await welcome(pilotEnv({ VOICE_REMINDER_PILOT: undefined }));
      age(10);
      await timer(pilotEnv()); // welcomed before the pilot: no journey
      expect(kinds()).toEqual([]);
      void off;
      await startVoiceJourney(db, sender);
      age(45);
      await timer(pilotEnv()); // silence older than thirty minutes
      expect(kinds()).toEqual([]);
      sqlite.exec("DELETE FROM voice_journeys");
      await startVoiceJourney(db, sender);
      age(10);
      injectSyntheticFreeEvidence = false;
      sqlite.exec("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.freeMessagingEvidence')");
      await timer(pilotEnv());
      expect(kinds()).toEqual([]);
      expect(journey().blocked_reason).toBe("TIMED_REMINDER_NEEDS_FREE_AD_WINDOW");
    });

    it("never resends a claim left open by a restart", async () => {
      const env = await welcome();
      sqlite.prepare("INSERT INTO voice_reminders(journey_id,episode,trigger_kind,status,claimed_at,updated_at) SELECT id,1,'TIMER','CLAIMED',?1,?1 FROM voice_journeys").run(new Date(Date.now() - 10 * 60_000).toISOString());
      age(6);
      await timer(env);
      expect(kinds()).toEqual([]);
      expect(reminders()).toMatchObject([{ status: "UNKNOWN", reason: "INTERRUPTED_NOT_RESENT" }]);
    });

    it("still sends the buttons when the recording is missing, altered or refused", async () => {
      await welcome();
      await say("how", pilotEnv({}, () => undefined));
      await say("how", pilotEnv({}, () => new Uint8Array([1, 2, 3])));
      const graph = globalThis.fetch;
      vi.stubGlobal("fetch", vi.fn(async (url: unknown, init: RequestInit) => init.body instanceof FormData ? new Response("{}", { status: 400 }) : graph(url as string, init)));
      await say("how", pilotEnv());
      expect(kinds()).toEqual(["flow", "button", "flow", "button", "flow", "button"]);
      expect(reminders().map((row) => [row.status, row.reason])).toEqual([["CONTROL_ONLY", "AUDIO_UNAVAILABLE"], ["CONTROL_ONLY", "AUDIO_UNAVAILABLE"], ["CONTROL_ONLY", "AUDIO_NOT_SENT"]]);
    });

    it("records a partial send when only the recording goes out, without resending it", async () => {
      const env = await welcome();
      const graph = globalThis.fetch;
      vi.stubGlobal("fetch", vi.fn(async (url: unknown, init: RequestInit) => !(init.body instanceof FormData) && String(init.body).includes('"type":"button"') ? new Response("{}", { status: 400 }) : graph(url as string, init)));
      await say("how", env, "synthetic-partial");
      await say("how", env, "synthetic-partial");
      expect(kinds()).toEqual(["audio", "flow"]);
      expect(reminders()).toMatchObject([{ status: "PARTIAL", reason: "HOWTO_NOT_SENT" }]);
    });

    const allowance = (used: number) => {
      const env = pilotEnv({ WHATSAPP_FREE_SERVICE_ENABLED: "true", WHATSAPP_FREE_SERVICE_PUBLIC: "true", WHATSAPP_FREE_SERVICE_MONTHLY_CAP: "900" });
      const now = new Date();
      sqlite.prepare("INSERT OR REPLACE INTO configuration(key,value,environment,updated_at) VALUES('whatsapp.free_service.PRIMARY',?,'production',?)").run(JSON.stringify({ observedAt: now.toISOString(), month: now.toISOString().slice(0, 7), freeVolume: used, regularVolume: 0, cost: 0 }), now.toISOString());
      return env;
    };
    const dropAdWindow = () => { injectSyntheticFreeEvidence = false; sqlite.exec("UPDATE whatsapp_conversations SET state_data=json_remove(state_data,'$.freeMessagingEvidence')"); };

    it("sends only the order form button when fewer than three free messages are left", async () => {
      await welcome();
      dropAdWindow();
      await say("how", allowance(898));
      expect(kinds()).toEqual(["flow"]);
      expect(reminders()).toMatchObject([{ status: "CONTROL_ONLY", reason: "ONE_FREE_SEND" }]);
    });

    it("keeps the reserve for order messages: a typed message past it gets the order button alone", async () => {
      await welcome();
      dropAdWindow();
      await say("how", allowance(600));
      expect(kinds()).toEqual(["flow"]);
      expect(reminders()).toMatchObject([{ status: "CONTROL_ONLY", reason: "ONE_FREE_SEND" }]);
    });

    it("sends the whole reminder from the allowance while the reserve stays unused", async () => {
      await welcome();
      dropAdWindow();
      await say("how", allowance(100));
      expect(kinds()).toEqual(["audio", "flow", "button"]);
    });

    it("stops and records the reason when no free message is left", async () => {
      await welcome();
      dropAdWindow();
      await say("how", allowance(900));
      expect(kinds()).toEqual([]);
      expect(reminders()).toMatchObject([{ status: "BLOCKED" }]);
      expect(journey()).toMatchObject({ stop_reason: "NO_FREE_SEND", blocked_reason: expect.stringContaining("FREE_MESSAGE_BLOCKED:") });
      expect(Number(sqlite.prepare("SELECT COUNT(*) AS n FROM messaging_blocks").get()!.n)).toBeGreaterThan(0);
    });

    it("shows reminders, delivery, progress, review and assisted orders in Admin", async () => {
      const env = await welcome();
      for (const text of ["how", "?", "??"]) await say(text, env);
      await say("still stuck", env);
      let view = await messagingView(db);
      expect(view.voice).toMatchObject({ reminded: 1, byEpisode: [1, 1, 1], assisted: 0, rows: [{ reminders: 3, review: true, progress: "No progress yet" }] });
      expect(view.waiting).toMatchObject([{ kind: "STAFF REVIEW" }]);
      await walk(await openFlow("en"), { payment: "COD" });
      view = await messagingView(db);
      expect(view.voice).toMatchObject({ assisted: 1, confirmed: 1, rows: [{ review: false }] });
      const html = messagingPageHtml(view, "synthetic");
      expect(html).toContain("Voice reminders (pilot");
      expect(html).toContain("3 of 3");
    });

    it("rolls back by the switch alone", async () => {
      await welcome();
      const off = pilotEnv({ VOICE_REMINDER_PILOT: undefined });
      await say("how", off);
      age(10);
      await timer(off);
      expect(sends.filter((sent) => sent.type === "audio")).toHaveLength(0);
    });
  });

  describe("GFS-SMART-REMINDER-001", () => {
    const customer = "923000000061";
    const reminderEnv = (overrides: Record<string, unknown> = {}) => ({ ...(flowEnv() as Record<string, unknown>), NATIVE_FLOW_ID_BI: "synthetic-flow-both", NATIVE_FLOW_COEX_ID_BI: "synthetic-flow-coex", ...overrides }) as never;
    const onCoex = (waId: string) => sqlite.prepare("INSERT OR REPLACE INTO conversation_channels(wa_id,channel,updated_at) VALUES(?,'COEX',?)").run(waId, new Date().toISOString());
    const turn = (mode: string, extra: Record<string, unknown> = {}) => sqlite.prepare("INSERT OR REPLACE INTO configuration(key,value,environment,is_secret,updated_at) VALUES('reminder.smart',?,'TEST',0,'2026-12-30')")
      .run(JSON.stringify({ mode, experiment: "SR-TEST", from: new Date(Date.now() - 20 * 3_600_000).toISOString(), until: new Date(Date.now() + 3 * 86_400_000).toISOString(), ...extra }));
    const age = (waId: string, minutes: number) => {
      const stamp = new Date(Date.now() - minutes * 60_000).toISOString();
      sqlite.prepare("UPDATE whatsapp_flow_drafts SET created_at=?,updated_at=CASE WHEN updated_at>created_at THEN ? ELSE ? END WHERE wa_id=?").run(new Date(Date.now() - (minutes + 1) * 60_000).toISOString(), stamp, new Date(Date.now() - (minutes + 1) * 60_000).toISOString(), waId);
      sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(stamp, waId);
      sqlite.prepare("UPDATE whatsapp_flow_events SET first_at=?,last_at=? WHERE token_hash IN (SELECT token_hash FROM whatsapp_flow_drafts WHERE wa_id=?)").run(stamp, stamp, waId);
      sqlite.prepare("UPDATE orders SET created_at=? WHERE id IN (SELECT order_id FROM whatsapp_flow_drafts WHERE wa_id=?)").run(stamp, waId);
    };
    const tick = (env: never = reminderEnv()) => api.scheduled({ scheduledTime: Date.now(), cron: "* * * * *", noRetry: vi.fn() } as unknown as ScheduledController, env);
    type Sent = { to: string; type: string; interactive?: { type: string; header?: unknown; body: { text: string }; action: { parameters: { flow_id: string; flow_cta: string; flow_token: string } } }; text?: { body: string } };
    const reminders = () => (sends as unknown as Sent[]).filter((sent) => /Start your home garden|complete your seed order|awaiting payment/.test(JSON.stringify(sent)));
    const rows = () => sqlite.prepare("SELECT segment,arm,status FROM smart_reminders ORDER BY created_at,segment").all().map((row) => ({ ...row }));
    const invite = async (waId = customer) => { onCoex(waId); await inbound("START", undefined, waId, reminderEnv()); };
    beforeEach(async () => { await activate("V2"); });

    it("keeps the owner's wording and buttons", () => {
      expect(visibleWhatsAppText(smartReminderContent("NOT_STARTED").body)).toBe("🌱 اپنے گھر کو سرسبز اور خوبصورت بنائیں!\nاپنے پسندیدہ بیج منتخب کرنے کے لیے نیچے بٹن دبائیں۔\n\nStart your home garden today. Select your seeds below.");
      expect(visibleWhatsAppText(smartReminderContent("INCOMPLETE").body)).toBe("کیا آپ اپنا آرڈر مکمل کرنا چاہیں گے؟\nWould you like to complete your seed order?");
      expect(visibleWhatsAppText(smartReminderContent("ADVANCE_PENDING").body)).toBe("آپ کے آرڈر کی ادائیگی ابھی باقی ہے۔ اگر ادائیگی کر چکے ہیں تو رسید ارسال کریں۔\nYour order is awaiting payment. If already paid, please share your receipt.");
      expect(smartReminderContent("NOT_STARTED").cta).toBe("Order Now | آرڈر کریں");
      expect(smartReminderContent("INCOMPLETE").cta).toBe("Complete Order|آرڈر مکمل کریں");
      expect(smartReminderContent("ADVANCE_PENDING").cta).toBeUndefined();
      for (const segment of ["NOT_STARTED", "INCOMPLETE"] as const) expect(smartReminderContent(segment).cta!.length).toBeLessThanOrEqual(30);
    });

    it("is off without a valid switch or outside the experiment dates", async () => {
      expect(await smartReminderSwitch(db, new Date())).toBeUndefined();
      turn("OFF");
      expect(await smartReminderSwitch(db, new Date())).toBeUndefined();
      turn("ON", { until: new Date(Date.now() - 1000).toISOString() });
      expect(await smartReminderSwitch(db, new Date())).toBeUndefined();
      turn("ON", { from: "not-a-date" });
      expect(await smartReminderSwitch(db, new Date())).toBeUndefined();
      turn("ON");
      expect((await smartReminderSwitch(db, new Date()))?.mode).toBe("ON");
      await invite();
      age(customer, 31);
      turn("OFF");
      await tick();
      expect(reminders()).toHaveLength(0);
      expect(rows()).toEqual([]);
    });

    it("reminds a tester who has not started, once, after 30 minutes, with the order button", async () => {
      turn("TESTER");
      await invite(sender);
      age(sender, 29);
      await tick();
      expect(reminders()).toHaveLength(0);
      age(sender, 31);
      await tick();
      await tick();
      expect(reminders()).toHaveLength(1);
      expect(reminders()[0]!.interactive!.action.parameters).toMatchObject({ flow_id: "synthetic-flow-coex", flow_cta: "Order Now | آرڈر کریں" });
      expect(rows()).toEqual([{ segment: "NOT_STARTED", arm: "TESTER", status: "SENT" }]);
      // The reminder's own button opens a working form.
      const token = reminders()[0]!.interactive!.action.parameters.flow_token;
      expect((await flowCall({ action: "INIT", flow_token: token }, { runtime: reminderEnv() })).screen).toBe("LANGUAGE");
    });

    it("tells a customer who stopped inside the form to complete the order", async () => {
      turn("TESTER");
      await invite(sender);
      const token = (sends.at(-1) as unknown as Sent).interactive!.action.parameters.flow_token;
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect((await flowCall({ action: "data_exchange", screen: "LANGUAGE", data: { language: "en" }, flow_token: token }, { runtime: reminderEnv() })).screen).toBe("OFFER");
      age(sender, 31);
      await tick();
      expect(reminders()).toHaveLength(1);
      expect(visibleWhatsAppText(reminders()[0]!.interactive!.body.text)).toContain("Would you like to complete your seed order?");
      expect(reminders()[0]!.interactive!.action.parameters.flow_cta).toBe("Complete Order|آرڈر مکمل کریں");
      expect(rows()).toEqual([{ segment: "INCOMPLETE", arm: "TESTER", status: "SENT" }]);
    });

    it("counts opening the form as started, even with nothing saved", async () => {
      turn("TESTER");
      await invite(sender);
      const token = (sends.at(-1) as unknown as Sent).interactive!.action.parameters.flow_token;
      await flowCall({ action: "INIT", flow_token: token }, { runtime: reminderEnv() });
      age(sender, 31);
      await tick();
      expect(rows()).toEqual([{ segment: "INCOMPLETE", arm: "TESTER", status: "SENT" }]);
    });

    for (const payment of ["ADVANCE", "COD"] as const) {
      it(payment === "ADVANCE" ? "reminds about a pending advance payment only after two hours" : "never reminds a confirmed Cash on Delivery order", async () => {
        turn("TESTER");
        const token = await openFlow("en", sender);
        onCoex(sender);
        await walk(token, { payment });
        expect(orderCount()).toBe(1);
        age(sender, 119);
        await tick();
        expect(reminders()).toHaveLength(0);
        age(sender, 121);
        await tick();
        await tick();
        expect(reminders()).toHaveLength(payment === "ADVANCE" ? 1 : 0);
        if (payment === "ADVANCE") {
          expect(reminders()[0]!.type).toBe("text");
          expect(rows()).toEqual([{ segment: "ADVANCE_PENDING", arm: "TESTER", status: "SENT" }]);
          expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toMatchObject({ state: "PAYMENT_PENDING", payment_status: "PENDING" });
        }
      });
    }

    for (const [name, change] of [
      ["a paid order", "UPDATE orders SET state='PAID',payment_status='PAID'"],
      ["a cancelled order", "UPDATE orders SET state='CANCELLED',payment_status='CANCELLED',cancelled_at='2026-12-30'"],
      ["a payment under review", "UPDATE payments SET review_state='REVIEW'"]
    ] as const) {
      it("never reminds " + name, async () => {
        turn("TESTER");
        const token = await openFlow("en", sender);
        onCoex(sender);
        await walk(token, { payment: "ADVANCE" });
        sqlite.exec(change);
        age(sender, 121);
        await tick();
        expect(reminders()).toHaveLength(0);
        expect(rows()).toEqual([]);
      });
    }

    it("sends nothing to a direct customer, an unproven or billable window, a closed window, STOP, or a staff-handled chat", async () => {
      turn("ON");
      const state = (waId: string, sql: string) => sqlite.prepare("UPDATE whatsapp_conversations SET state_data=" + sql + " WHERE wa_id=?").run(waId);
      for (const waId of ["923000000071", "923000000072", "923000000073", "923000000074", "923000000075"]) { await invite(waId); age(waId, 31); }
      injectSyntheticFreeEvidence = false;
      state("923000000071", "json_remove(state_data,'$.freeMessagingEvidence')");
      state("923000000072", "json_set(state_data,'$.freeMessagingEvidence.pricing.billable',json('true'))");
      sqlite.prepare("UPDATE whatsapp_conversations SET last_inbound_at=? WHERE wa_id=?").run(new Date(Date.now() - 25 * 3_600_000).toISOString(), "923000000073");
      await inbound("STOP", undefined, "923000000074", reminderEnv());
      age("923000000074", 31);
      sqlite.prepare("INSERT INTO coex_conversation_control(wa_id,state,version,human_until,last_echo_id,last_echo_at,resumed_at,updated_at) VALUES(?,'BOT_ACTIVE',1,NULL,'synthetic-echo',?,NULL,?)").run("923000000075", new Date().toISOString(), new Date().toISOString());
      await tick();
      expect(reminders()).toHaveLength(0);
      expect(rows()).toEqual([]);
    });

    it("splits eligible customers into one reminder or none, records both, and never doubles", async () => {
      turn("ON");
      const people = ["923000000081", "923000000082", "923000000083", "923000000084"];
      for (const waId of people) { await invite(waId); age(waId, 31); }
      const sent: string[] = [];
      let draw = 0;
      const ports = { tester: sender, eligible: async () => true, remind: () => ++draw % 2 === 1, send: async ({ waId }: { waId: string }) => { sent.push(waId); return { sent: true }; } };
      // Two runs at the same moment, as two scheduler invocations would.
      await Promise.all([runSmartReminders(db, ports, new Date()), runSmartReminders(db, ports, new Date())]);
      await runSmartReminders(db, ports, new Date());
      expect(rows()).toHaveLength(4);
      const held = rows().filter((row) => row.arm === "HOLDOUT"), reminded = rows().filter((row) => row.arm === "REMIND");
      expect(held.every((row) => row.status === "HOLDOUT")).toBe(true);
      expect(reminded.every((row) => row.status === "SENT")).toBe(true);
      expect(sent).toHaveLength(reminded.length);
      expect(new Set(sent).size).toBe(sent.length);
      expect(reminded.length).toBeGreaterThan(0);
      expect(held.length).toBeGreaterThan(0);
      // Later activity by the same customer never earns a second one.
      for (const waId of people) { await invite(waId); age(waId, 31); }
      await runSmartReminders(db, ports, new Date());
      expect(rows()).toHaveLength(4);
    });

    it("never retries a send that failed or was not accepted", async () => {
      turn("ON");
      await invite();
      age(customer, 31);
      let attempts = 0;
      const ports = { eligible: async () => true, remind: () => true, send: async () => { attempts += 1; throw new Error("SYNTHETIC_UNKNOWN_ACCEPTANCE"); } };
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await runSmartReminders(db, ports, new Date());
      await runSmartReminders(db, ports, new Date());
      expect(attempts).toBe(1);
      expect(rows()).toEqual([{ segment: "NOT_STARTED", arm: "REMIND", status: "NOT_SENT" }]);
      log.mockRestore();
    });
  });

  describe("GFS-LEAD-FUNNEL-001", () => {
    const customer = "923000000091";
    const coexEnv = (overrides: Record<string, unknown> = {}) => ({ ...(flowEnv() as Record<string, unknown>), NATIVE_FLOW_ID_BI: "synthetic-flow-both", NATIVE_FLOW_COEX_ID_BI: "synthetic-flow-coex", COD_TESTER_WA_ID: sender, ...overrides }) as never;
    const onCoex = (waId: string) => sqlite.prepare("INSERT OR REPLACE INTO conversation_channels(wa_id,channel,updated_at) VALUES(?,'COEX',?)").run(waId, new Date().toISOString());
    const token = () => (sends.at(-1) as unknown as { interactive: { action: { parameters: { flow_token: string } } } }).interactive.action.parameters.flow_token;
    const invite = async (waId = customer, runtime = coexEnv()) => { onCoex(waId); await inbound("START", undefined, waId, runtime); return token(); };
    const events = () => sqlite.prepare("SELECT event,screen,hits,source,test FROM whatsapp_flow_events ORDER BY first_at,rowid").all().map((row) => ({ ...row }));
    const analytics = () => readLeadAnalytics(db, { days: 1 });
    const call = (flowToken: string, screen: string, data: Record<string, unknown>, runtime = coexEnv()) => flowCall({ action: "data_exchange", screen, data, flow_token: flowToken }, { runtime });
    beforeEach(async () => { await activate("V2"); });

    it("records the invitation, the opening, each screen and the order, with no customer details", async () => {
      const flowToken = await invite();
      expect((await analytics()).funnel.map((item) => item.leads)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      await flowCall({ action: "INIT", flow_token: flowToken }, { runtime: coexEnv() });
      await call(flowToken, "LANGUAGE", { language: "en" });
      await call(flowToken, "OFFER", { offer: "MIXED10" });
      let result = await analytics();
      expect(result).toMatchObject({ leads: 1, sessions: 1, opened: 1, completed: 0 });
      expect(result.abandonment.find((item) => item.screen === "Fertilizer screen")?.leads).toBe(1);
      await call(flowToken, "FERTILIZER", { fertilizer: "yes" });
      await call(flowToken, "PROVINCE", { province: "Synthetic Province" });
      await call(flowToken, "DETAILS", details);
      await call(flowToken, "PAYMENT", { payment: "COD" });
      await call(flowToken, "SUMMARY", {});
      expect(orderCount()).toBe(1);
      result = await analytics();
      expect(result).toMatchObject({ leads: 1, completed: 1, cod: 1, advance: 0, paid: 0 });
      expect(result.funnel.map((item) => item.leads)).toEqual(Array(10).fill(1));
      expect(result.latency.count).toBe(1);
      expect(result.recent[0]).toMatchObject({ source: "DIRECT", payment: "COD", orderState: "COD_PENDING", stage: 9 });
      const stored = JSON.stringify([sqlite.prepare("SELECT * FROM whatsapp_flow_events").all(), result]);
      for (const secretValue of [customer, "03001234567", "Synthetic Street", "Synthetic Customer", flowToken]) expect(stored).not.toContain(secretValue);
    });

    it("counts a repeated request once, and records refusals and device errors by screen", async () => {
      const flowToken = await invite();
      await flowCall({ action: "INIT", flow_token: flowToken }, { runtime: coexEnv() });
      await flowCall({ action: "INIT", flow_token: flowToken }, { runtime: coexEnv() });
      await call(flowToken, "LANGUAGE", { language: "en" });
      await call(flowToken, "OFFER", { offer: "NOT_AN_OFFER" });
      await flowCall({ action: "data_exchange", screen: "DETAILS", data: { error: "invalid-screen-transition", error_message: "text that is never stored" }, flow_token: flowToken }, { runtime: coexEnv() });
      expect(events().filter((row) => row.event === "OPENED")).toEqual([{ event: "OPENED", screen: "", hits: 2, source: null, test: 0 }]);
      const result = await analytics();
      expect(result.errors.map((item) => item.code).sort()).toEqual(["DETAILS:DEVICE_INVALID-SCREEN-TRANSITION", "OFFER:REFUSED"]);
      expect(result).toMatchObject({ leads: 1, sessions: 1, opened: 1 });
      expect(JSON.stringify(sqlite.prepare("SELECT * FROM whatsapp_flow_events").all())).not.toContain("never stored");
    });

    it("never treats a missing receipt as unread, and an opened form proves delivery", async () => {
      const flowToken = await invite();
      expect(await analytics()).toMatchObject({ leads: 1, delivered: 0, readReceipts: 0, failed: 0 });
      await flowCall({ action: "INIT", flow_token: flowToken }, { runtime: coexEnv() });
      expect(await analytics()).toMatchObject({ delivered: 1, readReceipts: 0 });
      sqlite.exec("UPDATE outbound_messages SET status='READ'");
      expect(await analytics()).toMatchObject({ delivered: 1, readReceipts: 1 });
    });

    it("leaves the tester and test orders out of the business figures, and marks ad leads", async () => {
      await invite(sender);
      expect(await analytics()).toMatchObject({ leads: 0, sessions: 0 });
      const flowToken = await invite("923000000092");
      await flowCall({ action: "INIT", flow_token: flowToken }, { runtime: coexEnv() });
      for (const [screen, data] of [["LANGUAGE", { language: "en" }], ["OFFER", { offer: "VEG5" }], ["FERTILIZER", { fertilizer: "no" }], ["PROVINCE", { province: "Synthetic Province" }], ["DETAILS", details], ["PAYMENT", { payment: "COD" }], ["SUMMARY", {}]] as const) await call(flowToken, screen, data);
      expect(await analytics()).toMatchObject({ leads: 1, completed: 1 });
      sqlite.exec("UPDATE whatsapp_flow_events SET source='AD' WHERE event='INVITED'");
      expect(await analytics()).toMatchObject({ adLeads: 1, adOrders: 1 });
      expect((await readLeadAnalytics(db, { days: 1, spendPkr: 900 })).costPerAdOrderPkr).toBe(900);
      // A proven test order cannot be released again, so it is checked last.
      sqlite.exec("UPDATE orders SET test_order=1,financial_fulfillment_hold=1,financial_fulfillment_hold_reason='RECIPIENT_SCOPED_TEST_ORDER'");
      expect(await analytics()).toMatchObject({ leads: 0, sessions: 0, completed: 0 });
    });

    it("keeps the form working when the tracking table cannot be written", async () => {
      sqlite.exec("DROP TABLE whatsapp_flow_events");
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const flowToken = await invite();
      expect((await flowCall({ action: "INIT", flow_token: flowToken }, { runtime: coexEnv() })).screen).toBe("LANGUAGE");
      expect((await call(flowToken, "LANGUAGE", { language: "ur" })).screen).toBe("OFFER");
      expect(log).toHaveBeenCalledWith("FLOW_EVENT_WRITE_FAILED");
      log.mockRestore();
    });

    it("gives a customer of the old 10% chat experiment the order form, and leaves the original number as it was", async () => {
      const cohort = coexEnv({ FLOW_V2: "100" });
      await invite(customer, cohort);
      expect((sends.at(-1)?.interactive as { type: string }).type).toBe("flow");
      // A chat already marked by the experiment also gets the form on its next message.
      sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(json_remove(state_data,'$.flowInvitedAt'),'$.flowV2',json('true')) WHERE wa_id=?").run(customer);
      await inbound("salam", undefined, customer, cohort);
      expect((sends.at(-1)?.interactive as { type: string }).type).toBe("flow");
      // No bilingual form is configured for the original number here: the experiment's buttons stay.
      await inbound("START", undefined, "923000000093", coexEnv({ FLOW_V2: "100", NATIVE_FLOW_ID_BI: "" }));
      expect(buttons()).toContain("CONTINUE_ORDER");
    });

    it("shows the figures in Admin, and an error rather than zeros when they cannot be read", async () => {
      const flowToken = await invite();
      await flowCall({ action: "INIT", flow_token: flowToken }, { runtime: coexEnv() });
      const adminEnv = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
      const get = (runtime: never, identity = "admin@example.test") => admin.fetch(new Request("https://admin.example.test/lead-analytics?days=7&spend=500", { headers: { "cf-access-authenticated-user-email": identity } }), runtime);
      expect((await get(adminEnv, "someone@example.test")).status).toBe(403);
      const response = await get(adminEnv);
      expect(response.status).toBe(200);
      const page = await response.text();
      for (const text of ["Lead Analytics", "Funnel", "Where leads stopped", "Language screen", "Reminder experiment", "Last 7 days"]) expect(page).toContain(text);
      expect(page).not.toContain(customer);
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      sqlite.exec("DROP TABLE whatsapp_flow_events");
      const failed = await get(adminEnv);
      expect(failed.status).toBe(503);
      expect(await failed.text()).toContain("LEAD_ANALYTICS_UNAVAILABLE");
      log.mockRestore();
    });
  });

});
