-- Recipient-scoped test orders are identified before the order batch commits.
-- The hold is order-wide so payment and fulfillment writers cannot bypass the
-- existing COD-only test_hold column. No legacy order is backfilled.
ALTER TABLE orders ADD COLUMN test_order INTEGER NOT NULL DEFAULT 0 CHECK(test_order IN (0,1));
ALTER TABLE orders ADD COLUMN financial_fulfillment_hold INTEGER NOT NULL DEFAULT 0 CHECK(financial_fulfillment_hold IN (0,1));
ALTER TABLE orders ADD COLUMN financial_fulfillment_hold_reason TEXT;
CREATE INDEX IF NOT EXISTS orders_test_hold_idx ON orders(test_order,financial_fulfillment_hold);

CREATE TRIGGER IF NOT EXISTS test_order_hold_identity_insert
BEFORE INSERT ON orders WHEN NEW.test_order=1
 AND (NEW.financial_fulfillment_hold<>1 OR NEW.financial_fulfillment_hold_reason<>'RECIPIENT_SCOPED_TEST_ORDER')
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_HOLD_REQUIRED'); END;
CREATE TRIGGER IF NOT EXISTS test_order_customer_identity_insert
BEFORE INSERT ON orders WHEN NEW.test_order=1
 AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.id=NEW.customer_id AND c.wa_id IS NOT NULL AND TRIM(c.wa_id)<>'')
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_CANONICAL_RECIPIENT_REQUIRED'); END;
CREATE TRIGGER IF NOT EXISTS test_order_hold_identity_update
BEFORE UPDATE OF test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason ON orders
WHEN NEW.test_order=1 AND (NEW.financial_fulfillment_hold<>1 OR NEW.financial_fulfillment_hold_reason<>'RECIPIENT_SCOPED_TEST_ORDER')
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_HOLD_REQUIRED'); END;
CREATE TRIGGER IF NOT EXISTS test_order_quote_immutable
BEFORE UPDATE OF total_payable,seed_price,delivery_fee,fertilizer_fee,pack_quantity,fertilizer_selected,offer_code,province ON orders
WHEN OLD.financial_fulfillment_hold=1 AND (
  NEW.total_payable IS NOT OLD.total_payable OR NEW.seed_price IS NOT OLD.seed_price
  OR NEW.delivery_fee IS NOT OLD.delivery_fee OR NEW.fertilizer_fee IS NOT OLD.fertilizer_fee
  OR NEW.pack_quantity IS NOT OLD.pack_quantity OR NEW.fertilizer_selected IS NOT OLD.fertilizer_selected
  OR NEW.offer_code IS NOT OLD.offer_code OR NEW.province IS NOT OLD.province
)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

-- A held test may select only a currently enabled, independently verified
-- method. The payment itself remains pending and tied to the immutable quote.
CREATE TRIGGER IF NOT EXISTS test_order_initial_payment_guard
BEFORE INSERT ON payments
WHEN EXISTS (SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.financial_fulfillment_hold<>0)
 AND (NEW.method IS NOT NULL OR NEW.review_state<>'PENDING' OR NEW.expected_amount<>(SELECT total_payable FROM orders WHERE id=NEW.order_id)
      OR NEW.approved_amount IS NOT NULL OR NEW.approved_by IS NOT NULL OR NEW.approved_at IS NOT NULL
      OR NEW.submitted_at IS NOT NULL OR NEW.customer_transaction_reference IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_INITIAL_PAYMENT_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS test_order_payment_write_hold
BEFORE UPDATE ON payments
WHEN (EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
 OR EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0))
 AND NOT (
   OLD.order_id=NEW.order_id AND OLD.id=NEW.id
    AND (OLD.method IS NULL OR OLD.method IN ('JAZZCASH','EASYPAISA')) AND NEW.method IN ('JAZZCASH','EASYPAISA')
    AND OLD.review_state='PENDING' AND NEW.review_state='PENDING'
   AND OLD.approved_amount IS NULL AND NEW.approved_amount IS NULL
   AND OLD.approved_by IS NULL AND NEW.approved_by IS NULL
   AND OLD.approved_at IS NULL AND NEW.approved_at IS NULL
   AND OLD.submitted_at IS NULL AND NEW.submitted_at IS NULL
   AND OLD.customer_transaction_reference IS NULL AND NEW.customer_transaction_reference IS NULL
   AND OLD.rejection_reason IS NEW.rejection_reason
   AND NEW.expected_amount=(SELECT total_payable FROM orders WHERE id=NEW.order_id)
   AND EXISTS (SELECT 1 FROM payment_methods pm WHERE pm.method=NEW.method AND pm.enabled=1 AND pm.qr_owner_verified=1)
   AND EXISTS (SELECT 1 FROM payment_qr_assets qa JOIN payment_methods pm ON pm.method=qa.method
     WHERE qa.method=NEW.method AND qa.derivative_r2_key=pm.qr_r2_key AND qa.active=1
       AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1
       AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND TRIM(qa.independent_evidence_ref)<>'')
   AND OLD.expected_amount=(SELECT total_payable FROM orders WHERE id=NEW.order_id)
    AND OLD.created_at=NEW.created_at
    AND EXISTS (SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.test_order=1
      AND o.financial_fulfillment_hold=1 AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND o.payment_status='PENDING')
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_receipt_write_hold
BEFORE INSERT ON payment_receipts
WHEN EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_receipt_update_hold
BEFORE UPDATE ON payment_receipts
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0)
 OR EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_cod_write_hold
BEFORE INSERT ON cod_order_details
WHEN EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_cod_update_hold
BEFORE UPDATE ON cod_order_details
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0)
 OR EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_settlement_write_hold
BEFORE INSERT ON cod_mo_receipts
WHEN EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_historical_settlement_hold
BEFORE INSERT ON cod_historical_mo_receipts
WHEN EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_capi_write_hold
BEFORE INSERT ON capi_events
WHEN NEW.send_status NOT IN ('QUARANTINED_CAPI_RELEASE_OFF')
 AND EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold<>0)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_outbound_write_hold
BEFORE INSERT ON outbox_jobs
WHEN NEW.entity_id IN (SELECT id FROM orders WHERE financial_fulfillment_hold<>0)
 AND NOT (NEW.kind='CAPI_LEAD' AND NEW.status='QUARANTINED_CAPI_RELEASE_OFF')
 AND NOT (
    NEW.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND NEW.status='PENDING'
    AND EXISTS (SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id
      WHERE o.id=NEW.entity_id AND o.test_order=1 AND o.financial_fulfillment_hold=1
        AND o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND o.payment_status='PENDING'
        AND p.method IN ('JAZZCASH','EASYPAISA') AND p.review_state='PENDING'
        AND p.expected_amount=o.total_payable
        AND substr(NEW.idempotency_key,1,length('payment_instructions_'||o.id||'_'||p.method||'_'))='payment_instructions_'||o.id||'_'||p.method||'_'
        AND json_valid(NEW.payload_json)
        AND json_extract(NEW.payload_json,'$.orderId')=o.id
        AND json_extract(NEW.payload_json,'$.orderNumber')=o.order_number
        AND json_extract(NEW.payload_json,'$.method')=p.method
        AND CAST(json_extract(NEW.payload_json,'$.amount') AS INTEGER)=o.total_payable
        AND json_extract(NEW.payload_json,'$.qrR2Key')=(SELECT qr_r2_key FROM payment_methods WHERE method=p.method)
        AND json_extract(NEW.payload_json,'$.locale') IN ('en','ur')
        AND json_extract(NEW.payload_json,'$.requestKey')=NEW.idempotency_key
        AND COALESCE(json_extract(NEW.payload_json,'$.recipient'),'')<>''
         AND (SELECT c.wa_id FROM customers c WHERE c.id=o.customer_id) IS NOT NULL
         AND json_extract(NEW.payload_json,'$.recipient')=(SELECT c.wa_id FROM customers c WHERE c.id=o.customer_id)
    )
  )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_payment_part_write_hold
BEFORE INSERT ON outbound_messages
WHEN NEW.order_id IN (SELECT id FROM orders WHERE financial_fulfillment_hold<>0)
 AND NOT (NEW.kind='PAYMENT_CHOICE' AND NEW.status='PENDING' AND NEW.attempt_count=0
          AND NEW.provider_message_id IS NULL AND NEW.idempotency_key LIKE 'conversation_reply:%')
 AND (NEW.kind NOT IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR')
      OR NEW.status<>'PENDING' OR NEW.attempt_count<>0 OR NEW.provider_message_id IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_payment_part_link_hold
BEFORE INSERT ON outbound_messages
WHEN NEW.order_id IN (SELECT id FROM orders WHERE financial_fulfillment_hold<>0)
 AND NEW.kind IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR')
 AND NOT EXISTS (
   SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id
   JOIN outbox_jobs j ON j.entity_id=o.id AND j.kind='WHATSAPP_PAYMENT_INSTRUCTIONS'
   WHERE o.id=NEW.order_id AND o.test_order=1 AND o.financial_fulfillment_hold=1
     AND o.state='PAYMENT_PENDING' AND o.payment_status='PENDING'
      AND p.method IN ('JAZZCASH','EASYPAISA') AND p.review_state='PENDING'
      AND p.expected_amount=o.total_payable
      AND EXISTS (SELECT 1 FROM payment_methods pm JOIN payment_qr_assets qa ON qa.method=pm.method
        WHERE pm.method=p.method AND pm.enabled=1 AND pm.qr_owner_verified=1 AND qa.derivative_r2_key=pm.qr_r2_key
          AND qa.active=1 AND qa.decoder_agreement=1 AND qa.payload_match=1 AND qa.scan_pass=1
          AND qa.independent_ownership_verified=1 AND qa.independent_evidence_ref IS NOT NULL AND TRIM(qa.independent_evidence_ref)<>'')
     AND j.idempotency_key=substr(NEW.idempotency_key,1,length(NEW.idempotency_key)-length(CASE NEW.kind WHEN 'WHATSAPP_PAYMENT_TEXT' THEN ':text' ELSE ':qr' END))
     AND NEW.idempotency_key=j.idempotency_key||CASE NEW.kind WHEN 'WHATSAPP_PAYMENT_TEXT' THEN ':text' ELSE ':qr' END
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_identity_immutable
BEFORE UPDATE OF test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason ON orders
WHEN OLD.financial_fulfillment_hold=1
 AND (NEW.test_order IS NOT OLD.test_order OR NEW.financial_fulfillment_hold IS NOT OLD.financial_fulfillment_hold
      OR NEW.financial_fulfillment_hold_reason IS NOT OLD.financial_fulfillment_hold_reason)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_HOLD_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS test_order_cancel_fields_guard
BEFORE UPDATE OF cancelled_at,cancelled_by,cancellation_reason ON orders
WHEN OLD.financial_fulfillment_hold=1
 AND (NEW.cancelled_at IS NOT OLD.cancelled_at OR NEW.cancelled_by IS NOT OLD.cancelled_by OR NEW.cancellation_reason IS NOT OLD.cancellation_reason)
 AND NOT (
   OLD.test_order=1 AND NEW.state='CANCELLED' AND NEW.cancelled_at IS NOT NULL
   AND NEW.cancelled_by IS NOT NULL AND TRIM(NEW.cancelled_by)<>''
   AND EXISTS (SELECT 1 FROM audit_log a WHERE a.action='ORDER_CANCELLED' AND a.actor_type='ADMIN'
     AND a.actor_id=NEW.cancelled_by AND a.entity_type='ORDER' AND a.entity_id=OLD.id
     AND a.created_at=NEW.updated_at AND json_valid(a.metadata_json)
     AND json_extract(a.metadata_json,'$.financialHistoryPreserved')=1)
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_fulfillment_state_hold
BEFORE UPDATE OF state,payment_status ON orders
WHEN OLD.financial_fulfillment_hold<>0
 AND (NEW.state IS NOT OLD.state OR NEW.payment_status IS NOT OLD.payment_status)
 AND NOT (
   OLD.test_order=1 AND OLD.state='DETAILS_COMPLETED' AND NEW.state='PAYMENT_PENDING'
   AND OLD.payment_status='PENDING' AND NEW.payment_status='PENDING'
   AND NEW.test_order=OLD.test_order AND NEW.financial_fulfillment_hold=OLD.financial_fulfillment_hold
   AND NEW.financial_fulfillment_hold_reason IS OLD.financial_fulfillment_hold_reason
   AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id=OLD.id AND p.method IN ('JAZZCASH','EASYPAISA')
     AND p.review_state='PENDING' AND p.expected_amount=OLD.total_payable)
    AND EXISTS (SELECT 1 FROM payments p JOIN audit_log a ON a.action='PAYMENT_METHOD_SELECTED'
      AND a.actor_type='CUSTOMER' AND a.entity_type='ORDER' AND a.entity_id=OLD.id AND json_valid(a.metadata_json)
      AND json_extract(a.metadata_json,'$.method')=p.method
      WHERE p.order_id=OLD.id AND p.method IN ('JAZZCASH','EASYPAISA') AND p.review_state='PENDING'
        AND p.expected_amount=OLD.total_payable AND p.approved_amount IS NULL
        AND p.submitted_at IS NULL AND p.customer_transaction_reference IS NULL)
 ) AND NOT (
   OLD.test_order=1 AND NEW.state='CANCELLED' AND OLD.state<>'CANCELLED'
   AND NEW.payment_status=OLD.payment_status
   AND NEW.test_order=OLD.test_order AND NEW.financial_fulfillment_hold=OLD.financial_fulfillment_hold
   AND NEW.financial_fulfillment_hold_reason IS OLD.financial_fulfillment_hold_reason
   AND NEW.cancelled_by IS NOT NULL AND TRIM(NEW.cancelled_by)<>''
   AND EXISTS (SELECT 1 FROM audit_log a WHERE a.action='ORDER_CANCELLED' AND a.actor_type='ADMIN'
     AND a.actor_id=NEW.cancelled_by AND a.entity_type='ORDER' AND a.entity_id=OLD.id
     AND a.created_at=NEW.updated_at AND json_valid(a.metadata_json)
     AND json_extract(a.metadata_json,'$.financialHistoryPreserved')=1)
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

-- Held rows and their evidence are retained even after audited cancellation.
CREATE TRIGGER IF NOT EXISTS test_order_delete_hold BEFORE DELETE ON orders
WHEN OLD.financial_fulfillment_hold<>0 BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_payment_delete_hold BEFORE DELETE ON payments
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0) BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_payment_amount_insert_guard
BEFORE INSERT ON payments
WHEN EXISTS (SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.financial_fulfillment_hold=1)
 AND (NEW.expected_amount<>(SELECT total_payable FROM orders WHERE id=NEW.order_id) OR NEW.review_state<>'PENDING')
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_INITIAL_PAYMENT_INVALID'); END;
CREATE TRIGGER IF NOT EXISTS test_order_receipt_delete_hold BEFORE DELETE ON payment_receipts
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0) BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_cod_delete_hold BEFORE DELETE ON cod_order_details
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0) BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_settlement_delete_hold BEFORE DELETE ON cod_mo_receipts
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0) BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_historical_settlement_delete_hold BEFORE DELETE ON cod_historical_mo_receipts
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold<>0) BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

-- Protect fields not covered by state/quote guards. These triggers apply only
-- to held rows; ordinary orders retain their established write behavior.
CREATE TRIGGER IF NOT EXISTS test_order_archive_customer_guard
BEFORE UPDATE OF archived_at,archived_by,archive_reason,customer_id ON orders
WHEN OLD.financial_fulfillment_hold=1 AND (
  NEW.archived_at IS NOT OLD.archived_at OR NEW.archived_by IS NOT OLD.archived_by
  OR NEW.archive_reason IS NOT OLD.archive_reason OR NEW.customer_id IS NOT OLD.customer_id
)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

CREATE TRIGGER IF NOT EXISTS test_order_items_insert_guard BEFORE INSERT ON order_items
WHEN EXISTS (SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.financial_fulfillment_hold=1)
 AND NOT EXISTS (
   SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.state='DETAILS_COMPLETED' AND o.archived_at IS NULL
    AND NEW.created_at=o.created_at AND NEW.line_total_pkr=NEW.quantity*NEW.unit_price_pkr
    AND ((NEW.item_type='PRODUCT' AND NEW.product_code=o.offer_code AND NEW.line_total_pkr=o.seed_price
          AND NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id AND i.item_type='PRODUCT'))
      OR (NEW.item_type='FERTILIZER' AND o.fertilizer_selected=1 AND NEW.product_code IN ('MICRO_NUTRIENTS_FERTILIZER',o.offer_code||':FERTILIZER')
          AND NEW.line_total_pkr=o.fertilizer_fee AND NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id AND i.item_type='FERTILIZER')))
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_items_update_guard BEFORE UPDATE ON order_items
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold=1)
 OR EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND financial_fulfillment_hold=1)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
CREATE TRIGGER IF NOT EXISTS test_order_items_delete_guard BEFORE DELETE ON order_items
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold=1)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

CREATE TRIGGER IF NOT EXISTS test_order_cod_actor_evidence_guard BEFORE UPDATE ON cod_order_details
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold=1)
 AND (NEW.collection_actor IS NOT OLD.collection_actor OR NEW.collection_at IS NOT OLD.collection_at
      OR NEW.remittance_actor IS NOT OLD.remittance_actor OR NEW.remittance_at IS NOT OLD.remittance_at)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

CREATE TRIGGER IF NOT EXISTS test_order_audit_update_guard BEFORE UPDATE ON audit_log
WHEN OLD.entity_type='ORDER' AND EXISTS (SELECT 1 FROM orders WHERE id=OLD.entity_id AND financial_fulfillment_hold=1)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_AUDIT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS test_order_audit_delete_guard BEFORE DELETE ON audit_log
WHEN OLD.entity_type='ORDER' AND EXISTS (SELECT 1 FROM orders WHERE id=OLD.entity_id AND financial_fulfillment_hold=1)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_AUDIT_IMMUTABLE'); END;

-- Outbox payload identity never changes after the allowed payment-instructions
-- job is created. Queue/status bookkeeping may update only that same job.
CREATE TRIGGER IF NOT EXISTS test_order_outbox_update_guard BEFORE UPDATE ON outbox_jobs
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.entity_id AND financial_fulfillment_hold=1)
 AND NOT (
   OLD.kind='WHATSAPP_PAYMENT_INSTRUCTIONS' AND OLD.status IN ('PENDING','QUEUED','RETRY','PROCESSING','UNKNOWN_ACCEPTANCE','SENT','DELIVERED','READ','SKIPPED','QUARANTINED_NOT_FREE_ELIGIBLE','QUARANTINED_PAYMENT_PAYLOAD_INVALID','QUARANTINED_PAYMENT_METHOD_NO_LONGER_ELIGIBLE','QUARANTINED_PAYMENT_PART_TERMINAL','PERMANENT_FAILURE','DEAD_LETTER')
   AND OLD.id IS NEW.id AND OLD.idempotency_key IS NEW.idempotency_key AND OLD.kind IS NEW.kind
   AND OLD.entity_id IS NEW.entity_id AND OLD.payload_json IS NEW.payload_json AND OLD.created_at IS NEW.created_at
   AND NEW.status IN ('PENDING','QUEUED','RETRY','PROCESSING','UNKNOWN_ACCEPTANCE','SENT','DELIVERED','READ','SKIPPED','QUARANTINED_NOT_FREE_ELIGIBLE','QUARANTINED_PAYMENT_PAYLOAD_INVALID','QUARANTINED_PAYMENT_METHOD_NO_LONGER_ELIGIBLE','QUARANTINED_PAYMENT_PART_TERMINAL','PERMANENT_FAILURE','DEAD_LETTER')
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_OUTBOX_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS test_order_outbox_delete_guard BEFORE DELETE ON outbox_jobs
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.entity_id AND financial_fulfillment_hold=1)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_OUTBOX_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS test_order_outbound_update_guard BEFORE UPDATE ON outbound_messages
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold=1)
 AND NOT (
    OLD.kind IN ('PAYMENT_CHOICE','WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR')
   AND OLD.id IS NEW.id AND OLD.idempotency_key IS NEW.idempotency_key
   AND OLD.order_id IS NEW.order_id AND OLD.customer_id IS NEW.customer_id AND OLD.kind IS NEW.kind
   AND OLD.created_at IS NEW.created_at
   AND NEW.status IN ('PENDING','FAILED','RETRY','SENDING','SENT','UNKNOWN_ACCEPTANCE','SKIPPED','PERMANENT_FAILURE')
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_OUTBOUND_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS test_order_outbound_delete_guard BEFORE DELETE ON outbound_messages
WHEN EXISTS (SELECT 1 FROM orders WHERE id=OLD.order_id AND financial_fulfillment_hold=1)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_OUTBOUND_IMMUTABLE'); END;

INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0053',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
