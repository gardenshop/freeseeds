export type ReactiveResponseBudgetSettings = {
  enabled: boolean;
  budgetId: string;
  ceilingCents: number;
  maxCostCents: number;
  // GFS-TESTER-ALLOWANCE-001: owner-authorized paid replies for the registered testers only.
  tester?: TesterPaidAllowanceSettings;
};

export type TesterPaidAllowanceSettings = {
  enabled: boolean;
  allowanceId: string;
  recipients: string[];
  expiresAt: string;
  unitMilliUsd: number;
  capMilliUsd: number;
};

// Hard limits that no configuration can raise: USD 1 combined, at most two recipients, a window of at most two hours,
// and never less than the verified Pakistan service rate (USD 0.015 from 2026-10-01) per message.
export const TESTER_ALLOWANCE_MAX_CAP_MILLI_USD = 1000;
export const TESTER_ALLOWANCE_MIN_UNIT_MILLI_USD = 15;
export const TESTER_ALLOWANCE_MAX_UNIT_MILLI_USD = 100;
export const TESTER_ALLOWANCE_MAX_RECIPIENTS = 2;
export const TESTER_ALLOWANCE_MAX_WINDOW_MS = 2 * 60 * 60 * 1000;
const TESTER_RESERVATION_KIND = "WHATSAPP_TESTER_PAID_RESERVATION";
const TESTER_RESERVATION_PREFIX = "tester_paid:";

export type ReactiveReservationResult =
  | { allowed: true; reservationKey: string; reservedCents: number; warning?: string }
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
    maxCostCents: Number.isSafeInteger(maxCostCents) ? maxCostCents : 0,
    tester: parseTesterPaidAllowanceSettings(env)
  };
}

export function parseTesterPaidAllowanceSettings(env: Record<string, string | undefined>): TesterPaidAllowanceSettings {
  const unit = Number(env.TESTER_PAID_ALLOWANCE_UNIT_MILLI_USD ?? "0");
  const cap = Number(env.TESTER_PAID_ALLOWANCE_CAP_MILLI_USD ?? "0");
  return {
    enabled: env.TESTER_PAID_ALLOWANCE_ENABLED === "true",
    allowanceId: String(env.TESTER_PAID_ALLOWANCE_ID ?? "").trim(),
    recipients: String(env.TESTER_PAID_ALLOWANCE_RECIPIENTS ?? "").split(",").map((value) => value.replace(/\D/g, "")).filter(Boolean),
    expiresAt: String(env.TESTER_PAID_ALLOWANCE_EXPIRES_AT ?? "").trim(),
    unitMilliUsd: Number.isSafeInteger(unit) ? unit : 0,
    capMilliUsd: Number.isSafeInteger(cap) ? cap : 0
  };
}

// Fails closed: any missing, malformed, out-of-limit or expired value means no allowance.
export function testerAllowanceUsable(settings: TesterPaidAllowanceSettings | undefined, now = Date.now()): settings is TesterPaidAllowanceSettings {
  if (!settings?.enabled) return false;
  if (!/^[A-Za-z0-9._:-]{1,60}$/.test(settings.allowanceId)) return false;
  if (settings.recipients.length < 1 || settings.recipients.length > TESTER_ALLOWANCE_MAX_RECIPIENTS) return false;
  if (!settings.recipients.every((value) => /^92\d{10}$/.test(value)) || new Set(settings.recipients).size !== settings.recipients.length) return false;
  if (settings.unitMilliUsd < TESTER_ALLOWANCE_MIN_UNIT_MILLI_USD || settings.unitMilliUsd > TESTER_ALLOWANCE_MAX_UNIT_MILLI_USD) return false;
  if (settings.capMilliUsd < settings.unitMilliUsd || settings.capMilliUsd > TESTER_ALLOWANCE_MAX_CAP_MILLI_USD) return false;
  const expires = Date.parse(settings.expiresAt);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(settings.expiresAt) || !Number.isFinite(expires)) return false;
  return now < expires && expires - now <= TESTER_ALLOWANCE_MAX_WINDOW_MS;
}

export function reactiveBudgetActive(settings: ReactiveResponseBudgetSettings | undefined, now = Date.now()): boolean {
  return Boolean(settings?.enabled) || testerAllowanceUsable(settings?.tester, now);
}

export type ReactiveReservationContext = { recipient?: string; freeReason?: string };

// One atomic statement: the row is written only if the window's combined reserved amount plus this message stays
// within the cap. Every reservation counts, whatever the send outcome, so the cap can never be exceeded.
export async function reserveTesterPaidAllowance(db: D1Database, settings: TesterPaidAllowanceSettings | undefined, inboundId: string, context: ReactiveReservationContext, now = new Date().toISOString()): Promise<ReactiveReservationResult> {
  if (!testerAllowanceUsable(settings, Date.parse(now))) return { allowed: false, reason: "TESTER_ALLOWANCE_NOT_AUTHORIZED" };
  const recipient = String(context.recipient ?? "").replace(/\D/g, "");
  if (!settings.recipients.includes(recipient)) return { allowed: false, reason: "TESTER_ALLOWANCE_RECIPIENT_NOT_AUTHORIZED" };
  if (!context.freeReason || !isReactiveFreeEligibilityReason(context.freeReason)) return { allowed: false, reason: "TESTER_ALLOWANCE_REASON_NOT_ELIGIBLE" };
  const windowPrefix = `${TESTER_RESERVATION_PREFIX}${settings.allowanceId}:`;
  const reservationKey = `${windowPrefix}${inboundId}`;
  const existing = await db.prepare("SELECT status FROM outbound_messages WHERE idempotency_key=? AND kind=?").bind(reservationKey, TESTER_RESERVATION_KIND).first<{ status: string }>();
  // One reservation per message, never reused: a retry or an interrupted send cannot go out uncounted.
  if (existing) return { allowed: false, reason: existing.status === "UNKNOWN_ACCEPTANCE" ? "TESTER_ALLOWANCE_UNKNOWN_ACCEPTANCE_HOLD" : "TESTER_ALLOWANCE_RESERVATION_USED" };
  const inserted = await db.prepare(`INSERT INTO outbound_messages (id,idempotency_key,kind,status,attempt_count,last_error,created_at,updated_at)
    SELECT ?,?,?,'RESERVED',?,?,?,?
    WHERE NOT EXISTS(SELECT 1 FROM outbound_messages WHERE idempotency_key=?)
      AND (SELECT COALESCE(SUM(attempt_count),0) FROM outbound_messages WHERE kind=? AND idempotency_key>=? AND idempotency_key<?) + ? <= ?`)
    .bind(crypto.randomUUID(), reservationKey, TESTER_RESERVATION_KIND, settings.unitMilliUsd, `RESERVED_MILLI_USD=${settings.unitMilliUsd}`, now, now,
      reservationKey, TESTER_RESERVATION_KIND, windowPrefix, `${windowPrefix}\uffff`, settings.unitMilliUsd, settings.capMilliUsd)
    .run();
  if (Number(inserted.meta?.changes ?? 0) < 1) {
    const duplicate = await db.prepare("SELECT status FROM outbound_messages WHERE idempotency_key=? AND kind=?").bind(reservationKey, TESTER_RESERVATION_KIND).first<{ status: string }>();
    return { allowed: false, reason: duplicate ? "TESTER_ALLOWANCE_RESERVATION_DUPLICATE" : "TESTER_ALLOWANCE_CAP_REACHED" };
  }
  return { allowed: true, reservationKey, reservedCents: 0 };
}

export async function testerAllowanceUsedMilliUsd(db: D1Database, allowanceId: string): Promise<number> {
  const prefix = `${TESTER_RESERVATION_PREFIX}${allowanceId}:`;
  const row = await db.prepare("SELECT COALESCE(SUM(attempt_count),0) AS used FROM outbound_messages WHERE kind=? AND idempotency_key>=? AND idempotency_key<?").bind(TESTER_RESERVATION_KIND, prefix, `${prefix}\uffff`).first<{ used: number }>();
  return Number(row?.used ?? 0);
}

function validSettings(settings: ReactiveResponseBudgetSettings): boolean {
  return settings.enabled && /^[A-Za-z0-9._:-]{1,80}$/.test(settings.budgetId) && settings.ceilingCents > 0 && settings.ceilingCents <= 500 && settings.maxCostCents > 0 && settings.maxCostCents <= settings.ceilingCents;
}

export async function reserveReactiveResponse(db: D1Database, settings: ReactiveResponseBudgetSettings, inboundId: string, now = new Date().toISOString(), context: ReactiveReservationContext = {}): Promise<ReactiveReservationResult> {
  // The global budget keeps its own rules; the tester allowance is used only while the global one is not authorized.
  if (!validSettings(settings)) {
    if (testerAllowanceUsable(settings.tester, Date.parse(now))) return reserveTesterPaidAllowance(db, settings.tester, inboundId, context, now);
    return { allowed: false, reason: "REACTIVE_RESPONSE_BUDGET_NOT_AUTHORIZED" };
  }
  const reservationKey = `${RESERVATION_PREFIX}${settings.budgetId}:${inboundId}`;
  const existing = await db.prepare("SELECT status,attempt_count,last_error FROM outbound_messages WHERE idempotency_key=? AND kind=?").bind(reservationKey, RESERVATION_KIND).first<{ status: string; attempt_count: number; last_error: string | null }>();
  if (existing) {
    if (["RESERVED", "SENT", "REJECTED"].includes(existing.status)) return { allowed: true, reservationKey, reservedCents: Number(existing.attempt_count) || settings.maxCostCents };
    return { allowed: false, reason: existing.status === "UNKNOWN_ACCEPTANCE" ? "REACTIVE_RESPONSE_UNKNOWN_ACCEPTANCE_HOLD" : "REACTIVE_RESPONSE_RESERVATION_TERMINAL" };
  }
  const estimatedBefore = await db.prepare("SELECT COALESCE(SUM(attempt_count),0) AS cents FROM outbound_messages WHERE kind=? AND idempotency_key LIKE ? || '%'").bind(RESERVATION_KIND, `${RESERVATION_PREFIX}${settings.budgetId}:`).first<{ cents: number }>();
  const estimatedAfter = Number(estimatedBefore?.cents ?? 0) + settings.maxCostCents;
  const inserted = await db.prepare(`INSERT INTO outbound_messages (id,idempotency_key,kind,status,attempt_count,last_error,created_at,updated_at)
    SELECT ?,?,?, 'RESERVED', ?, ?, ?, ?
    WHERE NOT EXISTS(SELECT 1 FROM outbound_messages WHERE idempotency_key=? AND kind=?)`)
    .bind(crypto.randomUUID(), reservationKey, RESERVATION_KIND, settings.maxCostCents, `ESTIMATED_CENTS=${settings.maxCostCents}`, now, now, reservationKey, RESERVATION_KIND)
    .run();
  if (Number(inserted.meta?.changes ?? 0) < 1) {
    const duplicate = await db.prepare("SELECT status FROM outbound_messages WHERE idempotency_key=? AND kind=?").bind(reservationKey, RESERVATION_KIND).first<{ status: string }>();
    return duplicate?.status === "UNKNOWN_ACCEPTANCE" ? { allowed: false, reason: "REACTIVE_RESPONSE_UNKNOWN_ACCEPTANCE_HOLD" } : { allowed: false, reason: "REACTIVE_RESPONSE_RESERVATION_DUPLICATE" };
  }
  return { allowed: true, reservationKey, reservedCents: settings.maxCostCents, ...(estimatedAfter > settings.ceilingCents ? { warning: "REACTIVE_RESPONSE_ESTIMATED_COST_ABOVE_WARNING_THRESHOLD" } : {}) };
}

export async function settleReactiveResponse(db: D1Database, reservationKey: string, status: "SENT" | "REJECTED" | "UNKNOWN_ACCEPTANCE", reason: string | null, now = new Date().toISOString(), providerMessageId?: string): Promise<void> {
  const kind = reservationKey.startsWith(TESTER_RESERVATION_PREFIX) ? TESTER_RESERVATION_KIND : RESERVATION_KIND;
  // A tester reservation keeps the accepted message id, so Meta's later charge for it is recognised as authorized spend.
  const messageId = kind === TESTER_RESERVATION_KIND && status === "SENT" && providerMessageId ? providerMessageId : null;
  await db.prepare("UPDATE outbound_messages SET status=?,last_error=?,provider_message_id=COALESCE(?,provider_message_id),updated_at=? WHERE idempotency_key=? AND kind=? AND status IN ('RESERVED','SENDING')").bind(status, reason, messageId, now, reservationKey, kind).run();
}

// GFS-TESTER-ALLOWANCE-001: a charged delivery is authorized only when it is a service message that was sent from a
// tester reservation (same provider message id, settled SENT). Anything else stays a billing incident.
export async function isAuthorizedTesterCharge(db: D1Database, providerMessageId: string, category: string | undefined): Promise<boolean> {
  if (String(category ?? "").toLowerCase() !== "service" || !providerMessageId) return false;
  const row = await db.prepare("SELECT 1 AS ok FROM outbound_messages WHERE kind=? AND provider_message_id=? AND status='SENT' AND idempotency_key LIKE 'tester_paid:%' LIMIT 1").bind(TESTER_RESERVATION_KIND, providerMessageId).first<{ ok: number }>();
  return Number(row?.ok ?? 0) === 1;
}

export function isReactiveFreeEligibilityReason(reason: string): boolean {
  return ["FREE_BILLING_UNKNOWN_OR_MISMATCHED", "QUALIFYING_CTWA_EVIDENCE_UNKNOWN", "FREE_SERVICE_ALLOWANCE_DISABLED", "FREE_SERVICE_ALLOWANCE_UNVERIFIED"].includes(reason);
}
