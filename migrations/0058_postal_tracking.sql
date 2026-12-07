-- GFS-NEXT-V2 candidate. Not applied to production.
-- Postal sync state and verified events. Nothing writes here until an authorized provider exists.
CREATE TABLE IF NOT EXISTS postal_shipments (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  tracking_number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'LABEL_PREPARED',
  next_check_at TEXT NOT NULL,
  lease_until TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  needs_review INTEGER NOT NULL DEFAULT 0 CHECK(needs_review IN (0,1)),
  stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN (0,1))
);
CREATE INDEX IF NOT EXISTS postal_shipments_due ON postal_shipments(stopped,next_check_at);
CREATE TABLE IF NOT EXISTS postal_events (
  dedupe_key TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES postal_shipments(order_id),
  status TEXT NOT NULL,
  provider_status TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  source TEXT NOT NULL,
  notified_at TEXT
);
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0058',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
