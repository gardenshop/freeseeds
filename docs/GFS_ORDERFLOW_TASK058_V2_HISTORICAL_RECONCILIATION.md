# Task058 — V2 historical reconciliation and completion (2026-12-08)

## Result

Historical reconciliation, late-message replies and the label image export are built and pass locally. **V2 is not ready to release.** Production was not changed: no deployment, migration, configuration change, message or write.

## Defect found and fixed

Since `7504dde` (Task056) the V2 Admin Worker **could not start**: its entry file exported a plain string, which the Workers runtime rejects. Tests and dry-runs did not catch it. Fixed, now guarded by a test, and both Workers were started locally. Earlier "dry-run OK" statements did not prove the Admin could run.

## Historical reconciliation (GFS-HISTORICAL-RECONCILIATION-001)

Screen: `/payments/historical` (migration 0059). Select orders, tick Payment / Dispatch / Delivery, preview the exact orders and total, type nothing but the shown confirmation, and receive a batch audit reference. Up to 200 orders per batch.

- Recorded as owner-attested, separate from independently verified payment. No order, payment or amount is rewritten; no transaction ID, tracking number or date is created; no message, dispatch instruction or CAPI event.
- A confirmed order is locked: it leaves the work queues, gets no label, tracking, manifest row, reminder or receipt match, and the customer's chat starts afresh.
- A transaction ID can be attached later.
- A COD payment needs delivery; delivery needs dispatch.

### Eligible cohort (read-only count, 2026-12-08 07:26 UTC)

| Selection | Orders |
|---|---|
| Bulk: confirmed COD (1,428 pending, 3 packing, 1 dispatched) | 1,432 |
| Bulk: advance with receipt awaiting verification (was 69 in Task057) | 72 |
| Bulk: advance approved | 1 |
| One at a time, all three together: method chosen, no receipt review | 261 |
| Excluded: never confirmed | 900 |
| Excluded: held or archived | 10 |
| Excluded: closed | 1 |

The system records one of these COD parcels as dispatched, so the owner must select which ones were actually sent.

**The two conflicts.** The JazzCash order is selectable. The Bank Transfer order is the protected incident order `FS-261019-000001`; it appears under Conflicts and cannot be confirmed without a separate owner decision.

## Requirements

| Task058 requirement | State | Evidence or remaining work |
|---|---|---|
| Freeze and drift checks | Done | NO_DRIFT at start and end |
| Owner-attested reconciliation, single and bulk | Done (V2) | Tests; not released, so no historical record is changed yet |
| Admin groups without double counting | Done (V2) | One group per order; sum equals order count |
| Barcode, sender/receiver, amount, reprint, manifest | Done (V2) | Manifest now separates the COD fee |
| Label PDF/image export | Done (V2) | Browser print-to-PDF; SVG image with private R2 copy, digest and audit |
| Sender value | Open | `LABEL_SENDER` is not set; owner to supply |
| Money-order principal and commission | Blocked | No verified tariff (FIN-MO-002) |
| Late messages | Done (V2) | A typed message that is not applied gets an EN/UR notice; exact repeats are only recorded |
| D1 calls per typed reply | 85 → 39 | Synthetic |
| Reply time 1–3 s | Not met | Production V1 since 2026-12-07 00:00 UTC: median 5.8 s, P95 8.6 s, max 4,486 s, n=1,259. V2 time unmeasured |
| Postal provider, tracking, returns | Done with mock | No authorized provider |
| Shipment notifications | Partial | One reserved notice per shipment with a mock sender; no own-label image message, approved templates or schedule |
| Isolated integration | Partial | All 55 migrations on an empty local D1; both Workers served locally; no end-to-end signed-webhook run outside the test suite |
| Rollback rehearsal | Partial | Synthetic. V1 tests on schema 0054–0059: 623 passed, 1 skipped, 2 failures in V1 test fixtures |
| Real-data recovery rehearsal | Not done | Needs the owner's backup passphrase |
| Deployment restriction | Done (V2) | Every non-local config refuses to build; invalid credential kept |
| Storage relocation | Not done | No move proven safe |
| Temporary folders | Awaiting approval | `.audit-local/task055-admin-67555a8`, `.audit-local/task058-rollback` |
| Repository privacy | Awaiting approval | Repository is publicly readable |

## Release notes

- Apply migrations 0054–0059 before the V2 Workers.
- Remove the `build` block from the production configs only as an approved release step.
- Rolling the code back to V1 keeps the 0059 locks: V1 screens would still list confirmed orders but could not change them.

## Quality gate

705/705 tests, type check, lint, dependency audit (0 vulnerabilities), local-config dry-runs, 923/923 protected hashes.

## Owner actions

1. Name any delivered COD orders you can select by date, or confirm you will choose them on the screen after release.
2. Decide the protected incident order.
3. Supply the sender line for labels.
4. For a real-data rehearsal, enter the backup passphrase privately.
5. Approve or decline temporary folder deletion and repository privacy.
6. Provide a verified postal tariff and written postal tracking permission.
