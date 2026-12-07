-- GFS-NEXT-V2 candidate. Not applied to production.
-- Payment and Cash on Delivery audit rows are a ledger: they are added, never changed or removed.
CREATE TRIGGER IF NOT EXISTS financial_audit_append_only_update
BEFORE UPDATE ON audit_log
WHEN OLD.action GLOB 'PAYMENT_*' OR OLD.action GLOB 'COD_*'
BEGIN SELECT RAISE(ABORT,'FINANCIAL_AUDIT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS financial_audit_append_only_delete
BEFORE DELETE ON audit_log
WHEN OLD.action GLOB 'PAYMENT_*' OR OLD.action GLOB 'COD_*'
BEGIN SELECT RAISE(ABORT,'FINANCIAL_AUDIT_IMMUTABLE'); END;
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0055',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
