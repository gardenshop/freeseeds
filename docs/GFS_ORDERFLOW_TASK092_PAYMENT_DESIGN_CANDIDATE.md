# Task092: approved payment message, typed cancel, bounded tester allowance (candidate `252a82e`)

Written for: the owner.

**Candidate `252a82e` (API only, no migration, Admin unchanged) restores the approved payment message on every path, adds typed cancel for open orders and a bounded 15-reply tester allowance. It replaces `6720303`, which is not deployed and must not be. Live is unchanged: API `36f080cb`, Admin `d2d8e8ba`, schema 0061.**

## 1. Payment message (GFS-PAYMENT-MESSAGE-DESIGN-001)
One function, `orderIntentPaymentMessage`, renders the message for the 30-minute options, the repeat reply and the legacy/held-order screen. The old compact text, the old Image1 layout and the "Order Confirmed" variant are gone, so no competing layout remains.

Before (live `36f080cb`, Task090 text):
```
Order: FS-XXXX
Confirm within 30 minutes.
Advance: PKR 250 (save PKR 125)
Cash on Delivery: PKR 375 (includes PKR 125 fee)
Tapping COD confirms now. If you choose advance and payment is not received within 30 minutes, your order is confirmed automatically as Cash on Delivery for PKR 375.
```
After (`252a82e`, English, COD fallback active; sample amounts 250 / 375 / 125):
```
*Order Details Confirmed!* ✅
Order: FS-XXXX

*Choose how you want to pay.*

💳 *Advance Payment: Rs.250*
Pay now and save Rs.125.

🚚 *Cash on Delivery: Rs.375*
*Cash Collection Fee: Rs.125 (included)*
Pay when your parcel arrives.

⏳ Confirm within 30 minutes.
By choosing Advance, you agree to COD at Rs.375 if unpaid after 30 minutes.
```
Buttons: `Pay Advance Rs.250`, `Pay COD Rs.375` (Urdu `ایڈوانس Rs.250`, `COD Rs.375`). The last text line appears only while COD fallback is active, so the Advance tap is an informed authorization; the exact text shown is hashed into that authorization. Urdu uses the same layout with natural wording, "ڈلیوری پر ادائیگی" and the fee line `*کیش کلیکشن فیس: Rs.125 (شامل)*`.

"Order Details Confirmed!" is shown only after the Confirm Order tap on the REVIEW v10 summary (the options are built in the Confirm branch; REVIEW is not bypassed). The fee is dynamic from the stored COD policy, bold, on its own line, and included in the COD total. No summary copy, separators or repeated amounts.

Protection: exact rendered-text assertions in English and Urdu, with and without fallback and without COD, in `tests/order-intent.test.ts`, `tests/cod-fallback.test.ts` and `tests/guided-lead-only.test.ts`; plus a negative check against the old wording and separators.

## 2. Conversation state
Kept from `6720303`: closed-chat reset (an order cancelled or archived elsewhere never shows payment), "Place a new order", completed customers get status + Check Order + Place a new order, no Cancel Order on error replies.
New: no Cancel Order on the legacy PAYMENT_GRACE screen (typed cancel and the pre-order Cancel Offer remain). Typed cancel, English `CANCEL` or Urdu `منسوخ` / `منسوخ کریں` / `کینسل`:
- cancels a genuinely cancellable open order once (unpaid, no receipt, no COD, not test/held/archived, not in the 30-minute workflow's own path) with audit `ORDER_CUSTOMER_CANCELLED`, and offers Place a new order;
- for a confirmed, paid, in-review or held order it changes nothing, tells the customer it is recorded for review, and records `ORDER_CANCELLATION_REVIEW_REQUESTED`.
Not changed: the WELCOME, OFFER and Fertilizer wording (registry), the 30-minute cancel path.

## 3. Tester allowance
`WHATSAPP_TEST_REPLY_ALLOWANCE` (10–15, default and any other value 10) raises the attempt budget only for the configured tester inside its 30-minute window. No global change, no counter reset, no bypass; ordinary customers are never counted; migration 0053 holds are untouched. It is set for one window and set back to `"10"` afterwards.

## 4. Verification
| Gate | Result |
|---|---|
| Full suite | 915/915 (76 files) |
| Runtime acceptance | 120/120; local webhook median 277 ms, P95 430 ms, max 523 ms, 108 samples; no processes left |
| tsc, eslint, npm audit | clean, clean, 0 |
| Bundles from `252a82e` | API `fafe0461…`; Admin `2042f773…` = live Admin (not redeployed) |
| Manifest | `GFS-V2-TASK092-payment-design-candidate.manifest.json`, `--verify` PASS; replaces API `36f080cb` |
| Dry-run (production config) | PASS; test flag false, fallback true, tracking true from 2026-12-10T09:46:00Z preserved |
| Drift | NO_DRIFT 13:05 UTC against the Task091 live manifest |
| Admin browser walk | not needed: Admin bundle unchanged |

## 5. Genuine activity since the activations (aggregates, 13:07 UTC)
Orders 2,744; paid 6; approved PKR 2,500 (unchanged). Tracking: 4 references, 4 distinct orders, no duplicates, sequence next VPL 5. COD fallback: 3 authorizations, **1 conversion** (13:01:15 UTC: amount equals the authorized COD total, 3 reminders delivered, one COD row, state COD_PENDING, one reference, no PAID). Review list: 1 open item `FALLBACK_NOT_DELIVERABLE` (11:04:15 UTC), order still unpaid and unconverted, awaiting an operator decision in Admin; this is the designed no-silent-expiry path, not an incident. Silent expiries since activation: 0. No duplicate, unauthorized or paid-message incident was found.

## 6. Requirement check (Task090–092)
| Requirement | Result |
|---|---|
| Approved payment design, EN/UR, fee prominent, one layout, exact tests | PASS (synthetic; candidate) |
| REVIEW v10 not bypassed | PASS (confirm branch unchanged) |
| Preserve `6720303` fixes | PASS |
| No routine Cancel Order incl. error and legacy; Cancel Offer kept | PASS (candidate) |
| Typed cancel EN/UR; paid/dispatched go to review | PASS (candidate) |
| Allowance max 15, one tester, one window, default 10 | PASS (candidate) |
| API-only successor, 0061 and Admin unchanged, manifest, dry-run | PASS |
| Deploy corrected API | PENDING exact approval of `252a82e` |
| One protected live test incl. screenshots | NOT RUN (needs the deploy) |
| COD fallback on; first genuine conversion | PASS (live, aggregate) |
| Tracking on; first genuine allocations | PASS (live, 4 references) |
| Label Printer, MO Printing, Hoja | untouched |

## 7. Next, once approved
Deploy `252a82e` (API only, `--keep-vars --strict`, fresh Time Travel point, NO_DRIFT first); open one tester window with `WHATSAPP_TEST_REPLY_ALLOWANCE="15"`, verify the first in-window message records a budget row, run the test through the payment screen, typed cancel and restart, screenshot the actual WhatsApp screens, cancel any held test order through the audited path, then set `WHATSAPP_TEST_ORDER_ENABLED="false"` and the allowance back to `"10"` and record the live manifest. Under 0053 a held test order never shows the payment screen or reminders: if the screen cannot be reached in protected mode it is not claimed live, and the evidence comes from the next genuine order's delivery record. Rollback: API `36f080cb`; never reverse D1.
