import { evaluateStoredFreeWhatsAppOutbound } from "../../../packages/core/src/free-messaging";

// Diagnostic only. A read-only freshness check cannot reserve an event or authorize a send.
export async function diagnoseEmergency0048Outbound(input: {
  db: D1Database;
  eventId: string;
  waId: string;
  now: Date;
  activationCutoffSeconds: number;
  eventTimestampSeconds: number;
}): Promise<{ eligible: false; reason: string }> {
  const nowSeconds = input.now.getTime() / 1000;
  if (!input.eventId || input.eventId !== input.eventId.trim() || input.eventId.length > 512 ||
      !Number.isSafeInteger(input.activationCutoffSeconds) || input.activationCutoffSeconds <= 0 ||
      !Number.isSafeInteger(input.eventTimestampSeconds) || !Number.isFinite(nowSeconds) ||
      input.eventTimestampSeconds <= input.activationCutoffSeconds || input.eventTimestampSeconds > nowSeconds) {
    return { eligible: false, reason: "FRESHNESS_UNVERIFIED" };
  }
  try {
    const existing = await input.db.prepare("SELECT 1 AS present FROM whatsapp_events WHERE provider_event_id=? LIMIT 1")
      .bind(`message:${input.eventId}`).first<{ present: number }>();
    if (existing !== null) return { eligible: false, reason: "HISTORICAL_OR_DUPLICATE_EVENT" };
  } catch {
    return { eligible: false, reason: "EVENT_STORAGE_UNAVAILABLE" };
  }
  const decision = await evaluateStoredFreeWhatsAppOutbound(input.db, input.waId, undefined, input.now, { allowFepOpeningResponse: true });
  return { eligible: false, reason: decision.eligible ? "ATOMIC_ADMISSION_UNVERIFIED" : decision.reason };
}
