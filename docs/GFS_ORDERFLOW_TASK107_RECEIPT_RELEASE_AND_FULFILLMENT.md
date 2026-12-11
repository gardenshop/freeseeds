# Task107: receipt safety release and fulfillment

## Released (2026-12-11, approved artifacts of candidate `214ec6c`)
- Pre-release check: the Confirm Order step exists. The Task106 sentence saying it was absent was wrong. Tests `Task105: the summary discloses...` (EN and UR) prove: Order Summary with exact amounts and the 30-minute COD terms, nothing created before Confirm Order, typed text creates nothing and authorizes nothing, a valid Confirm Order tap creates the order and the intent and records one `CONFIRM_ORDER` authorization (SHA-256 of the exact text, amounts, terms version), the payment options follow unchanged, and a repeated tap adds nothing; a no-method order converts at T+30 with the original deadline.
- Time Travel bookmark before the migration: `00000454-00000458-0000513e-28bdce4383b3e96110fa8996e060fd68`. Migration 0062 applied once from the approved file at 09:20Z. Before/after: 2764 orders, 9 approved payments, PKR 3,900 approved; tables 73 to 74 (+1 empty `unmatched_payment_receipts`), `quick_check` ok, `foreign_key_check` empty. The migration writes no `cod_schema_migrations` row, so the ledger maximum stays 0061.
- Deployed: API `d47c708f` (bundle `20ea7245d4970b3f0a6bbe3a521908618cd4813b73d9e167330a84049f813327`), Admin `3638dbdb` (bundle `b310f35832e9bee2ed8d6cc1429dd713de7d04da169b9ca0978156dbf8fc4de7`), `--keep-vars --strict`. Health 200, Admin 302 (Access), NO_DRIFT against the updated live manifest. Rollback API `89104d92`, Admin `55cd5d8a`; the table stays; never reverse D1.

## Reconciliation
- FS-8D6C-C0MD-70PW: PAID 550 (JazzCash), one stored receipt, no COD row, no duplicate collection; approval preserved. The payment-received notice was suppressed because that conversation carries no free-messaging evidence at all (no referral, `source_type` empty), so the suppression is correct and nothing was repaired. 187 of 369 recent conversations carry verified evidence.
- Eight lost media events remain unrecoverable (no payload stored). Priority orders FS-7BQ9-7JY4-6NW4 and FS-VBNF-E8KD-SPFS: receiving-account evidence needs the owner (no authorized access from here).

## Candidate (not live): Admin `2ebfbd3`
- Admin "Attach to order" on Receipts needing review: typed order-number confirmation, sender-ownership check, Advance non-COD unpaid non-test non-held order only, duplicate bytes/media refused, one audit, order and payment to REVIEW, never PAID.
- Booking transition: an assigned VPL/RGL number is accepted as the verified postal article only for its own order and only with booking evidence (stored as `bookingEvidenceRef`); another order's number is refused. Admin bundle `254729c5ebc360eb159e1c2b6e5afe08a78ea22d3ce490f9e1171d550f5664db`; API unchanged. vitest 951/951, runtime 120/120, tsc/eslint/audit clean, dry-run PASS.

## Not done
- Immediate customer label: the label is drawn as SVG and rasterized to JPEG in the operator's browser; the Worker has no rasterizer, so no server-side image can be sent yet. Needs an owner decision (see report).
- Postal tracking connector scheduler: tables, manual paste import and notification dedupe already exist (0058); automatic retrieval stays off. No new connector code.
- Browser, queue/DLQ and Meta checks: BLOCKED (Chrome MCP did not connect).
