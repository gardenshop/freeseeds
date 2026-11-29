-- Test-only schema fixture mirroring already-applied production migrations 0043-0048.
-- Never referenced by Wrangler and never applied to any remote database.
CREATE INDEX IF NOT EXISTS orders_updated_id_idx ON orders(updated_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS orders_recovery_candidate_idx ON orders(archived_at,payment_status,state,created_at,id);
CREATE INDEX IF NOT EXISTS outbound_messages_order_kind_status_idx ON outbound_messages(order_id,kind,status,updated_at DESC,id);
CREATE INDEX IF NOT EXISTS outbound_messages_updated_order_idx ON outbound_messages(updated_at DESC,order_id,id);
CREATE INDEX IF NOT EXISTS outbound_messages_kind_status_key_idx ON outbound_messages(kind,status,idempotency_key);
CREATE INDEX IF NOT EXISTS outbox_jobs_kind_status_available_idx ON outbox_jobs(kind,status,available_at,id);
CREATE INDEX IF NOT EXISTS outbox_jobs_updated_entity_kind_idx ON outbox_jobs(updated_at DESC,entity_id,kind,id);
CREATE INDEX IF NOT EXISTS payments_updated_order_idx ON payments(updated_at DESC,order_id,id);
CREATE INDEX IF NOT EXISTS cod_order_details_updated_order_idx ON cod_order_details(updated_at DESC,order_id);
CREATE INDEX IF NOT EXISTS payment_reminder_v2_stage_schedule_status_due_idx ON payment_reminder_v2_stages(schedule_id,status,due_at,stage_minutes);
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at) VALUES('0043',strftime('%Y-%m-%dT%H:%M:%fZ','now'));

CREATE INDEX IF NOT EXISTS whatsapp_events_created_type_id_idx ON whatsapp_events(created_at,event_type,provider_event_id);
CREATE INDEX IF NOT EXISTS whatsapp_conversations_last_inbound_created_idx ON whatsapp_conversations(last_inbound_at,created_at,wa_id);
CREATE INDEX IF NOT EXISTS orders_created_id_idx ON orders(created_at,id);

CREATE TABLE IF NOT EXISTS admin_message_history (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES whatsapp_conversations(id),
  direction TEXT NOT NULL CHECK(direction IN ('INBOUND','OUTBOUND')),
  message_kind TEXT NOT NULL CHECK(message_kind IN ('TEXT','MEDIA','INTERACTIVE','FLOW','TEMPLATE')),
  status TEXT NOT NULL CHECK(status IN ('RECEIVED','SENT','DELIVERED','READ','FAILED')),
  status_rank INTEGER NOT NULL DEFAULT 0 CHECK(status_rank >= 0),
  provider_message_id TEXT,
  provider_event_id TEXT,
  idempotency_key TEXT,
  occurred_at TEXT NOT NULL,
  text_body TEXT CHECK(text_body IS NULL OR length(text_body) <= 4000),
  interactive_id TEXT CHECK(interactive_id IS NULL OR length(interactive_id) <= 200),
  interactive_title TEXT CHECK(interactive_title IS NULL OR length(interactive_title) <= 200),
  media_mime_type TEXT CHECK(media_mime_type IS NULL OR length(media_mime_type) <= 120),
  media_ref_ciphertext TEXT,
  created_at TEXT NOT NULL,
  CHECK(text_body IS NULL OR (lower(text_body) NOT LIKE '%password%' AND lower(text_body) NOT LIKE '%secret%' AND lower(text_body) NOT LIKE '%token%'))
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_message_history_provider_msg_uq ON admin_message_history(provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS admin_message_history_provider_event_uq ON admin_message_history(provider_event_id) WHERE provider_event_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS admin_message_history_idempotency_uq ON admin_message_history(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS admin_message_history_conversation_time_idx ON admin_message_history(conversation_id,occurred_at,id);
CREATE INDEX IF NOT EXISTS admin_message_history_status_idx ON admin_message_history(provider_message_id,status);
CREATE TRIGGER IF NOT EXISTS admin_message_history_status_monotonic BEFORE UPDATE OF status,status_rank ON admin_message_history WHEN NEW.status_rank<OLD.status_rank BEGIN SELECT RAISE(ABORT,'ADMIN_MESSAGE_STATUS_REGRESSION'); END;

CREATE TABLE IF NOT EXISTS checkout_cancellation_events (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES whatsapp_conversations(id),
  masked_conversation_ref TEXT NOT NULL CHECK(masked_conversation_ref='unavailable' OR (length(masked_conversation_ref)=7 AND masked_conversation_ref GLOB '***[0-9][0-9][0-9][0-9]')),
  original_stage TEXT NOT NULL CHECK(original_stage IN ('OFFER','REVIEW','OTHER_PRE_SUBMISSION','UNKNOWN')),
  language TEXT NOT NULL CHECK(language IN ('en','ur','UNKNOWN')),
  order_id TEXT REFERENCES orders(id),
  provider_event_id TEXT NOT NULL UNIQUE,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS checkout_cancellation_stage_time_idx ON checkout_cancellation_events(original_stage,occurred_at DESC,id);
CREATE INDEX IF NOT EXISTS checkout_cancellation_conversation_time_idx ON checkout_cancellation_events(conversation_id,occurred_at DESC,id);
CREATE TABLE IF NOT EXISTS checkout_cancellation_feedback_events (
  id TEXT PRIMARY KEY,
  cancellation_event_id TEXT NOT NULL REFERENCES checkout_cancellation_events(id),
  event_type TEXT NOT NULL CHECK(event_type IN ('REASON','SUGGESTION','SKIPPED','OUTCOME','RESTARTED')),
  reason_code TEXT CHECK(reason_code IS NULL OR reason_code IN ('DELIVERY_FEE_HIGH','COD_COLLECTION_FEE','ADVANCE_TRUST','PRODUCT_UNSUITABLE','ORDER_LATER','OFFER_UNCLEAR','FERTILIZER_COST','OTHER','UNKNOWN')),
  suggestion TEXT CHECK(suggestion IS NULL OR length(suggestion) BETWEEN 1 AND 300),
  recovery_code TEXT CHECK(recovery_code IS NULL OR length(recovery_code) <= 60),
  response_outcome TEXT NOT NULL CHECK(response_outcome IN ('REASON_SELECTED','FEEDBACK_SKIPPED','SUGGESTION_REQUESTED','SUGGESTION_PROVIDED','SUGGESTION_SKIPPED','RESTARTED')),
  provider_event_id TEXT NOT NULL UNIQUE,
  occurred_at TEXT NOT NULL,
  suggestion_expires_at TEXT,
  created_at TEXT NOT NULL,
  CHECK((event_type='REASON' AND reason_code IS NOT NULL AND suggestion IS NULL) OR (event_type='SUGGESTION' AND suggestion IS NOT NULL) OR (event_type IN ('SKIPPED','OUTCOME','RESTARTED') AND suggestion IS NULL))
);
CREATE INDEX IF NOT EXISTS checkout_cancellation_feedback_event_idx ON checkout_cancellation_feedback_events(cancellation_event_id,event_type,occurred_at DESC,id);
CREATE INDEX IF NOT EXISTS checkout_cancellation_feedback_reason_idx ON checkout_cancellation_feedback_events(reason_code,cancellation_event_id) WHERE event_type='REASON';
CREATE INDEX IF NOT EXISTS checkout_cancellation_feedback_expiry_idx ON checkout_cancellation_feedback_events(suggestion_expires_at,id) WHERE event_type='SUGGESTION' AND suggestion_expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS cod_mo_receipts (
  order_id TEXT PRIMARY KEY REFERENCES cod_order_details(order_id),
  mo_reference_hmac TEXT NOT NULL UNIQUE,
  mo_amount_pkr INTEGER NOT NULL CHECK(mo_amount_pkr >= 0),
  operator_id TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS cod_mo_receipt_immutable_update BEFORE UPDATE ON cod_mo_receipts BEGIN SELECT RAISE(ABORT,'COD_MO_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS cod_mo_receipt_immutable_delete BEFORE DELETE ON cod_mo_receipts BEGIN SELECT RAISE(ABORT,'COD_MO_RECEIPT_IMMUTABLE'); END;
DROP TRIGGER IF EXISTS cod_order_payment_status_guard;
CREATE TRIGGER cod_order_payment_status_guard BEFORE UPDATE OF payment_status ON orders
WHEN EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id)
 AND NEW.payment_status IS NOT OLD.payment_status
 AND NOT (OLD.state='DETAILS_COMPLETED' AND NEW.state='COD_PENDING' AND NEW.payment_status='COD_PENDING')
 AND NOT (OLD.state='COLLECTION_PENDING' AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='PAID' AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND mo.mo_amount_pkr=cod.quoted_total_pkr))))
BEGIN SELECT RAISE(ABORT,'COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED'); END;
DROP TRIGGER IF EXISTS cod_payment_approval_guard;
CREATE TRIGGER cod_payment_approval_guard BEFORE UPDATE OF review_state,approved_amount,approved_by,approved_at ON payments
WHEN EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.order_id)
 AND (NEW.review_state<>OLD.review_state OR NEW.approved_amount IS NOT OLD.approved_amount OR NEW.approved_by IS NOT OLD.approved_by OR NEW.approved_at IS NOT OLD.approved_at)
 AND NOT (OLD.review_state='PENDING' AND NEW.review_state='COD_PENDING' AND NEW.approved_amount IS NULL AND NEW.approved_by IS NULL AND NEW.approved_at IS NULL AND EXISTS(SELECT 1 FROM orders o JOIN cod_order_details cod ON cod.order_id=o.id WHERE o.id=NEW.order_id AND o.state='COD_PENDING' AND o.payment_status='COD_PENDING' AND cod.status='COD_PENDING'))
 AND NOT (OLD.review_state='COD_PENDING' AND NEW.review_state='COD_PAID' AND NEW.approved_amount=(SELECT quoted_total_pkr FROM cod_order_details WHERE order_id=NEW.order_id) AND NEW.approved_by IS NOT NULL AND NEW.approved_at IS NOT NULL AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=NEW.order_id AND cod.status='PAID' AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND mo.mo_amount_pkr=cod.quoted_total_pkr))))
BEGIN SELECT RAISE(ABORT,'COD_REQUIRES_COLLECTION_REMITTANCE_RECONCILIATION'); END;
DROP TRIGGER IF EXISTS cod_status_transition_guard;
CREATE TRIGGER cod_status_transition_guard BEFORE UPDATE OF status ON cod_order_details
WHEN NEW.status<>OLD.status AND NOT ((OLD.status='COD_PENDING' AND NEW.status='PACKING') OR (OLD.status='PACKING' AND NEW.status='DISPATCHED') OR (OLD.status='DISPATCHED' AND NEW.status='DELIVERED') OR (OLD.status='DELIVERED' AND NEW.status='COLLECTION_PENDING') OR (OLD.status='COLLECTION_PENDING' AND NEW.status='PAID' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=NEW.order_id AND cod.status='PAID' AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND mo.mo_amount_pkr=cod.quoted_total_pkr)))))
BEGIN SELECT RAISE(ABORT,'COD_STATE_TRANSITION_INVALID'); END;
DROP TRIGGER IF EXISTS cod_paid_status_guard;
CREATE TRIGGER cod_paid_status_guard BEFORE UPDATE OF status ON cod_order_details
WHEN NEW.status='PAID' AND NOT ((NEW.test_hold=0 AND NEW.policy_revision IS NOT NULL AND NEW.policy_revision<>'unconfigured' AND length(NEW.collection_policy_hash)=64 AND length(NEW.remittance_policy_hash)=64 AND NEW.collection_ref_hmac IS NOT NULL AND NEW.collection_amount_pkr=NEW.quoted_total_pkr AND NEW.remittance_ref_hmac IS NOT NULL AND NEW.remittance_amount_pkr=NEW.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=NEW.order_id AND mo.mo_amount_pkr=NEW.quoted_total_pkr AND NEW.test_hold=0))
BEGIN SELECT RAISE(ABORT,'COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED'); END;
DROP TRIGGER IF EXISTS cod_order_transition_guard;
CREATE TRIGGER cod_order_transition_guard BEFORE UPDATE OF state ON orders
WHEN EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id) AND NEW.state<>OLD.state AND NOT ((OLD.state='DETAILS_COMPLETED' AND NEW.state='COD_PENDING' AND NEW.payment_status='COD_PENDING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='COD_PENDING')) OR (OLD.state='COD_PENDING' AND NEW.state='PACKING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='COD_PENDING')) OR (OLD.state='PACKING' AND NEW.state='DISPATCHED' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='PACKING') AND EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=OLD.id AND a.action='ORDER_TRACKING_ASSIGNED')) OR (OLD.state='DISPATCHED' AND NEW.state='DELIVERED' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='DISPATCHED')) OR (OLD.state='DELIVERED' AND NEW.state='COLLECTION_PENDING' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='DELIVERED')) OR (OLD.state='COLLECTION_PENDING' AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='PAID' AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND mo.mo_amount_pkr=cod.quoted_total_pkr)))))
BEGIN SELECT RAISE(ABORT,'COD_STATE_TRANSITION_INVALID'); END;
DROP TRIGGER IF EXISTS cod_order_paid_guard;
CREATE TRIGGER cod_order_paid_guard BEFORE UPDATE OF state,payment_status ON orders
WHEN OLD.state='COLLECTION_PENDING' AND NEW.state='PAID' AND (NEW.payment_status<>'PAID' OR NOT EXISTS(SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id AND cod.status='PAID' AND ((cod.test_hold=0 AND cod.policy_revision IS NOT NULL AND cod.policy_revision<>'unconfigured' AND length(cod.collection_policy_hash)=64 AND length(cod.remittance_policy_hash)=64 AND cod.collection_ref_hmac IS NOT NULL AND cod.collection_amount_pkr=cod.quoted_total_pkr AND cod.remittance_ref_hmac IS NOT NULL AND cod.remittance_amount_pkr=cod.quoted_total_pkr) OR EXISTS(SELECT 1 FROM cod_mo_receipts mo WHERE mo.order_id=cod.order_id AND mo.mo_amount_pkr=cod.quoted_total_pkr))))
BEGIN SELECT RAISE(ABORT,'COD_COLLECTION_AND_EXACT_REMITTANCE_REQUIRED'); END;
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at) VALUES('0047',strftime('%Y-%m-%dT%H:%M:%fZ','now'));

CREATE TABLE IF NOT EXISTS cod_historical_mo_receipts (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  mo_reference_hmac TEXT NOT NULL UNIQUE,
  received_amount_pkr INTEGER NOT NULL CHECK(received_amount_pkr >= 0),
  receipt_date TEXT NOT NULL,
  evidence_reference_hmac TEXT NOT NULL,
  settlement_reason TEXT NOT NULL,
  operator_id TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS cod_historical_mo_immutable_update BEFORE UPDATE ON cod_historical_mo_receipts BEGIN SELECT RAISE(ABORT,'COD_HISTORICAL_MO_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS cod_historical_mo_immutable_delete BEFORE DELETE ON cod_historical_mo_receipts BEGIN SELECT RAISE(ABORT,'COD_HISTORICAL_MO_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS cod_historical_order_paid_guard BEFORE UPDATE OF state,payment_status ON orders
WHEN (OLD.state<>NEW.state OR OLD.payment_status<>NEW.payment_status) AND NEW.state='PAID' AND NEW.payment_status='PAID' AND EXISTS(SELECT 1 FROM cod_historical_mo_receipts mo WHERE mo.order_id=OLD.id) AND NOT EXISTS(SELECT 1 FROM cod_historical_mo_receipts mo WHERE mo.order_id=OLD.id AND mo.received_amount_pkr=OLD.total_payable)
BEGIN SELECT RAISE(ABORT,'COD_HISTORICAL_MO_AMOUNT_REQUIRED'); END;
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at) VALUES('0048',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
