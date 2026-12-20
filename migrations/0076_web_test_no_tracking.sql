-- GFS-WEB-033: a web test order never takes a number from the postal series.
-- The application already refuses this (NOT_WEB_TEST_SQL), but every writer of tracking_references has to hold that
-- rule, including a Worker deployed before it existed. The database refuses the row itself; the allocator's batch
-- then rolls back as one transaction, so no sequence number is used up.
CREATE TRIGGER IF NOT EXISTS tracking_references_refuse_web_test
BEFORE INSERT ON tracking_references
WHEN EXISTS(SELECT 1 FROM audit_log WHERE id='web-test:'||NEW.order_id)
BEGIN
  SELECT RAISE(ABORT,'WEB_TEST_NO_TRACKING');
END;
