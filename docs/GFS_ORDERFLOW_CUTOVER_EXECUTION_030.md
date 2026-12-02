# GFS-ORDERFLOW-CUTOVER-EXECUTION-030

Date: 2026-12-02
Repository: `gardenshop/freeseeds`
Branch: `codex/gfs-order-001-rev2`
Source: `715a328` (Task029 Recovery payload durability)
Baseline: `84f0bce09b18f635648b36c6c5d66875fcfd4bfb`

## Decision

**Corrected Recovery API upload PASS (inactive only). Production migration, normal REV.2 deployment, traffic activation, relay/CAPI activation, and live message remain NO-GO / NOT AUTHORIZED under Task030. Do not request the consolidated production cutover authorization until the blocked actionability and release gates below are closed.**

The only external mutation was the separately authorized upload of one API version. It did not deploy or assign traffic. The existing Admin Recovery version was verified and reused without upload.

## Current Remote State

| Resource | Current state |
|---|---|
| Cloudflare identity | Existing authenticated profile `gisupp@gmail.com`; account `Get Free Seeds`, ID `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. Browser `list_pages` was the first browser operation. Wrangler `whoami` matched before upload. |
| API | `getfreeseeds-api-staging`, active `8e9c3192-7206-4342-ad54-b0730cbe6138` at100%. Corrected Recovery version `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` (#132, ETag `d40c4e5f9c331478e993047f9300ed4f71d34c42733e49146ea4c52c52be967d`) is Ready/unassigned. Old `0851c4bf-1d85-4e0e-9a08-f94ff660aa8d` remains stale and must not be used. The active `8e9c3192` predates Task029 complete-body R2 durability; production ingress is not yet protected by the correction. |
| Admin | `getfreeseeds-admin-staging`; existing Recovery `e377e637-c882-4e72-9999-b7e0e61214d6` (#125) is unchanged and reused. No Admin upload/deployment occurred. |
| Admin configured deployment | Latest deployment `c3675d8f-f2e5-4969-b54c-b7464f0ef8f9`: baseline `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1`100%, candidate `de0425d2-44b4-47ed-a276-c89eaa01c7cb`0%. Wrangler and the per-version assignment readback agree. |
| Admin request-share display | Dashboard's active-deployment traffic-share metric showed candidate6.4% / baseline93.6%; candidate current request rate was0 req/s. This is observed/request-share activity, not the configured split. Do not change routing to chase historical request share. |
| D1 | Canonical `getfreeseeds-staging`, ID `17b7e9f6-e08b-4bff-a756-10de30b49ab1`; production schema remains0048. One aggregate-only outbox/status query returned no identifiers/payloads and wrote zero rows. |
| Recovery flags | API/Admin Recovery Mode ON. API provider integration remains configured but all Recovery send paths are blocked; relay, CAPI, order-intent, V2 payment automation/reminders, utility templates, instant forms and test relay are OFF. `PAYMENT_CHOICE_RECOVERY_ENABLED=true` is configured, but scheduled/Queue processing is gated while Recovery is ON. Do not disable Recovery or resume that automation without separate approval and outbox reconciliation. Monthly service allowance remains disabled. |
| Access and URLs | API Production Worker URL remains ON for the webhook. Admin Production URL remains protected by its existing Access application. Worker-level Preview URLs are OFF on both Workers; do not visit version URLs. |
| Queue/Cron/DLQ | Existing API Cron (`* * * * *`); Queue `getfreeseeds-events-staging`, ID `7cf7cec60e0d4bd4a0a1e5af41f00dbd`, has API/Admin producers and API consumer; batch10/timeout5s/retries5. DLQ `getfreeseeds-events-staging-dlq`, ID `4e0ec3246cc048c8be71cc37ff48f0a7`. Recovery retry delay remains300 seconds. No redrive/configuration change. |
| RECEIPTS R2 | Existing `getfreeseeds-receipts-staging`, API binding only. Public development URL/custom domain disabled; object data-access logs disabled; no payload object expiration rule. No raw payload was opened. |

### Read-Only Production Outbox Snapshot

One aggregate-only read against canonical D1 was performed after upload; it selected only `kind`, `status`, and counts, with zero rows written and no identifiers or payload content returned. Snapshot: `CAPI_LEAD/PENDING=2540`; `CAPI_PURCHASE/DEAD_LETTER=2`; `WHATSAPP_PAYMENT_INSTRUCTIONS/PENDING=4`, `DEAD_LETTER=25`, `PERMANENT_FAILURE=12`, `SENT=298`; `WHATSAPP_PAYMENT_CHOICE_RECOVERY/SENT=926`; `WHATSAPP_CLEARER_RECEIPT/SENT=1`. A marker count query returned zero `recovery-payload:` markers, consistent with the corrected version being inactive. These are D1 outbox states, not Queue backlog or provider-delivery proof. Preserve each state; do not globally disable legitimate new orders, enable CAPI, drain DLQ, or blindly retry. The 4 pending payment-instruction jobs and all unknown/billing/financial state require authorized pre-resumption reconciliation. The 2,540 pending CAPI rows stay pending while CAPI is OFF. `PAYMENT_CHOICE_RECOVERY_ENABLED=true` must be treated as gated, not OFF.

Wrangler readback found Task028's recorded Queue/DLQ IDs did not match the current exact resource IDs above; Worker bindings resolve by canonical queue names and current configured producer/consumer names match. This is a registry-ID correction only. No Queue/DLQ was created, changed, purged, paused, or resumed.

## Artifact Identity And Upload Record

| Artifact | Local SHA-256 | Config SHA-256 | Remote identity |
|---|---|---|---|
| API Recovery `index.js` (1,375,496 bytes) | `48fa1babc4993fb49bb2fbec667ee11ae9c55ccfddf96ac890f5286bab437b84` | `1e8e9ee00cf77b486e845e92fbfdb88f8a66d7a7c2ea6c79f4cfa06514ea3f26` | `9dc3890b-c9a4-4a0a-a667-a6245aa65b82`; ETag is Cloudflare version metadata, not the SHA-256. |
| Admin Recovery `index.js` (1,424,122 bytes) | `fd429ca229280388b784f674ee3ad2af3459a115bf4f218a36784c36e5695fb2` | `e4c5f4b5561616dcade3d5583f7f23e771a75d99486b7bbbb9356e7e152fc026` | Existing unchanged `e377e637-c882-4e72-9999-b7e0e61214d6`; no new version. |

API Recovery was built from source commit `715a328` using Wrangler4.149.0 and `apps/api/wrangler.cutover-recovery-027.jsonc`, then uploaded once with strict binding validation and keep-vars. The command was `wrangler versions upload --config apps/api/wrangler.cutover-recovery-027.jsonc --keep-vars --strict --message "Task030 corrected API Recovery 715a328"`. Wrangler readback showed version132, state Ready, `has_preview=true`, exact production D1/R2/Queue bindings and Recovery flags. Dashboard readback showed no active assignment; API remained8e9c3192 at100%. The effective Worker Preview URLs switch is OFF, so `has_preview=true` metadata does not make the version URL reachable. No returned URL was opened or recorded.

The coordinated normal-mode API and Admin profiles were also dry-run locally (API upload size: 1,343.26 KiB; Admin: 1,390.74 KiB); neither was uploaded. They compile with `RECOVERY_MODE=false`; the API profile still has `PAYMENT_CHOICE_RECOVERY_ENABLED=true`, so that automation and its pending jobs must be specifically reviewed before a future resume. CAPI remains false. These dry-runs are build evidence only, not remote version IDs or deployment authorization.

Do not upload again. Do not deploy `0851c4bf`; it predates payload durability. `e377e637` remains the reusable Admin Recovery artifact. If any remote identity/config/version differs, stop before any future mutation.

## R2 Retention, Access, And Disposition

- The exact signed inbound raw body is stored only at `recovery-inbound/<sha256>.json` in the existing private RECEIPTS bucket. Webhook signature verification occurs before persistence; the archived bytes are read back, metadata-checked, and hashed before a success response. D1 stores the hash-only marker and event/accounting state, not raw body text.
- Access is limited to the existing API `RECEIPTS` binding and authorized Cloudflare account data custodians. Public development URL and custom domain are disabled. Worker logs, traces and issues are disabled; R2 data-access logging is disabled. Do not paste, download, echo, screenshot, log, or commit raw bodies, signatures, object URLs, customer identifiers, or secrets.
- There is no object expiration rule. Retain unresolved, disputed, billing-unknown, integrity-failed, expired-but-unresolved, or unreviewed envelopes indefinitely. Never equate Queue/DLQ 24-hour transport retention with recovery-payload retention.
- No automatic deletion is permitted. An object may be deleted only after a separate owner-authorized, ticketed disposition verifies the D1 marker, event/accounting/status and billing reconciliation, any financial/settlement holds, legal retention, and approved data-retention interval. Preserve the D1 hash/disposition marker. The restricted incident record must capture object-key hash, prior marker/outcome, approver, UTC timestamp, reason, and deletion readback; it must not contain payload content. If any evidence is unresolved, do not delete.
- If provider acceptance/expiry is unknown, hold the item and investigate the existing idempotency/status record; do not send or retry blindly. An event proven expired is marked non-actionable with evidence but remains archived until separately authorized deletion.

## Recovery Safeguard Results

| Safeguard | Result | Evidence/boundary |
|---|---|---|
| Private R2 durability before acknowledgment | PASS | Focused tests exercise archive, readback, SHA/metadata validation and no premature success. |
| Body/signature integrity | PASS | Signed synthetic webhook accepted; invalid signature rejected; raw bytes rehashed. |
| Store failure and retry | PASS | R2 write failure returns503; marker remains pending; later provider retry stores idempotently. |
| Duplicate/replay protection | PASS | Provider IDs and content-addressed marker prevent duplicate accounting/order effects in covered Recovery cases. |
| More than100 queued envelopes | PASS | Synthetic101-envelope batch drains100 then1 on the next scheduled tick. |
| Status/billing callback reconciliation | PASS (synthetic) | Mixed message/status envelopes are reconciled after schema0052; no live status or payment data was read. |
| Interrupted storage/replay recovery | PASS (bounded synthetic) | Failed storage and subsequent retry are covered; idempotent database writes and retained R2 object allow restart. |
| No sends while Recovery is ON | PASS | Recovery-path tests assert no provider send/fetch and no Queue send for outbound work. |
| Unresolved/expired disposition | PASS (policy/config) | No object-expiration rule exists; documented hold/no-blind-retry/owner-authorized deletion policy above. No payload was deleted. |
| Pending eligible messages actionable after Recovery resumes | **FAIL / BLOCKED** | Current implementation records `SUPPRESSED_RECOVERY_MODE`; its scheduled Recovery replay reconciles/accounting only. Existing test explicitly asserts a replay after Recovery is disabled remains suppressed. There is no authenticated operator review/replay action or normal-mode resumption handler. The R2 copy is durable but is not itself an actionable lead workflow. Do not disable Recovery or claim 100% eligible response until an approved, tested disposition exists. |
| Outbox/payment/CAPI safe resumption | **BLOCKED** | The aggregate outbox snapshot contains pending CAPI and payment instructions plus dead-letter/permanent-failure states; delivery status and eventual handling are not verified. Keep CAPI OFF, preserve rows and holds, and require separately authorized reconciliation before resuming Queue consumers/scheduled automation. |

The actionability gap is not repaired by this documentation or upload. A safe remediation requires a separately accepted design choice: an operator-reviewed no-send held queue, or a bounded normal-mode replay that revalidates current free eligibility/referral/window and never retries unknown acceptance. Do not implement automatic replay or claim historical messages were answered without that behavior and synthetic coverage.

## Task028–030 Requirement Reconciliation

| Task / requirement | Status | Result |
|---|---|---|
| Task028 canonical bindings, Worker identity, Access, Queue/Cron/DLQ | PASS (ID corrected) | Canonical Worker/D1/R2/Queue names and bindings match; current exact Queue/DLQ IDs supersede erroneous Task028 registry IDs. No resource created/rebound. |
| Task028 Admin assignment vs request-share | PASS (reconciled) | Wrangler latest assignment and per-version readback are100/0. Dashboard 6.4/93.6 is observed traffic share, not configured assignment; current candidate request rate0. Current routing preserved. |
| Task028 effective preview containment | PASS | New API metadata has_preview=true, but API and Admin Worker-level Preview URLs are OFF. Admin Access remains; no preview URL was opened. |
| Task029 R2-before-ACK payload durability and hash-only D1 marker | PASS (local implementation) | Full/focused synthetic tests pass and corrected artifact is remotely uploaded inactive; production deployment remains blocked below. |
| Task029 production ingress uses corrected durability | BLOCKED | Corrected version is uploaded but inactive; current active API `8e9c3192` predates the repair. No `recovery-payload:` marker was present in the aggregate D1 read. |
| Task029 recovery reconciliation and no-send behavior | PASS | Capped100 per tick and no send in Recovery Mode. |
| Task030 single corrected API Recovery upload | PASS | `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` Ready/unassigned; no deployment/traffic mutation. |
| Task030 Admin Recovery compatibility | PASS | `e377e637` remains unchanged; local bundle SHA matches the recorded Task027 Admin artifact; reuse it. |
| Task030 R2 access/retention/deletion policy | PASS | Private access and no expiry verified; explicit hold and authorized deletion procedure documented. |
| Task030 pending eligible lead actionability after resumption | FAIL / BLOCKED | No post-Recovery action path. This is a hard launch/cutover blocker, not a reason to auto-send. |
| Task030 existing outbox/automation disposition | BLOCKED | Pending/dead-letter states exist; `PAYMENT_CHOICE_RECOVERY_ENABLED=true` is gated by Recovery Mode. Do not enable CAPI, payment-choice automation, or Queue retries without specific approval and reconciliation. |
| Task030 financial/COD preservation | PASS (preservation only) | Both historical PAID/APPROVED conflicts remain individually held; all six COD holds, COD Rs.125, payment history and billing pauses are untouched. No row IDs/amounts or customer records read. |
| Task030 postal automation / FIN-MO-002 | BLOCKED / DEFERRED | No independent postal automation or FIN-MO-002 work performed as directed. Confirm each is nonmandatory for the exact launch before consolidated authorization; preserve all policy and settlement requirements. |
| Task030 live CTWA acceptance | BLOCKED / NOT RUN | Existing private recipient and10-attempt/30-minute bound remain. Attempts0/10; timer not started; no greeting/mobile message, referral, acceptance/delivery/pricing/expiry or EN/UR live evidence. No paid fallback, retry, callback, campaign, number/name/token change. |
| Task030 no production migration/deploy/traffic | PASS (constraint honored) | No D1 migration, Recovery deployment, normal API/Admin deploy, traffic assignment, Recovery disablement, or live send. |
| Task030 consolidated production cutover authorization | BLOCKED / NOT REQUESTED | Actionability, active durability deployment, outbox reconciliation, financial and live acceptance gates are not all closed. Do not request cutover authorization until they pass. |

## Final Cutover Runbook

**The following sequence is a future runbook only. Each production write requires one fresh consolidated owner authorization naming exact resources, versions, migrations, backup, test and stop conditions. Task030 authorization did not cover any item below.**

### 1. Resource And Identity Preflight

1. Call Chrome DevTools `list_pages` first and use only the already-authenticated `gisupp@gmail.com` profile. In Cloudflare UI verify `Get Free Seeds` account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; run `wrangler whoami` and require the same account/user before every remote mutation. Stop on any account mismatch.
2. Read back API/Admin current active deployment IDs, configured percentages, canonical D1/R2/Queue/DLQ/Cron bindings, Recovery flags, Provider/relay/CAPI/automation flags, Access policy and both Preview URL switches. Do not infer assignment from request-share or historical version metrics. Require Admin Access and API production webhook route unchanged.
3. Verify D1 `getfreeseeds-staging` / `17b7e9f6-e08b-4bff-a756-10de30b49ab1`, production schema0048, migration checksums below, Queue/consumer/DLQ status, Cron presence and existing holds. Reconcile D1 outbox states against Queue/provider results using aggregate and restricted evidence only; explicitly resolve pending payment instructions, CAPI hold and unknown acceptance. Stop on unresolved actionability, active financial writes, backlog not accounted, missing/hash-invalid R2 object, Access/preview drift, changed routing, provider/billing incident, or target mismatch.

Read-only deployment commands (do not add `--yes`):

```powershell
node node_modules/wrangler/bin/wrangler.js whoami
node node_modules/wrangler/bin/wrangler.js deployments list --name getfreeseeds-api-staging --config apps/api/wrangler.cutover-recovery-027.jsonc --json
node node_modules/wrangler/bin/wrangler.js deployments list --name getfreeseeds-admin-staging --config apps/admin/wrangler.cutover-recovery-027.jsonc --json
node node_modules/wrangler/bin/wrangler.js queues info getfreeseeds-events-staging --config apps/api/wrangler.cutover-recovery-027.jsonc
node node_modules/wrangler/bin/wrangler.js queues consumer list getfreeseeds-events-staging --config apps/api/wrangler.cutover-recovery-027.jsonc
node node_modules/wrangler/bin/wrangler.js queues info getfreeseeds-events-staging-dlq --config apps/api/wrangler.cutover-recovery-027.jsonc
```

`queues info` verifies queue identity/producers/consumers, not backlog depth. Before cutover, read Queue and DLQ backlog/age metrics in the authenticated dashboard and reconcile them with aggregate D1 outbox states; never include individual message bodies in evidence.

### 2. Enter Recovery And Confirm Intake

After consolidated authorization and identity recheck, deploy the Recovery versions at100% using version IDs, not `wrangler rollback`. API version `9dc3890b-c9a4-4a0a-a667-a6245aa65b82`; Admin version `e377e637-c882-4e72-9999-b7e0e61214d6`.

```powershell
node node_modules/wrangler/bin/wrangler.js versions deploy 9dc3890b-c9a4-4a0a-a667-a6245aa65b82@100% --name getfreeseeds-api-staging --config apps/api/wrangler.cutover-recovery-027.jsonc
node node_modules/wrangler/bin/wrangler.js versions deploy e377e637-c882-4e72-9999-b7e0e61214d6@100% --name getfreeseeds-admin-staging --config apps/admin/wrangler.cutover-recovery-027.jsonc
```

Verify authenticated runtime, Admin write denial, API signature checks, R2 durability/readback, Recovery ON, no provider sends, no relay/CAPI/order-intent activity, exact bindings and unchanged Admin Access. Verify Queue/Cron/DLQ continues; do not pause or redrive transport. The payment-choice recovery flag is configured true but remains gated by Recovery; do not resume it or existing payment-instruction outbox work until separately approved/reconciled. Do not deploy stale API Recovery `0851c4bf`.

### 3. Fresh Encrypted Backup

Immediately before migration, verify account and D1 identity again, create a fresh encrypted production backup with the existing private helper, verify ciphertext SHA-256/size and DPAPI plus recovery-key readability, and retain zero plaintext export files. Recreate/verify the Time Travel recovery reference within30 minutes of migration start. The old fep-003 artifact is rehearsal evidence, not the fresh production backup. Do not overwrite any prior artifact.

```powershell
node scripts/run-gfs-d1-encrypted-backup.mjs
```

Enter the recovery passphrase only in the helper's hidden local prompt; never pass it on the command line or put it in process/environment logs. Stop unless exact source/target identity, storage ACL/encryption/capacity, artifact checksum and restore readability all pass.

### 4. Apply Forward-Only Migrations

Do not use `wrangler d1 migrations apply`: the native migration ledger is empty and can replay unrelated historical files. After backup acceptance, require a protected write window and no concurrent financial changes. Verify local SQL file hashes exactly:

| File | SHA-256 |
|---|---|
| `migrations/0049_cod_mo_global_reference_claims.sql` | `01fd20cb7294c9401efa3773f5ecb05f4373972969c86de74493e546df34fec6` |
| `migrations/0050_order_confirmation_intents.sql` | `d3aad32271a7988fd44d34fc36e03486c68d4551237dc68c696bb3bafba4e5b4` |
| `migrations/0051_order_confirmation_intent_state_guards.sql` | `900c4410796cb0de20da568088a7563f670be758454f129d38fd28207606a47a` |
| `migrations/0052_whatsapp_lead_accounting_and_billing_incidents.sql` | `2e5f1460f5c65c64668ea9f1473cb0611c571db3cf23d62bc9756b0b2c7931d0` |

Run each exact file separately; read back its schema and integrity/financial acceptance before starting the next. The sample below is intentionally an execution template: do not run in Task030 or without the separate consolidated authorization.

```powershell
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0049_cod_mo_global_reference_claims.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0050_order_confirmation_intents.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0051_order_confirmation_intent_state_guards.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0052_whatsapp_lead_accounting_and_billing_incidents.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
```

After each file, reverify dashboard/CLI account identity and use read-only checks before the next write. These exact integrity/catalog reads do not expose row/customer data:

```powershell
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --command "SELECT version FROM cod_schema_migrations WHERE version IN ('0049','0051','0052') ORDER BY version" --config apps/api/wrangler.cutover-recovery-027.jsonc --json
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('cod_mo_reference_claims','order_confirmation_intents','order_confirmation_intent_preferences','whatsapp_lead_accounting','whatsapp_lead_responses','whatsapp_billing_incidents','whatsapp_send_blocks','whatsapp_system_send_pauses') ORDER BY name" --config apps/api/wrangler.cutover-recovery-027.jsonc --json
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --command "PRAGMA quick_check" --config apps/api/wrangler.cutover-recovery-027.jsonc --json
node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --command "PRAGMA foreign_key_check" --config apps/api/wrangler.cutover-recovery-027.jsonc --json
```

Require the exact intended object/marker delta after each migration, targeted duplicate/claim invariants, aggregate counts, unchanged financial/hold fingerprints, `quick_check`=`ok`, and empty `foreign_key_check`. `0050` is byte-identical to accepted source and intentionally has no custom marker. Stop at the first mismatch; never reverse0049, fabricate markers, restore over newer writes, or lower schema.

### 5. Coordinated REV.2 Deployment And Runtime Acceptance

Only after all migration checks pass, prepare normal-mode API/Admin versions from one reviewed source commit and compatible config. Keep Recovery versions available. Record exact artifact/config SHA-256, full remote version IDs, bindings, flags, Access, request weights and `has_preview` metadata; verify Worker-level Preview URLs remain OFF. Do not turn Recovery off during initial verification.

Under the same separately authorized window, deploy the coordinated API/Admin versions to the expressly approved weights, preserve API route, preserve the verified Admin assignment unless the authorization names a change, and verify authenticated runtime through existing Access. Keep provider sends, relay, CAPI, order-intent and V2 payment automations/reminders, and monthly allowance disabled until each is specifically approved. `PAYMENT_CHOICE_RECOVERY_ENABLED` must be reviewed explicitly; before any resumption reconcile all related outbox/status rows and never redrive unknown acceptance. Verify webhook R2 archiving, Queue producer/consumer, 1-minute Cron, consumer retries5/DLQ, and billing-pauses remain effective.

### 6. Controlled CTWA Acceptance

Only after every remote gate passes and under separate named authorization, reuse the already approved private contact and scope of at most10 attempts in30 minutes. First verify recipient isolation, true free opening eligibility, actual CTWA referral evidence, accepted and delivered provider status, exact pricing/free classification, provider expiry evidence, and EN/UR rendering. Only then may the authorized owner perform the first greeting. Record attempt/time/provider outcome in the restricted evidence record, never raw payload or contact data in Git. No paid fallback; no retry if provider acceptance is unknown; stop on any billable classification, missing referral, mismatched recipient, 4xx/5xx, duplicate, pricing/expiry uncertainty, rendering issue or changed target. A 30-minute test does not establish seven-day delivery.

### 7. Resume And Reconcile

Do not disable Recovery until the post-resumption actionability gap is explicitly resolved and tested. After an approved acceptance only, resume only the automation specifically listed in authorization. Reconcile all retained envelope hashes/markers, provider statuses, accounting, order-intent/TID/COD holds, unknown acceptance, billing incidents, Queue retries/DLQ and every actionable eligible lead. Require no silent loss and no unresolved outbound acceptance. Preserve the 2,540 pending CAPI leads and 2 dead-letter CAPI purchase jobs while CAPI remains OFF; preserve 4 pending/25 dead-letter/12 permanent-failure/298 sent payment-instruction rows and 926 sent payment-choice recovery rows until authorized disposition. Preserve the two historical PAID/APPROVED conflicts individually held, six COD holds, COD Rs.125, payment history, billing pauses, O01-O23, REV.2, FIN-MO-002, postal requirements, CAPI OFF and Access. No Meta Business Agent, new number, registration/name/token/callback/campaign change, Hoja connection, Label Printer or standalone MO Printing change.

## Stop Conditions And Recovery

Stop immediately and keep/re-enter Recovery only under separate authorization if a 5xx/non-ack, missing or invalid R2 payload, unaccounted inbound, schema/checksum mismatch, financial fingerprint or held-row change, billing pause, unknown/billable send, unexpected route/weight, preview URL enabled, Access failure, Queue/DLQ error, or API/Admin binding/version mismatch appears. Preserve all event evidence; do not blindly retry, delete, downgrade D1, reverse0049, or restore over post-backup writes.

After any normal deployment failure, restore only the compatible Recovery versions by exact ID at100% (with identity verification and explicit authorization): API `9dc3890b-c9a4-4a0a-a667-a6245aa65b82`, Admin `e377e637-c882-4e72-9999-b7e0e61214d6`. Never use V1, the stale `0851c4bf`, unknown historical Admin versions, or `wrangler rollback` as a fallback. Retain the highest successful D1 schema and all evidence.

## Validation And Protection

- Focused recovery/billing/free-eligibility:187 passed,1 skipped.
- Full Vitest:558 passed,1 skipped (46 files).
- Node safety set rerun:52/52; the earlier63/63 is retained as historical evidence, not claimed as rerun.
- TypeScript, ESLint, API/Admin Recovery dry-runs: PASS.
- API/Admin normal REV.2 profiles dry-run: PASS, not uploaded; API uses `RECOVERY_MODE=false` and keeps `PAYMENT_CHOICE_RECOVERY_ENABLED=true`, so it remains behind explicit resumption/outbox authorization.
- Production and full dependency audits:0 findings each.
- Label Printer manifest final recheck:923 identical,0 changed,0 missing.
- No source-code change was made in Task030; the one remote version upload is inactive. A single aggregate-only production D1 read returned outbox kind/status counts and zero recovery-payload markers; no row identifiers/payloads were read and no rows were written. No production migration, Worker deployment, route/traffic change, real customer payload read, financial write, or message occurred.

## S0-S9 Status

This is gate completion, not engineering-effort estimation.

| Stage | Complete | Remaining | State |
|---|---:|---:|---|
| S0 | 80% | 20% | Cutover package/identity/resource/recovery gates improved; actionability and release authorization remain. |
| S1 | 100% | 0% | Source integration and local Recovery durability acceptance. |
| S2 | 0% | 100% | Production migration/release not authorized; production remains0048. |
| S3 | 100% | 0% | Local tests/build/dry-runs and inactive API Recovery upload. |
| S4-S9 | 0% | 100% | Live eligibility/delivery, runtime transition, reconciliation and launch exits not performed. |

Accepted stage exits remain2/10 (20% complete,80% remaining); live CTWA attempts remain0/10 and the30-minute timer has not started.
