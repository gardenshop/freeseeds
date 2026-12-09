# Task080: Release A executed (2026-12-09)

Written for: you, as owner.

## Result
**Release A (`4aa9835`, everything new off) is live.** Gates stay 34/44 (77%); none closed. S0-S9: 100, 83, 75, 75, 100, 67, 33, 50, 50, 60%. GFS-STABLE-V2.0 is not yet tagged.

| Item | Before | Now |
|---|---|---|
| API version | `128c4373` | `1d129ee1-ec6d-42f7-a55a-c52c41aba556` (deployed 16:49:07 UTC) |
| Admin version | `785633c4` | `9bd2de5d-1eaa-4323-9257-d11973722f11` (deployed 16:49:29 UTC) |
| Schema | 0060 | 0060 (no migration) |
| Release commit | | `7da8eb0` on `codex/gfs-v2-release-task080` (only the build block removed from the two production configs; their hashes match the manifest) |
| Uploaded bundles | | api `4d9ef43d...`, admin `4b5f64e2...` (equal the verified candidate; uploaded `--no-bundle`, `--keep-vars --strict`) |
| Rollback | | API `128c4373`, Admin `785633c4` (never reverse D1) |

## Preflight and checks
- Identities: GitHub push principal `gardenshop`; Cloudflare account `cb5066a6...` (Get Free Seeds); Meta WhatsApp Manager account "Get Free Seeds".
- NO_DRIFT before; manifest `CANDIDATE_VERIFIED`; D1 `quick_check` ok; Time Travel bookmark taken 16:48 UTC (kept privately); no migration.
- Financial integrity before and after: 2,719 orders, PKR 866,950 payable, 2 paid.
- After: API health 200, Admin 302 (Access), drift only the two version ids (then NO_DRIFT against the new live manifest `GFS-V2-TASK080-LIVE.manifest.json`); Admin `/postal` shows the follow-up flag, 3 shipments, the official link, no console error; first 5 post-release inputs answered (avg 4.07 s).
- Switches unchanged: recovery reminders on (verified-free only); `ORDER_INTENT_AUTOMATION_ENABLED`, `PAYMENT_AUTOMATION_V2_ENABLED`, `PAYMENT_REMINDERS_V2_ENABLED`, shipment switches and CAPI off; Bank Transfer disabled. Served-bundle hash was uploaded, not re-downloaded.
- Tests reused unchanged: 863/863, runtime 104/104. Build, typecheck, lint, audit and dry-run not rerun (code identical to the verified candidate).

## Outstanding defects reconciled (read only, 2026-12-08 16:03 to 2026-12-09 16:51 UTC)
| Item | Finding | Class |
|---|---|---|
| 5 failed replies | `WHATSAPP_INBOUND_MESSAGE_STALE`: a newer message overtook; reply deliberately not sent | policy, not a send failure |
| 20-21 failed recovery messages | `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED`; nothing sent, no charge | fail-closed policy suppression (stored as PERMANENT_FAILURE) |
| 22 unresolved | 16 unsupported types, 4 outdated button without order, 1 duplicate button tap, 1 media with no receipt workflow | genuine unanswered inputs; the unsupported-type guidance in the candidate now applies to new ones |
| 862 accepted without receipt | `outbound_messages` shows 1,072 conversation replies DELIVERED/READ, so receipts exist. Lead accounting sets `delivered` only for welcome and language replies with free-window status data, so it undercounts. The 650 `SENT` rows are reactive-budget ledger rows with no provider id, not messages | reporting limitation, not loss and not a missing webhook |
- Admin's "100% coverage" and "0 failed" are therefore definitions, not bugs in customer delivery. A correction of the accounting flag needs code: it would be a new manifest and approval; not done, nothing here affects safety or continuity.

## B and C readiness
Unchanged from `docs/release/GFS-V2-activation-packages.md`; both depend on A, which is now live. Twelve shipment templates Active (Task077 read). Held test orders still cannot run the 30-minute workflow; B1 needs your named exception, or approve the monitored-rollout alternative.

## Requirement comparison
| Requirement | Result |
|---|---|
| Preflight, identities, NO_DRIFT, hashes, Time Travel | PASS |
| Release A deployed, verified | PASS |
| Recovery reminders on, new automation off | PASS |
| Defect reconciliation | PASS (classified; accounting fix not done) |
| Live continuity | PASS so far (5 of 5; short window) |
| Genuine payment, packing, dispatch, settlement evidence | BLOCKED (none exists) |
| B1/B2, C1/C2 | BLOCKED on your approval |
| 10 remaining gates | OPEN |
| GFS-STABLE-V2.0 | NOT tagged |
