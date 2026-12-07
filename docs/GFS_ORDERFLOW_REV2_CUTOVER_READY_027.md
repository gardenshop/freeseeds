# GFS-ORDERFLOW-REV2-CUTOVER-READY-027

## Task032 Current Release Boundary (2026-12-03)

Use [GFS-ORDERFLOW-FINAL-RELEASE-032](GFS_ORDERFLOW_FINAL_RELEASE_032.md) with the Task030/031 execution sequence. Four Task031 profiles are dry-run only; no new remote version IDs. Existing API Recovery `9dc3890b`/Admin Recovery `e377e637` predate Task031 and must not be activated. Active API8e9@100, Admin baseline3e4b@100/candidate de0425@0, schema0048. Current aggregate outbox shows CAPI lead pending2587/dead purchase2 and payment instructions pending4 (3 no free evidence,1 method superseded); no rows changed. Four inactive uploads are explicitly authorized but blocked until existing Chrome MCP `list_pages` and effective Preview OFF/account checks are available. No activation, migration, route, traffic, outbox mutation or live send under Task032.

## Task031 Runbook Supersession (2026-12-02)

Use [GFS-ORDERFLOW-RECOVERY-ACTIONABILITY-031](GFS_ORDERFLOW_RECOVERY_ACTIONABILITY_031.md) with Task030 for the current local implementation/artifacts. All four Task031 artifacts are dry-run only and have no remote version IDs. Task030 API `9dc3890b` and Admin `e377e637` predate Task031 and must not be activated. Production API `8e9c3192` remains active; schema0048. No Task031 upload, deployment, traffic, migration, outbox write or message. The old Task027 sequence below is historical and superseded where it conflicts with the newer Recovery resume/outbox rules and authorization gates.

## Task030 Runbook Supersession (2026-12-02)

Use [GFS-ORDERFLOW-CUTOVER-EXECUTION-030](GFS_ORDERFLOW_CUTOVER_EXECUTION_030.md) as the current executable cutover package. The corrected API Recovery version `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` is uploaded but unassigned; reuse Admin Recovery `e377e637-c882-4e72-9999-b7e0e61214d6`. Do not deploy, migrate, split traffic or access a preview under Task030. API `8e9c3192` remains100% and predates the durability repair; the corrected ingress is not active in production. Admin configured assignment remains `3e4b7c26`100% / `de0425d2`0%. The Dashboard's6.4/93.6 traffic-share metric is not deployment weight. Current hard blockers: `RECOVERY_SUPPRESSED` inbound events have no tested post-resumption actionability path; aggregate outbox includes pending/dead-letter CAPI and payment work that must not be resumed blindly. The historical Task027 sequence below is superseded where it conflicts with Task030 version IDs, backups, current routing, retained-event disposition or authorization boundaries.

Date: 2026-12-02
Repository: `gardenshop/freeseeds`
Branch: `codex/gfs-order-001-rev2`
Integrated source commit: `581eab69b13f219edf47e5cff607c83f85fa6ec6`
Commit parent: `4f19f5d91a82dfa69059ae93c018940e06a6031a`. The supplied `823a7f388d26c550075c6f870226118bd6003a91` is an ancestor; origin had already advanced through the published Task026 evidence commits.

## Disposition

**REV.2 source integration and isolated rehearsal PASS. Production cutover and live CTWA remain NO-GO.** No production migration, Worker upload/deployment, traffic/routing change, relay/CAPI activation, campaign change, or live message was performed. A separate consolidated production authorization is required. The effective production binding/config discrepancy, unverified historical Admin source, pending financial reconciliation and postal gates must be resolved before that authorization.

## Locked Task026 Evidence

- Isolated target: `getfreeseeds-v2-restore-fep-003`, D1 ID `b91257f8-a43b-4a9a-9aca-678d4a372ead`.
- Encrypted artifact: `gfs-orderflow-20261202053750Z-fep-003.gfsenc`; ciphertext 270,776,029 bytes; SHA-256 `0e1dd7d6ea736c53083719040282742a4854c0e6be23ac8a1c22186c8b94c2e9`.
- DPAPI and recovery-key verification PASS; plaintext files0. Target-only restore and `0049` -> unchanged `0050` -> `0051` -> `0052` PASS; final62 tables, `quick_check=ok`, FK violations0, financial fingerprints unchanged.
- Production writes during the rehearsal0. Preserve fep-002 and every prior backup/restore target. Do not repeat export/restore here; require a fresh encrypted backup immediately before any later production cutover.

## Source Consolidation

- The finalized Admin overlay is `6b1efcc4d17b0521891e70116c9e8196897e9da4`; its merge-base is `551c2ee` and its exact delta is eight commits (including `1634906` and seven follow-ons). The API overlay is `8aa7358dad74e1dbe426817674146068d19e8a68`; its merge-base is `901f3f6` and its exact delta is two commits (`2af1543`, `8aa7358`). Neither overlay is an ancestor of Main. Whole-tree merges would pull stale, unrelated schema-0048 source.
- Main already implements the approved TID same/cross-provider duplicate and concurrency guards, COD Rs.125/exact-payable financial atomicity, historical COD/MO claims/holds, inbound accounting, Queue/DLQ recovery, Free-only checks, WABA billing pauses, INTENT-030, Pending reconciliation, labels/tracking, Access controls, CAPI-off defaults and Admin Recovery Mode/financial quarantine. Main’s relay implementation is distinct but contains recipient blocking, event splitting, anonymization, HMAC/Access-header checks and dedicated tests. No duplicate overlay code was imported.
- The Admin overlay’s earlier Recovery candidate config alone is not an enforcement guard; Main’s global Recovery middleware is the accepted implementation. The API overlay’s relay is an older schema-0048 patch; it was not copied into the newer integrated source.
- Task027 repaired one material gap: Recovery Mode previously rejected signed webhook intake on schema0048 because the 0052 accounting/billing tables were absent. It now stores hash-only pending events in existing `whatsapp_events`, avoids unavailable 0052-only writes, retries status callbacks while their billing evidence cannot be recorded, and reconciles pending lead outcomes in scheduled Recovery Mode only after all0052 accounting/billing tables exist. Recovery scheduling does not send; Queue messages retry and retain DLQ evidence. Synthetic tests cover schema stages0048-0052.

## Integrated Acceptance

| Area | Result | Evidence |
|---|---|---|
| Advance/COD, COD Rs.125, exact payable, financial atomicity | PASS | Full synthetic API/Admin suite; exact totals and rollback of failed/conflicting writes asserted. |
| TID/MO duplicate, cross-provider, concurrency, normal/historical claims | PASS | Main tests cover duplicate provider references, raced submissions, cross-ledger uniqueness and idempotent settlement. |
| Historical holds and six held COD records | PASS | Synthetic fixtures retain held records and historical evidence without settling or shipping held rows. |
| EN/UR formatting, INTENT-030 expiry/reminders, Pending reconciliation | PASS | Existing unit tests and migration compatibility suite; unchanged0050 bytes/checksum asserted. |
| Inbound durability/duplicate protection/Recovery Mode | PASS | Schema0048-0052 synthetic tests verify durable deferral, reconciliation, no outbound send, status retry and post-0052 billable pause. |
| Free-only enforcement/billing incident pauses/no paid fallback | PASS | Pure policy, queue/schedule, billing and relay tests; allowance-only pricing is rejected by policy. |
| Existing labels/tracking, Access, Admin Recovery Mode | PASS | Full regression suite; no customer rows were mutated by the tests. |
| Rollback/recovery after0049 | PASS (synthetic only) | Migration transaction guards and Recovery Mode were tested in memory. The V1 rollback fixture passes but proves the V1 source cannot render COD-specific totals; it is not a safe rollback target. |
| Production compatibility of inactive old Workers | BLOCKED | Do not assume API `8e9c3192` or Admin `3e4b7c26` is safe after0049/0052. Recovery-compatible REV.2 artifacts are prepared, but no Worker version was uploaded and no remote route switch was tested. |

## Release Artifacts and Configs

Bundles were built locally with Wrangler4.149.0 `deploy --dry-run`; no upload occurred. The `index.js` digest is identical for Recovery ON/OFF because `RECOVERY_MODE` is a runtime binding; configuration hashes distinguish profiles.

| Worker/profile | Effective config | `index.js` bytes | SHA-256 | Config SHA-256 |
|---|---|---:|---|---|
| API release, Recovery OFF | `apps/api/wrangler.jsonc` | 1,368,786 | `0b4b516daf34966f11a577a70ed4bc73c2931b5a70c260c3f384af767610db4a` | `c034327b38a2e5878b83a7777017d282ac942e0bf2621eddff9e2ba4672000e8` |
| API Recovery, Recovery ON | `apps/api/wrangler.cutover-recovery-027.jsonc` | 1,368,786 | `0b4b516daf34966f11a577a70ed4bc73c2931b5a70c260c3f384af767610db4a` | `2aa4491e38bdd3f2a35b12ebb465a041a9376e3620844908cf706681d9e104f1` |
| Admin release, Recovery OFF | `apps/admin/wrangler.jsonc` | 1,424,122 | `fd429ca229280388b784f674ee3ad2af3459a115bf4f218a36784c36e5695fb2` | `9844d585ec5d51291a1454cba86946b2cc44e45449959008024b05582204e05a` |
| Admin Recovery, Recovery ON | `apps/admin/wrangler.cutover-recovery-027.jsonc` | 1,424,122 | `fd429ca229280388b784f674ee3ad2af3459a115bf4f218a36784c36e5695fb2` | `99cc6d3fd04a4b35b87907a6de4dee29f063f86993c19b1eeee1fa1dd607edc5` |

The Recovery profiles retain the last-verified effective API/Admin Worker names, D1 `getfreeseeds-staging` (`17b7e9f6-e08b-4bff-a756-10de30b49ab1`), R2 `getfreeseeds-receipts-staging`, EVENTS Queue, API Cron and API DLQ. They set Recovery Mode true, keep signed API webhook ingress enabled, CAPI/relay/payment automation/reminders/utility templates off, and add no route. Admin stays in Recovery Mode and CAPI OFF. No secret or private test contact is embedded. Dry-run bundles/maps are in `%LOCALAPPDATA%\Temp\kilo\gfs-orderflow-task027-final\`.

**Production config mismatch — STOP.** The separate checked-in `apps/api/wrangler.production.jsonc` / `apps/admin/wrangler.production.jsonc` have hashes `6ec651d1202b8876cd2d7a9a2e4ffdebb0fd2c5cd158930d6edce5bcb31fef9e` / `e499ab4cdf4d0ba12f3e6f7897c8644414cd965cd2c6cdd4a8e7ac89dd4ff78d`; they name different Workers and bind D1 `getfreeseeds-prod` (`02b707df-a10c-4645-9516-a2a4541f6fab`). The last verified effective runtime records name the `*-staging` Workers and D1 `getfreeseeds-staging` (`17b7e9f6-e08b-4bff-a756-10de30b49ab1`). Local builds use only the last-verified effective configs; do not deploy `wrangler.production.jsonc` until the owner reconciles the target. Current active Admin source SHA remains unavailable.

## Migration Checksums

| Step | File | SHA-256 | Policy |
|---|---|---|---|
| 0049 | `migrations/0049_cod_mo_global_reference_claims.sql` | `01fd20cb7294c9401efa3773f5ecb05f4373972969c86de74493e546df34fec6` | Forward-only. |
| 0050 | `migrations/0050_order_confirmation_intents.sql` | `d3aad32271a7988fd44d34fc36e03486c68d4551237dc68c696bb3bafba4e5b4` | Byte-identical; do not edit. |
| 0051 | `migrations/0051_order_confirmation_intent_state_guards.sql` | `900c4410796cb0de20da568088a7563f670be758454f129d38fd28207606a47a` | Forward. |
| 0052 | `migrations/0052_whatsapp_lead_accounting_and_billing_incidents.sql` | `2e5f1460f5c65c64668ea9f1473cb0611c571db3cf23d62bc9756b0b2c7931d0` | Forward. |

## Executable Cutover Sequence (Separate Authorization Required)

This is the runbook, not a production execution authorization. Before its first mutation, reconcile the production config target above and issue one signed production authorization covering both Workers and D1. Fresh account identity and exact bindings must be checked before each later mutation.

1. **Backup/recovery:** reuse an existing encrypted artifact when its SHA/recovery-key, in-memory SQLite quick/FK, schema compatibility and financial aggregates verify. Artifact age alone does not invalidate it. Immediately before migration, obtain a current canonical D1 Time Travel point and verify that it covers transactions since the snapshot. Re-export only if integrity/compatibility fails, Time Travel coverage is unavailable, or the operation is destructive. Never overwrite prior artifacts or restore production automatically.
2. **Preflight:** verify the account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`, exact active D1 name/ID, migration marker0048, source commit, artifact/config hashes, Access, D1/R2/Queue/Cron/DLQ bindings, CAPI OFF, relay OFF, monthly allowance disabled, and unchanged sender/callback/number. Any mismatch is NO-GO.
3. **Upload Recovery versions only:** with separate authorization, use `wrangler versions upload --config apps/api/wrangler.cutover-recovery-027.jsonc --keep-vars --message "REV2-T027 Recovery"` and the matching Admin profile. Record full new Version IDs; upload does not route traffic. Do not use `wrangler.production.jsonc` until reconciled.
4. **Recovery entry:** route each existing Worker to its new Recovery version with `wrangler versions deploy <NEW_API_RECOVERY_ID>@100 --name getfreeseeds-api-staging` and the matching Admin command. Verify API/Admin health, existing Access, Recovery Mode, unchanged bindings, webhook persistence, no outbound sends, and live Queue/Cron/DLQ state. Do not use `wrangler rollback` against an unavailable historical version that produced100146.
5. **Migrate forward one file at a time:** `wrangler d1 execute getfreeseeds-staging --remote --file migrations/0049_cod_mo_global_reference_claims.sql --config apps/api/wrangler.jsonc`; read back marker0049, quick_check, FK checks, TID claims and financial fingerprints. Apply byte-verified unchanged0050, verify its objects (it intentionally has no custom marker), then0051 and0052 separately with exact hash/readback gates. Stop on partial migration, unexpected schema/financial/hold changes, FK/integrity error or fingerprint drift. Never reverse0049.
6. **Durability/reconciliation:** keep both Workers in Recovery Mode. API Cron reconciles up to500 pending lead events per invocation; Queue messages retry and may reach preserved DLQ. Before leaving Recovery Mode, require pending lead statuses and `RECOVERY_STATUS_RECONCILIATION_REQUIRED` counts0, all migration markers/objects exact, no unexplained billing incident/pause, no unresolved DLQ, 100% inbound accounting, receipts/claims/settlement/holds unchanged, and final quick_check/FK/schema/financial acceptance.
7. **Release and acceptance:** prepare normal REV.2 versions from the same source commit with `RECOVERY_MODE=false`, CAPI/relay off, Free-only guard on and monthly allowance disabled. Upload only after separate authorization; record full IDs and run version-specific health/Access/Recovery/financial/billing/queue/DLQ/EN-UR acceptance. Keep Recovery versions available.
8. **Monitoring/stop:** stop on webhook5xx, unknown/billable send, unaccounted inbound, lost backlog, new billing incident/pause, queue/DLQ error, version/config mismatch, held COD mutation, tracking/label regression, Access/CAPI/relay drift, or financial fingerprint change. Remain in Recovery Mode and preserve the highest successful D1 schema; no reverse SQL/data restore.
9. **Controlled resumption:** a distinct owner approval is required to set `RECOVERY_MODE=false` and resume normal messaging. Preserve GFS-FREE-ONLY-001, zero paid fallback, no Meta Business Agent, no campaign/callback/number changes, and all existing receipt/settlement/payment/COD history.

### PowerShell Command Template (Execute Only After Separate Authorization)

Run from the repository root after a fresh dashboard identity check. These commands mutate production when run; none was executed under Task027. Stop after every command if output, version, target, checksum, marker or acceptance differs.

```powershell
$env:CLOUDFLARE_ACCOUNT_ID = 'cb5066a6d71ecdee0bd7ed8aacb4d3c2'

# Upload both Recovery versions; upload does not move traffic.
node .\node_modules\wrangler\bin\wrangler.js versions upload --config apps/api/wrangler.cutover-recovery-027.jsonc --keep-vars --message "REV2-T027 API Recovery"
node .\node_modules\wrangler\bin\wrangler.js versions upload --config apps/admin/wrangler.cutover-recovery-027.jsonc --keep-vars --message "REV2-T027 Admin Recovery"

# Record the full IDs from upload output, then route Admin Recovery first and API Recovery second.
node .\node_modules\wrangler\bin\wrangler.js versions deploy <NEW_ADMIN_RECOVERY_ID>@100 --name getfreeseeds-admin-staging --message "REV2-T027 Admin Recovery"
node .\node_modules\wrangler\bin\wrangler.js versions deploy <NEW_API_RECOVERY_ID>@100 --name getfreeseeds-api-staging --message "REV2-T027 API Recovery"

# Apply each file separately; read back migration/schema/integrity/financial state before continuing.
node .\node_modules\wrangler\bin\wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0049_cod_mo_global_reference_claims.sql --config apps/api/wrangler.jsonc --yes
node .\node_modules\wrangler\bin\wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0050_order_confirmation_intents.sql --config apps/api/wrangler.jsonc --yes
node .\node_modules\wrangler\bin\wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0051_order_confirmation_intent_state_guards.sql --config apps/api/wrangler.jsonc --yes
node .\node_modules\wrangler\bin\wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0052_whatsapp_lead_accounting_and_billing_incidents.sql --config apps/api/wrangler.jsonc --yes

# Before any controlled resumption, require all deferred states to be reconciled.
node .\node_modules\wrangler\bin\wrangler.js d1 execute getfreeseeds-staging --remote --json --command "SELECT status,COUNT(*) AS pending FROM whatsapp_events WHERE status IN ('RECOVERY_LEAD_PENDING_0052','RECOVERY_RECEIPT_PENDING_0052','RECOVERY_MEDIA_PENDING_0052','RECOVERY_MALFORMED_PENDING_0052','RECOVERY_STATUS_RECONCILIATION_REQUIRED') GROUP BY status;" --config apps/api/wrangler.jsonc
```

The normal REV.2 versions and any `RECOVERY_MODE=false` routing are outside this command block: they require a separate controlled-resumption authorization after all acceptance/stop conditions pass. Replace no placeholder until the upload output and effective target are verified.

The prepared replacement for historical `100146` is a freshly uploaded Recovery version of the same integrated source followed by `wrangler versions deploy <fresh-version-id>@100`, not an old inactive version lookup. Its actual remote IDs and traffic transition remain unverified because no Worker upload/deploy is permitted in Task027; if fresh IDs cannot be deployed/read back, stop and use the authenticated Dashboard split flow for those exact IDs. Do not route traffic to a pre-migration Worker after0049 without separately proven schema0052 compatibility.

### Consolidated Authorization Packet (Prepared, Not Granted)

Before production execution, the owner authorization must resolve/identify:

- Exact active API/Admin Worker names, full current Version IDs, D1 database name/ID/schema0048, effective D1/R2/Queue/Cron/DLQ bindings, existing Access policy, and the intended target config (the `wrangler.production.jsonc` mismatch is currently unresolved).
- The fresh encrypted backup artifact SHA and verification time immediately before migration; the cutover clock starts only after that gate.
- Permission to upload the API/Admin Recovery Mode versions, route each to100%, run `0049` forward-only -> unchanged`0050` -> `0051` -> `0052` one at a time, and retain the highest schema on any failure.
- Permission to upload/route the normal REV.2 pair after version-specific acceptance while retaining recovery versions. Keep `RECOVERY_MODE=true` until a distinct controlled-resumption decision.
- Explicit exclusions: no reverse D1 migration/restore, no old-version rollback, no new number/registration, no campaign/callback change, no CAPI/Meta Business Agent, no relay activation, and no CTWA message under this packet.

Approval fields to fill at the actual cutover: authorized owner; time window; resolved Worker/D1 target; fresh artifact SHA/time; migration list/checksums; new Recovery Version IDs; approved traffic route; named stop/rollback operator. Blank or mismatched fields mean NO-GO.

## CTWA Release Gate

Retain the existing private approved test contact only in secured configuration; never include it in source/docs/logs. Scope remains at most10 attempts in one fixed30-minute window; attempts0/10 and timer not started. No mobile greeting/send, new Worker, new service-auth credential, callback or campaign action is included here. After separately authorized deployment, require exact recipient isolation, signed referral, qualifying free opening response, verified free-service evidence/expiry, no paid fallback, delivered/read/pricing evidence, and EN/UR rendering. Abort immediately on unknown acceptance/free eligibility or payable status.

## Permanent Protections and Inherited State

- Preserve O01-O23, REV.2, FIN-MO-002, postal requirements, payments/receipts/settlement history, COD Rs.125, TID/financial controls, six held COD records, bilingual formatting, existing Access, CAPI OFF, Free-only enforcement, WABA billing pauses, new-number lock, GFS-ZERO-MISSED-LEADS-001, GFS-FREE-ONLY-001, GFS-NO-META-AGENT-001, and Hoja Seeds zero-connection. No registration retry/name/token/support/callback/campaign action occurred.
- No Label Printer, standalone MO Printing, or Hoja source was modified. Protected Label Printer manifest remains923 identical/0 changed/0 missing. Inherited dirty `docs/CHANGELOG.md`, `docs/COD_SETTLEMENT_SOP.md`, `docs/FINAL_REPORT.md` and `.audit-local/` are not staged in the Main source/docs commits.
- Postal tariff/settlement/provider authorization and the Task025 two-row PAID/APPROVED evidence reconciliation remain **BLOCKED**. Preserve all records and holds; no parcel or financial action is authorized.

## Task025-027, Protections, and Stage Status

| Task/requirement | Result | Detail |
|---|---|---|
| Task025 read-only release/canary | PASS for the bounded probe; NO-GO for launch | Retained report records isolated Admin health/Access acceptance, attempts0/10, 30-minute window not started, and no live send; production relay/source deployment and service-auth remain blocked. |
| Task025 pending/settlement reconciliation | BLOCKED | Retained aggregate-only evidence has two PAID/APPROVED records without matching settlement/TID-hash audit evidence (one was PACKING). Do not dispatch, settle or rewrite until reconciled. |
| Task026 backup/restore/migrations | PASS | Locked fep-003 artifact, restore, `0049`-`0052` rehearsal; production unchanged. |
| Task027 source consolidation | PASS | Overlay deltas audited; no blind merge; schema0048 Recovery Mode durability repair added. |
| Task027 integrated tests/build/audit/artifacts | PASS | Vitest553/1 skipped (45 files); Node safety63/63; TypeScript/build, lint, full/production audits, API/Admin release/recovery dry-runs pass. |
| Production Worker/D1 binding identity | BLOCKED | Last-verified active names/bindings conflict with separate `wrangler.production.jsonc`; no production upload/new Version IDs. |
| Production rollback after migration | BLOCKED for execution | Recovery target bundle is schema-compatible and V1 rollback fixture is proven unsafe for COD totals; fresh Recovery version route not remotely deployed/read back. |
| Postal requirements/settlement | BLOCKED | Postal tariff/settlement and provider authorization remain separate requirements; no parcel action or postal data mutation. |
| Live CTWA/FEP/delivery/pricing/expiry/EN-UR | BLOCKED | No live attempt under Task027; deployment and send authorization required. |
| Production GO | **NO-GO** | No production migration, promotion, routing, relay/CAPI activation, campaign or live message in this task. |

| Stage | Complete | Remaining | Basis |
|---|---:|---:|---|
| S0 | 80% | 20% | A06/A10 remote/business exits partial; reconciliation, production auth and CTWA remain. |
| S1 | 100% | 0% | Local/source gates only. |
| S2 | 0% | 100% | Production operational exit not accepted. |
| S3 | 100% | 0% | Local integration/rehearsal accepted only. |
| S4 | 0% | 100% | Production cutover exit not accepted. |
| S5 | 0% | 100% | Live CTWA evidence absent. |
| S6 | 0% | 100% | Operational verification blocked. |
| S7 | 0% | 100% | Controlled production acceptance not run. |
| S8 | 0% | 100% | Post-release monitoring not run. |
| S9 | 0% | 100% | Production resumption/closeout blocked. |

Stage exits remain **2/10 complete, 8/10 remaining**. Protected Label Printer manifest: **923 identical, 0 changed, 0 missing**. Inherited dirty `CHANGELOG`, COD settlement SOP, final report and `.audit-local` are excluded from the source/doc commits.
