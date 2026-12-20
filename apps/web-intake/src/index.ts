/**
 * GFS-WEB-003: Admin-owned order intake for the SeedExpress website (source WEB_SEEDEXPRESS).
 *
 * A private Worker: no public route, reached only through a service binding, and every request is HMAC-signed.
 * It writes the same order, payment and COD rows the existing WhatsApp checkout writes, so packing, tracking
 * allocation, labels and COD settlement work unchanged. It needs no migration.
 *
 * It also serves the content published in Admin (content.ts). The offer version a customer accepts covers both the
 * canonical prices and the published content version, and both are recorded on the order.
 *
 * Invariants (see tests/web-intake.test.ts):
 * - A web customer row never carries wa_id, whatsapp_number, normalized_whatsapp_number or bsuid. Those columns are
 *   what messaging paths resolve a recipient from; the typed phone number is a contact number only.
 * - Nothing here writes outbox_jobs, outbound_messages, whatsapp_* tables, leads, capi_events or meta_attribution.
 * - Prices come from D1 at request time. The caller's amount is only compared, never used.
 * - Idempotency is the primary key of one audit_log row, written in the same batch as the order.
 */
import {
  allocateOrderIdentity,
  customerTransactionReferenceHash,
  isPaymentMethodComplete,
  isPaymentMethodLocaleComplete,
  normalizeContactNumber,
  normalizePaymentMethodRow,
  quoteOrder,
} from "@gfs/core";
import { allocateTrackingReference, autoAllocateTrackingReference, ARTICLE_SERIES_START, PUBLIC_ARTICLE_SQL, TRACKING_ELIGIBILITY_SQL } from "../../../packages/core/src/tracking-allocation";
import { imageKey, imageMime, readPublished, type RepeatRule } from "./content";
import { processMetaEvents, type MetaEnv } from "./meta";
import { activeLink, assertEligible, HOLD_ACTION, isOwnerContact, isTestOrderSql, nextEligibleAt, TEST_CONTACT_GENUINE_ORDERS_SQL, testAdvanceAllowed, testOrderKey, tokenHash, TOKEN_PATTERN, unpaidWebReservedAtSql } from "./eligibility";

export type Env = MetaEnv & {
  DB: D1Database;
  RECEIPTS: R2Bucket;
  INTAKE_KEY?: string;
  WEB_INTAKE_ENABLED?: string;
  WEB_ADVANCE_ENABLED?: string;
  /** Comma-separated wallets open to the public. Unset: every verified one. Admin test links are not limited. */
  WEB_ADVANCE_METHODS?: string;
  /** Release canaries only: COD orders are created under Admin's existing do-not-ship hold. */
  WEB_COD_TEST_HOLD?: string;
};

const PRODUCT_CODE = "FREE_5_PACK_VEGETABLE_SEEDS";
const FERTILIZER_CODE = "MICRO_NUTRIENTS_FERTILIZER";
const PROVINCES: Record<string, string> = {
  punjab: "Punjab", sindh: "Sindh", kpk: "KPK", islamabad: "Islamabad",
  ajk: "AJK", gb: "Gilgit Baltistan", balochistan: "Balochistan",
};
const METHODS = ["JAZZCASH", "EASYPAISA", "BANK_TRANSFER"];
const HOUSEHOLD_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_JSON = 8 * 1024;
const MAX_RECEIPT = 5 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class Refusal extends Error {
  constructor(readonly status: number, readonly code: string, readonly nextEligibleAt?: string) { super(code); }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (value: string | ArrayBuffer) =>
  hex(await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : value));

/** The string both sides sign. Receipt metadata travels in the query string, so it is covered by the signature. */
export async function signRequest(key: string, ts: number, method: string, pathAndQuery: string, body: ArrayBuffer): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${ts}\n${method}\n${pathAndQuery}\n${await sha256(body)}`)));
}

async function authenticate(request: Request, env: Env, url: URL, body: ArrayBuffer): Promise<void> {
  const key = env.INTAKE_KEY ?? "";
  if (key.length < 32) throw new Refusal(503, "INTAKE_NOT_CONFIGURED");
  const match = /^(\d{10})\.([0-9a-f]{64})$/.exec(request.headers.get("x-gfs-intake") ?? "");
  if (!match || Math.abs(Date.now() / 1000 - Number(match[1])) > 300) throw new Refusal(401, "UNAUTHORIZED");
  const expected = await signRequest(key, Number(match[1]), request.method, url.pathname + url.search, body);
  let diff = 0;
  for (let i = 0; i < 64; i += 1) diff |= expected.charCodeAt(i) ^ match[2].charCodeAt(i);
  if (diff !== 0) throw new Refusal(401, "UNAUTHORIZED");
}

async function readBounded(request: Request, max: number): Promise<ArrayBuffer> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > max) throw new Refusal(413, "TOO_LARGE");
  const body = await request.arrayBuffer();
  if (body.byteLength > max) throw new Refusal(413, "TOO_LARGE");
  return body;
}

function parseObject(body: ArrayBuffer, keys: readonly string[]): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(body)); } catch { throw new Refusal(422, "INVALID_INPUT"); }
  return exactObject(value, keys);
}

function exactObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Refusal(422, "INVALID_INPUT");
  const found = Object.keys(value);
  if (found.some((k) => /wa_?id|whats_?app|bsuid/i.test(k))) throw new Refusal(422, "WHATSAPP_FIELD_FORBIDDEN");
  if (found.length !== keys.length || keys.some((k) => !Object.hasOwn(value, k))) throw new Refusal(422, "INVALID_INPUT");
  return value as Record<string, unknown>;
}

type Shipping = { name: string; contact: string; city: string; address: string; landmark: string };

function parseShipping(value: unknown): Shipping {
  const data = exactObject(value, ["name", "phone", "city", "address", "landmark"]);
  const text = (name: string, min: number, max: number) => {
    const raw = data[name];
    if (typeof raw !== "string") throw new Refusal(422, "INVALID_SHIPPING");
    const clean = raw.normalize("NFC").trim();
    if (clean.length < min || clean.length > max || /[\p{Cc}‪-‮⁦-⁩]/u.test(clean)) throw new Refusal(422, "INVALID_SHIPPING");
    return clean;
  };
  const phone = data.phone;
  if (typeof phone !== "string" || !/^\+923\d{9}$/.test(phone)) throw new Refusal(422, "INVALID_SHIPPING");
  // Stored in the same local form as existing orders, so Admin search, labels and COD matching see one format.
  return { name: text("name", 2, 120), contact: `0${phone.slice(3)}`, city: text("city", 2, 100), address: text("address", 5, 500), landmark: text("landmark", 2, 160) };
}

async function catalog(env: Env, testAdvance = false) {
  const [rates, products, cod] = await Promise.all([
    env.DB.prepare("SELECT province,delivery_fee_pkr FROM province_delivery_rates WHERE enabled=1").all<{ province: string; delivery_fee_pkr: number }>(),
    env.DB.prepare("SELECT code,price_pkr FROM products WHERE enabled=1 AND code IN (?,?)").bind(PRODUCT_CODE, FERTILIZER_CODE).all<{ code: string; price_pkr: number }>(),
    env.DB.prepare("SELECT enabled,fee_pkr FROM cod_configuration WHERE id='default'").first<{ enabled: number; fee_pkr: number }>(),
  ]);
  const price = (code: string) => (products.results ?? []).find((p) => p.code === code)?.price_pkr;
  const seeds = price(PRODUCT_CODE), fertilizer = price(FERTILIZER_CODE);
  if (seeds === undefined || fertilizer === undefined || !cod) throw new Refusal(503, "CATALOG_UNAVAILABLE");
  const delivery: Record<string, number> = {};
  for (const [key, name] of Object.entries(PROVINCES)) {
    const rate = (rates.results ?? []).find((r) => r.province === name);
    if (rate) delivery[key] = Number(rate.delivery_fee_pkr);
  }
  const tariff = { delivery, seeds: Number(seeds), fertilizer: Number(fertilizer), cod: Number(cod.fee_pkr) };
  // Without verifiable published content there is no offer a customer could accept.
  const published = await readPublished(env.DB);
  if (!published) throw new Refusal(503, "CONTENT_UNAVAILABLE");
  const offerVersion = (await sha256(JSON.stringify([tariff, published.version]))).slice(0, 16);
  const methods = env.WEB_ADVANCE_ENABLED === "true" || testAdvance
    ? (await verifiedMethods(env)).filter((m) => testAdvance || publicMethod(env, m.method)).map((m) => ({ id: m.method, displayName: m.displayName })) : [];
  return { offerVersion, tariff, codEnabled: Number(cod.enabled) === 1, advanceEnabled: methods.length > 0, methods, contentVersion: published.version, content: published.content };
}

/** A method is public only when the release allowlist names it; a missing or empty list exposes none. */
const publicMethod = (env: Env, method: string) => env.WEB_ADVANCE_ENABLED === "true"
  && (env.WEB_ADVANCE_METHODS ?? "").split(",").includes(method);

/** Website-only Bank enablement never changes the shared flag the WhatsApp selector reads. */
async function verifiedMethods(env: Env) {
  const rows = await env.DB.prepare(`SELECT pm.* FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.derivative_sha256=pm.qr_sha256
      AND qa.derivative_mime_type=pm.qr_mime_type AND qa.derivative_size_bytes=pm.qr_size_bytes
      AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1 AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND trim(qa.independent_evidence_ref)<>''
    WHERE (pm.enabled=1 OR EXISTS(SELECT 1 FROM website_payment_approvals w WHERE w.method=pm.method AND w.destination=json_array(pm.recipient_name,pm.till_id,pm.qr_r2_key,pm.qr_sha256))) AND pm.qr_owner_verified=1 ORDER BY pm.sort_order,pm.method`).all<Record<string, unknown>>();
  // Effective enablement is local to this website reader, not the shared/core payment configuration.
  return (rows.results ?? []).map((row) => normalizePaymentMethodRow({ ...row, enabled: 1 }))
    .filter((m) => m.qrOwnerVerified && isPaymentMethodComplete(m) && isPaymentMethodLocaleComplete(m, "en") && isPaymentMethodLocaleComplete(m, "ur"));
}

/**
 * `tracking` is the order's one article number: VPL once COD is confirmed, RGL only once an advance payment is verified.
 * It is allocated, not dispatched. `verified` and `rejected` describe an advance payment after Admin's decision.
 */
type OrderView = { orderNumber: string; state: "COD_CONFIRMED" | "AWAITING_PAYMENT" | "RECEIPT_REVIEW" | "CLOSED"; total: number; contact?: string; test?: true; method?: string; tracking?: string; verified?: true; rejected?: true; dispatched?: true;
  /** For the customer's own session only: the website never returns these through a status link. */
  fertilizer?: boolean; delivery?: { address: string; city: string; landmark: string }; nextEligibleAt?: string; canReorder?: true };

/** Enough for a customer to recognise their own number, and nothing more. */
const maskContact = (value: string | null) => value && /^03\d{9}$/.test(value) ? { contact: `03••••••${value.slice(-3)}` } : {};

const requestKey = (ref: string) => `web-request:seedexpress:${ref}`;

async function findRequest(env: Env, ref: string): Promise<{ orderId: string; fingerprint: string } | null> {
  const row = await env.DB.prepare("SELECT entity_id,metadata_json FROM audit_log WHERE id=? AND action='WEB_SEEDEXPRESS_REQUEST'").bind(requestKey(ref)).first<{ entity_id: string; metadata_json: string }>();
  return row ? { orderId: row.entity_id, fingerprint: String((JSON.parse(row.metadata_json) as { fingerprint?: string }).fingerprint) } : null;
}

const householdKey = (address: string, city: string) => sha256(`${address.toLowerCase()}|${city.toLowerCase()}`);

/** When the address may order again: 14 days for an accepted order, the hold time for an unpaid website one. */
async function householdBlockedUntil(env: Env, key: string, holdMs: number): Promise<number> {
  const row = await env.DB.prepare(`SELECT l.last_order_at AS claimed,${unpaidWebReservedAtSql("l.order_id")} AS held FROM order_eligibility_locks l WHERE l.household_key=?`).bind(key).first<{ claimed: string; held: string | null }>();
  if (!row) return 0;
  const until = row.held ? Date.parse(row.held) + holdMs : Date.parse(row.claimed) + HOUSEHOLD_WINDOW_MS;
  return until > Date.now() ? until : 0;
}

/** The later of the phone rule and the address rule, or null when a new order is allowed now. Names no order. */
async function blockedUntil(env: Env, rule: RepeatRule | null, phone: string, household: string | null, testOnly = false): Promise<string | null> {
  const phoneUntil = rule ? await nextEligibleAt(env.DB, rule, phone, "", true, Date.now(), testOnly) : null;
  const until = Math.max(phoneUntil ? Date.parse(phoneUntil) : 0, household ? await householdBlockedUntil(env, household, (rule?.holdMinutes ?? 120) * 60_000) : 0);
  return until ? new Date(until).toISOString() : null;
}

async function eligibility(env: Env, body: ArrayBuffer): Promise<Response> {
  const data = parseObject(body, ["phone", "address", "city", "testToken"]);
  const { phone, address, city } = data;
  if (typeof phone !== "string" || !/^\+923[0-9]{9}$/.test(phone) || typeof address !== "string" || !address || typeof city !== "string" || !city) throw new Refusal(422, "INVALID_INPUT");
  const current = await catalog(env);
  // Refused here exactly as at confirmation: a test checkout is never allowed to continue as an ordinary one.
  const test = data.testToken === "" ? null : typeof data.testToken === "string" && TOKEN_PATTERN.test(data.testToken) ? await activeLink(env.DB, await tokenHash(data.testToken)) : null;
  if (data.testToken !== "" && test?.phone !== phone) throw new Refusal(403, "TEST_LINK_INVALID");
  const rule = current.content.repeat?.enabled ? current.content.repeat : null;
  // A test order takes no address claim, exactly as at confirmation.
  const until = await blockedUntil(env, rule, phone, test ? null : await householdKey(address.trim(), city.trim()), test !== null && await isOwnerContact(env.DB, phone));
  return json(until ? { blockedUntil: until } : {});
}

async function view(env: Env, orderId: string): Promise<OrderView> {
  const row = await env.DB.prepare(`SELECT o.order_number,o.state,o.payment_status,o.total_payable,o.cancelled_at,o.archived_at,p.method,p.review_state,cod.quoted_total_pkr,t.prefix,t.sequence,${PUBLIC_ARTICLE_SQL("t")} AS article,
      o.fertilizer_selected,c.delivery_address,c.city,c.nearby_place,c.contact_number,(${isTestOrderSql("o.id")} OR COALESCE(cod.test_hold,0)<>0) AS test
    FROM orders o JOIN customers c ON c.id=o.customer_id JOIN payments p ON p.order_id=o.id LEFT JOIN cod_order_details cod ON cod.order_id=o.id LEFT JOIN tracking_references t ON t.order_id=o.id WHERE o.id=?`).bind(orderId)
    .first<{ order_number: string; state: string; payment_status: string; total_payable: number; cancelled_at: string | null; archived_at: string | null; method: string | null; review_state: string; quoted_total_pkr: number | null; prefix: string | null; sequence: number | null; article: string | null; contact_number: string | null; test: number; fertilizer_selected: number; delivery_address: string | null; city: string | null; nearby_place: string | null }>();
  if (!row) throw new Refusal(503, "ORDER_INCONSISTENT");
  const dispatched = ["DISPATCHED", "DELIVERED", "COLLECTION_PENDING"].includes(row.state) || (row.quoted_total_pkr !== null && row.state === "PAID");
  const about = { ...maskContact(row.contact_number), ...(Number(row.test) ? { test: true as const } : {}), ...(dispatched ? { dispatched: true as const } : {}),
    fertilizer: Boolean(row.fertilizer_selected), delivery: { address: row.delivery_address ?? "", city: row.city ?? "", landmark: row.nearby_place ?? "" } };
  const closed = Boolean(row.cancelled_at || row.archived_at) || row.state === "CANCELLED" || row.state === "EXPIRED";
  const tracking = (prefix: string) => !Number(row.test) && !closed && row.article && row.prefix === prefix && Number(row.sequence) >= ARTICLE_SERIES_START ? { tracking: row.article } : {};
  if (row.quoted_total_pkr !== null) return { orderNumber: row.order_number, state: closed ? "CLOSED" : "COD_CONFIRMED", total: Number(row.quoted_total_pkr), ...about, ...tracking("VPL") };
  const state = closed ? "CLOSED" : row.state === "DETAILS_COMPLETED" && row.review_state === "PENDING" ? "AWAITING_PAYMENT" : "RECEIPT_REVIEW";
  const verified = !closed && row.payment_status === "PAID" && row.review_state === "APPROVED";
  return {
    orderNumber: row.order_number, state, total: Number(row.total_payable), ...about, ...(row.method ? { method: row.method } : {}),
    ...(verified ? { verified: true as const, ...tracking("RGL") } : {}),
    ...(!closed && row.state === "PAYMENT_REJECTED" ? { rejected: true as const } : {}),
  };
}

/**
 * The view a customer is answered with. A confirmed COD order or verified advance order that has no number yet gets
 * one here, from the allocator fulfillment uses; the minute job and every later status read retry a failed attempt.
 * Test orders, including held release canaries, never invoke the allocator or expose historical allocations.
 */
async function answer(env: Env, orderId: string): Promise<OrderView> {
  const before = await view(env, orderId);
  if (before.test || before.tracking || (before.state !== "COD_CONFIRMED" && !before.verified)) return withEligibility(env, orderId, before);
  const actor = "web-seedexpress";
  const allocation = await autoAllocateTrackingReference(env.DB, orderId, actor);
  if (allocation.status === "NOT_ELIGIBLE" && before.state === "COD_CONFIRMED" && env.WEB_COD_TEST_HOLD === "true") {
    try {
      const held = await allocateTrackingReference(env.DB, { orderId, prefix: "VPL", actor: `${actor}:canary`, eligibilitySql: TRACKING_ELIGIBILITY_SQL.VPL.replace("cod.test_hold=0", "cod.test_hold=1") });
      if (held.status !== "ALLOCATED" && held.status !== "EXISTING") return before;
    } catch { return before; }
  } else if (allocation.status !== "ALLOCATED" && allocation.status !== "EXISTING") return before;
  return withEligibility(env, orderId, await view(env, orderId));
}

/** Tells the owner of an order when another one may be placed. A failure here only omits the answer. */
async function withEligibility(env: Env, orderId: string, order: OrderView): Promise<OrderView> {
  try {
    const current = await catalog(env);
    const row = await env.DB.prepare("SELECT c.normalized_contact_number AS phone,c.normalized_address_hash AS household FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?").bind(orderId).first<{ phone: string; household: string | null }>();
    if (!row?.phone) return order;
    const until = await blockedUntil(env, current.content.repeat?.enabled ? current.content.repeat : null, row.phone, order.test ? null : row.household, Boolean(order.test) && await isOwnerContact(env.DB, row.phone));
    return until ? { ...order, nextEligibleAt: until } : { ...order, canReorder: true };
  } catch { return order; }
}

/** Aborts the surrounding batch (which is one transaction) unless the condition holds. */
const assertInBatch = (db: D1Database, condition: string, ...args: unknown[]) =>
  db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('WEB_INTAKE_ASSERTION_FAILED') END`).bind(...args);

/** The statements that turn an unpaid DETAILS_COMPLETED order into a confirmed COD order, as the existing checkout does. */
function codStatements(env: Env, orderId: string, expectedTotal: number, now: string, test: boolean): D1PreparedStatement[] {
  const db = env.DB;
  // A test order is always created under the do-not-ship hold.
  const hold = test || env.WEB_COD_TEST_HOLD === "true" ? 1 : 0;
  return [
    db.prepare(`INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,status,created_at,updated_at)
      SELECT o.id,o.total_payable,cfg.fee_pkr,o.total_payable+cfg.fee_pkr,cfg.revision,cfg.collection_policy_hash,cfg.remittance_policy_hash,?,'COD_PENDING',?,?
      FROM orders o JOIN payments p ON p.order_id=o.id JOIN cod_configuration cfg ON cfg.id='default' AND cfg.enabled=1
      WHERE o.id=? AND o.state='DETAILS_COMPLETED' AND o.payment_status='PENDING' AND o.archived_at IS NULL AND o.cancelled_at IS NULL
        AND o.total_payable+cfg.fee_pkr=? AND p.expected_amount=o.total_payable
        AND p.method IS NULL AND p.review_state='PENDING' AND p.approved_amount IS NULL AND p.approved_by IS NULL AND p.approved_at IS NULL AND p.submitted_at IS NULL AND p.customer_transaction_reference IS NULL
        AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)
        AND NOT EXISTS(SELECT 1 FROM tracking_references t WHERE t.order_id=o.id)`).bind(hold, now, now, orderId, expectedTotal),
    assertInBatch(db, "EXISTS(SELECT 1 FROM cod_order_details WHERE order_id=? AND test_hold=? AND status='COD_PENDING')", orderId, hold),
    db.prepare("UPDATE orders SET state='COD_PENDING',payment_status='COD_PENDING',updated_at=? WHERE id=? AND state='DETAILS_COMPLETED'").bind(now, orderId),
    db.prepare("UPDATE payments SET review_state='COD_PENDING',updated_at=? WHERE order_id=? AND review_state='PENDING'").bind(now, orderId),
    assertInBatch(db, "EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.state='COD_PENDING' AND o.payment_status='COD_PENDING' AND p.review_state='COD_PENDING')", orderId),
    db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',order_id,?,json_object('orderId',order_id,'baseAmountPkr',base_amount_pkr,'codFeePkr',cod_fee_pkr,'totalPkr',quoted_total_pkr,'policyRevision',policy_revision,'admission','PUBLIC','testHold',test_hold,'consentSource','WEB_SEEDEXPRESS'),?
      FROM cod_order_details WHERE order_id=?`).bind(`web-cod:${orderId}`, `web:${orderId}`, now, orderId),
  ];
}

/** The published repeat-order rule, or null while it is switched off. */
async function repeatRule(env: Env) {
  const rule = (await readPublished(env.DB))?.content.repeat;
  return rule?.enabled ? rule : null;
}

/** The contact number of an order and whether it was created through a test link. */
async function orderIdentity(env: Env, orderId: string): Promise<{ phone: string; test: boolean; testOnly: boolean }> {
  const row = await env.DB.prepare(`SELECT c.normalized_contact_number AS phone,EXISTS(SELECT 1 FROM audit_log WHERE id=?2) AS test FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?1`)
    .bind(orderId, testOrderKey(orderId)).first<{ phone: string | null; test: number }>();
  if (!row?.phone) throw new Refusal(503, "ORDER_INCONSISTENT");
  const test = Number(row.test) === 1;
  return { phone: row.phone, test, testOnly: test && await isOwnerContact(env.DB, row.phone) };
}

async function refuseIfBlocked(env: Env, phone: string, orderId: string, reservations: boolean, testOnly: boolean) {
  const rule = await repeatRule(env);
  if (!rule) return;
  const until = await nextEligibleAt(env.DB, rule, phone, orderId, reservations, Date.now(), testOnly);
  if (until) throw new Refusal(409, "REPEAT_LIMIT", until);
}

async function createOrder(env: Env, body: ArrayBuffer): Promise<Response> {
  let testToken: unknown;
  try { testToken = (JSON.parse(new TextDecoder().decode(body)) as { testToken?: unknown } | null)?.testToken; } catch { throw new Refusal(422, "INVALID_INPUT"); }
  const data = parseObject(body, ["ref", "payment", "province", "fertilizer", "shipping", "offerVersion", "expectedTotal", "locale", "offerAccepted", "termsAccepted", ...(testToken === undefined ? [] : ["testToken"])]);
  if (testToken !== undefined && (typeof testToken !== "string" || !TOKEN_PATTERN.test(testToken))) throw new Refusal(403, "TEST_LINK_INVALID");
  const { ref, payment, province, fertilizer, offerVersion, expectedTotal, locale } = data;
  const shipping = parseShipping(data.shipping);
  if (typeof ref !== "string" || !UUID.test(ref) || (payment !== "cod" && payment !== "advance") || typeof province !== "string" || !Object.hasOwn(PROVINCES, province)
    || typeof fertilizer !== "boolean" || typeof offerVersion !== "string" || !Number.isSafeInteger(expectedTotal) || (locale !== "en" && locale !== "ur")) throw new Refusal(422, "INVALID_INPUT");
  if (data.offerAccepted !== true || data.termsAccepted !== true) throw new Refusal(422, "ACCEPTANCE_REQUIRED");

  const fingerprint = await sha256(JSON.stringify([payment, province, fertilizer, shipping, offerVersion, expectedTotal, locale, ...(testToken === undefined ? [] : [testToken])]));
  const replay = async (): Promise<Response | null> => {
    const found = await findRequest(env, ref);
    if (!found) return null;
    if (found.fingerprint !== fingerprint) throw new Refusal(409, "CONFLICT");
    return json(await answer(env, found.orderId));
  };
  // A committed order is returned even if intake was switched off or prices changed since.
  const existing = await replay();
  if (existing) return existing;

  if (env.WEB_INTAKE_ENABLED !== "true") throw new Refusal(503, "INTAKE_DISABLED");
  const phone = normalizeContactNumber(shipping.contact);
  if (!phone) throw new Refusal(422, "INVALID_SHIPPING");
  // Only a link issued in Admin, for this exact number, makes an order a test. Nothing the browser says does.
  let test: { link: string; advance: boolean } | null = null;
  let testOnly = false;
  if (typeof testToken === "string") {
    const hash = await tokenHash(testToken);
    const link = await activeLink(env.DB, hash);
    if (!link || link.phone !== phone) throw new Refusal(403, "TEST_LINK_INVALID");
    test = { link: hash, advance: link.advance };
    testOnly = await isOwnerContact(env.DB, phone);
  }
  const current = await catalog(env, test?.advance === true);
  if (payment === "advance" && !current.advanceEnabled) throw new Refusal(409, "ADVANCE_UNAVAILABLE");
  if (payment === "cod" && !current.codEnabled) throw new Refusal(409, "COD_UNAVAILABLE");
  if (current.offerVersion !== offerVersion) throw new Refusal(409, "OFFER_CHANGED");
  if (!current.content.active) throw new Refusal(409, "OFFER_INACTIVE");
  let quote;
  try { quote = await quoteOrder(env.DB, { productCode: PRODUCT_CODE, province: PROVINCES[province], fertilizerSelected: fertilizer }); }
  catch { throw new Refusal(409, "OFFER_CHANGED"); }
  const base = quote.totalPayablePkr;
  const payable = base + (payment === "cod" ? current.tariff.cod : 0);
  if (payable !== expectedTotal) throw new Refusal(409, "OFFER_CHANGED");

  const nowDate = new Date(), now = nowDate.toISOString();
  const orderId = `web-${(await sha256(requestKey(ref))).slice(0, 32)}`;
  const rule = current.content.repeat?.enabled ? current.content.repeat : null;
  if (rule) {
    const until = await nextEligibleAt(env.DB, rule, phone, orderId, true, Date.now(), testOnly);
    if (until) {
      const raced = await replay();
      if (raced) return raced;
      throw new Refusal(409, "REPEAT_LIMIT", until);
    }
  }
  const customerId = `${orderId}-customer`;
  // Same household key and table as the WhatsApp checkout: one claim per household per 14 days across both channels.
  const household = await householdKey(shipping.address, shipping.city);
  // GFS-WEB-021: an unpaid website order holds the address only as long as it holds the phone number.
  const holdMs = (current.content.repeat?.holdMinutes ?? 120) * 60_000;
  // A test order neither needs nor takes the household claim it would share with real customers.
  const claim = test ? { order_id: orderId } : await env.DB.prepare(`INSERT INTO order_eligibility_locks(household_key,order_id,order_number,last_order_at) VALUES(?,?,NULL,?)
      ON CONFLICT(household_key) DO UPDATE SET order_id=excluded.order_id,order_number=NULL,last_order_at=excluded.last_order_at
      WHERE order_eligibility_locks.last_order_at<=? OR (order_eligibility_locks.order_id=excluded.order_id AND NOT EXISTS(SELECT 1 FROM orders WHERE id=excluded.order_id))
        OR ${unpaidWebReservedAtSql("order_eligibility_locks.order_id")}<=?
      RETURNING order_id`).bind(household, orderId, now, new Date(nowDate.getTime() - HOUSEHOLD_WINDOW_MS).toISOString(), new Date(nowDate.getTime() - holdMs).toISOString()).first();
  if (!claim) {
    const raced = await replay();
    if (raced) return raced;
    const until = await householdBlockedUntil(env, household, holdMs);
    throw new Refusal(409, "HOUSEHOLD_LIMIT", until ? new Date(until).toISOString() : undefined);
  }

  const identity = await allocateOrderIdentity(env.DB, nowDate);
  const db = env.DB;
  const product = quote.items.find((i) => i.type === "PRODUCT");
  const extra = quote.items.find((i) => i.type === "FERTILIZER");
  const audit = (id: string, action: string, metadata: unknown) =>
    db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'CUSTOMER','ORDER',?,?,?,?)")
      .bind(id, action, orderId, `web:${orderId}`, JSON.stringify(metadata), now);
  try {
    await db.batch([
      // Evaluated inside the transaction, so of two simultaneous checkouts for one number only the first commits.
      ...(rule ? [assertEligible(db, rule, phone, orderId, true, Date.now(), testOnly)] : []),
      audit(requestKey(ref), "WEB_SEEDEXPRESS_REQUEST", { fingerprint }),
      ...(test ? [audit(testOrderKey(orderId), "WEB_SEEDEXPRESS_TEST_ORDER", { link: test.link })] : []),
      db.prepare(`INSERT INTO customers(id,wa_id,bsuid,bsuid_business_id,whatsapp_username,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at,normalized_contact_number,whatsapp_number,normalized_whatsapp_number)
        VALUES(?,NULL,NULL,NULL,NULL,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`)
        .bind(customerId, shipping.name, shipping.address, shipping.landmark, shipping.city, shipping.contact, phone, household, now, now, phone),
      db.prepare(`INSERT INTO orders(id,order_number,internal_sequence,internal_sequence_date,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,fertilizer_fee,total_payable,province,fertilizer_selected,state,payment_status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,1,?,?,?,?,?,?,'DETAILS_COMPLETED','PENDING',?,?)`)
        .bind(orderId, identity.orderNumber, identity.internalSequence, identity.internalSequenceDate, customerId, PRODUCT_CODE, product?.lineTotalPkr ?? 0, quote.deliveryPkr, extra?.lineTotalPkr ?? 0, base, quote.province, Number(fertilizer), now, now),
      ...quote.items.map((item) => db.prepare(`INSERT INTO order_items(id,order_id,product_id,item_type,product_code,description,quantity,unit_price_pkr,line_total_pkr,created_at)
        VALUES(?,?,(SELECT id FROM products WHERE code=?),?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), orderId, item.code, item.type, item.code, item.name, item.quantity, item.unitPricePkr, item.lineTotalPkr, now)),
      db.prepare("INSERT INTO payments(id,order_id,expected_amount,review_state,created_at,updated_at) VALUES(?,?,?,'PENDING',?,?)").bind(`${orderId}-payment`, orderId, base, now, now),
      audit(`web-order:${orderId}`, "WEB_SEEDEXPRESS_ORDER", { source: "WEB_SEEDEXPRESS", payment, locale, offerVersion, contentVersion: current.contentVersion, tariff: current.tariff, offerAccepted: true, termsAccepted: true }),
      db.prepare("UPDATE order_eligibility_locks SET order_number=? WHERE household_key=? AND order_id=?").bind(identity.orderNumber, household, orderId),
      ...(payment === "cod" ? codStatements(env, orderId, payable, now, test !== null) : []),
    ]);
  } catch (error) {
    const raced = await replay();
    if (raced) return raced;
    await db.prepare("DELETE FROM order_eligibility_locks WHERE household_key=? AND order_id=? AND NOT EXISTS(SELECT 1 FROM orders WHERE id=?)").bind(household, orderId, orderId).run();
    await refuseIfBlocked(env, phone, orderId, true, testOnly);
    throw error;
  }
  return json(await answer(env, orderId), 201);
}

async function switchToCod(env: Env, ref: string, body: ArrayBuffer): Promise<Response> {
  const data = parseObject(body, ["expectedTotal", "termsAccepted"]);
  if (!Number.isSafeInteger(data.expectedTotal) || data.termsAccepted !== true) throw new Refusal(422, "INVALID_INPUT");
  const found = await findRequest(env, ref);
  if (!found) throw new Refusal(404, "NOT_FOUND");
  const before = await view(env, found.orderId);
  if (before.state === "COD_CONFIRMED") {
    if (before.total !== data.expectedTotal) throw new Refusal(409, "OFFER_CHANGED");
    return json(await answer(env, found.orderId));
  }
  if (before.state !== "AWAITING_PAYMENT") throw new Refusal(409, "SWITCH_NOT_ALLOWED");
  if (env.WEB_INTAKE_ENABLED !== "true") throw new Refusal(503, "INTAKE_DISABLED");
  const current = await catalog(env);
  if (!current.codEnabled) throw new Refusal(409, "COD_UNAVAILABLE");
  if (before.total + current.tariff.cod !== data.expectedTotal) throw new Refusal(409, "OFFER_CHANGED");
  const owner = await orderIdentity(env, found.orderId);
  const rule = current.content.repeat?.enabled ? current.content.repeat : null;
  await refuseIfBlocked(env, owner.phone, found.orderId, false, owner.testOnly);
  try {
    await env.DB.batch([
      ...(rule ? [assertEligible(env.DB, rule, owner.phone, found.orderId, false, Date.now(), owner.testOnly)] : []),
      ...codStatements(env, found.orderId, Number(data.expectedTotal), new Date().toISOString(), owner.test),
    ]);
  } catch {
    const after = await view(env, found.orderId);
    if (after.state === "COD_CONFIRMED") return json(await answer(env, found.orderId));
    await refuseIfBlocked(env, owner.phone, found.orderId, false, owner.testOnly);
    throw new Refusal(409, "SWITCH_NOT_ALLOWED");
  }
  return json(await answer(env, found.orderId));
}

function receiptMime(bytes: Uint8Array): "image/png" | "image/jpeg" {
  if (bytes.length >= 45 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return "image/png";
  if (bytes.length >= 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  throw new Refusal(422, "INVALID_RECEIPT");
}

async function submitReceipt(env: Env, ref: string, url: URL, body: ArrayBuffer): Promise<Response> {
  const method = url.searchParams.get("method") ?? "";
  const tid = (url.searchParams.get("tid") ?? "").trim().toUpperCase();
  const amount = Number(url.searchParams.get("amount"));
  if (!METHODS.includes(method)) throw new Refusal(422, "INVALID_INPUT");
  if (!/^[A-Z0-9][A-Z0-9-]{2,63}$/.test(tid)) throw new Refusal(422, "INVALID_TID");
  const mime = receiptMime(new Uint8Array(body));
  const found = await findRequest(env, ref);
  if (!found) throw new Refusal(404, "NOT_FOUND");
  const orderId = found.orderId, paymentId = `${orderId}-payment`;
  const hash = await sha256(body);
  const objectKey = `receipts/web-seedexpress/${orderId}/${hash}`;

  const sameSubmission = async () => Boolean(await env.DB.prepare(`SELECT 1 FROM payment_receipts r JOIN payments p ON p.id=r.payment_id
      WHERE r.order_id=? AND r.sha256=? AND p.method=? AND p.customer_transaction_reference=?`).bind(orderId, hash, method, tid).first());
  if (await sameSubmission()) return json(await view(env, orderId));

  if (env.WEB_INTAKE_ENABLED !== "true" || (env.WEB_ADVANCE_ENABLED !== "true" && !(await testAdvanceAllowed(env.DB, orderId)))) throw new Refusal(503, "INTAKE_DISABLED");
  const before = await view(env, orderId);
  if (before.state !== "AWAITING_PAYMENT") throw new Refusal(409, before.state === "COD_CONFIRMED" ? "ORDER_IS_COD" : "RECEIPT_ALREADY_SUBMITTED");
  if (amount !== before.total) throw new Refusal(409, "AMOUNT_MISMATCH");
  if (!(await verifiedMethods(env)).some((m) => m.method === method) || (!publicMethod(env, method) && !(await testAdvanceAllowed(env.DB, orderId)))) throw new Refusal(409, "METHOD_UNAVAILABLE");
  const duplicate = () => env.DB.prepare(`SELECT 1 FROM payments WHERE order_id<>? AND method=? AND upper(replace(replace(replace(replace(replace(replace(trim(customer_transaction_reference),' ',''),char(9),''),char(10),''),char(11),''),char(12),''),char(13),''))=?`).bind(orderId, method, tid).first();
  if (await duplicate()) throw new Refusal(409, "DUPLICATE_TID");
  const owner = await orderIdentity(env, orderId);
  const rule = await repeatRule(env);
  await refuseIfBlocked(env, owner.phone, orderId, false, owner.testOnly);

  await env.RECEIPTS.put(objectKey, body, { httpMetadata: { contentType: mime } });
  const now = new Date().toISOString(), db = env.DB;
  try {
    await db.batch([
      ...(rule ? [assertEligible(db, rule, owner.phone, orderId, false, Date.now(), owner.testOnly)] : []),
      db.prepare(`INSERT INTO payment_receipts(id,payment_id,order_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,submitted_at,created_at)
        SELECT ?,p.id,o.id,?,?,?,?,?,?,? FROM orders o JOIN payments p ON p.order_id=o.id
        WHERE o.id=? AND o.state='DETAILS_COMPLETED' AND o.payment_status='PENDING' AND o.archived_at IS NULL AND o.cancelled_at IS NULL AND o.total_payable=?
          AND p.review_state='PENDING' AND p.method IS NULL
          AND NOT EXISTS(SELECT 1 FROM cod_order_details c WHERE c.order_id=o.id)
          AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)`)
        .bind(crypto.randomUUID(), `web-seedexpress:${orderId}`, objectKey, hash, mime, body.byteLength, now, now, orderId, amount),
      assertInBatch(db, "EXISTS(SELECT 1 FROM payment_receipts WHERE order_id=? AND r2_object_key=?)", orderId, objectKey),
      db.prepare("UPDATE payments SET method=?,customer_transaction_reference=?,review_state='REVIEW',submitted_at=?,updated_at=? WHERE id=? AND review_state='PENDING'").bind(method, tid, now, now, paymentId),
      db.prepare("UPDATE orders SET state='PAYMENT_REVIEW',updated_at=? WHERE id=? AND state='DETAILS_COMPLETED'").bind(now, orderId),
      assertInBatch(db, "EXISTS(SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.state='PAYMENT_REVIEW' AND o.payment_status='PENDING' AND p.review_state='REVIEW')", orderId),
      db.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'RECEIPT_SUBMITTED','CUSTOMER','PAYMENT',?,?,?,?)")
        .bind(`web-receipt:${orderId}`, paymentId, `web:${orderId}`, JSON.stringify({ orderId, source: "WEB_SEEDEXPRESS", transactionReferenceHash: await customerTransactionReferenceHash(tid), declaredAmountPkr: amount }), now),
    ]);
  } catch {
    if (await sameSubmission()) return json(await view(env, orderId));
    // Only remove the object when no committed row points at it.
    if (!(await db.prepare("SELECT 1 FROM payment_receipts WHERE r2_object_key=?").bind(objectKey).first())) await env.RECEIPTS.delete(objectKey);
    if (await duplicate()) throw new Refusal(409, "DUPLICATE_TID");
    await refuseIfBlocked(env, owner.phone, orderId, false, owner.testOnly);
    const after = await view(env, orderId);
    if (after.state !== "AWAITING_PAYMENT") throw new Refusal(409, after.state === "COD_CONFIRMED" ? "ORDER_IS_COD" : "RECEIPT_ALREADY_SUBMITTED");
    throw new Refusal(503, "UNAVAILABLE");
  }
  return json(await view(env, orderId), 201);
}

/**
 * Payee details and QR. When they are shown for an order, the order's contact number must be free to order, and the
 * order's reservation of that number is renewed in the same transaction: nobody is asked to pay for an order that
 * could not be accepted.
 */
async function methodDetails(env: Env, id: string, qr: boolean, ref: string | null): Promise<Response> {
  let orderId: string | null = null;
  if (ref !== null) {
    const found = UUID.test(ref) ? await findRequest(env, ref) : null;
    if (!found) throw new Refusal(404, "NOT_FOUND");
    orderId = found.orderId;
  }
  if (env.WEB_ADVANCE_ENABLED !== "true" && !(orderId && await testAdvanceAllowed(env.DB, orderId))) throw new Refusal(409, "METHOD_UNAVAILABLE");
  const rule = orderId && !qr ? await repeatRule(env) : null;
  if (orderId && rule) {
    const { phone, testOnly } = await orderIdentity(env, orderId);
    await refuseIfBlocked(env, phone, orderId, true, testOnly);
    const now = new Date().toISOString();
    try {
      await env.DB.batch([
        assertEligible(env.DB, rule, phone, orderId, true, Date.now(), testOnly),
        env.DB.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'CUSTOMER','ORDER',?,?,'{}',?)").bind(crypto.randomUUID(), HOLD_ACTION, orderId, `web:${orderId}`, now),
      ]);
    } catch (error) {
      await refuseIfBlocked(env, phone, orderId, true, testOnly);
      throw error;
    }
  }
  const method = (await verifiedMethods(env)).find((m) => m.method === id);
  if (!method || (!publicMethod(env, method.method) && !(orderId && await testAdvanceAllowed(env.DB, orderId)))) throw new Refusal(409, "METHOD_UNAVAILABLE");
  if (!qr) return json({ id: method.method, displayName: method.displayName, recipientName: method.recipientName, ...(method.tillId ? { tillId: method.tillId } : {}), hasQr: Boolean(method.qrR2Key) });
  const object = method.qrR2Key ? await env.RECEIPTS.get(method.qrR2Key) : null;
  if (!object) throw new Refusal(404, "NOT_FOUND");
  const bytes = await object.arrayBuffer();
  if (!method.qrSha256 || (await sha256(bytes)) !== method.qrSha256) throw new Refusal(409, "METHOD_UNAVAILABLE");
  return new Response(bytes, { headers: { "content-type": "image/png", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

/** Only images referenced by the published version are served, and only if the stored bytes still match their hash. */
async function contentImage(env: Env, hash: string): Promise<Response> {
  const published = await readPublished(env.DB);
  if (!published?.content.images.some((image) => image.sha256 === hash)) throw new Refusal(404, "NOT_FOUND");
  const object = await env.RECEIPTS.get(imageKey(hash));
  if (!object) throw new Refusal(404, "NOT_FOUND");
  const bytes = await object.arrayBuffer();
  const mime = imageMime(new Uint8Array(bytes));
  if (!mime || (await sha256(bytes)) !== hash) throw new Refusal(404, "NOT_FOUND");
  return new Response(bytes, { headers: { "content-type": mime, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await processMetaEvents(env);
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      const body = await readBounded(request, url.pathname.endsWith("/receipt") ? MAX_RECEIPT : MAX_JSON);
      await authenticate(request, env, url, body);
      const path = url.pathname, get = request.method === "GET", post = request.method === "POST";
      if (get && path === "/v1/catalog") {
        const token = url.searchParams.get("test");
        const link = token !== null && TOKEN_PATTERN.test(token) ? await activeLink(env.DB, await tokenHash(token)) : null;
        const contact = link && /^\+923\d{9}$/.test(link.phone) && (await isOwnerContact(env.DB, link.phone) || !(await env.DB.prepare(TEST_CONTACT_GENUINE_ORDERS_SQL).bind(link.phone).first())) ? link.phone : null;
        return json({ ...(await catalog(env, link?.advance === true)), intakeEnabled: env.WEB_INTAKE_ENABLED === "true", ...(link ? { test: { advance: link.advance, ...(contact ? { contact } : {}) } } : {}) });
      }
      if (post && path === "/v1/orders") return await createOrder(env, body);
      if (post && path === "/v1/eligibility") return await eligibility(env, body);
      const order = /^\/v1\/orders\/([0-9a-f-]{36})(\/cod|\/receipt)?$/.exec(path);
      if (order && UUID.test(order[1])) {
        if (get && !order[2]) {
          const found = await findRequest(env, order[1]);
          if (!found) throw new Refusal(404, "NOT_FOUND");
          return json(await answer(env, found.orderId));
        }
        if (post && order[2] === "/cod") return await switchToCod(env, order[1], body);
        if (post && order[2] === "/receipt") return await submitReceipt(env, order[1], url, body);
      }
      const media = /^\/v1\/media\/([0-9a-f]{64})$/.exec(path);
      if (get && media) return await contentImage(env, media[1]);
      const method = /^\/v1\/methods\/([A-Z_]+)(\/qr)?$/.exec(path);
      if (get && method) return await methodDetails(env, method[1], Boolean(method[2]), url.searchParams.get("ref"));
      throw new Refusal(404, "NOT_FOUND");
    } catch (error) {
      if (error instanceof Refusal) return json({ error: { code: error.code, ...(error.nextEligibleAt ? { nextEligibleAt: error.nextEligibleAt } : {}) } }, error.status);
      // The error class only: no request data in logs.
      // eslint-disable-next-line no-console
      console.error("WEB_INTAKE_UNEXPECTED", error instanceof Error ? error.name : "unknown");
      return json({ error: { code: "UNAVAILABLE" } }, 503);
    }
  },
};
