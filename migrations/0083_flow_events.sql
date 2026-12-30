-- GFS-LEAD-FUNNEL-001. Additive only. One row per form session, event and screen: repeats raise `hits` instead of adding
-- rows. It holds step names and times, never an answer, a name, a number or a message.
CREATE TABLE IF NOT EXISTS whatsapp_flow_events (
  token_hash TEXT NOT NULL,
  event TEXT NOT NULL CHECK(event IN ('INVITED','OPENED','SHOWN','ERROR','ORDERED')),
  screen TEXT NOT NULL DEFAULT '',
  hits INTEGER NOT NULL DEFAULT 1,
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  source TEXT CHECK(source IN ('AD','DIRECT','REMINDER')),
  ad_id TEXT,
  test INTEGER NOT NULL DEFAULT 0 CHECK(test IN (0,1)),
  outbound_key TEXT,
  inbound_event_hash TEXT,
  PRIMARY KEY(token_hash,event,screen)
);
CREATE INDEX IF NOT EXISTS whatsapp_flow_events_invited_idx ON whatsapp_flow_events(first_at) WHERE event='INVITED';
