// AUTH-029: one controlled conversion test. Disabled unless a key, a tester number and a short expiry are all set.
// It sends one event of one authorized type for an order the tester placed after their own ad click. It never reads a
// queue or another number. Meta counts test events for measurement and targeting and does not deduplicate business
// messaging events, so each event type is sent at most once, ever, and is recorded where live sending will see it.
import { buildCapiPayload, CAPI_APPROVED_DATASET_ID, CAPI_GRAPH_VERSION, planCapiEvents, type CapiDb, type CapiOrderRow, type CapiStage } from "./capi-bm";

const MAX_WINDOW_MS = 30 * 60 * 1000;
const MAX_REFERRAL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const CAPI_TEST_ENTITY = "CAPI_CONTROLLED_TEST";
/** One authorization, one event: a new key or expiry does not allow another. A new test needs a new id here. */
export const CAPI_TEST_AUTHORIZATION_ID = "AUTH-029";
const STAGES: CapiStage[] = ["LeadSubmitted", "QualifiedLead", "Purchase"];
// The lead keeps the original id; every other type needs its own authorization and an accepted lead first.
const claimIdFor = (stage: CapiStage) => `capi-test:${CAPI_TEST_AUTHORIZATION_ID}${stage === "LeadSubmitted" ? "" : `:${stage}`}`;

export type CapiTestSettings = {
  key?: string;
  testerWaId?: string;
  expiresAt?: string;
  globalEnabled: boolean;
  datasetId?: string;
  wabaId?: string;
  token?: string;
  /** The single event type this window authorizes. */
  event?: string;
};
export type CapiTestRequest = { authorization?: string; testEventCode?: unknown };
export type CapiTestResult = {
  status: number;
  outcome: string;
  httpStatus?: number;
  eventsReceived?: number;
  errorCode?: number;
  traceId?: string;
  eventId?: string;
};

async function sameSecret(a: string, b: string): Promise<boolean> {
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const [left, right] = await Promise.all([digest(a), digest(b)]);
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]!), 0) === 0;
}

export async function runCapiControlledTest(db: CapiDb, settings: CapiTestSettings, request: CapiTestRequest, now = new Date(), transport: typeof fetch = fetch): Promise<CapiTestResult> {
  const { key, testerWaId, expiresAt, datasetId, wabaId, token } = settings;
  // Unconfigured, expired and unauthorized all look like a route that does not exist.
  const hidden = { status: 404, outcome: "NOT_FOUND" };
  if (!key || key.length < 32 || !testerWaId || !expiresAt) return hidden;
  const remaining = Date.parse(expiresAt) - now.getTime();
  if (!(remaining > 0 && remaining <= MAX_WINDOW_MS)) return hidden;
  if (!(await sameSecret(request.authorization ?? "", `Bearer ${key}`))) return hidden;
  if (settings.globalEnabled) return { status: 409, outcome: "GLOBAL_SENDING_IS_ON" };
  if (datasetId !== CAPI_APPROVED_DATASET_ID) return { status: 409, outcome: "DATASET_NOT_APPROVED" };
  if (!wabaId || !token) return { status: 409, outcome: "NOT_CONFIGURED" };
  const code = request.testEventCode;
  if (typeof code !== "string" || !/^TEST[0-9A-Z]{1,20}$/.test(code)) return { status: 400, outcome: "TEST_EVENT_CODE_REQUIRED" };

  const touch = await db.prepare(`SELECT ctwa_clid,received_at FROM ctwa_attribution_touches
    WHERE wa_id=? AND ctwa_clid IS NOT NULL AND source_type='ad' ORDER BY received_at DESC LIMIT 1`)
    .bind(testerWaId).first<{ ctwa_clid: string; received_at: string }>();
  const age = touch ? now.getTime() - Date.parse(touch.received_at) : Number.NaN;
  if (!touch || !(age >= 0 && age <= MAX_REFERRAL_AGE_MS)) return { status: 422, outcome: "NO_ELIGIBLE_AD_REFERRAL" };

  const optedOut = async () => Boolean(await db.prepare(`SELECT 1 AS found WHERE
      EXISTS(SELECT 1 FROM audit_log WHERE entity_type='AD_MEASUREMENT_OPT_OUT' AND entity_id=?)
      OR EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs WHERE wa_id=?)`).bind(testerWaId, testerWaId).first());
  if (await optedOut()) return { status: 409, outcome: "TESTER_OPTED_OUT" };

  const stage = STAGES.find((value) => value === (settings.event ?? "LeadSubmitted"));
  if (!stage) return { status: 409, outcome: "EVENT_NOT_SUPPORTED" };
  if (stage !== "LeadSubmitted" && !(await db.prepare("SELECT 1 AS found FROM audit_log WHERE id=? AND json_extract(metadata_json,'$.outcome')='ACCEPTED_BY_API'")
    .bind(claimIdFor("LeadSubmitted")).first())) return { status: 409, outcome: "FIRST_EVENT_NOT_ACCEPTED" };

  // The qualifying action is decided by the same rules as live sending, on an order placed after the click.
  const orders = await db.prepare(`SELECT o.id AS order_id,o.order_number,o.customer_id,o.state,o.payment_status,o.duplicate_review_required,o.created_at,
      c.normalized_phone,c.city,p.review_state,p.approved_amount,p.approved_at,h.received_amount_pkr AS historical_amount,h.received_at AS historical_received_at
    FROM orders o JOIN customers c ON c.id=o.customer_id
    LEFT JOIN audit_log i ON i.id='order-identity:'||o.id AND i.action='ORDER_AD_IDENTITY'
    LEFT JOIN payments p ON p.order_id=o.id LEFT JOIN cod_historical_mo_receipts h ON h.order_id=o.id
    WHERE ((i.id IS NULL AND c.wa_id=?) OR (json_extract(i.metadata_json,'$.waId')=? AND (c.wa_id IS NULL OR ltrim(c.wa_id,'+')=?)))
      AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND o.created_at>=? ORDER BY o.created_at DESC LIMIT 5`).bind(testerWaId, testerWaId, testerWaId, touch.received_at)
    .all<CapiOrderRow>();
  const found = (orders.results ?? []).flatMap((row) => planCapiEvents({ ...row, ctwa_clid: touch.ctwa_clid }).filter((event) => event.stage === stage))
    .find((event) => now.getTime() - Date.parse(event.occurredAt) <= MAX_REFERRAL_AGE_MS);
  if (!found) return { status: 422, outcome: stage === "LeadSubmitted" ? "NO_QUALIFYING_LEAD" : "NO_QUALIFYING_ACTION" };

  // The production event id, so live sending treats this event as already reported.
  const eventId = found.eventId;
  const recorded = await db.prepare("SELECT 1 AS found FROM capi_events WHERE event_id IN (?,?)")
    .bind(eventId, stage === "Purchase" ? eventId.replace("bm_purchase_", "purchase_") : eventId).first();
  // Decided by the primary key so parallel calls cannot both send.
  const claimId = claimIdFor(stage);
  const stamp = now.toISOString();
  if (await db.prepare("SELECT 1 AS found FROM audit_log WHERE id=?").bind(claimId).first()) return { status: 409, outcome: "ALREADY_USED", eventId };
  if (recorded) return { status: 409, outcome: "EVENT_ALREADY_RECORDED", eventId };
  const claim = await db.prepare(`INSERT OR IGNORE INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
    VALUES(?,'CAPI_TEST_CLAIMED','SYSTEM',?,?,?,'{}',?)`).bind(claimId, CAPI_TEST_ENTITY, datasetId, eventId, stamp).run();
  if (!claim.meta?.changes) return { status: 409, outcome: "ALREADY_USED", eventId };
  const ledger = await db.prepare(`INSERT OR IGNORE INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,attempt_count,created_at,updated_at)
    VALUES (?,?,?,?,?,'SENDING',1,?,?)`).bind(crypto.randomUUID(), eventId, stage, found.orderId, found.customerId, stamp, stamp).run();
  if (!ledger.meta?.changes) return { status: 409, outcome: "EVENT_ALREADY_RECORDED", eventId };

  const finish = async (result: CapiTestResult) => {
    const ledgerStatus = result.outcome === "ACCEPTED_BY_API" ? "SENT" : result.outcome === "UNKNOWN_ACCEPTANCE" ? "UNKNOWN_ACCEPTANCE" : "FAILED";
    await db.prepare("UPDATE capi_events SET send_status=?,provider_response_id=?,sent_at=?,updated_at=? WHERE event_id=?")
      .bind(ledgerStatus, result.traceId ?? null, ledgerStatus === "SENT" ? stamp : null, stamp, eventId).run();
    await db.prepare("UPDATE audit_log SET action='CAPI_TEST_RESULT',metadata_json=? WHERE id=?")
      .bind(JSON.stringify({ outcome: result.outcome, httpStatus: result.httpStatus, eventsReceived: result.eventsReceived, errorCode: result.errorCode, traceId: result.traceId }), claimId).run();
    return result;
  };
  // No phone hash in a test: the click id is enough.
  const { phone: _phone, ...planned } = found;
  const payload = await buildCapiPayload(planned, wabaId);
  // Checked again immediately before the send.
  if (await optedOut()) return finish({ status: 409, outcome: "TESTER_OPTED_OUT", eventId });
  try {
    const response = await transport(`https://graph.facebook.com/${CAPI_GRAPH_VERSION}/${CAPI_APPROVED_DATASET_ID}/events`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ data: [payload], test_event_code: code })
    });
    const body = await response.json().catch(() => ({})) as { events_received?: number; fbtrace_id?: string; error?: { code?: number; fbtrace_id?: string } };
    const accepted = response.ok && body.events_received === 1;
    return finish({
      status: 200,
      outcome: accepted ? "ACCEPTED_BY_API" : response.status < 500 ? "REJECTED" : "UNKNOWN_ACCEPTANCE",
      httpStatus: response.status,
      eventsReceived: body.events_received,
      errorCode: body.error?.code,
      traceId: body.fbtrace_id ?? body.error?.fbtrace_id,
      eventId
    });
  } catch {
    return finish({ status: 200, outcome: "UNKNOWN_ACCEPTANCE", eventId });
  }
}
