# GFS-ORDERFLOW-TASK124 runtime repair and ad-entry investigation (2026-12-23)

Status: candidate gates green; NOT deployed (no exact-artifact approval). No paid message sent. No ad touched.

## 1. Baseline reconciled
- Live API `2fcd99b4` (cf65ab6, 2026-12-16), Admin `fafa2563` (c94083b, 2026-12-22), D1 ledger `0074` (others migrated after Task122). Remote `codex/gfs-next-v2` carries the Task123 candidate on top of all intervening upstream work (fast-forward, nothing dropped).
- New reconciled manifest `docs/release/GFS-V2-TASK124-LIVE.manifest.json` with a new private baseline: `verify-gfs-stable-v1.mjs` = NO_DRIFT.
- Audit counts reconciled (read-only, aggregate): EXPIRED intents 76 = 75 genuine + 1 held test order; genuine EXPIRED orders since 2026-12-10 = 73 (the other 2 genuine expired before that date). Open intents 22 (Task123 report) became 23 on 2026-12-23 (3 + 5 + 14 + 1): one new order, not a discrepancy. DETAILS_COMPLETED since 2026-12-10: 25 earlier = 17-18 with an intent + 8 without; the 8 have no intent and no message (T0 never started under the old delivery-anchored rule).

## 2. Defect repairs
- Webhook 500 root cause: the local `wrangler dev` ProxyWorker drops the connection ("Network connection lost") before the Worker answers; it also happens on the pre-change baseline. Production Workers are unaffected. The harness now replays the same event id once (idempotent by inbound de-duplication) and prints a NOTE; status-callback posts retry up to 3 times. Two stale expectations were rewritten for Task123 (no automatic expiry; a COD tap on a held order is consent).
- hono pinned 4.13.16 -> 4.13.28 (advisory GHSA-fchq-xxfc-3c5m): `npm audit --omit=dev` = 0 vulnerabilities.
- QA access: secrets are not recoverable; `QA_CONTROL_KEY` and `META_APP_SECRET` of `getfreeseeds-api-qa` were rotated (QA Worker only, via `wrangler secret put`, random 32-byte values) and stored in the private owner folder `.audit-local/gfs-qa-secrets.json` (never in Git). Anyone holding the old file must use the new one.

## 3. Gates on the candidate (code identical to the artifact below)
- vitest 1292/1292; tsc clean; ESLint 0 warnings; audit 0; runtime acceptance 120/120 (serialized, local D1, 11 NOTE replays); production dry-run succeeded for API and Admin.
- QA acceptance (isolated QA Worker, candidate deployed there as version 753edf68; Meta mocked, nothing billable): 138/139 PASS on the first run; the one FAIL was a stale expectation of automatic expiry, rewritten to Task123 semantics (observed outcome DETAILS_COMPLETED + review = the design). A full re-run is recorded in section 7.
- Candidate dry-run bundles (SHA-256 of `index.js`): API `147a4f2b...ac6c5` (`147a4f2bf857c738f57369077926aea2b4e5611deb000319ef55fc9f6f2ac6c5`), Admin `5af40b7b612058eb...15490` (`5af40b7b612058eeb6984b67a09baa689e4cbe24d2c116007c4d7881f8c15490`). Rollback: API `2fcd99b4-e820-40fb-ad57-c351162f57a0`, Admin `fafa2563-d755-41af-8190-6695f9b847f4`; never reverse D1; no migration in this release.

## 4. Desktop ad-entry investigation (read-only)
- The preview link `fb.me/adspreview/...` opens "Sorry, you don't have access to the page that the shared ad promotes for" (and its context is a different ad account); abandoned, nothing changed.
- Ads Manager (registered account, read-only view): campaign "Free Seeds 21-10-2026" is on; 38 messaging conversations today. No control was touched.
- A desktop click on the ad's WhatsApp CTA would be artificial ad engagement and Meta documents free entry points only for Android/iOS app clicks. It was therefore NOT performed, and no referral was fabricated.
- Real evidence instead (D1, aggregate): 1,990 ad touches 2026-12-12..12-23, 1,084 with a `ctwa_clid`; 6 post touches without one. Referral, click id and FEP handling therefore work on real mobile traffic.
- WhatsApp Manager pricing analytics (read-only, last 7 days, all numbers): 2,012 messages sent, 2,007 delivered service messages, all free (free entry point 2,007; free customer service 0; paid 0), approximate charges USD 0.00. The monthly 1,000-message free tier is therefore unused so far and any tester reply inside a service window would be free. Banner: WhatsApp display names not approved (owner action outside this task). Billing Hub, hard cap and card pages were not opened.

## 5. Billing decision
- A paid message to the two named testers is NOT needed: with the free tier unused, replies inside the 24 h window are expected to be free (USD 0.015 each only after 1,000). The USD 1 cap (66 messages) remains the ceiling. No paid test was run; the hard spending cap in Billing Hub is unverified.

## 6. Requirement status
- PASS: baseline/NO_DRIFT, count reconciliation, webhook root cause, hono, QA access, unit/runtime/tsc/lint/audit, dry-run, read-only pricing/referral evidence.
- BLOCKED (owner gate): deployment of the candidate; live 30-minute real-time acceptance with the two testers (needs deployed artifact and owner presence on the test devices); live VPL/RGL observation; the optional tester billing test (not needed).
- NOT DONE by design: desktop ad CTA click (artificial engagement), ad preview (access denied).
- Acceptance register unchanged 39/44 (no gate newly proven live). S0-S9 unchanged. The O01-O23 list is not in this session's evidence and was not recomputed.

## 7. QA re-run
QA acceptance re-run on the isolated QA Worker (candidate 2c11b4b, version 753edf68): WA-QA 139/139 PASS (EN and UR, COD and advance, STOP, CANCEL, repeat, delayed, TIMER lifecycle, expiry-as-review). Nothing billable.
