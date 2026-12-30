-- GFS-SMART-REMINDER-001. Additive only. One row per customer per experiment, in both groups, so nobody is reminded
-- twice and the two groups can be compared. Nothing is sent until the configuration row reminder.smart turns it on.
CREATE TABLE IF NOT EXISTS smart_reminders (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  experiment TEXT NOT NULL,
  wa_id TEXT NOT NULL,
  segment TEXT NOT NULL CHECK(segment IN ('NOT_STARTED','INCOMPLETE','ADVANCE_PENDING')),
  arm TEXT NOT NULL CHECK(arm IN ('REMIND','HOLDOUT','TESTER')),
  status TEXT NOT NULL CHECK(status IN ('HOLDOUT','CLAIMED','SENT','NOT_SENT')),
  order_id TEXT REFERENCES orders(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS smart_reminders_experiment_idx ON smart_reminders(experiment,created_at);
CREATE INDEX IF NOT EXISTS whatsapp_flow_drafts_created_idx ON whatsapp_flow_drafts(created_at);
