# Task061 — recovery acceptance and completion work (2026-12-08)

## Result

**V2 is not ready to release: 29 of 44 gates pass (66%), one more than Task060.** The other 15 need a release, live or external evidence, a physical print, or an owner decision. Production was not changed: no deployment, migration, configuration change, message or write.

## Recovery rehearsal on real data

Run by the owner, who alone holds the passphrase. Not repeated.

| Item | Value |
|---|---|
| Artifact | `gfs-orderflow-20261207132922Z-fep-005.gfsenc` |
| SHA-256 | `0217cd8360cc6d8f73625d29177d70f92d99699776c10b713e077d4577b30efa` |
| Result | `RECOVERY_REHEARSAL=PASS` |
| Migrations applied to the decrypted copy | 0054–0059 (files unchanged since) |
| Integrity / foreign-key violations | ok / 0 |
| Existing objects and financial totals | unchanged |
| Plaintext files left | 0 |
| Independent check | Read-only production aggregates up to the backup time matched the reported orders, payments, receipts, customers, audit rows and amounts |

Exact business totals are kept in private storage (`.audit-local/task061-recovery/`), not in this public repository. Application compatibility and rollback: V2 starts and passes runtime acceptance on a fresh database with migrations through 0059; V1 code starting and taking checkout on schema 0059 is Task059 evidence for the same migration files. This proves S9 REL04 together with the build block on non-local configurations. Not covered: Admin screen speed on production-sized data. Nothing is ever restored over production.

## Tracking number safety

- The authoritative source of accepted VPL numbers is the article number Pakistan Post issues, supplied by the owner. The Label Printer only imports such values and never generates them (read-only inspection; not modified).
- Three separate values: order number (`FS-…`), internal shipment reference (`GFS-VPL-YYMM-NNNN`, which cannot be mistaken for an article number) and the official article number.
- GFS references are refused as tracking numbers. Article numbers can be entered singly or imported (check first, then record) with duplicate detection and one audit each, including the source.
- Pakistan Post is not contacted automatically. Manual tracking-result import is unchanged.

## Labels

- Sender line set from the existing Label Printer records.
- Browser: Save PDF gives one 288×432 pt page; the barcode in it decodes to the assigned (synthetic) number. The label image can be stored privately for the customer message; nothing is sent.
- Money-order principal and commission print only when a sourced tariff is configured. **No tariff is configured, so none is printed.** The settlement correction required by the amount contract (FIN-MO-002) is not built.
- Physical print is still open. Test: open a label, Save PDF, print at 100% scale ("actual size", no fit-to-page) on 4×6 stock, check all text sits inside the label on one sheet, and scan the barcode: it must read exactly the number printed above it.

## Notifications

- Dispatch, delivery, return and label notices exist in English and Urdu with the article number; the label notice requires this order's own stored image.
- Tested with a mock sender only. No real sender is wired or scheduled.
- Meta (read-only): the only active templates are the two payment reminders. No shipment, delivery or return template exists.
- The COD confirmation sent today is shorter than the U01 wording in `GFS_ORDER_001_MESSAGE_SEQUENCE.md`. It was not changed; the owner must say which wording is current. S8 stays PARTIAL.

## Browser acceptance (local, synthetic)

| Journey | Result |
|---|---|
| Historical confirmation, one order and bulk | Pass; totals move, confirmed rows lock |
| Classify `FS-261019-000001` as test | **Defect found and fixed:** the button was disabled by that order's own hold, so the owner could not use it. After the fix it leaves the fulfillment queue, counts as TEST and is outside the rate denominators |
| Label PDF, barcode, store label image | Pass |
| Article number import | Pass: one recorded; not-ready, internal and unknown lines refused |

No console errors on these screens.

## Response speed

- Independent database reads on the reply path now run together (free-send checks, window check, duplicate checks, chat row, COD policy). No write was reordered; any failed check still denies the send.
- Same synthetic benchmark before and after (40 ms per statement, n=15): time to send median 1356 → 1146 ms, P95 1374 → 1153 ms (about 15%). Call count stays 37.
- **Production is unchanged** (V1 median 5.8 s, P95 8.6 s, n=1,259) and the 1–3 s target is not demonstrated. The 4,486 s outlier is explained in the Task060 report.

## V1 Admin repair (ready, not deployed)

Re-verified: 23 bundle lines replaced, Admin source only; base `acaf568f4bf679df1246604c1ff0895303e66454ab559264aeecc6c489112d2e` (identical to live), repair `73706c15b55f7e9898a33aa10f0d1bb981b48112333d66cdfcdb95667a929d5c`; tests 610 + 1 skipped; runtime 25/25 (unrepaired 20/25); browser pass; rollback is Admin version `9ba1ae75`. Details in the Task060 report.

## Regression

| Check | Result |
|---|---|
| Tests | 736/736 (66 files) |
| Runtime acceptance | 72/72; local webhook median 347 ms, P95 572 ms, max 826 ms (n=44, synthetic) |
| Type check (`npm run build`), lint, `npm audit`, isolated dry-runs | Pass, 0 vulnerabilities |
| Protected files | 923/923 |

**Intermittent failure.** Reproduced by running three full suites at once: 4–11 tests failed per run (9 of 9 runs). The failures were 5 s and 15 s time limits; a timed-out test kept working and disturbed the next one. 8 shuffled and 3 date-boundary runs without extra load all passed. The test time limit is now 60 s, with no change to any assertion; the same three-at-once load then passed 6 of 6 runs. The original Task059 failure left no log, so that it had this cause is likely, not proven.

## Requirements

| Requirement | State | Note |
|---|---|---|
| §1 Record recovery | PASS | |
| §2 Freeze and V1 repair | PASS | Awaits deployment approval |
| §3 Tracking safety | PASS (local) | Needs release with migrations 0054 and 0057 |
| §4 Labels | PARTIAL | Tariff and physical print |
| §5 Notifications | PARTIAL | Templates, real sender, U01 wording |
| §6 Speed | PARTIAL | Measured gain; target not demonstrated |
| §7 Reconciliation and test order | PASS (runtime and browser) | Production use needs release |
| §8 Gates | PASS | 29/44 |
| §9 Regression | PASS | See intermittent failure |
| §10 Documents and push | PASS | No storage relocation proven safe; none done |

## Owner decisions

1. Deploy the V1 Admin repair? (Isolated: Admin only.)
2. Is this the verified postal commission tariff, as the Label Printer applies it: each full Rs.20,000 = 100; a remainder under 10,000 = 75, from 10,000 = 100; at most 500? If so, give its source and effective date.
3. One physical 4×6 print and scan (steps above). The label heading reads "Get Free Seeds" while the sender line reads "Garden Shop": confirm both.
4. Keep today's COD confirmation wording, or switch to the longer U01 wording?
5. Authorize creating Meta shipment templates?
6. Written permission from Pakistan Post, only if automatic tracking is wanted.
