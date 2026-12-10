-- GFS-NEXT-V2 candidate (Task087). Not applied to production without exact owner approval.
-- Purely additive: no existing table, index, trigger or row is altered, dropped, updated or deleted, so the live
-- Worker and its rollback keep working on this schema.
--   1. T+20 reminder (GFS-REMINDER-DELIVERY-001). order_confirmation_intent_stages keeps its (10,25,30) constraint;
--      the T+20 row lives in its own table with the same shape. Two new triggers suppress it exactly when the
--      existing triggers suppress T+10/T+25.
--   2. Fallback authorization (GFS-COD-FALLBACK-001): the customer's affirmative tap on a prompt that disclosed the
--      exact COD payable and the fallback terms. Immutable, one per intent, bound to the intent's own quote.
--   3. Fallback conversion: one immutable row per converted order.
--   4. Operator review: an unpaid order whose customer was never reached, or whose authorized fallback cannot be
--      applied, is held for review instead of expiring silently or converting.

CREATE TABLE IF NOT EXISTS order_confirmation_intent_followup_stages (
  intent_id TEXT NOT NULL REFERENCES order_confirmation_intents(intent_id),
  stage_minutes INTEGER NOT NULL CHECK(stage_minutes=20),
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','QUEUED','SENT','SUPPRESSED','SKIPPED','EXPIRED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(intent_id,stage_minutes)
);
CREATE INDEX IF NOT EXISTS order_confirmation_intent_followup_stages_due_idx
  ON order_confirmation_intent_followup_stages(status,due_at,stage_minutes);

CREATE TRIGGER IF NOT EXISTS order_intent_followup_suppress_from_order
AFTER UPDATE OF state,payment_status ON orders
WHEN (NEW.state IS NOT OLD.state OR NEW.payment_status IS NOT OLD.payment_status)
 AND NEW.state IN ('PAID','PAYMENT_REVIEW','COD_PENDING','CANCELLED','EXPIRED')
BEGIN UPDATE order_confirmation_intent_followup_stages SET status='SUPPRESSED',last_error='INTENT_NO_LONGER_UNRESOLVED',updated_at=NEW.updated_at
  WHERE intent_id IN (SELECT intent_id FROM order_confirmation_intents WHERE order_id=NEW.id) AND status IN ('PENDING','QUEUED');
END;

CREATE TRIGGER IF NOT EXISTS order_intent_followup_suppress_from_payment_review
AFTER UPDATE OF review_state ON payments
WHEN NEW.review_state='REVIEW'
BEGIN UPDATE order_confirmation_intent_followup_stages SET status='SUPPRESSED',last_error='PAYMENT_REVIEW_PROTECTED',updated_at=NEW.updated_at
  WHERE intent_id IN (SELECT intent_id FROM order_confirmation_intents WHERE order_id=NEW.order_id) AND status IN ('PENDING','QUEUED');
END;

CREATE TABLE IF NOT EXISTS order_intent_cod_fallback_authorizations (
  intent_id TEXT PRIMARY KEY REFERENCES order_confirmation_intents(intent_id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  advance_total_pkr INTEGER NOT NULL CHECK(advance_total_pkr>0),
  cod_fee_pkr INTEGER NOT NULL CHECK(cod_fee_pkr=125),
  cod_total_pkr INTEGER NOT NULL,
  terms_version TEXT NOT NULL,
  disclosure_sha256 TEXT NOT NULL CHECK(length(disclosure_sha256)=64),
  locale TEXT NOT NULL CHECK(locale IN ('en','ur')),
  consent_action TEXT NOT NULL CHECK(consent_action IN ('PAY_ADVANCE','CONFIRM_ORDER')),
  consent_event_sha256 TEXT NOT NULL UNIQUE CHECK(length(consent_event_sha256)=64),
  authorized_at TEXT NOT NULL,
  CHECK(cod_total_pkr=advance_total_pkr+cod_fee_pkr)
);
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_authorization_matches_intent
BEFORE INSERT ON order_intent_cod_fallback_authorizations
WHEN NOT EXISTS(SELECT 1 FROM order_confirmation_intents i WHERE i.intent_id=NEW.intent_id AND i.order_id=NEW.order_id
  AND i.cod_enabled=1 AND i.advance_total_pkr=NEW.advance_total_pkr AND i.cod_fee_pkr=NEW.cod_fee_pkr AND i.cod_total_pkr=NEW.cod_total_pkr
  AND i.state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING'))
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_AUTHORIZATION_MISMATCH'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_authorization_immutable_update
BEFORE UPDATE ON order_intent_cod_fallback_authorizations
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_AUTHORIZATION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_authorization_immutable_delete
BEFORE DELETE ON order_intent_cod_fallback_authorizations
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_AUTHORIZATION_IMMUTABLE'); END;

CREATE TABLE IF NOT EXISTS order_intent_cod_fallback_conversions (
  conversion_id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL UNIQUE REFERENCES order_intent_cod_fallback_authorizations(intent_id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  cod_total_pkr INTEGER NOT NULL CHECK(cod_total_pkr>0),
  reminders_delivered INTEGER NOT NULL CHECK(reminders_delivered BETWEEN 1 AND 3),
  converted_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_conversion_requires_authorization
BEFORE INSERT ON order_intent_cod_fallback_conversions
WHEN NOT EXISTS(SELECT 1 FROM order_intent_cod_fallback_authorizations a WHERE a.intent_id=NEW.intent_id AND a.order_id=NEW.order_id AND a.cod_total_pkr=NEW.cod_total_pkr)
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_NOT_AUTHORIZED'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_conversion_immutable_update
BEFORE UPDATE ON order_intent_cod_fallback_conversions
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_CONVERSION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_conversion_immutable_delete
BEFORE DELETE ON order_intent_cod_fallback_conversions
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_CONVERSION_IMMUTABLE'); END;

-- Operator review. Opened once per intent; closed once with an actor and outcome; never deleted.
CREATE TABLE IF NOT EXISTS order_intent_reviews (
  intent_id TEXT PRIMARY KEY REFERENCES order_confirmation_intents(intent_id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  reason TEXT NOT NULL CHECK(reason IN ('NO_REMINDER_DELIVERED','FALLBACK_NOT_DELIVERABLE','FALLBACK_POLICY_CHANGED','FALLBACK_CONVERSION_FAILED','LATE_PAYMENT_EVIDENCE')),
  details_json TEXT NOT NULL DEFAULT '{}',
  opened_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT,
  resolution TEXT CHECK(resolution IS NULL OR resolution IN ('EXPIRED_BY_OPERATOR','CUSTOMER_CONFIRMED','PAID','CANCELLED_BY_CUSTOMER')),
  CHECK((resolved_at IS NULL AND resolved_by IS NULL AND resolution IS NULL) OR (resolved_at IS NOT NULL AND resolved_by IS NOT NULL AND resolution IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS order_intent_reviews_open_idx ON order_intent_reviews(resolved_at,opened_at);
CREATE TRIGGER IF NOT EXISTS order_intent_reviews_close_once
BEFORE UPDATE ON order_intent_reviews
WHEN OLD.resolved_at IS NOT NULL OR NEW.intent_id IS NOT OLD.intent_id OR NEW.order_id IS NOT OLD.order_id OR NEW.reason IS NOT OLD.reason
  OR NEW.opened_at IS NOT OLD.opened_at OR NEW.details_json IS NOT OLD.details_json
BEGIN SELECT RAISE(ABORT,'ORDER_INTENT_REVIEW_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_reviews_no_delete
BEFORE DELETE ON order_intent_reviews
BEGIN SELECT RAISE(ABORT,'ORDER_INTENT_REVIEW_IMMUTABLE'); END;

INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0061',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
