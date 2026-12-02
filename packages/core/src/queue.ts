export type QueueJob = { kind: string; idempotencyKey: string; entityId: string; schemaVersion: 1 };

export const RELEASE_CAPI_TRANSMISSION_ENABLED = false;

export type ReleaseOutboxDisposition = "PRESERVE_ACCEPTED" | "HOLD_UNKNOWN_ACCEPTANCE" | "PRESERVE_TERMINAL_FAILURE" | "QUARANTINE_CAPI_RELEASE_OFF" | "REVALIDATE_PAYMENT_ORDER" | "QUARANTINE_UNSUPPORTED_KIND" | "QUARANTINE_AGED" | "PROCESS_NORMAL";

export function classifyReleaseOutboxDisposition(input: { kind: string; status: string; attempts: number; ageMs: number; providerEvidence?: "NONE" | "ACCEPTED" | "UNKNOWN" | "NOT_ACCEPTED" }): ReleaseOutboxDisposition {
  const status = input.status.toUpperCase();
  if (input.providerEvidence === "UNKNOWN" || status === "UNKNOWN_ACCEPTANCE" || status === "SENDING" || status === "PROCESSING") return "HOLD_UNKNOWN_ACCEPTANCE";
  if (input.providerEvidence === "ACCEPTED" || status === "SENT" || status === "SUCCEEDED" || status === "DELIVERED" || status === "READ") return "PRESERVE_ACCEPTED";
  if (status === "DEAD_LETTER" || status === "PERMANENT_FAILURE") return "PRESERVE_TERMINAL_FAILURE";
  if (input.attempts > 0 && input.providerEvidence !== "NOT_ACCEPTED") return "HOLD_UNKNOWN_ACCEPTANCE";
  if (input.kind === "CAPI_LEAD" || input.kind === "CAPI_PURCHASE") return RELEASE_CAPI_TRANSMISSION_ENABLED ? "PROCESS_NORMAL" : "QUARANTINE_CAPI_RELEASE_OFF";
  if (input.kind === "WHATSAPP_PAYMENT_INSTRUCTIONS") return "REVALIDATE_PAYMENT_ORDER";
  const currentStateRevalidated=new Set(["WHATSAPP_INITIAL_LEAD_REPLY","WHATSAPP_ORDER_INTENT_STAGE","WHATSAPP_PAYMENT_CONFIRMED","WHATSAPP_PAYMENT_REMINDER","WHATSAPP_TRANSACTION_REFERENCE_REQUEST","WHATSAPP_CLEARER_RECEIPT","WHATSAPP_RECEIPT_REQUEST","WHATSAPP_ORDER_CONFIRMATION"]);
  if (!currentStateRevalidated.has(input.kind)&&input.kind!=="WHATSAPP_PAYMENT_CHOICE_RECOVERY"&&input.kind!=="META_INSTANT_FORM_LEAD") return "QUARANTINE_UNSUPPORTED_KIND";
  if (!currentStateRevalidated.has(input.kind) && (!Number.isFinite(input.ageMs) || input.ageMs < 0 || input.ageMs >= 24 * 60 * 60 * 1000)) return "QUARANTINE_AGED";
  return "PROCESS_NORMAL";
}

export function retryDelaySeconds(attempts: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, attempts));
}

export function shouldDeadLetter(attempts: number, maxRetries = 5): boolean {
  return attempts >= maxRetries;
}

export function isTerminalOutboxStatus(status: string): boolean {
  return status === "SENT" || status === "SUCCEEDED" || status === "PERMANENT_FAILURE" || status === "DEAD_LETTER" || status === "UNKNOWN_ACCEPTANCE" || status.startsWith("QUARANTINED_");
}
