export type ReactiveResponseBudgetSettings = {
  enabled: boolean;
  budgetId: string;
  ceilingCents: number;
  maxCostCents: number;
};

export type ReactiveReservationResult =
  | { allowed: true; reservationKey: string; reservedCents: number }
  | { allowed: false; reason: string };

const RESERVATION_KIND = "WHATSAPP_REACTIVE_RESERVATION";
const RESERVATION_PREFIX = "reactive_response:";

export function parseReactiveResponseBudgetSettings(env: Record<string, string | undefined>): ReactiveResponseBudgetSettings {
  const ceilingCents = Number(env.WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS ?? "0");
  const maxCostCents = Number(env.WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS ?? "0");
  return {
    enabled: env.WHATSAPP_REACTIVE_RESPONSE_ENABLED === "true",
    budgetId: String(env.WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID ?? "").trim(),
    ceilingCents: Number.isSafeInteger(ceilingCents) ? ceilingCents : 0,
    maxCostCents: Number.isSafeInteger(maxCostCents) ? maxCostCents : 0
  };
}

function validSettings(settings: ReactiveResponseBudgetSettings): boolean {
  return settings.enabled && /^[A-Za-z0-9._:-]{1,80}$/.test(settings.budgetId) && settings.ceilingCents > 0 && settings.ceilingCents <= 500 && settings.maxCostCents > 0 && settings.maxCostCents <= settings.ceilingCents;
}

export async function reserveReactiveResponse(db: D1Database, settings: ReactiveResponseBudgetSettings, inboundId: string, now = new Date().toISOString()): Promise<ReactiveReservationResult> {
  if (!validSettings(settings)) return { allowed: false, reason: "REACTIVE_RESPONSE_BUDGET_NOT_AUTHORIZED" };
  const reservationKey = `${RESERVATION_PREFIX}${settings.budgetId}:${inboundId}`;
  const existing = await db.prepare("SELECT status,attempt_count,last_error FROM outbound_messages WHERE idempotency_key=? AND kind=?").bind(reservationKey, RESERVATION_KIND).first<{ status: string; attempt_count: number; last_error: string | null }>();
  if (existing) {
    if (["RESERVED", "SENT", "REJECTED"].includes(existing.status)) return { allowed: true, reservationKey, reservedCents: Number(existing.attempt_count) || settings.maxCostCents };
    return { allowed: false, reason: existing.status === "UNKNOWN_ACCEPTANCE" ? "REACTIVE_RESPONSE_UNKNOWN_ACCEPTANCE_HOLD" : "REACTIVE_RESPONSE_RESERVATION_TERMINAL" };
  }
  const inserted = await db.prepare(`INSERT INTO outbound_messages (id,idempotency_key,kind,status,attempt_count,last_error,created_at,updated_at)
    SELECT ?,?,?, 'RESERVED', ?, ?, ?, ?
    WHERE NOT EXISTS(SELECT 1 FROM outbound_messages WHERE kind=? AND status IN ('RESERVED','SENDING','UNKNOWN_ACCEPTANCE') AND idempotency_key<>? )
      AND COALESCE((SELECT SUM(attempt_count) FROM outbound_messages WHERE kind=? AND idempotency_key LIKE ? || '%'),0) + ? <= ?`)
    .bind(crypto.randomUUID(), reservationKey, RESERVATION_KIND, settings.maxCostCents, `RESERVED_CENTS=${settings.maxCostCents}`, now, now, RESERVATION_KIND, reservationKey, RESERVATION_KIND, `${RESERVATION_PREFIX}${settings.budgetId}:`, settings.maxCostCents, settings.ceilingCents)
    .run();
  if (Number(inserted.meta?.changes ?? 0) !== 1) {
    const unknown = await db.prepare("SELECT status FROM outbound_messages WHERE kind=? AND status='UNKNOWN_ACCEPTANCE' AND idempotency_key<>? LIMIT 1").bind(RESERVATION_KIND, reservationKey).first<{ status: string }>();
    if (unknown) return { allowed: false, reason: "REACTIVE_RESPONSE_UNKNOWN_ACCEPTANCE_HOLD" };
    const held = await db.prepare("SELECT status FROM outbound_messages WHERE kind=? AND status IN ('RESERVED','SENDING','UNKNOWN_ACCEPTANCE') AND idempotency_key<>? LIMIT 1").bind(RESERVATION_KIND, reservationKey).first<{ status: string }>();
    return { allowed: false, reason: held ? "REACTIVE_RESPONSE_CONCURRENT_OR_UNKNOWN_HOLD" : "REACTIVE_RESPONSE_BUDGET_EXHAUSTED" };
  }
  return { allowed: true, reservationKey, reservedCents: settings.maxCostCents };
}

export async function settleReactiveResponse(db: D1Database, reservationKey: string, status: "SENT" | "REJECTED" | "UNKNOWN_ACCEPTANCE", reason: string | null, now = new Date().toISOString()): Promise<void> {
  await db.prepare("UPDATE outbound_messages SET status=?,last_error=?,updated_at=? WHERE idempotency_key=? AND kind=? AND status IN ('RESERVED','SENDING')").bind(status, reason, now, reservationKey, RESERVATION_KIND).run();
}

export function isReactiveFreeEligibilityReason(reason: string): boolean {
  return ["FREE_BILLING_UNKNOWN_OR_MISMATCHED", "QUALIFYING_CTWA_EVIDENCE_UNKNOWN", "FREE_SERVICE_ALLOWANCE_DISABLED", "FREE_SERVICE_ALLOWANCE_UNVERIFIED"].includes(reason);
}
