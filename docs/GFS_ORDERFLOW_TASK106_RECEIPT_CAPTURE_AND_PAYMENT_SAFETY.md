# Task106: receipt capture and payment safety

Candidate commit `214ec6c` (supersedes `dacbea0`; contains all of Task105). Not deployed. Live: API `89104d92`, Admin `55cd5d8a`, schema 0061.

## Order FS-8D6C-C0MD-70PW (the reported order)
- Timeline (UTC): created 07:18:37; Advance tap authorized the fallback and JazzCash chosen 07:19:45; T+10/T+20/T+25 timers all ran and were all suppressed with `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED` (no verified free evidence, so no message was sent; the timers themselves executed on time); T+30 at 07:49:15 opened operator review `FALLBACK_NOT_DELIVERABLE` (0 reminders delivered), so the order was neither converted to COD nor expired.
- Receipt: a media message at 07:33:22 was recorded `UNRESOLVED_MEDIA_INPUT` with reason `NO_ELIGIBLE_PAYMENT_ORDER` and was NOT stored (the file is not recoverable from D1: webhook payloads are not kept). A second image at 08:04:40 matched, was stored in private R2 and acknowledged. The operator approved the payment at 08:47:42 (state PAID, Advance 550, JazzCash). The payment confirmation to the customer was suppressed (same free-message guard). Tracking reference RGL allocated 08:48.
- Cause of the first miss: the receipt matcher only accepted a file when the sender had exactly one order in PAYMENT_PENDING/PAYMENT_REVIEW with a pending payment; anything else was dropped without being kept. The exact order state at 07:33 could not be reconstructed from D1 (no state history table). A local reproduction of direct and reply image/PDF receipts in the 30-minute workflow passes, so the defect is the silent drop, not the normal path.
- Other genuine files dropped since 2026-12-09: 7 further `UNRESOLVED_MEDIA_INPUT` events (09 Dec 12:18, 18:14; 10 Dec 13:44 x3; 11 Dec 02:13, 03:38), unrecoverable. Genuine unpaid orders with an Advance method and no receipt: FS-7BQ9-7JY4-6NW4 (PAYMENT_PENDING since 09 Dec), FS-VBNF-E8KD-SPFS (EXPIRED). The operator should check the receiving account for these and ask the customers to resend. Nothing was changed in production.

## Fix (candidate)
- Migration 0062 (additive, one new table `unmatched_payment_receipts`): a verified sender's image/PDF that cannot be bound to exactly one receivable order is kept in private R2 (type, size and file signature checked), listed in Admin "Receipts needing review", never approves a payment, and is deduplicated per webhook event.
- When the sender has one recent order, its 30-minute reminders and COD fallback are paused (operator review); a receipt after COD confirmation is flagged `PAYMENT_CONFLICT_RECEIPT_AFTER_COD`; several candidate orders are flagged ambiguous and the customer is asked for the order number. The customer gets a localized acknowledgment (EN/UR) saying not to pay again; never a payment-confirmed notice. A media download failure is retried by the webhook, not dropped.

## Not done
- Operator "attach to order" action for a retained file (the operator verifies the credit and handles it manually today).
- Immediate label automation, postal tracking connector, label retry, booking transition: not built.
- Browser verification (Chrome MCP did not connect), queue/DLQ content checks, Meta billing audit: BLOCKED.

## Evidence
vitest 948/948 (80 files); runtime 120/120; tsc, eslint, npm audit clean; dry-run PASS.
API bundle `20ea7245d4970b3f0a6bbe3a521908618cd4813b73d9e167330a84049f813327`; Admin bundle `b310f35832e9bee2ed8d6cc1429dd713de7d04da169b9ca0978156dbf8fc4de7`. Rollback: API `89104d92`, Admin `55cd5d8a`; the table stays (additive); never reverse D1.
