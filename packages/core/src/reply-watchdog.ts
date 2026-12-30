import { evaluateStoredFreeWhatsAppOutbound } from "./free-messaging";

// REPLY-WATCHDOG: alerts when customers write in and nothing goes out, or sends start failing, and
// records the WhatsApp number's quality rating once a day. Counts only; no customer data is logged.

const WINDOW_MS = 15 * 60_000;
// A message that just arrived may still be waiting for its reply.
const GRACE_MS = 2 * 60_000;
const FAILURE_RATE_LIMIT = 0.05;
// Bounded reads: D1 row quota matters. Well above 15 minutes of webhook rows at peak traffic.
const EVENT_SCAN_LIMIT = 2000;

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

// An open service window alone does not make a message free. The alert passes the same guard as a customer reply.
async function canMessage(db: D1Database, waId: string, now: Date): Promise<boolean> {
  const paused = await db.prepare("SELECT 1 AS n FROM whatsapp_system_send_pauses WHERE status='ACTIVE' LIMIT 1").first();
  if (paused) return false;
  return (await evaluateStoredFreeWhatsAppOutbound(db, waId, "en", now)).eligible;
}

export type ReplyWatchdogOptions = {
  now: Date;
  alertWaId?: string | undefined;
  send?: ((to: string, body: string) => Promise<unknown>) | undefined;
};

// Messages that are answered by design with silence: a repeated button tap, or one delivered too late for a free reply.
async function readIntendedSilence(db: D1Database, now: Date): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM whatsapp_lead_accounting WHERE received_at>=? AND received_at<=?
    AND reason_code IN ('DUPLICATE_BUTTON_TAP','WHATSAPP_SERVICE_WINDOW_CLOSED','WHATSAPP_INBOUND_MESSAGE_STALE','ORDER_PLACED_NO_BOT_REPLY')`)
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
        console.error("REPLY_WATCHDOG_WHATSAPP_SKIPPED_NOT_FREE");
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

/** GFS-WA-RELIABILITY-001: alerts for chats that are waiting on us. A policy block is not a send failure, so the health check above cannot see these. */
export async function runStalledReplyWatch(db: D1Database, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - 30 * 60_000).toISOString();
  const held = await db.prepare("SELECT COUNT(*) AS n,MIN(created_at) AS oldest FROM outbox_jobs WHERE kind='WHATSAPP_HELD_FREE_REPLY' AND status='PENDING'").first<{ n: number; oldest: string | null }>();
  const blocked = await db.prepare(`SELECT COALESCE(SUM(kind='LANGUAGE_SELECTION'),0) AS language,COUNT(*) AS n FROM (SELECT kind,last_error,created_at FROM outbound_messages ORDER BY rowid DESC LIMIT 600)
    WHERE created_at>=? AND last_error LIKE 'FREE_MESSAGE_BLOCKED%'`).bind(since).first<{ language: number; n: number }>();
  const paused = await db.prepare("SELECT created_at FROM whatsapp_system_send_pauses WHERE pause_key='WABA_GLOBAL' AND status='ACTIVE'").first<{ created_at: string }>();
  const found: Array<[string, Record<string, unknown>]> = [];
  if (held?.oldest && now.getTime() - Date.parse(held.oldest) > 15 * 60_000) found.push(["OLDEST_PENDING_REPLY", { pending: Number(held.n), oldest: held.oldest }]);
  if (Number(blocked?.language ?? 0) >= 5) found.push(["LANGUAGE_STAGE_BLOCKED", { last30Minutes: Number(blocked!.language) }]);
  if (Number(blocked?.n ?? 0) >= 20) found.push(["STALLED_CONVERSATIONS", { blockedLast30Minutes: Number(blocked!.n) }]);
  if (paused) found.push(["FREE_QUOTA_OR_CHARGE_PAUSE", { since: paused.created_at }]);
  const raised: string[] = [];
  for (const [reason, detail] of found) {
    if (!(await recordOnce(db, `reply-watchdog:${reason}:${now.toISOString().slice(0, 13)}`, "REPLY_WATCHDOG_ALERT", "REPLY_WATCHDOG", { reason, ...detail }, now))) continue;
    raised.push(reason);
    // eslint-disable-next-line no-console -- the alert itself; counts only
    console.error("REPLY_WATCHDOG_ALERT", JSON.stringify({ reason, ...detail }));
  }
  return raised;
}

/** Meta's own month-to-date volume and cost by pricing type, refreshed hourly. Aggregate numbers only. */
export async function recordPricingSnapshot(db: D1Database, config: { accessToken?: string | undefined; wabaId?: string | undefined; graphVersion: string; fetcher?: typeof fetch | undefined }, now: Date): Promise<boolean> {
  if (!config.accessToken || !config.wabaId) return false;
  const key = "whatsapp.pricing_month";
  const current = await db.prepare("SELECT updated_at FROM configuration WHERE key=?").bind(key).first<{ updated_at: string }>();
  if (current && now.getTime() - Date.parse(current.updated_at) < 60 * 60_000) return false;
  // Meta's month starts at midnight in the account's timezone, so read from a day earlier and keep the raw day boundaries.
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000;
  const start = monthStart - 86_400;
  const headers = { authorization: `Bearer ${config.accessToken}` };
  const account = await (config.fetcher ?? fetch)(`https://graph.facebook.com/${config.graphVersion}/${encodeURIComponent(config.wabaId)}?fields=timezone_id`, { headers })
    .then((reply) => reply.json() as Promise<{ timezone_id?: unknown }>).catch(() => ({ timezone_id: undefined }));
  const fields = `pricing_analytics.start(${start}).end(${Math.floor(now.getTime() / 1000)}).granularity(DAILY).metric_types(COST,VOLUME).dimensions(PRICING_CATEGORY,PRICING_TYPE)`;
  const response = await (config.fetcher ?? fetch)(`https://graph.facebook.com/${config.graphVersion}/${encodeURIComponent(config.wabaId)}?fields=${fields}`, { headers });
  const body = await response.json().catch(() => ({})) as { pricing_analytics?: { data?: Array<{ data_points?: Array<Record<string, unknown>> }> }; error?: { code?: number; error_subcode?: number } };
  let value: Record<string, unknown>;
  if (response.ok && body.pricing_analytics) {
    const totals: Record<string, { volume: number; cost: number }> = {};
    const paidByDay: Record<string, number> = {};
    const days: Record<string, Record<string, number>> = {};
    for (const point of body.pricing_analytics.data?.flatMap((item) => item.data_points ?? []) ?? []) {
      const name = `${String(point.pricing_type ?? "UNKNOWN")}:${String(point.pricing_category ?? "UNKNOWN")}`;
      const bucket = days[new Date(Number(point.start) * 1000).toISOString().slice(0, 16)] ??= {};
      bucket[name] = (bucket[name] ?? 0) + Number(point.volume ?? 0);
      // The month begins within 14 hours either side of the UTC boundary, whatever the account's timezone.
      if (Number(point.start) < monthStart - 14 * 3600) continue;
      const total = totals[name] ??= { volume: 0, cost: 0 };
      total.volume += Number(point.volume ?? 0); total.cost += Number(point.cost ?? 0);
      if (point.pricing_type === "REGULAR") { const day = new Date(Number(point.start) * 1000).toISOString().slice(0, 10); paidByDay[day] = (paidByDay[day] ?? 0) + Number(point.volume ?? 0); }
    }
    value = { monthStart: new Date(monthStart * 1000).toISOString(), timezoneId: account?.timezone_id ?? null, totals, paidByDay, days };
  } else value = { error: { httpStatus: response.status, code: body.error?.code, subcode: body.error?.error_subcode } };
  await db.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES(?,?,'production',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(key, JSON.stringify(value), now.toISOString()).run();
  return true;
}
