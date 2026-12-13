import { normalizeWhatsAppWaId } from "./domain";

// META-CTWA-ATTRIBUTION-001. Captures Meta's click-to-WhatsApp referral on the inbound message, keeps the
// first touch forever and the last touch separately, and links the first touch to the order at creation.
// Everything here is inert unless CTWA_ATTRIBUTION_CAPTURE is exactly "true". Failures never block a reply.

export type CtwaReferral = { ctwaClid?: string; sourceId?: string; sourceType?: string; sourceUrl?: string; headline?: string; body?: string };
export type CtwaTouch = CtwaReferral & { waId: string; kind: "FIRST" | "LAST"; inboundEventId: string; receivedAt: string };
export type CtwaInboundEvent = { id: string; from: string; providerTimestamp?: string; referral?: CtwaReferral };

let captureEnabled = false;
export function configureCtwaAttribution(value: unknown): void { captureEnabled = value === true || value === "true"; }
export function ctwaAttributionEnabled(): boolean { return captureEnabled; }

const clean = (value: unknown, max: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, max);
  return trimmed.length > 0 ? trimmed : undefined;
};

/** Keep only the documented referral fields, bounded. A referral with neither ctwa_clid nor source_id is ignored. */
export function minimizeCtwaReferral(raw: unknown): CtwaReferral | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Record<string, unknown>;
  const referral: CtwaReferral = {
    ctwaClid: clean(value.ctwa_clid ?? value.ctwaClid, 512),
    sourceId: clean(value.source_id ?? value.sourceId, 128),
    sourceType: clean(value.source_type ?? value.sourceType, 32)?.toLowerCase(),
    sourceUrl: clean(value.source_url ?? value.sourceUrl, 2048),
    headline: clean(value.headline, 512),
    body: clean(value.body, 1024)
  };
  return referral.ctwaClid || referral.sourceId ? referral : undefined;
}

export async function recordCtwaTouches(db: D1Database, events: CtwaInboundEvent[]): Promise<number> {
  if (!captureEnabled || !db) return 0;
  const statements: D1PreparedStatement[] = [];
  for (const event of events) {
    const referral = minimizeCtwaReferral(event.referral);
    const waId = normalizeWhatsAppWaId(event.from);
    if (!referral || !waId) continue;
    const receivedAt = event.providerTimestamp && Number.isFinite(Date.parse(event.providerTimestamp)) ? new Date(event.providerTimestamp).toISOString() : new Date().toISOString();
    const values = [waId, referral.ctwaClid ?? null, referral.sourceId ?? null, referral.sourceType ?? null, referral.sourceUrl ?? null, referral.headline ?? null, referral.body ?? null, event.id, receivedAt] as const;
    statements.push(db.prepare("INSERT OR IGNORE INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_id,source_type,source_url,headline,body,inbound_event_id,received_at) VALUES (?,'FIRST',?,?,?,?,?,?,?,?)").bind(...values));
    statements.push(db.prepare(`INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_id,source_type,source_url,headline,body,inbound_event_id,received_at) VALUES (?,'LAST',?,?,?,?,?,?,?,?)
      ON CONFLICT(wa_id,touch_kind) DO UPDATE SET ctwa_clid=excluded.ctwa_clid,source_id=excluded.source_id,source_type=excluded.source_type,source_url=excluded.source_url,headline=excluded.headline,body=excluded.body,inbound_event_id=excluded.inbound_event_id,received_at=excluded.received_at
      WHERE excluded.received_at>=ctwa_attribution_touches.received_at
        AND (excluded.ctwa_clid IS NOT NULL OR ctwa_attribution_touches.ctwa_clid IS NULL)`).bind(...values));
  }
  if (!statements.length) return 0;
  try { await db.batch(statements); return statements.length / 2; }
  // eslint-disable-next-line no-console -- failures must be visible; the line carries no customer data
  catch (error) { console.error(JSON.stringify({ event: "CTWA_TOUCH_WRITE_FAILED", reason: error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN" })); return 0; }
}

type TouchRow = { ctwa_clid: string | null; source_id: string | null; source_type: string | null; source_url: string | null; headline: string | null; body: string | null; received_at: string; inbound_event_id: string };

export async function getFirstCtwaTouch(db: D1Database, waId: string): Promise<(CtwaReferral & { receivedAt: string; inboundEventId: string }) | undefined> {
  const normalized = normalizeWhatsAppWaId(waId);
  if (!captureEnabled || !normalized) return undefined;
  try {
    const row = await db.prepare("SELECT ctwa_clid,source_id,source_type,source_url,headline,body,received_at,inbound_event_id FROM ctwa_attribution_touches WHERE wa_id=? AND touch_kind='FIRST'").bind(normalized).first<TouchRow>();
    if (!row) return undefined;
    return { ctwaClid: row.ctwa_clid ?? undefined, sourceId: row.source_id ?? undefined, sourceType: row.source_type ?? undefined, sourceUrl: row.source_url ?? undefined, headline: row.headline ?? undefined, body: row.body ?? undefined, receivedAt: row.received_at, inboundEventId: row.inbound_event_id };
  } catch (error) {
    // eslint-disable-next-line no-console -- failures must be visible; the line carries no customer data
    console.error(JSON.stringify({ event: "CTWA_TOUCH_READ_FAILED", reason: error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN" }));
    return undefined;
  }
}

/** How long an ad click stays valid for an order placed afterwards. */
export const CTWA_CLICK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The sender's most recent ad referral that is still valid at `at`, preferring one that carries a click id. Read once, when the order is created, so a later
 * click can neither replace it nor be borrowed by an earlier order.
 */
export async function getCtwaClickForOrder(db: D1Database, waId: string, at: Date): Promise<{ ctwaClid?: string; receivedAt: string } | undefined> {
  const normalized = normalizeWhatsAppWaId(waId);
  if (!captureEnabled || !normalized) return undefined;
  try {
    const row = await db.prepare("SELECT ctwa_clid,received_at FROM ctwa_attribution_touches WHERE wa_id=? AND source_type='ad' AND received_at<=? AND received_at>=? ORDER BY ctwa_clid IS NOT NULL DESC,received_at DESC LIMIT 1")
      .bind(normalized, at.toISOString(), new Date(at.getTime() - CTWA_CLICK_MAX_AGE_MS).toISOString()).first<{ ctwa_clid: string | null; received_at: string }>();
    return row ? { ...(row.ctwa_clid ? { ctwaClid: row.ctwa_clid } : {}), receivedAt: row.received_at } : undefined;
  } catch (error) {
    // eslint-disable-next-line no-console -- failures must be visible; the line carries no customer data
    console.error(JSON.stringify({ event: "CTWA_TOUCH_READ_FAILED", reason: error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN" }));
    return undefined;
  }
}
