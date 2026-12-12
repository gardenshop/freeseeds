// Meta Conversions API for business messaging (Click-to-WhatsApp).
// Separate from the legacy CAPI_LEAD / CAPI_PURCHASE outbox, which stays locked off and quarantined: nothing here
// reads, updates or re-sends those rows. Sending needs its own flag, token and start time.

export type CapiStage = "LeadSubmitted" | "QualifiedLead" | "Purchase";

export type CapiOrderRow = {
  order_id: string;
  order_number: string;
  customer_id: string;
  state: string;
  payment_status: string;
  duplicate_review_required: number;
  created_at: string;
  normalized_phone: string | null;
  city: string | null;
  ctwa_clid: string | null;
  review_state: string | null;
  approved_amount: number | null;
  approved_at: string | null;
  historical_amount: number | null;
  historical_received_at: string | null;
};

export type CapiPlannedEvent = { eventId: string; stage: CapiStage; occurredAt: string; orderId: string; customerId: string; ctwaClid: string; phone?: string; valuePkr?: number };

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
  startAt?: string;
  testEventCode?: string;
  testOrderId?: string;
  diagnostics?: boolean;
  timeoutMs?: number;
};

export const CAPI_GRAPH_VERSION = "v27.0";
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SENDS_PER_RUN = 20;
const DEFAULT_TIMEOUT_MS = 10_000;

function redactDiagnostic(value: string): string {
  return value
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/(token|access_token|authorization)\s*[:=]\s*[^,\s}]+/gi, "$1:[REDACTED]")
    .slice(0, 300);
}

function logCapiDiagnostic(enabled: boolean | undefined, details: Record<string, unknown>): void {
  if (!enabled) return;
  // eslint-disable-next-line no-console
  console.error(JSON.stringify({ capiDiag: details }));
}

export function pakistanE164Digits(value: string | null | undefined): string | undefined {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^03\d{9}$/.test(digits)) digits = `92${digits.slice(1)}`;
  else if (/^3\d{9}$/.test(digits)) digits = `92${digits}`;
  return /^923\d{9}$/.test(digits) ? digits : undefined;
}

/** Money is real only when the order is PAID and backed by verified funds or a settled COD money order. */
function verifiedPayment(row: CapiOrderRow): { value: number; at: string } | undefined {
  if (row.payment_status !== "PAID") return undefined;
  if ((row.review_state === "APPROVED" || row.review_state === "COD_PAID") && Number(row.approved_amount) > 0 && row.approved_at) {
    return { value: Number(row.approved_amount), at: row.approved_at };
  }
  if (Number(row.historical_amount) > 0 && row.historical_received_at) return { value: Number(row.historical_amount), at: row.historical_received_at };
  return undefined;
}

export function planCapiEvents(row: CapiOrderRow): CapiPlannedEvent[] {
  if (!row.ctwa_clid) return [];
  const phone = pakistanE164Digits(row.normalized_phone);
  const base = { orderId: row.order_id, customerId: row.customer_id, ctwaClid: row.ctwa_clid, ...(phone ? { phone } : {}) };
  const event = (stage: CapiStage, occurredAt: string, valuePkr?: number): CapiPlannedEvent =>
    ({ ...base, eventId: `bm_${stage.toLowerCase()}_${row.order_number}`, stage, occurredAt, ...(valuePkr === undefined ? {} : { valuePkr }) });
  const abandoned = /CANCEL|EXPIRE|REJECT/.test(`${row.state} ${row.payment_status}`);
  const events: CapiPlannedEvent[] = [];
  if (!abandoned) {
    events.push(event("LeadSubmitted", row.created_at));
    if (phone && row.city?.trim() && !Number(row.duplicate_review_required)) events.push(event("QualifiedLead", row.created_at));
  }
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
      ctwa_clid: event.ctwaClid,
      ...(event.phone ? { ph: [await sha256Hex(event.phone)] } : {})
    },
    ...(event.valuePkr === undefined ? {} : { custom_data: { currency: "PKR", value: event.valuePkr } })
  };
}

export async function loadCapiOrders(db: CapiDb, updatedSince: string, limit = 500, testOrderId?: string): Promise<CapiOrderRow[]> {
  const rows = await db.prepare(`SELECT o.id AS order_id,o.order_number,o.customer_id,o.state,o.payment_status,o.duplicate_review_required,o.created_at,
      c.normalized_phone,c.city,p.review_state,p.approved_amount,p.approved_at,
      h.received_amount_pkr AS historical_amount,h.received_at AS historical_received_at,
      (SELECT t.ctwa_clid FROM ctwa_attribution_touches t WHERE t.wa_id=c.wa_id AND t.ctwa_clid IS NOT NULL AND t.received_at<=o.created_at
        ORDER BY t.received_at DESC LIMIT 1) AS ctwa_clid
    FROM orders o
    JOIN customers c ON c.id=o.customer_id
    LEFT JOIN payments p ON p.order_id=o.id
    LEFT JOIN cod_historical_mo_receipts h ON h.order_id=o.id
      WHERE o.updated_at>=? AND o.test_order=0 AND o.financial_fulfillment_hold=0
      AND EXISTS(SELECT 1 FROM ctwa_attribution_touches t WHERE t.wa_id=c.wa_id AND t.ctwa_clid IS NOT NULL)
      AND (? IS NULL OR o.id=?)
    ORDER BY o.updated_at DESC LIMIT ?`).bind(updatedSince, testOrderId ?? null, testOrderId ?? null, limit).all<CapiOrderRow>();
  return rows.results ?? [];
}

/** Builds every payload and records only counts. Writes no capi_events row and makes no network call. */
// eslint-disable-next-line no-console
export async function runCapiDryRun(db: CapiDb, wabaId: string, now = new Date(), log: (line: string) => void = console.log): Promise<boolean> {
  const id = `capi-dryrun:${now.toISOString().slice(0, 10)}`;
  if (await db.prepare("SELECT id FROM audit_log WHERE id=?").bind(id).first()) return false;
  const orders = await loadCapiOrders(db, new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString());
  const summary = { ordersWithClid: 0, withHashedPhone: 0, withinSevenDays: 0, LeadSubmitted: 0, QualifiedLead: 0, Purchase: 0 };
  for (const row of orders) {
    const events = planCapiEvents(row);
    if (row.ctwa_clid) summary.ordersWithClid += 1;
    if (row.ctwa_clid && pakistanE164Digits(row.normalized_phone)) summary.withHashedPhone += 1;
    for (const event of events) {
      summary[event.stage] += 1;
      if (now.getTime() - Date.parse(event.occurredAt) <= MAX_EVENT_AGE_MS) summary.withinSevenDays += 1;
      const payload = await buildCapiPayload(event, wabaId);
      log(JSON.stringify({ capiDryRun: { ...payload, user_data: { whatsapp_business_account_id: "set", ctwa_clid: "redacted", ...(event.phone ? { ph: "sha256-redacted" } : {}) } } }));
    }
  }
  await db.prepare(`INSERT OR IGNORE INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at)
    VALUES(?,'CAPI_DRY_RUN','SYSTEM','capi','CAPI',?,?,?,?)`).bind(id, id, id, JSON.stringify(summary), now.toISOString()).run();
  return true;
}

/**
 * Sends events that happened after startAt and within seven days. Each event is claimed in capi_events before the
 * network call, so it is attempted at most once: a failed or uncertain send is never retried automatically.
 */
export async function sendCapiEvents(db: CapiDb, settings: CapiSettings, now = new Date(), transport: typeof fetch = fetch): Promise<{ sent: number; failed: number; unknown: number }> {
  const result = { sent: 0, failed: 0, unknown: 0 };
  if (settings.dryRun) return result;
  const { enabled, token, datasetId, wabaId, startAt, testOrderId } = settings;
  const start = Date.parse(startAt ?? "");
  if (!enabled || !token || !datasetId || !wabaId || !Number.isFinite(start)) return result;
  const floor = Math.max(start, now.getTime() - MAX_EVENT_AGE_MS);
  const orders = await loadCapiOrders(db, new Date(floor).toISOString(), 500, testOrderId);
  const stamp = now.toISOString();
  for (const row of orders) {
    // An order the old pipeline already tried to report as a Purchase is never reported again.
    const legacyPurchase = await db.prepare("SELECT 1 AS found FROM capi_events WHERE event_id=?").bind(`purchase_${row.order_number}`).first();
    for (const event of planCapiEvents(row)) {
      if (result.sent + result.failed + result.unknown >= MAX_SENDS_PER_RUN) return result;
      if (Date.parse(event.occurredAt) < floor || (event.stage === "Purchase" && legacyPurchase)) continue;
      let claim = await db.prepare(`INSERT OR IGNORE INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,attempt_count,created_at,updated_at)
        VALUES (?,?,?,?,?,'SENDING',1,?,?)`).bind(crypto.randomUUID(), event.eventId, event.stage, event.orderId, event.customerId, stamp, stamp).run();
      if (!claim.meta?.changes && testOrderId === row.order_id) {
        claim = await db.prepare("UPDATE capi_events SET send_status='SENDING',attempt_count=attempt_count+1,last_error=NULL,updated_at=? WHERE event_id=? AND send_status IN ('PENDING','UNKNOWN_ACCEPTANCE')").bind(stamp, event.eventId).run();
      }
      if (!claim.meta?.changes) continue;
      let status: "SENT" | "FAILED" | "UNKNOWN_ACCEPTANCE" = "UNKNOWN_ACCEPTANCE";
      let error: string | null = null;
      let trace: string | null = null;
      const url = `https://graph.facebook.com/${CAPI_GRAPH_VERSION}/${datasetId}/events`;
      try {
        const controller = new AbortController();
        const timeoutMs = settings.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let response: Response;
        try {
          response = await Promise.race([
            transport(url, {
              method: "POST",
              headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
              body: JSON.stringify({ data: [await buildCapiPayload(event, wabaId)], ...(settings.testEventCode ? { test_event_code: settings.testEventCode } : {}) }),
              signal: controller.signal
            }),
            new Promise<Response>((_, reject) => setTimeout(() => reject(new Error("CAPI_TIMEOUT")), timeoutMs))
          ]);
        } finally {
          clearTimeout(timer);
        }
        const rawBody = await response.text();
        let body: { events_received?: number; fbtrace_id?: string; error?: { code?: number; error_subcode?: number; fbtrace_id?: string } } = {};
        try { body = JSON.parse(rawBody) as typeof body; } catch { /* diagnostics retain the redacted raw body */ }
        trace = body.fbtrace_id ?? body.error?.fbtrace_id ?? null;
        logCapiDiagnostic(settings.diagnostics, { event: event.stage, status: response.status, metaCode: body.error?.code ?? null, subcode: body.error?.error_subcode ?? null, fbtraceId: trace, response: redactDiagnostic(rawBody) });
        if (response.ok && body.events_received === 1) status = "SENT";
        else if (response.status < 500) { status = "FAILED"; error = `META_CAPI_${response.status}_${body.error?.code ?? "REJECTED"}`; }
        else error = `META_CAPI_${response.status}`;
      } catch (caught) {
        const exception = caught instanceof Error ? caught : new Error(String(caught));
        const timedOut = exception.message === "CAPI_TIMEOUT" || exception.name === "AbortError";
        error = timedOut ? "META_CAPI_TIMEOUT" : "META_CAPI_NETWORK";
        logCapiDiagnostic(settings.diagnostics, { event: event.stage, status: null, errorName: exception.name, errorMessage: redactDiagnostic(exception.message) });
      }
      await db.prepare("UPDATE capi_events SET send_status=?,last_error=?,provider_response_id=?,sent_at=?,updated_at=? WHERE event_id=?")
        .bind(status, error, status === "SENT" ? trace : null, status === "SENT" ? stamp : null, stamp, event.eventId).run();
      result[status === "SENT" ? "sent" : status === "FAILED" ? "failed" : "unknown"] += 1;
    }
  }
  return result;
}

let consentLineEnabled = false;

export function configureCapiConsentLine(value: string | undefined): void {
  consentLineEnabled = value === "true";
}

/** Adds the ad-measurement notice to the order review message when the flag is on. */
export function withCapiConsentLine(text: string, locale: "en" | "ur"): string {
  if (!consentLineEnabled) return text;
  const line = locale === "ur"
    ? "آپ کی معلومات صرف بیج کی ترسیل اور ہمارے فیس بک اشتہارات کی پیمائش کے لیے استعمال ہوں گی۔ کسی بھی وقت STOP لکھ کر بند کریں۔"
    : "Your details are used only to deliver your seeds and to measure our Facebook ads. Reply STOP anytime.";
  const combined = `${text}\n\n${line}`;
  return combined.length <= 1024 ? combined : text;
}
