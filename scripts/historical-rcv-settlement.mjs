// GFS-HISTORICAL-RCV-SETTLEMENT-001. Plans and writes the SQL that settles historical COD money recorded in the
// dispatch workbook. It invents no money-order number, receipt time, delivery or dispatch record.
// Records and generated SQL are private: keep them outside this repository.

export const TARIFF_VERSION = "pakpost-vpmo-2023-09-17";
export const COD_FEE_PKR = 125;
export const ESTIMATE_DAYS = 3;
/** Pakistan Post money-order commission for principals of Rs1 to Rs10,000 under TARIFF_VERSION. */
export const commissionFor = (net) => (Number.isSafeInteger(net) && net >= 1 && net <= 10000 ? 75 : null);
// GFS-COD-FINANCE-001. What the customer pays at the door: the COD quote, which already includes the COD fee,
// or the order amount plus the fee once when COD was never quoted. The order amount itself is never edited.
export const grossCodPkr = (order) => (order.cod_total != null ? Number(order.cod_total) : Number(order.total_payable) + COD_FEE_PKR);
/** What Pakistan Post remits: the customer's payment less the money-order commission. */
export const expectedRcvPkr = (order) => grossCodPkr(order) - 75;
const OPEN_STATES = ["DETAILS_COMPLETED", "PAYMENT_PENDING", "COD_PENDING", "PACKING", "DISPATCHED", "DELIVERED", "COLLECTION_PENDING"];

/** One row per order, everything the plan needs and no personal data. `ids` is a quoted SQL list. */
export const snapshotSql = (orderNumbers) => `SELECT o.id AS order_id,o.order_number,o.state,o.payment_status,o.total_payable,o.test_order,o.financial_fulfillment_hold AS held,
  o.archived_at,o.cancelled_at,p.review_state,p.approved_amount,d.quoted_total_pkr AS cod_total,d.status AS cod_status,d.test_hold,
  EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id) AS has_receipt,
  EXISTS(SELECT 1 FROM historical_owner_confirmations c WHERE c.order_id=o.id) AS attested,
  EXISTS(SELECT 1 FROM cod_mo_receipts m WHERE m.order_id=o.id) OR EXISTS(SELECT 1 FROM cod_historical_mo_receipts h WHERE h.order_id=o.id) AS has_mo,
  EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='COD_HISTORICAL_RCV_SETTLED') AS settled
  FROM orders o LEFT JOIN payments p ON p.order_id=o.id LEFT JOIN cod_order_details d ON d.order_id=o.id
  WHERE o.order_number IN (${orderNumbers.map(q).join(",")})`;

function q(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

export const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00.000Z`) + days * 86400000).toISOString().slice(0, 10);

/**
 * record: { orderNumber, tracking, net, dispatchDate, receiptDate?, sheet, row, matchClass, acceptedGross? }
 * order: a snapshotSql row, or undefined when no order was found.
 */
export function planSettlement(record, order, today) {
  const hold = (reason) => ({ decision: reason });
  if (!order) return hold("ORDER_NOT_FOUND");
  if (Number(order.settled)) return hold("ALREADY_SETTLED");
  if (Number(order.test_order) || Number(order.held) || Number(order.test_hold)) return hold("TEST_OR_HELD");
  if (order.archived_at || order.cancelled_at) return hold("CLOSED");
  if (order.payment_status === "PAID" || order.approved_amount != null || Number(order.has_mo) || Number(order.attested)) return hold("ALREADY_RECORDED_PAID");
  if (!OPEN_STATES.includes(order.state)) return hold("STATE_NOT_OPEN");
  if (Number(order.has_receipt) || ["APPROVED", "REVIEW", "COD_PAID"].includes(order.review_state)) return hold("ADVANCE_PROOF_ON_FILE");
  if (!["EXACT_UNIQUE", "CORROBORATED_UNIQUE"].includes(record.matchClass)) return hold("MATCH_NOT_UNIQUE");
  const commission = commissionFor(record.net);
  if (commission === null) return hold("AMOUNT_INVALID");
  const gross = record.net + commission;
  const isCod = order.cod_total != null;
  if (isCod && (!["COD_PENDING", "PACKING", "DISPATCHED", "DELIVERED", "COLLECTION_PENDING"].includes(order.cod_status) || !["PENDING", "COD_PENDING", null, undefined].includes(order.review_state))) return hold("COD_RECORD_NOT_OPEN");
  if (gross !== grossCodPkr(order) && gross !== record.acceptedGross) return hold("AMOUNT_INCONSISTENT");
  const basis = record.receiptDate ? "ACTUAL" : "ESTIMATED";
  const paymentDate = record.receiptDate || addDays(record.dispatchDate, ESTIMATE_DAYS);
  if (paymentDate > today) return hold("PAYMENT_DATE_IN_FUTURE");
  return { decision: "SETTLE", isCod, commission, gross, grossBasis: isCod ? "COD_QUOTE" : "ORDER_PRICE_PLUS_COD_FEE", paymentDate, paymentDateBasis: basis };
}

/** Statements for one eligible order. Every write after the ledger row depends on the row of this batch. */
export function settlementSql(record, order, plan, context) {
  const { batchId, operator, now, sourceSha256, reason = "Owner-confirmed COD received, from the dispatch workbook (AUTH-030B-R2)" } = context;
  const id = order.order_id;
  const mine = `EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=${q(id)} AND h.batch_id=${q(batchId)})`;
  const metadata = JSON.stringify({ classification: "HISTORICAL_RCV_SETTLEMENT", batchId, netReceivedPkr: record.net, commissionPkr: plan.commission, grossPkr: plan.gross, grossBasis: plan.grossBasis, dispatchDate: record.dispatchDate, paymentDate: plan.paymentDate, paymentDateBasis: plan.paymentDateBasis, sourceSheet: record.sheet, sourceRow: record.row, priorState: order.state, priorPaymentStatus: order.payment_status, moReferenceRecorded: false });
  const audit = (key, action) => `INSERT OR IGNORE INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ${[`${key}_${id}`, action, "ADMIN", operator, "ORDER", id, batchId, metadata, now].map(q).join(",")} WHERE ${mine}`;
  return [
    `INSERT INTO historical_rcv_settlements(order_id,tracking_number,net_received_pkr,commission_pkr,gross_pkr,gross_basis,tariff_version,dispatch_date,payment_date,payment_date_basis,source_sha256,source_sheet,source_row,match_class,prior_state,prior_payment_status,batch_id,settled_by,settled_at) SELECT ${[id, record.tracking, record.net, plan.commission, plan.gross, plan.grossBasis, TARIFF_VERSION, record.dispatchDate, plan.paymentDate, plan.paymentDateBasis, sourceSha256, record.sheet, record.row, record.matchClass, order.state, order.payment_status, batchId, operator, now].map(q).join(",")} WHERE NOT EXISTS(SELECT 1 FROM historical_rcv_settlements WHERE order_id=${q(id)})`,
    ...(plan.isCod ? [
      `UPDATE cod_order_details SET status='PAID',updated_at=${q(now)} WHERE order_id=${q(id)} AND ${mine}`,
      `UPDATE payments SET review_state='COD_PAID',approved_amount=${plan.gross},approved_by=${q(operator)},approved_at=${q(now)},updated_at=${q(now)} WHERE order_id=${q(id)} AND ${mine}`,
    ] : []),
    `UPDATE orders SET state='PAID',payment_status='PAID',updated_at=${q(now)} WHERE id=${q(id)} AND state=${q(order.state)} AND ${mine}`,
    // Closes the order to packing, labels, messages, reminders and conversion events.
    `INSERT OR IGNORE INTO historical_owner_confirmations(order_id,dimension,amount_pkr,reason,attested_by,attested_at,batch_id) SELECT ${[id, "PAYMENT", plan.gross, reason, operator, now, batchId].map(q).join(",")} WHERE ${mine}`,
    `UPDATE outbox_jobs SET status='PERMANENT_FAILURE',last_error='HISTORICAL_OWNER_CONFIRMED',updated_at=${q(now)} WHERE entity_id=${q(id)} AND status IN ('PENDING','RETRY','QUEUED') AND ${mine}`,
    `UPDATE whatsapp_conversations SET state='NEW',state_data=json_patch('{}',json_object('language',json_extract(state_data,'$.language'))),updated_at=${q(now)} WHERE json_valid(state_data) AND json_extract(state_data,'$.orderId')=${q(id)} AND ${mine}`,
    audit("historical_rcv", "COD_HISTORICAL_RCV_SETTLED"),
    audit("historical_rcv_lock", "PAYMENT_HISTORICAL_OWNER_CONFIRMED"),
  ];
}
