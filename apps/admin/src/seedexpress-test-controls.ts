/**
 * GFS-WEB-007: SeedExpress Test Controls.
 *
 * The only way an order becomes a SeedExpress test order: the operator designates a contact number here and issues a
 * time-limited link for it. Every change needs the Admin session (global middleware), the CSRF token, the number or
 * order number typed back, and a reason, and writes one audit row in the same batch. Nothing here deletes an order, a
 * payment or an audit row, changes a payment, or sends a message.
 */
import type { Context, Hono } from "hono";
import { normalizeContactNumber } from "@gfs/core";
import { readPublished } from "../../web-intake/src/content";
import {
  activeLink, isTestOrderSql, linkKey, nextEligibleAt, numberKey, RESET_ACTION, TEST_PHONE_ENTITY, tokenHash, type TestLink,
} from "../../web-intake/src/eligibility";

type Bindings = { DB: D1Database; ADMIN_EMAIL: string; DEPLOYMENT_STATE: string };
type App = { Bindings: Bindings };
type Ctx = Context<App>;
type Helpers = { validCsrf: (c: never) => boolean; issueCsrfToken: (c: never) => string };

const SITES: Record<string, string> = {
  PRODUCTION_INTEGRATION_READY: "https://freeseeds-seedexpress.pages.dev",
};
const STAGING_SITE = "https://gfs-seedexpress-web-staging.get-free-seeds.workers.dev";

/**
 * True if the number appears on any order that is not already known to be a test. Such a number belongs, or may
 * belong, to a real customer and cannot be designated.
 */
const GENUINE_ORDERS_SQL = `SELECT 1 FROM orders o JOIN customers c ON c.id=o.customer_id
  WHERE (c.normalized_contact_number=?1 OR c.normalized_phone=?1 OR c.normalized_whatsapp_number=?1 OR c.wa_id=substr(?1,2))
    AND o.test_order=0
    AND NOT ${isTestOrderSql("o.id")}
    AND NOT EXISTS(SELECT 1 FROM cod_order_details held WHERE held.order_id=o.id AND held.test_hold<>0)
    AND NOT EXISTS(SELECT 1 FROM audit_log k WHERE k.entity_type='ORDER' AND k.entity_id=o.id AND k.action='ORDER_CLASSIFIED_TEST')
  LIMIT 1`;

function phoneOf(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 32 || !/^[+0-9 ()-]+$/.test(value)) return null;
  const phone = normalizeContactNumber(value);
  return /^\+923\d{9}$/.test(phone) ? phone : null;
}
function reasonOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const reason = value.trim();
  return reason.length >= 5 && reason.length <= 300 ? reason : null;
}

export function registerSeedExpressTestControlRoutes<E extends { Bindings: Bindings }>(target: Hono<E>, helpers: Helpers) {
  const app = target as unknown as Hono<App>;

  const audit = (c: Ctx, action: string, entity: string, entityId: string, metadata: unknown, now: string) =>
    c.env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'ADMIN',?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), action, c.env.ADMIN_EMAIL, entity, entityId, crypto.randomUUID(), JSON.stringify(metadata), now);
  const put = (c: Ctx, key: string, value: unknown, now: string) =>
    c.env.DB.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_by,updated_at) VALUES(?,?,?,0,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at")
      .bind(key, JSON.stringify(value), c.env.DEPLOYMENT_STATE ?? "unknown", c.env.ADMIN_EMAIL, now);
  const designated = async (c: Ctx, phone: string) => Boolean(await c.env.DB.prepare("SELECT 1 FROM configuration WHERE key=?").bind(numberKey(phone)).first());
  /** Unexpired or not, every link of a number. */
  const links = async (c: Ctx, phone: string) => ((await c.env.DB.prepare("SELECT key,value FROM configuration WHERE key LIKE 'seedexpress_test:link:%' AND json_extract(value,'$.phone')=?").bind(phone).all<{ key: string; value: string }>()).results ?? [])
    .map((row) => ({ key: row.key, link: JSON.parse(row.value) as TestLink }));

  /** Shared front door of every action on a number. */
  async function numberAction(c: Ctx): Promise<{ phone: string; reason: string; input: Record<string, unknown> } | Response> {
    if (!helpers.validCsrf(c as never)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    const input = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!input || typeof input !== "object") return c.json({ error: "INVALID_REQUEST" }, 400);
    const phone = phoneOf(input.phone);
    if (!phone) return c.json({ error: "PHONE_INVALID" }, 422);
    if (phoneOf(input.confirmation) !== phone) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
    const reason = reasonOf(input.reason);
    if (!reason) return c.json({ error: "REASON_REQUIRED" }, 400);
    return { phone, reason, input };
  }

  app.get("/seedexpress-test-controls", (c) => {
    c.header("Cache-Control", "no-store");
    return c.html(pageHtml(helpers.issueCsrfToken(c as never)));
  });

  app.get("/api/seedexpress-test-controls", async (c) => {
    const db = c.env.DB;
    const [rows, published] = await Promise.all([
      db.prepare("SELECT substr(key,length('seedexpress_test:number:')+1) AS phone FROM configuration WHERE key LIKE 'seedexpress_test:number:%' ORDER BY updated_at").all<{ phone: string }>(),
      readPublished(db),
    ]);
    const rule = published?.content.repeat ?? null;
    const numbers = [];
    for (const { phone } of rows.results ?? []) {
      const [orders, history, held] = await Promise.all([
        db.prepare(`SELECT o.id,o.order_number AS orderNumber,o.state,o.payment_status AS paymentStatus,o.created_at AS createdAt,o.archived_at AS archivedAt
          FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.normalized_contact_number=? AND ${isTestOrderSql("o.id")} ORDER BY o.created_at DESC LIMIT 50`).bind(phone).all(),
        db.prepare("SELECT action,actor_id AS actor,json_extract(metadata_json,'$.reason') AS reason,created_at AS at FROM audit_log WHERE entity_type=? AND entity_id=? ORDER BY created_at DESC LIMIT 50").bind(TEST_PHONE_ENTITY, phone).all(),
        links(c, phone),
      ]);
      const active = held.filter((h) => !h.link.revoked && Date.parse(h.link.expiresAt) > Date.now());
      numbers.push({
        phone, orders: orders.results ?? [], history: history.results ?? [],
        activeLinks: active.map((h) => ({ advance: h.link.advance, expiresAt: h.link.expiresAt })),
        nextEligibleAt: rule?.enabled ? await nextEligibleAt(db, rule, phone, "", true) : null,
      });
    }
    c.header("Cache-Control", "no-store");
    return c.json({ rule: rule ? { enabled: rule.enabled, days: rule.days, holdMinutes: rule.holdMinutes } : null, numbers });
  });

  app.post("/api/seedexpress-test-controls/numbers", async (c) => {
    const action = await numberAction(c);
    if (action instanceof Response) return action;
    if (await c.env.DB.prepare(GENUINE_ORDERS_SQL).bind(action.phone).first()) return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS" }, 409);
    if (await designated(c, action.phone)) return c.json({ ok: true, alreadyDesignated: true });
    const now = new Date().toISOString();
    await c.env.DB.batch([
      put(c, numberKey(action.phone), { addedAt: now }, now),
      audit(c, "WEB_TEST_NUMBER_ADDED", TEST_PHONE_ENTITY, action.phone, { reason: action.reason }, now),
    ]);
    return c.json({ ok: true });
  });

  app.post("/api/seedexpress-test-controls/numbers/remove", async (c) => {
    const action = await numberAction(c);
    if (action instanceof Response) return action;
    if (!(await designated(c, action.phone))) return c.json({ error: "NOT_A_TEST_NUMBER" }, 409);
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM configuration WHERE key=?").bind(numberKey(action.phone)),
      // Its links are revoked too, so designating the number again later does not revive them.
      c.env.DB.prepare("UPDATE configuration SET value=json_set(value,'$.revoked',json('true')),updated_at=? WHERE key LIKE 'seedexpress_test:link:%' AND json_extract(value,'$.phone')=?").bind(now, action.phone),
      audit(c, "WEB_TEST_NUMBER_REMOVED", TEST_PHONE_ENTITY, action.phone, { reason: action.reason }, now),
    ]);
    return c.json({ ok: true });
  });

  app.post("/api/seedexpress-test-controls/links", async (c) => {
    const action = await numberAction(c);
    if (action instanceof Response) return action;
    const hours = action.input.hours, advance = action.input.advance;
    if (typeof hours !== "number" || !Number.isSafeInteger(hours) || hours < 1 || hours > 72 || typeof advance !== "boolean") return c.json({ error: "INVALID_REQUEST" }, 400);
    if (!(await designated(c, action.phone))) return c.json({ error: "NOT_A_TEST_NUMBER" }, 409);
    if (await c.env.DB.prepare(GENUINE_ORDERS_SQL).bind(action.phone).first()) return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS" }, 409);
    const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const hash = await tokenHash(token);
    const now = new Date().toISOString();
    const link: TestLink = { phone: action.phone, advance, expiresAt: new Date(Date.now() + hours * 3_600_000).toISOString() };
    await c.env.DB.batch([
      put(c, linkKey(hash), link, now),
      audit(c, "WEB_TEST_LINK_CREATED", TEST_PHONE_ENTITY, action.phone, { reason: action.reason, advance, expiresAt: link.expiresAt }, now),
    ]);
    if (!(await activeLink(c.env.DB, hash))) return c.json({ error: "LINK_NOT_CREATED" }, 409);
    c.header("Cache-Control", "no-store");
    // The token is shown once; only its hash is stored.
    return c.json({ ok: true, url: `${SITES[c.env.DEPLOYMENT_STATE] ?? STAGING_SITE}/#test=${token}`, expiresAt: link.expiresAt });
  });

  app.post("/api/seedexpress-test-controls/links/revoke", async (c) => {
    const action = await numberAction(c);
    if (action instanceof Response) return action;
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE configuration SET value=json_set(value,'$.revoked',json('true')),updated_by=?,updated_at=? WHERE key LIKE 'seedexpress_test:link:%' AND json_extract(value,'$.phone')=?").bind(c.env.ADMIN_EMAIL, now, action.phone),
      audit(c, "WEB_TEST_LINKS_REVOKED", TEST_PHONE_ENTITY, action.phone, { reason: action.reason }, now),
    ]);
    return c.json({ ok: true });
  });

  app.post("/api/seedexpress-test-controls/reset", async (c) => {
    const action = await numberAction(c);
    if (action instanceof Response) return action;
    if (!(await designated(c, action.phone))) return c.json({ error: "NOT_A_TEST_NUMBER" }, 409);
    // A marker only. The eligibility query applies it to test-link orders of this number and to nothing else.
    await audit(c, RESET_ACTION, TEST_PHONE_ENTITY, action.phone, { reason: action.reason }, new Date().toISOString()).run();
    return c.json({ ok: true });
  });

  app.post("/api/seedexpress-test-controls/orders/:action{cancel|archive}", async (c) => {
    if (!helpers.validCsrf(c as never)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    const input = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const orderNumber = typeof input?.orderNumber === "string" ? input.orderNumber : "";
    if (!orderNumber || input?.confirmation !== orderNumber) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
    const reason = reasonOf(input?.reason);
    if (!reason) return c.json({ error: "REASON_REQUIRED" }, 400);
    const db = c.env.DB;
    const order = await db.prepare(`SELECT o.id,${isTestOrderSql("o.id")} AS web_test FROM orders o WHERE o.order_number=?`).bind(orderNumber).first<{ id: string; web_test: number }>();
    if (!order) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
    if (!Number(order.web_test)) return c.json({ error: "NOT_A_TEST_ORDER" }, 409);
    const cancel = c.req.param("action") === "cancel";
    const now = new Date().toISOString();
    const unpaid = "payment_status<>'PAID' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND (p.review_state IN ('REVIEW','APPROVED') OR p.approved_at IS NOT NULL OR p.approved_amount IS NOT NULL))";
    // A COD order keeps its state (its own triggers govern that), so it can only be archived.
    const update = cancel
      ? db.prepare(`UPDATE orders SET state='CANCELLED',cancelled_at=?,cancelled_by=?,cancellation_reason=?,updated_at=? WHERE id=? AND archived_at IS NULL AND state IN ('DETAILS_COMPLETED','PAYMENT_REJECTED') AND ${unpaid}`).bind(now, c.env.ADMIN_EMAIL, reason, now, order.id)
      : db.prepare(`UPDATE orders SET archived_at=?,archived_by=?,archive_reason=?,updated_at=? WHERE id=? AND archived_at IS NULL AND state IN ('DETAILS_COMPLETED','PAYMENT_REJECTED','CANCELLED','COD_PENDING') AND ${unpaid}`).bind(now, c.env.ADMIN_EMAIL, reason, now, order.id);
    const column = cancel ? "cancelled_at" : "archived_at";
    const auditId = crypto.randomUUID();
    await db.batch([
      update,
      db.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,'ADMIN',?,'ORDER',id,?,?,? FROM orders WHERE id=? AND ${column}=?`)
        .bind(auditId, cancel ? "ORDER_CANCELLED" : "ORDER_ARCHIVED", c.env.ADMIN_EMAIL, crypto.randomUUID(), JSON.stringify({ orderNumber, reason, testOrder: true, financialHistoryPreserved: true }), now, order.id, now),
    ]);
    if (!(await db.prepare("SELECT 1 FROM audit_log WHERE id=?").bind(auditId).first())) return c.json({ error: cancel ? "ORDER_NOT_ELIGIBLE_FOR_CANCELLATION" : "ORDER_NOT_ELIGIBLE_FOR_ARCHIVE" }, 409);
    return c.json({ ok: true, orderNumber });
  });
}

function pageHtml(csrfToken: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SeedExpress Test Controls | Get Free Seeds</title><style>:root{color-scheme:light}body{font:15px system-ui;max-width:980px;margin:2rem auto;padding:0 1rem;color:#172018}.card{border:1px solid #ccd5cc;border-radius:10px;padding:1rem;margin:1rem 0;background:#f4f7f4}h2{font-size:1.05rem;margin:0 0 .6rem}label{display:block;margin:.6rem 0}input,select{font:inherit;padding:.45rem;box-sizing:border-box;width:100%;max-width:28rem}button{font:inherit;padding:.45rem .8rem;margin:.2rem .2rem .2rem 0;border-radius:6px;border:1px solid #245b38;background:#fff;color:#245b38;cursor:pointer}button.primary{background:#245b38;color:#fff}table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:.3rem;border-top:1px solid #ccd5cc;vertical-align:top}.muted{color:#566056}.ok{color:#245b38}.error{color:#a40019}#link{word-break:break-all;background:#fff;border:1px dashed #245b38;padding:.6rem}@media(max-width:600px){table{display:block;overflow-x:auto}}</style></head><body>
<nav><a href="/">Admin home</a> | <a href="/orders">Orders</a> | <a href="/seedexpress-content">SeedExpress Content</a></nav>
<h1>SeedExpress Test Controls</h1>
<p class="muted">For testing the SeedExpress website with your own designated numbers. Test orders are marked TEST / DO NOT SHIP, cannot be packed, dispatched or labelled, and send nothing to Meta or WhatsApp. A reset affects only test orders of that number.</p>
<p id="rule" data-testid="rule">Loading...</p>
<div class="card"><h2>1. Number and reason</h2>
<label>Contact number (03XXXXXXXXX)<input id="phone" inputmode="tel" autocomplete="off"></label>
<label>Type the same number again to confirm<input id="confirmation" inputmode="tel" autocomplete="off"></label>
<label>Reason (recorded in the audit log)<input id="reason" maxlength="300" autocomplete="off"></label>
<h2>2. Action</h2>
<button type="button" data-action="numbers">Add as test number</button>
<button type="button" data-action="reset">Reset 15-day eligibility</button>
<button type="button" data-action="links/revoke">Revoke its test links</button>
<button type="button" data-action="numbers/remove">Remove test number</button>
<h2 style="margin-top:1rem">3. Test link</h2>
<label>Valid for<select id="hours"><option value="2">2 hours</option><option value="24" selected>24 hours</option><option value="72">72 hours</option></select></label>
<label><input type="checkbox" id="advance" style="width:auto"> Also allow JazzCash / Easypaisa on this link (advance stays closed for the public; a test payment is a real payment)</label>
<button type="button" class="primary" data-action="links">Create test link</button>
<p id="link" hidden data-testid="link"></p>
<p id="result" role="status" data-testid="result"></p></div>
<div id="numbers"></div>
<script>
const csrf=${JSON.stringify(csrfToken)};
const $=(id)=>document.getElementById(id);
const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=(v)=>v?new Date(v).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'})+' PKT':'';
function say(message,ok){$('result').textContent=message;$('result').className=ok?'ok':'error'}
async function send(path,payload){say('Working...',true);const r=await fetch('/api/seedexpress-test-controls/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)});const d=await r.json().catch(()=>({error:'Request failed'}));if(!r.ok){say(d.error,false);return null}say('Done.',true);await load();return d}
for(const b of document.querySelectorAll('[data-action]'))b.onclick=async()=>{const action=b.dataset.action;if(!confirm(b.textContent+' for '+$('phone').value+'?'))return;$('link').hidden=true;const payload={phone:$('phone').value,confirmation:$('confirmation').value,reason:$('reason').value};if(action==='links'){payload.hours=Number($('hours').value);payload.advance=$('advance').checked}const d=await send(action,payload);if(d&&d.url){$('link').textContent=d.url;$('link').hidden=false;say('Copy the link now. It is shown once. Expires '+when(d.expiresAt)+'.',true)}};
async function load(){const r=await fetch('/api/seedexpress-test-controls',{cache:'no-store'});const d=await r.json();if(!r.ok)return say('Could not load: '+d.error,false);
$('rule').textContent=d.rule&&d.rule.enabled?('Repeat-order rule: one order per number every '+d.rule.days+' days (unpaid checkout holds the number '+d.rule.holdMinutes+' minutes). Change it in SeedExpress Content.'):'Repeat-order rule is switched off. Switch it on in SeedExpress Content.';
$('numbers').innerHTML=d.numbers.length?d.numbers.map((n)=>'<div class="card"><h2>'+esc(n.phone)+'</h2><p>'+(n.nextEligibleAt?'Blocked until '+esc(when(n.nextEligibleAt)):'Can order now')+'. Active test links: '+n.activeLinks.length+(n.activeLinks.some((l)=>l.advance)?' (advance allowed)':'')+'</p>'
+(n.orders.length?'<table><tr><th>Test order</th><th>State</th><th>Placed</th><th></th></tr>'+n.orders.map((o)=>'<tr><td>'+esc(o.orderNumber)+'<br><strong>TEST / DO NOT SHIP</strong></td><td>'+esc(o.state)+(o.archivedAt?' (archived)':'')+'</td><td>'+esc(when(o.createdAt))+'</td><td>'+(o.archivedAt?'':(o.state==='DETAILS_COMPLETED'||o.state==='PAYMENT_REJECTED'?'<button type="button" data-order="'+esc(o.orderNumber)+'" data-do="cancel">Cancel</button>':'')+'<button type="button" data-order="'+esc(o.orderNumber)+'" data-do="archive">Archive</button>')+'</td></tr>').join('')+'</table>':'<p class="muted">No test orders yet.</p>')
+(n.history.length?'<details><summary>History</summary><table>'+n.history.map((h)=>'<tr><td>'+esc(when(h.at))+'</td><td>'+esc(h.action)+'</td><td>'+esc(h.reason)+'</td><td>'+esc(h.actor)+'</td></tr>').join('')+'</table></details>':'')+'</div>').join(''):'<p class="muted">No test numbers yet.</p>';
for(const b of $('numbers').querySelectorAll('[data-order]'))b.onclick=async()=>{const typed=prompt('Type '+b.dataset.order+' to '+b.dataset.do+' this test order.');if(typed===null)return;const reason=prompt('Reason (recorded in the audit log):');if(reason===null)return;await send('orders/'+b.dataset.do,{orderNumber:b.dataset.order,confirmation:typed,reason})}}
load();
</script></body></html>`;
}
