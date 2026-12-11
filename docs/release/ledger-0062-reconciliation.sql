-- GFS-MIGRATION-LEDGER-001 (Task108): ledger-only reconciliation for migration 0062. NOT applied; needs owner approval.
-- Migration 0062 (unmatched_payment_receipts + 2 indexes) was applied exactly once on 2026-12-11 (Task107, ~09:20Z) from the approved
-- file; that file writes no row to cod_schema_migrations. This inserts that one missing ledger row and changes no other data.
-- Never rerun 0062 itself. INSERT OR IGNORE makes this repeatable without a second row.
INSERT OR IGNORE INTO cod_schema_migrations(version, applied_at) VALUES ('0062', '2026-12-11T09:20:00Z');
