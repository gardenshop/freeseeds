# Task109: final message correction and label release (2026-12-11)

## Done
- Message correction (commit `15aa529`): payment options have no 30-minute note in EN/UR (with or without COD, with or without fallback); the Order Summary carries the one-line disclosure. Confirm Order still authorizes with the hash of the exact text shown. Exact EN/UR tests added; no other screen changed (959/959, runtime 120/120).
- Ledger 0062: verified (table and its 2 auto-indexes present, ledger row absent, migration file hash pinned, quick_check ok), Time Travel bookmark `00000455-000016c4-0000513e-527baa1f1ee7edb2eef0c9fb0bc9965a`, one row inserted (ledger 23→24), orders 2769 / approved payments 10 / PKR 4,400 identical, quick_check ok, foreign_key_check empty. Migration not rerun. Identity: Cloudflare OAuth as the registered owner, account `cb5066a6…`. Live manifest `latest` set to 0062; NO_DRIFT.
- Successor candidate `15aa529` prepared: `docs/release/GFS-V2-TASK109-candidate.manifest.json` (API `f09233c1…7126` plus wasm `22bf6e9f…2d70`; Admin unchanged `ab6474dc…9418`). The earlier API hash `916c4b98…` is superseded and must not be deployed.

## Not done (needs approval or evidence)
- Deploy of the candidate (API changed, so the pre-approved hash does not apply). Plan: API with switch `false` and `LABEL_SENDER`, then the checks below, then a configuration-only redeploy with the switch `true`.
- Post-deploy safety checks: R2 objects private (served only by the Access-protected Admin route), Worker CPU/memory on the first scheduled run, queue/DLQ and scheduler inspection (browser tools BLOCKED), backlog review of existing confirmed orders (activation covers only references allocated after `2026-12-10T09:46:00Z`; no historical replay).
- First live acceptance (article, label, R2, Admin, notice, provider outcome, CPU), assigned-to-booked transition, device delivery of the image: need a genuine eligible order.
- Browser walk-through, Meta identity: BLOCKED (Chrome MCP did not connect).

## Task105-109 requirement status
- PASS (tested, live): 11-character article, Confirm Order authorization, receipt retention, receipt attach (Admin `1997a4ae`), 0062 ledger.
- PASS (tested, candidate): server-side label, outbox job, message correction.
- BLOCKED: browser checks, Meta identity, queue/DLQ inspection, receiving-account evidence for two historical orders, live label acceptance, device delivery.
- Acceptance register not recomputed (44-gate and S0-S9 percentages need the live and browser evidence above); last recorded 38/44, operational scope 30/30.
