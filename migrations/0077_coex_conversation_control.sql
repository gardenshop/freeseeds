-- GFS-WA-COEX-005: coexistence conversation control. ADDITIVE ONLY (GFS-MIGRATION-ADDITIVE-001): new tables, no change to
-- any existing table, safe for every earlier Worker and rollback. Inert unless COEX_ENABLED="true" (default off).
-- No message bodies, no history and no contact content are stored here.

-- One row per customer chat that a human has touched. A chat without a row is BOT_ACTIVE.
CREATE TABLE IF NOT EXISTS coex_conversation_control (
  wa_id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('BOT_ACTIVE','HUMAN_ACTIVE','BOT_PAUSED','BOT_RESUMED','CONVERSATION_CLOSED')),
  version INTEGER NOT NULL DEFAULT 1,
  human_until TEXT,
  last_echo_id TEXT,
  last_echo_at TEXT,
  resumed_at TEXT,
  updated_at TEXT NOT NULL
);

-- Exactly-once record of every staff-message echo (smb_message_echoes). The id is Meta's message id.
-- outcome CLAIMED means the echo was received but not yet finalised; a redelivery re-applies it (the transition is idempotent).
CREATE TABLE IF NOT EXISTS coex_echo_events (
  echo_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL,
  echo_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Daily per-field outcome counters, so history, contact sync and unknown fields are accounted for without storing content.
CREATE TABLE IF NOT EXISTS coex_field_counters (
  day TEXT NOT NULL,
  field TEXT NOT NULL,
  outcome TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, field, outcome)
);
