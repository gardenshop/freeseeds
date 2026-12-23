# GFS-ORDERFLOW-TASK131 tracking regression and tester acceptance (2026-12-23)

Status: tracking defect found, repaired and tested in candidate `8ea5893`; NOT deployed (new artifact, needs exact owner approval). Tester windows NOT opened (billing repair not live). No paid message sent. No ad touched. Offer Design 03 deferred.

## 1. Tracking investigation (bounded, aggregate, no customer data recorded)
- Order selected in Admin: a direct COD order created 2026-12-23 14:13Z. D1: one article `VPL26121101` (live series, 11 characters), allocated 14:14:15Z; audits `TRACKING_REFERENCE_ALLOCATED`, `ORDER_FULFILLMENT_QUEUED`, `ORDER_LABEL_GENERATED` (Urdu), `ORDER_FULFILLMENT_NOTICE_SENT`, `POSTAL_ENROLLED` (assumed, not verified), `ORDER_LABEL_DELETED` after READ. Allocation, label, notice and retention were correct.
- Admin showed it as missing: list and detail `trackingNumber` null, "Tracking" blank, and searching `VPL26121101` returned 0 orders. The article was visible only inside the audit history (below the fold).
- Cohort since 2026-12-16 (58 allocations: 53 VPL, 5 RGL): every article 11 characters, 0 new sequences below 1000 (quarantined series untouched), 0 duplicate fulfillment jobs, 0 duplicate labels, 0 duplicate notices; the one allocation without a label is an owner-classified web test order (postal stopped), correctly suppressed. Eligible orders since 2026-12-16 without an allocation: 0. Automatic COD conversions: 15, all allocated and labelled. Verified Advance `RGL26111005`: payment APPROVED, label generated, notice sent, label deleted.

**Root cause:** a display and search defect, not a missing allocation or timing fault. The Admin Orders list/detail projections read only the operator-assigned official tracking audit (`ORDER_TRACKING_ASSIGNED`); they never read `tracking_references`, and search covered only order number, daily sequence, name, city and phone.

## 2. Repair (Admin only; `a670ceb` + `8ea5893`)
- List, change feed and detail read each order's allocated article by primary key (chunks of 50, only a missing table on pre-0054 schemas is tolerated; any other database error propagates).
- List row shows the article after the state; detail has a separate "Article number" field: "(assigned, not a postal booking)" or "(legacy, quarantined)" below sequence 1000. The official "Tracking" field and all tracking actions are unchanged.
- Exact article search (`VPL`/`RGL` + 8 digits, spaces/hyphens ignored) through the unique `(prefix,month,sequence)` index.
- No change to allocation, existing articles, labels, notices, postal records, layout CSS or the API.
- Tests: `tests/admin-article-display.test.ts` (list, detail, quarantined flag, exact search, missing article, order-number search kept, index plans, rendering).

## 3. Tester billing repair 544d17a
- Bundles reproduced: the release method (clean archive, build line removed, node_modules junction with the uppercase `D:` path) rebuilds live `85361a0` as `d6de852d…` exactly. A lowercase `d:` junction changes only esbuild path comments (verified byte-identical after case folding); the method now pins the uppercase path.
- `544d17a` API release bundle `96580434d2ea5e6e98ee98bf44f6dae07cb78c5d8ed32e85c9ca6040257efe50` = recorded candidate. `8ea5893` API bundle is identical (Admin-only change).
- QA (isolated `getfreeseeds-api-qa`, version `f7ea0ddc`, code `544d17a`, Meta mocked, nothing billable): WA-QA 139/139 PASS (15:29:54-16:25:12Z; EN/UR, COD and Advance, STOP, CANCEL, repeat, delayed, pricing guards, TIMER lifecycle, expiry-as-review).
- Billing-incident behaviour (unit, synthetic): authorized tester service charge → one `WHATSAPP_TESTER_PAID_DELIVERY` audit, no incident, block or pause; utility charge or any other recipient → `WABA_GLOBAL` pause (fail closed).
- Not deployed: no existing approval names `544d17a` (Task130 approved `85361a0` only; the repair manifest is marked "needs exact-artifact owner approval"). It is combined with the Admin repair in `docs/release/GFS-V2-TASK131-candidate.manifest.json`.

## 4. Protected tester windows: NOT OPENED
Blocked until the billing repair is live (GFS-TASK130-PROTOCOLS-001). `TESTER_PAID_ALLOWANCE_ENABLED`, test order flag and allowance remain `false`/`false`/`10`.

## 5. Gates (candidate 8ea5893)
vitest 1311/1311 (103 files), tsc 0, ESLint 0, npm audit 0 vulnerabilities, runtime 120/120 (latency local webhook median 1602 ms, P95 2315 ms, max 3445 ms, n=112), dry-run PASS (both release bundles), browser walk-through of the changed Admin Orders screen on the local runtime (synthetic data): exact search finds the order, row and detail show `VPL26121000 (assigned, not a postal booking)`, no console error (screenshot in `.audit-local/`). QA as in section 3.

## 6. Production (read-only)
API d8e56ea8 / Admin ff34d927 / ledger 0075 unchanged; health 200; drift vs `GFS-V2-TASK130-LIVE` limited to the hourly `whatsapp.pricing_month` row; 3,006 orders, 17 approved payments Rs.71,875, 0 payment/receipt/COD mismatches. 24-hour D1 window completes 2026-12-24 12:57Z: not yet measurable (partial result unchanged: hot queries 1.066 B rows/day → 0, about −87%).

## 7. Status
- Task123 PASS (lifecycle rebuilt; live stages observed). Task124 PASS (QA/runtime). Task125 PASS (bf75032 live). Task126 PASS (diagnosis, 0075 prepared). Task127 PASS (0075 verified). Task128 PASS (0075 applied). Task129 PASS (allowance built). Task130 PASS for deploy and cancellation, BLOCKED for tester windows. Task131 PASS for tracking root cause and repair (candidate), BLOCKED for deploy (approval), tester windows and the 24 h D1 result (time).
- New genuine evidence: O09 RGL on a verified Advance (live); consent-based automatic COD conversion observed live (15 total, 1 today), each allocated and labelled.
- Acceptance 39/44 = 88.6% unchanged; open gates S2, S5, S6 (deferred), S7, S8 are external or owner scope.
