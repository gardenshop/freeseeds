-- GFS-WA-ZERO-PAID-MESSAGING-001. Additive only.
CREATE TABLE IF NOT EXISTS free_service_reservations (
  id TEXT PRIMARY KEY,
  sender TEXT NOT NULL CHECK (sender IN ('PRIMARY','COEX')),
  recipient_digits TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_free_service_reservations_sender ON free_service_reservations(sender, created_at);
CREATE TABLE IF NOT EXISTS messaging_blocks (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  wa_id TEXT NOT NULL,
  sender TEXT NOT NULL CHECK (sender IN ('PRIMARY','COEX')),
  order_id TEXT,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  handled_at TEXT,
  handled_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_messaging_blocks_open ON messaging_blocks(handled_at, created_at);
CREATE INDEX IF NOT EXISTS idx_messaging_blocks_chat ON messaging_blocks(wa_id, created_at);
