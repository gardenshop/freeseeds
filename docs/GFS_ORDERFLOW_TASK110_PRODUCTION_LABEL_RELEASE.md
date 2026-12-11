# Task110: production label release (2026-12-11)

## Live now
- API `a878be96` (candidate `15aa529`, bundle `f09233c1…7126`, wasm `22bf6e9f…2d70`) and Admin `ac67bbfe` (`ab6474dc…9418`), deployed 11:35Z with `--keep-vars --strict`, no migration. Hashes matched the approval before upload. Time Travel bookmark `00000455-0000186e-0000513e-d7839de3059229f2fa0f132b4dbe6ea0`.
- `ORDER_FULFILLMENT_AUTOMATION_ENABLED=false`, `LABEL_SENDER` set. Health 200, Admin 302, orders 2769 / approved 10 / PKR 4,400 identical before and after, NO_DRIFT (manifest updated to the live versions).
- Identities: GitHub `gardenshop`; Cloudflare OAuth (registered owner) on account `cb5066a6…`; Meta BLOCKED (Chrome MCP did not connect).

## Why fulfillment is NOT activated
- Backlog inspection: 17 existing orders have an allocated article after the tracking cutoff and no job (13 COD pending, 1 collection pending, 3 PAID incl. FS-8D6C-C0MD-70PW). Activating the live code would generate their labels (wanted) and also send each customer a notice wherever free messaging is verified (a historical replay, forbidden).
- Fix, commit `867705f`: a label is made for every eligible order, but a message is sent only for an article allocated at or after `ORDER_FULFILLMENT_NOTICE_FROM`; earlier ones are recorded `HISTORICAL_BACKLOG_NO_NOTICE`; an unset cutoff fails closed. API changed, so a successor needs approval: API `d9cd510e7109d90965e1fc023cea01ab2caa21465dfd75724097b1f072c1fe01` (same wasm, Admin unchanged). 960/960, runtime 120/120 (one local SQLITE_BUSY flake on the first run, rerun clean), eslint clean, dry-run PASS. Manifest: `docs/release/GFS-V2-TASK110-candidate.manifest.json`.
- The two orders allocated at 10:59Z today (FS-KJ6D-YQP1-YM5H Advance, FS-N38Q-J0XA-T0A6 COD) are before any new cutoff, so they get labels but no automatic message; the owner may send them one manually.

## Not done
- Activation, production CPU/memory/latency, three-path acceptance, provider delivery, assigned-to-booked in production: need the successor deployed and a genuine post-activation order.
- Browser (receipt attach, timeline, article), Meta identity, queue/DLQ inspection: BLOCKED (Chrome MCP did not connect).
- 44-gate and S0-S9 figures not recomputed; last recorded 38/44.

## Task105-110
- PASS (live, tested): article format, Confirm Order authorization, receipt retention and attach, 0062 ledger, short checkout disclosure, deploy of label code with switch off.
- PASS (candidate): no-replay cutoff.
- BLOCKED: browser, Meta, queue/DLQ, live label funnel, device delivery.
