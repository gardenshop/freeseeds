# Rule history kept only in the main working copy of rules.md (copied 2026-12-20, GFS-WEB-024)

Historical entries. They remain binding where they restrict an action and nothing newer supersedes them.

## GFS-COD-MO-10 final Admin MO release (2026-11-05 PKT)

- Authorized deployment `bbe4c470-e331-4c7e-9ac9-525c266c52c3` promoted immutable Admin version `92c81e60-3ec3-40b6-b912-ea81f94ee8af` to100% after final account/binding/security preflight. Cloudflare reported no non-versioned settings synchronization. API remains `b426ba47`100% / `d683ec45`0%.
- Fifteen-minute fail-closed monitoring passed: repeated authenticated Orders/Conversations GETs were200, API health remained ready/WhatsApp enabled, and refreshed metrics show candidate invocations5→41 with zero candidate errors. Aggregate request p50/p90/p99 remained254/355/486ms; candidate average CPU was2.11ms.
- Released Admin retains named `COD_REFERENCE_HMAC_KEY`, D1/R2/Queue bindings, Access identity/CSRF protection and MO confirmation/exact-amount/eligible-state gates. Live UI/assets expose MO Received with exact amount. No real MO/PAID action was attempted; settlement acceptance remains separately INCONCLUSIVE.
- Read-only D1 verification found zero MO receipts, migration0047 once, three enabled Advance methods and COD PKR125 with zero verification writes. Recovery remains ON; CAPI remains OFF. No API, Meta, D1 migration/restore, secret, customer-message or payment-configuration mutation occurred.
- Release is GO. Preserve rollback readiness: restore Admin `e8c96c96`100% / `92c81e60`0% only on a verified regression; never restore D1 automatically.

## GFS-COD-MO-09 bounded Admin 25% canary (2026-11-05 PKT)

- Admin-only deployment `ca322c04-2244-4ed0-b98f-987cd9aa6533` served baseline `e8c96c96`75% and immutable MO candidate `92c81e60`25% from `2026-11-04T20:40:34Z` to `20:43:20Z` (166 seconds). Mandatory rollback `da825e47-2358-4b63-a18c-ce7022582f37` restored baseline100%/candidate0%; no non-versioned settings synchronized.
- Official metrics increased candidate invocations3→5 and retained candidate errors0. Candidate override and normal authenticated GET navigation returned200 with MO UI/exact-amount code and complete assets. Dashboard latency remained stable (candidate average CPU2.41ms; overall request p50/p90/p99 253/355/487ms).
- API health stayed ready/WhatsApp enabled; Orders/Conversations reads stayed200. Read-only D1 retained 834 orders/payments,45 receipts,zero MO receipts,0047 once,Advance3/3 and COD PKR125, with zero verification writes. Recovery ON; CAPI OFF.
- This is a bounded technical canary PASS, not real payment acceptance: no live MO/PAID operation was submitted. Permanent promotion remains NO-GO pending new explicit authorization.

## GFS-COD-MO-08 bounded Admin 10% canary (2026-11-05 PKT)

- The sole authorized positive-traffic action was Admin baseline `e8c96c96`90% / immutable MO candidate `92c81e60`10%. It ran 73 seconds (`2026-11-04T20:25:15Z` to `20:26:27Z`), then mandatory rollback restored baseline100%/candidate0%.
- Official version metrics recorded candidate invocations1→3 with zero candidate errors; the two new candidate requests were bounded GET-only Admin checks. API/WhatsApp health, normal Admin reads and read-only D1 aggregates remained healthy; verification wrote zero D1 rows.
- Server-side Access identity, CSRF, HMAC, confirmation, exact-amount and COD-state checks remain effective. No real MO/PAID, customer, WhatsApp, API, D1 restore, Meta or CAPI mutation occurred; recovery remains ON and CAPI OFF.
- Permanent promotion is **NO-GO**. Any repeat or promotion requires fresh owner authorization, version-specific monitoring and the same rollback target.

## GFS-COD-MO-07 Admin MO 0% attachment (2026-11-05 PKT)

- Authorized Admin-only deployment `872f0a53-d9e1-4daa-b441-caf599c74d0a` replaces only inactive `e44703c3` with MO candidate `92c81e60-3ec3-40b6-b912-ea81f94ee8af` at exactly 0%; baseline `e8c96c96` remains exactly 100%. No non-versioned settings were synced.
- Candidate HMAC/configuration fingerprint remains `D6189C…E5E7`: named HMAC, D1/R2/Queue and runtime variables are retained. API remains `b426ba47`100% / `d683ec45`0%, with recovery ON and CAPI OFF.
- Header-scoped GET-only override was proven to select candidate code: baseline Orders HTML has no `MO Received`; candidate has the MO button, required Pakistan Post number and exact-amount confirmation. No order/payment/customer request was submitted.
- Fresh baseline Orders/Conversations and API health pass; WhatsApp remains enabled. Preserve Advance 3/3, COD PKR125, QR/beneficiaries, recovery, D1/R2/Queue/DLQ/Cron/webhooks, Meta/phone isolation and the WhatsApp lock. Do not send positive candidate traffic.
- The only next release authorization is a separately approved bounded positive-traffic Admin canary with an explicit rollback plan; no API, D1, CAPI, Meta or payment action is included.

## GFS-COD-MO-06 Admin MO candidate preparation (2026-11-05 PKT)

- One immutable, nondeploying Admin candidate was uploaded from tested PR11 source `48659993ce713978a3202b19265a6a6938922636`: `92c81e60-3ec3-40b6-b912-ea81f94ee8af`, tag `gfs-cod-mo-06-4865999`. Do not attach, deploy, promote, or split traffic to it without separate authorization.
- Candidate configuration fingerprint exactly matches the HMAC-bearing inactive version: `COD_REFERENCE_HMAC_KEY` is retained by name with existing D1/R2/Queue bindings and all runtime variables. Its value was not read, copied, or regenerated. Candidate is absent from deployments; live Admin remains `e8c96c96`100% / `e44703c3`0% and API remains `b426ba47`100% / `d683ec45`0%.
- Local focused MO/guided acceptance passed 131/131 runnable tests (one retired assertion skipped); full suite 378 passed/1 skipped, build and lint PASS. A header-scoped authenticated candidate preview passed protected Orders/Conversations reads, then the override was cleared.
- Preserve WhatsApp, three Advance methods, COD PKR125, QR/beneficiaries, +15/+210 recovery, D1/R2/Queue/DLQ/Cron/webhooks, Meta isolation and CAPI OFF. The next action is separate authorization to attach the already validated candidate at controlled 0% traffic; no promotion is authorized.

## GFS-COD-MO-05 controlled D1 migration and Admin HMAC preparation (2026-11-05 PKT)

- Authorized execution applied only `migrations/0047_cod_pakistan_post_mo.sql` to the verified Get Free Seeds D1 `getfreeseeds-staging` through targeted Cloudflare remote-file execution. The post-apply marker is exactly one; `cod_mo_receipts` is empty, its HMAC uniqueness and immutable update/delete guards exist, and the eight retained historical COD/payment guards remain present.
- A current D1 Time Travel bookmark was recorded before the write. Do not restore it automatically: a restore could discard new live orders. Recovery remains available; restore requires a separate incident authorization.
- Admin `COD_REFERENCE_HMAC_KEY` was generated in process memory and bound only to nondeployed Admin version `05dedc81-7386-4289-82d1-15f7831bb4b7` (tag `gfs-cod-mo-05-hmac`). Its value was never displayed, stored, or inspected. The active Admin routing remains `e8c96c96` 100% / `e44703c3` 0%; no `versions deploy` command is authorized.
- API remains `b426ba47` 100% / `d683ec45` 0%, CAPI OFF and recovery ON. Fresh API health reports WhatsApp enabled; fresh Admin Orders/Conversations reads pass. Advance remains 3/3 enabled and COD remains enabled at PKR125. Preserve the new-number WhatsApp lock and Hoja Seeds zero-connection rule.
- The only next authorization is creation and controlled validation of an Admin MO Received candidate that explicitly retains this HMAC binding; do not deploy the binding-only version, deploy API, change routing, activate CAPI, send customer messages, or alter orders/payments.

## GFS-COD-MO-04 final D1 verification (2026-11-05 PKT)

- Official Chrome DevTools MCP `list_pages` passed first. One same-browser Cloudflare Dashboard tab was opened because no Cloudflare tab was present; visible identity was the registered GFS owner account in Get Free Seeds account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. The Hoja-linked account was not opened. No authentication renewal or mutation occurred.
- Read-only D1 console verification found `getfreeseeds-staging` current schema with 831 orders, 831 payments, 45 receipt rows and 432 COD rows (431 `COD_PENDING`, 1 `DISPATCHED`). COD is enabled at PKR125; collection/remittance policy hashes are absent. Sidecar markers stop at `0043`; `cod_mo_receipts` and marker `0047` are absent. Existing COD triggers are present; no SQL write was run.
- D1 Time Travel is available for a 30-day window, with restore disabled until a target is selected. No bookmark was created and no restore was attempted. This is recovery availability, not a pre-write backup bookmark.
- Admin readback remains `e8c96c96`100% / `e44703c3`0%; `COD_REFERENCE_HMAC_KEY` is not present in the production Admin secret list. API remains `b426ba47`100% / `d683ec45`0%, with `META_CAPI_ENABLED=false` and recovery enabled. Do not deploy or apply 0047 until the separately authorized migration, secret-binding, candidate, rollback and readback gates pass.
- A new isolated in-memory probe applied all local migrations through 0046 plus 0047: the MO table, 20 COD triggers, marker `0047`, `PRAGMA quick_check=ok` and empty foreign-key check passed. Historical full-suite evidence remains 378 passed / 1 skipped; it was not repeated because source was unchanged.

## GFS-263 Simplified Checkout + Secure References (2026-10-27)

- New guided sessions show the itemized review and exactly `PAY_ADVANCE` / `PAY_COD` after valid contact; the old `PLACE_ORDER` callback remains accepted only for stale conversations.
- The first payment choice creates or recovers one provisional order through a stable checkout idempotency key. Advance goes directly to the existing three methods; COD goes to the existing itemized quote and final confirmation.
- COD fee remains excluded from Advance totals. COD never emits QR/receipt instructions, and unpaid orders remain unapproved. EN/UR, Back/edit, historical references, WhatsApp lock and Hoja Seeds zero-connection rule remain protected.
- No external mutation, migration, deployment, push, receipt acceptance, customer message or financial transition is valid without authenticated account identity, backup/integrity and rollback gates.

## GFS-262 Secure Order References (2026-10-27)

- New customer-visible references use `FS-XXXX-XXXX-XXXX`: 12 cryptographically secure Crockford Base32 characters. They must not encode date, sequence, customer data or the order UUID.
- Preserve historical `order_number` values exactly. New orders persist the private Karachi-day sequence and date separately; only authenticated Admin views may expose those fields. Customer/WhatsApp/API/QR/receipt/CAPI payloads expose only the public reference and immutable order UUID relationships.
- The `orders.order_number` unique constraint remains authoritative. Collision retries are bounded and fail closed; do not bulk rewrite history, reset counters or make a public reference an authorization credential.
- `PUBLIC COD`, Advance Payment, the new-number WhatsApp lock and Hoja Seeds zero-connection rule remain unchanged. No live mutation, deployment, receipt verification or customer message is valid without the existing identity and protected-dashboard gates.

## GFS-ORDERFLOW-CUTOVER-EXECUTION-030

- Task030 uploaded API Recovery version `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` only; it is Ready and unassigned. Keep API `8e9c3192` at100%, Admin Recovery `e377e637` inactive, Admin's configured `3e4b7c26`100% / `de0425d2`0% assignment, and production schema0048 unchanged. Do not deploy, split traffic, migrate D1, or send under Task030.
- Before every Cloudflare mutation, verify and record the registered GFS owner account / Get Free Seeds / account `cb5066a6d71ecdee0bd7ed8aacb4d3c2` in the existing authorized Chrome profile and Wrangler. Never switch accounts. API Preview URLs and Admin Preview URLs must remain OFF; Admin Access and API's required production webhook URL remain unchanged. `has_preview=true` metadata is not proof that a preview URL is enabled.
- Recovery raw signed payloads may exist only in the existing private `RECEIPTS` R2 bucket under their SHA-256 keys. Public access, custom domains, version URLs, logs, traces, screenshots, Git and documentation must not expose payload bodies or URLs. Restrict object access to the existing API binding and authorized data custodians. No automatic object expiration is configured; retain unresolved, expired, billing-unknown, or unreconciled evidence indefinitely.
- Delete an R2 object only under a separately approved, ticketed disposition after verifying its D1 marker, all provider/billing/accounting reconciliation, financial holds, policy retention obligations, and owner approval. Record the key hash, prior marker/outcome, approver, UTC time, reason, and deletion readback in the restricted incident record; preserve the D1 disposition marker. Never auto-delete unresolved evidence or blindly replay an unknown-acceptance event.
- Task030 found an open behavioral gate: Recovery-suppressed inbound messages are retained/accounted, but normal-mode resumption does not automatically reprocess them. Do not claim they are actionable after resumption or disable Recovery until an approved, tested free-only resumption/review disposition exists. No paid fallback or automatic retry on unknown acceptance.
- Active API `8e9c3192` predates Task029 complete-body durability; corrected API version `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` is uploaded but remains inactive by Task030 authorization. The aggregate-only D1 read showed no `recovery-payload:` markers. Never represent production intake as fixed until the exact version is separately authorized and deployed.
- `PAYMENT_CHOICE_RECOVERY_ENABLED=true` remains gated by `RECOVERY_MODE=true`. Preserve aggregate outbox state: pending CAPI/payment instructions and dead-letter/permanent-failure records are not permission to activate or redrive. Keep CAPI OFF; reconcile statuses, billing and unknown acceptance with restricted evidence before any authorized resumption.
- Production remains NO-GO pending that actionability disposition, separately authorized fresh backup/migration/deploy/cutover, held financial cases, compatible normal REV.2 API/Admin, and live acceptance. Preserve the current route, both historical financial conflicts, six held COD records, postal/FIN-MO-002 scope, new-number lock, Hoja Seeds isolation, Label Printer, and standalone MO Printing.
