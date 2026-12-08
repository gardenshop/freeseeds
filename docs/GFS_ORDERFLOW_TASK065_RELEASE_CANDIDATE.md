# Task065: final release candidate (2026-12-08)

Candidate prepared, **not approved and not deployed**. Production is GFS-STABLE-V1.1, unchanged. No message, setting or data change.

## Defects found and fixed in V2

| Defect | Effect | In live V1.1 too |
|---|---|---|
| A free window ending seven days plus Meta's minute rounding was rejected | 614 of 633 pending proofs thrown away | Yes |
| Receipt acknowledgement did not use the reply budget | 5 payment receipts unanswered in 24 hours | Yes |
| After expiry, "Place a new order" showed no language buttons | Customer had to type | No (workflow off) |
| A notice run between two Admin writes consumed the newer event | "Delivered" lost | No (notices off) |
| A notice that failed before reaching Meta stayed marked as sent | Notice lost | No (notices off) |
| Parcels that may not be messaged stayed in front of the queue | Eligible parcels never reached | No (notices off) |

Each has a test that failed before the fix. The earlier intermittent missing "delivered" notice was never captured again; the second row of notice defects produces exactly that symptom, but it is not proven to be what happened.

## WhatsApp billing (read from Meta, 2026-12-08)

- Actual: 6,102 messages delivered Dec 2–8, all free: 5,791 free entry point, 311 free customer service. Paid 0, charges $0.00 (Meta calls its figures approximate). Outstanding balance $0.00; a card is on file.
- Estimate: at this rate about 1,200 non-entry-point service messages a month, a little over the 1,000 free.
- Genuine replies are not blocked when the allowance runs out: they use the reply budget (USD 5, warning only). Business Agent and CAPI untouched and off.
- Policy: [Meta pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/).

## 30-minute workflow

Both languages state the 30 minutes and that tapping COD confirms. Tests cover: reminders skipped with a reason, expiry without them, a late tap confirming nothing, and a restart after expiry with a new quote, new consent and exactly one new order. Off in production.

## Rehearsal

| Step | Evidence |
|---|---|
| API and Admin start, EN and UR checkout, one-tap COD, QR, payment switching, Admin payment and reconciliation, packing, dispatch, tracking, labels, money order, historical orders | Local runtime, synthetic data |
| Upgrade 0054–0060 with existing data preserved | Owner's real-data rehearsal; `tests/v2-upgrade-rehearsal.test.ts` |
| Rollback | V1.1 on the upgraded database: 617 passed, 1 skipped |
| Configuration and bindings | Compared with live; see release plan |

The skipped V1.1 test is not mandatory: it describes the old two-screen COD flow that GFS-DIRECT-COD-CONFIRMATION-001 replaced.

## Label (physical check pending)

File: `D:\free seeds\gfs-order-001-rev2\.gfs-next-v2\docs\release\GFS-synthetic-test-label.pdf`. Paper 4×6 inch, scale "Actual size" (100%), fit-to-page off. Measure 4×6 inch; the barcode must scan as `VPL00000001`. It is a synthetic reference, not a shipment.

## Gates and readiness

See the acceptance register: 31/44, 13 open (1 physical, 2 external, 10 release).

## Checks on the candidate

| Check | Result |
|---|---|
| Tests | 784/784 |
| Runtime acceptance | 92/92, eight consecutive runs (synthetic) |
| Browser (local Admin) | Orders, Postal tracking, Conversations, COD settings and Tariff load; no console error. Admin screens are unchanged since Task064 |
| Type check, lint, dependency audit | Pass, 0 vulnerabilities |
| Build and dry-run | Manifest built from the exported commit and verified |
| V1.1 on schema 0060 | 617 passed, 1 skipped (Task064; V1.1 code and migrations unchanged) |
| Protected Label Printer files | 923/923 |

Candidate commit and hashes: `docs/release/GFS-NEXT-V2-candidate.manifest.json`.
