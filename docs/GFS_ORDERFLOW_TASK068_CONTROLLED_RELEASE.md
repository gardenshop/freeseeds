# Task068: final pre-release checks (2026-12-08)

Written for: you, as owner.

## Decision

**GO for stage 1 of candidate `d797e50`, once you approve that exact commit. Nothing is deployed.**

Your earlier approval named `9ec6dd4d`. The "Return to Admin" link you then asked for changed the Admin code, so that approval does not carry over.

## Candidate

| Item | Value |
|---|---|
| Commit | `d797e5083fee26aac9b2978d4eaf0439760d4440` |
| API bundle SHA-256 | `6fe812965b672c681be386343a5893d73eaf729e992775f8489537e83e235c73` (same as `9ec6dd4d`) |
| Admin bundle SHA-256 | `5be839ea8ce18fea634bc39684ced454285a49fcf850ad651573bbce7c099d1b` |
| Migrations | 0054–0060, unchanged |
| Difference from `9ec6dd4d` | One "Return to Admin" link on three Admin pages, and its test |
| Replaces | API `2af4c35e`, Admin `670d1150`, schema 0053 |

## Visual approval

You approved all reviewed screens on 2026-12-08. The designs are frozen. This was not a deployment approval.

## Money-order split

Rs.250 collected = Rs.175 money order + Rs.75 postal commission. This matches the verified rate (Rs.75 up to Rs.10,000, the same under both possible bases) and the rule in `COD_SETTLEMENT_SOP.md`. The COD fee is part of the 250 and is not deducted again.

## Stage 1 scope

On: existing payment-choice recovery reminders, verified free only, no backlog replay. Off: all new automation, 30-minute workflow, shipment notices, postal retrieval, CAPI, Bank Transfer. Normal replies and the USD5 warning-only policy are unchanged.

Deferred, not passed: O03, O06, O07, O10, O12, O14, O15, O23. Blocked externally: O16.

## Label print check (open)

1. Open `.audit-local/task067-visual-review/label-print-test-4x6.pdf`.
2. Choose 4×6 inch (101.6 × 152.4 mm) paper, scale 100%, "fit to page" off. Print one.
3. Scan the barcode with your phone. It must read `VPL00000001`.
4. Report the result.

Until you report a pass, keep labelling parcels with your current Label Printer and do not put a new Admin label on a parcel. Releasing with this open needs your explicit acceptance.

## Receipts without an acknowledgement

- 11 orders are in payment review without one; no payment was approved or changed.
- 3 can still be messaged (about 14.6 to 17.5 hours left at 15:12 UTC). All three chose Urdu. The free-only guard blocked each attempt, so nothing reached Meta and nothing would be a duplicate.
- Live Admin has no way to send them a message, and the release sends nothing for old receipts. Nothing was sent.
- Wording the candidate uses, for reference: "آرڈر {order} کی رسید موصول ہو گئی۔ ادائیگی ایڈمن کے جائزے میں ہے۔ تصدیق کے بعد اطلاع دی جائے گی۔"
- Review all 11 in Admin Orders.

## Pre-release checks

| Check | Result |
|---|---|
| Tests | 794/794 |
| Build, typecheck, lint | Pass |
| Dependency audit | 0 vulnerabilities |
| Dry-run bundles and manifest | Verified |
| Local runtime acceptance | 92/92 |
| Live code on upgraded database | Pass (617 passed, 1 skipped) |
| Browser walk-through of the three pages | Link visible, returns to Admin home, no console errors |
| Protected Label Printer files | 923/923 identical |
| Production drift | NO_DRIFT |
| Accounts | Cloudflare owner account and GitHub `gardenshop` verified; no Meta action taken |
| Schema | 0051–0053; no 0054–0060 object exists yet; six settlement guards present |
| Database integrity | `quick_check` ok, no foreign key error, no duplicate tracking number |
| Totals | 2,685 orders, PKR 856,050 payable, 2 paid (PKR 1,100) |
| Bindings, secrets, queue | Identical; only three new variables, no changed value |
| Admin Access | Unauthenticated request redirected (302); API health 200 |
| Time Travel | Available; the bookmark is taken immediately before the first migration |
| Recovery rehearsal 0054–0060 | Reused; migrations unchanged |

## Baseline before release

24 hours to 2026-12-08 15:12 UTC, live V1.1.

| Measure | Median | P95 | Max | Samples |
|---|---|---|---|---|
| Receipt to send start | 3.4 s | 5.3 s | 4,485 s | 1,391 |
| Receipt to Meta acceptance | 5.6 s | 7.6 s | 4,486 s | 1,236 |

The acceptance thresholds in the release plan are unchanged. Unresolved or suppressed inputs: 73 of 1,455 (5.0%); 158 inputs are still marked attempted. That is already just above the 4.9% acceptance line before any release. No billing incident is recorded. Actual Meta charges were not read in this task, and there is no new estimate.

## Deployment and rollback

Sequence, checks and thresholds: `release/GFS-NEXT-V2-release-plan.md`. Rollback is to API `2af4c35e` and Admin `670d1150`, on your decision only. The database is never reversed or restored over live data.

## Acceptance

31/44 (70%), unchanged.

| Stage | S0 | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Complete | 90% | 83% | 75% | 75% | 80% | 67% | 33% | 50% | 50% | 40% |
| Remaining | 10% | 17% | 25% | 25% | 20% | 33% | 67% | 50% | 50% | 60% |

## Requirements

| Task068 section | Status |
|---|---|
| 1 Visual approval, split, navigation | PASS |
| 2 Production freeze | PASS |
| 3 Label: instructions given | PASS |
| 3 Label: physical print and scan | BLOCKED (you) |
| 4 Receipts reviewed and wording prepared | PASS |
| 4 Acknowledgement to the 3 reachable customers | BLOCKED (no send path; none authorized) |
| 5 Release scope recorded | PASS |
| 6 Pre-release verification and approval request | PASS |
| 7 Deployment | BLOCKED (approval of `d797e50`) |
| 8 Post-release acceptance | BLOCKED (not released) |
| 9 Zero regression | PASS |
| 10 Records and identities | PASS |
| 10 Pulse every 60 seconds | FAIL (some gaps were longer while commands ran) |

Task067 items still open: the physical label check and receipt review above. Its pulse requirement failed.

## Approval request

Reply with one line:

> Approve release of d797e50, stage1, recovery on, listed deferrals accepted, label check open

If you have already scanned the label, replace the last phrase with what it read.
