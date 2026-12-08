# Task074: final release and automation

Written for: you, as owner. Work on 2026-12-08, 20:52 to 21:10 UTC (9 December in Pakistan). No deployment, migration, setting, template submission, payment or message. Advertising was not opened.

## Result

**Gates: 34/44 (77%), none closed in this task.** What could be built was built; the 10 open gates need your approval, genuine activity, a physical check or an outside party. One candidate, `449b506`, replaces the earlier two. It is not deployed. Approvals: `release/GFS-V2-activation-packages.md`.

## Done

| Item | Result |
|---|---|
| Candidate contents | `ac361b5` and `ab79fa9` are both inside it |
| Language after restart | Defect fixed: restarting a chat erased the language used for an earlier order's label and notices |
| 30-minute rollout | New `ORDER_INTENT_ROLLOUT_MODE`: `TESTER_ONLY` limits the workflow to your number before `PUBLIC` |
| 12 shipment templates | Built and switched off. Used only after the 24-hour window and only inside a proven free window; English and Urdu; customer image only |
| Template check | Meta, read only: Get Free Seeds account, 12 shipment templates active, quality pending |

## Limits

- A held test order cannot run reminders or expiry without weakening its safeguards, which were not changed. The workflow was tested in isolation; the production check needs your exception (package B1).
- No template has been sent through Meta from this system. Its free delivery is unproven until the first one.

## Live evidence since the release (aggregates, read 21:03 UTC)

| Measure | Value |
|---|---|
| Send start | median 2.46 s, P95 5.71 s, max 8.93 s, 176 of 500 samples |
| Meta acceptance | median 4.23 s, P95 7.61 s, max 10.51 s, 175 samples |
| Unanswered | 4 unsupported types, 2 overtaken by a newer message (6 of 181, 3.3%; limit 6%) |
| Queue | 28 sent; 8 held by design; none pending or dead |
| Money | 2,692 orders, PKR 858,850 payable, 2 paid, none without a payment record |
| Billing | 0 paid-delivery incidents. Meta's invoice was not read |
| Activity | 3 orders, 2 COD, 1 Easypaisa QR delivered, 0 receipts |

All thresholds hold. Not yet seen live: JazzCash QR, payment switching, receipt acknowledgement, a sent reminder, packing, dispatch, settlement.

**Receipts without an acknowledgement (read only, nothing sent or approved):** 10 orders in review have no accepted message since their receipt (5 Easypaisa, 4 JazzCash, 1 Bank Transfer). For 4 of the orders an acknowledgement was attempted and blocked because free delivery was unknown; 3 of those were still inside the 24-hour window. The earlier figure of 11 used a query that was not saved, so the two cannot be reconciled one by one. Please answer the open ones from your phone if they matter.

**S4 and fulfillment:** S4 is the free-messaging stage and stays closed. Packing, dispatch and settlement evidence belongs to S3, S6 and S9, which stay open.

## Stages

| S0 | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|
| 100% | 83% | 75% | 75% | 100% | 67% | 33% | 50% | 50% | 60% |

## The 10 open gates

| Needs | Gates |
|---|---|
| Release and your activation | S1 live (B), S8 live (C) |
| Your confirmation | S2 historical confirmations, S9 REL02 |
| Genuine activity after release | S3 live approval, S6 live label |
| Authorized controlled test | S9 REL03 |
| Outside party | S5 Pakistan Post registration, S7 tracking permission |
| Physical print (deferred, not passed) | S6 LABEL01-06 |

Return rate stays unknown until postal results are recorded. The commission basis and the published Urdu confirmation template's old COD wording are still open.

## Checks

| Check | Result |
|---|---|
| Tests | 847/847 |
| Runtime acceptance | 98/98 |
| Type check, lint, dependency audit | Pass, pass, 0 findings |
| Dry-run bundles (candidate manifest) | Built |
| Protected files | 923/923 |
| Identities | Cloudflare `cb5066a6…`, GitHub `gardenshop`, Meta business Get Free Seeds |
| Admin screens | No screen changed since the Task073 browser check; only the label's language lookup changed |
| Production drift | NO_DRIFT at 20:56 UTC; end result in `STATUS.md` |

## Requirements

| Task section | Status |
|---|---|
| 1 Owner direction | PASS |
| 2 Production protection | PASS; 24-hour/500-reply acceptance and GFS-STABLE-V2.0 BLOCKED until 2026-12-09 16:03 UTC and 500 replies |
| 3 One candidate | PASS |
| 4 30-minute workflow | PASS in isolation; controlled production test BLOCKED on your exception |
| 5 Shipment notices | PASS built and off; controlled live acceptance BLOCKED on activation |
| 6 Close S0–S9 | FAIL as a whole: 34/44 |
| 7 Final live acceptance | BLOCKED on time, sample size and genuine activity |
| 8 Approval package | PASS |
| 9 Zero regression | PASS |
| 10 Records and push | PASS |
| 10 One-minute pulse | FAIL: some gaps between reports were longer than 60 seconds |
| Earlier tasks: label release, activations, owner items O06 and O07 | BLOCKED on your decisions |
