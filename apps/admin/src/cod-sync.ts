// GFS-COD-SYNC-001: the Admin view of the daily COD synchronisation. Behind the same Access check as all of Admin.
// It shows order numbers, tracking numbers and amounts, never a name, phone or address.
import type { Context, Hono } from "hono";
import { capiReconciliation } from "@gfs/core";
import { downloadName } from "./download-name";

/** Matches META_CAPI_START_AT of the API Worker. */
const CAPI_START_AT = "2026-12-12T00:00:00.000Z";

/** The task runs at 23:00 in Pakistan, which is 18:00 UTC. */
export const COD_SYNC_UTC_HOUR = 18;
const MISSED_AFTER_HOURS = 2;
const DONE = "('SETTLED','ALREADY_SETTLED','RECEIPT_DATE_RECORDED')";

type CodSyncAdminEnv = { Bindings: { DB?: D1Database; ADMIN_EMAIL?: string } };

export async function codSyncStatus(db: D1Database, now = new Date()) {
  const last = await db.prepare("SELECT ran_at,parcels,unchanged,duplicates,records,settled,settled_net_pkr,exceptions FROM cod_sync_runs ORDER BY ran_at DESC LIMIT 1").first<Record<string, number | string>>();
  const lastSync = await db.prepare("SELECT ran_at,settled,settled_net_pkr FROM cod_sync_runs WHERE settled>0 ORDER BY ran_at DESC LIMIT 1").first();
  const settled = await db.prepare(`SELECT CASE WHEN substr(h.batch_id,1,5)='sync-' THEN 'daily' ELSE 'historical' END AS source,CASE WHEN d.order_id IS NOT NULL THEN 'ACTUAL' ELSE h.payment_date_basis END AS basis,COUNT(*) AS orders,SUM(h.net_received_pkr) AS netPkr,SUM(h.commission_pkr) AS commissionPkr,SUM(h.gross_pkr) AS grossPkr
    FROM historical_rcv_settlements h LEFT JOIN historical_rcv_receipt_dates d ON d.order_id=h.order_id GROUP BY 1,2`).all();
  const exceptions = await db.prepare(`SELECT r.tracking_number AS tracking,r.decision,o.order_number AS orderNumber,r.net_pkr AS netPkr,COALESCE(q.quoted_total_pkr,o.total_payable+125)-75 AS expectedPkr,r.source_sheet AS sheet,r.source_row AS row,r.dispatch_date AS dispatchDate,r.first_detected_at AS firstDetectedAt,r.synced_at AS syncedAt,r.retry_requested AS retryRequested
    FROM cod_sync_records r LEFT JOIN orders o ON o.id=r.order_id LEFT JOIN cod_order_details q ON q.order_id=o.id WHERE r.decision NOT IN ${DONE} ORDER BY r.synced_at DESC LIMIT 500`).all();
  const capi = await db.prepare(`SELECT c.event_name AS event,c.send_status AS status,COUNT(*) AS count FROM capi_events c JOIN historical_rcv_settlements h ON h.order_id=c.order_id WHERE substr(c.event_id,1,3)='bm_' GROUP BY 1,2`).all();
  const eligible = await db.prepare("SELECT COUNT(*) AS n FROM historical_rcv_settlements h LEFT JOIN historical_rcv_receipt_dates d ON d.order_id=h.order_id WHERE (d.order_id IS NOT NULL OR h.payment_date_basis='ACTUAL') AND COALESCE(d.receipt_date,h.payment_date)>=?").bind(new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10)).first<{ n: number }>();
  const delivery = await db.prepare("SELECT value,updated_at FROM configuration WHERE key='capi.delivery'").first<{ value: string; updated_at: string }>();
  const accepted = await db.prepare("SELECT COUNT(*) AS n,MAX(sent_at) AS latest FROM capi_events WHERE substr(event_id,1,3)='bm_' AND send_status='SENT'").first<{ n: number; latest: string | null }>();
  // Every send that was not accepted, with what Meta answered. These are never resent.
  const problems = await db.prepare("SELECT event_name AS event,send_status AS status,last_error AS error,last_response AS response,updated_at AS at FROM capi_events WHERE substr(event_id,1,3)='bm_' AND send_status IN ('FAILED','UNKNOWN_ACCEPTANCE','SENDING') ORDER BY updated_at DESC LIMIT 10").all();
  const reconciliation = await capiReconciliation(db as never, CAPI_START_AT, now);
  const review = await db.prepare("SELECT COUNT(*) AS n FROM payments WHERE review_state='REVIEW'").first<{ n: number }>();
  const replies = await db.prepare(`SELECT COALESCE(e.status,'NO_RECORD') AS status,COUNT(*) AS count FROM whatsapp_conversations w LEFT JOIN whatsapp_events e ON e.provider_event_id='message:'||w.last_inbound_message_id
    WHERE w.last_inbound_at>=? AND COALESCE(e.status,'') NOT IN ('RESPONSE_ACCEPTED','RESPONSE_SENT','RESPONSE_DELIVERED','RESPONSE_READ') GROUP BY 1 ORDER BY 2 DESC`).bind(new Date(now.getTime() - 86_400_000).toISOString()).all();
  const paused = await db.prepare("SELECT created_at FROM whatsapp_system_send_pauses WHERE pause_key='WABA_GLOBAL' AND status='ACTIVE'").first<{ created_at: string }>();
  const due = new Date(now);
  due.setUTCHours(COD_SYNC_UTC_HOUR, 0, 0, 0);
  if (due.getTime() > now.getTime()) due.setUTCDate(due.getUTCDate() - 1);
  const missed = Boolean(last) && Date.parse(String(last!.ran_at)) < due.getTime() && now.getTime() - due.getTime() > MISSED_AFTER_HOURS * 3_600_000;
  const reported = await db.prepare("SELECT value FROM configuration WHERE key='cod_sync.problem'").first<{ value: string }>();
  const problem = reported ? JSON.parse(reported.value) as { code: string; at: string } : null;
  // A later successful check means the reported failure is over; it stays visible as history.
  const failing = Boolean(problem && (!last || problem.at > String(last.ran_at)));
  return {
    scheduler: { health: failing ? "FAILING" : !last ? "NEVER_RUN" : missed ? "MISSED" : "OK", lastCheck: last?.ran_at ?? null, nextDue: new Date(due.getTime() + 86_400_000).toISOString(), lastProblem: problem },
    lastRun: last ?? null,
    lastSync: lastSync ?? null,
    settlements: settled.results ?? [],
    exceptions: exceptions.results ?? [],
    reconciliation,
    paymentReviews: Number(review?.n ?? 0),
    whatsapp: { pausedSince: paused?.created_at ?? null, unanswered: replies.results ?? [] },
    capi: { delivery: delivery?.value ?? "OFF", since: delivery?.updated_at ?? null, accepted: Number(accepted?.n ?? 0), lastAccepted: accepted?.latest ?? null, problems: problems.results ?? [], actualDatedWithinSevenDays: Number(eligible?.n ?? 0), events: capi.results ?? [] },
  };
}

const cell = (value: unknown) => {
  const text = String(value ?? "");
  return /[",\n\r]|^[=+\-@]/.test(text) ? `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"` : text;
};

export const COD_SYNC_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>COD Sync</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;color:#172b1f}table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid #ccd8cf;padding:5px;text-align:left}button{padding:8px 12px;font-weight:600}.FAILING,.MISSED,.NEVER_RUN{color:#a12020}.OK{color:#146c2e}</style></head><body>
<nav><a href="/">Return to Admin</a></nav><h1>COD Sync</h1>
<p>Once a day the owner's computer checks the dispatch workbook and sends only new or changed received amounts. Retry asks that computer to send a held parcel again on its next run. Nothing here messages a customer or reverses a settlement.</p>
<div id="health">Loading…</div><h2>Needs attention</h2><div id="attention"></div><h2>Settled from the workbook</h2><div id="settled"></div><h2>Conversion events</h2><div id="capi"></div>
<h2>Held for review</h2><p><a href="/api/cod-sync/report.csv">Download private report (CSV)</a></p><p><button id="retry">Retry ticked</button> <button id="accept">Accept amount difference for ticked</button> <span id="note" role="status"></span></p><p><label>Why the difference is accepted <input id="why" size="60" maxlength="300"></label></p><div id="held"></div>
<script>
const when=(v)=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'})+' PKT':'never';
const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>'&#'+c.charCodeAt(0)+';');
const table=(head,rows)=>rows.length?'<table><tr>'+head.map((h)=>'<th>'+h+'</th>').join('')+'</tr>'+rows.map((r)=>'<tr>'+r.map((v)=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</table>':'<p>None.</p>';
async function load(){const res=await fetch('/api/cod-sync/status');const d=await res.json();if(!res.ok){health.textContent=d.error||'Unavailable';return}
const r=d.lastRun||{};health.innerHTML='<p><b class="'+d.scheduler.health+'">Scheduler: '+d.scheduler.health+'</b> · last check '+when(d.scheduler.lastCheck)+' · next run due '+when(d.scheduler.nextDue)+' · last settlement by the daily run '+when(d.lastSync&&d.lastSync.ran_at)+'</p>'+(d.scheduler.lastProblem?'<p>Last reported failure: '+esc(d.scheduler.lastProblem.code)+' at '+when(d.scheduler.lastProblem.at)+'</p>':'')+table(['Parcels','Unchanged','Duplicate rows','Sent','Settled','Settled net PKR','Held'],d.lastRun?[[esc(r.parcels),esc(r.unchanged),esc(r.duplicates),esc(r.records),esc(r.settled),esc(r.settled_net_pkr),esc(r.exceptions)]]:[]);
const q=d.reconciliation,names={ACCEPTED:'Accepted by Meta',UNCERTAIN:'Sent, answer unknown',FAILED:'Refused by Meta',QUEUED:'Queued',AWAITING_PHONE_APPROVAL:'Waiting for phone-matching approval',MISSING_MATCHING_DATA:'No ad evidence',OPTED_OUT:'Customer opted out',DUPLICATE:'Reported by the old system',EXPIRED:'Older than 7 days',BEFORE_START:'Before reporting began',HELD:'On hold',RECEIPT_DATE_MISSING:'Paid, receipt date missing'};
attention.innerHTML='<p>WhatsApp replies: <b class="'+(d.whatsapp.pausedSince?'FAILING':'OK')+'">'+(d.whatsapp.pausedSince?'PAUSED after a charged message, since '+when(d.whatsapp.pausedSince):'running')+'</b> · payments waiting for your verification: <b>'+esc(d.paymentReviews)+'</b></p><p>Chats whose last message in the past 24 hours has no reply recorded: <b>'+esc(d.whatsapp.unanswered.reduce((s,r)=>s+Number(r.count),0))+'</b></p>'+table(['Reason','Chats'],d.whatsapp.unanswered.map((r)=>[esc(r.status),esc(r.count)]))+'<p>Phone matching: <b>'+esc(q.phoneMatch)+'</b> · oldest queued event: '+(q.oldestQueued?when(q.oldestQueued):'none')+' · first expiry among events waiting for approval: '+(q.nextPhoneExpiry?when(q.nextPhoneExpiry):'none')+'</p>'+table(['Outcome since reporting began','Leads','Purchases'],Object.keys(names).filter((k)=>q.counts.LeadSubmitted[k]||q.counts.Purchase[k]).map((k)=>[names[k],esc(q.counts.LeadSubmitted[k]||0),esc(q.counts.Purchase[k]||0)]))+'<p>Whether Meta processed or attributed an accepted event is shown only in Events Manager.</p>';
settled.innerHTML=table(['Source','Payment date','Orders','Customer paid PKR','Post commission PKR','Net received PKR'],d.settlements.map((s)=>[esc(s.source),esc(s.basis),esc(s.orders),esc(s.grossPkr),esc(s.commissionPkr),esc(s.netPkr)]));
capi.innerHTML='<p>Delivery: <b>'+esc(d.capi.delivery)+'</b> since '+when(d.capi.since)+' · accepted by Meta: '+esc(d.capi.accepted)+', last '+when(d.capi.lastAccepted)+' · settlements with an actual receipt date in the last 7 days: '+esc(d.capi.actualDatedWithinSevenDays)+'. Estimated dates are never sent.</p>'+table(['Event','Status','Count'],d.capi.events.map((e)=>[esc(e.event),esc(e.status),esc(e.count)]))+'<h3>Sends Meta did not confirm (never resent)</h3>'+table(['Time','Event','Status','Reason','Meta answer'],d.capi.problems.map((p)=>[when(p.at),esc(p.event),esc(p.status),esc(p.error),esc(p.response)]));
held.innerHTML=table(['','Tracking','Reason','Order','Net PKR','Expected PKR','Sheet','Row','Dispatched','First seen'],d.exceptions.map((x)=>['<input type="checkbox" value="'+esc(x.tracking)+'"'+(x.retryRequested?' checked disabled':'')+'>',esc(x.tracking),esc(x.decision)+(x.retryRequested?' (retry requested)':''),esc(x.orderNumber),esc(x.netPkr),esc(x.expectedPkr),esc(x.sheet),esc(x.row),esc(x.dispatchDate),esc(x.firstDetectedAt)]))}
retry.onclick=async()=>{const picked=[...held.querySelectorAll('input:checked:not(:disabled)')].map((i)=>i.value);if(!picked.length){note.textContent='Tick at least one parcel.';return}
const csrf=(await (await fetch('/api/csrf')).json()).csrfToken;const res=await fetch('/api/cod-sync/retry',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({tracking:picked})});const d=await res.json();note.textContent=res.ok?d.requested+' parcel(s) will be retried on the next run.':(d.error||'Failed');load()};
accept.onclick=async()=>{const picked=[...held.querySelectorAll('input:checked:not(:disabled)')].map((i)=>i.value);if(picked.length!==1){note.textContent='Tick exactly one parcel.';return}
if(why.value.trim().length<10){note.textContent='Write the reason first.';return}
if(!confirm('Record the collected amount of '+picked[0]+' as accepted? This cannot be undone.'))return;
const csrf=(await (await fetch('/api/csrf')).json()).csrfToken;const res=await fetch('/api/cod-sync/accept-difference',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({tracking:picked[0],reason:why.value.trim()})});const d=await res.json();note.textContent=res.ok?'Recorded. It settles on the next run.':(d.error||'Failed');why.value='';load()};
load();
</script></body></html>`;

export function registerCodSyncAdminRoutes<E extends CodSyncAdminEnv>(app: Hono<E>, deps: { validCsrf: (c: Context<E>) => boolean }): void {
  const ready = async (db: D1Database | undefined) => Boolean(db && await db.prepare("SELECT 1 AS yes FROM cod_schema_migrations WHERE version='0074'").first());
  const headers = (c: Context<E>) => { c.header("Cache-Control", "private, no-store, max-age=0"); c.header("X-Content-Type-Options", "nosniff"); };

  app.get("/cod-sync", (c) => { headers(c as Context<E>); return c.html(COD_SYNC_PAGE); });
  app.get("/api/cod-sync/status", async (c) => {
    headers(c as Context<E>);
    if (!await ready(c.env.DB)) return c.json({ error: "COD_SYNC_NOT_AVAILABLE" }, 503);
    return c.json(await codSyncStatus(c.env.DB as D1Database));
  });
  app.get("/api/cod-sync/report.csv", async (c) => {
    headers(c as Context<E>);
    if (!await ready(c.env.DB)) return c.json({ error: "COD_SYNC_NOT_AVAILABLE" }, 503);
    const rows = await (c.env.DB as D1Database).prepare(`SELECT r.tracking_number,r.decision,o.order_number,r.net_pkr,r.gross_pkr,r.source_sheet,r.source_row,r.dispatch_date,r.receipt_date,r.first_detected_at,r.synced_at,r.attempts
      FROM cod_sync_records r LEFT JOIN orders o ON o.id=r.order_id ORDER BY r.synced_at DESC LIMIT 5000`).all<Record<string, unknown>>();
    const names = ["tracking_number", "decision", "order_number", "net_pkr", "gross_pkr", "source_sheet", "source_row", "dispatch_date", "receipt_date", "first_detected_at", "synced_at", "attempts"];
    const csv = [names.join(","), ...(rows.results ?? []).map((row) => names.map((name) => cell(row[name])).join(","))].join("\n") + "\n";
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=UTF-8", "Content-Disposition": `attachment; filename="${downloadName("COD-Sync", "csv")}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  });
  app.post("/api/cod-sync/retry", async (c) => {
    if (!deps.validCsrf(c as Context<E>)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!await ready(c.env.DB)) return c.json({ error: "COD_SYNC_NOT_AVAILABLE" }, 503);
    const body = await c.req.json().catch(() => ({})) as { tracking?: unknown };
    const list = Array.isArray(body.tracking) ? [...new Set(body.tracking.filter((item): item is string => typeof item === "string" && /^[A-Z]{3}\d{8,9}$/.test(item)))].slice(0, 50) : [];
    if (!list.length) return c.json({ error: "SELECTION_INVALID" }, 400);
    const db = c.env.DB as D1Database;
    // A settled parcel cannot be queued, so a retry can never settle twice.
    const results = await db.batch(list.map((tracking) => db.prepare(`UPDATE cod_sync_records SET retry_requested=1 WHERE tracking_number=? AND decision NOT IN ${DONE}`).bind(tracking)));
    const requested = results.reduce((sum, item) => sum + Number(item.meta?.changes ?? 0), 0);
    await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_SYNC_RETRY_REQUESTED','ADMIN',?,'COD_SYNC','retry',?,?,?)")
      .bind(crypto.randomUUID(), String(c.env.ADMIN_EMAIL), crypto.randomUUID(), JSON.stringify({ requested }), new Date().toISOString()).run();
    return c.json({ ok: true, requested });
  });
  app.post("/api/cod-sync/accept-difference", async (c) => {
    if (!deps.validCsrf(c as Context<E>)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!await ready(c.env.DB)) return c.json({ error: "COD_SYNC_NOT_AVAILABLE" }, 503);
    const body = await c.req.json().catch(() => ({})) as { tracking?: unknown; reason?: unknown };
    const tracking = String(body.tracking ?? ""), reason = String(body.reason ?? "").trim().slice(0, 300);
    if (!/^[A-Z]{3}\d{8,9}$/.test(tracking) || reason.length < 10) return c.json({ error: "SELECTION_INVALID" }, 400);
    const db = c.env.DB as D1Database;
    // The amounts come from the held record and the order, never from the request.
    const held = await db.prepare(`SELECT r.order_id,r.net_pkr,COALESCE(q.quoted_total_pkr,o.total_payable+125) AS quoted FROM cod_sync_records r JOIN orders o ON o.id=r.order_id LEFT JOIN cod_order_details q ON q.order_id=o.id
      WHERE r.tracking_number=? AND r.decision='AMOUNT_INCONSISTENT' AND r.net_pkr>0 AND o.test_order=0`).bind(tracking).first<{ order_id: string; net_pkr: number; quoted: number }>();
    if (!held || Number(held.net_pkr) + 75 === Number(held.quoted)) return c.json({ error: "NOT_AN_AMOUNT_DIFFERENCE" }, 409);
    const now = new Date().toISOString(), actor = String(c.env.ADMIN_EMAIL);
    const written = await db.batch([
      db.prepare("INSERT OR IGNORE INTO cod_collection_adjustments(tracking_number,order_id,quoted_gross_pkr,collected_gross_pkr,net_received_pkr,reason,approved_by,approved_at) VALUES(?,?,?,?,?,?,?,?)")
        .bind(tracking, held.order_id, held.quoted, Number(held.net_pkr) + 75, held.net_pkr, reason, actor, now),
      db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'COD_COLLECTION_DIFFERENCE_ACCEPTED','ADMIN',?,'ORDER',?,?,?,? WHERE changes()=1")
        .bind(crypto.randomUUID(), actor, held.order_id, tracking, JSON.stringify({ quotedGrossPkr: held.quoted, collectedGrossPkr: Number(held.net_pkr) + 75 }), now),
      db.prepare("UPDATE cod_sync_records SET retry_requested=1 WHERE tracking_number=?").bind(tracking),
    ]);
    if (!Number(written[0]?.meta?.changes ?? 0)) return c.json({ error: "ALREADY_ACCEPTED" }, 409);
    return c.json({ ok: true });
  });
}
