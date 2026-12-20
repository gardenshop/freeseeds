/**
 * GFS-WEB-007: one SeedExpress order per contact number per published interval, and Admin-designated test customers.
 * No migration: order state comes from the existing order tables, markers from `audit_log`, test numbers and links
 * from `configuration`. Shared by the intake Worker (enforcement) and Admin (test controls).
 *
 * How each order counts against its contact number:
 * - accepted (COD confirmed, or an advance receipt submitted): counts from the moment it was accepted;
 * - cancelled, returned, delivered or archived after acceptance: still counts;
 * - advance receipt that Admin rejected: does not count;
 * - advance order with no receipt yet: does not count, but reserves the number for `holdMinutes` so that two checkouts
 *   cannot both be asked to pay;
 * - an order created through a test link: counts like any other until Admin records a reset for that test number;
 * - an ordinary order that Admin reviewed and released as the operator's own accidental test (GFS-WEB-008): does not count.
 * GFS-WEB-032: a number the owner authorized as their own test contact may have genuine orders. A checkout through its
 * test link counts test orders only; public checkout still counts everything.
 */
import type { RepeatRule } from "./content";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export const testOrderKey = (orderId: string) => `web-test:${orderId}`;
/** Written only by Admin's controlled review of one order. */
export const releaseKey = (orderId: string) => `web-test-release:${orderId}`;
export const isReleasedOrderSql = (orderIdSql: string) => `EXISTS(SELECT 1 FROM audit_log web_release WHERE web_release.id='web-test-release:'||${orderIdSql})`;
export const isTestOrderSql = (orderIdSql: string) => `EXISTS(SELECT 1 FROM audit_log web_test WHERE web_test.id='web-test:'||${orderIdSql})`;

export const RESET_ACTION = "WEB_TEST_ELIGIBILITY_RESET";
export const TEST_PHONE_ENTITY = "SEEDEXPRESS_TEST_PHONE";
export const HOLD_ACTION = "WEB_SEEDEXPRESS_HOLD";

/**
 * Rows that currently block `phone` (one row per blocking order), with the time each stops blocking counted from.
 * Parameters: ?1 phone (+923...), ?2 excluded order id, ?3 accepted-after cutoff, ?4 reserved-after cutoff.
 * The cutoffs are ISO timestamps; every timestamp compared here is stored as an ISO UTC string.
 */
const BLOCKING_SQL = `SELECT accepted_at, reserved_at FROM (
    SELECT
      CASE WHEN cod.order_id IS NOT NULL THEN cod.created_at
           WHEN p.review_state<>'REJECTED' AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id) THEN COALESCE(p.submitted_at,o.created_at)
      END AS accepted_at,
      CASE WHEN cod.order_id IS NULL AND o.state='DETAILS_COMPLETED' AND o.cancelled_at IS NULL AND o.archived_at IS NULL AND p.review_state='PENDING'
                AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)
           THEN COALESCE((SELECT MAX(h.created_at) FROM audit_log h WHERE h.entity_type='ORDER' AND h.entity_id=o.id AND h.action='${HOLD_ACTION}'),o.created_at)
      END AS reserved_at
    FROM customers c JOIN orders o ON o.customer_id=c.id JOIN payments p ON p.order_id=o.id LEFT JOIN cod_order_details cod ON cod.order_id=o.id
    WHERE c.normalized_contact_number=?1 AND o.id<>?2
      AND EXISTS(SELECT 1 FROM audit_log web WHERE web.id='web-order:'||o.id)
      AND NOT ${isReleasedOrderSql("o.id")}
      AND NOT (${isTestOrderSql("o.id")} AND o.created_at<=COALESCE((SELECT MAX(x.created_at) FROM audit_log x WHERE x.action='${RESET_ACTION}' AND x.entity_type='${TEST_PHONE_ENTITY}' AND x.entity_id=?1),''))
  ) WHERE accepted_at>?3 OR reserved_at>?4`;
/** The same rows restricted to test orders: what a test checkout of an owner test contact is measured against. */
const TEST_ONLY_BLOCKING_SQL = BLOCKING_SQL.replace("AND o.id<>?2", `AND o.id<>?2 AND ${isTestOrderSql("o.id")}`);
const blockingSql = (testOnly: boolean) => testOnly ? TEST_ONLY_BLOCKING_SQL : BLOCKING_SQL;

/**
 * For a website advance order that has no receipt and no decision yet: the time its current reservation started.
 * NULL for every other order (including all WhatsApp orders).
 */
export const unpaidWebReservedAtSql = (orderIdSql: string) => `(SELECT COALESCE((SELECT MAX(h.created_at) FROM audit_log h WHERE h.entity_type='ORDER' AND h.entity_id=o.id AND h.action='${HOLD_ACTION}'),o.created_at)
  FROM orders o JOIN payments p ON p.order_id=o.id
  WHERE o.id=${orderIdSql} AND o.state='DETAILS_COMPLETED' AND p.review_state='PENDING'
    AND EXISTS(SELECT 1 FROM audit_log web WHERE web.id='web-order:'||o.id)
    AND NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id)
    AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id))`;

/** `reservations`: whether another unpaid checkout for the number also blocks. */
function cutoffs(rule: RepeatRule, now: number, reservations: boolean): [string, string] {
  return [new Date(now - rule.days * DAY_MS).toISOString(), reservations ? new Date(now - rule.holdMinutes * MINUTE_MS).toISOString() : "9999"];
}

/** When the number may order again, or null if it may order now. */
export async function nextEligibleAt(db: D1Database, rule: RepeatRule, phone: string, excludeOrderId: string, reservations: boolean, now = Date.now(), testOnly = false): Promise<string | null> {
  const rows = await db.prepare(blockingSql(testOnly)).bind(phone, excludeOrderId, ...cutoffs(rule, now, reservations)).all<{ accepted_at: string | null; reserved_at: string | null }>();
  let until = 0;
  for (const row of rows.results ?? []) {
    if (row.accepted_at) until = Math.max(until, Date.parse(row.accepted_at) + rule.days * DAY_MS);
    if (reservations && row.reserved_at) until = Math.max(until, Date.parse(row.reserved_at) + rule.holdMinutes * MINUTE_MS);
  }
  return until > now ? new Date(until).toISOString() : null;
}

/** The same check as a statement inside a batch: it aborts the whole transaction if anything blocks the number. */
export function assertEligible(db: D1Database, rule: RepeatRule, phone: string, excludeOrderId: string, reservations: boolean, now = Date.now(), testOnly = false): D1PreparedStatement {
  return db.prepare(`SELECT CASE WHEN NOT EXISTS(${blockingSql(testOnly)}) THEN 1 ELSE json('WEB_INTAKE_ASSERTION_FAILED') END`).bind(phone, excludeOrderId, ...cutoffs(rule, now, reservations));
}

// --- Test customers. Both records are written only by authenticated Admin routes. ---

export const numberKey = (phone: string) => `seedexpress_test:number:${phone}`;
export const linkKey = (tokenSha256: string) => `seedexpress_test:link:${tokenSha256}`;
/** Set only by Admin's explicit owner-contact authorization. The number stays in the database, never in source. */
export async function isOwnerContact(db: D1Database, phone: string): Promise<boolean> {
  return Boolean(await db.prepare("SELECT 1 FROM configuration WHERE key=? AND json_extract(value,'$.owner')=1").bind(numberKey(phone)).first());
}
/** Only audited website tests/review releases count as tests for one-click start and contact autofill. */
export const TEST_CONTACT_GENUINE_ORDERS_SQL = `SELECT 1 FROM orders o JOIN customers c ON c.id=o.customer_id
  WHERE (c.normalized_contact_number=?1 OR c.normalized_phone=?1 OR c.normalized_whatsapp_number=?1 OR c.wa_id=substr(?1,2))
    AND NOT ${isTestOrderSql("o.id")} AND NOT ${isReleasedOrderSql("o.id")} LIMIT 1`;
/** `auto`: issued by the one-field reset. The next reset of the number replaces it. */
export type TestLink = { phone: string; advance: boolean; expiresAt: string; revoked?: boolean; auto?: boolean };
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function tokenHash(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The link behind a token hash, or null unless it is unexpired, unrevoked and its number is still designated. */
export async function activeLink(db: D1Database, hash: string, now = Date.now()): Promise<TestLink | null> {
  const row = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(linkKey(hash)).first<{ value: string }>();
  if (!row) return null;
  let link: TestLink;
  try { link = JSON.parse(row.value) as TestLink; } catch { return null; }
  if (link.revoked === true || typeof link.phone !== "string" || !(Date.parse(link.expiresAt) > now)) return null;
  const designated = await db.prepare("SELECT 1 FROM configuration WHERE key=?").bind(numberKey(link.phone)).first();
  return designated ? link : null;
}

/** Whether this order may use the closed advance route: a test order whose own link is still active and allows it. */
export async function testAdvanceAllowed(db: D1Database, orderId: string): Promise<boolean> {
  const row = await db.prepare("SELECT json_extract(metadata_json,'$.link') AS link FROM audit_log WHERE id=?").bind(testOrderKey(orderId)).first<{ link: string | null }>();
  if (!row?.link) return false;
  return (await activeLink(db, row.link))?.advance === true;
}
