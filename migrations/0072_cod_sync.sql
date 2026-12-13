-- GFS-COD-SYNC-001 (owner, 2026-12-13). Daily synchronisation of received COD money.
-- Tables for signed requests, per-parcel outcomes and run health. No name, phone or address is stored.
CREATE TABLE IF NOT EXISTS cod_sync_records (
  tracking_number TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  decision TEXT NOT NULL,
  order_id TEXT REFERENCES orders(id),
  net_pkr INTEGER NOT NULL DEFAULT 0,
  gross_pkr INTEGER NOT NULL DEFAULT 0,
  source_sheet TEXT NOT NULL,
  source_row INTEGER NOT NULL,
  dispatch_date TEXT NOT NULL,
  receipt_date TEXT,
  workbook_sha256 TEXT NOT NULL,
  first_detected_at TEXT NOT NULL,
  synced_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  retry_requested INTEGER NOT NULL DEFAULT 0 CHECK(retry_requested IN (0,1))
);
CREATE TABLE IF NOT EXISTS cod_sync_runs (
  id TEXT PRIMARY KEY,
  ran_at TEXT NOT NULL,
  workbook_sha256 TEXT NOT NULL,
  parcels INTEGER NOT NULL,
  unchanged INTEGER NOT NULL,
  duplicates INTEGER NOT NULL,
  records INTEGER NOT NULL,
  settled INTEGER NOT NULL,
  settled_net_pkr INTEGER NOT NULL,
  exceptions INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cod_sync_nonces (nonce TEXT PRIMARY KEY, used_at TEXT NOT NULL);

-- A parcel already dispatched or delivered in the system may also be settled from the workbook.
-- These are the 0071 guards with the longer list of open states.

DROP TRIGGER IF EXISTS historical_rcv_settlement_guard;
CREATE TRIGGER historical_rcv_settlement_guard
BEFORE INSERT ON historical_rcv_settlements
WHEN NEW.payment_date>date(NEW.settled_at)
 OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.test_order=0 AND o.financial_fulfillment_hold=0
   AND o.archived_at IS NULL AND o.cancelled_at IS NULL AND o.state=NEW.prior_state AND o.payment_status=NEW.prior_payment_status
   AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING','PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND o.payment_status<>'PAID')
 OR EXISTS(SELECT 1 FROM payments p WHERE p.order_id=NEW.order_id AND (p.approved_amount IS NOT NULL OR p.review_state IN ('APPROVED','REVIEW','COD_PAID')))
 OR EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_mo_receipts m WHERE m.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_historical_mo_receipts m WHERE m.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM historical_owner_confirmations c WHERE c.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=NEW.order_id
   AND (d.test_hold<>0 OR d.status NOT IN ('COD_PENDING','PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') OR d.quoted_total_pkr<>NEW.gross_pkr OR NEW.gross_basis<>'COD_QUOTE'))
 OR (NOT EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=NEW.order_id)
   AND (NEW.gross_basis<>'ORDER_PRICE_PLUS_COD_FEE' OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.total_payable+125=NEW.gross_pkr)))
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_SETTLEMENT_NOT_ALLOWED'); END;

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
 AND NOT (OLD.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING','PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=OLD.id))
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
 AND NOT (OLD.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING','PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=OLD.id))
BEGIN
  SELECT RAISE(ABORT,'COD_STATE_TRANSITION_INVALID');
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
 AND NOT (OLD.status IN ('COD_PENDING','PACKING','DISPATCHED','DELIVERED','COLLECTION_PENDING') AND NEW.status='PAID' AND EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=NEW.order_id))
BEGIN
  SELECT RAISE(ABORT,'COD_STATE_TRANSITION_INVALID');
END;

INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0072',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
