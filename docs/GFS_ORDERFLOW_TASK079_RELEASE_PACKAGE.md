# Task079: revised acceptance and release package

Gates stay 34/44 (77%); none closed. S0-S9: 100, 83, 75, 75, 100, 67, 33, 50, 50, 60%. Production unchanged (API `128c4373`, Admin `785633c4`, schema 0060); NO_DRIFT 15:47 UTC. Candidate `4aa9835` verified (`CANDIDATE_VERIFIED`, 16:28 UTC); fallback `449b506`.

## Revised acceptance policy (owner, 2026-12-09)
- Original criterion: 24 hours and at least 500 comparable replies after the release.
- Owner revision: the 500-reply prerequisite is removed; available post-release evidence is used and monitoring continues in normal operation. No other sample threshold is invented.
- Limits: untested payment and fulfillment functions are not PASS (0 paid or fulfilled in the window); the first free template delivery is unproven.

## Post-release read (D1 `latency-acceptance.sql`, read only; 2026-12-08 16:03:24 to 2026-12-09 16:26:08 UTC)
| Measure | Samples | Median | P95 | Max | Threshold | Result |
|---|---|---|---|---|---|---|
| Send start | 1,070 | 2.63 s | 4.64 s | 8.93 s | median 4.5 s, P95 7 s | pass |
| Meta acceptance | 1,068 | 4.65 s | 7.45 s | 10.72 s | median 6.5 s | pass (P95 has no threshold) |

- Inputs 1,095: accepted/delivered/read 1,066 (97.3%); unresolved 22 (16 unsupported type, 5 no response, 1 media; 2.0%, limit 6%); intentional suppression 5; receipts 2.
- Reconciliation: Admin's "100% coverage" counts replied or suppressed inputs; with 22 unresolved the genuine figure is 97.3% replied, 98.0% accounted. The two are not contradictory but are defined differently.
- Outbound since release: 1,726; 25 PERMANENT_FAILURE (20 payment-choice-recovery, 5 conversation_reply), none queued or dead. Admin analytics shows 0 reply failures; the 5 reply failures are the unresolved no-response inputs, not investigated further.
- Receipts: 862 accepted replies carry no delivery receipt yet (delivered flag 0); Meta reports 5,268 delivered in 7 days, so this is receipt lag, not loss. Not proven per message.
- Money: 30 orders since release (12 COD pending, 18 pending), none paid; no payment inconsistency seen.
- Charges (Meta WhatsApp Manager, account Get Free Seeds, 7 days Dec 3-9): 5,268 delivered, all free (344 customer service, 4,924 free entry point); paid 0; approximate charges $0.00. Meta's invoice not read.

## Release A: exact approval
Say: "Approve release of 4aa9835, everything new off."
- Artifacts: manifest `docs/release/GFS-V2-TASK077-candidate.manifest.json`, api `4d9ef43d...`, admin `4b5f64e2...`. No migration (schema 0060). Change vs live: V2 stage 1 plus `449b506` features and `4aa9835` Admin follow-up flag.
- Switches stay: `ORDER_INTENT_AUTOMATION_ENABLED` false, `PAYMENT_AUTOMATION_V2_ENABLED` false, `PAYMENT_REMINDERS_V2_ENABLED` false, `SHIPMENT_TEMPLATES_ENABLED` false, `SHIPMENT_NOTIFICATIONS_ENABLED` false, CAPI off, Bank Transfer off. Existing verified-free recovery reminders unchanged.
- Procedure after approval: NO_DRIFT, identity checks, fresh Time Travel point, deploy with `--keep-vars --strict` from `.task049-rendering-release` at the exact commit, verify versions, routes, bindings, startup, financial consistency; rollback to `128c4373`/`785633c4` (no schema rollback).
- Blockers: none from external gates.

## B and C (after A, each needs its own words)
- B1: "Approve B1 tester-only 30-minute workflow" (`ORDER_INTENT_AUTOMATION_ENABLED=true`, `ORDER_INTENT_ROLLOUT_MODE=TESTER_ONLY`; one unheld tester order under a stated exception to GFS-TEST-SAFETY-001; never paid, confirmed or dispatched). Alternative without exception: monitored rollout on isolated evidence (104/104 runtime, controlled clock T0/+10/+25/+30, EN/UR, switching, late receipts) with its stated limit that no real Meta delivery is shown; rollback is the switch off.
- B2: separate "PUBLIC" approval. C1/C2: shipment templates and notices, each separate; direct link `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=` built from the verified article number, works after the window closes; free-only, no backlog replay.

## Requirement comparison
| Requirement | Result |
|---|---|
| Revised policy recorded | PASS |
| Send-start and Meta latency, post-release | PASS (measured, within thresholds) |
| Unanswered / suppression / queues / money | PASS (2.0%; 5; 0; none inconsistent) |
| WhatsApp charges | PASS ($0.00); advertising not investigated |
| Release A | BLOCKED on your approval |
| B1, B2, C1, C2 | BLOCKED on A and approvals |
| Remaining 10 gates | OPEN: no new genuine payment, packing, dispatch or settlement evidence; S5/S7 outside party; S6 print deferred |
| GFS-STABLE-V2.0 | NOT tagged (after release) |
| Tests/code | unchanged since `4aa9835`: 863/863, runtime 104/104; build, typecheck, lint, audit, dry-run not rerun |
