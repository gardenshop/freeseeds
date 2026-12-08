// GFS-HISTORICAL-RECONCILIATION-001. Owner attestation for orders created before the cutoff. It records
// what the owner states and nothing else: no transaction ID, tracking number or event date is invented,
// no payment is approved, and no message, dispatch instruction or conversion event is produced.
import type { Context, Hono } from "hono";
import { historicallyConfirmedSql, notHistoricallyConfirmedSql } from "../../../packages/core/src/historical-lock";

export const HISTORICAL_CUTOFF = "2026-12-08T00:00:00.000Z";
export const HISTORICAL_BATCH_LIMIT = 200;
export const HISTORICAL_DIMENSIONS = ["PAYMENT", "DISPATCH", "DELIVERY"] as const;
export type HistoricalDimension = typeof HISTORICAL_DIMENSIONS[number];

export { historicallyConfirmedSql, notHistoricallyConfirmedSql };

export type HistoricalRow = {
  id: string; order_number: string; state: string; created_at: string; total_payable: number; archived_at: string | null; test_order: number;
  method: string | null; review_state: string | null; cod_order: number; cod_total: number | null; test_hold: number; has_receipt: number; verified_paid: number; attested: string | null;
};

export function evaluateHistorical(row: HistoricalRow, requested: HistoricalDimension[], selectionSize: number) {
  const isCod = Boolean(Number(row.cod_order));
  const amountPkr = Number(isCod ? row.cod_total : row.total_payable);
  const attested = new Set(String(row.attested ?? "").split(",").filter(Boolean));
  const recorded: Record<HistoricalDimension, boolean> = {
    PAYMENT: Boolean(Number(row.verified_paid)),
    DISPATCH: ["DISPATCHED", "DELIVERED", "COLLECTION_PENDING"].includes(row.state),
    DELIVERY: row.state === "DELIVERED"
  };
  const apply = HISTORICAL_DIMENSIONS.filter((item) => requested.includes(item) && !attested.has(item) && !recorded[item]);
  const have = (item: HistoricalDimension) => attested.has(item) || recorded[item] || apply.includes(item);
  const bulk = isCod || row.review_state === "APPROVED" || (row.review_state === "REVIEW" && Boolean(Number(row.has_receipt)));
  const reason = row.order_number === "FS-261019-000001" || row.archived_at || Number(row.test_order) || Number(row.test_hold) ? "HELD_OR_ARCHIVED"
    : ["CANCELLED", "EXPIRED"].includes(row.state) ? "CLOSED"
    : !(row.created_at < HISTORICAL_CUTOFF) ? "NOT_HISTORICAL"
    : !bulk && !row.method ? "NEVER_CONFIRMED"
    : !Number.isInteger(amountPkr) || amountPkr <= 0 ? "AMOUNT_UNAVAILABLE"
    : !apply.length ? "NOTHING_NEW"
    : apply.includes("DELIVERY") && !have("DISPATCH") ? "DELIVERY_REQUIRES_DISPATCH"
    : isCod && apply.includes("PAYMENT") && !have("DELIVERY") ? "COD_PAYMENT_REQUIRES_DELIVERY"
    : !bulk && (selectionSize !== 1 || !HISTORICAL_DIMENSIONS.every(have)) ? "SINGLE_ORDER_ALL_THREE_REQUIRED"
    : undefined;
  return { orderId: row.id, orderNumber: row.order_number, amountPkr, eligible: !reason, reason, apply: reason ? [] : apply, ownerAttestsPayment: !reason && apply.includes("PAYMENT") };
}

type HistoricalEnv = { Bindings: { DB?: D1Database; ADMIN_EMAIL?: string } };
type Deps<E extends HistoricalEnv> = { verifiedPaidSql: string; joins: string; groupSql: string; validCsrf: (c: Context<E>) => boolean };

export function registerHistoricalRoutes<E extends HistoricalEnv>(app: Hono<E>, deps: Deps<E>): void {
  const select = `SELECT o.id,o.order_number,o.state,o.payment_status,o.created_at,o.total_payable,o.archived_at,o.test_order,p.method,p.review_state,
    (cod.order_id IS NOT NULL) AS cod_order,cod.quoted_total_pkr AS cod_total,COALESCE(cod.test_hold,0) AS test_hold,
    EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id) AS has_receipt,COALESCE(${deps.verifiedPaidSql},0) AS verified_paid,
    (SELECT group_concat(dimension) FROM historical_owner_confirmations h WHERE h.order_id=o.id) AS attested${deps.joins}`;
  const ready = async (db: D1Database | undefined) => Boolean(db && await db.prepare("SELECT 1 FROM cod_schema_migrations WHERE version='0059'").first());

  const parse = (body: { orderIds?: unknown; dimensions?: unknown }) => {
    const orderIds = Array.isArray(body.orderIds) ? [...new Set(body.orderIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 128))] : [];
    const dimensions = HISTORICAL_DIMENSIONS.filter((item) => Array.isArray(body.dimensions) && body.dimensions.includes(item));
    return orderIds.length && orderIds.length <= HISTORICAL_BATCH_LIMIT && dimensions.length ? { orderIds, dimensions } : undefined;
  };

  const preview = async (db: D1Database, orderIds: string[], dimensions: HistoricalDimension[]) => {
    const rows: HistoricalRow[] = [];
    for (let index = 0; index < orderIds.length; index += 50) {
      const chunk = orderIds.slice(index, index + 50);
      const found = await db.prepare(`${select} WHERE o.id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all<HistoricalRow>();
      rows.push(...found.results ?? []);
    }
    const orders = rows.map((row) => ({ ...evaluateHistorical(row, dimensions, orderIds.length), state: row.state }));
    const eligible = orders.filter((order) => order.eligible);
    const totalPkr = eligible.reduce((sum, order) => sum + order.amountPkr, 0);
    return { orders, eligibleCount: eligible.length, totalPkr, paymentTotalPkr: eligible.filter((order) => order.ownerAttestsPayment).reduce((sum, order) => sum + order.amountPkr, 0), confirmation: `OWNER CONFIRMS ${eligible.length} ORDERS RS ${totalPkr}` };
  };

  app.post("/api/historical/preview", async (c) => {
    if (!deps.validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!await ready(c.env.DB)) return c.json({ error: "HISTORICAL_RECONCILIATION_NOT_AVAILABLE" }, 503);
    const request = parse(await c.req.json().catch(() => ({})));
    if (!request) return c.json({ error: "SELECTION_INVALID", message: `Select 1 to ${HISTORICAL_BATCH_LIMIT} orders and at least one of payment, dispatch or delivery.` }, 400);
    return c.json(await preview(c.env.DB as D1Database, request.orderIds, request.dimensions));
  });

  app.post("/api/historical/confirm", async (c) => {
    if (!deps.validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!await ready(c.env.DB)) return c.json({ error: "HISTORICAL_RECONCILIATION_NOT_AVAILABLE" }, 503);
    const body = await c.req.json().catch(() => ({})) as { orderIds?: unknown; dimensions?: unknown; reason?: unknown; confirmation?: unknown };
    const request = parse(body);
    if (!request) return c.json({ error: "SELECTION_INVALID" }, 400);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 10 || reason.length > 300) return c.json({ error: "REASON_REQUIRED", message: "State why the evidence is missing (10 to 300 characters)." }, 400);
    const db = c.env.DB as D1Database;
    const plan = await preview(db, request.orderIds, request.dimensions);
    if (!plan.eligibleCount || body.confirmation !== plan.confirmation) return c.json({ error: "CONFIRMATION_MISMATCH", message: "The selection changed. Preview again and confirm.", confirmation: plan.confirmation }, 409);
    const batchId = crypto.randomUUID(), now = new Date().toISOString(), actor = String(c.env.ADMIN_EMAIL);
    const statements: D1PreparedStatement[] = [];
    for (const order of plan.orders.filter((item) => item.eligible)) {
      for (const dimension of order.apply) {
        statements.push(db.prepare("INSERT OR IGNORE INTO historical_owner_confirmations(order_id,dimension,amount_pkr,reason,attested_by,attested_at,batch_id) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND state=? AND archived_at IS NULL)")
          .bind(order.orderId, dimension, order.amountPkr, reason, actor, now, batchId, order.orderId, order.state));
        statements.push(db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,?,'ADMIN',?,'ORDER',?,?,?,? WHERE changes()=1")
          .bind(crypto.randomUUID(), dimension === "PAYMENT" ? "PAYMENT_HISTORICAL_OWNER_CONFIRMED" : "ORDER_HISTORICAL_OWNER_CONFIRMED", actor, order.orderId, batchId, JSON.stringify({ classification: "HISTORICAL_OWNER_CONFIRMED", dimension, amountPkr: order.amountPkr, independentlyVerified: false }), now));
      }
      // The chat forgets the closed order, so a later message starts afresh instead of hitting the lock.
      statements.push(db.prepare("UPDATE whatsapp_conversations SET state='NEW',state_data=json_patch('{}',json_object('language',json_extract(state_data,'$.language'))),updated_at=? WHERE json_valid(state_data) AND json_extract(state_data,'$.orderId')=? AND EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=?)").bind(now, order.orderId, order.orderId));
      // A confirmed historical order must not be chased or re-instructed later.
      statements.push(db.prepare("UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error='HISTORICAL_OWNER_CONFIRMED',updated_at=? WHERE entity_id=? AND status IN ('PENDING','RETRY','QUEUED') AND EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=?)").bind(now, order.orderId, order.orderId));
    }
    await db.batch(statements);
    const written = await db.prepare("SELECT COUNT(DISTINCT order_id) AS orders,COUNT(*) AS records FROM historical_owner_confirmations WHERE batch_id=?").bind(batchId).first<{ orders: number; records: number }>();
    return c.json({ ok: true, batchId, confirmedOrders: Number(written?.orders ?? 0), records: Number(written?.records ?? 0), skipped: plan.orders.filter((order) => !order.eligible).map((order) => ({ orderNumber: order.orderNumber, reason: order.reason })) });
  });

  const TYPE_SQL: Record<string, string> = {
    cod: "cod.order_id IS NOT NULL",
    receipt: "cod.order_id IS NULL AND p.review_state='REVIEW' AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)",
    approved: "cod.order_id IS NULL AND p.review_state='APPROVED'",
    single: "cod.order_id IS NULL AND p.method IS NOT NULL AND COALESCE(p.review_state,'') NOT IN ('REVIEW','APPROVED')"
  };

  app.get("/api/historical/candidates", async (c) => {
    c.header("Cache-Control", "private, no-store, max-age=0");
    if (!await ready(c.env.DB)) return c.json({ error: "HISTORICAL_RECONCILIATION_NOT_AVAILABLE" }, 503);
    const type = TYPE_SQL[c.req.query("type") ?? "cod"];
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const from = c.req.query("from") || "2000-01-01", to = c.req.query("to") || HISTORICAL_CUTOFF.slice(0, 10);
    if (!type || !day.test(from) || !day.test(to)) return c.json({ error: "FILTER_INVALID" }, 400);
    const rows = await (c.env.DB as D1Database).prepare(`SELECT o.id,o.order_number,substr(o.created_at,1,10) AS created,o.state,c.city,COALESCE(cod.quoted_total_pkr,o.total_payable) AS amountPkr${deps.joins}
      WHERE ${type} AND o.created_at>=? AND o.created_at<? AND substr(o.created_at,1,10)<=? AND o.archived_at IS NULL AND o.order_number<>'FS-261019-000001' AND COALESCE(o.test_order,0)=0 AND COALESCE(cod.test_hold,0)=0
        AND o.state NOT IN ('CANCELLED','EXPIRED') AND ${notHistoricallyConfirmedSql("o")}
      ORDER BY o.created_at,o.id LIMIT ?`).bind(from, HISTORICAL_CUTOFF, to, HISTORICAL_BATCH_LIMIT).all();
    return c.json({ orders: rows.results ?? [], limit: HISTORICAL_BATCH_LIMIT });
  });

  // Every order falls in exactly one group.
  app.get("/api/historical/summary", async (c) => {
    c.header("Cache-Control", "private, no-store, max-age=0");
    if (!await ready(c.env.DB)) return c.json({ error: "HISTORICAL_RECONCILIATION_NOT_AVAILABLE" }, 503);
    const db = c.env.DB as D1Database;
    const group = `CASE
      WHEN COALESCE(o.test_order,0)=1 THEN 'TEST'
      WHEN EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=o.id) THEN 'HISTORICAL_OWNER_CONFIRMED'
      WHEN (${deps.groupSql})='G' THEN 'CONFLICTS'
      WHEN o.state IN ('CANCELLED','EXPIRED') THEN 'CLOSED'
      WHEN EXISTS(SELECT 1 FROM postal_shipments s WHERE s.order_id=o.id AND s.status='RETURNED') THEN 'RETURNED'
      WHEN o.state='DELIVERED' OR EXISTS(SELECT 1 FROM postal_shipments s WHERE s.order_id=o.id AND s.status='DELIVERED') THEN 'DELIVERED'
      WHEN (${deps.groupSql})='F' THEN 'DISPATCHED'
      WHEN (${deps.groupSql})='A' THEN 'CONFIRMED_PAYMENTS'
      WHEN (${deps.groupSql})='C' THEN 'PAYMENT_VERIFICATION_PENDING'
      WHEN (${deps.groupSql})='B' THEN 'CONFIRMED_COD'
      ELSE 'UNCONFIRMED' END`;
    const counted = await db.prepare(`SELECT ${group} AS name,COUNT(*) AS count${deps.joins} GROUP BY 1`).all<{ name: string; count: number }>();
    const groups = Object.fromEntries(["CONFIRMED_PAYMENTS", "HISTORICAL_OWNER_CONFIRMED", "PAYMENT_VERIFICATION_PENDING", "CONFIRMED_COD", "UNCONFIRMED", "DISPATCHED", "DELIVERED", "RETURNED", "CONFLICTS", "CLOSED", "TEST"].map((name) => [name, 0])) as Record<string, number>;
    for (const row of counted.results ?? []) groups[row.name] = Number(row.count);
    const attested = await db.prepare("SELECT dimension,COUNT(*) AS count,SUM(amount_pkr) AS amountPkr FROM historical_owner_confirmations GROUP BY dimension").all<{ dimension: string; count: number; amountPkr: number }>();
    const postal = await db.prepare("SELECT SUM(status='DELIVERED') AS delivered,SUM(status='RETURNED') AS returned FROM postal_shipments").first<{ delivered: number | null; returned: number | null }>();
    // Rates are about genuine requests only.
    const total = Object.values(groups).reduce((sum, count) => sum + count, 0) - groups.TEST;
    const evidence = await db.prepare(`SELECT SUM((${deps.groupSql}) IN ('A','B','F')) AS confirmed,SUM((${deps.groupSql})='E') AS unconfirmed${deps.joins}`).first<{ confirmed: number | null; unconfirmed: number | null }>();
    const finished = Number(postal?.delivered ?? 0) + Number(postal?.returned ?? 0);
    // Abandonment counts only order-creation events at least a day old, so an order still in progress is not called abandoned.
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const matured = await db.prepare(`SELECT COUNT(*) AS count,SUM((${deps.groupSql})='E' AND NOT EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=o.id)) AS abandoned${deps.joins} WHERE o.created_at<? AND COALESCE(o.test_order,0)=0`).bind(dayAgo).first<{ count: number; abandoned: number | null }>();
    const maturedCount = Number(matured?.count ?? 0);
    return c.json({
      total: total + groups.TEST, groups, ownerAttested: attested.results ?? [],
      // Denominators are order requests. Rates follow recorded evidence only; owner attestation neither adds nor removes.
      rates: {
        denominatorOrderRequests: total,
        denominatorMaturedOrderRequests: maturedCount,
        abandonment: maturedCount ? Number(matured?.abandoned ?? 0) / maturedCount : "UNKNOWN",
        verifiedConfirmation: total ? Number(evidence?.confirmed ?? 0) / total : "UNKNOWN",
        unconfirmedOrClosed: total ? Number(evidence?.unconfirmed ?? 0) / total : "UNKNOWN",
        returnToOrigin: finished ? Number(postal?.returned ?? 0) / finished : "UNKNOWN"
      }
    });
  });
}
