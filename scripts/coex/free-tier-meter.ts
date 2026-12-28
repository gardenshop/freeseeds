// GFS-WA-COEX-011. Meters the secondary number's month-to-date Meta pricing so the tester free allowance can fail closed.
import { TESTER_FREE_TIER_SNAPSHOT_KEY, summarizePricingAnalytics, type TesterFreeTierPolicy } from "../../packages/core/src/coex-tester-free-tier";

export type MeterEnv = {
  COEX_TESTER_FREE_TIER_ENABLED?: string; COEX_TESTER_FREE_TIER_MONTHLY_CAP?: string; COEX_WABA_ID?: string;
  COEX_BUSINESS_NUMBER?: string; COEX_TEST_CONTACTS?: string; COEX_GRAPH_VERSION?: string; META_ACCESS_TOKEN?: string;
};

export const METER_REFRESH_MS = 30 * 60_000;

/** The policy the wrapper configures, or null (off) unless every input is present. */
export function testerFreeTierPolicyFromEnv(env: MeterEnv): TesterFreeTierPolicy | null {
  if (env.COEX_TESTER_FREE_TIER_ENABLED !== "true") return null;
  if (!/^\d{10,20}$/.test(env.COEX_WABA_ID ?? "") || !(env.COEX_BUSINESS_NUMBER ?? "").replace(/\D/g, "")) return null;
  const recipients = (env.COEX_TEST_CONTACTS ?? "").split(",").map((c) => c.replace(/\D/g, "")).filter(Boolean);
  const cap = Number(env.COEX_TESTER_FREE_TIER_MONTHLY_CAP ?? "50");
  if (!recipients.length || !Number.isInteger(cap) || cap < 1) return null;
  return { recipients, monthlyCap: cap, meteredLimit: 900, maxSnapshotAgeMs: 60 * 60_000 };
}

/** Reads Meta's pricing analytics for the secondary number at most every 30 minutes. Any failure is stored as an error (deny). */
export async function refreshTesterFreeTierMeter(db: D1Database, env: MeterEnv, now: Date, fetcher: (url: string, init?: RequestInit) => Promise<Response>, force = false): Promise<"FRESH" | "REFRESHED" | "FAILED"> {
  const current = await db.prepare("SELECT value,updated_at FROM configuration WHERE key=?").bind(TESTER_FREE_TIER_SNAPSHOT_KEY).first<{ value: string; updated_at: string }>().catch(() => null);
  const age = current ? now.getTime() - Date.parse(current.updated_at) : Number.POSITIVE_INFINITY;
  if (!force && age < (current?.value.includes("\"error\"") ? 5 * 60_000 : METER_REFRESH_MS)) return "FRESH";
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000;
  const number = (env.COEX_BUSINESS_NUMBER ?? "").replace(/\D/g, "");
  const fields = `pricing_analytics.start(${monthStart - 86_400}).end(${Math.floor(now.getTime() / 1000)}).granularity(DAILY).phone_numbers(["${number}"]).metric_types(COST,VOLUME).dimensions(PRICING_CATEGORY,PRICING_TYPE)`;
  let snapshot;
  try {
    const response = await fetcher(`https://graph.facebook.com/${env.COEX_GRAPH_VERSION ?? "v27.0"}/${encodeURIComponent(env.COEX_WABA_ID ?? "")}?fields=${encodeURIComponent(fields)}`, { headers: { authorization: `Bearer ${env.META_ACCESS_TOKEN ?? ""}` } });
    const body = await response.json().catch(() => ({})) as { error?: { code?: number; error_subcode?: number } };
    snapshot = response.ok ? summarizePricingAnalytics(body, now, env.COEX_WABA_ID) : { observedAt: now.toISOString(), error: { httpStatus: response.status, code: body.error?.code ?? null, subcode: body.error?.error_subcode ?? null } };
  } catch {
    snapshot = { observedAt: now.toISOString(), error: { reason: "PRICING_ANALYTICS_UNREACHABLE" } };
  }
  await db.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES(?,?,'coex_staging',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
    .bind(TESTER_FREE_TIER_SNAPSHOT_KEY, JSON.stringify(snapshot), now.toISOString()).run();
  return "error" in snapshot && snapshot.error ? "FAILED" : "REFRESHED";
}
