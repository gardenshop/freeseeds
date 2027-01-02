-- GFS-INTELLIGENT-RESPONSE-LOCK-001 (GFS-COEX-045). Additive. Nothing here can be sent until a Super Admin has approved
-- and activated it; the database itself refuses an unapproved activation and any edit of reviewed content.
CREATE TABLE IF NOT EXISTS response_intents (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 3 AND 60),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'ANSWER' CHECK(kind IN ('ANSWER','REMINDER')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- One row per version of one part of an intent: its matching rules or one of its four variants.
CREATE TABLE IF NOT EXISTS response_versions (
  id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL REFERENCES response_intents(id),
  part TEXT NOT NULL CHECK(part IN ('RULES','UR_TEXT','EN_TEXT','UR_VOICE','EN_VOICE')),
  version INTEGER NOT NULL CHECK(version>0),
  content_json TEXT NOT NULL CHECK(json_valid(content_json) AND length(content_json)<=12000),
  content_sha256 TEXT NOT NULL CHECK(length(content_sha256)=64),
  state TEXT NOT NULL CHECK(state IN ('DRAFT','APPROVED','ACTIVE','DISABLED')),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  approved_at TEXT,
  approved_by TEXT,
  state_at TEXT NOT NULL,
  state_by TEXT NOT NULL,
  UNIQUE(intent_id,part,version)
);
CREATE UNIQUE INDEX IF NOT EXISTS response_versions_one_active_uq ON response_versions(intent_id,part) WHERE state='ACTIVE';

CREATE TRIGGER IF NOT EXISTS response_versions_insert_guard BEFORE INSERT ON response_versions
WHEN NEW.state<>'DRAFT' AND NEW.created_by<>'migration-0085'
BEGIN SELECT RAISE(ABORT,'RESPONSE_MUST_START_AS_DRAFT'); END;
CREATE TRIGGER IF NOT EXISTS response_versions_content_guard BEFORE UPDATE OF id,intent_id,part,version,content_json,content_sha256,created_at,created_by ON response_versions
BEGIN SELECT RAISE(ABORT,'RESPONSE_VERSION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS response_versions_state_guard BEFORE UPDATE OF state ON response_versions
WHEN NOT ((OLD.state='DRAFT' AND NEW.state='APPROVED') OR (OLD.state IN ('APPROVED','DISABLED') AND NEW.state='ACTIVE') OR (OLD.state IN ('APPROVED','ACTIVE') AND NEW.state='DISABLED'))
  OR NEW.approved_at IS NULL OR NEW.approved_by IS NULL
BEGIN SELECT RAISE(ABORT,'RESPONSE_STATE_NOT_ALLOWED'); END;
CREATE TRIGGER IF NOT EXISTS response_versions_approval_guard BEFORE UPDATE OF approved_at,approved_by ON response_versions
WHEN OLD.state<>'DRAFT' OR NEW.state<>'APPROVED'
BEGIN SELECT RAISE(ABORT,'RESPONSE_APPROVAL_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS response_versions_delete_guard BEFORE DELETE ON response_versions
BEGIN SELECT RAISE(ABORT,'RESPONSE_HISTORY_KEPT'); END;

-- One row per customer message the bank looked at. input_text is private and is cleared after 30 days; audio is never stored.
CREATE TABLE IF NOT EXISTS response_turns (
  id TEXT PRIMARY KEY,
  inbound_hash TEXT NOT NULL UNIQUE,
  wa_id TEXT NOT NULL,
  input_kind TEXT NOT NULL CHECK(input_kind IN ('TEXT','VOICE')),
  stage TEXT NOT NULL,
  language TEXT CHECK(language IN ('ur','en')),
  input_text TEXT CHECK(input_text IS NULL OR length(input_text)<=2000),
  intent_id TEXT,
  rules_version INTEGER,
  response_part TEXT,
  response_version INTEGER,
  status TEXT NOT NULL CHECK(status IN ('CLAIMED','SENT','PARTIAL','NOT_SENT','UNKNOWN','REVIEW')),
  reason TEXT,
  outbound_key TEXT,
  review_state TEXT CHECK(review_state IN ('OPEN','RESOLVED')),
  resolved_at TEXT,
  resolved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS response_turns_created_idx ON response_turns(created_at);
CREATE INDEX IF NOT EXISTS response_turns_chat_idx ON response_turns(wa_id,created_at);

-- Free Workers AI quota, reserved before use. A reservation is never given back, so a crash cannot overspend.
CREATE TABLE IF NOT EXISTS ai_usage_reservations (
  inbound_hash TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  audio_seconds REAL NOT NULL,
  neurons INTEGER NOT NULL CHECK(neurons>0),
  status TEXT NOT NULL CHECK(status IN ('RESERVED','USED','FAILED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_usage_day_idx ON ai_usage_reservations(day);

-- The owner-approved pilot recordings (GFS-COEX-VOICE-PILOT-001) enter the bank exactly as they are live.
INSERT OR IGNORE INTO response_intents(id,name,category,kind,enabled,created_at,created_by,updated_at,updated_by) VALUES
 ('reminder.v01','Voice reminder V01','Reminders','REMINDER',1,'2027-01-01T07:57:00.000Z','migration-0085','2027-01-01T07:57:00.000Z','migration-0085'),
 ('reminder.v02','Voice reminder V02','Reminders','REMINDER',1,'2026-12-31T19:58:00.000Z','migration-0085','2026-12-31T19:58:00.000Z','migration-0085'),
 ('reminder.v03','Voice reminder V03','Reminders','REMINDER',1,'2026-12-31T19:58:00.000Z','migration-0085','2026-12-31T19:58:00.000Z','migration-0085');
INSERT OR IGNORE INTO response_versions(id,intent_id,part,version,content_json,content_sha256,state,created_at,created_by,approved_at,approved_by,state_at,state_by) VALUES
 ('reminder.v01.UR_VOICE.1','reminder.v01','UR_VOICE',1,'{"key":"voice/v01-a2cdb4cc800d.ogg","sha256":"a2cdb4cc800d0845a814a9206141df001587f8a9efbcd783ab3c6e6390ceb94b","durationMs":11784,"script":"Owner-approved recording of 2027-01-01, beginning \"فری بیجوں\"."}','d687e1c9385e5da40bb0eca5f0cfbaa927f990215e24880fe7f1221534c75ce1','ACTIVE','2027-01-01T07:57:00.000Z','migration-0085','2027-01-01T07:57:00.000Z','owner','2027-01-01T07:57:00.000Z','owner'),
 ('reminder.v02.UR_VOICE.1','reminder.v02','UR_VOICE',1,'{"key":"voice/v02-96cace1448ed.ogg","sha256":"96cace1448eda747eda54b7d83a40e9af0b5d36b4718107d63221918695ca1d0","durationMs":6648,"script":"اگر آپ کو آرڈر کا بٹن نہیں مل رہا تو اسی پیغام کے بالکل نیچے آرڈر کریں والا بٹن دبائیں۔"}','579babfe1bbf19b0ca6e88b1f9f8157159c64f302e48781c95b47907a2f0f818','ACTIVE','2026-12-31T19:58:00.000Z','migration-0085','2026-12-31T19:58:00.000Z','owner','2026-12-31T19:58:00.000Z','owner'),
 ('reminder.v03.UR_VOICE.1','reminder.v03','UR_VOICE',1,'{"key":"voice/v03-5334ed4fcaa0.ogg","sha256":"5334ed4fcaa09fde03256569afd5421d5d5c52f833537767054af2e048e92142","durationMs":11400,"script":"آرڈر کرنا بہت آسان ہے۔ نیچے آرڈر کریں والا بٹن دبائیں۔ اگر پھر بھی کوئی مشکل ہے تو اپنا سوال بتائیں، ہماری ٹیم آپ کی مدد کرے گی۔"}','2bc5c6f3d296edc9eaa48c297d3d4100c0214a911d59d4265cf7ecc6aeeb1a1f','ACTIVE','2026-12-31T19:58:00.000Z','migration-0085','2026-12-31T19:58:00.000Z','owner','2026-12-31T19:58:00.000Z','owner');
