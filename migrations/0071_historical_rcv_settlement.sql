-- GFS-HISTORICAL-RCV-SETTLEMENT-001 (owner, AUTH-030B-R2, 2026-12-13).
-- Settles historical COD money recorded in the dispatch workbook, where no money-order number or receipt
-- time exists. It is a separate evidence source: no MO reference, delivery or dispatch record is created, and
-- the ordinary money-order rules are unchanged.
CREATE TABLE IF NOT EXISTS historical_rcv_settlements (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  tracking_number TEXT NOT NULL UNIQUE,
  net_received_pkr INTEGER NOT NULL CHECK(net_received_pkr>0),
  commission_pkr INTEGER NOT NULL CHECK(commission_pkr>=0),
  gross_pkr INTEGER NOT NULL CHECK(gross_pkr=net_received_pkr+commission_pkr),
  gross_basis TEXT NOT NULL CHECK(gross_basis IN ('COD_QUOTE','ORDER_PRICE_PLUS_COD_FEE')),
  tariff_version TEXT NOT NULL,
  dispatch_date TEXT NOT NULL CHECK(dispatch_date=date(dispatch_date)),
  payment_date TEXT NOT NULL CHECK(payment_date=date(payment_date) AND payment_date>=dispatch_date),
  payment_date_basis TEXT NOT NULL CHECK(payment_date_basis IN ('ACTUAL','ESTIMATED')),
  source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64),
  source_sheet TEXT NOT NULL,
  source_row INTEGER NOT NULL CHECK(source_row>1),
  match_class TEXT NOT NULL CHECK(match_class IN ('EXACT_UNIQUE','CORROBORATED_UNIQUE')),
  prior_state TEXT NOT NULL,
  prior_payment_status TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  settled_by TEXT NOT NULL,
  settled_at TEXT NOT NULL,
  UNIQUE(source_sheet,source_row),
  CHECK(payment_date_basis='ACTUAL' OR payment_date=date(dispatch_date,'+3 days'))
);

CREATE TRIGGER IF NOT EXISTS historical_rcv_settlement_guard
BEFORE INSERT ON historical_rcv_settlements
WHEN NEW.payment_date>date(NEW.settled_at)
 OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.test_order=0 AND o.financial_fulfillment_hold=0
   AND o.archived_at IS NULL AND o.cancelled_at IS NULL AND o.state=NEW.prior_state AND o.payment_status=NEW.prior_payment_status
   AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING','PACKING') AND o.payment_status<>'PAID')
 OR EXISTS(SELECT 1 FROM payments p WHERE p.order_id=NEW.order_id AND (p.approved_amount IS NOT NULL OR p.review_state IN ('APPROVED','REVIEW','COD_PAID')))
 OR EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_mo_receipts m WHERE m.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_historical_mo_receipts m WHERE m.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM historical_owner_confirmations c WHERE c.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=NEW.order_id
   AND (d.test_hold<>0 OR d.status NOT IN ('COD_PENDING','PACKING') OR d.quoted_total_pkr<>NEW.gross_pkr OR NEW.gross_basis<>'COD_QUOTE'))
 OR (NOT EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=NEW.order_id)
   AND (NEW.gross_basis<>'ORDER_PRICE_PLUS_COD_FEE' OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.total_payable+125=NEW.gross_pkr)))
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_SETTLEMENT_NOT_ALLOWED'); END;
CREATE TRIGGER IF NOT EXISTS historical_rcv_settlement_immutable_update
BEFORE UPDATE ON historical_rcv_settlements
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_SETTLEMENT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS historical_rcv_settlement_immutable_delete
BEFORE DELETE ON historical_rcv_settlements
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_SETTLEMENT_IMMUTABLE'); END;

-- The 0060 guards, each with one added branch for a row in the ledger above.

DROP TRIGGER IF EXISTS cod_order_payment_status_guard;
CREATE TRIGGER cod_order_payment_status_guard
BEFORE UPDATE OF payment_status ON orders
WHEN EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id)
 AND NEW.payment_status IS NOT OLD.payment_status
 AND NOT (OLD.state='DETAILS_COMPLETED' AND NEW.state='COD_PENDING' AND NEW.payment_status='COD_PENDING')
  AND NOT (OLD.state='COLLECTION_PENDING' AND NEW.state='PAID' AND NEW.payment_status='PAID'
  AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='PAID'
   AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr)
    OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND (mo.mo_amount_pkr=cod.quoted_total_pkr OR EXISTS(SELECT 1 FROM cod_mo_settlements s WHERE s.order_id=mo.order_id AND s.mo_amount_pkr=mo.mo_amount_pkr AND s.gross_payable_pkr=cod.quoted_total_pkr AND s.collected_amount_pkr=cod.quoted_total_pkr))))))
 AND NOT (OLD.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING','PACKING') AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=OLD.id))
BEGIN
  SELECT RAISE(ABORT,'COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED');
END;

DROP TRIGGER IF EXISTS cod_order_transition_guard;
CREATE TRIGGER cod_order_transition_guard
BEFORE UPDATE OF state ON orders
WHEN EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id)
 AND NEW.state<>OLD.state
 AND NOT (
   (OLD.state='DETAILS_COMPLETED' AND NEW.state='COD_PENDING' AND NEW.payment_status='COD_PENDING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='COD_PENDING')) OR
   (OLD.state='COD_PENDING' AND NEW.state='PACKING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='COD_PENDING')) OR
   (OLD.state='PACKING' AND NEW.state='DISPATCHED' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='PACKING') AND EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=OLD.id AND a.action='ORDER_TRACKING_ASSIGNED')) OR
   (OLD.state='DISPATCHED' AND NEW.state='DELIVERED' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='DISPATCHED')) OR
   (OLD.state='DELIVERED' AND NEW.state='COLLECTION_PENDING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='DELIVERED')) OR
   (OLD.state='COLLECTION_PENDING' AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(
     SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='PAID' AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND (mo.mo_amount_pkr=cod.quoted_total_pkr OR EXISTS(SELECT 1 FROM cod_mo_settlements s WHERE s.order_id=mo.order_id AND s.mo_amount_pkr=mo.mo_amount_pkr AND s.gross_payable_pkr=cod.quoted_total_pkr AND s.collected_amount_pkr=cod.quoted_total_pkr))))
   ))
 )
 AND NOT (OLD.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING','PACKING') AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=OLD.id))
BEGIN
  SELECT RAISE(ABORT,'COD_STATE_TRANSITION_INVALID');
END;

DROP TRIGGER IF EXISTS cod_payment_approval_guard;
CREATE TRIGGER cod_payment_approval_guard
BEFORE UPDATE OF review_state,approved_amount,approved_by,approved_at ON payments
WHEN EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.order_id)
 AND (NEW.review_state <> OLD.review_state OR NEW.approved_amount IS NOT OLD.approved_amount
      OR NEW.approved_by IS NOT OLD.approved_by OR NEW.approved_at IS NOT OLD.approved_at)
 AND NOT (
   OLD.review_state='PENDING' AND NEW.review_state='COD_PENDING' AND NEW.approved_amount IS NULL AND NEW.approved_by IS NULL AND NEW.approved_at IS NULL
   AND EXISTS(SELECT 1 FROM orders o JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=NEW.order_id AND o.state='COD_PENDING' AND o.payment_status='COD_PENDING' AND cod.status='COD_PENDING')
 )
 AND NOT (
   OLD.review_state='COD_PENDING' AND NEW.review_state='COD_PAID' AND NEW.approved_amount=(SELECT quoted_total_pkr FROM cod_order_details WHERE order_id=NEW.order_id)
   AND NEW.approved_by IS NOT NULL AND NEW.approved_at IS NOT NULL
   AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=NEW.order_id AND cod.status='PAID'
    AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr)
     OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND (mo.mo_amount_pkr=cod.quoted_total_pkr OR EXISTS(SELECT 1 FROM cod_mo_settlements s WHERE s.order_id=mo.order_id AND s.mo_amount_pkr=mo.mo_amount_pkr AND s.gross_payable_pkr=cod.quoted_total_pkr AND s.collected_amount_pkr=cod.quoted_total_pkr)))))
 )
 AND NOT (OLD.review_state IN ('PENDING','COD_PENDING') AND NEW.review_state='COD_PAID' AND NEW.approved_by IS NOT NULL AND NEW.approved_at IS NOT NULL
   AND EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=NEW.order_id AND h.gross_pkr=NEW.approved_amount))
BEGIN
  SELECT RAISE(ABORT,'COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION');
END;

DROP TRIGGER IF EXISTS cod_status_transition_guard;
CREATE TRIGGER cod_status_transition_guard
BEFORE UPDATE OF status ON cod_order_details
WHEN NEW.status<>OLD.status AND NOT (
  (OLD.status='COD_PENDING' AND NEW.status='PACKING') OR
  (OLD.status='PACKING' AND NEW.status='DISPATCHED') OR
  (OLD.status='DISPATCHED' AND NEW.status='DELIVERED') OR
  (OLD.status='DELIVERED' AND NEW.status='COLLECTION_PENDING') OR
  (OLD.status='COLLECTION_PENDING' AND NEW.status='PAID' AND EXISTS(
    SELECT 1 FROM cod_order_details cod WHERE cod.order_id=NEW.order_id AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND (mo.mo_amount_pkr=cod.quoted_total_pkr OR EXISTS(SELECT 1 FROM cod_mo_settlements s WHERE s.order_id=mo.order_id AND s.mo_amount_pkr=mo.mo_amount_pkr AND s.gross_payable_pkr=cod.quoted_total_pkr AND s.collected_amount_pkr=cod.quoted_total_pkr))))
  ))
)
 AND NOT (OLD.status IN ('COD_PENDING','PACKING') AND NEW.status='PAID' AND EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=NEW.order_id))
BEGIN
  SELECT RAISE(ABORT,'COD_STATE_TRANSITION_INVALID');
END;

DROP TRIGGER IF EXISTS cod_paid_status_guard;
CREATE TRIGGER cod_paid_status_guard
BEFORE UPDATE OF status ON cod_order_details
WHEN NEW.status='PAID'
 AND NOT (
   (NEW.test_hold=0 AND NEW.policy_revision IS NOT NULL AND NEW.policy_revision<>'unconfigured'
    AND length(NEW.collection_policy_hash)=64 AND length(NEW.remittance_policy_hash)=64
    AND NEW.collection_ref_hmac IS NOT NULL AND NEW.collection_amount_pkr=NEW.quoted_total_pkr
    AND NEW.remittance_ref_hmac IS NOT NULL AND NEW.remittance_amount_pkr=NEW.quoted_total_pkr)
   OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=NEW.order_id AND (mo.mo_amount_pkr=NEW.quoted_total_pkr OR EXISTS(SELECT 1 FROM cod_mo_settlements s WHERE s.order_id=mo.order_id AND s.mo_amount_pkr=mo.mo_amount_pkr AND s.gross_payable_pkr=NEW.quoted_total_pkr AND s.collected_amount_pkr=NEW.quoted_total_pkr)) AND NEW.test_hold=0)
 )
 AND NOT EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=NEW.order_id AND h.gross_pkr=NEW.quoted_total_pkr AND NEW.test_hold=0)
BEGIN
  SELECT RAISE(ABORT,'COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED');
END;

INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0071',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
