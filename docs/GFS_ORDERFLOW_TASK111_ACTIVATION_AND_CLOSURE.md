# Task111: final activation and closure (2026-12-11)

## Release (owner-approved exact artifacts)
- API `867705f` bundle `d9cd510e…c1fe01` + wasm `22bf6e9f…2d70`, hashes verified before upload; accounts verified (GitHub `gardenshop`, Cloudflare owner OAuth, account `cb5066a6…`); R2 `getfreeseeds-receipts-staging` has no custom domain and r2.dev public access is disabled. Admin unchanged `ac67bbfe`. No migration.
- 12:30Z deployed API `a86c397e` with the switch off (Time Travel `00000455-00001baa-0000513e-8098d7235a5d8a71602723beb555026a`); health 200, Admin 302.
- 12:31Z activated by a configuration-only redeploy of the same bundle, API `ae2f5491`: `ORDER_FULFILLMENT_AUTOMATION_ENABLED=true`, `ORDER_FULFILLMENT_NOTICE_FROM=2026-12-11T12:30:00.000Z` (applied together). Tracking cutoff `2026-12-10T09:46:00.000Z` unchanged. Rollback API `a878be96`, then `d47c708f`; never reverse D1.
- Release config pushed on `codex/gfs-v2-release-task080` (`948a42a`).

## Backlog result (production)
- 17 eligible backlog orders: 17 jobs, 17 labels generated (audit `ORDER_LABEL_GENERATED`), 17 suppressed `HISTORICAL_BACKLOG_NO_NOTICE`, 0 failures, 0 retries, 0 `ORDER_ARTICLE_NOTICE` messages. Scheduler processed 5 per minute, finishing in about 4 minutes. Orders 2769, approved payments 10, PKR 4,400 unchanged; NO_DRIFT.
- Production rendering: no failure, no limit error across 17 renders. CPU time and memory are not exposed by the tools available here (no analytics token); not claimed. Local workerd render 110-320 ms (timer coarse).

## 119/120 lock failure
- One local run showed `database is locked: SQLITE_BUSY` on `POST /api/postal/:orderId/manual` in the local emulator (miniflare SQLite file shared by two Workers). Rerun 120/120. Production D1 has no file locking and the 17 production runs had zero database errors; classified local contention, not a production defect.

## Not done / external
- New-order acceptance (three paths: Advance, direct COD, automatic COD), provider delivery and read evidence, device view of the image, assigned-to-booked with genuine postal evidence: need genuine post-cutoff customer activity; none has occurred yet. Nothing was created or simulated.
- Browser (receipt attach, timeline, article display), queue/DLQ view and Meta identity: BLOCKED (Chrome DevTools MCP failed to connect all session); D1 and Wrangler checks used instead.
- Acceptance not changed: 38/44 original gates. The remaining gates depend on genuine customer activity, the browser and external postal evidence. Operational scope 30/30. S0-S9 not recomputed.
- Historical owner confirmations, physical label printing and Pakistan Post booking evidence remain external.

## Task105-111
- PASS: article format, Confirm Order authorization, receipt retention and attach, 0062 ledger, short checkout disclosure, server-side label automation live with no-replay cutoff, backlog labels.
- BLOCKED: browser/Meta/queue-DLQ views, live new-order delivery acceptance, booking transition.
