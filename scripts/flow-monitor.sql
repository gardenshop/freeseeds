-- Read-only native Flow monitoring (GFS-FLOW-003). Aggregates only, no customer data. Run each statement once, never poll.
-- 1. Funnel per language, last 24 hours: invitations, submissions, unfinished and expired.
SELECT locale, COUNT(*) AS invited, COUNT(order_id) AS ordered, COUNT(completed_at) AS completed,
  SUM(order_id IS NULL AND julianday(expires_at) < julianday('now')) AS abandoned
FROM (SELECT * FROM whatsapp_flow_drafts ORDER BY rowid DESC LIMIT 2000)
WHERE julianday(created_at) >= julianday('now','-1 day') GROUP BY locale;
-- 2. Where unfinished drafts stopped.
SELECT state, COUNT(*) AS drafts FROM (SELECT * FROM whatsapp_flow_drafts ORDER BY rowid DESC LIMIT 2000)
WHERE completed_at IS NULL AND julianday(created_at) >= julianday('now','-1 day') GROUP BY state;
-- 3. Flow orders per number.
SELECT COALESCE(c.channel,'PRIMARY') AS channel, COUNT(*) AS orders
FROM (SELECT * FROM whatsapp_flow_drafts ORDER BY rowid DESC LIMIT 2000) d
LEFT JOIN order_channels c ON c.order_id = d.order_id
WHERE d.order_id IS NOT NULL AND julianday(d.created_at) >= julianday('now','-1 day') GROUP BY 1;
-- 4. Failed follow-up messages among the newest audit rows.
SELECT COUNT(*) AS follow_up_failures FROM (SELECT action FROM audit_log ORDER BY rowid DESC LIMIT 2000)
WHERE action = 'NATIVE_FLOW_FOLLOW_UP_FAILED';
