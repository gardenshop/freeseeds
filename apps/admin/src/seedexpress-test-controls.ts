/**
 * GFS-WEB-007: SeedExpress Test Controls.
 *
 * The only way an order becomes a SeedExpress test order: the operator designates a contact number here, and the order
 * is placed through a time-limited link issued here for that number. Every change needs the Admin session (global
 * middleware) and the CSRF token, and writes its audit row in the same batch. Nothing here deletes an order, a payment
 * or an audit row, changes a payment, or sends a message.
 *
 * GFS-WEB-008: the routine reset takes one value (mobile number, FS, TEST, VPL or RGL reference) and records the reason
 * itself. It works only for a designated number with no ordinary orders. An ordinary order leaves that protection only
 * through review/release, one order at a time, with its number typed back. The advanced actions are unchanged.
 *
 * GFS-WEB-009: the reset also accepts the release canaries placed before Test Controls existed (see CANARY_SQL), and
 * restores a removed registration for a number that has verified test orders.
 * GFS-WEB-021: one-click start reuses an existing designated contact, fails closed on any genuine order, and resets
 * eligibility with a fresh link. Manual reset and its historical canary contract stay available under Advanced.
 * GFS-WEB-032: one search for any number or reference with its orders and actions; the owner may authorize their own
 * number as a test contact although it has genuine orders; verified TEST orders can be cancelled. Cancelling and
 * resetting eligibility stay separate actions, and genuine orders are never cancelled or reset from here.
 */
import type { Context, Hono } from "hono";
import { normalizeContactNumber } from "@gfs/core";
import { PUBLIC_ARTICLE_SQL } from "../../../packages/core/src/tracking-allocation";
import { readPublished } from "../../web-intake/src/content";
import {
  activeLink, assertEligible, isOwnerContact, isReleasedOrderSql, isTestOrderSql, linkKey, nextEligibleAt, numberKey, releaseKey, RESET_ACTION, TEST_CONTACT_GENUINE_ORDERS_SQL, TEST_PHONE_ENTITY, tokenHash, type TestLink,
} from "../../web-intake/src/eligibility";

type Bindings = { DB: D1Database; ADMIN_EMAIL: string; DEPLOYMENT_STATE: string };
type App = { Bindings: Bindings };
type Ctx = Context<App>;
type Helpers = { validCsrf: (c: never) => boolean; issueCsrfToken: (c: never) => string };

const SITES: Record<string, string> = {
  PRODUCTION_INTEGRATION_READY: "https://free.hojaseeds.pk",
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
    AND NOT ${isReleasedOrderSql("o.id")}
    AND NOT EXISTS(SELECT 1 FROM cod_order_details held WHERE held.order_id=o.id AND held.test_hold<>0)
    AND NOT EXISTS(SELECT 1 FROM audit_log k WHERE k.entity_type='ORDER' AND k.entity_id=o.id AND k.action='ORDER_CLASSIFIED_TEST')
  LIMIT 1`;

/** The contact number the release canaries were placed with. Real customers have typed it too, so it is never evidence on its own. */
const CANARY_PHONE = "+923000000000";

/**
 * A release canary of GFS-WEB-005/006, on order alias `o`: a website order that the intake Worker itself created under
 * the do-not-ship hold, with the canary contact number, and that is still held, unreleased, unmessaged and without a
 * WhatsApp identity. Every condition is required. A name, a reference or a hold applied later proves nothing.
 */
const CANARY_SQL = `(o.state='COD_PENDING' AND o.payment_status='COD_PENDING'
    AND EXISTS(SELECT 1 FROM audit_log web WHERE web.id='web-order:'||o.id)
    AND EXISTS(SELECT 1 FROM audit_log born WHERE born.id='web-cod:'||o.id AND born.action='COD_ORDER_CONFIRMED' AND json_extract(born.metadata_json,'$.testHold')=1)
    AND EXISTS(SELECT 1 FROM cod_order_details held WHERE held.order_id=o.id AND held.test_hold<>0 AND held.status='COD_PENDING')
    AND NOT EXISTS(SELECT 1 FROM audit_log freed WHERE freed.entity_type='ORDER' AND freed.entity_id=o.id AND freed.action IN ('COD_TEST_HOLD_RELEASED','COD_TEST_HOLD_RELEASE_APPROVED'))
    AND NOT EXISTS(SELECT 1 FROM outbound_messages sent WHERE sent.order_id=o.id)
    AND EXISTS(SELECT 1 FROM customers cc WHERE cc.id=o.customer_id AND cc.normalized_contact_number='${CANARY_PHONE}'
      AND cc.wa_id IS NULL AND cc.bsuid IS NULL AND cc.whatsapp_number IS NULL AND cc.normalized_whatsapp_number IS NULL))`;
const VERIFIED_TEST_SQL = `(${isTestOrderSql("o.id")} OR ${CANARY_SQL})`;

/** Any recorded proof that order `o` is a test. A name, number or reference is never proof. */
const ANY_TEST_SQL = `(o.test_order<>0 OR ${isTestOrderSql("o.id")}
  -- cod_snapshot_immutable forbids ever setting the hold after creation, so a held COD order was created held.
  OR EXISTS(SELECT 1 FROM cod_order_details held WHERE held.order_id=o.id AND held.test_hold<>0)
  OR EXISTS(SELECT 1 FROM audit_log k WHERE k.entity_type='ORDER' AND k.entity_id=o.id AND k.action='ORDER_CLASSIFIED_TEST'))`;
/** Unpaid: nothing received, under review or approved. */
const UNPAID_SQL = `o.payment_status<>'PAID' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND (p.review_state IN ('REVIEW','APPROVED') OR p.approved_at IS NOT NULL OR p.approved_amount IS NOT NULL))`;
/** Unfulfilled: not packed or sent, and no postal number. */
const CANCELLABLE_STATES = ["DETAILS_COMPLETED", "PAYMENT_PENDING", "PAYMENT_REJECTED", "COD_PENDING"];
const MATCHES_PHONE_SQL = "(c.normalized_contact_number=?1 OR c.normalized_phone=?1 OR c.normalized_whatsapp_number=?1 OR c.wa_id=substr(?1,2))";

const siteOf = (state: string) => SITES[state] ?? STAGING_SITE;
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

type Query = { kind: "phone"; phone: string } | { kind: "order"; orderNumber: string } | { kind: "article"; article: string };

/** What the operator typed or pasted into the one reset field. */
function queryOf(value: unknown): Query | null {
  if (typeof value !== "string" || value.length > 64) return null;
  const text = value.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) & 15)).trim().toUpperCase();
  if (/^FS-\d{6}-\d{6}$/.test(text)) return { kind: "order", orderNumber: text };
  const reference = /^(?:FS|TEST)[-\s]*([0-9A-Z]{4})[-\s]*([0-9A-Z]{4})[-\s]*([0-9A-Z]{4})$/.exec(text);
  if (reference) return { kind: "order", orderNumber: `FS-${reference[1]}-${reference[2]}-${reference[3]}` };
  const compact = text.replace(/[\s().-]/g, "");
  if (/^(VPL|RGL)\d{8}$/.test(compact)) return { kind: "article", article: compact };
  const mobile = /^(?:0|\+92|0092|92)(3\d{9})$/.exec(compact);
  return mobile ? { kind: "phone", phone: `+92${mobile[1]}` } : null;
}

/** An ordinary website order may be released as an accidental test only while nothing has been paid, verified or shipped. */
const RELEASABLE_SQL = `EXISTS(SELECT 1 FROM audit_log web WHERE web.id='web-order:'||o.id)
    AND NOT ${isTestOrderSql("o.id")} AND NOT ${isReleasedOrderSql("o.id")}
    AND o.state IN ('DETAILS_COMPLETED','PAYMENT_REJECTED','CANCELLED','COD_PENDING') AND o.payment_status<>'PAID' AND o.financial_fulfillment_hold=0
    AND NOT EXISTS(SELECT 1 FROM cod_order_details c WHERE c.order_id=o.id AND c.status<>'COD_PENDING')
    AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND (p.review_state IN ('REVIEW','APPROVED') OR p.approved_at IS NOT NULL OR p.approved_amount IS NOT NULL))`;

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
        canStart: /^\+923\d{9}$/.test(phone) && (await isOwnerContact(db, phone) || !(await db.prepare(TEST_CONTACT_GENUINE_ORDERS_SQL).bind(phone).first())),
        activeLinks: active.map((h) => ({ advance: h.link.advance, expiresAt: h.link.expiresAt })),
        owner: await isOwnerContact(db, phone),
        nextEligibleAt: rule?.enabled ? await nextEligibleAt(db, rule, phone, "", true) : null,
      });
    }
    c.header("Cache-Control", "no-store");
    return c.json({ rule: rule ? { enabled: rule.enabled, days: rule.days, holdMinutes: rule.holdMinutes } : null, numbers });
  });

  app.post("/api/seedexpress-test-controls/numbers", async (c) => {
    const action = await numberAction(c);
    if (action instanceof Response) return action;
    // Authorizing the operator's own phone is a separate, explicit act: it is the only way past the genuine-order check.
    const owner = action.input.owner === true;
    if (!owner && await c.env.DB.prepare(GENUINE_ORDERS_SQL).bind(action.phone).first()) return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS" }, 409);
    if (await designated(c, action.phone) && (!owner || await isOwnerContact(c.env.DB, action.phone))) return c.json({ ok: true, alreadyDesignated: true });
    const now = new Date().toISOString();
    await c.env.DB.batch([
      put(c, numberKey(action.phone), { addedAt: now, ...(owner ? { owner: true } : {}) }, now),
      audit(c, owner ? "WEB_TEST_OWNER_CONTACT_AUTHORIZED" : "WEB_TEST_NUMBER_ADDED", TEST_PHONE_ENTITY, action.phone, { reason: action.reason }, now),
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
    if (!(await isOwnerContact(c.env.DB, action.phone)) && await c.env.DB.prepare(GENUINE_ORDERS_SQL).bind(action.phone).first()) return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS" }, 409);
    const token = newToken();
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
    return c.json({ ok: true, url: `${siteOf(c.env.DEPLOYMENT_STATE)}/#test=${token}`, expiresAt: link.expiresAt });
  });

  /** Orders that are not tests (of one number, or one order), for the operator's controlled review. */
  const reviewList = async (c: Ctx, where: string, value: string) => ((await c.env.DB.prepare(`SELECT o.order_number AS orderNumber,o.state,o.created_at AS createdAt,o.archived_at AS archivedAt,
      (SELECT ${PUBLIC_ARTICLE_SQL("t")} FROM tracking_references t WHERE t.order_id=o.id) AS tracking,(${RELEASABLE_SQL}) AS releasable
    FROM orders o JOIN customers c ON c.id=o.customer_id
    WHERE ${where} AND o.test_order=0 AND NOT ${isTestOrderSql("o.id")} AND NOT ${isReleasedOrderSql("o.id")} ORDER BY o.created_at DESC LIMIT 10`).bind(value).all<{ releasable: number }>()).results ?? [])
    .map((row) => ({ ...row, releasable: Number(row.releasable) === 1 }));

  app.post("/api/seedexpress-test-controls/reset-order", async (c) => {
    if (!helpers.validCsrf(c as never)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    c.header("Cache-Control", "no-store");
    const input = (await c.req.json().catch(() => null)) as { query?: unknown; startTest?: unknown } | null;
    try {
      const start = input?.startTest === true;
      let query = queryOf(input?.query);
      if (start) {
        if (input?.query === undefined) {
          const numbers = (await c.env.DB.prepare("SELECT substr(key,length('seedexpress_test:number:')+1) AS phone FROM configuration WHERE key LIKE 'seedexpress_test:number:%' LIMIT 2").all<{ phone: string }>()).results ?? [];
          if (numbers.length !== 1) return c.json({ error: numbers.length ? "TEST_NUMBER_AMBIGUOUS" : "NOT_A_TEST_NUMBER" }, 409);
          const phone = phoneOf(numbers[0]!.phone);
          if (!phone) return c.json({ error: "NOT_A_TEST_NUMBER" }, 409);
          query = { kind: "phone", phone };
        }
        if (query?.kind !== "phone") return c.json({ error: "QUERY_INVALID" }, 422);
        if (!(await designated(c, query.phone))) return c.json({ error: "NOT_A_TEST_NUMBER" }, 409);
      }
      if (!query) return c.json({ error: "QUERY_INVALID" }, 422);
      return await resetOrder(c, query, start);
    } catch {
      const reference = `R-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      // eslint-disable-next-line no-console
      console.error("[ERROR] SEEDEXPRESS_TEST_RESET_FAILED", reference);
      return c.json({ error: "SERVER_ERROR", reference }, 500);
    }
  });

  async function resetOrder(c: Ctx, query: Query, start = false): Promise<Response> {
    const db = c.env.DB;
    let phone: string, matchedOrder: string | null = null;
    if (query.kind === "phone") phone = query.phone;
    else {
      const where = query.kind === "order" ? "o.order_number=?" : `EXISTS(SELECT 1 FROM tracking_references a WHERE a.order_id=o.id AND ${PUBLIC_ARTICLE_SQL("a")}=?)`;
      const found = (await db.prepare(`SELECT o.id,o.order_number,c.normalized_contact_number AS phone,${VERIFIED_TEST_SQL} AS verified FROM orders o JOIN customers c ON c.id=o.customer_id WHERE ${where} LIMIT 2`)
        .bind(query.kind === "order" ? query.orderNumber : query.article).all<{ id: string; order_number: string; phone: string | null; verified: number }>()).results ?? [];
      if (found.length !== 1) return c.json({ error: found.length ? "REFERENCE_AMBIGUOUS" : "ORDER_NOT_FOUND" }, found.length ? 409 : 404);
      const order = found[0]!;
      if (!Number(order.verified)) return c.json({ error: "ORDER_IS_NOT_A_TEST", orders: await reviewList(c, "o.id=?", order.id) }, 409);
      if (!order.phone) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
      phone = order.phone; matchedOrder = order.order_number;
    }
    const owner = await isOwnerContact(db, phone);
    if (start && !owner && await db.prepare(TEST_CONTACT_GENUINE_ORDERS_SQL).bind(phone).first()) return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS" }, 409);
    const newest = await db.prepare(`SELECT o.order_number FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.normalized_contact_number=? AND ${VERIFIED_TEST_SQL} ORDER BY o.created_at DESC LIMIT 1`).bind(phone).first<{ order_number: string }>();
    matchedOrder ??= newest?.order_number ?? null;
    // The canary number is shared with other orders, which this reset neither reads as tests nor touches. Every other
    // number must be free of orders that are not tests.
    // An owner test contact keeps its genuine orders: the reset below only ever touches test orders.
    const shared = owner || (phone === CANARY_PHONE && newest !== null);
    if (!shared && await db.prepare(GENUINE_ORDERS_SQL).bind(phone).first()) {
      return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS", orders: await reviewList(c, "c.normalized_contact_number=?", phone) }, 409);
    }
    const registered = await designated(c, phone);
    if (!registered && !newest) return c.json({ error: "NOT_A_TEST_NUMBER" }, 409);
    const rule = (await readPublished(db))?.content.repeat;
    const previousNextEligibleAt = rule?.enabled ? await nextEligibleAt(db, rule, phone, "", true, Date.now(), owner) : null;
    const token = newToken(), hash = await tokenHash(token);
    const now = new Date().toISOString();
    const link: TestLink = { phone, advance: start, auto: true, expiresAt: new Date(Date.now() + 24 * 3_600_000).toISOString() };
    const reason = "ADMIN_TEST_RESET";
    const statements = [
      ...(start && !owner ? [db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM configuration WHERE key=?2) AND NOT EXISTS(${TEST_CONTACT_GENUINE_ORDERS_SQL}) THEN 1 ELSE json('WEB_INTAKE_ASSERTION_FAILED') END`).bind(phone, numberKey(phone))] : []),
      db.prepare(`INSERT OR IGNORE INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at)
        SELECT 'web-test:'||o.id,'WEB_SEEDEXPRESS_TEST_ORDER','ADMIN',?1,'ORDER',o.id,?2,json_object('reason','${reason}','classification','HISTORICAL_RELEASE_CANARY','evidence','created and still under the canary hold, canary contact number, no messages, no WhatsApp identity'),?3
        FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.normalized_contact_number=?4 AND ${CANARY_SQL}`).bind(c.env.ADMIN_EMAIL, crypto.randomUUID(), now, phone),
      // Only claims owned by this number's test orders.
      db.prepare(`DELETE FROM order_eligibility_locks WHERE order_id IN (SELECT o.id FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.normalized_contact_number=? AND ${ANY_TEST_SQL})`).bind(phone),
      ...(registered ? [] : [
        put(c, numberKey(phone), { addedAt: now }, now),
        audit(c, "WEB_TEST_NUMBER_ADDED", TEST_PHONE_ENTITY, phone, { reason, restoredFromTestOrder: matchedOrder }, now),
      ]),
      audit(c, RESET_ACTION, TEST_PHONE_ENTITY, phone, { reason, matchedBy: query.kind, matchedOrder, previousNextEligibleAt }, now),
      db.prepare("UPDATE configuration SET value=json_set(value,'$.revoked',json('true')),updated_by=?,updated_at=? WHERE key LIKE 'seedexpress_test:link:%' AND json_extract(value,'$.phone')=? AND json_extract(value,'$.auto')=1").bind(c.env.ADMIN_EMAIL, now, phone),
      put(c, linkKey(hash), link, now),
      audit(c, "WEB_TEST_LINK_CREATED", TEST_PHONE_ENTITY, phone, { reason, advance: link.advance, expiresAt: link.expiresAt }, now),
      // Last: if an order that is not a test still blocks the number, none of the above happens.
      ...(rule?.enabled ? [assertEligible(db, rule, phone, "", true, Date.now(), owner)] : []),
    ];
    try {
      await db.batch(statements);
    } catch (error) {
      if ((start || rule?.enabled) && /malformed JSON|WEB_INTAKE_ASSERTION_FAILED/i.test(String((error as Error)?.message ?? error))) {
        if (start) return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS" }, 409);
        return c.json({ error: "NUMBER_HAS_CUSTOMER_ORDERS", orders: await reviewList(c, "c.normalized_contact_number=?", phone) }, 409);
      }
      throw error;
    }
    return c.json({ ok: true, phone, matchedOrder, previousNextEligibleAt, url: `${siteOf(c.env.DEPLOYMENT_STATE)}/#test=${token}`, expiresAt: link.expiresAt });
  }

  app.post("/api/seedexpress-test-controls/review/release", async (c) => {
    if (!helpers.validCsrf(c as never)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    const input = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const orderNumber = typeof input?.orderNumber === "string" ? input.orderNumber : "";
    if (!orderNumber || input?.confirmation !== orderNumber) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
    const db = c.env.DB;
    const order = await db.prepare("SELECT id FROM orders WHERE order_number=?").bind(orderNumber).first<{ id: string }>();
    if (!order) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
    const id = releaseKey(order.id), now = new Date().toISOString();
    if (await db.prepare("SELECT 1 FROM audit_log WHERE id=?").bind(id).first()) return c.json({ ok: true, orderNumber });
    await db.batch([
      // The release row exists only if the order is still releasable inside this transaction; the archive follows it.
      db.prepare(`INSERT OR IGNORE INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at)
        SELECT ?,'WEB_TEST_ORDER_REVIEW_RELEASED','ADMIN',?,'ORDER',o.id,?,json_object('reason','ADMIN_TEST_REVIEW','orderNumber',o.order_number,'previousState',o.state,'financialHistoryPreserved',json('true')),? FROM orders o WHERE o.id=? AND ${RELEASABLE_SQL}`)
        .bind(id, c.env.ADMIN_EMAIL, crypto.randomUUID(), now, order.id),
      db.prepare("UPDATE orders SET archived_at=?,archived_by=?,archive_reason='ADMIN_TEST_REVIEW',updated_at=? WHERE id=? AND archived_at IS NULL AND EXISTS(SELECT 1 FROM audit_log WHERE id=?)").bind(now, c.env.ADMIN_EMAIL, now, order.id, id),
    ]);
    if (!(await db.prepare("SELECT 1 FROM audit_log WHERE id=?").bind(id).first())) return c.json({ error: "ORDER_NOT_RELEASABLE" }, 409);
    return c.json({ ok: true, orderNumber });
  });

  /** One search by mobile number or any order reference. A POST, so a number never appears in a URL or log. */
  app.post("/api/seedexpress-test-controls/search", async (c) => {
    if (!helpers.validCsrf(c as never)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    c.header("Cache-Control", "no-store");
    const query = queryOf(((await c.req.json().catch(() => null)) as { query?: unknown } | null)?.query);
    if (!query) return c.json({ error: "QUERY_INVALID" }, 422);
    const db = c.env.DB;
    const [where, value] = query.kind === "phone" ? [MATCHES_PHONE_SQL, query.phone]
      : query.kind === "order" ? ["o.order_number=?1", query.orderNumber]
        : [`EXISTS(SELECT 1 FROM tracking_references a WHERE a.order_id=o.id AND ${PUBLIC_ARTICLE_SQL("a")}=?1)`, query.article];
    const rows = (await db.prepare(`SELECT o.order_number AS orderNumber,o.state,o.payment_status AS paymentStatus,o.created_at AS createdAt,o.cancelled_at AS cancelledAt,o.archived_at AS archivedAt,
        o.financial_fulfillment_hold AS held,p.method,p.review_state AS reviewState,p.submitted_at AS submittedAt,cod.created_at AS codAt,c.normalized_contact_number AS phone,
        (SELECT ${PUBLIC_ARTICLE_SQL("t")} FROM tracking_references t WHERE t.order_id=o.id) AS tracking,
        EXISTS(SELECT 1 FROM tracking_references t WHERE t.order_id=o.id) AS allocated,
        EXISTS(SELECT 1 FROM audit_log WHERE id='web-order:'||o.id) AS web,
        ${isReleasedOrderSql("o.id")} AS released,${ANY_TEST_SQL} AS test,${isTestOrderSql("o.id")} AS webTest,
        EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id) AS receipt,
        (SELECT l.last_order_at FROM order_eligibility_locks l WHERE l.order_id=o.id LIMIT 1) AS lockedAt,
        (SELECT MAX(x.created_at) FROM audit_log x WHERE x.action='${RESET_ACTION}' AND x.entity_type='${TEST_PHONE_ENTITY}' AND x.entity_id=c.normalized_contact_number) AS resetAt
      FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN payments p ON p.order_id=o.id LEFT JOIN cod_order_details cod ON cod.order_id=o.id
      WHERE ${where} ORDER BY o.created_at DESC LIMIT 100`).bind(value).all<Record<string, string | number | null>>()).results ?? [];
    const rule = (await readPublished(db))?.content.repeat;
    const days = rule?.enabled ? rule.days : 0;
    const now = Date.now();
    const later = (from: string | number | null | undefined, ms: number) => from ? Date.parse(String(from)) + ms : 0;
    const orders = rows.map((row) => {
      const test = Number(row.test) === 1, released = Number(row.released) === 1, web = Number(row.web) === 1;
      const accepted = row.codAt ?? (row.reviewState !== "REJECTED" && Number(row.receipt) ? row.submittedAt ?? row.createdAt : null);
      const cleared = Number(row.webTest) === 1 && String(row.createdAt) <= String(row.resetAt ?? "");
      const until = Math.max(
        web && !released && !cleared && days ? later(accepted, days * 86_400_000) : 0,
        web && !released && !cleared && days && !accepted && row.state === "DETAILS_COMPLETED" && !row.cancelledAt && !row.archivedAt ? later(row.createdAt, rule!.holdMinutes * 60_000) : 0,
        // The 14-day address claim that WhatsApp and website checkouts share.
        later(row.lockedAt, 14 * 86_400_000),
      );
      const refusal = !test ? "Genuine customer order: use the Orders page and its policies."
        : row.cancelledAt || row.state === "CANCELLED" ? "Already cancelled."
          : row.archivedAt ? "Already archived."
            : row.paymentStatus === "PAID" || row.reviewState === "REVIEW" || row.reviewState === "APPROVED" ? "Payment received or under review."
              : !CANCELLABLE_STATES.includes(String(row.state)) ? "Order is " + String(row.state) + "; only unfulfilled orders can be cancelled."
                : Number(row.allocated) ? "A postal number is assigned to this order."
                  : Number(row.held) ? "WhatsApp test hold: cancel it from the Orders page." : null;
      return {
        orderNumber: row.orderNumber, reference: test && web ? String(row.orderNumber).replace(/^FS-/, "TEST-") : row.orderNumber, channel: web ? "Website" : "WhatsApp",
        tracking: row.tracking, method: row.codAt ? "COD" : row.method ?? "not chosen", paymentStatus: row.paymentStatus, state: row.state,
        cancelled: Boolean(row.cancelledAt), archived: Boolean(row.archivedAt), classification: test ? "TEST" : released ? "Released (your test)" : "Genuine",
        createdAt: row.createdAt, restrictedUntil: until > now ? new Date(until).toISOString() : null, canCancel: refusal === null, cancelBlockedBecause: refusal,
      };
    });
    const phone = query.kind === "phone" ? query.phone : /^\+923\d{9}$/.test(String(rows[0]?.phone ?? "")) ? String(rows[0]!.phone) : null;
    let contact = null;
    if (phone) {
      const [isDesignated, owner, genuine] = await Promise.all([designated(c, phone), isOwnerContact(db, phone), db.prepare(TEST_CONTACT_GENUINE_ORDERS_SQL).bind(phone).first()]);
      contact = {
        phone, designated: isDesignated, owner, hasGenuineOrders: Boolean(genuine), canTest: isDesignated && (owner || !genuine),
        nextEligibleAt: days ? await nextEligibleAt(db, rule!, phone, "", true) : null,
        testNextEligibleAt: days && isDesignated ? await nextEligibleAt(db, rule!, phone, "", true, now, owner) : null,
      };
    }
    return c.json({ contact, orders });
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
    const order = await db.prepare(`SELECT o.id,o.state,o.financial_fulfillment_hold AS held,${ANY_TEST_SQL} AS test,EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=o.id) AS cod FROM orders o WHERE o.order_number=?`)
      .bind(orderNumber).first<{ id: string; state: string; held: number; test: number; cod: number }>();
    if (!order) return c.json({ error: "ORDER_NOT_FOUND" }, 404);
    if (!Number(order.test)) return c.json({ error: "NOT_A_TEST_ORDER" }, 409);
    const cancel = c.req.param("action") === "cancel";
    const now = new Date().toISOString();
    const eligible = `cancelled_at IS NULL AND archived_at IS NULL AND state IN ('${CANCELLABLE_STATES.join("','")}')
      AND EXISTS(SELECT 1 FROM orders o WHERE o.id=orders.id AND ${UNPAID_SQL}) AND NOT EXISTS(SELECT 1 FROM tracking_references t WHERE t.order_id=orders.id)`;
    // A COD order's state is governed by its own triggers (a held test order may never change state), so it is closed
    // by the cancellation and archive fields, which the customer view and Admin lists read as closed.
    const update = !cancel
      ? db.prepare(`UPDATE orders SET archived_at=?,archived_by=?,archive_reason=?,updated_at=? WHERE id=? AND archived_at IS NULL AND state IN ('DETAILS_COMPLETED','PAYMENT_REJECTED','CANCELLED','COD_PENDING') AND EXISTS(SELECT 1 FROM orders o WHERE o.id=orders.id AND ${UNPAID_SQL})`).bind(now, c.env.ADMIN_EMAIL, reason, now, order.id)
      : Number(order.cod)
        ? db.prepare(`UPDATE orders SET cancelled_at=?1,cancelled_by=?2,cancellation_reason=?3,archived_at=?1,archived_by=?2,archive_reason='TEST_ORDER_CANCELLED',updated_at=?1 WHERE id=?4 AND ${eligible}`).bind(now, c.env.ADMIN_EMAIL, reason, order.id)
        : db.prepare(`UPDATE orders SET state='CANCELLED',cancelled_at=?,cancelled_by=?,cancellation_reason=?,updated_at=? WHERE id=? AND ${eligible}`).bind(now, c.env.ADMIN_EMAIL, reason, now, order.id);
    const column = cancel ? "cancelled_at" : "archived_at";
    const auditId = crypto.randomUUID();
    try {
      await db.batch([
        update,
        db.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,'ADMIN',?,'ORDER',id,?,?,? FROM orders WHERE id=? AND ${column}=?`)
        .bind(auditId, cancel ? "ORDER_CANCELLED" : "ORDER_ARCHIVED", c.env.ADMIN_EMAIL, crypto.randomUUID(), JSON.stringify({ orderNumber, reason, testOrder: true, previousState: order.state, financialHistoryPreserved: true }), now, order.id, now),
      ]);
    } catch {
      // A database guard refused; the whole batch is rolled back.
      return c.json({ error: cancel ? "ORDER_NOT_ELIGIBLE_FOR_CANCELLATION" : "ORDER_NOT_ELIGIBLE_FOR_ARCHIVE" }, 409);
    }
    if (!(await db.prepare("SELECT 1 FROM audit_log WHERE id=?").bind(auditId).first())) return c.json({ error: cancel ? "ORDER_NOT_ELIGIBLE_FOR_CANCELLATION" : "ORDER_NOT_ELIGIBLE_FOR_ARCHIVE" }, 409);
    return c.json({ ok: true, orderNumber });
  });
}

function pageHtml(csrfToken: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SeedExpress Test Controls | Get Free Seeds</title><style>:root{color-scheme:light}body{font:15px system-ui;max-width:980px;margin:2rem auto;padding:0 1rem;color:#172018}.card{border:1px solid #ccd5cc;border-radius:10px;padding:1rem;margin:1rem 0;background:#f4f7f4}h2{font-size:1.05rem;margin:0 0 .6rem}label{display:block;margin:.6rem 0}input,select{font:inherit;padding:.45rem;box-sizing:border-box;width:100%;max-width:28rem}button{font:inherit;padding:.45rem .8rem;margin:.2rem .2rem .2rem 0;border-radius:6px;border:1px solid #245b38;background:#fff;color:#245b38;cursor:pointer}button.primary{background:#245b38;color:#fff}table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:.3rem;border-top:1px solid #ccd5cc;vertical-align:top}.muted{color:#566056}.ok{color:#245b38}.error{color:#a40019}summary{cursor:pointer;margin:1rem 0}#query{display:block;margin:.5rem 0;font-size:1.05rem}#routine button.primary{padding:.6rem 1.4rem}a.button{display:inline-block;padding:.6rem 1.4rem;border-radius:6px;background:#245b38;color:#fff;text-decoration:none}a.button[hidden]{display:none}.review{background:#fff;border:1px solid #ccd5cc;border-radius:8px;padding:.6rem;margin:.6rem 0}#link{word-break:break-all;background:#fff;border:1px dashed #245b38;padding:.6rem}@media(max-width:600px){table{display:block;overflow-x:auto}}</style></head><body>
<nav><a href="/">Admin home</a> | <a href="/orders">Orders</a> | <a href="/seedexpress-content">SeedExpress Content</a></nav>
<h1>SeedExpress Test Controls</h1>
<div class="card" id="finder"><h2>Find an order or contact</h2>
<form id="search-form"><label for="search">Mobile number (03… or +923…), FS, TEST, VPL or RGL number</label><input id="search" autocomplete="off" data-testid="search"> <button type="submit" data-testid="search-button">Search</button></form>
<p id="found" role="status" data-testid="found"></p><div id="contact-actions" data-testid="contact-actions"></div><p id="new-link" hidden data-testid="new-link"></p><div id="results" data-testid="results"></div></div>
<div class="card" id="routine">
<button type="button" id="start" class="primary" data-testid="start">Start Test Checkout</button>
<div id="starts" data-testid="start-contacts"></div>
<p class="muted">Choose the payment method inside the checkout. Resets eligibility for the designated test contact and opens a fresh secure checkout link with that contact filled in automatically. All verified, enabled payment methods are available; any payment is real and still needs normal verification. Genuine customer orders are protected.</p>
<p id="outcome" role="status" data-testid="outcome"></p>
<p><a id="open" class="button" target="_blank" rel="noopener noreferrer" hidden data-testid="open">Open test checkout</a></p>
<div id="review" data-testid="review"></div>
<p class="muted">Works only for your test numbers. Test orders are never shipped and keep their history. The reset is recorded in the audit log automatically.</p></div>
<details id="advanced"><summary>Advanced: manual reset, test numbers and links</summary>
<div class="card"><h2>Reset a specific test contact or order</h2><form id="reset-form">
<label for="query"><strong>Contact number or order number</strong></label>
<input id="query" autocomplete="off" placeholder="03XXXXXXXXX, FS-..., TEST-..., VPL..., RGL..." data-testid="query">
<div><button type="submit" data-testid="reset">Reset Order</button></div>
</form></div>
<p id="rule" data-testid="rule">Loading...</p>
<div class="card"><h2>1. Number and reason</h2>
<label>Contact number (03XXXXXXXXX)<input id="phone" inputmode="tel" autocomplete="off"></label>
<label>Type the same number again to confirm<input id="confirmation" inputmode="tel" autocomplete="off"></label>
<label>Reason (recorded in the audit log)<input id="reason" maxlength="300" autocomplete="off"></label>
<h2>2. Action</h2>
<button type="button" data-action="numbers">Add as test number</button>
<button type="button" data-action="links/revoke">Revoke its test links</button>
<button type="button" data-action="numbers/remove">Remove test number</button>
<h2 style="margin-top:1rem">3. Test link</h2>
<label>Valid for<select id="hours"><option value="2">2 hours</option><option value="24" selected>24 hours</option><option value="72">72 hours</option></select></label>
<label><input type="checkbox" id="advance" style="width:auto"> Also allow JazzCash / Easypaisa on this link (advance stays closed for the public; a test payment is a real payment)</label>
<button type="button" data-action="links">Create test link</button>
<p id="link" hidden data-testid="link"></p>
<p id="result" role="status" data-testid="result"></p></div>
<div id="numbers"></div>
</details>
<script>
const csrf=${JSON.stringify(csrfToken)};
const $=(id)=>document.getElementById(id);
const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=(v)=>v?new Date(v).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'})+' PKT':'';
function say(message,ok){$('result').textContent=message;$('result').className=ok?'ok':'error'}
async function send(path,payload){say('Working...',true);const r=await fetch('/api/seedexpress-test-controls/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)});const d=await r.json().catch(()=>({error:'Request failed'}));if(!r.ok){say(d.error,false);return null}say('Done.',true);await load();return d}
for(const b of document.querySelectorAll('[data-action]'))b.onclick=async()=>{const action=b.dataset.action;if(!confirm(b.textContent+' for '+$('phone').value+'?'))return;$('link').hidden=true;const payload={phone:$('phone').value,confirmation:$('confirmation').value,reason:$('reason').value};if(action==='links'){payload.hours=Number($('hours').value);payload.advance=$('advance').checked}const d=await send(action,payload);if(d&&d.url){$('link').textContent=d.url;$('link').hidden=false;say('Copy the link now. It is shown once. Expires '+when(d.expiresAt)+'.',true)}};
async function load(){const r=await fetch('/api/seedexpress-test-controls',{cache:'no-store'});const d=await r.json();if(!r.ok)return say('Could not load: '+d.error,false);
$('start').hidden=d.numbers.length>1;$('start').disabled=d.numbers.length!==1||!d.numbers[0].canStart;
$('starts').innerHTML=d.numbers.length>1?'<p>Choose your designated test contact:</p>'+d.numbers.map((n)=>'<div class="review"><strong>'+esc(n.phone)+'</strong><br><button type="button" class="primary" data-start="'+esc(n.phone)+'"'+(n.canStart?'':' disabled')+'>Start Test Checkout</button>'+(n.canStart?'':'<p>Genuine customer records are protected. Checkout cannot start for this contact.</p>')+'</div>').join(''):d.numbers.length?(d.numbers[0].canStart?'':'<p>Genuine customer records are protected. Checkout cannot start for this contact.</p>'):'<p>No designated test contact is available. Check Advanced.</p>';
for(const b of $('starts').querySelectorAll('[data-start]'))b.onclick=()=>startCheckout(b,b.dataset.start);
$('rule').textContent=d.rule&&d.rule.enabled?('Repeat-order rule: one order per number every '+d.rule.days+' days (unpaid checkout holds the number '+d.rule.holdMinutes+' minutes). Change it in SeedExpress Content.'):'Repeat-order rule is switched off. Switch it on in SeedExpress Content.';
$('numbers').innerHTML=d.numbers.length?d.numbers.map((n)=>'<div class="card"><h2>'+esc(n.phone)+'</h2><p>'+(n.nextEligibleAt?'Blocked until '+esc(when(n.nextEligibleAt)):'Can order now')+'. Active test links: '+n.activeLinks.length+(n.activeLinks.some((l)=>l.advance)?' (advance allowed)':'')+'</p>'
+(n.orders.length?'<table><tr><th>Test order</th><th>State</th><th>Placed</th><th></th></tr>'+n.orders.map((o)=>'<tr><td>'+esc(o.orderNumber)+'<br><strong>TEST / DO NOT SHIP</strong></td><td>'+esc(o.state)+(o.archivedAt?' (archived)':'')+'</td><td>'+esc(when(o.createdAt))+'</td><td>'+(o.archivedAt?'':(o.state==='DETAILS_COMPLETED'||o.state==='PAYMENT_REJECTED'?'<button type="button" data-order="'+esc(o.orderNumber)+'" data-do="cancel">Cancel</button>':'')+'<button type="button" data-order="'+esc(o.orderNumber)+'" data-do="archive">Archive</button>')+'</td></tr>').join('')+'</table>':'<p class="muted">No test orders yet.</p>')
+(n.history.length?'<details><summary>History</summary><table>'+n.history.map((h)=>'<tr><td>'+esc(when(h.at))+'</td><td>'+esc(h.action)+'</td><td>'+esc(h.reason)+'</td><td>'+esc(h.actor)+'</td></tr>').join('')+'</table></details>':'')+'</div>').join(''):'<p class="muted">No test numbers yet.</p>';
for(const b of $('numbers').querySelectorAll('[data-order]'))b.onclick=async()=>{const typed=prompt('Type '+b.dataset.order+' to '+b.dataset.do+' this test order.');if(typed===null)return;const reason=prompt('Reason (recorded in the audit log):');if(reason===null)return;await send('orders/'+b.dataset.do,{orderNumber:b.dataset.order,confirmation:typed,reason})}}
const expired='Authorization expired. Reload this page to sign in again, then retry the test action.';
const problems={QUERY_INVALID:'Enter a mobile number (03XXXXXXXXX) or an order number (FS-, TEST-, VPL or RGL).',ORDER_NOT_FOUND:'Order not found. Check the number. Nothing was changed.',REFERENCE_AMBIGUOUS:'More than one order matches. Use the FS order number.',TEST_NUMBER_AMBIGUOUS:'More than one test contact is designated. Choose its Start Test Checkout button. Nothing was changed.',NOT_A_TEST_NUMBER:'This is not a designated test contact. Nothing was changed. Check the test numbers under Advanced.',ORDER_IS_NOT_A_TEST:'Genuine customer order protected. There is no record that this order was a test, so it was not reset.',NUMBER_HAS_CUSTOMER_ORDERS:'Genuine customer order protected. This number has an order that is not a test, so it was not reset.',CSRF_VALIDATION_FAILED:expired,ADMIN_ACCESS_REQUIRED:expired,ORDER_NOT_RELEASABLE:'This order cannot be released: it has been paid, verified, packed or shipped. Nothing was changed.',CONFIRMATION_REQUIRED:'The order number did not match. Nothing was changed.'};
function outcome(message,ok){$('outcome').textContent=message;$('outcome').className=ok?'ok':'error'}
async function signedOut(){try{return(await fetch('/api/seedexpress-test-controls',{redirect:'manual',cache:'no-store'})).type==='opaqueredirect'}catch{return false}}
async function call(path,payload){for(let attempt=1;;attempt++){const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
try{const r=await fetch('/api/seedexpress-test-controls/'+path,{method:'POST',signal:abort.signal,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)});return{ok:r.ok,status:r.status,ray:r.headers&&r.headers.get('cf-ray'),data:await r.json().catch(()=>({}))}}
catch{if(await signedOut())return{ok:false,status:401,data:{}};if(attempt===3)return{ok:false,status:0,data:{}};outcome('The connection dropped. Trying again ('+(attempt+1)+' of 3)...',true);await new Promise((go)=>setTimeout(go,attempt*1500))}
finally{clearTimeout(timer)}}}
function problem(res){if(problems[res.data.error])return problems[res.data.error];
if(res.status===0)return 'No response from Admin after 3 tries: the connection between this computer and Cloudflare dropped. Check the internet connection and retry the test action. It is safe to repeat.';
if(res.status===401||res.status===403)return expired;
if(res.status>=500)return 'Server error. Diagnostic reference: '+[res.data.reference||res.data.error||'HTTP '+res.status,res.ray].filter(Boolean).join(', ')+'. Retry the test action; if it repeats, send this reference.';
return 'Unexpected answer from Admin (HTTP '+res.status+(res.data.error?', '+res.data.error:'')+'). Nothing is shown as reset.'}
function review(orders){$('review').innerHTML=(orders||[]).map((o)=>'<div class="review"><strong>'+esc(o.orderNumber)+'</strong> '+esc(o.tracking||'')+'<br>'+esc(o.state)+(o.archivedAt?' (archived)':'')+', placed '+esc(when(o.createdAt))+'<br>'+(o.releasable?'If you placed this order yourself while testing, you can archive it as a test. An order from a real customer must stay as it is.<br><button type="button" data-release="'+esc(o.orderNumber)+'">This was my own test order</button>':'This order has been paid, verified or processed. It cannot be released here.')+'</div>').join('');
for(const b of $('review').querySelectorAll('[data-release]'))b.onclick=async()=>{const typed=prompt('This archives '+b.dataset.release+'. It will not be shipped, and its tracking number is not reused. Type the order number to confirm.');if(typed===null)return;const res=await call('review/release',{orderNumber:b.dataset.release,confirmation:typed.trim()});if(res.ok){$('review').textContent='';outcome(b.dataset.release+' is archived as your test. To keep testing with this number, add it once under Advanced, then press Reset Order.',true);load()}else outcome(problem(res),false)}}
async function startCheckout(button,phone){if(button.disabled)return;button.disabled=true;$('open').hidden=true;$('open').removeAttribute('href');review([]);outcome('Preparing a fresh test checkout...',true);
try{const res=await call('reset-order',{startTest:true,...(phone?{query:phone}:{})});if(!res.ok){outcome(problem(res),false);return}const url=new URL(res.data.url);if(url.protocol!=='https:'||!/^#test=[A-Za-z0-9_-]{43}$/.test(url.hash))throw new Error('Invalid test link');$('open').href=url.href;$('open').hidden=false;outcome('Test checkout ready. The authorized test contact will be filled automatically.',true);window.location.assign(url.href)}catch{outcome('The checkout could not be opened. Use Open test checkout if shown, or retry Start Test Checkout.',false)}finally{button.disabled=false}}
$('start').onclick=()=>startCheckout($('start'));
let lastQuery='';
function found(message,ok){$('found').textContent=message;$('found').className=ok?'ok':'error'}
function action(label,run,primary){const b=document.createElement('button');b.type='button';b.textContent=label;if(primary)b.className='primary';b.onclick=async()=>{b.disabled=true;try{await run(b)}finally{b.disabled=false}};return b}
async function search(){found('Searching...',true);$('results').textContent='';$('contact-actions').textContent='';
const res=await call('search',{query:lastQuery});if(!res.ok)return found(problem(res),false);const d=res.data,k=d.contact;
found(d.orders.length+' matching order(s).'+(k?' Public checkout: '+(k.nextEligibleAt?'restricted until '+when(k.nextEligibleAt):'can order now')+'.'+(k.designated?' Test checkout: '+(k.testNextEligibleAt?'restricted until '+when(k.testNextEligibleAt)+' (press Reset Test Eligibility)':'ready')+'.':''):''),true);
if(k){const box=$('contact-actions');
if(k.canTest){box.append(action('Start Test Checkout',(b)=>{b.disabled=false;return startCheckout(b,k.phone)},true),action('Generate New Test Link',async()=>{const r=await call('links',{phone:k.phone,confirmation:k.phone,reason:'New test link from search',hours:24,advance:true});if(!r.ok)return found(problem(r),false);$('new-link').textContent=r.data.url;$('new-link').hidden=false;found('Copy the link now; it is shown once. It expires '+when(r.data.expiresAt)+'.',true)}),
action('Reset Test Eligibility',async()=>{const r=await call('reset-order',{query:k.phone});if(!r.ok){found(problem(r),false);review(r.data.orders);return}await search();found('Test eligibility reset. Orders were not cancelled.',true)}))}
else{const why=document.createElement('p');why.className='muted';why.textContent='Test actions are off: '+(k.designated?'this test number has genuine orders.':'this is not one of your test numbers.')+' Genuine customer restrictions are never reset.';box.append(why);
box.append(action('This is my own phone: authorize it for testing',async()=>{const typed=prompt('Only for your own phone. Genuine orders stay untouched. Type the number again to authorize test checkout for it.');if(typed===null)return;const r=await call('numbers',{phone:k.phone,confirmation:typed,reason:'Owner test contact authorized',owner:true});if(!r.ok)return found(problem(r),false);await search();load()}))}}
if(!d.orders.length)return;const table=document.createElement('table');table.innerHTML='<tr><th>Order</th><th>Tracking</th><th>Payment</th><th>Status</th><th>Class</th><th>Created</th><th>Restriction</th><th>Actions</th></tr>';
for(const o of d.orders){const row=table.insertRow();row.innerHTML='<td>'+esc(o.reference)+'<br><span class="muted">'+esc(o.channel)+'</span></td><td>'+esc(o.tracking||'none')+'</td><td>'+esc(o.method)+'<br>'+esc(o.paymentStatus)+'</td><td>'+esc(o.state)+(o.cancelled?' (cancelled)':o.archived?' (archived)':'')+'</td><td><strong>'+esc(o.classification)+'</strong></td><td>'+esc(when(o.createdAt))+'</td><td>'+esc(o.restrictedUntil?'until '+when(o.restrictedUntil):'none')+'</td><td></td>';
const cell=row.cells[7],view=document.createElement('a');view.href='/orders?q='+encodeURIComponent(o.orderNumber);view.textContent='View Order';cell.append(view,document.createElement('br'));
const cancel=action('Cancel Order',async()=>{if(!confirm('Cancel test order '+o.reference+'? History is kept; eligibility is not reset.'))return;const r=await call('orders/cancel',{orderNumber:o.orderNumber,confirmation:o.orderNumber,reason:'Test order cancelled by owner'});if(!r.ok)return found(problem(r),false);await search();found(o.reference+' cancelled.',true)});cell.append(cancel);
if(!o.canCancel){cancel.disabled=true;cancel.title=o.cancelBlockedBecause;const why=document.createElement('small');why.className='muted';why.textContent=o.cancelBlockedBecause;cell.append(document.createElement('br'),why)}}
$('results').append(table)}
$('search-form').onsubmit=(e)=>{e.preventDefault();lastQuery=$('search').value;$('new-link').hidden=true;search()};
$('reset-form').onsubmit=async(e)=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;$('open').hidden=true;$('open').removeAttribute('href');review([]);outcome('Working...',true);const res=await call('reset-order',{query:$('query').value});button.disabled=false;
if(res.ok){outcome('Test eligibility reset successfully. Press Open test checkout and use '+res.data.phone.replace('+92','0')+' as the contact number'+(res.data.matchedOrder?' (last test order '+res.data.matchedOrder+')':'')+'.',true);$('open').href=res.data.url;$('open').hidden=false;load()}
else{outcome(problem(res),false);review(res.data.orders)}};
load();
</script></body></html>`;
}
