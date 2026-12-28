// GFS-WA-COEX-005: D1 persistence and webhook integration for the pure coexistence module.
// Everything here is inert unless COEX_ENABLED === "true" (default off). No message bodies, history or contact
// content are stored. Customer ids never appear in outcomes returned to callers other than as the chat key.
import {
  DEFAULT_CONTROL_CONFIG,
  applyControlEvent,
  decideInbound,
  newControlRecord,
  parseCoexistenceWebhook,
  type ControlConfig,
  type ControlEvent,
  type ControlRecord,
  type ControlState
} from "../../../packages/core/src/coexistence";
import type { WhatsAppOutboundGuard } from "../../../packages/core/src/provider";

export type CoexEnv = {
  COEX_ENABLED?: string;
  /** Digits only, comma separated. Fail closed: empty means no contact is admitted. */
  COEX_TEST_CONTACTS?: string;
  /** Source ids of Get Free Seeds ads. Empty authorises no ad referral. */
  COEX_ALLOWED_AD_SOURCE_IDS?: string;
  /** Exact, case-insensitive first-message keywords that start an automated conversation. */
  COEX_START_KEYWORDS?: string;
  /** The secondary business number's digits, to reject echoes that are not from it. */
  COEX_BUSINESS_NUMBER?: string;
  COEX_AUTO_RESUME?: string;
  COEX_PUBLIC_LEADS?: string;
};

export const coexEnabled = (env: CoexEnv): boolean => env.COEX_ENABLED === "true";
const csv = (value: string | undefined): string[] => (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
const digits = (value: string): string => value.replace(/\D/g, "");
const configFor = (env: CoexEnv): ControlConfig => ({ ...DEFAULT_CONTROL_CONFIG, autoResume: env.COEX_AUTO_RESUME === "true" });

const SELECT_CONTROL = "SELECT state,version,human_until,last_echo_id,last_echo_at,resumed_at FROM coex_conversation_control WHERE wa_id=?";
type ControlRow = { state: ControlState; version: number; human_until: string | null; last_echo_id: string | null; last_echo_at: string | null; resumed_at: string | null };

export async function loadControl(db: D1Database, waId: string): Promise<ControlRecord> {
  const row = await db.prepare(SELECT_CONTROL).bind(waId).first<ControlRow>();
  if (!row) return newControlRecord();
  return {
    state: row.state,
    version: Number(row.version),
    ...(row.human_until ? { humanUntil: row.human_until } : {}),
    ...(row.last_echo_id ? { lastEchoId: row.last_echo_id } : {}),
    ...(row.last_echo_at ? { lastEchoAt: row.last_echo_at } : {}),
    ...(row.resumed_at ? { resumedAt: row.resumed_at } : {})
  };
}

/** Optimistic write: succeeds only if the stored version is still `before.version`. */
async function persist(db: D1Database, waId: string, before: ControlRecord, after: ControlRecord, nowIso: string): Promise<boolean> {
  if (after.version === before.version) return true;
  const result = await db.prepare(`INSERT INTO coex_conversation_control(wa_id,state,version,human_until,last_echo_id,last_echo_at,resumed_at,updated_at) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(wa_id) DO UPDATE SET state=excluded.state,version=excluded.version,human_until=excluded.human_until,last_echo_id=excluded.last_echo_id,last_echo_at=excluded.last_echo_at,resumed_at=excluded.resumed_at,updated_at=excluded.updated_at
    WHERE coex_conversation_control.version=?`)
    .bind(waId, after.state, after.version, after.humanUntil ?? null, after.lastEchoId ?? null, after.lastEchoAt ?? null, after.resumedAt ?? null, nowIso, before.version).run();
  return Number(result.meta.changes) > 0;
}

/** Applies one event with up to three optimistic retries. Returns the final record and the transition outcome. */
export async function applyAndStore(db: D1Database, waId: string, event: ControlEvent, nowIso: string, config: ControlConfig = DEFAULT_CONTROL_CONFIG): Promise<{ record: ControlRecord; outcome: string }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const before = await loadControl(db, waId);
    const { record, outcome } = applyControlEvent(before, event, config);
    if (await persist(db, waId, before, record, nowIso)) return { record, outcome };
  }
  throw new Error("COEX_CONTROL_VERSION_CONFLICT");
}

async function bumpCounter(db: D1Database, field: string, outcome: string, nowIso: string): Promise<void> {
  await db.prepare("INSERT INTO coex_field_counters(day,field,outcome,count) VALUES(?,?,?,1) ON CONFLICT(day,field,outcome) DO UPDATE SET count=count+1")
    .bind(nowIso.slice(0, 10), field.slice(0, 60), outcome.slice(0, 80)).run();
}

export type EchoSummary = { applied: number; duplicate: number; stale: number; notAllowlisted: number; unmapped: number; rejected: number };

/**
 * Handles every non-`messages` change in a verified webhook payload. Echoes are exactly-once by Meta message id.
 * Throws only on a storage failure, so Meta redelivers and the idempotent path finishes the work.
 */
export async function ingestCoexistenceChanges(env: CoexEnv, db: D1Database, payload: unknown, phoneNumberId: string, nowIso: string): Promise<EchoSummary> {
  const summary: EchoSummary = { applied: 0, duplicate: 0, stale: 0, notAllowlisted: 0, unmapped: 0, rejected: 0 };
  const parsed = parseCoexistenceWebhook(payload, phoneNumberId, env.COEX_BUSINESS_NUMBER);
  const allow = new Set(csv(env.COEX_TEST_CONTACTS).map(digits));
  for (const item of parsed.rejected) { summary.rejected += 1; await bumpCounter(db, item.field || "unknown", `REJECTED_${item.reason}`, nowIso); }
  for (const item of parsed.outcomes) await bumpCounter(db, item.field, item.outcome, nowIso);
  for (const event of parsed.accountEvents) await bumpCounter(db, "account_update", `${event.event}${event.reason ? `:${event.reason}` : ""}`, nowIso);
  for (const echo of parsed.echoes) {
    const claim = await db.prepare("INSERT OR IGNORE INTO coex_echo_events(echo_id,outcome,echo_at,created_at) VALUES(?,?,?,?)").bind(echo.id, "CLAIMED", echo.at, nowIso).run();
    if (Number(claim.meta.changes) < 1) {
      const existing = await db.prepare("SELECT outcome FROM coex_echo_events WHERE echo_id=?").bind(echo.id).first<{ outcome: string }>();
      if (existing?.outcome !== "CLAIMED") { summary.duplicate += 1; continue; }
    }
    const finish = (outcome: string) => db.prepare("UPDATE coex_echo_events SET outcome=? WHERE echo_id=?").bind(outcome, echo.id).run();
    const ref = echo.toRef ?? "";
    if (!/^\+?\d{7,15}$/.test(ref)) { summary.unmapped += 1; await finish("ECHO_UNMAPPED_USER_ID"); continue; }
    const waId = digits(ref);
    if (env.COEX_PUBLIC_LEADS !== "true" && !allow.has(waId)) { summary.notAllowlisted += 1; await finish("ECHO_CONTACT_NOT_ALLOWLISTED"); continue; }
    const result = await applyAndStore(db, waId, { kind: "STAFF_ECHO", id: echo.id, at: echo.at }, nowIso, configFor(env));
    if (result.outcome === "STALE_ECHO") summary.stale += 1;
    else if (result.outcome === "DUPLICATE_ECHO") summary.duplicate += 1;
    else summary.applied += 1;
    await finish(result.outcome);
  }
  return summary;
}

export type CoexInboundEvent = { id: string; from: string; kind: string; payload?: unknown; referral?: { sourceId?: string } };
export type CoexSuppression = { id: string; outcome: string };

/**
 * Splits inbound customer events into those the bot may answer and those that get a named suppression.
 * Default deny: only allowlisted contacts in authorised conversations are answered, and never while a human owns the chat.
 * A customer's image or document during a takeover is still passed on so receipt intake is never dropped.
 */
export async function filterInboundForCoexistence<T extends CoexInboundEvent>(env: CoexEnv, db: D1Database, events: T[], nowIso: string): Promise<{ kept: T[]; suppressed: CoexSuppression[] }> {
  const allow = new Set(csv(env.COEX_TEST_CONTACTS).map(digits));
  const adSources = csv(env.COEX_ALLOWED_AD_SOURCE_IDS);
  const keywords = csv(env.COEX_START_KEYWORDS).map((word) => word.toLowerCase());
  const config = configFor(env);
  const kept: T[] = [];
  const suppressed: CoexSuppression[] = [];
  for (const event of events) {
    const waId = digits(event.from);
    if (env.COEX_PUBLIC_LEADS !== "true" && allow.size === 0) { suppressed.push({ id: event.id, outcome: "COEX_NO_ALLOWLIST_CONFIGURED" }); continue; }
    if (env.COEX_PUBLIC_LEADS !== "true" && !allow.has(waId)) { suppressed.push({ id: event.id, outcome: "COEX_CONTACT_NOT_ALLOWLISTED" }); continue; }
    const body = (event.payload as { text?: { body?: unknown } } | undefined)?.text?.body;
    const text = typeof body === "string" ? body.trim().toLowerCase() : "";
    const existing = await db.prepare("SELECT 1 AS present FROM whatsapp_conversations WHERE wa_id=? AND state<>'NEW'").bind(event.from).first<{ present: number }>();
    const before = await loadControl(db, waId);
    const { decision, record } = decideInbound(before, {
      ...(event.referral?.sourceId ? { adReferralSourceId: event.referral.sourceId } : {}),
      allowedAdSourceIds: adSources.includes("*") && event.referral?.sourceId ? [event.referral.sourceId] : adSources,
      // "*" (owner, 2026-12-28): any customer message starts the flow, as on the original number.
      startedByApprovedKeyword: keywords.includes("*") || (text !== "" && keywords.includes(text)),
      hasGfsLeadOrOrder: Boolean(existing)
    }, nowIso, config);
    await persist(db, waId, before, record, nowIso).catch(() => false);
    if (decision.action === "NO_REPLY") {
      if (decision.outcome === "HUMAN_OWNED_NO_BOT_REPLY" && event.kind === "media") { kept.push(event); continue; }
      suppressed.push({ id: event.id, outcome: decision.outcome });
      continue;
    }
    if (record.state === "BOT_RESUMED") await applyAndStore(db, waId, { kind: "BOT_REPLIED", at: nowIso }, nowIso, config);
    kept.push(event);
  }
  return { kept, suppressed };
}

/** Staff control, called only through the authenticated control surface. */
export async function setControl(db: D1Database, waId: string, action: "RETURN_TO_BOT" | "CLOSE", nowIso: string, config: ControlConfig = DEFAULT_CONTROL_CONFIG): Promise<{ state: ControlState; outcome: string }> {
  const event: ControlEvent = action === "CLOSE" ? { kind: "CLOSE", at: nowIso } : { kind: "RETURN_TO_BOT", at: nowIso };
  const result = await applyAndStore(db, digits(waId), event, nowIso, config);
  return { state: result.record.state, outcome: result.outcome };
}

const HUMAN_OWNED_STATES: readonly ControlState[] = ["HUMAN_ACTIVE", "BOT_PAUSED", "CONVERSATION_CLOSED"];

/** True while a human owns the chat (or it is closed). Read-only: the human window is evaluated, not persisted. */
export async function chatOwnedByHuman(env: CoexEnv, db: D1Database, waId: string, nowIso: string): Promise<boolean> {
  const rec = await loadControl(db, digits(waId));
  const { record } = applyControlEvent(rec, { kind: "TICK", now: nowIso }, configFor(env));
  return HUMAN_OWNED_STATES.includes(record.state);
}

/**
 * GFS-WA-COEX-006. Wraps the provider's outbound guard so that, with coexistence on, no automated message of any kind
 * (reply, reminder, recovery, notice, alert, payment part) reaches a human-owned chat. The refusal happens before any network
 * call and is classified as a POLICY outcome (permanent, never retried). With coexistence off the base guard is returned
 * unchanged, so production behaviour is identical.
 */
export function withCoexistenceOwnershipGuard(env: CoexEnv, db: D1Database, base: WhatsAppOutboundGuard | undefined): WhatsAppOutboundGuard | undefined {
  if (!coexEnabled(env)) return base;
  return {
    assertRecipient: (to: string) => base?.assertRecipient(to),
    async send<T>(to: string, payload: unknown, performSend: () => Promise<T>, providerMessageId?: (result: T) => string | undefined): Promise<T> {
      if (await chatOwnedByHuman(env, db, to, new Date().toISOString())) throw new Error("COEX_HUMAN_OWNED_NO_AUTOMATED_SEND");
      return base ? base.send(to, payload, performSend, providerMessageId) : performSend();
    }
  };
}
