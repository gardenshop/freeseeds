-- GFS-NEXT-V2 candidate. Not applied to production.
-- One row per inbound chat message being handled, so a later message waits for an earlier one.
-- Rows hold only hashes and are removed when handling ends.
CREATE TABLE IF NOT EXISTS whatsapp_chat_turns (
  event_hash TEXT PRIMARY KEY,
  chat_hash TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  claimed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS whatsapp_chat_turns_chat ON whatsapp_chat_turns(chat_hash);
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0056',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
