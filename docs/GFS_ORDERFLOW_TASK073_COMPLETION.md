# Task073: S0–S9 completion

Written for: you, as owner. Work and live reads on 2026-12-08, from 20:31 UTC (9 December in Pakistan). No deployment, migration, setting, payment or message. Advertising was not touched; by your instruction its billing is outside development scope.

## Result

**One more gate closed: 34/44 (77%).** The other 10 need a release, your confirmation, real activity or an outside party. Candidate `ab79fa9` is ready and not deployed. `ac361b5` is unchanged.

## Found and fixed

| Defect | Effect | State |
|---|---|---|
| Voice, video, sticker, location and contact messages were never answered | Customers left waiting, including new ones | Fixed: guidance in English or Urdu, step unchanged, one answer per 10 minutes |
| A held test order failed at "Confirm Order" with the 30-minute workflow on | The planned controlled test could not have run | Fixed: held test orders stay out of the workflow |
| One request that could not be expired stopped the whole minute job | All expiries, reminders and payment messages could stall | Fixed |
| The 30-minute activation package named the wrong switches | Approving it would have started the old five-stage reminders | Package rewritten |
| A receipt sent after expiry appeared nowhere in Admin | A real payment could be missed | Listed on "Confirm received payments" (read only) |

None of the middle three was reachable in production, where the workflow is off.

## Live evidence since the release (aggregates only)

| Measure | Value |
|---|---|
| Send start | median 2.46 s, P95 5.71 s, max 8.93 s, 174 of 500 samples |
| Meta acceptance | median 4.23 s, P95 7.61 s, max 10.51 s, 173 samples |
| Unanswered inputs | 4 unsupported types; 2 payment-option messages overtaken by a newer message, both orders got a later message |
| Free-window proof | 10 of 10 answered opening replies stored proof; 2 returning chats that clicked an ad again have none (no proactive message goes to them) |
| Paid-delivery incidents | 0 |
| Queue | 27 sent; 8 held by design (CAPI off, reminder not free); none pending or dead |
| Money | 2,692 orders, PKR 858,850 payable, 2 paid, none without a payment record |
| Activity | 3 orders, 2 COD confirmations, 1 Easypaisa QR delivered, 0 receipts |

**Not yet seen live:** JazzCash QR, payment switching, receipt acknowledgement, a sent reminder, packing, dispatch, money-order settlement. No test order can safely produce the last three. If they have not happened by the 24-hour mark, the options are to wait for genuine activity or to accept them as open at the baseline.

## Gate closed

S4 live pricing evidence and metrics: per-contact proof is stored after the release, customer-facing messages show delivered or read, and there is no paid incident.

| Stage | S0 | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Complete | 100% | 83% | 75% | 75% | 100% | 67% | 33% | 50% | 50% | 60% |

Stage numbers follow the acceptance register, which differs from the short labels in the task text.

## The 10 open gates

| Needs | Gates |
|---|---|
| Release and your activation | S1 live, S8 live |
| Your confirmation | S2 historical confirmations, S9 REL02 |
| Real activity after release | S3 live approval, S6 live label |
| Authorized controlled test | S9 REL03 |
| Outside party | S5 Pakistan Post registration, S7 tracking permission |
| Physical check (deferred, not passed) | S6 LABEL01-06 |

## Unfinished development

- Template sends for shipment notices: not built; needs your decision because it sends outside the 24-hour window.
- The published Urdu confirmation template still has the old COD term (not sent at runtime).
- The earlier missing "delivered" notice was not reproduced (15 shuffled runs of the notice tests); its cause stays unproven.

## Checks

| Check | Result |
|---|---|
| Tests | 821/821 |
| Runtime acceptance | 97/97 |
| Type check, lint, dependency audit | Pass, pass, 0 findings |
| Dry-run bundles (candidate manifest) | Built |
| `ac361b5` manifest | Verified unchanged |
| Protected files | 923/923 |
| Production drift | NO_DRIFT at start; end result recorded in `STATUS.md` |
| Identities | Cloudflare account `cb5066a6…` and GitHub `gardenshop` verified |
| Browser walk-through | PASS after the owner reconnected Chrome: "Confirm received payments" with a synthetic late receipt, local Workers, desktop width, no console error or warning. Screenshot kept in `.audit-local/`. Meta was not opened |
| Rollback-on-schema check | Not repeated: no migration and V1.1 unchanged |

## Requirements

| Section | Status |
|---|---|
| 1 Advertising | PASS: nothing investigated or changed |
| 2 Protect production | PASS; 24-hour acceptance BLOCKED until 2026-12-09 16:03 UTC and 500 replies |
| 3 Complete S0–S9 | PARTIAL: 34/44 |
| 4 Final live acceptance | BLOCKED on genuine activity; unsupported-message gap fixed in the candidate |
| 5 Customer label | PASS in tests; release awaits acceptance and approval |
| 6 30-minute workflow | PASS locally; activation prepared; no controlled production test is possible |
| 7 Shipment notices | PARTIAL: free-only path ready and off; templates unused |
| 8 Deferred requirements | O03 live (return rate unknown until postal results are recorded); O06, O07 need you; O10, O14, O15 built and off; O12 built, commission basis open; O16 external; O23 updated |
| 9 Stable V2.0 | BLOCKED on acceptance |
| 10 Zero regression | PASS |
| 11 Records, push | PASS |
| 11 One-minute pulse | FAIL: several reports were more than 60 seconds apart |

Approvals: `release/GFS-V2-activation-packages.md`.
