# Task102: Meta messaging policy, reminder audit, K140 classification

Date: 2026-12-10 (UTC).

## 1. Admin candidate e9095dc deployed; K140 classified
Artifacts verified (Admin bundle sha256 `d80a095e81652e63ab2f1e854daf48da8e0188c3220363a87694efd01723651a` equals the manifest; commit `e9095dc`); identities GitHub `gardenshop`, Cloudflare `cb5066a6…`; NO_DRIFT before. Admin `f54f7c84` deployed 21:57 UTC (API, schema unchanged; rollback `c8cd4ef6`). `FS-K140-XEXQ-CDBD` classified through the audited Admin action: `test_order=1`, hold, one `ORDER_CLASSIFIED_TEST` audit, state and payment still `EXPIRED`; it fails the analytics predicate `COALESCE(test_order,0)=0`. Financials unchanged (8 approved, PKR 3,350). `FS-ASEW-39BJ-P38F` not classified (provenance unconfirmed).

## 2. Meta policy (official page read 2026-12-10; the fetch was truncated, items marked [summary] unverified)
- Non-template messages need an open 24-hour customer service window (opens and resets with each user message). Charged only when delivered.
- From 2026-10-01, each business phone number has a free tier of 1,000 delivered service messages per month; the 1,001st is charged; it does not roll over and resets at 12am messaging-account time; without a payment method delivery stops after the tier.
- Free entry point (Android/iOS click-to-WhatsApp ad): window up to 7 days; inside it marketing, utility, authentication and service messages are free. A utility template in an ordinary window is not confirmed free (summary: `regular` from 2026-10-01).
- Webhook: free-tier service message has `billable:false`, `type:free_customer_service`, `subtype:free_tier`; a charged one has `billable:true`, `type:regular`.

## Guard audit (code and data)
- The 24-hour window and billing eligibility are separate in code: `evaluateFreeMessaging` checks the window first, then pricing evidence. Customer-initiated replies use the reactive budget; proactive reminders need verified free evidence.
- `SERVICE_ALLOWANCE` is a recognised basis but is **hard-denied** (`FREE_SERVICE_ALLOWANCE_DISABLED`, `packages/core/src/free-messaging.ts`). So reminders without FEP proof are suppressed even though Meta now offers a monthly tier. This is deliberate (rule: using the monthly tier needs an owner decision), not a defect.
- Why it cannot be switched on safely now: pricing callbacks are not stored (only hashes; `whatsapp_delivery_receipts` holds status and timestamps; no billable, subtype or monthly counter), and production outbound volume is far above the tier (15,460 `outbound_messages` rows in December, 1,182 on 2026-12-10; rows are not delivered-service-message counts). Remaining tier capacity is unknown and must not be assumed. No `whatsapp_billing_incidents` rows exist.
- A correction would need: persisted pricing callbacks (`billable`, `type`, `subtype`), a per-number monthly delivered counter, an atomic reservation per proactive send with a stop below 1,000, and your decision. Not built; no candidate prepared. No billing expansion; Meta Business Agent stays off.

## 3. Reminder audit (genuine orders only, test orders excluded; intents since activation, 2026-12-09)
35 genuine intents: 14 confirmed COD, 1 paid, 10 cancelled, 10 expired.
| Stage | Sent | Correct suppression (already confirmed/cancelled) | Verified-free policy block | Payment-review protected | Under review | Recipient unavailable | Overdue |
|---|---|---|---|---|---|---|---|
| T+10 | 7 | 23 | 3 | 1 | 0 | 1 | 0 |
| T+20 | 4 | 12 | 2 | 1 | 0 | 0 | 0 |
| T+25 | 7 | 23 | 3 | 1 | 0 | 1 | 0 |
| T+30 | 7 | 23 | 1 | 1 | 2 | 1 | 0 |
Delivery of sends since 2026-12-10 (message states): T+10 4 read, 1 delivered, 1 sent (no receipt yet); T+20 2/1/1; T+25 4/1/1; T+30 4/1/1. Sent-to-read about 67% (4 of 6 accepted per stage); provider failures 0. The `PERMANENT_FAILURE` rows (3, 2, 3, 1) are all `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED`, i.e. policy blocks, not provider errors.
- Checks: no duplicate reminder per order and stage (0 duplicates); no expired genuine order without a sent reminder, review row or expiry audit (0 silent expiries); 0 overdue stages; the main queue has one consumer and the dead-letter queue has no consumer (not inspected for messages).
- Genuine COD conversion at 13:01 UTC on 2026-12-10: reverified. Authorization recorded 12:31 (COD total PKR 375, advance 250, terms `GFS-COD-FALLBACK-001-V1`), conversion at 13:01 with 3 reminders delivered; one conversion.
- Recipient-unavailable on a genuine order: `FS-CKD7-1NK1-QQA3` (created 2026-12-09 18:11, expired, before the 2026-12-10 recipient fix). Its conversation has a wa_id and its customer row has none, which is exactly the returning-customer case fixed by resolving the recipient from the verified conversation; no genuine case has occurred since. K140 (post-fix, now a classified test order) remains unexplained and closed. Post-reminder payments and conversions cannot be attributed to reminders from these records alone; they are reported as outcomes only.

## 4. Acceptance
No gate changes: 38/44 (86.4%), operational scope 30/30. REL03 closure stands with the dual Advance/COD screen device-unverified (payload tests only). Remaining six gates unchanged (S2 owner confirmations, S5, S7, S8 external, S6 deferred).

| Requirement | Result |
|---|---|
| Admin e9095dc deployed and K140 classified, analytics excluded | PASS |
| Meta policy verified from official page | PASS (partly summary-based; noted) |
| Monthly free tier use in the guard | BLOCKED (owner decision plus metering; no candidate) |
| Reminder funnel audit, no duplicates or silent expiry | PASS |
| Recipient defect root cause | PASS for the genuine case (pre-fix); K140 closed |
