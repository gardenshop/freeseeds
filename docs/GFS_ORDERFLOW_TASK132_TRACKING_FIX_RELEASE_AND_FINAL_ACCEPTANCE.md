# GFS-ORDERFLOW-TASK132 tracking fix release and final acceptance (2026-12-23, times PKT = UTC+5)

## 1. Gates on the final candidate
- QA (isolated `getfreeseeds-api-qa`, version f8e995a4, code 8ea5893, Meta mocked, nothing billable): WA-QA 139/139, 0 FAIL, 21:38-22:35 PKT (57 min; slow phases are designed polling of the QA scheduler/queue, no stall). One QA run at a time; no duplicate waiters.
- vitest 1312/1312 (new auto-refresh change-feed test), tsc 0, ESLint 0, runtime 120/120 (local latency median 2574 ms, P95 4734 ms, n=112), dry-run PASS.
- npm audit (full, including dev): 2 new dev-only advisories (vite 8.3.x critical dev-server RCE, semver moderate ReDoS) fixed with a non-forced `npm audit fix` (f97ce55: vite 8.4.5, rolldown/oxc bindings, semver). esbuild 0.28.2 and wrangler 4.149.0 unchanged; release bundles re-verified byte-identical. Audit now 0 (full and production).

## 2. Release (owner-approved exact artifact 8ea5893)
- Account cb5066a6... verified; baseline API d8e56ea8 / Admin ff34d927 / ledger 0075; rollback versions present (API 34b2914d, Admin fafa2563); Time Travel bookmark `00000497-000040ef-0000514a-e226bc3a5a7ad938f053175fa104ef21` (22:36 PKT).
- API deployed 22:36 PKT: version 6de821e5-6d89-41af-b183-d14591de5f35, uploaded bundle 96580434... (= approved). Admin deployed 22:37 PKT: version 66f4f306-9866-4874-a38b-95a590dc814f, uploaded bundle fca0ab69... (= approved). `--keep-vars --strict`, no migration.
- Flags preserved: tester allowance false, test order false, allowance 10, reactive replies false, fallback/tracking/fulfillment true.
- `GFS-V2-TASK132-LIVE` recorded; NO_DRIFT. Health 200; Admin 302 to Access; financials unchanged (17 approved, Rs.71,875, 0 mismatches); R2 private (r2.dev disabled, no custom domain); outbox: 0 dead letters, 4 held free replies pending, 16 recorded free-only policy blocks in 2 days (no release fault).

## 3. Live Admin tracking (Chrome DevTools, element/aggregate reads only)
- Orders list rows show "STATE · ARTICLE" (9 of 25 rows on page 1 carry an article); selected order detail shows "Article number: VPL26121101 (assigned, not a postal booking)"; official Tracking field stays for operator-recorded bookings. No console error.
- Search: direct COD `VPL26121101`, automatic COD `VPL26121099`, verified Advance `RGL26111005`: each returns exactly its order.
- Auto-refresh: articles reach the change feed through the same-minute fulfillment job (unit test; live allocations 16:15Z and later show in the list).

## 4. Protected tester windows: BLOCKED (no message sent)
- Allowance secret set to the single registered tester (suffix 1810, piped, never printed). Window 1 (EN) opened by config-only deploy 57b506af (same bundle; allowance TASK132-W1, unit 20, cap 1000 milli-USD, expiry 23:56 PKT, test order true, allowance 15, start 22:44:00 PKT).
- The WhatsApp Web tab was closed twice (before the chat header check could be repeated for the first send); nothing was sent. Flags restored at 22:45 PKT (version 89c983e2, same bundle): allowance false, test order false, allowance 10. Window 1: 0 reservations, 0 tester orders, 0 pauses.
- Needs the owner to keep one WhatsApp Web tab (tester profile) open during the windows.

## 5. Genuine lifecycle evidence
VPL/RGL unique (58 since 16 Dec, 11 characters, no low-sequence reuse, no duplicate labels/notices); automatic COD conversions 15 (each allocated and labelled; one today); verified Advance RGL26111005 labelled and notified; receipt protection unchanged (QA 139/139 covers receipt at the deadline). 24 h D1 window completes 2026-12-24 17:57 PKT.
