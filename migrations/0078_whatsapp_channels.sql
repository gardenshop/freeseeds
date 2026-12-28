-- GFS-WA-UNIFIED-ORDER-FLOW-001. One order system for two WhatsApp numbers. Additive: three new tables only.
-- Which number a customer's chat row currently belongs to. No row means the original number.
CREATE TABLE IF NOT EXISTS conversation_channels (
  wa_id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('PRIMARY','COEX')),
  updated_at TEXT NOT NULL
);
-- The parked chat of the number the customer is not currently writing to.
CREATE TABLE IF NOT EXISTS conversation_channel_state (
  wa_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('PRIMARY','COEX')),
  state TEXT NOT NULL,
  state_data TEXT NOT NULL,
  last_inbound_message_id TEXT,
  last_inbound_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (wa_id, channel)
);
-- The number each order was placed on. No row means the original number. Written once.
CREATE TABLE IF NOT EXISTS order_channels (
  order_id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('PRIMARY','COEX')),
  phone_number_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS order_channels_channel_idx ON order_channels(channel, order_id);

-- The number an ad click arrived on. A click is reported only for an order placed on that same number.
CREATE TABLE IF NOT EXISTS ctwa_click_channels (
  ctwa_clid TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('PRIMARY','COEX')),
  created_at TEXT NOT NULL
);
