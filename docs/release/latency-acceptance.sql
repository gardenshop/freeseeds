-- Read-only latency and outcome measurement. Run each statement on its own with the same 24-hour window
-- before and after a release. Replace :from and :to with ISO timestamps. No row data is returned.

-- 1. App latency: inbound message received -> reply send started (our code and database only).
WITH s AS (
  SELECT (julianday(m.created_at)-julianday(e.created_at))*86400 AS seconds FROM outbound_messages m
  JOIN whatsapp_events e ON e.provider_event_id='message:'||substr(m.idempotency_key,20)
  WHERE m.idempotency_key LIKE 'conversation_reply:%' AND e.created_at>=':from' AND e.created_at<':to'
), o AS (SELECT seconds, ROW_NUMBER() OVER (ORDER BY seconds) AS n, COUNT(*) OVER () AS total FROM s)
SELECT MAX(total) AS samples, MAX(CASE WHEN n=(total+1)/2 THEN seconds END) AS median_s,
  MAX(CASE WHEN n=CAST(total*0.95 AS INTEGER) THEN seconds END) AS p95_s, MAX(seconds) AS max_s FROM o;

-- 2. Including Meta: inbound message received -> Meta accepted the reply.
WITH s AS (
  SELECT (julianday(response_accepted_at)-julianday(received_at))*86400 AS seconds FROM whatsapp_lead_accounting
  WHERE response_accepted_at IS NOT NULL AND received_at>=':from' AND received_at<':to'
), o AS (SELECT seconds, ROW_NUMBER() OVER (ORDER BY seconds) AS n, COUNT(*) OVER () AS total FROM s)
SELECT MAX(total) AS samples, MAX(CASE WHEN n=(total+1)/2 THEN seconds END) AS median_s,
  MAX(CASE WHEN n=CAST(total*0.95 AS INTEGER) THEN seconds END) AS p95_s, MAX(seconds) AS max_s FROM o;

-- 3. Unanswered inputs and failures. "delivered" separates replies that reached the customer from the rest.
SELECT outcome, delivered, COUNT(*) AS inputs FROM whatsapp_lead_accounting
  WHERE received_at>=':from' AND received_at<':to' GROUP BY outcome, delivered ORDER BY inputs DESC;
