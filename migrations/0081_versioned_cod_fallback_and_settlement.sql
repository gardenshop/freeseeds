-- GFS-FLOW-002: the COD fallback records and the historical settlement guard for a fee other than Rs.125 (after 0080).
-- Additive: the 0061 tables stay as they are; only the 0074 guard trigger is recreated.

CREATE TABLE IF NOT EXISTS order_intent_cod_fallback_authorizations_v2 (
  intent_id TEXT PRIMARY KEY REFERENCES order_confirmation_intents(intent_id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  advance_total_pkr INTEGER NOT NULL CHECK(advance_total_pkr>0),
  cod_fee_pkr INTEGER NOT NULL CHECK(cod_fee_pkr>0 AND cod_fee_pkr<>125),
  cod_total_pkr INTEGER NOT NULL,
  terms_version TEXT NOT NULL,
  disclosure_sha256 TEXT NOT NULL CHECK(length(disclosure_sha256)=64),
  locale TEXT NOT NULL CHECK(locale IN ('en','ur')),
  consent_action TEXT NOT NULL CHECK(consent_action IN ('PAY_ADVANCE','CONFIRM_ORDER')),
  consent_event_sha256 TEXT NOT NULL UNIQUE CHECK(length(consent_event_sha256)=64),
  authorized_at TEXT NOT NULL,
  CHECK(cod_total_pkr=advance_total_pkr+cod_fee_pkr)
);
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_authorization_matches_intent_v2
BEFORE INSERT ON order_intent_cod_fallback_authorizations_v2
WHEN NOT EXISTS(SELECT 1 FROM order_intents_priced i WHERE i.intent_id=NEW.intent_id AND i.order_id=NEW.order_id
  AND i.cod_enabled=1 AND i.advance_total_pkr=NEW.advance_total_pkr AND i.cod_fee_pkr=NEW.cod_fee_pkr AND i.cod_total_pkr=NEW.cod_total_pkr
  AND i.state IN ('PRESENTATION_PENDING','AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING'))
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_AUTHORIZATION_MISMATCH'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_authorization_immutable_update_v2
BEFORE UPDATE ON order_intent_cod_fallback_authorizations_v2
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_AUTHORIZATION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_authorization_immutable_delete_v2
BEFORE DELETE ON order_intent_cod_fallback_authorizations_v2
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_AUTHORIZATION_IMMUTABLE'); END;

CREATE TABLE IF NOT EXISTS order_intent_cod_fallback_conversions_v2 (
  conversion_id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL UNIQUE REFERENCES order_intent_cod_fallback_authorizations_v2(intent_id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  cod_total_pkr INTEGER NOT NULL CHECK(cod_total_pkr>0),
  reminders_delivered INTEGER NOT NULL CHECK(reminders_delivered BETWEEN 1 AND 3),
  converted_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS order_intent_cod_fallback_conversion_requires_authorization_v2
BEFORE INSERT ON order_intent_cod_fallback_conversions_v2
WHEN NOT EXISTS(SELECT 1 FROM order_intent_cod_fallback_authorizations_v2 a WHERE a.intent_id=NEW.intent_id AND a.order_id=NEW.order_id AND a.cod_total_pkr=NEW.cod_total_pkr)
BEGIN SELECT RAISE(ABORT,'COD_FALLBACK_NOT_AUTHORIZED'); END;

CREATE VIEW IF NOT EXISTS order_intent_cod_authorizations_all AS
  SELECT intent_id,order_id,advance_total_pkr,cod_fee_pkr,cod_total_pkr,terms_version,disclosure_sha256,locale,consent_action,consent_event_sha256,authorized_at FROM order_intent_cod_fallback_authorizations
  UNION ALL SELECT intent_id,order_id,advance_total_pkr,cod_fee_pkr,cod_total_pkr,terms_version,disclosure_sha256,locale,consent_action,consent_event_sha256,authorized_at FROM order_intent_cod_fallback_authorizations_v2;
CREATE VIEW IF NOT EXISTS order_intent_cod_conversions_all AS
  SELECT conversion_id,intent_id,order_id,cod_total_pkr,reminders_delivered,converted_at FROM order_intent_cod_fallback_conversions
  UNION ALL SELECT conversion_id,intent_id,order_id,cod_total_pkr,reminders_delivered,converted_at FROM order_intent_cod_fallback_conversions_v2;

-- The 0074 settlement guard with the fee of the order's own schedule in place of the fixed 125.
DROP TRIGGER IF EXISTS historical_rcv_settlement_guard;
CREATE TRIGGER historical_rcv_settlement_guard
BEFORE INSERT ON historical_rcv_settlements
WHEN NEW.payment_date>date(NEW.settled_at)
 OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.test_order=0 AND o.financial_fulfillment_hold=0
   AND o.archived_at IS NULL AND o.cancelled_at IS NULL AND o.state=NEW.prior_state AND o.payment_status=NEW.prior_payment_status
   AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING','COD_PENDING','PACKING') AND o.payment_status<>'PAID')
 OR EXISTS(SELECT 1 FROM payments p WHERE p.order_id=NEW.order_id AND (p.approved_amount IS NOT NULL OR p.review_state IN ('APPROVED','REVIEW','COD_PAID')))
 OR EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_mo_receipts m WHERE m.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_historical_mo_receipts m WHERE m.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM historical_owner_confirmations c WHERE c.order_id=NEW.order_id)
 OR EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=NEW.order_id
   AND (d.test_hold<>0 OR d.status NOT IN ('COD_PENDING','PACKING') OR (d.quoted_total_pkr<>NEW.gross_pkr AND NOT EXISTS(SELECT 1 FROM cod_collection_adjustments a WHERE a.order_id=NEW.order_id AND a.quoted_gross_pkr=d.quoted_total_pkr AND a.collected_gross_pkr=NEW.gross_pkr)) OR NEW.gross_basis<>'COD_QUOTE'))
 OR (NOT EXISTS(SELECT 1 FROM cod_order_details d WHERE d.order_id=NEW.order_id)
   AND (NEW.gross_basis<>'ORDER_PRICE_PLUS_COD_FEE' OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND (o.total_payable+COALESCE((SELECT s.cod_fee_pkr FROM price_schedules s WHERE s.activated_at<=o.created_at ORDER BY s.activated_at DESC,s.rowid DESC LIMIT 1),125)=NEW.gross_pkr OR EXISTS(SELECT 1 FROM cod_collection_adjustments a WHERE a.order_id=NEW.order_id AND a.quoted_gross_pkr=o.total_payable+COALESCE((SELECT s.cod_fee_pkr FROM price_schedules s WHERE s.activated_at<=o.created_at ORDER BY s.activated_at DESC,s.rowid DESC LIMIT 1),125) AND a.collected_gross_pkr=NEW.gross_pkr)))))
BEGIN SELECT RAISE(ABORT,'HISTORICAL_RCV_SETTLEMENT_NOT_ALLOWED'); END;
