# GFS-ORDERFLOW-TASK133: tester acceptance and operations close (2026-12-23/24, times PKT)

## 1. Rule
- GFS-QA-SCOPE-001 added to rules.md. The full isolated QA suite runs only when the API bundle SHA-256 changes, and always before releasing a changed hash. For the same hash, cite the previous complete QA run and run focused tests. Every code change follows reproduce, repair, retest.
- Previous complete QA for the live API hash `96580434…`: 139/139 on QA Worker `f8e995a4` (code `8ea5893`), 21:38–22:35 PKT 2026-12-23. Task133 changed no code, so no QA re-run was needed.

## 2. Live verification
- Account: `cb5066a6…` pinned, owner login. Push principal: `gardenshop`.
- API: deployment `6de821e5`, bundle `96580434…`. After the windows the current configuration version is `f1dc359d` (same bundle).
- Admin: `66f4f306`, bundle `fca0ab69…`. Ledger 0075. Health 200.
- Drift: NO_DRIFT against the new baseline `GFS-V2-TASK133-LIVE` (private `.audit-local/gfs-v2-task133-private.json`).
- Settings restored after each window:
  - `TESTER_PAID_ALLOWANCE_ENABLED=false`
  - `WHATSAPP_TEST_ORDER_ENABLED=false`
  - `WHATSAPP_TEST_REPLY_ALLOWANCE=10`
- Global reactive replies stay off. 0 dead letters.
- Financials: 17 approved payments, Rs.71,875, 0 mismatches.
- Tracking display: the Admin list, detail and article search show VPL/RGL articles (verified in Task132). No fresh failure, so the regression stays closed.

## 3. Protected tester windows (one registered tester, suffix 1810)
Each window was configured by a config-only deploy of the verified bundle:
- allowance unit 20 milli-USD;
- one combined cap of USD 1 across both windows;
- allowance 15;
- test-order holds on.

The signed-in profile was verified in WhatsApp Web, and the chat header `@FreeSeeds` was checked before every send. The first in-window message recorded a test-budget row, which proved the held tester before any order was created.

| Window | Allowance ID / start | Device-observed result | Held order | Cleanup | Restore |
|---|---|---|---|---|---|
| English | TASK133-W1, 22:53 | welcome, offer, fertilizer, province, details, summary (no COD or 30-min text), held Advance screen (JazzCash, Easypaisa), JazzCash instructions and QR image | test=1, hold, no intent, article or COD | cancelled via Admin (1 audit) | 22:58, version `4e24ccc2` |
| Urdu | TASK133-W2, 23:02 | cancellation-closed notice with Place a new order, welcome, اردو flow, RTL summary in روپے, ایزی پیسہ instructions and QR image | test=1, hold, no intent, article or COD | cancelled via Admin (200) | 23:06, version `f1dc359d` |

- Cost: 27 messages and 540 milli-USD reserved, within the USD 1 cap. At the actual rate (USD 0.015 per message) that is about USD 0.405.
- Charge path: no new billing incident, recipient block or `WABA_GLOBAL` pause. This proves the billing repair works live.
- The two-button Advance/COD card does not appear for a held tester order. This is by design (`codAvailable = !recipientScopedTestOrder && …`, GFS-TEST-SAFETY-001). Genuine customers receive it, and the direct COD orders confirm that. Showing it on the tester's device would need an owner exception.

## 4. Live evidence (aggregate D1, no customer data)
- **Reminders, genuine orders, last 24 h:**

  | Stage | Sent | Suppressed |
  |---|---|---|
  | +10 | 19 | 9 |
  | +20 | 18 | 11 |
  | +25 | 17 | 11 |
  | +30 | 13 | 15 |

- **No automatic expiry (Task123):** 10 genuine orders expired automatically between 22:37 PKT 2026-12-22 and 14:24 PKT 2026-12-23. All of them ran under the pre-Task123 API. The first live API containing `60e8ea8` was deployed at 16:42 PKT 2026-12-23. Since then there has been 0 expiry, and every overdue intent is in operator review (4, `FALLBACK_NOT_DELIVERABLE`). This is not a defect in the live code. The 10 earlier expiries stay as they are and are never revived automatically.
- **Consent-based COD:** 4 authorizations and 3 automatic conversions in the last 24 h (15 overall). Each conversion was allocated a VPL article and labelled.
- **Receipt protection:** 1 receipt ingested in the last 24 h (private R2, bound for review).
- **VPL/RGL allocation:** 10 allocations in the last 24 h, 0 below sequence 1000. RGL26111005 is on a verified Advance (Task131).
- **Labels and notices:** server-rendered, stored privately and sent once, with retention as described in Task130/131.

**Device-observed (tester phone, Task133):**
- EN and UR checkout up to the summary;
- the held Advance screen;
- JazzCash and Easypaisa instructions with QR images;
- the cancellation-closed restart;
- Urdu RTL text and the روپے currency format.

**Supported only by synthetic tests (QA 139/139, vitest, runtime):**
- the graphical Advance/COD card and a COD tap on the device;
- the ACCEPT_COD_FALLBACK reminder button tapped on the device;
- a receipt arriving at the deadline, and the receipt/COD race;
- a label viewed on a customer's own device.

## 5. D1 24-hour measurement
Not yet available. The first complete post-migration 24-hour window ends at 17:57 PKT on 2026-12-24. Partial result from Task128: the hot queries fell from 1.066 billion rows/day to 0, about −87% of all reads.

## 6. Task123–133
| Task | Result |
|---|---|
| 123 | PASS |
| 124 | PASS |
| 125 | PASS |
| 126 | PASS |
| 127 | PASS |
| 128 | PASS |
| 129 | PASS |
| 130 | PASS (tester windows completed in Task133) |
| 131 | PASS |
| 132 | PASS (tester windows completed in Task133) |
| 133 | PASS, except the 24 h D1 measurement: BLOCKED until 17:57 PKT 2026-12-24 |

Acceptance is 39/44 = 88.6%, unchanged:

| Gate | Score |
|---|---|
| S0 | 100 |
| S1 | 100 |
| S2 | 75 |
| S3 | 100 |
| S4 | 100 |
| S5 | 66.7 |
| S6 | 66.7 |
| S7 | 50 |
| S8 | 50 |
| S9 | 100 |

The open gates are external or owner scope: S2, S5, S6 (deferred), S7 and S8.
