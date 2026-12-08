// GFS-HISTORICAL-RECONCILIATION-001. Owner-confirmed historical orders are closed to automation and customer
// workflow. Read from the audit log so that code keeps working on a schema without migration 0059.
export const historicallyConfirmedSql = (orderId: string, actions = "'PAYMENT_HISTORICAL_OWNER_CONFIRMED','ORDER_HISTORICAL_OWNER_CONFIRMED'") =>
  `EXISTS(SELECT 1 FROM audit_log hist WHERE hist.entity_type='ORDER' AND hist.entity_id=${orderId} AND hist.action IN (${actions}))`;
export const notHistoricallyConfirmedSql = (orderAlias: string) => `NOT ${historicallyConfirmedSql(`${orderAlias}.id`)}`;
