# Task069: stage 1 production release (2026-12-08)

Written for: you, as owner.

## Result

**Stage 1 of `d797e50` is live. Live acceptance is open; the protected GFS-STABLE-V2.0 baseline is not yet created.**

## Live now

| Item | Value |
|---|---|
| API version | `128c4373-3b84-4071-8f54-d830b8434697` (deployed 16:02:50 UTC) |
| Admin version | `785633c4-db69-4c9f-beda-813d79b2d58d` (deployed 16:03:24 UTC) |
| Schema | 0060; migrations 0054–0060 applied 16:00:22–16:01:47 UTC |
| Approved commit | `d797e5083fee26aac9b2978d4eaf0439760d4440` |
| Release commit | `8e008db` on `codex/gfs-v2-release` (only the build block removed) |
| Served API code SHA-256 | `6fe812965b672c681be386343a5893d73eaf729e992775f8489537e83e235c73` |
| Served Admin code SHA-256 | `5be839ea8ce18fea634bc39684ced454285a49fcf850ad651573bbce7c099d1b` |
| Live manifest | `release/GFS-V2-STAGE1-LIVE.manifest.json` |
| Rollback | API `2af4c35e`, Admin `670d1150`, on your decision. Never reverse D1 |

Drift against V1.1 showed only versions and schema. Secrets, configuration records, payment methods and bindings are unchanged. Switches are as approved: recovery reminders on; new automation, 30-minute workflow, shipment notices and CAPI off; Bank Transfer disabled; postal lookup not run.

The approved bundle files themselves were uploaded without rebuilding. A rebuild from the release folder gave different hashes only because it writes different folder paths into comments; the code was identical.

## Preflight

NO_DRIFT; accounts verified; `quick_check` ok and no foreign key error; no duplicate tracking number; Access 302; queue with 2 producers and 1 consumer; Time Travel covers the rehearsal snapshot of 2026-12-07 13:29 UTC; bookmark taken 15:59:57 UTC and kept privately.

## Financial integrity

Before, after each migration and after deployment: 2,689 orders, PKR 857,800 payable, 2 paid. Every order has a payment record.

## Live acceptance so far (16:03–16:16 UTC)

| Item | State |
|---|---|
| Customer messages answered | PASS: 5 of 5 accepted, 4 replies read |
| Webhooks, flows endpoint, cron | PASS: 200; no Worker error in Cloudflare metrics |
| Free-window proof | PASS for 1 stored; rate not yet measured |
| Easypaisa instructions and QR | PASS: delivered |
| JazzCash QR | PENDING |
| Blocked reminder closes cleanly | PASS: one, `FREE_BILLING_UNKNOWN_OR_MISMATCHED`, closed as failed |
| Reminder line breaks | PENDING: no reminder sent yet |
| Stale reminder suppression | PENDING |
| Receipt acknowledgement, unusable-file reply | PENDING: no receipt yet |
| New order, payment switching, one-tap COD | PENDING: none yet |
| Admin home and four screens, signed in | PASS: APIs 200, a way back on each |
| Historical reconciliation view | PASS: available; nothing confirmed |
| Packing, dispatch, money-order settlement | PENDING: no genuine action yet |

No test order or test message was created.

## Speed and billing

| Measure | Before (24 h) | Since release | Verdict |
|---|---|---|---|
| Send start, median | 3.4 s (P95 5.3 s, n=1,391) | 2.5 s (n=4) | Too few to judge |
| Meta acceptance, median | 5.6 s (P95 7.6 s, n=1,236) | 4.2 s (n=5) | Too few to judge |
| Unresolved or suppressed | 5.0% | 0 of 5 | Too few to judge |

Target 1–3 s is not yet shown. The comparison needs 24 hours and at least 500 replies: after 2026-12-09 16:03 UTC, using `release/latency-acceptance.sql`. A blocked reminder is intentional suppression and answers no customer input.

Meta, WhatsApp account "Get Free Seeds", 2–8 December (almost all before release): 6,243 messages delivered, all free (325 customer service, 5,918 free entry point), 0 paid, approximate charges USD 0.00. Post-release reminder billing is not yet visible; none has been sent.

## Receipts without an acknowledgement

11 orders, read only. At 16:08 UTC, 3 could still be messaged (13.7, 13.8 and 16.6 hours left). Nothing was sent or approved.

## Label restriction

The physical check is open. Keep printing parcels with the standalone Label Printer and put no new Admin label on a shipment. This is an instruction, not a software block: Admin will still print the new label if asked. Test file and expected result: 101.6 × 152.4 mm at 100%, barcode `VPL00000001`.

## Acceptance

32/44 (73%). Closed on live evidence: S9 REL01. A06 stays open until the proof rate is measured.

| Stage | S0 | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Complete | 90% | 83% | 75% | 75% | 80% | 67% | 33% | 50% | 50% | 60% |
| Remaining | 10% | 17% | 25% | 25% | 20% | 33% | 67% | 50% | 50% | 40% |

Deferred and open: O03, O06, O07, O10, O12, O14, O15, O23. Blocked externally: O16.

## Later activation (nothing enabled)

1. Finish the 24-hour comparison and the pending live items, then freeze GFS-STABLE-V2.0 with its tag and manifest.
2. 30-minute workflow: your approval, one authorized controlled test, then switch on `PAYMENT_AUTOMATION_V2_ENABLED` and `PAYMENT_REMINDERS_V2_ENABLED` together and watch expiry and skipped reminders.
3. Shipment notices: first your billing decision (most parcels arrive after the free window), then your approval to set `SHIPMENT_NOTIFICATIONS_ENABLED`.

## Requirements

| Task069 section | Status |
|---|---|
| 1 Preflight | PASS |
| 2 Approved scope | PASS |
| 3 Controlled deployment | PASS |
| 4 Label restriction recorded | PASS |
| 4 Physical label check | BLOCKED (you) |
| 5 Live acceptance | BLOCKED: partly passed, rest awaits genuine traffic and actions |
| 6 Comparable latency | BLOCKED until 2026-12-09 16:03 UTC |
| 6 Actual billing read | PASS |
| 7 Zero regression | PASS: same code as 794/794, 92/92, build, typecheck, lint and audit earlier today; protected files 923/923 |
| 8 Gates revalidated, activation plan | PASS |
| 8 GFS-STABLE-V2.0 baseline | BLOCKED: acceptance not sufficient yet |
| 9 Records and push | PASS |
| 9 Pulse every 60 seconds | FAIL: gaps while commands ran, and some pulse times ran ahead of the clock |

| Task068 item | Status |
|---|---|
| Deployment (7) | PASS |
| Post-release acceptance (8) | BLOCKED, as above |
| Physical label; acknowledgement to reachable customers | BLOCKED, unchanged |
