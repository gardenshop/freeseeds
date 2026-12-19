-- GFS-WEB-021: website-only Bank Transfer approval. Additive: the shared payment_methods row and its WhatsApp `enabled` flag are never altered.
-- An approval covers exactly the destination reviewed; any later change of recipient, account or QR stops matching and so switches it off.
CREATE TABLE IF NOT EXISTS website_payment_approvals (
  method TEXT PRIMARY KEY CHECK (method='BANK_TRANSFER'),
  destination TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  approved_by TEXT NOT NULL
);
