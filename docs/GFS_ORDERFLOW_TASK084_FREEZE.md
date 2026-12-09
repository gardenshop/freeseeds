# Task084: statistics released; operational freeze (2026-12-09)

Written for: you, as owner.

**Admin statistics `5a0f9fa` is live. Gates stay 35/44 (79.5%); none closed this task.** S0-S9: 100, 83, 75, 75, 100, 67, 33, 50, 50, 80. GFS-STABLE-V2.0 reserved.

## Live now (checkpoint)
| Item | Value |
|---|---|
| API | `c0f335c9-7689-404e-8646-0197183a21ca` (unchanged), bundle `4d9ef43d...`, code `4aa9835` |
| Admin | `7a13c76f-2162-4b8d-b9f1-47868e883a3a` (deployed 17:50:16 UTC), bundle `fd6824c3...`, code `5a0f9fa` |
| Schema | 0060, no migration |
| Rollback | Admin `9bd2de5d` (then `785633c4`); API `1d129ee1` with switches off, then `128c4373`; never reverse D1 |
| Checkpoint | Git tag `GFS-V2-OPERATIONAL-CHECKPOINT-1` on release commit `d436605`; manifest `docs/release/GFS-V2-TASK084-LIVE.manifest.json`; NO_DRIFT 17:51 UTC |
| Switches | 30-minute workflow ON/PUBLIC; shipment notices ON; recovery reminders ON; templates, legacy five-stage reminders, CAPI, Bank Transfer OFF |

## Release checks
Exact artifact: uploaded Admin bundle hash equals the manifest (`fd6824c3...`); manifest replaces API `c0f335c9` / Admin `9bd2de5d`; API bundle, migrations, release configs and lock file identical to live. Regression (Task083): 865/865, tsc, eslint, `npm audit` 0, runtime 104/104.
Browser/live after deploy (17:51 UTC): analytics page loads (35 tiles, title correct), API returns `messageOutcomes`, CSV 200 with `messages_*` and `inputs_*` rows and no identifiers, `/orders`, `/conversations`, `/postal`, `/payments/verify`, `/analytics` all 200, no console error, Access still redirects unauthenticated requests (302).
Metrics for 2026-12-09 UTC, separate: messages answered 951, delivered 951 (868 read; read is a subset of delivered), suppressed by policy 15, superseded 3, failed 0. Customer inputs: total 956, answered 935, suppressed 3, failed 0, unresolved 18, reply coverage 97.8%.
**Not corrected:** the existing dashboard tiles. Only the API and CSV changed; the old "response coverage" tile still shows 100%. A page change would be a separate candidate.

## Operational evidence (read once, 17:51 UTC)
No genuine activity since activation (16:57 UTC): 0 new orders, 0 30-minute requests ever, 0 postal shipments, 0 non-policy failures, money unchanged (2,719 orders, PKR 866,950, 2 paid). No transaction was created or approved. Polling stops here; acceptance continues on genuine business activity.

## Private checklist (one per case, send when it exists)
1. **S1/REL03:** after the first genuine order, tell me; I review T0, +10, +25, +30, language, switching and billing once.
2. **S3:** for one real Advance order: receipt, TID, exact amount, bank or wallet credit.
3. **S2:** list of historical orders you confirm (previous decision applies; never blanket).
4. **S6/S7/S8:** for one real parcel: the issued Pakistan Post article number, the saved customer label, the first movement pasted from `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=<article>`; then C1, and C2 only after C1 passes.
5. **Settlement:** COD collection or money-order remittance record with printed commission and your note.

## Remaining 9 gates
| Gate | Evidence required | Action | Dependency | State |
|---|---|---|---|---|
| S1 live acceptance | First genuine order journey | review once it exists | customer activity | BLOCKED |
| S2 released reconciliation, owner confirmation | Your confirmed order list | enter via the live view | owner | BLOCKED |
| S3 live approval | Real funds with receipt, TID, credit | approve through V2 | customer funds | BLOCKED |
| S5 registration | Pakistan Post registration | register VPL/RGL | outside party | BLOCKED (external) |
| S6 LABEL01-06 | Printed 4x6 label, scanned | physical print | hardware | DEFERRED |
| S6 live label use | Real parcel label | save customer label | genuine parcel | BLOCKED |
| S7 live tracking | Manual link results pasted; automation needs written permission or API | paste results; automation separate | parcel; outside party | BLOCKED |
| S8 live updates | C1 on first parcel, then C2 | observe one notice | genuine parcel | BLOCKED |
| S9 REL03 controlled tests | Monitored rollout evidence | review genuine orders | customer activity | BLOCKED |
S0, S4 and S9 REL02 stay closed.

## Requirement comparison
| Requirement | Result |
|---|---|
| Release 5a0f9fa, exact artifact, Admin-only | PASS |
| Browser regression, CSV, routes, console, Access | PASS |
| Metrics separate; tiles not claimed corrected | PASS |
| Operational freeze and checkpoint | PASS |
| Preserve switches | PASS |
| Genuine evidence (order, payment, dispatch, label, tracking, settlement) | BLOCKED, no activity |
| C1, C2 | BLOCKED |
| Remaining 9 gates | OPEN (table) |
| Zero regression | PASS |
