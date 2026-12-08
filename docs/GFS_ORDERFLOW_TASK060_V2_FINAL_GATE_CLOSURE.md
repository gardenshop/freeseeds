# Task060 — V2 final gate closure (2026-12-08)

## Result

**V2 is not ready to release: 28 of 44 gates pass, unchanged from Task059.** The remaining 16 need a release, live or external evidence, a physical print, or an owner input. Work that could be done locally was done. Production was not changed (NO_DRIFT): no deployment, migration, configuration change, message or write.

## Frozen V1 Admin repair (prepared, not deployed)

Two Admin defects, both present in the live Admin source:

| Defect | Effect |
|---|---|
| D1 counts trigger writes in `meta.changes`; V1 expects exactly 1 | Packing, Dispatched, Delivered, Collection Pending and cancelling an unconfirmed order are **saved but reported as failed** |
| The reconciliation add-on drops the selected order id | The open order is not reloaded after an action; a second tap shows `STATE_CONFLICT` |

| Item | Value |
|---|---|
| Change | Admin only: 22 row-count checks and 1 page-script line (23 lines of the bundle). No API, schema or configuration change |
| Source | Local branch `codex/gfs-v1-admin-packing-repair`, commit `365003c` from `67555a8`; patch `docs/release/GFS-STABLE-V1-admin-packing-repair.patch` |
| Base bundle SHA-256 | `acaf568f4bf679df1246604c1ff0895303e66454ab559264aeecc6c489112d2e` (identical to the live served Admin) |
| Repaired bundle SHA-256 | `73706c15b55f7e9898a33aa10f0d1bb981b48112333d66cdfcdb95667a929d5c` |
| Tests | 610 passed, 1 skipped; type check and lint clean |
| Local runtime, schema 0053, live API source | 25/25 (unrepaired: 20/25) |
| Browser | Mark Packing succeeds, panel moves to Mark Dispatched, no console error |
| Rollback | Redeploy current Admin version `9ba1ae75` |

Confirmed COD orders still cannot be cancelled (existing rule, unchanged). Three `order-intent` checks that fail under D1-style counting are in API code whose automation is OFF in production, so an Admin-only repair covers the enabled features. Deployment needs separate owner approval. V2 is not close to release, so the repair is worth deploying on its own.

## Done in V2

| Area | Delivered | Evidence |
|---|---|---|
| Test order | Audited classification of `FS-261019-000001` with a button on that order only; hold applied, history kept, excluded from payment and fulfillment queues, reconciliation totals and analytics | Tests on the real schema. Button not clicked in a browser |
| Postal tracking | Internal GFS record (not a Pakistan Post API): parser, normalized events, de-duplication, delivery/return detection, backoff, `/postal` screen with paste and manual entry | Synthetic fixture built from the observed page structure; runtime and browser |
| Labels | Save PDF | Browser: one 4×6 in page (288×432 pt), barcode decoded from the PDF image |
| Detail refresh | Same fix as V1 | Test |
| Recovery | `scripts/gfs-recovery-rehearsal.mjs`: backup decrypted in memory, migrations 0054–0059, totals and constraints compared, aggregates only | Synthetic dump. **Not yet run on real data** |
| Test order dependency | Fixed one in `service-window.test.ts` | Shuffled runs |

## Postal access

Pakistan Post's site terms (recorded in the tracking contract) require manual access and prohibit programmatic or automated access, and restrict commercial reuse. No request was sent to the site and nothing is scheduled. The provider adapter refuses to run without a recorded permission. Delivered and returned wording has not been seen on a real page, so those two mappings are unverified.

**Reference format risk:** V2's internal references (`VPL` + 8 digits) have the same form as real Pakistan Post article numbers. An internal reference could collide with a real article. Confirm which system issues accepted VPL numbers before migration 0054 is released.

## Response performance

- **4,486 s outlier explained.** The four replies over 120 s all belonged to one chat: the Task054 tester chat that returned HTTP 500 on every message. They arrived 18:51–18:56 UTC on 12-07; that chat was answered quickly again from 19:04:39, after the fix deployed at 19:04:30. The delay was redelivery after that defect, not queueing or processing speed. `received_at` is our server's receipt time.
- Production V1 median 5.8 s, P95 8.6 s (n=1,259, since 2026-12-07). **Target 1–3 s not met.** No further latency optimization was made. Stored data cannot split the time between database and Meta send.
- Local webhook (synthetic, n=33): median 305 ms, P95 481 ms, max 496 ms (Task059: 319 / 512 / 560; within variation, not an improvement).

## Notifications

U03–U11 exist in English and Urdu with the tracking link and the COD amount on out-for-delivery. Missing: the own-label media message, approved Meta templates (none are recorded as approved) and live sending. CAPI stays OFF.

## Regression

| Check | Result |
|---|---|
| Tests | 723/723 |
| Runtime acceptance | 65/65 |
| Type check, lint, `npm audit`, dry-runs | Pass, 0 vulnerabilities |
| Protected files | 923/923 |
| Defect caught by the full run | The new queue filter broke 5 compatibility tests on schema stages 48–52; fixed in code |
| Intermittent failure | **Still unidentified.** 24 further full runs on the final code (12 shuffled, 12 default order) all passed; passing runs do not prove it resolved |

## Requirements

| Requirement | State | Note |
|---|---|---|
| §1 Freeze and drift | PASS | |
| §2 V1 repair preparation | PASS (local) | Awaiting deployment approval |
| §3 Owner decisions and cleanup | PASS (local) | Live classification needs a release |
| §4 Postal tracking | PASS (manual) / BLOCKED (automatic) | Site terms |
| §5 Labels and fulfillment | PARTIAL | Sender, tariff, physical print |
| §6 Performance | FAIL | Outlier explained; target not met |
| §7 Notifications | PARTIAL | Media message and templates |
| §8 Recovery | PARTIAL | Owner must run the real-data command |
| §9 Regression | PASS | See intermittent failure above |
| §10 Gates and storage | PASS / PARTIAL | Cleanup recovered 32,776,192 bytes; no relocation proven safe |
| §11 Documents and push | PASS | |

Deployment guards: unchanged from Task058 (non-local configs refuse to build; V2 holds an invalid Cloudflare credential).

## Owner inputs needed

1. Approve or decline deploying the V1 Admin repair.
2. Run the recovery rehearsal (PowerShell, from the V2 folder); it prints counts and totals only:
   `node scripts\gfs-recovery-rehearsal.mjs "$env:LOCALAPPDATA\GFS-Orderflow-D1Vault" gfs-orderflow-20261207132922Z-fep-005.gfsenc 0217cd8360cc6d8f73625d29177d70f92d99699776c10b713e077d4577b30efa`
3. Label sender: business name, street address, city, postal code, contact number.
4. Verified postal tariff (money-order principal and commission).
5. Which system issues the accepted VPL numbers.
6. One physical 4×6 print and scan, once the sender is set.
7. Written permission from Pakistan Post, if automatic tracking is wanted.
