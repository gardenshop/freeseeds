// GFS-WA-COEX: pure coexistence primitives for a number used in both the WhatsApp Business app and Cloud API.
// No I/O, no secrets. Field names follow Meta's documentation read 2026-12-24 (smb_message_echoes, history,
// smb_app_state_sync, account_update). Payload shapes here are documentation-derived and SYNTHETIC until a live
// echo is captured; nothing in this file is evidence of live behaviour.

export type CoexEcho = { id: string; toRef?: string; at: string; type: string };

export type CoexParseResult = {
  echoes: CoexEcho[];
  /** Counts only: history and contact-sync content is never returned, stored or forwarded (C19). */
  historyMessageCount: number;
  historyDeclined: boolean;
  stateSyncCount: number;
  accountEvents: Array<{ event: string; reason?: string }>;
  /** Named outcome for every change that is not an echo, so nothing is dropped silently. */
  outcomes: Array<{ field: string; outcome: string }>;
  rejected: Array<{ field: string; reason: string }>;
};

type Change = { field?: unknown; value?: Record<string, unknown> };

function timestampToIso(raw: unknown): string | undefined {
  const n = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n) || n <= 0) return undefined;
  // Meta sends seconds; tolerate milliseconds.
  const ms = n < 1e11 ? n * 1000 : n;
  return new Date(ms).toISOString();
}

/**
 * Routes a webhook payload by `change.field`. Only changes whose `metadata.phone_number_id` equals
 * `businessPhoneId` are accepted (fail closed: a missing id is rejected, never assumed).
 * Echo records whose `from` is not the business number are rejected as malformed.
 */
export function parseCoexistenceWebhook(payload: unknown, businessPhoneId: string, businessNumberDigits?: string): CoexParseResult {
  const result: CoexParseResult = { echoes: [], historyMessageCount: 0, historyDeclined: false, stateSyncCount: 0, accountEvents: [], outcomes: [], rejected: [] };
  const root = payload && typeof payload === "object" ? payload as { entry?: Array<{ changes?: Change[] }> } : {};
  for (const entry of Array.isArray(root.entry) ? root.entry : []) {
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      const field = typeof change.field === "string" ? change.field : "";
      const value = change.value && typeof change.value === "object" ? change.value : {};
      if (!field) { result.rejected.push({ field: "", reason: "FIELD_MISSING" }); continue; }
      if (field === "messages") continue; // handled by the existing inbound path, unchanged
      const metadata = value.metadata as { phone_number_id?: unknown } | undefined;
      const phoneId = typeof metadata?.phone_number_id === "string" ? metadata.phone_number_id.trim() : "";
      if (!phoneId) { result.rejected.push({ field, reason: "PHONE_NUMBER_ID_MISSING" }); continue; }
      if (phoneId !== businessPhoneId) { result.rejected.push({ field, reason: "PHONE_NUMBER_ID_MISMATCH" }); continue; }
      if (field === "smb_message_echoes") {
        const items = Array.isArray(value.message_echoes) ? value.message_echoes as Array<Record<string, unknown>> : [];
        for (const item of items) {
          const id = typeof item.id === "string" ? item.id.trim() : "";
          const at = timestampToIso(item.timestamp);
          const type = typeof item.type === "string" ? item.type : "";
          const from = typeof item.from === "string" ? item.from.replace(/\D/g, "") : "";
          if (!id || !at || !type) { result.rejected.push({ field, reason: "ECHO_MALFORMED" }); continue; }
          if (businessNumberDigits && from !== businessNumberDigits.replace(/\D/g, "")) { result.rejected.push({ field, reason: "ECHO_FROM_NOT_BUSINESS" }); continue; }
          const toRef = typeof item.to === "string" ? item.to : typeof item.to_user_id === "string" ? item.to_user_id : undefined;
          result.echoes.push({ id, at, type, ...(toRef ? { toRef } : {}) });
        }
        result.outcomes.push({ field, outcome: items.length ? "ECHOES_PARSED" : "ECHO_EMPTY" });
      } else if (field === "history") {
        const threads = Array.isArray(value.history) ? value.history as Array<Record<string, unknown>> : [];
        for (const thread of threads) {
          const errors = Array.isArray(thread.errors) ? thread.errors as Array<{ code?: unknown }> : [];
          if (errors.some((e) => Number(e.code) === 2593109)) result.historyDeclined = true;
          const threadList = Array.isArray(thread.threads) ? thread.threads as Array<{ messages?: unknown[] }> : [];
          for (const t of threadList) result.historyMessageCount += Array.isArray(t.messages) ? t.messages.length : 0;
        }
        result.outcomes.push({ field, outcome: "HISTORY_NOT_IMPORTED_NOT_AUTHORIZED" });
      } else if (field === "smb_app_state_sync") {
        const items = Array.isArray(value.state_sync) ? value.state_sync : [];
        result.stateSyncCount += items.length;
        result.outcomes.push({ field, outcome: "CONTACT_SYNC_NOT_IMPORTED_NOT_AUTHORIZED" });
      } else if (field === "account_update") {
        const event = typeof value.event === "string" ? value.event : "";
        const info = value.disconnection_info as { reason?: unknown } | undefined;
        const reason = typeof info?.reason === "string" ? info.reason : undefined;
        result.accountEvents.push({ event: event || "UNKNOWN", ...(reason ? { reason } : {}) });
        result.outcomes.push({ field, outcome: "ACCOUNT_EVENT_RECORDED" });
      } else {
        result.outcomes.push({ field, outcome: `IGNORED_FIELD_${field.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 40)}` });
      }
    }
  }
  return result;
}

export type ControlState = "BOT_ACTIVE" | "HUMAN_ACTIVE" | "BOT_PAUSED" | "BOT_RESUMED" | "CONVERSATION_CLOSED";

export type ControlRecord = {
  state: ControlState;
  version: number;
  humanUntil?: string;
  lastEchoId?: string;
  lastEchoAt?: string;
  resumedAt?: string;
};

export type ControlEvent =
  | { kind: "STAFF_ECHO"; id: string; at: string }
  | { kind: "TICK"; now: string }
  | { kind: "RETURN_TO_BOT"; at: string }
  | { kind: "BOT_REPLIED"; at: string }
  | { kind: "CLOSE"; at: string };

export type ControlConfig = { humanWindowMs: number; autoResume: boolean };
export const DEFAULT_CONTROL_CONFIG: ControlConfig = { humanWindowMs: 30 * 60 * 1000, autoResume: false };

export type ControlOutcome = "APPLIED" | "DUPLICATE_ECHO" | "STALE_ECHO" | "CLOSED_NO_CHANGE" | "NO_CHANGE";

export function newControlRecord(): ControlRecord { return { state: "BOT_ACTIVE", version: 0 }; }

function bump(prev: ControlRecord, next: Partial<ControlRecord> & { state: ControlState }): ControlRecord {
  return { ...prev, ...next, version: prev.version + 1 };
}

/** Pure transition. Returns the same record (same version) when nothing changes, so callers can compare versions. */
export function applyControlEvent(rec: ControlRecord, event: ControlEvent, config: ControlConfig = DEFAULT_CONTROL_CONFIG): { record: ControlRecord; outcome: ControlOutcome } {
  if (rec.state === "CONVERSATION_CLOSED") return { record: rec, outcome: "CLOSED_NO_CHANGE" };
  switch (event.kind) {
    case "STAFF_ECHO": {
      if (rec.lastEchoId === event.id) return { record: rec, outcome: "DUPLICATE_ECHO" };
      // An older echo is never applied after a newer resume (Task057 rule: an older typed message is never applied).
      if (rec.resumedAt && event.at <= rec.resumedAt) return { record: rec, outcome: "STALE_ECHO" };
      const base = rec.humanUntil && rec.humanUntil > event.at ? rec.humanUntil : event.at;
      const until = new Date(Math.max(Date.parse(base), Date.parse(event.at) + config.humanWindowMs)).toISOString();
      return { record: bump(rec, { state: "HUMAN_ACTIVE", humanUntil: until, lastEchoId: event.id, lastEchoAt: event.at }), outcome: "APPLIED" };
    }
    case "TICK": {
      if (rec.state === "HUMAN_ACTIVE" && rec.humanUntil && event.now >= rec.humanUntil) {
        return config.autoResume
          ? { record: bump(rec, { state: "BOT_RESUMED", resumedAt: event.now }), outcome: "APPLIED" }
          : { record: bump(rec, { state: "BOT_PAUSED" }), outcome: "APPLIED" };
      }
      return { record: rec, outcome: "NO_CHANGE" };
    }
    case "RETURN_TO_BOT":
      if (rec.state === "HUMAN_ACTIVE" || rec.state === "BOT_PAUSED") return { record: bump(rec, { state: "BOT_RESUMED", resumedAt: event.at }), outcome: "APPLIED" };
      return { record: rec, outcome: "NO_CHANGE" };
    case "BOT_REPLIED":
      if (rec.state === "BOT_RESUMED") return { record: bump(rec, { state: "BOT_ACTIVE" }), outcome: "APPLIED" };
      return { record: rec, outcome: "NO_CHANGE" };
    case "CLOSE":
      return { record: bump(rec, { state: "CONVERSATION_CLOSED" }), outcome: "APPLIED" };
  }
}

export type AutomationGateInput = {
  /** Source id of the ad referral stored on this conversation, if any. */
  adReferralSourceId?: string;
  /** Source ids owned by Get Free Seeds ads. An empty list authorises nothing (fail closed). */
  allowedAdSourceIds: readonly string[];
  /** The customer's first inbound message matched an approved start keyword. */
  startedByApprovedKeyword: boolean;
  /** The conversation already has a Get Free Seeds lead or order created by this system. */
  hasGfsLeadOrOrder: boolean;
};

export type InboundDecision =
  | { action: "BOT_REPLY"; outcome: "BOT_REPLY_ALLOWED" }
  | { action: "NO_REPLY"; outcome: "HUMAN_OWNED_NO_BOT_REPLY" | "CONVERSATION_NOT_AUTHORIZED" | "CONVERSATION_CLOSED" };

/**
 * Default-deny: the bot answers a customer message only if the conversation is authorised for GFS automation
 * (C16) and no human owns it (C15). Every refusal carries a named outcome so no inbound message is dropped
 * without a recorded reason.
 */
export function decideInbound(rec: ControlRecord, gate: AutomationGateInput, nowIso: string, config: ControlConfig = DEFAULT_CONTROL_CONFIG): { decision: InboundDecision; record: ControlRecord } {
  const ticked = applyControlEvent(rec, { kind: "TICK", now: nowIso }, config).record;
  if (ticked.state === "CONVERSATION_CLOSED") return { decision: { action: "NO_REPLY", outcome: "CONVERSATION_CLOSED" }, record: ticked };
  const authorised = gate.hasGfsLeadOrOrder || gate.startedByApprovedKeyword
    || (gate.adReferralSourceId !== undefined && gate.allowedAdSourceIds.includes(gate.adReferralSourceId));
  if (!authorised) return { decision: { action: "NO_REPLY", outcome: "CONVERSATION_NOT_AUTHORIZED" }, record: ticked };
  if (ticked.state === "HUMAN_ACTIVE" || ticked.state === "BOT_PAUSED") return { decision: { action: "NO_REPLY", outcome: "HUMAN_OWNED_NO_BOT_REPLY" }, record: ticked };
  return { decision: { action: "BOT_REPLY", outcome: "BOT_REPLY_ALLOWED" }, record: ticked };
}

/** C19: history and contact content are never imported without a separate, explicit owner authorisation. */
export function mayImportHistory(authorisation: { explicitOwnerApproval: boolean } | undefined): false {
  void authorisation;
  return false;
}
