# Task063: approvals, money order settlement and release gates (2026-12-08)

V2 is not released. Live production is GFS-STABLE-V1.1.

## Done

| Item | Result |
|---|---|
| V1 Admin Packing repair | Deployed Admin only: `670d1150`, bundle `73706c15…29d5c`, from pushed commit `365003c`; 610 tests, 1 skipped; bindings and settings unchanged; rollback `9ba1ae75`. Manifest `GFS-STABLE-V1.1` (release branch, `889bf58`). Success of Mark Packing is seen only on a genuine owner action. |
| VP money order tariff | `docs/release/postal-tariff.json`: 75 to 10,000; 100 to 20,000; owner-verified. |
| Net settlement | Migration 0060 and an Admin form; immutable breakdown; short, mismatched, duplicate and concurrent cases refused. Not released. |
| Shipment templates | 12 Utility versions submitted and approved. Sending off. |
| 30-minute workflow defect | With automation on, a contact without verified free evidence got no reply after the contact number. Fixed; unit and runtime checks added. |
| Synthetic label | `docs/release/GFS-synthetic-test-label.pdf` and `.png`. Not physically printed. |

## Tariff evidence

- Owner-supplied sources: [Pakistan Post ordinary money order rate](https://www.pakpost.gov.pk/2023-09-17-ordinery-money-order-rate.pdf), [money order page](https://www.pakpost.gov.pk/moneyorder.php). Not fetched by automation.
- Not confirmed: assessment basis (money order amount or collected amount), effective date, later circulars.
- Conflicting secondary reading, to check with the post office: [EP tariff](https://ep.gov.pk/tariff/umo_tariff.asp) and [a third-party summary](https://pakera.pk/send-money-order-pakistan-post-fees/) quote higher urgent money order fees for some COD services.

## Checks

| Check | Result |
|---|---|
| Tests | 767/767 |
| Runtime acceptance | 84/84 (synthetic, mocked providers) |
| Lint, type check, build, audit | Pass, 0 vulnerabilities |
| Isolated dry-run bundles | API `2aacb71a…`, Admin `143dff89…` |
| V1.1 code on schema 0060 | 615 pass, 1 skipped, 2 fail: a migration-count assertion, and a fixture that edits a financial audit row (now forbidden; no V1.1 code does this) |
| Protected Label Printer | 923/923 |
| Production drift | NO_DRIFT against V1.1 |

## Performance (local, synthetic, 40 ms per statement, n=15)

Time to send median 1030 ms, P95 1048 ms, max 1048 ms; 36 database calls, 28 before the send. Unchanged from Task062. The calls before the send are mostly ordered writes (duplicate admission, per-chat turn, send claim) and billing checks, plus content reads that must stay fresh. No further change made. Live V1 stays at median 5.8 s; 1–3 s is not demonstrated.

## Acceptance

30/44 gates (68%). S6 amounts now passes; release rollback (S9 REL04) is partial again until 0060 is rehearsed on real data. See `GFS_ORDERFLOW_ACCEPTANCE_REGISTER.md`.

## Limits

- The 30-minute workflow needs verified free-entry-point evidence. Production stores none, so enabling it today would reach few or no contacts.
- Shipment messages carry the tracking number but no direct tracking link, until one real article confirms the link.
- Approved templates do not make proactive sends free.

## Owner actions

1. Print the synthetic PDF on 4×6 inch stock at Actual size (100%), fit-to-page off. Scan the barcode: it must read `VPL00000001`, the same as printed. Measure the label: 4×6 inches. Report the result.
2. Ask the post office which money order returns VP cash, its commission, and whether it is charged on the money order amount or on the amount collected.
3. Run the recovery rehearsal on the verified snapshot: `node scripts/gfs-recovery-rehearsal.mjs <vault-dir> <name.gfsenc> <sha256>`. Expect `RECOVERY_REHEARSAL=PASS` with migrations through 0060.
4. Optional: obtain written permission or an official API from Pakistan Post before any automated tracking.
