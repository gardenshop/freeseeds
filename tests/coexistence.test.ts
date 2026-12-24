import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTROL_CONFIG,
  applyControlEvent,
  decideInbound,
  mayImportHistory,
  newControlRecord,
  parseCoexistenceWebhook,
  type AutomationGateInput,
  type ControlRecord
} from "../packages/core/src/coexistence";

// SYNTHETIC: payload shapes are derived from Meta documentation (read 2026-12-24), not captured from a live number.
const PHONE_ID = "900000000000001";
const BUSINESS_DIGITS = "920000000001";
const echoPayload = (items: unknown[], phoneId: string | null = PHONE_ID) => ({
  entry: [{ changes: [{ field: "smb_message_echoes", value: { ...(phoneId ? { metadata: { phone_number_id: phoneId } } : {}), message_echoes: items } }] }]
});
const echo = (id: string, ts: number, extra: Record<string, unknown> = {}) => ({ from: BUSINESS_DIGITS, to: "920000000099", id, timestamp: String(ts), type: "text", text: { body: "x" }, ...extra });

describe("coexistence webhook routing (synthetic)", () => {
  it("C06: parses a staff echo with ISO time and no message body", () => {
    const r = parseCoexistenceWebhook(echoPayload([echo("wamid.A", 1_800_000_000)]), PHONE_ID, BUSINESS_DIGITS);
    expect(r.echoes).toEqual([{ id: "wamid.A", at: new Date(1_800_000_000_000).toISOString(), type: "text", toRef: "920000000099" }]);
    expect(JSON.stringify(r)).not.toContain("body");
  });

  it("rejects an echo for another phone number id and one with no id (fail closed)", () => {
    expect(parseCoexistenceWebhook(echoPayload([echo("a", 1_800_000_000)], "900000000000002"), PHONE_ID).rejected).toEqual([{ field: "smb_message_echoes", reason: "PHONE_NUMBER_ID_MISMATCH" }]);
    expect(parseCoexistenceWebhook(echoPayload([echo("a", 1_800_000_000)], null), PHONE_ID).rejected).toEqual([{ field: "smb_message_echoes", reason: "PHONE_NUMBER_ID_MISSING" }]);
  });

  it("rejects malformed echoes and echoes not sent from the business number", () => {
    const r = parseCoexistenceWebhook(echoPayload([{ id: "", timestamp: "1", type: "text" }, echo("b", 1_800_000_000, { from: "920000000777" })]), PHONE_ID, BUSINESS_DIGITS);
    expect(r.echoes).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual(["ECHO_MALFORMED", "ECHO_FROM_NOT_BUSINESS"]);
  });

  it("C19: history is counted, never returned or imported; a declined history is flagged", () => {
    const payload = { entry: [{ changes: [{ field: "history", value: { metadata: { phone_number_id: PHONE_ID }, history: [{ threads: [{ messages: [{ id: "h1" }, { id: "h2" }] }] }, { errors: [{ code: 2593109 }] }] } }] }] };
    const r = parseCoexistenceWebhook(payload, PHONE_ID);
    expect(r.historyMessageCount).toBe(2);
    expect(r.historyDeclined).toBe(true);
    expect(r.outcomes).toEqual([{ field: "history", outcome: "HISTORY_NOT_IMPORTED_NOT_AUTHORIZED" }]);
    expect(JSON.stringify(r)).not.toContain("h1");
    expect(mayImportHistory(undefined)).toBe(false);
    expect(mayImportHistory({ explicitOwnerApproval: true })).toBe(false);
  });

  it("contact sync is counted only; account_update records the event and reason; unknown fields get a named outcome", () => {
    const payload = { entry: [{ changes: [
      { field: "smb_app_state_sync", value: { metadata: { phone_number_id: PHONE_ID }, state_sync: [{ type: "contact" }, { type: "contact" }] } },
      { field: "account_update", value: { metadata: { phone_number_id: PHONE_ID }, event: "PARTNER_REMOVED", disconnection_info: { reason: "PRIMARY_INACTIVITY" } } },
      { field: "calls", value: { metadata: { phone_number_id: PHONE_ID } } },
      { field: "messages", value: { metadata: { phone_number_id: PHONE_ID }, messages: [{ id: "m" }] } }
    ] }] };
    const r = parseCoexistenceWebhook(payload, PHONE_ID);
    expect(r.stateSyncCount).toBe(2);
    expect(r.accountEvents).toEqual([{ event: "PARTNER_REMOVED", reason: "PRIMARY_INACTIVITY" }]);
    expect(r.outcomes.map((o) => o.outcome)).toEqual(["CONTACT_SYNC_NOT_IMPORTED_NOT_AUTHORIZED", "ACCOUNT_EVENT_RECORDED", "IGNORED_FIELD_CALLS"]);
  });

  it("survives garbage payloads", () => {
    for (const p of [null, undefined, 5, "x", {}, { entry: "no" }, { entry: [{ changes: "no" }] }, { entry: [{ changes: [{ value: {} }] }] }]) {
      expect(() => parseCoexistenceWebhook(p, PHONE_ID)).not.toThrow();
    }
  });
});

describe("human takeover state machine (synthetic)", () => {
  const T0 = "2026-12-25T10:00:00.000Z";
  const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();

  it("C15: a staff echo moves the chat to HUMAN_ACTIVE and extends the window", () => {
    const a = applyControlEvent(newControlRecord(), { kind: "STAFF_ECHO", id: "e1", at: at(0) });
    expect(a.record.state).toBe("HUMAN_ACTIVE");
    expect(a.record.humanUntil).toBe(at(30));
    const b = applyControlEvent(a.record, { kind: "STAFF_ECHO", id: "e2", at: at(10) });
    expect(b.record.humanUntil).toBe(at(40));
  });

  it("a duplicate echo is idempotent and changes nothing", () => {
    const a = applyControlEvent(newControlRecord(), { kind: "STAFF_ECHO", id: "e1", at: at(0) }).record;
    const d = applyControlEvent(a, { kind: "STAFF_ECHO", id: "e1", at: at(0) });
    expect(d.outcome).toBe("DUPLICATE_ECHO");
    expect(d.record).toBe(a);
  });

  it("an echo older than the resume time is never applied", () => {
    let rec = applyControlEvent(newControlRecord(), { kind: "STAFF_ECHO", id: "e1", at: at(0) }).record;
    rec = applyControlEvent(rec, { kind: "RETURN_TO_BOT", at: at(5) }).record;
    const stale = applyControlEvent(rec, { kind: "STAFF_ECHO", id: "e0", at: at(4) });
    expect(stale.outcome).toBe("STALE_ECHO");
    expect(stale.record.state).toBe("BOT_RESUMED");
  });

  it("window expiry pauses (default) or resumes (opt-in); resume then first bot reply returns to BOT_ACTIVE", () => {
    const human = applyControlEvent(newControlRecord(), { kind: "STAFF_ECHO", id: "e1", at: at(0) }).record;
    expect(applyControlEvent(human, { kind: "TICK", now: at(29) }).record.state).toBe("HUMAN_ACTIVE");
    expect(applyControlEvent(human, { kind: "TICK", now: at(31) }).record.state).toBe("BOT_PAUSED");
    const auto = applyControlEvent(human, { kind: "TICK", now: at(31) }, { ...DEFAULT_CONTROL_CONFIG, autoResume: true }).record;
    expect(auto.state).toBe("BOT_RESUMED");
    expect(applyControlEvent(auto, { kind: "BOT_REPLIED", at: at(32) }).record.state).toBe("BOT_ACTIVE");
  });

  it("a closed conversation ignores every event", () => {
    const closed = applyControlEvent(newControlRecord(), { kind: "CLOSE", at: at(0) }).record;
    expect(applyControlEvent(closed, { kind: "STAFF_ECHO", id: "x", at: at(1) }).outcome).toBe("CLOSED_NO_CHANGE");
  });
});

describe("automation gate: default deny (synthetic)", () => {
  const T = "2026-12-25T10:00:00.000Z";
  const gate = (over: Partial<AutomationGateInput> = {}): AutomationGateInput => ({ allowedAdSourceIds: ["ad-gfs-1"], startedByApprovedKeyword: false, hasGfsLeadOrOrder: false, ...over });
  const rec = (): ControlRecord => newControlRecord();

  it("C16: an ordinary existing chat gets no automation and a named reason", () => {
    expect(decideInbound(rec(), gate(), T).decision).toEqual({ action: "NO_REPLY", outcome: "CONVERSATION_NOT_AUTHORIZED" });
  });

  it("an empty ad allowlist authorises nothing, and another brand's ad source is refused", () => {
    expect(decideInbound(rec(), gate({ allowedAdSourceIds: [], adReferralSourceId: "ad-gfs-1" }), T).decision.outcome).toBe("CONVERSATION_NOT_AUTHORIZED");
    expect(decideInbound(rec(), gate({ adReferralSourceId: "ad-other-brand" }), T).decision.outcome).toBe("CONVERSATION_NOT_AUTHORIZED");
  });

  it("a GFS ad referral, an approved keyword or an existing GFS lead is authorised", () => {
    expect(decideInbound(rec(), gate({ adReferralSourceId: "ad-gfs-1" }), T).decision.action).toBe("BOT_REPLY");
    expect(decideInbound(rec(), gate({ startedByApprovedKeyword: true }), T).decision.action).toBe("BOT_REPLY");
    expect(decideInbound(rec(), gate({ hasGfsLeadOrOrder: true }), T).decision.action).toBe("BOT_REPLY");
  });

  it("C15: an authorised chat owned by a human gets no bot reply, with a named reason, until resumed", () => {
    const human = applyControlEvent(rec(), { kind: "STAFF_ECHO", id: "e", at: T }).record;
    const d = decideInbound(human, gate({ hasGfsLeadOrOrder: true }), "2026-12-25T10:05:00.000Z");
    expect(d.decision).toEqual({ action: "NO_REPLY", outcome: "HUMAN_OWNED_NO_BOT_REPLY" });
    const resumed = applyControlEvent(d.record, { kind: "RETURN_TO_BOT", at: "2026-12-25T10:06:00.000Z" }).record;
    expect(decideInbound(resumed, gate({ hasGfsLeadOrOrder: true }), "2026-12-25T10:07:00.000Z").decision.action).toBe("BOT_REPLY");
  });

  it("after the window lapses with auto-resume off the bot stays silent (BOT_PAUSED) and the reason is recorded", () => {
    const human = applyControlEvent(rec(), { kind: "STAFF_ECHO", id: "e", at: T }).record;
    const d = decideInbound(human, gate({ hasGfsLeadOrOrder: true }), "2026-12-25T11:00:00.000Z");
    expect(d.record.state).toBe("BOT_PAUSED");
    expect(d.decision.outcome).toBe("HUMAN_OWNED_NO_BOT_REPLY");
  });

  it("a closed conversation is answered with a named outcome, never dropped", () => {
    const closed = applyControlEvent(rec(), { kind: "CLOSE", at: T }).record;
    expect(decideInbound(closed, gate({ hasGfsLeadOrOrder: true }), T).decision.outcome).toBe("CONVERSATION_CLOSED");
  });
});
