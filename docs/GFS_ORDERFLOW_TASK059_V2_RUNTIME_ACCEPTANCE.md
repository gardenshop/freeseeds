# Task059 — V2 runtime acceptance and integration (2026-12-08)

## Result

V2 now passes runtime acceptance in the local Workers runtime. **V2 is not ready to release**: 28 of 44 gates pass. Production was not changed (NO_DRIFT at start and end): no deployment, migration, configuration change, message or write.

## Live V1 defect (owner decision needed)

Frozen V1 Admin reports `409 STATE_CONFLICT` on **Mark Packing** for a COD order **although the change is saved**. D1 counts rows written by database triggers, and V1 expects exactly one changed row.

- Reproduced locally by running the V1 source on a local D1: order state `PACKING`, one audit record, response 409. The following **Dispatch** step also failed in that run.
- Not tested in production. Other V1 actions with the same pattern were not individually checked.
- Operator guidance until a release: after this error, reload the order before repeating the action.
- Fixed in V2 (64 checks). Nothing was changed in production; a production repair needs a separate approval.

## Defects fixed in V2

| Defect | How found |
|---|---|
| Saved actions reported as conflicts (above) | Runtime acceptance; unit test databases now count like D1 |
| 4×6 label content 870 px on a 576 px page (two pages) | Browser; now 417 px, 489 px with a very long address |
| Downloaded label image had no physical size | Review; now 4 in × 6 in |
| Same reply image looked up twice per message | Profiling |
| Console error on Admin pages (missing favicon) | Browser |

## Runtime evidence

- `npm run test:runtime`: 59/59. Both Workers, fresh local D1/R2 with all migrations, signed webhooks, English COD and Urdu advance journeys, all 17 Admin pages, fulfillment, labels, manifest, historical reconciliation, no Worker log errors. Meta calls are answered inside the Worker.
- Chrome walk-through of the local Admin: home, orders, payment verification, historical (bulk and single), conversations, analytics, tariff and label pages without console errors. Tariff shows one browser advisory (missing autocomplete attribute).
- Label barcode decoded by an independent library (ZXing) from the screenshot of both the printed layout and the downloaded image.
- Not done: printing on paper, scanning with a hardware scanner, producing a PDF file.

## Response performance

| Measure | Before | After |
|---|---|---|
| D1 calls, one typed reply (synthetic) | 39 | 37 (85 originally) |
| Local webhook ms, median / P95 / max (n=33) | 308 / 496 / 538 | 319 / 512 / 560 |

Local timing is unchanged within run-to-run variation and does not predict production. Production V1 (read-only, since 2026-12-07 00:00 UTC): median 5.8 s, P95 8.6 s, max 4,486 s, n=1,259. The 1–3 s target is **not met**; the split between database, Meta and queue time in production is not measured.

## Recovery and rollback

| Check | Result |
|---|---|
| Existing encrypted snapshot `fep-005` | SHA-256 and size match the record; earlier decrypt, integrity, schema and financial checks reused. No new backup |
| Time Travel | A restore point is returned for the snapshot time (read-only) |
| Upgrade 0053 → 0059 | Permanent test: only adds objects, re-runnable, integrity and foreign keys clean |
| V1 code on schema 0059 | Starts; English COD and Urdu advance-receipt checkout pass; V2-only screens absent; Packing/Dispatch show the defect above |
| Migrating a restored copy of real data to 0059 | **Not done** |

No passphrase is needed for what was run. A real-data rehearsal needs an isolated D1 target and a temporary D1 token that only the owner can create.

## Requirements

| Requirement | State | Note |
|---|---|---|
| §1 Freeze, drift checks | PASS | |
| §2 Identities, push | PASS | GitHub `gardenshop`, Cloudflare account and Meta ad account matched; no force |
| §3 Runtime acceptance rule and tests | PASS | GFS-RUNTIME-ACCEPTANCE-001 |
| §4 Historical reconciliation screen | PASS (local) | No live write; incident order not selectable |
| §5 Labels, tracking, manifest, returns, notices | PARTIAL | Mock postal only; no physical print; sender and tariff missing |
| §6 Performance | FAIL | Target not met |
| §7 Recovery rehearsal | PARTIAL | Real-data migration rehearsal not done |
| §8 Gate revalidation | PASS | Acceptance register |
| §9 Regression | PASS | 710/710, type check, lint, audit 0, dry-runs, 923/923. One unnamed test failed once in an early run and did not recur in 7 further full runs |
| §10 Storage and cleanup | BLOCKED | No move proven safe; deletion and privacy need approval |
| §11 Documents and push | PASS | |

Task058 items still open: sender value, money-order tariff, reply time, notification templates and media, real-data rehearsal.

## Owner inputs needed

1. Label sender line: business name, street address, city, postal code, contact number.
2. Verified postal tariff, and written permission or an official API for tracking.
3. Decision on the protected incident order.
4. Whether to approve a separate production repair of the V1 Packing error.
5. Approve or decline deleting `.audit-local/task055-admin-67555a8` and `.audit-local/task058-rollback` (no links or Git worktrees inside).
6. Approve or decline making the repository private.
