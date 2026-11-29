# GFS-ORDERFLOW-LIVE-ACCEPTANCE-009

## Scope And Safety

Workspace `D:\free seeds\gfs-order-001-rev2`; repository `gardenshop/freeseeds`; branch `codex/gfs-order-001-rev2`; baseline `b709357418267a911c885e13d0f81deaa7b63520`. Cloudflare account is the Get Free Seeds account verified in authorized Chrome DevTools MCP and Wrangler. Scope is Free Seeds only. Preserve the new-number lock, Hoja Seeds zero-connection rule, Label Printer, standalone MO Printing, O01-O23/REV.2, FIN-MO-002, postal integration, permanent lead/free-only/no-Meta-Agent rules, payments, COD Rs.125, financial atomicity, historical holds, six held COD records, EN/UR, CAPI OFF and all unrelated dirty files.

No production D1 migration/restore, Worker deployment, route/callback change, campaign, relay, message or billing change occurred in this task. The two Worker deployments were isolated candidate versions behind Access. `getfreeseeds-v2-restore-check` was not reset. Live test-contact authorization (up to10 attempts/30 minutes) is not exercised until Meta registration and token gates pass. Seven-day behavior is not inferred from a 30-minute test.

## Recovery Lock (PASS)

The backup/restore/migration evidence from BACKUP-EXECUTE-008 is locked; do not repeat export/restore:

- Encrypted backup 245,862,619 bytes; SHA-256 `8f76e7beacc27404cf3154099290b075b0a1e87710c0859fa9577fd7d2a06f46`; recovery-key/DPAPI verification PASS; no plaintext backup or SQL file.
- Exact isolated target `getfreeseeds-v2-restore-fep-002`; final acceptance62 tables/530,408 aggregate rows, matching schema and financial fingerprints, `quick_check=ok`, FK violations0.
- Isolated migrations0049 -> unchanged0050 ->0051 ->0052 PASS, checksums verified. Production remains at0048 and unchanged.
- Details: [BACKUP-EXECUTE-008](GFS_ORDERFLOW_BACKUP_EXECUTE_008.md).

## Meta Status And Support Request

Official Chrome DevTools MCP `list_pages` was called before inspection. Read-only authenticated checks show the expected Get Free Seeds WABA/phone context. Graph v26 Admin-token context reports WABA subscribed, scopes `whatsapp_business_management` and `whatsapp_business_messaging` granted, registration `EXPIRED`, active name `DECLINED`, quality `GREEN`. WhatsApp Manager reports Connected/High and the alternate display name `Free Seeds In Pakistan` is In Review. Do not edit/resubmit this name. An earlier owner-authorized `request_code` action returned HTTP400; it did not issue an OTP and its old sanitizer discarded the error details. No SMS retry, WABA resubscription, number change, OTP/PIN use or Business Agent activation occurred.

The requested Creeper Seeds Ad Account ID `1198439777611633` was already selectable under the same Garden Shop business portfolio (`568026370701542`) and is already present in Ads Manager. Business Support Home was opened in that account context. No asset was added, claimed, transferred, or granted additional access. Meta Support Inbox and Business Support Home are official Meta surfaces, but read-only inspection found no new-case/contact form in the Support Inbox. After explicit owner approval, the prepared text below was sent once to the official Meta AI Business Assistant. It acknowledged the request but reported that a live agent was not available and supplied self-service routing guidance. **No human support case/reference number was created or returned.** No follow-up was sent. The assistant says BSP-originated numbers route to the BSP and direct Cloud API cases to WhatsApp Manager/Business Settings; the original number onboarding channel remains unknown and requires owner clarification before escalation. If “Add account” meant permanently linking/claiming the already-present account rather than selecting it as the support context, that would be a separate ownership/access mutation; none was made.

Exact support message sent once with approval (no phone number/token/PIN/OTP/customer data):

> This request is submitted from the Creeper Seeds Ad Account context (ID1198439777611633) in the same Garden Shop portfolio. The affected asset is the existing Get Free Seeds WABA and phone selected separately in authenticated WhatsApp Manager. Graph API v26 Admin-token context reports registration EXPIRED, active name DECLINED, WABA subscribed, messaging/management permissions granted, and quality GREEN. WhatsApp Manager reports Connected/High. The alternate display name Free Seeds In Pakistan is already In Review and must not be changed or resubmitted. A prior owner-authorized request_code returned HTTP400; no OTP was issued or entered, and the previous diagnostic discarded its error details. Please confirm the actual registration state, the supported recovery sequence for this existing number, whether display-name review affects registration, and the required production API-token permissions. Do not register another number, retry SMS, resubscribe the WABA, change the name, or activate Business Agent. We can provide exact WABA/phone identifiers in the authenticated case form; no token, PIN, OTP, phone number, or customer data is attached.

Support context selected: Creeper Seeds Ad Account ID `1198439777611633`, already in the same business portfolio. The affected WhatsApp asset is Get Free Seeds. Message delivery to Meta AI support is confirmed; human case reference is **BLOCKED/NOT CREATED**.

## Production API Token Diagnostic (PREPARED, NOT DEPLOYED)

Source inspection found no existing protected endpoint that verifies the **production API Worker secret**; the Admin `/meta-activation` response verifies only the Admin token context. Secret-name presence is not capability evidence. No token value was read.

Prepared local-only `GET /_internal/meta-capabilities` in `apps/api/src/index.ts`, using the shared read-only Graph status service. It checks API-token validity, exact configured WABA/phone ID matches, effective messaging/management grants, WABA app subscription, applicable registration/name/quality status and Graph version. Output contains only booleans, status enums and numeric error codes; no IDs, phone number, token, Graph message, customer data or request body. It performs Graph GETs only, has no D1/queue/send/messaging capability, rejects query strings, disables cache, requires a distinct 32+ character `META_DIAGNOSTIC_TOKEN`, and requires an explicit expiry within15 minutes. Missing, reused, wrong or expired credentials return404.

Synthetic route tests PASS, including auth, expiry, no secret reuse, redaction, GET-only Graph calls and WABA/phone identity matches. Owner separately authorized a temporary diagnostic deployment, but a protected production API subdomain read returned `workers_dev=true, previews_enabled=true`. A normal version upload could create a public preview of the whole production API Worker and its bindings. No production preview setting, secret, or Worker version was changed. Diagnostic deployment and actual API-token permission verification are **BLOCKED** until version previews are disabled or an equally protective method is approved. Do not expose the token in chat or shell history.

## Candidate Access And Runtime

Separate Cloudflare Zero Trust application `GFS Isolated Candidate Preview` (`81c76a39-6961-4a2e-9d75-918b24bf5821`) was created under the verified Get Free Seeds account. It covers exactly `getfreeseeds-api-wa-test` and `getfreeseeds-admin-wa-test` production/preview destinations and reuses the existing owner-only `Get Free Seeds Admin Operator` policy (`b3acdd4f-9767-4d28-a55d-0a8e771d476c`). The production Admin Access application was not changed.

- Current API candidate version `936b9ba4-66e1-4519-ab08-9d1ae1bc4152` and Admin candidate version `a959c57e-ea58-43d5-a061-ef8bed71438a` are at100% on their isolated Workers. Worker subdomains are enabled only behind the Access app; preview URLs are verified disabled. No custom route, Queue, R2, Cron or production binding was added.
- API/Admin candidates bind only to the isolated restored D1. `RECOVERY_MODE=true`; provider/test sends, payment/order automation, CAPI and relay OFF. Admin `ADMIN_EMAIL` matches the owner-only Access policy.
- Before/after version switching, the unauthenticated API and Admin browser contexts redirected to the Cloudflare Access/Google sign-in flow rather than displaying Worker content. Thus there is no anonymous data path. An authenticated owner session was not available to the automation browser. No data endpoint was called.
- Deployed rollback/resumption exercise: API `936b...` -> prior uploaded candidate `94b1...` at100% -> `936b...` at100%; Admin `a959...` -> prior uploaded candidate `c742...` at100% -> `a959...` at100%. Wrangler deployment readbacks confirm each 100% version switch; Access host/preview settings remained unchanged. This proves version-control rollback/resumption, not business-data rollback or authenticated Worker response behavior.
- Local loopback-only Worker runtime (separate temp persistence, no remote D1/customer rows): API health reports `ISOLATED_WHATSAPP_RUNTIME`, `recoveryMode=true`, provider disabled; a synthetic confirmation POST returns503 `RECOVERY_MODE`; missing diagnostic secret returns404. Admin API rejects an unauthorized synthetic identity with403 and blocks synthetic confirmation with503 `RECOVERY_MODE_FULFILLMENT_PAUSED`. Temporary local dev servers were stopped. No candidate data endpoint or restored customer row was read; protected Meta account status was read-only and is recorded separately.
- Synthetic COD/financial tests verify the Rs.125 fee, totals, atomicity, holds, free-only eligibility, billing pauses and EN/UR; they are not remote business-row runtime checks.

Owner action required for authenticated preview checks: in local Chrome, open `https://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/health` and complete the Cloudflare Access/Google sign-in privately. The same Access app covers the Admin candidate at `https://getfreeseeds-admin-wa-test.get-free-seeds.workers.dev/`. Do not send passwords, OTPs or PINs here. After authentication, verify only API `/health`, Admin static home/health, and synthetic/blocked recovery endpoints; do not open customer/order endpoints.

## Tests And Gates

Final full validation after source changes: **538 Vitest passed,1 skipped (44 files)**; build/lint PASS; production dependency audit0 vulnerabilities; Node safety52/52; focused migration/recovery/meta diagnostic49/49; backup/restore/prompt/candidate safeguards12/12; protected Label Printer hashes923/923 identical. Synthetic migration/RECOVERY_MODE tests and full-suite rollback tests pass. No tests infer live-message coverage.

PASS: encrypted backup/restore/migrations; candidate Access policy and domain protection; workers.dev host protected; previews disabled; local synthetic health/recovery/auth; deployment version rollback/resumption; permanent send/billing/financial safeguards unchanged.

BLOCKED: production API-token capability read until production API version previews are disabled/protected and the private diagnostic token is provisioned; authenticated candidate responses until owner completes Google/Cloudflare Access sign-in; Meta request submission until authorization and an official case handoff are available. No live sends until Meta registration, API-token and recovery gates pass.

S0 remains80% complete/20% remaining (8/10 units). S1/S3 local units100%/0%. S2 and S4-S9 operational exits0%/100%. Overall accepted stage exits2/10 (20% complete/80% remaining). Launch decision **NO-GO**.
