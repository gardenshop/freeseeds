// Meta Conversions API for business messaging (Click-to-WhatsApp).
// Separate from the legacy CAPI_LEAD / CAPI_PURCHASE outbox, which stays locked off and quarantined: nothing here
// reads, updates or re-sends those rows. Sending needs its own flag, token and start time.
import { historicallyConfirmedSql } from "./historical-lock";

// LeadSubmitted: the customer explicitly confirmed Cash on Delivery. Purchase: money actually received.
export type CapiStage = "LeadSubmitted" | "Purchase";

export type CapiOrderRow = {
  order_id: string;
  order_number: string;
  customer_id: string;
  state: string;
  payment_status: string;
  created_at: string;
  /** The WhatsApp sender verified by Meta; the only phone number ever hashed into an event. */
  sender_wa_id: string | null;
  /** When the customer confirmed COD. Never set for a system conversion from an unpaid advance order. */
  cod_confirmed_at: string | null;
  /** 1 when this sender reached us from an ad within seven days before the order. */
  ad_referral: number;
  submitted_at: string | null;
  ctwa_clid: string | null;
  /** The number the order was placed on; absent means the original number. */
  order_channel?: string | null;
  review_state: string | null;
  approved_amount: number | null;
  approved_at: string | null;
  historical_amount: number | null; rcv_gross?: number | null; rcv_date?: string | null; rcv_basis?: string | null;
  historical_received_at: string | null;
};

export type CapiPlannedEvent = { eventId: string; stage: CapiStage; occurredAt: string; orderId: string; customerId: string; ctwaClid?: string; pageId?: string; phone?: string; valuePkr?: number };

/** Meta's hashed-phone path for ad referrals that carry no click id. Off unless a Page ID is given. */
export type CapiMatchOptions = { phoneMatchPageId?: string };

export type CapiDb = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = unknown>(): Promise<T | null>;
      all<T = unknown>(): Promise<{ results?: T[] }>;
      run(): Promise<{ meta?: { changes?: number } }>;
    };
  };
};

export type CapiSettings = {
  enabled: boolean;
  dryRun: boolean;
  token?: string;
  datasetId?: string;
  wabaId?: string;
  /** The second number's WhatsApp account and token. Without the account its orders are not reported. */
  coexWabaId?: string; coexToken?: string;
  startAt?: string;
  testEventCode?: string;
  /** Most events one run may attempt. */
  maxPerRun?: number; maxPerHour?: number;
  phoneMatchPageId?: string;
};

/** Kill switch in the configuration table. Sending needs the value ON; a failed or uncertain send sets HALTED. */
export const CAPI_DELIVERY_KEY = "capi.delivery";
/** Owner switch for the hashed-phone path. Only the value ON enables it; a rejected phone-matched send sets HALTED. */
export const CAPI_PHONE_MATCH_KEY = "capi.phone_match";
// A phone-matched event that Meta did not accept stops phone matching only, never click-id delivery.
const PHONE_FAULT = "META_CAPI_PHONE_";

/**
 * GFS-META-COEX-CAPI-001. The second number reports to its own WhatsApp account's dataset, which only Meta's answer for
 * that account can name, with its own switch: a second-number fault never halts original-number delivery.
 */
export const CAPI_COEX_DATASET_KEY = "capi.coex_dataset";
export const CAPI_COEX_DELIVERY_KEY = "capi.delivery.coex";
const COEX_FAULT = "META_CAPI_COEX_";

export const CAPI_GRAPH_VERSION = "v27.0";
/** Owner decision (AUTH-028R6): the only destination for conversion events. Anything else sends nothing. */
export const CAPI_APPROVED_DATASET_ID = "1618774386685895";
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// Meta rejects the whole request for an event over seven days old, so stop an hour short.
const SEND_AGE_MS = MAX_EVENT_AGE_MS - 60 * 60 * 1000;
const MAX_SENDS_PER_RUN = 20;
// A temporary Meta or network fault pauses sending and resumes by itself with the next new event. The event that hit it
// stays claimed and is never resent. A third such fault within a day is no longer temporary and halts.
const TRANSIENT = "META_CAPI_TRANSIENT_";
const TRANSIENT_LIMIT = 3;
const TRANSIENT_WAIT_MS = [60 * 60 * 1000, 6 * 60 * 60 * 1000];

export function pakistanE164Digits(value: string | null | undefined): string | undefined {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^03\d{9}$/.test(digits)) digits = `92${digits.slice(1)}`;
  else if (/^3\d{9}$/.test(digits)) digits = `92${digits}`;
  return /^923\d{9}$/.test(digits) ? digits : undefined;
}

/**
 * Money is real only when the order is PAID and backed by verified funds or a settled COD money order. An advance
 * payment is dated when the customer submitted its proof, so a late approval cannot make an old payment look new.
 */
function verifiedPayment(row: CapiOrderRow): { value: number; at: string } | undefined {
  if (row.payment_status !== "PAID") return undefined;
  // A workbook settlement is reported only with its actual receipt date, taken as 12:00 in Pakistan on that day.
  if (row.rcv_basis) return row.rcv_basis === "ACTUAL" && Number(row.rcv_gross) > 0 && row.rcv_date ? { value: Number(row.rcv_gross), at: `${row.rcv_date}T07:00:00.000Z` } : undefined;
  if ((row.review_state === "APPROVED" || row.review_state === "COD_PAID") && Number(row.approved_amount) > 0 && row.approved_at) {
    const at = row.review_state === "APPROVED" && row.submitted_at && row.submitted_at < row.approved_at ? row.submitted_at : row.approved_at;
    return { value: Number(row.approved_amount), at };
  }
  if (Number(row.historical_amount) > 0 && row.historical_received_at) return { value: Number(row.historical_amount), at: row.historical_received_at };
  return undefined;
}

export function planCapiEvents(row: CapiOrderRow, options: CapiMatchOptions = {}): CapiPlannedEvent[] {
  const phone = pakistanE164Digits(row.sender_wa_id);
  const pageId = options.phoneMatchPageId;
  // Never invent a click id. Without one, only a known ad referral may use the hashed-phone path.
  const identity = row.ctwa_clid ? { ctwaClid: row.ctwa_clid } : pageId && phone && row.ad_referral ? { pageId } : undefined;
  if (!identity) return [];
  const base = { orderId: row.order_id, customerId: row.customer_id, ...identity, ...(phone ? { phone } : {}) };
  const event = (stage: CapiStage, occurredAt: string, valuePkr?: number): CapiPlannedEvent =>
    ({ ...base, eventId: `bm_${stage.toLowerCase()}_${row.order_number}`, stage, occurredAt, ...(valuePkr === undefined ? {} : { valuePkr }) });
  const events: CapiPlannedEvent[] = [];
  if (row.cod_confirmed_at && !/CANCEL|EXPIRE|REJECT/.test(`${row.state} ${row.payment_status}`)) events.push(event("LeadSubmitted", row.cod_confirmed_at));
  const paid = verifiedPayment(row);
  if (paid) events.push(event("Purchase", paid.at, paid.value));
  return events;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function buildCapiPayload(event: CapiPlannedEvent, wabaId: string) {
  return {
    event_name: event.stage,
    event_id: event.eventId,
    event_time: Math.floor(Date.parse(event.occurredAt) / 1000),
    action_source: "business_messaging",
    messaging_channel: "whatsapp",
    user_data: {
      whatsapp_business_account_id: wabaId,
      ...(event.ctwaClid ? { ctwa_clid: event.ctwaClid } : { page_id: event.pageId }),
      ...(event.phone ? { ph: [await sha256Hex(event.phone)] } : {})
    },
    ...(event.valuePkr === undefined ? {} : { custom_data: { currency: "PKR", value: event.valuePkr } })
  };
}

// The order-bound record written at order creation; absent for orders without a verified ad click at that moment.
const IDENTITY_JOIN = "LEFT JOIN audit_log i ON i.id='order-identity:'||o.id AND i.action='ORDER_AD_IDENTITY'";
const IDENTITY_WA = "json_extract(i.metadata_json,'$.waId')";
// An opt-out on any customer row or on either identifier of the sender stops the order.
const OPTED_OUT = `(EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs x WHERE x.customer_id=c.id OR ltrim(x.wa_id,'+') IN (ltrim(c.wa_id,'+'), ${IDENTITY_WA}))
      OR EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='AD_MEASUREMENT_OPT_OUT' AND ltrim(a.entity_id,'+') IN (ltrim(c.wa_id,'+'), ${IDENTITY_WA})))`;
// Orders without that record: the customer row's own wa_id and an ad click no older than seven days at order time.
const ROW_CLICK = `(SELECT t.ctwa_clid FROM ctwa_attribution_touches t WHERE t.wa_id=ltrim(c.wa_id,'+') AND t.ctwa_clid IS NOT NULL AND t.source_type='ad'
        AND t.received_at<=o.created_at AND julianday(o.created_at)-julianday(t.received_at)<=7 ORDER BY t.received_at DESC LIMIT 1)`;
const ORDER_CHANNEL = "COALESCE((SELECT oc.channel FROM order_channels oc WHERE oc.order_id=o.id),'PRIMARY')";
// A click belongs to the number it arrived on, so it is never reported under the other number's WhatsApp account.
const ORDER_CLICK = `(SELECT picked.clid FROM (SELECT CASE WHEN i.id IS NULL THEN ${ROW_CLICK} ELSE json_extract(i.metadata_json,'$.ctwaClid') END AS clid) picked
  WHERE COALESCE((SELECT k.channel FROM ctwa_click_channels k WHERE k.ctwa_clid=picked.clid),'PRIMARY')=${ORDER_CHANNEL})`;
// A customer row that names a different WhatsApp user than the record is never attributed.
const SAME_SENDER = `(i.id IS NULL OR c.wa_id IS NULL OR ltrim(c.wa_id,'+')=${IDENTITY_WA})`;

const COD_CONFIRMED_AT = `(SELECT MIN(a.created_at) FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='COD_ORDER_CONFIRMED' AND a.actor_type='CUSTOMER'
        AND COALESCE(json_extract(a.metadata_json,'$.consentSource'),'')<>'COD_FALLBACK_AUTHORIZATION'
        AND NOT EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=o.id AND d.test_hold<>0))`;
const SENDER = `COALESCE(${IDENTITY_WA}, c.wa_id)`;
// The order-bound record exists only for an ad referral; older orders are read from the touches.
const AD_REFERRAL = `(i.id IS NOT NULL OR EXISTS(SELECT 1 FROM ctwa_attribution_touches r WHERE r.wa_id=ltrim(${SENDER},'+') AND r.source_type='ad'
        AND r.received_at<=o.created_at AND julianday(o.created_at)-julianday(r.received_at)<=7))`;
/** The columns planCapiEvents needs beyond the order, payment and click; shared with the controlled test. */
export const CAPI_EVIDENCE_SQL = `${SENDER} AS sender_wa_id,${COD_CONFIRMED_AT} AS cod_confirmed_at,${AD_REFERRAL} AS ad_referral,p.submitted_at`;

export async function loadCapiOrders(db: CapiDb, updatedSince: string, limit = 500, options: CapiMatchOptions = {}): Promise<CapiOrderRow[]> {
  const identified = options.phoneMatchPageId ? `((${ORDER_CLICK}) IS NOT NULL OR ${AD_REFERRAL})` : `(${ORDER_CLICK}) IS NOT NULL`;
  const rows = await db.prepare(`SELECT o.id AS order_id,o.order_number,o.customer_id,o.state,o.payment_status,o.created_at,
      p.review_state,p.approved_amount,p.approved_at,
      h.received_amount_pkr AS historical_amount,h.received_at AS historical_received_at,
      rcv.gross_pkr AS rcv_gross,COALESCE(actual.receipt_date,rcv.payment_date) AS rcv_date,CASE WHEN actual.order_id IS NOT NULL THEN 'ACTUAL' ELSE rcv.payment_date_basis END AS rcv_basis,
      ${CAPI_EVIDENCE_SQL},${ORDER_CLICK} AS ctwa_clid,${ORDER_CHANNEL} AS order_channel
    FROM orders o
    JOIN customers c ON c.id=o.customer_id
    ${IDENTITY_JOIN}
    LEFT JOIN payments p ON p.order_id=o.id
    LEFT JOIN cod_historical_mo_receipts h ON h.order_id=o.id
    LEFT JOIN historical_rcv_settlements rcv ON rcv.order_id=o.id
    LEFT JOIN historical_rcv_receipt_dates actual ON actual.order_id=o.id
    WHERE o.updated_at>=? AND o.test_order=0 AND o.financial_fulfillment_hold=0
      AND (o.payment_status IN ('PAID','COD_PENDING'))
      AND ${SAME_SENDER}
      AND ${identified}
      AND NOT ${OPTED_OUT}
      AND (rcv.payment_date_basis='ACTUAL' OR actual.order_id IS NOT NULL OR (rcv.order_id IS NULL AND NOT ${historicallyConfirmedSql("o.id")}))
    ORDER BY o.updated_at DESC LIMIT ?`).bind(updatedSince, limit).all<CapiOrderRow>();
  return rows.results ?? [];
}

export type CapiOutcome = "ACCEPTED" | "UNCERTAIN" | "FAILED" | "QUEUED" | "AWAITING_PHONE_APPROVAL" | "MISSING_MATCHING_DATA" | "OPTED_OUT" | "DUPLICATE" | "EXPIRED" | "BEFORE_START" | "HELD" | "RECEIPT_DATE_MISSING";

/**
 * Read-only: puts every conversion this system knows of since startAt into exactly one outcome, with the sender's own rules,
 * so nothing is left out silently. Returns counts and times only, no identifiers.
 */
export async function capiReconciliation(db: CapiDb, startAt: string, now = new Date()) {
  const phoneMatch = (await db.prepare("SELECT value FROM configuration WHERE key=?").bind(CAPI_PHONE_MATCH_KEY).first<{ value: string }>())?.value ?? "OFF";
  const rows = (await db.prepare(`SELECT o.id AS order_id,o.order_number,o.customer_id,o.state,o.payment_status,o.created_at,
      p.review_state,p.approved_amount,p.approved_at,
      h.received_amount_pkr AS historical_amount,h.received_at AS historical_received_at,
      rcv.gross_pkr AS rcv_gross,COALESCE(actual.receipt_date,rcv.payment_date) AS rcv_date,CASE WHEN actual.order_id IS NOT NULL THEN 'ACTUAL' ELSE rcv.payment_date_basis END AS rcv_basis,
      ${CAPI_EVIDENCE_SQL},${ORDER_CLICK} AS ctwa_clid,
      ${OPTED_OUT} AS opted_out,${SAME_SENDER} AS same_sender,o.financial_fulfillment_hold AS hold,${historicallyConfirmedSql("o.id")} AS historical
    FROM orders o
    JOIN customers c ON c.id=o.customer_id
    ${IDENTITY_JOIN}
    LEFT JOIN payments p ON p.order_id=o.id
    LEFT JOIN cod_historical_mo_receipts h ON h.order_id=o.id
    LEFT JOIN historical_rcv_settlements rcv ON rcv.order_id=o.id
    LEFT JOIN historical_rcv_receipt_dates actual ON actual.order_id=o.id
    WHERE o.updated_at>=? AND o.test_order=0 AND o.payment_status IN ('PAID','COD_PENDING')
    ORDER BY o.updated_at DESC LIMIT 2000`).bind(startAt).all<CapiOrderRow & { opted_out: number; same_sender: number; hold: number; historical: number }>()).results ?? [];
  const ids = (await db.prepare("SELECT event_id,send_status FROM capi_events WHERE substr(event_id,1,3)='bm_' OR substr(event_id,1,9)='purchase_'").bind().all<{ event_id: string; send_status: string }>()).results ?? [];
  const known = new Map(ids.map((row) => [row.event_id, row.send_status]));
  const counts: Record<CapiStage, Partial<Record<CapiOutcome, number>>> = { LeadSubmitted: {}, Purchase: {} };
  let oldestQueued: string | null = null;
  let nextPhoneExpiry: string | null = null;
  const add = (stage: CapiStage, outcome: CapiOutcome) => { counts[stage][outcome] = (counts[stage][outcome] ?? 0) + 1; };
  for (const row of rows) {
    if (row.payment_status === "PAID" && row.rcv_basis && row.rcv_basis !== "ACTUAL") add("Purchase", "RECEIPT_DATE_MISSING");
    // Planned with a placeholder identity only to learn the stages and their times; nothing is sent from here.
    for (const event of planCapiEvents({ ...row, ctwa_clid: "reconciliation" })) {
      const status = known.get(event.eventId);
      const at = Date.parse(event.occurredAt);
      let outcome: CapiOutcome;
      if (status) outcome = status === "SENT" ? "ACCEPTED" : status === "FAILED" ? "FAILED" : "UNCERTAIN";
      else if (event.stage === "Purchase" && known.has(`purchase_${row.order_number}`)) outcome = "DUPLICATE";
      else if (Number(row.opted_out)) outcome = "OPTED_OUT";
      else if (Number(row.hold) || (Number(row.historical) && row.rcv_basis !== "ACTUAL")) outcome = "HELD";
      else if (at < Date.parse(startAt)) outcome = "BEFORE_START";
      else if (at < now.getTime() - SEND_AGE_MS) outcome = "EXPIRED";
      else if (!Number(row.same_sender)) outcome = "MISSING_MATCHING_DATA";
      else if (row.ctwa_clid || (phoneMatch === "ON" && row.ad_referral && pakistanE164Digits(row.sender_wa_id))) {
        outcome = "QUEUED";
        if (!oldestQueued || event.occurredAt < oldestQueued) oldestQueued = event.occurredAt;
      } else if (row.ad_referral && pakistanE164Digits(row.sender_wa_id)) {
        outcome = "AWAITING_PHONE_APPROVAL";
        const expires = new Date(at + SEND_AGE_MS).toISOString();
        if (!nextPhoneExpiry || expires < nextPhoneExpiry) nextPhoneExpiry = expires;
      } else outcome = "MISSING_MATCHING_DATA";
      add(event.stage, outcome);
    }
  }
  return { startAt, phoneMatch, counts, oldestQueued, nextPhoneExpiry };
}

async function isOptedOut(db: CapiDb, orderId: string): Promise<boolean> {
  return Boolean(await db.prepare(`SELECT 1 AS found FROM orders o JOIN customers c ON c.id=o.customer_id ${IDENTITY_JOIN} WHERE o.id=? AND ${OPTED_OUT}`).bind(orderId).first());
}

/** Builds every payload and records only counts. Writes no capi_events row and makes no network call. */
// eslint-disable-next-line no-console
export async function runCapiDryRun(db: CapiDb, wabaId: string, now = new Date(), log: (line: string) => void = console.log, options: CapiMatchOptions = {}): Promise<boolean> {
  const id = `capi-dryrun:${now.toISOString().slice(0, 10)}`;
  if (await db.prepare("SELECT id FROM audit_log WHERE id=?").bind(id).first()) return false;
  const orders = await loadCapiOrders(db, new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(), 500, options);
  const summary = { ordersWithClid: 0, withHashedPhone: 0, withinSevenDays: 0, LeadSubmitted: 0, Purchase: 0 };
  for (const row of orders) {
    const events = planCapiEvents(row, options);
    if (row.ctwa_clid) summary.ordersWithClid += 1;
    if (events.some((event) => event.phone)) summary.withHashedPhone += 1;
    for (const event of events) {
      summary[event.stage] += 1;
      if (now.getTime() - Date.parse(event.occurredAt) <= MAX_EVENT_AGE_MS) summary.withinSevenDays += 1;
      const payload = await buildCapiPayload(event, wabaId);
      log(JSON.stringify({ capiDryRun: { ...payload, user_data: { whatsapp_business_account_id: "set", ...(event.ctwaClid ? { ctwa_clid: "redacted" } : { page_id: "set" }), ...(event.phone ? { ph: "sha256-redacted" } : {}) } } }));
    }
  }
  await db.prepare(`INSERT OR IGNORE INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at)
    VALUES(?,'CAPI_DRY_RUN','SYSTEM','capi','CAPI',?,?,?,?)`).bind(id, id, id, JSON.stringify(summary), now.toISOString()).run();
  return true;
}

async function deliveryOnSince(db: CapiDb): Promise<string | undefined> {
  const row = await db.prepare("SELECT value,updated_at FROM configuration WHERE key=?").bind(CAPI_DELIVERY_KEY).first<{ value: string; updated_at: string }>();
  return row?.value === "ON" ? row.updated_at : undefined;
}

async function configValue(db: CapiDb, key: string): Promise<{ value: string; updated_at: string } | null> {
  return db.prepare("SELECT value,updated_at FROM configuration WHERE key=?").bind(key).first<{ value: string; updated_at: string }>();
}

/**
 * Asks Meta for the dataset of the second WhatsApp account (Meta returns the existing one or creates it) and records it,
 * switching second-number delivery on. Tried at most once a day until it succeeds. Tokens are never logged or stored.
 */
export async function provisionCoexDataset(db: CapiDb, wabaId: string | undefined, tokens: (string | undefined)[], now = new Date(), transport: typeof fetch = fetch): Promise<string | undefined> {
  if (!wabaId || await configValue(db, CAPI_COEX_DATASET_KEY)) return undefined;
  const stamp = now.toISOString(), id = `capi-coex-dataset:${stamp.slice(0, 13)}`;
  if (await db.prepare("SELECT 1 AS found FROM audit_log WHERE id=?").bind(id).first()) return undefined;
  const answers: { token: number; httpStatus?: number; errorCode?: number; errorSubcode?: number }[] = [];
  let datasetId: string | undefined;
  for (const [index, token] of tokens.entries()) {
    if (!token || datasetId) continue;
    try {
      const response = await transport(`https://graph.facebook.com/${CAPI_GRAPH_VERSION}/${wabaId}/dataset`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json().catch(() => ({})) as { id?: unknown; dataset_id?: unknown; error?: { code?: number; error_subcode?: number } };
      const found = String(body.id ?? body.dataset_id ?? "");
      answers.push({ token: index, httpStatus: response.status, errorCode: body.error?.code, errorSubcode: body.error?.error_subcode });
      if (response.ok && /^\d{6,20}$/.test(found)) datasetId = found;
    } catch {
      answers.push({ token: index });
    }
  }
  await db.prepare("INSERT OR IGNORE INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'CAPI_COEX_DATASET','SYSTEM','capi','CAPI','coex_dataset',?,?,?)")
    .bind(id, id, JSON.stringify({ datasetId: datasetId ?? null, answers }), stamp).run();
  if (!datasetId) return undefined;
  for (const [key, value] of [[CAPI_COEX_DATASET_KEY, datasetId], [CAPI_COEX_DELIVERY_KEY, "ON"]]) {
    await db.prepare("INSERT OR IGNORE INTO configuration(key,value,environment,updated_at) VALUES(?,?,'production',?)").bind(key, value, stamp).run();
  }
  return datasetId;
}

/** The second number's destination, or nothing while it is unknown, switched off, halted or pausing after a fault. */
async function coexLane(db: CapiDb, settings: CapiSettings, now: Date): Promise<{ account: string; dataset: string } | undefined> {
  const account = settings.coexWabaId;
  if (!account) return undefined;
  const dataset = (await configValue(db, CAPI_COEX_DATASET_KEY))?.value;
  const delivery = await configValue(db, CAPI_COEX_DELIVERY_KEY);
  if (!dataset || delivery?.value !== "ON") return undefined;
  const stamp = now.toISOString();
  const stop = async (reason: string) => { await halt(db, stamp, reason, CAPI_COEX_DELIVERY_KEY); return undefined; };
  const problem = await db.prepare(`SELECT 1 AS found FROM capi_events WHERE substr(event_id,1,3)='bm_' AND send_status IN ('FAILED','UNKNOWN_ACCEPTANCE','SENDING') AND updated_at>=? AND last_error LIKE '${COEX_FAULT}%' AND last_error NOT LIKE '${COEX_FAULT}TRANSIENT_%' LIMIT 1`).bind(delivery.updated_at).first();
  if (problem) return stop("PERSISTENT_OR_UNFINISHED_SEND");
  const dayFloor = new Date(Math.max(Date.parse(delivery.updated_at), now.getTime() - 86_400_000)).toISOString();
  const faults = await db.prepare(`SELECT COUNT(*) AS n,MAX(updated_at) AS latest FROM capi_events WHERE substr(event_id,1,3)='bm_' AND last_error LIKE '${COEX_FAULT}TRANSIENT_%' AND updated_at>=?`).bind(dayFloor).first<{ n: number; latest: string | null }>();
  const failures = Number(faults?.n ?? 0);
  if (failures >= TRANSIENT_LIMIT) return stop("REPEATED_TEMPORARY_FAULTS");
  if (failures && now.getTime() - Date.parse(String(faults!.latest)) < TRANSIENT_WAIT_MS[failures - 1]!) return undefined;
  return { account, dataset };
}

async function phoneMatchOn(db: CapiDb): Promise<boolean> {
  return (await db.prepare("SELECT value FROM configuration WHERE key=?").bind(CAPI_PHONE_MATCH_KEY).first<{ value: string }>())?.value === "ON";
}

async function halt(db: CapiDb, stamp: string, reason: string, key = CAPI_DELIVERY_KEY): Promise<void> {
  await db.prepare("UPDATE configuration SET value='HALTED',updated_by='capi',updated_at=? WHERE key=?").bind(stamp, key).run();
  await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'SYSTEM','capi','CAPI',?,?,?,?)")
    .bind(crypto.randomUUID(), key === CAPI_DELIVERY_KEY ? "CAPI_DELIVERY_HALTED" : key === CAPI_COEX_DELIVERY_KEY ? "CAPI_COEX_DELIVERY_HALTED" : "CAPI_PHONE_MATCH_HALTED", key === CAPI_DELIVERY_KEY ? "delivery" : key === CAPI_COEX_DELIVERY_KEY ? "coex_delivery" : "phone_match", crypto.randomUUID(), JSON.stringify({ reason }), stamp).run();
}

/**
 * Sends events that happened after startAt and within seven days. Each event is claimed in capi_events before the
 * network call, so it is attempted at most once and never resent. A temporary fault pauses delivery for a while; a
 * rejection, an unreceived or unfinished send, or repeated faults halt it until someone switches it on again.
 */
export async function sendCapiEvents(db: CapiDb, settings: CapiSettings, now = new Date(), transport: typeof fetch = fetch): Promise<{ sent: number; failed: number; unknown: number }> {
  const result = { sent: 0, failed: 0, unknown: 0 };
  const { enabled, dryRun, token, datasetId, wabaId, startAt, phoneMatchPageId } = settings;
  const start = Date.parse(startAt ?? "");
  if (!enabled || dryRun || !token || datasetId !== CAPI_APPROVED_DATASET_ID || !wabaId || !Number.isFinite(start)) return result;
  const since = await deliveryOnSince(db);
  if (!since) return result;
  const stamp = now.toISOString();
  // A run that died mid-send, or any problem recorded since delivery was switched on, keeps it stopped.
  const problem = await db.prepare(`SELECT 1 AS found FROM capi_events WHERE substr(event_id,1,3)='bm_' AND send_status IN ('FAILED','UNKNOWN_ACCEPTANCE','SENDING') AND updated_at>=? AND COALESCE(last_error,'') NOT LIKE '${TRANSIENT}%' AND COALESCE(last_error,'') NOT LIKE '${PHONE_FAULT}%' AND COALESCE(last_error,'') NOT LIKE '${COEX_FAULT}%' LIMIT 1`).bind(since).first();
  if (problem) { await halt(db, stamp, "PERSISTENT_OR_UNFINISHED_SEND"); return result; }
  const dayFloor = new Date(Math.max(Date.parse(since), now.getTime() - 86_400_000)).toISOString();
  const faults = await db.prepare(`SELECT COUNT(*) AS n,MAX(updated_at) AS latest FROM capi_events WHERE substr(event_id,1,3)='bm_' AND last_error LIKE '${TRANSIENT}%' AND updated_at>=?`).bind(dayFloor).first<{ n: number; latest: string | null }>();
  const failures = Number(faults?.n ?? 0);
  if (failures >= TRANSIENT_LIMIT) { await halt(db, stamp, "REPEATED_TEMPORARY_FAULTS"); return result; }
  if (failures && now.getTime() - Date.parse(String(faults!.latest)) < TRANSIENT_WAIT_MS[failures - 1]!) return result;
  let limit = Math.min(Math.max(Math.trunc(settings.maxPerRun || MAX_SENDS_PER_RUN), 1), MAX_SENDS_PER_RUN);
  if (settings.maxPerHour && settings.maxPerHour > 0) {
    const recent = await db.prepare("SELECT COUNT(*) AS n FROM capi_events WHERE substr(event_id,1,3)='bm_' AND created_at>?").bind(new Date(now.getTime() - 3_600_000).toISOString()).first<{ n: number }>();
    limit = Math.min(limit, Math.trunc(settings.maxPerHour) - Number(recent?.n ?? 0));
    if (limit <= 0) return result;
  }
  const floor = Math.max(start, now.getTime() - SEND_AGE_MS);
  // The hashed-phone path needs a Page ID and the owner's switch.
  const options = { phoneMatchPageId: phoneMatchPageId && await phoneMatchOn(db) ? phoneMatchPageId : undefined };
  const orders = await loadCapiOrders(db, new Date(floor).toISOString(), 500, options);
  // Earliest event first, so the event closest to Meta's seven-day limit goes first, whenever its order last changed.
  const queue = orders.flatMap((row) => planCapiEvents(row, options).map((event) => ({ event, orderNumber: row.order_number, coex: row.order_channel === "COEX" })))
    .filter(({ event }) => Date.parse(event.occurredAt) >= floor && Date.parse(event.occurredAt) <= now.getTime())
    .sort((a, b) => Date.parse(a.event.occurredAt) - Date.parse(b.event.occurredAt));
  let second = queue.some((item) => item.coex) ? await coexLane(db, settings, now) : undefined;
  for (const { event, orderNumber, coex } of queue) {
      if (result.sent >= limit) return result;
      const lane = coex ? second : { account: wabaId, dataset: datasetId };
      if (!lane) continue;
      // An order the old pipeline already tried to report as a Purchase is never reported again.
      if (event.stage === "Purchase" && await db.prepare("SELECT 1 AS found FROM capi_events WHERE event_id=?").bind(`purchase_${orderNumber}`).first()) continue;
      // Checked again here: the opt-out or a kill switch may have arrived after the orders were loaded.
      if (await isOptedOut(db, event.orderId)) continue;
      if (!(await deliveryOnSince(db))) return result;
      if (event.pageId && !(await phoneMatchOn(db))) continue;
      const claim = await db.prepare(`INSERT OR IGNORE INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,attempt_count,created_at,updated_at)
        VALUES (?,?,?,?,?,'SENDING',1,?,?)`).bind(crypto.randomUUID(), event.eventId, event.stage, event.orderId, event.customerId, stamp, stamp).run();
      if (!claim.meta?.changes) continue;
      // Marks the lane before the network call, so a run that dies here stops only the second number.
      if (coex) await db.prepare("UPDATE capi_events SET last_error=? WHERE event_id=?").bind(`${COEX_FAULT}UNFINISHED`, event.eventId).run();
      let status: "SENT" | "FAILED" | "UNKNOWN_ACCEPTANCE" = "UNKNOWN_ACCEPTANCE";
      let error: string | null = null;
      let trace: string | null = null;
      let evidence: string | null = null;
      let temporary = false;
      try {
        const response = await transport(`https://graph.facebook.com/${CAPI_GRAPH_VERSION}/${lane.dataset}/events`, {
          method: "POST",
          headers: { Authorization: `Bearer ${(coex && settings.coexToken) || token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ data: [await buildCapiPayload(event, lane.account)], ...(settings.testEventCode ? { test_event_code: settings.testEventCode } : {}) })
        });
        const body = await response.json().catch(() => ({})) as { events_received?: number; fbtrace_id?: string; error?: { code?: number; error_subcode?: number; is_transient?: boolean; fbtrace_id?: string } };
        trace = body.fbtrace_id ?? body.error?.fbtrace_id ?? null;
        evidence = JSON.stringify({ httpStatus: response.status, eventsReceived: body.events_received, errorCode: body.error?.code, errorSubcode: body.error?.error_subcode, isTransient: body.error?.is_transient, traceId: trace });
        temporary = response.status >= 500 || response.status === 429 || body.error?.is_transient === true;
        if (response.ok && body.events_received === 1) status = "SENT";
        else {
          if (response.status < 500) status = "FAILED";
          error = temporary ? `${TRANSIENT}${response.status}` : `META_CAPI_${response.status}_${body.error?.code ?? "REJECTED"}`;
        }
      } catch {
        temporary = true;
        error = `${TRANSIENT}NETWORK`;
      }
      if (!coex && event.pageId && status !== "SENT" && !temporary) error = `${PHONE_FAULT}${(error ?? "META_CAPI_NOT_ACCEPTED").replace(/^META_CAPI_/, "")}`;
      if (coex && status !== "SENT") error = `${COEX_FAULT}${(error ?? "META_CAPI_NOT_ACCEPTED").replace(/^META_CAPI_/, "")}`;
      await db.prepare("UPDATE capi_events SET send_status=?,last_error=?,last_response=?,provider_response_id=?,sent_at=?,updated_at=? WHERE event_id=?")
        .bind(status, error, evidence, status === "SENT" ? trace : null, status === "SENT" ? stamp : null, stamp, event.eventId).run();
      result[status === "SENT" ? "sent" : status === "FAILED" ? "failed" : "unknown"] += 1;
      if (coex && status !== "SENT") {
        if (!temporary) await halt(db, stamp, error ?? "NOT_ACCEPTED", CAPI_COEX_DELIVERY_KEY);
        second = undefined;
        continue;
      }
      if (status !== "SENT") { if (!temporary) await halt(db, stamp, error ?? "NOT_ACCEPTED", event.pageId ? CAPI_PHONE_MATCH_KEY : CAPI_DELIVERY_KEY); return result; }
  }
  return result;
}
