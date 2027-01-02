import { registerCodSyncRoute } from "./cod-sync";
import { formatPkr } from "../../../packages/core/src/currency";
import { recordDailyPhoneQuality, recordPricingSnapshot, runReplyWatchdog, runStalledReplyWatch } from "../../../packages/core/src/reply-watchdog";
import { isAdOptOutText, recordAdOptOuts, runCapiControlledTest, provisionCoexDataset, runCapiDryRun, sendCapiEvents, holidayCalendar } from "@gfs/core";
import { configureFlowV2, isFlowV2User } from "../../../packages/core/src/flow-v2";
import { configureCtwaAttribution, recordCtwaTouches } from "../../../packages/core/src/ctwa-attribution";
import { notHistoricallyConfirmedSql } from "../../../packages/core/src/historical-lock";
import { Hono } from "hono";
import type { Context } from "hono";
import { createRecipientAttemptBudgetGuard, isExactConfiguredRecipient } from "@gfs/core";
import { alignFertilizerPrice, honouredFertilizerPrice, isScheduledCodFee, configureFreeService, recordBlockedSend, refreshFreeServiceMeters,  receiptSignatureMatches, applyFertilizerDecision, cancellationReasonFromAction, cancellationReasonRows, cancellationRecovery, cancellationStageForState, classifyReleaseOutboxDisposition, codQuote, codReferenceHmac, createMetaActivationService, createWhatsAppProvider, createWhatsAppRelayRecipientBlocker, createWhatsAppTestOutboundGuard, customerTransactionReferenceHash, decryptMetaFlowRequest, encryptMetaFlowResponse, evaluateStoredFreeWhatsAppOutbound, formatCustomerOrderStatus, formatNeutralLanguagePrompt, formatPaymentMessage, formatWhatsAppText, getLatestOrderForWaId, getPersistedOrderSummary, InteractiveButton, isAllowedInstantFormLead, isInsideWhatsAppServiceWindow, isPaymentMethodComplete, isPaymentMethodLocaleComplete, isReactiveFreeEligibilityReason, reactiveBudgetActive, isTerminalOutboxStatus, logWhatsAppContentMediaError, maskCancellationReference, MetaFlowEnvelope, normalizeCodEvidenceReference, normalizeCustomerTransactionReference, normalizeMobileContactNumber, normalizePaymentMethodRow, normalizeWhatsAppWaId, OrderCooldownError, OutboundImage, type OutboundAudio, parseFlowSubmission, parseMetaInstantFormLead, parseWebhookRecords, parseWhatsAppDeliveryReceipts, GUIDED_UNREADABLE_MESSAGE_TYPES, PaymentMethod, parseReactiveResponseBudgetSettings, persistAcceptedLeadResponse, persistFlowSubmission, persistInboundConversationActivity, persistInboundLeadAccounting, persistInstantFormSubmission, persistWebhookRecords, reconcileFirstResponseFreeWindowStatuses, provinceDeliveryListRows, provinceDeliveryButtons, PROVINCE_GROUP_PREFIX, provinceDisplayName, resolveProvinceFromDetails, type ProvinceDeliveryButtons, publishedWhatsAppContent, quoteOrder, RELEASE_CAPI_TRANSMISSION_ENABLED, renderWhatsAppContent, reserveReactiveResponse, retryDelaySeconds, sanitizeCancellationSuggestion, selectPaymentMethod, selectPublishedWhatsAppContentMedia, settleReactiveResponse, storeReceipt, validateReceipt, verifyPaymentQrAsset, webhookPayloadHash, whatsAppActionLabel, WhatsAppTemplateKey, type CancellationFeedbackState, type CancellationReasonCode, type CancellationStage, type FreeMessagingDecision, type OrderIntentPersistence, type ReactiveResponseBudgetSettings } from "@gfs/core";
import { verifyPaymentQrObjectMetadata } from "@gfs/core";
import { allocatePendingTrackingReferences } from "../../../packages/core/src/tracking-allocation";
import { handleMetaFlowPayload } from "./flow-endpoint";
import { admitWhatsAppSenders } from "./rate-limit";
import { createPaymentV2Schedule, enqueueDuePaymentV2Stages, isPaymentReminderV2ServiceWindowOpen, resolvePaymentReminderCodFallback, setPaymentReminderV2OptOut } from "./payment-reminders-v2";
import { enqueueDuePaymentChoiceRecoveryStages, paymentChoiceRecoveryCopy } from "./payment-choice-recovery";
import { openOrderIntentReview, codFallbackDisclosure, recordCodFallbackAuthorization, type CodFallbackDisclosure } from "./order-intent-fallback.js";
import { orderIntentPaymentMessage, orderIntentPaymentCardBody, cancelOpenOrderByCustomer, allStagesSource, stageTable, orderIntentCodFallbackConfirmedText, orderIntentFallbackNotice, orderIntentConsentOffer, orderIntentConsentButton, orderIntentConsentAcceptedText, orderIntentFiveMinuteNotice, ORDER_INTENT_CONSENT_ACTION, orderIntentSchema0061, orderIntentStatusLine, anchorOrderIntentOnDelivery, anchorUndeliveredOrderIntents, cancelOrderIntent, expireDueOrderIntents, expireOrderIntent, formatIntentRemainingTime, ORDER_INTENT_VERSION, orderIntentCodConfirmationText, orderIntentNewOrderButton, orderIntentLateReceiptText, orderIntentOptionRows, orderIntentReminderText, queueDueOrderIntentReminders, setOrderIntentChoiceState, switchIntentAdvanceToCod } from "./order-intent";
import { withChatTurn } from "./chat-turn";
import { RESPONSE_KIND, answerFromBank, maintainResponseBank, responseBankAdmits, type ResponseBankEnv, type ResponseInput, type ResponseOutcome } from "./response-bank";
import { createNativeFlowDraft, handleNativeFlowRequest, nativeFlowAdmits, nativeFlowCatalogReady, nativeFlowEntryMessage, nativeFlowSettings, nativeFlowWelcomeMessage, openedByAd, welcomeArt, welcomeVideo, videoPricesMatch, videoWelcomeAdmits, welcomeButtonsAdmit, welcomeTapMessage, WELCOME_LOCK, type WelcomeButtonId, nativeFlowTokenHash, readNativeFlowDraft, type NativeFlowDraft, type NativeFlowSettings } from "./native-flow";
import { paymentReceivedText } from "./payment-confirmation";
import { chatOwnedByHuman, coexEnabled, filterInboundForCoexistence, ingestCoexistenceChanges, withCoexistenceOwnershipGuard } from "./coexistence-control";
import { activeChannel, admitCoexistencePayload, routeByChannel, recordClickChannels, switchChannel, tagOrderChannel, useOrderChat, type Channel } from "./whatsapp-channels";
import { flowEvents, recordFlowEvents, recordFlowInvitation } from "../../../packages/core/src/flow-analytics";
import { runSmartReminders, smartReminderContent } from "./smart-reminder";
import { VOICE_CONTROL, VOICE_FORM, currentVoiceJourney, orderRequest, runVoiceEpisode, runVoiceTimer, startVoiceJourney, stopVoiceJourney, voiceAdmits, voicePilotAdmits, voiceTimerFrom, type VoicePilotEnv, type VoicePorts } from "./voice-pilot";
import { createRecoveryResumeProof, readRecoveryWebhookPayload, recoveryMessagePayload, signRecoveryWebhook, storeRecoveryWebhookPayload, verifyRecoveryResumeProof } from "./recovery-payload";
import { classifyPaymentInstructionOrder, type PaymentInstructionOrderSnapshot } from "./outbox-safety";
import type { InboundEvent } from "@gfs/core";
import { runShipmentNotifications } from "./shipment-notifications";
import { purgeDeliveredLabels, runOrderFulfillment } from "./order-fulfillment";
import { enrollPostalShipments, syncDuePostalShipments } from "./postal-sync";
import { pakistanPostProvider } from "../../../packages/core/src/postal";
import { labelRendererPrepared, prepareLabelRenderer } from "./label-render";
import { checkoutHeaderImage, type CheckoutCard, type VisualMethod } from "./visual-checkout";
import { anonymizeTestWebhookPayload, createSignedTestRelayRequest, isolatedTestConversationKey, isolatedTestRelayUrl, splitTestWebhookPayload, validateAnonymizedTestWebhookPayload, validateSignedTestRelayRequest } from "./whatsapp-test-relay";

type Env = {
  Bindings: {
    DB: D1Database;
    RECEIPTS: R2Bucket;
    EVENTS: Queue;
    DEPLOYMENT_STATE: string;
    RECOVERY_MODE?: string;
    RECOVERY_RESUME_AUTOMATION_ENABLED?: string;
    WHATSAPP_PROVIDER: string;
    META_PROVIDER_ENABLED: string;
    WHATSAPP_CHECKOUT_MODE?: string;
    NATIVE_FLOW_ENABLED?: string;
    VIDEO_WELCOME_ENABLED?: string;
    NATIVE_FLOW_ID_EN?: string;
    NATIVE_FLOW_ID_UR?: string;
    NATIVE_FLOW_COEX_ID_EN?: string;
    NATIVE_FLOW_COEX_ID_UR?: string;
    NATIVE_FLOW_ID_BI?: string;
    NATIVE_FLOW_COEX_ID_BI?: string;
    WELCOME_BUTTONS_ENABLED?: string;
    // GFS-INTELLIGENT-RESPONSE-LOCK-001. All unset in production until an approved release.
    RESPONSE_BANK_ENABLED?: string;
    RESPONSE_BANK_TESTERS?: string;
    RESPONSE_BANK_AFTER_ORDER?: string;
    VOICE_TRANSCRIPTION_ENABLED?: string;
    AI_DAILY_NEURON_CAP?: string;
    AI?: ResponseBankEnv["AI"];
    VOICE_REMINDER_PILOT?: string;
    VOICE_REMINDER_TESTERS?: string;
    META_GRAPH_VERSION?: string;
    META_ACCESS_TOKEN?: string;
    META_DIAGNOSTIC_TOKEN?: string;
    META_DIAGNOSTIC_EXPIRES_AT?: string;
    META_APP_ID?: string;
    META_PHONE_NUMBER_ID?: string;
    COEX_ENABLED?: string;
    // GFS-WA-UNIFIED-ORDER-FLOW-001: the second number. All unset in production until an approved release.
    COEX_PHONE_NUMBER_ID?: string;
    COEX_ACCESS_TOKEN?: string;

    COEX_WABA_ID?: string;

    WHATSAPP_BUSINESS_NUMBER?: string;

    WHATSAPP_FREE_SERVICE_MONTHLY_CAP?: string;

    WHATSAPP_FREE_SERVICE_TESTERS?: string;

    WHATSAPP_FREE_SERVICE_PUBLIC?: string;

    WHATSAPP_FREE_SERVICE_ENABLED?: string;
    COEX_APP_SECRET?: string;
    COEX_VERIFY_TOKEN?: string;
    COEX_PUBLIC_LEADS?: string;
    COEX_INBOUND?: string;
    PRIMARY_PHONE_NUMBER_ID?: string;
    COEX_TEST_CONTACTS?: string;
    COEX_ALLOWED_AD_SOURCE_IDS?: string;
    COEX_START_KEYWORDS?: string;
    COEX_BUSINESS_NUMBER?: string;
    COEX_AUTO_RESUME?: string;
    META_WABA_ID?: string;
    META_COEX_WABA_ID?: string;
    META_COEX_CAPI_TOKEN?: string;
    META_FLOW_ID?: string;
    WEBHOOK_VERIFY_TOKEN?: string;
    META_APP_SECRET?: string;
    META_CAPI_ENABLED?: string;
    META_CAPI_TOKEN?: string;
    META_CAPI_DRY_RUN?: string;
    META_CAPI_START_AT?: string;
    META_CAPI_TEST_EVENT_CODE?: string;
    META_CAPI_MAX_PER_RUN?: string;
    META_CAPI_MAX_PER_HOUR?: string;
    COD_SYNC_SECRET?: string;
    META_CAPI_PHONE_MATCH?: string;
    CAPI_TEST_KEY?: string;
    CAPI_TEST_WA_ID?: string;
    CAPI_TEST_EXPIRES_AT?: string;
    CAPI_TEST_EVENT?: string;
    CTWA_ATTRIBUTION_CAPTURE?: string;
    FLOW_V2?: string;
    REPLY_WATCHDOG?: string;
    WHATSAPP_QUALITY_LOG?: string;
    REPLY_WATCHDOG_ALERT_WA_ID?: string;
    META_DATASET_ID?: string;
    META_INSTANT_FORM_ENABLED?: string;
    META_LEAD_ACCESS_TOKEN?: string;
    META_PAGE_ID?: string;
    META_INSTANT_FORM_ID?: string;
    FLOW_PRIVATE_KEY?: string;
    COD_V1_ENABLED?: string;
    COD_ROLLOUT_MODE?: string;
    COD_TESTER_WA_ID?: string;
    CHAT_TURN_WAIT_MS?: string;
    PAYMENT_AUTOMATION_V2_ENABLED?: string;
    PAYMENT_REMINDERS_V2_ENABLED?: string;
    PAYMENT_UTILITY_TEMPLATES_APPROVED?: string;
    PAYMENT_CHOICE_RECOVERY_ENABLED?: string;
    PAYMENT_CHOICE_RECOVERY_START_AT?: string;
    WHATSAPP_TEST_MODE?: string;
    WHATSAPP_TEST_ORDER_ENABLED?: string;
    WHATSAPP_TEST_RECIPIENT?: string;
    WHATSAPP_TEST_WINDOW_START?: string;
    WHATSAPP_TEST_REPLY_ALLOWANCE?: string;
    TESTER_PAID_ALLOWANCE_ENABLED?: string;
    TESTER_PAID_ALLOWANCE_ID?: string;
    TESTER_PAID_ALLOWANCE_RECIPIENTS?: string;
    TESTER_PAID_ALLOWANCE_EXPIRES_AT?: string;
    TESTER_PAID_ALLOWANCE_UNIT_MILLI_USD?: string;
    TESTER_PAID_ALLOWANCE_CAP_MILLI_USD?: string;
    WHATSAPP_TEST_RELAY_ENABLED?: string;
    WHATSAPP_TEST_RELAY_URL?: string;
    WHATSAPP_TEST_RELAY_SECRET?: string;
    WHATSAPP_TEST_RELAY_ACCESS_CLIENT_ID?: string;
    WHATSAPP_TEST_RELAY_ACCESS_CLIENT_SECRET?: string;
    ORDER_INTENT_AUTOMATION_ENABLED?: string;
    ORDER_INTENT_ROLLOUT_MODE?: string;
    /** GFS-COD-FALLBACK-001 (Task087): needs migration 0061 and separate activation approval. */
    ORDER_INTENT_COD_FALLBACK_ENABLED?: string;
    ORDER_INTENT_REMINDERS_ENABLED?: string;
    SHIPMENT_NOTIFICATIONS_ENABLED?: string;
    /** GFS-COEX-LABEL-LOCK-001: announced holidays (YYYY-MM-DD, comma separated) and the day that list is complete to. */
    DELIVERY_HOLIDAYS?: string;
    DELIVERY_CALENDAR_THROUGH?: string;
    /** GFS-ARTICLE-NUMBER-001 (Task087): automatic internal VPL/RGL allocation; off until approved. */
    TRACKING_AUTO_ALLOCATION_ENABLED?: string;
    /** ISO time from which new orders are allocated automatically; older orders are never renumbered. */
    TRACKING_AUTO_ALLOCATION_FROM?: string;
    /** GFS-SERVER-LABEL-001 (Task108): renders the customer label and sends the article notice where free. */
    ORDER_FULFILLMENT_AUTOMATION_ENABLED?: string;
    /** GFS-VISUAL-CHECKOUT-001: server-rendered OFFER / ORDER SUMMARY / PAYMENT OPTIONS header images. "true" = public, "TESTER_ONLY" = the configured tester only, otherwise off. */
    VISUAL_CHECKOUT_ENABLED?: string;
    /** GFS-DELIVERY-BUTTONS-001 (Task143): three delivery-fee buttons at the province step. "true" = public, "TESTER_ONLY" = the configured tester only, otherwise the existing list. */
    PROVINCE_BUTTONS_ENABLED?: string;
    /** Recorded written permission to read the Pakistan Post tracking site. Unset = no retrieval. */
    POSTAL_PROVIDER_AUTHORIZATION_REF?: string;
    LABEL_SENDER?: string;
    /** Customers are messaged only for articles allocated at or after this time; earlier orders get a label only. */
    ORDER_FULFILLMENT_NOTICE_FROM?: string;
    SHIPMENT_TEMPLATES_ENABLED?: string;
    WHATSAPP_REACTIVE_RESPONSE_ENABLED?: string;
    WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID?: string;
    WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS?: string;
    WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS?: string;
    CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
  };
};

const app = new Hono<Env>();
app.use("*", async (c, next) => { configureFreeService(c.env ?? {}); await next(); });

async function matchesMetaDiagnosticToken(expected: string | undefined, supplied: string | undefined, apiToken: string | undefined, expiresAt: string | undefined): Promise<boolean> {
  const expiry = Date.parse(expiresAt ?? "");
  const now = Date.now();
  if (!expected || expected.length < 32 || expected.length > 512 || !apiToken || !supplied || supplied.length > 512 || !Number.isFinite(expiry) || expiry <= now || expiry > now + 15 * 60 * 1000) return false;
  const encoder = new TextEncoder();
  const [expectedDigest, suppliedDigest, apiTokenDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
    crypto.subtle.digest("SHA-256", encoder.encode(apiToken))
  ]);
  const left = new Uint8Array(expectedDigest);
  const right = new Uint8Array(suppliedDigest);
  const api = new Uint8Array(apiTokenDigest);
  let difference = 0;
  let reuseDifference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left[index]! ^ right[index]!;
    reuseDifference |= left[index]! ^ api[index]!;
  }
  return difference === 0 && reuseDifference !== 0;
}

function channelIds(env: Env["Bindings"]): Record<Channel, string> {
  return { PRIMARY: env.PRIMARY_PHONE_NUMBER_ID ?? env.META_PHONE_NUMBER_ID ?? "", COEX: env.COEX_PHONE_NUMBER_ID ?? "" };
}

/** The environment as the coexistence number sees it: its own sender and secrets, with takeover protection on. */
function coexEnvironment(env: Env["Bindings"]): Env["Bindings"] {
  return { ...env, META_PHONE_NUMBER_ID: env.COEX_PHONE_NUMBER_ID, META_ACCESS_TOKEN: env.COEX_ACCESS_TOKEN, META_APP_SECRET: env.COEX_APP_SECRET, WEBHOOK_VERIFY_TOKEN: env.COEX_VERIFY_TOKEN, PRIMARY_PHONE_NUMBER_ID: env.META_PHONE_NUMBER_ID, COEX_ENABLED: "true", COEX_INBOUND: "true" };
}

/** A human owns the chat: applies only to a chat that is on the coexistence number. */
/** Set only when a second number is configured. */
const orderChat = (env: Env["Bindings"]) => env.COEX_PHONE_NUMBER_ID ? (orderId: string) => useOrderChat(env.DB, orderId, channelIds(env)) : undefined;

/** GFS-SMART-REMINDER-001: who is due is decided in smart-reminder.ts; the message leaves through the free-only sender. */
async function smartReminderPass(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  const settings = nativeFlowSettings(env), flowId = settings.ids.COEX.both, db = env.DB, bucket = env.RECEIPTS;
  if (!db || !bucket || !flowId || !env.FLOW_PRIVATE_KEY) return;
  const now = new Date(scheduledTime);
  await runSmartReminders(db, {
    ...(env.COD_TESTER_WA_ID ? { tester: env.COD_TESTER_WA_ID } : {}),
    eligible: async (waId, locale) => {
      // A voice pilot tester is never also reminded by this experiment.
      if (voicePilotAdmits(env, waId) || !nativeFlowAdmits(settings, waId) || await humanOwned(env, waId, now.toISOString())) return false;
      const decision = await evaluateStoredFreeWhatsAppOutbound(db, waId, locale, now);
      return decision.eligible && decision.basis === "FEP";
    },
    remind: () => (crypto.getRandomValues(new Uint8Array(1))[0]! & 1) === 1,
    send: async (reminder) => {
      const content = smartReminderContent(reminder.segment);
      let options: ConversationReplyOptions = {};
      let token: string | undefined;
      if (content.cta) {
        token = await createNativeFlowDraft(db, reminder.waId, reminder.locale, "COEX", now, true);
        const flow = { id: flowId, token, cta: content.cta };
        const art = reminder.segment === "NOT_STARTED" ? await welcomeArt(bucket) : undefined;
        options = art ? { flow, image: art, imageFallbackBody: content.body } : { flow };
      }
      const result = await sendConversationReply(db, whatsappProvider(env), reminder.waId, reminder.inboundId, content.body, options, reminder.key, { kind: "SMART_REMINDER", locale: reminder.locale, proactive: true, ...(reminder.orderId ? { orderId: reminder.orderId } : {}) });
      if (result.sent && token) await recordFlowInvitation(db, { tokenHash: await nativeFlowTokenHash(token), source: "REMINDER", waId: reminder.waId, test: reminder.waId === env.COD_TESTER_WA_ID, outboundKey: reminder.key }, now);
      return result;
    }
  }, now);
}

async function humanOwned(env: Env["Bindings"], waId: string, nowIso: string): Promise<boolean> {
  const coexistence = coexEnabled(env) || Boolean(env.COEX_PHONE_NUMBER_ID && await activeChannel(env.DB, waId) === "COEX");
  return coexistence && chatOwnedByHuman(env, env.DB, waId, nowIso);
}

function whatsappProvider(env: Env["Bindings"], kind = env.WHATSAPP_PROVIDER, enabled = env.META_PROVIDER_ENABLED === "true"): ReturnType<typeof createWhatsAppProvider> {
  const own = numberProvider(env, kind, enabled);
  if (!env.COEX_PHONE_NUMBER_ID || env.COEX_INBOUND === "true") return own;
  return routeByChannel(own, numberProvider(coexEnvironment(env), kind, enabled), (to) => activeChannel(env.DB, to));
}

function numberProvider(env: Env["Bindings"], kind: string | undefined, enabled: boolean) {
  const testOutboundGuard = createWhatsAppTestOutboundGuard(env.DB, {
    enabled: env.WHATSAPP_TEST_MODE,
    deploymentState: env.DEPLOYMENT_STATE,
    recipient: env.WHATSAPP_TEST_RECIPIENT,
    windowStart: env.WHATSAPP_TEST_WINDOW_START
  });
  return createWhatsAppProvider(kind, {
    enabled,
    graphVersion: env.META_GRAPH_VERSION ?? "v26.0",
    accessToken: env.META_ACCESS_TOKEN,
    phoneNumberId: env.META_PHONE_NUMBER_ID,
    verifyToken: env.WEBHOOK_VERIFY_TOKEN,
    appSecret: env.META_APP_SECRET,
    // GFS-WA-COEX-006: with coexistence on, no automated message of any kind reaches a chat a human owns.
    outboundGuard: withCoexistenceOwnershipGuard(env, env.DB, testOutboundGuard ?? createRecipientAttemptBudgetGuard(env.DB, { enabled: env.WHATSAPP_TEST_ORDER_ENABLED, recipient: env.WHATSAPP_TEST_RECIPIENT ?? env.COD_TESTER_WA_ID, windowStart: env.WHATSAPP_TEST_WINDOW_START, limit: env.WHATSAPP_TEST_REPLY_ALLOWANCE }) ?? createWhatsAppRelayRecipientBlocker(env.WHATSAPP_TEST_RELAY_ENABLED, env.WHATSAPP_TEST_RECIPIENT ?? env.COD_TESTER_WA_ID))
  });
}

function normalizedTestWaId(value: string): string { return value.replace(/\D/g, ""); }

export function resolveIsolatedWhatsAppTestInput(event: { kind: string; payload: unknown; referral?: { ctwaClid?: string; sourceType?: string } }): "CTWA_OPENING" | "LANG_EN" | "LANG_UR" | undefined {
  const payload = event.payload && typeof event.payload === "object" ? event.payload as { text?: { body?: string }; interactive?: { button_reply?: { id?: string }; list_reply?: { id?: string } } } : {};
  if (event.kind === "text" && event.referral?.sourceType?.toLowerCase() === "ad" && event.referral.ctwaClid && typeof payload.text?.body === "string") {
    const body = payload.text.body.trim();
    return body.length > 0 && body.length <= 250 && !/^(START|GET_FREE_PACKS|PLACE_ORDER|CONFIRM|PAY_|COD|SUBMIT)/i.test(body) ? "CTWA_OPENING" : undefined;
  }
  const action = payload.interactive?.button_reply?.id ?? payload.interactive?.list_reply?.id;
  return event.kind === "interactive" && (action === "LANG_EN" || action === "LANG_UR") ? action : undefined;
}

function statusRecipientIds(payload: unknown): string[] {
  const root = payload && typeof payload === "object" ? payload as { entry?: Array<{ changes?: Array<{ value?: { statuses?: Array<{ recipient_id?: unknown }> } }> }> } : {};
  return (root.entry ?? []).flatMap((entry) => (entry.changes ?? []).flatMap((change) => (change.value?.statuses ?? []).flatMap((status) => typeof status.recipient_id === "string" ? [status.recipient_id] : [])));
}

async function recordInboundLeadOutcome(db: D1Database, inboundId: string, status: string, reason?: string, providerMessageId?: string): Promise<void> {
  await persistInboundLeadAccounting(db, inboundId, status, reason ?? status);
  if(status==="RESPONSE_ACCEPTED"&&providerMessageId)await persistAcceptedLeadResponse(db,inboundId,providerMessageId);
  await db.prepare("UPDATE whatsapp_events SET status=? WHERE provider_event_id=? AND event_type<>'STATUS'").bind(status, `message:${inboundId}`).run();
}

// Names why an inbound message got no reply, without overwriting an outcome already recorded for it.
async function recordSilentInbound(db: D1Database, inboundId: string, reason: string): Promise<void> {
  const stored = await db.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").bind(`message:${inboundId}`).first<{ status: string }>();
  if (stored && ["RECEIVED", "GUIDED_ACTION_CONSUMED"].includes(stored.status)) await recordInboundLeadOutcome(db, inboundId, "UNRESOLVED_NO_RESPONSE", reason);
}

// Migrations are forward-only, so once these tables exist they stay. Only a positive answer is remembered.
const accountingSchemaPresent = new WeakSet<D1Database>();

async function recoveryAccountingAvailable(db: D1Database): Promise<boolean> {
  if (accountingSchemaPresent.has(db)) return true;
  const result = await db.prepare(`SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name IN
    ('whatsapp_lead_accounting','whatsapp_lead_responses','whatsapp_billing_incidents','whatsapp_send_blocks','whatsapp_system_send_pauses')`).first<{ count: number }>();
  const available = Number(result?.count ?? 0) === 5;
  if (available) accountingSchemaPresent.add(db);
  return available;
}

const RECOVERY_PAYLOAD_REPLAY_LIMIT = 100;

function hasRecoveryWebhookEvents(payload: unknown): boolean {
  const root = payload && typeof payload === "object" ? payload as { entry?: Array<{ changes?: Array<{ value?: { messages?: unknown[]; statuses?: unknown[] } }> }> } : {};
  return (root.entry ?? []).some((entry) => (entry.changes ?? []).some((change) => Boolean(change.value?.messages?.length || change.value?.statuses?.length)));
}

async function persistRecoveryPayloadMarker(db: D1Database, payloadHash: string, correlationId: string, receivedAt: string): Promise<void> {
  await db.prepare(`INSERT OR IGNORE INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at)
    VALUES(?,?,'RECOVERY_PAYLOAD',?,'RECOVERY_PAYLOAD_STORE_PENDING',?,?)`)
    .bind(crypto.randomUUID(), `recovery-payload:${payloadHash}`, payloadHash, correlationId, receivedAt).run();
}

async function markRecoveryPayloadStored(db: D1Database, payloadHash: string): Promise<void> {
  await db.prepare(`UPDATE whatsapp_events SET status='RECOVERY_PAYLOAD_PENDING_0052'
    WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_STORE_PENDING'`)
    .bind(`recovery-payload:${payloadHash}`).run();
}

async function deferRecoveryInboundOutcome(db: D1Database, inboundId: string, outcome: string): Promise<void> {
  const status = outcome === "PROCESSED_RECOVERY_RECEIPT" ? "RECOVERY_RECEIPT_PENDING_0052"
    : outcome === "UNRESOLVED_RECOVERY_MEDIA" ? "RECOVERY_MEDIA_PENDING_0052"
      : outcome === "UNRESOLVED_MALFORMED_INBOUND" ? "RECOVERY_MALFORMED_PENDING_0052" : "RECOVERY_LEAD_PENDING_0052";
  await db.prepare(`UPDATE whatsapp_events SET status=? WHERE provider_event_id=?
    AND status IN ('RECOVERY_LEAD_PENDING_0052','RECOVERY_RECEIPT_PENDING_0052','RECOVERY_MEDIA_PENDING_0052')`)
    .bind(status, `message:${inboundId}`).run();
}

async function reconcileRecoveryInboundAccounting(db: D1Database, payloadHash: string, payload: unknown): Promise<number> {
  if (!(await recoveryAccountingAvailable(db))) return 0;
  const providerEventIds = new Set(parseWebhookRecords(payload).map((record) => record.providerEventId));
  const pending = await db.prepare(`SELECT id,provider_event_id,event_type,status FROM whatsapp_events
    WHERE payload_hash=? AND status IN ('RECOVERY_LEAD_PENDING_0052','RECOVERY_RECEIPT_PENDING_0052','RECOVERY_MEDIA_PENDING_0052','RECOVERY_MALFORMED_PENDING_0052')
    ORDER BY created_at,id LIMIT 500`).bind(payloadHash).all<{ id: string; provider_event_id: string; event_type: string; status: string }>();
  let reconciled = 0;
  for (const event of pending.results ?? []) {
    const malformed = event.event_type === "MALFORMED_INBOUND" || event.status === "RECOVERY_MALFORMED_PENDING_0052";
    const inboundId = event.provider_event_id.startsWith("message:") ? event.provider_event_id.slice("message:".length)
      : event.provider_event_id.startsWith("malformed:") ? event.provider_event_id.slice("malformed:".length) : undefined;
    if (!inboundId) continue;
    if (!malformed && !providerEventIds.has(event.provider_event_id)) throw new Error("RECOVERY_PAYLOAD_EVENT_MISMATCH");
    const outcome = malformed ? "UNRESOLVED_MALFORMED_INBOUND"
      : event.status === "RECOVERY_RECEIPT_PENDING_0052" ? "PROCESSED_RECOVERY_RECEIPT"
        : event.status === "RECOVERY_MEDIA_PENDING_0052" ? "UNRESOLVED_RECOVERY_MEDIA" : "SUPPRESSED_RECOVERY_MODE";
    const reason = "RECOVERY_MODE_SCHEMA0052_RECONCILIATION";
    await persistInboundLeadAccounting(db, inboundId, outcome, reason);
    const eventStatus = outcome === "SUPPRESSED_RECOVERY_MODE" ? "RECOVERY_SUPPRESSED" : outcome;
    const saved = await db.prepare("UPDATE whatsapp_events SET status=? WHERE id=? AND status=?").bind(eventStatus, event.id, event.status).run();
    reconciled += Number(saved.meta.changes ?? 0);
  }
  return reconciled;
}

async function replayRecoveryPayloads(db: D1Database, bucket: R2Bucket): Promise<number> {
  if (!(await recoveryAccountingAvailable(db))) return 0;
  const pending = await db.prepare(`SELECT id,payload_hash,correlation_id FROM whatsapp_events
    WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_PENDING_0052'
    ORDER BY created_at,id LIMIT ?`).bind(RECOVERY_PAYLOAD_REPLAY_LIMIT).all<{ id: string; payload_hash: string; correlation_id: string }>();
  let replayed = 0;
  for (const marker of pending.results ?? []) {
    const rawBody = await readRecoveryWebhookPayload(bucket, marker.payload_hash);
    let payload: unknown;
    try { payload = JSON.parse(new TextDecoder().decode(rawBody)); }
    catch { throw new Error("RECOVERY_PAYLOAD_JSON_INVALID"); }
    if (!hasRecoveryWebhookEvents(payload)) throw new Error("RECOVERY_PAYLOAD_EVENT_MISSING");
    await persistWebhookRecords(db, payload, rawBody, marker.correlation_id, true, true);
    await reconcileRecoveryInboundAccounting(db, marker.payload_hash, payload);
    const outstanding = await db.prepare(`SELECT COUNT(*) AS count FROM whatsapp_events WHERE payload_hash=? AND status IN
      ('RECOVERY_LEAD_PENDING_0052','RECOVERY_RECEIPT_PENDING_0052','RECOVERY_MEDIA_PENDING_0052','RECOVERY_MALFORMED_PENDING_0052','RECOVERY_STATUS_RECONCILIATION_REQUIRED')`).bind(marker.payload_hash).first<{ count: number }>();
    if (Number(outstanding?.count ?? 0) > 0) throw new Error("RECOVERY_PAYLOAD_RECONCILIATION_PENDING");
    const result = await db.prepare(`UPDATE whatsapp_events SET status='RECOVERY_PAYLOAD_RECONCILED'
      WHERE id=? AND event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_PENDING_0052'`).bind(marker.id).run();
    replayed += Number(result.meta.changes ?? 0);
  }
  return replayed;
}

async function holdRecoveryPayloadIntegrityFailure(db:D1Database,markerId:string,payloadHash:string):Promise<void>{
  await db.prepare("UPDATE whatsapp_events SET status='RECOVERY_PAYLOAD_HOLD_INTEGRITY' WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD' AND payload_hash=?")
    .bind(markerId,payloadHash).run();
  if(!(await recoveryAccountingAvailable(db)))return;
  const related=await db.prepare("SELECT provider_event_id FROM whatsapp_events WHERE payload_hash=? AND event_type='MESSAGE' AND status IN ('RECOVERY_LEAD_PENDING_0052','RECOVERY_SUPPRESSED','RECOVERY_RESUME_PROCESSING')")
    .bind(payloadHash).all<{provider_event_id:string}>();
  for(const event of related.results??[])await recordInboundLeadOutcome(db,event.provider_event_id.slice("message:".length),"UNRESOLVED_MALFORMED_INBOUND","RECOVERY_PAYLOAD_INTEGRITY_FAILED");
}

async function repairPendingRecoveryPayloadStores(db:D1Database,bucket:R2Bucket,limit=100):Promise<number>{
  const rows=await db.prepare("SELECT provider_event_id,payload_hash FROM whatsapp_events WHERE event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_STORE_PENDING' ORDER BY created_at,id LIMIT ?")
    .bind(limit).all<{provider_event_id:string;payload_hash:string}>();
  let repaired=0;
  for(const marker of rows.results??[]){
    try{
      await readRecoveryWebhookPayload(bucket,marker.payload_hash);
      await markRecoveryPayloadStored(db,marker.payload_hash);
      repaired+=1;
    }catch(error){
      const reason=error instanceof Error?error.message:"RECOVERY_PAYLOAD_UNAVAILABLE";
      if(reason.includes("HASH_MISMATCH")||reason.includes("METADATA_MISMATCH"))await holdRecoveryPayloadIntegrityFailure(db,marker.provider_event_id,marker.payload_hash);
    }
  }
  return repaired;
}

async function quarantineCapiOutboxJob(db: D1Database, idempotencyKey: string, now: string): Promise<void> {
  const job = await db.prepare(`SELECT j.kind,j.status,j.attempts,j.created_at,c.send_status,c.provider_response_id
    FROM outbox_jobs j LEFT JOIN capi_events c ON c.event_id=j.idempotency_key WHERE j.idempotency_key=? AND j.kind IN ('CAPI_LEAD','CAPI_PURCHASE')`)
    .bind(idempotencyKey).first<{ kind:string;status:string;attempts:number;created_at:string;send_status:string|null;provider_response_id:string|null }>();
  if (!job || isTerminalOutboxStatus(job.status)) return;
  const providerEvidence = Boolean(job.provider_response_id) || job.send_status === "SENT" ? "ACCEPTED"
    : job.send_status === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN" : "NONE";
  const disposition = classifyReleaseOutboxDisposition({ kind:job.kind,status:job.status,attempts:Number(job.attempts??0),ageMs:Date.now()-Date.parse(job.created_at),providerEvidence });
  if (disposition === "PRESERVE_ACCEPTED") {
    await db.prepare("UPDATE outbox_jobs SET status='SENT',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ')").bind(now,idempotencyKey).run();
    return;
  }
  if (disposition === "HOLD_UNKNOWN_ACCEPTANCE") {
    await db.batch([
      db.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ')").bind(now,idempotencyKey),
      db.prepare("UPDATE capi_events SET send_status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE event_id=? AND provider_response_id IS NULL AND send_status NOT IN ('SENT','DELIVERED','READ')").bind(now,idempotencyKey)
    ]);
    return;
  }
  if (disposition === "QUARANTINE_CAPI_RELEASE_OFF") {
    await db.batch([
      db.prepare("UPDATE outbox_jobs SET status='QUARANTINED_CAPI_RELEASE_OFF',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE')").bind(now,idempotencyKey),
      db.prepare("UPDATE capi_events SET send_status='QUARANTINED_CAPI_RELEASE_OFF',updated_at=? WHERE event_id=? AND provider_response_id IS NULL AND send_status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE')").bind(now,idempotencyKey)
    ]);
  }
}

async function quarantinePendingCapiOutbox(db: D1Database, now: string, limit = 100): Promise<number> {
  if (RELEASE_CAPI_TRANSMISSION_ENABLED) return 0;
  const rows = await db.prepare(`SELECT idempotency_key FROM outbox_jobs WHERE kind IN ('CAPI_LEAD','CAPI_PURCHASE')
    AND status IN ('PENDING','RETRY','QUEUED') ORDER BY created_at,id LIMIT ?`).bind(limit).all<{ idempotency_key:string }>();
  for (const row of rows.results ?? []) await quarantineCapiOutboxJob(db,row.idempotency_key,now);
  return rows.results?.length ?? 0;
}

async function dispatchPendingPaymentInstructions(db:D1Database,events:Env["Bindings"]["EVENTS"]|undefined,now:string,stale:string,limit=100):Promise<number>{
  if(!events)return 0;
  const jobs=await db.prepare(`SELECT idempotency_key,entity_id,payload_json,status,attempts,created_at,last_error FROM outbox_jobs
    WHERE kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))
    ORDER BY available_at,id LIMIT ?`).bind(now,stale,limit).all<{idempotency_key:string;entity_id:string;payload_json:string;status:string;attempts:number;created_at:string;last_error:string|null}>();
  let dispatched=0;
  for(const job of jobs.results??[]){
    const knownNonAcceptance=["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE","PAYMENT_QR_NOT_FOUND","PAYMENT_QR_READ_FAILED","QUEUE_DISPATCH_FAILED"].includes(job.last_error??"");
    if(Number(job.attempts??0)>0&&!knownNonAcceptance){
      await db.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(now,job.idempotency_key).run();
      continue;
    }
    let payload:{orderId?:string;orderNumber?:string;amount?:number;method?:PaymentMethod;locale?:"en"|"ur";recipient?:string;requestKey?:string};
    try{payload=JSON.parse(job.payload_json) as typeof payload;}catch{
      await db.prepare("UPDATE outbox_jobs SET status='QUARANTINED_PAYMENT_PAYLOAD_INVALID',last_error=COALESCE(last_error,'PAYMENT_INSTRUCTIONS_JSON_INVALID'),updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(now,job.idempotency_key).run();
      continue;
    }
    if(!payload.orderId||!payload.orderNumber||typeof payload.amount!=="number"||!Number.isSafeInteger(payload.amount)||!payload.method||!payload.locale||!payload.recipient||payload.orderId!==job.entity_id||(payload.requestKey??job.idempotency_key)!==job.idempotency_key){
      await db.prepare("UPDATE outbox_jobs SET status='QUARANTINED_PAYMENT_PAYLOAD_INVALID',last_error=COALESCE(last_error,'PAYMENT_INSTRUCTIONS_PAYLOAD_MISMATCH'),updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(now,job.idempotency_key).run();
      continue;
    }
    const orderReason=await currentPaymentInstructionOrderReason(db,payload.orderId,payload.orderNumber,payload.amount,payload.method);
    if(orderReason){
      await db.prepare("UPDATE outbox_jobs SET status=?,last_error=COALESCE(last_error,?),updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(orderReason,orderReason,now,job.idempotency_key).run();
      continue;
    }
    const free=await evaluateStoredFreeWhatsAppOutbound(db,payload.recipient,payload.locale);
    if(!free.eligible){
      await db.prepare("UPDATE outbox_jobs SET status='QUARANTINED_NOT_FREE_ELIGIBLE',last_error=COALESCE(last_error,?),updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(free.reason,now,job.idempotency_key).run();
      continue;
    }
    const attempt=await classifyPaymentInstructionOutbound(db,job.idempotency_key,new Date(now));
    if(attempt==="UNKNOWN_ACCEPTANCE"){
      await db.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(now,job.idempotency_key).run();
      continue;
    }
    if(attempt==="PERMANENT_FAILURE"){
      await db.prepare("UPDATE outbox_jobs SET status='QUARANTINED_PAYMENT_PART_TERMINAL',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(now,job.idempotency_key).run();
      continue;
    }
    if(attempt==="IN_PROGRESS"){
      await db.prepare("UPDATE outbox_jobs SET status='QUEUED',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED')").bind(now,job.idempotency_key).run();
      continue;
    }
    const claim=await db.prepare("UPDATE outbox_jobs SET status='QUEUED',updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY','QUEUED') AND available_at<=?").bind(now,job.idempotency_key,now).run();
    if(Number(claim.meta?.changes??0)<1)continue;
    try{
      await events.send({kind:"WHATSAPP_PAYMENT_INSTRUCTIONS",idempotencyKey:job.idempotency_key,entityId:job.entity_id,schemaVersion:1});
      dispatched+=1;
    }catch{
      await db.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_FAILED',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'")
        .bind(new Date(Date.parse(now)+60_000).toISOString(),now,job.idempotency_key).run();
    }
  }
  return dispatched;
}

async function reconcileRecoveryResumeInbound(db:D1Database,inboundId:string):Promise<void>{
  const event=await db.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").bind(`message:${inboundId}`).first<{status:string}>();
  if(!event||!["RECOVERY_RESUME_PROCESSING","RETRYABLE_PROVIDER_REJECTION","ELIGIBLE_RESPONSE_ATTEMPTED"].includes(event.status))return;
  const keys=[`welcome_reply:${inboundId}`,`conversation_reply:${inboundId}`];
  const outbound=await db.prepare("SELECT idempotency_key,status,provider_message_id,last_error,attempt_count,updated_at FROM outbound_messages WHERE idempotency_key IN (?,?) ORDER BY idempotency_key")
    .bind(...keys).all<{idempotency_key:string;status:string;provider_message_id:string|null;last_error:string|null;attempt_count:number;updated_at:string}>();
  const rows=outbound.results??[];
  const accepted=rows.find((row)=>Boolean(row.provider_message_id)||["SENT","DELIVERED","READ"].includes(row.status));
  if(accepted){await recordInboundLeadOutcome(db,inboundId,"RESPONSE_ACCEPTED",undefined,accepted.provider_message_id??undefined);return;}
  const unknown=rows.find((row)=>row.status==="UNKNOWN_ACCEPTANCE");
  if(unknown){await recordInboundLeadOutcome(db,inboundId,"UNRESOLVED_UNKNOWN_ACCEPTANCE",unknown.last_error??"META_MESSAGE_ACCEPTANCE_UNKNOWN");return;}
  const sending=rows.find((row)=>row.status==="SENDING");
  if(sending){
    if(Date.now()-Date.parse(sending.updated_at)<5*60_000)return;
    await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='RECOVERY_RESUME_STALE_SENDING_UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status='SENDING' AND provider_message_id IS NULL").bind(new Date().toISOString(),sending.idempotency_key).run();
    await recordInboundLeadOutcome(db,inboundId,"UNRESOLVED_UNKNOWN_ACCEPTANCE","RECOVERY_RESUME_STALE_SENDING_UNKNOWN_ACCEPTANCE");
    return;
  }
  const retryable=rows.find((row)=>(row.status==="FAILED"||row.status==="RETRY")&&["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE"].includes(row.last_error??""));
  if(retryable){
    if(Number(retryable.attempt_count??0)>=5){await recordInboundLeadOutcome(db,inboundId,"UNRESOLVED_PROVIDER_RETRIES_EXHAUSTED",retryable.last_error??"PROVIDER_RETRIES_EXHAUSTED");return;}
    await recordInboundLeadOutcome(db,inboundId,"RETRYABLE_PROVIDER_REJECTION",retryable.last_error??"META_MESSAGE_SEND_429");
    await db.prepare("UPDATE whatsapp_events SET status='RECOVERY_RESUME_PROCESSING' WHERE provider_event_id=? AND status='RETRYABLE_PROVIDER_REJECTION'").bind(`message:${inboundId}`).run();
    return;
  }
  if(rows.some((row)=>row.status==="PERMANENT_FAILURE"||row.status==="SKIPPED")){
    await recordInboundLeadOutcome(db,inboundId,"UNRESOLVED_PROVIDER_REJECTION",rows.find((row)=>row.status==="PERMANENT_FAILURE"||row.status==="SKIPPED")?.last_error??"PROVIDER_REJECTED");
    return;
  }
  const queued=await db.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key IN (?,?) ORDER BY idempotency_key LIMIT 1").bind(...keys).first<{status:string}>();
  if(queued&&["PENDING","QUEUED","RETRY","PROCESSING"].includes(queued.status)){
    await recordInboundLeadOutcome(db,inboundId,"ELIGIBLE_RESPONSE_ATTEMPTED","RECOVERY_RESUME_DURABLE_OUTBOX_PENDING");
    return;
  }
  if(event.status==="ELIGIBLE_RESPONSE_ATTEMPTED"){
    await recordInboundLeadOutcome(db,inboundId,"UNRESOLVED_NO_RESPONSE","RECOVERY_RESUME_ATTEMPT_WITHOUT_OUTBOUND_EVIDENCE");
    return;
  }
  await recordInboundLeadOutcome(db,inboundId,"UNRESOLVED_NO_RESPONSE","RECOVERY_RESUME_NO_ACCEPTED_OUTBOUND");
}

async function resumeRecoveredPayloads(db:D1Database,bucket:R2Bucket,env:Env["Bindings"],controller:ScheduledController,executionContext:ExecutionContext):Promise<number>{
  if(!env.META_APP_SECRET||!(await recoveryAccountingAvailable(db)))return 0;
  const now=new Date(controller.scheduledTime).toISOString();
  const staleBefore=new Date(Date.parse(now)-5*60_000).toISOString();
  const globalLockKey="recovery-resume-global-lock";
  const globalLock=await db.prepare(`INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at)
    VALUES(?,?,'RECOVERY_RESUME_LOCK','release-031','LOCKED','release-031',?)
    ON CONFLICT(provider_event_id) DO UPDATE SET status='LOCKED',created_at=excluded.created_at
    WHERE whatsapp_events.status='RELEASED' OR (whatsapp_events.status='LOCKED' AND whatsapp_events.created_at<=?)`)
    .bind(crypto.randomUUID(),globalLockKey,now,staleBefore).run();
  if(Number(globalLock.meta?.changes??0)<1)return 0;
  try{
  const markers=await db.prepare(`SELECT provider_event_id,payload_hash,correlation_id,status,created_at FROM whatsapp_events
    WHERE event_type='RECOVERY_PAYLOAD' AND status IN ('RECOVERY_PAYLOAD_RECONCILED','RECOVERY_PAYLOAD_RESUMING')
    ORDER BY created_at,id LIMIT 100`).all<{provider_event_id:string;payload_hash:string;correlation_id:string;status:string;created_at:string}>();
  let processed=0;
  const rateLimitedRecipients=new Set<string>();
  for(const marker of markers.results??[]){
    if(processed>=100)break;
    const lockKey=`recovery-resume-lock:${marker.payload_hash}`;
    const lock=await db.prepare(`INSERT INTO whatsapp_events(id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at)
      VALUES(?,?,'RECOVERY_RESUME_LOCK',?,'LOCKED',?,?)
      ON CONFLICT(provider_event_id) DO UPDATE SET status='LOCKED',correlation_id=excluded.correlation_id,created_at=excluded.created_at
      WHERE whatsapp_events.status='RELEASED' OR (whatsapp_events.status='LOCKED' AND whatsapp_events.created_at<=?)`)
      .bind(crypto.randomUUID(),lockKey,marker.payload_hash,marker.correlation_id,now,staleBefore).run();
    if(Number(lock.meta?.changes??0)<1)continue;
    try{
      await db.prepare("UPDATE whatsapp_events SET status='RECOVERY_PAYLOAD_RESUMING' WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD' AND payload_hash=? AND status IN ('RECOVERY_PAYLOAD_RECONCILED','RECOVERY_PAYLOAD_RESUMING')")
        .bind(marker.provider_event_id,marker.payload_hash).run();
      let raw:ArrayBuffer;
      let payload:unknown;
      try{
        raw=await readRecoveryWebhookPayload(bucket,marker.payload_hash);
        payload=JSON.parse(new TextDecoder().decode(raw));
      }catch(error){
        const reason=error instanceof Error?error.message:"RECOVERY_PAYLOAD_UNAVAILABLE";
        if(reason.includes("HASH_MISMATCH")||reason.includes("METADATA_MISMATCH")){
          await db.prepare("UPDATE whatsapp_events SET status='RECOVERY_PAYLOAD_HOLD_INTEGRITY' WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD' AND payload_hash=?")
            .bind(marker.provider_event_id,marker.payload_hash).run();
          const related=await db.prepare("SELECT provider_event_id FROM whatsapp_events WHERE payload_hash=? AND provider_event_id LIKE 'message:%' AND status IN ('RECOVERY_SUPPRESSED','RECOVERY_RESUME_PROCESSING')")
            .bind(marker.payload_hash).all<{provider_event_id:string}>();
          for(const item of related.results??[]){
            const inboundId=item.provider_event_id.slice("message:".length);
            await recordInboundLeadOutcome(db,inboundId,"UNRESOLVED_MALFORMED_INBOUND","RECOVERY_PAYLOAD_INTEGRITY_FAILED");
          }
        }
        continue;
      }
      const provider=whatsappProvider(env,"meta",true);
      const inbound=provider.parseInboundEvent(payload).map((event,index)=>({event,index,time:event.providerTimestamp?Date.parse(event.providerTimestamp):Number.NaN}))
        .sort((left,right)=>(Number.isFinite(left.time)?left.time:Number.MAX_SAFE_INTEGER)-(Number.isFinite(right.time)?right.time:Number.MAX_SAFE_INTEGER)||left.index-right.index);
      const seen=new Set<string>();
      for(const {event} of inbound){
        if(processed>=100)break;
        if(seen.has(event.id))continue;
        seen.add(event.id);
        const stored=await db.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=? AND payload_hash=?")
          .bind(`message:${event.id}`,marker.payload_hash).first<{status:string}>();
        if(!stored||!["RECOVERY_SUPPRESSED","RECOVERY_RESUME_PROCESSING","UNRESOLVED_RATE_LIMITED","RETRYABLE_PROVIDER_REJECTION"].includes(stored.status))continue;
        if(rateLimitedRecipients.has(event.from))continue;
        const timestamp=event.providerTimestamp?Date.parse(event.providerTimestamp):Number.NaN;
        if(!Number.isFinite(timestamp)||timestamp>Date.now()+5*60_000){
          await recordInboundLeadOutcome(db,event.id,"UNRESOLVED_MALFORMED_INBOUND","RECOVERY_PROVIDER_TIMESTAMP_INVALID");
          await db.prepare("UPDATE whatsapp_events SET status='UNRESOLVED_PROVIDER_TIMESTAMP_INVALID' WHERE provider_event_id=? AND payload_hash=?")
            .bind(`message:${event.id}`,marker.payload_hash).run();
          processed+=1;
          continue;
        }
        const previous=stored.status==="RECOVERY_RESUME_PROCESSING"?await recoveryResumeAttemptDisposition(db,event.id,now):"REPROCESS";
        if(previous==="ACCEPTED"){
          const accepted=await db.prepare("SELECT provider_message_id FROM outbound_messages WHERE idempotency_key IN (?,?) AND provider_message_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1")
            .bind(`welcome_reply:${event.id}`,`conversation_reply:${event.id}`).first<{provider_message_id:string}>();
          await recordInboundLeadOutcome(db,event.id,"RESPONSE_ACCEPTED","RECOVERY_RESUME_ACCEPTED_EVIDENCE",accepted?.provider_message_id);
          processed+=1;
          continue;
        }
        if(previous==="UNKNOWN_ACCEPTANCE"){
          await recordInboundLeadOutcome(db,event.id,"UNRESOLVED_UNKNOWN_ACCEPTANCE","RECOVERY_RESUME_ACCEPTANCE_UNKNOWN");
          processed+=1;
          continue;
        }
        if(previous==="IN_PROGRESS")continue;
        if(previous==="OUTBOX_PENDING"){
          await recordInboundLeadOutcome(db,event.id,"ELIGIBLE_RESPONSE_ATTEMPTED","RECOVERY_RESUME_DURABLE_OUTBOX_PENDING");
          processed+=1;
          continue;
        }
        if(previous==="TERMINAL_OUTBOX"){
          await recordInboundLeadOutcome(db,event.id,"UNRESOLVED_OUTBOUND_TERMINAL","RECOVERY_RESUME_EXISTING_OUTBOX_TERMINAL");
          processed+=1;
          continue;
        }
        const isolated=recoveryMessagePayload(payload,event.id);
        if(!isolated){
          await recordInboundLeadOutcome(db,event.id,"UNRESOLVED_MALFORMED_INBOUND","RECOVERY_MESSAGE_NOT_ISOLATED");
          processed+=1;
          continue;
        }
        const claim=await db.prepare(`UPDATE whatsapp_events SET status='RECOVERY_RESUME_PROCESSING' WHERE provider_event_id=? AND payload_hash=? AND status IN ('RECOVERY_SUPPRESSED','UNRESOLVED_RATE_LIMITED','RETRYABLE_PROVIDER_REJECTION','RECOVERY_RESUME_PROCESSING')`)
          .bind(`message:${event.id}`,marker.payload_hash).run();
        if(Number(claim.meta?.changes??0)<1)continue;
        const requestBody=toArrayBuffer(new TextEncoder().encode(isolated));
        const headers=new Headers({"content-type":"application/json","x-hub-signature-256":await signRecoveryWebhook(requestBody,env.META_APP_SECRET),"x-gfs-recovery-payload-hash":marker.payload_hash,"x-gfs-recovery-message-id":event.id,"x-gfs-recovery-proof":await createRecoveryResumeProof(env.META_APP_SECRET,marker.payload_hash,event.id),"x-correlation-id":`recovery-${marker.payload_hash.slice(0,20)}`});
        const response=await app.fetch(new Request("https://recovery.internal/webhooks/whatsapp",{method:"POST",headers,body:requestBody}),env,executionContext);
        await reconcileRecoveryResumeInbound(db,event.id);
        if(response.status===429)rateLimitedRecipients.add(event.from);
        processed+=1;
      }
      const pending=await db.prepare(`SELECT COUNT(*) AS count FROM whatsapp_events WHERE payload_hash=? AND provider_event_id LIKE 'message:%'
        AND status IN ('RECOVERY_SUPPRESSED','RECOVERY_RESUME_PROCESSING','UNRESOLVED_RATE_LIMITED','RETRYABLE_PROVIDER_REJECTION')`).bind(marker.payload_hash).first<{count:number}>();
      if(Number(pending?.count??0)===0)await db.prepare("UPDATE whatsapp_events SET status='RECOVERY_PAYLOAD_RESUMED' WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD' AND payload_hash=? AND status='RECOVERY_PAYLOAD_RESUMING'")
        .bind(marker.provider_event_id,marker.payload_hash).run();
    }finally{
      await db.prepare("UPDATE whatsapp_events SET status='RELEASED',created_at=? WHERE provider_event_id=? AND event_type='RECOVERY_RESUME_LOCK' AND status='LOCKED'")
        .bind(now,lockKey).run();
    }
  }
  return processed;
  }finally{
    await db.prepare("UPDATE whatsapp_events SET status='RELEASED',created_at=? WHERE provider_event_id=? AND status='LOCKED'").bind(now,globalLockKey).run();
  }
}

async function recoveryResumeAttemptDisposition(db:D1Database,inboundId:string,now:string):Promise<"REPROCESS"|"ACCEPTED"|"UNKNOWN_ACCEPTANCE"|"IN_PROGRESS"|"OUTBOX_PENDING"|"TERMINAL_OUTBOX">{
  const keys=[`welcome_reply:${inboundId}`,`conversation_reply:${inboundId}`];
  const outbounds=await db.prepare("SELECT idempotency_key,status,provider_message_id,last_error,updated_at FROM outbound_messages WHERE idempotency_key IN (?,?) ORDER BY updated_at DESC")
    .bind(...keys).all<{idempotency_key:string;status:string;provider_message_id:string|null;last_error:string|null;updated_at:string}>();
  if((outbounds.results??[]).some((row)=>Boolean(row.provider_message_id)||["SENT","DELIVERED","READ"].includes(row.status)))return "ACCEPTED";
  if((outbounds.results??[]).some((row)=>row.status==="UNKNOWN_ACCEPTANCE"))return "UNKNOWN_ACCEPTANCE";
  const sending=(outbounds.results??[]).find((row)=>row.status==="SENDING");
  if(sending){
    if(Date.parse(now)-Date.parse(sending.updated_at)<5*60_000)return "IN_PROGRESS";
    await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='RECOVERY_RESUME_STALE_SENDING_UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status='SENDING' AND provider_message_id IS NULL")
      .bind(now,sending.idempotency_key).run();
    return "UNKNOWN_ACCEPTANCE";
  }
  const jobs=await db.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key IN (?,?) ORDER BY created_at DESC").bind(...keys).all<{status:string}>();
  if((jobs.results??[]).some((job)=>job.status==="UNKNOWN_ACCEPTANCE"))return "UNKNOWN_ACCEPTANCE";
  if((jobs.results??[]).some((job)=>job.status==="SENT"))return "ACCEPTED";
  if((jobs.results??[]).some((job)=>["PENDING","QUEUED","RETRY","PROCESSING"].includes(job.status)))return "OUTBOX_PENDING";
  if((jobs.results??[]).some((job)=>job.status==="DEAD_LETTER"||job.status==="PERMANENT_FAILURE"||job.status.startsWith("QUARANTINED_")))return "TERMINAL_OUTBOX";
  return "REPROCESS";
}

function inboundIdFromInitialReplyKey(key: string): string | undefined {
  for(const prefix of ["welcome_reply:","conversation_reply:"]) if(key.startsWith(prefix)) return key.slice(prefix.length)||undefined;
  return undefined;
}

// Task144: true only when the image message certainly did not reach the customer: the media upload failed before any send,
// or Meta refused the send outright (4xx other than the 429 rate limit). Uncertain results are never retried.
function imageFallbackAllowed(reason: string): boolean {
  return /^META_MEDIA_UPLOAD_(RETRYABLE|\d{3})$/.test(reason) || (/^META_MESSAGE_SEND_4\d\d$/.test(reason) && reason !== "META_MESSAGE_SEND_429");
}

function classifyProviderSendFailure(error: unknown): { kind: "RETRYABLE" | "PERMANENT" | "UNKNOWN" | "POLICY"; reason: string } {
  const message = error instanceof Error ? error.message : "META_CONVERSATION_REPLY_FAILED";
  if (["META_MESSAGE_SEND_429", "META_MEDIA_UPLOAD_RETRYABLE", "WHATSAPP_TEST_RETRYABLE_REJECTION"].includes(message)) return { kind: "RETRYABLE", reason: message === "WHATSAPP_TEST_RETRYABLE_REJECTION" ? "META_MESSAGE_SEND_429" : message };
  if (message === "META_MESSAGE_ACCEPTANCE_UNKNOWN" || message === "WHATSAPP_TEST_ACCEPTANCE_UNKNOWN") return { kind: "UNKNOWN", reason: "META_MESSAGE_ACCEPTANCE_UNKNOWN" };
  if (/^META_MESSAGE_SEND_4\d\d$/.test(message) || /^META_MEDIA_UPLOAD_4\d\d$/.test(message) || message === "WHATSAPP_TEST_PROVIDER_REJECTED") return { kind: "PERMANENT", reason: message };
  if (message.startsWith("WHATSAPP_TEST_") || message.startsWith("COEX_")) return { kind: "POLICY", reason: message };
  return { kind: "UNKNOWN", reason: "META_MESSAGE_ACCEPTANCE_UNKNOWN" };
}

function outboxLeadJobStatus(disposition: "RETRYABLE" | "PERMANENT" | "UNKNOWN" | "POLICY"): string {
  return disposition === "RETRYABLE" ? "RETRY" : disposition === "UNKNOWN" ? "UNKNOWN_ACCEPTANCE" : "PERMANENT_FAILURE";
}

async function resetRateLimitedLead(db: D1Database, inboundId: string): Promise<void> {
  await db.prepare("UPDATE whatsapp_events SET status='RECEIVED' WHERE provider_event_id=? AND status='UNRESOLVED_RATE_LIMITED'").bind(`message:${inboundId}`).run();
}

async function reconcileUnaccountedInbound(db: D1Database, events: Array<{ id: string }>): Promise<void> {
  for (const event of events) {
    const stored = await db.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").bind(`message:${event.id}`).first<{ status: string }>();
    if (stored?.status === "RECEIVED") await recordInboundLeadOutcome(db, event.id, "UNRESOLVED_NO_RESPONSE", "NO_RESPONSE_OUTCOME_RECORDED");
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const result = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(result).set(bytes);
  return result;
}

app.use("*", async (c, next) => {
  configureCtwaAttribution(c.env.CTWA_ATTRIBUTION_CAPTURE);
  configureFlowV2(c.env.FLOW_V2);
  const isolatedReadOnlyHealth = c.req.method === "GET" && c.req.path === "/health";
  if (c.env.DEPLOYMENT_STATE === "ISOLATED_WHATSAPP_TEST" && c.req.path !== "/webhooks/whatsapp" && !isolatedReadOnlyHealth) return c.json({ error: "ISOLATED_WHATSAPP_TEST_PATH_ONLY" }, 404);
  if (c.env.WHATSAPP_TEST_MODE === "true" && c.env.DEPLOYMENT_STATE !== "ISOLATED_WHATSAPP_TEST") return c.json({ error: "WHATSAPP_TEST_ISOLATION_REQUIRED" }, 503);
  if (c.env.WHATSAPP_TEST_MODE === "true" && c.req.path !== "/webhooks/whatsapp") return c.json({ error: "ISOLATED_WHATSAPP_TEST_PATH_ONLY" }, 404);
  await next();
});

function isRecoveryMode(env: Env["Bindings"]): boolean {
  // Only omission or an explicit false resumes normal operation.
  return env.RECOVERY_MODE !== undefined && env.RECOVERY_MODE !== "false";
}

app.use("*", async (c, next) => {
  if (isRecoveryMode(c.env) && c.req.method === "POST" && !["/webhooks/whatsapp", "/receipts/ingest"].includes(c.req.path)) {
    c.header("Retry-After", "300");
    return c.json({ error: "RECOVERY_MODE" }, 503);
  }
  await next();
});

function isD1QuotaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\b7500\b|row[- ]read|daily.*limit|quota.*exhaust|too many rows/i.test(message);
}

async function recordWebhookRuntimeObservation(db: D1Database | undefined, version: { id: string } | undefined, correlationId: string, eventCount: number, handledEvents: number, autoReplies: number): Promise<void> {
  if (!db || !version?.id) return;
  try {
    const correlationHash = await customerTransactionReferenceHash(correlationId);
    const now = new Date().toISOString();
    // GFS-DATABASE-PERFORMANCE-001 (Task119): one bounded aggregate row per worker version and hour (id is deterministic), updated in place:
    // no new row or index entry per webhook. created_at stays the first observation, so the entity index is never rewritten.
    const hour = now.slice(0, 13);
    await db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET metadata_json=json_set(metadata_json,'$.eventCount',COALESCE(json_extract(metadata_json,'$.eventCount'),0)+?,'$.handledEvents',COALESCE(json_extract(metadata_json,'$.handledEvents'),0)+?,'$.autoReplies',COALESCE(json_extract(metadata_json,'$.autoReplies'),0)+?,'$.webhooks',COALESCE(json_extract(metadata_json,'$.webhooks'),1)+1,'$.lastAt',?)`)
      .bind(`wrt:${version.id}:${hour}`, "WHATSAPP_WEBHOOK_RUNTIME_OBSERVED", "SYSTEM", "WORKER_VERSION", version.id, correlationHash, JSON.stringify({ workerVersion: version.id, resultCode: "ACCEPTED", eventCount, handledEvents, autoReplies, webhooks: 1, window: `${hour}:00Z`, lastAt: now }), now, eventCount, handledEvents, autoReplies, now).run();
  } catch {
    // Release diagnostics must never alter webhook success or expose request data.
  }
}

app.onError((error, c) => {
  if (isD1QuotaError(error)) return c.json({ error: "D1_QUOTA_EXHAUSTED", message: "D1 is temporarily unavailable. No order confirmation or payment state change was reported; retry after the quota reset." }, 503);
  return c.json({ error: "API_REQUEST_FAILED" }, 500);
});

export async function syncPaymentReminderDeliveryStatuses(db: D1Database, options: { reminders?: boolean; recovery?: boolean } = {}): Promise<void> {
  const reminders = options.reminders ?? true;
  const recovery = options.recovery ?? true;
  if (reminders) await db.prepare(`UPDATE payment_reminder_v2_stages AS s SET
    status=CASE WHEN m.status IN ('DELIVERED','READ') THEN m.status WHEN m.status='FAILED' THEN 'DEAD_LETTER' ELSE s.status END,
    last_error=CASE WHEN m.status='FAILED' THEN COALESCE(m.last_error,'META_DELIVERY_FAILED') ELSE s.last_error END,
    completed_at=CASE WHEN m.status IN ('DELIVERED','READ','FAILED') THEN COALESCE(s.completed_at,m.updated_at) ELSE s.completed_at END,
    updated_at=m.updated_at
    FROM outbound_messages m
    WHERE m.kind='WHATSAPP_PAYMENT_REMINDER' AND m.idempotency_key=s.idempotency_key
      AND m.status IN ('DELIVERED','READ','FAILED')
      AND (s.status<>CASE WHEN m.status IN ('DELIVERED','READ') THEN m.status WHEN m.status='FAILED' THEN 'DEAD_LETTER' ELSE s.status END
        OR (m.status='FAILED' AND COALESCE(s.last_error,'')<>COALESCE(m.last_error,'META_DELIVERY_FAILED')))`).run();
  if (recovery) await db.prepare(`UPDATE payment_choice_recovery_stages AS s SET
    status=CASE WHEN m.status IN ('DELIVERED','READ') THEN m.status WHEN m.status='FAILED' THEN 'FAILED' ELSE s.status END,
    last_error=CASE WHEN m.status='FAILED' THEN COALESCE(m.last_error,'META_DELIVERY_FAILED') ELSE s.last_error END,
    updated_at=m.updated_at
    FROM outbound_messages m
    WHERE m.kind='PAYMENT_CHOICE_RECOVERY' AND m.idempotency_key=s.outbound_idempotency_key
      AND m.status IN ('DELIVERED','READ','FAILED')
      AND (s.status<>CASE WHEN m.status IN ('DELIVERED','READ') THEN m.status WHEN m.status='FAILED' THEN 'FAILED' ELSE s.status END
        OR (m.status='FAILED' AND COALESCE(s.last_error,'')<>COALESCE(m.last_error,'META_DELIVERY_FAILED')))`).run();
}

function base64Url(data: Uint8Array): string { return btoa(String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
function decodeBase64Url(value: string): Uint8Array { const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4); return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)); }
async function createFlowToken(waId: string, inboundId: string, secret: string): Promise<string> { const payload = base64Url(new TextEncoder().encode(JSON.stringify({ waId, inboundId, exp: Date.now() + 60 * 60 * 1000 }))); const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)); return `${payload}.${base64Url(new Uint8Array(signature))}`; }
async function verifyFlowToken(token: string, secret: string): Promise<string | null> { const [payload, signature] = token.split("."); if (!payload || !signature) return null; try { const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]); if (!(await crypto.subtle.verify("HMAC", key, decodeBase64Url(signature), new TextEncoder().encode(payload)))) return null; const data = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as { waId?: string; exp?: number }; return typeof data.waId === "string" && typeof data.exp === "number" && data.exp > Date.now() ? data.waId : null; } catch { return null; } }

type CodQuoteSnapshot = { baseAmountPkr: number; feePkr: number; totalPkr: number; policyRevision: string; collectionPolicyHash: string | null; remittancePolicyHash: string | null };
type ConversationData = { flowInvitedAt?: string; recoveryRepliedAt?: string; flowV2?: boolean; codReviewDisclosure?: CodFallbackDisclosure; codFallbackDisclosure?: CodFallbackDisclosure; language?: "en" | "ur"; freeMessagingEvidence?: unknown; fullName?: string; deliveryAddress?: string; nearbyPlace?: string; city?: string; contactNumber?: string; province?: string; provinceGroup?: { feePkr: number; provinces: string[] }; provinceClarify?: string[]; provinceCorrectedFrom?: string; fertilizerSelected?: boolean; checkoutId?: string; intentId?: string; orderId?: string; orderNumber?: string; amountPkr?: number; paymentUnavailable?: boolean; codQuote?: CodQuoteSnapshot; cancellationFeedback?: CancellationFeedbackState };
const LANGUAGE_SELECTION_PROMPT = "Choose your language / اپنی زبان منتخب کریں";
// GFS-UNIFIED-CUSTOMER-FLOW-001: one welcome for every entry to language selection (new, returning, expired, cancelled, queued first reply).
async function welcomeLanguagePrompt(db: D1Database): Promise<string> {
  try {
    const [en, ur] = await Promise.all([publishedWhatsAppContent(db, "WELCOME", "en"), publishedWhatsAppContent(db, "WELCOME", "ur")]);
    const english = en?.text?.trim();
    const urdu = ur?.text?.trim();
    // Without both published texts the neutral prompt is used, so a missing version never sends an empty message.
    if (!english || !urdu) return formatNeutralLanguagePrompt();
    return `${formatWhatsAppText(english, "en")}\n\n${formatWhatsAppText(urdu, "ur")}`;
  } catch {
    return formatNeutralLanguagePrompt();
  }
}

// FLOW_V2 first message: the published Urdu offer itself (with its delivery-fee terms) plus the English route.
async function flowV2Prompt(db: D1Database): Promise<string> {
  const offer = (await publishedWhatsAppContent(db, "OFFER", "ur").catch(() => undefined))?.text?.trim();
  if (!offer) return welcomeLanguagePrompt(db);
  return `${formatWhatsAppText(offer, "ur")}\n\nFor English, tap "English".`;
}

type PendingCancellationEvent = { id: string; conversationId: string; maskedRef: string; stage: CancellationStage; language: "en" | "ur" | "UNKNOWN"; providerEventId: string; occurredAt: string };
type PendingCancellationFeedback = { cancellationEventId: string; eventType: "REASON" | "SUGGESTION" | "SKIPPED" | "OUTCOME" | "RESTARTED"; reasonCode?: CancellationReasonCode; suggestion?: string; recoveryCode?: string; responseOutcome: "REASON_SELECTED" | "FEEDBACK_SKIPPED" | "SUGGESTION_REQUESTED" | "SUGGESTION_PROVIDED" | "SUGGESTION_SKIPPED" | "RESTARTED"; providerEventId: string; occurredAt: string; suggestionExpiresAt?: string };

function cancellationConfirmation(locale: "en" | "ur", stage: CancellationStage, cancelledOrder?: string): string {
  // An order that already exists is named as cancelled; it is never described as not created.
  if (cancelledOrder !== undefined) return locale === "ur" ? `آپ کا غیر ادا شدہ آرڈر ${cancelledOrder} منسوخ کر دیا گیا ہے۔ کوئی ادائیگی درج نہیں ہوئی۔` : `Your unpaid order ${cancelledOrder} has been cancelled. No payment was recorded.`;
  if (locale === "ur") return stage === "OFFER" ? "آفر منسوخ کر دی گئی ہے۔ کوئی آرڈر یا ادائیگی نہیں بنائی گئی۔" : "غیر جمع شدہ آرڈر منسوخ کر دیا گیا ہے۔ کوئی آرڈر یا ادائیگی نہیں بنائی گئی۔";
  return stage === "OFFER" ? "The offer is cancelled. No order or payment was created." : "The unsubmitted order is cancelled. No order or payment was created.";
}

function cancellationReasonPrompt(locale: "en" | "ur"): string {
  if (String(locale) === "ur") return "اگر چاہیں تو بہتری کے لیے ایک وجہ بتا دیں۔ یہ اختیاری ہے؛ آپ اسے چھوڑ سکتے ہیں یا کسی بھی وقت START لکھ سکتے ہیں۔";
  return locale === "ur" ? "اگر چاہیں تو بہتری کے لیے ایک وجہ بتا دیں۔ یہ اختیاری ہے؛ آپ اسے چھوڑ سکتے ہیں یا کسی بھی وقت START لکھ سکتے ہیں۔" : "Optionally tell us one reason so we can improve. You may skip this or reply START at any time.";
}

function cancellationSuggestionPrompt(locale: "en" | "ur", recovery?: string): string {
  if (String(locale) === "ur") return recovery ? `${recovery}\n\nاگر چاہیں تو 300 حروف تک ایک تجویز بھی دے سکتے ہیں۔` : "اگر چاہیں تو 300 حروف تک ایک تجویز بھی دے سکتے ہیں۔";
  const prompt = locale === "ur" ? "اگر چاہیں تو 300 حروف تک ایک تجویز بھی دے سکتے ہیں۔" : "You may also share an optional suggestion of up to 300 characters.";
  return recovery ? `${recovery}\n\n${prompt}` : prompt;
}

function cancellationFeedbackComplete(locale: "en" | "ur"): string {
  if (String(locale) === "ur") return "شکریہ۔ آپ کی منسوخی برقرار ہے۔ دوبارہ شروع کرنے کے لیے جب چاہیں START لکھیں۔";
  return locale === "ur" ? "شکریہ۔ آپ کی منسوخی برقرار ہے۔ دوبارہ شروع کرنے کے لیے جب چاہیں START لکھیں۔" : "Thank you. Your cancellation remains effective. Reply START whenever you want to begin again.";
}

function isControlledCodTester(waId: string, configuredTester: string | undefined): boolean {
  const normalizedInbound = normalizeWhatsAppWaId(waId);
  const normalizedConfigured = normalizeWhatsAppWaId(configuredTester ?? "");
  return Boolean(normalizedInbound && normalizedConfigured && normalizedInbound === normalizedConfigured);
}

function isCodAdmitted(waId: string, enabled: boolean, rolloutMode: string | undefined, configuredTester: string | undefined): boolean {
  if (!enabled) return false;
  const mode = rolloutMode?.trim().toUpperCase();
  if (mode === "PUBLIC") return true;
  if (mode === "TESTER_ONLY") return isControlledCodTester(waId, configuredTester);
  return false;
}

function codTestHoldForAdmission(rolloutMode: string | undefined): 0 | 1 | undefined {
  const mode = rolloutMode?.trim().toUpperCase();
  if (mode === "PUBLIC") return 0;
  if (mode === "TESTER_ONLY") return 1;
  return undefined;
}

type ConversationReplyOptions = { audio?: OutboundAudio; buttons?: InteractiveButton[]; list?: { buttonText: string; rows: Array<{ id: string; title: string; description?: string }> }; image?: OutboundImage; flow?: { id: string; token: string; cta?: string }; /** Task144: complete text sent instead of the image message only when the image was never delivered (upload failed or Meta definitively rejected it). */ imageFallbackBody?: string };
type ConversationOutboundAssociation = { orderId?: string; customerId?: string; kind?: string; intentId?: string; locale?: "en" | "ur"; events?: Queue; reactiveBudget?: ReactiveResponseBudgetSettings; proactive?: boolean; useAllowance?: boolean;
  /** A message about the customer's own order: its window is the chat's latest inbound, whichever that is. */ orderMessage?: boolean };

const LOCALE_FALLBACKS: Partial<Record<WhatsAppTemplateKey, { en: string; ur: string }>> = {
  WELCOME: { en: "Welcome to Get Free Seeds! Tap below to begin your order.", ur: "گٹ فری سیڈز میں خوش آمدید! آرڈر شروع کرنے کے لیے نیچے دبائیں۔" },
  OFFER: { en: "Choose whether to continue your free seed order or cancel this unsubmitted request.", ur: "فری بیجوں کا غیر جمع شدہ آرڈر جاری رکھنے یا منسوخ کرنے کا انتخاب کریں۔" },
  FERTILIZER: { en: "Would you like to add Micro Nutrients Fertilizer, or continue with seeds only?", ur: "کیا آپ مائیکرو نیوٹرینٹس کھاد شامل کرنا چاہتے ہیں یا صرف بیج جاری رکھنا چاہتے ہیں؟" },
  PROVINCE_DELIVERY: { en: "Choose your province for delivery.", ur: "ڈیلیوری کے لیے اپنا صوبہ منتخب کریں۔" },
  FIELD_FULL_NAME: { en: "Please reply with your full name.", ur: "براہ کرم اپنا پورا نام لکھیں۔" },
  FIELD_DELIVERY_ADDRESS: { en: "Please reply with your complete delivery address.", ur: "براہ کرم مکمل ڈیلیوری پتہ لکھیں۔" },
  FIELD_NEARBY_PLACE: { en: "Please reply with a nearby famous place.", ur: "براہ کرم قریبی مشہور جگہ لکھیں۔" },
  FIELD_CITY: { en: "Please reply with your city.", ur: "براہ کرم اپنا شہر لکھیں۔" },
  FIELD_CONTACT_NUMBER: { en: "Please reply with your contact number.", ur: "براہ کرم اپنا رابطہ نمبر لکھیں۔" },
  VALIDATION: { en: "Please choose one of the listed options.", ur: "براہ کرم دیے گئے اختیارات میں سے انتخاب کریں۔" },
  REVIEW: {
    en: "🛒 *Order Summary*\n\n______________________________\n\n{orderSummaryItems}\n\nDelivery Fee: Rs.{deliveryFee}\n\n______________________________\n\n*Order Total: Rs.{orderTotal}*\n\n=====================\n\nPlease select your payment method below to continue.",
    ur: "🛒 *آرڈر کا خلاصہ*\n\n______________________________\n\n{orderSummaryItems}\n\nڈیلیوری فیس: {deliveryFee} روپے\n\n______________________________\n\n*کل آرڈر: {orderTotal} روپے*\n\n=====================\n\nجاری رکھنے کے لیے نیچے ادائیگی کا طریقہ منتخب کریں۔"
  },
  CONFIRMATION: { en: "✅ *Your Order Has Been Received!*\n\n____________________________\n\nOrder: {orderNumber}\n*Total Payable: Rs.{totalPkr}*\n\n____________________________\n\nPlease choose your payment method:\nAdvance Payment or Cash on Delivery (COD).\n\n*Note:* *COD orders include an additional Rs.{codFee} Cash Collection Fee.*", ur: "✅ *آپ کا آرڈر موصول ہو گیا ہے!*\n\n____________________________\n\nآرڈر نمبر: {orderNumber}\n*کل قابلِ ادائیگی رقم: Rs.{totalPkr}*\n\n____________________________\n\nبراہِ کرم ادائیگی کا طریقہ منتخب کریں:\nایڈوانس ادائیگی یا کیش آن ڈیلیوری (COD)۔\n\n*نوٹ:* *کیش آن ڈیلیوری پر اضافی Rs.{codFee} کیش کلیکشن فیس لاگو ہوگی۔*" },
  ORDER_STATUS: { en: "Use Check Order to see the current order and payment status.", ur: "موجودہ آرڈر اور ادائیگی کی حالت دیکھنے کے لیے آرڈر چیک کریں۔" },
  SUPPORT: { en: "Reply START to begin, STATUS to check an order, or CANCEL to stop the current order entry.", ur: "شروع کرنے کے لیے START، آرڈر دیکھنے کے لیے STATUS، یا روکنے کے لیے CANCEL لکھیں۔" },
  PAYMENT: { en: "Your order details have been saved. To process order {orderNumber} for Rs.{amount}, please choose Advance Payment or Cash on Delivery below.{codFee}", ur: "آپ کے آرڈر کی تفصیل محفوظ کر لی گئی ہے۔ آرڈر {orderNumber} کے لیے {amount} روپے ادا کرنے کے لیے ایڈوانس ادائیگی یا کیش آن ڈیلیوری منتخب کریں۔{codFee}" },
  RECEIPT: { en: "Receipt received for order {orderNumber}. Reply with the transaction/reference ID shown in your payment app. This is not payment confirmation; Garden Shop will verify actual account credit. Payment remains under Admin review.", ur: "آرڈر {orderNumber} کی رسید موصول ہوئی۔ اپنی ادائیگی کی ایپ میں دکھایا گیا ٹرانزیکشن/حوالہ نمبر جواب میں بھیجیں۔ یہ ادائیگی کی تصدیق نہیں؛ گارڈن شاپ اکاؤنٹ میں اصل رقم کی تصدیق کرے گا۔ ادائیگی ایڈمن کے جائزے میں رہے گی۔" }
};

async function contentFor(db: D1Database, key: WhatsAppTemplateKey, fallback: string, values: { orderNumber?: string; amount?: string | number; totalPkr?: string | number; province?: string; paymentMethod?: string; recipientName?: string; tillId?: string; orderSummaryItems?: string; deliveryFee?: string | number; orderTotal?: string | number; codFee?: string | number } = {}, sessionKey?: string, locale: "en" | "ur" = "en") {
  // Text and labels only. The reply image is chosen once, by contentImageFor, so it is not looked up twice.
  const content = await publishedWhatsAppContent(db, key, locale);
  const localizedFallback = LOCALE_FALLBACKS[key]?.[locale] ?? fallback;
  const confirmationTemplate = key === "CONFIRMATION" && (!content?.text.includes("{codFee}") || !content?.text.includes("{orderNumber}") || !content?.text.includes("{totalPkr}") || content.text.includes("{orderSummaryItems}") || content.text.includes("{deliveryFee}") || content.text.includes("{orderTotal}"))
    ? localizedFallback
    : content?.text ?? localizedFallback;
  const codAvailable = values.codFee !== undefined && values.codFee !== null && String(values.codFee).trim() !== "";
  const codSafeTemplate = key === "CONFIRMATION" && !codAvailable
    ? confirmationTemplate.split(/\r?\n/).map((line) => {
      if (line.includes("Advance Payment or Cash on Delivery (COD).")) return line.replace("Advance Payment or Cash on Delivery (COD).", "Advance Payment.");
      if (line.includes("پیشگی ادائیگی یا کیش آن ڈیلیوری (COD)۔")) return line.replace("پیشگی ادائیگی یا کیش آن ڈیلیوری (COD)۔", "صرف ایڈوانس ادائیگی۔");
      if (line.includes("{codFee}") || line.includes("COD orders include") || line.includes("کیش آن ڈیلیوری پر اضافی")) return null;
      return line;
    }).filter((line): line is string => line !== null).join("\n")
    : confirmationTemplate;
  const renderedText = renderWhatsAppContent(codSafeTemplate, values);
  // REVIEW wording comes only from the published registry (GFS-APPROVED-CONTENT-001).
  let reviewText = renderedText;
  if (key === "FERTILIZER") {
    const fertilizer = await db.prepare("SELECT price_pkr FROM products WHERE code='MICRO_NUTRIENTS_FERTILIZER' AND enabled=1").first<{ price_pkr: number }>();
    const buyer = sessionKey?.startsWith("CHAT:") ? sessionKey.slice(5) : undefined;
    if (fertilizer) reviewText = alignFertilizerPrice(renderedText, await honouredFertilizerPrice(db, buyer, Number(fertilizer.price_pkr)));
  }
  return {
    text: reviewText,
    buttonLabel: content?.buttonLabel,
    listButtonLabel: content?.listButtonLabel,
    listDescription: content?.listDescription,
    actionLabels: content?.actionLabels
  };
}

async function completeEnabledPaymentMethods(db: D1Database, locale: "en" | "ur" = "en") {
  const methods = await db.prepare("SELECT pm.* FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND TRIM(qa.independent_evidence_ref)<>'' WHERE pm.enabled=1 AND pm.qr_owner_verified=1 ORDER BY pm.sort_order, pm.method").all();
  return (methods.results ?? []).map((row) => normalizePaymentMethodRow(row as Record<string, unknown>)).filter((method) => method.qrOwnerVerified && isPaymentMethodComplete(method) && isPaymentMethodLocaleComplete(method, locale));
}

function paymentMethodFromAction(value: string): PaymentMethod | undefined {
  const method = value.startsWith("PAY_") ? value.slice("PAY_".length) : value;
  return PaymentMethod.safeParse(method).data;
}

function paymentActionId(method: PaymentMethod): string {
  return `PAY_${method}`;
}

/** Approved direct Advance button titles (Meta limit 20 characters); other methods keep their published label. */
function advanceMethodButtonTitle(actionId: string, locale: "en" | "ur", fallback: string): string {
  const titles: Record<string, [string, string]> = { PAY_JAZZCASH: ["JazzCash", "جاز کیش"], PAY_EASYPAISA: ["Easypaisa", "ایزی پیسہ"], PAY_BANK_TRANSFER: ["Bank Transfer", "بینک ٹرانسفر"] };
  const pair = titles[actionId];
  return pair ? pair[locale === "ur" ? 1 : 0] : fallback;
}

function paymentActionTitle(payment: Awaited<ReturnType<typeof contentFor>>, method: ReturnType<typeof normalizePaymentMethodRow>): string {
  return (payment.actionLabels as Record<string, string> | undefined)?.[paymentActionId(method.method)] ?? method.displayName;
}

function guidedFieldIsValid(state: string, value: string): boolean {
  const length = value.trim().length;
  if (state === "FULL_NAME") return length >= 2 && length <= 120;
  if (state === "ADDRESS") return length >= 5 && length <= 500;
  if (state === "NEARBY" || state === "CITY") return length >= 2 && length <= 160;
  if (state === "CONTACT") return normalizeMobileContactNumber(value) !== undefined;
  return true;
}

function comparableDigits(value: string | undefined): string {
  return (value ?? "").replace(/\D/g, "").replace(/^00/, "");
}

async function recoverPendingGuidedOrder(db: D1Database, waId: string, data: ConversationData): Promise<{ customerId: string; leadId: string; orderId: string; orderNumber: string; duplicate: true } | undefined> {
  const normalizedWaId = normalizeWhatsAppWaId(waId);
  if (!normalizedWaId || !data.fullName || !data.deliveryAddress || !data.nearbyPlace || !data.city || !data.contactNumber || !data.province) return undefined;
  const row = await db.prepare(`SELECT o.id AS order_id,o.order_number,o.total_payable,o.province,o.fertilizer_selected,
      c.id AS customer_id,c.full_name,c.delivery_address,c.nearby_place,c.city,c.contact_number,
      l.id AS lead_id
    FROM orders o JOIN customers c ON c.id=o.customer_id JOIN leads l ON l.order_id=o.id
    JOIN payments p ON p.order_id=o.id
    WHERE (c.wa_id IN (?,?) OR c.normalized_whatsapp_number=? OR c.whatsapp_number=? )
      AND o.state='DETAILS_COMPLETED' AND o.payment_status='PENDING'
      AND p.method IS NULL AND p.review_state='PENDING' AND p.approved_amount IS NULL
      AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)
      AND o.created_at >= datetime('now','-30 minutes')
    ORDER BY o.created_at DESC,o.id DESC LIMIT 1`).bind(normalizedWaId, `+${normalizedWaId}`, `+${normalizedWaId}`, normalizedWaId).first<Record<string, unknown>>();
  if (!row || String(row.full_name).trim() !== data.fullName.trim() || String(row.delivery_address).trim() !== data.deliveryAddress.trim() || String(row.nearby_place).trim() !== data.nearbyPlace.trim() || String(row.city).trim() !== data.city.trim() || comparableDigits(String(row.contact_number)) !== comparableDigits(data.contactNumber) || String(row.province) !== data.province || Number(row.fertilizer_selected) !== (data.fertilizerSelected ? 1 : 0)) return undefined;
  const quote = await quoteOrder(db, { productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: data.province, fertilizerSelected: data.fertilizerSelected ?? false }, { waId: normalizedWaId });
  if (Number(row.total_payable) !== quote.totalPayablePkr) return undefined;
  return { customerId: String(row.customer_id), leadId: String(row.lead_id), orderId: String(row.order_id), orderNumber: String(row.order_number), duplicate: true };
}

function webhookPhoneNumberIds(payload: unknown): string[] {
  const root = payload && typeof payload === "object" ? payload as { entry?: Array<{ changes?: Array<{ value?: { metadata?: { phone_number_id?: unknown } } }> }> } : {};
  return (root.entry ?? []).flatMap((entry) => (entry.changes ?? []).map((change) => change.value?.metadata?.phone_number_id).map((id) => typeof id === "string" ? id.trim() : ""));
}

async function paymentCopyForOrder(db: D1Database, orderId: string | undefined, field: "payment_help_copy" | "status_copy", locale: "en" | "ur"): Promise<string | undefined> {
  if (!orderId) return undefined;
  const localizedField = locale === "ur" ? `${field}_ur` : field;
  const row = await db.prepare(`SELECT pm.${localizedField} AS copy FROM payments p JOIN payment_methods pm ON pm.method=p.method WHERE p.order_id=?`).bind(orderId).first<{ copy: string | null }>();
  return row?.copy?.trim() || undefined;
}

// GFS-VISUAL-CHECKOUT-001: server-rendered header for OFFER, ORDER SUMMARY and PAYMENT OPTIONS. Off unless VISUAL_CHECKOUT_ENABLED="true";
// any failure returns undefined and the approved registry image/text and native buttons are sent unchanged.
// VISUAL_CHECKOUT_ENABLED: "true" = every customer; "TESTER_ONLY" = only the configured tester (COD_TESTER_WA_ID); anything else = off.
let visualCheckoutMode: "OFF" | "TESTER_ONLY" | "PUBLIC" = "OFF";
// GFS-DELIVERY-BUTTONS-001 (Task143): set per webhook event from PROVINCE_BUTTONS_ENABLED; off keeps the existing province list.
let provinceButtonsMode: "OFF" | "TESTER_ONLY" | "PUBLIC" = "OFF";
// GFS-FLOW-002: set per request from the environment; off unless switched on.
const NATIVE_FLOW_INVITE_QUIET_MS = 5 * 60 * 1000;
// At most one "we did not understand that" reply per chat in this period; valid input is never delayed.
const RECOVERY_REPLY_QUIET_MS = 5 * 60 * 1000;
// Owner (2026-12-31): once the order is placed, an "Ok", a thank-you, a question, a voice note or a sticker gets no
// automatic prompt. It stays in the Admin waiting list for staff. START, status words, buttons and receipts still work.
const ORDER_PLACED_STATES = ["COD_PENDING", "PAYMENT_REVIEW", "COMPLETE"];
const ORDER_PLACED_SILENCE = "ORDER_PLACED_NO_BOT_REPLY";
let nativeFlow: NativeFlowSettings = nativeFlowSettings({});
/** GFS-COEX-VOICE-PILOT-001: off unless switched on for testers or for the second number. */
let voicePilot: (waId: string) => Promise<boolean> = async () => false;
type BankQuestion = { event: { id: string; from: string }; provider: ReturnType<typeof createWhatsAppProvider>; question: Pick<ResponseInput, "state" | "language" | "text" | "download"> };
let answerBank: (input: BankQuestion) => Promise<ResponseOutcome> = async () => "PASS";
const PROVINCE_CLARIFY_TEXT = { en: "Please choose your province so we can deliver your parcel correctly.", ur: "درست ڈیلیوری کے لیے براہ کرم اپنا صوبہ منتخب کریں۔" } as const;
async function visualCheckoutHeader(db: D1Database, locale: "en" | "ur", screen: "OFFER" | "SUMMARY" | "PAYMENT", input: { province?: string; fertilizerSelected?: boolean; advancePkr?: number; codPkr?: number; codFeePkr?: number }): Promise<OutboundImage | undefined> {
  try {
    let card: CheckoutCard;
    if (screen === "OFFER") {
      const fee = await db.prepare("SELECT MIN(delivery_fee_pkr) AS fee FROM province_delivery_rates WHERE enabled=1").first<{ fee: number | null }>();
      if (!fee || fee.fee === null || !(Number(fee.fee) >= 0)) return undefined;
      const methods = (await completeEnabledPaymentMethods(db, locale)).map((method) => method.method as string).filter((method): method is VisualMethod => ["JAZZCASH", "EASYPAISA", "BANK_TRANSFER"].includes(method));
      card = { screen, locale, startingDeliveryFeePkr: Number(fee.fee), methods };
    } else if (screen === "SUMMARY") {
      const quote = await quoteOrder(db, { productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: input.province ?? "", fertilizerSelected: input.fertilizerSelected ?? false });
      const product = quote.items.find((item) => item.type === "PRODUCT");
      card = { screen, locale, freePacks: Number(product?.quantity ?? 5), extras: quote.items.filter((item) => item.type === "FERTILIZER").map((item) => ({ name: locale === "ur" ? "مائیکرو نیوٹرینٹس فرٹیلائزر" : "Micronutrients Fertilizer", amountPkr: item.lineTotalPkr })), deliveryFeePkr: quote.deliveryFeePkr, totalPkr: quote.totalPayablePkr };
    } else {
      if (!Number.isInteger(input.advancePkr) || !Number.isInteger(input.codPkr) || !Number.isInteger(input.codFeePkr)) return undefined;
      card = { screen, locale, advancePkr: input.advancePkr!, codPkr: input.codPkr!, codFeePkr: input.codFeePkr! };
    }
    if (!labelRendererPrepared()) await prepareLabelRenderer((await import("@resvg/resvg-wasm/index_bg.wasm")).default as unknown as WebAssembly.Module);
    return await checkoutHeaderImage(card);
  } catch {
    return undefined;
  }
}

async function contentImageFor(db: D1Database, bucket: R2Bucket, key: WhatsAppTemplateKey, sessionKey: string): Promise<OutboundImage | undefined> {
  try {
    const selected = await selectPublishedWhatsAppContentMedia(db, key, sessionKey);
    if (!selected) return undefined;
    const object = await bucket.get(selected.r2Key);
    if (!object) {
      logWhatsAppContentMediaError(key, new Error("WHATSAPP_CONTENT_MEDIA_OBJECT_MISSING"));
      return undefined;
    }
    return { body: await object.arrayBuffer(), mimeType: selected.mimeType, filename: `${key.toLowerCase()}.${selected.mimeType === "image/png" ? "png" : "jpg"}` };
  } catch (error) {
    logWhatsAppContentMediaError(key, error);
    return undefined;
  }
}

export function guidedReplyMediaKey(normalized: string, state: string, nextState: string): WhatsAppTemplateKey | undefined {
  if (normalized === "CANCEL" || (nextState === "LANGUAGE" && state !== "LANGUAGE")) return "WELCOME";
  if (/^(STATUS|CHECK_ORDER)$/i.test(normalized)) return "ORDER_STATUS";
  if (/^(HELP|SUPPORT)$/i.test(normalized)) return "SUPPORT";
  if (normalized === "PAYMENT_HELP") return "PAYMENT";
  if (["PRODUCT", "PROVINCE", "FERTILIZER"].includes(state) && nextState === state) return "VALIDATION";
  if (state === "NEW" && normalized === "GET_FREE_PACKS") return "OFFER";
  if (state === "PAYMENT_METHOD" || nextState === "PAYMENT_PENDING") return "PAYMENT";
  if (state === "REVIEW" && nextState === "PAYMENT_METHOD") return "CONFIRMATION";
  const nextStateTemplate: Partial<Record<string, WhatsAppTemplateKey>> = { OFFER: "OFFER", FERTILIZER: "FERTILIZER", PROVINCE: "PROVINCE_DELIVERY", FULL_NAME: "FIELD_FULL_NAME", ADDRESS: "FIELD_DELIVERY_ADDRESS", NEARBY: "FIELD_NEARBY_PLACE", CITY: "FIELD_CITY", CONTACT: "FIELD_CONTACT_NUMBER", REVIEW: "REVIEW", COMPLETE: "CONFIRMATION" };
  return nextStateTemplate[nextState];
}

function paymentChoiceMessage(locale: "en" | "ur", orderNumber: string, advanceTotal: number, codFee: number, includeCod = true): string {
  // One approved layout for every payment screen (GFS-PAYMENT-MESSAGE-DESIGN-001); this path never discloses COD fallback.
  return orderIntentPaymentMessage(locale, orderNumber, advanceTotal, includeCod ? advanceTotal + codFee : undefined, codFee, false);
}

function paymentChoiceButtonTitles(locale: "en" | "ur", advanceTotal: number, codTotal: number): { advance: string; cod: string } {
  const titles = locale === "ur"
    ? { advance: `ایڈوانس ${advanceTotal} روپے`, cod: `COD ${codTotal} روپے` }
    : { advance: `Pay Advance Rs.${advanceTotal}`, cod: `Pay COD Rs.${codTotal}` };
  if (titles.advance.length > 20 || titles.cod.length > 20) throw new Error("PAYMENT_CHOICE_BUTTON_TITLE_TOO_LONG");
  return titles;
}

async function linkOrderIntentPresentation(db: D1Database, intentId: string, providerMessageId: string): Promise<void> {
  await db.prepare(`UPDATE order_confirmation_intents SET presentation_message_id=COALESCE(presentation_message_id,?),updated_at=?
    WHERE intent_id=? AND workflow_version=? AND presentation_message_id IS NULL AND state NOT IN ('EXPIRED','CANCELLED','PRESENTATION_FAILED')`).bind(providerMessageId, new Date().toISOString(), intentId, ORDER_INTENT_VERSION).run();
  await anchorOrderIntentOnDelivery(db, intentId, providerMessageId);
  await db.prepare("DELETE FROM whatsapp_delivery_receipts WHERE provider_message_id=? AND EXISTS(SELECT 1 FROM order_confirmation_intents WHERE intent_id=? AND presented_at IS NOT NULL)").bind(providerMessageId,intentId).run();
}

async function evaluateConversationFreeMessage(db: D1Database, waId: string, localeHint?: "en" | "ur", now = new Date(), allowFepOpeningResponse = false, allowFepOpeningResponseRetry = false, fepOpeningResponseKeyHash?: string, recipientWaId = waId, allowTesterFreeTier = false): Promise<FreeMessagingDecision> {
  return evaluateStoredFreeWhatsAppOutbound(db,waId,localeHint,now,{allowFepOpeningResponse,allowFepOpeningResponseRetry,fepOpeningResponseKeyHash,allowTesterFreeTier},recipientWaId);
}

async function hashSourceEvidence(value:string):Promise<string>{
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));
  return [...digest].map((byte)=>byte.toString(16).padStart(2,"0")).join("");
}

const UNSUPPORTED_GUIDANCE = "UNSUPPORTED_INPUT_GUIDANCE";
// Several stickers or clips in a row get one answer.
const UNSUPPORTED_GUIDANCE_QUIET_MS = 5 * 60 * 1000;
const unsupportedGuidanceText = (locale: "en" | "ur", paymentExpected: boolean) => locale === "ur"
  ? `معذرت، ہم یہاں وائس میسج، ویڈیو، اسٹیکر، لوکیشن یا کانٹیکٹ نہیں پڑھ سکتے۔ براہ کرم اپنا جواب لکھ کر بھیجیں، یا اوپر والے پیغام کا بٹن دبائیں۔${paymentExpected ? "\nادائیگی کا ثبوت تصویر (JPG یا PNG) یا PDF کی صورت میں بھیجیں۔" : ""}`
  : `Sorry, we cannot read voice messages, videos, stickers, locations or contacts here. Please type your answer, or tap a button in the message above.${paymentExpected ? "\nSend proof of payment as a photo or screenshot (JPG or PNG), or a PDF." : ""}`;

const VOICE_GUIDANCE = { en: "Please type your message or select an available option.", ur: "براہ کرم اپنا پیغام لکھیں یا دستیاب آپشن منتخب کریں۔" } as const;

const VOICE_KIND = "VOICE_REMINDER";

/** GFS-COEX-VOICE-PILOT-001: both parts leave through the guarded free-only sender; no paid budget is ever passed. */
function voicePorts(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, to: string, inboundId: string, proactive: boolean, settings: NativeFlowSettings, useAllowance = false): VoicePorts {
  const association: ConversationOutboundAssociation = { kind: VOICE_KIND, locale: "ur", proactive, useAllowance };
  return {
    bucket,
    sendAudio: async (audio, key) => (await sendConversationReply(db, provider, to, inboundId, "", { audio }, key, association)).sent,
    // The same language-choosing form as the one-button invitation. Opening it stops the reminders.
    sendForm: async (key) => {
      if (!nativeFlowAdmits(settings, to) || !await nativeFlowCatalogReady(db)) return false;
      const channel = await activeChannel(db, to).catch(() => "PRIMARY" as const);
      const id = settings.ids[channel].both;
      if (!id) return false;
      const token = await createNativeFlowDraft(db, to, "ur", channel, new Date(), true);
      const sent = (await sendConversationReply(db, provider, to, inboundId, VOICE_FORM.body, { flow: { id, token, cta: VOICE_FORM.cta } }, key, association)).sent;
      if (sent) await recordFlowInvitation(db, { tokenHash: await nativeFlowTokenHash(token), source: "REMINDER", waId: to, test: false, outboundKey: key, inboundEventHash: await hashSourceEvidence(inboundId) });
      return sent;
    },
    sendControl: async (key) => (await sendConversationReply(db, provider, to, inboundId, VOICE_CONTROL.body, { buttons: VOICE_CONTROL.buttons.map((button) => ({ ...button })) }, key, association)).sent
  };
}

/** GFS-INTELLIGENT-RESPONSE-LOCK-001: approved bank content only, through the same guarded free-only sender. */
async function answerQuestion(env: Env["Bindings"], { event, provider, question }: BankQuestion): Promise<ResponseOutcome> {
  const db = env.DB, bucket = env.RECEIPTS;
  if (!db || !bucket || !await responseBankAdmits(env, db, event.from, () => activeChannel(db, event.from))) return "PASS";
  const settings = nativeFlowSettings(env);
  const send = async (body: string, options: ConversationReplyOptions, language: "en" | "ur", key: string) => (await sendConversationReply(db, provider, event.from, event.id, body, options, key, { kind: RESPONSE_KIND, locale: language })).sent;
  const sendForm = async (body: string, language: "en" | "ur", key: string): Promise<boolean> => {
    const channel = await activeChannel(db, event.from).catch(() => "PRIMARY" as const), ids = settings.ids[channel], own = ids[language], id = own ?? ids.both;
    if (!id) return false;
    const token = await createNativeFlowDraft(db, event.from, language, channel, new Date(), !own);
    if (!await send(body, { flow: { id, token, cta: language === "ur" ? "آرڈر کریں" : "Order Now" } }, language, key)) return false;
    await recordFlowInvitation(db, { tokenHash: await nativeFlowTokenHash(token), source: "DIRECT", waId: event.from, test: Boolean(env.COD_TESTER_WA_ID) && env.COD_TESTER_WA_ID!.replace(/\D/g, "") === event.from.replace(/\D/g, ""), outboundKey: key, inboundEventHash: await hashSourceEvidence(event.id) });
    await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(COALESCE(state_data,'{}'),'$.flowInvitedAt',?) WHERE wa_id=?").bind(new Date().toISOString(), event.from).run();
    return true;
  };
  return answerFromBank(env, db, { inboundId: event.id, waId: event.from, ...question }, {
    bucket,
    humanOwned: () => humanOwned(env, event.from, new Date().toISOString()),
    formReady: async () => nativeFlowAdmits(settings, event.from) && await nativeFlowCatalogReady(db),
    sendText: (body, language, key, withForm) => withForm ? sendForm(body, language, key) : send(body, {}, language, key),
    sendAudio: (audio, language, key) => send("", { audio }, language, key),
    sendForm: (language, key) => sendForm(language === "ur" ? "👇 نیچے بٹن دبائیں 👇" : "👇 Tap the button below 👇", language, key)
  });
}

/** True when the pilot has dealt with this message; otherwise the ordinary reply continues unchanged. */
async function voiceTurn(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, event: { id: string; from: string }): Promise<boolean> {
  const now = new Date(), journey = await currentVoiceJourney(db, event.from, now);
  if (!journey) return false;
  const result = await runVoiceEpisode(db, journey, "MESSAGE", await hashSourceEvidence(event.id), voicePorts(db, bucket, provider, event.from, event.id, false, nativeFlow), now);
  if (result === "SENT" || result === "NOT_SENT") return true;
  if (result === "REVIEW") { await recordSilentInbound(db, event.id, "VOICE_STAFF_REVIEW"); return true; }
  if (result === "COOLDOWN") { await recordSilentInbound(db, event.id, "VOICE_COOLDOWN"); return true; }
  return false;
}

async function voiceTimerPass(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  const db = env.DB, bucket = env.RECEIPTS;
  const from = voiceTimerFrom(env);
  if (!db || !bucket || from === undefined) return;
  const now = new Date(scheduledTime), provider = whatsappProvider(env);
  await runVoiceTimer(db, {
    from,
    admits: (waId) => voiceAdmits(env, db, waId),
    humanOwned: (waId) => humanOwned(env, waId, now.toISOString()),
    episodePorts: (waId, inboundId, useAllowance) => voicePorts(db, bucket, provider, waId, inboundId, true, nativeFlowSettings(env), useAllowance)
  }, now);
}

// A customer who writes instead of tapping is shown where the button is, at most once in five minutes. The invitation
// itself is not sent again. A staff-handled chat never reaches this.
const INVITATION_POINTER = "\u200ETo order, tap the \"Order Now\" button in the message above. Send START if you do not see it.\n\n\u200Fآرڈر کے لیے اوپر والے پیغام میں \"Order Now | آرڈر کریں\" بٹن دبائیں۔ بٹن نظر نہ آئے تو START لکھیں۔";
async function pointToInvitation(db: D1Database, provider: ReturnType<typeof createWhatsAppProvider>, event: { id: string; from: string }, data: ConversationData, reactiveBudget: ReactiveResponseBudgetSettings | undefined, silentReason: string): Promise<boolean> {
  if (Date.now() - Date.parse(data.recoveryRepliedAt ?? "") < RECOVERY_REPLY_QUIET_MS) {
    await recordSilentInbound(db, event.id, silentReason);
    return false;
  }
  const sent = await sendConversationReply(db, provider, event.from, event.id, INVITATION_POINTER, {}, `conversation_reply:${event.id}`, { kind: "INVITE_GUIDANCE", locale: "en", reactiveBudget });
  if (sent.sent) await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(COALESCE(state_data,'{}'),'$.recoveryRepliedAt',?) WHERE wa_id=?").bind(new Date().toISOString(), event.from).run();
  return sent.sent;
}

async function recordWelcomeAudit(db: D1Database, action: "WELCOME_SENT" | "WELCOME_TAPPED", inboundId: string, detail: string): Promise<void> {
  await db.prepare("INSERT OR IGNORE INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'SYSTEM','WELCOME_BUTTONS','welcome_buttons',?,?,?)")
    .bind(`${action}:${inboundId}`, action, inboundId, JSON.stringify({ detail }), new Date().toISOString()).run();
}

// One reply per tap: the order form in the tapped language. The video is sent here only if the welcome went without it.
async function answerWelcomeButton(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, event: { id: string; from: string }, data: ConversationData, id: WelcomeButtonId, settings: NativeFlowSettings, reactiveBudget: ReactiveResponseBudgetSettings | undefined, codTesterWaId: string | undefined): Promise<boolean> {
  const channel = await activeChannel(db, event.from).catch(() => "PRIMARY" as const);
  const ids = settings.ids[channel];
  if (!ids.both) return false;
  const timed = data as ConversationData & { welcomeVideo?: boolean; welcomeTap?: { id?: string; at?: string } };
  if (timed.welcomeTap?.id === id && Date.now() - Date.parse(timed.welcomeTap.at ?? "") < NATIVE_FLOW_INVITE_QUIET_MS) {
    await recordSilentInbound(db, event.id, "DUPLICATE_BUTTON_TAP");
    return true;
  }
  const videoShown = timed.welcomeVideo === true;
  // A reminder's how-to button always answers with the video, unless the video no longer states the live prices.
  const howto = id === "VOICE_HOWTO_UR" || id === "VOICE_HOWTO_EN";
  const video = howto ? (await videoPricesMatch(db) ? await welcomeVideo(bucket) : undefined) : id === "WELCOME_GUIDE" && !videoShown ? await welcomeVideo(bucket) : undefined;
  const reply = welcomeTapMessage(id, howto ? !video : videoShown);
  // The single-language form opens on the offers; without it the bilingual form asks the language first.
  const own = ids[reply.locale];
  const token = await createNativeFlowDraft(db, event.from, reply.locale, channel, new Date(), !own);
  const flow = { id: own ?? ids.both, token, cta: reply.cta };
  const key = `conversation_reply:${event.id}`;
  const sent = await sendConversationReply(db, provider, event.from, event.id, reply.body, video ? { flow, image: video, imageFallbackBody: howto ? welcomeTapMessage(id, true).body : reply.body } : { flow }, key, { kind: "INVITE_GUIDANCE", locale: reply.locale, reactiveBudget });
  await recordWelcomeAudit(db, "WELCOME_TAPPED", event.id, `${id}:${sent.sent ? "sent" : "not_sent"}`);
  // Asking to order is the start of an order, so reminders end here.
  if (id === "WELCOME_ORDER_EN" || id === "WELCOME_ORDER_UR") {
    const journey = await currentVoiceJourney(db, event.from, new Date());
    if (journey) await stopVoiceJourney(db, journey.id, "ORDER_BUTTON_TAPPED");
  }
  if (!sent.sent) return true;
  await recordFlowInvitation(db, { tokenHash: await nativeFlowTokenHash(token), source: openedByAd(data.freeMessagingEvidence) ? "AD" : "DIRECT", waId: event.from, test: Boolean(codTesterWaId) && codTesterWaId!.replace(/\D/g, "") === event.from.replace(/\D/g, ""), outboundKey: key, inboundEventHash: await hashSourceEvidence(event.id) });
  const now = new Date().toISOString();
  await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(COALESCE(state_data,'{}'),'$.welcomeTap',json(?),'$.flowInvitedAt',?) WHERE wa_id=?").bind(JSON.stringify({ id, at: now }), now, event.from).run();
  return true;
}

// Answers a message the order flow cannot read. It never changes the step, the order or the payment.
async function answerUnsupportedInput(db: D1Database, provider: ReturnType<typeof createWhatsAppProvider>, event: InboundEvent, reactiveBudget: ReactiveResponseBudgetSettings, openChat: () => Promise<boolean>, pilot?: { bucket: R2Bucket }): Promise<boolean> {
  // Recorded only now, inside the chat's turn, so it cannot make an earlier message's reply look outdated.
  await persistInboundConversationActivity(db, [event]);
  const row = await db.prepare("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ state: string; state_data: string }>();
  let data: ConversationData & { unsupportedGuidanceAt?: string } = {};
  try { data = JSON.parse(row?.state_data ?? "{}") as typeof data; } catch { data = {}; }
  // A voice note that clearly asks an approved question gets the approved recording. Anything else continues below.
  const note = event.payload as { type?: string; audio?: { id?: string }; referral?: unknown } | null;
  if (note?.type === "audio" && note.audio?.id && !note.referral && row) {
    const mediaId = note.audio.id;
    const outcome = await answerBank({ event, provider, question: { state: row.state, language: data.language, download: async () => (await provider.downloadMedia(mediaId)).body } });
    if (outcome === "STAFF_OWNS_CHAT") await recordSilentInbound(db, event.id, "RESPONSE_STAFF_TAKEOVER");
    if (outcome !== "PASS") return outcome === "ANSWERED";
  }
  // A customer who has not chosen a language yet gets the same opening as with any first message.
  if (!data.language && ["NEW", "LANGUAGE"].includes(row?.state ?? "NEW")) {
    if (pilot && await voiceTurn(db, pilot.bucket, provider, event)) return true;
    // A voice note or sticker is not a restart: a fresh invitation is not repeated for it.
    if (Date.now() - Date.parse(data.flowInvitedAt ?? "") < RECOVERY_REPLY_QUIET_MS) return pointToInvitation(db, provider, event, data, reactiveBudget, "NATIVE_FLOW_INVITE_OUTSTANDING");
    return openChat();
  }
  if (ORDER_PLACED_STATES.includes(row?.state ?? "")) {
    await recordInboundLeadOutcome(db, event.id, "UNRESOLVED_UNSUPPORTED_MESSAGE", ORDER_PLACED_SILENCE);
    return false;
  }
  const locale = data.language === "ur" ? "ur" : "en";
  const voice = (event.payload as { type?: unknown } | null)?.type === "audio";
  // Counted for the Admin VOICE MESSAGE label; the step, order and payment are not touched.
  if (voice) await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.voiceAt',?,'$.voiceCount',COALESCE(json_extract(state_data,'$.voiceCount'),0)+1) WHERE wa_id=? AND json_valid(state_data)").bind(new Date().toISOString(), event.from).run();
  if (Date.now() - Date.parse(data.unsupportedGuidanceAt ?? "") < UNSUPPORTED_GUIDANCE_QUIET_MS) {
    await recordInboundLeadOutcome(db, event.id, "UNRESOLVED_UNSUPPORTED_MESSAGE", "UNSUPPORTED_GUIDANCE_RECENTLY_SENT");
    return false;
  }
  const paymentExpected = ["PAYMENT_PENDING", "PAYMENT_REFERENCE"].includes(row!.state);
  const { sent } = await sendConversationReply(db, provider, event.from, event.id, voice ? VOICE_GUIDANCE[locale] : unsupportedGuidanceText(locale, paymentExpected), {}, `conversation_reply:${event.id}`, { kind: UNSUPPORTED_GUIDANCE, locale, reactiveBudget });
  if (sent) await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.unsupportedGuidanceAt',?) WHERE wa_id=? AND json_valid(state_data)").bind(new Date().toISOString(), event.from).run();
  return sent;
}

// GFS-FREE-MESSAGING-001: a reply blocked only because Meta's free-window proof has not arrived yet is held and sent
// once the proof is stored, while the message is still the chat's latest. Order and payment messages are never held.
const HELD_REPLY_KIND = "WHATSAPP_HELD_FREE_REPLY";
const HELD_REPLY_MESSAGE_KINDS = new Set(["LANGUAGE_SELECTION", "CONVERSATION_OFFER", "CONVERSATION_REVIEW", "CONVERSATION_REPLY"]);
const HELD_REPLY_MAX_AGE_MS = 23 * 60 * 60 * 1000;
type HeldReply = { waId: string; inboundId: string; state: string; reply: string; options: ConversationReplyOptions; kind: string; locale: "en" | "ur" };

async function holdBlockedReply(db: D1Database, held: HeldReply, sourceKey: string): Promise<void> {
  const now = new Date().toISOString();
  const options = { ...(held.options.buttons ? { buttons: held.options.buttons } : {}), ...(held.options.list ? { list: held.options.list } : {}) };
  await db.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,attempts,last_error,available_at,created_at,updated_at) VALUES (?,?,?,?,?,'PENDING',0,NULL,?,?,?)")
    .bind(crypto.randomUUID(), `held:${sourceKey}`, HELD_REPLY_KIND, held.inboundId, JSON.stringify({ ...held, options }), now, now, now).run();
}

async function flushHeldReplies(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  const db = env.DB;
  const now = new Date(scheduledTime);
  const jobs = await db.prepare("SELECT idempotency_key,payload_json,created_at FROM outbox_jobs WHERE kind=? AND status='PENDING' AND available_at<=? ORDER BY available_at,id LIMIT 25").bind(HELD_REPLY_KIND, now.toISOString()).all<{ idempotency_key: string; payload_json: string; created_at: string }>();
  if (!jobs.results?.length) return;
  const provider = whatsappProvider(env);
  const finish = (key: string, status: string, reason: string | null) => db.prepare("UPDATE outbox_jobs SET status=?,last_error=?,payload_json='{}',updated_at=? WHERE idempotency_key=?").bind(status, reason, now.toISOString(), key).run();
  for (const job of jobs.results) {
    const held = JSON.parse(job.payload_json) as HeldReply;
    const chat = await db.prepare("SELECT state,last_inbound_message_id FROM whatsapp_conversations WHERE wa_id=?").bind(held.waId).first<{ state: string; last_inbound_message_id: string | null }>();
    if (!chat || chat.last_inbound_message_id !== held.inboundId || chat.state !== held.state) { await finish(job.idempotency_key, "PERMANENT_FAILURE", "HELD_REPLY_SUPERSEDED"); continue; }
    if (now.getTime() - Date.parse(job.created_at) > HELD_REPLY_MAX_AGE_MS) { await finish(job.idempotency_key, "PERMANENT_FAILURE", "HELD_REPLY_EXPIRED_WITHOUT_FREE_PROOF"); continue; }
    const decision = await evaluateConversationFreeMessage(db, held.waId, held.locale);
    if (!decision.eligible || decision.basis !== "FEP") {
      // Looked at again later; rotating it keeps newer held replies from waiting behind it.
      await db.prepare("UPDATE outbox_jobs SET available_at=?,updated_at=? WHERE idempotency_key=?").bind(new Date(now.getTime() + 120_000).toISOString(), now.toISOString(), job.idempotency_key).run();
      continue;
    }
    const claimed = await db.prepare("UPDATE outbox_jobs SET status='PROCESSING',updated_at=? WHERE idempotency_key=? AND status='PENDING'").bind(now.toISOString(), job.idempotency_key).run();
    if (Number(claimed.meta?.changes ?? 0) < 1) continue;
    const sent = await sendConversationReply(db, provider, held.waId, held.inboundId, held.reply, held.options, job.idempotency_key, { kind: held.kind, locale: held.locale });
    if (sent.sent && sent.messageId) {
      const actionIds = [...(held.options.buttons ?? []).map(({ id }) => id), ...(held.options.list?.rows ?? []).map(({ id }) => id)];
      const at = new Date().toISOString();
      await db.prepare(`UPDATE whatsapp_conversations SET state_data=json_set(json_remove(COALESCE(state_data,'{}'),'$.unseenPromptState'),'$.currentPromptHash',?,'$.currentPromptActionIds',json(?),'$.currentPromptState',?,'$.currentPromptPresentedAt',?),updated_at=?
        WHERE wa_id=? AND last_inbound_message_id=? AND state=?`).bind(await hashSourceEvidence(sent.messageId), JSON.stringify(actionIds), held.state, at, at, held.waId, held.inboundId, held.state).run();
    }
    await finish(job.idempotency_key, sent.sent ? "SENT" : "PERMANENT_FAILURE", sent.sent ? null : "HELD_REPLY_NOT_SENT");
  }
}

// GFS-REPLY-RECOVERY-001: answers a message whose reply failed, once, from a queue of inbound message ids.
const REPLY_RECOVERY_KEY = "whatsapp.reply_recovery";
// The steps at which a customer is answering a question, so a file there is a mistake that needs an answer.
const QUESTION_STEPS = new Set(["NEW", "LANGUAGE", "OFFER", "FERTILIZER", "FULL_NAME", "ADDRESS", "NEARBY", "CITY", "PROVINCE", "CONTACT", "REVIEW"]);

const BUTTON_STEPS = new Set(["OFFER", "FERTILIZER", "PROVINCE"]);

const TYPED_STEP_PROMPTS = {
  FULL_NAME: { key: "FIELD_FULL_NAME", fallback: "Please reply with your full name." },
  ADDRESS: { key: "FIELD_DELIVERY_ADDRESS", fallback: "Please reply with your complete delivery address." },
  NEARBY: { key: "FIELD_NEARBY_PLACE", fallback: "Please reply with a nearby famous place." },
  CITY: { key: "FIELD_CITY", fallback: "Please reply with your city." },
  CONTACT: { key: "FIELD_CONTACT_NUMBER", fallback: "Please reply with your contact number." }
} as const;

async function recoverQueuedReplies(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  const db = env.DB;
  const queued = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(REPLY_RECOVERY_KEY).first<{ value: string }>();
  if (!queued) return;
  // Removed before sending: a crash can lose a recovery but can never repeat one.
  const taken = await db.prepare("DELETE FROM configuration WHERE key=? AND value=?").bind(REPLY_RECOVERY_KEY, queued.value).run();
  if (Number(taken.meta?.changes ?? 0) < 1) return;
  const provider = whatsappProvider(env);
  const reactiveBudget = parseReactiveResponseBudgetSettings(env as unknown as Record<string, string | undefined>);
  for (const inboundId of JSON.parse(queued.value) as string[]) {
    // Only while it is still the chat's latest message, inside the free window, from someone who has not sent STOP.
    const chat = await db.prepare("SELECT wa_id,state,last_inbound_at FROM whatsapp_conversations WHERE last_inbound_message_id=?").bind(inboundId).first<{ wa_id: string; state: string; last_inbound_at: string | null }>();
    let outcome = "NOT_LATEST_MESSAGE";
    if (chat?.last_inbound_at) {
      const stopped = await db.prepare("SELECT 1 AS n FROM payment_reminder_v2_opt_outs WHERE ltrim(wa_id,'+')=ltrim(?,'+')").bind(chat.wa_id).first();
      outcome = stopped ? "OPTED_OUT" : !isInsideWhatsAppServiceWindow(chat.last_inbound_at) ? "WINDOW_CLOSED" : "ATTEMPTED";
    }
    if (chat?.last_inbound_at && outcome === "ATTEMPTED") {
      const id = `recovery:${inboundId}`;
      const sentAt = Math.floor(Date.parse(chat.last_inbound_at) / 1000) + 1;
      const synthetic = (body: string) => ({ id, kind: "text", from: chat.wa_id, providerTimestamp: new Date(sentAt * 1000).toISOString(), payload: { type: "text", timestamp: String(sentAt), text: { body } } }) as unknown as InboundEvent;
      await db.prepare("INSERT OR IGNORE INTO whatsapp_events (id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at) VALUES (?,?,'MESSAGE',?,'RECEIVED',?,?)")
        .bind(crypto.randomUUID(), `message:${id}`, await hashSourceEvidence(id), crypto.randomUUID(), new Date(scheduledTime).toISOString()).run();
      const guided = (input: InboundEvent) => processGuidedConversation(db, env.RECEIPTS, provider, input, env.META_FLOW_ID ?? "1133458765899784", env.META_APP_SECRET, env.WHATSAPP_CHECKOUT_MODE ?? "guided", env.EVENTS, env.COD_V1_ENABLED === "true", env.COD_ROLLOUT_MODE, env.COD_TESTER_WA_ID, env.PAYMENT_REMINDERS_V2_ENABLED === "true", env.PAYMENT_AUTOMATION_V2_ENABLED === "true", false, reactiveBudget, false, 0, env.ORDER_INTENT_COD_FALLBACK_ENABLED === "true");
      try {
        if (BUTTON_STEPS.has(chat.state)) {
          // A step answered by buttons or a list: START resumes an open checkout at this same step.
          await persistInboundConversationActivity(db, [synthetic("START")]);
          await guided(synthetic("START"));
        } else if (chat.state === "COD_PENDING") {
          await persistInboundConversationActivity(db, [synthetic("STATUS")]);
          await guided(synthetic("STATUS"));
        } else await answerUnsupportedInput(db, provider, synthetic("START"), reactiveBudget, () => guided(synthetic("START")));
      } catch { /* The record below says whether a reply went out. */ }
      // Only a send that Meta accepted counts; a handled event alone does not prove a reply.
      const event = await db.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").bind(`message:${id}`).first<{ status: string }>();
      outcome = event?.status === "RESPONSE_ACCEPTED" ? "REPLIED" : "NOT_SENT";
    }
    await db.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,'WHATSAPP_REPLY_RECOVERY','SYSTEM','INBOUND_MESSAGE',?,?,?,?)")
      .bind(crypto.randomUUID(), await hashSourceEvidence(inboundId), crypto.randomUUID(), JSON.stringify({ outcome, state: chat?.state ?? null }), new Date(scheduledTime).toISOString()).run();
  }
}

function keepEarlierLanguage(data: ConversationData, originalStateData: string): void {
  const target = data as ConversationData & { previousLanguage?: string };
  if (target.language) { delete target.previousLanguage; return; }
  try {
    const before = JSON.parse(originalStateData) as { language?: string; previousLanguage?: string };
    const earlier = before.language ?? before.previousLanguage;
    if (earlier) target.previousLanguage = earlier;
  } catch { /* unreadable earlier data keeps nothing */ }
}

const LATE_INPUT_NOTICE = "LATE_INPUT_NOTICE";
const lateInputNoticeText = (locale: "en" | "ur") => locale === "ur"
  ? "آپ کا ایک پہلے بھیجا گیا پیغام دیر سے پہنچا، اس لیے اسے محفوظ نہیں کیا گیا۔ براہ کرم موجودہ سوال کا جواب دیں، اور تصدیق سے پہلے آرڈر کی تفصیل ضرور چیک کریں۔"
  : "A message you sent earlier arrived late, so it was not saved. Please answer the current question, and check your order details before confirming.";

async function sendConversationReply(db: D1Database, provider: ReturnType<typeof createWhatsAppProvider>, to: string, inboundId: string, body: string, options: ConversationReplyOptions = {}, idempotencyKey = `conversation_reply:${inboundId}`, association: ConversationOutboundAssociation = {}, conversationKey = to, recipientWaId = to): Promise<{ sent: boolean; messageId?: string }> {
  const key = idempotencyKey;
  // A reminder answers no message, so it must not rewrite what happened to the customer's last one.
  const recordOutcome: typeof recordInboundLeadOutcome = association.proactive ? async () => undefined : recordInboundLeadOutcome;
  const isInitialLeadResponse = association.kind === "LANGUAGE_SELECTION" || association.kind === "WELCOME_REPLY";
  const existing = await db.prepare("SELECT id,status,provider_message_id,last_error,attempt_count FROM outbound_messages WHERE idempotency_key=?").bind(key).first<{ id: string; status: string; provider_message_id: string | null; last_error: string | null; attempt_count: number }>();
  const now = new Date().toISOString();
  if (existing?.status === "SENT" || existing?.provider_message_id) {
    if (association.intentId && existing.provider_message_id) await linkOrderIntentPresentation(db, association.intentId, existing.provider_message_id);
    if (isInitialLeadResponse) await db.prepare("UPDATE outbox_jobs SET status='SENT',last_error=NULL,updated_at=? WHERE idempotency_key=? AND status NOT IN ('DEAD_LETTER','UNKNOWN_ACCEPTANCE')").bind(now, key).run();
    await recordOutcome(db, inboundId, "RESPONSE_ACCEPTED", undefined, existing.provider_message_id ?? undefined);
    return { sent: true, ...(existing.provider_message_id ? { messageId: existing.provider_message_id } : {}) };
  }
  if (existing && isTerminalOutboxStatus(existing.status)) {
    await recordOutcome(db, inboundId, existing.status === "UNKNOWN_ACCEPTANCE" ? "UNRESOLVED_UNKNOWN_ACCEPTANCE" : "UNRESOLVED_OUTBOUND_TERMINAL", existing.last_error ?? existing.status);
    return { sent: false };
  }
  const outboundId = existing?.id ?? crypto.randomUUID();
  const initialLeadJob=()=>db.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,attempts,last_error,available_at,created_at,updated_at) VALUES (?,?,?,?,?,'PROCESSING',0,NULL,?,?,?)").bind(crypto.randomUUID(),key,"WHATSAPP_INITIAL_LEAD_REPLY",outboundId,JSON.stringify({inboundId,locale:association.locale??"en"}),now,now,now);
  const createOutbound = (orderId: string | null) => db.batch([
    db.prepare("INSERT OR IGNORE INTO outbound_messages (id,idempotency_key,order_id,customer_id,kind,status,attempt_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(outboundId, key, orderId, association.customerId ?? null, association.kind ?? "CONVERSATION_REPLY", "PENDING", 0, now, now),
    ...(isInitialLeadResponse?[initialLeadJob()]:[])
  ]);
  if (!existing) await createOutbound(association.orderId ?? null).catch((error: unknown) => {
    // A held test order accepts no ordinary messages. The safeguard stays; the chat reply is simply not linked to that order.
    const ordinaryReply = (association.kind ?? "CONVERSATION_REPLY") === "CONVERSATION_REPLY";
    if (!ordinaryReply || !association.orderId || !String(error instanceof Error ? error.message : error).includes("TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD")) throw error;
    return createOutbound(null);
  });
  else if(isInitialLeadResponse){
    await initialLeadJob().run();
    await db.prepare("UPDATE outbox_jobs SET status='PROCESSING',updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_INITIAL_LEAD_REPLY' AND status IN ('PENDING','RETRY','QUEUED')").bind(now,key).run();
  }
  const knownRetry = existing?.status === "FAILED" && existing.provider_message_id === null && ["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE","WHATSAPP_TEST_RETRYABLE_FAILURE"].includes(existing.last_error ?? "");
  const knownRetryKeyHash = knownRetry ? await hashSourceEvidence(key) : undefined;
  // Both are reads; the window is still judged first below.
  const [inboundContext,freeDecision]=await Promise.all([
    db.prepare("SELECT last_inbound_message_id,last_inbound_at FROM whatsapp_conversations WHERE wa_id=?").bind(conversationKey).first<{last_inbound_message_id:string|null;last_inbound_at:string|null}>(),
    evaluateConversationFreeMessage(db, conversationKey, association.locale, new Date(), !association.proactive, knownRetry, knownRetryKeyHash, recipientWaId, !association.proactive || association.useAllowance === true)
  ]);
  // A late-input notice answers an older message by definition; the window is still the chat's own latest inbound.
  const serviceWindowInboundAt=inboundContext?.last_inbound_message_id===inboundId||association.kind===LATE_INPUT_NOTICE||association.kind===VOICE_KIND||association.kind===RESPONSE_KIND||association.orderMessage?inboundContext?.last_inbound_at??null:null;
  if (!serviceWindowInboundAt||!isInsideWhatsAppServiceWindow(serviceWindowInboundAt)) {
    await db.batch([
      db.prepare("UPDATE outbound_messages SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE id=? AND provider_message_id IS NULL AND status IN ('PENDING','FAILED','RETRY','SENDING')").bind(serviceWindowInboundAt?"WHATSAPP_SERVICE_WINDOW_CLOSED":"WHATSAPP_INBOUND_MESSAGE_STALE",now, outboundId),
      db.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','PROCESSING','RETRY','QUEUED')").bind(serviceWindowInboundAt?"WHATSAPP_SERVICE_WINDOW_CLOSED":"WHATSAPP_INBOUND_MESSAGE_STALE",now,key),
      db.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "WHATSAPP_SERVICE_WINDOW_BLOCKED", "SYSTEM", "OUTBOUND_MESSAGE", outboundId, crypto.randomUUID(), JSON.stringify({ reason: serviceWindowInboundAt?"WHATSAPP_SERVICE_WINDOW_CLOSED":"WHATSAPP_INBOUND_MESSAGE_STALE" }), now)
    ]);
    await recordOutcome(db,inboundId,"SUPPRESSED_SERVICE_WINDOW",serviceWindowInboundAt?"WHATSAPP_SERVICE_WINDOW_CLOSED":"WHATSAPP_INBOUND_MESSAGE_STALE");
    return { sent: false };
  }
  let reactiveReservationKey: string | undefined;
  let reactiveBlockReason: string | undefined;
  if (!freeDecision.eligible) {
    if (!options.flow && association.reactiveBudget && reactiveBudgetActive(association.reactiveBudget) && isReactiveFreeEligibilityReason(freeDecision.reason)) {
      const reservation = await reserveReactiveResponse(db, association.reactiveBudget, inboundId, now, { recipient: recipientWaId, freeReason: freeDecision.reason });
      if (reservation.allowed) {
        reactiveReservationKey = reservation.reservationKey;
      } else reactiveBlockReason = reservation.reason;
    }
    if (reactiveReservationKey) {
      // The reactive reservation is the explicit owner-authorized budget path
      // for a service-window reply when free allowance evidence is unknown.
    } else {
    const reason = `FREE_MESSAGE_BLOCKED:${reactiveBlockReason ?? freeDecision.reason}`;
    await recordBlockedSend(db, { key, waId: conversationKey, orderId: association.orderId, kind: association.kind ?? "CONVERSATION_REPLY", reason, now: new Date() });
    await db.batch([
      db.prepare("UPDATE outbound_messages SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE id=? AND provider_message_id IS NULL AND status IN ('PENDING','FAILED','RETRY','SENDING')").bind(reason, new Date().toISOString(), outboundId),
      db.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','PROCESSING','RETRY','QUEUED')").bind(reason, new Date().toISOString(), key),
      db.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "WHATSAPP_FREE_MESSAGE_SUPPRESSED", "SYSTEM", "OUTBOUND_MESSAGE", outboundId, crypto.randomUUID(), JSON.stringify({ reason, kind: association.kind ?? "CONVERSATION_REPLY" }), new Date().toISOString())
    ]);
    const outcome=freeDecision.reason==="FREE_BILLING_UNKNOWN_OR_MISMATCHED"||freeDecision.reason==="QUALIFYING_CTWA_EVIDENCE_UNKNOWN"||freeDecision.reason==="FREE_SERVICE_ALLOWANCE_DISABLED"||freeDecision.reason==="FREE_SERVICE_ALLOWANCE_UNVERIFIED"?"UNRESOLVED_FREE_ELIGIBILITY":"SUPPRESSED_FREE_MESSAGE";
    await recordOutcome(db,inboundId,outcome,freeDecision.reason);
    return { sent: false };
    }
  }
  // Only the native Flow of the customer's own language carries a button label; any other Flow stays suppressed.
  if(options.flow && !options.flow.cta){
    const reason="WHATSAPP_FLOW_LOCALE_VARIANT_UNVERIFIED";
    await db.batch([
      db.prepare("UPDATE outbound_messages SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE id=? AND provider_message_id IS NULL AND status IN ('PENDING','FAILED','RETRY','SENDING')").bind(reason,new Date().toISOString(),outboundId),
      db.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','PROCESSING','RETRY','QUEUED')").bind(reason,new Date().toISOString(),key),
      db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"WHATSAPP_FLOW_SUPPRESSED","SYSTEM","OUTBOUND_MESSAGE",outboundId,crypto.randomUUID(),JSON.stringify({reason,kind:association.kind??"FLOW"}),new Date().toISOString())
    ]);
    await recordOutcome(db,inboundId,"SUPPRESSED_UNVERIFIED_FLOW",reason);
    return { sent:false };
  }
  const claim = await db.prepare("UPDATE outbound_messages SET status='SENDING',attempt_count=attempt_count+1,updated_at=? WHERE idempotency_key=? AND provider_message_id IS NULL AND status IN ('PENDING','FAILED','RETRY')").bind(now, key).run();
  if (!claim.meta.changes) return { sent: false };
  const openingResponseKeyHash=freeDecision.eligible&&freeDecision.basis==="FEP_OPENING_RESPONSE"?await hashSourceEvidence(key):undefined;
  const openingResponseClaimHash=openingResponseKeyHash&&!knownRetry?openingResponseKeyHash:undefined;
  if(openingResponseClaimHash){
    const openingClaim=await db.prepare(`UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.freeMessagingEvidence.openingResponse.firstResponseAttemptedAt',?,'$.freeMessagingEvidence.openingResponse.firstResponseKeyHash',?),updated_at=?
      WHERE wa_id=? AND json_extract(state_data,'$.freeMessagingEvidence.openingResponse.sourceEvidenceRef')=? AND json_extract(state_data,'$.freeMessagingEvidence.openingResponse.firstResponseAttemptedAt') IS NULL`).bind(new Date().toISOString(),openingResponseClaimHash,new Date().toISOString(),conversationKey,freeDecision.eligible?freeDecision.evidenceRef:"").run();
    if(Number(openingClaim.meta?.changes??0)<1){
      const reason="FEP_OPENING_RESPONSE_ALREADY_CLAIMED";
      await db.batch([
        db.prepare("UPDATE outbound_messages SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE idempotency_key=? AND provider_message_id IS NULL").bind(reason,new Date().toISOString(),key),
        db.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','PROCESSING','RETRY','QUEUED')").bind(reason,new Date().toISOString(),key),
        db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"FEP_OPENING_RESPONSE_SUPPRESSED","SYSTEM","OUTBOUND_MESSAGE",outboundId,crypto.randomUUID(),JSON.stringify({reason}),new Date().toISOString())
      ]);
      await recordOutcome(db,inboundId,"SUPPRESSED_DUPLICATE_OPENING",reason);
      return {sent:false};
    }
  }
  await recordOutcome(db,inboundId,"ELIGIBLE_RESPONSE_ATTEMPTED",reactiveReservationKey ? (reactiveReservationKey.startsWith("tester_paid:") ? "TESTER_PAID_ALLOWANCE" : "REACTIVE_SERVICE_WINDOW") : freeDecision.eligible ? freeDecision.basis : "REACTIVE_SERVICE_WINDOW");
  let sent: { providerMessageId: string } | undefined;
  const formattedBody=options.flow&&association.kind==="LANGUAGE_SELECTION"||options.buttons?.[0]?.id===WELCOME_LOCK.buttons[0].id||association.kind==="SMART_REMINDER"||association.kind==="INVITE_GUIDANCE"||association.kind===VOICE_KIND||association.kind===RESPONSE_KIND?body:association.kind==="LANGUAGE_SELECTION"?(options.buttons?.[0]?.id==="CONTINUE_ORDER"?await flowV2Prompt(db):await welcomeLanguagePrompt(db)):formatWhatsAppText(body,freeDecision.eligible?freeDecision.locale:(association.locale??"en"));
  const dispatch = (image: OutboundImage | undefined, text: string) => options.audio ? provider.sendAudio(to, options.audio) : options.flow?.cta ? provider.sendFlow(to, options.flow.id, options.flow.token, { body: text, cta: options.flow.cta, ...(image ? { image } : {}) }) : options.list ? provider.sendList(to, text, options.list.buttonText, options.list.rows, image) : options.buttons?.length ? provider.sendInteractive(to, text, options.buttons, image) : image ? provider.sendImage(to, text, image) : provider.sendText(to, text);
  try {
    try {
      sent = await dispatch(options.image, formattedBody);
    } catch (imageError) {
      // Task144: the complete text replaces the image message only when that message was certainly not delivered: the
      // upload failed before any send, or Meta refused the send outright. An uncertain result is never retried.
      const imageReason = imageError instanceof Error ? imageError.message : String(imageError);
      if (!options.image || options.imageFallbackBody === undefined || !imageFallbackAllowed(imageReason)) throw imageError;
      await db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "WHATSAPP_IMAGE_TEXT_FALLBACK", "SYSTEM", "OUTBOUND_MESSAGE", outboundId, crypto.randomUUID(), JSON.stringify({ reason: imageReason, kind: association.kind ?? "CONVERSATION_REPLY" }), new Date().toISOString()).run();
      sent = await dispatch(undefined, formatWhatsAppText(options.imageFallbackBody, freeDecision.eligible ? freeDecision.locale : (association.locale ?? "en")));
    }
  } catch (error) {
      const failure=classifyProviderSendFailure(error);
       const failedAt=new Date().toISOString();
       if (reactiveReservationKey) await settleReactiveResponse(db, reactiveReservationKey, failure.kind === "UNKNOWN" ? "UNKNOWN_ACCEPTANCE" : "REJECTED", failure.reason, failedAt);
      const outboxStatus=outboxLeadJobStatus(failure.kind);
      const availableAt=failure.kind==="RETRYABLE"?new Date(Date.now()+retryDelaySeconds(1)*1000).toISOString():failedAt;
      await db.batch([
        db.prepare("UPDATE outbound_messages SET status=?,last_error=?,updated_at=? WHERE idempotency_key=? AND provider_message_id IS NULL").bind(failure.kind==="UNKNOWN"?"UNKNOWN_ACCEPTANCE":failure.kind==="PERMANENT"||failure.kind==="POLICY"?"PERMANENT_FAILURE":"FAILED",failure.reason,failedAt,key),
        ...(isInitialLeadResponse?[db.prepare("UPDATE outbox_jobs SET status=?,attempts=attempts+1,last_error=?,available_at=?,updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_INITIAL_LEAD_REPLY' AND status='PROCESSING'").bind(outboxStatus,failure.reason,availableAt,failedAt,key)]:[]),
        db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),failure.kind==="UNKNOWN"?"WHATSAPP_PROVIDER_ACCEPTANCE_UNKNOWN":failure.kind==="RETRYABLE"?"WHATSAPP_PROVIDER_RETRYABLE_FAILURE":"WHATSAPP_PROVIDER_SEND_REJECTED","SYSTEM","OUTBOUND_MESSAGE",outboundId,crypto.randomUUID(),JSON.stringify({reason:failure.reason,kind:association.kind??"CONVERSATION_REPLY",...((error as {meta?:object}|null)?.meta??{})}),failedAt)
      ]);
      await recordOutcome(db,inboundId,failure.kind==="UNKNOWN"?"UNRESOLVED_UNKNOWN_ACCEPTANCE":failure.kind==="RETRYABLE"?"RETRYABLE_PROVIDER_REJECTION":failure.kind==="POLICY"?"SUPPRESSED_TEST_POLICY":"UNRESOLVED_PROVIDER_REJECTION",failure.reason);
      return { sent: false };
  }
   if(!sent){if (reactiveReservationKey) await settleReactiveResponse(db, reactiveReservationKey, "UNKNOWN_ACCEPTANCE", "SEND_RESULT_MISSING");await recordOutcome(db,inboundId,"UNRESOLVED_PROVIDER_SEND","SEND_RESULT_MISSING");return {sent:false};}
   if (reactiveReservationKey) await settleReactiveResponse(db, reactiveReservationKey, "SENT", null, undefined, sent.providerMessageId);
  // Provider acceptance is the irreversible boundary. Retry only its D1
  // acknowledgement; never classify an accepted send as failed or resend it.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const now = new Date().toISOString();
      const statements = [
        db.prepare("UPDATE outbound_messages SET provider_message_id=?,status='SENT',last_error=NULL,updated_at=? WHERE idempotency_key=?").bind(sent.providerMessageId, now, key),
        ...(isInitialLeadResponse?[db.prepare("UPDATE outbox_jobs SET status='SENT',attempts=attempts+1,last_error=NULL,updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_INITIAL_LEAD_REPLY' AND status='PROCESSING'").bind(now,key)]:[])
      ];
      if(openingResponseKeyHash){
        const providerMessageIdHash=await hashSourceEvidence(sent.providerMessageId);
        statements.push(db.prepare(`UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.freeMessagingEvidence.openingResponse.firstBusinessResponseAt',?,'$.freeMessagingEvidence.openingResponse.firstResponseMessageIdHash',?),updated_at=?
          WHERE wa_id=? AND json_extract(state_data,'$.freeMessagingEvidence.openingResponse.firstResponseKeyHash')=?`).bind(now,providerMessageIdHash,now,conversationKey,openingResponseKeyHash));
      }
      if (association.intentId) statements.push(db.prepare(`UPDATE order_confirmation_intents SET presentation_message_id=COALESCE(presentation_message_id,?),updated_at=?
        WHERE intent_id=? AND workflow_version=? AND presentation_message_id IS NULL AND state NOT IN ('EXPIRED','CANCELLED','PRESENTATION_FAILED')`).bind(sent.providerMessageId, now, association.intentId, ORDER_INTENT_VERSION));
      const saved = await db.batch(statements);
      if (Number(saved[0]?.meta?.changes ?? 0)) {
        if(openingResponseKeyHash)await reconcileFirstResponseFreeWindowStatuses(db,conversationKey);
        if (association.intentId) await anchorOrderIntentOnDelivery(db, association.intentId, sent.providerMessageId, new Date(now));
        await recordOutcome(db, inboundId, "RESPONSE_ACCEPTED", undefined, sent.providerMessageId);
        return { sent: true, messageId: sent.providerMessageId };
      }
      const current = await db.prepare("SELECT provider_message_id FROM outbound_messages WHERE idempotency_key=?").bind(key).first<{ provider_message_id: string | null }>();
      if (current?.provider_message_id === sent.providerMessageId) {
        if(openingResponseKeyHash)await reconcileFirstResponseFreeWindowStatuses(db,conversationKey);
        if (association.intentId) await linkOrderIntentPresentation(db, association.intentId, sent.providerMessageId);
        await recordOutcome(db, inboundId, "RESPONSE_ACCEPTED", undefined, sent.providerMessageId);
        return { sent: true, messageId: sent.providerMessageId };
      }
    } catch { /* bounded retry below */ }
  }
  await recordOutcome(db, inboundId, "RESPONSE_ACCEPTED", undefined, sent.providerMessageId);
  return { sent: true, messageId: sent.providerMessageId };
}

async function saveCustomerTransactionReference(db: D1Database, waId: string, orderId: string, submitted: unknown, inboundId: string): Promise<"SAVED" | "ALREADY_SAVED" | "INVALID_REFERENCE" | "REFERENCE_ALREADY_SAVED" | "REFERENCE_DUPLICATE" | "PAYMENT_NOT_IN_REVIEW"> {
  const current = await db.prepare("SELECT p.id,p.method,p.review_state,p.expected_amount,p.customer_transaction_reference,o.order_number,o.state,o.archived_at,o.total_payable,COUNT(r.id) AS receipt_count FROM payments p JOIN orders o ON o.id=p.order_id JOIN customers c ON c.id=o.customer_id LEFT JOIN payment_receipts r ON r.payment_id=p.id AND r.order_id=o.id WHERE p.order_id=? AND o.id=? AND c.wa_id=? GROUP BY p.id,o.id").bind(orderId,orderId,waId).first<{id:string;method:string|null;review_state:string;expected_amount:number;customer_transaction_reference:string|null;order_number:string;state:string;archived_at:string|null;total_payable:number;receipt_count:number}>();
  if (!current || current.archived_at || current.order_number === "FS-261019-000001" || current.state !== "PAYMENT_REVIEW" || current.review_state !== "REVIEW" || !current.method || Number(current.receipt_count) < 1 || Number(current.expected_amount) !== Number(current.total_payable)) return "PAYMENT_NOT_IN_REVIEW";
  const reference = normalizeCustomerTransactionReference(submitted, current.order_number);
  if (!reference) return "INVALID_REFERENCE";
  if (current.customer_transaction_reference) return current.customer_transaction_reference.trim().toUpperCase() === reference.toUpperCase() ? "ALREADY_SAVED" : "REFERENCE_ALREADY_SAVED";
  const now = new Date().toISOString();
  const fingerprint = await customerTransactionReferenceHash(reference);
  try {
    const results = await db.batch([
      db.prepare("UPDATE payments SET customer_transaction_reference=?,updated_at=? WHERE id=? AND order_id=? AND review_state='REVIEW' AND (customer_transaction_reference IS NULL OR trim(customer_transaction_reference)='') AND expected_amount=? AND EXISTS(SELECT 1 FROM orders o JOIN payment_receipts r ON r.order_id=o.id WHERE o.id=? AND o.state='PAYMENT_REVIEW' AND o.archived_at IS NULL AND o.total_payable=? AND r.payment_id=payments.id)").bind(reference,now,current.id,orderId,current.expected_amount,orderId,current.total_payable),
      db.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND p.order_id=? AND p.customer_transaction_reference=? AND p.review_state='REVIEW' AND o.state='PAYMENT_REVIEW')").bind(crypto.randomUUID(),"CUSTOMER_TRANSACTION_REFERENCE_SAVED","CUSTOMER","PAYMENT",current.id,inboundId,JSON.stringify({orderId,method:current.method,referenceHash:fingerprint,source:"SIGNED_WHATSAPP"}),now,current.id,orderId,reference)
    ]);
    if (Number(results[0].meta?.changes ?? 0) < 1 || Number(results[1].meta?.changes ?? 0) < 1) return "PAYMENT_NOT_IN_REVIEW";
    return "SAVED";
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) return "REFERENCE_DUPLICATE";
    throw error;
  }
}

type PaymentPartStatus = "SENT" | "SKIPPED" | "FAILED" | "BLOCKED" | "RETRYABLE" | "UNKNOWN_ACCEPTANCE" | "IN_PROGRESS" | "PERMANENT_FAILURE";
type PaymentDeliveryResult = { textSent: boolean; qrStatus: PaymentPartStatus; disposition?: string };

async function currentPaymentInstructionOrderReason(db:D1Database,orderId:string,orderNumber:string,amount:number,method:PaymentMethod):Promise<string|null>{
  const order=await db.prepare(`SELECT o.order_number,o.total_payable,o.state,o.payment_status,o.archived_at,p.method AS selected_method,p.review_state,p.customer_transaction_reference,
      EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AS has_receipt,
      EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS is_cod
    FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=?`).bind(orderId).first<PaymentInstructionOrderSnapshot>();
  return classifyPaymentInstructionOrder(order,{orderNumber,amount,method});
}

async function sendPaymentPart(db: D1Database, to: string, orderId: string, key: string, kind: string, send: (formattedText?: string) => Promise<{ providerMessageId: string }>, locale: "en" | "ur", messageText?: string, reactiveAuthorized = false): Promise<PaymentPartStatus> {
  const existing = await db.prepare("SELECT id,status,provider_message_id,updated_at,last_error,attempt_count FROM outbound_messages WHERE idempotency_key=?").bind(key).first<{ id: string; status: string; provider_message_id: string | null; updated_at?: string;last_error:string|null;attempt_count:number }>();
  if (existing?.provider_message_id || (existing && ["SENT", "DELIVERED", "READ"].includes(existing.status))) return "SENT";
  if (existing?.status === "SKIPPED") {
    if (!reactiveAuthorized || !existing.last_error?.startsWith("FREE_MESSAGE_BLOCKED:")) return "SKIPPED";
    await db.prepare("UPDATE outbound_messages SET status='PENDING',last_error=NULL,attempt_count=0,updated_at=? WHERE id=? AND status='SKIPPED' AND last_error LIKE 'FREE_MESSAGE_BLOCKED:%'").bind(new Date().toISOString(), existing.id).run();
  }
  if (existing?.status === "UNKNOWN_ACCEPTANCE" || existing?.status === "PERMANENT_FAILURE") return existing.status;
  const now = new Date().toISOString();
  if (!existing) await db.prepare("INSERT OR IGNORE INTO outbound_messages (id,idempotency_key,order_id,kind,status,attempt_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), key, orderId, kind, "PENDING", 0, now, now).run();
  const row = await db.prepare("SELECT id,status,provider_message_id,updated_at,last_error,attempt_count FROM outbound_messages WHERE idempotency_key=?").bind(key).first<{ id: string; status: string; provider_message_id: string | null; updated_at?: string;last_error:string|null;attempt_count:number }>();
  if (row?.provider_message_id || (row && ["SENT", "DELIVERED", "READ"].includes(row.status))) return "SENT";
  if (!row) return "FAILED";
  if (row.status === "SENDING") {
    const staleSending = row.updated_at && Date.now() - Date.parse(row.updated_at) > 5 * 60 * 1000;
    if (!staleSending) return "IN_PROGRESS";
    await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='PAYMENT_OUTBOUND_STALE_SENDING_UNKNOWN_ACCEPTANCE',updated_at=? WHERE id=? AND status='SENDING' AND provider_message_id IS NULL")
      .bind(new Date().toISOString(),row.id).run();
    return "UNKNOWN_ACCEPTANCE";
  }
  if (row.status === "FAILED" || row.status === "RETRY") {
    if (["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE","PAYMENT_QR_NOT_FOUND","PAYMENT_QR_READ_FAILED"].includes(row.last_error ?? "")) {
      if (Number(row.attempt_count ?? 0) >= 5) {
        await db.prepare("UPDATE outbound_messages SET status='PERMANENT_FAILURE',last_error='PAYMENT_OUTBOUND_RETRIES_EXHAUSTED',updated_at=? WHERE id=? AND provider_message_id IS NULL").bind(new Date().toISOString(),row.id).run();
        return "PERMANENT_FAILURE";
      }
    } else if (/^META_MESSAGE_SEND_4\d\d$/.test(row.last_error ?? "") || /^META_MEDIA_UPLOAD_4\d\d$/.test(row.last_error ?? "")) return "PERMANENT_FAILURE";
    else {
      await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error=COALESCE(last_error,'PAYMENT_OUTBOUND_PRIOR_ATTEMPT_UNKNOWN'),updated_at=? WHERE id=? AND provider_message_id IS NULL AND status IN ('FAILED','RETRY')")
        .bind(new Date().toISOString(),row.id).run();
      return "UNKNOWN_ACCEPTANCE";
    }
  } else if (row.status === "PENDING" && Number(row.attempt_count ?? 0) > 0) {
    await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error=COALESCE(last_error,'PAYMENT_OUTBOUND_PRIOR_ATTEMPT_UNKNOWN'),updated_at=? WHERE id=? AND provider_message_id IS NULL AND status='PENDING'").bind(new Date().toISOString(),row.id).run();
    return "UNKNOWN_ACCEPTANCE";
  } else if (row.status !== "PENDING") return "FAILED";
  const freeDecision = await evaluateConversationFreeMessage(db, to, locale, new Date(), false, false, undefined, to, true);
  if (!freeDecision.eligible && !reactiveAuthorized) {
    const reason = `FREE_MESSAGE_BLOCKED:${freeDecision.reason}`;
    await recordBlockedSend(db, { key: String(row.id), waId: to, kind: "WHATSAPP_PAYMENT_PART", reason, now: new Date() });
    await db.prepare("UPDATE outbound_messages SET status='SKIPPED',last_error=?,updated_at=? WHERE id=? AND provider_message_id IS NULL AND status IN ('PENDING','FAILED','RETRY','SENDING')").bind(reason, new Date().toISOString(), row.id).run();
    return "BLOCKED";
  }
  const claim = await db.prepare("UPDATE outbound_messages SET status='SENDING',attempt_count=attempt_count+1,updated_at=? WHERE id=? AND provider_message_id IS NULL AND (status IN ('PENDING','FAILED','RETRY') OR (status='SENDING' AND updated_at<?))").bind(now, row.id, new Date(Date.now() - 5 * 60 * 1000).toISOString()).run();
  if (!claim.meta.changes) return "FAILED";
  try {
    const sent = await send(messageText === undefined ? undefined : formatWhatsAppText(messageText, locale));
    await db.prepare("UPDATE outbound_messages SET provider_message_id=?,status='SENT',last_error=NULL,updated_at=? WHERE id=?").bind(sent.providerMessageId, new Date().toISOString(), row.id).run();
    return "SENT";
  } catch (error) {
    const disposition = classifyProviderSendFailure(error);
    const status = disposition.kind === "RETRYABLE" ? "RETRY" : disposition.kind === "PERMANENT" ? "PERMANENT_FAILURE" : disposition.kind === "POLICY" ? "SKIPPED" : "UNKNOWN_ACCEPTANCE";
    await db.prepare("UPDATE outbound_messages SET status=?,last_error=?,updated_at=? WHERE id=? AND provider_message_id IS NULL")
      .bind(status,disposition.reason,new Date().toISOString(),row.id).run();
    return status === "RETRY" ? "RETRYABLE" : status === "SKIPPED" ? "BLOCKED" : status;
  }
}

async function classifyPaymentInstructionOutbound(db:D1Database,requestKey:string,now=new Date()):Promise<"ACCEPTED"|"UNKNOWN_ACCEPTANCE"|"IN_PROGRESS"|"RETRYABLE_PROVIDER_REJECTION"|"PERMANENT_FAILURE"|"NO_ACCEPTANCE_EVIDENCE">{
  const rows=await db.prepare("SELECT id,idempotency_key,status,provider_message_id,last_error,attempt_count,updated_at FROM outbound_messages WHERE idempotency_key IN (?,?) ORDER BY idempotency_key")
    .bind(`${requestKey}:text`,`${requestKey}:qr`).all<{id:string;idempotency_key:string;status:string;provider_message_id:string|null;last_error:string|null;attempt_count:number;updated_at:string}>();
  if((rows.results??[]).some((row)=>row.status==="UNKNOWN_ACCEPTANCE"))return "UNKNOWN_ACCEPTANCE";
  for(const row of rows.results??[])if(row.status==="SENDING"){
    if(now.getTime()-Date.parse(row.updated_at)<5*60_000)return "IN_PROGRESS";
    await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='PAYMENT_INSTRUCTION_STALE_SENDING_UNKNOWN_ACCEPTANCE',updated_at=? WHERE id=? AND status='SENDING' AND provider_message_id IS NULL").bind(now.toISOString(),row.id).run();
    return "UNKNOWN_ACCEPTANCE";
  }
  const retryable=(rows.results??[]).some((row)=>["FAILED","RETRY"].includes(row.status)&&["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE","PAYMENT_QR_NOT_FOUND","PAYMENT_QR_READ_FAILED"].includes(row.last_error??"")&&Number(row.attempt_count??0)<5);
  if(retryable)return "RETRYABLE_PROVIDER_REJECTION";
  if((rows.results??[]).some((row)=>row.status==="FAILED"||row.status==="PERMANENT_FAILURE"||row.status==="SKIPPED"))return "PERMANENT_FAILURE";
  const text=rows.results?.find((row)=>row.idempotency_key.endsWith(":text"));
  if(text&&(Boolean(text.provider_message_id)||["SENT","DELIVERED","READ"].includes(text.status)))return "ACCEPTED";
  if((rows.results??[]).some((row)=>row.status==="PENDING"&&Number(row.attempt_count??0)>0))return "UNKNOWN_ACCEPTANCE";
  return "NO_ACCEPTANCE_EVIDENCE";
}

async function inspectOutboundAttempt(db:D1Database,key:string,now=new Date()):Promise<"ACCEPTED"|"UNKNOWN_ACCEPTANCE"|"IN_PROGRESS"|"RETRYABLE_PROVIDER_REJECTION"|"PERMANENT_FAILURE"|"NO_ACCEPTANCE_EVIDENCE">{
  const row=await db.prepare("SELECT status,provider_message_id,last_error,attempt_count,updated_at FROM outbound_messages WHERE idempotency_key=?")
    .bind(key).first<{status:string;provider_message_id:string|null;last_error:string|null;attempt_count:number;updated_at:string}>();
  if(!row)return "NO_ACCEPTANCE_EVIDENCE";
  if(row.provider_message_id||["SENT","DELIVERED","READ"].includes(row.status))return "ACCEPTED";
  if(row.status==="UNKNOWN_ACCEPTANCE")return "UNKNOWN_ACCEPTANCE";
  if(row.status==="SENDING"){
    if(now.getTime()-Date.parse(row.updated_at)<5*60_000)return "IN_PROGRESS";
    await db.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='STALE_SENDING_UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status='SENDING' AND provider_message_id IS NULL").bind(now.toISOString(),key).run();
    return "UNKNOWN_ACCEPTANCE";
  }
  if((row.status==="FAILED"||row.status==="RETRY")&&["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE"].includes(row.last_error??""))return Number(row.attempt_count??0)<5?"RETRYABLE_PROVIDER_REJECTION":"PERMANENT_FAILURE";
  if(row.status==="PERMANENT_FAILURE"||row.status==="SKIPPED"||/^META_MESSAGE_SEND_4\d\d$/.test(row.last_error??""))return "PERMANENT_FAILURE";
  if(Number(row.attempt_count??0)>0)return "UNKNOWN_ACCEPTANCE";
  return "NO_ACCEPTANCE_EVIDENCE";
}

async function markPaymentPartSkipped(db: D1Database, orderId: string, key: string, kind: string, reason: string): Promise<PaymentPartStatus> {
  const now = new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO outbound_messages (id,idempotency_key,order_id,kind,status,attempt_count,last_error,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), key, orderId, kind, "SKIPPED", 0, reason, now, now).run();
  return "SKIPPED";
}

async function paymentQrFromR2(db: D1Database, bucket: R2Bucket, config: ReturnType<typeof normalizePaymentMethodRow>): Promise<{ body: ArrayBuffer; mimeType: string } | undefined> {
  if (!config.qrR2Key) return undefined;
  if (!config.qrOwnerVerified) throw new Error("PAYMENT_QR_OWNERSHIP_UNVERIFIED");
  if (!config.qrMimeType || !config.qrSha256 || config.qrSizeBytes === undefined) throw new Error("PAYMENT_QR_METADATA_UNVERIFIED");
  const asset = await db.prepare("SELECT method,derivative_r2_key AS object_key,derivative_sha256 AS sha256,derivative_mime_type AS mime_type,derivative_size_bytes AS size_bytes,decoder_agreement,payload_match,scan_pass,independent_ownership_verified,independent_evidence_ref,active FROM payment_qr_assets WHERE method=? AND derivative_r2_key=?").bind(config.method, config.qrR2Key).first<Record<string, unknown>>();
  if (!asset) throw new Error("PAYMENT_QR_PROVENANCE_NOT_FOUND");
  const object = await bucket.get(config.qrR2Key);
  if (!object) throw new Error("PAYMENT_QR_NOT_FOUND");
  verifyPaymentQrObjectMetadata({ method: config.method, qrSha256: config.qrSha256 }, object.customMetadata);
  const body = await object.arrayBuffer();
  const contentType = object.httpMetadata?.contentType;
  if (!contentType || contentType !== config.qrMimeType) throw new Error("PAYMENT_QR_CONTENT_TYPE_MISMATCH");
  await verifyPaymentQrAsset(body, contentType, config, {
    method: String(asset.method),
    objectKey: String(asset.object_key),
    sha256: String(asset.sha256),
    mimeType: String(asset.mime_type),
    sizeBytes: Number(asset.size_bytes),
    decoderAgreement: Number(asset.decoder_agreement) === 1,
    payloadMatch: Number(asset.payload_match) === 1,
    scanPass: Number(asset.scan_pass) === 1,
    independentOwnershipVerified: Number(asset.independent_ownership_verified) === 1,
    independentEvidenceRef: asset.independent_evidence_ref == null ? null : String(asset.independent_evidence_ref),
    active: Number(asset.active) === 1
  });
  return { body, mimeType: config.qrMimeType };
}

async function deliverPaymentInstructions(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, to: string, orderId: string, orderNumber: string, amount: number, method: PaymentMethod, locale: "en" | "ur", message: string, requestKey: string, config: ReturnType<typeof normalizePaymentMethodRow>, reactiveBudget?: ReactiveResponseBudgetSettings, heading?: string): Promise<PaymentDeliveryResult> {
  const textKey = `${requestKey}:text`;
  const qrKey = `${requestKey}:qr`;
  const orderReason=await currentPaymentInstructionOrderReason(db,orderId,orderNumber,amount,method);
  if (orderReason) {
    await Promise.all([markPaymentPartSkipped(db,orderId,textKey,"WHATSAPP_PAYMENT_TEXT",orderReason),markPaymentPartSkipped(db,orderId,qrKey,"WHATSAPP_PAYMENT_QR",orderReason)]);
    await db.prepare("UPDATE outbox_jobs SET status=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER','PERMANENT_FAILURE')").bind(orderReason,new Date().toISOString(),requestKey).run();
    return { textSent:false,qrStatus:"SKIPPED",disposition:orderReason };
  }
  const freeDecision = await evaluateConversationFreeMessage(db, to, locale, new Date(), false, false, undefined, to, true);
  let reactiveReservationKey: string | undefined;
  if (!freeDecision.eligible && reactiveBudget && reactiveBudgetActive(reactiveBudget) && isReactiveFreeEligibilityReason(freeDecision.reason)) {
    const reservation = await reserveReactiveResponse(db, reactiveBudget, requestKey, undefined, { recipient: to, freeReason: freeDecision.reason });
    if (reservation.allowed) reactiveReservationKey = reservation.reservationKey;
    else {
      await markPaymentPartSkipped(db, orderId, textKey, "WHATSAPP_PAYMENT_TEXT", `REACTIVE_RESPONSE_BLOCKED:${reservation.reason}`);
      await markPaymentPartSkipped(db, orderId, qrKey, "WHATSAPP_PAYMENT_QR", `REACTIVE_RESPONSE_BLOCKED:${reservation.reason}`);
      return { textSent: false, qrStatus: "BLOCKED", disposition: "QUARANTINED_NOT_FREE_ELIGIBLE" };
    }
  }
  if (!freeDecision.eligible && !reactiveReservationKey) {
    const reason = `FREE_MESSAGE_BLOCKED:${freeDecision.reason}`;
    const blockedAt = new Date().toISOString();
    await recordBlockedSend(db, { key: textKey, waId: to, orderId, kind: "WHATSAPP_PAYMENT", reason, now: new Date() });
    await markPaymentPartSkipped(db, orderId, textKey, "WHATSAPP_PAYMENT_TEXT", reason);
    await markPaymentPartSkipped(db, orderId, qrKey, "WHATSAPP_PAYMENT_QR", reason);
    await db.batch([textKey,qrKey].map((key) => db.prepare("UPDATE outbound_messages SET status='SKIPPED',last_error=?,updated_at=? WHERE idempotency_key=? AND provider_message_id IS NULL AND status IN ('PENDING','FAILED','RETRY')").bind(reason,blockedAt,key)));
    await db.prepare("UPDATE outbox_jobs SET status='QUARANTINED_NOT_FREE_ELIGIBLE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','SUCCEEDED','DEAD_LETTER','UNKNOWN_ACCEPTANCE')").bind(blockedAt,requestKey).run();
    await db.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "WHATSAPP_FREE_MESSAGE_SUPPRESSED", "SYSTEM", "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ reason }), blockedAt).run();
    return { textSent: false, qrStatus: "BLOCKED", disposition:"QUARANTINED_NOT_FREE_ELIGIBLE" };
  }
  const order = await db.prepare("SELECT o.order_number,o.total_payable,o.state,o.payment_status,p.method AS selected_method FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=?").bind(orderId).first<Record<string, unknown>>();
  const currentRow = await db.prepare("SELECT pm.* FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND TRIM(qa.independent_evidence_ref)<>'' WHERE pm.method=? AND pm.enabled=1 AND pm.qr_owner_verified=1").bind(method).first<Record<string, unknown>>();
  const currentConfig = currentRow ? normalizePaymentMethodRow(currentRow) : undefined;
  const currentMessage = order && currentConfig && isPaymentMethodLocaleComplete(currentConfig, locale)
    ? formatPaymentMessage(String(order.order_number), Number(order.total_payable), currentConfig, locale)
    : undefined;
  const orderStillPending = order?.state === "PAYMENT_PENDING" && order.payment_status === "PENDING" && order.selected_method === method && String(order.order_number) === orderNumber && Number(order.total_payable) === amount;
  const sameSettings = currentConfig && currentConfig.method === config.method && currentConfig.qrR2Key === config.qrR2Key && currentConfig.qrSha256 === config.qrSha256 && currentConfig.recipientName === config.recipientName && currentConfig.tillId === config.tillId;
  if (!orderStillPending || !currentConfig?.qrOwnerVerified || !sameSettings || currentMessage !== message) {
    await markPaymentPartSkipped(db, orderId, textKey, "WHATSAPP_PAYMENT_TEXT", "PAYMENT_METHOD_NO_LONGER_ELIGIBLE");
    await markPaymentPartSkipped(db, orderId, qrKey, "WHATSAPP_PAYMENT_QR", "PAYMENT_METHOD_NO_LONGER_ELIGIBLE");
    await db.prepare("UPDATE outbox_jobs SET status='QUARANTINED_PAYMENT_METHOD_NO_LONGER_ELIGIBLE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER','PERMANENT_FAILURE')").bind(new Date().toISOString(),requestKey).run();
    return { textSent: false, qrStatus: "SKIPPED", disposition:"QUARANTINED_PAYMENT_METHOD_NO_LONGER_ELIGIBLE" };
  }
  const textStatus = await sendPaymentPart(db, to, orderId, textKey, "WHATSAPP_PAYMENT_TEXT", (text) => provider.sendText(to, heading ? `${heading}\n\n${text ?? ""}` : text ?? ""), locale, currentMessage, Boolean(reactiveReservationKey));
  if (reactiveReservationKey) await settleReactiveResponse(db, reactiveReservationKey, textStatus === "SENT" ? "SENT" : textStatus === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE" : "REJECTED", textStatus === "SENT" ? null : `PAYMENT_TEXT_${textStatus}`);
  if (textStatus !== "SENT") {
    const disposition = textStatus === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE"
      : textStatus === "IN_PROGRESS" ? "IN_PROGRESS"
        : textStatus === "RETRYABLE" ? "RETRYABLE_PROVIDER_REJECTION" : "QUARANTINED_PAYMENT_TEXT_NOT_SENT";
    if (disposition !== "IN_PROGRESS") await db.prepare("UPDATE outbox_jobs SET status=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','DEAD_LETTER','PERMANENT_FAILURE')")
      .bind(disposition === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE" : disposition === "RETRYABLE_PROVIDER_REJECTION" ? "RETRY" : "QUARANTINED_PAYMENT_TEXT_NOT_SENT",new Date().toISOString(),requestKey).run();
    return { textSent:false,qrStatus:textStatus,disposition };
  }
  const completedQr = await db.prepare("SELECT status,provider_message_id,last_error FROM outbound_messages WHERE idempotency_key=?").bind(qrKey).first<{ status: string; provider_message_id: string | null; last_error: string | null }>();
  let qrStatus: PaymentPartStatus;
  if (completedQr?.provider_message_id || (completedQr && ["SENT", "DELIVERED", "READ"].includes(completedQr.status))) {
    qrStatus = "SENT";
  } else if (completedQr?.status === "SKIPPED" && !(reactiveReservationKey && completedQr.last_error?.startsWith("FREE_MESSAGE_BLOCKED:"))) {
    qrStatus = "SKIPPED";
  } else if (completedQr?.status === "UNKNOWN_ACCEPTANCE") {
    qrStatus = "UNKNOWN_ACCEPTANCE";
  } else if (completedQr?.status === "SENDING") {
    qrStatus = "IN_PROGRESS";
  } else if (completedQr?.status === "PERMANENT_FAILURE") {
    qrStatus = "PERMANENT_FAILURE";
  } else if (!currentConfig.qrR2Key) {
    qrStatus = await markPaymentPartSkipped(db, orderId, qrKey, "WHATSAPP_PAYMENT_QR", "PAYMENT_QR_NOT_CONFIGURED");
  } else {
    let qrReactiveReservationKey: string | undefined;
    if (!freeDecision.eligible && reactiveBudget && reactiveBudgetActive(reactiveBudget)) {
      const reservation = await reserveReactiveResponse(db, reactiveBudget, `${requestKey}:qr`, undefined, { recipient: to, freeReason: freeDecision.reason });
      if (reservation.allowed) qrReactiveReservationKey = reservation.reservationKey;
    }
    if (!freeDecision.eligible && !qrReactiveReservationKey) {
      qrStatus = await markPaymentPartSkipped(db, orderId, qrKey, "WHATSAPP_PAYMENT_QR", `FREE_MESSAGE_BLOCKED:${freeDecision.reason}`);
    } else {
      try {
        const qr = await paymentQrFromR2(db, bucket, currentConfig);
        qrStatus = qr ? await sendPaymentPart(db, to, orderId, qrKey, "WHATSAPP_PAYMENT_QR", () => provider.sendPaymentQr(to, { ...qr, caption: locale === "ur" ? "ادائیگی کا QR کوڈ" : "Payment QR" }), locale, undefined, Boolean(qrReactiveReservationKey)) : "SKIPPED";
      } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 160) : "PAYMENT_QR_DELIVERY_BLOCKED";
        qrStatus = await markPaymentPartSkipped(db, orderId, qrKey, "WHATSAPP_PAYMENT_QR", reason);
        await db.prepare("UPDATE outbound_messages SET status='FAILED',last_error=?,updated_at=? WHERE idempotency_key=? AND status='SKIPPED'").bind(reason, new Date().toISOString(), qrKey).run();
        qrStatus = reason === "PAYMENT_QR_NOT_FOUND" ? "RETRYABLE" : "PERMANENT_FAILURE";
        await db.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_QR_DELIVERY_BLOCKED", "SYSTEM", "ORDER", orderId, crypto.randomUUID(), JSON.stringify({ method, orderNumber, reason }), new Date().toISOString()).run();
      }
      if (qrReactiveReservationKey) {
        const reservationStatus = qrStatus === "SENT" ? "SENT" : qrStatus === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE" : "REJECTED";
        await settleReactiveResponse(db, qrReactiveReservationKey, reservationStatus, qrStatus === "SENT" ? null : `PAYMENT_QR_${qrStatus}`);
      }
    }
  }
  const disposition = qrStatus === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE"
    : qrStatus === "IN_PROGRESS" ? "IN_PROGRESS"
      : qrStatus === "RETRYABLE" ? "RETRYABLE_LOCAL_DEPENDENCY"
        : qrStatus === "PERMANENT_FAILURE" || qrStatus === "FAILED" ? "QUARANTINED_PAYMENT_QR_FAILED" : undefined;
  if (disposition !== "IN_PROGRESS") {
    const qrFailure=qrStatus==="PERMANENT_FAILURE"||qrStatus==="FAILED"?await db.prepare("SELECT last_error FROM outbound_messages WHERE idempotency_key=?").bind(qrKey).first<{last_error:string|null}>():null;
    await db.prepare("UPDATE outbox_jobs SET status=?,last_error=COALESCE(last_error,?),updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','SUCCEEDED','PERMANENT_FAILURE','DEAD_LETTER')")
      .bind(disposition === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE" : disposition === "RETRYABLE_LOCAL_DEPENDENCY" ? "RETRY" : disposition ?? "SENT",qrFailure?.last_error??null,new Date().toISOString(),requestKey).run();
  }
  return { textSent: textStatus === "SENT", qrStatus, disposition };
}

type CodPolicyRow = { enabled: number; fee_pkr: number; revision: string; collection_policy_hash: string | null; remittance_policy_hash: string | null; updated_by: string | null; updated_at: string; audited: number };

const codAuditMatch = `a.id=cfg.revision AND a.action='COD_CONFIGURATION_UPDATED' AND a.entity_type='COD_CONFIGURATION' AND a.entity_id='default'
  AND a.actor_type='ADMIN' AND a.actor_id=cfg.updated_by AND a.created_at=cfg.updated_at
  AND json_extract(a.metadata_json,'$.enabled')=1 AND json_extract(a.metadata_json,'$.feePkr')=cfg.fee_pkr
  AND json_extract(a.metadata_json,'$.collectionPolicyHash') IS cfg.collection_policy_hash
  AND json_extract(a.metadata_json,'$.remittancePolicyHash') IS cfg.remittance_policy_hash`;

async function codPolicy(db: D1Database): Promise<CodPolicyRow | null> {
  try {
    const row = await db.prepare(`SELECT cfg.enabled,cfg.fee_pkr,cfg.revision,cfg.collection_policy_hash,cfg.remittance_policy_hash,cfg.updated_by,cfg.updated_at,
      EXISTS(SELECT 1 FROM audit_log a WHERE ${codAuditMatch}) AS audited
      FROM cod_configuration cfg WHERE cfg.id='default'`).first<CodPolicyRow>();
    if (!row || Number(row.enabled) !== 1 || Number(row.audited) !== 1 || !row.updated_by?.trim() || !row.updated_at || !isScheduledCodFee(Number(row.fee_pkr))) return null;
    return row;
  } catch {
    return null;
  }
}

function checkoutItemLabel(item: { type: string; code: string; name: string }, locale: "en" | "ur"): string {
  if (item.type === "PRODUCT" && item.code === "FREE_5_PACK_VEGETABLE_SEEDS") return locale === "ur" ? "فری سبزیوں کے بیج (5 پیکٹ)" : "Free Vegetables Seeds (5 Packs)";
  if (item.type === "PRODUCT" && item.code === "FREE_5_PACK_FLOWER_SEEDS") return locale === "ur" ? "فری پھولوں کے بیج (5 پیکٹ)" : "Free Flower Seeds (5 Packs)";
  if (item.type === "PRODUCT" && item.code === "MIXED_10_PACK_SEEDS") return locale === "ur" ? "مکس بیج (10 پیکٹ)" : "Mixed Seeds (10 Packs)";
  if (item.type === "FERTILIZER" && item.code === "MICRO_NUTRIENTS_FERTILIZER") return locale === "ur" ? "مائیکرو نیوٹرینٹس فرٹیلائزر (25 گرام)" : "Micronutrients Fertilizer (25g)";
  return item.name;
}

function checkoutItemLines(items: Array<{ type: string; code: string; name: string; lineTotalPkr: number }>, locale: "en" | "ur"): string[] {
  return [...items].sort((a, b) => Number(a.type === "FERTILIZER") - Number(b.type === "FERTILIZER")).map((item) => `${checkoutItemLabel(item, locale)}: ${item.lineTotalPkr === 0 ? (locale === "ur" ? "فری" : "FREE") : (locale === "ur" ? `${item.lineTotalPkr} روپے` : `Rs.${item.lineTotalPkr}`)}`);
}

function checkoutReviewLinesFromItems(itemLines: string[], deliveryPkr: number, totalPayablePkr: number, locale: "en" | "ur"): string[] {
  if (locale === "ur") return ["🛒 *آرڈر کا خلاصہ*", "", "______________________________", "", ...itemLines, "", `ڈیلیوری فیس: ${deliveryPkr} روپے`, "", "______________________________", "", `*کل آرڈر: ${totalPayablePkr} روپے*`, "", "=====================", "", "جاری رکھنے کے لیے نیچے ادائیگی کا طریقہ منتخب کریں۔"];
  return ["🛒 *Order Summary*", "", "______________________________", "", ...itemLines, "", `Delivery Fee: Rs.${deliveryPkr}`, "", "______________________________", "", `*Order Total: Rs.${totalPayablePkr}*`, "", "=====================", "", "Please select your payment method below to continue."];
}

function checkoutReviewLines(summary: { items: Array<{ type: string; code: string; name: string; lineTotalPkr: number }>; deliveryPkr: number; totalPayablePkr: number }, locale: "en" | "ur"): string[] {
  return checkoutReviewLinesFromItems(checkoutItemLines(summary.items, locale), summary.deliveryPkr, summary.totalPayablePkr, locale);
}

// GFS-WA-ORDER-SUMMARY-001: items and charges as stored on the order, never from live prices.
async function orderSummaryLines(db: D1Database, orderId: string, locale: "en" | "ur", codFeePkr: number | null): Promise<string[]> {
  const items = (await db.prepare("SELECT item_type AS type,product_code AS code,description AS name,line_total_pkr AS lineTotalPkr FROM order_items WHERE order_id=?").bind(orderId).all<{ type: string; code: string; name: string; lineTotalPkr: number }>()).results ?? [];
  const order = await db.prepare("SELECT delivery_fee FROM orders WHERE id=?").bind(orderId).first<{ delivery_fee: number }>();
  if (!items.length || !order) return [];
  return [...checkoutItemLines(items, locale),
    locale === "ur" ? `ڈیلیوری فیس: ${order.delivery_fee} روپے` : `Delivery: Rs.${order.delivery_fee}`,
    ...(codFeePkr === null ? [] : [locale === "ur" ? `کیش کلیکشن فیس: ${codFeePkr} روپے` : `COD fee: Rs.${codFeePkr}`])];
}

/**
 * GFS-FLOW-002: what follows a Flow order, once. COD: confirm through the same guarded path as the chat button and send
 * the confirmation. Advance: record the method, then send the account details and QR; the order waits for verified
 * evidence. Safe to call again (the Flow endpoint, the completion webhook and the next chat message all do).
 */
async function completeNativeFlowOrder(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, tokenHash: string, inboundId: string | undefined, reactiveBudget: ReactiveResponseBudgetSettings | undefined, codRolloutMode: string | undefined): Promise<boolean> {
  const row = await readNativeFlowDraft(db, tokenHash);
  if (!row?.order_id || row.completed_at) return false;
  const chat = await db.prepare("SELECT state_data,last_inbound_message_id FROM whatsapp_conversations WHERE wa_id=?").bind(row.wa_id).first<{ state_data: string; last_inbound_message_id: string | null }>();
  const eventId = inboundId ?? chat?.last_inbound_message_id ?? undefined;
  const order = await db.prepare("SELECT order_number,state,payment_status,total_payable FROM orders WHERE id=? AND archived_at IS NULL AND cancelled_at IS NULL").bind(row.order_id).first<{ order_number: string; state: string; payment_status: string; total_payable: number }>();
  const finish = () => db.prepare("UPDATE whatsapp_flow_drafts SET completed_at=?,updated_at=? WHERE token_hash=?").bind(new Date().toISOString(), new Date().toISOString(), tokenHash).run();
  if (!chat || !eventId || !order) return false;
  const draft = JSON.parse(row.state) as NativeFlowDraft;
  const locale = row.locale;
  let previous: ConversationData = {};
  try { previous = JSON.parse(chat.state_data) as ConversationData; } catch { /* a new chat */ }
  const data = { language: locale, freeMessagingEvidence: previous.freeMessagingEvidence, orderId: row.order_id, orderNumber: order.order_number, intentId: draft.intentId, checkoutId: draft.intentId, amountPkr: order.total_payable, codQuote: draft.codQuote, codFallbackDisclosure: draft.disclosure } as ConversationData;
  const stateData = JSON.stringify(data);
  const enter = (state: string) => db.prepare("UPDATE whatsapp_conversations SET state=?,state_data=?,updated_at=? WHERE wa_id=?").bind(state, stateData, new Date().toISOString(), row.wa_id).run();
  const say = (text: string, key: string) => sendConversationReply(db, provider, row.wa_id, eventId, text, {}, key, { orderId: row.order_id!, kind: "CONVERSATION_REPLY", locale, reactiveBudget, orderMessage: true });

  if (draft.payment === "COD") {
    if (order.payment_status !== "COD_PENDING") {
      if (!draft.intentId || !draft.codQuote) return false;
      await enter("REVIEW");
      const finalized = await setOrderIntentChoiceState(db, draft.intentId, "COD_CONFIRM_PENDING")
        ? await finalizeCodOrder(db, row.order_id, draft.codQuote, `flow:${tokenHash}`, row.wa_id, stateData, codTestHoldForAdmission(codRolloutMode), draft.intentId, { conversationState: "REVIEW", evidence: { consentSource: "WHATSAPP_FLOW", orderNumber: order.order_number, promptHash: tokenHash } })
        : "NOT_ELIGIBLE";
      if (finalized !== "CREATED") {
        const sent = await say(locale === "ur" ? "COD کی تصدیق محفوظ نہیں ہوئی؛ آرڈر تبدیل نہیں ہوا۔ آرڈر چیک کرنے کے لیے START بھیجیں۔" : "COD confirmation was not recorded and the order is unchanged. Send START to check your order.", `native_flow_cod_failed:${tokenHash}`);
        if (sent.sent) await finish();
        return true;
      }
    }
    await enter("COD_PENDING");
    const cod = await db.prepare("SELECT cod_fee_pkr,quoted_total_pkr FROM cod_order_details WHERE order_id=?").bind(row.order_id).first<{ cod_fee_pkr: number; quoted_total_pkr: number }>();
    const summary = await orderSummaryLines(db, row.order_id, locale, cod?.cod_fee_pkr ?? draft.codQuote!.feePkr);
    const sent = await say(orderIntentCodConfirmationText(order.order_number, cod?.quoted_total_pkr ?? draft.codQuote!.totalPkr, locale, summary), `native_flow_cod:${tokenHash}`);
    if (sent.sent) await finish();
    return true;
  }

  if (!draft.method || !["DETAILS_COMPLETED", "PAYMENT_PENDING"].includes(order.state) || order.payment_status !== "PENDING") { await finish(); return false; }
  if (order.state === "DETAILS_COMPLETED") {
    await enter("PAYMENT_METHOD");
    if (draft.intentId) {
      await setOrderIntentChoiceState(db, draft.intentId, "ADVANCE_PENDING");
      if (draft.disclosure) await recordCodFallbackAuthorization(db, { intentId: draft.intentId, orderId: row.order_id, disclosure: draft.disclosure, consentAction: "PAY_ADVANCE", providerEventId: `flow:${tokenHash}` });
    }
  }
  let selected: Awaited<ReturnType<typeof selectPaymentMethod>>;
  try {
    selected = await selectPaymentMethod(db, row.order_id, draft.method, locale, row.wa_id, `flow:${tokenHash}`, draft.intentId);
  } catch {
    const sent = await say(locale === "ur" ? "یہ ادائیگی کا طریقہ فی الحال دستیاب نہیں؛ کوئی ادائیگی کی درخواست نہیں بھیجی گئی۔ آرڈر چیک کرنے کے لیے START بھیجیں۔" : "That payment method is not currently available; no payment request was sent. Send START to check your order.", `native_flow_method_failed:${tokenHash}`);
    if (sent.sent) await finish();
    return true;
  }
  await enter("PAYMENT_PENDING");
  const unpaid = await orderSummaryLines(db, row.order_id, locale, null);
  const summarised = [locale === "ur" ? `آرڈر: ${selected.orderNumber}` : `Order: ${selected.orderNumber}`, ...unpaid,
    locale === "ur" ? `کل قابلِ ادائیگی رقم: ${selected.amount} روپے` : `Total Payable: Rs.${selected.amount}`,
    locale === "ur" ? "ادائیگی کی حالت: ابھی ادا نہیں ہوئی" : "Payment status: not paid yet"].join("\n");
  const delivery = await deliverPaymentInstructions(db, bucket, provider, row.wa_id, row.order_id, selected.orderNumber, selected.amount, draft.method, locale, selected.message, selected.idempotencyKey, selected.config, reactiveBudget, summarised);
  const sent = await db.prepare("SELECT provider_message_id FROM outbound_messages WHERE idempotency_key=?").bind(`${selected.idempotencyKey}:text`).first<{ provider_message_id: string | null }>();
  if (sent?.provider_message_id && draft.intentId) await linkOrderIntentPresentation(db, draft.intentId, sent.provider_message_id);
  if (delivery.textSent) await finish();
  return true;
}

export async function finalizeCodOrder(db: D1Database, orderId: string, quote: CodQuoteSnapshot | undefined, correlationId: string, waId: string, stateData: string, testHold: 0 | 1 | undefined, intentId?: string, consent: { conversationState?: "COD_CONFIRM" | "REVIEW" | "PAYMENT_METHOD" | "PAYMENT_PENDING"; evidence?: Record<string, string> } = {}): Promise<"CREATED" | "NOT_ELIGIBLE"> {
  if (testHold === undefined) return "NOT_ELIGIBLE";
  if (!quote || codQuote(quote.baseAmountPkr, quote.feePkr) !== quote.totalPkr) return "NOT_ELIGIBLE";
  const now = new Date().toISOString();
  const correlationHash = await customerTransactionReferenceHash(correlationId);
  const auditId = crypto.randomUUID();
  const eligibleOrderState = intentId ? "o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING')" : "o.state='DETAILS_COMPLETED'";
  const priorAdvanceGuard = intentId
    ? "AND NOT EXISTS(SELECT 1 FROM audit_log h WHERE h.entity_type IN ('ORDER','PAYMENT') AND h.entity_id IN (o.id,p.id) AND h.action IN ('PAYMENT_APPROVED','PAYMENT_CONFIRMED','RECEIPT_SUBMITTED'))"
    : "AND NOT EXISTS(SELECT 1 FROM audit_log h WHERE h.entity_type IN ('ORDER','PAYMENT') AND h.entity_id IN (o.id,p.id) AND h.action IN ('PAYMENT_METHOD_SELECTED','PAYMENT_APPROVED','PAYMENT_CONFIRMED','RECEIPT_SUBMITTED'))";
  const instructionsGuard = intentId ? "" : "AND NOT EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS')";
  const intentGuard = intentId ? "AND EXISTS(SELECT 1 FROM order_intents_priced i WHERE i.intent_id=? AND i.order_id=o.id AND i.workflow_version=? AND i.state='COD_CONFIRM_PENDING' AND (i.deadline_at IS NULL OR i.deadline_at>? OR 1=1))" : "";
  const results = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,status,created_at,updated_at)
      SELECT o.id,o.total_payable,?,?,?,cfg.collection_policy_hash,cfg.remittance_policy_hash,?,'COD_PENDING',?,?
      FROM orders o JOIN payments p ON p.order_id=o.id JOIN province_delivery_rates province ON province.province=o.province AND province.enabled=1
      JOIN cod_configuration cfg ON cfg.id='default' AND cfg.enabled=1 JOIN audit_log a ON ${codAuditMatch}
      WHERE o.id=? AND ${eligibleOrderState} AND o.payment_status='PENDING' AND o.total_payable=? AND p.expected_amount=o.total_payable
      AND ((cfg.revision=? AND cfg.fee_pkr=?) OR EXISTS(SELECT 1 FROM order_intents_priced g WHERE g.order_id=o.id AND g.intent_id=? AND g.cod_fee_pkr=? AND g.cod_total_pkr=? AND EXISTS(SELECT 1 FROM price_schedules ps WHERE ps.activated_at>=g.created_at))) AND cfg.collection_policy_hash IS ? AND cfg.remittance_policy_hash IS ?
      AND p.method IS NULL AND p.review_state='PENDING' AND p.approved_amount IS NULL AND p.approved_by IS NULL AND p.approved_at IS NULL AND p.submitted_at IS NULL AND p.customer_transaction_reference IS NULL
      AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)
      ${priorAdvanceGuard} ${instructionsGuard}
      AND EXISTS(SELECT 1 FROM whatsapp_conversations c WHERE c.wa_id=? AND c.state=? AND c.state_data=?) ${intentGuard}`).bind(quote.feePkr, quote.totalPkr, quote.policyRevision, testHold, now, now, orderId, quote.baseAmountPkr, quote.policyRevision, quote.feePkr, intentId ?? null, quote.feePkr, quote.totalPkr, quote.collectionPolicyHash, quote.remittancePolicyHash, waId, consent.conversationState ?? "COD_CONFIRM", stateData,...(intentId ? [intentId, ORDER_INTENT_VERSION, now] : [])),
    db.prepare("UPDATE orders SET state='COD_PENDING',payment_status='COD_PENDING',updated_at=? WHERE id=? AND changes()=1").bind(now, orderId),
    db.prepare("UPDATE payments SET review_state='COD_PENDING',updated_at=? WHERE order_id=? AND changes()=1").bind(now, orderId),
    db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()=1").bind(auditId, "COD_ORDER_CONFIRMED", "CUSTOMER", "ORDER", orderId, correlationHash, JSON.stringify({ orderId, baseAmountPkr: quote.baseAmountPkr, codFeePkr: quote.feePkr, totalPkr: quote.totalPkr, policyRevision: quote.policyRevision, admission: testHold === 0 ? "PUBLIC" : "TESTER_ONLY", testHold, ...consent.evidence }), now)
  ]);
  return results.every((result) => Number(result.meta?.changes ?? 0) >= 1) ? "CREATED" : "NOT_ELIGIBLE";
}

async function processGuidedConversation(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, event: { id: string; from: string; payload: unknown }, flowId: string, flowTokenSecret?: string, checkoutMode: string = "guided", events?: Queue, codEnabled = false, codRolloutMode?: string, codTesterWaId?: string, paymentRemindersV2Enabled = false, paymentAutomationV2Enabled = false, orderIntentAutomationEnabled = false, reactiveBudget?: ReactiveResponseBudgetSettings, recipientScopedTestOrder = false, conflictRetries = 0, codFallbackEnabled = false): Promise<boolean> {
  // A held test order refuses the workflow's own writes, so it never enters the 30-minute workflow.
  if (recipientScopedTestOrder) orderIntentAutomationEnabled = false;
  const sessionContent = (key: WhatsAppTemplateKey, fallback: string, values: { orderNumber?: string; amount?: string | number; totalPkr?: string | number; province?: string; paymentMethod?: string; recipientName?: string; tillId?: string; orderSummaryItems?: string; deliveryFee?: string | number; orderTotal?: string | number; codFee?: string | number } = {}) => contentFor(db, key, fallback, values, `CHAT:${event.from}`, data.language ?? "en");
  const message = event.payload && typeof event.payload === "object" ? event.payload as { text?: { body?: string }; interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string }; nfm_reply?: { response_json?: string } }; button?: { payload?: string; text?: string }; context?: { id?: string } } : {};
  const interaction = message.interactive?.button_reply ?? message.interactive?.list_reply;
  const interactionId = interaction?.id ?? message.button?.payload;
  const text = (typeof message.text?.body === "string" ? message.text.body.trim() : String(interactionId ?? interaction?.title ?? message.button?.text ?? (message.interactive?.nfm_reply ? "FLOW_SUBMIT" : "")).trim()) || (message.interactive || message.button ? "INVALID_CALLBACK" : "");
  if (!text) return false;
  // Deduplicate before interpreting a replay against a later conversation state.
  // Independent reads in one round trip; the checks keep their order. codPolicy never rejects.
  const [prior, recordedCancellationInput, row, codSettings] = await Promise.all([
    db.prepare("SELECT provider_message_id,status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(`conversation_reply:${event.id}`).first<{ provider_message_id: string | null; status: string; last_error: string | null }>(),
    db.prepare(`SELECT provider_event_id FROM checkout_cancellation_events WHERE provider_event_id=?
    UNION ALL SELECT provider_event_id FROM checkout_cancellation_feedback_events WHERE provider_event_id=? LIMIT 1`).bind(`message:${event.id}`, `message:${event.id}`).first<{ provider_event_id: string }>(),
    db.prepare("SELECT id,state,state_data FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ id: string; state: string; state_data: string }>(),
    isCodAdmitted(event.from, codEnabled, codRolloutMode, codTesterWaId) ? codPolicy(db) : null
  ]);
  if (prior?.provider_message_id) return true;
  if (nativeFlow.mode !== "OFF") {
    // A Flow order whose follow-up did not finish is completed first (interrupted-Flow recovery).
    const flowOrder = await db.prepare("SELECT token_hash,completed_at,updated_at,json_extract(state,'$.followUp') AS follow_up FROM whatsapp_flow_drafts WHERE wa_id=? AND order_id IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(event.from).first<{ token_hash: string; completed_at: string | null; updated_at: string; follow_up: string | null }>();
    const submitted = Boolean((event.payload as { interactive?: { nfm_reply?: unknown } } | null)?.interactive?.nfm_reply);
    if (flowOrder && submitted) {
      const running = !flowOrder.completed_at && flowOrder.follow_up === "RUNNING" && Date.now() - Date.parse(flowOrder.updated_at) < 30_000;
      if (flowOrder.completed_at || running || !await completeNativeFlowOrder(db, bucket, provider, flowOrder.token_hash, event.id, reactiveBudget, codRolloutMode)) await recordSilentInbound(db, event.id, "NATIVE_FLOW_ALREADY_CONFIRMED");
      return true;
    }
    if (flowOrder && !flowOrder.completed_at) await completeNativeFlowOrder(db, bucket, provider, flowOrder.token_hash, undefined, reactiveBudget, codRolloutMode);
  }
  if (prior?.status === "PERMANENT_FAILURE" && (prior.last_error?.startsWith("FREE_MESSAGE_BLOCKED:") || prior.last_error === "WHATSAPP_SERVICE_WINDOW_CLOSED")) return true;
  if (recordedCancellationInput) return true;
  let normalized = (interactionId ?? text).toUpperCase().replace(/\s+/g, "_");
  // Typed cancel in Urdu is the same command as CANCEL (GFS-LANGUAGE-PARITY-001).
  if (!interactionId && /^(منسوخ|منسوخ_کریں|کینسل|کینسل_کریں|آرڈر_منسوخ_کریں)[۔.!]?$/.test(normalized)) normalized = "CANCEL";
  let state = row?.state ?? "NEW";
  // GFS-WA-COEX-024: a COD chat whose money is recorded is finished, like a paid advance order.
  if (state === "COD_PENDING") {
    const settled = await db.prepare("UPDATE whatsapp_conversations SET state='COMPLETE' WHERE wa_id=? AND state='COD_PENDING' AND EXISTS(SELECT 1 FROM orders o WHERE o.id=json_extract(whatsapp_conversations.state_data,'$.orderId') AND o.payment_status='PAID')").bind(event.from).run();
    if (Number(settled.meta?.changes ?? 0) > 0) state = "COMPLETE";
  }
  // A due intent expires before the input is read, so the tap is answered against the expired state.
  let expiredIntentChat = false;
  const intentRef = /"intentId":"([^"]+)"/.exec(row?.state_data ?? "")?.[1];
  if (intentRef) {
    await expireOrderIntent(db, intentRef, new Date(), { codFallbackEnabled: codFallbackEnabled && !recipientScopedTestOrder });
    const current = await db.prepare("SELECT c.state,i.state AS intent_state FROM whatsapp_conversations c JOIN order_confirmation_intents i ON i.intent_id=? WHERE c.wa_id=?").bind(intentRef, event.from).first<{ state: string; intent_state: string }>();
    if (current) { state = current.state; expiredIntentChat = current.state === "EXPIRED" && current.intent_state === "EXPIRED"; }
  }
  if (/^[12]$/.test(normalized)) {
    if (state === "LANGUAGE") normalized = normalized === "1" ? "LANG_UR" : "LANG_EN";
    else if (state === "FERTILIZER") normalized = normalized === "1" ? "ADD_FERTILIZER" : "SEEDS_ONLY";
    else if (state === "REVIEW") normalized = normalized === "1" ? "PLACE_ORDER" : "BACK";
  }
  let originalStateData = row?.state_data ?? "{}";
  let data: ConversationData = {};
  try { data = row?.state_data ? JSON.parse(row.state_data) as ConversationData : {}; } catch { data = {}; }
  // GFS-WELCOME-LOCK-001: a welcome button is answered here. It stays usable, so it never goes through the
  // one-time prompt checks; once the chat has moved past the welcome it is treated like any older button.
  if (message.interactive?.button_reply && /^(WELCOME_(ORDER_EN|ORDER_UR|GUIDE)|VOICE_HOWTO_(UR|EN))$/.test(interactionId ?? "") && ["NEW", "LANGUAGE"].includes(state) && flowTokenSecret && nativeFlowAdmits(nativeFlow, event.from) && await nativeFlowCatalogReady(db)) {
    if (await answerWelcomeButton(db, bucket, provider, event, data, interactionId as WelcomeButtonId, nativeFlow, reactiveBudget, codTesterWaId)) return true;
  }
  // Opting out of ad measurement never fills a question, moves the step or cancels an order.
  // A clear typed request to order opens the same form as the order button.
  const asked = await voicePilot(event.from) && ["NEW", "LANGUAGE"].includes(state) && flowTokenSecret && nativeFlowAdmits(nativeFlow, event.from) ? orderRequest(message.text?.body) : undefined;
  if (asked && await currentVoiceJourney(db, event.from, new Date()) && await nativeFlowCatalogReady(db) && await answerWelcomeButton(db, bucket, provider, event, data, asked, nativeFlow, reactiveBudget, codTesterWaId)) return true;
  if (typeof message.text?.body === "string" && isAdOptOutText(message.text.body)) {
    const locale = data.language ?? (/[\u0600-\u06FF]/.test(message.text.body) ? "ur" : "en");
    const confirmation = locale === "ur"
      ? "ٹھیک ہے۔ اب آپ کی معلومات ہمارے اشتہارات کی پیمائش کے لیے نہیں بھیجی جائیں گی۔ آرڈر کے پیغامات جاری رہیں گے۔ آرڈر منسوخ کرنے کے لیے CANCEL لکھیں۔"
      : "Done. We will no longer send your details for ad measurement. Messages about your order will continue. To cancel an order, send CANCEL.";
    await sendConversationReply(db, provider, event.from, event.id, confirmation, {}, `conversation_reply:${event.id}`, { locale, reactiveBudget });
    return true;
  }
  // An answer typed before the last one already used must not fill a later question.
  const appliedSentAt = Number((data as ConversationData & { lastTypedInput?: { sentAt?: number } }).lastTypedInput?.sentAt ?? 0);
  const sentAt = Number((message as { timestamp?: unknown }).timestamp) || 0;
  if (typeof message.text?.body === "string" && sentAt > 0 && sentAt < appliedSentAt && !/^(START|STATUS|CHECK_ORDER|HELP|SUPPORT|CANCEL|CANCEL_ORDER)$/.test(normalized)) {
    // It is never applied. The customer is told so, without changing the step.
    if (data.language) await sendConversationReply(db, provider, event.from, event.id, lateInputNoticeText(data.language), {}, `conversation_reply:${event.id}`, { kind: LATE_INPUT_NOTICE, locale: data.language, reactiveBudget });
    else await recordSilentInbound(db, event.id, "LATE_OLDER_MESSAGE_NOT_APPLIED");
    return true;
  }
  // GFS-INTELLIGENT-RESPONSE-LOCK-001: a typed question with an approved answer. It never changes the step or the order,
  // and a message the order flow understands never reaches it.
  const invited = Date.now() - Date.parse((data as ConversationData & { flowInvitedAt?: string }).flowInvitedAt ?? "") < 24 * 60 * 60 * 1000;
  if (row && typeof message.text?.body === "string" && !expiredIntentChat && !(message as { referral?: unknown }).referral && (state !== "LANGUAGE" || invited)) {
    const outcome = await answerBank({ event, provider, question: { state, language: data.language, text: message.text.body } });
    if (outcome === "STAFF_OWNS_CHAT") await recordSilentInbound(db, event.id, "RESPONSE_STAFF_TAKEOVER");
    // At a question step the step's own buttons still follow, exactly as without the answer.
    if (outcome === "STAFF_OWNS_CHAT" || outcome === "ANSWERED" && ["LANGUAGE", "PAYMENT_PENDING"].includes(state)) return true;
  }
  const structuredAction = Boolean(message.interactive?.button_reply || message.interactive?.list_reply || message.button?.payload);
  let structuredActionInvalid = false;
  let structuredContextValid = true;
  // Nothing can be confirmed or changed on an expired request, so any of its buttons gets the expiry answer.
  if (structuredAction && !expiredIntentChat) {
    const contextHash = message.context?.id ? await hashSourceEvidence(message.context.id) : "";
    const currentPromptHash = typeof (data as ConversationData & { currentPromptHash?: unknown }).currentPromptHash === "string"
      ? (data as ConversationData & { currentPromptHash: string }).currentPromptHash : "";
    const promptState = (data as ConversationData & { currentPromptState?: unknown }).currentPromptState;
    const presentedAt = (data as ConversationData & { currentPromptPresentedAt?: unknown }).currentPromptPresentedAt;
    const storedActionIds = (data as ConversationData & { currentPromptActionIds?: unknown }).currentPromptActionIds;
    let currentActionIds: unknown = storedActionIds;
    if (typeof storedActionIds === "string") {
      try { currentActionIds = JSON.parse(storedActionIds) as unknown; } catch { currentActionIds = null; }
    }
    const currentPrompt = message.context?.id ? await db.prepare(`SELECT provider_message_id,status FROM outbound_messages
      WHERE provider_message_id=? AND status IN ('SENT','DELIVERED','READ') LIMIT 1`).bind(message.context.id)
      .first<{ provider_message_id: string; status: string }>() : null;
    const promptAge = typeof presentedAt === "string" ? Date.now() - Date.parse(presentedAt) : NaN;
    const currentPromptMatches = Boolean(row && currentPrompt && contextHash && contextHash === currentPromptHash
      && promptState === state && Number.isFinite(promptAge) && promptAge >= 0 && promptAge <= 24 * 60 * 60 * 1000
      && await hashSourceEvidence(currentPrompt.provider_message_id) === contextHash
      && Array.isArray(currentActionIds) && currentActionIds.includes(interactionId));
    structuredContextValid = currentPromptMatches;
    const canRefreshStructuredPrompt = ["NEW", "LANGUAGE", "OFFER", "FERTILIZER", "PRODUCT", "PROVINCE", "FULL_NAME", "ADDRESS", "NEARBY", "CITY", "CONTACT", "REVIEW"].includes(state);
    const repeatsConsumedPrompt = Boolean(currentPrompt && contextHash && contextHash === (data as ConversationData & { consumedPromptHash?: unknown }).consumedPromptHash);
    // Only the same button tapped again is a duplicate; a different choice on a used prompt still gets an answer.
    const consumedActionId = (data as ConversationData & { consumedActionId?: unknown }).consumedActionId;
    const duplicateTap = repeatsConsumedPrompt && (consumedActionId === undefined || consumedActionId === interactionId);
    // The order's own payment buttons stay usable to change the method before payment.
    if (!currentPromptMatches && repeatsConsumedPrompt && state === "PAYMENT_PENDING" && paymentMethodFromAction(interactionId ?? "")) {
      const switchClaim = await db.prepare("UPDATE whatsapp_events SET status='GUIDED_ACTION_CONSUMED' WHERE provider_event_id=? AND status='RECEIVED' AND event_type IN ('MESSAGE','INTERACTIVE')").bind(`message:${event.id}`).run();
      if (Number(switchClaim.meta?.changes ?? 0) < 1) return true;
      structuredContextValid = true;
    }
    if (!structuredContextValid && !canRefreshStructuredPrompt) {
      // An outdated button changes nothing, but the customer still gets an answer. A repeat of
      // the just-used button stays silent so that one action can never produce two replies.
      const order = !currentPrompt || contextHash === currentPromptHash || duplicateTap || !data.language ? null : await getLatestOrderForWaId(db, event.from, data.orderId);
      if (order && data.language) await sendConversationReply(db, provider, event.from, event.id, formatCustomerOrderStatus(order, data.language), {}, `conversation_reply:${event.id}`, { kind: "CONVERSATION_REPLY", locale: data.language, reactiveBudget });
      else await recordSilentInbound(db, event.id, duplicateTap || contextHash === currentPromptHash ? "DUPLICATE_BUTTON_TAP" : "OUTDATED_BUTTON_WITHOUT_ORDER");
      return true;
    }
    if (!structuredContextValid) {
      structuredActionInvalid = true;
      normalized = "INVALID_CALLBACK";
    }
    if (currentPromptMatches) {
    const consumedData = { ...data } as ConversationData & { currentPromptHash?: string; currentPromptActionIds?: string[]; currentPromptState?: string; currentPromptPresentedAt?: string; consumedPromptHash?: string; consumedActionId?: string };
    consumedData.consumedPromptHash = currentPromptHash;
    consumedData.consumedActionId = interactionId;
    delete consumedData.currentPromptHash;
    delete consumedData.currentPromptActionIds;
    delete consumedData.currentPromptState;
    delete consumedData.currentPromptPresentedAt;
    const consumedStateData = JSON.stringify(consumedData);
    const claimed = await db.prepare(`UPDATE whatsapp_conversations SET state_data=?,updated_at=?
      WHERE wa_id=? AND state=? AND state_data=? AND json_extract(state_data,'$.currentPromptHash')=?
        AND json_extract(state_data,'$.currentPromptState')=? AND EXISTS(SELECT 1 FROM whatsapp_events WHERE provider_event_id=? AND status='RECEIVED' AND event_type IN ('MESSAGE','INTERACTIVE'))`)
      .bind(consumedStateData, new Date().toISOString(), event.from, state, originalStateData, currentPromptHash, state, `message:${event.id}`).run();
    if (Number(claimed.meta?.changes ?? 0) < 1) { structuredActionInvalid = true; normalized = "INVALID_CALLBACK"; }
    if (structuredActionInvalid) {
      originalStateData = row?.state_data ?? "{}";
    } else {
    const eventClaim = await db.prepare(`UPDATE whatsapp_events SET status='GUIDED_ACTION_CONSUMED'
      WHERE provider_event_id=? AND status='RECEIVED' AND event_type IN ('MESSAGE','INTERACTIVE')`).bind(`message:${event.id}`).run();
    if (Number(eventClaim.meta?.changes ?? 0) < 1) { structuredActionInvalid = true; normalized = "INVALID_CALLBACK"; }
    if (!structuredActionInvalid) {
      originalStateData = consumedStateData;
      data = consumedData;
    }
    }
   }
   }
  const sessionFreeMessagingEvidence = data.freeMessagingEvidence;
  // The stored state, for the compare-and-swap save, before any closed-order reset below.
  const storedState = state;
  // FLOW_V2: the one-tap button on the first message is the Urdu language choice and the offer acceptance in one.
  // Keyed on the prompt marker, not the flag, so a prompt already sent keeps working after a rollback.
  if (data.flowV2 && state === "LANGUAGE" && normalized === "CONTINUE_ORDER") { state = "OFFER"; data.language = "ur"; }
  // GFS-UNIFIED-CUSTOMER-FLOW-001 (Task091): a chat whose order was cancelled, archived or expired by an operator (Admin) is closed, so the
  // customer is never offered payment for a closed order and can begin again with the welcome.
  if (["PAYMENT_METHOD", "PAYMENT_PENDING", "PAYMENT_GRACE", "COD_PENDING"].includes(state) && data.orderId) {
    const closedOrder = await db.prepare("SELECT 1 AS yes FROM orders WHERE id=? AND (cancelled_at IS NOT NULL OR archived_at IS NOT NULL OR state IN ('CANCELLED','EXPIRED'))").bind(data.orderId).first();
    if (closedOrder) { state = "CANCELLED"; data = { language: data.language, freeMessagingEvidence: data.freeMessagingEvidence }; }
  }
  let intentRow = data.intentId ? await db.prepare(`SELECT i.intent_id,i.workflow_version,i.order_id,i.state,i.advance_total_pkr,i.cod_enabled,i.cod_fee_pkr,i.cod_total_pkr,i.cod_policy_revision,i.collection_policy_hash,i.remittance_policy_hash,i.presentation_message_id,i.presented_at,i.deadline_at,pref.locale,o.order_number,o.total_payable
    FROM order_intents_priced i JOIN orders o ON o.id=i.order_id LEFT JOIN order_confirmation_intent_preferences pref ON pref.intent_id=i.intent_id WHERE i.intent_id=?`).bind(data.intentId).first<{ intent_id:string;workflow_version:string;order_id:string;state:string;advance_total_pkr:number;cod_enabled:number;cod_fee_pkr:number|null;cod_total_pkr:number|null;cod_policy_revision:string|null;collection_policy_hash:string|null;remittance_policy_hash:string|null;presentation_message_id:string|null;presented_at:string|null;deadline_at:string|null;locale:"en"|"ur"|null;order_number:string;total_payable:number }>():undefined;
  if (intentRow) {
    data.intentId = intentRow.intent_id;
    if (intentRow.locale === "en" || intentRow.locale === "ur") data.language = intentRow.locale;
    data.orderId ??= intentRow.order_id;
    data.orderNumber ??= intentRow.order_number;
    data.amountPkr ??= Number(intentRow.total_payable);
    if (Number(intentRow.cod_enabled) === 1 && intentRow.cod_fee_pkr !== null && intentRow.cod_total_pkr !== null) data.codQuote ??= {
      baseAmountPkr: Number(intentRow.advance_total_pkr), feePkr: Number(intentRow.cod_fee_pkr), totalPkr: Number(intentRow.cod_total_pkr),
      policyRevision: intentRow.cod_policy_revision ?? "", collectionPolicyHash: intentRow.collection_policy_hash ?? "", remittancePolicyHash: intentRow.remittance_policy_hash ?? ""
    };
  }
  // Task123: no automatic expiry. A past-deadline unresolved intent is held for operator review and stays actionable.
  const intentExpired = Boolean(intentRow && intentRow.state === "EXPIRED");
  const intentActive = Boolean(intentRow && intentRow.workflow_version === ORDER_INTENT_VERSION && ["PRESENTATION_PENDING","AWAITING_DECISION","ADVANCE_PENDING","COD_CONFIRM_PENDING"].includes(intentRow.state));
  let callbackOrigin: "OFFER" | "REVIEW" | undefined;
  if (message.context?.id) {
    const origin = await db.prepare("SELECT kind FROM outbound_messages WHERE provider_message_id=? LIMIT 1").bind(message.context.id).first<{ kind: string }>();
    if (origin?.kind === "CONVERSATION_OFFER") callbackOrigin = "OFFER";
    if (origin?.kind === "CONVERSATION_REVIEW") callbackOrigin = "REVIEW";
  }
  const codConfirmationReply = (orderNumber: string, total: number) => orderIntentCodConfirmationText(orderNumber, total, data.language === "ur" ? "ur" : "en");
  if (state === "COD_PENDING" && (normalized === "CONFIRM_COD_ORDER" || normalized === "COD") && data.orderId) {
    // Only the winning event can recover its reply; this never reopens COD intake or changes the winning state.
    const confirmed = await db.prepare(`SELECT o.order_number,cod.quoted_total_pkr FROM orders o
      JOIN cod_order_details cod ON cod.order_id=o.id JOIN payments p ON p.order_id=o.id
      JOIN whatsapp_conversations c ON c.wa_id=? AND c.state='COD_PENDING' AND json_extract(c.state_data,'$.orderId')=o.id
      JOIN audit_log a ON a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='COD_ORDER_CONFIRMED' AND a.actor_type='CUSTOMER'
      WHERE o.id=? AND a.correlation_id=? AND o.state='COD_PENDING' AND o.payment_status='COD_PENDING'
      AND p.review_state='COD_PENDING' AND cod.status='COD_PENDING'
      AND json_extract(a.metadata_json,'$.baseAmountPkr')=cod.base_amount_pkr
      AND json_extract(a.metadata_json,'$.codFeePkr')=cod.cod_fee_pkr
      AND json_extract(a.metadata_json,'$.totalPkr')=cod.quoted_total_pkr
      AND json_extract(a.metadata_json,'$.policyRevision')=cod.policy_revision`)
      .bind(event.from, data.orderId, await customerTransactionReferenceHash(event.id)).first<{ order_number: string; quoted_total_pkr: number }>();
    if (confirmed) {
      const status = await sessionContent("ORDER_STATUS", "Use Check Order to see the current order and payment status.");
      const confirmation = codConfirmationReply(confirmed.order_number, Number(confirmed.quoted_total_pkr));
      await sendConversationReply(db, provider, event.from, event.id, confirmation, { buttons: [{ id: "CHECK_ORDER", title: whatsAppActionLabel(status, "CHECK_ORDER") }] }, `conversation_reply:${event.id}`, { kind: "COD_CONFIRMATION", locale: data.language, reactiveBudget });
      return true;
    }
  }
  const codAvailable = !recipientScopedTestOrder && Boolean(codSettings);
  if (checkoutMode !== "guided" && state === "FLOW_ACTIVE" && message.interactive?.nfm_reply?.response_json) {
    try {
      const flowData = JSON.parse(message.interactive.nfm_reply.response_json) as { orderId?: string; orderNumber?: string };
      const order = await getLatestOrderForWaId(db, event.from, flowData.orderId);
      if (order && (flowData.orderId || flowData.orderNumber) && (!flowData.orderId || flowData.orderId === order.id) && (!flowData.orderNumber || flowData.orderNumber === order.orderNumber)) {
        Object.assign(data, { orderId: order.id, orderNumber: order.orderNumber });
        await db.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_METHOD',state_data=?,last_inbound_message_id=?,updated_at=? WHERE wa_id=?").bind(JSON.stringify(data), event.id, new Date().toISOString(), event.from).run();
        return true;
      }
    } catch { /* Invalid Flow callbacks cannot supply trusted order references. */ }
  }
  if (state === "PAYMENT_METHOD" && data.orderId) {
    const orderSummary = await getPersistedOrderSummary(db, data.orderId);
    data.orderNumber = orderSummary.orderNumber;
    data.amountPkr = orderSummary.totalPayablePkr;
  }
  let nextState = state;
  let reply: string | null = null;
  const noPaymentRequest = () => data.language === "ur" ? "فی الحال کوئی تصدیق شدہ ادائیگی کا طریقہ دستیاب نہیں؛ کوئی ادائیگی کی درخواست نہیں بھیجی گئی۔" : "No verified payment method is currently available; no payment request was sent.";
  const advanceMethodBase = () => {
    const amount = Number(intentRow?.advance_total_pkr ?? data.amountPkr);
    if (!Number.isFinite(amount) || amount <= 0) return data.language === "ur" ? "اپنا ادائیگی کا طریقہ منتخب کریں۔" : "Choose your payment method.";
    return data.language === "ur" ? `💳 *ایڈوانس ادائیگی*\n*رقم: ${amount} روپے*\nادائیگی کا طریقہ منتخب کریں۔` : `💳 *Advance Payment*\n*Amount: Rs.${amount}*\nSelect your payment method.`;
  };
  // Task120: a separate concise consent line, shown before the payment-method tap that authorizes COD fallback; its exact text is hashed.
  const advanceMethodPrompt = async (): Promise<string> => {
    const base = advanceMethodBase();
    delete data.codFallbackDisclosure;
    if (!(codFallbackEnabled && data.codQuote && data.intentId && await orderIntentSchema0061(db))) return base;
    const locale = data.language === "ur" ? "ur" : "en";
    const amount = Number(intentRow?.advance_total_pkr ?? data.amountPkr);
    const cod = data.codQuote.totalPkr; const fee = data.codQuote.feePkr;
    const text = locale === "ur"
      ? `💳 *ایڈوانس ادائیگی*\n\n*رقم: ${formatPkr("ur", amount)}*\n\nادائیگی کا طریقہ منتخب کریں۔\n\n*⚠️ خصوصی نوٹ:*\n\nاگر 30 منٹ کے اندر ایڈوانس ادائیگی نہ کی گئی تو آپ کا آرڈر کیش آن ڈیلیوری پر بھیج دیا جائے گا، جس میں ${formatPkr("ur", fee)} اضافی کیش کلیکشن فیس شامل ہوگی۔\n\n*ڈلیوری پر کل ادائیگی: ${formatPkr("ur", cod)}*`
      : `💳 *Advance Payment*\n\n*Amount: Rs.${amount}*\n\nSelect your payment method.\n\n*⚠️ Special Note:*\n\nIf payment is not made within 30 minutes, your order will be dispatched on Cash on Delivery with an additional Rs.${fee} cash collection fee.\n\n*Total COD amount: Rs.${cod}*`;
    data.codFallbackDisclosure = await codFallbackDisclosure(text, locale, amount, data.codQuote.totalPkr, data.codQuote.feePkr);
    return text;
  };
  const underReviewNotice = () => data.language === "ur" ? "آپ کی رسید ایڈمن کے جائزے میں ہے۔ ادائیگی کی تصدیق تک آرڈر نہیں بھیجا جائے گا۔" : "Your receipt is under Admin review. The order will not be dispatched until payment is verified.";
  const quoteChangedNotice = () => data.language === "ur" ? "کوٹ یا آرڈر کی حالت تبدیل ہو چکی ہے؛ کوئی COD آرڈر جمع نہیں ہوا۔ نیا کوٹ دیکھ کر دوبارہ تصدیق کریں۔" : "The quote or order eligibility changed; no COD confirmation was applied. Check the fresh quote and confirm it again.";
  // Shows Image1 and records the exact COD quote it displays, so one tap on it is complete consent.
  // Task144: the full payment text of this reply and its order, so a graphical card can replace it (never both).
  let paymentDetails: { full: string; orderNumber: string } | undefined;
  const presentPaymentChoice = (orderNumber: string, advanceTotal: number) => {
    const feePkr = Number(codSettings!.fee_pkr);
    data.codQuote = { baseAmountPkr: advanceTotal, feePkr, totalPkr: codQuote(advanceTotal, feePkr), policyRevision: codSettings!.revision, collectionPolicyHash: codSettings!.collection_policy_hash, remittancePolicyHash: codSettings!.remittance_policy_hash };
    nextState = "PAYMENT_METHOD";
    showPaymentChoice = true;
    paymentChoiceAdvancePkr = advanceTotal;
    paymentChoiceCodPkr = data.codQuote.totalPkr;
    const full = paymentChoiceMessage(data.language ?? "en", orderNumber, advanceTotal, feePkr);
    paymentDetails = { full, orderNumber };
    return full;
  };
  const ensureProvisionalOrder = async () => {
    if (data.orderId) {
      const quote = await getPersistedOrderSummary(db, data.orderId);
      data.orderNumber = quote.orderNumber;
      return { orderId: data.orderId, orderNumber: quote.orderNumber, quote };
    }
    const submission = { fullName: data.fullName!, deliveryAddress: data.deliveryAddress!, nearbyPlace: data.nearbyPlace!, city: data.city!, contactNumber: data.contactNumber!, productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: data.province!, fertilizerSelected: data.fertilizerSelected ?? false, whatsappNumber: event.from };
    const key = `WHATSAPP:CHECKOUT:${data.checkoutId ?? event.from}`;
    try {
      const orderIntent = orderIntentAutomationEnabled && data.intentId && row?.id ? {
        intentId: data.intentId,
        conversationId: row.id,
        version: ORDER_INTENT_VERSION,
        locale: data.language === "ur" ? "ur" as const : "en" as const,
        ...(data.codQuote ? {
          codFeePkr: data.codQuote.feePkr,
          codTotalPkr: data.codQuote.totalPkr,
          codPolicyRevision: data.codQuote.policyRevision,
          collectionPolicyHash: data.codQuote.collectionPolicyHash,
          remittancePolicyHash: data.codQuote.remittancePolicyHash
        } : {})
      } satisfies OrderIntentPersistence : undefined;
      const result = await persistFlowSubmission(db, submission, undefined, key, event.from, orderIntent, recipientScopedTestOrder);
      data.orderId = result.orderId; data.orderNumber = result.orderNumber;
      const quote = await getPersistedOrderSummary(db, result.orderId);
      data.amountPkr = quote.totalPayablePkr;
      return { orderId: result.orderId, orderNumber: result.orderNumber, quote };
    } catch (error) {
      if (!(error instanceof OrderCooldownError)) throw error;
      const recovered = await db.prepare("SELECT o.id,o.order_number FROM order_requests r JOIN orders o ON o.id=r.order_id WHERE r.idempotency_key=?").bind(key).first<{ id: string; order_number: string }>();
      if (!recovered) throw error;
      data.orderId = recovered.id; data.orderNumber = recovered.order_number;
      const quote = await getPersistedOrderSummary(db, recovered.id);
      data.amountPkr = quote.totalPayablePkr;
      return { orderId: recovered.id, orderNumber: recovered.order_number, quote };
    }
  };
  const preSubmitStates = ["NEW", "LANGUAGE", "OFFER", "FERTILIZER", "PRODUCT", "PROVINCE", "FULL_NAME", "ADDRESS", "NEARBY", "CITY", "CONTACT", "REVIEW"];
  const feedback = state === "CANCELLED" ? data.cancellationFeedback : undefined;
  const feedbackReason = cancellationReasonFromAction(normalized);
  const intentActionState = Boolean(intentActive && intentRow && data.intentId && data.intentId === intentRow.intent_id);
  const intentExpiredStart = Boolean(intentExpired && normalized === "START");
  const intentExpiredChoice = Boolean(intentExpired && (expiredIntentChat ? !/^(START|STATUS|CHECK_ORDER|HELP|SUPPORT)$/.test(normalized) : /^(PAY_ADVANCE|PAY_COD|CANCEL|CANCEL_ORDER|ADVANCE_PAYMENT|COD)$/.test(normalized)));
  const intentCancelAction = Boolean(intentActionState && ["REVIEW","PAYMENT_METHOD","PAYMENT_PENDING"].includes(state) && /^(CANCEL|CANCEL_ORDER)$/.test(normalized));
  const preSubmitCancellation = preSubmitStates.includes(state) && !intentRow && !intentExpired && !intentCancelAction && (normalized === "CANCEL" || normalized === "CANCEL_ORDER" || (state === "OFFER" && normalized === "CANCEL_OFFER"));
  const actionAllowed = /^(STATUS|CHECK_ORDER|HELP|SUPPORT)$/.test(normalized)
    || intentExpiredStart
    || intentExpiredChoice
    || intentCancelAction
    || preSubmitCancellation
    || (state === "OFFER" && /^(CONTINUE_ORDER|CANCEL_OFFER|CANCEL_ORDER)$/.test(normalized))
    || (state === "FERTILIZER" && normalized === "CONTINUE_ORDER")
    || (state === "NEW" && normalized === "GET_FREE_PACKS")
    || (state === "CANCELLED" && (normalized === "START"
      || (feedback?.phase === "REASON" && (Boolean(feedbackReason) || normalized === "SKIP_FEEDBACK"))
      || (feedback?.phase === "SUGGESTION_DECISION" && /^(ADD_SUGGESTION|SKIP_SUGGESTION)$/.test(normalized))
      || (feedback?.phase === "SUGGESTION_TEXT" && (normalized === "SKIP_SUGGESTION" || Boolean(message.text?.body?.trim())))))
    || (["NEW", "PAYMENT_PENDING", "COMPLETE"].includes(state) && normalized === "START")
    || (state === "CANCELLED" && /^(CANCEL|CANCEL_ORDER)$/.test(normalized))
    || (normalized === "CANCEL" && Boolean(data.orderId) && ["PAYMENT_METHOD", "PAYMENT_PENDING", "PAYMENT_GRACE", "COD_PENDING", "PAYMENT_REVIEW", "COMPLETE"].includes(state))
    || (["COMPLETE", "COD_PENDING"].includes(state) && normalized === "NEW_ORDER")
    || (["COD_PENDING", "PAYMENT_REFERENCE", "PAYMENT_REVIEW"].includes(state) && normalized === "START")
    || (state === "LANGUAGE" && /^(LANG_EN|LANG_UR)$/.test(normalized))
    || (["FERTILIZER", "PRODUCT"].includes(state) && /^(YES|NO|ADD_FERTILIZER|SEEDS_ONLY)$/.test(normalized))
    || (state === "PROVINCE" && normalized.startsWith("PROVINCE_"))
    || (state === "REVIEW" && (/^(CONFIRM|CONFIRM_ORDER|PLACE_ORDER|BACK|CANCEL_ORDER)$/.test(normalized) || (normalized === "PAY_ADVANCE" && !data.paymentUnavailable) || (normalized === "PAY_COD" && codAvailable)))
    || (["PAYMENT_METHOD", "PAYMENT_PENDING"].includes(state) && Boolean(paymentMethodFromAction(normalized)))
    || (intentActionState && codFallbackEnabled && ["REVIEW", "PAYMENT_METHOD", "PAYMENT_PENDING"].includes(state) && normalized === ORDER_INTENT_CONSENT_ACTION)
    || (intentActionState && ["PAYMENT_METHOD", "PAYMENT_PENDING"].includes(state) && (normalized === "PAY_COD" && codAvailable || normalized === "PAY_ADVANCE"))
    || (state === "PAYMENT_METHOD" && /^(ADVANCE_PAYMENT|COD)$/.test(normalized))
    || (state === "COD_PENDING" && normalized === "ADVANCE_PAYMENT")
    || (state === "PAYMENT_GRACE" && Boolean(data.orderId) && /^(CONFIRM_COD|KEEP_ADVANCE|CANCEL_ORDER)$/.test(normalized));
  const semanticAction = /^(START|GET_FREE_PACKS|ACCEPT_COD_FALLBACK|LANG_.*|PAY_.*|PAYMENT_HELP|PROVINCE_.*|ADD_FERTILIZER|SEEDS_ONLY|PLACE_ORDER|CONFIRM(_ORDER)?|BACK|CONTINUE_ORDER|CANCEL(_ORDER|_OFFER)?|CANCEL_REASON_.*|SKIP_FEEDBACK|ADD_SUGGESTION|SKIP_SUGGESTION|FLOW_SUBMIT|ADVANCE_PAYMENT|COD|CONFIRM_COD_ORDER|KEEP_ADVANCE|CONFIRM_COD)$/.test(normalized) || Boolean(paymentMethodFromAction(normalized));
  const invalidAction = structuredActionInvalid || (Boolean(message.interactive || message.button || semanticAction) && !actionAllowed);
  let paymentSelection: { orderId: string; orderNumber: string; amount: number; method: PaymentMethod; locale: "en" | "ur"; message: string; idempotencyKey: string; config: ReturnType<typeof normalizePaymentMethodRow> } | undefined;
  let completePaymentMethods: Awaited<ReturnType<typeof completeEnabledPaymentMethods>> = [];
  let showPaymentChoice = false;
  let showAdvanceMethods = false;
  let showOrderIntentOptions = false;
  let repeatOrderIntentOptions = false;
  let paymentChoiceAdvancePkr: number | undefined;
  let paymentChoiceCodPkr: number | undefined;
  let feedbackOptions: ConversationReplyOptions | undefined;
  let pendingCancellationEvent: PendingCancellationEvent | undefined;
  let pendingCancellationFeedback: PendingCancellationFeedback | undefined;
  const presentOrderIntentOptions = async (locale: "en" | "ur") => {
      completePaymentMethods = await completeEnabledPaymentMethods(db, locale);
      if (completePaymentMethods.length === 0 && !codAvailable) {
        data.paymentUnavailable = true;
        reply = noPaymentRequest();
      } else {
        const quote = await quoteOrder(db, { productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: data.province ?? "", fertilizerSelected: data.fertilizerSelected ?? false }, { waId: event.from });
        data.checkoutId ??= crypto.randomUUID();
        data.intentId = data.checkoutId;
        data.codQuote = codAvailable ? {
          baseAmountPkr: quote.totalPayablePkr,
          feePkr: Number(codSettings!.fee_pkr),
          totalPkr: codQuote(quote.totalPayablePkr, Number(codSettings!.fee_pkr)),
          policyRevision: codSettings!.revision,
          collectionPolicyHash: codSettings!.collection_policy_hash,
          remittancePolicyHash: codSettings!.remittance_policy_hash
        } : undefined;
        try {
          const provisional = await ensureProvisionalOrder();
          const intent = await db.prepare("SELECT intent_id FROM order_confirmation_intents WHERE intent_id=? AND order_id=? AND workflow_version=? AND state='PRESENTATION_PENDING'").bind(data.intentId, provisional.orderId, ORDER_INTENT_VERSION).first<{ intent_id: string }>();
          if (!intent) {
            delete data.intentId;
            reply = data.language === "ur" ? "آرڈر کے اختیارات محفوظ نہیں ہو سکے۔ براہ کرم دوبارہ کوشش کریں۔" : "The order confirmation options could not be saved. Please try again.";
          } else {
            // The summary was shown and confirmed on the previous screen; this is the approved payment message (GFS-PAYMENT-MESSAGE-DESIGN-001).
            const fallbackDisclosed = codFallbackEnabled && Boolean(data.codQuote) && await orderIntentSchema0061(db);
            void fallbackDisclosed;
            reply = orderIntentPaymentMessage(locale, provisional.orderNumber, provisional.quote.totalPayablePkr, data.codQuote?.totalPkr, data.codQuote?.feePkr ?? Number(codSettings?.fee_pkr ?? 125), false);
            paymentDetails = { full: reply, orderNumber: provisional.orderNumber };
            // The exact text the customer sees before choosing is bound to any later fallback authorization.
            delete data.codFallbackDisclosure; // set only by the Advance method prompt that discloses the terms
            showOrderIntentOptions = true;
          }
        } catch (error) {
          if (!(error instanceof OrderCooldownError)) throw error;
          delete data.intentId;
          delete data.codQuote;
          data = { language: locale, freeMessagingEvidence: sessionFreeMessagingEvidence };
          nextState = "OFFER";
          reply = locale === "ur" ? "اس گھرانے کے لیے ایک حالیہ آرڈر موجود ہے۔ نیا فری بیج آرڈر دستیابی اور اہلیت کے بعد دیا جا سکتا ہے۔" : "A recent order exists for this household. A new free-seed request is subject to availability and eligibility.";
        }
      }
  };
  const presentOrderReview = async (locale: "en" | "ur", withCodTerms: boolean) => {
    const quote = await quoteOrder(db, { productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: data.province ?? "", fertilizerSelected: data.fertilizerSelected ?? false }, { waId: event.from });
    const itemLines = checkoutItemLines(quote.items, locale);
    let text = (await sessionContent("REVIEW", checkoutReviewLinesFromItems(itemLines, quote.deliveryFeePkr, quote.totalPayablePkr, locale).join("\n"), { orderSummaryItems: itemLines.join("\n"), deliveryFee: quote.deliveryFeePkr, orderTotal: quote.totalPayablePkr })).text;
    // Task149: a province corrected from the customer's city is shown before confirmation.
    const correctedName = data.provinceCorrectedFrom && data.province ? provinceDisplayName(data.province, locale) : undefined;
    if (correctedName) {
      const provinceLine = locale === "ur" ? `صوبہ: ${correctedName} (آپ کے شہر کے مطابق)` : `Province: ${correctedName} (based on your city)`;
      const lines = text.split("\n");
      const feeLine = lines.findIndex((line) => /delivery|ڈلیوری|ڈیلیوری/i.test(line) && line.includes(String(quote.deliveryFeePkr)));
      if (feeLine >= 0) lines.splice(feeLine, 0, provinceLine, ""); else lines.push("", provinceLine);
      text = lines.join("\n");
    }
    delete data.codReviewDisclosure;
    void withCodTerms; // Task120: the Order Summary carries no COD terms; consent is a separate step before the authorizing tap.
    reply = text;
  };
  if (intentExpiredChoice) {
    nextState = "EXPIRED";
    reply = orderIntentReminderText(30, data.language ?? "en", data.orderNumber);
    feedbackOptions = { buttons: [orderIntentNewOrderButton(data.language === "ur" ? "ur" : "en")] };
  }
  else if (intentExpiredStart) {
    nextState = "LANGUAGE";
    data = { freeMessagingEvidence: sessionFreeMessagingEvidence };
    reply = LANGUAGE_SELECTION_PROMPT;
  }
  else if (intentCancelAction && data.intentId) {
    const cancelled=await cancelOrderIntent(db,data.intentId,new Date());
    if(cancelled){
      const locale=data.language??"en",occurredAt=new Date().toISOString(),cancellationEventId=crypto.randomUUID(),originalStage:CancellationStage="REVIEW",conversationId=row?.id??crypto.randomUUID();
      pendingCancellationEvent={id:cancellationEventId,conversationId,maskedRef:maskCancellationReference(event.from),stage:originalStage,language:data.language??"UNKNOWN",providerEventId:`message:${event.id}`,occurredAt};
      const intentOrderNumber=data.orderNumber;
      data={language:data.language,cancellationFeedback:{eventId:cancellationEventId,originalStage,phase:"REASON",fertilizerSelected:Boolean(data.fertilizerSelected)}};
      nextState="CANCELLED";reply=`${cancellationConfirmation(locale,originalStage,intentOrderNumber)}\n\n${cancellationReasonPrompt(locale)}`;
      feedbackOptions={list:{buttonText:locale==="ur"?"وجہ منتخب کریں":"Choose a reason",rows:[...cancellationReasonRows(locale,Boolean(data.cancellationFeedback?.fertilizerSelected),codSettings?.fee_pkr),{id:"SKIP_FEEDBACK",title:locale==="ur"?"چھوڑیں":"Skip",description:locale==="ur"?"وجہ بتانا اختیاری ہے۔":"Sharing a reason is optional."}]}};
    }else{
      const outcome=await expireOrderIntent(db,data.intentId,new Date());
      nextState=outcome==="EXPIRED"?"EXPIRED":outcome==="PAYMENT_REVIEW"?"PAYMENT_REVIEW":state;
      reply=outcome==="EXPIRED"?orderIntentReminderText(30,data.language??"en",data.orderNumber):outcome==="PAYMENT_REVIEW"?(data.language==="ur"?"آپ کی رسید ایڈمن کے جائزے میں ہے۔ ادائیگی کی تصدیق تک آرڈر نہیں بھیجا جائے گا۔":"Your receipt is under Admin review. The order will not be dispatched until payment is verified."):(await sessionContent("ORDER_STATUS","The order is already confirmed or otherwise no longer cancellable.",{orderNumber:data.orderNumber??""})).text;
    }
  }
  else if (intentActionState && codFallbackEnabled && ["REVIEW", "PAYMENT_METHOD", "PAYMENT_PENDING"].includes(state) && normalized === ORDER_INTENT_CONSENT_ACTION && structuredAction && structuredContextValid && data.orderId && data.intentId && data.codFallbackDisclosure && data.codQuote) {
    // Task123: explicit, separately tapped consent to the concise fallback disclosed in the reminder (hash = exact transmitted text).
    const recorded = await recordCodFallbackAuthorization(db, { intentId: data.intentId, orderId: data.orderId, disclosure: data.codFallbackDisclosure, consentAction: "PAY_ADVANCE", providerEventId: event.id });
    repeatOrderIntentOptions = true;
    reply = recorded === "NOT_RECORDED" ? (data.language === "ur" ? "اجازت درج نہیں ہوئی؛ آرڈر تبدیل نہیں ہوا۔" : "Your choice was not recorded and the order is unchanged.") : orderIntentConsentAcceptedText(data.language === "ur" ? "ur" : "en", data.codQuote.totalPkr);
  }
  else if (intentActionState && ["REVIEW", "PAYMENT_METHOD", "PAYMENT_PENDING", "COD_CONFIRM"].includes(state) && (invalidAction && ["REVIEW", "COD_CONFIRM"].includes(state) || state === "REVIEW" && !/^(PAY_ADVANCE|PAY_COD|STATUS|CHECK_ORDER|HELP|SUPPORT)$/.test(normalized))) {
    nextState = "REVIEW";
    repeatOrderIntentOptions = true;
    const repeatOrderNumber = String(intentRow!.order_number ?? data.orderNumber ?? "");
    const full = orderIntentPaymentMessage(data.language === "ur" ? "ur" : "en", repeatOrderNumber, Number(intentRow!.advance_total_pkr), data.codQuote?.totalPkr, data.codQuote?.feePkr ?? 125, Boolean(data.codFallbackDisclosure));
    paymentDetails = { full, orderNumber: repeatOrderNumber };
    reply = `${data.language === "ur" ? "اس پیغام سے کوئی تبدیلی نہیں ہوئی۔" : "Nothing was changed by that message."}\n\n${full}`;
  }
  else if (intentRow?.state === "PAYMENT_REVIEW" && /^(PAY_ADVANCE|PAY_COD|CANCEL|CANCEL_ORDER)$/.test(normalized)) { reply = underReviewNotice(); }
  else if (invalidAction) { reply = (await sessionContent("VALIDATION", "Please choose one of the listed options.")).text; }
  else if (preSubmitCancellation) {
    const locale = data.language ?? "en";
    const occurredAt = new Date().toISOString();
    const cancellationEventId = crypto.randomUUID();
    const originalStage = callbackOrigin ?? cancellationStageForState(state);
    const conversationId = row?.id ?? crypto.randomUUID();
    pendingCancellationEvent = { id: cancellationEventId, conversationId, maskedRef: maskCancellationReference(event.from), stage: originalStage, language: data.language ?? "UNKNOWN", providerEventId: `message:${event.id}`, occurredAt };
    nextState = "CANCELLED";
    data = { language: data.language, freeMessagingEvidence: sessionFreeMessagingEvidence, cancellationFeedback: { eventId: cancellationEventId, originalStage, phase: "REASON", fertilizerSelected: Boolean(data.fertilizerSelected) } };
    reply = `${cancellationConfirmation(locale, originalStage)}\n\n${cancellationReasonPrompt(locale)}`;
    feedbackOptions = { list: { buttonText: locale === "ur" ? "وجہ منتخب کریں" : "Choose a reason", rows: [
      ...cancellationReasonRows(locale, Boolean(data.cancellationFeedback!.fertilizerSelected), codSettings?.fee_pkr),
      { id: "SKIP_FEEDBACK", title: locale === "ur" ? "چھوڑیں" : "Skip", description: locale === "ur" ? "وجہ بتانا اختیاری ہے۔" : "Sharing a reason is optional." }
    ] } };
  }
  else if (state === "CANCELLED" && feedback?.phase === "REASON" && feedbackReason) {
    const locale = data.language ?? "en";
    const recovery = cancellationRecovery(feedbackReason, locale, codSettings?.fee_pkr);
    data.cancellationFeedback = { ...feedback, phase: "SUGGESTION_DECISION", reasonCode: feedbackReason };
    pendingCancellationFeedback = { cancellationEventId: feedback.eventId, eventType: "REASON", reasonCode: feedbackReason, recoveryCode: recovery?.code, responseOutcome: "REASON_SELECTED", providerEventId: `message:${event.id}`, occurredAt: new Date().toISOString() };
    reply = cancellationSuggestionPrompt(locale, recovery?.text);
    feedbackOptions = { buttons: [{ id: "ADD_SUGGESTION", title: locale === "ur" ? "تجویز دیں" : "Add suggestion" }, { id: "SKIP_SUGGESTION", title: locale === "ur" ? "چھوڑیں" : "Skip" }] };
  }
  else if (state === "CANCELLED" && feedback?.phase === "REASON" && normalized === "SKIP_FEEDBACK") {
    data.cancellationFeedback = { ...feedback, phase: "COMPLETE" };
    pendingCancellationFeedback = { cancellationEventId: feedback.eventId, eventType: "SKIPPED", responseOutcome: "FEEDBACK_SKIPPED", providerEventId: `message:${event.id}`, occurredAt: new Date().toISOString() };
    reply = cancellationFeedbackComplete(data.language ?? "en");
  }
  else if (state === "CANCELLED" && feedback?.phase === "SUGGESTION_DECISION" && normalized === "ADD_SUGGESTION") {
    data.cancellationFeedback = { ...feedback, phase: "SUGGESTION_TEXT" };
    pendingCancellationFeedback = { cancellationEventId: feedback.eventId, eventType: "OUTCOME", reasonCode: feedback.reasonCode, responseOutcome: "SUGGESTION_REQUESTED", providerEventId: `message:${event.id}`, occurredAt: new Date().toISOString() };
    reply = cancellationSuggestionPrompt(data.language ?? "en");
    feedbackOptions = { buttons: [{ id: "SKIP_SUGGESTION", title: data.language === "ur" ? "چھوڑیں" : "Skip" }] };
  }
  else if (state === "CANCELLED" && ["SUGGESTION_DECISION", "SUGGESTION_TEXT"].includes(feedback?.phase ?? "") && normalized === "SKIP_SUGGESTION") {
    data.cancellationFeedback = { ...feedback!, phase: "COMPLETE" };
    pendingCancellationFeedback = { cancellationEventId: feedback!.eventId, eventType: "SKIPPED", reasonCode: feedback!.reasonCode, responseOutcome: "SUGGESTION_SKIPPED", providerEventId: `message:${event.id}`, occurredAt: new Date().toISOString() };
    reply = cancellationFeedbackComplete(data.language ?? "en");
  }
  else if (state === "CANCELLED" && feedback?.phase === "SUGGESTION_TEXT" && message.text?.body?.trim()) {
    const suggestion = sanitizeCancellationSuggestion(message.text.body);
    if (!suggestion) {
      reply = data.language === "ur" ? "براہ کرم 300 حروف تک تجویز دیں، یا چھوڑ دیں۔" : "Please keep the suggestion to 300 characters, or skip it.";
      feedbackOptions = { buttons: [{ id: "SKIP_SUGGESTION", title: data.language === "ur" ? "چھوڑیں" : "Skip" }] };
    } else {
      const occurredAt = new Date().toISOString();
      data.cancellationFeedback = { ...feedback, phase: "COMPLETE" };
      pendingCancellationFeedback = { cancellationEventId: feedback.eventId, eventType: "SUGGESTION", reasonCode: feedback.reasonCode, suggestion, responseOutcome: "SUGGESTION_PROVIDED", providerEventId: `message:${event.id}`, occurredAt, suggestionExpiresAt: new Date(Date.parse(occurredAt) + 90 * 24 * 60 * 60 * 1000).toISOString() };
      reply = cancellationFeedbackComplete(data.language ?? "en");
    }
  }
  else if (state === "PAYMENT_GRACE" && data.orderId && /^(CONFIRM_COD|KEEP_ADVANCE|CANCEL_ORDER)$/.test(normalized)) {
    const policy = codAvailable ? { feePkr: Number(codSettings!.fee_pkr), revision: codSettings!.revision, collectionPolicyHash: codSettings!.collection_policy_hash, remittancePolicyHash: codSettings!.remittance_policy_hash, testHold: codTestHoldForAdmission(codRolloutMode) } : undefined;
    const choice = normalized === "CONFIRM_COD" ? "CONFIRMED_COD" : normalized === "KEEP_ADVANCE" ? "KEPT_ADVANCE" : "CANCELLED";
    const resolved = await resolvePaymentReminderCodFallback(db, data.orderId, event.from, choice, event.id, policy);
    if (resolved === "CONFIRMED") { nextState = "COD_PENDING"; reply = data.language === "ur" ? `آرڈر ${data.orderNumber ?? ""} COD کے لیے تصدیق ہو گیا۔ ڈیلیوری پر ${Number(data.amountPkr ?? 0) + 125} روپے ادا کریں۔` : `Order ${data.orderNumber ?? ""} is confirmed for COD. Pay Rs.${Number(data.amountPkr ?? 0) + 125} on delivery.`; }
    else if (resolved === "KEPT_ADVANCE") { nextState = "PAYMENT_PENDING"; reply = data.language === "ur" ? "ایڈوانس ادائیگی برقرار ہے۔ آرڈر زیرِ التوا رہے گا؛ آپ ادائیگی کی رسید بھیج سکتے ہیں۔" : "Advance payment is retained. The order remains unpaid and pending; you may send the payment receipt."; }
    else if (resolved === "CANCELLED") { nextState = "CANCELLED"; data = { language: data.language, freeMessagingEvidence: sessionFreeMessagingEvidence }; reply = data.language === "ur" ? "آپ کا زیرِ التوا آرڈر منسوخ کر دیا گیا ہے۔" : "Your pending order has been cancelled."; }
    else reply = data.language === "ur" ? "آرڈر کی حالت تبدیل ہو چکی ہے؛ کوئی COD تبدیلی نہیں کی گئی۔" : "The order is no longer eligible; no COD change was applied.";
  }
  else if (state === "COD_PENDING" && normalized === "ADVANCE_PAYMENT") { reply = data.language === "ur" ? "یہ آرڈر پہلے ہی COD کے لیے تصدیق ہو چکا ہے۔ حالت دیکھنے کے لیے Check Order استعمال کریں۔" : "This order is already confirmed for Cash on Delivery. Use Check Order to view its status."; }
  else if (state === "CANCELLED" && /^(CANCEL|CANCEL_ORDER)$/.test(normalized)) { reply = cancellationFeedbackComplete(data.language ?? "en"); feedbackOptions = { buttons: [orderIntentNewOrderButton(data.language === "ur" ? "ur" : "en")] }; }
  else if (normalized === "CANCEL" && data.orderId) {
    // Task092: typed cancel for an open order outside the 30-minute workflow.
    const locale = data.language === "ur" ? "ur" : "en";
    const orderNumber = data.orderNumber ?? "";
    if (await cancelOpenOrderByCustomer(db, data.orderId, event.id)) {
      nextState = "CANCELLED"; data = { language: data.language, freeMessagingEvidence: sessionFreeMessagingEvidence };
      reply = locale === "ur" ? `آرڈر ${orderNumber} منسوخ کر دیا گیا ہے۔ کوئی ادائیگی واجب نہیں۔` : `Order ${orderNumber} has been cancelled. No payment is due.`;
      feedbackOptions = { buttons: [orderIntentNewOrderButton(locale)] };
    } else {
      reply = locale === "ur" ? `آرڈر ${orderNumber} کی تصدیق یا ادائیگی ہو چکی ہے، اس لیے یہاں منسوخ نہیں ہو سکتا۔ آپ کی درخواست ہماری ٹیم کے جائزے کے لیے درج کر لی گئی ہے۔` : `Order ${orderNumber} is already confirmed or paid, so it cannot be cancelled here. Your request has been recorded for review by our team.`;
      feedbackOptions = { buttons: [{ id: "CHECK_ORDER", title: locale === "ur" ? "آرڈر چیک کریں" : "Check Order" }] };
    }
  }
  else if (normalized === "CANCEL") { nextState = "CANCELLED"; data = { language: data.language, freeMessagingEvidence: sessionFreeMessagingEvidence }; reply = data.language === "ur" ? "یہ غیر جمع شدہ آرڈر منسوخ کر دیا گیا ہے۔ کوئی آرڈر یا ادائیگی نہیں بنائی گئی۔ دوبارہ شروع کرنے کے لیے START لکھیں۔" : "This unsubmitted order entry is cancelled. No order or payment was created. Reply START to begin again."; }
  else if (normalized === "BACK" && state === "REVIEW") { nextState = "CONTACT"; reply = (await sessionContent("FIELD_CONTACT_NUMBER", "Please reply with your contact number.")).text; }
  else if (/^(STATUS|CHECK_ORDER)$/i.test(normalized)) { const locale = data.language ?? "en"; const order = await getLatestOrderForWaId(db, event.from, data.orderId); const status = await sessionContent("ORDER_STATUS", "Use Check Order to see the current order and payment status."); const paymentStatusCopy = order ? await paymentCopyForOrder(db, order.id, "status_copy", locale) : undefined; reply = order ? `${paymentStatusCopy ?? status.text}\n${formatCustomerOrderStatus(order, locale)}` : locale === "ur" ? "اس واٹس ایپ گفتگو کے لیے کوئی آرڈر نہیں ملا۔" : "No order was found for this WhatsApp conversation."; }
  else if (/^(HELP|SUPPORT)$/i.test(normalized)) { reply = (await sessionContent("SUPPORT", "Reply START to begin, STATUS to check an order, or CANCEL to stop the current order entry.")).text; }
  else if ((state === "NEW" && normalized === "GET_FREE_PACKS")) { nextState = "OFFER"; reply = (await sessionContent("OFFER", "Choose whether to continue your free seed order or cancel this unsubmitted request.")).text; }
  else if (state === "CANCELLED" && normalized === "START" && feedback?.eventId) {
    pendingCancellationFeedback = { cancellationEventId: feedback.eventId, eventType: "RESTARTED", reasonCode: feedback.reasonCode, responseOutcome: "RESTARTED", providerEventId: `message:${event.id}`, occurredAt: new Date().toISOString() };
    nextState = "LANGUAGE";
    data = { freeMessagingEvidence: sessionFreeMessagingEvidence };
    reply = LANGUAGE_SELECTION_PROMPT;
  }
  else if (state === "CANCELLED" && normalized === "START") { nextState = "LANGUAGE"; data = { freeMessagingEvidence: sessionFreeMessagingEvidence }; reply = LANGUAGE_SELECTION_PROMPT; }
  else if (state === "NEW" && (normalized === "START" || Boolean(text))) { nextState = "LANGUAGE"; reply = LANGUAGE_SELECTION_PROMPT; }
  else if (state === "LANGUAGE" && (normalized === "LANG_EN" || normalized === "LANG_UR")) { data.language = normalized === "LANG_UR" ? "ur" : "en"; nextState = "OFFER"; reply = (await sessionContent("OFFER", "Choose whether to continue your free seed order or cancel this unsubmitted request.")).text; }
  else if (state === "LANGUAGE") { reply = LANGUAGE_SELECTION_PROMPT; }
  else if ((state === "OFFER" || state === "FERTILIZER") && normalized === "CONTINUE_ORDER") { if (state === "OFFER" && orderIntentAutomationEnabled && checkoutMode === "guided") data.checkoutId ??= crypto.randomUUID(); nextState = checkoutMode === "guided" ? "FERTILIZER" : "FLOW_ACTIVE"; reply = (await sessionContent("FERTILIZER", "Would you like to add Micro Nutrients Fertilizer, or continue with seeds only?")).text; }
  else if (state === "OFFER" && normalized === "CANCEL_ORDER") { nextState = "CANCELLED"; data = { language: data.language, freeMessagingEvidence: sessionFreeMessagingEvidence }; reply = data.language === "ur" ? "یہ غیر جمع شدہ آرڈر منسوخ کر دیا گیا ہے۔ کوئی آرڈر یا ادائیگی نہیں بنائی گئی۔ دوبارہ شروع کرنے کے لیے START لکھیں۔" : "This unsubmitted order entry is cancelled. No order or payment was created. Reply START to begin again."; }
  // The question for this step was blocked and never reached the customer, so this message cannot be its answer.
  else if ((data as { unseenPromptState?: unknown }).unseenPromptState === state && state in TYPED_STEP_PROMPTS) {
    const prompt = TYPED_STEP_PROMPTS[state as keyof typeof TYPED_STEP_PROMPTS];
    reply = (await sessionContent(prompt.key, prompt.fallback)).text;
  }
  else if (state === "FULL_NAME") { if (!guidedFieldIsValid(state, text)) reply = (await sessionContent("VALIDATION", "Please enter a valid full name.")).text; else { data.fullName = text; nextState = "ADDRESS"; reply = (await sessionContent("FIELD_DELIVERY_ADDRESS", "Please reply with your complete delivery address.")).text; } }
  else if (state === "ADDRESS") { if (!guidedFieldIsValid(state, text)) reply = (await sessionContent("VALIDATION", "Please enter a complete delivery address.")).text; else { data.deliveryAddress = text; nextState = "NEARBY"; reply = (await sessionContent("FIELD_NEARBY_PLACE", "Please reply with a nearby famous place.")).text; } }
  else if (state === "NEARBY") { if (!guidedFieldIsValid(state, text)) reply = (await sessionContent("VALIDATION", "Please enter a nearby famous place.")).text; else { data.nearbyPlace = text; nextState = "CITY"; reply = (await sessionContent("FIELD_CITY", "Please reply with your city.")).text; } }
  else if (state === "CITY") { if (!guidedFieldIsValid(state, text)) reply = (await sessionContent("VALIDATION", "Please enter a valid city.")).text; else {
      data.city = text;
      // A recognized city settles the province; the list is shown only when nothing names one.
      const enabled = ((await db.prepare("SELECT province FROM province_delivery_rates WHERE enabled=1 ORDER BY province").all<{ province: string }>()).results ?? []).map((item) => item.province);
      if (data.provinceGroup && !data.province) {
        // A shared-fee button was tapped: resolve from city and address. A province outside that fee is applied and
        // flagged so the Order Summary says it came from the city.
        const resolved = resolveProvinceFromDetails(enabled, { city: text, address: data.deliveryAddress, nearby: data.nearbyPlace });
        if (resolved) {
          if (!data.provinceGroup.provinces.some((item) => item.toLowerCase() === resolved.toLowerCase())) data.provinceCorrectedFrom = data.provinceGroup.provinces.join("/");
          data.province = resolved; delete data.provinceGroup; nextState = "CONTACT"; reply = (await sessionContent("FIELD_CONTACT_NUMBER", "Please reply with your contact number.")).text;
        } else { data.provinceClarify = [...data.provinceGroup.provinces]; nextState = "PROVINCE"; reply = PROVINCE_CLARIFY_TEXT[data.language === "ur" ? "ur" : "en"]; }
      } else {
        // A recognized city in another enabled province corrects the earlier choice; the Order Summary shows it.
        const fromCity = data.province ? resolveProvinceFromDetails(enabled, { city: text }) : undefined;
        if (fromCity && data.province && fromCity.toLowerCase() !== data.province.toLowerCase()) { data.provinceCorrectedFrom = data.province; data.province = fromCity; }
        nextState = "CONTACT"; reply = (await sessionContent("FIELD_CONTACT_NUMBER", "Please reply with your contact number.")).text;
      }
    } }
  else if (state === "CONTACT") {
    if (!guidedFieldIsValid(state, text)) {
      reply = (await sessionContent("VALIDATION", "Please enter a valid contact number.")).text;
    } else {
      data.contactNumber = normalizeMobileContactNumber(text) ?? text;
      data.checkoutId ??= crypto.randomUUID();
      nextState = "REVIEW";
      const locale = data.language ?? "en";
      // The options are a reply, so every customer gets them and the 30-minute deadline. Only the later reminders
      // need verified free delivery; expiry never depends on any message.
      const intentFlow = orderIntentAutomationEnabled && checkoutMode === "guided" && Boolean(row?.id);
      if (intentFlow) {
        completePaymentMethods = await completeEnabledPaymentMethods(db, locale);
        if (completePaymentMethods.length === 0 && !codAvailable) { data.paymentUnavailable = true; reply = noPaymentRequest(); }
        else await presentOrderReview(locale, true);
      } else {
        await presentOrderReview(locale, false);
      }
    }
  }
  else if (state === "PRODUCT") { if (!/^(YES|SEEDS_ONLY|ADD_FERTILIZER)$/i.test(normalized)) { reply = (await sessionContent("VALIDATION", "Please choose one of the listed options.")).text; } else { data.fertilizerSelected = normalized === "ADD_FERTILIZER"; nextState = "PROVINCE"; reply = (await sessionContent("PROVINCE_DELIVERY", "Choose your province for delivery.")).text; } }
  else if (state === "PROVINCE") {
    const clarify = data.provinceClarify;
    const groupFee = clarify ? undefined : new RegExp("^" + PROVINCE_GROUP_PREFIX + "(\\d{1,6})$").exec(normalized)?.[1];
    if (groupFee !== undefined) {
      // Task143: one button covers every province with this fee; the fee is read again from the live tariffs.
      const members = ((await db.prepare("SELECT province FROM province_delivery_rates WHERE enabled=1 AND delivery_fee_pkr=? ORDER BY province").bind(Number(groupFee)).all<{ province: string }>()).results ?? []).map((item) => item.province);
      if (!members.length) reply = (await sessionContent("VALIDATION", "Please choose one of the listed options.")).text;
      else {
        if (members.length === 1) { data.province = members[0]; delete data.provinceGroup; nextState = "FULL_NAME"; reply = (await sessionContent("FIELD_FULL_NAME", "Please reply with your full name.")).text; }
        else {
          // GFS-DELIVERY-BUTTONS-002 (owner, 2026-12-28): the three buttons are enough; no second province list.
          // The exact province is read from the city (then the address) at the city step.
          delete data.province; data.provinceGroup = { feePkr: Number(groupFee), provinces: members };
          nextState = "FULL_NAME"; reply = (await sessionContent("FIELD_FULL_NAME", "Please reply with your full name.")).text;
        }
      }
    } else {
      const provinceChoice = normalized.startsWith("PROVINCE_") ? normalized.slice(9).replace(/_/g, " ") : text;
      try {
        const quote = await quoteOrder(db, { productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: provinceChoice, fertilizerSelected: data.fertilizerSelected ?? false }, { waId: event.from });
        if (clarify && !clarify.some((item) => item.toLowerCase() === quote.province.toLowerCase())) throw new Error("PROVINCE_NOT_OFFERED");
        data.province = quote.province; delete data.provinceGroup; delete data.provinceCorrectedFrom;
        if (clarify && data.city) { delete data.provinceClarify; nextState = "CONTACT"; reply = (await sessionContent("FIELD_CONTACT_NUMBER", "Please reply with your contact number.")).text; }
        else { delete data.provinceClarify; nextState = "FULL_NAME"; reply = (await sessionContent("FIELD_FULL_NAME", "Please reply with your full name.")).text; }
      } catch { reply = (await sessionContent("VALIDATION", "Please choose one of the listed options.")).text; }
    }
  }
  else if (state === "FERTILIZER") { if (!/^(YES|NO|ADD_FERTILIZER|SEEDS_ONLY)$/i.test(normalized)) reply = (await sessionContent("VALIDATION", "Please choose one of the listed options.")).text; else { data.fertilizerSelected = /^(YES|ADD_FERTILIZER)$/i.test(normalized); nextState = "PROVINCE"; reply = (await sessionContent("PROVINCE_DELIVERY", "Choose your province for delivery.")).text; } }
  else if (orderIntentAutomationEnabled && intentActionState && data.orderId && ["REVIEW", "PAYMENT_METHOD", "PAYMENT_PENDING"].includes(state) && (normalized === "PAY_COD" || state === "PAYMENT_METHOD" && normalized === "COD")) {
    const intentId = data.intentId!;
    const choiceState = state as "REVIEW" | "PAYMENT_METHOD" | "PAYMENT_PENDING";
    let finalized: "CREATED" | "NOT_ELIGIBLE" = "NOT_ELIGIBLE";
    // Typed text, or a prompt without a recorded quote, never confirms.
    if (structuredAction && structuredContextValid && codAvailable && data.codQuote) {
      const selected = choiceState === "PAYMENT_PENDING"
        ? await switchIntentAdvanceToCod(db, intentId, data.orderId, await customerTransactionReferenceHash(event.from), await customerTransactionReferenceHash(event.id))
        : await setOrderIntentChoiceState(db, intentId, "COD_CONFIRM_PENDING");
      if (selected) finalized = await finalizeCodOrder(db, data.orderId, data.codQuote, event.id, event.from, originalStateData, codTestHoldForAdmission(codRolloutMode), intentId, { conversationState: choiceState, evidence: { consentSource: "WHATSAPP_INTERACTIVE", orderNumber: data.orderNumber ?? "", promptHash: String((data as ConversationData & { consumedPromptHash?: unknown }).consumedPromptHash ?? "") } });
    }
    if (finalized === "CREATED") {
      nextState = "COD_PENDING";
      reply = codConfirmationReply(data.orderNumber ?? "", data.codQuote!.totalPkr);
    } else {
      const outcome = await expireOrderIntent(db, intentId);
      const review = await db.prepare("SELECT p.review_state,EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=p.order_id AND r.payment_id=p.id) AS receipt FROM payments p WHERE p.order_id=?").bind(data.orderId).first<{ review_state: string; receipt: number }>();
      if (outcome === "EXPIRED") { nextState = "EXPIRED"; reply = orderIntentReminderText(30, data.language ?? "en", data.orderNumber); }
      else if (outcome === "PAYMENT_REVIEW" || review?.review_state === "REVIEW" || Number(review?.receipt ?? 0) === 1) { nextState = "PAYMENT_REVIEW"; reply = underReviewNotice(); }
      else { reply = data.language === "ur" ? "COD کی تصدیق محفوظ نہیں ہوئی؛ آرڈر تبدیل نہیں ہوا۔ آرڈر چیک کریں۔" : "COD confirmation was not recorded and the order is unchanged. Use Check Order."; }
    }
  }
  else if (orderIntentAutomationEnabled && intentActionState && data.orderId && ["PAYMENT_METHOD", "PAYMENT_PENDING"].includes(state) && normalized === "PAY_ADVANCE") {
    nextState = "PAYMENT_METHOD";
    showAdvanceMethods = true;
    reply = await advanceMethodPrompt();
  }
  else if (state === "REVIEW" && /^(PAY_ADVANCE|PAY_COD)$/.test(normalized)) {
    if (!data.fullName || !data.deliveryAddress || !data.nearbyPlace || !data.city || !data.contactNumber || !data.province) { nextState = "FULL_NAME"; data = { language: data.language, freeMessagingEvidence: sessionFreeMessagingEvidence }; reply = (await sessionContent("FIELD_FULL_NAME", "Please reply with your full name.")).text; }
    else if (orderIntentAutomationEnabled && data.intentId) {
      const transitioned = await setOrderIntentChoiceState(db, data.intentId, "ADVANCE_PENDING", new Date());
      if (!transitioned) {
        const outcome = await expireOrderIntent(db, data.intentId, new Date());
        nextState = outcome === "PAYMENT_REVIEW" ? "PAYMENT_REVIEW" : "EXPIRED";
        reply = outcome === "PAYMENT_REVIEW" ? (data.language === "ur" ? "آپ کی رسید ایڈمن کے جائزے میں ہے۔ ادائیگی کی تصدیق تک آرڈر نہیں بھیجا جائے گا۔" : "Your receipt is under Admin review. The order will not be dispatched until payment is verified.") : orderIntentReminderText(30, data.language ?? "en", data.orderNumber);
      } else if (normalized === "PAY_ADVANCE") {
        try {
          const result = await ensureProvisionalOrder();
          data.orderId = result.orderId;
          nextState = "PAYMENT_METHOD";
          showAdvanceMethods = true;
          reply = await advanceMethodPrompt();
        } catch (error) { if (error instanceof OrderCooldownError) { nextState = "PAYMENT_PENDING"; data.orderNumber = error.orderNumber; reply = `You already have order ${error.orderNumber}.`; } else throw error; }
      }
    } else {
      try {
        const result = await ensureProvisionalOrder();
        if (normalized === "PAY_ADVANCE") { nextState = "PAYMENT_METHOD"; showAdvanceMethods = true; reply = await advanceMethodPrompt(); }
        else reply = presentPaymentChoice(result.orderNumber, Number(result.quote.totalPayablePkr));
      } catch (error) { if (error instanceof OrderCooldownError) { nextState = "PAYMENT_PENDING"; data.orderNumber = error.orderNumber; reply = `You already have order ${error.orderNumber}.`; } else throw error; }
    }
  }
  else if (state === "REVIEW") {
    if (!/^(CONFIRM|CONFIRM_ORDER|PLACE_ORDER)$/i.test(normalized)) reply = (await sessionContent("REVIEW", "Review your order. Tap Confirm Order to continue or Cancel Order to stop.")).text;
    else if (!data.fullName || !data.deliveryAddress || !data.nearbyPlace || !data.city || !data.contactNumber || !data.province) {
      nextState = "FULL_NAME"; data = { language: data.language, freeMessagingEvidence: sessionFreeMessagingEvidence };
      reply = (await sessionContent("FIELD_FULL_NAME", "I need to restart safely. Please reply with your full name.")).text;
    } else if (orderIntentAutomationEnabled && checkoutMode === "guided" && row?.id) {
      // Order Summary -> Confirm Order: the order and the 30-minute intent are created now, and a valid Confirm tap on the
      // summary that disclosed the COD terms is the recorded fallback authorization (GFS-CONFIRMATION-FALLBACK-001).
      await presentOrderIntentOptions(data.language ?? "en");
    } else if (codAvailable) {
      const submission = { fullName: data.fullName, deliveryAddress: data.deliveryAddress, nearbyPlace: data.nearbyPlace, city: data.city, contactNumber: data.contactNumber, productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: data.province, fertilizerSelected: data.fertilizerSelected ?? false, whatsappNumber: event.from };
      try {
        const result = await recoverPendingGuidedOrder(db, event.from, data) ?? await persistFlowSubmission(db, submission, undefined, `WHATSAPP:${event.id}`, event.from, undefined, recipientScopedTestOrder);
        data.orderId = result.orderId;
        data.orderNumber = result.orderNumber;
        const summary = ("quote" in result ? result.quote : undefined) ?? await getPersistedOrderSummary(db, result.orderId);
        data.amountPkr = summary.totalPayablePkr;
        reply = presentPaymentChoice(result.orderNumber, Number(summary.totalPayablePkr));
      } catch (error) {
        if (!(error instanceof OrderCooldownError)) throw error;
        nextState = "PAYMENT_PENDING";
        data.orderNumber = error.orderNumber;
        const nextDate = new Date(error.nextEligibleAt).toLocaleDateString(data.language === "ur" ? "ur-PK" : "en-PK", { timeZone: "Asia/Karachi" });
        reply = data.language === "ur" ? `آپ کا آرڈر ${error.orderNumber} پہلے سے موجود ہے۔ نیا آرڈر ${nextDate} کو دے سکتے ہیں۔` : `You already have order ${error.orderNumber}. You can request another order on ${nextDate}.`;
      }
    } else {
      const submission = { fullName: data.fullName, deliveryAddress: data.deliveryAddress, nearbyPlace: data.nearbyPlace, city: data.city, contactNumber: data.contactNumber, productCode: "FREE_5_PACK_VEGETABLE_SEEDS", province: data.province, fertilizerSelected: data.fertilizerSelected ?? false, whatsappNumber: event.from };
      try {
        const result = await recoverPendingGuidedOrder(db, event.from, data) ?? await persistFlowSubmission(db, submission, undefined, `WHATSAPP:${event.id}`, event.from, undefined, recipientScopedTestOrder);
        data.orderId = result.orderId; data.orderNumber = result.orderNumber;
        const summary = ("quote" in result ? result.quote : undefined) ?? await getPersistedOrderSummary(db, result.orderId);
        data.amountPkr = summary.totalPayablePkr;
        nextState = "PAYMENT_METHOD";
        showPaymentChoice = codAvailable;
        paymentChoiceAdvancePkr = Number(summary.totalPayablePkr);
        paymentChoiceCodPkr = paymentChoiceAdvancePkr + Number(codSettings?.fee_pkr ?? 125);
        reply = paymentChoiceMessage(data.language ?? "en", result.orderNumber, paymentChoiceAdvancePkr, Number(codSettings?.fee_pkr ?? 125), codAvailable);
      } catch (error) {
        if (!(error instanceof OrderCooldownError)) throw error;
        nextState = "PAYMENT_PENDING"; data.orderNumber = error.orderNumber;
        const nextDate = new Date(error.nextEligibleAt).toLocaleDateString(data.language === "ur" ? "ur-PK" : "en-PK", { timeZone: "Asia/Karachi" });
        reply = data.language === "ur" ? `آپ کا آرڈر ${error.orderNumber} پہلے سے موجود ہے۔ نیا آرڈر ${nextDate} کو دے سکتے ہیں۔` : `You already have order ${error.orderNumber}. You can request another order on ${nextDate}.`;
      }
    }
  }
  else if (state === "PAYMENT_METHOD" && normalized === "ADVANCE_PAYMENT" && data.orderId) {
    nextState = "PAYMENT_METHOD";
    showAdvanceMethods = true;
    if (!data.intentId) delete data.codQuote;
    reply = await advanceMethodPrompt();
  }
  else if (state === "PAYMENT_METHOD" && normalized === "COD" && data.orderId && codAvailable) {
    // Only a tap on the live Image1 button confirms COD. Typed text, or a prompt without a
    // recorded quote, shows Image1 again and changes nothing.
    const consented = structuredAction && structuredContextValid && Boolean(data.codQuote);
    const finalized = consented ? await finalizeCodOrder(db, data.orderId, data.codQuote, event.id, event.from, originalStateData, codTestHoldForAdmission(codRolloutMode), undefined, { conversationState: "PAYMENT_METHOD", evidence: { consentSource: "WHATSAPP_INTERACTIVE", orderNumber: data.orderNumber ?? "", promptHash: String((data as ConversationData & { consumedPromptHash?: unknown }).consumedPromptHash ?? "") } }) : "NOT_ELIGIBLE";
    if (finalized === "CREATED") {
      nextState = "COD_PENDING";
      reply = codConfirmationReply(data.orderNumber ?? "", data.codQuote!.totalPkr);
    } else {
      try {
        const summary = await getPersistedOrderSummary(db, data.orderId);
        const choice = presentPaymentChoice(summary.orderNumber, Number(summary.totalPayablePkr));
        reply = consented ? `${quoteChangedNotice()}\n\n${choice}` : choice;
      } catch {
        reply = data.language === "ur" ? "COD کوٹ دستیاب نہیں۔ آپ کا موجودہ آرڈر تبدیل نہیں ہوا۔" : "The COD quote is unavailable. Your existing order is unchanged.";
      }
    }
  }
  else if (["PAYMENT_METHOD", "PAYMENT_PENDING"].includes(state) && paymentMethodFromAction(normalized) && data.orderId) { const selectedMethod = paymentMethodFromAction(normalized)!; try { if (structuredAction && structuredContextValid && data.intentId && data.codFallbackDisclosure) await recordCodFallbackAuthorization(db, { intentId: data.intentId, orderId: data.orderId, disclosure: data.codFallbackDisclosure, consentAction: "PAY_ADVANCE", providerEventId: event.id }); const selected = await selectPaymentMethod(db, data.orderId, selectedMethod, data.language ?? "en", event.from, event.id, orderIntentAutomationEnabled ? data.intentId : undefined); if (paymentRemindersV2Enabled && paymentAutomationV2Enabled && !data.intentId) { const payment = await db.prepare("SELECT id FROM payments WHERE order_id=?").bind(data.orderId).first<{ id: string }>(); if (payment) await createPaymentV2Schedule(db, data.orderId, payment.id, new Date()); } nextState = "PAYMENT_PENDING"; reply = selected.message; paymentSelection = { orderId: data.orderId, orderNumber: selected.orderNumber, amount: selected.amount, method: selectedMethod, locale: data.language ?? "en", message: selected.message, idempotencyKey: selected.idempotencyKey, config: selected.config }; } catch { reply = data.language === "ur" ? "یہ ادائیگی کا طریقہ فی الحال دستیاب نہیں؛ کوئی ادائیگی کی درخواست نہیں بھیجی گئی۔" : "That payment method is not currently available; no payment request was sent."; } }
  else if (state === "PAYMENT_PENDING" && /^(HELP|PAYMENT_HELP)$/i.test(normalized)) { reply = (await sessionContent("ORDER_STATUS", "Upload your payment receipt here after payment. Garden Shop will review it manually.", { orderNumber: data.orderNumber ?? "" })).text; }
  // A Transaction ID typed before the receipt cannot be checked, so the receipt is asked for.
  else if (state === "PAYMENT_PENDING" && data.orderId && /^(?=.*\d)[A-Z0-9-]{6,40}$/i.test(text.trim())) { reply = data.language === "ur" ? "براہ کرم ادائیگی کی رسید کی تصویر یا اسکرین شاٹ یہاں بھیجیں۔ اس کے بغیر ٹرانزیکشن آئی ڈی چیک نہیں ہو سکتی۔" : "Please send a photo or screenshot of your payment receipt here. We cannot check a Transaction ID without it."; }
  else if (["PAYMENT_PENDING", "PAYMENT_REFERENCE", "PAYMENT_REVIEW"].includes(state) && normalized === "START") { const order = await getLatestOrderForWaId(db, event.from, data.orderId); const locale = data.language ?? "en"; reply = order ? formatCustomerOrderStatus(order, locale) : (await sessionContent("ORDER_STATUS", "Your order is still in progress. Upload the receipt or use Check Order.")).text; }
  else if (state === "PAYMENT_REFERENCE" || state === "PAYMENT_REVIEW") {
    const saved = await saveCustomerTransactionReference(db, event.from, data.orderId ?? "", text, event.id);
    if (saved === "SAVED" || saved === "ALREADY_SAVED") {
      nextState = "PAYMENT_REVIEW";
      reply = data.language === "ur" ? "ٹرانزیکشن حوالہ موصول ہو گیا۔ ادائیگی ایڈمن کے جائزے میں ہے اور اصل رقم کی تصدیق تک PAID نہیں ہو گی۔" : "Transaction reference received. Payment remains under Admin review and will not be marked PAID until actual account credit is verified.";
    } else if (saved === "REFERENCE_DUPLICATE") {
      reply = data.language === "ur" ? "یہ حوالہ پہلے استعمال ہو چکا ہے۔ اپنی رسید یا ادائیگی ایپ سے درست ٹرانزیکشن حوالہ بھیجیں۔" : "That reference was already used for this payment method. Check your receipt or payment app and send the correct transaction reference.";
    } else if (saved === "REFERENCE_ALREADY_SAVED") {
      nextState = "PAYMENT_REVIEW";
      reply = data.language === "ur" ? "حوالہ پہلے محفوظ ہو چکا ہے۔ ادائیگی ایڈمن کے جائزے میں ہے؛ دوبارہ کوئی حوالہ نہ بھیجیں۔" : "A transaction reference is already saved. Payment remains under Admin review; do not send a duplicate reference.";
    } else if (saved === "PAYMENT_NOT_IN_REVIEW") {
      reply = data.language === "ur" ? "ادائیگی کی حالت تبدیل نہیں ہوئی۔ آرڈر چیک کریں یا گارڈن شاپ سے رابطہ کریں۔" : "Payment remains unchanged. Use Check Order or contact Garden Shop for help.";
    } else {
      reply = data.language === "ur" ? "اپنی ادائیگی کی ایپ میں دکھایا گیا ٹرانزیکشن حوالہ 4 سے 80 حروف میں بھیجیں، آرڈر نمبر نہیں۔" : "Reply with the 4-80 character transaction reference shown in your payment app, not the order number.";
    }
  }
  else if (["COMPLETE", "COD_PENDING"].includes(state) && normalized === "NEW_ORDER") { nextState = "LANGUAGE"; data = { freeMessagingEvidence: sessionFreeMessagingEvidence }; reply = LANGUAGE_SELECTION_PROMPT; }
  else if (["COMPLETE", "COD_PENDING"].includes(state) && normalized === "START") { feedbackOptions = { buttons: [{ id: "CHECK_ORDER", title: data.language === "ur" ? "آرڈر چیک کریں" : "Check Order" }, { ...orderIntentNewOrderButton(data.language === "ur" ? "ur" : "en"), id: "NEW_ORDER" }] }; const order = await getLatestOrderForWaId(db, event.from, data.orderId); const status = order ? formatCustomerOrderStatus(order, data.language ?? "en") : undefined; reply = !status ? noPaymentRequest() : order!.codQuotedTotalPkr != null ? status : `${status}\n${noPaymentRequest()}`; }
  else if (state === "CANCELLED") { reply = cancellationFeedbackComplete(data.language ?? "en"); feedbackOptions = { buttons: [orderIntentNewOrderButton(data.language === "ur" ? "ur" : "en")] }; }
  if (!reply && state === "LANGUAGE") reply = LANGUAGE_SELECTION_PROMPT;
  // Text sent while the Advance/COD choice is still open repeats that choice.
  if (!reply && state === "PAYMENT_METHOD" && data.orderId && data.orderNumber && data.codQuote && !data.intentId && codAvailable) reply = presentPaymentChoice(data.orderNumber, Number(data.codQuote.baseAmountPkr));
  if (!reply && state === "PAYMENT_METHOD") reply = await advanceMethodPrompt();
  let recoveryReply = false;
  // A new ad click is left as before: that customer is asking for something.
  if (!reply && !interactionId && ORDER_PLACED_STATES.includes(state) && !/^(START|STATUS|CHECK_ORDER|HELP|SUPPORT)$/.test(normalized) && !(message as { referral?: unknown }).referral) {
    await recordSilentInbound(db, event.id, ORDER_PLACED_SILENCE);
    return true;
  }
  if (!reply) {
    recoveryReply = !interactionId;
    if (recoveryReply && Date.now() - Date.parse(data.recoveryRepliedAt ?? "") < RECOVERY_REPLY_QUIET_MS) {
      await recordSilentInbound(db, event.id, "RECOVERY_REPLY_RECENTLY_SENT");
      return true;
    }
    const invalidKey: WhatsAppTemplateKey = state === "PAYMENT_PENDING" ? "ORDER_STATUS" : state === "LANGUAGE" ? "WELCOME" : "VALIDATION";
    reply = (await sessionContent(invalidKey, "Please choose one of the listed options.", { orderNumber: data.orderNumber ?? "", amount: data.amountPkr })).text;
  }
  const sessionFlowToken = checkoutMode !== "guided" && state === "OFFER" && normalized === "CONTINUE_ORDER" && flowTokenSecret ? await createFlowToken(event.from, event.id, flowTokenSecret) : undefined;
  let provinceRows: Array<{ id: string; title: string; description: string }> = [];
  let provinceButtons: ProvinceDeliveryButtons | undefined;
  const province = nextState === "PROVINCE" ? await sessionContent("PROVINCE_DELIVERY", "Choose your province for delivery.") : undefined;
  if (province) {
    const enabledProvinces = (await db.prepare("SELECT province,delivery_fee_pkr FROM province_delivery_rates WHERE enabled=1 ORDER BY province").all<{ province: string; delivery_fee_pkr: number }>()).results ?? [];
    const provinceLocale = data.language === "ur" ? "ur" : "en";
    const clarify = data.provinceClarify;
    const buttonsAllowed = !clarify && (provinceButtonsMode === "PUBLIC" || (provinceButtonsMode === "TESTER_ONLY" && String(codTesterWaId ?? "").replace(/\D/g, "").length > 0 && String(codTesterWaId ?? "").replace(/\D/g, "") === String(event.from).replace(/\D/g, "")));
    if (buttonsAllowed) provinceButtons = provinceDeliveryButtons(enabledProvinces, provinceLocale);
    if (provinceButtons) {
      // Full province names and fees go in the body; the three titles are short (WhatsApp limit 20).
      if (!reply.includes(provinceButtons.body)) reply = `${reply}\n\n${provinceButtons.body}`;
    } else {
      const listed = clarify ? enabledProvinces.filter((row) => clarify.some((item) => item.toLowerCase() === row.province.toLowerCase())) : enabledProvinces;
      try {
        provinceRows = provinceDeliveryListRows(listed, data.language ?? "en");
      } catch {
        provinceRows = [];
      }
      if (clarify && reply === province.text) reply = PROVINCE_CLARIFY_TEXT[provinceLocale];
    }
    if (!provinceButtons && (!provinceRows.length || !province.listButtonLabel?.trim())) {
      nextState = state;
      reply = (await sessionContent("VALIDATION", "Province delivery options are temporarily unavailable. Please try again later.")).text;
    }
  }
  if (nextState === "PAYMENT_METHOD") {
    completePaymentMethods = await completeEnabledPaymentMethods(db, data.language ?? "en");
    if (showPaymentChoice) {
      showPaymentChoice = true;
    } else if (!completePaymentMethods.length) {
      nextState = "COMPLETE";
      reply = state === "REVIEW" ? `${reply}\n${noPaymentRequest()}` : noPaymentRequest();
    }
  }
  const previousContactNumber = data.contactNumber;
  const rawContactInput = typeof message.text?.body === "string" ? message.text.body : text;
  if (state === "CONTACT" && !guidedFieldIsValid(state, rawContactInput)) { nextState = "CONTACT"; delete data.contactNumber; reply = data.language === "ur" ? "\u0628\u0631\u0627\u06c1 \u06a9\u0631\u0645 \u0645\u0648\u0628\u0627\u0626ل \u0646\u0645\u0628\u0631 03XXXXXXXXX \u06cc\u0627 03XX-XXXXXXX \u0641\u0627\u0631\u0645\u06ccٹ \u0645\u06cc\u06ba \u0644\u06a9ھیں۔" : "Please enter a mobile number in 03XXXXXXXXX or 03XX-XXXXXXX format."; }
  if (state === "CONTACT" && !guidedFieldIsValid(state, rawContactInput) && previousContactNumber) data.contactNumber = previousContactNumber;
  if (state === "CONTACT" && nextState === "REVIEW" && data.contactNumber) data.contactNumber = normalizeMobileContactNumber(data.contactNumber) ?? data.contactNumber;
  const statusButtonStates = ["PAYMENT_PENDING", "PAYMENT_REFERENCE", "PAYMENT_REVIEW", "COD_PENDING"];
  const showStatusButton = statusButtonStates.includes(state) || nextState === "PAYMENT_REVIEW" || nextState === "COD_PENDING" || nextState === "COMPLETE";
  const [offer, fertilizer, status, payment] = await Promise.all([
    nextState === "OFFER" ? sessionContent("OFFER", "Choose whether to continue your free seed order or cancel this unsubmitted request.") : undefined,
    nextState === "FERTILIZER" ? sessionContent("FERTILIZER", "Would you like to add Micro Nutrients Fertilizer, or continue with seeds only?") : undefined,
    showStatusButton ? sessionContent("ORDER_STATUS", "Use Check Order to see the current order and payment status.") : undefined,
    completePaymentMethods.length ? sessionContent("PAYMENT", "Choose a verified payment method.") : undefined
  ]);
  const paymentOptions = completePaymentMethods.map((method) => ({ id: paymentActionId(method.method), title: paymentActionTitle(payment!, method) }));
  let options: ConversationReplyOptions = feedbackOptions ?? {};
  if (feedbackOptions) {
    // Cancellation is already effective; these controls collect optional feedback only.

  } else if ((state === "LANGUAGE" && !/^(LANG_EN|LANG_UR)$/.test(normalized)) || intentExpiredStart || (state === "CANCELLED" && normalized === "START") || (["COMPLETE", "COD_PENDING"].includes(state) && normalized === "NEW_ORDER") || (state === "NEW" && normalized !== "GET_FREE_PACKS" && Boolean(text))) {
    if (isFlowV2User(event.from) && !(nativeFlowAdmits(nativeFlow, event.from) && nativeFlow.ids[await activeChannel(db, event.from).catch(() => "PRIMARY" as const)].both)) {
      data.flowV2 = true;
      options = { buttons: [{ id: "CONTINUE_ORDER", title: "آرڈر جاری رکھیں" }, { id: "LANG_EN", title: "English" }] };
    } else options = { buttons: [{ id: "LANG_UR", title: "اردو" }, { id: "LANG_EN", title: "English" }] };
  } else if (sessionFlowToken) {
    options = { flow: { id: flowId, token: sessionFlowToken } };
  } else if (nextState === "OFFER") {
    // Task141 (owner): OFFER shows one native button; its title comes from the published registry label.
    // Outdated CANCEL_OFFER taps, typed cancel and STOP keep working (handled above).
    options = { buttons: [
      { id: "CONTINUE_ORDER", title: offer?.actionLabels?.CONTINUE_ORDER ?? (data.language === "ur" ? "آرڈر جاری رکھیں" : "Continue Order") }
    ] };
  } else if (nextState === "FERTILIZER") {
    options = { buttons: [{ id: "ADD_FERTILIZER", title: whatsAppActionLabel(fertilizer!, "ADD_FERTILIZER") }, { id: "SEEDS_ONLY", title: whatsAppActionLabel(fertilizer!, "SEEDS_ONLY") }] };
  } else if (nextState === "PROVINCE" && provinceButtons) {
    options = { buttons: provinceButtons.buttons };
  } else if (nextState === "PROVINCE" && provinceRows.length) {
    options = { list: { buttonText: province!.listButtonLabel!, rows: provinceRows } };
  } else if (nextState === "EXPIRED") {
    options = { buttons: [orderIntentNewOrderButton(data.language === "ur" ? "ur" : "en")] };
  } else if (showOrderIntentOptions || repeatOrderIntentOptions) {
    options = { buttons: orderIntentOptionRows(data.language === "ur" ? "ur" : "en", Number(intentRow?.advance_total_pkr ?? data.amountPkr), data.codQuote?.totalPkr) };
  } else if (nextState === "REVIEW" && data.language === "ur") {
    options = { buttons: [{ id: "CONFIRM_ORDER", title: "آرڈر کی تصدیق" }] };
  } else if (nextState === "REVIEW") {
    options = { buttons: [{ id: "CONFIRM_ORDER", title: data.language === "ur" ? "\u0622\u0631\u0688\u0631 \u06a9\u06cc \u062a\u0635\u062f\u06cc\u0642" : "Confirm Order" }] };
  } else if (showPaymentChoice) {
    // Meta reply-button titles are limited to 20 characters. Keep the COD
    // abbreviation in the payment notice while using the valid button label.
    const titles = paymentChoiceButtonTitles(data.language === "ur" ? "ur" : "en", paymentChoiceAdvancePkr ?? data.amountPkr ?? 0, paymentChoiceCodPkr ?? (data.amountPkr ?? 0) + Number(codSettings?.fee_pkr ?? 125));
    options = { buttons: [{ id: "ADVANCE_PAYMENT", title: titles.advance }, { id: "COD", title: titles.cod }] };
  } else if (nextState === "PAYMENT_GRACE" || state === "PAYMENT_GRACE") {
    options = { buttons: [
      { id: "CONFIRM_COD", title: data.language === "ur" ? "COD کی تصدیق" : "Confirm COD" },
      { id: "KEEP_ADVANCE", title: data.language === "ur" ? "ایڈوانس برقرار" : "Keep Advance" }
    ] };
  } else if (nextState === "PAYMENT_METHOD" && paymentOptions.length) {
    // GFS-DIRECT-PAYMENT-BUTTONS-001: direct reply buttons for the enabled Advance methods; COD is never one of them.
    options = { buttons: paymentOptions.slice(0, 3).map((option) => ({ id: option.id, title: advanceMethodButtonTitle(option.id, data.language === "ur" ? "ur" : "en", option.title) })) };
  } else if (showStatusButton) {
    options = { buttons: [{ id: "CHECK_ORDER", title: whatsAppActionLabel(status!, "CHECK_ORDER") }] };
  }
  const mediaKey = invalidAction ? "VALIDATION" : guidedReplyMediaKey(normalized, state, nextState);
  // Payment images must come only from the selected method's verified private asset.
  if (mediaKey && mediaKey !== "PAYMENT") options.image = await contentImageFor(db, bucket, mediaKey, `CHAT:${event.from}`);
  const visualDigits = (value: unknown) => String(value ?? "").replace(/\D/g, "");
  const visualAllowed = visualCheckoutMode === "PUBLIC" || (visualCheckoutMode === "TESTER_ONLY" && visualDigits(codTesterWaId).length > 0 && visualDigits(codTesterWaId) === visualDigits(event.from));
  if (visualAllowed && !feedbackOptions && !sessionFlowToken) {
    const visualLocale = data.language === "ur" ? "ur" : "en";
    // Task121: OFFER and ORDER SUMMARY stay native text with buttons only; only PAYMENT OPTIONS carries the graphic.
    const visual = (showOrderIntentOptions || repeatOrderIntentOptions) && data.codQuote ? await visualCheckoutHeader(db, visualLocale, "PAYMENT", { advancePkr: Number(intentRow?.advance_total_pkr ?? data.amountPkr), codPkr: data.codQuote.totalPkr, codFeePkr: data.codQuote.feePkr ?? 125 })
      : showPaymentChoice && paymentChoiceCodPkr !== undefined ? await visualCheckoutHeader(db, visualLocale, "PAYMENT", { advancePkr: paymentChoiceAdvancePkr ?? data.amountPkr, codPkr: paymentChoiceCodPkr, codFeePkr: Number(codSettings?.fee_pkr ?? 125) })
      : undefined;
    if (visual) {
      options.image = visual;
      // Task144: the card carries the payment details, so the text below it keeps only the order reference.
      if (paymentDetails && paymentDetails.orderNumber && reply.includes(paymentDetails.full)) {
        options.imageFallbackBody = reply;
        reply = reply.replace(paymentDetails.full, orderIntentPaymentCardBody(visualLocale, paymentDetails.orderNumber));
      }
    }
  }
  const now = new Date().toISOString();
  const statusReply = /^(STATUS|CHECK_ORDER|HELP|SUPPORT)$/.test(normalized) || (normalized === "START" && ["PAYMENT_PENDING", "PAYMENT_REFERENCE", "PAYMENT_REVIEW", "COMPLETE"].includes(state));
  const conversationId = row?.id ?? pendingCancellationEvent?.conversationId ?? crypto.randomUUID();
  const typedInput = typeof message.text?.body === "string"
    ? { sentAt: Number((message as { timestamp?: unknown }).timestamp) || 0, hash: await hashSourceEvidence(text) }
    : undefined;
  // Recorded only when the step advances: that is when another message can lose the save.
  if (typedInput && nextState !== state) (data as ConversationData & { lastTypedInput?: typeof typedInput }).lastTypedInput = typedInput;
  keepEarlierLanguage(data, originalStateData);
  // No step, cancellation or reset may drop the chat's proof of a free entry point: without it every later reply is blocked.
  if (!data.freeMessagingEvidence && sessionFreeMessagingEvidence) data.freeMessagingEvidence = sessionFreeMessagingEvidence;
  const conversationStatement = db.prepare(`INSERT INTO whatsapp_conversations (id,wa_id,state,state_data,last_inbound_message_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(wa_id) DO UPDATE SET state=excluded.state,state_data=excluded.state_data,last_inbound_message_id=excluded.last_inbound_message_id,updated_at=excluded.updated_at
    WHERE whatsapp_conversations.state=? AND whatsapp_conversations.state_data=?
    AND (? IS NULL OR ?='COD_PENDING' OR ?=1 OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND o.payment_status IN ('COD_PENDING','PAID')))`)
    .bind(conversationId, event.from, nextState, JSON.stringify(data), event.id, now, now, storedState, originalStateData, data.orderId ?? null, nextState, statusReply ? 1 : 0, data.orderId ?? null);
  const statements = [conversationStatement];
  if (pendingCancellationEvent) {
    statements.push(db.prepare(`INSERT INTO checkout_cancellation_events
      (id,conversation_id,masked_conversation_ref,original_stage,language,order_id,provider_event_id,occurred_at,created_at)
      SELECT ?,?,?,?,?,NULL,?,?,? WHERE EXISTS(
        SELECT 1 FROM whatsapp_conversations WHERE id=? AND wa_id=? AND state='CANCELLED' AND last_inbound_message_id=?
      )`).bind(pendingCancellationEvent.id, conversationId, pendingCancellationEvent.maskedRef, pendingCancellationEvent.stage, pendingCancellationEvent.language, pendingCancellationEvent.providerEventId, pendingCancellationEvent.occurredAt, now, conversationId, event.from, event.id));
  }
  if (pendingCancellationFeedback) {
    statements.push(db.prepare(`INSERT INTO checkout_cancellation_feedback_events
      (id,cancellation_event_id,event_type,reason_code,suggestion,recovery_code,response_outcome,provider_event_id,occurred_at,suggestion_expires_at,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(
        SELECT 1 FROM checkout_cancellation_events ce JOIN whatsapp_conversations wc ON wc.id=ce.conversation_id
        WHERE ce.id=? AND wc.last_inbound_message_id=?
      )`).bind(crypto.randomUUID(), pendingCancellationFeedback.cancellationEventId, pendingCancellationFeedback.eventType, pendingCancellationFeedback.reasonCode ?? null, pendingCancellationFeedback.suggestion ?? null, pendingCancellationFeedback.recoveryCode ?? null, pendingCancellationFeedback.responseOutcome, pendingCancellationFeedback.providerEventId, pendingCancellationFeedback.occurredAt, pendingCancellationFeedback.suggestionExpiresAt ?? null, now, pendingCancellationFeedback.cancellationEventId, event.id));
  }
  const savedResults = pendingCancellationEvent || pendingCancellationFeedback ? await db.batch(statements) : [await conversationStatement.run()];
  const savedConversation = savedResults[0];
  if (!savedConversation.meta.changes) {
    // The request expired while this input was being handled: read it again so it gets the expiry answer.
    if (nextState === "EXPIRED" && conflictRetries < 2) return processGuidedConversation(db, bucket, provider, event, flowId, flowTokenSecret, checkoutMode, events, codEnabled, codRolloutMode, codTesterWaId, paymentRemindersV2Enabled, paymentAutomationV2Enabled, orderIntentAutomationEnabled, reactiveBudget, recipientScopedTestOrder, conflictRetries + 1, codFallbackEnabled);
    // A typed message that lost the save to a concurrent one is applied again to the newer state, so
    // rapid consecutive answers are not lost. Buttons are bound to one prompt and are never re-applied.
    const winner = typedInput && conflictRetries < 2
      ? await db.prepare("SELECT json_extract(state_data,'$.lastTypedInput.sentAt') AS sentAt,json_extract(state_data,'$.lastTypedInput.hash') AS hash FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ sentAt: number | null; hash: string | null }>()
      : null;
    const reason = !winner ? "SUPERSEDED_BY_CONCURRENT_MESSAGE"
      : winner.hash === typedInput!.hash ? "DUPLICATE_TEXT_MESSAGE"
        : Number(winner.sentAt ?? 0) > typedInput!.sentAt ? "SUPERSEDED_BY_NEWER_MESSAGE" : null;
    // A typed answer that was not used is explained; repeats and double taps are only recorded.
    if (reason && typedInput && reason !== "DUPLICATE_TEXT_MESSAGE" && data.language) {
      await sendConversationReply(db, provider, event.from, event.id, lateInputNoticeText(data.language), {}, `conversation_reply:${event.id}`, { kind: LATE_INPUT_NOTICE, locale: data.language, reactiveBudget });
      return true;
    }
    if (reason) { await recordSilentInbound(db, event.id, reason); return true; }
    return processGuidedConversation(db, bucket, provider, event, flowId, flowTokenSecret, checkoutMode, events, codEnabled, codRolloutMode, codTesterWaId, paymentRemindersV2Enabled, paymentAutomationV2Enabled, orderIntentAutomationEnabled, reactiveBudget, recipientScopedTestOrder, conflictRetries + 1, codFallbackEnabled);
  }
  if ((pendingCancellationEvent || pendingCancellationFeedback) && Number(savedResults[1]?.meta?.changes ?? 0) < 1) return true;
  if (paymentSelection) {
    const delivery = await deliverPaymentInstructions(db, bucket, provider, event.from, paymentSelection.orderId, paymentSelection.orderNumber, paymentSelection.amount, paymentSelection.method, paymentSelection.locale, paymentSelection.message, paymentSelection.idempotencyKey, paymentSelection.config, reactiveBudget);
    const paymentText = await db.prepare("SELECT status,provider_message_id,last_error FROM outbound_messages WHERE idempotency_key=?").bind(`${paymentSelection.idempotencyKey}:text`).first<{status:string;provider_message_id:string|null;last_error:string|null}>();
    if(paymentText?.provider_message_id||["SENT","DELIVERED","READ"].includes(paymentText?.status??"")) await recordInboundLeadOutcome(db,event.id,"RESPONSE_ACCEPTED",undefined,paymentText?.provider_message_id??undefined);
    else if(paymentText?.status==="UNKNOWN_ACCEPTANCE"||delivery.disposition==="UNKNOWN_ACCEPTANCE") await recordInboundLeadOutcome(db,event.id,"UNRESOLVED_UNKNOWN_ACCEPTANCE",paymentText?.last_error??"PAYMENT_INSTRUCTION_UNKNOWN_ACCEPTANCE");
    else if(delivery.disposition==="RETRYABLE_PROVIDER_REJECTION") await recordInboundLeadOutcome(db,event.id,"ELIGIBLE_RESPONSE_ATTEMPTED","PAYMENT_INSTRUCTION_RETRY_QUEUED");
    else if(delivery.disposition!=="IN_PROGRESS") await recordInboundLeadOutcome(db,event.id,"UNRESOLVED_NO_RESPONSE",delivery.disposition??paymentText?.last_error??"PAYMENT_INSTRUCTIONS_NOT_SENT");
    try { if (events) await events.send({ kind: "WHATSAPP_PAYMENT_INSTRUCTIONS", idempotencyKey: paymentSelection.idempotencyKey, entityId: paymentSelection.orderId, schemaVersion: 1 }); } catch { /* the durable outbox remains authoritative */ }
    if (delivery.textSent && delivery.qrStatus !== "FAILED") {
      return true;
    }
    if (delivery.textSent) return true;
    await db.prepare("UPDATE whatsapp_conversations SET state=?,state_data=?,updated_at=? WHERE wa_id=? AND last_inbound_message_id=? AND state=? AND state_data=? AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND o.payment_status IN ('COD_PENDING','PAID'))").bind(storedState, originalStateData, new Date().toISOString(), event.from, event.id, nextState, JSON.stringify(data), paymentSelection.orderId).run();
    return true;
  }
  const association: ConversationOutboundAssociation = data.orderId
    ? { orderId: data.orderId, intentId: showOrderIntentOptions ? data.intentId : undefined, kind: showOrderIntentOptions ? "ORDER_INTENT_OPTIONS" : nextState === "PAYMENT_METHOD" ? "PAYMENT_CHOICE" : "CONVERSATION_REPLY", locale: data.language, reactiveBudget }
    : { kind: nextState === "LANGUAGE" ? "LANGUAGE_SELECTION" : nextState === "OFFER" ? "CONVERSATION_OFFER" : nextState === "REVIEW" ? "CONVERSATION_REVIEW" : nextState === "CANCELLED" ? "CANCELLATION_FEEDBACK" : "CONVERSATION_REPLY", locale: data.language ?? (nextState === "LANGUAGE" ? "en" : undefined), ...(nextState === "LANGUAGE"&&events?{events}:{ }), reactiveBudget };
  const sendIdempotencyKey = showOrderIntentOptions ? `order_intent_options:${data.intentId}` : `conversation_reply:${event.id}`;
  const trackInvitation = async (token: string, fromAd: boolean, outboundKey: string) => recordFlowInvitation(db, { tokenHash: await nativeFlowTokenHash(token), source: fromAd ? "AD" : "DIRECT", waId: event.from, test: Boolean(codTesterWaId) && codTesterWaId!.replace(/\D/g, "") === event.from.replace(/\D/g, ""), outboundKey, inboundEventHash: await hashSourceEvidence(event.id) });
  // GFS-FLOW-002: where the native Flow is on, the offer step is the Flow. The classic button stays as the fallback.
  let sent: Awaited<ReturnType<typeof sendConversationReply>> | undefined;
  let usedKey = sendIdempotencyKey;
  if (nextState === "OFFER" && data.language && !data.flowV2 && !data.orderId && orderIntentAutomationEnabled && flowTokenSecret && nativeFlowAdmits(nativeFlow, event.from) && await nativeFlowCatalogReady(db)) {
    const channel = await activeChannel(db, event.from).catch(() => "PRIMARY" as const);
    const nativeId = nativeFlow.ids[channel][data.language];
    if (nativeId) {
      const entry = nativeFlowEntryMessage(data.language);
      const flow = { id: nativeId, token: await createNativeFlowDraft(db, event.from, data.language, channel), cta: entry.cta };
      sent = await sendConversationReply(db, provider, event.from, event.id, entry.body, { flow }, sendIdempotencyKey, association);
      if (sent.sent) {
        options = { flow };
        await trackInvitation(flow.token, openedByAd(sessionFreeMessagingEvidence), sendIdempotencyKey);
      } else {
        const refused = await db.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(sendIdempotencyKey).first<{ status: string; last_error: string | null }>();
        if (refused?.status !== "UNKNOWN_ACCEPTANCE" && !refused?.last_error?.startsWith("FREE_MESSAGE_BLOCKED:")) { sent = undefined; usedKey = `${sendIdempotencyKey}:classic`; }
      }
    }
  }
  // One invitation instead of the language buttons: welcome picture, both languages, one order button.
  if (!sent && nextState === "LANGUAGE" && !pendingCancellationEvent && (!pendingCancellationFeedback || pendingCancellationFeedback.eventType === "RESTARTED") && orderIntentAutomationEnabled && flowTokenSecret && nativeFlowAdmits(nativeFlow, event.from) && await nativeFlowCatalogReady(db)) {
    const channel = await activeChannel(db, event.from).catch(() => "PRIMARY" as const);
    const ids = nativeFlow.ids[channel];
    if (ids.both) {
      if (await voicePilot(event.from) && state === "LANGUAGE" && normalized !== "START" && await voiceTurn(db, bucket, provider, event)) return true;
      // A customer who messages again while the invitation is fresh is not sent a second one; START always is.
      if (state === "LANGUAGE" && normalized !== "START" && data.flowInvitedAt && Date.now() - Date.parse(data.flowInvitedAt) < NATIVE_FLOW_INVITE_QUIET_MS) {
        // A new typed message gets one pointer to the button; a repeat of the opening text, or anything within
        // five minutes of that pointer, stays silent.
        const opening = (data as ConversationData & { lastTypedInput?: { hash?: string } }).lastTypedInput?.hash;
        if (typedInput && typedInput.hash !== opening) await pointToInvitation(db, provider, event, data, reactiveBudget, "NATIVE_FLOW_INVITE_OUTSTANDING");
        else await recordSilentInbound(db, event.id, "NATIVE_FLOW_INVITE_OUTSTANDING");
        return true;
      }
      const ordered = (await db.prepare("SELECT locale FROM whatsapp_flow_drafts WHERE wa_id=? AND order_id IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(event.from).first<{ locale: "en" | "ur" }>())?.locale;
      {
        const known = ordered;
        // The language screen always opens, so a customer can change language; the earlier choice is listed first.
        const fromAd = openedByAd(sessionFreeMessagingEvidence);
        // An ad customer has just seen the ad's own picture, so only a direct customer gets the artwork.
        // GFS-WA-VIDEO-WELCOME-001: the guide video heads the same one-button invitation for every sender. A missing
        // or altered video, a changed tariff or a refused upload leaves the ordinary invitation.
        const pricesMatch = await videoPricesMatch(db);
        // GFS-WELCOME-LOCK-001: the locked three-button welcome replaces the form invitation where switched on.
        if (welcomeButtonsAdmit(nativeFlow, event.from) && pricesMatch) {
          const header = await welcomeVideo(bucket);
          const welcome = header ? { buttons: WELCOME_LOCK.buttons, image: header, imageFallbackBody: WELCOME_LOCK.body } : { buttons: WELCOME_LOCK.buttons };
          sent = await sendConversationReply(db, provider, event.from, event.id, WELCOME_LOCK.body, welcome, sendIdempotencyKey, association);
          if (sent.sent) {
            options = welcome;
            const now = new Date().toISOString();
            await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(json_remove(COALESCE(state_data,'{}'),'$.flowV2','$.welcomeTap'),'$.flowInvitedAt',?,'$.welcomeVideo',json(?)) WHERE wa_id=?").bind(now, header ? "true" : "false", event.from).run();
            delete data.flowV2;
            await recordWelcomeAudit(db, "WELCOME_SENT", event.id, header ? "video" : "text");
            if (await voicePilot(event.from)) await startVoiceJourney(db, event.from);
          }
        } else {
        const video = videoWelcomeAdmits(nativeFlow, event.from) && pricesMatch ? await welcomeVideo(bucket) : undefined;
        const art = video ?? (fromAd ? undefined : await welcomeArt(bucket));
        const entry = nativeFlowWelcomeMessage(fromAd, Boolean(video));
        const flow = { id: ids.both, token: await createNativeFlowDraft(db, event.from, known ?? "ur", channel, new Date(), true), cta: entry.cta };
        const invite = art ? { flow, image: art, imageFallbackBody: entry.body } : { flow };
        sent = await sendConversationReply(db, provider, event.from, event.id, entry.body, invite, sendIdempotencyKey, association);
        if (sent.sent) {
          options = invite;
          await trackInvitation(flow.token, fromAd, sendIdempotencyKey);
          if (await voicePilot(event.from)) await startVoiceJourney(db, event.from);
          await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(json_remove(COALESCE(state_data,'{}'),'$.flowV2'),'$.flowInvitedAt',?) WHERE wa_id=?").bind(new Date().toISOString(), event.from).run();
          delete data.flowV2;
        } else {
          const refused = await db.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(sendIdempotencyKey).first<{ status: string; last_error: string | null }>();
          if (refused?.status !== "UNKNOWN_ACCEPTANCE" && !refused?.last_error?.startsWith("FREE_MESSAGE_BLOCKED:")) { sent = undefined; usedKey = `${sendIdempotencyKey}:classic`; }
        }
        }
      }
    }
  }
  sent ??= await sendConversationReply(db, provider, event.from, event.id, reply, options, usedKey, association);
  if (recoveryReply && sent.sent) await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(COALESCE(state_data,'{}'),'$.recoveryRepliedAt',?) WHERE wa_id=?").bind(new Date().toISOString(), event.from).run();
  const failedReply=sent.sent?null:await db.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(usedKey).first<{status:string;last_error:string|null}>();
  const freePolicyBlocked = failedReply?.last_error?.startsWith("FREE_MESSAGE_BLOCKED:") ?? false;
  if (freePolicyBlocked && !data.orderId && !options.flow && !options.image && association.kind && HELD_REPLY_MESSAGE_KINDS.has(association.kind) && data.language) {
    await holdBlockedReply(db, { waId: event.from, inboundId: event.id, state: nextState, reply, options, kind: association.kind, locale: data.language }, usedKey);
  }
  if (freePolicyBlocked && nextState in TYPED_STEP_PROMPTS) await db.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.unseenPromptState',?) WHERE wa_id=? AND last_inbound_message_id=? AND state=?").bind(nextState, event.from, event.id, nextState).run();
  if (!sent.sent && failedReply?.status!=="UNKNOWN_ACCEPTANCE" && !freePolicyBlocked && !structuredAction && nextState !== "COD_PENDING" && !pendingCancellationEvent && !pendingCancellationFeedback) await db.prepare("UPDATE whatsapp_conversations SET state=?,state_data=?,updated_at=? WHERE wa_id=? AND last_inbound_message_id=? AND state=? AND state_data=? AND (? IS NULL OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND o.payment_status IN ('COD_PENDING','PAID')))").bind(storedState, originalStateData, new Date().toISOString(), event.from, event.id, nextState, JSON.stringify(data), data.orderId ?? null, data.orderId ?? null).run();
  if (sent.sent && sent.messageId) {
    const promptHash = await hashSourceEvidence(sent.messageId);
    if (nextState === "LANGUAGE" && data.flowV2) {
      // Cohort marker (opaque ids only) so drop-off can be compared between the two flows.
      await db.prepare("INSERT OR IGNORE INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'FLOW_V2_EXPOSED','SYSTEM','FLOW_V2',?,?,'{}',?)")
        .bind(`flow-v2:${conversationId}`, conversationId, event.id, new Date().toISOString()).run();
    }
    const actionIds = [...(options.buttons ?? []).map(({ id }) => id), ...(options.list?.rows ?? []).map(({ id }) => id)];
    await db.prepare(`UPDATE whatsapp_conversations SET state_data=json_set(json_remove(COALESCE(state_data,'{}'),'$.unseenPromptState'),'$.currentPromptHash',?,'$.currentPromptActionIds',json(?),'$.currentPromptState',?,'$.currentPromptPresentedAt',?),updated_at=?
      WHERE wa_id=? AND last_inbound_message_id=? AND state=?`)
      .bind(promptHash, JSON.stringify(actionIds), nextState, new Date().toISOString(), new Date().toISOString(), event.from, event.id, nextState).run();
  }
  return true;
}

async function recordReceiptMediaDiagnostic(db:D1Database,eventId:string,mediaId:string,reason:string,stage:string,candidateCount=0):Promise<void>{
  const messageIdHash=await customerTransactionReferenceHash(eventId),mediaIdHash=await customerTransactionReferenceHash(mediaId),now=new Date().toISOString();
  await db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(),"RECEIPT_INGESTION_BLOCKED","SYSTEM","WHATSAPP_RECEIPT_EVENT",messageIdHash,messageIdHash,JSON.stringify({messageIdHash,mediaIdHash,reason,stage,candidateCount}),now).run();
}

/**
 * Task106 (GFS-RECEIPT-INGESTION-001): a receipt image/PDF from a verified sender that cannot be bound to exactly one
 * receivable order is kept privately for the operator instead of being dropped. It never approves a payment. When the
 * sender has a recent order the 30-minute reminders and COD fallback of that order are paused for review, and a receipt
 * that arrives after COD was confirmed is flagged as a payment conflict so the parcel is not collected twice.
 * Returns true when the file was retained (the event is accounted for), false when nothing was retained.
 */
async function retainUnmatchedReceipt(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, event: { id: string; from: string }, mediaId: string, reason: string, suppressReply: boolean, reactiveBudget?: ConversationOutboundAssociation["reactiveBudget"]): Promise<boolean> {
  if (!await db.prepare("SELECT 1 AS yes FROM sqlite_master WHERE type='table' AND name='unmatched_payment_receipts'").first()) return false;
  const eventHash = await customerTransactionReferenceHash(event.id);
  if (await db.prepare("SELECT 1 AS yes FROM unmatched_payment_receipts WHERE event_id_hash=?").bind(eventHash).first()) return true;
  const digits = event.from.startsWith("+") ? event.from.slice(1) : event.from;
  const numbers = [digits, `+${digits}`, digits, `+${digits}`, digits, `+${digits}`];
  const recent = await db.prepare(`SELECT o.id,o.state,o.payment_status,EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=o.id) AS cod,
      (SELECT i.intent_id FROM order_confirmation_intents i WHERE i.order_id=o.id AND i.state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING')) AS intent_id
    FROM orders o JOIN customers c ON c.id=o.customer_id
    WHERE (c.wa_id IN (?,?) OR (c.wa_id IS NULL AND (c.normalized_whatsapp_number IN (?,?) OR c.whatsapp_number IN (?,?))))
      AND o.test_order=0 AND o.archived_at IS NULL AND o.cancelled_at IS NULL AND o.payment_status<>'PAID' AND o.created_at>=?
    ORDER BY o.created_at DESC LIMIT 3`).bind(...numbers, new Date(Date.now() - 14 * 86_400_000).toISOString()).all<{ id: string; state: string; payment_status: string; cod: number; intent_id: string | null }>();
  const orders = recent.results ?? [];
  if (orders.length === 0) return false;
  let media: Awaited<ReturnType<typeof provider.downloadMedia>>;
  try { media = await provider.downloadMedia(mediaId); } catch { await recordReceiptMediaDiagnostic(db, event.id, mediaId, "META_MEDIA_DOWNLOAD_FAILED", "MEDIA_DOWNLOAD"); throw new Error("RECEIPT_MEDIA_DOWNLOAD_FAILED"); }
  try { validateReceipt(media.mimeType, media.size); } catch { await recordReceiptMediaDiagnostic(db, event.id, mediaId, "RECEIPT_FILE_NOT_ALLOWED", "MEDIA_DOWNLOAD"); return false; }
  if (media.size !== media.body.byteLength || !receiptSignatureMatches(media.mimeType, media.body)) { await recordReceiptMediaDiagnostic(db, event.id, mediaId, "RECEIPT_SIGNATURE_MISMATCH", "MEDIA_DOWNLOAD"); return false; }
  const candidate = orders.length === 1 ? orders[0] : undefined;
  const conflict = !candidate ? "AMBIGUOUS_ORDERS" : candidate.cod || candidate.state === "COD_PENDING" ? "COD_ALREADY_CONFIRMED" : candidate.state === "EXPIRED" ? "ORDER_EXPIRED" : ["PAYMENT_PENDING", "PAYMENT_REVIEW"].includes(candidate.state) ? null : "ORDER_NOT_RECEIVABLE";
  let stored: { objectKey: string; sha256: string };
  try { stored = await storeReceipt(bucket, "UNMATCHED", media); } catch { await recordReceiptMediaDiagnostic(db, event.id, mediaId, "PRIVATE_R2_WRITE_FAILED", "R2_WRITE"); throw new Error("RECEIPT_R2_WRITE_FAILED"); }
  const now = new Date().toISOString();
  const mediaHash = await customerTransactionReferenceHash(mediaId);
  try {
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO unmatched_payment_receipts(id,event_id_hash,wa_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,reason,candidate_order_id,conflict,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'OPEN',?)")
        .bind(crypto.randomUUID(), eventHash, digits, mediaId, stored.objectKey, stored.sha256, media.mimeType, media.size, reason, candidate?.id ?? null, conflict, now),
      db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()=1")
        .bind(crypto.randomUUID(), conflict === "COD_ALREADY_CONFIRMED" ? "PAYMENT_CONFLICT_RECEIPT_AFTER_COD" : "RECEIPT_RETAINED_FOR_REVIEW", "CUSTOMER", candidate ? "ORDER" : "WHATSAPP_RECEIPT_EVENT", candidate?.id ?? eventHash, eventHash, JSON.stringify({ messageIdHash: eventHash, providerMediaIdHash: mediaHash, reason, conflict, candidateOrders: orders.length }), now)
    ]);
  } catch { try { await bucket.delete(stored.objectKey); } catch { /* orphan is reported by the next diagnostic */ } throw new Error("RECEIPT_D1_COMMIT_FAILED"); }
  // Pause the 30-minute reminders and COD fallback of the one candidate order until the operator has looked.
  if (candidate?.intent_id && await orderIntentSchema0061(db)) await openOrderIntentReview(db, candidate.intent_id, candidate.id, "LATE_PAYMENT_EVIDENCE", { receiptRetained: true, reason }, new Date());
  if (suppressReply) return true;
  const conversation = await db.prepare("SELECT state_data FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ state_data: string }>();
  const ur = /"language":"ur"/.test(conversation?.state_data ?? "");
  const text = (ur ? "آپ کی رسید موصول ہو گئی ہے اور جائزے میں ہے۔ براہ کرم دوبارہ ادائیگی نہ کریں۔ تصدیق کے بعد ہم آپ کو بتائیں گے۔" : "We received your file and it is under review. Please do not pay again. We will update you after checking.");
  await sendConversationReply(db, provider, event.from, event.id, text, {}, `conversation_reply:${event.id}`, { orderId: candidate?.id, kind: "PAYMENT_RECEIPT_ACKNOWLEDGEMENT", locale: ur ? "ur" : "en", reactiveBudget });
  return true;
}

async function processReceiptMedia(db: D1Database, bucket: R2Bucket, provider: ReturnType<typeof createWhatsAppProvider>, event: { id: string; from: string; payload: unknown }, suppressReply = false, reactiveBudget?: ConversationOutboundAssociation["reactiveBudget"]): Promise<boolean | "REQUEST_EXPIRED" | "FILE_NOT_ACCEPTED"> {
  const message = event.payload && typeof event.payload === "object" ? event.payload as { image?: { id?: string }; document?: { id?: string }; context?: { id?: string } } : {};
  const mediaId = message.image?.id ?? message.document?.id;
  if (!mediaId) return false;
  const conversation = await db.prepare("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ state: string; state_data: string }>();
  // A due request expires before the image is read. A late receipt is answered, never attached.
  const intentRef = suppressReply ? undefined : /"intentId":"([^"]+)"/.exec(conversation?.state_data ?? "")?.[1];
  if (intentRef) {
    await expireOrderIntent(db, intentRef, new Date(), { lateEvidence: true });
    const expired = await db.prepare("SELECT i.order_id FROM order_confirmation_intents i JOIN whatsapp_conversations c ON c.wa_id=? WHERE i.intent_id=? AND i.state='EXPIRED' AND c.state='EXPIRED'").bind(event.from, intentRef).first<{ order_id: string }>();
    if (expired) {
      const locale = /"language":"ur"/.test(conversation!.state_data) ? "ur" as const : "en" as const;
      await recordReceiptMediaDiagnostic(db, event.id, mediaId, "REQUEST_EXPIRED", "ORDER_ASSOCIATION");
      await sendConversationReply(db, provider, event.from, event.id, orderIntentLateReceiptText(locale), { buttons: [orderIntentNewOrderButton(locale)] }, `conversation_reply:${event.id}`, { orderId: expired.order_id, kind: "PAYMENT_RECEIPT_AFTER_EXPIRY", locale, reactiveBudget });
      return "REQUEST_EXPIRED";
    }
  }
  const paymentStates=["PAYMENT_PENDING","PAYMENT_REFERENCE","PAYMENT_REVIEW"];
  if(!message.context?.id&&conversation&&conversation.state!=="NEW"&&!paymentStates.includes(conversation.state))return await retainUnmatchedReceipt(db,bucket,provider,event,mediaId,"CONVERSATION_STATE_NOT_PAYMENT",suppressReply,reactiveBudget);
  let data:ConversationData={};
  try{if(conversation)data=JSON.parse(conversation.state_data) as ConversationData}catch{if(!message.context?.id)return false}
  const select=`SELECT o.id,o.order_number,o.state,p.id AS payment_id,p.method,p.review_state,p.customer_transaction_reference
    FROM orders o JOIN payments p ON p.order_id=o.id JOIN customers c ON c.id=o.customer_id`;
  const senderDigits=event.from.startsWith("+")?event.from.slice(1):event.from;
  const senderNumbers=[senderDigits,`+${senderDigits}`,senderDigits,`+${senderDigits}`,senderDigits,`+${senderDigits}`];
  const senderMatch="(c.wa_id IN (?,?) OR (c.wa_id IS NULL AND (c.normalized_whatsapp_number IN (?,?) OR c.whatsapp_number IN (?,?))))";
  let record=message.context?.id?await db.prepare(`${select} JOIN outbound_messages m ON m.order_id=o.id WHERE ${senderMatch} AND m.provider_message_id=?
    AND m.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR') AND o.state IN ('PAYMENT_PENDING','PAYMENT_REVIEW') AND ${notHistoricallyConfirmedSql("o")}
    AND p.review_state IN ('PENDING','REJECTED','REVIEW') LIMIT 1`).bind(...senderNumbers,message.context.id)
    .first<{id:string;order_number:string;state:string;payment_id:string;method:string|null;review_state:string;customer_transaction_reference:string|null}>():null;
  const paymentReplyMatched = Boolean(record);
  let newestOfSeveral=false;
  if(!record){
    const candidates=await db.prepare(`${select} WHERE ${senderMatch} AND o.state IN ('PAYMENT_PENDING','PAYMENT_REVIEW') AND p.review_state IN ('PENDING','REJECTED','REVIEW') AND ${notHistoricallyConfirmedSql("o")} ORDER BY (o.id=?) DESC,COALESCE(p.method IN ('JAZZCASH','EASYPAISA','BANK_TRANSFER'),0) DESC,o.created_at DESC,o.id DESC LIMIT 2`).bind(...senderNumbers,data.orderId??"").all<{id:string}>();
    // Owner (2026-12-30): the customer is never asked for an order number. The chat's own order wins, else the newest payable one.
    if(!candidates.results?.length){await recordReceiptMediaDiagnostic(db,event.id,mediaId,"NO_ELIGIBLE_PAYMENT_ORDER","ORDER_ASSOCIATION",0);return await retainUnmatchedReceipt(db,bucket,provider,event,mediaId,"NO_ELIGIBLE_PAYMENT_ORDER",suppressReply,reactiveBudget)}
    if(data.orderId&&candidates.results[0].id!==data.orderId){await recordReceiptMediaDiagnostic(db,event.id,mediaId,"ACTIVE_CONVERSATION_ORDER_MISMATCH","ORDER_ASSOCIATION",1);return await retainUnmatchedReceipt(db,bucket,provider,event,mediaId,"ACTIVE_CONVERSATION_ORDER_MISMATCH",suppressReply,reactiveBudget)}
    newestOfSeveral=candidates.results.length>1;
    record=await db.prepare(`${select} WHERE o.id=? AND ${senderMatch}`).bind(data.orderId??candidates.results[0].id,...senderNumbers)
      .first<{id:string;order_number:string;state:string;payment_id:string;method:string|null;review_state:string;customer_transaction_reference:string|null}>();
  }
  if(!record)return false;
  if(record.state!=="PAYMENT_PENDING"&&record.state!=="PAYMENT_REVIEW"){await recordReceiptMediaDiagnostic(db,event.id,mediaId,"ORDER_STATE_NOT_RECEIVABLE","ORDER_ASSOCIATION");return await retainUnmatchedReceipt(db,bucket,provider,event,mediaId,"ORDER_STATE_NOT_RECEIVABLE",suppressReply,reactiveBudget)}
  if(!record.method || !["JAZZCASH","EASYPAISA","BANK_TRANSFER"].includes(record.method)){await recordReceiptMediaDiagnostic(db,event.id,mediaId,record.method === "COD" ? "COD_RECEIPT_REJECTED" : "NON_ADVANCE_RECEIPT_REJECTED","ORDER_ASSOCIATION");return false}
  const associationEvidence=paymentReplyMatched?"PAYMENT_REPLY_WAMID":message.context?.id?"UNMATCHED_REPLY_UNIQUE_SENDER_PAYMENT":data.orderId?"ACTIVE_CONVERSATION_ORDER":newestOfSeveral?"NEWEST_SENDER_PAYMENT":"UNIQUE_SENDER_PAYMENT";
  const existing=await db.prepare("SELECT id,order_id FROM payment_receipts WHERE provider_media_id=? LIMIT 1").bind(mediaId).first<{id:string;order_id:string}>();
  if(existing && existing.order_id!==record.id){await recordReceiptMediaDiagnostic(db,event.id,mediaId,"MEDIA_ALREADY_ASSOCIATED","ORDER_ASSOCIATION");return true}
   if(!existing){
    let media:Awaited<ReturnType<typeof provider.downloadMedia>>,stored:{objectKey:string;sha256:string};
    try{media=await provider.downloadMedia(mediaId)}catch{await recordReceiptMediaDiagnostic(db,event.id,mediaId,"META_MEDIA_DOWNLOAD_FAILED","MEDIA_DOWNLOAD");throw new Error("RECEIPT_MEDIA_DOWNLOAD_FAILED")}
    // A file that can never be a receipt is answered, not failed: a failed webhook is only redelivered.
    try{validateReceipt(media.mimeType,media.size)}catch{
      await recordReceiptMediaDiagnostic(db,event.id,mediaId,"RECEIPT_FILE_NOT_ALLOWED","MEDIA_DOWNLOAD");
      if(suppressReply)return false;
      await db.prepare("UPDATE whatsapp_conversations SET last_inbound_message_id=?,updated_at=? WHERE wa_id=?").bind(event.id,new Date().toISOString(),event.from).run();
      const retryText=data.language==="ur"?"یہ فائل رسید کے طور پر قبول نہیں ہو سکتی۔ براہ کرم ادائیگی کی تصویر (JPG یا PNG) یا PDF بھیجیں۔":"We could not accept this file as a receipt. Please send a photo or screenshot of your payment (JPG or PNG), or a PDF.";
      await sendConversationReply(db,provider,event.from,event.id,retryText,{},`conversation_reply:${event.id}`,{orderId:record.id,kind:"PAYMENT_RECEIPT_FILE_NOT_ACCEPTED",locale:data.language,reactiveBudget});
      return "FILE_NOT_ACCEPTED";
    }
    try{stored=await storeReceipt(bucket,record.order_number,media)}catch{await recordReceiptMediaDiagnostic(db,event.id,mediaId,"PRIVATE_R2_WRITE_FAILED","R2_WRITE");throw new Error("RECEIPT_R2_WRITE_FAILED")}
    const now=new Date().toISOString(),messageIdHash=await customerTransactionReferenceHash(event.id),mediaIdHash=await customerTransactionReferenceHash(mediaId);
    const updatedData=JSON.stringify({...data,orderId:record.id,orderNumber:record.order_number,language:data.language??"en"});
    try{await db.batch([
      db.prepare("INSERT INTO payment_receipts (id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),record.payment_id,record.id,media.mediaId,stored.objectKey,stored.sha256,media.mimeType,media.size,now,now),
      db.prepare("UPDATE payments SET review_state='REVIEW',submitted_at=COALESCE(submitted_at,?),updated_at=? WHERE id=? AND review_state IN ('PENDING','REJECTED','REVIEW')").bind(now,now,record.payment_id),
      db.prepare("UPDATE orders SET state='PAYMENT_REVIEW',updated_at=? WHERE id=? AND state IN ('PAYMENT_PENDING','PAYMENT_REVIEW')").bind(now,record.id),
      db.prepare(`UPDATE whatsapp_conversations SET state=CASE WHEN state IN ('PAYMENT_PENDING','NEW') THEN 'PAYMENT_REFERENCE' ELSE state END,state_data=CASE WHEN state='NEW' OR state_data IN ('{}','') THEN ? ELSE state_data END,last_inbound_message_id=?,updated_at=?
        WHERE wa_id=? AND ((state IN ('PAYMENT_PENDING','PAYMENT_REFERENCE','PAYMENT_REVIEW') AND (state_data LIKE ? OR state_data IN ('{}',''))) OR state='NEW')`).bind(updatedData,event.id,now,event.from,`%\"orderId\":\"${record.id}\"%`),
      db.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"RECEIPT_SUBMITTED","CUSTOMER","PAYMENT",record.payment_id,messageIdHash,JSON.stringify({orderId:record.id,messageIdHash,providerMediaIdHash:mediaIdHash,associationEvidence}),now)
    ])}catch{
      try{await bucket.delete(stored.objectKey)}catch{try{await recordReceiptMediaDiagnostic(db,event.id,mediaId,"ORPHAN_R2_CLEANUP_FAILED","D1_COMMIT",1)}catch{}}
      try{await recordReceiptMediaDiagnostic(db,event.id,mediaId,"RECEIPT_D1_COMMIT_FAILED","D1_COMMIT",1)}catch{}
      throw new Error("RECEIPT_D1_COMMIT_FAILED");
    }
  }
  const receiptText=data.language === "ur" ? `\u0622\u0631\u0688\u0631 ${record.order_number} \u06a9\u06cc \u0631\u0633\u06cc\u062f \u0645\u0648\u0635\u0648\u0644 \u06c1\u0648 \u06af\u0626\u06cc\u06d4 \u0627\u062f\u0627\u0626\u06cc\u06af\u06cc \u0627\u06cc\u0688\u0645\u0646 \u06a9\u06d2 \u062cا\u0626ز\u06d2 \u0645ی\u06ba \u06c1\u06d2\u06d4 \u062a\u0635\u062f\u06cc\u0642 \u06a9\u06d2 \u0628عد \u0627طلاع \u062f\u06cc \u062c\u0627\u0626\u06d2 \u06af\u06cc\u06d4` : `Receipt received for order ${record.order_number}. Your payment is under Admin review. We will notify you after verification.`;
  if (suppressReply) return true;
  const orderStatus=await contentFor(db,"ORDER_STATUS","Use Check Order to see the current order and payment status.",{},`CHAT:${event.from}`,data.language??"en");
  const image=await contentImageFor(db,bucket,"RECEIPT",`CHAT:${event.from}`);
  await sendConversationReply(db,provider,event.from,event.id,receiptText,{image,buttons:[{id:"CHECK_ORDER",title:whatsAppActionLabel(orderStatus,"CHECK_ORDER")}],},`conversation_reply:${event.id}`,{orderId:record.id,kind:"PAYMENT_RECEIPT_ACKNOWLEDGEMENT",locale:data.language,reactiveBudget});
  return true;
}

registerCodSyncRoute(app);
app.get("/health", (c) => c.json({ ok: true, service: "getfreeseeds-api", state: c.env.DEPLOYMENT_STATE, recoveryMode: c.env.RECOVERY_MODE === "true", whatsapp: c.env.META_PROVIDER_ENABLED === "true" && c.env.WHATSAPP_PROVIDER === "meta" ? "enabled" : "disabled-until-meta-onboarding" }));

app.get("/_internal/meta-capabilities", async (c) => {
  c.header("Cache-Control", "no-store, private");
  const supplied = c.req.header("authorization")?.match(/^Bearer ([^\s]+)$/)?.[1];
  if (new URL(c.req.url).search || !await matchesMetaDiagnosticToken(c.env.META_DIAGNOSTIC_TOKEN, supplied, c.env.META_ACCESS_TOKEN, c.env.META_DIAGNOSTIC_EXPIRES_AT)) return c.notFound();
  const status = await createMetaActivationService({ accessToken: c.env.META_ACCESS_TOKEN, graphVersion: c.env.META_GRAPH_VERSION, phoneNumberId: c.env.META_PHONE_NUMBER_ID, wabaId: c.env.META_WABA_ID, appId: c.env.META_APP_ID }).status();
  const granted = (permission: string) => status.graph.permissions.some((item) => item.permission === permission && item.status.toLowerCase() === "granted");
  const tokenValid = status.graph.configured && !status.graph.error && !status.graph.permissionError;
  return c.json({
    diagnostic: "META_API_TOKEN_CAPABILITIES",
    graphVersion: status.graph.version,
    tokenValid,
    wabaIdentityMatches: status.wabaSubscription.idMatchesConfig,
    phoneIdentityMatches: status.phone.idMatchesConfig,
    messagingPermission: granted("whatsapp_business_messaging"),
    managementPermission: granted("whatsapp_business_management"),
    wabaAppSubscriptionConfigured: status.wabaSubscription.appIdConfigured,
    wabaAppSubscribed: status.wabaSubscription.appIdConfigured ? status.wabaSubscription.subscribed : null,
    registrationStatus: status.phone.registrationStatus ?? "UNAVAILABLE",
    displayNameStatus: status.phone.nameStatus ?? "UNAVAILABLE",
    qualityRating: status.phone.qualityRating ?? "UNAVAILABLE",
    graphError: status.graph.error ? { code: status.graph.error.code, httpStatus: status.graph.error.status } : undefined,
    permissionsError: status.graph.permissionError ? { code: status.graph.permissionError.code, httpStatus: status.graph.permissionError.status } : undefined
  });
});
app.get("/privacy", (c) => c.html("<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Get Free Seeds Privacy Policy</title></head><body><main><h1>Get Free Seeds Privacy Policy</h1><p>Get Free Seeds is operated by Garden Shop. We collect the information a customer submits to request seed delivery, including name, delivery address, nearby landmark, city, contact number, WhatsApp identifiers supplied by Meta, order choices, and payment receipt evidence when provided.</p><p>We use this information only to process, verify, fulfil, support, and audit the customer request; prevent duplicate or fraudulent requests; measure service performance, and measure our advertising (see Ad measurement below). Payment evidence is stored privately and is reviewed only by authorised staff.</p><p>We do not sell customer information. We share it with service providers required to operate the service, where needed to comply with law or protect the service and its users, and with Meta to measure our ads as described under Ad measurement below.</p><p>Customers may request access, correction, or deletion by sending a message to our official WhatsApp number, +92 304 4429933, from the number used for the request.</p><h2>Ad measurement</h2><p>If you reached us by tapping one of our Facebook or Instagram ads, we may tell Meta what happened next, such as that you placed or paid for an order, so that we can measure our ads. We send the ad click identifier, our WhatsApp Business account number, the type and time of the step, the order amount where there is one, a reference containing your order number, and your phone number in scrambled (hashed) form. We do not send your name, address or chat messages in these reports. Meta may also use these reports to decide who sees ads, under its own terms.</p><p>To opt out, send STOP in the same WhatsApp conversation. Messages about your order continue. Reports already sent are not withdrawn by this.</p><section lang='ur' dir='rtl'><h2>رازداری کی پالیسی</h2><p>Get Free Seeds کو Garden Shop چلاتی ہے۔ بیج کی ترسیل کی درخواست کے لیے ہم وہ معلومات لیتے ہیں جو آپ دیتے ہیں: نام، پتہ، قریبی نشانی، شہر، رابطہ نمبر، Meta کی طرف سے ملنے والی واٹس ایپ شناخت، آرڈر کے انتخاب، اور ادائیگی کی رسید (اگر آپ بھیجیں)۔</p><p>ہم یہ معلومات صرف آپ کی درخواست پر کارروائی، تصدیق، ترسیل، مدد اور ریکارڈ کی جانچ، دہری یا جعلی درخواستوں کی روک تھام، سروس کی کارکردگی اور اپنے اشتہارات کی پیمائش کے لیے استعمال کرتے ہیں۔ ادائیگی کا ثبوت نجی طور پر محفوظ رکھا جاتا ہے اور صرف مجاز عملہ اسے دیکھتا ہے۔</p><p>ہم آپ کی معلومات فروخت نہیں کرتے۔ ہم انہیں سروس چلانے کے لیے ضروری سروس فراہم کرنے والوں کو، قانون کی تعمیل یا سروس اور صارفین کے تحفظ کے لیے جہاں ضروری ہو، اور اشتہارات کی پیمائش کے لیے Meta کو دیتے ہیں، جیسا کہ نیچے بیان ہے۔</p><p>اپنی معلومات دیکھنے، درست کروانے یا حذف کروانے کے لیے اسی نمبر سے، جس سے درخواست کی تھی، ہمارے سرکاری واٹس ایپ نمبر <bdi dir='ltr'>+92 304 4429933</bdi> پر پیغام بھیجیں۔</p><h2>اشتہارات کی پیمائش</h2><p>اگر آپ ہمارے فیس بک یا انسٹاگرام اشتہار پر ٹیپ کر کے ہم تک پہنچے ہیں تو ہم اپنے اشتہارات کی پیمائش کے لیے Meta کو بتا سکتے ہیں کہ اس کے بعد کیا ہوا، مثلاً آپ نے آرڈر دیا یا ادائیگی کی۔ ہم اشتہار کے کلک کا شناختی کوڈ، اپنا واٹس ایپ بزنس اکاؤنٹ نمبر، مرحلے کی قسم اور وقت، آرڈر کی رقم (اگر ہو)، آرڈر نمبر پر مشتمل ایک حوالہ، اور آپ کا فون نمبر خفیہ (hashed) شکل میں بھیجتے ہیں۔ ان رپورٹس میں آپ کا نام، پتہ یا چیٹ کے پیغامات نہیں بھیجے جاتے۔ Meta اپنی شرائط کے تحت ان رپورٹس کو یہ طے کرنے کے لیے بھی استعمال کر سکتا ہے کہ اشتہار کسے دکھائے جائیں۔</p><p>اس سے باہر ہونے کے لیے اسی واٹس ایپ گفتگو میں STOP لکھ کر بھیجیں۔ آرڈر کے پیغامات جاری رہیں گے۔ پہلے بھیجی گئی رپورٹس اس سے واپس نہیں ہوتیں۔</p></section><p>Last updated: 13 December 2026.</p></main></body></html>"));

// AUTH-029 controlled test. Answers 404 unless its key, tester and short expiry are all configured.
app.post("/internal/capi-test", async (c) => {
  const body = await c.req.json().catch(() => ({})) as { testEventCode?: unknown };
  const { status, ...result } = await runCapiControlledTest(c.env.DB, {
    key: c.env.CAPI_TEST_KEY, testerWaId: c.env.CAPI_TEST_WA_ID, expiresAt: c.env.CAPI_TEST_EXPIRES_AT, event: c.env.CAPI_TEST_EVENT,
    globalEnabled: c.env.META_CAPI_ENABLED === "true", datasetId: c.env.META_DATASET_ID, wabaId: c.env.META_WABA_ID, token: c.env.META_CAPI_TOKEN
  }, { authorization: c.req.header("authorization"), testEventCode: body.testEventCode });
  return c.json(result, status as 200);
});

app.get("/data-deletion", (c) => c.html("<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Get Free Seeds Data Deletion</title></head><body><main><h1>Data Deletion Instructions</h1><p>To request deletion of information held by Get Free Seeds, send a message to our official WhatsApp number, +92 304 4429933, from the number used for the seed request. Include only the information needed to identify the request. Garden Shop will verify the requester and delete or anonymise eligible records, subject to legal, fraud-prevention, and accounting retention requirements.</p><section lang='ur' dir='rtl'><h2>معلومات حذف کرنے کی ہدایات</h2><p>Get Free Seeds کے پاس موجود معلومات حذف کروانے کے لیے، بیج کی درخواست میں استعمال ہونے والے نمبر سے ہمارے آفیشل واٹس ایپ نمبر <span dir='ltr'>+92 304 4429933</span> پر پیغام بھیجیں۔ صرف وہی معلومات لکھیں جو درخواست کی شناخت کے لیے ضروری ہوں۔ Garden Shop درخواست کرنے والے کی تصدیق کرے گا اور قانونی تقاضوں، دھوکہ دہی کی روک تھام اور حسابات کا ریکارڈ رکھنے کی شرائط کے تحت، اہل ریکارڈ حذف کرے گا یا ان سے شناخت ختم کر دے گا۔</p></section></main></body></html>"));

app.get("/webhooks/whatsapp", (c) => {
  const provider = whatsappProvider(c.env);
  const challenge = provider.verifyWebhook(c.req.query("hub.challenge") ?? "", c.req.query("hub.verify_token") ?? "", c.env.WEBHOOK_VERIFY_TOKEN);
  return challenge === null ? c.text("Forbidden", 403) : c.text(challenge);
});

app.post("/webhooks/whatsapp", async (c) => {
  if (c.env.DEPLOYMENT_STATE === "ISOLATED_WHATSAPP_TEST" && c.env.WHATSAPP_TEST_MODE !== "true") return c.json({ error: "WHATSAPP_TEST_MODE_DISABLED" }, 503);
  if (c.env.META_PROVIDER_ENABLED !== "true") return c.json({ error: "WHATSAPP_ONBOARDING_PENDING", state: c.env.DEPLOYMENT_STATE }, 503);
  const testMode = c.env.WHATSAPP_TEST_MODE === "true";
  const raw = await c.req.arrayBuffer();
  const signature = c.req.header("x-hub-signature-256") ?? null;
  const relayTimestamp = c.req.header("x-gfs-test-relay-timestamp") ?? null;
  const relaySignature = c.req.header("x-gfs-test-relay-signature") ?? null;
  const hasRelayProof = relayTimestamp !== null || relaySignature !== null;
  const provider = whatsappProvider(c.env, "meta", true);
  if (testMode && (!hasRelayProof || c.env.DEPLOYMENT_STATE !== "ISOLATED_WHATSAPP_TEST")) return c.text("Forbidden", 403);
  if (hasRelayProof) {
    if (!testMode || !(await validateSignedTestRelayRequest({ rawBody: raw, timestamp: relayTimestamp, signature: relaySignature, relaySecret: c.env.WHATSAPP_TEST_RELAY_SECRET }))) return c.text("Forbidden", 403);
  } else if (!(await provider.validateSignature(raw, signature, c.env.META_APP_SECRET))) return c.text("Forbidden", 403);
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return c.json({ error: "INVALID_WEBHOOK_JSON" }, 400);
  }
  const correlationId = c.req.header("x-correlation-id") ?? crypto.randomUUID();
  const configuredPhoneId = c.env.META_PHONE_NUMBER_ID?.trim();
  const callbackPhoneIds = webhookPhoneNumberIds(payload);
  if (!configuredPhoneId || callbackPhoneIds.length === 0 || callbackPhoneIds.some((phoneId) => phoneId !== configuredPhoneId)) {
    if (c.env.DB) await c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "WHATSAPP_CALLBACK_REJECTED", "SYSTEM", "WEBHOOK", "whatsapp", correlationId, JSON.stringify({ reason: "WHATSAPP_PHONE_NUMBER_MISMATCH", callbackPhoneIdsPresent: callbackPhoneIds.length > 0 }), new Date().toISOString()).run();
    return c.json({ error: "WHATSAPP_PHONE_NUMBER_MISMATCH" }, 403);
  }
  if (!c.env.DB) return c.json({ error: "WHATSAPP_WEBHOOK_DURABILITY_UNAVAILABLE" }, 503);
  const recoveryMode = isRecoveryMode(c.env);
  if (recoveryMode && !testMode && c.env.WHATSAPP_TEST_RELAY_ENABLED === "true") return c.json({ error: "RECOVERY_TEST_RELAY_FORBIDDEN" }, 503);
  let captureLeadAccounting = false;
  try { captureLeadAccounting = await recoveryAccountingAvailable(c.env.DB); }
  catch { return c.json({ error: "WHATSAPP_WEBHOOK_DURABILITY_UNAVAILABLE" }, 503); }
  if (!captureLeadAccounting && !recoveryMode) return c.json({ error: "WHATSAPP_WEBHOOK_DURABILITY_UNAVAILABLE" }, 503);
  let testRelayPayload: unknown;
  let processingRaw = raw;
  if (c.env.WHATSAPP_TEST_RELAY_ENABLED === "true") {
    const recipient = c.env.WHATSAPP_TEST_RECIPIENT;
    if (!recipient || !/^\+?\d{8,15}$/.test(recipient) || !isolatedTestRelayUrl(c.env.WHATSAPP_TEST_RELAY_URL)) return c.json({ error: "WHATSAPP_TEST_RELAY_NOT_CONFIGURED" }, 503);
    const split = splitTestWebhookPayload(payload, recipient);
    if (split.error) return c.json({ error: split.error }, 503);
    if (split.test) {
      testRelayPayload = split.test;
      payload = split.production ?? { object: "whatsapp_business_account", entry: [] };
      processingRaw = toArrayBuffer(new TextEncoder().encode(JSON.stringify(payload)));
    }
  }
  const parsedInbound = provider.parseInboundEvent(payload);
  const inbound: Array<InboundEvent & { providerRecipient: string }> = [];
  if (testMode) {
    const recipient = c.env.WHATSAPP_TEST_RECIPIENT;
    const conversationKey = await isolatedTestConversationKey(recipient, c.env.WHATSAPP_TEST_RELAY_SECRET);
    if (!recipient || !/^\+?\d{8,15}$/.test(recipient) || !conversationKey || !validateAnonymizedTestWebhookPayload(payload, conversationKey)) return c.json({ error: "WHATSAPP_TEST_RELAY_AUTHENTICATION_REQUIRED" }, 403);
    const statusRecipients = statusRecipientIds(payload);
    if (statusRecipients.some((value) => value !== conversationKey)) return c.json({ error: "WHATSAPP_TEST_RECIPIENT_REJECTED" }, 403);
    if (parsedInbound.some((event) => event.from !== conversationKey)) return c.json({ error: "WHATSAPP_TEST_RECIPIENT_REJECTED" }, 403);
    for (const event of parsedInbound) inbound.push({ ...event, providerRecipient: recipient, from: conversationKey });
  } else for (const event of parsedInbound) inbound.push({ ...event, providerRecipient: event.from });
  if (!c.env.DB) return c.json({ error: "WHATSAPP_WEBHOOK_DURABILITY_UNAVAILABLE" }, 503);
  const suppliedResumePayloadHash = c.req.header("x-gfs-recovery-payload-hash");
  const resumeMessageId = c.req.header("x-gfs-recovery-message-id");
  const resumeProof = c.req.header("x-gfs-recovery-proof");
  const hasResumeHeaders = suppliedResumePayloadHash !== undefined || resumeMessageId !== undefined || resumeProof !== undefined;
  const resumePayloadHash = hasResumeHeaders ? suppliedResumePayloadHash : undefined;
  let recoveryResumeEventId: string | undefined;
  if (hasResumeHeaders) {
    const resumeSecret=c.env.META_APP_SECRET;
    if (recoveryMode || testMode || hasRelayProof || !resumePayloadHash || !/^[a-f0-9]{64}$/.test(resumePayloadHash) || !resumeMessageId || !resumeProof || inbound.length !== 1 || inbound[0]?.id !== resumeMessageId || !resumeSecret) return c.text("Forbidden", 403);
    const marker = await c.env.DB.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD' AND payload_hash=?").bind(`recovery-payload:${resumePayloadHash}`,resumePayloadHash).first<{status:string}>();
    const savedEvent = await c.env.DB.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=? AND payload_hash=?").bind(`message:${resumeMessageId}`,resumePayloadHash).first<{status:string}>();
    if (marker?.status !== "RECOVERY_PAYLOAD_RESUMING" || savedEvent?.status !== "RECOVERY_RESUME_PROCESSING" || !(await verifyRecoveryResumeProof(resumeSecret,resumePayloadHash,resumeMessageId,resumeProof))) return c.text("Forbidden",403);
    recoveryResumeEventId = resumeMessageId;
  }
  // GFS-WA-COEX-005: staff-message echoes, history and contact-sync fields. Off unless COEX_ENABLED="true"; a storage failure
  // returns 5xx so Meta redelivers and the exactly-once echo ledger finishes the work.
  if (coexEnabled(c.env) && !testMode && !recoveryMode) {
    try { await ingestCoexistenceChanges(c.env, c.env.DB, payload, configuredPhoneId, new Date().toISOString()); }
    catch { return c.json({ error: "COEX_INGEST_UNAVAILABLE" }, 503); }
  }
  const orderIntentAutomationEnabled = c.env.ORDER_INTENT_AUTOMATION_ENABLED === "true";
  const captureIntentReceipts = !recoveryMode || Boolean(await c.env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='whatsapp_delivery_receipts'").first());
  const eventCount = await persistWebhookRecords(c.env.DB, payload, processingRaw, correlationId, captureIntentReceipts, captureLeadAccounting, resumePayloadHash);
  const payloadHash = await webhookPayloadHash(raw);
  const pendingPayloadStore = !recoveryMode && !testMode ? await c.env.DB.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD' AND status='RECOVERY_PAYLOAD_STORE_PENDING'").bind(`recovery-payload:${payloadHash}`).first<{status:string}>() : null;
  if (!testMode && ((recoveryMode && hasRecoveryWebhookEvents(payload)) || pendingPayloadStore)) {
    try {
      const receivedAt = new Date().toISOString();
      const sourceTimes = inbound.map((event) => event.providerTimestamp ? Date.parse(event.providerTimestamp) : Number.NaN).filter(Number.isFinite);
      const payloadOrderAt = sourceTimes.length ? new Date(Math.min(...sourceTimes)).toISOString() : receivedAt;
      await persistRecoveryPayloadMarker(c.env.DB, payloadHash, correlationId, payloadOrderAt);
      await storeRecoveryWebhookPayload(c.env.RECEIPTS, raw);
      await markRecoveryPayloadStored(c.env.DB, payloadHash);
    } catch {
      c.header("Retry-After", "60");
      return c.json({ error: "RECOVERY_WEBHOOK_PAYLOAD_DURABILITY_UNAVAILABLE" }, 503);
    }
  }
  if (c.env.DB && !testMode) await recordAdOptOuts(c.env.DB, inbound);
  if (recoveryMode && !testMode) {
    if (c.env.DB) for (const event of inbound) {
      if (event.kind === "media") {
        const receiptHandled = await processReceiptMedia(c.env.DB, c.env.RECEIPTS, provider, event, true);
        const outcome = receiptHandled ? "PROCESSED_RECOVERY_RECEIPT" : "UNRESOLVED_RECOVERY_MEDIA";
        if (captureLeadAccounting) await recordInboundLeadOutcome(c.env.DB, event.id, outcome, receiptHandled ? "RECOVERY_RECEIPT_RECORDED" : "RECOVERY_RECEIPT_UNMATCHED");
        else await deferRecoveryInboundOutcome(c.env.DB, event.id, outcome);
        continue;
      }
      // Keep the inbound event deferred when the pre-0052 lead ledger is absent.
      const conversation = await c.env.DB.prepare("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ state: string; state_data: string }>();
      if (conversation && ["PAYMENT_REFERENCE", "PAYMENT_REVIEW"].includes(conversation.state)) {
        let data: ConversationData;
        try { data = JSON.parse(conversation.state_data) as ConversationData; } catch { continue; }
        const message = event.payload as { text?: { body?: string } };
        if (data.orderId && typeof message.text?.body === "string") await saveCustomerTransactionReference(c.env.DB, event.from, data.orderId, message.text.body, event.id);
      }
      if (captureLeadAccounting) {
        await recordInboundLeadOutcome(c.env.DB, event.id, "SUPPRESSED_RECOVERY_MODE", "RECOVERY_MODE_INTAKE_PAUSED");
        await c.env.DB.prepare("UPDATE whatsapp_events SET status='RECOVERY_SUPPRESSED' WHERE provider_event_id=?").bind(`message:${event.id}`).run();
      }
    }
    if (!captureLeadAccounting && statusRecipientIds(payload).length > 0) {
      c.header("Retry-After", "60");
      return c.json({ error: "RECOVERY_STATUS_RECONCILIATION_REQUIRED", eventCount }, 503);
    }
    return c.json({ accepted: true, eventCount, autoReplies: 0, recoveryMode: true, leadAccountingDeferred: !captureLeadAccounting });
  }
  const activeInbound: typeof inbound = [];
  for (const event of inbound) {
    const stored = c.env.DB ? await c.env.DB.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").bind(`message:${event.id}`).first<{ status: string }>() : null;
    if (recoveryResumeEventId === event.id && stored?.status === "RECOVERY_RESUME_PROCESSING") { activeInbound.push(event); continue; }
    if (stored?.status === "UNRESOLVED_RATE_LIMITED") {
      await resetRateLimitedLead(c.env.DB,event.id);
      const reset = await c.env.DB.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").bind(`message:${event.id}`).first<{status:string}>();
      if (reset?.status === "RECEIVED") activeInbound.push(event);
      continue;
    }
    if(stored?.status==="RETRYABLE_PROVIDER_REJECTION"&&await inspectOutboundAttempt(c.env.DB,`conversation_reply:${event.id}`)==="RETRYABLE_PROVIDER_REJECTION"){
      activeInbound.push(event);
      continue;
    }
    if (stored?.status === "RECEIVED") activeInbound.push(event);
  }
  activeInbound.sort((left,right) => {
    const leftTime = left.providerTimestamp ? Date.parse(left.providerTimestamp) : Number.NaN, rightTime = right.providerTimestamp ? Date.parse(right.providerTimestamp) : Number.NaN;
    return (Number.isFinite(leftTime) ? leftTime : Number.MAX_SAFE_INTEGER) - (Number.isFinite(rightTime) ? rightTime : Number.MAX_SAFE_INTEGER);
  });
  if (c.env.COEX_PHONE_NUMBER_ID && !testMode) {
    const channel: Channel = c.env.COEX_INBOUND === "true" ? "COEX" : "PRIMARY";
    // Delivery and pricing receipts belong to the chat of the number they arrived on.
    for (const from of new Set([...activeInbound.map((event) => event.from), ...statusRecipientIds(payload)])) await switchChannel(c.env.DB, from, channel, channelIds(c.env));
  }
  // GFS-WA-COEX-005: default-deny automation gate and human takeover. Every refused message gets a named terminal outcome.
  if (coexEnabled(c.env) && !testMode && activeInbound.length > 0) {
    const coex = await filterInboundForCoexistence(c.env, c.env.DB, activeInbound, new Date().toISOString());
    for (const refusal of coex.suppressed) {
      // whatsapp_lead_accounting has a closed CHECK list (0052) that cannot be widened additively, so the accounting row uses the
      // existing policy-suppression outcome and carries the exact coexistence reason; the event row keeps the precise status.
      if (captureLeadAccounting) await recordInboundLeadOutcome(c.env.DB, refusal.id, "SUPPRESSED_TEST_POLICY", `COEX_${refusal.outcome}`);
      await c.env.DB.prepare("UPDATE whatsapp_events SET status='SUPPRESSED_COEX' WHERE provider_event_id=? AND event_type<>'STATUS'").bind(`message:${refusal.id}`).run();
    }
    activeInbound.length = 0;
    activeInbound.push(...coex.kept);
  }
  if (!testMode && activeInbound.length > 0 && !(await admitWhatsAppSenders(c.env.DB,activeInbound))) {
    await Promise.all(activeInbound.map((event) => recordInboundLeadOutcome(c.env.DB,event.id,"UNRESOLVED_RATE_LIMITED","DURABLE_SENDER_ADMISSION_LIMIT")));
    c.header("Retry-After","60");
    return c.json({error:"WHATSAPP_SENDER_RATE_LIMITED",retryAfterSeconds:60},429);
  }
  await persistInboundConversationActivity(c.env.DB, testMode ? activeInbound : activeInbound.filter((event) => event.kind !== "unsupported"));
  if (c.env.DB && !testMode) await recordCtwaTouches(c.env.DB, activeInbound);
  if (c.env.DB && !testMode && c.env.COEX_PHONE_NUMBER_ID) await recordClickChannels(c.env.DB, activeInbound, c.env.COEX_INBOUND === "true" ? "COEX" : "PRIMARY");
  if (c.env.DB) {
    for (const receipt of parseWhatsAppDeliveryReceipts(payload)) {
      const intents = await c.env.DB.prepare(`SELECT intent_id FROM order_confirmation_intents
        WHERE presentation_message_id=? AND workflow_version=?`).bind(receipt.providerMessageId, ORDER_INTENT_VERSION).all<{ intent_id:string }>();
      for (const intent of intents.results ?? []) {
        await anchorOrderIntentOnDelivery(c.env.DB, intent.intent_id, receipt.providerMessageId);
        await c.env.DB.prepare("DELETE FROM whatsapp_delivery_receipts WHERE provider_message_id=? AND EXISTS(SELECT 1 FROM order_confirmation_intents WHERE intent_id=? AND presented_at IS NOT NULL)").bind(receipt.providerMessageId,intent.intent_id).run();
      }
    }
  }
  let autoReplies = 0;
  let handledEvents = 0;
  if (testMode) {
    for (const event of activeInbound) {
      const testAction = resolveIsolatedWhatsAppTestInput(event);
      if (!testAction) {
        await recordInboundLeadOutcome(c.env.DB, event.id, "UNRESOLVED_TEST_INPUT", "ISOLATED_TEST_INPUT_NOT_ALLOWED");
        handledEvents += 1;
        continue;
      }
      if (testAction === "CTWA_OPENING") {
       const result = await sendConversationReply(c.env.DB, provider, event.providerRecipient, event.id, formatNeutralLanguagePrompt(), { buttons: [{ id: "LANG_EN", title: "English" }, { id: "LANG_UR", title: "اردو" }] }, `welcome_reply:${event.id}`, { kind: "LANGUAGE_SELECTION", locale: "en" }, event.from, event.providerRecipient);
        if (result.sent) autoReplies += 1;
        handledEvents += 1;
        continue;
      }
      const locale = testAction === "LANG_UR" ? "ur" : "en";
       const stateSaved = await c.env.DB.prepare("UPDATE whatsapp_conversations SET state='TEST_COMPLETE',state_data=json_set(COALESCE(state_data,'{}'),'$.language',?),updated_at=? WHERE wa_id=? AND state IN ('NEW','TEST_COMPLETE')").bind(locale, new Date().toISOString(), event.from).run();
      if (Number(stateSaved.meta?.changes ?? 0) < 1) { await recordInboundLeadOutcome(c.env.DB, event.id, "UNRESOLVED_TEST_FLOW_STATE", "ISOLATED_TEST_STATE_REJECTED"); handledEvents += 1; continue; }
      const sample = locale === "ur" ? "یہ محدود آزمائشی گفتگو ہے۔ کوئی آرڈر یا ادائیگی نہیں بنائی گئی۔" : "This is a bounded test conversation. No order or payment was created.";
         const result = await sendConversationReply(c.env.DB, provider, event.providerRecipient, event.id, sample, { buttons: [{ id: "LANG_EN", title: "English" }, { id: "LANG_UR", title: "اردو" }] }, `whatsapp_test_locale:${event.id}`, { kind: "TEST_LOCALE_SAMPLE", locale }, event.from, event.providerRecipient);
      if (result.sent) autoReplies += 1;
      handledEvents += 1;
    }
    await reconcileUnaccountedInbound(c.env.DB, activeInbound);
    await recordWebhookRuntimeObservation(c.env.DB, c.env.CF_VERSION_METADATA, correlationId, eventCount, handledEvents, autoReplies);
    return c.json({ accepted: true, testMode: true, eventCount, handledEvents, autoReplies });
  }
  const reactiveBudget = parseReactiveResponseBudgetSettings(c.env as unknown as Record<string, string | undefined>);
  for (const event of activeInbound) {
    const testRecipient = c.env.WHATSAPP_TEST_RECIPIENT ?? c.env.COD_TESTER_WA_ID;
    const intentAdmitted = isCodAdmitted(event.from, orderIntentAutomationEnabled, c.env.ORDER_INTENT_ROLLOUT_MODE, c.env.COD_TESTER_WA_ID);
    visualCheckoutMode = c.env.VISUAL_CHECKOUT_ENABLED === "true" ? "PUBLIC" : c.env.VISUAL_CHECKOUT_ENABLED === "TESTER_ONLY" ? "TESTER_ONLY" : "OFF";
    provinceButtonsMode = c.env.PROVINCE_BUTTONS_ENABLED === "true" ? "PUBLIC" : c.env.PROVINCE_BUTTONS_ENABLED === "TESTER_ONLY" ? "TESTER_ONLY" : "OFF";
    nativeFlow = nativeFlowSettings(c.env);
    voicePilot = (waId) => voiceAdmits(c.env, c.env.DB, waId);
    answerBank = (input) => answerQuestion(c.env, input);
    const guided = async (input: InboundEvent = event) => { const handled = await processGuidedConversation(c.env.DB, c.env.RECEIPTS, provider, input, c.env.META_FLOW_ID ?? "1133458765899784", c.env.META_APP_SECRET, c.env.WHATSAPP_CHECKOUT_MODE ?? "guided", c.env.EVENTS, c.env.COD_V1_ENABLED === "true", c.env.COD_ROLLOUT_MODE, c.env.COD_TESTER_WA_ID, c.env.PAYMENT_REMINDERS_V2_ENABLED === "true", c.env.PAYMENT_AUTOMATION_V2_ENABLED === "true", intentAdmitted, reactiveBudget, c.env.WHATSAPP_TEST_ORDER_ENABLED === "true" && isExactConfiguredRecipient(event.from, testRecipient), 0, c.env.ORDER_INTENT_COD_FALLBACK_ENABLED === "true"); if (c.env.COEX_PHONE_NUMBER_ID) await tagOrderChannel(c.env.DB, input.from, channelIds(c.env)); return handled; };
    if (event.kind === "unsupported") {
      const type = (event.payload as { type?: string } | undefined)?.type ?? "";
      // GFS-WA-FIRST-ORDER-INVITATION-001: with no chat yet, any other type still opens one with the order invitation.
      if (GUIDED_UNREADABLE_MESSAGE_TYPES.has(type) || !await c.env.DB.prepare("SELECT 1 AS present FROM whatsapp_conversations WHERE wa_id=? AND state<>'NEW'").bind(event.from).first()) {
        const sentAt = Number((event.payload as { timestamp?: unknown }).timestamp) || 0;
        const turn = withChatTurn(c.env.DB, { chatHash: await hashSourceEvidence(event.from), eventHash: await hashSourceEvidence(event.id), sentAt, waitMs: Number(c.env.CHAT_TURN_WAIT_MS ?? 8000) }, async () => answerUnsupportedInput(c.env.DB, provider, event, reactiveBudget, () => guided({ ...event, kind: "text", payload: { ...(event.payload as object), type: "text", text: { body: "START" } } }), await voicePilot(event.from) ? { bucket: c.env.RECEIPTS! } : undefined));
        // Reading a voice note takes seconds; the answer is finished even if Meta closes the request first.
        if (type === "audio") try { c.executionCtx.waitUntil(turn.catch(() => undefined)); } catch { /* no execution context in tests */ }
        if (await turn) autoReplies += 1;
      } else await recordInboundLeadOutcome(c.env.DB, event.id, "UNRESOLVED_UNSUPPORTED_MESSAGE", "UNSUPPORTED_PROVIDER_MESSAGE_TYPE");
      handledEvents += 1;
      continue;
    }
    if (event.kind === "media") {
      const receiptHandled = await processReceiptMedia(c.env.DB, c.env.RECEIPTS, provider, event, false, reactiveBudget);
      // The reply path already recorded the outcome; the audit row keeps the late receipt countable.
      if (receiptHandled === "REQUEST_EXPIRED" || receiptHandled === "FILE_NOT_ACCEPTED") handledEvents += 1;
      else if (receiptHandled) { await recordInboundLeadOutcome(c.env.DB, event.id, "PROCESSED_RECEIPT_INPUT", "RECEIPT_WORKFLOW_RECONCILED"); handledEvents += 1; }
      else {
        // A file sent while a question is waiting gets the same "please type your answer" reply as a sticker.
        const step = await c.env.DB.prepare("SELECT state FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ state: string }>();
        const sentAt = Number((event.payload as { timestamp?: unknown } | undefined)?.timestamp) || 0;
        if (step && QUESTION_STEPS.has(step.state) && await withChatTurn(c.env.DB, { chatHash: await hashSourceEvidence(event.from), eventHash: await hashSourceEvidence(event.id), sentAt, waitMs: Number(c.env.CHAT_TURN_WAIT_MS ?? 8000) }, async () => answerUnsupportedInput(c.env.DB, provider, event, reactiveBudget, () => guided({ ...event, kind: "text", payload: { ...(event.payload as object), type: "text", text: { body: "START" } } }), await voicePilot(event.from) ? { bucket: c.env.RECEIPTS! } : undefined))) autoReplies += 1;
        else await recordInboundLeadOutcome(c.env.DB, event.id, "UNRESOLVED_MEDIA_INPUT", "NO_ELIGIBLE_RECEIPT_WORKFLOW");
        handledEvents += 1;
      }
      continue;
    }
    const sentAt = Number((event.payload as { timestamp?: unknown } | undefined)?.timestamp) || 0;
    if (await withChatTurn(c.env.DB, { chatHash: await hashSourceEvidence(event.from), eventHash: await hashSourceEvidence(event.id), sentAt, waitMs: Number(c.env.CHAT_TURN_WAIT_MS ?? 8000) }, guided)) { handledEvents += 1; continue; }
    const activeConversation = c.env.DB ? await c.env.DB.prepare("SELECT state FROM whatsapp_conversations WHERE wa_id=?").bind(event.from).first<{ state: string }>() : null;
    if (activeConversation) { await recordInboundLeadOutcome(c.env.DB, event.id, "UNRESOLVED_UNHANDLED_INPUT", "ACTIVE_CONVERSATION_NO_HANDLER"); handledEvents += 1; continue; }
    const sent=await sendConversationReply(c.env.DB,provider,event.from,event.id,formatNeutralLanguagePrompt(),{buttons:[{id:"LANG_EN",title:"English"},{id:"LANG_UR",title:"اردو"}],image:await contentImageFor(c.env.DB,c.env.RECEIPTS,"WELCOME",`CHAT:${event.from}`)},`welcome_reply:${event.id}`,{kind:"LANGUAGE_SELECTION",locale:"en",events:c.env.EVENTS,reactiveBudget});
    if(sent.sent)autoReplies+=1;
    handledEvents+=1;
  }
  await reconcileUnaccountedInbound(c.env.DB, activeInbound);
  if(recoveryResumeEventId)await reconcileRecoveryResumeInbound(c.env.DB,recoveryResumeEventId);
  await recordWebhookRuntimeObservation(c.env.DB, c.env.CF_VERSION_METADATA, correlationId, eventCount, handledEvents, autoReplies);
  if (testRelayPayload !== undefined) {
    try {
      const recipient = c.env.WHATSAPP_TEST_RECIPIENT;
      const conversationKey = await isolatedTestConversationKey(recipient, c.env.WHATSAPP_TEST_RELAY_SECRET);
      const relayPayload = anonymizeTestWebhookPayload(testRelayPayload, recipient, conversationKey);
      if (!relayPayload) return c.json({ error: "WHATSAPP_TEST_RELAY_CONFIGURATION_INVALID" }, 503);
      const request = await createSignedTestRelayRequest({ url: c.env.WHATSAPP_TEST_RELAY_URL, payload: relayPayload, relaySecret: c.env.WHATSAPP_TEST_RELAY_SECRET, accessClientId: c.env.WHATSAPP_TEST_RELAY_ACCESS_CLIENT_ID, accessClientSecret: c.env.WHATSAPP_TEST_RELAY_ACCESS_CLIENT_SECRET });
      if (!request) return c.json({ error: "WHATSAPP_TEST_RELAY_CONFIGURATION_INVALID" }, 503);
      const relayResponse = await fetch(request.url, request.init);
      if (!relayResponse.ok) return c.json({ error: "WHATSAPP_TEST_RELAY_UNAVAILABLE" }, 503);
    } catch {
      return c.json({ error: "WHATSAPP_TEST_RELAY_UNAVAILABLE" }, 503);
    }
  }
  return c.json({ accepted: true, eventCount, autoReplies });
});

// GFS-FLOW-002: data endpoint of the native order Flow. Meta signs and encrypts every request.
app.post("/webhooks/whatsapp/flows/order", async (c) => {
  const settings = nativeFlowSettings(c.env);
  if (settings.mode === "OFF") return c.json({ error: "NATIVE_FLOW_DISABLED" }, 404);
  if (!c.env.DB || !c.env.FLOW_PRIVATE_KEY) return c.json({ error: "NATIVE_FLOW_NOT_CONFIGURED" }, 503);
  const raw = await c.req.arrayBuffer();
  if (c.env.META_PROVIDER_ENABLED === "true") {
    const signature = c.req.header("x-hub-signature-256") ?? null;
    const provider = whatsappProvider(c.env, "meta", true);
    let valid = false;
    for (const secret of [c.env.META_APP_SECRET, c.env.COEX_APP_SECRET]) if (secret && await provider.validateSignature(raw, signature, secret)) valid = true;
    if (!valid) return new Response("INVALID_SIGNATURE", { status: 432 });
  }
  let decrypted: Awaited<ReturnType<typeof decryptMetaFlowRequest>>;
  try {
    decrypted = await decryptMetaFlowRequest(JSON.parse(new TextDecoder().decode(raw)) as MetaFlowEnvelope, c.env.FLOW_PRIVATE_KEY);
  } catch {
    return new Response("FLOW_DECRYPTION_FAILED", { status: 421 });
  }
  const env = c.env;
  const admitted = (waId: string) => nativeFlowAdmits(settings, waId) && isCodAdmitted(waId, env.ORDER_INTENT_AUTOMATION_ENABLED === "true", env.ORDER_INTENT_ROLLOUT_MODE, env.COD_TESTER_WA_ID)
    && !(env.WHATSAPP_TEST_ORDER_ENABLED === "true" && isExactConfiguredRecipient(waId, env.WHATSAPP_TEST_RECIPIENT ?? env.COD_TESTER_WA_ID));
  const waId = typeof decrypted.payload.flow_token === "string" ? (await env.DB.prepare("SELECT wa_id FROM whatsapp_flow_drafts WHERE token_hash=?").bind(await nativeFlowTokenHash(decrypted.payload.flow_token)).first<{ wa_id: string }>())?.wa_id : undefined;
  const flowTokenHash = typeof decrypted.payload.flow_token === "string" && decrypted.payload.flow_token ? await nativeFlowTokenHash(decrypted.payload.flow_token) : "";
  // Recorded after the reply where the runtime allows it, so the customer's screen is not held back.
  const track = async (events: ReturnType<typeof flowEvents>) => {
    if (!waId) return;
    const write = recordFlowEvents(env.DB!, flowTokenHash, events);
    try { c.executionCtx.waitUntil(write); } catch { await write; }
  };
  const result = await handleNativeFlowRequest(env.DB, decrypted.payload, async (locale) => {
    const cod = waId && isCodAdmitted(waId, env.COD_V1_ENABLED === "true", env.COD_ROLLOUT_MODE, env.COD_TESTER_WA_ID) ? await codPolicy(env.DB) : null;
    return {
      cod: cod ? { feePkr: Number(cod.fee_pkr), revision: cod.revision, collectionPolicyHash: cod.collection_policy_hash, remittancePolicyHash: cod.remittance_policy_hash } : undefined,
      methods: (await completeEnabledPaymentMethods(env.DB, locale)).map((item) => item.method),
      codFallbackActive: env.ORDER_INTENT_COD_FALLBACK_ENABLED === "true" && await orderIntentSchema0061(env.DB)
    };
  }, {
    admitted,
    ...(env.COEX_PHONE_NUMBER_ID ? { beforeOrder: (to: string, channel: Channel) => switchChannel(env.DB, to, channel, channelIds(env)) } : {})
  }).catch(async (error: unknown) => {
    await track([{ event: "ERROR", screen: `${String(decrypted.payload.screen ?? "FORM").toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 40)}:ENDPOINT` }]);
    throw error;
  });
  await track(flowEvents(decrypted.payload as Record<string, unknown>, result.response as Record<string, unknown>, result.orderCreated === true));
  const encrypted = await encryptMetaFlowResponse(result.response, decrypted.aesKey, decrypted.initialVector);
  if (result.orderCreated && result.tokenHash && waId) {
    const tokenHash = result.tokenHash;
    const follow = async () => {
      if (env.COEX_PHONE_NUMBER_ID) await tagOrderChannel(env.DB, waId, channelIds(env));
      const mark = (sql: string) => env.DB.prepare(`UPDATE whatsapp_flow_drafts SET state=${sql} WHERE token_hash=?`).bind(tokenHash).run();
      await mark("json_set(state,'$.followUp','RUNNING')");
      try { await completeNativeFlowOrder(env.DB, env.RECEIPTS, whatsappProvider(env), tokenHash, undefined, parseReactiveResponseBudgetSettings(env as unknown as Record<string, string | undefined>), env.COD_ROLLOUT_MODE); }
      finally { await mark("json_remove(state,'$.followUp')"); }
    };
    // The completion webhook and the next chat message repeat this if it does not finish.
    const task = follow().catch(async (error) => { await env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'NATIVE_FLOW_FOLLOW_UP_FAILED','SYSTEM','NATIVE_FLOW',?,?,?,?)").bind(crypto.randomUUID(), tokenHash, crypto.randomUUID(), JSON.stringify({ reason: error instanceof Error ? error.message : String(error) }), new Date().toISOString()).run(); });
    try {
      c.executionCtx.waitUntil(task);
      // Within Meta's 10-second limit; a slower follow-up simply finishes after the reply.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([task, new Promise<void>((resolve) => { timer = setTimeout(resolve, 6_000); })]);
      clearTimeout(timer);
    } catch { await task; }
  }
  return c.text(encrypted, (result.response as { data?: { error?: string } }).data?.error === "FLOW_TOKEN_INVALID" ? 427 as 200 : 200, { "content-type": "text/plain; charset=UTF-8" });
});

app.get("/webhooks/whatsapp/flows", (c) => c.json({ data: { status: "active" } }));
app.post("/webhooks/whatsapp/flows", async (c) => {
  let envelope: MetaFlowEnvelope;
  try {
    envelope = await c.req.json<MetaFlowEnvelope>();
  } catch {
    return c.json({ error: "INVALID_FLOW_JSON" }, 400);
  }
  if (envelope && envelope.health_check === "ping") return c.json({ data: { status: "active" } });
  if (!c.env.FLOW_PRIVATE_KEY) return c.json({ error: "FLOW_PRIVATE_KEY_NOT_CONFIGURED" }, 503);
  let decrypted: Awaited<ReturnType<typeof decryptMetaFlowRequest>>;
  try {
    decrypted = await decryptMetaFlowRequest(envelope, c.env.FLOW_PRIVATE_KEY);
  } catch {
    return c.json({ error: "FLOW_DECRYPTION_FAILED" }, 400);
  }
  const flowToken = typeof decrypted.payload.flow_token === "string" ? decrypted.payload.flow_token : "";
  const trustedWaId = c.env.META_APP_SECRET && flowToken ? await verifyFlowToken(flowToken, c.env.META_APP_SECRET) : null;
  if (c.env.META_PROVIDER_ENABLED === "true" && !trustedWaId) {
    const encrypted = await encryptMetaFlowResponse({ version: "3.0", data: { error: "FLOW_TOKEN_INVALID" } }, decrypted.aesKey, decrypted.initialVector);
    return c.text(encrypted, 200, { "content-type": "text/plain; charset=UTF-8" });
  }
  if (trustedWaId) decrypted.payload.__trustedWaId = trustedWaId;
  try {
    const response = await handleMetaFlowPayload(decrypted.payload, c.env.DB);
    const encrypted = await encryptMetaFlowResponse(response, decrypted.aesKey, decrypted.initialVector);
    return c.text(encrypted, 200, { "content-type": "text/plain; charset=UTF-8" });
  } catch {
    try {
      const encrypted = await encryptMetaFlowResponse({ version: "3.0", error: "FLOW_RESPONSE_FAILED" }, decrypted.aesKey, decrypted.initialVector);
      return c.text(encrypted, 200, { "content-type": "text/plain; charset=UTF-8" });
    } catch {
      return c.json({ error: "FLOW_RESPONSE_FAILED" }, 500);
    }
  }
});

app.get("/webhooks/meta/instant-form", (c) => {
  if (c.env.META_INSTANT_FORM_ENABLED !== "true") return c.text("Forbidden", 403);
  const provider = whatsappProvider(c.env, "meta", true);
  const challenge = provider.verifyWebhook(c.req.query("hub.challenge") ?? "", c.req.query("hub.verify_token") ?? "", c.env.WEBHOOK_VERIFY_TOKEN);
  return challenge === null ? c.text("Forbidden", 403) : c.text(challenge);
});

app.post("/webhooks/meta/instant-form", async (c) => {
  if (c.env.META_INSTANT_FORM_ENABLED !== "true") return c.json({ error: "META_INSTANT_FORM_DISABLED" }, 503);
  const raw = await c.req.arrayBuffer();
  const provider = whatsappProvider(c.env, "meta", true);
  if (!(await provider.validateSignature(raw, c.req.header("x-hub-signature-256") ?? null, c.env.META_APP_SECRET))) return c.text("Forbidden", 403);
  let payload: { entry?: Array<{ changes?: Array<{ field?: string; value?: Record<string, unknown> }> }> };
  try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { return c.json({ error: "INVALID_META_LEAD_WEBHOOK" }, 400); }
  const now = new Date().toISOString();
  const leads = (payload.entry ?? []).flatMap((entry) => (entry.changes ?? []).filter((change) => change.field === "leadgen" && typeof change.value?.leadgen_id === "string").map((change) => change.value as Record<string, unknown>));
  const allowedLeads = leads.filter((lead) => isAllowedInstantFormLead(lead, c.env.META_PAGE_ID ?? "", c.env.META_INSTANT_FORM_ID ?? ""));
  if (!c.env.DB || !allowedLeads.length) return c.json({ accepted: true, eventCount: 0, ignoredCount: leads.length });
  await c.env.DB.batch(allowedLeads.map((lead) => {
    const leadId = lead.leadgen_id as string;
    const idempotencyKey = `meta_lead_${leadId}`;
    return c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), idempotencyKey, "META_INSTANT_FORM_LEAD", leadId, JSON.stringify({ leadId, formId: lead.form_id, createdTime: lead.created_time, campaignId: lead.campaign_id, adSetId: lead.adgroup_id, adId: lead.ad_id }), "PENDING", now, now, now);
  }));
  for (const lead of allowedLeads) await c.env.EVENTS.send({ kind: "META_INSTANT_FORM_LEAD", idempotencyKey: `meta_lead_${lead.leadgen_id as string}`, entityId: lead.leadgen_id as string, schemaVersion: 1 });
  return c.json({ accepted: true, eventCount: allowedLeads.length, ignoredCount: leads.length - allowedLeads.length });
});

app.post("/flows/get-free-seeds", async (c) => {
  if ((c.env.WHATSAPP_CHECKOUT_MODE ?? "guided") === "guided") return c.json({ error: "NATIVE_FLOW_DISABLED" }, 410);
  const body = await c.req.json<{ data?: unknown; action?: string; screen?: string; flow_token?: unknown }>();
  try {
    const submission = parseFlowSubmission(body.data ?? body);
    const metadata = body as { referral?: unknown; data?: unknown; flow_token?: unknown };
    const referral = metadata.referral && typeof metadata.referral === "object" ? metadata.referral as Record<string, unknown> : undefined;
    const attribution = referral ? {
      ctwaClid: typeof referral.ctwa_clid === "string" ? referral.ctwa_clid : undefined,
      campaignId: typeof referral.campaign_id === "string" ? referral.campaign_id : undefined,
      adSetId: typeof referral.adset_id === "string" ? referral.adset_id : undefined,
      adId: typeof referral.ad_id === "string" ? referral.ad_id : undefined
    } : undefined;
    if (!c.env.DB) return c.json({ screen: "SUBMIT", data: { accepted: true, mode: "mock" } });
    const flowToken = typeof metadata.flow_token === "string" ? metadata.flow_token.trim() : "";
    const result = await persistFlowSubmission(c.env.DB, submission, attribution, flowToken && flowToken.length <= 200 ? `META_FLOW:${flowToken}` : undefined);
    const orderSummary = result.quote ? {
      currency: result.quote.currency,
      orderId: result.orderId,
      orderNumber: result.orderNumber,
      productCode: result.quote.productCode,
      province: result.quote.province,
      fertilizerSelected: result.quote.fertilizerSelected,
      items: result.quote.items,
      subtotalPkr: result.quote.subtotalPkr,
      deliveryPkr: result.quote.deliveryFeePkr,
      totalPayablePkr: result.quote.totalPayablePkr,
      paymentMethods: result.quote.paymentMethods
    } : await getPersistedOrderSummary(c.env.DB, result.orderId);
    return c.json({ screen: "PAYMENT_METHOD", data: { accepted: true, orderId: result.orderId, orderNumber: result.orderNumber, orderSummary, paymentMethods: orderSummary.paymentMethods, paymentMethodOptions: orderSummary.paymentMethods.map((name) => ({ id: name, title: name })), capiQueue: "DISABLED" } });
  } catch (error) {
    if (isD1QuotaError(error)) return c.json({ error: "D1_QUOTA_EXHAUSTED", message: "D1 is temporarily unavailable. No order confirmation was issued; retry after the quota reset." }, 503);
    return c.json({ error: error instanceof Error ? error.message : "INVALID_FLOW_SUBMISSION" }, 400);
  }
});

app.post("/api/orders/quote", async (c) => {
  if (!c.env.DB) return c.json({ error: "QUOTE_UNAVAILABLE" }, 503);
  try {
    const quote = await quoteOrder(c.env.DB, await c.req.json());
    const orderSummary = { currency: quote.currency, productCode: quote.productCode, province: quote.province, fertilizerSelected: quote.fertilizerSelected, items: quote.items, subtotalPkr: quote.subtotalPkr, deliveryPkr: quote.deliveryFeePkr, totalPayablePkr: quote.totalPayablePkr };
    return c.json({ ...quote, orderSummary, paymentMethodOptions: quote.paymentMethods.map((name) => ({ id: name, title: name })) });
  } catch (error) {
    const code = error instanceof Error ? error.message : "QUOTE_FAILED";
    if (isD1QuotaError(error)) return c.json({ error: "D1_QUOTA_EXHAUSTED", message: "D1 is temporarily unavailable. No quote or order state was reported; retry after the quota reset." }, 503);
    return c.json({ error: code }, code === "PRODUCT_NOT_FOUND" || code === "PROVINCE_DELIVERY_RATE_NOT_FOUND" ? 404 : 400);
  }
});

const fertilizerDecisionHandler = async (c: Context<Env>) => {
  if (!c.env.DB) return c.json({ error: "ORDER_INTERACTION_UNAVAILABLE" }, 503);
  try {
    const body = await c.req.json<unknown>();
    const result = await applyFertilizerDecision(c.env.DB, c.req.param("orderId") ?? "", body);
    return c.json({ ok: true, orderId: result.orderId, orderNumber: result.orderNumber, fertilizerSelected: result.fertilizerSelected, idempotent: result.idempotent, orderSummary: result.orderSummary, paymentMethods: result.paymentMethods, paymentMethodOptions: result.paymentMethods.map((name) => ({ id: name, title: name })) });
  } catch (error) {
    const code = error instanceof Error ? error.message : "FERTILIZER_DECISION_FAILED";
    return c.json({ error: code }, code === "ORDER_NOT_FOUND" ? 404 : 400);
  }
};
app.post("/api/orders/:orderId/fertilizer", fertilizerDecisionHandler);
app.post("/orders/:orderId/fertilizer", fertilizerDecisionHandler);

const paymentSelectionHandler = async (c: Context<Env>) => {
  if (!c.env.DB) return c.json({ error: "PAYMENT_CONFIGURATION_UNAVAILABLE" }, 503);
  try {
    const body = await c.req.json<{ method: string }>();
    const orderId = c.req.param("orderId") ?? "";
    const result = await selectPaymentMethod(c.env.DB, orderId, PaymentMethod.parse(body.method.toUpperCase()));
    if (c.env.PAYMENT_REMINDERS_V2_ENABLED === "true" && c.env.PAYMENT_AUTOMATION_V2_ENABLED === "true") {
      const payment = await c.env.DB.prepare("SELECT id FROM payments WHERE order_id=?").bind(orderId).first<{ id: string }>();
      if (payment) await createPaymentV2Schedule(c.env.DB, orderId, payment.id, new Date());
    }
    const orderSummary = await getPersistedOrderSummary(c.env.DB, orderId);
    return c.json({ ok: true, orderNumber: result.orderNumber, amount: result.amount, method: result.config.method, message: result.message, qrAvailable: Boolean(result.config.qrR2Key), orderSummary, paymentMethods: orderSummary.paymentMethods, paymentMethodOptions: orderSummary.paymentMethods.map((name) => ({ id: name, title: name })) });
  } catch (error) {
    const code = error instanceof Error ? error.message : "PAYMENT_METHOD_SELECTION_FAILED";
    if (isD1QuotaError(error)) return c.json({ error: "D1_QUOTA_EXHAUSTED", message: "D1 is temporarily unavailable. No payment selection or confirmation was reported; retry after the quota reset." }, 503);
    return c.json({ error: code }, code === "PAYMENT_SELECTION_CONFLICT" ? 409 : 400);
  }
};
app.post("/payments/:orderId/select", paymentSelectionHandler);
app.post("/api/payments/:orderId/select", paymentSelectionHandler);

app.post("/payments/:orderId/i-have-paid", async (c) => {
  if (!c.env.DB) return c.json({ error: "PAYMENT_CONFIGURATION_UNAVAILABLE" }, 503);
  const payment = await c.env.DB.prepare("SELECT id, review_state FROM payments WHERE order_id=? AND method IS NOT NULL").bind(c.req.param("orderId")).first<{ id: string; review_state: string }>();
  if (!payment) return c.json({ error: "PAYMENT_METHOD_NOT_SELECTED" }, 409);
  if (payment.review_state !== "PENDING") return c.json({ error: "PAYMENT_NOT_AWAITING_RECEIPT" }, 409);
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO outbox_jobs (id,idempotency_key,kind,entity_id,payload_json,status,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), `receipt_request_${c.req.param("orderId")}`, "WHATSAPP_RECEIPT_REQUEST", c.req.param("orderId"), JSON.stringify({ orderId: c.req.param("orderId"), paymentId: payment.id }), "PENDING", now, now, now),
    c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "PAYMENT_RECEIPT_REQUESTED", "CUSTOMER", "PAYMENT", payment.id, crypto.randomUUID(), JSON.stringify({ orderId: c.req.param("orderId") }), now)
  ]);
  return c.json({ ok: true, message: "Please share your payment receipt or screenshot here. Payment will be reviewed manually." });
});

app.post("/receipts/ingest", async (c) => {
  const body = await c.req.json<{ orderId: string; paymentId: string; mediaId: string }>();
  if (!c.env.DB || !c.env.RECEIPTS) return c.json({ error: "RECEIPT_STORAGE_UNAVAILABLE" }, 503);
  const record = await c.env.DB.prepare("SELECT o.order_number, o.state, p.id AS payment_id FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND p.id=?").bind(body.orderId, body.paymentId).first<{ order_number: string; state: string; payment_id: string }>();
  if (!record) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
  if (!["PAYMENT_PENDING", "RECEIPT_SUBMITTED", "PAYMENT_REVIEW"].includes(record.state)) return c.json({ error: "ORDER_NOT_ACCEPTING_RECEIPT" }, 409);
  const existingReceipt = await c.env.DB.prepare("SELECT r2_object_key, sha256 FROM payment_receipts WHERE provider_media_id=? AND payment_id=? AND order_id=?").bind(body.mediaId, body.paymentId, body.orderId).first<{ r2_object_key: string; sha256: string }>();
  if (existingReceipt) return c.json({ ok: true, alreadyAssociated: true, reviewState: "REVIEW", receiptKey: existingReceipt.r2_object_key, sha256: existingReceipt.sha256 });
  try {
    const media = await whatsappProvider(c.env).downloadMedia(body.mediaId);
    const stored = await storeReceipt(c.env.RECEIPTS, record.order_number, media);
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO payment_receipts (id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), body.paymentId, body.orderId, media.mediaId, stored.objectKey, stored.sha256, media.mimeType, media.size, now, now),
      c.env.DB.prepare("UPDATE payments SET review_state='REVIEW', submitted_at=?, updated_at=? WHERE id=? AND review_state IN ('PENDING','REJECTED')").bind(now, now, body.paymentId),
      c.env.DB.prepare("UPDATE orders SET state='PAYMENT_REVIEW', updated_at=? WHERE id=? AND state IN ('PAYMENT_PENDING','RECEIPT_SUBMITTED')").bind(now, body.orderId),
      c.env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "RECEIPT_ASSOCIATED", "CUSTOMER", "PAYMENT", body.paymentId, crypto.randomUUID(), JSON.stringify({ orderId: body.orderId, objectKey: stored.objectKey, sha256: stored.sha256 }), now)
    ]);
    return c.json({ ok: true, reviewState: "REVIEW", receiptKey: stored.objectKey });
  } catch (error) {
    if (isD1QuotaError(error)) return c.json({ error: "D1_QUOTA_EXHAUSTED", message: "D1 is temporarily unavailable. No receipt or payment confirmation was reported; retry after the quota reset." }, 503);
    return c.json({ error: error instanceof Error ? error.message : "RECEIPT_INGEST_FAILED" }, 400);
  }
});

type ClearerReceiptReasonCode = "TEST_IMAGE_NOT_PAYMENT_PROOF" | "INSUFFICIENT_OR_UNCLEAR_RECEIPT";
function clearerReceiptText(orderNumber: string, locale: "en" | "ur", reasonCode: ClearerReceiptReasonCode): string {
  if (locale === "ur") return reasonCode === "TEST_IMAGE_NOT_PAYMENT_PROOF"
    ? `آپ نے آرڈر ${orderNumber} کے لیے جو تصویر بھیجی ہے وہ ٹیسٹ تصویر ہے، ادائیگی کا ثبوت نہیں۔ کوئی ادائیگی تصدیق شدہ نہیں ہے۔ اگر آپ نے ادائیگی کی ہے تو براہِ کرم اس آرڈر کی واضح اور اصل رسید اپ لوڈ کریں۔ آپ کی ادائیگی ایڈمن کے جائزے میں رہے گی۔`
    : `آرڈر ${orderNumber} کی بھیجی گئی تصویر واضح نہیں ہے۔ براہِ کرم درست آرڈر کی واضح رسید دوبارہ اپ لوڈ کریں۔ آپ کی ادائیگی ایڈمن کے جائزے میں ہے۔`;
  return reasonCode === "TEST_IMAGE_NOT_PAYMENT_PROOF"
    ? `The image you sent for order ${orderNumber} is a test image, not payment proof. No payment has been confirmed. If you have paid, please upload a clear genuine receipt for this order. Your payment remains under Admin review.`
    : `The image submitted for order ${orderNumber} is unclear. Please upload a clear receipt for the correct order. Your payment remains under Admin review.`;
}

async function suppressOrderIntentStage(env: Env["Bindings"], message: Message<{kind:string;idempotencyKey:string;entityId:string;schemaVersion:1}>, attempt: number, intentId: string | undefined, stageMinutes: number | undefined, reason: string): Promise<void> {
  const now=new Date().toISOString();
  const unknown=reason==="META_MESSAGE_ACCEPTANCE_UNKNOWN"||reason==="RECOVERY_RESUME_STALE_SENDING_UNKNOWN_ACCEPTANCE";
  const statements=[
    env.DB.prepare("UPDATE outbox_jobs SET status=?,attempts=?,last_error=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER','UNKNOWN_ACCEPTANCE')").bind(unknown?"UNKNOWN_ACCEPTANCE":"QUARANTINED_ORDER_INTENT_STAGE",attempt,reason,now,message.body.idempotencyKey),
    ...(intentId&&stageMinutes&&(stageMinutes!==20||await orderIntentSchema0061(env.DB))?[env.DB.prepare(`UPDATE ${stageTable(stageMinutes)} SET status=?,last_error=?,updated_at=? WHERE intent_id=? AND stage_minutes=? AND status IN ('PENDING','QUEUED','SENDING')`).bind(unknown?"UNKNOWN_ACCEPTANCE":"SUPPRESSED",reason,now,intentId,stageMinutes)]:[]),
    env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"ORDER_INTENT_STAGE_SUPPRESSED","SYSTEM","ORDER",message.body.entityId,crypto.randomUUID(),JSON.stringify({reason,stageMinutes:stageMinutes??null}),now)
  ];
  await env.DB.batch(statements);
  message.ack();
}

async function handleOrderIntentStageMessage(message: Message<{kind:string;idempotencyKey:string;entityId:string;schemaVersion:1}>, env: Env["Bindings"], attempt: number): Promise<void> {
  const stored=await env.DB.prepare("SELECT payload_json,status FROM outbox_jobs WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{payload_json:string;status:string}>();
  let payload:{intentId?:string;stageMinutes?:number;workflowVersion?:string;locale?:string|null;outcome?:string}|undefined;
  try{payload=stored?JSON.parse(stored.payload_json) as typeof payload:undefined;}catch{payload=undefined;}
  const intentId=payload?.intentId;
  const stageMinutes=Number(payload?.stageMinutes);
   if(!stored||!intentId||payload?.workflowVersion!==ORDER_INTENT_VERSION||![10,20,25,30].includes(stageMinutes)||stored.status!=='QUEUED'){
     await suppressOrderIntentStage(env,message,attempt,intentId,Number.isFinite(stageMinutes)?stageMinutes:undefined,"ORDER_INTENT_STAGE_PAYLOAD_INVALID");return;
   }
   if(env.ORDER_INTENT_AUTOMATION_ENABLED!=="true"){
     await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"ORDER_INTENT_AUTOMATION_DISABLED");return;
   }
  const now=new Date(),nowIso=now.toISOString();
  if(stageMinutes===20&&!await orderIntentSchema0061(env.DB)){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"ORDER_INTENT_STAGE_PAYLOAD_INVALID");return;}
  const allStages=await allStagesSource(env.DB);
   const current=await env.DB.prepare(`SELECT i.intent_id,i.state AS intent_state,i.deadline_at,i.presented_at,pref.locale,
      (SELECT t10.due_at FROM order_confirmation_intent_stages t10 WHERE t10.intent_id=i.intent_id AND t10.stage_minutes=10) AS t10_due_at,
      (SELECT MIN(n.due_at) FROM ${allStages} n WHERE n.intent_id=i.intent_id AND n.stage_minutes>s.stage_minutes AND n.stage_minutes<30) AS t25_due_at,
       s.status AS stage_status,s.due_at,o.id AS order_id,o.order_number,o.state AS order_state,o.payment_status,o.archived_at,i.cod_enabled,
       p.review_state,p.submitted_at,p.customer_transaction_reference,COALESCE(c.wa_id,wc.wa_id) AS wa_id,wc.state AS chat_state,wc.state_data,wc.last_inbound_message_id,wc.last_inbound_at,
      i.advance_total_pkr,i.cod_total_pkr,
      EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AS has_receipt,
      EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS has_cod,
      EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs x WHERE x.wa_id=COALESCE(c.wa_id,wc.wa_id) OR x.customer_id=c.id) AS opted_out
    FROM order_intents_priced i JOIN ${stageTable(stageMinutes)} s ON s.intent_id=i.intent_id
       JOIN orders o ON o.id=i.order_id JOIN payments p ON p.order_id=o.id JOIN customers c ON c.id=o.customer_id
       LEFT JOIN order_confirmation_intent_preferences pref ON pref.intent_id=i.intent_id
       JOIN whatsapp_conversations wc ON wc.id=i.conversation_id
    WHERE i.intent_id=? AND s.stage_minutes=? AND s.idempotency_key=? AND o.id=?`).bind(intentId,stageMinutes,message.body.idempotencyKey,message.body.entityId)
     .first<{intent_id:string;intent_state:string;deadline_at:string|null;presented_at:string|null;locale:string|null;t10_due_at:string|null;t25_due_at:string|null;stage_status:string;due_at:string;order_id:string;order_number:string;order_state:string;payment_status:string;archived_at:string|null;cod_enabled:number;review_state:string;submitted_at:string|null;customer_transaction_reference:string|null;wa_id:string|null;state_data:string|null;chat_state:string;advance_total_pkr:number;cod_total_pkr:number|null;last_inbound_message_id:string|null;last_inbound_at:string|null;has_receipt:number;has_cod:number;opted_out:number}>();
  if(!current||current.stage_status!=="QUEUED"||!current.wa_id||!/^\d{7,20}$/.test(current.wa_id)||!current.last_inbound_message_id){
    // Task097: the reason names which check failed (no identifiers), so a recurrence is diagnosable.
    const detail=!current?"ROW_MISSING":current.stage_status!=="QUEUED"?"STAGE_NOT_QUEUED":!current.wa_id?"NO_WA_ID":!/^\d{7,20}$/.test(current.wa_id)?"WA_ID_FORMAT":"NO_INBOUND_REFERENCE";
    await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,`ORDER_INTENT_RECIPIENT_UNAVAILABLE:${detail}`);return;}
  if(current.opted_out){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"WHATSAPP_OPTED_OUT");return;}
  if(await humanOwned(env,current.wa_id,nowIso)){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"COEX_HUMAN_OWNED_NO_BOT_REPLY");return;}
   if(!isInsideWhatsAppServiceWindow(current.last_inbound_at,now.getTime())){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"WHATSAPP_SERVICE_WINDOW_CLOSED");return;}
   const presentedAt=Date.parse(current.presented_at??"");
   const deadlineAt=Date.parse(current.deadline_at??"");
   const stageDueAt=Date.parse(current.due_at);
   const t25DueAt=Date.parse(current.t25_due_at??"");
   const timelineValid=Number.isFinite(presentedAt)&&deadlineAt===presentedAt+30*60_000&&stageDueAt===presentedAt+stageMinutes*60_000&&(stageMinutes===10?[20,25].some((next)=>t25DueAt===presentedAt+next*60_000):stageMinutes!==20||t25DueAt===presentedAt+25*60_000);
   if(!timelineValid){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"ORDER_INTENT_STAGE_TIMESTAMP_MISMATCH");return;}
   const fallbackNotice=stageMinutes===30&&payload.outcome==="COD_FALLBACK";
   if(fallbackNotice){
    const conversion=await env.DB.prepare("SELECT cod_total_pkr FROM order_intent_cod_conversions_all WHERE intent_id=? AND order_id=?").bind(intentId,current.order_id).first<{cod_total_pkr:number}>();
    if(!conversion||current.intent_state!=="CONFIRMED_COD"||current.order_state!=="COD_PENDING"||current.payment_status!=="COD_PENDING"||current.archived_at){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"COD_FALLBACK_NOT_COMMITTED");return;}
  }else if(stageMinutes===30){
    if(current.intent_state!=="EXPIRED"||current.order_state!=="EXPIRED"){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"ORDER_INTENT_EXPIRY_NOT_COMMITTED");return;}
  }else{
     const deadline=deadlineAt;
    const due=Date.parse(current.due_at);
     const stale=!Number.isFinite(deadline)||now.getTime()>=deadline||(stageMinutes!==25&&current.t25_due_at!==null&&now.getTime()>=Date.parse(current.t25_due_at));
     const unresolved=["AWAITING_DECISION","ADVANCE_PENDING","COD_CONFIRM_PENDING"].includes(current.intent_state)&&["DETAILS_COMPLETED","PAYMENT_PENDING"].includes(current.order_state)&&current.payment_status==="PENDING"&&!current.archived_at&&current.review_state!=="REVIEW"&&!current.submitted_at&&!current.customer_transaction_reference&&!current.has_receipt&&!current.has_cod;
    if(stale||!unresolved){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,stale?"ORDER_INTENT_STAGE_STALE":"ORDER_INTENT_NO_LONGER_UNRESOLVED");return;}
  }
   if((current.locale!=="en"&&current.locale!=="ur")||payload.locale!==current.locale){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"ORDER_INTENT_LOCALE_UNVERIFIED");return;}
   if(env.ORDER_INTENT_REMINDERS_ENABLED==="false"){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"ORDER_INTENT_REMINDERS_DISABLED");return;}
   const locale=current.locale;
   const remaining=stageMinutes===30?undefined:formatIntentRemainingTime(current.deadline_at??"",now,locale);
   if(stageMinutes!==30&&!remaining){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"ORDER_INTENT_STAGE_STALE");return;}
   const codTotal=Number(current.cod_enabled)===1&&current.cod_total_pkr!==null?Number(current.cod_total_pkr):undefined;
   // Task087: a compact status line (time left, both amounts) and, where the customer authorized it, the fallback.
   const fallbackAuthorized=stageMinutes!==30&&codTotal!==undefined&&await orderIntentSchema0061(env.DB)&&Boolean(await env.DB.prepare("SELECT 1 AS yes FROM order_intent_cod_authorizations_all WHERE intent_id=? AND order_id=?").bind(intentId,current.order_id).first());
   const consentOffered=(stageMinutes===10||stageMinutes===20)&&codTotal!==undefined&&env.ORDER_INTENT_COD_FALLBACK_ENABLED==="true"&&!fallbackAuthorized&&await orderIntentSchema0061(env.DB);
   const text=fallbackNotice?orderIntentCodFallbackConfirmedText(current.order_number,Number(current.cod_total_pkr),locale)
     :stageMinutes===30?orderIntentReminderText(30,locale,current.order_number)
     :[orderIntentReminderText(stageMinutes as 10|20|25,locale,undefined,remaining??undefined),orderIntentStatusLine(locale,remaining??"",Number(current.advance_total_pkr),codTotal),...(fallbackAuthorized&&codTotal!==undefined?[stageMinutes===25?orderIntentFiveMinuteNotice(locale,codTotal):orderIntentFallbackNotice(locale,codTotal)]:[]),...(consentOffered&&codTotal!==undefined?[orderIntentConsentOffer(locale,codTotal,codTotal-Number(current.advance_total_pkr))]:[])].join("\n");
   const options={buttons:fallbackNotice?[]:stageMinutes===30?[orderIntentNewOrderButton(locale)]:[...orderIntentOptionRows(locale,Number(current.advance_total_pkr),Number(current.cod_enabled)===1&&current.cod_total_pkr!==null?Number(current.cod_total_pkr):undefined),...(consentOffered?[orderIntentConsentButton(locale)]:[])]};
   const consentDisclosure=consentOffered&&codTotal!==undefined?await codFallbackDisclosure(text,locale,Number(current.advance_total_pkr),codTotal,codTotal-Number(current.advance_total_pkr)):undefined;
   const provider=whatsappProvider(env,"meta");
   const sent=await sendConversationReply(env.DB,provider,current.wa_id,current.last_inbound_message_id,text,options,message.body.idempotencyKey,{orderId:current.order_id,kind:`ORDER_INTENT_T${stageMinutes}`,locale,proactive:true});
  if(!sent.sent){
    const outbound=await env.DB.prepare("SELECT status,last_error,updated_at FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{status:string;last_error:string|null;updated_at:string}>();
    if(outbound?.status==="SENDING"){
      if(Date.now()-Date.parse(outbound.updated_at)<5*60_000){message.retry({delaySeconds:60});return;}
      await env.DB.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='ORDER_INTENT_STALE_SENDING_UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status='SENDING' AND provider_message_id IS NULL").bind(new Date().toISOString(),message.body.idempotencyKey).run();
      await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,"RECOVERY_RESUME_STALE_SENDING_UNKNOWN_ACCEPTANCE");
      return;
    }
    if(!outbound||isTerminalOutboxStatus(outbound.status)||outbound.last_error==="WHATSAPP_SERVICE_WINDOW_CLOSED"){await suppressOrderIntentStage(env,message,attempt,intentId,stageMinutes,outbound?.last_error??"ORDER_INTENT_MESSAGE_SUPPRESSED");return;}
    await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error='ORDER_INTENT_MESSAGE_RETRY',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(attempt,new Date(now.getTime()+retryDelaySeconds(attempt)*1000).toISOString(),nowIso,message.body.idempotencyKey).run();
    message.retry({delaySeconds:retryDelaySeconds(attempt)});return;
  }
  // The reminder is now the newest message, so its buttons are the live ones. A chat that moved on is left alone.
  if(sent.messageId)await env.DB.prepare(`UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.currentPromptHash',?,'$.currentPromptActionIds',json(?),'$.currentPromptState',state,'$.currentPromptPresentedAt',?,'$.codFallbackDisclosure',COALESCE(json(?),json(json_extract(state_data,'$.codFallbackDisclosure')))),updated_at=?
    WHERE wa_id=? AND state=? AND state_data=?`).bind(await hashSourceEvidence(sent.messageId),JSON.stringify(options.buttons.map(({id})=>id)),nowIso,consentDisclosure?JSON.stringify(consentDisclosure):null,nowIso,current.wa_id,current.chat_state,current.state_data).run();
  await env.DB.batch([
    env.DB.prepare("UPDATE outbox_jobs SET status='SENT',attempts=?,last_error=NULL,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER')").bind(attempt,nowIso,message.body.idempotencyKey),
    env.DB.prepare(`UPDATE ${stageTable(stageMinutes)} SET status='SENT',last_error=NULL,updated_at=? WHERE intent_id=? AND stage_minutes=? AND status='QUEUED'`).bind(nowIso,intentId,stageMinutes)
  ]);
   message.ack();
}

async function handlePaymentConfirmedMessage(message: Message<{kind:string;idempotencyKey:string;entityId:string;schemaVersion:1}>, env: Env["Bindings"], attempt: number): Promise<void> {
  const now=new Date();
  const nowIso=now.toISOString();
  const suppress=async(reason:string)=>{
    await env.DB.batch([
      env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER')").bind(attempt,reason,nowIso,message.body.idempotencyKey),
      env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"PAYMENT_CONFIRMATION_SUPPRESSED","SYSTEM","PAYMENT",message.body.entityId,crypto.randomUUID(),JSON.stringify({reason}),nowIso)
    ]);
    message.ack();
  };
  try{
    const stored=await env.DB.prepare("SELECT payload_json,status FROM outbox_jobs WHERE idempotency_key=? AND kind='WHATSAPP_PAYMENT_CONFIRMED'").bind(message.body.idempotencyKey).first<{payload_json:string;status:string}>();
    if(!stored||isTerminalOutboxStatus(stored.status)){message.ack();return;}
    let payload:{paymentId?:string;orderId?:string;orderNumber?:string;amountPkr?:number;locale?:string};
    try{payload=JSON.parse(stored.payload_json) as typeof payload;}catch{await suppress("PAYMENT_CONFIRMATION_PAYLOAD_INVALID");return;}
    if(payload.orderId!==message.body.entityId||!payload.paymentId||!payload.orderNumber||!Number.isSafeInteger(payload.amountPkr)||!(payload.locale==="en"||payload.locale==="ur")) {await suppress("PAYMENT_CONFIRMATION_PAYLOAD_INVALID");return;}
    const current=await env.DB.prepare(`SELECT o.id AS order_id,o.order_number,o.state,o.payment_status,o.total_payable,o.archived_at,
        p.id AS payment_id,p.method,p.review_state,p.expected_amount,p.approved_amount,p.approved_at,
        c.id AS customer_id,c.wa_id,wc.last_inbound_message_id,wc.last_inbound_at,
        EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'') AS has_receipt,
        EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS has_cod,
        EXISTS(SELECT 1 FROM audit_log a WHERE a.action='PAYMENT_APPROVED' AND a.entity_type='PAYMENT' AND a.entity_id=p.id) AS has_approval_audit
      FROM orders o JOIN payments p ON p.order_id=o.id JOIN customers c ON c.id=o.customer_id LEFT JOIN whatsapp_conversations wc ON wc.wa_id=c.wa_id
      WHERE o.id=? AND p.id=?`).bind(payload.orderId,payload.paymentId).first<{order_id:string;order_number:string;state:string;payment_status:string;total_payable:number;archived_at:string|null;payment_id:string;method:string|null;review_state:string;expected_amount:number;approved_amount:number|null;approved_at:string|null;customer_id:string;wa_id:string|null;last_inbound_message_id:string|null;last_inbound_at:string|null;has_receipt:number;has_cod:number;has_approval_audit:number}>();
    if(!current||current.archived_at||current.order_number!==payload.orderNumber||current.state!=="PAID"||current.payment_status!=="PAID"||current.review_state!=="APPROVED"||current.approved_amount!==current.expected_amount||current.expected_amount!==current.total_payable||current.approved_amount!==payload.amountPkr||!current.approved_at||!current.has_receipt||current.has_cod||!current.has_approval_audit){await suppress("PAYMENT_CONFIRMATION_STATE_NOT_VERIFIED");return;}
    if(!current.wa_id||!/^\d{7,20}$/.test(current.wa_id)||!current.last_inbound_message_id){await suppress("PAYMENT_CONFIRMATION_RECIPIENT_UNVERIFIED");return;}
    const text=paymentReceivedText(Number(current.approved_amount),current.order_number,payload.locale);
    const buttons=[{id:"CHECK_ORDER",title:payload.locale==="ur"?"آرڈر دیکھیں":"View Order"}];
     const provider=whatsappProvider(env,"meta");
    const sent=await sendConversationReply(env.DB,provider,current.wa_id,current.last_inbound_message_id,text,{buttons},message.body.idempotencyKey,{orderId:current.order_id,customerId:current.customer_id,kind:"PAYMENT_RECEIVED",locale:payload.locale,proactive:true});
    if(sent.sent){await env.DB.prepare("UPDATE outbox_jobs SET status='SENT',attempts=?,last_error=NULL,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER')").bind(attempt,new Date().toISOString(),message.body.idempotencyKey).run();message.ack();return;}
    const outbound=await env.DB.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{status:string;last_error:string|null}>();
     if(!outbound||isTerminalOutboxStatus(outbound.status)||["SKIPPED","PERMANENT_FAILURE"].includes(outbound.status)||outbound.last_error==="WHATSAPP_SERVICE_WINDOW_CLOSED"||outbound.last_error?.startsWith("FREE_MESSAGE_BLOCKED:")){await suppress(outbound?.last_error??"PAYMENT_CONFIRMATION_SUPPRESSED");return;}
    if(attempt>=5){await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER',attempts=?,last_error='PAYMENT_CONFIRMATION_RETRIES_EXHAUSTED',updated_at=? WHERE idempotency_key=?").bind(attempt,new Date().toISOString(),message.body.idempotencyKey).run();message.ack();return;}
    await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error='PAYMENT_CONFIRMATION_RETRY',available_at=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','QUEUED','RETRY')").bind(attempt,new Date(Date.now()+retryDelaySeconds(attempt)*1000).toISOString(),new Date().toISOString(),message.body.idempotencyKey).run();
    message.retry({delaySeconds:retryDelaySeconds(attempt)});
  }catch(error){
    const safe=error instanceof Error?error.message.slice(0,120):"PAYMENT_CONFIRMATION_FAILED";
    try{
      const outbound=await env.DB.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{status:string;last_error:string|null}>();
      if(outbound?.status==="UNKNOWN_ACCEPTANCE"){
        await env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',attempts=?,last_error='META_MESSAGE_ACCEPTANCE_UNKNOWN',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER')").bind(attempt,new Date().toISOString(),message.body.idempotencyKey).run();
        message.ack();return;
      }
      if(outbound?.status==="PERMANENT_FAILURE"){
        await env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER')").bind(attempt,outbound.last_error??safe,new Date().toISOString(),message.body.idempotencyKey).run();
        message.ack();return;
      }
    }catch{/* Retain the durable queue retry when delivery state cannot be inspected. */}
    if(attempt>=5){await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=?").bind(attempt,safe,new Date().toISOString(),message.body.idempotencyKey).run();message.ack();return;}
    await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error=?,available_at=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','QUEUED','RETRY')").bind(attempt,safe,new Date(Date.now()+retryDelaySeconds(attempt)*1000).toISOString(),new Date().toISOString(),message.body.idempotencyKey).run();
    message.retry({delaySeconds:retryDelaySeconds(attempt)});
  }
}

// GFS-WA-UNIFIED-ORDER-FLOW-001: the coexistence app's own webhook. Its secret is verified, only automation leads are
// passed on, and the same handler then runs with that number as the sender.
app.get("/webhooks/whatsapp-coex", (c) => {
  if (!c.env.COEX_PHONE_NUMBER_ID || !c.env.COEX_VERIFY_TOKEN) return c.json({ error: "NOT_FOUND" }, 404);
  const challenge = whatsappProvider(coexEnvironment(c.env)).verifyWebhook(c.req.query("hub.challenge") ?? "", c.req.query("hub.verify_token") ?? "", c.env.COEX_VERIFY_TOKEN);
  return challenge === null ? c.text("Forbidden", 403) : c.text(challenge);
});

app.post("/webhooks/whatsapp-coex", async (c) => {
  const phoneNumberId = c.env.COEX_PHONE_NUMBER_ID, secret = c.env.COEX_APP_SECRET;
  if (!phoneNumberId || !secret || !c.env.COEX_ACCESS_TOKEN || !c.env.DB || isRecoveryMode(c.env)) return c.json({ error: "COEX_UNAVAILABLE" }, 503);
  const env = coexEnvironment(c.env), raw = await c.req.arrayBuffer();
  if (!(await whatsappProvider(env, "meta", true).validateSignature(raw, c.req.header("x-hub-signature-256") ?? null, secret))) return c.text("Forbidden", 403);
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { return c.json({ error: "INVALID_WEBHOOK_JSON" }, 400); }
  const ids = ((payload as { entry?: Array<{ changes?: Array<{ value?: { metadata?: { phone_number_id?: unknown } } }> }> }).entry ?? []).flatMap((entry) => (entry.changes ?? []).map((change) => change.value?.metadata?.phone_number_id));
  if (ids.some((id) => id !== undefined && String(id) !== phoneNumberId)) return c.json({ error: "WHATSAPP_PHONE_NUMBER_MISMATCH" }, 403);
  const list = (value: string | undefined) => (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  const admitted = await admitCoexistencePayload(c.env.DB, payload, {
    allowed: new Set(list(c.env.COEX_TEST_CONTACTS).map((value) => value.replace(/\D/g, ""))), publicLeads: c.env.COEX_PUBLIC_LEADS === "true",
    keywords: list(c.env.COEX_START_KEYWORDS).map((word) => word.toLowerCase()), adSourceIds: list(c.env.COEX_ALLOWED_AD_SOURCE_IDS)
  }) as { entry: unknown[] };
  if (!admitted.entry.length) return c.json({ accepted: true, ignored: "COEX_NOT_AN_AUTOMATION_LEAD" });
  const body = JSON.stringify(admitted);
  const headers = new Headers({ "content-type": "application/json", "x-hub-signature-256": await signRecoveryWebhook(new TextEncoder().encode(body).buffer as ArrayBuffer, secret) });
  return app.fetch(new Request(new URL("/webhooks/whatsapp", c.req.url), { method: "POST", headers, body }), env, c.executionCtx);
});

app.all("*", (c) => c.json({ error: "NOT_FOUND" }, 404));

// REPLY_WATCHDOG is on unless set to "false". Every 5 minutes (D1 row quota); the opt-in quality log runs once a day, retried hourly.
// Reports Click-to-WhatsApp order stages to Meta. Both modes are opt-in; a failure here never affects replies.
async function reportCapi(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  if (env.RECOVERY_MODE === "true") return;
  const dryRun = env.META_CAPI_DRY_RUN === "true";
  const live = env.META_CAPI_ENABLED === "true" && new Date(scheduledTime).getUTCMinutes() === 10;
  if (!dryRun && !live) return;
  try {
    const now = new Date(scheduledTime);
    const phoneMatchPageId = env.META_PAGE_ID;
    if (dryRun) await runCapiDryRun(env.DB, env.META_WABA_ID ?? "", now);
    if (live) {
      // Order tokens: the second number's own, then the shared ones; the first that Meta accepts wins.
      await provisionCoexDataset(env.DB, env.META_COEX_WABA_ID, [env.META_COEX_CAPI_TOKEN, env.COEX_ACCESS_TOKEN, env.META_CAPI_TOKEN], now);
      const outcome = await sendCapiEvents(env.DB, { enabled: true, dryRun, token: env.META_CAPI_TOKEN, datasetId: env.META_DATASET_ID, wabaId: env.META_WABA_ID, coexWabaId: env.META_COEX_WABA_ID, coexToken: env.META_COEX_CAPI_TOKEN, startAt: env.META_CAPI_START_AT, testEventCode: env.META_CAPI_TEST_EVENT_CODE, maxPerRun: Number(env.META_CAPI_MAX_PER_RUN), maxPerHour: Number(env.META_CAPI_MAX_PER_HOUR), phoneMatchPageId }, now);
      // eslint-disable-next-line no-console
      if (outcome.sent || outcome.failed || outcome.unknown) console.log(JSON.stringify({ capi: outcome }));
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("capi_report_failed", error instanceof Error ? error.message : "UNKNOWN");
  }
}

// Month-to-date pricing per number for the free allowance. A failure is stored and blocks that number.
async function meterFreeService(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  if (!env.DB || isRecoveryMode(env) || env.META_PROVIDER_ENABLED !== "true") return;
  try { await refreshFreeServiceMeters(env.DB, env, new Date(scheduledTime)); }
  // eslint-disable-next-line no-console -- a failed read must be visible; no customer data
  catch { console.error("FREE_SERVICE_METER_FAILED"); }
}

// Meta's month-to-date free and paid message counts. Read-only, at most once an hour.
async function snapshotPricing(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  const now = new Date(scheduledTime);
  if (!env.DB || isRecoveryMode(env) || env.META_PROVIDER_ENABLED !== "true" || now.getUTCMinutes() % 10 !== 7) return;
  try { await recordPricingSnapshot(env.DB, { accessToken: env.META_ACCESS_TOKEN, wabaId: env.META_WABA_ID, graphVersion: env.META_GRAPH_VERSION ?? "v26.0" }, now); }
  // eslint-disable-next-line no-console -- a failed read must be visible; no customer data
  catch { console.error("PRICING_SNAPSHOT_FAILED"); }
}

async function watchReplies(env: Env["Bindings"], scheduledTime: number): Promise<void> {
  const now = new Date(scheduledTime);
  if (env.REPLY_WATCHDOG === "false" || !env.DB || now.getUTCMinutes() % 5 !== 0) return;
  try {
    // eslint-disable-next-line no-console -- a failed check must be visible; no customer data
    await runStalledReplyWatch(env.DB, now).catch(() => console.error("STALLED_REPLY_WATCH_FAILED"));
    await runReplyWatchdog(env.DB, { now, alertWaId: env.REPLY_WATCHDOG_ALERT_WA_ID, send: (to, body) => whatsappProvider(env).sendText(to, body) });
    // Recovery mode makes no Graph calls. The owner alert is sent only when its recipient secret is set.
    if (now.getUTCMinutes() === 0 && env.WHATSAPP_QUALITY_LOG === "true" && !isRecoveryMode(env) && env.META_PROVIDER_ENABLED === "true") {
      await recordDailyPhoneQuality(env.DB, { accessToken: env.META_ACCESS_TOKEN, phoneNumberId: env.META_PHONE_NUMBER_ID, graphVersion: env.META_GRAPH_VERSION ?? "v26.0" }, now);
    }
  } catch {
    // eslint-disable-next-line no-console -- the watchdog must never stop the rest of the scheduled run
    console.error("REPLY_WATCHDOG_FAILED");
  }
}

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env["Bindings"], ctx?: ExecutionContext): Promise<void> {
    configureCtwaAttribution(env.CTWA_ATTRIBUTION_CAPTURE);
    configureFlowV2(env.FLOW_V2);
    configureFreeService(env);
    if (env.WHATSAPP_TEST_MODE === "true" || env.DEPLOYMENT_STATE === "ISOLATED_WHATSAPP_TEST") return;
    // Before the recovery-mode exit: silence during recovery is exactly what must be reported.
    await watchReplies(env, controller.scheduledTime);
    await snapshotPricing(env, controller.scheduledTime);
    await meterFreeService(env, controller.scheduledTime);
    await reportCapi(env, controller.scheduledTime);
    if (isRecoveryMode(env)) {
      if (env.DB && env.RECEIPTS) {
        await repairPendingRecoveryPayloadStores(env.DB,env.RECEIPTS);
        await replayRecoveryPayloads(env.DB, env.RECEIPTS);
      }
      return;
    }
    if(!(await recoveryAccountingAvailable(env.DB)))return;
    // eslint-disable-next-line no-console -- a failed run must be visible; no customer data
    await recoverQueuedReplies(env, controller.scheduledTime).catch(() => console.error("REPLY_RECOVERY_FAILED"));
    // eslint-disable-next-line no-console -- a failed run must be visible; no customer data
    await flushHeldReplies(env, controller.scheduledTime).catch(() => console.error("HELD_REPLY_FLUSH_FAILED"));
    // eslint-disable-next-line no-console -- a failed run must be visible; no customer data
    await smartReminderPass(env, controller.scheduledTime).catch(() => console.error("SMART_REMINDER_RUN_FAILED"));
    // eslint-disable-next-line no-console -- must be visible; no customer data
    await voiceTimerPass(env, controller.scheduledTime).catch(() => console.error("VOICE_REMINDER_RUN_FAILED"));
    // eslint-disable-next-line no-console -- must be visible; no customer data
    if (env.DB) await maintainResponseBank(env.DB, new Date(controller.scheduledTime)).catch((error: unknown) => { if (!/no such table/i.test(String(error))) console.error("RESPONSE_BANK_MAINTENANCE_FAILED"); });
    const remindersEnabled = env.PAYMENT_REMINDERS_V2_ENABLED === "true" && env.PAYMENT_AUTOMATION_V2_ENABLED === "true";
    const recoveryEnabled = env.PAYMENT_CHOICE_RECOVERY_ENABLED === "true";
     const orderIntentAutomationEnabled = env.ORDER_INTENT_AUTOMATION_ENABLED === "true";
    const now = new Date(controller.scheduledTime).toISOString();
    const stale = new Date(Date.parse(now) - 5 * 60_000).toISOString();
      const intentNow=new Date(controller.scheduledTime);
       await anchorUndeliveredOrderIntents(env.DB,intentNow);
       await expireDueOrderIntents(env.DB,intentNow,{codFallbackEnabled:env.ORDER_INTENT_COD_FALLBACK_ENABLED==="true"});
       await quarantinePendingCapiOutbox(env.DB,now);
       if(env.TRACKING_AUTO_ALLOCATION_ENABLED==="true"&&env.TRACKING_AUTO_ALLOCATION_FROM){
         // An internal reference only: no postal booking, no customer message.
         try{await allocatePendingTrackingReferences(env.DB,{fromIso:env.TRACKING_AUTO_ALLOCATION_FROM,actor:"SYSTEM:AUTO_ALLOCATION",now:intentNow});}
         // eslint-disable-next-line no-console -- a failed run must be visible; no customer data
         catch{console.error("TRACKING_AUTO_ALLOCATION_FAILED");}
       }
       if(env.ORDER_FULFILLMENT_AUTOMATION_ENABLED==="true"&&env.RECEIPTS&&env.TRACKING_AUTO_ALLOCATION_FROM&&env.LABEL_SENDER){
         // A label or notice failure never touches payment, COD or the article number.
         try{
           await prepareLabelRenderer((await import("@resvg/resvg-wasm/index_bg.wasm")).default as unknown as WebAssembly.Module);
           const fulfilled=await runOrderFulfillment(env.DB,env.RECEIPTS,whatsappProvider(env),{useChat:orderChat(env),from:env.TRACKING_AUTO_ALLOCATION_FROM,sender:env.LABEL_SENDER,noticeFrom:env.ORDER_FULFILLMENT_NOTICE_FROM,now:intentNow});
           // eslint-disable-next-line no-console -- counts only
           if(fulfilled.failed||fulfilled.retry)console.error("ORDER_FULFILLMENT_ATTENTION",fulfilled.failed,fulfilled.retry);
           await purgeDeliveredLabels(env.DB,env.RECEIPTS,{now:intentNow});
         }
         // eslint-disable-next-line no-console -- a failed run must be visible; no customer data
         catch{console.error("ORDER_FULFILLMENT_RUN_FAILED");}
       }
       // Postal scheduler: enroll assigned live-series articles (no receipt upload). Retrieval from the Pakistan Post site stays
       // off unless a recorded written authorization reference is configured; with none, nothing is requested.
       try{
         await enrollPostalShipments(env.DB,{now:intentNow});
         if(env.POSTAL_PROVIDER_AUTHORIZATION_REF?.trim())await syncDuePostalShipments(env.DB,pakistanPostProvider(env.POSTAL_PROVIDER_AUTHORIZATION_REF,fetch),{now:intentNow});
       }
       // eslint-disable-next-line no-console -- a failed run must be visible; no customer data
       catch{console.error("POSTAL_SCHEDULER_FAILED");}
       if(env.SHIPMENT_NOTIFICATIONS_ENABLED==="true"&&env.RECEIPTS){
         try{
           const notices=await runShipmentNotifications(env.DB,env.RECEIPTS,whatsappProvider(env),intentNow,{useChat:orderChat(env),templatesEnabled:env.SHIPMENT_TEMPLATES_ENABLED==="true",calendar:holidayCalendar(env.DELIVERY_HOLIDAYS,env.DELIVERY_CALENDAR_THROUGH)});
           // eslint-disable-next-line no-console -- an unsent or uncertain notice must be visible; counts only
           if(notices.unknown||notices.failedBeforeSend)console.error("SHIPMENT_NOTICE_NOT_CONFIRMED",notices.unknown,notices.failedBeforeSend);
         }
         // eslint-disable-next-line no-console -- a failed run must be visible; no customer data
         catch{console.error("SHIPMENT_NOTIFICATION_RUN_FAILED");}
       }
        if (env.RECEIPTS) {
          await repairPendingRecoveryPayloadStores(env.DB,env.RECEIPTS);
          await replayRecoveryPayloads(env.DB,env.RECEIPTS);
          if(env.RECOVERY_RESUME_AUTOMATION_ENABLED==="true")await resumeRecoveredPayloads(env.DB,env.RECEIPTS,env,controller,ctx ?? ({waitUntil:()=>{},passThroughOnException:()=>{}} as unknown as ExecutionContext));
        }
       await dispatchPendingPaymentInstructions(env.DB,env.EVENTS,now,stale);
      if(orderIntentAutomationEnabled){
      // Owner (GFS-FLOW-FINAL-LAUNCH): no unsolicited reminders when switched off; expiry review is unchanged.
      if(env.ORDER_INTENT_REMINDERS_ENABLED!=="false")await queueDueOrderIntentReminders(env.DB,intentNow);
      const intentJobs=await env.DB.prepare(`SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_ORDER_INTENT_STAGE'
        AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?)) ORDER BY available_at,id LIMIT 100`).bind(now,stale).all<{idempotency_key:string;entity_id:string}>();
     for(const job of intentJobs.results??[]){
       const claimed=await env.DB.prepare(`UPDATE outbox_jobs SET status='QUEUED',updated_at=? WHERE idempotency_key=?
         AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))`).bind(now,job.idempotency_key,now,stale).run();
       if(Number(claimed.meta.changes)<1)continue;
       try{await env.EVENTS.send({kind:"WHATSAPP_ORDER_INTENT_STAGE",idempotencyKey:job.idempotency_key,entityId:job.entity_id,schemaVersion:1});}
        catch{await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_FAILED',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(new Date(Date.parse(now)+60_000).toISOString(),now,job.idempotency_key).run();}
      }
      }
     const paymentConfirmationJobs=await env.DB.prepare(`SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_PAYMENT_CONFIRMED'
        AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?)) ORDER BY available_at,id LIMIT 100`).bind(now,stale).all<{idempotency_key:string;entity_id:string}>();
      for(const job of paymentConfirmationJobs.results??[]){
        const claimed=await env.DB.prepare(`UPDATE outbox_jobs SET status='QUEUED',updated_at=? WHERE idempotency_key=?
          AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))`).bind(now,job.idempotency_key,now,stale).run();
        if(Number(claimed.meta.changes)<1)continue;
        try{await env.EVENTS.send({kind:"WHATSAPP_PAYMENT_CONFIRMED",idempotencyKey:job.idempotency_key,entityId:job.entity_id,schemaVersion:1});}
       catch{await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_FAILED',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(new Date(Date.parse(now)+60_000).toISOString(),now,job.idempotency_key).run();}
      }
      const initialLeadJobs=await env.DB.prepare(`SELECT idempotency_key,entity_id FROM outbox_jobs WHERE kind='WHATSAPP_INITIAL_LEAD_REPLY'
        AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?)) ORDER BY available_at,id LIMIT 100`).bind(now,stale).all<{idempotency_key:string;entity_id:string}>();
      for(const job of initialLeadJobs.results??[]){
        const claimed=await env.DB.prepare(`UPDATE outbox_jobs SET status='QUEUED',updated_at=? WHERE idempotency_key=?
          AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))`).bind(now,job.idempotency_key,now,stale).run();
        if(Number(claimed.meta.changes)<1)continue;
        try{await env.EVENTS.send({kind:"WHATSAPP_INITIAL_LEAD_REPLY",idempotencyKey:job.idempotency_key,entityId:job.entity_id,schemaVersion:1});}
        catch{await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_FAILED',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(new Date(Date.parse(now)+60_000).toISOString(),now,job.idempotency_key).run();}
      }
      const staleInitialReplies=await env.DB.prepare("SELECT idempotency_key,entity_id,payload_json FROM outbox_jobs WHERE kind='WHATSAPP_INITIAL_LEAD_REPLY' AND status='PROCESSING' AND updated_at<=? ORDER BY updated_at,id LIMIT 100").bind(stale).all<{idempotency_key:string;entity_id:string;payload_json:string}>();
      for(const job of staleInitialReplies.results??[]){
        const marked=await env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',last_error='INITIAL_REPLY_PROCESSING_STALE',updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_INITIAL_LEAD_REPLY' AND status='PROCESSING' AND updated_at<=?").bind(now,job.idempotency_key,stale).run();
        if(Number(marked.meta.changes)<1)continue;
        await env.DB.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='INITIAL_REPLY_PROCESSING_STALE',updated_at=? WHERE idempotency_key=? AND status='SENDING' AND provider_message_id IS NULL").bind(now,job.idempotency_key).run();
        let inboundId:string|undefined;
        try{inboundId=(JSON.parse(job.payload_json) as {inboundId?:string}).inboundId;}catch{/* Fall through to idempotency-key reconciliation. */}
        inboundId=inboundId??inboundIdFromInitialReplyKey(job.idempotency_key);
        if(inboundId)await recordInboundLeadOutcome(env.DB,inboundId,"UNRESOLVED_UNKNOWN_ACCEPTANCE","INITIAL_REPLY_PROCESSING_STALE");
        else await env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"STALE_INITIAL_REPLY_CONTEXT_UNAVAILABLE","SYSTEM","OUTBOX_JOB",job.entity_id,crypto.randomUUID(),JSON.stringify({reason:"INBOUND_ID_UNAVAILABLE"}),now).run();
      }
     // The five-stage reminder ledger is disabled in the current release. Do not
    // rescan its outbound history on every minute tick; recovery reconciliation
    // remains independent and is still run when its flag is enabled.
    if (remindersEnabled || recoveryEnabled) await syncPaymentReminderDeliveryStatuses(env.DB, { reminders: remindersEnabled, recovery: recoveryEnabled });
    if (remindersEnabled) {
      await enqueueDuePaymentV2Stages(env.DB, new Date(controller.scheduledTime), true);
    const jobs = await env.DB.prepare(`SELECT idempotency_key,entity_id FROM outbox_jobs
      WHERE kind='WHATSAPP_PAYMENT_REMINDER' AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))
      ORDER BY available_at,id LIMIT 100`).bind(now, stale).all<{ idempotency_key: string; entity_id: string }>();
    for (const job of jobs.results ?? []) {
      const claimed = await env.DB.prepare(`UPDATE outbox_jobs SET status='QUEUED',updated_at=?
        WHERE idempotency_key=? AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))`)
        .bind(now, job.idempotency_key, now, stale).run();
      if (Number(claimed.meta.changes) < 1) continue;
      try { await env.EVENTS.send({ kind: "WHATSAPP_PAYMENT_REMINDER", idempotencyKey: job.idempotency_key, entityId: job.entity_id, schemaVersion: 1 }); }
      catch { await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_FAILED',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(new Date(Date.parse(now) + 60_000).toISOString(), now, job.idempotency_key).run(); }
    }
    }
    if (recoveryEnabled) {
     await enqueueDuePaymentChoiceRecoveryStages(env.DB, new Date(controller.scheduledTime), true, env.PAYMENT_CHOICE_RECOVERY_START_AT, true);
      const recoveryJobs = await env.DB.prepare(`SELECT idempotency_key,entity_id FROM outbox_jobs
        WHERE kind='WHATSAPP_PAYMENT_CHOICE_RECOVERY' AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))
        ORDER BY available_at,id LIMIT 100`).bind(now, stale).all<{ idempotency_key: string; entity_id: string }>();
      for (const job of recoveryJobs.results ?? []) {
        const claimed = await env.DB.prepare(`UPDATE outbox_jobs SET status='QUEUED',updated_at=?
          WHERE idempotency_key=? AND ((status IN ('PENDING','RETRY') AND available_at<=?) OR (status='QUEUED' AND updated_at<=?))`)
          .bind(now, job.idempotency_key, now, stale).run();
        if (Number(claimed.meta.changes) < 1) continue;
        try { await env.EVENTS.send({ kind: "WHATSAPP_PAYMENT_CHOICE_RECOVERY", idempotencyKey: job.idempotency_key, entityId: job.entity_id, schemaVersion: 1 }); }
        catch { await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',last_error='QUEUE_DISPATCH_FAILED',available_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(new Date(Date.parse(now) + 60_000).toISOString(), now, job.idempotency_key).run(); }
      }
    }
  },
  async queue(batch: MessageBatch<{ kind: string; idempotencyKey: string; entityId: string; schemaVersion: 1 }>, env: Env["Bindings"]): Promise<void> {
    configureCtwaAttribution(env.CTWA_ATTRIBUTION_CAPTURE);
    configureFlowV2(env.FLOW_V2);
    configureFreeService(env);
    if (env.WHATSAPP_TEST_MODE === "true" || env.DEPLOYMENT_STATE === "ISOLATED_WHATSAPP_TEST") { for (const message of batch.messages) message.retry({ delaySeconds: 60 }); return; }
    for (const message of batch.messages) {
      if (isRecoveryMode(env)) {
        // Keep durable jobs/attempts intact, including unknown future kinds.
        // Queue retention/DLQ is an operator boundary, never an auto-replay.
        message.retry({ delaySeconds: 300 });
        continue;
      }
      try {
        if (!env.DB) { message.retry({ delaySeconds: 60 }); continue; }
        if(!(await recoveryAccountingAvailable(env.DB))){message.retry({delaySeconds:300});continue;}
        if (env.COEX_PHONE_NUMBER_ID && message.body.kind.startsWith("WHATSAPP_")) await useOrderChat(env.DB, message.body.entityId, channelIds(env));
        const job = await env.DB.prepare("SELECT status,attempts,created_at,updated_at,last_error,payload_json FROM outbox_jobs WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{ status:string;attempts:number;created_at:string;updated_at:string;last_error:string|null;payload_json:string }>();
        if (!job) {
          const orphanedAt = new Date().toISOString();
          await env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "QUEUE_ORPHANED_OUTBOX_MESSAGE", "SYSTEM", "OUTBOX_JOB", message.body.entityId, crypto.randomUUID(), JSON.stringify({ reason: "OUTBOX_ROW_MISSING", kind: message.body.kind }), orphanedAt).run();
          if(message.body.kind==="WHATSAPP_INITIAL_LEAD_REPLY"){
            const inboundId=inboundIdFromInitialReplyKey(message.body.idempotencyKey);
            if(inboundId)await recordInboundLeadOutcome(env.DB,inboundId,"UNRESOLVED_INITIAL_REPLY_CONTEXT","ORPHANED_OUTBOX_JOB");
          }
          message.ack();
          continue;
        }
        if (isTerminalOutboxStatus(job.status)) { message.ack(); continue; }
        if(job.status==="PROCESSING"){
          if(Date.now()-Date.parse(job.updated_at)<5*60_000){message.retry({delaySeconds:60});continue;}
          const staleAt=new Date().toISOString();
          await env.DB.batch([
            env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',last_error='OUTBOX_PROCESSING_STALE_UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status='PROCESSING'").bind(staleAt,message.body.idempotencyKey),
            env.DB.prepare("UPDATE outbound_messages SET status='UNKNOWN_ACCEPTANCE',last_error='OUTBOX_PROCESSING_STALE_UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status='SENDING' AND provider_message_id IS NULL").bind(staleAt,message.body.idempotencyKey)
          ]);
          if(message.body.kind==="WHATSAPP_INITIAL_LEAD_REPLY"){
            let inboundId:string|undefined;
            try{inboundId=(JSON.parse(job.payload_json) as {inboundId?:string}).inboundId;}catch{inboundId=undefined;}
            inboundId=inboundId??inboundIdFromInitialReplyKey(message.body.idempotencyKey);
            if(inboundId)await recordInboundLeadOutcome(env.DB,inboundId,"UNRESOLVED_UNKNOWN_ACCEPTANCE","OUTBOX_PROCESSING_STALE_UNKNOWN_ACCEPTANCE");
          }
          message.ack();
          continue;
        }
        if (message.body.kind === "CAPI_LEAD" || message.body.kind === "CAPI_PURCHASE") {
          await quarantineCapiOutboxJob(env.DB,message.body.idempotencyKey,new Date().toISOString());
          message.ack();
          continue;
        }
        const nextAttempt = Number(job.attempts ?? 0) + 1;
        const outboundFailure=await env.DB.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{status:string;last_error:string|null}>();
        const knownNoAcceptance = ["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE","PAYMENT_QR_NOT_FOUND","PAYMENT_QR_READ_FAILED"].includes(job.last_error ?? "")
          || job.last_error==="ORDER_INTENT_MESSAGE_RETRY"&&outboundFailure?.status==="FAILED"&&["META_MESSAGE_SEND_429","META_MEDIA_UPLOAD_RETRYABLE"].includes(outboundFailure.last_error??"");
        const outboxDisposition = classifyReleaseOutboxDisposition({kind:message.body.kind,status:job.status,attempts:Number(job.attempts??0),ageMs:Date.now()-Date.parse(job.created_at),providerEvidence:knownNoAcceptance?"NOT_ACCEPTED":"NONE"});
        if (outboxDisposition === "QUARANTINE_UNSUPPORTED_KIND" || outboxDisposition === "QUARANTINE_AGED") {
          const quarantine = outboxDisposition === "QUARANTINE_UNSUPPORTED_KIND" ? "QUARANTINED_UNSUPPORTED_KIND" : "QUARANTINED_AGED_RELEASE_JOB";
          await env.DB.prepare("UPDATE outbox_jobs SET status=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER','PERMANENT_FAILURE')").bind(quarantine,new Date().toISOString(),message.body.idempotencyKey).run();
          message.ack();
          continue;
        }
        if (outboxDisposition === "HOLD_UNKNOWN_ACCEPTANCE") {
          await env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','DEAD_LETTER','PERMANENT_FAILURE')").bind(new Date().toISOString(),message.body.idempotencyKey).run();
          message.ack();
          continue;
        }
        if (message.body.kind.startsWith("WHATSAPP_") && (env.DEPLOYMENT_STATE === "WHATSAPP_NUMBER_PENDING" || env.DEPLOYMENT_STATE === "WHATSAPP_NUMBER_AUTHORIZED_PENDING_ONBOARDING" || env.DEPLOYMENT_STATE === "WHATSAPP_PHONE_VERIFICATION_PENDING" || env.DEPLOYMENT_STATE === "WHATSAPP_OTP_REQUIRED" || env.DEPLOYMENT_STATE === "WHATSAPP_NUMBER_SLOT_BLOCKED" || env.DEPLOYMENT_STATE === "META_ASSETS_PENDING")) {
          await env.DB.prepare("UPDATE outbox_jobs SET status='DEFERRED', last_error=?, updated_at=? WHERE idempotency_key=?").bind("WHATSAPP_ONBOARDING_PENDING", new Date().toISOString(), message.body.idempotencyKey).run();
          message.ack();
          continue;
        }
        if (message.body.kind === "WHATSAPP_ORDER_INTENT_STAGE") {
          await handleOrderIntentStageMessage(message, env, nextAttempt);
          continue;
        }
        if(message.body.kind==="WHATSAPP_INITIAL_LEAD_REPLY"){
          const stored=await env.DB.prepare("SELECT payload_json FROM outbox_jobs WHERE idempotency_key=? AND kind='WHATSAPP_INITIAL_LEAD_REPLY'").bind(message.body.idempotencyKey).first<{payload_json:string}>();
          let payload:{inboundId?:string;locale?:"en"|"ur"}|undefined;
          try{payload=stored?JSON.parse(stored.payload_json) as typeof payload:undefined;}catch{payload=undefined;}
          if(!payload?.inboundId||!stored||!(payload.locale==="en"||payload.locale==="ur")){
            await env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error='INITIAL_REPLY_PAYLOAD_INVALID',updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_INITIAL_LEAD_REPLY'").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey).run();
            const inboundId=payload?.inboundId??inboundIdFromInitialReplyKey(message.body.idempotencyKey);
            if(inboundId)await recordInboundLeadOutcome(env.DB,inboundId,"UNRESOLVED_INITIAL_REPLY_CONTEXT","INITIAL_REPLY_PAYLOAD_INVALID");
            message.ack();
            continue;
          }
          const conversation=await env.DB.prepare("SELECT wa_id,last_inbound_message_id FROM whatsapp_conversations WHERE last_inbound_message_id=?").bind(payload.inboundId).first<{wa_id:string;last_inbound_message_id:string}>();
          if(!conversation||conversation.last_inbound_message_id!==payload.inboundId){
            await env.DB.batch([
              env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error='INITIAL_REPLY_INBOUND_UNAVAILABLE',updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey),
              env.DB.prepare("UPDATE whatsapp_events SET status='UNRESOLVED_INITIAL_REPLY_CONTEXT' WHERE provider_event_id=?").bind(`message:${payload.inboundId}`)
            ]);
            await persistInboundLeadAccounting(env.DB,payload.inboundId,"UNRESOLVED_INITIAL_REPLY_CONTEXT","INITIAL_REPLY_INBOUND_UNAVAILABLE");
            message.ack();
            continue;
          }
          const provider=whatsappProvider(env,"meta");
          const result=await sendConversationReply(env.DB,provider,conversation.wa_id,payload.inboundId,formatNeutralLanguagePrompt(),{buttons:[{id:"LANG_EN",title:"English"},{id:"LANG_UR",title:"اردو"}],image:await contentImageFor(env.DB,env.RECEIPTS,"WELCOME",`CHAT:${conversation.wa_id}`)},message.body.idempotencyKey,{kind:"LANGUAGE_SELECTION",locale:payload.locale,reactiveBudget:parseReactiveResponseBudgetSettings(env as unknown as Record<string, string | undefined>)});
          if(result.sent){await recordInboundLeadOutcome(env.DB,payload.inboundId,"RESPONSE_ACCEPTED",undefined,result.messageId);message.ack();continue;}
          const failed=await env.DB.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{status:string;last_error:string|null}>();
          if(failed?.status==="FAILED"&&failed.last_error==="META_MESSAGE_SEND_429"){
            if(nextAttempt>=5){await env.DB.batch([
              env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER',attempts=?,last_error='INITIAL_REPLY_RETRIES_EXHAUSTED',updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey),
              env.DB.prepare("UPDATE whatsapp_events SET status='UNRESOLVED_INITIAL_REPLY_DEAD_LETTER' WHERE provider_event_id=?").bind(`message:${payload.inboundId}`)
            ]);await persistInboundLeadAccounting(env.DB,payload.inboundId,"UNRESOLVED_INITIAL_REPLY_DEAD_LETTER","INITIAL_REPLY_RETRIES_EXHAUSTED");message.ack();continue;}
            message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});continue;
          }
          if(failed?.status==="UNKNOWN_ACCEPTANCE"){
            await recordInboundLeadOutcome(env.DB,payload.inboundId,"UNRESOLVED_UNKNOWN_ACCEPTANCE","META_MESSAGE_ACCEPTANCE_UNKNOWN");
            message.ack();continue;
          }
          if(!isTerminalOutboxStatus(failed?.status??"")){
            message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});continue;
          }
          message.ack();
          continue;
        }
        if(message.body.kind==="WHATSAPP_PAYMENT_CONFIRMED"){
          await handlePaymentConfirmedMessage(message,env,nextAttempt);
          continue;
        }
        if (message.body.kind === "META_INSTANT_FORM_LEAD") {
          try {
            if (!env.META_LEAD_ACCESS_TOKEN) throw new Error("META_LEAD_ACCESS_TOKEN_MISSING");
            const response = await fetch(`https://graph.facebook.com/${env.META_GRAPH_VERSION ?? "v26.0"}/${encodeURIComponent(message.body.entityId)}?fields=id,form_id,created_time,campaign_id,adset_id,ad_id,field_data&access_token=${encodeURIComponent(env.META_LEAD_ACCESS_TOKEN)}`);
            if (!response.ok) throw new Error(`META_LEAD_FETCH_${response.status}`);
            const lead = parseMetaInstantFormLead(await response.json());
            if (lead.pageId !== env.META_PAGE_ID || lead.formId !== env.META_INSTANT_FORM_ID) throw new Error("META_LEAD_ALLOWLIST_REJECTED");
            await persistInstantFormSubmission(env.DB, lead);
            await env.DB.prepare("UPDATE outbox_jobs SET status='SENT', attempts=?, last_error=NULL, updated_at=? WHERE idempotency_key=?").bind(nextAttempt, new Date().toISOString(), message.body.idempotencyKey).run();
            message.ack();
            continue;
          } catch (error) {
            const failure = error instanceof Error ? error.message.slice(0, 120) : "META_LEAD_INGEST_FAILED";
            if (nextAttempt >= 5) {
              await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER', attempts=?, last_error=?, updated_at=? WHERE idempotency_key=?").bind(nextAttempt, failure, new Date().toISOString(), message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY', attempts=?, last_error=?, updated_at=? WHERE idempotency_key=?").bind(nextAttempt, failure, new Date().toISOString(), message.body.idempotencyKey).run();
            message.retry({ delaySeconds: retryDelaySeconds(nextAttempt) });
            continue;
          }
        }
        if (message.body.kind === "WHATSAPP_PAYMENT_REMINDER") {
          const blockReminder = async (reason: string, stageStatus: "BLOCKED_TEMPLATE" | "BLOCKED_WINDOW" | "SKIPPED", stopSchedule = false) => {
            const blockedAt = new Date().toISOString();
            const statements = [
              env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER')").bind(nextAttempt, reason, blockedAt, message.body.idempotencyKey),
              ...(stopSchedule ? [
                env.DB.prepare("UPDATE payment_reminder_v2_schedules SET status='STOPPED',phase='STOPPED',stop_reason=?,updated_at=? WHERE id IN (SELECT schedule_id FROM payment_reminder_v2_stages WHERE idempotency_key=?) AND status IN ('ACTIVE','PAUSED')").bind(reason, blockedAt, message.body.idempotencyKey),
                env.DB.prepare("UPDATE payment_reminder_v2_stages SET status='BLOCKED_WINDOW',last_error=?,completed_at=COALESCE(completed_at,?),updated_at=? WHERE schedule_id IN (SELECT schedule_id FROM payment_reminder_v2_stages WHERE idempotency_key=?) AND status IN ('PENDING','CLAIMED','QUEUED')").bind(reason, blockedAt, blockedAt, message.body.idempotencyKey)
              ] : [
                env.DB.prepare("UPDATE payment_reminder_v2_stages SET status=?,last_error=?,completed_at=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(stageStatus, reason, blockedAt, blockedAt, message.body.idempotencyKey)
              ]),
              env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "WHATSAPP_PAYMENT_REMINDER_BLOCKED", "SYSTEM", "ORDER", message.body.entityId, crypto.randomUUID(), JSON.stringify({ reason }), blockedAt)
            ];
            await env.DB.batch(statements);
            message.ack();
          };
          try {
            if (env.PAYMENT_REMINDERS_V2_ENABLED !== "true" || env.PAYMENT_AUTOMATION_V2_ENABLED !== "true") { await blockReminder("PAYMENT_REMINDERS_V2_DISABLED", "SKIPPED"); continue; }
            const stored = await env.DB.prepare("SELECT payload_json FROM outbox_jobs WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{ payload_json: string }>();
            const payload = stored ? JSON.parse(stored.payload_json) as { stageId?: string; stageMinutes?: number; scheduleId?: string; orderId?: string; paymentId?: string; customerId?: string } : undefined;
            if (!payload?.stageId || !payload.scheduleId || payload.orderId !== message.body.entityId || payload.stageId !== message.body.idempotencyKey) { await blockReminder("PAYMENT_REMINDER_PAYLOAD_INVALID", "SKIPPED"); continue; }
            const ownedByIntent = await env.DB.prepare("SELECT 1 AS present FROM order_confirmation_intents WHERE order_id=? AND workflow_version=? LIMIT 1").bind(payload.orderId, ORDER_INTENT_VERSION).first<{ present:number }>();
            if (ownedByIntent) { await blockReminder("ORDER_INTENT_030_OWNS_ORDER", "SKIPPED"); continue; }
            const current = await env.DB.prepare(`SELECT st.id,st.stage_minutes,st.status AS stage_status,st.locale AS pinned_locale,st.template_version AS pinned_template_version,
                s.status AS schedule_status,s.phase,s.source_created_at,o.order_number,o.state,o.archived_at,o.payment_status,o.total_payable,
                p.id AS payment_id,p.review_state,p.method,c.id AS customer_id,c.wa_id,wc.last_inbound_message_id,wc.last_inbound_at,wc.state_data,
                EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AS has_receipt,
                EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs x WHERE x.customer_id=c.id OR x.wa_id=c.wa_id) AS opted_out
              FROM payment_reminder_v2_stages st JOIN payment_reminder_v2_schedules s ON s.id=st.schedule_id
              JOIN orders o ON o.id=s.order_id JOIN payments p ON p.id=s.payment_id JOIN customers c ON c.id=o.customer_id
              LEFT JOIN whatsapp_conversations wc ON wc.wa_id=c.wa_id
              WHERE st.id=? AND s.id=? AND o.id=? AND p.id=? AND c.id=?`).bind(payload.stageId, payload.scheduleId, payload.orderId, payload.paymentId, payload.customerId ?? "")
              .first<{ id:string; stage_minutes:number; stage_status:string; pinned_locale:string|null; pinned_template_version:number|null; schedule_status:string; phase:string; source_created_at:string; order_number:string; state:string; archived_at:string|null; payment_status:string; total_payable:number; payment_id:string; review_state:string; method:string|null; customer_id:string; wa_id:string|null; last_inbound_message_id:string|null; last_inbound_at:string|null; state_data:string|null; has_receipt:number; opted_out:number }>();
            if (!current || current.stage_status !== "QUEUED" || Number(current.stage_minutes) !== Number(payload.stageMinutes)) { await blockReminder("PAYMENT_REMINDER_STATE_MISMATCH", "SKIPPED"); continue; }
            const eligible = current.schedule_status === "ACTIVE" && current.payment_status === "PENDING" && current.review_state === "PENDING" && current.has_receipt === 0 && current.state === "PAYMENT_PENDING" && (Number(payload.stageMinutes) < 240 || current.phase === "PAYMENT_GRACE");
            if (!eligible || current.archived_at || current.opted_out || !current.wa_id || !/^\d{7,20}$/.test(current.wa_id)) { await blockReminder(current.opted_out ? "PAYMENT_REMINDER_OPTED_OUT" : "PAYMENT_REMINDER_NO_LONGER_ELIGIBLE", "SKIPPED"); continue; }
            let locale: "en" | "ur";
            try { const data = JSON.parse(current.state_data ?? "{}") as { language?: unknown }; locale = current.pinned_locale === "ur" || current.pinned_locale === "en" ? current.pinned_locale : data.language === "ur" || data.language === "en" ? data.language : (() => { throw new Error("PAYMENT_REMINDER_LOCALE_UNVERIFIED"); })(); }
            catch { await blockReminder("PAYMENT_REMINDER_LOCALE_UNVERIFIED", "SKIPPED"); continue; }
            const templateKey: Record<number,string> = { 15:"REMINDER_15M", 30:"REMINDER_30M", 60:"REMINDER_60M", 210:"FINAL_WARNING_210M", 240:"GRACE_NOTICE_240M" };
            const key = templateKey[Number(payload.stageMinutes)];
            if (!isPaymentReminderV2ServiceWindowOpen(current.last_inbound_message_id, current.last_inbound_at)) { await blockReminder("PAYMENT_REMINDER_BLOCKED_WINDOW", "BLOCKED_WINDOW", true); continue; }
            const template = key ? await env.DB.prepare(`SELECT version,body FROM payment_v2_template_versions
              WHERE template_key=? AND locale=? AND state='PUBLISHED' ORDER BY version DESC LIMIT 1`).bind(key, locale).first<{ version:number; body:string }>() : null;
            if (!template?.body) { await blockReminder("PAYMENT_REMINDER_CMS_TEMPLATE_NOT_PUBLISHED", "BLOCKED_TEMPLATE"); continue; }
            const itemRows = await env.DB.prepare("SELECT description,line_total_pkr FROM order_items WHERE order_id=? ORDER BY item_type,product_code").bind(payload.orderId).all<{ description:string; line_total_pkr:number }>();
            const items = (itemRows.results ?? []).map((item) => `${item.description} Rs.${Number(item.line_total_pkr)}`).join("; ") || `order total Rs.${Number(current.total_payable)}`;
            const values: Record<string,string> = { orderNumber: current.order_number, amount: String(current.total_payable), items, delivery: String((await env.DB.prepare("SELECT delivery_fee FROM orders WHERE id=?").bind(payload.orderId).first<{ delivery_fee:number }>())?.delivery_fee ?? 0), codFee: "125", codTotal: String(Number(current.total_payable) + 125) };
            const rendered = template.body.replace(/\{(orderNumber|amount|items|delivery|codFee|codTotal)\}/g, (_match, name: string) => values[name] ?? "");
             const provider = whatsappProvider(env, "meta");
              const send = Number(payload.stageMinutes) === 240 ? (text?:string) => provider.sendInteractive(current.wa_id!, text ?? "", [{ id:"CONFIRM_COD", title: locale === "ur" ? "COD کی تصدیق" : "Confirm COD" }, { id:"KEEP_ADVANCE", title: locale === "ur" ? "ایڈوانس برقرار" : "Keep Advance" }, { id:"CANCEL_ORDER", title: locale === "ur" ? "آرڈر منسوخ" : "Cancel Order" }]) : (text?:string) => provider.sendText(current.wa_id!, text ?? "");
              const delivered = await sendPaymentPart(env.DB, current.wa_id, payload.orderId!, message.body.idempotencyKey, "WHATSAPP_PAYMENT_REMINDER", send, locale, rendered);
              if (delivered === "BLOCKED") { await blockReminder("FREE_MESSAGE_BLOCKED", "SKIPPED"); continue; }
              if(delivered==="UNKNOWN_ACCEPTANCE"){
                const blockedAt=new Date().toISOString();
                await env.DB.batch([env.DB.prepare("UPDATE payment_reminder_v2_stages SET status='UNKNOWN_ACCEPTANCE',last_error='PAYMENT_REMINDER_UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(blockedAt,message.body.idempotencyKey),env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ')").bind(blockedAt,message.body.idempotencyKey)]);
                message.ack();
                continue;
              }
              if(delivered==="IN_PROGRESS"){message.retry({delaySeconds:60});continue;}
              if(delivered==="RETRYABLE"){
                if(nextAttempt>=5){await blockReminder("PAYMENT_REMINDER_RETRIES_EXHAUSTED","SKIPPED");continue;}
                const retryable=await env.DB.prepare("SELECT last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{last_error:string|null}>();
                const retryAt=new Date(Date.now()+retryDelaySeconds(nextAttempt)*1000).toISOString();
                await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error=?,available_at=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,retryable?.last_error??"META_MESSAGE_SEND_429",retryAt,new Date().toISOString(),message.body.idempotencyKey).run();
                message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});
                continue;
              }
              if(delivered==="PERMANENT_FAILURE"){await blockReminder("PAYMENT_REMINDER_PROVIDER_PERMANENT_FAILURE","SKIPPED");continue;}
              if (delivered !== "SENT") throw new Error("PAYMENT_REMINDER_SEND_FAILED");
            const sentAt = new Date().toISOString();
            await env.DB.batch([
              env.DB.prepare("UPDATE payment_reminder_v2_stages SET status='SENT',template_name='SERVICE_WINDOW',locale=?,template_version=?,rendered_text=?,sent_at=?,last_error=NULL,updated_at=? WHERE id=? AND status='QUEUED'").bind(locale, template.version, rendered, sentAt, sentAt, payload.stageId),
              env.DB.prepare("UPDATE outbox_jobs SET status='SENT',attempts=?,last_error=NULL,updated_at=? WHERE idempotency_key=?").bind(nextAttempt, sentAt, message.body.idempotencyKey)
            ]);
            message.ack();
            continue;
          } catch (error) {
            const failure = error instanceof Error && /^[A-Z0-9_:-]{1,120}$/.test(error.message) ? error.message : "PAYMENT_REMINDER_SEND_FAILED";
            const failedAt = new Date().toISOString();
            const disposition=await inspectOutboundAttempt(env.DB,message.body.idempotencyKey).catch(()=>"UNKNOWN_ACCEPTANCE" as const);
            if(disposition==="UNKNOWN_ACCEPTANCE"){
              await env.DB.batch([env.DB.prepare("UPDATE payment_reminder_v2_stages SET status='UNKNOWN_ACCEPTANCE',last_error=?,updated_at=? WHERE idempotency_key=? AND status='QUEUED'").bind(failure,failedAt,message.body.idempotencyKey),env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ')").bind(failedAt,message.body.idempotencyKey)]);
              message.ack();
              continue;
            }
            if(disposition==="IN_PROGRESS"){message.retry({delaySeconds:60});continue;}
            if(disposition==="RETRYABLE_PROVIDER_REJECTION"&&nextAttempt<5){
              const retryAt=new Date(Date.now()+retryDelaySeconds(nextAttempt)*1000).toISOString();
              await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error=?,available_at=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,failure,retryAt,failedAt,message.body.idempotencyKey).run();
              message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});
              continue;
            }
            await blockReminder(failure,"SKIPPED");
            continue;
          }
        }
        if (message.body.kind === "WHATSAPP_PAYMENT_CHOICE_RECOVERY") {
          let recoveryStageMinutes: number | undefined;
          const failRecovery = async (reason: string, status: "FAILED" | "BLOCKED_WINDOW" | "SKIPPED" | "UNKNOWN_ACCEPTANCE" | "QUARANTINED" = "FAILED") => {
            const failedAt = new Date().toISOString();
            // The reminder tables have no unknown or quarantined status; the outbox job keeps that detail.
            const stageStatus = status === "UNKNOWN_ACCEPTANCE" || status === "QUARANTINED" ? "FAILED" : status;
            const recoveryStatus = recoveryStageMinutes === 15 || recoveryStageMinutes === 210
              ? env.DB.prepare("UPDATE payment_choice_recovery_stages SET status=?,last_error=?,updated_at=? WHERE order_id=? AND stage_minutes=? AND status IN ('PENDING','CLAIMED','QUEUED','SENDING','FAILED')").bind(stageStatus, reason, failedAt, message.body.entityId, recoveryStageMinutes)
              : env.DB.prepare("UPDATE payment_choice_recoveries SET status=?,last_error=?,updated_at=? WHERE order_id=? AND status IN ('PENDING','SENDING','FAILED')").bind(stageStatus, reason, failedAt, message.body.entityId);
            await env.DB.batch([
              env.DB.prepare("UPDATE outbox_jobs SET status=?,attempts=?,last_error=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER')").bind(status === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE" : status === "QUARANTINED" ? "QUARANTINED_PAYMENT_CHOICE_RECOVERY" : "PERMANENT_FAILURE",nextAttempt, reason, failedAt, message.body.idempotencyKey),
              recoveryStatus,
              env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), status === "BLOCKED_WINDOW" ? "WHATSAPP_SERVICE_WINDOW_BLOCKED" : "PAYMENT_CHOICE_RECOVERY_SUPPRESSED", "SYSTEM", "ORDER", message.body.entityId, crypto.randomUUID(), JSON.stringify({ reason, stage: "PAYMENT_CHOICE_RECOVERY" }), failedAt)
            ]);
            message.ack();
          };
          try {
            if (env.PAYMENT_CHOICE_RECOVERY_ENABLED !== "true") { await failRecovery("PAYMENT_CHOICE_RECOVERY_DISABLED", "SKIPPED"); continue; }
            const outbox = await env.DB.prepare("SELECT payload_json FROM outbox_jobs WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{ payload_json: string }>();
            const payload = outbox ? JSON.parse(outbox.payload_json) as { orderId?: string; orderNumber?: string; stageMinutes?: number } : undefined;
            if (!payload?.orderId || payload.orderId !== message.body.entityId) { await failRecovery("PAYMENT_CHOICE_RECOVERY_PAYLOAD_INVALID", "SKIPPED"); continue; }
            recoveryStageMinutes = payload.stageMinutes === 15 || payload.stageMinutes === 210 ? payload.stageMinutes : undefined;
            const intentOwned = await env.DB.prepare("SELECT 1 AS present FROM order_confirmation_intents WHERE order_id=? AND workflow_version=? LIMIT 1").bind(payload.orderId, ORDER_INTENT_VERSION).first<{present:number}>();
            if (intentOwned) { await failRecovery("ORDER_INTENT_030_OWNS_ORDER", "SKIPPED"); continue; }
            const current = await env.DB.prepare(`SELECT o.id AS order_id,o.order_number,o.state,o.payment_status,o.archived_at,o.total_payable,o.delivery_fee,
                p.id AS payment_id,p.method,p.review_state,c.id AS customer_id,c.wa_id,wc.state AS conversation_state,wc.state_data,wc.last_inbound_message_id,wc.last_inbound_at,
                EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id AND r.payment_id=p.id) AS has_receipt,
                EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id) AS is_cod,
                EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs x WHERE x.customer_id=c.id OR x.wa_id=c.wa_id) AS opted_out,
                (o.test_order=1 OR o.financial_fulfillment_hold<>0 OR EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=o.id)) AS is_closed
              FROM orders o JOIN payments p ON p.order_id=o.id JOIN customers c ON c.id=o.customer_id
              LEFT JOIN whatsapp_conversations wc ON wc.wa_id=c.wa_id
              WHERE o.id=?`).bind(payload.orderId).first<{ order_id:string;order_number:string;state:string;payment_status:string;archived_at:string|null;total_payable:number;delivery_fee:number;payment_id:string;method:string|null;review_state:string;customer_id:string;wa_id:string|null;conversation_state:string|null;state_data:string|null;last_inbound_message_id:string|null;last_inbound_at:string|null;has_receipt:number;is_cod:number;opted_out:number;is_closed:number }>();
            const recipient = current?.wa_id ? normalizeWhatsAppWaId(current.wa_id) : "";
            if (!current || current.archived_at || !recipient || !current.last_inbound_message_id || !isInsideWhatsAppServiceWindow(current.last_inbound_at)) { await failRecovery("WHATSAPP_SERVICE_WINDOW_CLOSED", "BLOCKED_WINDOW"); continue; }
            let chat: Record<string, unknown> = {};
            try { chat = JSON.parse(current.state_data ?? "{}") as Record<string, unknown>; } catch { /* unreadable chat data names no order */ }
            const ineligible = Number(current.is_closed) === 1 || (typeof chat.orderId === "string" && chat.orderId !== current.order_id) || !["DETAILS_COMPLETED", "PAYMENT_PENDING"].includes(current.state) || !["PAYMENT_METHOD", "PAYMENT_PENDING"].includes(current.conversation_state ?? "") || current.payment_status !== "PENDING" || current.method != null || current.review_state !== "PENDING" || Number(current.has_receipt) === 1 || Number(current.is_cod) === 1 || Number(current.opted_out) === 1;
            if (ineligible) { await failRecovery("PAYMENT_CHOICE_RECOVERY_NO_LONGER_ELIGIBLE", "SKIPPED"); continue; }
            const existingRecovery = await env.DB.prepare("SELECT status FROM outbound_messages WHERE order_id=? AND kind='PAYMENT_CHOICE_RECOVERY' AND status IN ('SENT','DELIVERED','READ','SENDING') LIMIT 1").bind(current.order_id).first<{ status:string }>();
            if (existingRecovery && !recoveryStageMinutes) { await failRecovery("PAYMENT_CHOICE_RECOVERY_ALREADY_SENT", "SKIPPED"); continue; }
            let locale: "en" | "ur" = "en";
            try { const parsed = JSON.parse(current.state_data ?? "{}"); locale = parsed.language === "ur" ? "ur" : "en"; } catch { /* default to English */ }
            const codSettings = isCodAdmitted(recipient, env.COD_V1_ENABLED === "true", env.COD_ROLLOUT_MODE, env.COD_TESTER_WA_ID) ? await codPolicy(env.DB) : null;
            const payment = recoveryStageMinutes
              ? await paymentChoiceRecoveryCopy(env.DB, recoveryStageMinutes as 15 | 210, locale, { orderNumber: current.order_number, amount: current.total_payable, deliveryFee: current.delivery_fee, codFee: codSettings?.fee_pkr })
              : await contentFor(env.DB, "PAYMENT", "Your order details have been saved. To process order {orderNumber} for Rs.{amount}, please choose Advance Payment or Cash on Delivery below.{codFee}", { orderNumber: current.order_number, amount: current.total_payable, codFee: codSettings ? ` COD orders include an additional Rs.${codSettings.fee_pkr} cash collection fee.` : "" }, `CHAT:${recipient}`, locale);
             const provider = whatsappProvider(env, "meta");
            const status = recoveryStageMinutes
              ? await env.DB.prepare("UPDATE payment_choice_recovery_stages SET status='SENDING',updated_at=? WHERE order_id=? AND stage_minutes=? AND status='QUEUED'").bind(new Date().toISOString(), current.order_id, recoveryStageMinutes).run()
              : await env.DB.prepare("UPDATE payment_choice_recoveries SET status='SENDING',updated_at=? WHERE order_id=? AND status='PENDING'").bind(new Date().toISOString(), current.order_id).run();
            if (Number(status.meta?.changes ?? 0) < 1) { message.ack(); continue; }
            const buttons: InteractiveButton[] = [{ id: "ADVANCE_PAYMENT", title: locale === "ur" ? "ایڈوانس ادائیگی" : "Advance Payment" }];
            if (codSettings) buttons.push({ id: "COD", title: locale === "ur" ? "ڈلیوری پر ادائیگی" : "Cash on Delivery" });
            const sent = await sendConversationReply(env.DB, provider, recipient, current.last_inbound_message_id, payment.text, { buttons }, message.body.idempotencyKey, { orderId: current.order_id, customerId: current.customer_id, kind: "PAYMENT_CHOICE_RECOVERY", proactive: true });
            if (sent.sent) {
              const sentAt = new Date().toISOString();
              // Register the recovery buttons as the live prompt, otherwise every tap on them is outdated.
              // No COD quote is recorded: this message shows no COD total, so a COD tap shows Image1 first.
              const recoveredData = { ...(JSON.parse(current.state_data ?? "{}") as Record<string, unknown>), language: locale, orderId: current.order_id, orderNumber: current.order_number, amountPkr: current.total_payable } as Record<string, unknown>;
              delete recoveredData.codQuote;
              if (sent.messageId) Object.assign(recoveredData, { currentPromptHash: await hashSourceEvidence(sent.messageId), currentPromptActionIds: buttons.map(({ id }) => id), currentPromptState: "PAYMENT_METHOD", currentPromptPresentedAt: sentAt });
              await env.DB.batch([
                env.DB.prepare("UPDATE outbox_jobs SET status='SENT',attempts=?,last_error=NULL,updated_at=? WHERE idempotency_key=?").bind(nextAttempt, sentAt, message.body.idempotencyKey),
                recoveryStageMinutes
                  ? env.DB.prepare("UPDATE payment_choice_recovery_stages SET status='SENT',provider_message_id=?,last_error=NULL,updated_at=? WHERE order_id=? AND stage_minutes=?").bind(sent.messageId ?? null, sentAt, current.order_id, recoveryStageMinutes)
                  : env.DB.prepare("UPDATE payment_choice_recoveries SET status='SENT',provider_message_id=?,last_error=NULL,updated_at=? WHERE order_id=?").bind(sent.messageId ?? null, sentAt, current.order_id),
                env.DB.prepare("UPDATE whatsapp_conversations SET state='PAYMENT_METHOD',state_data=?,updated_at=? WHERE wa_id=? AND last_inbound_message_id=? AND state NOT IN ('COD_PENDING','PAID')").bind(JSON.stringify(recoveredData), sentAt, recipient, current.last_inbound_message_id)
              ]);
              message.ack();
              continue;
            }
            const failure = await env.DB.prepare("SELECT last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{ last_error:string|null }>();
            if (failure?.last_error === "WHATSAPP_SERVICE_WINDOW_CLOSED") { await failRecovery("WHATSAPP_SERVICE_WINDOW_CLOSED", "BLOCKED_WINDOW"); continue; }
            const disposition=await inspectOutboundAttempt(env.DB,message.body.idempotencyKey);
            if(disposition==="ACCEPTED"){
              const accepted=await env.DB.prepare("SELECT provider_message_id FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{provider_message_id:string|null}>();
              const sentAt=new Date().toISOString();
              await env.DB.batch([
                env.DB.prepare("UPDATE outbox_jobs SET status='SENT',updated_at=? WHERE idempotency_key=?").bind(sentAt,message.body.idempotencyKey),
                recoveryStageMinutes?env.DB.prepare("UPDATE payment_choice_recovery_stages SET status='SENT',provider_message_id=?,updated_at=? WHERE order_id=? AND stage_minutes=?").bind(accepted?.provider_message_id??null,sentAt,current.order_id,recoveryStageMinutes):env.DB.prepare("UPDATE payment_choice_recoveries SET status='SENT',provider_message_id=?,updated_at=? WHERE order_id=?").bind(accepted?.provider_message_id??null,sentAt,current.order_id)
              ]);
              message.ack();
              continue;
            }
            if(disposition==="UNKNOWN_ACCEPTANCE"){await failRecovery(failure?.last_error??"META_MESSAGE_ACCEPTANCE_UNKNOWN","UNKNOWN_ACCEPTANCE");continue;}
            if(disposition==="IN_PROGRESS"){message.retry({delaySeconds:60});continue;}
            if(disposition!=="RETRYABLE_PROVIDER_REJECTION"||nextAttempt>=5){await failRecovery(failure?.last_error??"PAYMENT_CHOICE_RECOVERY_NO_SAFE_RETRY","QUARANTINED");continue;}
            if (recoveryStageMinutes) await env.DB.prepare("UPDATE payment_choice_recovery_stages SET status='PENDING',last_error=?,updated_at=? WHERE order_id=? AND stage_minutes=?").bind(failure?.last_error??"META_MESSAGE_SEND_429",new Date().toISOString(), current.order_id, recoveryStageMinutes).run();
            else await env.DB.prepare("UPDATE payment_choice_recoveries SET status='PENDING',last_error=?,updated_at=? WHERE order_id=?").bind(failure?.last_error??"META_MESSAGE_SEND_429",new Date().toISOString(), current.order_id).run();
            await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error=?,available_at=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,failure?.last_error??"META_MESSAGE_SEND_429",new Date(Date.now() + retryDelaySeconds(nextAttempt) * 1000).toISOString(), new Date().toISOString(), message.body.idempotencyKey).run();
            message.retry({ delaySeconds: retryDelaySeconds(nextAttempt) });
            continue;
          } catch (error) {
            const failure = error instanceof Error ? error.message.slice(0, 120) : "PAYMENT_CHOICE_RECOVERY_SEND_FAILED";
            let disposition:"ACCEPTED"|"UNKNOWN_ACCEPTANCE"|"IN_PROGRESS"|"RETRYABLE_PROVIDER_REJECTION"|"PERMANENT_FAILURE"|"NO_ACCEPTANCE_EVIDENCE";
            try{disposition=await inspectOutboundAttempt(env.DB,message.body.idempotencyKey);}catch{message.retry({delaySeconds:60});continue;}
            if(disposition==="UNKNOWN_ACCEPTANCE"){await failRecovery(failure,"UNKNOWN_ACCEPTANCE");continue;}
            if(disposition==="IN_PROGRESS"){message.retry({delaySeconds:60});continue;}
            if(disposition==="RETRYABLE_PROVIDER_REJECTION"&&nextAttempt<5){
              await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error='META_MESSAGE_SEND_429',available_at=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date(Date.now()+retryDelaySeconds(nextAttempt)*1000).toISOString(),new Date().toISOString(),message.body.idempotencyKey).run();
              message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});
              continue;
            }
            await failRecovery(failure,"QUARANTINED");
            continue;
          }
        }
        if (message.body.kind === "WHATSAPP_PAYMENT_INSTRUCTIONS") {
          try {
            const outbox = await env.DB.prepare("SELECT payload_json FROM outbox_jobs WHERE idempotency_key=? AND kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND entity_id=?").bind(message.body.idempotencyKey,message.body.entityId).first<{ payload_json: string }>();
            const payload = outbox ? JSON.parse(outbox.payload_json) as { orderId: string; orderNumber: string; amount: number; method: PaymentMethod; locale: "en" | "ur"; recipient?: string; requestKey?: string; message: string } : undefined;
            const payloadInvalidReason=!payload?"OUTBOX_PAYLOAD_MISSING":!payload.recipient?"RECIPIENT_MISSING":payload.orderId!==message.body.entityId?"ORDER_ID_MISMATCH":(payload.requestKey??message.body.idempotencyKey)!==message.body.idempotencyKey?"REQUEST_KEY_MISMATCH":!["JAZZCASH","EASYPAISA","BANK_TRANSFER"].includes(payload.method)?"PAYMENT_METHOD_INVALID":null;
            if (payloadInvalidReason) {
              await env.DB.prepare("UPDATE outbox_jobs SET status='QUARANTINED_PAYMENT_PAYLOAD_INVALID',last_error=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER','PERMANENT_FAILURE')").bind(payloadInvalidReason,new Date().toISOString(),message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            if(!payload||!payload.recipient){message.ack();continue;}
            const row = await env.DB.prepare("SELECT * FROM payment_methods WHERE method=?").bind(payload.method).first<Record<string, unknown>>();
            if (!row) {
              await env.DB.prepare("UPDATE outbox_jobs SET status='QUARANTINED_PAYMENT_METHOD_UNAVAILABLE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER','PERMANENT_FAILURE')").bind(new Date().toISOString(),message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            const provider = whatsappProvider(env, "meta");
            const delivery = await deliverPaymentInstructions(env.DB, env.RECEIPTS, provider, payload.recipient, payload.orderId, payload.orderNumber, Number(payload.amount), payload.method, payload.locale ?? "en", payload.message, payload.requestKey ?? message.body.idempotencyKey, normalizePaymentMethodRow(row), parseReactiveResponseBudgetSettings(env as unknown as Record<string, string | undefined>));
            if (delivery.textSent && ["SENT","SKIPPED"].includes(delivery.qrStatus)) {
              await env.DB.prepare("UPDATE outbox_jobs SET status='SENT',attempts=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            const disposition = delivery.disposition ?? await classifyPaymentInstructionOutbound(env.DB,message.body.idempotencyKey);
            if (disposition === "IN_PROGRESS") { message.retry({delaySeconds:60}); continue; }
            if (disposition === "UNKNOWN_ACCEPTANCE") {
              await env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','DEAD_LETTER')").bind(new Date().toISOString(),message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            if (["RETRYABLE_PROVIDER_REJECTION","RETRYABLE_LOCAL_DEPENDENCY"].includes(disposition) && nextAttempt < 5) {
              const safeReason=disposition==="RETRYABLE_LOCAL_DEPENDENCY"?(await env.DB.prepare("SELECT last_error FROM outbound_messages WHERE idempotency_key=?").bind(`${message.body.idempotencyKey}:qr`).first<{last_error:string|null}>())?.last_error??"PAYMENT_QR_NOT_FOUND":(await env.DB.prepare("SELECT last_error FROM outbound_messages WHERE idempotency_key IN (?,?) ORDER BY updated_at DESC LIMIT 1").bind(`${message.body.idempotencyKey}:text`,`${message.body.idempotencyKey}:qr`).first<{last_error:string|null}>())?.last_error??"META_MESSAGE_SEND_429";
              await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error=?,available_at=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','QUEUED','RETRY')").bind(nextAttempt,safeReason,new Date(Date.now()+retryDelaySeconds(nextAttempt)*1000).toISOString(),new Date().toISOString(),message.body.idempotencyKey).run();
              message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});
              continue;
            }
            const quarantine = ["RETRYABLE_PROVIDER_REJECTION","RETRYABLE_LOCAL_DEPENDENCY"].includes(disposition) ? "QUARANTINED_PAYMENT_RETRIES_EXHAUSTED" : delivery.disposition ?? "QUARANTINED_PAYMENT_INSTRUCTIONS_UNRESOLVED";
            await env.DB.prepare("UPDATE outbox_jobs SET status=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER','PERMANENT_FAILURE')").bind(quarantine,new Date().toISOString(),message.body.idempotencyKey).run();
            message.ack();
            continue;
          } catch (error) {
            const disposition=await classifyPaymentInstructionOutbound(env.DB,message.body.idempotencyKey);
            if(disposition==="UNKNOWN_ACCEPTANCE"){
              await env.DB.prepare("UPDATE outbox_jobs SET status='UNKNOWN_ACCEPTANCE',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','DEAD_LETTER')").bind(new Date().toISOString(),message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            if(disposition==="IN_PROGRESS"){message.retry({delaySeconds:60});continue;}
            const safeFailure=error instanceof Error?`PAYMENT_INSTRUCTIONS_${error.name.toUpperCase().replace(/[^A-Z0-9_]/g,"")}`:"PAYMENT_INSTRUCTIONS_PROCESSING_FAILED";
            await env.DB.prepare("UPDATE outbox_jobs SET status='QUARANTINED_PAYMENT_INSTRUCTIONS_UNRESOLVED',last_error=COALESCE(last_error,?),updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER')").bind(safeFailure,new Date().toISOString(),message.body.idempotencyKey).run();
            message.ack();
            continue;
          }
        }
        if (message.body.kind === "WHATSAPP_TRANSACTION_REFERENCE_REQUEST") {
          try {
            const outbox = await env.DB.prepare("SELECT payload_json FROM outbox_jobs WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{ payload_json:string }>();
            const payload = outbox ? JSON.parse(outbox.payload_json) as { paymentId:string;orderId:string;orderNumber:string;waId:string;locale:"en"|"ur";windowMessageId:string } : undefined;
            if (!payload) throw new Error("REFERENCE_REQUEST_PAYLOAD_MISSING");
            const current = await env.DB.prepare("SELECT p.review_state,p.customer_transaction_reference,o.state,o.archived_at,o.total_payable,p.expected_amount,c.wa_id,wc.last_inbound_at,wc.last_inbound_message_id,(SELECT COUNT(*) FROM payment_receipts r WHERE r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'') AS receipt_count FROM payments p JOIN orders o ON o.id=p.order_id JOIN customers c ON c.id=o.customer_id JOIN whatsapp_conversations wc ON wc.wa_id=c.wa_id WHERE p.id=? AND o.id=? AND c.wa_id=?").bind(payload.paymentId,payload.orderId,payload.waId).first<{review_state:string;customer_transaction_reference:string|null;state:string;archived_at:string|null;total_payable:number;expected_amount:number;wa_id:string;last_inbound_at:string|null;last_inbound_message_id:string|null;receipt_count:number}>();
            if (!current) {
              await env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error='PAYMENT_REFERENCE_CONTEXT_MISSING',updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            const failure = current.archived_at || current.review_state!=="REVIEW" || current.state!=="PAYMENT_REVIEW" || current.customer_transaction_reference?.trim() || Number(current.receipt_count)<1 || Number(current.total_payable)!==Number(current.expected_amount) ? "PAYMENT_REFERENCE_NO_LONGER_REQUIRED" : !current.last_inbound_message_id || !isInsideWhatsAppServiceWindow(current.last_inbound_at) ? "WHATSAPP_SERVICE_WINDOW_CLOSED" : null;
            if (failure) {
              const now=new Date().toISOString();
              await env.DB.batch([
                env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=? AND status IN ('PENDING','RETRY')").bind(nextAttempt,failure,now,message.body.idempotencyKey),
                env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),failure==="WHATSAPP_SERVICE_WINDOW_CLOSED"?"WHATSAPP_SERVICE_WINDOW_BLOCKED":"REFERENCE_REQUEST_SUPPRESSED","SYSTEM","PAYMENT",payload.paymentId,crypto.randomUUID(),JSON.stringify({orderId:payload.orderId,reason:failure}),now)
              ]);
              message.ack();
              continue;
            }
             const provider=whatsappProvider(env,"meta");
            const receipt=await contentFor(env.DB,"RECEIPT","Receipt received for order {orderNumber}. Reply with the transaction/reference ID from your payment app.",{orderNumber:payload.orderNumber},`CHAT:${payload.waId}`,payload.locale);
            const status=await contentFor(env.DB,"ORDER_STATUS","Use Check Order to see your current order and payment status.",{},`CHAT:${payload.waId}`,payload.locale);
            const sent=await sendConversationReply(env.DB,provider,payload.waId,current.last_inbound_message_id!,receipt.text,{buttons:[{id:"CHECK_ORDER",title:whatsAppActionLabel(status,"CHECK_ORDER")}]},message.body.idempotencyKey,{orderId:payload.orderId,kind:"TRANSACTION_REFERENCE_REQUEST",proactive:true});
            if(sent.sent){await env.DB.prepare("UPDATE outbox_jobs SET status='SENT',attempts=?,last_error=NULL,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey).run();message.ack();continue;}
            const failureRow=await env.DB.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{status:string;last_error:string|null}>();
            if(failureRow?.last_error==="WHATSAPP_SERVICE_WINDOW_CLOSED"){await env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,failureRow.last_error,new Date().toISOString(),message.body.idempotencyKey).run();message.ack();continue;}
            if(nextAttempt>=5){await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER',attempts=?,last_error='REFERENCE_REQUEST_SEND_FAILED',updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey).run();message.ack();continue;}
            await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error='REFERENCE_REQUEST_SEND_FAILED',updated_at=? WHERE idempotency_key=?").bind(nextAttempt,new Date().toISOString(),message.body.idempotencyKey).run();message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});continue;
          } catch(error) {
            const failure=error instanceof Error?error.message.slice(0,120):"REFERENCE_REQUEST_SEND_FAILED";
            if(nextAttempt>=5){await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,failure,new Date().toISOString(),message.body.idempotencyKey).run();message.ack();continue;}
            await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt,failure,new Date().toISOString(),message.body.idempotencyKey).run();message.retry({delaySeconds:retryDelaySeconds(nextAttempt)});continue;
          }
        }
        if (message.body.kind === "WHATSAPP_CLEARER_RECEIPT") {
          const failClosed = async (reason: string, action: string = "REQUEST_CLEARER_RECEIPT_SUPPRESSED") => {
            const failedAt = new Date().toISOString();
            await env.DB.batch([
              env.DB.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DEAD_LETTER')").bind(nextAttempt, reason, failedAt, message.body.idempotencyKey),
              env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), action, "SYSTEM", "PAYMENT", message.body.entityId, crypto.randomUUID(), JSON.stringify({ reason, stage: "CLEARER_RECEIPT_SEND", idempotencyKey: message.body.idempotencyKey }), failedAt)
            ]);
            message.ack();
          };
          try {
            const outbox = await env.DB.prepare("SELECT payload_json FROM outbox_jobs WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{ payload_json: string }>();
            if (!outbox) { message.ack(); continue; }
            const payload = JSON.parse(outbox.payload_json) as { paymentId?: string; orderId?: string; receiptId?: string; reasonCode?: string };
            if (!payload.paymentId || !payload.orderId || !payload.receiptId || !["TEST_IMAGE_NOT_PAYMENT_PROOF", "INSUFFICIENT_OR_UNCLEAR_RECEIPT"].includes(payload.reasonCode ?? "")) {
              await failClosed("CLEARER_RECEIPT_PAYLOAD_INVALID");
              continue;
            }
            const current = await env.DB.prepare("SELECT p.review_state,o.id AS order_id,o.order_number,o.state,o.archived_at,c.id AS customer_id,c.wa_id,c.normalized_whatsapp_number,c.whatsapp_number,(SELECT COUNT(*) FROM payment_receipts r WHERE r.id=? AND r.payment_id=p.id AND r.order_id=o.id AND r.r2_object_key<>'' AND r.sha256<>'') AS receipt_count FROM payments p JOIN orders o ON o.id=p.order_id JOIN customers c ON c.id=o.customer_id WHERE p.id=? AND o.id=?").bind(payload.receiptId, payload.paymentId, payload.orderId).first<{ review_state: string; order_id: string; order_number: string; state: string; archived_at: string | null; customer_id: string; wa_id: string | null; normalized_whatsapp_number: string | null; whatsapp_number: string | null; receipt_count: number }>();
            if (!current || current.archived_at || current.review_state !== "REVIEW" || current.state !== "PAYMENT_REVIEW" || Number(current.receipt_count) !== 1) {
              await failClosed("CLEARER_RECEIPT_NO_LONGER_ELIGIBLE");
              continue;
            }
            const recipientSource = current.wa_id?.trim() || current.normalized_whatsapp_number || current.whatsapp_number || "";
            const recipient = normalizeWhatsAppWaId(recipientSource);
            if (!recipient) {
              await failClosed("CLEARER_RECEIPT_RECIPIENT_UNAVAILABLE");
              continue;
            }
            const conversation = await env.DB.prepare("SELECT state_data,last_inbound_at,last_inbound_message_id FROM whatsapp_conversations WHERE wa_id IN (?,?) ORDER BY CASE WHEN wa_id=? THEN 0 ELSE 1 END LIMIT 1").bind(recipient, `+${recipient}`, recipient).first<{ state_data: string; last_inbound_at: string | null; last_inbound_message_id: string | null }>();
            if (!conversation?.last_inbound_message_id || !isInsideWhatsAppServiceWindow(conversation.last_inbound_at)) {
              await failClosed("WHATSAPP_SERVICE_WINDOW_CLOSED", "WHATSAPP_SERVICE_WINDOW_BLOCKED");
              continue;
            }
            let locale: "en" | "ur" = "en";
            try { locale = JSON.parse(conversation.state_data).language === "ur" ? "ur" : "en"; } catch { /* default to English */ }
             const provider = whatsappProvider(env, "meta");
            const reasonCode = payload.reasonCode as ClearerReceiptReasonCode;
            const sent = await sendConversationReply(env.DB, provider, recipient, conversation.last_inbound_message_id, clearerReceiptText(current.order_number, locale, reasonCode), {}, message.body.idempotencyKey, { orderId: current.order_id, customerId: current.customer_id, kind: "CLEARER_RECEIPT_REQUEST", proactive: true });
            if (sent.sent) {
              const sentAt = new Date().toISOString();
              await env.DB.batch([
                env.DB.prepare("UPDATE outbox_jobs SET status='SENT',attempts=?,last_error=NULL,updated_at=? WHERE idempotency_key=?").bind(nextAttempt, sentAt, message.body.idempotencyKey),
                env.DB.prepare("INSERT INTO audit_log (id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), "REQUEST_CLEARER_RECEIPT_SENT", "SYSTEM", "PAYMENT", payload.paymentId, crypto.randomUUID(), JSON.stringify({ orderId: payload.orderId, receiptId: payload.receiptId, reasonCode, locale }), sentAt)
              ]);
              message.ack();
              continue;
            }
            const failure = await env.DB.prepare("SELECT last_error FROM outbound_messages WHERE idempotency_key=?").bind(message.body.idempotencyKey).first<{ last_error: string | null }>();
            if (failure?.last_error === "WHATSAPP_SERVICE_WINDOW_CLOSED") {
              await failClosed("WHATSAPP_SERVICE_WINDOW_CLOSED", "WHATSAPP_SERVICE_WINDOW_BLOCKED");
              continue;
            }
            if (nextAttempt >= 5) {
              await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER',attempts=?,last_error='CLEARER_RECEIPT_SEND_FAILED',updated_at=? WHERE idempotency_key=?").bind(nextAttempt, new Date().toISOString(), message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error='CLEARER_RECEIPT_SEND_FAILED',updated_at=? WHERE idempotency_key=?").bind(nextAttempt, new Date().toISOString(), message.body.idempotencyKey).run();
            message.retry({ delaySeconds: retryDelaySeconds(nextAttempt) });
            continue;
          } catch (error) {
            const failure = error instanceof Error ? error.message.slice(0, 120) : "CLEARER_RECEIPT_SEND_FAILED";
            if (nextAttempt >= 5) {
              await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt, failure, new Date().toISOString(), message.body.idempotencyKey).run();
              message.ack();
              continue;
            }
            await env.DB.prepare("UPDATE outbox_jobs SET status='RETRY',attempts=?,last_error=?,updated_at=? WHERE idempotency_key=?").bind(nextAttempt, failure, new Date().toISOString(), message.body.idempotencyKey).run();
            message.retry({ delaySeconds: retryDelaySeconds(nextAttempt) });
            continue;
          }
        }
        if (nextAttempt > 5) {
          await env.DB.prepare("UPDATE outbox_jobs SET status='DEAD_LETTER', attempts=?, last_error=?, updated_at=? WHERE idempotency_key=?").bind(nextAttempt, "MAX_RETRIES_EXCEEDED", new Date().toISOString(), message.body.idempotencyKey).run();
          message.ack();
          continue;
        }
        await env.DB.prepare("UPDATE outbox_jobs SET status='QUARANTINED_UNSUPPORTED_KIND',updated_at=? WHERE idempotency_key=? AND status NOT IN ('SENT','DELIVERED','READ','UNKNOWN_ACCEPTANCE','DEAD_LETTER','PERMANENT_FAILURE')").bind(new Date().toISOString(),message.body.idempotencyKey).run();
        message.ack();
      } catch {
        message.retry({ delaySeconds: retryDelaySeconds(message.attempts) });
      }
    }
  }
};
