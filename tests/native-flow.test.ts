import { openedByAd, welcomeArt } from "../apps/api/src/native-flow";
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
  expect(JSON.stringify(provinces.data)).toContain("03124093162");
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
      // Repeated and unclear messages add nothing; START sends the invitation again.
      await inbound("hello", undefined, sender, env);
      await inbound("??", undefined, sender, env);
      expect(sends.length).toBe(before + 1);
      // Five-minute boundary: still quiet just inside it, invited again just after it.
      const invitedAgo = (ms: number) => sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.flowInvitedAt',?) WHERE wa_id=?").run(new Date(Date.now() - ms).toISOString(), sender);
      invitedAgo(5 * 60_000 - 5_000);
      await inbound("hello", undefined, sender, env);
      expect(sends.length).toBe(before + 1);
      invitedAgo(5 * 60_000 + 1_000);
      await inbound("hello", undefined, sender, env);
      expect(sends.length).toBe(before + 2);
      await inbound("START", undefined, sender, env);
      expect(sends.length).toBe(before + 3);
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
      expect(result.screen).toBe("RESULT");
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
      expect((await walk(token, { payment: "ADVANCE" })).screen).toBe("RESULT");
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
      expect(result.screen).toBe("RESULT");
      // 250 mixed packs + 350 fertilizer + 125 synthetic delivery + 100 COD fee.
      expect(sqlite.prepare("SELECT o.state,o.total_payable,d.cod_fee_pkr,d.quoted_total_pkr FROM orders o JOIN cod_order_details d ON d.order_id=o.id").get()).toEqual({ state: "COD_PENDING", total_payable: 725, cod_fee_pkr: 100, quoted_total_pkr: 825 });
      expect(conversation()?.state).toBe("COD_PENDING");
      expect(textSends().at(-1)).toContain("825");
      expect(textSends().join()).not.toContain("NON-PAYABLE");
      const sentBefore = sends.length;
      expect((await flowCall({ action: "data_exchange", screen: "SUMMARY", data: {}, flow_token: token })).screen).toBe("RESULT");
      await inbound({ type: "nfm_reply", nfm_reply: { name: "flow", body: "Sent", response_json: JSON.stringify({ order_number: result.data.order_number, flow_token: token }) } }, undefined, sender, flowEnv());
      expect(orderCount()).toBe(1);
      expect(sends.length).toBe(sentBefore);
    });

    it("sends the account details and QR after an advance order, without marking it paid (" + locale + ")", async () => {
      await activate("V2");
      const result = await walk(await openFlow(locale), { payment: "ADVANCE" });
      expect(result.screen).toBe("RESULT");
      expect(sqlite.prepare("SELECT o.state,o.payment_status,p.method,p.review_state,p.expected_amount,p.approved_amount FROM orders o JOIN payments p ON p.order_id=o.id").get()).toEqual({ state: "PAYMENT_PENDING", payment_status: "PENDING", method: "JAZZCASH", review_state: "PENDING", expected_amount: 725, approved_amount: null });
      expect(textSends().join()).toContain("TEST-ONLY-JAZZCASH");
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

  it("finishes an interrupted follow-up when the customer writes again", async () => {
    await activate("V2");
    const token = await openFlow("en");
    await walk(token, { payment: "COD", confirm: false });
    failNextSend = true;
    expect((await flowCall({ action: "data_exchange", screen: "SUMMARY", data: {}, flow_token: token })).screen).toBe("RESULT");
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
});
