/**
 * GFS-WEB-004: Admin page for the SeedExpress website's content. Draft, preview, publish, history and rollback.
 *
 * Separate from WhatsApp Content in every respect: its own keys, routes and R2 prefix. It reads prices for display only;
 * they are edited where they always were.
 */
import type { Context, Hono } from "hono";
import {
  ContentInvalid, DRAFT_KEY, OPTIONAL_TEXT_FIELDS, PUBLISHED_KEY, TEXT_FIELDS, imageKey, imageMime, parseContent, versionKey,
} from "../../web-intake/src/content";

type Bindings = { DB: D1Database; RECEIPTS: R2Bucket; ADMIN_EMAIL: string; DEPLOYMENT_STATE: string };
type App = { Bindings: Bindings };
type Ctx = Context<App>;
type Helpers = { validCsrf: (c: never) => boolean; issueCsrfToken: (c: never) => string };

const MAX_IMAGE = 1024 * 1024;
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function publishedVersion(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(PUBLISHED_KEY).first<{ value: string }>();
  return row ? Number(row.value) : 0;
}

/** Writes the next immutable version and moves the pointer in one transaction. False if someone else published first. */
async function publish(c: Ctx, expected: number, contentJson: string, note: string): Promise<number | null> {
  const db = c.env.DB, next = expected + 1, now = new Date().toISOString(), who = c.env.ADMIN_EMAIL, where = c.env.DEPLOYMENT_STATE ?? "unknown";
  try {
    await db.batch([
      db.prepare("SELECT CASE WHEN COALESCE((SELECT CAST(value AS INTEGER) FROM configuration WHERE key=?),0)=? THEN 1 ELSE json('SEEDEXPRESS_CONTENT_CONFLICT') END").bind(PUBLISHED_KEY, expected),
      db.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_by,updated_at) VALUES(?,?,?,0,?,?)").bind(versionKey(next), contentJson, where, who, now),
      db.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_by,updated_at) VALUES(?,?,?,0,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(PUBLISHED_KEY, String(next), where, who, now),
      db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'SEEDEXPRESS_CONTENT_PUBLISHED','ADMIN',?,'SEEDEXPRESS_CONTENT',?,?,?,?)")
        .bind(crypto.randomUUID(), who, String(next), crypto.randomUUID(), JSON.stringify({ version: next, note }), now),
    ]);
  } catch {
    return null;
  }
  return next;
}

export function registerSeedExpressContentRoutes<E extends { Bindings: Bindings }>(target: Hono<E>, helpers: Helpers) {
  const app = target as unknown as Hono<App>;
  const csrfOk = (c: Ctx) => helpers.validCsrf(c as never);
  const body = async (c: Ctx) => (await c.req.json().catch(() => null)) as Record<string, unknown> | null;

  app.get("/seedexpress-content", (c) => {
    c.header("Cache-Control", "no-store");
    return c.html(pageHtml(helpers.issueCsrfToken(c as never)));
  });

  app.get("/api/seedexpress-content", async (c) => {
    const db = c.env.DB;
    const [rows, rates, products, cod] = await Promise.all([
      db.prepare("SELECT key,value,updated_by,updated_at FROM configuration WHERE key=? OR key=? OR key LIKE 'seedexpress_content:v:%'").bind(PUBLISHED_KEY, DRAFT_KEY).all<{ key: string; value: string; updated_by: string | null; updated_at: string }>(),
      db.prepare("SELECT province,delivery_fee_pkr FROM province_delivery_rates WHERE enabled=1 ORDER BY province").all<{ province: string; delivery_fee_pkr: number }>(),
      db.prepare("SELECT code,price_pkr FROM products WHERE enabled=1 AND code IN ('FREE_5_PACK_VEGETABLE_SEEDS','MICRO_NUTRIENTS_FERTILIZER')").all<{ code: string; price_pkr: number }>(),
      db.prepare("SELECT enabled,fee_pkr FROM cod_configuration WHERE id='default'").first<{ enabled: number; fee_pkr: number }>(),
    ]);
    const all = rows.results ?? [];
    const version = Number(all.find((r) => r.key === PUBLISHED_KEY)?.value ?? 0);
    const draft = all.find((r) => r.key === DRAFT_KEY);
    const versions = all.filter((r) => r.key.startsWith("seedexpress_content:v:"))
      .map((r) => ({ version: Number(r.key.slice("seedexpress_content:v:".length)), publishedAt: r.updated_at, publishedBy: r.updated_by }))
      .sort((a, b) => b.version - a.version);
    const live = all.find((r) => r.key === versionKey(version));
    c.header("Cache-Control", "no-store");
    return c.json({
      published: live ? { version, content: JSON.parse(live.value) as unknown } : null,
      draft: draft ? { revision: draft.updated_at, content: JSON.parse(draft.value) as unknown } : null,
      versions,
      canonical: {
        delivery: rates.results ?? [],
        products: products.results ?? [],
        cod: cod ? { enabled: Number(cod.enabled) === 1, feePkr: Number(cod.fee_pkr) } : null,
      },
    });
  });

  app.post("/api/seedexpress-content/draft", async (c) => {
    if (!csrfOk(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    const input = await body(c);
    let value: string;
    try { value = JSON.stringify(parseContent(input?.content)); } catch (error) {
      return c.json({ error: "CONTENT_INVALID", field: error instanceof ContentInvalid ? error.field : "content" }, 422);
    }
    const revision = new Date().toISOString();
    await c.env.DB.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_by,updated_at) VALUES(?,?,?,0,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at")
      .bind(DRAFT_KEY, value, c.env.DEPLOYMENT_STATE ?? "unknown", c.env.ADMIN_EMAIL, revision).run();
    return c.json({ revision });
  });

  app.post("/api/seedexpress-content/publish", async (c) => {
    if (!csrfOk(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    const input = await body(c);
    const expected = input?.expectedVersion;
    if (input?.confirmed !== true || typeof expected !== "number" || !Number.isSafeInteger(expected)) return c.json({ error: "CONFIRMATION_REQUIRED" }, 422);
    const draft = await c.env.DB.prepare("SELECT value,updated_at FROM configuration WHERE key=?").bind(DRAFT_KEY).first<{ value: string; updated_at: string }>();
    if (!draft || draft.updated_at !== input.draftRevision) return c.json({ error: "DRAFT_CHANGED" }, 409);
    let value: string;
    try { value = JSON.stringify(parseContent(JSON.parse(draft.value))); } catch (error) {
      return c.json({ error: "CONTENT_INVALID", field: error instanceof ContentInvalid ? error.field : "content" }, 422);
    }
    const version = await publish(c, expected, value, "publish");
    return version === null ? c.json({ error: "VERSION_CHANGED", current: await publishedVersion(c.env.DB) }, 409) : c.json({ version });
  });

  app.post("/api/seedexpress-content/rollback", async (c) => {
    if (!csrfOk(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    const input = await body(c);
    const from = input?.version, expected = input?.expectedVersion;
    if (input?.confirmed !== true || typeof from !== "number" || !Number.isSafeInteger(from) || typeof expected !== "number" || !Number.isSafeInteger(expected)) return c.json({ error: "CONFIRMATION_REQUIRED" }, 422);
    const row = await c.env.DB.prepare("SELECT value FROM configuration WHERE key=?").bind(versionKey(from)).first<{ value: string }>();
    if (!row) return c.json({ error: "VERSION_NOT_FOUND" }, 404);
    // A rollback is a new version with the old content, so history is never rewritten.
    // Settings an older version predates are kept: rolling back wording must not switch off the repeat-order rule or
    // remove the product instructions.
    const older = JSON.parse(row.value) as Record<string, unknown>;
    const live = await c.env.DB.prepare("SELECT value FROM configuration WHERE key=?").bind(versionKey(expected)).first<{ value: string }>();
    const current = live ? JSON.parse(live.value) as Record<string, unknown> : {};
    const carried = Object.fromEntries(["repeat", "referencePricePkr", ...Object.keys(OPTIONAL_TEXT_FIELDS)]
      .filter((key) => older[key] === undefined && current[key] !== undefined).map((key) => [key, current[key]]));
    const value = Object.keys(carried).length ? JSON.stringify({ ...older, ...carried }) : row.value;
    const version = await publish(c, expected, value, `rollback to ${from}`);
    return version === null ? c.json({ error: "VERSION_CHANGED", current: await publishedVersion(c.env.DB) }, 409) : c.json({ version });
  });

  app.post("/api/seedexpress-content/media", async (c) => {
    if (!csrfOk(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (Number(c.req.header("content-length") ?? 0) > MAX_IMAGE) return c.json({ error: "IMAGE_TOO_LARGE" }, 413);
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength > MAX_IMAGE) return c.json({ error: "IMAGE_TOO_LARGE" }, 413);
    const mime = imageMime(new Uint8Array(bytes));
    if (!mime) return c.json({ error: "IMAGE_TYPE_NOT_ALLOWED" }, 422);
    const sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
    await c.env.RECEIPTS.put(imageKey(sha256), bytes, { httpMetadata: { contentType: mime } });
    return c.json({ sha256 });
  });

  app.get("/api/seedexpress-content/media/:sha", async (c) => {
    const sha = c.req.param("sha");
    const object = /^[0-9a-f]{64}$/.test(sha) ? await c.env.RECEIPTS.get(imageKey(sha)) : null;
    if (!object) return c.json({ error: "NOT_FOUND" }, 404);
    const bytes = await object.arrayBuffer();
    return new Response(bytes, { headers: { "content-type": imageMime(new Uint8Array(bytes)) ?? "application/octet-stream", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  });
}

const LABELS: Record<keyof typeof TEXT_FIELDS, string> = {
  season: "Season", title: "Offer title", badge: "Badge", intro: "Introduction", packetLabel: "Seed line in the price summary",
  coverage: "Land coverage", coverageNote: "Coverage note", seedListTitle: "Seed list heading", illustrationNote: "Illustration note",
  stockNotice: "Stock availability notice", acceptance: "Final review checkbox ({total} = order total, {fee} = COD fee)",
  fertilizerTitle: "Optional product title", fertilizerDescription: "Optional product size line", deliveryTerms: "Delivery terms",
  codDisclosure: "COD disclosure ({fee} = COD fee)", terms: "Terms", privacy: "Privacy policy", refund: "Refunds and returns",
  otherPolicies: "Other policies", support: "Support contact",
};

const OPTIONAL_LABELS: Record<keyof typeof OPTIONAL_TEXT_FIELDS, string> = {
  selectLabel: "First screen: free seeds checkbox", benefits: "Optional product: benefits (empty hides the box)", usage: "Optional product: how to use",
};

function pageHtml(csrfToken: string): string {
  const optional = JSON.stringify(Object.entries(OPTIONAL_TEXT_FIELDS).map(([key, max]) => [key, OPTIONAL_LABELS[key as keyof typeof OPTIONAL_TEXT_FIELDS], max]));
  const fields = JSON.stringify(Object.entries(TEXT_FIELDS).map(([key, max]) => [key, LABELS[key as keyof typeof TEXT_FIELDS], max]));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SeedExpress Content | Get Free Seeds</title><style>:root{color-scheme:light;--ink:#172018;--leaf:#245b38;--line:#ccd5cc;--wash:#f4f7f4;--danger:#a40019}body{font:15px system-ui;max-width:1240px;margin:2rem auto;padding:0 1rem;color:var(--ink)}nav{margin-bottom:1rem}.card{border:1px solid var(--line);border-radius:10px;padding:1rem;background:#fff;margin:1rem 0}.card h2{margin:.1rem 0 .6rem;font-size:1.05rem}.langs{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}label{display:block;margin:.45rem 0;font-size:.85rem}input,textarea,button{box-sizing:border-box;font:inherit;padding:.45rem}input:not([type=checkbox]):not([type=file]),textarea{width:100%}textarea{min-height:4rem}button{cursor:pointer}.row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}.muted{color:#59635a}.error{color:var(--danger)}.ok{color:#176b36}.bar{position:sticky;bottom:0;background:#fff;border-top:2px solid var(--leaf);padding:.7rem 0}.preview{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.phone{border:1px solid var(--line);border-radius:14px;padding:1rem;background:var(--wash)}.phone .badge{display:inline-block;background:var(--leaf);color:#fff;border-radius:999px;padding:.25rem .7rem;font-weight:700}.phone ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(3,1fr);gap:.35rem}.phone li{background:#fff;border-radius:8px;padding:.35rem;text-align:center;font-size:.8rem}.phone img{max-width:100%}.phone p{white-space:pre-wrap}table{border-collapse:collapse}td,th{padding:.25rem .6rem;text-align:left}@media(max-width:760px){.langs,.preview{grid-template-columns:1fr}}</style></head><body>
<nav><a href="/">Admin home</a> | <a href="/orders">Orders</a> | <a href="/seedexpress-test-controls">SeedExpress Test Controls</a></nav><h1>SeedExpress Content</h1>
<p class="muted">Content for the SeedExpress website only. WhatsApp content and templates are not affected. Nothing is customer-visible until you publish.</p>
<p id="state" data-testid="state">Loading...</p>
<div class="card"><h2>Prices (read only)</h2><div id="canonical"></div><p class="muted">Change prices in <a href="/catalog">Catalog</a>, <a href="/tariff">Tariff</a> and <a href="/cod-settings">COD settings</a>. Payment methods, payees and QR codes are in <a href="/payment-settings">Payment Settings</a>.</p></div>
<form id="form"></form>
<div class="card" id="preview-card" hidden><h2>Preview of the draft as typed</h2><div class="preview"><div class="phone" id="preview-en" dir="ltr" lang="en"></div><div class="phone" id="preview-ur" dir="rtl" lang="ur"></div></div></div>
<div class="card"><h2>Published versions</h2><div id="history"></div></div>
<div class="bar"><div class="row"><button type="button" id="preview">Preview</button><button type="button" id="save">Save draft</button><button type="button" id="publish">Publish draft</button><span id="result" role="status" data-testid="result"></span></div></div>
<script>
const csrf=${JSON.stringify(csrfToken)},FIELDS=${fields},OPTIONAL=${optional};
const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const form=document.getElementById('form'),result=document.getElementById('result');
let data=null,revision=null,dirty=false;
function say(message,ok){result.textContent=message;result.className=ok?'ok':'error'}
function build(){let html='<div class="card"><h2>Offer</h2><label><input type="checkbox" name="active"> Offer is active (unticked: the website takes no new orders)</label><label>Free packet quantity<input type="number" name="packetQuantity" min="1" max="100"></label><label>Regular seed price in Rs., shown struck through beside the current price (empty hides it)<input type="number" name="referencePricePkr" min="1" max="100000"></label></div>';
for(const [key,label,max] of FIELDS.concat(OPTIONAL))html+='<div class="card"><h2>'+esc(label)+'</h2><div class="langs"><label>English<textarea name="'+key+'.en" dir="ltr" maxlength="'+max+'"></textarea></label><label>Urdu<textarea name="'+key+'.ur" dir="rtl" lang="ur" maxlength="'+max+'"></textarea></label></div></div>';
html+='<div class="card"><h2>Available seed list</h2><label>One variety per line: icon | English | Urdu<textarea name="seeds" style="min-height:22rem" dir="ltr"></textarea></label></div>';
html+='<div class="card"><h2>Offer images (optional)</h2><label>One image per line: id | English description | Urdu description<textarea name="images" dir="ltr"></textarea></label><label>Add an image (PNG, JPEG or WebP, up to 1 MB)<input type="file" id="upload" accept="image/png,image/jpeg,image/webp"></label></div>';
html+='<div class="card"><h2>Repeat orders</h2><label><input type="checkbox" name="repeat.enabled"> Allow each contact number one order per interval (enforced on the server)</label><label>Interval in days<input type="number" name="repeat.days" min="1" max="365"></label><label>Minutes an unpaid JazzCash / Easypaisa checkout holds its number<input type="number" name="repeat.holdMinutes" min="5" max="1440"></label><div class="langs"><label>Notice shown on the offer (English)<textarea name="repeat.notice.en" dir="ltr" maxlength="400"></textarea></label><label>Notice shown on the offer (Urdu)<textarea name="repeat.notice.ur" dir="rtl" lang="ur" maxlength="400"></textarea></label></div><div class="langs"><label>Message when blocked, {date} = next eligible date and time (English)<textarea name="repeat.blocked.en" dir="ltr" maxlength="500"></textarea></label><label>Message when blocked (Urdu)<textarea name="repeat.blocked.ur" dir="rtl" lang="ur" maxlength="500"></textarea></label></div></div>';
html+='<div class="card"><h2>Policy approval</h2><label><input type="checkbox" name="policiesApproved"> The owner has approved the terms, privacy, delivery and refund text above. A production website takes no orders until this is ticked.</label></div>';
form.innerHTML=html;form.addEventListener('input',()=>{dirty=true});
document.getElementById('upload').onchange=async(e)=>{const file=e.target.files[0];if(!file)return;say('Uploading...',true);const r=await fetch('/api/seedexpress-content/media',{method:'POST',headers:{'X-CSRF-Token':csrf,'Content-Type':file.type},body:file});const d=await r.json();if(!r.ok)return say('Upload failed: '+d.error,false);const box=form.elements.images;box.value=(box.value.trim()?box.value.trim()+'\\n':'')+d.sha256+' | Offer image | پیشکش کی تصویر';dirty=true;say('Image added to the draft form. Save the draft to keep it.',true)}}
const lines=(name)=>form.elements[name].value.split('\\n').map((l)=>l.trim()).filter(Boolean).map((l)=>l.split('|').map((p)=>p.trim()));
function collect(){const c={active:form.elements.active.checked,policiesApproved:form.elements.policiesApproved.checked,packetQuantity:Number(form.elements.packetQuantity.value)};const ref=form.elements.referencePricePkr.value;if(ref)c.referencePricePkr=Number(ref);for(const [key] of FIELDS)c[key]={en:form.elements[key+'.en'].value,ur:form.elements[key+'.ur'].value};for(const [key] of OPTIONAL){const en=form.elements[key+'.en'].value,ur=form.elements[key+'.ur'].value;if(en.trim()||ur.trim())c[key]={en,ur}}const rv=(n)=>form.elements['repeat.'+n].value;if(form.elements['repeat.enabled'].checked||rv('days')||rv('notice.en'))c.repeat={enabled:form.elements['repeat.enabled'].checked,days:Number(rv('days')),holdMinutes:Number(rv('holdMinutes')),notice:{en:rv('notice.en'),ur:rv('notice.ur')},blocked:{en:rv('blocked.en'),ur:rv('blocked.ur')}};c.seeds=lines('seeds').map((p)=>({icon:p[0]||'',en:p[1]||'',ur:p[2]||''}));c.images=lines('images').map((p)=>({sha256:p[0]||'',alt:{en:p[1]||'',ur:p[2]||''}}));return c}
function fill(c){if(!c)return;form.elements.active.checked=!!c.active;form.elements.policiesApproved.checked=!!c.policiesApproved;form.elements.packetQuantity.value=c.packetQuantity??'';form.elements.referencePricePkr.value=c.referencePricePkr??'';for(const [key] of FIELDS.concat(OPTIONAL)){form.elements[key+'.en'].value=c[key]?.en??'';form.elements[key+'.ur'].value=c[key]?.ur??''}const rr=c.repeat||{};form.elements['repeat.enabled'].checked=!!rr.enabled;form.elements['repeat.days'].value=rr.days??'';form.elements['repeat.holdMinutes'].value=rr.holdMinutes??'';for(const t of ['notice','blocked'])for(const l of ['en','ur'])form.elements['repeat.'+t+'.'+l].value=rr[t]?.[l]??'';form.elements.seeds.value=(c.seeds||[]).map((s)=>s.icon+' | '+s.en+' | '+s.ur).join('\\n');form.elements.images.value=(c.images||[]).map((i)=>i.sha256+' | '+i.alt.en+' | '+i.alt.ur).join('\\n')}
function preview(){const c=collect();for(const l of ['en','ur']){document.getElementById('preview-'+l).innerHTML='<div>'+esc(c.season[l])+'</div><h3>'+esc(c.title[l])+'</h3><span class="badge">'+esc(c.badge[l])+'</span>'+c.images.map((i)=>'<p><img alt="'+esc(i.alt[l])+'" src="/api/seedexpress-content/media/'+encodeURIComponent(i.sha256)+'"></p>').join('')+'<p>'+esc(c.intro[l])+'</p><p><strong>'+esc(c.coverage[l])+'</strong><br>'+esc(c.coverageNote[l])+'</p><h4>'+esc(c.seedListTitle[l])+'</h4><ul>'+c.seeds.map((s)=>'<li>'+esc(s.icon)+'<br>'+esc(s[l])+'</li>').join('')+'</ul><p>'+esc(c.stockNotice[l])+'</p><p>'+esc(c.codDisclosure[l])+'</p><p>&#9744; '+esc(c.selectLabel?.[l]??'')+'</p><p><strong>'+esc(c.fertilizerTitle[l])+'</strong> '+esc(c.fertilizerDescription[l])+'</p><p>'+esc(c.benefits?.[l]??'')+'</p><p>'+esc(c.usage?.[l]??'')+'</p><p>&#9744; '+esc(c.acceptance[l])+'</p>'}document.getElementById('preview-card').hidden=false}
async function load(){const r=await fetch('/api/seedexpress-content',{cache:'no-store'});data=await r.json();if(!r.ok)return say('Could not load: '+data.error,false);
revision=data.draft?data.draft.revision:null;fill(data.draft?data.draft.content:data.published?.content);dirty=false;
document.getElementById('state').textContent=data.published?('Customers see version '+data.published.version+(data.published.content.active?'.':'. The offer is switched off.')):'Nothing is published yet. The website takes no orders until a version is published.';
const k=data.canonical;document.getElementById('canonical').innerHTML='<table>'+k.products.map((p)=>'<tr><th>'+esc(p.code==='FREE_5_PACK_VEGETABLE_SEEDS'?'Seed price':'Fertilizer price')+'</th><td>Rs.'+esc(p.price_pkr)+'</td></tr>').join('')+k.delivery.map((d)=>'<tr><th>Delivery: '+esc(d.province)+'</th><td>Rs.'+esc(d.delivery_fee_pkr)+'</td></tr>').join('')+(k.cod?'<tr><th>COD fee</th><td>Rs.'+esc(k.cod.feePkr)+(k.cod.enabled?'':' (COD is off)')+'</td></tr>':'')+'</table>';
const h=document.getElementById('history');h.innerHTML=data.versions.length?'<table>'+data.versions.map((v)=>'<tr><th>Version '+v.version+'</th><td>'+esc(v.publishedAt)+'</td><td>'+(v.version===data.published?.version?'Live now':'<button type="button" data-rollback="'+v.version+'">Roll back to this</button>')+'</td></tr>').join('')+'</table>':'<p class="muted">No versions yet.</p>';
for(const b of h.querySelectorAll('[data-rollback]'))b.onclick=async()=>{if(!confirm('Publish the content of version '+b.dataset.rollback+' again? Customers will see it immediately.'))return;await post('rollback',{version:Number(b.dataset.rollback),expectedVersion:data.published?.version??0,confirmed:true},(d)=>'Rolled back. Customers now see version '+d.version+'.')}}
async function post(path,payload,done){say('Working...',true);const r=await fetch('/api/seedexpress-content/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)});const d=await r.json().catch(()=>({error:'Request failed'}));if(!r.ok){say(d.error==='CONTENT_INVALID'?'Check this field: '+d.field:d.error,false);return null}await load();say(done(d),true);return d}
build();load();
document.getElementById('preview').onclick=preview;
document.getElementById('save').onclick=()=>post('draft',{content:collect()},()=>'Draft saved. Customers do not see it until you publish.');
document.getElementById('publish').onclick=async()=>{if(dirty)return say('Save the draft first, then publish.',false);if(!revision)return say('There is no saved draft to publish.',false);if(!confirm('Publish this draft? Customers will see it immediately.'))return;await post('publish',{draftRevision:revision,expectedVersion:data.published?.version??0,confirmed:true},(d)=>'Published. Customers now see version '+d.version+'.')};
</script></body></html>`;
}
