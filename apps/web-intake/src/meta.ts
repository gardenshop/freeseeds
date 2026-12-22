/**
 * GFS-WEB-006: Lead and Purchase events for the SeedExpress website, sent from the server to Meta's Conversions API.
 *
 * Separate from the WhatsApp conversion pipeline: its own dataset, token, queue table (in the website's database) and
 * cron. It reads the Admin database and never writes it. The dataset ID is fixed in code.
 *
 * - Lead: once per accepted order, with the event ID the browser also sent, so Meta deduplicates the pair.
 * - Purchase: once per order, only after Admin records the money: a verified advance payment or a collected COD. Its time
 *   is when that money was recorded, never the time it is sent. An estimated receipt date is never sent.
 * - Held, test and canary orders are never sent. No name, phone, address, order number or tracking number is sent.
 */
export const SEEDEXPRESS_DATASET = "29441865772131916";
const GRAPH = "https://graph.facebook.com/v27.0";
const DAY = 86400;
const MAX_TRIES = 12;
/** Meta rejects events older than seven days; one hour is kept in hand. */
const MAX_AGE = 7 * DAY - 3600;

export type MetaEnv = {
  DB: D1Database;
  /** The website's own database. Holds the meta_events queue. */
  WEB_DB?: D1Database;
  META_CAPI_ENABLED?: string;
  META_CAPI_TOKEN?: string;
  /** Google Analytics 4: without both, nothing is sent to Google. */
  GA_MEASUREMENT_ID?: string; GA_API_SECRET?: string;
  META_EVENT_SOURCE_URL?: string;
  /** Set only while verifying in Events Manager > Test events. */
  META_TEST_EVENT_CODE?: string;
};

type Row = {
  attempt_id: string; lead_event_id: string; purchase_event_id: string;
  ip: string | null; user_agent: string | null; fbp: string | null; fbc: string | null;
  lead_state: string; purchase_state: string; tries: number; checked_at: number; created_at: number;
  ga_cid?: string | null; ga_sid?: string | null;
  /** GFS-WEB-036: kept after the identifiers themselves are cleared. */
  had_fbp?: number | null; had_fbc?: number | null; had_ga?: number | null; ga_status?: string | null; ga_tries?: number | null; meta_status?: number | null;
};
/** How the Google Analytics copy of a Purchase ended. Never holds an identifier. */
type GaStatus = "SENT" | "RETRY" | "FAILED" | "NOT_CONFIGURED" | "NO_CLIENT";
const GA_TRIES = 3;
type Facts = {
  state: string; payment_status: string; test_order: number; cancelled_at: string | null; archived_at: string | null;
  total_payable: number; review_state: string; cod_total: number | null; test_hold: number | null;
  contact_number: string | null; full_name: string | null; classified_test: number;
  approved_at: string | null; approved_amount: number | null; rcv_gross: number | null; rcv_date: string | null;
};
type Event = {
  event_name: "Lead" | "Purchase"; event_time: number; event_id: string; action_source: "website"; event_source_url: string;
  user_data: Record<string, string>; custom_data: { currency: "PKR"; value: number };
};

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Verified money for Google Analytics, which the customer's own page may never see (COD settles weeks later). Sent once,
 * after Meta accepted the Purchase; Google counts a repeated transaction_id once. A failure never affects Meta delivery.
 */
async function sendAnalytics(env: MetaEnv, row: Row, value: number, advance: boolean, fetcher: typeof fetch): Promise<GaStatus> {
  const id = env.GA_MEASUREMENT_ID ?? "", secret = env.GA_API_SECRET ?? "";
  if (!/^G-[A-Z0-9]{6,12}$/.test(id) || secret.length < 10) return "NOT_CONFIGURED";
  if (!row.ga_cid) return "NO_CLIENT";
  const params = { transaction_id: row.purchase_event_id, value, currency: "PKR", engagement_time_msec: 1, ...(row.ga_sid ? { session_id: row.ga_sid } : {}) };
  try {
    const response = await fetcher(`https://www.google-analytics.com/mp/collect?measurement_id=${id}&api_secret=${encodeURIComponent(secret)}`, {
      method: "POST",
      body: JSON.stringify({ client_id: row.ga_cid, events: [{ name: "purchase", params }, ...(advance ? [{ name: "payment_approved", params }] : [])] }),
    });
    return response.status >= 200 && response.status < 300 ? "SENT" : "RETRY";
  } catch { return "RETRY"; /* Meta delivery and the order are unaffected. */ }
}

/** The same derivation the intake uses when it creates the order. */
export async function orderIdOfAttempt(attemptId: string): Promise<string> {
  const id = attemptId;
  const ref = `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
  return `web-${hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`web-request:seedexpress:${ref}`))).slice(0, 32)}`;
}

function event(name: Event["event_name"], id: string, time: number, value: number, url: string, row: Row): Event {
  return {
    event_name: name, event_time: time, event_id: id, action_source: "website", event_source_url: url,
    user_data: {
      ...(row.ip ? { client_ip_address: row.ip } : {}), ...(row.user_agent ? { client_user_agent: row.user_agent } : {}),
      ...(row.fbp ? { fbp: row.fbp } : {}), ...(row.fbc ? { fbc: row.fbc } : {}),
    },
    custom_data: { currency: "PKR", value },
  };
}

/** The HTTP status, or 202 when Meta answered 200 without confirming that it received every event. */
async function send(token: string, events: Event[], testCode: string | undefined, fetcher: typeof fetch): Promise<number> {
  try {
    const response = await fetcher(`${GRAPH}/${SEEDEXPRESS_DATASET}/events`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ data: events, ...(testCode ? { test_event_code: testCode } : {}) }),
    });
    if (!response.ok) return response.status;
    const answer = await response.json().catch(() => null) as { events_received?: unknown } | null;
    return answer?.events_received === events.length ? 200 : 202;
  } catch { return 0; }
}

/**
 * The verified money of an order and when it was recorded, or null while there is none that may be reported.
 * A workbook settlement counts only with an actual receipt date, sent as 12:00 Pakistan time on that day.
 */
function moneyOf(facts: Facts): { time: number; value: number } | null {
  if (facts.payment_status !== "PAID") return null;
  if (facts.rcv_gross !== null) {
    return facts.rcv_date ? { time: Date.parse(`${facts.rcv_date}T12:00:00+05:00`) / 1000, value: Number(facts.rcv_gross) } : null;
  }
  if (facts.review_state !== (facts.cod_total !== null ? "COD_PAID" : "APPROVED") || !facts.approved_at || facts.approved_amount === null) return null;
  const time = Math.floor(Date.parse(facts.approved_at) / 1000);
  return Number.isFinite(time) ? { time, value: Number(facts.approved_amount) } : null;
}

export async function processMetaEvents(env: MetaEnv, now = Math.floor(Date.now() / 1000), fetcher: typeof fetch = (input, init) => fetch(input, init)): Promise<{ sent: number; skipped: number; failed: number }> {
  const done = { sent: 0, skipped: 0, failed: 0 };
  const web = env.WEB_DB, token = env.META_CAPI_TOKEN ?? "", url = env.META_EVENT_SOURCE_URL ?? "";
  if (env.META_CAPI_ENABLED !== "true" || !web || token.length < 20 || !/^https:\/\/[^/]+\/$/.test(url)) return done;

  const code = env.META_TEST_EVENT_CODE;
  if (code && /^TEST[0-9A-Z]{1,20}$/.test(code)) {
    const first = await web.prepare("INSERT OR IGNORE INTO meta_test_sends(code,sent_at,status) VALUES(?,?,0)").bind(code, now).run();
    if (Number(first.meta?.changes ?? 0) === 1) {
      const synthetic = { ip: "203.0.113.10", user_agent: "SeedExpress-CAPI-verification/1.0", fbp: null, fbc: null } as Row;
      const status = await send(token, [event("Lead", `lead.verification.${code}`, now, 375, url, synthetic), event("Purchase", `purchase.verification.${code}`, now, 375, url, synthetic)], code, fetcher);
      await web.prepare("UPDATE meta_test_sends SET status=? WHERE code=?").bind(status, code).run();
    }
  }

  // The diagnostic columns arrive with the website's migration 0004; until it is applied the sender works as before.
  const diag = await web.prepare("SELECT ga_status FROM meta_events LIMIT 0").all().then(() => true, () => false);
  const due = await web.prepare(`SELECT * FROM meta_events WHERE (lead_state='PENDING' OR purchase_state='PENDING'${diag ? " OR ga_status='RETRY'" : ""}) AND checked_at<=? ORDER BY checked_at LIMIT 20`).bind(now - 300).all<Row>();
  for (const row of due.results ?? []) {
    // Claimed before anything is sent, so an overlapping run leaves this row alone.
    const claim = await web.prepare("UPDATE meta_events SET checked_at=? WHERE attempt_id=? AND checked_at=?").bind(now, row.attempt_id, row.checked_at).run();
    if (Number(claim.meta?.changes ?? 0) === 0) continue;
    let lead = row.lead_state, purchase = row.purchase_state, tries = Number(row.tries);
    let ga: string | null = row.ga_status ?? null, gaTries = Number(row.ga_tries ?? 0), metaStatus: number | null = row.meta_status ?? null, gaDue = ga === "RETRY", gaDone = false;
    const facts = await env.DB.prepare(`SELECT o.state,o.payment_status,o.test_order,o.cancelled_at,o.archived_at,o.total_payable,p.review_state,cod.quoted_total_pkr AS cod_total,cod.test_hold,c.contact_number,c.full_name,
        EXISTS(SELECT 1 FROM audit_log t WHERE t.entity_type='ORDER' AND t.entity_id=o.id AND t.action IN ('ORDER_CLASSIFIED_TEST','WEB_SEEDEXPRESS_TEST_ORDER')) AS classified_test,
        p.approved_at,p.approved_amount,h.gross_pkr AS rcv_gross,COALESCE(rd.receipt_date,CASE WHEN h.payment_date_basis='ACTUAL' THEN h.payment_date END) AS rcv_date
      FROM orders o JOIN payments p ON p.order_id=o.id JOIN customers c ON c.id=o.customer_id LEFT JOIN cod_order_details cod ON cod.order_id=o.id
        LEFT JOIN historical_rcv_settlements h ON h.order_id=o.id LEFT JOIN historical_rcv_receipt_dates rd ON rd.order_id=o.id
      WHERE o.id=? AND EXISTS(SELECT 1 FROM audit_log w WHERE w.id='web-order:'||o.id)`).bind(await orderIdOfAttempt(row.attempt_id)).first<Facts>();
    const skip = () => { if (lead === "PENDING") { lead = "SKIPPED"; done.skipped += 1; } if (purchase === "PENDING") { purchase = "SKIPPED"; done.skipped += 1; } };
    if (!facts) { if (now - row.created_at > DAY) skip(); }
    else if (Number(facts.test_order) === 1 || Number(facts.test_hold ?? 0) === 1 || Number(facts.classified_test) === 1 || facts.contact_number === "03000000000" || /\bcanary\b/i.test(facts.full_name ?? "")) skip();
    else {
      const value = Number(facts.cod_total ?? facts.total_payable);
      const events: Event[] = [];
      if (lead === "PENDING") {
        if (now - row.created_at > 6 * DAY) { lead = "SKIPPED"; done.skipped += 1; }
        else events.push(event("Lead", row.lead_event_id, row.created_at, value, url, row));
      }
      if (purchase === "PENDING") {
        const money = moneyOf(facts);
        if (money && now - money.time > MAX_AGE) { purchase = "SKIPPED"; done.skipped += 1; }
        else if (money && money.time <= now) events.push(event("Purchase", row.purchase_event_id, money.time, money.value, url, row));
        else if (facts.cancelled_at || facts.archived_at || facts.state === "CANCELLED" || facts.state === "EXPIRED" || now - row.created_at > 120 * DAY) { purchase = "SKIPPED"; done.skipped += 1; }
      }
      // One request each, so a refused event never holds back the other.
      let refused = false;
      for (const item of events) {
        const answer = await send(token, [item], undefined, fetcher);
        const ok = answer === 200;
        if (item.event_name === "Purchase") metaStatus = answer;
        if (!ok) refused = true;
        else done.sent += 1;
        if (ok && item.event_name === "Purchase") gaDue = true;
        const state = ok ? "SENT" : tries + 1 >= MAX_TRIES ? "FAILED" : "PENDING";
        if (state === "FAILED") done.failed += 1;
        if (item.event_name === "Lead") lead = state; else purchase = state;
      }
      if (refused) tries += 1;
      // Google Analytics hears of the money only after Meta has it; a failed copy is tried again a few times.
      const money = moneyOf(facts);
      if (gaDue && purchase === "SENT" && money) {
        const result = await sendAnalytics(env, row, money.value, facts.cod_total === null, fetcher);
        gaDone = true;
        if (result === "RETRY") { gaTries += 1; ga = gaTries >= GA_TRIES ? "FAILED" : "RETRY"; } else ga = result;
      }
    }
    // A copy that could not even be attempted this time still counts, so a row never waits forever.
    if (gaDue && !gaDone && ga === "RETRY") { gaTries += 1; if (gaTries >= GA_TRIES) ga = "FAILED"; }
    const finished = lead !== "PENDING" && purchase !== "PENDING" && ga !== "RETRY";
    await web.prepare(`UPDATE meta_events SET lead_state=?,purchase_state=?,tries=?,checked_at=?${diag ? ",ga_status=?,ga_tries=?,meta_status=?" : ""}${finished ? ",ip=NULL,user_agent=NULL,fbp=NULL,fbc=NULL,ga_cid=NULL,ga_sid=NULL" : ""} WHERE attempt_id=?`)
      .bind(lead, purchase, tries, now, ...(diag ? [ga, gaTries, metaStatus] : []), row.attempt_id).run();
  }
  return done;
}
