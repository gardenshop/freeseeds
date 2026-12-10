import type { WhatsAppOutboundGuard } from "./provider";

export const WHATSAPP_TEST_WINDOW_MS = 30 * 60 * 1000;
export const WHATSAPP_TEST_MESSAGE_LIMIT = 10;

export type WhatsAppTestBudgetSettings = {
  enabled?: string;
  deploymentState?: string;
  recipient?: string;
  windowStart?: string;
};

export const RECIPIENT_ATTEMPT_WINDOW_MS = WHATSAPP_TEST_WINDOW_MS;
export const RECIPIENT_ATTEMPT_LIMIT = WHATSAPP_TEST_MESSAGE_LIMIT;
export type RecipientAttemptBudgetSettings = { enabled?: string; recipient?: string; windowStart?: string; limit?: string };
/** Owner (Task092): one tester window may allow up to 15 attempts; anything else keeps the default 10. */
export const RECIPIENT_ATTEMPT_MAX_ALLOWANCE = 15;
export function recipientAttemptLimit(value: string | undefined): number {
  const limit = Number(value);
  return value !== undefined && /^\d{1,2}$/.test(value) && limit >= RECIPIENT_ATTEMPT_LIMIT && limit <= RECIPIENT_ATTEMPT_MAX_ALLOWANCE ? limit : RECIPIENT_ATTEMPT_LIMIT;
}

function normalizedPhone(value: string): string {
  return value.replace(/\D/g, "");
}

export function isExactConfiguredRecipient(value: string | undefined, configured: string | undefined): boolean {
  return Boolean(value && configured && /^\+?\d{8,15}$/.test(value) && /^\+?\d{8,15}$/.test(configured) && normalizedPhone(value) === normalizedPhone(configured));
}

export function createRecipientAttemptBudgetGuard(db: D1Database, settings: RecipientAttemptBudgetSettings, clock: () => Date = () => new Date()): WhatsAppOutboundGuard | undefined {
  if (settings.enabled !== "true" || !settings.recipient || !settings.windowStart) return undefined;
  const startMs = Date.parse(settings.windowStart);
  const recipient = normalizedPhone(settings.recipient);
  const prefix = `whatsapp_test_budget:${recipient}:${startMs}:`;
  const legacyPrefix = `whatsapp_test_budget:${startMs}:`;
  const attemptLimit = recipientAttemptLimit(settings.limit);
  // The window and budget restrict only the configured tester. Ordinary customers are not
  // test traffic, so an open, expired or malformed window must not stop their replies.
  const assertWindow = () => {
    if (!Number.isSafeInteger(startMs) || new Date(startMs).toISOString() !== settings.windowStart) throw new Error("WHATSAPP_TEST_WINDOW_INVALID");
    if (clock().getTime() < startMs) throw new Error("WHATSAPP_TEST_WINDOW_NOT_STARTED");
    if (clock().getTime() >= startMs + RECIPIENT_ATTEMPT_WINDOW_MS) throw new Error("WHATSAPP_TEST_WINDOW_EXPIRED");
  };
  return {
    assertRecipient(to: string) { if (isExactConfiguredRecipient(to, settings.recipient)) assertWindow(); },
    async send<T>(to: string, payload: unknown, performSend: () => Promise<T>, getProviderMessageId?: (result: T) => string | undefined): Promise<T> {
      if (!isExactConfiguredRecipient(to, settings.recipient)) return performSend();
      assertWindow();
      const fingerprint = await payloadFingerprint(payload);
      const key = `${prefix}${fingerprint}`;
      const now = clock().toISOString();
      let reservation: D1Result;
      try {
        reservation = await db.prepare(`INSERT INTO outbound_messages (id,idempotency_key,kind,status,attempt_count,created_at,updated_at)
          SELECT ?,?,'WHATSAPP_TEST_BUDGET','SENDING',1,?,? WHERE
          (SELECT COALESCE(SUM(attempt_count),0) FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET' AND (idempotency_key LIKE ? || '%' OR idempotency_key LIKE ? || '%')) < ?
          AND NOT EXISTS(SELECT 1 FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET' AND status IN ('UNKNOWN','SENDING') AND (idempotency_key LIKE ? || '%' OR idempotency_key LIKE ? || '%'))
          ON CONFLICT(idempotency_key) DO NOTHING`).bind(crypto.randomUUID(), key, now, now, prefix, legacyPrefix, attemptLimit, prefix, legacyPrefix).run();
      } catch { throw new Error("WHATSAPP_TEST_BUDGET_UNAVAILABLE"); }
      if (Number(reservation.meta?.changes ?? 0) < 1) {
        const existing = await db.prepare("SELECT status FROM outbound_messages WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(key).first<{ status: string }>();
        if (existing) throw new Error(existing.status === "UNKNOWN" || existing.status === "SENDING" ? "WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED" : "WHATSAPP_TEST_DUPLICATE_SUPPRESSED");
        const unresolved = await db.prepare("SELECT 1 AS found FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET' AND status IN ('UNKNOWN','SENDING') AND (idempotency_key LIKE ? || '%' OR idempotency_key LIKE ? || '%') LIMIT 1").bind(prefix, legacyPrefix).first<{ found: number }>();
        throw new Error(unresolved ? "WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED" : "WHATSAPP_TEST_BUDGET_EXHAUSTED");
      }
      try { assertWindow(); }
      catch (error) {
        await db.prepare("UPDATE outbound_messages SET status='BLOCKED',last_error='WHATSAPP_TEST_WINDOW_EXPIRED',updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(clock().toISOString(), key).run();
        throw error;
      }
      try {
        const result = await performSend();
        await db.prepare("UPDATE outbound_messages SET status='SENT',provider_message_id=?,updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(getProviderMessageId?.(result) ?? null, clock().toISOString(), key).run();
        return result;
      } catch (error) {
        const code = error instanceof Error ? error.message : "";
        const status = /^META_MESSAGE_SEND_4\\d\\d$/.test(code) || /^META_MEDIA_UPLOAD_4\\d\\d$/.test(code) ? "REJECTED" : "UNKNOWN";
        await db.prepare("UPDATE outbound_messages SET status=?,last_error=?,updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(status, status === "UNKNOWN" ? "WHATSAPP_TEST_ACCEPTANCE_UNKNOWN" : code, clock().toISOString(), key).run();
        throw new Error(status === "UNKNOWN" ? "WHATSAPP_TEST_ACCEPTANCE_UNKNOWN" : "WHATSAPP_TEST_PROVIDER_REJECTED");
      }
    }
  };
}

function testWindow(settings: WhatsAppTestBudgetSettings, now: Date): { startMs: number; prefix: string } {
  if (settings.deploymentState !== "ISOLATED_WHATSAPP_TEST") throw new Error("WHATSAPP_TEST_ISOLATION_REQUIRED");
  if (!settings.recipient || !/^\+?\d{8,15}$/.test(settings.recipient)) throw new Error("WHATSAPP_TEST_RECIPIENT_NOT_CONFIGURED");
  const startMs = Date.parse(settings.windowStart ?? "");
  if (!Number.isSafeInteger(startMs) || new Date(startMs).toISOString() !== settings.windowStart) throw new Error("WHATSAPP_TEST_WINDOW_INVALID");
  if (now.getTime() < startMs) throw new Error("WHATSAPP_TEST_WINDOW_NOT_STARTED");
  if (now.getTime() >= startMs + WHATSAPP_TEST_WINDOW_MS) throw new Error("WHATSAPP_TEST_WINDOW_EXPIRED");
  return { startMs, prefix: `whatsapp_test_budget:${startMs}:` };
}

async function payloadFingerprint(payload: unknown): Promise<string> {
  const source = payload && typeof payload === "object" && !Array.isArray(payload)
    ? Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "to"))
    : payload;
  const bytes = new TextEncoder().encode(JSON.stringify(source));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export function createWhatsAppTestOutboundGuard(
  db: D1Database,
  settings: WhatsAppTestBudgetSettings,
  clock: () => Date = () => new Date()
): WhatsAppOutboundGuard | undefined {
  if (settings.enabled !== "true") return undefined;

  const assertRecipient = (to: string) => {
    testWindow(settings, clock());
    if (!/^\+?\d{8,15}$/.test(to)) throw new Error("WHATSAPP_TEST_RECIPIENT_REJECTED");
    if (normalizedPhone(to) !== normalizedPhone(settings.recipient ?? "")) throw new Error("WHATSAPP_TEST_RECIPIENT_REJECTED");
  };

  return {
    assertRecipient,
    async send<T>(to: string, payload: unknown, performSend: () => Promise<T>, getProviderMessageId?: (result: T) => string | undefined): Promise<T> {
      assertRecipient(to);
      const { startMs, prefix } = testWindow(settings, clock());
      const windowStart = new Date(startMs).toISOString();
      let anchor: { created_at: string } | null;
      try {
        await db.prepare(`INSERT INTO outbound_messages (id,idempotency_key,kind,status,attempt_count,created_at,updated_at)
          VALUES (?,?,'WHATSAPP_TEST_WINDOW','ACTIVE',0,?,?) ON CONFLICT(idempotency_key) DO NOTHING`)
          .bind(crypto.randomUUID(), "whatsapp_test_window_anchor", windowStart, windowStart).run();
        anchor = await db.prepare("SELECT created_at FROM outbound_messages WHERE idempotency_key=? AND kind='WHATSAPP_TEST_WINDOW'").bind("whatsapp_test_window_anchor").first<{ created_at: string }>();
      } catch {
        throw new Error("WHATSAPP_TEST_BUDGET_UNAVAILABLE");
      }
      if (!anchor) throw new Error("WHATSAPP_TEST_BUDGET_UNAVAILABLE");
      if (anchor.created_at !== windowStart) throw new Error("WHATSAPP_TEST_WINDOW_MISMATCH");
      const fingerprint = await payloadFingerprint(payload);
      testWindow(settings, clock());
      const idempotencyKey = `${prefix}${fingerprint}`;
      const now = clock().toISOString();
      let reservation: D1Result;
      try {
        reservation = await db.prepare(`INSERT INTO outbound_messages (id,idempotency_key,kind,status,attempt_count,created_at,updated_at)
          SELECT ?,?,'WHATSAPP_TEST_BUDGET','SENDING',1,?,?
          WHERE (SELECT COALESCE(SUM(attempt_count),0) FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET' AND substr(idempotency_key,1,?)=?) < ?
            AND NOT EXISTS (SELECT 1 FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET' AND status IN ('UNKNOWN','SENDING') AND substr(idempotency_key,1,?)=?)
          ON CONFLICT(idempotency_key) DO NOTHING`)
          .bind(crypto.randomUUID(), idempotencyKey, now, now, prefix.length, prefix, WHATSAPP_TEST_MESSAGE_LIMIT, prefix.length, prefix)
          .run();
      } catch {
        throw new Error("WHATSAPP_TEST_BUDGET_UNAVAILABLE");
      }
      if (Number(reservation.meta?.changes ?? 0) < 1) {
        let existing: { status: string } | null;
        try { existing = await db.prepare("SELECT status FROM outbound_messages WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(idempotencyKey).first<{ status: string }>(); }
        catch { throw new Error("WHATSAPP_TEST_BUDGET_UNAVAILABLE"); }
        if (existing) throw new Error(existing.status === "UNKNOWN" || existing.status === "SENDING" ? "WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED" : "WHATSAPP_TEST_DUPLICATE_SUPPRESSED");
        else {
        const unresolved = await db.prepare("SELECT 1 AS found FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET' AND status IN ('UNKNOWN','SENDING') AND substr(idempotency_key,1,?)=?").bind(prefix.length, prefix).first().catch(() => ({ found: 1 }));
        if (unresolved) throw new Error("WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED");
        throw new Error("WHATSAPP_TEST_BUDGET_EXHAUSTED");
        }
      }

      let result: T;
      try { testWindow(settings, clock()); }
      catch (error) {
        try { await db.prepare("UPDATE outbound_messages SET status='BLOCKED',last_error='WHATSAPP_TEST_WINDOW_EXPIRED',updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(clock().toISOString(), idempotencyKey).run(); } catch { /* The reservation remains counted. */ }
        throw error;
      }
      try { result = await performSend(); }
      catch (error) {
        const failureCode = error instanceof Error ? error.message : "";
        if (/^META_MESSAGE_SEND_4\d\d$/.test(failureCode) || /^META_MEDIA_UPLOAD_4\d\d$/.test(failureCode)) {
          try { await db.prepare("UPDATE outbound_messages SET status='REJECTED',last_error=?,updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(failureCode, clock().toISOString(), idempotencyKey).run(); } catch { /* The SENDING reservation remains counted. */ }
          throw new Error("WHATSAPP_TEST_PROVIDER_REJECTED");
        }
        try { await db.prepare("UPDATE outbound_messages SET status='UNKNOWN',last_error='WHATSAPP_TEST_ACCEPTANCE_UNKNOWN',updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(clock().toISOString(), idempotencyKey).run(); } catch { /* The SENDING reservation remains counted and blocks stale attempts. */ }
        throw new Error("WHATSAPP_TEST_ACCEPTANCE_UNKNOWN");
      }
      try { await db.prepare("UPDATE outbound_messages SET status='SENT',provider_message_id=?,updated_at=? WHERE idempotency_key=? AND kind='WHATSAPP_TEST_BUDGET'").bind(getProviderMessageId?.(result) ?? null, clock().toISOString(), idempotencyKey).run(); } catch { /* The durable SENDING reservation still counts. */ }
      return result;
    }
  };
}

export function createWhatsAppRelayRecipientBlocker(enabled: string | undefined, recipient: string | undefined): WhatsAppOutboundGuard | undefined {
  if (enabled !== "true" || !recipient || !/^\+?\d{8,15}$/.test(recipient)) return undefined;
  const blockedRecipient = normalizedPhone(recipient);
  const assertRecipient = (to: string) => {
    if (normalizedPhone(to) === blockedRecipient) throw new Error("WHATSAPP_TEST_RECIPIENT_ROUTED_TO_CANDIDATE");
  };
  return {
    assertRecipient,
    async send<T>(to: string, _payload: unknown, performSend: () => Promise<T>): Promise<T> {
      assertRecipient(to);
      return performSend();
    }
  };
}
