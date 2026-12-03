# GFS-ORDERFLOW-FINAL-RELEASE-032

Date: 2026-12-03
Repository: `gardenshop/freeseeds`
Branch: `codex/gfs-order-001-rev2`
Source base: `7cbc836cf143883d5344b962e1f56ddb0c08bb9c`
Implementation: `31bf705ff95e576c7d0217506bfceb23dd6ae847`

## Release Disposition

**Four final local profile builds/dry-runs PASS. Four authorized inactive uploads are BLOCKED before mutation. Production remains unchanged/NO-GO.** Wrangler identity matches `gisupp@gmail.com` / Get Free Seeds / `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; active API/Admin assignments are verified read-only. The current Kilo toolset does not expose the existing Chrome DevTools MCP, so `list_pages` and fresh Dashboard identity/effective Preview-URL verification could not be performed. Because that is an explicit pre-mutation gate, no upload was attempted. No new remote version IDs exist.

The previously uploaded API Recovery `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` and Admin Recovery `e377e637-c882-4e72-9999-b7e0e61214d6` predate the final Task031 source. Do not activate or delete them. No production Worker deployment, D1 migration, traffic assignment, outbox mutation, sender/route/secret change, provider request, or live message occurred.

## Current Read-Only State

| Gate | Result |
|---|---|
| API active | Latest deployment `ae745c89-d87a-46d5-ae9f-c753a40210a1`: `8e9c3192-7206-4342-ad54-b0730cbe6138`100%. It predates Recovery payload durability and Task031 resumption. |
| Admin active | Latest deployment `c3675d8f-f2e5-4969-b54c-b7464f0ef8f9`: `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1`100%; `de0425d2-44b4-47ed-a276-c89eaa01c7cb`0%. No assignment change. |
| Schema | Production D1 `getfreeseeds-staging` / `17b7e9f6-e08b-4bff-a756-10de30b49ab1` remains0048 by baseline; no migration performed. |
| Bindings | Four configs pin canonical Get Free Seeds API/Admin, D1, private RECEIPTS R2, EVENTS Queue/DLQ and Cron. Dry-runs verified them locally; no binding/resource changed remotely. |
| Preview/Access | All four configs specify `preview_urls=false`; Wrangler version metadata historically has `has_preview=true`. Effective Worker URL switches and Admin Access were not freshly checked in Dashboard this turn. Do not upload until Chrome `list_pages` and effective controls are verified. No preview URL was opened. |
| Release flags | Both final Recovery profiles set Recovery ON. Both final normal profiles set CAPI, relay, order-intent, payment-choice recovery, payment reminders/automation, and monthly allowance OFF. Profiles are unassigned. |

## Refreshed Aggregate Outbox Snapshot

The canonical D1 snapshot was read using Wrangler after verifying the CLI account. It selected only grouped `kind`, `status`, and counts; a second query grouped payment-instruction disposition; `rows_written=0`, `changed_db=false`. No order IDs, payloads, recipient/contact data, amounts, or TIDs were returned or documented.

| Outbox kind/status | Count |
|---|---:|
| `CAPI_LEAD / PENDING` | 2,587 |
| `CAPI_PURCHASE / DEAD_LETTER` | 2 |
| `WHATSAPP_PAYMENT_INSTRUCTIONS / PENDING` | 4 |
| `WHATSAPP_PAYMENT_INSTRUCTIONS / DEAD_LETTER` | 25 |
| `WHATSAPP_PAYMENT_INSTRUCTIONS / PERMANENT_FAILURE` | 12 |
| `WHATSAPP_PAYMENT_INSTRUCTIONS / SENT` | 307 |
| `WHATSAPP_PAYMENT_CHOICE_RECOVERY / SENT` | 945 |
| `WHATSAPP_CLEARER_RECEIPT / SENT` | 1 |

Aggregate-only per-order classification of the4 pending instructions: **3** current `PAYMENT_PENDING` orders, no prior accepted/unknown outbound part, but no current free-billing evidence; **1** selected method is superseded, no prior accepted/unknown outbound part, and free evidence is not current. Do not send any of the four now. On a separately authorized production disposition, keep the three without current free proof held and quarantine the superseded method. The normal Worker Queue path rechecks exact order/method/amount/payment evidence/free eligibility and text/QR idempotency immediately before any future send. Existing SENT/DEAD_LETTER/PERMANENT_FAILURE/UNKNOWN_ACCEPTANCE states are preserved; no bulk retry/delete/campaign occurs. CAPI remains permanently OFF; its new-release code quarantines pending rows in batches of100 and preserves the2 dead-letter purchases, but was not run against production.

These aggregate rows are not provider-delivery proof. “SENT” remains the D1 outbox status only. Historical PAID/APPROVED conflicts and six COD holds were not read or modified; retain the existing individual holds and COD Rs.125.

## Final Local Artifact Identity

Wrangler4.149.0 strict/keep-vars dry-runs built all four profiles. Recovery and normal profiles use the same code module per Worker; profile vars/config differ. Dry-run bundle sizes were API1,392.55 KiB and Admin1,390.93 KiB. No file below is a remote version ID; none was uploaded.

| Profile | Module SHA-256 | Config SHA-256 |
|---|---|---|
| API Recovery | `70f8f70a2e19d2b1fd23952aa27885856bd560d1fdee6699fb3a504fdb3fa9d1` | `539e4b731f494bf1c3a99c64c63f39f734e85146c5d318c828d55752a77aaf69` |
| API normal REV.2 | `70f8f70a2e19d2b1fd23952aa27885856bd560d1fdee6699fb3a504fdb3fa9d1` | `6a4848dc4b60bfeb75f6745a169076f949e211fe7f07897cb696dea7dc02222f` |
| Admin Recovery | `382c5bb790b63d71225e09e1a9f64b47b8ceed4b0f9e30159c78c3c22173321c` | `e4c5f4b5561616dcade3d5583f7f23e771a75d99486b7bbbb9356e7e152fc026` |
| Admin normal REV.2 | `382c5bb790b63d71225e09e1a9f64b47b8ceed4b0f9e30159c78c3c22173321c` | `4b3eef23d5c058bd1980fb0d9f0bafce20c40ff620387ba4594d8593be7f0573` |

Owner authorization covers exactly one upload each to the existing API and Admin Workers, with no deployment/traffic. After the Dashboard gate is completed, the commands are:

```powershell
node node_modules/wrangler/bin/wrangler.js versions upload --config apps/api/wrangler.cutover-recovery-027.jsonc --keep-vars --strict --message "GFS FINAL RELEASE 032 API Recovery"
node node_modules/wrangler/bin/wrangler.js versions upload --config apps/api/wrangler.production.jsonc --keep-vars --strict --message "GFS FINAL RELEASE 032 API normal REV.2"
node node_modules/wrangler/bin/wrangler.js versions upload --config apps/admin/wrangler.cutover-recovery-027.jsonc --keep-vars --strict --message "GFS FINAL RELEASE 032 Admin Recovery"
node node_modules/wrangler/bin/wrangler.js versions upload --config apps/admin/wrangler.production.jsonc --keep-vars --strict --message "GFS FINAL RELEASE 032 Admin normal REV.2"
```

Before **each** upload, call Wrangler `whoami` and confirm the visible Dashboard profile/account still matches. Capture only the full new version UUID/number/ETag and Ready/unassigned status. Never print/open any returned preview URL. Verify the active deployment IDs and weights remain unchanged after all four.

## Consolidated Cutover Package (Future Only)

Use the approved commands/checksums/stop conditions in [Task030 execution package](GFS_ORDERFLOW_CUTOVER_EXECUTION_030.md), with the four new version IDs substituted after the inactive uploads. Task032 has no remote IDs to substitute; do not use Task030 `9dc3890b`/`e377e637` as cutover or rollback versions.

1. Verify `list_pages` on the existing Chrome profile first; verify account/Preview/Access, canonical Worker/D1/R2/Queue/DLQ/Cron, active versions, assigned weights, flags and financial holds. Stop on any mismatch.
2. Obtain one consolidated authorization naming exact four remote UUIDs, active baseline, authorized weights, outbox dispositions, backup destination/Time Travel reference, migration checks, normal automation flags, private CTWA contact/10-attempt/30-minute scope, stop conditions, and Recovery rollback versions.
3. Under that authorization, enter coordinated Recovery Mode and verify R2-before-ACK/no-send intake, Admin write-block and transport continuity. No message under recovery.
4. Create the required fresh encrypted backup immediately before migration; the previous fep-003 rehearsal is not a fresh production backup. Verify ciphertext integrity and Time Travel reference. Apply0049 -> byte-identical unchanged0050 ->0051 ->0052 forward-only with per-file markers/checksums, `PRAGMA quick_check`=`ok`, empty `foreign_key_check`, schema and financial/hold fingerprints.
5. Deploy normal API/Admin to expressly authorized weights, with CAPI/relay/order-intent/payment-choice/monthly allowance still OFF until individually authorized. Verify authenticated runtime, Access, R2, current eligibility, Queue/Cron/DLQ, status/billing reconciliation, and no unresolved acceptance.
6. Only after remote readiness, perform the approved private CTWA acceptance with no more than10 attempts/30 minutes. Require recipient isolation, genuine referral, free eligibility, provider acceptance/delivery, pricing/FEP expiry, EN/UR/buttons; no mobile greeting beforehand, paid fallback or unknown-acceptance retry. Do not infer seven-day delivery.
7. Resolve each retained inbound/outbox event with current state evidence. Keep the three no-free-evidence instructions held and the superseded-method instruction quarantined unless a future row-specific free/evidence check changes the disposition. Keep all CAPI OFF, 2 CAPI purchase dead letters, 25 payment-instruction dead letters,12 permanent failures, existing financial holds/six held COD, billing pauses, Access, COD Rs.125 and all histories. Do not delete unresolved evidence, bulk retry, replay CAPI or run a historical campaign.

Rollback after normal deployment is only to the newly authorized Task032 Recovery UUIDs at100%, under explicit authorization. Keep D1 at the highest successful schema;0049 is not reversed. Never use V1 or stale Task030 Recovery versions. No rollback/deployment/traffic action is included in Task032.

## Task030–032 Status

| Requirement | Status | Result |
|---|---|---|
| Task030 baseline/bindings/current active weights | PASS (read-only) | Wrangler identity/resources/deployment assignments match canonical account; current API8e9@100 and Admin3e4b@100/de0425@0. |
| Task030 effective Dashboard Preview/Access | BLOCKED refresh | Configs say Preview off; current effective Dashboard switches were not verified because Chrome MCP is unavailable. |
| Task031 Recovery actionability/CAPI/payment safety | PASS locally | Source/test and actual local Workerd integration pass. |
| Task032 four profile artifacts/configs | PASS local dry-run | Exact hashes above; no remote version IDs. |
| Task032 inactive uploads | BLOCKED | Owner authorized, but required existing-profile `list_pages` and effective Preview verification unavailable; no upload attempted. |
| Task032 aggregate outbox refresh | PASS (read-only) | Current grouped counts and four row-level categories above; no row keys/data exposed, writes0. |
| Task032 production outbox disposition | BLOCKED / NOT MUTATED | CAPI and payment items remain preserved; current eligible-free proof missing for3 instructions and1 method superseded. Any row mutation needs separate authorization. |
| Task032 production migration/deploy/traffic/CTWA | PASS (not performed) | No production activation/migration/traffic/live message. |
| Consolidated production authorization | BLOCKED / NOT REQUESTED | Dashboard upload gate, remote new IDs, row-specific outbox authorization/disposition, fresh backup/migration, and live acceptance remain. |

## Validation, Protection And Stage Status

- Full Vitest568 passed/1 skipped (47 files); Node safety52/52; TypeScript, ESLint and four strict Worker dry-runs PASS.
- Full/production audits0 findings retained; no dependency manifest changed in Task032.
- Workerd local test `scripts/test-recovery-worker-runtime-local.mjs` PASS with synthetic event and isolated D1/R2/Queue. No production data/body/provider request.
- Protected Label Printer manifest recheck:923 identical,0 changed,0 missing.
- Source commit `31bf705ff95e576c7d0217506bfceb23dd6ae847`; Task032 docs/commit and remote SHA follow after scoped publication.
- Stage exit percentages remain S0 80%, S1 100%, S2 0%, S3 100%, S4-S9 0%;2/10 operational exits (20%) complete,80% remain. Live CTWA0/10, timer not started.
