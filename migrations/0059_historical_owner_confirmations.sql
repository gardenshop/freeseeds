-- GFS-NEXT-V2 candidate. Not applied to production.
-- GFS-HISTORICAL-RECONCILIATION-001: what the owner attests about historical orders. Orders, payments and
-- amounts are not rewritten; an attested order is closed to later workflow changes.
CREATE TABLE IF NOT EXISTS historical_owner_confirmations (
  order_id TEXT NOT NULL REFERENCES orders(id),
  dimension TEXT NOT NULL CHECK(dimension IN ('PAYMENT','DISPATCH','DELIVERY')),
  amount_pkr INTEGER NOT NULL CHECK(amount_pkr>0),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 300),
  attested_by TEXT NOT NULL,
  attested_at TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  PRIMARY KEY(order_id,dimension)
);
CREATE INDEX IF NOT EXISTS historical_owner_confirmations_batch ON historical_owner_confirmations(batch_id);

CREATE TRIGGER IF NOT EXISTS historical_owner_confirmations_immutable_update
BEFORE UPDATE ON historical_owner_confirmations
BEGIN SELECT RAISE(ABORT,'HISTORICAL_CONFIRMATION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS historical_owner_confirmations_immutable_delete
BEFORE DELETE ON historical_owner_confirmations
BEGIN SELECT RAISE(ABORT,'HISTORICAL_CONFIRMATION_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS historical_confirmed_order_locked
BEFORE UPDATE OF state,payment_status ON orders
WHEN (NEW.state IS NOT OLD.state OR NEW.payment_status IS NOT OLD.payment_status)
  AND EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'HISTORICAL_OWNER_CONFIRMED_ORDER_LOCKED'); END;
CREATE TRIGGER IF NOT EXISTS historical_confirmed_payment_locked
BEFORE UPDATE OF review_state,approved_amount ON payments
WHEN (NEW.review_state IS NOT OLD.review_state OR NEW.approved_amount IS NOT OLD.approved_amount)
  AND EXISTS(SELECT 1 FROM historical_owner_confirmations h WHERE h.order_id=OLD.order_id)
BEGIN SELECT RAISE(ABORT,'HISTORICAL_OWNER_CONFIRMED_ORDER_LOCKED'); END;

INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0059',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
