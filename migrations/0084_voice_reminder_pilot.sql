-- GFS-COEX-VOICE-PILOT-001. Additive. A journey starts when a welcome is sent to a pilot tester; at most three
-- reminders per journey, each claimed once. No message content is stored.
CREATE TABLE IF NOT EXISTS voice_journeys (
  id TEXT PRIMARY KEY,
  wa_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  stopped_at TEXT,
  stop_reason TEXT,
  review_at TEXT,
  blocked_reason TEXT
);
CREATE INDEX IF NOT EXISTS voice_journeys_chat_idx ON voice_journeys(wa_id, started_at);
CREATE INDEX IF NOT EXISTS voice_journeys_started_idx ON voice_journeys(started_at);

CREATE TABLE IF NOT EXISTS voice_reminders (
  journey_id TEXT NOT NULL REFERENCES voice_journeys(id),
  episode INTEGER NOT NULL CHECK(episode BETWEEN 1 AND 3),
  trigger_kind TEXT NOT NULL CHECK(trigger_kind IN ('TIMER','MESSAGE')),
  inbound_hash TEXT UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('CLAIMED','SENT','CONTROL_ONLY','PARTIAL','BLOCKED','FAILED','UNKNOWN')),
  reason TEXT,
  claimed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (journey_id, episode)
);
