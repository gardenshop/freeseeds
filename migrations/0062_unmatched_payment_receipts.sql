-- Task106 (GFS-RECEIPT-INGESTION-001): a receipt image or PDF from a verified sender that cannot be bound to exactly one
-- receivable order is kept privately and shown to the operator; it is never dropped and never approves a payment.
-- Additive: one new table, no change to any existing table, so every earlier Worker version keeps running.
CREATE TABLE IF NOT EXISTS unmatched_payment_receipts (
  id TEXT PRIMARY KEY,
  event_id_hash TEXT NOT NULL UNIQUE,
  wa_id TEXT NOT NULL,
  provider_media_id TEXT NOT NULL,
  r2_object_key TEXT NOT NULL,
  sha256 TEXT NOT NULL CHECK (length(sha256)=64),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes>0),
  reason TEXT NOT NULL,
  candidate_order_id TEXT REFERENCES orders(id),
  conflict TEXT CHECK (conflict IS NULL OR conflict IN ('COD_ALREADY_CONFIRMED','ORDER_EXPIRED','AMBIGUOUS_ORDERS','ORDER_NOT_RECEIVABLE')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ATTACHED','DISMISSED')),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_unmatched_receipts_status ON unmatched_payment_receipts(status,created_at);
CREATE INDEX IF NOT EXISTS idx_unmatched_receipts_order ON unmatched_payment_receipts(candidate_order_id);
