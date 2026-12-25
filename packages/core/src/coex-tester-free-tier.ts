// GFS-WA-COEX-011. Owner decision 2026-12-25: the secondary number's free monthly service allowance may carry
// replies to the registered tester only, with a hard no-paid policy. Off unless the coexistence staging wrapper
// configures it; the production Worker never does, so its behaviour is unchanged.
import { WHATSAPP_SERVICE_WINDOW_MS } from "./service-window";

export type TesterFreeTierPolicy = {
  /** Digits-only tester numbers. Nobody else is ever covered. */
  recipients: readonly string[];
  /** Replies this allowance may reserve per calendar month (staging counter, never reset). */
  monthlyCap: number;
  /** Highest Meta-metered free volume (plus local reservations) at which a reply is still allowed. Below 1,000. */
  meteredLimit: number;
  /** Oldest acceptable Meta pricing snapshot. */
  maxSnapshotAgeMs: number;
};

export const TESTER_FREE_TIER_SNAPSHOT_KEY = "coex.pricing_month";
export const TESTER_FREE_TIER_MAX_CAP = 200;
export const TESTER_FREE_TIER_MAX_METERED = 900;
const MONTH_BOUNDARY_MS = 14 * 60 * 60 * 1000;

let active: TesterFreeTierPolicy | null = null;

/** Called only by scripts/coex/api-coex.ts on every request. null switches the allowance off. */
export function configureTesterFreeTier(policy: TesterFreeTierPolicy | null): void {
  active = policy && policy.recipients.length ? {
    recipients: policy.recipients.map((r) => r.replace(/\D/g, "")).filter(Boolean),
    monthlyCap: Math.max(0, Math.min(TESTER_FREE_TIER_MAX_CAP, Math.floor(policy.monthlyCap))),
    meteredLimit: Math.max(0, Math.min(TESTER_FREE_TIER_MAX_METERED, Math.floor(policy.meteredLimit))),
    maxSnapshotAgeMs: Math.max(0, Math.min(2 * 60 * 60 * 1000, policy.maxSnapshotAgeMs))
  } : null;
}

export function testerFreeTierPolicy(): TesterFreeTierPolicy | null { return active; }

export type TesterFreeTierSnapshot = { observedAt: string; month: string; freeVolume: number; regularVolume: number; cost: number; error?: undefined } | { observedAt: string; error: Record<string, unknown> };

/**
 * Aggregates a pricing_analytics answer for one number: free volume (entry-point messages excluded), paid volume, cost.
 * Meta answers a number with no usage this month with the account id alone; that counts as zero only when the id is the expected account.
 */
export function summarizePricingAnalytics(body: unknown, now: Date, expectedWabaId?: string): TesterFreeTierSnapshot {
  const typed = body as { id?: unknown; pricing_analytics?: { data?: Array<{ data_points?: Array<Record<string, unknown>> }> } } | null;
  const noUsage = Boolean(expectedWabaId) && typed?.id === expectedWabaId && typed?.pricing_analytics === undefined && Object.keys(typed ?? {}).length === 1;
  const points = noUsage ? [] : typed?.pricing_analytics?.data?.flatMap((d) => d.data_points ?? []);
  if (!points) return { observedAt: now.toISOString(), error: { reason: "PRICING_ANALYTICS_MISSING" } };
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000;
  let freeVolume = 0, regularVolume = 0, cost = 0;
  for (const point of points) {
    if (Number(point.start) < monthStart - 14 * 3600) continue;
    const volume = Number(point.volume ?? 0), amount = Number(point.cost ?? 0);
    if (!Number.isFinite(volume) || !Number.isFinite(amount)) return { observedAt: now.toISOString(), error: { reason: "PRICING_ANALYTICS_NOT_NUMERIC" } };
    cost += amount;
    if (point.pricing_type === "REGULAR") regularVolume += volume;
    else if (point.pricing_type !== "FREE_ENTRY_POINT") freeVolume += volume;
  }
  return { observedAt: now.toISOString(), month: now.toISOString().slice(0, 7), freeVolume, regularVolume, cost };
}

const monthKey = (now: Date) => `coex.tester_free_tier.${now.toISOString().slice(0, 7)}`;

type Decision = { eligible: true; reason: "VERIFIED_FREE"; basis: "SERVICE_ALLOWANCE"; expiresAt: string; evidenceRef: string; locale: "en" | "ur" } | { eligible: false; reason: string };

/**
 * Decides one tester reply under the free monthly allowance and, when allowed, reserves it atomically.
 * Fails closed on anything unknown: a stale or failed meter, any paid message or cost this month, the month boundary,
 * no headroom, or the local cap.
 */
export async function reserveTesterFreeTier(db: D1Database, input: { recipient: string; lastInboundAt: string | null; locale: "en" | "ur"; now: Date }): Promise<Decision> {
  const policy = active;
  const deny = (reason: string): Decision => ({ eligible: false, reason });
  if (!policy) return deny("TESTER_FREE_TIER_OFF");
  const recipient = input.recipient.replace(/\D/g, "");
  if (!policy.recipients.includes(recipient)) return deny("TESTER_FREE_TIER_NOT_A_TESTER");
  const now = input.now.getTime();
  const inbound = Date.parse(input.lastInboundAt ?? "");
  const windowEnds = inbound + WHATSAPP_SERVICE_WINDOW_MS;
  if (!Number.isFinite(inbound) || inbound > now || windowEnds <= now + 60_000) return deny("SERVICE_WINDOW_CLOSED_OR_MARGIN");
  const monthStart = Date.UTC(input.now.getUTCFullYear(), input.now.getUTCMonth(), 1);
  const nextMonth = Date.UTC(input.now.getUTCFullYear(), input.now.getUTCMonth() + 1, 1);
  if (now - monthStart < MONTH_BOUNDARY_MS || nextMonth - now < MONTH_BOUNDARY_MS) return deny("TESTER_FREE_TIER_MONTH_BOUNDARY");
  const row = await db.prepare("SELECT value,updated_at FROM configuration WHERE key=?").bind(TESTER_FREE_TIER_SNAPSHOT_KEY).first<{ value: string; updated_at: string }>().catch(() => null);
  if (!row) return deny("TESTER_FREE_TIER_UNMETERED");
  let snapshot: TesterFreeTierSnapshot;
  try { snapshot = JSON.parse(row.value) as TesterFreeTierSnapshot; } catch { return deny("TESTER_FREE_TIER_UNMETERED"); }
  const observed = Date.parse(snapshot.observedAt);
  if (snapshot.error || !Number.isFinite(observed) || observed > now || now - observed > policy.maxSnapshotAgeMs) return deny("TESTER_FREE_TIER_METER_STALE");
  if (snapshot.month !== input.now.toISOString().slice(0, 7)) return deny("TESTER_FREE_TIER_METER_STALE");
  if (snapshot.regularVolume !== 0 || snapshot.cost !== 0) return deny("TESTER_FREE_TIER_PAID_USAGE_SEEN");
  const key = monthKey(input.now);
  try {
    await db.prepare("INSERT OR IGNORE INTO configuration(key,value,environment,updated_at) VALUES(?,'0','coex_staging',?)").bind(key, input.now.toISOString()).run();
    const reserved = await db.prepare(`UPDATE configuration SET value=CAST(CAST(value AS INTEGER)+1 AS TEXT),updated_at=?
      WHERE key=? AND CAST(value AS INTEGER)<? AND CAST(value AS INTEGER)+?<?`)
      .bind(input.now.toISOString(), key, policy.monthlyCap, snapshot.freeVolume + 1, policy.meteredLimit + 1).run();
    if (Number(reserved.meta?.changes ?? 0) < 1) return deny("TESTER_FREE_TIER_EXHAUSTED");
    const count = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(key).first<{ value: string }>();
    return { eligible: true, reason: "VERIFIED_FREE", basis: "SERVICE_ALLOWANCE", expiresAt: new Date(windowEnds).toISOString(), evidenceRef: `coex-tester-free-tier:${key.slice(-7)}:${count?.value ?? "?"}`, locale: input.locale };
  } catch { return deny("TESTER_FREE_TIER_STORAGE_UNAVAILABLE"); }
}
