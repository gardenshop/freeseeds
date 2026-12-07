-- One postal tracking number can belong to one order only. Historical rows are left as they are.
CREATE TRIGGER IF NOT EXISTS tracking_number_one_order
BEFORE INSERT ON audit_log
WHEN NEW.action='ORDER_TRACKING_ASSIGNED' AND EXISTS(
  SELECT 1 FROM audit_log other WHERE other.action='ORDER_TRACKING_ASSIGNED' AND other.entity_id<>NEW.entity_id
    AND upper(replace(json_extract(other.metadata_json,'$.trackingNumber'),' ',''))=upper(replace(json_extract(NEW.metadata_json,'$.trackingNumber'),' ',''))
)
BEGIN
  SELECT RAISE(ABORT,'TRACKING_NUMBER_DUPLICATE');
END;
INSERT OR IGNORE INTO cod_schema_migrations(version,applied_at)
VALUES('0057',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
