// GFS-CAPI-SINGLE-EVENT-001. One owner-authorized hashed-phone conversion event: one order, one stage, one attempt.
// The authorization is a row in `configuration`. It is taken with a compare-and-swap before anything is sent, so a
// crash, a timeout, a second Worker or a closed operator session can only leave it used up, never open.
// Nothing here reads or changes `capi.phone_match`, and nothing here can halt click-id delivery.
import {
  CAPI_APPROVED_DATASET_ID, CAPI_DELIVERY_KEY, CAPI_GRAPH_VERSION, CAPI_SINGLE_FAULT, CAPI_SINGLE_MARKER,
  buildCapiPayload, isCapiOptedOut, loadCapiOrders, planCapiEvents,
  type CapiDb, type CapiSettings, type CapiStage
} from "./capi-bm";

export const CAPI_SINGLE_EVENT_KEY = "capi.single_event";

export type CapiSingleAuthorization = {
  state: "ARMED" | "CLAIMED" | "CLOSED";
  id: string;
  order: string;
  event: CapiStage;
  /** Required for a Purchase: the amount the owner authorized. */
  valuePkr?: number;
  expiresAt: string;
  claimedAt?: string;
  closedAt?: string;
  outcome?: string;
};

const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SEND_AGE_MS = MAX_EVENT_AGE_MS - 60 * 60 * 1000;
const MAX_AUTHORIZATION_MS = 72 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
/** A claim this old belongs to a run that no longer exists. */
const INTERRUPTED_AFTER_MS = 10 * 60 * 1000;

function parse(value: string): CapiSingleAuthorization | undefined {
  try {
    const a = JSON.parse(value) as CapiSingleAuthorization;
    return a && typeof a === "object" ? a : undefined;
  } catch { return undefined; }
}

function valid(a: CapiSingleAuthorization, now: Date): boolean {
  const expires = Date.parse(a.expiresAt);
  return typeof a.id === "string" && a.id.length >= 8
    && typeof a.order === "string" && a.order.length > 0
    && (a.event === "LeadSubmitted" || (a.event === "Purchase" && Number.isFinite(a.valuePkr) && Number(a.valuePkr) > 0))
    && Number.isFinite(expires) && expires - now.getTime() <= MAX_AUTHORIZATION_MS;
}

/** Replaces the stored value only if it is still exactly `from`. D1 counts trigger writes, so test for more than zero. */
async function swap(db: CapiDb, from: string, to: CapiSingleAuthorization | { state: "CLOSED"; outcome: string; closedAt: string }, stamp: string, guard = ""): Promise<string | undefined> {
  const next = JSON.stringify(to);
  const result = await db.prepare(`UPDATE configuration SET value=?,updated_by='capi',updated_at=? WHERE key=? AND value=?${guard}`).bind(next, stamp, CAPI_SINGLE_EVENT_KEY, from).run();
  return result.meta?.changes ? next : undefined;
}

export type CapiSingleResult = { outcome: string; attempted: boolean };

export async function sendSingleAuthorizedCapiEvent(db: CapiDb, settings: CapiSettings, now = new Date(), transport: typeof fetch = fetch): Promise<CapiSingleResult> {
  const idle = { outcome: "IDLE", attempted: false };
  const stored = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(CAPI_SINGLE_EVENT_KEY).first<{ value: string }>();
  if (!stored) return idle;
  const raw = stored.value, auth = parse(raw), stamp = now.toISOString();
  if (auth?.state === "CLOSED") return idle;
  const close = async (outcome: string, from = raw): Promise<CapiSingleResult> => {
    await swap(db, from, { ...(auth ?? {}), state: "CLOSED", outcome, closedAt: stamp }, stamp);
    return { outcome, attempted: false };
  };

  if (auth?.state === "CLAIMED") {
    // Another run took it. Leave a live one alone; close one whose run died, without ever sending again.
    if (now.getTime() - Date.parse(auth.claimedAt ?? "") < INTERRUPTED_AFTER_MS) return idle;
    await db.prepare(`UPDATE capi_events SET send_status='UNKNOWN_ACCEPTANCE',last_error='${CAPI_SINGLE_FAULT}INTERRUPTED',updated_at=? WHERE event_id=? AND send_status='SENDING' AND last_error='${CAPI_SINGLE_FAULT}IN_FLIGHT'`)
      .bind(stamp, `bm_${auth.event.toLowerCase()}_${auth.order}`).run();
    return close("INTERRUPTED");
  }
  if (!auth || auth.state !== "ARMED" || !valid(auth, now)) return close("INVALID");
  if (Date.parse(auth.expiresAt) <= now.getTime()) return close("EXPIRED");

  const { enabled, dryRun, token, datasetId, wabaId, startAt, phoneMatchPageId, testEventCode } = settings;
  const start = Date.parse(startAt ?? "");
  // Not a live sender, or a test code is set: leave the authorization unused. It still expires.
  if (!enabled || dryRun || testEventCode || !token || datasetId !== CAPI_APPROVED_DATASET_ID || !wabaId || !phoneMatchPageId || !Number.isFinite(start)) return idle;
  const delivery = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(CAPI_DELIVERY_KEY).first<{ value: string }>();
  if (delivery?.value !== "ON") return idle;

  const options = { phoneMatchPageId, orderNumber: auth.order };
  const rows = await loadCapiOrders(db, "", 2, options);
  if (rows.length !== 1) return close("ORDER_NOT_ELIGIBLE");
  const event = planCapiEvents(rows[0]!, options).find((candidate) => candidate.stage === auth.event);
  if (!event) return close("EVENT_NOT_ELIGIBLE");
  if (event.ctwaClid) return close("HAS_CLICK_ID");
  if (!event.phone) return close("NO_VERIFIED_PHONE");
  if (auth.event === "Purchase" && event.valuePkr !== auth.valuePkr) return close("VALUE_MISMATCH");
  const at = Date.parse(event.occurredAt);
  if (!(at >= Math.max(start, now.getTime() - SEND_AGE_MS) && at <= now.getTime())) return close("EVENT_OUTSIDE_WINDOW");
  if (await db.prepare("SELECT 1 AS found FROM capi_events WHERE event_id IN (?,?)").bind(event.eventId, event.stage === "Purchase" ? `purchase_${auth.order}` : event.eventId).first()) return close("ALREADY_CLAIMED");

  // The one point of no return. Of any number of concurrent runs, one changes this row; the kill switch is rechecked in the same statement.
  const claimed = await swap(db, raw, { ...auth, state: "CLAIMED", claimedAt: stamp }, stamp, ` AND EXISTS(SELECT 1 FROM configuration d WHERE d.key='${CAPI_DELIVERY_KEY}' AND d.value='ON')`);
  if (!claimed) return idle;
  if (await isCapiOptedOut(db, event.orderId)) return close("OPTED_OUT", claimed);
  // Tagged from the first write, so the click-id sender never mistakes this row for one of its own failures.
  const claim = await db.prepare(`INSERT OR IGNORE INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,attempt_count,last_error,created_at,updated_at)
    VALUES (?,?,?,?,?,'SENDING',1,'${CAPI_SINGLE_FAULT}IN_FLIGHT',?,?)`).bind(crypto.randomUUID(), event.eventId, event.stage, event.orderId, event.customerId, stamp, stamp).run();
  if (!claim.meta?.changes) return close("ALREADY_CLAIMED", claimed);

  let status: "SENT" | "FAILED" | "UNKNOWN_ACCEPTANCE" = "UNKNOWN_ACCEPTANCE";
  let error: string | null = `${CAPI_SINGLE_FAULT}NO_RESPONSE`;
  let trace: string | null = null;
  let evidence: Record<string, unknown> = {};
  try {
    const response = await transport(`https://graph.facebook.com/${CAPI_GRAPH_VERSION}/${datasetId}/events`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ data: [await buildCapiPayload(event, wabaId)] }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    const body = await response.json().catch(() => ({})) as { events_received?: number; fbtrace_id?: string; error?: { code?: number; error_subcode?: number; is_transient?: boolean; fbtrace_id?: string } };
    trace = body.fbtrace_id ?? body.error?.fbtrace_id ?? null;
    evidence = { httpStatus: response.status, eventsReceived: body.events_received, errorCode: body.error?.code, errorSubcode: body.error?.error_subcode, isTransient: body.error?.is_transient, traceId: trace };
    if (response.ok && body.events_received === 1) { status = "SENT"; error = null; }
    else {
      if (response.status >= 400 && response.status < 500) status = "FAILED";
      error = `${CAPI_SINGLE_FAULT}${response.status}_${body.error?.code ?? "NOT_ACCEPTED"}`;
    }
  } catch { /* Timeout or lost connection: Meta may or may not have the event. Stays UNKNOWN_ACCEPTANCE. */ }
  await db.prepare("UPDATE capi_events SET send_status=?,last_error=?,last_response=?,provider_response_id=?,sent_at=?,updated_at=? WHERE event_id=?")
    .bind(status, error, JSON.stringify({ [CAPI_SINGLE_MARKER]: auth.id, ...evidence }), status === "SENT" ? trace : null, status === "SENT" ? stamp : null, stamp, event.eventId).run();
  await swap(db, claimed, { ...auth, state: "CLOSED", claimedAt: stamp, closedAt: stamp, outcome: status }, stamp);
  return { outcome: status, attempted: true };
}
