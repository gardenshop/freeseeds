-- GFS-WA-COEX-009: staging-only onboarding record. NOT a shipped migration and never applied to production.
-- Holds the Embedded Signup result for the secondary number. The business token is stored only AES-GCM encrypted
-- (key in the Worker secret COEX_TOKEN_KEY); no plaintext token, code or message content is ever stored.
CREATE TABLE IF NOT EXISTS coex_signup_state (
  state_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  used_at TEXT
);
CREATE TABLE IF NOT EXISTS coex_onboarding (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL,
  waba_id TEXT,
  phone_number_id TEXT,
  business_id TEXT,
  token_ciphertext TEXT,
  token_iv TEXT,
  token_expires_at TEXT,
  scopes_ok INTEGER NOT NULL DEFAULT 0,
  is_on_biz_app INTEGER,
  platform_type TEXT,
  subscribed_at TEXT,
  contacts_sync_request_id TEXT,
  history_sync_request_id TEXT,
  error_code TEXT
);
