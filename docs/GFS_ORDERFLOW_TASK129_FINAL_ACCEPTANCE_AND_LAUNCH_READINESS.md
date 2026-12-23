# GFS-ORDERFLOW-TASK129 final acceptance and launch readiness (2026-12-23)

## 1. Production baseline (read-only, 13:28Z)
- Account `cb5066a6…` pinned; drift vs GFS-V2-TASK128-LIVE: only the hourly system row `whatsapp.pricing_month` (equivalent to NO_DRIFT). Ledger 0075 (29 rows), both indexes present, 3,002 orders, 17 approved payments Rs.71,875, 0 mismatches. New dead-letter jobs 0. R2 receipts bucket: r2.dev access disabled, no custom domain. Scheduler: lifecycle stages advanced on time (Task128 order B).
- 24-hour D1 measurement: **not yet possible**. The first complete post-migration 24 h window ends 2026-12-24 12:57Z. Partial measured result (Task128): the three hot queries fell from 1.066 billion rows/day to 0; whole-database reads projected −87%.

## 2. Tester allowance candidate (GFS-TESTER-ALLOWANCE-001)
- Commit `85361a0`, API bundle `d6de852d…`; manifest `docs/release/GFS-V2-TASK129-candidate.manifest.json`. API only, no migration, default off.
- Pricing verified: Pakistan service/utility rate USD 0.015 per delivered message from 2026-10-01 (third-party rate summaries agree with the rate already recorded in rules.md); 20 milli-USD reserved per message, so the USD 1 cap allows at most 50 messages.
- Controls: two recipients at most (secret), combined cap ≤ USD 1 in one atomic INSERT, mandatory expiry ≤ 2 h, every reservation counted, never reused, unknown acceptance held, only billing-evidence reasons (charge pause, opt-out, recipient blocks still deny), global paid replies unchanged and off.
- Tests: 8 unit tests (limits, recipients, reasons, combined cap, settlement, no reuse, window separation, 20-way concurrency) and 2 webhook-level tests (tester answered from the allowance, anyone else blocked, no global reservation).
- Holds apply to one configured tester (`COD_TESTER_WA_ID`); the recipient list for order journeys is therefore that tester only.

## 3. Unfinished tester order
- Owned by the seeded tester (matches the signed-in profile); created 2026-10-20; DETAILS_COMPLETED; Rs.250; one PENDING payment row, no receipt, no COD row, no tracking, no intent, not archived. Unpaid and unambiguous. Not changed: cancellation needs the owner's explicit authorization of this order.

## 4. Protected EN/UR journeys
- Not run: they need the API deploy, the window configuration and the tester order resolved first (all owner approvals).

## 5. Lifecycle evidence
- Live (Task128, genuine): T0 = DETAILS_COMPLETED; +10 READ, +20 SENT, +25 DELIVERED; T+30 without consent → operator review (no expiry, no conversion); direct COD order → VPL, label, notice, retention deletion.
- Synthetic (unit/runtime; QA Worker runs code identical to live): consent-based conversion exactly once at T+30 (EN/UR) and never without consent or warning; receipt at the deadline reviewed, not converted; late COD tap on a held order confirms once; receipt after +30 never pays; VPL and RGL numbered separately, unique under concurrency; label 4×6 stored privately and sent once.
- Not yet live: consent-based conversion, a receipt/payment race, an RGL (verified Advance). Labelled synthetic; no evidence created.

## 6. Outstanding gates (external or owner; not PASS)
- S2 owner reconciliation of historical orders (owner confirmations in Admin).
- S5 Pakistan Post registration (external).
- S6 physical label printing (owner-deferred scope; never PASS).
- S7 live tracking (needs Pakistan Post written permission; automated retrieval stays off).
- S8 live shipment notices via templates (billing decision and activation approval).
- Meta display name "Get Free Seeds": In Review, Connected; no submission; ads untouched; Offer Design 03 deferred.

## 7. Gates
- vitest 1303/1303, tsc 0, ESLint 0, audit 0, dry-run PASS, runtime 120/120, QA (isolated Worker, code identical to live): 105 PASS, 0 FAIL at 14:27Z, run in progress.
- Acceptance 39/44 = 88.6% (S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100).
