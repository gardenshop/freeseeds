-- GFS-FLOW-002: versioned pricing (Rs.350 fertilizer, Rs.100 COD fee) and the native WhatsApp Flow.
-- Additive (GFS-MIGRATION-ADDITIVE-001): applying it changes no price and no existing order. Prices change only when the
-- owner activates a schedule in Admin. The 0050/0061 tables allow only a Rs.125 fee, so a different fee is kept in new
-- columns and tables; a rolled-back Worker sees such an order as one without a COD option, never with a wrong amount.

CREATE TABLE IF NOT EXISTS price_schedules (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL CHECK(version IN ('V1','V2')),
  cod_fee_pkr INTEGER NOT NULL CHECK(cod_fee_pkr>0),
  fertilizer_price_pkr INTEGER NOT NULL CHECK(fertilizer_price_pkr>0),
  activated_at TEXT NOT NULL,
  activated_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS price_schedules_activated_idx ON price_schedules(activated_at);
CREATE TRIGGER IF NOT EXISTS price_schedules_immutable_update BEFORE UPDATE ON price_schedules
BEGIN SELECT RAISE(ABORT,'PRICE_SCHEDULE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS price_schedules_immutable_delete BEFORE DELETE ON price_schedules
BEGIN SELECT RAISE(ABORT,'PRICE_SCHEDULE_IMMUTABLE'); END;

CREATE TABLE IF NOT EXISTS order_intent_cod_quotes_v2 (
  intent_id TEXT PRIMARY KEY REFERENCES order_confirmation_intents(intent_id),
  cod_fee_pkr INTEGER NOT NULL CHECK(cod_fee_pkr>0 AND cod_fee_pkr<>125),
  cod_total_pkr INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS order_intent_cod_quote_v2_guard BEFORE INSERT ON order_intent_cod_quotes_v2
WHEN NOT EXISTS(SELECT 1 FROM order_confirmation_intents i WHERE i.intent_id=NEW.intent_id AND i.cod_enabled=0 AND NEW.cod_total_pkr=i.advance_total_pkr+NEW.cod_fee_pkr)
BEGIN SELECT RAISE(ABORT,'ORDER_INTENT_COD_QUOTE_INVALID'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_quote_v2_immutable_update BEFORE UPDATE ON order_intent_cod_quotes_v2
BEGIN SELECT RAISE(ABORT,'ORDER_INTENT_COD_QUOTE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_quote_v2_immutable_delete BEFORE DELETE ON order_intent_cod_quotes_v2
BEGIN SELECT RAISE(ABORT,'ORDER_INTENT_COD_QUOTE_IMMUTABLE'); END;

-- Readers use these views, so both fee generations look the same to them.
CREATE VIEW IF NOT EXISTS order_intents_priced AS SELECT i.intent_id,i.workflow_version,i.order_id,i.conversation_id,i.state,i.advance_total_pkr,
  CASE WHEN q.intent_id IS NULL THEN i.cod_enabled ELSE 1 END AS cod_enabled,
  COALESCE(q.cod_fee_pkr,i.cod_fee_pkr) AS cod_fee_pkr,COALESCE(q.cod_total_pkr,i.cod_total_pkr) AS cod_total_pkr,
  i.cod_policy_revision,i.collection_policy_hash,i.remittance_policy_hash,i.presentation_message_id,i.presented_at,i.deadline_at,i.created_at,i.updated_at
  FROM order_confirmation_intents i LEFT JOIN order_intent_cod_quotes_v2 q ON q.intent_id=i.intent_id;

-- One server-held draft per Flow token. The client never supplies a price; `state` holds the customer's own answers until
-- the order is created, and is cleared afterwards.
CREATE TABLE IF NOT EXISTS whatsapp_flow_drafts (
  token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64),
  wa_id TEXT NOT NULL,
  locale TEXT NOT NULL CHECK(locale IN ('en','ur')),
  state TEXT NOT NULL,
  order_id TEXT REFERENCES orders(id),
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_flow_drafts_order_idx ON whatsapp_flow_drafts(order_id);
CREATE INDEX IF NOT EXISTS whatsapp_flow_drafts_wa_idx ON whatsapp_flow_drafts(wa_id,created_at);

