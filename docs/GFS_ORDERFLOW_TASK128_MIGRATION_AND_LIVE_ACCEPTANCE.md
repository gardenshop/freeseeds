# GFS-ORDERFLOW-TASK128 approved migration and live acceptance (2026-12-23)

## 1. Identity
- `wrangler whoami`: OAuth login email matches the registered owner; account `Get Free Seeds` `cb5066a6d71ecdee0bd7ed8aacb4d3c2` is available (a second, unrelated account is also visible). Every remote command pinned `CLOUDFLARE_ACCOUNT_ID=cb5066a6d71ecdee0bd7ed8aacb4d3c2`. Nothing was run against the other account.
- Correction to Task127: the "identity mismatch" there was a filtering error. The registered account was always available; pinning it is the documented procedure (RESOURCE_REGISTRY, Task118 queues note).

## 2. Migration 0075 (owner-approved, applied once)
- Pre-checks: drift vs GFS-V2-TASK125-LIVE = only the system-written `whatsapp.pricing_month` row (same as the Task125 baseline note). Ledger 0074 (28 rows), 3,002 orders, 17 approved payments totalling Rs.71,875, 0 approved-amount / receipt / COD mismatches.
- File SHA-256 `1e4199e925d905f64f3a7b61ce7e2819a4542ef1a76273b1f9b9a639a26a4854`, identical to commit 3f80e01.
- Time Travel bookmark before apply: `00000497-00000eaa-0000514a-35d7873da5f558fc65c7094a56fd66a2` (12:56:18Z).
- Applied 12:56:45Z with `wrangler d1 execute getfreeseeds-staging --remote --file` (one run, success, 748 ms; one-time 804,242 rows read, 395,818 written). Final bookmark `00000497-00000ef9-0000514a-0f865c59707ccf2f587ea8e7493bed89`.
- No Worker deployed: API 34b2914d and Admin ff34d927 unchanged (candidate bundles are byte-identical to live).
- Post-checks: ledger 0075 (29 rows, 0075 once); both indexes present; `PRAGMA quick_check` ok; financial aggregates identical; new dead-letter jobs 0; overdue jobs 0; queue producers/consumer unchanged; webhooks processing.
- Live query plans: correlation count = SEARCH USING COVERING INDEX `whatsapp_events_correlation_idx`; both recovery scans = SEARCH USING INDEX `whatsapp_events_type_status_created_idx`.
- Drift: vs Task125 only `schema` (indexes 70 → 72, latest 0075) and the pricing row changed. New baseline `docs/release/GFS-V2-TASK128-LIVE.manifest.json` (private part `.audit-local/gfs-v2-task128-private.json`) = **NO_DRIFT**.

## 3. D1 cost (measured with `wrangler d1 insights` / `d1 info`)
| | Before (24 h to 12:56Z) | After (25 min post-apply) |
|---|---|---|
| Correlation count | 2,498 runs, 492.3 M rows (avg 197,089) | 1 run, 0 rows |
| Recovery replay (PENDING_0052) | 1,474 runs, 290.8 M rows | 17 runs, 0 rows |
| Recovery repair (STORE_PENDING) | 1,436 runs, 283.4 M rows | 18 runs, 0 rows |
| Three queries together | **1.066 billion rows/day** (estimate was 1.08 B) | 0 rows |
| Whole database | 1,160.5 M rows read/day, 63,748 written/day | 2.66 M read in 25 min (about 153 M/day projected, about −87%); 332 written |
| Storage | 428.1 MB | 454.6 MB (+26.4 MB) |
- Rolling 24 h figures still include pre-migration hours; a clean 24 h comparison needs a re-read after 2026-12-24 12:57Z.
- Index write overhead: no measurable increase in the post window (writes are traffic-driven).

## 4. Genuine orders after the Task125 deploy (API live 11:42:07Z)
- Order A: confirmed COD directly. Stages scheduled at exactly T0+10/20/25/30 from DETAILS_COMPLETED; all suppressed after confirmation. VPL article allocated (11 characters, live series ≥1000), label generated, fulfillment notice sent, label deleted after delivery (retention rule).
- Order B: no payment choice. +10 SENT and READ, +20 SENT, +25 SENT and DELIVERED, each exactly on time from DETAILS_COMPLETED. At T+30 the order entered operator review (`FALLBACK_NOT_DELIVERABLE`, no consent): **no automatic expiry, no COD conversion**, order stays DETAILS_COMPLETED, T+30 notice suppressed for the review (Task123 design).
- Not yet observed live: consent-based fallback conversion, receipt protection on a new receipt, Advance RGL. No evidence was created.

## 5. Protected tester windows: BLOCKED (not opened)
- The signed-in WhatsApp Web profile matches an authorized tester (verified privately from the profile identity key).
- Neither tester chat has ad free-entry evidence, the live code hard-denies the monthly service allowance (`FREE_SERVICE_ALLOWANCE_DISABLED`), and the only paid path (global reactive budget, switched off by owner decision 2026-12-16) is not tester-scoped and cannot enforce the USD 1 cap. A window would only produce blocked replies, so no configuration was changed and nothing was sent.
- The signed-in tester also has one legacy DETAILS_COMPLETED order from 2026-10-20; the owner or operator resolves it before any protected test (GFS-WHATSAPP-WEB-SEND-001).
- To unblock: a tester-scoped paid-reply allowance with an enforced USD 1 cap is a new code artifact needing its own build, tests and exact approval.

## 6. Redaction, Meta
- Tester numbers removed from current documents and tests on `codex/gfs-next-v2` (placeholders; tests read the seeded value from migration 0014). Migration 0014 itself is immutable history and keeps its seed row. Git history was not rewritten; other branches still carry the old text.
- Meta display name "Get Free Seeds": In Review, Connected. No submission, no ad change. Offer Design 03 deferred.

## 7. Status
- Task123 PASS (live: T0, +10/+20/+25 delivery, review instead of expiry); Task124 PASS; Task125 PASS (deploy), tester acceptance BLOCKED; Task126 PASS; Task127 PASS (candidate); Task128 items 1-3, 5 (partial), 6, 8 PASS; item 4 BLOCKED (free-only policy); item 7 no regression found.
- Gates 39/44 = 88.6% unchanged (S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100).
