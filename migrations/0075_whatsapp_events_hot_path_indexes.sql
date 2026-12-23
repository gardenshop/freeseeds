-- Task126: additive indexes for the three hottest D1 reads (about 1.08 billion rows read per day by full scans of whatsapp_events).
-- Forward-only, no data change.
CREATE INDEX IF NOT EXISTS whatsapp_events_correlation_idx ON whatsapp_events(correlation_id);
CREATE INDEX IF NOT EXISTS whatsapp_events_type_status_created_idx ON whatsapp_events(event_type, status, created_at, id);
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0075',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
