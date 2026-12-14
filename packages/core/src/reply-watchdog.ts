// REPLY-WATCHDOG: alerts when customers write in and nothing goes out, or sends start failing, and
// records the WhatsApp number's quality rating once a day. Counts only; no customer data is logged.

const WINDOW_MS = 15 * 60_000;
// A message that just arrived may still be waiting for its reply.
const GRACE_MS = 2 * 60_000;
const FAILURE_RATE_LIMIT = 0.05;
// Bounded reads: D1 row quota matters. Well above 15 minutes of webhook rows at peak traffic.
const EVENT_SCAN_LIMIT = 2000;
const SERVICE_WINDOW_MS = 23 * 60 * 60_000;

export type ReplyHealth = { inbound: number; sent: number; failed: number };
export type ReplyAlertReason = "NO_REPLIES" | "SEND_FAILURES";

export function evaluateReplyHealth({ inbound, sent, failed }: ReplyHealth): ReplyAlertReason[] {
  const reasons: ReplyAlertReason[] = [];
  if (inbound > 0 && sent === 0) reasons.push("NO_REPLIES");
  if (failed > 0 && failed / (sent + failed) > FAILURE_RATE_LIMIT) reasons.push("SEND_FAILURES");
  return reasons;
}

export async function readReplyHealth(db: D1Database, now: Date): Promise<ReplyHealth> {
  const since = new Date(now.getTime() - WINDOW_MS).toISOString();
  const settled = new Date(now.getTime() - GRACE_MS).toISOString();
  const inbound = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT event_type, created_at FROM whatsapp_events ORDER BY rowid DESC LIMIT ${EVENT_SCAN_LIMIT})
    WHERE event_type IN ('MESSAGE','INTERACTIVE','UNSUPPORTED','RECOVERY_PAYLOAD') AND created_at>=? AND created_at<=?`)
    .bind(since, settled).first<{ n: number }>();
  // Deliberate policy blocks (free-messaging rules, closed window, stale input) are not send failures.
  const outbound = await db.prepare(`SELECT
      SUM(status IN ('SENT','DELIVERED','READ')) AS sent,
      SUM(status IN ('FAILED','PERMANENT_FAILURE')
        AND COALESCE(last_error,'') NOT LIKE 'FREE_MESSAGE_BLOCKED%'
        AND COALESCE(last_error,'') NOT LIKE '%SERVICE_WINDOW_CLOSED%'
        AND COALESCE(last_error,'') NOT LIKE '%MESSAGE_STALE%') AS failed
    FROM outbound_messages WHERE updated_at>=? AND created_at>=? AND kind<>'WHATSAPP_REACTIVE_RESERVATION'`)
    .bind(since, since).first<{ sent: number | null; failed: number | null }>();
  return { inbound: Number(inbound?.n ?? 0), sent: Number(outbound?.sent ?? 0), failed: Number(outbound?.failed ?? 0) };
}

/** Writes one audit row per id. Returns false when the id was already recorded. */
async function recordOnce(db: D1Database, id: string, action: string, entityType: string, metadata: unknown, now: Date): Promise<boolean> {
  const result = await db.prepare("INSERT OR IGNORE INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'SYSTEM',?,?,?,?,?)")
    .bind(id, action, entityType, id, id, JSON.stringify(metadata), now.toISOString()).run();
  return Number(result.meta?.changes ?? 0) > 0;
}

// A free-form text is only deliverable (and free) inside the recipient's open service window.
async function canMessage(db: D1Database, waId: string, now: Date): Promise<boolean> {
  const paused = await db.prepare("SELECT 1 AS n FROM whatsapp_system_send_pauses WHERE status='ACTIVE' LIMIT 1").first();
  if (paused) return false;
  const row = await db.prepare("SELECT last_inbound_at FROM whatsapp_conversations WHERE wa_id=?").bind(waId).first<{ last_inbound_at: string | null }>();
  return Boolean(row?.last_inbound_at) && now.getTime() - Date.parse(row!.last_inbound_at!) < SERVICE_WINDOW_MS;
}

export type ReplyWatchdogOptions = {
  now: Date;
  alertWaId?: string | undefined;
  send?: ((to: string, body: string) => Promise<unknown>) | undefined;
};

// Messages that are answered by design with silence: a repeated button tap, or one delivered too late for a free reply.
async function readIntendedSilence(db: D1Database, now: Date): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM whatsapp_lead_accounting WHERE received_at>=? AND received_at<=?
    AND reason_code IN ('DUPLICATE_BUTTON_TAP','WHATSAPP_SERVICE_WINDOW_CLOSED','WHATSAPP_INBOUND_MESSAGE_STALE')`)
    .bind(new Date(now.getTime() - WINDOW_MS).toISOString(), new Date(now.getTime() - GRACE_MS).toISOString()).first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export async function runReplyWatchdog(db: D1Database, options: ReplyWatchdogOptions): Promise<ReplyAlertReason[]> {
  const health = await readReplyHealth(db, options.now);
  // Read only when an alert is otherwise due, to spare database reads.
  if (health.inbound > 0 && health.sent === 0) health.inbound = Math.max(0, health.inbound - await readIntendedSilence(db, options.now));
  const raised: ReplyAlertReason[] = [];
  for (const reason of evaluateReplyHealth(health)) {
    // At most one alert per reason per hour.
    const id = `reply-watchdog:${reason}:${options.now.toISOString().slice(0, 13)}`;
    if (!(await recordOnce(db, id, "REPLY_WATCHDOG_ALERT", "REPLY_WATCHDOG", { reason, ...health }, options.now))) continue;
    raised.push(reason);
    // eslint-disable-next-line no-console -- the alert itself; counts only
    console.error("REPLY_WATCHDOG_ALERT", JSON.stringify({ reason, ...health }));
    const to = options.alertWaId?.replace(/\D/g, "");
    if (!to || !options.send) continue;
    try {
      if (!(await canMessage(db, to, options.now))) {
        // eslint-disable-next-line no-console -- visible reason the WhatsApp alert was not sent
        console.error("REPLY_WATCHDOG_WHATSAPP_SKIPPED_NO_OPEN_WINDOW");
        continue;
      }
      await options.send(to, `Get Free Seeds bot alert: ${reason === "NO_REPLIES" ? "messages are arriving but no replies are going out" : "message sending is failing"}. Last 15 minutes: received ${health.inbound}, sent ${health.sent}, failed ${health.failed}.`);
    } catch {
      // eslint-disable-next-line no-console -- visible failure; no customer data
      console.error("REPLY_WATCHDOG_WHATSAPP_SEND_FAILED");
    }
  }
  return raised;
}

export type PhoneQualityConfig = { accessToken?: string | undefined; phoneNumberId?: string | undefined; graphVersion: string; fetcher?: typeof fetch | undefined };

/** Records quality rating and messaging tier once per UTC day. A failed read is retried on the next call. */
export async function recordDailyPhoneQuality(db: D1Database, config: PhoneQualityConfig, now: Date): Promise<boolean> {
  if (!config.accessToken || !config.phoneNumberId) return false;
  const id = `wa-quality:${now.toISOString().slice(0, 10)}`;
  if (await db.prepare("SELECT 1 AS n FROM audit_log WHERE id=?").bind(id).first()) return false;
  const read = async (fields: string): Promise<Record<string, unknown> | undefined> => {
    const response = await (config.fetcher ?? fetch)(`https://graph.facebook.com/${config.graphVersion}/${encodeURIComponent(config.phoneNumberId!)}?fields=${fields}`,
      { headers: { authorization: `Bearer ${config.accessToken}` } });
    return response.ok ? await response.json<Record<string, unknown>>() : undefined;
  };
  // Graph rejects the whole request on an unknown field, so fall back to the rating alone.
  const data = await read("quality_rating,messaging_limit_tier") ?? await read("quality_rating");
  if (!data) {
    // eslint-disable-next-line no-console -- visible failure; no response body is logged
    console.error("WHATSAPP_QUALITY_READ_FAILED");
    return false;
  }
  const text = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_]{1,40}$/.test(value) ? value : null;
  const metadata = { qualityRating: text(data.quality_rating), messagingLimitTier: text(data.messaging_limit_tier) };
  const inserted = await recordOnce(db, id, "WHATSAPP_QUALITY_DAILY", "WHATSAPP_QUALITY", metadata, now);
  // eslint-disable-next-line no-console -- the daily log line; no customer data
  if (inserted) console.log("WHATSAPP_QUALITY_DAILY", JSON.stringify(metadata));
  return inserted;
}
