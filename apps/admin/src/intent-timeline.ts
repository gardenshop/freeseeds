// GFS-INTENT-TIMELINE-001: the current 30-minute order lifecycle for the Admin reminders page.
// Read-only. Every value comes from D1 rows (intents, stages, outbound messages, audit, tracking); nothing is inferred
// and no message body is shown. The legacy +15/+210 recovery history stays a separate section.

export type IntentStageView = { stage: 10 | 20 | 25 | 30; dueAt: string | null; status: string; reason: string | null; message: { status: string; at: string } | null };
export type IntentTimelineRow = {
  intentId: string; orderId: string; labelGenerated: boolean; orderNumber: string; testOrder: boolean; orderState: string; paymentStatus: string; intentState: string;
  t0: string | null; deadlineAt: string | null; createdAt: string; advanceTotalPkr: number | null; codTotalPkr: number | null;
  optionsMessage: { status: string; at: string } | null; stages: IntentStageView[];
  advanceAuthorized: boolean; codConverted: boolean; codConfirmed: boolean; reviewReason: string | null;
  // Task152: the open review's recorded detail, so "FALLBACK_NOT_DELIVERABLE" with NO_CONSENT is not read as "reminders not delivered".
  reviewDetail: string | null; remindersDelivered: number | null; reviewOpenedAt: string | null; reviewLabel: string | null; consentAt: string | null;
  trackingReference: string | null; officialArticle: boolean; label: { status: string; at: string } | null;
};

type Row = Record<string, unknown>;
const text = (v: unknown) => (v == null ? null : String(v));
const KIND_STAGE: Record<string, 10 | 20 | 25 | 30> = { ORDER_INTENT_T10: 10, ORDER_INTENT_T20: 20, ORDER_INTENT_T25: 25, ORDER_INTENT_T30: 30 };

/** Task152: plain operator wording for an open 30-minute review, from the stored reason and its recorded detail only. */
export function intentReviewLabel(reason: string | null, detail: string | null, remindersDelivered: number | null): string | null {
  if (!reason) return null;
  const sent = remindersDelivered == null ? "" : ` (reminders sent ${remindersDelivered}/3)`;
  if (reason === "FALLBACK_NOT_DELIVERABLE" && detail === "NO_CONSENT") return `No Advance or COD choice and no COD consent at T+30${sent}`;
  if (reason === "FALLBACK_NOT_DELIVERABLE" && detail === "FALLBACK_DISABLED") return `COD consent recorded, but automatic COD is switched off${sent}`;
  if (reason === "FALLBACK_NOT_DELIVERABLE") return `COD consent recorded, but no reminder reached the customer${sent}`;
  if (reason === "NO_REMINDER_DELIVERED") return `No reminder reached the customer and no COD consent${sent}`;
  if (reason === "FALLBACK_POLICY_CHANGED") return `COD policy changed after the customer's consent${sent}`;
  if (reason === "FALLBACK_CONVERSION_FAILED") return `Automatic COD conversion could not be applied${sent}`;
  if (reason === "LATE_PAYMENT_EVIDENCE") return `Payment evidence arrived at the deadline${sent}`;
  return reason;
}

/** Newest intents, or (Task152) only the intents of the given orders (at most 50 order numbers). */
export async function readIntentTimeline(db: D1Database, limit = 60, orderNumbers?: string[]): Promise<IntentTimelineRow[]> {
  if (orderNumbers && !orderNumbers.length) return [];
  const scoped = orderNumbers ? orderNumbers.slice(0, 50) : null;
  const intents = (await db.prepare(`SELECT i.intent_id,o.id AS order_id,o.order_number,o.test_order,o.state AS order_state,o.payment_status,i.state AS intent_state,
      i.presented_at,i.deadline_at,i.created_at,i.advance_total_pkr,i.cod_total_pkr,
      EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='COD_FALLBACK_AUTHORIZED' AND json_extract(a.metadata_json,'$.intentId')=i.intent_id) AS authorized,
      EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='COD_FALLBACK_CONVERTED' AND json_extract(a.metadata_json,'$.intentId')=i.intent_id) AS converted,
      EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=o.id) AS cod_confirmed,
      (SELECT a.authorized_at FROM order_intent_cod_fallback_authorizations a WHERE a.intent_id=i.intent_id) AS consent_at,
      (SELECT r.reason FROM order_intent_reviews r WHERE r.intent_id=i.intent_id AND r.resolved_at IS NULL LIMIT 1) AS review_reason,
      (SELECT json_extract(r.details_json,'$.reason') FROM order_intent_reviews r WHERE r.intent_id=i.intent_id AND r.resolved_at IS NULL LIMIT 1) AS review_detail,
      (SELECT json_extract(r.details_json,'$.remindersDelivered') FROM order_intent_reviews r WHERE r.intent_id=i.intent_id AND r.resolved_at IS NULL LIMIT 1) AS reminders_delivered,
      (SELECT r.opened_at FROM order_intent_reviews r WHERE r.intent_id=i.intent_id AND r.resolved_at IS NULL LIMIT 1) AS review_opened_at,
      (SELECT t.prefix||t.month||printf('%04d',t.sequence) FROM tracking_references t WHERE t.order_id=o.id) AS tracking_reference,
      EXISTS(SELECT 1 FROM postal_shipments s WHERE s.order_id=o.id AND s.tracking_number IS NOT NULL) AS official_article,
      (SELECT j.status||COALESCE(':'||j.last_error,'') FROM outbox_jobs j WHERE j.idempotency_key='order_fulfillment:'||o.id) AS fulfillment,
      (SELECT a.created_at FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='ORDER_LABEL_GENERATED' ORDER BY a.created_at DESC LIMIT 1) AS label_generated_at,
      (SELECT 1 FROM audit_log d WHERE d.entity_type='ORDER' AND d.entity_id=o.id AND d.action='ORDER_LABEL_DELETED' LIMIT 1) AS label_deleted
    FROM order_confirmation_intents i JOIN orders o ON o.id=i.order_id${scoped ? ` WHERE o.order_number IN (${scoped.map(() => "?").join(",")})` : ""} ORDER BY i.created_at DESC LIMIT ?`).bind(...(scoped ?? []), Math.min(Math.max(1, limit), 200)).all<Row>()).results ?? [];
  if (!intents.length) return [];
  const ids = intents.map((r) => String(r.intent_id)), orderIds = intents.map((r) => String(r.order_id));
  const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");
  // D1 allows at most 100 bound parameters per statement: read in small chunks (stages bind each id twice).
  const chunks = <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
  const stages: Row[] = [];
  for (const part of chunks(ids, 40)) {
    stages.push(...((await db.prepare(`SELECT intent_id,stage_minutes,due_at,status,last_error FROM order_confirmation_intent_stages WHERE intent_id IN (${marks(part.length)})
      UNION ALL SELECT intent_id,stage_minutes,due_at,status,last_error FROM order_confirmation_intent_followup_stages WHERE intent_id IN (${marks(part.length)})`).bind(...part, ...part).all<Row>()).results ?? []));
  }
  const messages: Row[] = [];
  for (const part of chunks(orderIds, 60)) {
    messages.push(...((await db.prepare(`SELECT order_id,kind,status,created_at FROM outbound_messages WHERE order_id IN (${marks(part.length)})
      AND kind IN ('ORDER_INTENT_OPTIONS','ORDER_INTENT_T10','ORDER_INTENT_T20','ORDER_INTENT_T25','ORDER_INTENT_T30','SHIPMENT_NOTICE','ORDER_ARTICLE_NOTICE') ORDER BY created_at`).bind(...part).all<Row>()).results ?? []));
  }
  messages.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
  // Task108: label states from authoritative records: generated (audit), the durable job (queued/suppressed/failed) and the provider-reported message state.
  const labelView = (r: Row, m: Row | undefined) => {
    const parts = [r.label_generated_at ? (r.label_deleted ? "generated · delivered, image deleted" : "generated") : r.tracking_reference ? "not generated" : "", text(r.fulfillment) ? `job ${String(r.fulfillment).toLowerCase()}` : "", m ? `message ${String(m.status).toLowerCase()}` : ""].filter(Boolean);
    return parts.length ? { status: parts.join(" · "), at: String(m?.created_at ?? r.label_generated_at ?? r.created_at) } : null;
  };
  return intents.map((r) => {
    const orderId = String(r.order_id), intentId = String(r.intent_id);
    const mine = messages.filter((m) => String(m.order_id) === orderId);
    const view = (m: Row | undefined) => (m ? { status: String(m.status), at: String(m.created_at) } : null);
    const stageViews = ([10, 20, 25, 30] as const).map((stage): IntentStageView => {
      const row = stages.find((s) => String(s.intent_id) === intentId && Number(s.stage_minutes) === stage);
      const message = [...mine].reverse().find((m) => KIND_STAGE[String(m.kind)] === stage);
      return { stage, dueAt: text(row?.due_at), status: row ? String(row.status) : "NOT_SCHEDULED", reason: text(row?.last_error), message: view(message) };
    });
    return {
      intentId, orderId: String(r.order_id), labelGenerated: Boolean(r.label_generated_at) && !r.label_deleted, orderNumber: String(r.order_number), testOrder: Number(r.test_order) === 1, orderState: String(r.order_state), paymentStatus: String(r.payment_status),
      intentState: String(r.intent_state), t0: text(r.presented_at), deadlineAt: text(r.deadline_at), createdAt: String(r.created_at),
      advanceTotalPkr: r.advance_total_pkr == null ? null : Number(r.advance_total_pkr), codTotalPkr: r.cod_total_pkr == null ? null : Number(r.cod_total_pkr),
      optionsMessage: view([...mine].reverse().find((m) => String(m.kind) === "ORDER_INTENT_OPTIONS")), stages: stageViews,
      advanceAuthorized: Number(r.authorized) === 1, codConverted: Number(r.converted) === 1, codConfirmed: Number(r.cod_confirmed) === 1, reviewReason: text(r.review_reason),
      reviewDetail: text(r.review_detail), remindersDelivered: r.reminders_delivered == null ? null : Number(r.reminders_delivered), reviewOpenedAt: text(r.review_opened_at),
      reviewLabel: intentReviewLabel(text(r.review_reason), text(r.review_detail), r.reminders_delivered == null ? null : Number(r.reminders_delivered)), consentAt: text(r.consent_at),
      trackingReference: text(r.tracking_reference), officialArticle: Number(r.official_article) === 1, label: labelView(r, [...mine].reverse().find((m) => ["ORDER_ARTICLE_NOTICE", "SHIPMENT_NOTICE"].includes(String(m.kind))))
    };
  });
}

export const INTENT_TIMELINE_MARKUP = '<section class="card" id="intent-card"><h2>30-minute order lifecycle (current)</h2><p class="muted">T0 (the moment the order reached DETAILS_COMPLETED) to the 30-minute deadline, reminders at +10/+20/+25 and the +30 outcome, from authoritative D1 records. Reminder status is the stage record; the message line is the provider delivery callback. An open review after T+30 means the customer made no choice and gave no COD consent: nothing is expired or converted automatically. Times are Pakistan time (PKT). Test orders are labelled. No message bodies are shown.</p><button id="intent-refresh" type="button" style="width:auto">Refresh</button> <span id="intent-status" class="muted"></span><div id="intent-timeline">Loading…</div></section>';

// Plain string concatenation only: this is embedded in a template literal.
export const INTENT_TIMELINE_SCRIPT = [
  "(function(){var box=document.querySelector('#intent-timeline'),stat=document.querySelector('#intent-status'),rows=[];",
  "function e(v){return String(v==null?'':v).replace(/[&<>\"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]})}",
  "function pkt(v){if(!v)return '—';var d=new Date(v);if(isNaN(d))return e(v);return e(d.toLocaleString('en-GB',{timeZone:'Asia/Karachi',hour12:false,day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'}))+' PKT'}",
  "function dur(ms){var m=Math.floor(ms/60000);return m>=60?Math.floor(m/60)+'h '+(m%60)+'m':m+'m '+('0'+Math.floor(ms/1000)%60).slice(-2)+'s'}",
  "function left(r){var open=['PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING'].indexOf(r.intentState)>=0;if(!open)return 'ended';if(!r.deadlineAt)return '-';var ms=Date.parse(r.deadlineAt)-Date.now();if(ms<=0)return 'deadline passed '+dur(-ms)+' ago'+(r.reviewReason?' · operator review':'');return dur(ms)+' left'}",
  "function msg(m){return m?e(m.status)+' '+pkt(m.at):'not sent'}",
  "function stage(s){return '<td>'+e(s.status)+(s.reason?'<br><span class=\"muted\">'+e(s.reason)+'</span>':'')+'<br>due '+pkt(s.dueAt)+'<br>'+msg(s.message)+'</td>'}",
  "function outcome(r){var done=r.codConverted?'COD by consent-based fallback':r.codConfirmed?'COD confirmed':r.paymentStatus==='PAID'?'Advance verified':(r.intentState==='CANCELLED'||r.orderState==='CANCELLED')?'Cancelled':r.intentState==='EXPIRED'?'Expired, no method confirmed':'';var rv=r.reviewReason?'Operator review: '+e(r.reviewLabel||r.reviewReason)+'<br><span class=\"muted\">'+e(r.reviewReason)+(r.reviewDetail?' / '+e(r.reviewDetail):'')+' · opened '+pkt(r.reviewOpenedAt)+'</span>':'';if(done)return done+(rv?'<br><strong>Review still open</strong> · '+rv:'');return rv||'Open'}",
  "function consent(r){return r.consentAt?'COD consent '+pkt(r.consentAt):r.advanceAuthorized?'COD consent recorded':'none'}",
  "function draw(){if(!rows.length){box.innerHTML='<p class=\"muted\">No 30-minute orders recorded.</p>';return}box.innerHTML='<table><tr><th>Order</th><th>T0 (order created) / deadline</th><th>Remaining or elapsed</th><th>Options</th><th>+10</th><th>+20</th><th>+25</th><th>+30 final</th><th>COD consent</th><th>Outcome</th><th>Tracking</th><th>Label</th></tr>'+rows.map(function(r){return '<tr><td><a href=\"/orders?q='+encodeURIComponent(r.orderNumber)+'\">'+e(r.orderNumber)+'</a>'+(r.testOrder?' <strong>(test)</strong>':'')+'<br>'+e(r.intentState)+'</td><td>'+pkt(r.t0)+'<br>'+pkt(r.deadlineAt)+'</td><td data-left=\"'+e(r.intentId)+'\">'+left(r)+'</td><td>'+msg(r.optionsMessage)+'</td>'+r.stages.map(stage).join('')+'<td>'+consent(r)+'</td><td>'+outcome(r)+'</td><td>'+(r.trackingReference?e(r.trackingReference)+' (internal'+(r.officialArticle?', official article on file':', assigned article; tracking after Pakistan Post registration')+')':'not allocated')+'</td><td>'+(r.label?e(r.label.status)+' '+pkt(r.label.at)+(r.labelGenerated?' <a href=\"/api/orders/'+encodeURIComponent(r.orderId)+'/label-png\" target=\"_blank\" rel=\"noopener\">View PNG</a> <a href=\"/api/orders/'+encodeURIComponent(r.orderId)+'/label-png?download=1\">Download</a>':''):'none')+'</td></tr>'}).join('')+'</table>'}",
  "function tick(){rows.forEach(function(r){var c=box.querySelector('[data-left=\"'+r.intentId+'\"]');if(c)c.textContent=left(r)})}",
  "async function load(){stat.textContent='Loading…';try{var r=await fetch('/api/payment-reminders',{cache:'no-store'}),d=await r.json();if(!r.ok)throw new Error(d.message||d.error||'Unavailable');if(d.intentTimelineError){rows=[];box.innerHTML='<p class=\"error\">The 30-minute timeline could not be read ('+e(d.intentTimelineError)+'). This is not an empty result; retry later.</p>';stat.textContent='';return}rows=d.intentTimeline||[];draw();stat.textContent='Updated '+pkt(new Date().toISOString())}catch(x){box.innerHTML='<p class=\"error\">'+e(x.message)+'</p>';stat.textContent=''}}",
  "document.querySelector('#intent-refresh').onclick=load;load();setInterval(tick,1000);setInterval(function(){if(!document.hidden)load()},60000)})();"
].join("\n");

// GFS-RECEIPT-INGESTION-001 (Task106): receipt files that could not be bound to exactly one receivable order.
export type UnmatchedReceiptView = { id: string; at: string; reason: string; conflict: string | null; status: string; mime: string; sizeBytes: number; orderNumber: string | null; orderState: string | null; fileKey: string };

export async function readUnmatchedReceipts(db: D1Database, limit = 50): Promise<UnmatchedReceiptView[]> {
  if (!await db.prepare("SELECT 1 AS yes FROM sqlite_master WHERE type='table' AND name='unmatched_payment_receipts'").first()) return [];
  const rows = (await db.prepare(`SELECT u.id,u.created_at,u.reason,u.conflict,u.status,u.mime_type,u.size_bytes,u.r2_object_key,o.order_number,o.state AS order_state
    FROM unmatched_payment_receipts u LEFT JOIN orders o ON o.id=u.candidate_order_id ORDER BY (u.status='OPEN') DESC,u.created_at DESC LIMIT ?`).bind(Math.min(Math.max(1, limit), 200)).all<Row>()).results ?? [];
  return rows.map((r) => ({ id: String(r.id), at: String(r.created_at), reason: String(r.reason), conflict: text(r.conflict), status: String(r.status), mime: String(r.mime_type), sizeBytes: Number(r.size_bytes), orderNumber: text(r.order_number), orderState: text(r.order_state), fileKey: String(r.r2_object_key) }));
}

export const UNMATCHED_RECEIPTS_MARKUP = '<section class="card" id="unmatched-card"><h2>Receipts needing review</h2><p class="muted">Payment files received but not attached to one receivable order. Open the file, check the actual receiving-account credit, and do not collect again if the order is COD. A file here never approves a payment. No customer number is shown.</p><div id="unmatched-list">Loading…</div></section>';
export const UNMATCHED_RECEIPTS_SCRIPT = [
  "(function(){var box=document.querySelector('#unmatched-list');",
  "function e(v){return String(v==null?'':v).replace(/[&<>\"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]})}",
  "window.gfsAttachReceipt=async function(id){var n=prompt('Order number to attach this receipt to (it must belong to the same sender):');if(!n)return;n=n.trim();var c=await(await fetch('/api/csrf')).json();var r=await fetch('/api/unmatched-receipts/'+encodeURIComponent(id)+'/attach',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':c.csrfToken},body:JSON.stringify({orderNumber:n,confirmation:n})});var d=await r.json();alert(r.ok?'Attached. The order is now in payment review. It is NOT marked paid.':'Not attached: '+(d.message||d.error));location.reload()};",
  "async function load(){try{var r=await fetch('/api/payment-reminders',{cache:'no-store'}),d=await r.json();var rows=d.unmatchedReceipts||[];",
  "if(!rows.length){box.innerHTML='<p class=\"muted\">No unmatched receipts.</p>';return}",
  "box.innerHTML='<table><tr><th>Received (PKT)</th><th>Order</th><th>Why held</th><th>Conflict</th><th>Status</th><th>File</th><th>Action</th></tr>'+rows.map(function(x){var t=new Date(x.at).toLocaleString('en-GB',{timeZone:'Asia/Karachi',hour12:false});return '<tr><td>'+e(t)+'</td><td>'+(x.orderNumber?e(x.orderNumber)+'<br><span class=\"muted\">'+e(x.orderState)+'</span>':'ambiguous / unknown')+'</td><td>'+e(x.reason)+'</td><td>'+e(x.conflict||'—')+'</td><td>'+e(x.status)+'</td><td><a href=\"/api/receipts/'+encodeURIComponent(x.fileKey).replace(/%2F/g,'/')+'\" target=\"_blank\" rel=\"noopener\">Open '+e(x.mime)+'</a></td><td>'+(x.status==='OPEN'?'<button type=\"button\" style=\"width:auto\" data-id=\"'+e(x.id)+'\" onclick=\"gfsAttachReceipt(this.dataset.id)\">Attach to order</button>':'—')+'</td></tr>'}).join('')+'</table>'}catch(err){box.textContent='Receipts list unavailable'}}",
  "load();setInterval(function(){if(!document.hidden)load()},60000)})();"
].join("\n");
