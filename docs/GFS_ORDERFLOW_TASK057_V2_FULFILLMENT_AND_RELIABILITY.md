# Task057 — V2 fulfillment and reliability (2026-12-08)

## Result

The dependency-ready work is built and passes locally. **V2 is not ready to release.** Production was not changed.

## Owner request to mark all pending orders paid

Not performed. A read-only count showed that most unpaid orders cannot have funds on record (unshipped COD, no payment method chosen, or no receipt). PAID still requires verified funds. V2 now has a one-step screen so that payments actually seen on a statement can be marked paid quickly.

## Requirements

| Task057 requirement | State | Evidence or remaining work |
|---|---|---|
| Freeze and drift checks | Done | NO_DRIFT at start and end |
| V2 isolation | Partial | Invalid V2 credential and config/script guard tests. No restricted real token (needs owner) and no remote CI. |
| Admin artifact provenance | **Resolved** | See below |
| Evidence attachment for approved payments | Done (V2) | No second approval, ledger entry or message; append-only audit |
| The 2 live conflicts | Held | Await owner bank evidence. Bank Transfer stays OFF. |
| Packing, dispatch, tracking, bulk allocation | Done (V2) | One tracking number per order (0057); dispatch manifest CSV |
| Barcode, preview, reprint control | Done (V2) | Code 128; reprints are marked |
| PDF/image export | Partial | Browser print-to-PDF only; no image export |
| Sender details | Partial | Printed only when `LABEL_SENDER` is configured; no value is set |
| Postal principal and fee separation | Blocked | Needs verified tariff and FIN-MO-002 |
| Late and out-of-order input | Done (V2) | An older typed answer is never applied to a later question; it gets a recorded reason, not a reply |
| Performance | Partial | Below |
| Postal events and notification eligibility | Done with mock (V2) | Not scheduled and sends nothing; own-label media and sending not built |
| Migration and rollback rehearsal | Partial | Synthetic only; no restore of real data |
| Storage relocation | Not done | No candidate move was proven unable to disrupt tools |
| Temporary build copy | Awaiting approval | Verified disposable |
| Repository privacy | Not done | Needs separate approval |

Still open from Task055/056: reply-time target, restricted credential, storage, repository privacy, temporary build copy, live acceptance.

## Confirm received payments

`/payments/verify` lists receipt-backed payments under review, and approved payments missing evidence. The operator ticks those seen on the statement, names the statement, and confirms once (up to 50). Each row passes the existing single-payment guards: bound receipt, exact amount, verified receiving account, unique transaction ID (leading zeros kept), authorized Admin, audit.

## Admin artifact provenance

Active version `9ba1ae75` (#130, 100%, also the latest upload). The served `index.js` (1,428,499 bytes, SHA-256 `acaf568f4bf679df1246604c1ff0895303e66454ab559264aeecc6c489112d2e`) is byte-identical to a Wrangler 4.149.0 build of commit `67555a8` once dependency path comments are written three levels deep, as when built from a nested worktree. Read-only.

## Performance (isolated harness)

One ordinary typed reply: 45 D1 calls before this task, 41 or fewer now (85 before Task056). Eight repeated replies before the last change: median about 6 ms, maximum 7 ms with in-memory SQLite and a mocked provider. These times exclude network, D1 and Meta latency and say nothing about live speed. Live production was not re-measured; the last measure remains 8 replies, median 5.4 s, P95/maximum 7.2 s.

## Rehearsal

- Forward: migrations 0049–0058 apply over the synthetic fixture and preserve earlier rows (`tests/release-migration-compat.test.ts`).
- Rollback: frozen V1 tests pass 619/619 (1 skipped) on schema 0053. With 0054–0058 added, the only two failures are V1 test fixtures (its pinned migration list, and a fixture that rewrites an audit row). V1 application code never updates or deletes audit rows. A V1 duplicate tracking number would be refused by 0057.

## Integrated V2 acceptance plan

1. Resolve the owner blockers below.
2. Restore the latest encrypted backup to an isolated target; apply 0054–0058; compare row counts and financial totals.
3. On that copy, run V2 and then V1 against the migrated schema.
4. Staging visual check: EN/UR chat, both QRs, payment screen, labels on the real printer.
5. Separately authorized controlled tests with the approved tester: one advance approval with real funds, one COD, one Urdu journey.
6. Fresh Time Travel point, owner approval of the complete replacement, release, drift manifest for V2.

## Migrations (never applied to production)

`0054` tracking references, `0055` append-only financial audit, `0056` chat turns, `0057` unique tracking numbers, `0058` postal tracking.

## Gate

686/686 tests, 59 files; type check and lint clean; `npm audit` 0 vulnerabilities; both local dry-runs pass; Label Printer 923/923.

## Blockers needing the owner

1. Bank and wallet statements for payments under review and the 2 conflicts.
2. Independent proof of the Bank Transfer beneficiary.
3. Pakistan Post written permission or API access, verified tariff, and the sender text for labels.
4. A restricted Cloudflare development token, if wanted.
5. Backup passphrase for the real-data rehearsal, then authorized live tests and final approval.

Stage percentages: `docs/GFS_ORDERFLOW_ACCEPTANCE_REGISTER.md`.
