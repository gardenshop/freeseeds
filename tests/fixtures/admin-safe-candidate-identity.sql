CREATE TABLE admin_safe_candidate_identity (
  id INTEGER PRIMARY KEY CHECK (id=1),
  candidate_id TEXT NOT NULL CHECK (candidate_id='GFS-ADMIN-SAFE-016'),
  database_id TEXT NOT NULL CHECK (database_id='a9d031fc-72b1-40b2-9f66-b67faff18762'),
  schema_version INTEGER NOT NULL CHECK (schema_version=48)
);
INSERT INTO admin_safe_candidate_identity(id,candidate_id,database_id,schema_version)
VALUES(1,'GFS-ADMIN-SAFE-016','a9d031fc-72b1-40b2-9f66-b67faff18762',48);
INSERT INTO customers(id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at)
VALUES('synthetic-customer','15555550101','Synthetic Customer','Synthetic Road','Synthetic Landmark','Synthetic City','5550101','+15555550101','synthetic-address-hash','2026-10-01T00:00:00Z','2026-10-01T00:00:00Z');
INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at)
VALUES('synthetic-order','GFS-SYNTH-016-0001','synthetic-customer','SYNTHETIC-OFFER',5,0,125,125,'COD_PENDING','COD_PENDING','2026-10-01T00:00:00Z','2026-10-01T00:00:00Z');
INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at)
VALUES('synthetic-cancellable-order','GFS-SYNTH-016-0002','synthetic-customer','SYNTHETIC-OFFER',5,0,125,125,'NEW','PENDING','2026-10-01T00:00:00Z','2026-10-01T00:00:00Z');
