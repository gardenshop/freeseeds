-- GFS-COD-SYNC-002 (owner, 2026-12-14). An actual receipt date recorded after a parcel was settled on an estimate.
-- The settlement ledger stays immutable; the actual date is added beside it, once, and overrides the estimate.
CREATE TABLE IF NOT EXISTS historical_rcv_receipt_dates (
  order_id TEXT PRIMARY KEY REFERENCES historical_rcv_settlements(order_id),
  receipt_date TEXT NOT NULL CHECK(receipt_date=date(receipt_date)),
  source_sheet TEXT NOT NULL,
  source_row INTEGER NOT NULL,
  workbook_sha256 TEXT NOT NULL CHECK(length(workbook_sha256)=64),
  recorded_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS historical_rcv_receipt_date_guard
BEFORE INSERT ON historical_rcv_receipt_dates
WHEN NOT EXISTS(SELECT 1 FROM historical_rcv_settlements h WHERE h.order_id=NEW.order_id
  AND h.payment_date_basis='ESTIMATED' AND NEW.receipt_date>=h.dispatch_date AND NEW.receipt_date<=date(NEW.recorded_at,'+1 day'))
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_RECEIPT_DATE_NOT_ALLOWED'); END;
CREATE TRIGGER IF NOT EXISTS historical_rcv_receipt_date_immutable_update
BEFORE UPDATE ON historical_rcv_receipt_dates
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_RECEIPT_DATE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS historical_rcv_receipt_date_immutable_delete
BEFORE DELETE ON historical_rcv_receipt_dates
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_RECEIPT_DATE_IMMUTABLE'); END;

INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0073',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
