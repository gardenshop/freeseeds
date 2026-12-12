-- META-CTWA-ATTRIBUTION-001: first-touch and last-touch Click-to-WhatsApp referral per sender.
-- Additive: one new table and one index; no change to any existing table or trigger, so every earlier Worker
-- version keeps running. Written only when CTWA_ATTRIBUTION_CAPTURE=true. FIRST is never overwritten.
-- Stores only the minimized referral fields Meta supplies; never message text or media.
CREATE TABLE IF NOT EXISTS ctwa_attribution_touches (
  wa_id TEXT NOT NULL,
  touch_kind TEXT NOT NULL CHECK(touch_kind IN ('FIRST','LAST')),
  ctwa_clid TEXT,
  source_id TEXT,
  source_type TEXT,
  source_url TEXT,
  headline TEXT,
  body TEXT,
  inbound_event_id TEXT NOT NULL,
  received_at TEXT NOT NULL,
  PRIMARY KEY (wa_id, touch_kind)
);
CREATE INDEX IF NOT EXISTS ctwa_attribution_touches_source_idx ON ctwa_attribution_touches(source_id, received_at);
