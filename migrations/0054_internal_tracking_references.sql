-- GFS-NEXT-V2 candidate. Not applied to production.
-- Internal VPL/RGL article references, one per order, numbered per Karachi month.
-- A reference here is not a Pakistan Post booking or registration.
CREATE TABLE IF NOT EXISTS tracking_reference_sequences (
  prefix TEXT NOT NULL CHECK(prefix IN ('VPL','RGL')),
  month TEXT NOT NULL CHECK(length(month)=4),
  next_sequence INTEGER NOT NULL CHECK(next_sequence BETWEEN 2 AND 10000),
  PRIMARY KEY(prefix,month)
);
CREATE TABLE IF NOT EXISTS tracking_references (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  reference TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL CHECK(prefix IN ('VPL','RGL')),
  month TEXT NOT NULL,
  sequence INTEGER NOT NULL CHECK(sequence BETWEEN 1 AND 9999),
  allocated_by TEXT NOT NULL,
  allocated_at TEXT NOT NULL,
  UNIQUE(prefix,month,sequence)
);
CREATE TRIGGER IF NOT EXISTS tracking_references_immutable_update
BEFORE UPDATE ON tracking_references
BEGIN SELECT RAISE(ABORT,'TRACKING_REFERENCE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS tracking_references_immutable_delete
BEFORE DELETE ON tracking_references
BEGIN SELECT RAISE(ABORT,'TRACKING_REFERENCE_IMMUTABLE'); END;
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0054',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
