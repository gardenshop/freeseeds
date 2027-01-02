// GFS-COEX-VOICE-PILOT-001. Up to three recorded Urdu reminders with fresh order buttons for a customer who is stuck
// after the welcome. TESTER_ONLY admits the allowlist; "true" admits customers of the second (coexistence) number only.
// For them the timed V01 also needs VOICE_TIMED_REMINDER_FROM. Both messages leave through the shared free-only sender,
// so nothing paid can be sent from here.
import { evaluateStoredFreeWhatsAppOutbound } from "../../../packages/core/src/free-messaging.js";
import { freeServicePolicy, freeServiceUsage, senderOf } from "../../../packages/core/src/free-service-allowance.js";
import { activeChannel } from "./whatsapp-channels";

export type VoicePilotEnv = { VOICE_REMINDER_PILOT?: string; VOICE_REMINDER_TESTERS?: string; VOICE_TIMED_REMINDER_FROM?: string };

export const VOICE_MAX_EPISODES = 3;
/** Messages this soon after the welcome or a reminder belong to the same moment and get nothing new. */
export const VOICE_COOLDOWN_MS = 60_000;
export const VOICE_TIMER_DELAY_MS = 5 * 60_000;
/** A customer who opened the order form is left this long after the last thing the form did, as they may still be filling it in. */
export const VOICE_FORM_QUIET_MS = 10 * 60_000;
/** After an outage an old silence is left alone. */
export const VOICE_TIMER_LATEST_MS = 30 * 60_000;
const JOURNEY_MS = 24 * 3_600_000;
const STALE_CLAIM_MS = 2 * 60_000;
/** Outside an ad window a reminder may use the monthly free messages only while this many stay unused, so that order
 *  replies are not starved by reminders. Past that, the timed V01 is not sent and a typed message gets the form button alone. */
export const VOICE_ALLOWANCE_RESERVE = 400;

/** Recordings approved by the owner (2026-12-31), held in private storage and checked before use. */
export const VOICE_AUDIO = [
  { key: "voice/v01-a2cdb4cc800d.ogg", sha256: "a2cdb4cc800d0845a814a9206141df001587f8a9efbcd783ab3c6e6390ceb94b" },
  { key: "voice/v02-96cace1448ed.ogg", sha256: "96cace1448eda747eda54b7d83a40e9af0b5d36b4718107d63221918695ca1d0" },
  { key: "voice/v03-5334ed4fcaa0.ogg", sha256: "5334ed4fcaa09fde03256569afd5421d5d5c52f833537767054af2e048e92142" }
] as const;

// After the recording: a form button, which opens the order form in one tap (WhatsApp cannot mix it with reply
// buttons), then the two how-to reply buttons, which answer with the guide video.
export const VOICE_FORM = { body: "👇 نیچے بٹن دبائیں 👇", cta: "Order Now|آرڈر کریں" } as const;
export const VOICE_CONTROL = {
  body: "آرڈر کرنے کا طریقہ دیکھیں 👇",
  buttons: [{ id: "VOICE_HOWTO_UR", title: "آرڈر کیسے کریں؟" }, { id: "VOICE_HOWTO_EN", title: "How to Order?" }]
} as const;

const digits = (value: string | undefined) => String(value ?? "").replace(/\D/g, "");

/** Public release (owner, 2026-12-31): the second number only. The original number is never admitted by it. */
export async function voiceAdmits(env: VoicePilotEnv, db: D1Database, waId: string): Promise<boolean> {
  if (env.VOICE_REMINDER_PILOT === "true") return (await activeChannel(db, waId)) === "COEX";
  return voicePilotAdmits(env, waId);
}

export function voicePilotAdmits(env: VoicePilotEnv, waId: string): boolean {
  if (env.VOICE_REMINDER_PILOT !== "TESTER_ONLY") return false;
  return String(env.VOICE_REMINDER_TESTERS ?? "").split(",").map(digits).filter(Boolean).includes(digits(waId));
}

/** The earliest welcome the timed V01 may follow, or undefined when it is off. Public use needs a stated start, so
 *  nobody welcomed before the release is reminded. */
export function voiceTimerFrom(env: VoicePilotEnv): number | undefined {
  if (env.VOICE_REMINDER_PILOT === "TESTER_ONLY") return 0;
  if (env.VOICE_REMINDER_PILOT !== "true") return undefined;
  const from = Date.parse(env.VOICE_TIMED_REMINDER_FROM ?? "");
  return Number.isFinite(from) ? from : undefined;
}

/** Only an unmistakable request to order. Not a keyword bank. */
export function orderRequest(text: unknown): "WELCOME_ORDER_EN" | "WELCOME_ORDER_UR" | undefined {
  if (typeof text !== "string") return undefined;
  const value = text.replace(/[\u200e\u200f]/g, "").trim().replace(/[.!۔]+$/, "").replace(/\s+/g, " ").toLowerCase();
  if (value === "order now" || value === "order") return "WELCOME_ORDER_EN";
  if (value === "آرڈر کریں" || value === "آرڈر") return "WELCOME_ORDER_UR";
  return undefined;
}

/** The recording the Super Admin has active in the response bank. Before migration 0085 the released recordings are used. */
async function bankRecording(db: D1Database, episode: number): Promise<{ key: string; sha256: string } | undefined> {
  const released = VOICE_AUDIO[episode - 1];
  if (!released) return undefined;
  const id = `reminder.v0${episode}`;
  let row: { enabled: number; content_json: string | null } | null;
  try {
    row = await db.prepare("SELECT i.enabled,(SELECT v.content_json FROM response_versions v WHERE v.intent_id=i.id AND v.part='UR_VOICE' AND v.state='ACTIVE') AS content_json FROM response_intents i WHERE i.id=?").bind(id).first();
  } catch (error) { return /no such table/i.test(String(error)) ? released : undefined; }
  if (!row) return released;
  if (!Number(row.enabled) || !row.content_json) return undefined;
  const content = JSON.parse(row.content_json) as { key?: string; sha256?: string };
  return content.key && content.sha256 ? { key: content.key, sha256: content.sha256 } : undefined;
}

export async function voiceAudio(db: D1Database, bucket: R2Bucket, episode: number): Promise<{ body: ArrayBuffer; mimeType: "audio/ogg"; filename: string } | undefined> {
  try {
    const audio = await bankRecording(db, episode);
    if (!audio) return undefined;
    const body = await (await bucket.get(audio.key))?.arrayBuffer();
    if (!body) return undefined;
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", body))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return digest === audio.sha256 ? { body, mimeType: "audio/ogg", filename: `v0${episode}.ogg` } : undefined;
  } catch { return undefined; }
}

export type VoiceJourney = { id: string; wa_id: string; started_at: string; stopped_at: string | null; stop_reason: string | null; review_at: string | null };

export async function currentVoiceJourney(db: D1Database, waId: string, now: Date): Promise<VoiceJourney | null> {
  return db.prepare("SELECT id,wa_id,started_at,stopped_at,stop_reason,review_at FROM voice_journeys WHERE wa_id=? AND started_at>? ORDER BY started_at DESC LIMIT 1")
    .bind(waId, new Date(now.getTime() - JOURNEY_MS).toISOString()).first<VoiceJourney>();
}

/** Called when a welcome has been accepted. A repeated welcome (START) does not reset the three-reminder limit. */
export async function startVoiceJourney(db: D1Database, waId: string, now = new Date()): Promise<void> {
  await db.prepare("INSERT INTO voice_journeys(id,wa_id,started_at) SELECT ?1,?2,?3 WHERE NOT EXISTS(SELECT 1 FROM voice_journeys WHERE wa_id=?2 AND started_at>?4)")
    .bind(crypto.randomUUID(), waId, now.toISOString(), new Date(now.getTime() - JOURNEY_MS).toISOString()).run();
}

export async function stopVoiceJourney(db: D1Database, journeyId: string, reason: string, now = new Date()): Promise<void> {
  await db.prepare("UPDATE voice_journeys SET stopped_at=?,stop_reason=? WHERE id=? AND stopped_at IS NULL").bind(now.toISOString(), reason, journeyId).run();
}

/** Why this customer must not be reminded any more, from stored records. */
export async function voiceStopReason(db: D1Database, journey: VoiceJourney): Promise<string | undefined> {
  const row = await db.prepare(`SELECT
      EXISTS(SELECT 1 FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=?1 AND o.created_at>=?2) OR EXISTS(SELECT 1 FROM whatsapp_flow_drafts d WHERE d.wa_id=?1 AND d.order_id IS NOT NULL AND d.updated_at>=?2) AS ordered,
      EXISTS(SELECT 1 FROM whatsapp_conversations w WHERE w.wa_id=?1 AND w.state NOT IN ('NEW','LANGUAGE')) AS stepped,
      EXISTS(SELECT 1 FROM coex_conversation_control k WHERE k.wa_id=?3 AND k.last_echo_at>=?2) AS staffed,
      EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs x WHERE x.wa_id=?1 OR x.customer_id IN (SELECT id FROM customers WHERE wa_id=?1))
        OR EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='AD_MEASUREMENT_OPT_OUT' AND a.entity_id=?1) AS opted_out`)
    .bind(journey.wa_id, journey.started_at, digits(journey.wa_id)).first<Record<"ordered" | "stepped" | "staffed" | "opted_out", number>>();
  if (!row) return "STATE_UNREADABLE";
  if (Number(row.opted_out)) return "OPTED_OUT";
  if (Number(row.ordered)) return "ORDERED";
  if (Number(row.staffed)) return "STAFF_TAKEOVER";
  if (Number(row.stepped)) return "ORDER_STEP_ENTERED";
  return undefined;
}

/** One statement, so concurrent events and repeated webhooks can never claim the same or an extra reminder. */
async function claimEpisode(db: D1Database, journeyId: string, trigger: "TIMER" | "MESSAGE", inboundHash: string | null, now: Date): Promise<number | undefined> {
  const before = new Date(now.getTime() - VOICE_COOLDOWN_MS).toISOString();
  const row = await db.prepare(`INSERT OR IGNORE INTO voice_reminders(journey_id,episode,trigger_kind,inbound_hash,status,claimed_at,updated_at)
      SELECT ?1,(SELECT COUNT(*)+1 FROM voice_reminders WHERE journey_id=?1),?2,?3,'CLAIMED',?4,?4
      WHERE (SELECT COUNT(*) FROM voice_reminders WHERE journey_id=?1)<?5
        AND NOT EXISTS(SELECT 1 FROM voice_reminders WHERE journey_id=?1 AND claimed_at>?6)
        AND EXISTS(SELECT 1 FROM voice_journeys WHERE id=?1 AND stopped_at IS NULL AND review_at IS NULL AND started_at<=?6)
      RETURNING episode`)
    .bind(journeyId, trigger, inboundHash, now.toISOString(), trigger === "TIMER" ? 1 : VOICE_MAX_EPISODES, before).first<{ episode: number }>();
  return row ? Number(row.episode) : undefined;
}

/** Whether the monthly free messages can carry this many more and still keep the reserve. */
export async function allowanceSpare(db: D1Database, waId: string, now: Date, messages = 3): Promise<boolean> {
  const policy = freeServicePolicy();
  if (!policy) return false;
  const usage = await freeServiceUsage(db, await senderOf(db, waId), policy.cap, now);
  return !usage.paidSeen && !usage.error && usage.used + messages <= usage.cap - VOICE_ALLOWANCE_RESERVE;
}

/** All three messages go only under a proven ad window or from the allowance above the reserve. */
async function freeSends(db: D1Database, waId: string, now: Date): Promise<1 | 3> {
  const decision = await evaluateStoredFreeWhatsAppOutbound(db, waId, "ur", now);
  if (decision.eligible && decision.basis === "FEP") return 3;
  return await allowanceSpare(db, waId, now) ? 3 : 1;
}

export type VoicePorts = {
  bucket: R2Bucket;
  /** The shared guarded sender. `key` makes each part send at most once. */
  sendAudio(audio: { body: ArrayBuffer; mimeType: "audio/ogg"; filename: string }, key: string): Promise<boolean>;
  sendForm(key: string): Promise<boolean>;
  sendControl(key: string): Promise<boolean>;
};

export type VoiceResult = "SENT" | "NOT_DUE" | "STOPPED" | "REVIEW" | "COOLDOWN" | "NOT_SENT";

export async function runVoiceEpisode(db: D1Database, journey: VoiceJourney, trigger: "TIMER" | "MESSAGE", inboundHash: string | null, ports: VoicePorts, now = new Date()): Promise<VoiceResult> {
  if (journey.stopped_at) return "STOPPED";
  if (journey.review_at) return "REVIEW";
  const stop = await voiceStopReason(db, journey);
  if (stop) { await stopVoiceJourney(db, journey.id, stop, now); return "STOPPED"; }
  const episode = await claimEpisode(db, journey.id, trigger, inboundHash, now);
  if (!episode) return trigger === "TIMER" ? "NOT_DUE" : "COOLDOWN";

  const key = `voice_reminder:${journey.id}:${episode}`;
  const capacity = await freeSends(db, journey.wa_id, now);
  const audio = capacity === 3 ? await voiceAudio(db, ports.bucket, episode) : undefined;
  const audioSent = audio ? await ports.sendAudio(audio, `${key}:audio`) : false;
  const formSent = await ports.sendForm(`${key}:form`);
  // With only one free send assured, the form button alone goes; the how-to buttons stand in if there is no form.
  const howtoSent = capacity === 3 || !formSent ? await ports.sendControl(`${key}:control`) : false;
  const controlSent = formSent || howtoSent;

  let status = controlSent ? (audioSent ? (formSent && howtoSent ? "SENT" : "PARTIAL") : "CONTROL_ONLY") : audioSent ? "PARTIAL" : "FAILED";
  let reason: string | null = !audioSent ? (capacity === 1 ? "ONE_FREE_SEND" : !audio ? "AUDIO_UNAVAILABLE" : "AUDIO_NOT_SENT") : !formSent ? "FORM_NOT_SENT" : !howtoSent ? "HOWTO_NOT_SENT" : null;
  if (!controlSent) {
    const row = await db.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(`${key}:control`).first<{ status: string; last_error: string | null }>();
    reason = row?.last_error ?? "CONTROL_NOT_SENT";
    if (row?.status === "UNKNOWN_ACCEPTANCE") status = "UNKNOWN";
    if (reason.startsWith("FREE_MESSAGE_BLOCKED:")) {
      if (!audioSent) status = "BLOCKED";
      await db.prepare("UPDATE voice_journeys SET blocked_reason=? WHERE id=?").bind(reason, journey.id).run();
      await stopVoiceJourney(db, journey.id, "NO_FREE_SEND", now);
    }
  }
  await db.prepare("UPDATE voice_reminders SET status=?,reason=?,updated_at=? WHERE journey_id=? AND episode=?").bind(status, reason, now.toISOString(), journey.id, episode).run();
  if (episode === VOICE_MAX_EPISODES) await db.prepare("UPDATE voice_journeys SET review_at=? WHERE id=? AND review_at IS NULL").bind(now.toISOString(), journey.id).run();
  return controlSent || audioSent ? "SENT" : "NOT_SENT";
}

export type VoiceTimerPorts = {
  /** Epoch milliseconds; journeys started earlier are never timed. */
  from: number;
  admits(waId: string): boolean | Promise<boolean>;
  humanOwned(waId: string): Promise<boolean>;
  episodePorts(waId: string, inboundId: string, useAllowance: boolean): VoicePorts;
};

/** The one timed reminder (V01). It goes under a free ad window or, failing that, from the monthly free messages above
 *  the reserve; otherwise nothing is sent and the reason is kept. */
export async function runVoiceTimer(db: D1Database, ports: VoiceTimerPorts, now: Date): Promise<{ sent: number; blocked: number }> {
  const counts = { sent: 0, blocked: 0 };
  // A claim left open by a restart may or may not have been sent: it is closed as unknown and never sent again.
  await db.prepare("UPDATE voice_reminders SET status='UNKNOWN',reason='INTERRUPTED_NOT_RESENT',updated_at=? WHERE status='CLAIMED' AND claimed_at<?")
    .bind(now.toISOString(), new Date(now.getTime() - STALE_CLAIM_MS).toISOString()).run();
  const rows = (await db.prepare(`SELECT j.id,j.wa_id,j.started_at,j.stopped_at,j.stop_reason,j.review_at,w.last_inbound_at,w.last_inbound_message_id,
        (SELECT MAX(e.last_at) FROM whatsapp_flow_drafts d JOIN whatsapp_flow_events e ON e.token_hash=d.token_hash WHERE d.wa_id=j.wa_id AND e.event IN ('OPENED','SHOWN') AND e.last_at>=j.started_at) AS form_at
      FROM voice_journeys j JOIN whatsapp_conversations w ON w.wa_id=j.wa_id
      WHERE j.started_at>? AND j.started_at<=? AND j.stopped_at IS NULL AND j.review_at IS NULL
        AND (j.started_at>=? OR w.last_inbound_at>=? OR EXISTS(SELECT 1 FROM whatsapp_flow_drafts d JOIN whatsapp_flow_events e ON e.token_hash=d.token_hash WHERE d.wa_id=j.wa_id AND e.event IN ('OPENED','SHOWN') AND e.last_at>=?))
        AND NOT EXISTS(SELECT 1 FROM voice_reminders r WHERE r.journey_id=j.id) ORDER BY j.started_at LIMIT 50`)
    .bind(new Date(Math.max(now.getTime() - JOURNEY_MS, ports.from)).toISOString(), new Date(now.getTime() - VOICE_TIMER_DELAY_MS).toISOString(),
      // Only journeys still inside the late limit are read, so old silent chats cannot crowd out new ones.
      new Date(now.getTime() - VOICE_TIMER_LATEST_MS).toISOString(), new Date(now.getTime() - VOICE_TIMER_LATEST_MS).toISOString(), new Date(now.getTime() - VOICE_TIMER_LATEST_MS).toISOString())
    .all<VoiceJourney & { last_inbound_at: string | null; last_inbound_message_id: string | null; form_at: string | null }>()).results ?? [];
  for (const journey of rows) {
    if (!journey.last_inbound_message_id || !await ports.admits(journey.wa_id)) continue;
    const quiet = now.getTime() - Math.max(Date.parse(journey.started_at), Date.parse(journey.last_inbound_at ?? "") || 0, Date.parse(journey.form_at ?? "") || 0);
    if (quiet < (journey.form_at ? VOICE_FORM_QUIET_MS : VOICE_TIMER_DELAY_MS) || quiet > VOICE_TIMER_LATEST_MS) continue;
    if (await ports.humanOwned(journey.wa_id)) continue;
    const decision = await evaluateStoredFreeWhatsAppOutbound(db, journey.wa_id, "ur", now);
    const adWindow = decision.eligible && decision.basis === "FEP";
    if (!adWindow && !await allowanceSpare(db, journey.wa_id, now)) {
      await db.prepare("UPDATE voice_journeys SET blocked_reason='TIMED_REMINDER_NEEDS_FREE_AD_WINDOW' WHERE id=?").bind(journey.id).run();
      counts.blocked += 1;
      continue;
    }
    if (await runVoiceEpisode(db, journey, "TIMER", null, ports.episodePorts(journey.wa_id, journey.last_inbound_message_id, !adWindow), now) === "SENT") counts.sent += 1;
  }
  return counts;
}
