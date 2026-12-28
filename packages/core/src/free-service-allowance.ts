// GFS-WA-ZERO-PAID-MESSAGING-001 (owner, GFS-WA-COEX-028, 2026-12-28). Each WhatsApp number has its own monthly free
// service allowance at Meta (1,000 delivered messages). Replies and payment parts may use it up to a local cap of 900,
// counted per number. Anything unknown blocks the send; nothing here ever allows a paid message.
import { summarizePricingAnalytics, type TesterFreeTierSnapshot } from "./coex-tester-free-tier";
import { WHATSAPP_SERVICE_WINDOW_MS } from "./service-window";

export type SenderKey = "PRIMARY" | "COEX";
export const FREE_SERVICE_MAX_CAP = 900;
export const FREE_SERVICE_SNAPSHOT_MAX_AGE_MS = 60 * 60_000;
export const FREE_SERVICE_METER_REFRESH_MS = 10 * 60_000;
// Meta's month starts at midnight in the account's timezone, at most 14 hours from the UTC boundary.
const ZONE_MARGIN_MS = 14 * 60 * 60_000;
// Reservations this old or newer may not be in Meta's figures yet.
const METER_LAG_MS = 2 * 60 * 60_000;

export type FreeServiceEnv = {
  WHATSAPP_FREE_SERVICE_ENABLED?: string; WHATSAPP_FREE_SERVICE_PUBLIC?: string; WHATSAPP_FREE_SERVICE_TESTERS?: string;
  WHATSAPP_FREE_SERVICE_MONTHLY_CAP?: string;
  META_WABA_ID?: string; META_ACCESS_TOKEN?: string; WHATSAPP_BUSINESS_NUMBER?: string;
  COEX_WABA_ID?: string; COEX_ACCESS_TOKEN?: string; COEX_BUSINESS_NUMBER?: string; COEX_PHONE_NUMBER_ID?: string;
  META_GRAPH_VERSION?: string;
};

export type FreeServicePolicy = { publicAudience: boolean; testers: ReadonlySet<string>; cap: number };

const digits = (value: string | undefined) => (value ?? "").replace(/\D/g, "");
export const freeServiceSnapshotKey = (sender: SenderKey) => `whatsapp.free_service.${sender}`;

export function freeServicePolicyFromEnv(env: FreeServiceEnv): FreeServicePolicy | null {
  if (env.WHATSAPP_FREE_SERVICE_ENABLED !== "true") return null;
  const publicAudience = env.WHATSAPP_FREE_SERVICE_PUBLIC === "true";
  const testers = new Set((env.WHATSAPP_FREE_SERVICE_TESTERS ?? "").split(",").map(digits).filter(Boolean));
  const cap = Number(env.WHATSAPP_FREE_SERVICE_MONTHLY_CAP ?? String(FREE_SERVICE_MAX_CAP));
  if (!Number.isInteger(cap) || cap < 1 || (!publicAudience && !testers.size)) return null;
  return { publicAudience, testers, cap: Math.min(cap, FREE_SERVICE_MAX_CAP) };
}

let active: FreeServicePolicy | null = null;
export function configureFreeService(env: FreeServiceEnv): void { active = freeServicePolicyFromEnv(env); }
export function freeServicePolicy(): FreeServicePolicy | null { return active; }

/** The number a customer's chat is on. A database without the second number's tables has only the first. */
export async function senderOf(db: D1Database, waId: string): Promise<SenderKey> {
  const row = await db.prepare("SELECT channel FROM conversation_channels WHERE wa_id=?").bind(waId).first<{ channel: SenderKey }>().catch(() => null);
  return row?.channel === "COEX" ? "COEX" : "PRIMARY";
}

/** Start of the span whose reservations count against the current month, taking the earlier possible month start. */
function countFrom(now: Date): number {
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  // Just after the UTC boundary the account may still be in the previous month, so that month keeps counting.
  if (now.getTime() - monthStart < ZONE_MARGIN_MS) return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1) - ZONE_MARGIN_MS;
  return monthStart - ZONE_MARGIN_MS;
}

type Decision = { eligible: true; reason: "VERIFIED_FREE"; basis: "SERVICE_ALLOWANCE"; expiresAt: string; evidenceRef: string; locale: "en" | "ur" } | { eligible: false; reason: string };

/** Decides one reply under the allowance and, when allowed, records it in the same statement that checks the cap. */
export async function reserveFreeService(db: D1Database, input: { recipient: string; lastInboundAt: string | null; locale: "en" | "ur"; now: Date }): Promise<Decision> {
  const policy = active;
  const deny = (reason: string): Decision => ({ eligible: false, reason });
  if (!policy) return deny("FREE_SERVICE_OFF");
  const recipient = digits(input.recipient);
  if (!policy.publicAudience && !policy.testers.has(recipient)) return deny("FREE_SERVICE_NOT_IN_AUDIENCE");
  const now = input.now.getTime();
  const inbound = Date.parse(input.lastInboundAt ?? "");
  const windowEnds = inbound + WHATSAPP_SERVICE_WINDOW_MS;
  if (!Number.isFinite(inbound) || inbound > now || windowEnds <= now + 60_000) return deny("SERVICE_WINDOW_CLOSED_OR_MARGIN");
  try {
    const sender = await senderOf(db, input.recipient);
    const row = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(freeServiceSnapshotKey(sender)).first<{ value: string }>();
    if (!row) return deny("FREE_SERVICE_UNMETERED");
    const snapshot = JSON.parse(row.value) as TesterFreeTierSnapshot;
    const observed = Date.parse(snapshot.observedAt);
    if (snapshot.error || !Number.isFinite(observed) || observed > now + 60_000 || now - observed > FREE_SERVICE_SNAPSHOT_MAX_AGE_MS) return deny("FREE_SERVICE_METER_STALE");
    if (snapshot.month !== input.now.toISOString().slice(0, 7)) return deny("FREE_SERVICE_METER_STALE");
    if (snapshot.regularVolume !== 0 || snapshot.cost !== 0) return deny("FREE_QUOTA_PAID_USAGE_SEEN");
    const from = new Date(countFrom(input.now)).toISOString();
    const unmetered = new Date(Math.max(observed - METER_LAG_MS, countFrom(input.now))).toISOString();
    const reserved = await db.prepare(`INSERT INTO free_service_reservations(id,sender,recipient_digits,created_at)
      SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM free_service_reservations WHERE sender=? AND created_at>=?)<?
        AND ?+(SELECT COUNT(*) FROM free_service_reservations WHERE sender=? AND created_at>=?)<?`)
      .bind(crypto.randomUUID(), sender, recipient, input.now.toISOString(), sender, from, policy.cap, snapshot.freeVolume, sender, unmetered, policy.cap).run();
    if (Number(reserved.meta?.changes ?? 0) < 1) return deny("FREE_QUOTA_EXHAUSTED");
    return { eligible: true, reason: "VERIFIED_FREE", basis: "SERVICE_ALLOWANCE", expiresAt: new Date(windowEnds).toISOString(), evidenceRef: `free-service:${sender}:${input.now.toISOString().slice(0, 7)}`, locale: input.locale };
  } catch { return deny("FREE_SERVICE_STORAGE_UNAVAILABLE"); }
}

export type FreeServiceUsage = { sender: SenderKey; used: number; cap: number; observedAt: string | null; paidSeen: boolean; error: boolean };

/** Month-to-date usage of one number as the allowance sees it. */
export async function freeServiceUsage(db: D1Database, sender: SenderKey, cap: number, now: Date): Promise<FreeServiceUsage> {
  const row = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(freeServiceSnapshotKey(sender)).first<{ value: string }>().catch(() => null);
  let snapshot: TesterFreeTierSnapshot | null = null;
  try { snapshot = row ? JSON.parse(row.value) as TesterFreeTierSnapshot : null; } catch { snapshot = null; }
  const observed = Date.parse(snapshot?.observedAt ?? "");
  const count = async (since: number) => Number((await db.prepare("SELECT COUNT(*) AS n FROM free_service_reservations WHERE sender=? AND created_at>=?")
    .bind(sender, new Date(since).toISOString()).first<{ n: number }>().catch(() => null))?.n ?? 0);
  const local = await count(countFrom(now));
  const metered = snapshot && !snapshot.error && Number.isFinite(observed) ? snapshot.freeVolume + await count(Math.max(observed - METER_LAG_MS, countFrom(now))) : 0;
  return { sender, used: Math.max(local, metered), cap, observedAt: snapshot?.observedAt ?? null,
    paidSeen: Boolean(snapshot && !snapshot.error && (snapshot.regularVolume !== 0 || snapshot.cost !== 0)), error: !snapshot || Boolean(snapshot.error) };
}

/** Reads Meta's month-to-date pricing of each number. A failure is stored as an error, which blocks that number. */
export async function refreshFreeServiceMeters(db: D1Database, env: FreeServiceEnv, now: Date, fetcher: typeof fetch = fetch): Promise<void> {
  if (!freeServicePolicyFromEnv(env)) return;
  const senders: Array<{ sender: SenderKey; waba: string; token: string; number: string }> = [
    { sender: "PRIMARY", waba: env.META_WABA_ID ?? "", token: env.META_ACCESS_TOKEN ?? "", number: digits(env.WHATSAPP_BUSINESS_NUMBER) },
    ...(env.COEX_PHONE_NUMBER_ID ? [{ sender: "COEX" as const, waba: env.COEX_WABA_ID ?? "", token: env.COEX_ACCESS_TOKEN ?? "", number: digits(env.COEX_BUSINESS_NUMBER) }] : [])
  ];
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000;
  for (const { sender, waba, token, number } of senders) {
    if (!/^\d{10,20}$/.test(waba) || !token || !number) continue;
    const key = freeServiceSnapshotKey(sender);
    const current = await db.prepare("SELECT value,updated_at FROM configuration WHERE key=?").bind(key).first<{ value: string; updated_at: string }>();
    const age = current ? now.getTime() - Date.parse(current.updated_at) : Number.POSITIVE_INFINITY;
    if (age < (current?.value.includes("\"error\"") ? 2 * 60_000 : FREE_SERVICE_METER_REFRESH_MS)) continue;
    const fields = `pricing_analytics.start(${monthStart - 86_400}).end(${Math.floor(now.getTime() / 1000)}).granularity(DAILY).phone_numbers(["${number}"]).metric_types(COST,VOLUME).dimensions(PRICING_CATEGORY,PRICING_TYPE)`;
    let snapshot: TesterFreeTierSnapshot;
    try {
      const response = await fetcher(`https://graph.facebook.com/${env.META_GRAPH_VERSION ?? "v26.0"}/${encodeURIComponent(waba)}?fields=${encodeURIComponent(fields)}`, { headers: { authorization: `Bearer ${token}` } });
      const body = await response.json().catch(() => ({})) as unknown;
      snapshot = response.ok ? summarizePricingAnalytics(body, now, waba) : { observedAt: now.toISOString(), error: { httpStatus: response.status } };
    } catch { snapshot = { observedAt: now.toISOString(), error: { reason: "PRICING_ANALYTICS_UNREACHABLE" } }; }
    await db.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES(?,?,'production',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
      .bind(key, JSON.stringify(snapshot), now.toISOString()).run();
  }
}

/** Keeps a send that was stopped to avoid a charge, for manual handling in the Business app. Never fails the caller. */
export async function recordBlockedSend(db: D1Database, input: { key: string; waId: string; orderId?: string | null | undefined; kind: string; reason: string; now: Date }): Promise<void> {
  try {
    const sender = await senderOf(db, input.waId);
    await db.prepare("INSERT OR IGNORE INTO messaging_blocks(id,idempotency_key,wa_id,sender,order_id,kind,reason,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), input.key, input.waId, sender, input.orderId ?? null, input.kind, input.reason, input.now.toISOString()).run();
  } catch { /* a database without the table keeps the existing audit record only */ }
}
