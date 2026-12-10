# Task089: migration 0061 applied, Release C live, one protected live test (2026-12-10)

Written for: the owner.

**Live: API `c5af1505` and Admin `d2d8e8ba` from `230e1e6`, schema 0061. New switches off. One protected live test ran: the checkout reached the compact order summary; payment options were not reachable within the 10-reply test budget. Two content findings from the restart path need your decision.**

## Live now
| Item | Value |
|---|---|
| Schema | 0061 (73 tables, 67 indexes, 93 triggers, 37 test-order safeguards); applied 08:21:26 UTC, recorded once; bookmark taken just before |
| API | `c5af1505-d67f-404a-ae63-87d4da1decf8` (bundle `cc1a5d57...` from `230e1e6`; first deployed as `a6d78828` at 08:22 UTC, then two configuration-only redeploys for the test window) |
| Admin | `d2d8e8ba-afd6-4bd6-8130-d89cfd33f1c8`, 08:24:30 UTC (bundle `2042f773...`) |
| Release config | `codex/gfs-v2-release-task080` at `92115be` = `d436605` plus `WHATSAPP_TEST_ORDER_ENABLED=false` |
| Switches | `ORDER_INTENT_COD_FALLBACK_ENABLED`, `TRACKING_AUTO_ALLOCATION_ENABLED`, `TRACKING_AUTO_ALLOCATION_FROM` absent (off); all earlier switches unchanged |
| Content | OFFER v27, REVIEW v10 unchanged |
| Manifest | `docs/release/GFS-V2-TASK089-LIVE.manifest.json`; NO_DRIFT 08:38 UTC |
| Rollback | API `c84972cd` (Release A; its 876 behaviour tests pass on 0061, the only failure is the migration-count pin) then `c0f335c9`; Admin `22976f1d` then `7a13c76f`; never reverse D1 |

## Migration checks
Before: NO_DRIFT; identities verified (GitHub `gardenshop`, Cloudflare `cb5066a6...`, database `17b7e9f6...`); file hash `65a4575c...` equal to the pin; no top-level DROP/DELETE/UPDATE/ALTER; recovery rehearsal (Task088) reused: it applied 0054–0061 to real data; 0061 on the exported live schema passed.
After: `0061` recorded once; 4 new tables (empty), +10 triggers; `quick_check` ok; 0 foreign-key violations; orders 2,735, PKR 873,150 payable, 6 paid, PKR 2,500 approved, 1,456 COD rows: unchanged. First cron on the new API: ok, 0 exceptions.
Admin after C: all main routes 200, review endpoint 200 (0 reviews), no console error; `/payments/verify` shows 70 cards, each one TID field and one "Confirm Payment – Rs.X".

## Live test (approved tester, 08:29–08:35 UTC)
Protection: tester-only window `WHATSAPP_TEST_ORDER_ENABLED=true`, start 08:29:00 UTC. The first in-window message recorded a test-budget row (SENT): the signed-in WhatsApp is the configured tester and the protection was effective before any order.

| Step | Expected | Actual |
|---|---|---|
| "Hi" | Welcome | The tester's older unheld order (the one open intent) was past its deadline: "Your request ... has expired ... Place a new order." (delivered; expiry, not review, because a reminder had reached the tester earlier) |
| Place a new order | WELCOME v13 | **Finding 1:** plain "Choose your language" prompt, not the approved welcome |
| English | OFFER v27 | **Finding 2:** OFFER skipped; the merged Fertilizer screen came with a **Cancel Order** button |
| Free Seeds Only → province list (Punjab, Rs.250) | as approved | PASS |
| Name, address, nearby place, city, contact (synthetic) | typed fields | PASS |
| Order summary | REVIEW v10, no Cancel | PASS: "Please confirm your order.", only Confirm Order; total PKR 250 |
| Confirm Order | held test order | `FS-WTFH-R4C7-7626`, test=1, hold=1, no 30-minute intent, no COD; reply blocked by the 10-attempt budget (`WHATSAPP_PROVIDER_SEND_REJECTED`, audited) |
| Admin | visible | PASS (search), screenshot private |
| Cleanup | audited cancel | cancelled 08:34 UTC via Admin, history preserved; window closed (flag false, 08:36 UTC) |

No payment, COD, dispatch, tracking reference, revenue or CAPI. Screenshots: `.audit-local/task089-*.png`.

Not covered live (limits, not PASS): Advance/COD amounts, fallback disclosure, payment options and reminders. A held test order switches off the 30-minute workflow and COD by design, and the budget ends at the summary. These stay covered by the isolated runtime (104/104) and synthetic tests (T+10/20/25/30, EN/UR, fallback).

## Findings and decisions
1. Restart after an expired request shows a plain language prompt instead of WELCOME v13 (EN and UR).
2. That restart merges OFFER into the Fertilizer screen, so OFFER v27 is not shown and a Cancel Order button appears.
Both are in code (`processGuidedConversation`), not content. Repair needs a new candidate, manifest and your approval.
3. `--keep-vars` keeps a variable removed from the config file; switches must be set to `false`, never only removed. `WHATSAPP_TEST_WINDOW_START` stays set and is inert.

## Activation readiness
After Release C every new intent gets a T+20 row (0061 present); reminders T+10/20/25 and the T+30 notice are verified-free only; unreached customers go to review. COD fallback and auto-allocation stay off until approved. Safest rollout: switch on `ORDER_INTENT_COD_FALLBACK_ENABLED` and watch the first 5 genuine orders (stop on duplicate, early expiry, wrong state, paid delivery); auto-allocation with `TRACKING_AUTO_ALLOCATION_FROM` set to the activation time (internal `GFS-` references only).

## Requirements
| Requirement | Result |
|---|---|
| Preflight, identities, hashes, bookmark, aggregates | PASS |
| 0061 applied once, integrity, totals | PASS |
| Release C deployed exact, A/B fixes and content kept | PASS |
| Rollback compatibility on 0061 | PASS |
| Switches off | PASS |
| Live test: protections, language, details, summary, no Cancel on summary, Admin, cleanup | PASS |
| Live test: welcome and offer on restart | FAIL (findings 1–2) |
| Live: amounts, fallback disclosure, payment options, reminders | BLOCKED (held-order design and budget) |
| Postal series | No records (0 shipments, 0 references); internal form kept |
| NO_DRIFT end | PASS |
