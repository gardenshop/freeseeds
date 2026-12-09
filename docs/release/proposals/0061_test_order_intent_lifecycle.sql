-- Task075: a held test order may run ONLY the 30-minute request lifecycle
-- (T+10 and T+25 reminders, T+30 expiry notice, expiry itself).
-- Still blocked on a held order: payment approval, receipts, COD, packing,
-- dispatch, settlement, CAPI, revenue, any quote change, any other message.
-- Ordinary orders are untouched: every exception requires test_order=1 and
-- financial_fulfillment_hold=1. The recipient is the order's own customer,
-- which a test order can only bind to the canonical approved tester.

-- 1. Reminder / expiry-notice jobs.
DROP TRIGGER IF EXISTS test_order_outbound_write_hold;
CREATE TRIGGER test_order_outbound_write_hold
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
 AND NOT (
    NEW.kind='WHATSAPP_ORDER_INTENT_STAGE' AND NEW.status='PENDING'
    AND json_valid(NEW.payload_json)
    AND json_extract(NEW.payload_json,'$.stageMinutes') IN (10,25,30)
    AND EXISTS (SELECT 1 FROM orders o JOIN order_confirmation_intents i ON i.order_id=o.id
      WHERE o.id=NEW.entity_id AND o.test_order=1 AND o.financial_fulfillment_hold=1
        AND o.archived_at IS NULL AND o.cancelled_at IS NULL
        AND (   (o.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND o.payment_status='PENDING')
             OR (o.state='EXPIRED' AND o.payment_status='EXPIRED' AND json_extract(NEW.payload_json,'$.stageMinutes')=30))
        AND json_extract(NEW.payload_json,'$.intentId')=i.intent_id
        AND NEW.idempotency_key='order-intent:'||i.intent_id||':'||i.workflow_version||':T'||json_extract(NEW.payload_json,'$.stageMinutes')
        AND NOT EXISTS (SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id)
        AND NOT EXISTS (SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND (p.approved_amount IS NOT NULL OR p.approved_at IS NOT NULL OR p.submitted_at IS NOT NULL OR p.customer_transaction_reference IS NOT NULL))
        AND (SELECT c.wa_id FROM customers c WHERE c.id=o.customer_id) IS NOT NULL
    )
  )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

-- 2. The reminder message rows themselves.
DROP TRIGGER IF EXISTS test_order_payment_part_write_hold;
CREATE TRIGGER test_order_payment_part_write_hold
BEFORE INSERT ON outbound_messages
WHEN NEW.order_id IN (SELECT id FROM orders WHERE financial_fulfillment_hold<>0)
 AND NOT (NEW.kind='PAYMENT_CHOICE' AND NEW.status='PENDING' AND NEW.attempt_count=0
          AND NEW.provider_message_id IS NULL AND NEW.idempotency_key LIKE 'conversation_reply:%')
 AND NOT (NEW.kind IN ('ORDER_INTENT_T10','ORDER_INTENT_T25','ORDER_INTENT_T30') AND NEW.status='PENDING'
          AND NEW.attempt_count=0 AND NEW.provider_message_id IS NULL
          AND EXISTS (SELECT 1 FROM orders o JOIN outbox_jobs j ON j.entity_id=o.id AND j.kind='WHATSAPP_ORDER_INTENT_STAGE'
            WHERE o.id=NEW.order_id AND o.test_order=1 AND o.financial_fulfillment_hold=1
              AND j.idempotency_key=NEW.idempotency_key
              AND NEW.kind='ORDER_INTENT_T'||json_extract(j.payload_json,'$.stageMinutes')
              AND NOT EXISTS (SELECT 1 FROM cod_order_details cod WHERE cod.order_id=o.id)
              AND NOT EXISTS (SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)))
 AND (NEW.kind NOT IN ('WHATSAPP_PAYMENT_TEXT','WHATSAPP_PAYMENT_QR')
      OR NEW.status<>'PENDING' OR NEW.attempt_count<>0 OR NEW.provider_message_id IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;

-- 3. Expiry of an unresolved held test request: PENDING -> EXPIRED only,
--    only after the recorded deadline, never with a receipt, COD or payment evidence.
DROP TRIGGER IF EXISTS test_order_fulfillment_state_hold;
CREATE TRIGGER test_order_fulfillment_state_hold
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
 ) AND NOT (
   OLD.test_order=1 AND OLD.financial_fulfillment_hold=1
   AND OLD.state IN ('DETAILS_COMPLETED','PAYMENT_PENDING') AND OLD.payment_status='PENDING'
   AND NEW.state='EXPIRED' AND NEW.payment_status='EXPIRED'
   AND NEW.test_order=OLD.test_order AND NEW.financial_fulfillment_hold=OLD.financial_fulfillment_hold
   AND NEW.financial_fulfillment_hold_reason IS OLD.financial_fulfillment_hold_reason
   AND OLD.archived_at IS NULL AND OLD.cancelled_at IS NULL
   AND EXISTS (SELECT 1 FROM order_confirmation_intents i WHERE i.order_id=OLD.id
     AND i.state IN ('AWAITING_DECISION','ADVANCE_PENDING','COD_CONFIRM_PENDING')
     AND i.deadline_at IS NOT NULL AND i.deadline_at<=NEW.updated_at)
   AND NOT EXISTS (SELECT 1 FROM cod_order_details cod WHERE cod.order_id=OLD.id)
   AND NOT EXISTS (SELECT 1 FROM payment_receipts r WHERE r.order_id=OLD.id)
   AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=OLD.id AND (p.approved_amount IS NOT NULL OR p.approved_at IS NOT NULL OR p.submitted_at IS NOT NULL OR p.customer_transaction_reference IS NOT NULL OR p.review_state NOT IN ('PENDING','REJECTED')))
 )
BEGIN SELECT RAISE(ABORT,'TEST_ORDER_FINANCIAL_FULFILLMENT_HOLD'); END;
