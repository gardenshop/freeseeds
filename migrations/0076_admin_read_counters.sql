-- Task138: additive objects for two Admin reads above the 10,000-row limit (GFS-TASK126), measured read-only on
-- production 2026-12-24: the Conversations totals (~16,500 rows per load, a full count) and the legacy per-customer
-- message history (~104,000 rows per load, no index on customer_id). Forward-only; no existing row changes.
CREATE INDEX IF NOT EXISTS outbound_messages_customer_created_idx ON outbound_messages(customer_id, created_at);

-- Exact conversation count kept by triggers. Both conversation writes are INSERT ... ON CONFLICT DO UPDATE upserts:
-- a conflict fires only UPDATE triggers, so the count changes only for a genuinely new or deleted row.
CREATE TABLE IF NOT EXISTS admin_row_counts (
  table_name TEXT PRIMARY KEY CHECK(table_name IN ('whatsapp_conversations')),
  row_count INTEGER NOT NULL CHECK(row_count >= 0),
  updated_at TEXT NOT NULL
);
INSERT OR REPLACE INTO admin_row_counts(table_name,row_count,updated_at)
SELECT 'whatsapp_conversations',COUNT(*),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM whatsapp_conversations;
CREATE TRIGGER IF NOT EXISTS whatsapp_conversations_count_insert AFTER INSERT ON whatsapp_conversations
BEGIN
  UPDATE admin_row_counts SET row_count=row_count+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE table_name='whatsapp_conversations';
END;
CREATE TRIGGER IF NOT EXISTS whatsapp_conversations_count_delete AFTER DELETE ON whatsapp_conversations
BEGIN
  UPDATE admin_row_counts SET row_count=row_count-1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE table_name='whatsapp_conversations';
END;
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0076',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
