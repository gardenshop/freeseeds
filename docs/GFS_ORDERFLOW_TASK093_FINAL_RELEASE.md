# Task093: `252a82e` live; genuine lifecycle accepted; protected test blocked by an open order (2026-12-10)

Written for: the owner.

**Live: API `f96c22e7` serving `252a82e` (script identical to the approved upload `246cdb84`), Admin `d2d8e8ba`, schema 0061. Gates S1 live and S3 live are now closed on genuine evidence (37/44). The protected live test did not run: the tester chat holds an open, unheld order, and one message went to the wrong WhatsApp chat (see "Incident").**

## 1. Release
| Step (UTC) | Evidence |
|---|---|
| Before | NO_DRIFT 13:30; GitHub `gardenshop`; Cloudflare `cb5066a6…` (Get Free Seeds); Meta session = registered business `568026370701542` / ad account `1198439777611633`; bundle `fafe0461…` = manifest; D1 Time Travel point 13:31:57 |
| 13:32:21 | API `246cdb84` = `252a82e`; bindings and variables identical to `36f080cb`; health 200; finances unchanged (paid 6, PKR 2,500) |
| 13:33:17–13:36:54 | tester window variables set (`2d1e6894`) and reset (`f96c22e7`): flag `"false"`, allowance `"10"`, test mode `"false"`; same script |
| After | NO_DRIFT 13:40 against `docs/release/GFS-V2-TASK093-LIVE.manifest.json` |
Rollback: API `36f080cb` (`ebdd100`), then `c5af1505`; Admin unchanged. Never reverse D1. Switches live: 30-minute workflow ON/PUBLIC, COD fallback ON, tracking ON (cutoff 09:46:00Z), shipment notices ON; shipment templates, five-stage reminders, CAPI, Bank Transfer OFF.

## 2. Payment message design
Verified by exact-payload tests (EN/UR, with/without fallback, without COD; 915/915 suite) and by deployment of the exact bundle. Live rendering is **not yet observed on a device**: no new authorization has been recorded since 13:32:21. Hard check available once one arrives: each authorization stores the SHA-256 of the exact text shown, so its hash can be compared with `orderIntentPaymentMessage` output for that order's amounts.

## 3. Protected live test: BLOCKED
- Window 13:34:00–13:36:54 UTC (allowance 15). It was closed unused: the tester sent no message to the business in it, so no budget row, no order, no held order, no cancellation was created.
- Blocker: the tester chat holds an unheld order from 10:33 UTC (JazzCash chosen, QR sent, no receipt), the review item below. From that state START returns its status, so a new checkout, WELCOME, OFFER and the payment screen cannot be reached without closing that order. Typed cancel will not cancel it either (it is inside the 30-minute workflow's review state; it would only record a review request).
- Not claimed: WELCOME text/image, language, OFFER, fertilizer, province, details, summary, payment layout and restart on a device. No screenshots were taken.

### Incident (my error)
At 13:34:15 UTC I typed "Hi" into the open WhatsApp Web chat without first checking its header. The open chat was a personal chat of the signed-in account (not `@FreeSeeds`); the contact replied "G sir" at 18:34 local. I sent nothing else there, then switched to `@FreeSeeds` and read its last rows only. I did not delete the message. From now on every send is preceded by a header check for `@FreeSeeds` and aborts otherwise.

## 4. Genuine lifecycle accepted (COD fallback conversion at 13:01:15 UTC)
| Check | Evidence |
|---|---|
| T0 | options delivered and read; deadline 13:00:31 → T0 = 12:30:31 |
| Reminders | T+10 (due 12:40:31), T+20 (12:50:31), T+25 (12:55:31), T+30 final (13:00:31): each SENT and DELIVERED once |
| Authorization | one, 12:31:26 UTC, by the customer's Pay Advance tap, terms `GFS-COD-FALLBACK-001-V1`, COD PKR 375 recorded |
| Conversion | one, 13:01:15 UTC, PKR 375 = advance 250 + fee 125 = authorized total; 3 reminders delivered; order COD_PENDING/COD_PENDING |
| Rows and audit | one COD row; audits once each: submitted, method selected, fallback authorized, fallback converted, COD confirmed; one tracking reference `GFS-VPL-2612-0004` allocated once (`postalBooking:false`) |
| Duplicates / safety | one message per kind; no second conversion; not paid, not held, not test; silent expiries since activation 0 |
| Final notification | the T+30 final message was delivered; no shipment notice (no official article number exists) |
Tracking overall: 4 references on 4 distinct orders, no duplicates, cutoff 09:46:00Z respected; all internal `GFS-` references, none presented as postal.

## 5. Review item `FALLBACK_NOT_DELIVERABLE` (opened 11:04:15 UTC)
Order `FS-4YT1-0GG4-BM1R`: the tester's own order, created 10:33:43 UTC (before this release's window, so unheld, not a test, no hold), PAYMENT_PENDING / payment PENDING, advance via JazzCash chosen, payment QR sent, no receipt, no TID. COD fallback authorization recorded (customer tapped Pay Advance with the terms shown). Reminders: T+10 and T+25 SUPPRESSED with `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED` (this number has no verified free window, and proactive messages are free-only); T+30 suppressed as `ORDER_INTENT_UNDER_REVIEW`. With no reminder delivered, conversion is forbidden by GFS-COD-FALLBACK-001, so the order went to review instead of expiring or converting. Admin lists it (`/api/order-intent-reviews`: reason, deadline, authorization flag).
Safe options (none taken; none forces COD or creates evidence):
1. Leave it open: the customer can still pay the advance (QR already sent) and send a receipt, which moves it to payment review.
2. Operator expiry in Admin (deadline has passed): typing the order number resolves the review as `EXPIRED_BY_OPERATOR`; no payment is due, nothing is sent, history is kept. This also frees the tester chat for the protected test.
3. Customer cancellation is not available by text for this state.

## 6. Payments (S3)
Four real payments were approved on 2026-12-10 through the V2 one-Transaction-ID screen (`PAYMENT_ADMIN_ATTESTATION`, `bankVerifiedByProvider:false`): all four exact to the payable, receipt-bound, with a TID, not test, not held, orders PAID. 37 TIDs overall, all distinct; two earlier approvals (October) are historical. Paid 6, approved PKR 2,500 unchanged by this release.

## 7. Acceptance gates (original 44)
| Gate | Was | Now | Basis |
|---|---|---|---|
| S1 live acceptance | BLOCKED | **PASS** | workflow ON/PUBLIC and a complete genuine lifecycle (options, T+10/20/25/30, authorization, exact conversion, audits, one reference, no duplicates) |
| S3 live approval with real funds | BLOCKED | **PASS** | 4 real payments approved through the V2 screen with receipt, TID, exact amount, no duplicate TID |
| S9 REL03 controlled tests | BLOCKED | still open | the protected device test has not run; genuine production activity does not replace the owner-authorized controlled test |
Total **37/44 = 84.1%**. Remaining: REL03 and the gates that need genuine events not yet seen (C1 shipment notice on a real parcel, others per the register).

## 8. Verification
Suite 915/915, runtime 120/120, tsc/eslint/audit clean, manifest verified, dry-run PASS (Task092). No code changed in Task093.

## 9. Decision needed (one)
For the protected test the tester chat must be free of `FS-4YT1-0GG4-BM1R`: either you expire it as the operator (Admin → Order review → type the order number), or you approve me doing it, or you pay it. Then one window (allowance 15) runs from the free chat with the `@FreeSeeds` header check before every message.
