// GFS-LEAD-FUNNEL-001. Records what can be observed about a WhatsApp Flow session and summarises it for Admin.
// Observable: the invitation and its delivery receipts, every request the form makes to our endpoint (opening it and
// each submitted screen), refusals, and the order. Not observable: a tap that sends nothing, typing, or closing the form.
// A missing read receipt is not evidence that a message was unread. Recording never changes or delays a reply.

type Payload = Record<string, unknown>;
export type FlowEvent = { event: "OPENED" | "SHOWN" | "ERROR" | "ORDERED"; screen: string };

const code = (value: unknown) => String(value ?? "").toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 40);

/** The events of one endpoint exchange. Only screen names and error codes leave this function. */
export function flowEvents(request: Payload, response: Payload, orderCreated = false): FlowEvent[] {
  if (String(request.action ?? "").toLowerCase() === "ping") return [];
  const input = (request.data && typeof request.data === "object" ? request.data : {}) as Payload;
  if (input.error !== undefined) return [{ event: "ERROR", screen: `${code(request.screen) || "FORM"}:DEVICE_${code(input.error)}` }];
  const events: FlowEvent[] = [];
  if (String(request.action ?? "").toUpperCase() === "INIT") events.push({ event: "OPENED", screen: "" });
  const data = (response.data && typeof response.data === "object" ? response.data : {}) as Payload;
  const screen = code(response.screen);
  if (screen) events.push({ event: "SHOWN", screen });
  if (screen && data.error_message) events.push({ event: "ERROR", screen: `${screen}:REFUSED` });
  if (data.error) events.push({ event: "ERROR", screen: `FORM:${code(data.error)}` });
  if (orderCreated) events.push({ event: "ORDERED", screen: "" });
  return events;
}

const UPSERT = `INSERT INTO whatsapp_flow_events(token_hash,event,screen,first_at,last_at,source,ad_id,test,outbound_key,inbound_event_hash) VALUES(?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(token_hash,event,screen) DO UPDATE SET hits=hits+1,last_at=excluded.last_at`;

/** A failure here (the table missing, a busy database) is logged and dropped: analytics never breaks a checkout. */
export async function recordFlowEvents(db: D1Database, tokenHash: string, events: FlowEvent[], now = new Date()): Promise<void> {
  if (!tokenHash || !events.length) return;
  const at = now.toISOString();
  try {
    await db.batch(events.map((item) => db.prepare(UPSERT).bind(tokenHash, item.event, item.screen, at, at, null, null, 0, null, null)));
  } catch {
    // eslint-disable-next-line no-console -- must be visible; no customer data
    console.error("FLOW_EVENT_WRITE_FAILED");
  }
}

export type FlowInvitation = { tokenHash: string; source: "AD" | "DIRECT" | "REMINDER"; waId: string; test: boolean; outboundKey: string; inboundEventHash?: string };

export async function recordFlowInvitation(db: D1Database, invitation: FlowInvitation, now = new Date()): Promise<void> {
  const at = now.toISOString();
  try {
    // The ad is named only for a customer who came from one.
    const ad = invitation.source === "DIRECT" ? null : (await db.prepare("SELECT source_id FROM ctwa_attribution_touches WHERE wa_id=? AND touch_kind='LAST'")
      .bind(invitation.waId.replace(/\D/g, "")).first<{ source_id: string | null }>().catch(() => null))?.source_id ?? null;
    await db.prepare(UPSERT).bind(invitation.tokenHash, "INVITED", "", at, at, invitation.source, ad, invitation.test ? 1 : 0, invitation.outboundKey, invitation.inboundEventHash ?? null).run();
  } catch {
    // eslint-disable-next-line no-console -- must be visible; no customer data
    console.error("FLOW_EVENT_WRITE_FAILED");
  }
}

/** Furthest step reached; a later screen implies the earlier ones. */
export const FUNNEL = [
  "Invited", "Opened the form", "Chose a language", "Chose an offer", "Answered fertilizer", "Chose a province",
  "Entered the address", "Chose how to pay", "Saw the summary", "Confirmed the order"
] as const;
export const ABANDONED_AT = ["Did not open", "Language screen", "Offer screen", "Fertilizer screen", "Province screen", "Address screen", "Payment choice screen", "Payment method screen", "Summary screen"] as const;
const SCREEN_STAGE: Record<string, number> = { LANGUAGE: 1, OFFER: 2, FERTILIZER: 3, PROVINCE: 4, DETAILS: 5, PAYMENT: 6, METHOD: 7, SUMMARY: 8, RESULT: 9 };
const ORDERED_STAGE = 9;

export type LeadSession = {
  lead: string; session: string; source: string; adId: string | null; invitedAt: string; lastActivityAt: string;
  delivery: "READ" | "DELIVERED" | "SENT" | "FAILED" | "UNKNOWN"; latencySeconds: number | null; stage: number;
  payment: "ADVANCE" | "COD" | null; orderState: string | null; paid: boolean; errors: string[];
};
export type LeadAnalytics = {
  since: string; recordingSince: string | null; truncated: boolean;
  leads: number; sessions: number; adLeads: number;
  delivered: number; readReceipts: number; failed: number; opened: number; completed: number; paid: number; cod: number; advance: number;
  latency: { count: number; median: number | null; p95: number | null; max: number | null };
  funnel: Array<{ step: string; leads: number }>;
  abandonment: Array<{ screen: string; leads: number }>;
  errors: Array<{ code: string; count: number }>;
  adOrders: number; costPerAdOrderPkr: number | null;
  reminders: Array<{ group: string; customers: number; sent: number; ordersAfter: number; optOuts: number }>;
  recent: LeadSession[];
};

const chunks = <T>(items: T[], size = 40) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
const marks = (items: unknown[]) => items.map(() => "?").join(",");
const short = async (value: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].slice(0, 3).map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
const SESSION_LIMIT = 500;

async function rows<T>(db: D1Database, ids: string[], sql: (list: string) => string): Promise<T[]> {
  const found: T[] = [];
  for (const part of chunks(ids)) found.push(...((await db.prepare(sql(marks(part))).bind(...part).all<T>()).results ?? []));
  return found;
}

type Invite = { token_hash: string; source: string; ad_id: string | null; first_at: string; outbound_key: string | null; inbound_event_hash: string | null; wa_id: string; order_id: string | null; payment: string | null };
type Event = { token_hash: string; event: string; screen: string; hits: number; last_at: string };

export async function readLeadAnalytics(db: D1Database, input: { days: number; spendPkr?: number; now?: Date }): Promise<LeadAnalytics> {
  const now = input.now ?? new Date();
  const since = new Date(now.getTime() - input.days * 86_400_000).toISOString();
  const found = (await db.prepare(`SELECT e.token_hash,e.source,e.ad_id,e.first_at,e.outbound_key,e.inbound_event_hash,d.wa_id,d.order_id,
      CASE WHEN json_valid(d.state) THEN json_extract(d.state,'$.payment') END AS payment
    FROM whatsapp_flow_events e JOIN whatsapp_flow_drafts d ON d.token_hash=e.token_hash
    WHERE e.event='INVITED' AND e.first_at>=? AND e.test=0 ORDER BY e.first_at DESC LIMIT ${SESSION_LIMIT + 1}`).bind(since).all<Invite>()).results ?? [];
  const truncated = found.length > SESSION_LIMIT;
  const invites = found.slice(0, SESSION_LIMIT);
  const recordingSince = (await db.prepare("SELECT first_at FROM whatsapp_flow_events WHERE event='INVITED' ORDER BY first_at LIMIT 1").first<{ first_at: string }>())?.first_at ?? null;

  const tokens = invites.map((item) => item.token_hash);
  const events = await rows<Event>(db, tokens, (list) => `SELECT token_hash,event,screen,hits,last_at FROM whatsapp_flow_events WHERE token_hash IN (${list}) AND event<>'INVITED'`);
  const orders = new Map((await rows<{ id: string; state: string; payment_status: string; test_order: number }>(db, invites.flatMap((item) => item.order_id ? [item.order_id] : []),
    (list) => `SELECT id,state,payment_status,test_order FROM orders WHERE id IN (${list})`)).map((item) => [item.id, item]));
  const delivery = new Map((await rows<{ idempotency_key: string; status: string }>(db, invites.flatMap((item) => item.outbound_key ? [item.outbound_key] : []),
    (list) => `SELECT idempotency_key,status FROM outbound_messages WHERE idempotency_key IN (${list})`)).map((item) => [item.idempotency_key, item.status]));
  const timing = new Map((await rows<{ inbound_event_hash: string; received_at: string; response_accepted_at: string | null }>(db, invites.flatMap((item) => item.inbound_event_hash ? [item.inbound_event_hash] : []),
    (list) => `SELECT inbound_event_hash,received_at,response_accepted_at FROM whatsapp_lead_accounting WHERE inbound_event_hash IN (${list})`)).map((item) => [item.inbound_event_hash, item]));

  const byToken = new Map<string, Event[]>();
  for (const event of events) byToken.set(event.token_hash, [...(byToken.get(event.token_hash) ?? []), event]);

  const sessions: Array<LeadSession & { waId: string }> = [];
  const errors = new Map<string, number>();
  for (const invite of invites) {
    const order = invite.order_id ? orders.get(invite.order_id) : undefined;
    // A proven test order takes its whole session out of the business figures.
    if (order && Number(order.test_order)) continue;
    const mine = byToken.get(invite.token_hash) ?? [];
    let stage = 0;
    for (const event of mine) {
      if (event.event === "OPENED") stage = Math.max(stage, 1);
      if (event.event === "SHOWN") stage = Math.max(stage, SCREEN_STAGE[event.screen] ?? 1);
      if (event.event === "ERROR") errors.set(event.screen, (errors.get(event.screen) ?? 0) + Number(event.hits));
    }
    if (order) stage = ORDERED_STAGE;
    // The result screen is shown only for a stored order, so it never counts on its own.
    else stage = Math.min(stage, ORDERED_STAGE - 1);
    const status = invite.outbound_key ? delivery.get(invite.outbound_key) : undefined;
    const time = invite.inbound_event_hash ? timing.get(invite.inbound_event_hash) : undefined;
    const latency = time?.response_accepted_at ? (Date.parse(time.response_accepted_at) - Date.parse(time.received_at)) / 1000 : null;
    sessions.push({
      waId: invite.wa_id, lead: await short(invite.wa_id), session: invite.token_hash.slice(0, 6).toUpperCase(), source: invite.source, adId: invite.ad_id, invitedAt: invite.first_at,
      lastActivityAt: mine.reduce((latest, event) => event.last_at > latest ? event.last_at : latest, invite.first_at),
      // An opened form proves delivery even when no receipt arrived.
      delivery: status === "READ" ? "READ" : status === "DELIVERED" || stage > 0 ? "DELIVERED" : status === "SENT" ? "SENT" : status && /FAIL/.test(status) ? "FAILED" : "UNKNOWN",
      latencySeconds: latency !== null && latency >= 0 ? latency : null, stage,
      payment: order && (invite.payment === "COD" || invite.payment === "ADVANCE") ? invite.payment : invite.payment === "COD" || invite.payment === "ADVANCE" ? invite.payment : null,
      orderState: order?.state ?? null, paid: Boolean(order && (order.payment_status === "PAID" || order.payment_status === "COD_PAID")),
      errors: mine.filter((event) => event.event === "ERROR").map((event) => event.screen)
    });
  }

  // One row per customer: the session that went furthest.
  const best = new Map<string, LeadSession>();
  const reached = (test: (session: LeadSession) => boolean) => new Set(sessions.filter(test).map((session) => session.waId)).size;
  for (const session of sessions) if (!best.has(session.waId) || session.stage > best.get(session.waId)!.stage) best.set(session.waId, session);
  const leads = [...best.values()];
  const latencies = sessions.flatMap((session) => session.latencySeconds === null ? [] : [session.latencySeconds]).sort((a, b) => a - b);
  const percentile = (share: number) => latencies.length ? latencies[Math.max(0, Math.ceil(share * latencies.length) - 1)]! : null;
  const adOrders = reached((session) => session.source !== "DIRECT" && session.stage === ORDERED_STAGE);

  return {
    since, recordingSince, truncated,
    leads: leads.length, sessions: sessions.length, adLeads: reached((session) => session.source === "AD"),
    delivered: reached((session) => session.delivery === "READ" || session.delivery === "DELIVERED"),
    readReceipts: reached((session) => session.delivery === "READ"), failed: reached((session) => session.delivery === "FAILED"),
    opened: leads.filter((lead) => lead.stage >= 1).length,
    completed: leads.filter((lead) => lead.stage === ORDERED_STAGE).length,
    paid: reached((session) => session.paid),
    cod: leads.filter((lead) => lead.stage === ORDERED_STAGE && lead.payment === "COD").length,
    advance: leads.filter((lead) => lead.stage === ORDERED_STAGE && lead.payment === "ADVANCE").length,
    latency: { count: latencies.length, median: percentile(0.5), p95: percentile(0.95), max: latencies.at(-1) ?? null },
    funnel: FUNNEL.map((step, index) => ({ step, leads: leads.filter((lead) => lead.stage >= index).length })),
    abandonment: ABANDONED_AT.map((screen, index) => ({ screen, leads: leads.filter((lead) => lead.stage === index).length })),
    errors: [...errors].map(([name, count]) => ({ code: name, count })).sort((a, b) => b.count - a.count),
    adOrders, costPerAdOrderPkr: input.spendPkr && input.spendPkr > 0 && adOrders ? Math.round(input.spendPkr / adOrders) : null,
    reminders: await reminderGroups(db, since),
    recent: sessions.slice(0, 50).map((session) => ({ ...session, waId: undefined }))
  };
}

/** Both groups of the reminder experiment, counted the same way. Tester rows are left out. */
async function reminderGroups(db: D1Database, since: string): Promise<LeadAnalytics["reminders"]> {
  const table = await db.prepare("SELECT 1 AS yes FROM sqlite_master WHERE type='table' AND name='smart_reminders'").first();
  if (!table) return [];
  const claimed = (await db.prepare("SELECT wa_id,arm,status,created_at FROM smart_reminders WHERE arm<>'TESTER' AND created_at>=? ORDER BY created_at DESC LIMIT 1000")
    .bind(since).all<{ wa_id: string; arm: string; status: string; created_at: string }>()).results ?? [];
  const people = [...new Set(claimed.map((row) => row.wa_id))];
  const orders = await rows<{ wa_id: string; created_at: string }>(db, people,
    (list) => `SELECT d.wa_id,o.created_at FROM whatsapp_flow_drafts d JOIN orders o ON o.id=d.order_id WHERE d.wa_id IN (${list}) AND o.test_order=0`);
  const stopped = new Set((await rows<{ entity_id: string }>(db, people,
    (list) => `SELECT entity_id FROM audit_log WHERE entity_type='AD_MEASUREMENT_OPT_OUT' AND entity_id IN (${list})`)).map((row) => row.entity_id));
  return [["REMIND", "One reminder"], ["HOLDOUT", "No reminder"]].map(([arm, group]) => {
    const mine = claimed.filter((row) => row.arm === arm);
    return {
      group: group!, customers: mine.length, sent: mine.filter((row) => row.status === "SENT").length,
      ordersAfter: mine.filter((row) => orders.some((order) => order.wa_id === row.wa_id && order.created_at > row.created_at)).length,
      optOuts: mine.filter((row) => stopped.has(row.wa_id)).length
    };
  });
}
