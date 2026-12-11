// Internal GFS postal tracking screen. Nothing here contacts Pakistan Post: the operator opens the official
// page by hand and pastes what it shows, or records a status they verified another way.
import type { Context, Hono } from "hono";
import { isQuarantinedSequence } from "../../../packages/core/src/tracking-allocation";
import { postalFollowUp, normalizeArticleId, pakistanPostViewUrl, parsePakistanPostText, PAKISTAN_POST_STATUS_MAP, POSTAL_MANUAL_TRACKING_URL, POSTAL_TERMINAL, recordPostalEvents, type PostalEvent, type PostalStatus } from "../../../packages/core/src/postal";

const MANUAL_STATUSES: PostalStatus[] = ["BOOKED", "DISPATCHED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED", "AVAILABLE_FOR_COLLECTION", "RETURN_INITIATED", "DELIVERED", "RETURNED"];

type PostalEnv = { Bindings: { DB?: D1Database; ADMIN_EMAIL?: string; RECEIPTS?: R2Bucket } };

const ASSIGNED = `FROM orders o JOIN audit_log a ON a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='ORDER_TRACKING_ASSIGNED'
  AND a.id=(SELECT x.id FROM audit_log x WHERE x.entity_type='ORDER' AND x.entity_id=o.id AND x.action='ORDER_TRACKING_ASSIGNED' ORDER BY x.created_at DESC,x.id DESC LIMIT 1)
  LEFT JOIN postal_shipments s ON s.order_id=o.id WHERE o.archived_at IS NULL AND COALESCE(o.test_order,0)=0`;

export function registerPostalRoutes<E extends PostalEnv>(app: Hono<E>, deps: { validCsrf: (c: Context<E>) => boolean; customerLabel: (c: Context<E>, orderId: string) => Promise<{ sha256: string } | { error: string; status: 404 | 409 | 503 }> }): void {
  const ready = async (db: D1Database | undefined) => Boolean(db && await db.prepare("SELECT 1 FROM cod_schema_migrations WHERE version='0058'").first());
  const assigned = (db: D1Database, orderId: string) => db.prepare(`SELECT o.id AS orderId,json_extract(a.metadata_json,'$.trackingNumber') AS trackingNumber,COALESCE(s.status,'LABEL_PREPARED') AS status ${ASSIGNED} AND o.id=?`)
    .bind(orderId).first<{ orderId: string; trackingNumber: string; status: PostalStatus }>();

  const record = async (db: D1Database, shipment: { orderId: string; trackingNumber: string; status: PostalStatus }, events: PostalEvent[], source: string, statusMap: Record<string, PostalStatus>, actor: string) => {
    const now = new Date();
    await db.prepare("INSERT INTO postal_shipments(order_id,tracking_number,next_check_at) VALUES(?,?,?) ON CONFLICT(order_id) DO NOTHING").bind(shipment.orderId, shipment.trackingNumber, now.toISOString()).run();
    // Chronology and quarantine bind to GFS's own allocated article only; an official article supplied by the owner is judged by the page itself.
    const ref = await db.prepare("SELECT allocated_at,sequence FROM tracking_references WHERE order_id=? AND prefix||month||printf('%04d',sequence)=?").bind(shipment.orderId, shipment.trackingNumber).first<{ allocated_at: string; sequence: number }>();
    const result = await recordPostalEvents(db, { ...shipment, allocatedAt: ref?.allocated_at ?? null, quarantined: Boolean(ref && isQuarantinedSequence(Number(ref.sequence))) }, events, { source, statusMap }, now);
    await db.prepare("UPDATE postal_shipments SET status=?,needs_review=MAX(needs_review,?),stopped=? WHERE order_id=?").bind(result.status, result.needsReview, POSTAL_TERMINAL.includes(result.status) ? 1 : 0, shipment.orderId).run();
    if (result.added) await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'POSTAL_EVENTS_RECORDED','ADMIN',?,'ORDER',?,?,?,?)")
      .bind(crypto.randomUUID(), actor, shipment.orderId, crypto.randomUUID(), JSON.stringify({ source, added: result.added, status: result.status }), now.toISOString()).run();
    return { ok: true, added: result.added, rejected: result.rejected, status: result.status, needsReview: Boolean(result.needsReview) };
  };

  app.get("/postal", (c) => c.html(POSTAL_PAGE));

  app.get("/api/postal/shipments", async (c) => {
    c.header("Cache-Control", "private, no-store, max-age=0");
    if (!await ready(c.env.DB)) return c.json({ error: "POSTAL_TRACKING_NOT_AVAILABLE" }, 503);
    const rows = await (c.env.DB as D1Database).prepare(`SELECT o.id AS orderId,o.order_number AS orderNumber,json_extract(a.metadata_json,'$.trackingNumber') AS trackingNumber,COALESCE(s.status,'LABEL_PREPARED') AS status,COALESCE(s.needs_review,0) AS needsReview,COALESCE((SELECT MAX(e.occurred_at) FROM postal_events e WHERE e.order_id=o.id),a.created_at) AS lastActivityAt ${ASSIGNED} AND COALESCE(s.stopped,0)=? ORDER BY a.created_at DESC LIMIT 100`).bind(c.req.query("closed") === "1" ? 1 : 0)
      .all<{ orderId: string; orderNumber: string; trackingNumber: string; status: string; needsReview: number; lastActivityAt: string | null }>();
    const now = new Date();
    return c.json({ manualUrl: POSTAL_MANUAL_TRACKING_URL, shipments: (rows.results ?? []).map((row) => ({ ...row, followUp: postalFollowUp(row.status, row.lastActivityAt, now), viewUrl: normalizeArticleId(row.trackingNumber) ? pakistanPostViewUrl(normalizeArticleId(row.trackingNumber)!) : null })) });
  });

  app.get("/api/postal/:orderId/events", async (c) => {
    c.header("Cache-Control", "private, no-store, max-age=0");
    if (!await ready(c.env.DB)) return c.json({ error: "POSTAL_TRACKING_NOT_AVAILABLE" }, 503);
    const events = await (c.env.DB as D1Database).prepare("SELECT status,occurred_at AS occurredAt,source FROM postal_events WHERE order_id=? ORDER BY occurred_at LIMIT 200").bind(c.req.param("orderId")).all();
    return c.json({ events: events.results ?? [] });
  });

  // Stores the label picture for the customer's label notice. Nothing is sent from here.
  app.post("/api/postal/:orderId/label-media", async (c) => {
    if (!deps.validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!await ready(c.env.DB)) return c.json({ error: "POSTAL_TRACKING_NOT_AVAILABLE" }, 503);
    if (!c.env.RECEIPTS) return c.json({ error: "PRIVATE_STORAGE_UNAVAILABLE" }, 503);
    const db = c.env.DB as D1Database;
    const shipment = await assigned(db, c.req.param("orderId") ?? "");
    if (!shipment) return c.json({ error: "TRACKING_NOT_ASSIGNED" }, 409);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length > 5_000_000 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return c.json({ error: "JPEG_UP_TO_5MB_REQUIRED" }, 400);
    const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    // Only the current customer picture is accepted: an older page, amount or tracking number is refused.
    const label = await deps.customerLabel(c, shipment.orderId);
    if ("error" in label) return c.json({ error: label.error }, label.status);
    if (c.req.header("x-customer-label-sha256") !== label.sha256) return c.json({ error: "CUSTOMER_LABEL_OUT_OF_DATE" }, 409);
    await c.env.RECEIPTS.put(`labels/${shipment.orderId}/${sha256}.jpg`, bytes, { httpMetadata: { contentType: "image/jpeg" } });
    const now = new Date().toISOString();
    await db.batch([
      db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'ORDER_LABEL_MEDIA_STORED','ADMIN',?,'ORDER',?,?,?,?)").bind(crypto.randomUUID(), String(c.env.ADMIN_EMAIL), shipment.orderId, crypto.randomUUID(), JSON.stringify({ sha256, design: "GFS-CUSTOMER-LABEL-001", trackingNumber: shipment.trackingNumber }), now),
      db.prepare("INSERT INTO postal_shipments(order_id,tracking_number,next_check_at) VALUES(?,?,?) ON CONFLICT(order_id) DO NOTHING").bind(shipment.orderId, shipment.trackingNumber, now),
      // One label event per order, so a reprint never repeats the notice.
      db.prepare("INSERT INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES(?,?,'LABEL_PREPARED','LABEL_MEDIA_STORED',?,?,'GFS_LABEL') ON CONFLICT(dedupe_key) DO NOTHING").bind(`label:${shipment.orderId}`, shipment.orderId, now, now)
    ]);
    return c.json({ ok: true, sha256, sent: false });
  });

  // `mode` preview shows what would be recorded and writes nothing.
  app.post("/api/postal/:orderId/page", async (c) => {
    if (!deps.validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!await ready(c.env.DB)) return c.json({ error: "POSTAL_TRACKING_NOT_AVAILABLE" }, 503);
    const body = await c.req.json().catch(() => ({})) as { text?: unknown; mode?: unknown };
    const db = c.env.DB as D1Database;
    const shipment = await assigned(db, c.req.param("orderId") ?? "");
    if (!shipment) return c.json({ error: "TRACKING_NOT_ASSIGNED" }, 409);
    const page = parsePakistanPostText(typeof body.text === "string" ? body.text : "", shipment.trackingNumber);
    if (!page.ok) return c.json({ error: page.reason }, 409);
    if (body.mode !== "record") return c.json({ events: page.events.map((event) => ({ status: event.normalized, occurredAt: event.occurredAt, office: event.office })) });
    return c.json(await record(db, shipment, page.events, "PAKISTAN_POST_PAGE_PASTED", PAKISTAN_POST_STATUS_MAP, String(c.env.ADMIN_EMAIL)));
  });

  app.post("/api/postal/:orderId/manual", async (c) => {
    if (!deps.validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!await ready(c.env.DB)) return c.json({ error: "POSTAL_TRACKING_NOT_AVAILABLE" }, 503);
    const body = await c.req.json().catch(() => ({})) as { status?: unknown; date?: unknown };
    const status = MANUAL_STATUSES.find((item) => item === body.status);
    const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? new Date(`${body.date}T00:00:00+05:00`) : undefined;
    if (!status || !date || Number.isNaN(date.getTime()) || date.getTime() > Date.now()) return c.json({ error: "STATUS_AND_PAST_DATE_REQUIRED" }, 400);
    const db = c.env.DB as D1Database;
    const shipment = await assigned(db, c.req.param("orderId") ?? "");
    if (!shipment) return c.json({ error: "TRACKING_NOT_ASSIGNED" }, 409);
    return c.json(await record(db, shipment, [{ status, occurredAt: date.toISOString() }], "OPERATOR_MANUAL", { [status]: status }, String(c.env.ADMIN_EMAIL)));
  });
}

export const POSTAL_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Postal tracking</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;color:#172b1f}section{border:1px solid #ccd8cf;padding:10px;margin:10px 0}textarea{width:100%;min-height:90px}button{padding:8px 12px;font-weight:600;margin-right:8px}input,select{padding:6px;margin-right:8px}</style></head><body>
<nav><a href="/">Return to Admin</a></nav><h1>Postal tracking</h1>
<p>GFS internal record. It is not a Pakistan Post service and does not contact Pakistan Post. Open the tracking page yourself, copy the whole result and paste it here.</p>
<section><strong>Add postal article numbers</strong><p>One parcel per line: order number, article number. Use only numbers Pakistan Post issued to you.</p><textarea id="import" aria-label="Order number and article number per line"></textarea><button id="check">Check</button><button id="apply" disabled>Record</button><p id="imported" role="status"></p></section>
<label><input type="checkbox" id="closed"> Show delivered and returned parcels</label><p id="status" role="status"></p><div id="list"></div>
<script>
let csrf='';const $=id=>document.getElementById(id);
const make=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node};
const post=async(path,body)=>{const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body)});return{ok:response.ok,data:await response.json()}};
const lines=()=>$('import').value.split('\\n').filter(l=>l.trim()).length;
const importRun=async(mode)=>{const result=await post('/api/tracking-import',{text:$('import').value,mode,confirmation:'IMPORT '+lines()});$('imported').textContent=result.ok?result.data.results.map(r=>r.line+'. '+r.orderNumber+' '+r.result).join(' | '):result.data.error;return result};
$('import').oninput=()=>{$('apply').disabled=true};
$('check').onclick=async()=>{const result=await importRun('preview');$('apply').disabled=!(result.ok&&result.data.results.some(r=>r.result==='READY'))};
$('apply').onclick=async()=>{$('apply').disabled=true;if(!confirm('Record '+lines()+' lines? Each ready line is saved with its own audit.'))return;await importRun('record')};
function history(box,item){const button=make('button','History');const list=make('p');button.onclick=async()=>{const data=await(await fetch('/api/postal/'+item.orderId+'/events')).json();list.textContent=data.error?data.error:(data.events.length?data.events.map(e=>e.occurredAt.slice(0,16).replace('T',' ')+' UTC '+e.status+' ('+e.source+')').join(' | '):'No events recorded.')};box.appendChild(button);box.appendChild(list)}
function card(item){const box=make('section');box.appendChild(make('strong',item.orderNumber+' · '+item.trackingNumber+' · '+item.status+(item.needsReview?' · needs review':'')+(item.followUp&&item.followUp.needed?' · follow up ('+item.followUp.idleDays+' days idle)':'')));
const link=make('a','Open tracking page');link.href=item.viewUrl||'https://ep.gov.pk/track.asp';link.target='_blank';link.rel='noopener noreferrer';const line=make('p');line.appendChild(link);box.appendChild(line);history(box,item);if($('closed').checked)return box;
const text=make('textarea');text.setAttribute('aria-label','Pasted tracking result for '+item.orderNumber);const out=make('p');const preview=make('button','Preview');const save=make('button','Record');save.disabled=true;
text.oninput=()=>{save.disabled=true};
preview.onclick=async()=>{const result=await post('/api/postal/'+item.orderId+'/page',{text:text.value});out.textContent=result.ok?result.data.events.map(e=>e.occurredAt.slice(0,16).replace('T',' ')+' UTC '+e.status+' ('+e.office+')').join(' | '):result.data.error;save.disabled=!result.ok};
save.onclick=async()=>{save.disabled=true;const result=await post('/api/postal/'+item.orderId+'/page',{text:text.value,mode:'record'});out.textContent=result.ok?result.data.added+' new events. Status: '+result.data.status:result.data.error};
const pick=make('select');pick.setAttribute('aria-label','Manual status');for(const value of ['BOOKED','DISPATCHED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERY_ATTEMPTED','AVAILABLE_FOR_COLLECTION','RETURN_INITIATED','DELIVERED','RETURNED'])pick.appendChild(make('option',value));
const date=make('input');date.type='date';date.setAttribute('aria-label','Event date');const manual=make('button','Record manual status');
manual.onclick=async()=>{if(!confirm('Record '+pick.value+' for '+item.orderNumber+' on '+date.value+'? Record only what you verified.'))return;const result=await post('/api/postal/'+item.orderId+'/manual',{status:pick.value,date:date.value});out.textContent=result.ok?'Status: '+result.data.status:result.data.error};
for(const node of [text,preview,save,out,pick,date,manual])box.appendChild(node);return box}
const load=()=>{const closed=$('closed').checked;$('list').textContent='';return fetch('/api/postal/shipments'+(closed?'?closed=1':'')).then(r=>r.json()).then(d=>{if(d.error){$('status').textContent=d.error;return}$('status').textContent=d.shipments.length+(closed?' parcels delivered or returned':' parcels awaiting delivery or return');for(const item of d.shipments)$('list').appendChild(card(item))})};
$('closed').onchange=()=>{load().catch(()=>{$('status').textContent='Could not load.'})};
fetch('/api/csrf').then(r=>r.json()).then(d=>{csrf=d.csrfToken;return load()}).catch(()=>{$('status').textContent='Could not load.'});
</script></body></html>`;
