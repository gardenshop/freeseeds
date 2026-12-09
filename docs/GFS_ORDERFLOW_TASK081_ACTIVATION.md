# Task081: controlled activation (2026-12-09)

Written for: you, as owner.

Gates stay 34/44 (77%); none closed. S0-S9: 100, 83, 75, 75, 100, 67, 33, 50, 50, 60%. GFS-STABLE-V2.0 is not tagged.

## Live now
| Item | Value |
|---|---|
| API | `c0f335c9-7689-404e-8646-0197183a21ca` (16:58:48 UTC); earlier `379a79c6` (16:57:26, B2 only); Release A `1d129ee1` |
| Admin | `9bd2de5d-1eaa-4323-9257-d11973722f11` (unchanged) |
| Schema / code | 0060 / `4aa9835`, same verified bundles; only configuration variables changed (release branch `codex/gfs-v2-release-task080`) |
| Checkpoint | Git tag `GFS-V2-RELEASE-A` on `7da8eb0` (Release A with switches off); D1 Time Travel bookmark 16:56 UTC kept privately |
| Rollback | Switch off by redeploying the same bundle with the switch `false`, or API `1d129ee1` (Release A) then `128c4373`; never reverse D1 |
| Live manifest | `docs/release/GFS-V2-TASK081-LIVE.manifest.json`; NO_DRIFT 16:59 UTC |

## Activation settings
- `ORDER_INTENT_AUTOMATION_ENABLED=true`, `ORDER_INTENT_ROLLOUT_MODE=PUBLIC` (B2 by the approved monitored-rollout alternative, 16:57 UTC). Legacy five-stage reminders `false`; `PAYMENT_CHOICE_RECOVERY_ENABLED=true` unchanged.
- `SHIPMENT_NOTIFICATIONS_ENABLED=true` (C1, 16:58 UTC), `SHIPMENT_TEMPLATES_ENABLED=false`. C2 not activated.
- CAPI off, Bank Transfer disabled, no migration.

## Prerequisites checked
- Identities: GitHub `gardenshop`, Cloudflare account `cb5066a6...`, Meta WhatsApp Manager "Get Free Seeds". Cloudflare version record: created by the owner account, source `version_upload`; hashes are those of the verified bundles.
- No conflict with recovery reminders: the recovery query excludes orders that have an intent (`payment-choice-recovery.ts`, `intentExclusion`). With the switch off, a queued stage is suppressed (`ORDER_INTENT_AUTOMATION_DISABLED`) and an open request still expires, so rollback is effective.
- Exposure: PUBLIC is global (there is no cohort between TESTER_ONLY and PUBLIC); every new customer order enters the workflow. This is the B2 scope you approved. +10, +25 and expiry messages are sent only where verified free; otherwise skipped with a reason.
- Evidence: isolated runtime 104/104 and controlled-clock tests (T0/+10/+25/+30, EN/UR, method switching without deadline reset, late receipts, duplicates). Live delivery is not yet shown.
- Shipment: 12 templates Active - Quality pending (read 16:58 UTC); no postal shipment, event or customer label exists yet (0 pending), so no backlog can be sent.

## Monitoring state (no event yet)
Since 16:57 UTC: 0 intents, 0 inbound; finance unchanged (2,719 orders, PKR 866,950, 2 paid); API health 200. Stop and switch off on: duplicate message, early expiry, wrong payment state, paid delivery, financial inconsistency. First 5 genuine orders are to be reviewed; I did not poll or create traffic.

## C1 and C2 status
Implementation is ready; live acceptance of C1 needs one genuine parcel: the owner issues an official article number, the operator saves the customer label and pastes the first postal result, and only inside a verified-free window will a notice be sent. Without that, C1 cannot pass and **C2 stays off**.

## Admin statistics defects (separate candidate, not deployed)
| Defect | Correct metric |
|---|---|
| Policy-blocked recovery messages stored as PERMANENT_FAILURE | `suppressed_policy` (FREE_MESSAGE_BLOCKED); failure only for a provider error |
| Overtaken replies counted as failures | `superseded` (WHATSAPP_INBOUND_MESSAGE_STALE) |
| Delivery counted only for welcome and language replies | `delivered`/`read` from all `conversation_reply` status updates |
| "100% coverage" | `answered / (answered + unresolved)`, with `suppressed` and `superseded` shown beside it (97.3% for the post-release period) |
Definitions: answered = reply accepted by Meta; suppressed = intentional policy skip; superseded = newer input replaced it; failed = provider or send error; delivered/read = Meta status; unresolved = input with no reply and no policy reason.

## Requirement comparison
| Requirement | Result |
|---|---|
| Protect Release A, checkpoint tag, bookmark | PASS |
| B2 activation, single switch, recovery conflict check | PASS (live acceptance not claimed) |
| C1 activation | PASS (switch on); live acceptance BLOCKED on a genuine parcel |
| C2 | BLOCKED (needs C1 pass) |
| Remaining 10 gates | OPEN; no genuine payment, packing, dispatch, label delivery or settlement evidence exists |
| Admin statistics | recorded; code not changed |
| Tests | 863/863, runtime 104/104 unchanged (no code change; build/lint/audit not rerun) |
