-- GFS-COD-SYNC-004 (owner, 2026-12-14). A parcel whose collected amount differs from the order's COD amount settles
-- only after the owner accepts that exact amount for that parcel. The order amount is never edited; the accepted
-- difference is recorded here beside it. No tolerance: any other amount is still refused.
CREATE TABLE IF NOT EXISTS cod_collection_adjustments (
  tracking_number TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  quoted_gross_pkr INTEGER NOT NULL CHECK(quoted_gross_pkr>0),
  collected_gross_pkr INTEGER NOT NULL CHECK(collected_gross_pkr>0 AND collected_gross_pkr<>quoted_gross_pkr),
  net_received_pkr INTEGER NOT NULL CHECK(net_received_pkr=collected_gross_pkr-75),
  reason TEXT NOT NULL CHECK(length(trim(reason))>=10),
  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS cod_collection_adjustment_immutable_update
BEFORE UPDATE ON cod_collection_adjustments
BEGIN SELECT RAISE(ABORT,'COD_COLLECTION_ADJUSTMENT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS cod_collection_adjustment_immutable_delete
BEFORE DELETE ON cod_collection_adjustments
BEGIN SELECT RAISE(ABORT,'COD_COLLECTION_ADJUSTMENT_IMMUTABLE'); END;

-- The 0071 guards, each with one added branch for an accepted adjustment.
DROP TRIGGER IF EXISTS historical_rcv_settlement_guard;
CREATE TRIGGER historical_rcv_settlement_guard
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
   AND (d.test_hold<>0 OR d.status NOT IN ('COD_PENDING','PACKING') OR (d.quoted_total_pkr<>NEW.gross_pkr AND NOT EXISTS(SELECT 1 FROM cod_collection_adjustments a WHERE a.order_id=NEW.order_id AND a.quoted_gross_pkr=d.quoted_total_pkr AND a.collected_gross_pkr=NEW.gross_pkr)) OR NEW.gross_basis<>'COD_QUOTE'))
 OR (NOT EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=NEW.order_id)
   AND (NEW.gross_basis<>'ORDER_PRICE_PLUS_COD_FEE' OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND (o.total_payable+125=NEW.gross_pkr OR EXISTS(SELECT 1 FROM cod_collection_adjustments a WHERE a.order_id=NEW.order_id AND a.quoted_gross_pkr=o.total_payable+125 AND a.collected_gross_pkr=NEW.gross_pkr)))))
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
 AND NOT EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=NEW.order_id AND (h.gross_pkr=NEW.quoted_total_pkr OR EXISTS(SELECT 1 FROM cod_collection_adjustments a WHERE a.order_id=h.order_id AND a.quoted_gross_pkr=NEW.quoted_total_pkr AND a.collected_gross_pkr=h.gross_pkr)) AND NEW.test_hold=0)
BEGIN
  SELECT RAISE(ABORT,'COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED');
END;

INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0074',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
