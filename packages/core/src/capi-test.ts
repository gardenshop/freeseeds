// AUTH-029: one controlled conversion test. Disabled unless a key, a tester number and a short expiry are all set.
// It sends one lead for one order the tester placed after their own ad click. It never reads a queue or another number.
// Meta counts test events for measurement and targeting, so exactly one is ever sent per authorization id.
import { buildCapiPayload, CAPI_APPROVED_DATASET_ID, CAPI_GRAPH_VERSION, type CapiDb } from "./capi-bm";

const MAX_WINDOW_MS = 30 * 60 * 1000;
const MAX_REFERRAL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const CAPI_TEST_ENTITY = "CAPI_CONTROLLED_TEST";
/** One authorization, one event: a new key or expiry does not allow another. A new test needs a new id here. */
export const CAPI_TEST_AUTHORIZATION_ID = "AUTH-029";

export type CapiTestSettings = {
  key?: string;
  testerWaId?: string;
  expiresAt?: string;
  globalEnabled: boolean;
  datasetId?: string;
  wabaId?: string;
  token?: string;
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

  // The qualifying action is the same one production calls a lead: an order placed after the click and not abandoned.
  const orders = await db.prepare(`SELECT o.order_number,o.state,o.payment_status,o.created_at FROM orders o JOIN customers c ON c.id=o.customer_id
    LEFT JOIN audit_log i ON i.id='order-identity:'||o.id AND i.action='ORDER_AD_IDENTITY'
    WHERE ((i.id IS NULL AND c.wa_id=?) OR (json_extract(i.metadata_json,'$.waId')=? AND (c.wa_id IS NULL OR ltrim(c.wa_id,'+')=?)))
      AND o.test_order=0 AND o.financial_fulfillment_hold=0 AND o.created_at>=? ORDER BY o.created_at DESC LIMIT 5`).bind(testerWaId, testerWaId, testerWaId, touch.received_at)
    .all<{ order_number: string; state: string; payment_status: string; created_at: string }>();
  const lead = (orders.results ?? []).find((order) => !/CANCEL|EXPIRE|REJECT/.test(`${order.state} ${order.payment_status}`));
  if (!lead) return { status: 422, outcome: "NO_QUALIFYING_LEAD" };

  // Decided by the primary key so parallel calls cannot both send.
  const claimId = `capi-test:${CAPI_TEST_AUTHORIZATION_ID}`;
  // The production event id, so Meta can deduplicate if this order is ever reported again.
  const eventId = `bm_leadsubmitted_${lead.order_number}`;
  const stamp = now.toISOString();
  const claim = await db.prepare(`INSERT OR IGNORE INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
    VALUES(?,'CAPI_TEST_CLAIMED','SYSTEM',?,?,?,'{}',?)`).bind(claimId, CAPI_TEST_ENTITY, datasetId, eventId, stamp).run();
  if (!claim.meta?.changes) return { status: 409, outcome: "ALREADY_USED", eventId };

  const finish = async (result: CapiTestResult) => {
    await db.prepare("UPDATE audit_log SET action='CAPI_TEST_RESULT',metadata_json=? WHERE id=?")
      .bind(JSON.stringify({ outcome: result.outcome, httpStatus: result.httpStatus, eventsReceived: result.eventsReceived, errorCode: result.errorCode, traceId: result.traceId }), claimId).run();
    return result;
  };
  const payload = await buildCapiPayload({ eventId, stage: "LeadSubmitted", occurredAt: lead.created_at, orderId: "", customerId: "", ctwaClid: touch.ctwa_clid }, wabaId);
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
