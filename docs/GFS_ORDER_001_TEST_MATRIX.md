# GFS ORDERFLOW / GFS-ORDER-001 REV.2 Test Matrix

## GFS-ORDERFLOW-TASK034-URGENT-SERVICE-RECOVERY (2026-12-04)

| Gate | Result | Evidence / remaining gate |
|---|---|---|
| Exact D1 order/conversation reconciliation | PASS | Active2590+archived1; latest timestamps match Admin screenshots; canonical D1 binding in both Recovery versions. |
| Recovery ingress/backlog/no-send | PASS / PENDING0052 | 741 durable markers (372 payload/307 lead-class/5 media/57 status); new outbounds0; Queue backlog0; Cron success; D1 integrity OK. Unique pending contacts unavailable until0052. |
| Actual stale-order cause | PASS | Recovery Mode defers new conversation/order processing; inbound events continue and are not acknowledged as processed. Admin refresh/binding/webhook/absence hypotheses ruled out. |
| Admin Service Auth health | BLOCKED / owner step | `/health` app requires existing `GFS-Admin-Health-Monitor` Service Auth credential; no policy change. Owner hidden input required. |
| Non-extractive restore tests | PASS local | 32/32; OAuth extraction removed; API token prompt/target/unknown-outcome guards pass. Actual fep-004 restore blocked pending owner token. |
| Fresh backup and production migrations | BLOCKED / not run | Old artifact preserved; new retained inbound events justify one fresh non-overwriting export. No restore/migration/normal deploy/CTWA/outbox/send. |
| Recovery continuity decision | PASS / BOUNDED | Owner approved Recovery100% store-first/no-send through09:46:28Z; no automatic promotion. |

## GFS-ORDERFLOW-PRODUCTION-GATE-CLOSE-028 (2026-12-02)

| Requirement | Result | Evidence / remaining gate |
|---|---|---|
| Canonical resource mapping | PASS | Account, active API/Admin versions, D1/R2/Queue/DLQ/Cron, callback and Admin Access match owner confirmation/registry. |
| Corrected production/Recovery config | PASS | Focused config3/3; API/Admin dry-runs pass; exact resources, `preview_urls=false`, CAPI/relay/intent automation off. |
| API/Admin Recovery version uploads | PASS (inactive only) | Versions uploaded/read back; metadata has_preview=true, Worker-level Version URLs OFF on both, Production URLs ON, neither version assigned traffic. |
| Preview containment | PASS (routing gate only) | API/Admin Preview switches read OFF; do not access either version URL. |
| Admin Recovery upload | PASS (inactive only) | Admin version uploaded without deployment/split; existing Access remains. |
| Admin traffic attribution | BLOCKED for cutover | Wrangler deployment assignment is baseline100/candidate0; Dashboard request-share differs. No traffic mutation occurred. |
| Production migration/deployment/live send | NOT AUTHORIZED | No route change, D1 migration, Admin upload, CAPI/relay activation or send. |

## GFS-ORDERFLOW-REV2-CUTOVER-READY-027 (2026-12-02)

| Requirement | Result | Evidence / remaining gate |
|---|---|---|
| API/Admin integrated journeys: Advance/COD Rs.125/exact payable/atomicity | PASS | Full synthetic regression; no customer data/production D1 used. |
| TID/MO conflicts/concurrency/holds; six held COD; EN/UR | PASS (synthetic) | Main API/Admin tests; no held record was mutated. |
| INTENT-030, Pending, inbound durability/duplicates, Queue/DLQ | PASS | Full regression plus schema-stage Recovery Mode tests; event hashes deferred on schema0048, reconciled on full0052, status callbacks retry. |
| Free-only, billing pause, labels/tracking, Access/Recovery | PASS (local) | Full regression; CAPI/relay disabled in recovery profiles. Live provider behavior not asserted. |
| Recovery/rollback after0049 | PASS (synthetic) / BLOCKED (production) | Synthetic migration rollback and schema-stage Recovery tests pass; V1 fixture is not COD-compatible; no remote Recovery version exists yet. |
| Full API/Admin regression | PASS | Vitest553 passed,1 skipped across45 files. |
| Node safety, build, lint, dependency audits | PASS | Node63/63; TypeScript/build and lint pass; full and production audit0 vulnerabilities. |
| API/Admin release and Recovery artifacts | PASS (dry-run) | Hashes/config hashes listed in `GFS_ORDERFLOW_REV2_CUTOVER_READY_027.md`; zero uploads. |
| Production target binding/version compatibility | BLOCKED | `wrangler.production.jsonc` points at a different D1/Worker; active Admin source and new Version IDs unresolved. |
| Pending settlement and postal prerequisites | BLOCKED | Two PAID/APPROVED cases (one PACKING) await reconciliation; postal tariff/settlement/provider authorization remains open. |
| Live CTWA acceptance | BLOCKED | No live attempt; approved scope remains10 attempts/30 minutes, not started. |

## GFS-ORDERFLOW-REV2-CUTOVER-PREP-026 (2026-12-01)

| Requirement | Result | Evidence / remaining gate |
|---|---|---|
| Main Admin Recovery/financial quarantine | PASS | All non-read Admin methods return `ADMIN_RECOVERY_READ_ONLY`; Meta/Graph routes block before provider fetch. Normal mode unchanged. |
| Source integration | PASS | Main already contains TID, lead accounting, INTENT-030, pending reconciliation, free-only/WABA pause and queue/DLQ. API relay remains OFF; no duplicate overlay code. |
| Security dependencies | PASS | cross-spawn7.1.0, ws8.23.0, minimatch11.0.10, TypeScript-ESLint8.74.0; full and production audits0. |
| Fresh backup | PASS | Encrypted fep-003 artifact verified by SHA-256 and DPAPI/recovery key; 270,776,029 ciphertext bytes; plaintext files0. |
| Isolated restore | PASS | Restored only to fep-003; 51 source tables; schema/count/financial fingerprints, quick_check and FK checks pass. |
| Migration rehearsal | PASS | `0049`, unchanged `0050`, `0051`, `0052` applied only to fep-003; full-chain acceptance 62 tables, financial fingerprints unchanged, quick_check `ok`, FK violations0. |
| Production migration/cutover | NOT AUTHORIZED | No production D1 write/migration or Worker upload; release NO-GO. |

Fresh: focused Recovery/TID74/74, full Main544 passed/1 skipped, Node52/52, build/lint, full/production audits0, Admin/API dry-runs. Retained: Admin428/1 skipped, API334/334, task024 read-only canary. Protected hashes923/923.

## GFS-ORDERFLOW-RELEASE-CANARY-024 (2026-12-01)

| Requirement | Result | Evidence / limit |
|---|---|---|
| GISUPP / production Access | PASS | Existing profile identity and Worker Access policy matched Get Free Seeds/GISUPP; no Access setting changed. `/health` Service Auth path was not used. |
| Version-specific canary | PASS | Active deployment retained baseline `3e4b7c26`100%; candidate `de0425d2`0%. Requests sent only with the supported version-override header. Candidate-specific TID UI marker and version-row invocation metrics/0 errors confirm the owner canary. |
| Production Admin read routes | PASS | Version-pinned Orders UI plus Orders list/detail, pagination and payment/fulfillment filters returned HTTP200. No row values or customer data were recorded. |
| Canary mutation/provider isolation | PASS | In-page guard recorded GET-only same-origin requests,0 blocked writes,0 external requests. No financial/operational POST, Graph/provider call, D1 write, relay, CAPI or message. |
| Test input validation | PASS after correction | Three exploratory GET queries with unsupported page sizes/status returned400 validation; corrected valid filters returned200. No source defect or state change. |
| D1/migrations | PASS (no write) | No production D1 SQL write or migration ran. Schema remains0048; no0049-0052 dependency for TID. |
| Active source parity | BLOCKED/NOT CLAIMED | Known-source UI/route evidence matches documented Orders/COD-MO/label/tracking functions and adds TID guard; exact historical Admin binary remains unresolved. No repeat search. |
| Full promotion | BLOCKED / NOT AUTHORIZED | Candidate stays0%; baseline3e4b7c26 remains100%. No production route change or automatic promotion. |

Canary artifact `582F0400307709A5FA5BC7B89818A16B1DC2B07CC66C3F05EB196463D2527D39`; production config `9844D585EC5D51291A1454CBA86946B2CC44E45449959008024B05582204E05A`. Fresh source/tests were not run because no source/dependency change occurred in Task024; retain Admin428/1 skip, TID34/34, Recovery40/40, Access12/12, audits0, build/lint pass, Main544/1, API334, Node52 and hashes923 from Task023.

## GFS-ORDERFLOW-ADMIN-FINAL-ACCEPTANCE-023 (2026-12-01)

| Requirement | Result | Evidence |
|---|---|---|
| Kilo/profile identity | PASS | `list_pages` first; read-only profile matched GISUPP / Get Free Seeds / `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. |
| Isolated deployment | PASS | Existing Worker only; version `8393eedd-8f5e-4e6d-8800-b49a265d9c3b`,100%. D1 synthetic only; Recovery true; provider/CAPI/relay/reference false; no secrets/Queue/R2/production binding; previews disabled. |
| Authenticated health and Orders | PASS | `/health` HTTP200, `ISOLATED_ADMIN_SAFE_CANDIDATE`, `paymentConfigured=false`; `/orders` and `/api/orders` HTTP200, total2, both synthetic. |
| Recovery/unauthorized/provider/Graph rejection | PASS | Financial approval, cancel, payment-config and Meta Flow POSTs503 `ADMIN_RECOVERY_READ_ONLY`; disallowed GET503; Meta status503 disabled. Network shows no `graph.facebook.com` request. |
| D1 invariance | PASS | Pre/post aggregates match: marker/schema48, customer1/order2, other operational counts0; `changed_db=false`, `rows_written=0`. |
| TID normal-mode/API/browser fixture | PASS | Synthetic schema48 marker, `RECOVERY_MODE=false`; TID34/34 including exact acknowledgment, cancellation, idempotency/race/atomicity. Deployed Orders script fixture confirms exact conflict prompt/ack and suppresses approval on cancel; no real POST. |
| Admin regressions | PASS | Full428 passed/1 skipped; Recovery40/40; Access12/12; focused TID34/34. Build/lint pass. |
| Dependencies | PASS | `cross-spawn`7.1.0, TypeScript-ESLint resolved8.74.0, `minimatch`11.0.10; full and production audits0. |
| Artifact/config | PASS | Safe bundle SHA-256 `582F0400307709A5FA5BC7B89818A16B1DC2B07CC66C3F05EB196463D2527D39`; safe config `C57B12E1D524675B2328C7AC69F68A9FA7BB270EBB675E2CE8818BD906E3CE3E`. Production-named config `9844D585EC5D51291A1454CBA86946B2CC44E45449959008024B05582204E05A` was dry-run only.
| Protected resources | PASS | 923 hashes identical; no Label Printer, standalone MO Printing or Hoja mutation. |
| Production readiness | BLOCKED / NO-GO | Active Admin provenance/source hash unresolved. No production deployment/migration or canary performed. Rollback remains `3e4b7c26`. |

Retained task022 baselines Main544/1 skipped, API334/334 and Node52/52 were not rerun because changes were isolated to Admin tooling/tests.

## GFS-ORDERFLOW-MCP-AND-TID-CLOSE-022 (2026-12-01)

| Requirement | Result | Evidence / limit |
|---|---|---|
| Kilo MCP availability | PASS | Kilo `list_pages` succeeded first in the existing profile after diagnostic clients were stopped. |
| GISUPP/Cloudflare identity | PASS | Read-only profile page matched `gisupp@gmail.com`, Get Free Seeds and account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. |
| Authenticated candidate `/health`/`/orders` | BLOCKED | Candidate navigation returned `net::ERR_QUIC_PROTOCOL_ERROR`; reload remained `chrome-error://chromewebdata/`; no HTTP response/status or Access page. |
| Candidate Recovery/negative ops/D1 counts/flags | NOT RUN | Browser-dependent checks stopped at transport. No write, deployment, or external side effect. |
| Schema0048 TID: leading zeros/replay/same-provider duplicates | PASS (synthetic) | Focused `tests/cod-admin.test.ts`; migrations0027/0029 unique index, normalization, concurrent same-provider winner and hash-only audit. |
| Cross-provider warning/ack/race | PASS (synthetic) | Missing/wrong acknowledgment rejected; exact conflict acknowledgment accepted; cross-provider race rechecked within conditional approval batch. |
| Financial atomicity/evidence | PASS (synthetic) | Exact payable/method/receipt/credit checks retained; settlement-evidence audit failure rolls payment/order back; idempotent replay adds no second approval audit. |
| Admin full regression | PASS | 35 files;428 passed,1 skipped; focused Recovery40/40 and Access12/12. |
| Build/lint/production audit/dry-run | PASS | TypeScript build, ESLint, production `npm audit --omit=dev` reports0 vulnerabilities, strict safe-candidate Wrangler dry-run; no upload. |
| Full dependency audit | WARN (dev tree only) | `npm audit` reports7 development-tree advisories:6 moderate `minimatch` chain and1 critical Windows `cross-spawn` command-injection advisory. Production audit is0. No unrelated package changes were made. |
| Artifact/config hashes | PASS (local only) | Candidate bundle SHA-256 `582F0400307709A5FA5BC7B89818A16B1DC2B07CC66C3F05EB196463D2527D39` (1,333,764 bytes); config `C57B12E1D524675B2328C7AC69F68A9FA7BB270EBB675E2CE8818BD906E3CE3E`. |
| Protected Label Printer files | PASS | 923 identical,0 changed,0 missing. Main/API/Node baseline results are carried forward from task021; they were not rerun for this Admin-only change. |
| Publication/deployment | PASS / BLOCKED | Admin source/tests pushed to remote SHA `4fd164c23f6c6a3b25518f59b19de8b45fa50e45`; the new artifact is not deployed. Production remains unchanged. |

**Release: NO-GO.** Exact Admin provenance is unresolved; the existing candidate network path must be repaired before authenticated remote acceptance. No Service Auth or migration is warranted by the current QUIC transport error.

## ADMIN-PROVENANCE-014 (2026-11-30)

| Requirement | Result | Evidence |
|---|---|---|
| Cloudflare authenticated profile/API/Admin identity | PASS | GISUPP profile and Cloudflare account verified; API/Admin versions/bindings/triggers read-only. |
| Active Admin bundle provenance | BLOCKED | Official version GET100146; unpinned content module hash matches non-activebd242216/ae4a5cb, not active3e4b or pristine551c2ee. No local tag/workflow/manifest maps the upload. |
| Reproducible build comparison | PASS (comparison) / source match FAIL | Historical551c2ee lockfile/Wrangler4.149.0 build differs from unpinned cloud artifact. The latest ae4a5cb build matches the unpinned artifact, proving it is non-active. |
| Safe alternatives | BLOCKED for immediate relay | Active-bundle patch unavailable; known-source Admin canary/replacement requires separate authorization; Access-only blocking cannot guarantee all outbound paths. |
| Production action/live CTWA | BLOCKED | No deploy, credential/Access change or message; attempts0/10, no test window, provider/pricing/FEP/render evidence. |

Full test matrix/results, APIs, hashes and stop decision: [ADMIN-PROVENANCE-014](GFS_ORDERFLOW_ADMIN_PROVENANCE_014.md).

## RELAY-COMPATIBILITY-012 (2026-11-29)

| Requirement | Result | Evidence / limit |
|---|---|---|
| Production API exact-base relay build | PASS (local) | Branch `codex/gfs-relay-api-0048-012`, source base901f3f6, Hono4.13.16, no0052 table dependency, D1 schema fixture0048. |
| Mixed recipient isolation/ordinary response | PASS (local) | Test-only events are not stored in Production D1; mixed event ordinary recipient is processed/replied once; relay body contains only keyed synthetic identity, no private number. |
| Signature and Access request | PASS (local code) | Original Meta signature gate plus timestamped separate HMAC, exact host/path, CF-Access Service Auth headers, manual redirect/fail-closed behavior; forged/stale/invalid URL/credentials tests pass. Actual Access policy/token not configured. |
| API/Admin/Cron/Queue/direct-send recipient block | PASS (local) | Every provider send/upload path is guarded; all API senders use guarded factory; Admin provider is guarded and diagnostic/Meta mutation actions are blocked while relay active. Ordinary recipients allowed. |
| Candidate restored-history isolation and recovery | PASS (local) | Test conversation/lead state keyed by HMAC namespace; actual recipient used only for final provider and billing/opt-out checks. Recovery remains on except the signed, allowlisted test-only path; no order/payment/CAPI/dispatch records. |
| D1 compatibility | PASS (local) | API integration tests apply0048 fixture only; `whatsapp_lead_accounting` absent; no0053+ migration dependency. No real D1 was queried or changed. |
| Replay, free-only, atomic budget and FEP opening | PASS (local) | Duplicate/replay and unknown-signature paths are idempotent; first signed CTWA opening may reply without pre-open FEP, then real pricing/expiry statuses are retained in synthetic context; exact10/30 budget and billing pause tests pass. |
| Exact active Admin source identity | BLOCKED | Cloudflare release3e4b7c26 label/time correlates to551c2ee but source SHA is not exposed; verify before any deployment. |
| Remote rollback and post-test cleanup | BLOCKED | No runtime version was deployed; reconcile/rollback/removal of temporary Access and secrets remain approval-gated. |
| Authenticated remote relay and actual CTWA/FEP | BLOCKED | No Access policy/token or candidate credentials/recipient provisioned; browser restarted; no send/window/WAMID/pricing/expiry/rendering evidence. |

Validation: current branch544 passed/1 skipped; API lineage334/334; Admin lineage382 passed/1 skipped; Node52/52; build/lint/audits0; all three Wrangler dry-runs pass; protected hashes923/923. Full details [here](GFS_ORDERFLOW_RELAY_COMPATIBILITY_012.md).

## CTWA-LIVE-EXECUTION-011 remote acceptance (2026-11-29)

| Requirement | Result | Evidence / limit |
|---|---|---|
| Locked account/profile and production version identity | PASS | Existing verified GISUPP profile and exact Cloudflare/Meta assets; API production version `8e9c3192` at100%. |
| Isolated Admin correction deployment | PASS | Wrangler dry-run passed; Admin candidate version `3e778783-14d9-430b-b41e-ecfdc8b6be0a` deployed only to test Worker. |
| Authenticated API/Admin health | PASS | Both candidate `/health` endpoints HTTP200. Admin health returns only health/config status; no customer rows. |
| Access and prohibited remote paths | PASS | Owner-only policy; no-credential health fetch was an opaque Access redirect; `HEAD /orders` and `POST /health` returned404. |
| Remote synthetic business/financial/fulfillment response | BLOCKED | No service-auth/provider path to candidate; no synthetic webhook response sent. |
| Candidate D1/recovery/send flags | PASS | Isolated restore D1 only; Recovery ON; provider, test mode, automation, CAPI and relay OFF/absent; previews disabled; no Cron/Queue/R2. |
| Production schema/source relay compatibility | FAIL | Active API base `901f3f6` lacks relay/recipient-block code. Current development source depends on0052 while Production remains0048. No production code was deployed. |
| Production-to-candidate Access path | BLOCKED | Existing relay fetch has no Cloudflare Access service-auth credentials; candidate policy admits only owner email. No bypass/token/policy was added. |
| Provider/test-recipient provisioning | BLOCKED | Candidate API has no provider credentials or private recipient configured. No value was read/copied or exposed. |
| Recipient block, duplicate/free-only/rollback safeguards | BLOCKED (production) / PASS (local) | Focused local safeguards67/67 pass; production runtime lacks relay/block code. No production test-send path activated. |
| Actual CTWA/FEP, delivery/pricing/expiry/rendering | BLOCKED | No mobile greeting; attempts0/10, timer not started, no WAMID/provider error or pricing/FEP/rendering evidence. |
| Production data, billing and business side effects | PASS (unchanged) | No customer/order route or row read/mutated; no message, payment, campaign, callback, migration, token, or production setting change. |

Newly executed: focused Admin/relay/budget/recovery tests **67/67**; isolated Admin Wrangler dry-run and deployment pass; authenticated remote health/API/Admin200; Access and blocked-path checks pass; Label Printer hashes923/923 rechecked read-only. Retained from commit9c: full Vitest539/1 skipped, Node52/52, build/lint and production audit0. No source change occurred in this task, so full regression/dependency audit was not repeated. See [CTWA-LIVE-EXECUTION-011](GFS_ORDERFLOW_CTWA_LIVE_EXECUTION_011.md).

## CTWA-LIVE-TEST-010 acceptance (2026-11-29)

| Requirement | Result | Evidence / limit |
|---|---|---|
| Existing profile/account/asset lock | PASS | Reused `gisupp@gmail.com`; Cloudflare account and Meta business/ad-account/WABA/phone IDs matched the permanent lock. No mutation. |
| Authenticated API candidate health | PASS | `/health` HTTP200; isolated state, Recovery Mode true, provider/test/automation/CAPI disabled. No customer/order data route. |
| Authenticated Admin candidate health | FAIL (remote) / PASS (local correction) | Remote Worker returned `ISOLATED_WHATSAPP_TEST_PATH_ONLY`. Local guard now allows only GET `/health` in addition to the existing send-test path; focused34/34. Correction not uploaded. |
| Isolated bindings and Access | PASS | Access policy covers exact API/Admin candidate hosts for owner identity; each Worker has isolated D1 plus platform metadata only. No Queue/Cron/R2 or production bindings; previews disabled. |
| Financial/fulfillment/billing runtime acceptance | BLOCKED | Admin health guard prevents its remote read-only response. No customer/order/payment route was exercised; no production customer data exposed. Existing local synthetic protections remain. |
| Existing operational WhatsApp capability | BLOCKED | Nov1-28 approximate WAM counts:60,081 sent,60,033 delivered,60,440 received;60,039 free delivered,0 paid,`$0.00` approximate. Graph EXPIRED/DECLINED conflicts with Manager Connected/High. No per-contact result or current test-message evidence. |
| CTWA referral/FEP/pricing/rendering | BLOCKED | No mobile greeting or outbound attempts; no signed referral, provider acceptance/delivery, price, exact expiry, EN/UR rendering or button/paragraph evidence. |
| Message budget and side effects | PASS (unused) | 0/10 attempts; no test window started, no order/payment/CAPI/campaign/callback/relay activity. Do not infer a seven-day result. |

Full Vitest **539 passed,1 skipped/44 files**, including focused Admin payment-health **34/34**; TypeScript build and lint **PASS**. Documented Node safety **52/52** was rerun; restore/candidate **13/13**, focused migrations/recovery/Meta **49/49**, and production audit0 are carried forward from accepted baseline. Protected Label Printer hashes were rechecked: **923 identical,0 changed,0 missing**. See [CTWA-LIVE-TEST-010](GFS_ORDERFLOW_CTWA_LIVE_TEST_010.md).

## BACKUP-EXECUTE-008 (2026-11-29)

Actual owner encrypted export, artifact hash, DPAPI/recovery-key integrity and zero retained plaintext backup **PASS**; independent ciphertext hash matches. In-memory FK-aware restore ordering replay and exact remote isolated restore PASS. Remote migration sequence0049 -> unchanged0050 ->0051 ->0052 PASS; final target62 tables/530,408 aggregate rows, schema/count/financial fingerprints match, quick-check OK, FK0. Release-compatibility/RECOVERY_MODE tests31/31 PASS; restore/prompt/candidate safeguards13/13 PASS; Node safety52/52 PASS; full Vitest538/1 skipped, build/lint PASS, production audit0, protected hashes923/923. Current candidate versions are attached behind Access, but authenticated checks await owner sign-in. See [LIVE-ACCEPTANCE-009](GFS_ORDERFLOW_LIVE_ACCEPTANCE_009.md). Production no-write/send/routing boundary retained.

## LIVE-ACCEPTANCE-009 runtime, security and diagnostics (2026-11-29)

Production API diagnostic auth/redaction tests pass synthetically and one temporary production API-token query passed: valid token, exact WABA/phone identities, messaging+management granted, registration EXPIRED, name DECLINED, quality GREEN, Graph v26. The diagnostic version rolled back; temporary secret removed from active secret list. No customer data returned. Local loopback Workers use isolated temp persistence, no remote database: API health `recoveryMode=true`/provider off; synthetic confirmation503; missing diagnostic secret404. Admin rejects unauthorized identity403 and synthetic confirmation503. Cloudflare Access app gate is exercised: clean Chrome contexts redirect to Access/Google sign-in on both workers. Authenticated remote responses remain blocked pending owner sign-in. Production Hono4.13.16 patch active/audit0. Full regression538/1 skipped, build/lint PASS, audit0, Node safety52/52, focused migration/recovery/Meta49/49, restore/candidate13/13, protected hashes923/923.

## ZERO-MISSED-LEADS-002 current synthetic coverage

| Case | Legacy b426 service-window rule | Candidate result | Test/evidence |
|---|---|---|---|
| Five new signed CTWA ad referrals, no device/platform fields, within CSW | 5 reply attempts | 5 eligible, attempted, provider-accepted and delivered; 2 read | Same webhook payload sends run concurrently in API test; mock provider and signed status callbacks |
| Returning message without a new referral, with retained verified FEP status/pricing/actual expiry | 1 CSW reply attempt | 1 eligible, attempted, accepted and delivered using prior authenticated conversation evidence | Same fixture sends a subsequent message without referral; no undocumented device/test field |
| Returning message without a new referral and without prior durable free evidence | 1 CSW reply attempt | `UNRESOLVED_FREE_ELIGIBILITY`; no send | Verifies returning status alone does not fabricate FEP or monthly quota evidence |
| New ordinary inquiry without referral/free evidence, within CSW | 1 CSW reply attempt | `UNRESOLVED_FREE_ELIGIBILITY` with exact reason `FREE_BILLING_UNKNOWN_OR_MISMATCHED`; no send | Valid message structure, origin unknown; preserved rather than called malformed or free |
| Duplicate replay of one accepted event | Existing idempotency key reused | 0 duplicate provider responses | Same fixture; same provider message count |
| Explicit billable `DELIVERED`/`READ` (including missing recipient/timestamp) | Legacy has no durable billing pause | Idempotent hash-only incident/audit, recipient block when address is present, and WABA-wide pause; no paid fallback/resume | Billing-incident guided API tests |
| Positive or exhausted approximate service-tier quota | Legacy does not prove shared free quota | `FREE_SERVICE_ALLOWANCE_DISABLED` | `free-messaging.test.ts`; no count enables a send |
| D1 missing, orphan Queue, known non-acceptance and stale processing | Legacy behavior differs/has no complete lead ledger | 503/retry/audit; unknown acceptance terminal and unresolved | Hono, guided, Queue and recovery tests |

The comparison uses the authenticated Cloudflare deployment metadata: production version `b426ba47`, source commit `901f3f6`. Its verified reply path checks CSW before direct send; it has no matching source-level FEP/pricing gate. Candidate totals above are **synthetic only**, not live coverage. The 8 inbound events span7 contacts: 5 first-time signed CTWA leads, one new no-referral inquiry, one returning contact without prior free evidence, and an additional no-referral return from a contact with retained actual FEP evidence. Returning messages need no repeat ad when evidence is valid; without evidence they remain unresolved.

## ZERO-MISSED-LEADS-002 validation

- Full Vitest: **534 passed, 1 skipped** across44 files, including the same-fixture legacy/candidate test, 8 synthetic inbound events across7 contacts, concurrent CTWA openings without platform fields, returning messages both with and without retained FEP evidence, duplicate replay and six accepted/delivered fake-provider responses.
- Focused reliability suite: **278 passed, 1 skipped** across10 files. TypeScript `npm.cmd run build` and `npm.cmd run lint`: **PASS**.
- Documented Node safety/controller/stress suite: **52/52 PASS**. Credential-bridge process-scope test with dummy secret values: **PASS**; no real credential read or network request.
- API and Admin Wrangler `deploy --dry-run`: **PASS**, local bundles only; no upload. Production dependency audit: **0 findings**. Full dependency audit still reports the **six registered moderate dev-tool findings**; lockfile unchanged.
- Protected Label Printer manifest: **923 identical, 0 changed, 0 missing**. Only read-only hashes were computed; no file in that sibling project was opened for editing.
- No Meta send, campaign, callback/routing change, Worker upload, migration, D1 export/restore or live-coverage claim. `0052` remains unapplied; release stays **NO-GO**.

## FEP-LIVE-002 historical matrix (2026-11-27; superseded)

Historical test results below used an owner-only attestation and are superseded. Current tests require only signed ad-referral evidence for the single opening response, merge matching status evidence without OS/test fields, and keep monthly service allowance disabled. The new sanitized legacy/candidate comparison and synthetic totals are recorded at the top of this matrix; no WAM message or live coverage is claimed.

FEP-LIVE-002 regression: Vitest524 passed/1 skipped, build/lint PASS; safe Node72+credential bridge1 PASS; production audit0. No live message, Meta mutation, export/restore, callback change or deployment. See `GFS_ORDERFLOW_FEP_LIVE_002.md`.

## TEST-ISOLATION-001 (2026-11-27)

- **Full:** Vitest522 passed/1 skipped; TypeScript build PASS; lint PASS; production dependency audit0.
- **Focused:** test budget, relay split/signature, isolated input, Admin Graph send, FEP/free gates, ordinary guided API/payment/COD and locale tests PASS.
- **Budget evidence:** ten allowed,11th blocked; 24 concurrent provider sends admit10; API/Admin guard instances share one D1 anchor; mismatched windows rejected; duplicate payloads suppressed; unknown acceptance blocks; other recipient/deadline/wrong deployment rejected; blocked media send never uploads. Relay-enabled production guard blocks only the candidate contact while an ordinary synthetic recipient still sends.
- **End-to-end synthetic:** signed CTWA opening and synthetic nonbillable FEP status yield EN/UR localized sample messages; duplicate locale webhook suppressed; Orders/Payments/CAPI remain0. No live phone/Meta evidence claimed.
- **Node:** safe synthetic/regression scripts72/72; credential bridge1/1 with dummy values. Not run: live monitoring probe (would contact production), V1 rollback harness (`GFS_LEGACY_ROOT` unavailable), temp Git-staging preflight harness. Six development findings retained.
- **Vault:** DPAPI CurrentUser and recovery-wrapped AES-256-GCM roundtrips, synthetic SQL memory restore, CHECK constraint and tamper detection PASS; after fixing a no-data pipe metadata-open race, five consecutive named-pipe/Wrangler two-open read checks PASS; no plaintext file retained.
- **Protected files:** final Label Printer manifest check923 identical,0 changed,0 missing. No Label Printer/MO/Hoja code or data path changed.
- No real outbound message, export/restore, deployment, migration, routing change or campaign.

## LIVE-TEST-001 (2026-11-27)

Live controlled test safely stopped before initiation:0 outbound/10; no test window. Current API old Worker has per-minute Cron and Queue consumer without verified recipient-specific cap. CTWA/FEP/pricing, expiry, English/Urdu rendering, localized buttons, payment/COD content and Utility routing are NOT TESTED. No source change and no regression run. Reused baseline full499 passed/1 skipped, focused143, Node52/52, build/lint PASS, production audit0. No export or restore; candidate D1 metrics were read-only only. Protected Label Printer hashes verified:923 identical,0 changed,0 missing. See `GFS_ORDERFLOW_LIVE_TEST_001.md`.

## FINAL-VERIFICATION-001 (2026-11-27)

No source changed, so prior accepted results are reused rather than rerun: full Vitest499 passed/1 skipped, focused143, Node52/52, TypeScript/build/lint PASS, production audit0, six registered moderate development findings retained. Recovery/quarantine,0049→unchanged0050→0051 and synthetic restore checks are local-only evidence. This task rechecked protected Label Printer hashes:923 identical,0 changed,0 missing. Live WhatsApp/FEP/pricing/rendering, export/restore, remote migration and candidate acceptance are NOT RUN; owner approved test count/window but private number is outstanding. Proposed F:\GFS-Backups failed encryption/ACL preflight; no encrypted destination is approved. Current Workers predate the candidate. No production changes. See `GFS_ORDERFLOW_FINAL_VERIFICATION_001.md`.

Executed2026-11-25 in the approved checkout with locked dependencies and synthetic fixtures. Master project is GFS ORDERFLOW. No live send/payment/settlement/media/migration/release test.

## Executed baseline

| Gate | Actual command/evidence | Result |
|---|---|---|
| Dependencies | `npm.cmd ci --no-audit --no-fund` | PASS183 packages; exact Hono4.13.16 lock updated; esbuild/workerd install-script approval warnings not overridden |
| Final full suite after FIN-ATOMIC | `npm.cmd test -- --reporter=dot --maxWorkers=2` | PASS34 files,410 passed,1 skipped,411 total |
| Types | `npm.cmd run build` | PASS; tsc/noEmit, not deployed bundle build |
| Lint | `npm.cmd run lint` | PASS |
| Safety/controller/capacity mocks | `node --test scripts/test-canary-deadline-controller.mjs scripts/test-cloudflare-canary-adapter.mjs scripts/test-cloudflare-observability.mjs scripts/test-cloudflare-graphql-probe.mjs scripts/test-cloudflare-token-verify.mjs scripts/test-gfs462-isolated-watchdog.mjs scripts/test-gfs464-isolated-watchdog-worker.mjs scripts/test-d1-capacity-stress.mjs` | PASS52/52; not a live rollback exercise |
| Production dependencies | `npm.cmd audit --omit=dev`; official GHSA pages; package-lock Hono4.13.16 | PASS:0 production vulnerabilities; all five Hono advisories absent |
| Full dependency audit | `npm.cmd audit --json` | OPEN OUT-OF-SCOPE:6 moderate dev-tool dependency findings through minimatch GHSA-g3hv-75wg-m249; no unrelated upgrade |
| GitHub identity/permission | Existing authenticated GitHub settings; `git credential-manager github list`; dry-run push | Verified account gardenshop and private noreply author identity; write dry-run passed, no refs changed. No Git config changed. |
| PowerShell | `npm` resolved policy-blocked npm.ps1; normal npm.cmd worked | No policy bypass; PS test scripts NOT RUN |
| Protected files | Existing923-entry checksum manifest compared after final docs | PASS923 identical,0 changed,0 missing |
| Runtime source | Scoped final diff | Admin SQL/guards changed; additive migration0049 prepared; test-only D1 adapter hooks and route tests changed. No CAPI config, postal amount, provider call or Worker deployment change. |
| Initial financial model | Node24 `node:sqlite`, in-memory synthetic data | Initial source-shaped approval/MO partial states and separate-ledger digest acceptance reproduced before route tests were added. Superseded by actual Admin HTTP evidence below. |
| Actual Admin financial routes | `npm.cmd test -- tests/cod-admin.test.ts --reporter=dot` | PASS50/50 focused final: stale approval/settlement races, unauthorized/wrong amount, approval/TID/MO concurrency, provider method scope, same-order replay, audit/outbox rollback and history/incident guards. |
| Migration0049 preflight/compatibility | Synthetic SQLite only | PASS: backfill/reapply, historical cross-ledger conflict abort without changing legacy rows, old-style ledger insert auto-claim and duplicate insert rejection. Never applied to production. |
| Hono router security | Node local Hono4.13.13 synthetic `app.use(path,auth)` and parameterized route | REPRODUCED middleware skip for two advisory scoped patterns; actual source global `app.use("*")` sample with an encoded line terminator stayed401. Exact production app exploit NOT reproduced. |
| Final docs acceptance | Local assertions over GFS audit/contract/security documents | PASS9 lifecycle documents +2 security reports,25 relative links,23 O-requirements,14 REV.2 additions,18 sections,8 completed S0 units; whitespace/conflict markers clear |
| Final protected hashes | SHA256 manifest recheck after all local edits | PASS923 identical,0 changed,0 missing at17:21UTC; post-commit recheck does not change this project baseline |
| Protected project boundaries | Parent/working-directory scope and runtime diff | No edits outside approved checkout; no live data or production mutation; only Admin SQL guards, migration candidate and synthetic route tests; standalone MO/Hoja/Label Printer remain separate |

Skipped test is not passed. Legacy rollback script requires a separately authorized external source fixture and was NOT RUN. An accidental `node --test --experimental-sqlite` with no explicit paths auto-discovered the Vitest suite under the wrong Node test runner and produced harness failures (plus one timing-sensitive lock test); it is a FAILED, unsupported invocation, not the repository test command. Final Vitest410/1 skipped and documented Node52/52 passed. No files or fixtures were changed by the invalid invocation. These tests do not claim the revised order workflow is implemented.

## INTENT-030 closeout acceptance (2026-11-26)

| Gate | Actual command/evidence | Result |
|---|---|---|
| Focused lifecycle/free gate/activation | `npm.cmd test -- --run tests/order-intent.test.ts tests/free-messaging.test.ts tests/meta-activation.test.ts` | 36 synthetic tests covering bilingual stages/buttons, immutable locale in delayed worker, dynamic remaining time, duplicate/delayed/missing status callbacks, no invented T0, 0049→0050→0051, COD/expiry/cancel/payment/receipt/TID races, late-TID non-reopen, duplicate jobs/retry-after-FEP-expiry, old schedule isolation, unconfirmed-dispatch exclusion, opt-out, free pricing, service-window, CTWA/mobile/expiry and template gates. |
| Full suite after INTENT-030 | `npm.cmd test -- --reporter=dot --maxWorkers=2` | PASS436 passed,1 skipped. |
| Full API journey fixture | `npm.cmd test -- --run tests/guided-lead-only.test.ts` | PASS104,1 skipped with synthetic verified CTWA/pricing evidence in the D1 fixture; no live provider. |
| Documented Node suites | Explicit eight-script `node --test` command in the closeout | PASS52/52. |
| Types/lint | `npm.cmd run build`; `npm.cmd run lint` | PASS. |
| Production dependency audit | `npm.cmd audit --omit=dev` | PASS0 production vulnerabilities. Full dev audit later confirms the existing six moderate dev-tool findings; no unrelated upgrade. |
| Migration compatibility | Synthetic SQLite executes migration0049, unchanged `0050_order_confirmation_intents.sql`, then local `0051_order_confirmation_intent_state_guards.sql`; full guided harness also executes sorted migrations | PASS for local schema/state/lock paths only. None applied remotely. `0050` SHA-256 recorded in the report. |
| Protected checkout | 923-file Label Printer before-manifest compared SHA-256 against current files | PASS923/923 unchanged; no protected workspace edits. |
| External/release boundary | Scoped local source/test changes only; browser `list_pages` used first | No account mutation, hosted D1 write, migration apply, message, payment/order update, deployment or traffic action. No page navigation/identity assertion. New-number WhatsApp lock and Hoja Seeds zero-connection preserved. |

INT01-21 local acceptance is **complete**. Live per-contact FEP expiry/pricing evidence, sender display/template quality, A10 rollback rehearsal and production parity remain release gates, not local-development blockers. Physical stock management/reservation is not required; the household eligibility lock is only a cooldown. No inventory table/counter/warehouse dependency exists. All live customer sends fail closed until authoritative free evidence is supplied; no paid fallback.

## TID-001 closeout acceptance (2026-11-26)

| Gate | Actual command/evidence | Result |
|---|---|---|
| Focused TID/Admin/formatting | `npm.cmd test -- --run tests/admin-payment.test.ts tests/cod-admin.test.ts tests/payment-confirmation.test.ts tests/whatsapp-formatting.test.ts tests/order-intent.test.ts tests/meta-activation.test.ts` | PASS101/101. |
| Full Vitest after TID-001 | `npm.cmd test -- --reporter=dot --maxWorkers=2` | PASS447/1 skipped across38 files. |
| Node / build / lint / audit | Eight documented `node --test` scripts; `npm.cmd run build`; `npm.cmd run lint`; `npm.cmd audit --omit=dev` | Node52/52; build/lint pass; production audit0. Full audit has six moderate dev-tool findings; no unrelated upgrade. |
| One-action Admin approval | `tests/admin-payment.test.ts`; actual Hono Admin routes in `tests/cod-admin.test.ts` | PASS: typed TID/leading zeros; order/method/Total Payable auto-loaded; receipt, exact amount, verified QR/method, actual-credit evidence, Access/CSRF/HMAC and atomic APPROVED/PAID required. No TID-only approval. |
| Provider-scoped duplicates | Synthetic SQLite/Admin concurrency | PASS: same-method duplicates reject with conflicting order and audit; same-order replay is idempotent; cross-method references warn with order/method and require explicit operator acknowledgement. Provider-specific uniqueness preserved. |
| Reminder stop/notification | Admin approval + actual API Queue | PASS: pending reminder jobs become terminal; locale-pinned Payment Received outbox is queued; unknown free eligibility suppresses notice but preserves PAID state. No CAPI or parcel dispatch. |
| Bilingual direction | `tests/payment-confirmation.test.ts`, `tests/whatsapp-formatting.test.ts` | PASS: paragraph order, blank lines, LTR/RTL isolation, Total Payable, TID/order/tracking IDs, phone and URLs; no HTML/CSS. Live-client visual confirmation remains a release gate. |
| Migration compatibility/protected trees | Synthetic 0049→unchanged0050→0051 + full guided migration harness;923 Label Printer hashes | PASS locally only;0050 unchanged; no remote apply;923/923 hashes unchanged. |

## PENDING-001 closeout acceptance (2026-11-26)

| Gate | Actual command/evidence | Result |
|---|---|---|
| Focused PENDING/Admin/fulfillment | `npm.cmd test -- --run tests/order-reconciliation.test.ts tests/admin-orders.test.ts tests/cod-admin.test.ts tests/admin-fulfillment.test.ts tests/admin-payment.test.ts tests/guided-lead-only.test.ts tests/admin-controls.test.ts tests/admin-layout.test.ts` | PASS218/1 skipped across8 files. |
| Focused FEP/intent/service-window regression | `npm.cmd test -- --run tests/free-messaging.test.ts tests/order-intent.test.ts tests/guided-lead-only.test.ts tests/service-window.test.ts` | PASS136/1 skipped across4 files. |
| Final full regression | `npm.cmd test -- --run` | PASS465/1 skipped across39 files. |
| TypeScript/lint | `npm.cmd run build`; `npm.cmd run lint` | PASS. |
| Node safety scripts | Explicit eight-script `node --test` command above | PASS52/52. |
| Production dependency audit | `npm.cmd audit --omit=dev` | PASS0 production vulnerabilities; six existing moderate dev-tool findings remain. |
| Real Admin/D1 route semantics | `guided-lead-only.test.ts`, `cod-admin.test.ts`; test SQLite only | PASS: per-order/audit query, active+archived reconciliation counts, intent schema unavailable handling, exact COD consent and Advance proof enforced in state update. No live provider/account/customer data. |
| Reporting side effects | `admin-orders.test.ts`, `guided-lead-only.test.ts` | PASS: report has no DML, no message enqueue, no historical intent creation/backfill, and reconciliation CSV export returns409 before row reads. |
| Migrations and protected source | `0050` SHA check; existing923-entry Label Printer hash manifest | PASS local: `0050` unchanged;923 identical,0 changed,0 missing; no migration apply. |
| Live data/release | No authenticated browser/Admin connector available in this execution | NOT REFRESHED: no current historical row decisions/denominators claimed; WhatsApp remains NO-GO. |

PENDING-001 local implementation/test acceptance is complete; S2's operational exit remains partial until an authorized read-only live Admin refresh and evidence-backed A-G review. Do not use these overlapping local counts as customer conversion or bank settlement metrics. LAUNCH-001 preflight is in progress but blocked on live access.

## LAUNCH-001-PREFLIGHT closeout (2026-11-27)

| Gate | Actual command/evidence | Result |
|---|---|---|
| Focused release/FEP/intent/payment/fulfillment/auth/migration suite | Fourteen synthetic Vitest files covering `free-messaging`, `order-intent`, `service-window`, guided API, payment/TID/COD, fulfillment, orders, Hono security, migration compatibility and UI. | PASS263/1 skipped. |
| Focused FEP/intent subset | `npm.cmd test -- --run tests/free-messaging.test.ts tests/order-intent.test.ts tests/guided-lead-only.test.ts tests/service-window.test.ts` | PASS136/1 skipped across4 files. |
| Full regression | `npm.cmd test -- --run` | PASS465/1 skipped across39 files. |
| Node, TypeScript, build and lint | Documented eight-script `node --test`; `npm.cmd run build`; `npm.cmd run lint` | PASS52/52, PASS, PASS. |
| Dependency audits | `npm.cmd audit`; `npm.cmd audit --omit=dev` | Full audit retains six registered moderate dev-tool advisories; production-only audit0. No unrelated upgrade. |
| Worker dry-run manifest | Wrangler4.149.0 `deploy --dry-run --outdir` using the checked-in API/Admin configs | PASS local only; bundles are staging-targeted, never uploaded. API 1,279,447 bytes, SHA-256 `8c86c9734b08bf2a0e5d7b9869234ff181fbdb99533572b4b59ed3109a16242b`; Admin 1,386,988 bytes, SHA-256 `0cfdaa382a98fdbbbcc6bc7a04d7e7a3ad8e1bd0832c84864ecc79041cee45a2`. |
| Migration integrity/protection | SHA check of `0050`; current D1 marker/duplicate SELECT; existing923-entry Label Printer manifest | PASS subset: `0050` unchanged;923 identical,0 changed,0 missing; current D1 marker ends0048, Wrangler ledger empty,0049 conflict groups0, no0049-0051 applied. |
| Live Admin/identity/release state | Chrome DevTools MCP `list_pages`; Admin/Cloudflare/Meta UI; authenticated D1 metadata SELECT | PARTIAL: Cloudflare account and Meta business/Page/WABA/ad assets match; visible Meta user principal is not matched to owner-reported profile. Aggregate counts and current Worker settings read. Row-level order reconciliation, individual FEP, complete migration tracker, separate backup export and COD-safe rollback target remain open. No API bypass or app-data mutation. |
| D1 forward-only preflight | Authenticated Cloudflare D1 Console, SELECT only | PASS subset: custom marker last0048; Wrangler ledger empty; 0049/0050/0051 absent; combined normal/historical MO duplicate-group count0. One Time Travel bookmark captured; no restore/export/migration. |
| Rollback source test | `GFS_LEGACY_ROOT=...; npm.cmd run test:rollback:v1` on exact clean V1 worktree | PASS4/4 synthetic, temp legacy checkout at `cf01f444500415b1f22a64730674caca1c286006`. V1 still cannot render COD-specific totals; COD-compatible intake-off rollback target unresolved. |

Local/source baseline `90cb57d9e13e87d6778f028e7f1fbbf4ba4ec93e` and remote branch matched. Active Cloudflare Workers use staging-named resources in the Production environment; new source commit90cb is not deployed. No Worker, migration, Meta, order, payment or messaging change occurred; the existing D1 Time Travel bookmark was retrieved read-only. LAUNCH-001 is **PARTIAL/NO-GO**, A06/A10 remain partial, PENDING row-level acceptance is partial, and WhatsApp remains NO-GO. See [LAUNCH-001 preflight](GFS_ORDERFLOW_LAUNCH_001_PREFLIGHT.md) and [MCP recovery](GFS_ORDERFLOW_MCP_RECOVERY_001.md).

## Required staged acceptance

Rows below S2-S9 are **not yet accepted in full for REV.2**. INT01-21/S1 acceptance evidence is recorded above. Existing related tests are reusable, not proof of remaining stages. Per stage: baseline -> focused failing reproduction -> minimal change -> focused/full regression -> repair/retest -> document -> scoped commit. Use synthetic real SQLite for transaction semantics, fake clocks and mocked providers.

| IDs/stage | Required cases | Reuse |
|---|---|---|
| INT01-04/S1 | Successful actionable presentation starts one fixed timer; failed/unknown presentation; incomplete details no start; English/Urdu totals/options | guided-lead-only.test.ts; conversation acknowledgement |
| INT05-08/S1 | +10/+25 once; no24/48h reminders; delayed/stale job suppression; +30 dispatch exclusion | recovery/V2 tests and ledgers |
| INT09-12/S1 | Method switches preserve deadline; selection unresolved; explicitCOD gross/no-advance copy; cancel/restart | payment-flow/COD tests |
| INT13-18/S1 | TimelyreceiptORstandaloneTID protects review; evidence upload race; expiry/COD/approval concurrency; late reconciliation; duplicate webhook/retry | guided/COD SQLite harnesses |
| INT19-21/S1 | Expiry/cancellation release only the matching household cooldown lock; no physical stock claim/dependency; no historic-order mutation | PASS local; no inventory/stock/warehouse schema or service |
| HIST01-06/S2 | DisjointA-G with evidence/precedence; F/conflict protection; only eligibleA/B; C review; D one authorized sequence; E excluded/no bulk rewrite | cod-admin history tests |
| HIST07-08/S2 | Event-denominated abandonment/confirmation; verifiedRTO/failure rates or UNKNOWN | outcome history absent |
| PAY01-05/S3 | All advance methods; textual TID/leading zeros; provider scope; authorized duplicate warning/conflicting order; rejection audit | payment-reference.test.ts; migrations0027/0029; TID synthetic Admin tests |
| PAY06-10/S3 | Same-order replay; concurrent duplicate/approval; verified funds; exact amounts/receipt; Access/CSRF/HMAC; one-action UI | admin-payment/cod-admin tests |
| PAY11-14/S3 | Later zero-row write rolls back approval/MO; normal/historical cross-ledger race; stalehold/receipt checks; existingMO Received | cod-admin real SQLite transaction adapter |
| FIN01-08/FIN-ATOMIC | Advance stale order/payment races; COD amount-state race; concurrent approval/TID/MO; audit/outbox rollback; same-order replay; protected history | `tests/cod-admin.test.ts` actual Admin routes; migration0049 synthetic preflight/triggers |
| FEP01-05/S4 | Qualifying mobile referral/first response; guided attribution; noad/unknown suppression; no artificialrenewal; duplicate/reordered timestamps | provider/webhook/window tests |
| FEP06-10/S4 |24h boundary; actualshorterFEP; unknownduration; expiry/margin; delayedsend/retry | fake clocks, no168h assumption |
| FEP11-15/S4 | OutsideCSW approvedutility/category/locale/media; no paidfallback; every send guarded; shared-phone monthlyallowance uncertainty | mocked policy/provider |
| FEP16-19/S4 | Actualpricing/category/billable retention; dedupedmetrics; analyticsreconciliation; accepted not free-delivered | mockwebhooks; controlledlive separately gated |
| ALLOC01-07/S5 | VPL/RGL separate months; Karachi rollover; concurrency;collision;replay;9999 exhaustion; historypreserved | order-number patterns, not its namespace |
| ALLOC08-09/S5 | No unresolved/held/incomplete/review allocation; internalreference not booking | shared eligibility predicate |
| AMT01-08/S6 |625gross/550+75VPL/550MO;125 unchanged; tariff integerboundaries/no-solution;RGL noamount;grossexport/history;atomicsettlement | AMOUNT_CONTRACT;cod-admin/quote tests |
| LABEL01-06/S6 | IndividualPDF/image/fields/barcode;privateR2/auth/ownership;no cross-customer/batch/publicURL;prepared/booked distinct;physical/visualprint | admin-fulfillment HTML tests |
| POST01-07/S7 | Authorizedaccess;4-6h capacity/lease/backoff;unknownfailures;mappings;dedupe/reorder;freshness;terminalstop | mocked provider until external gate |
| MSG01-07/S8 | ElevenEN/UR variants;ownlabel utilitymedia;coalesceevents;norepetition;opt-out/blocked;grossCOD/advance no payable;expiry/internaltracking | MESSAGE_SEQUENCE;Queue/outbox |
| ADM01-05/S1-S8 | Existing UI intent/time/expiry/review/COD/ready, TID warnings/approval, verified tracking/label/notification/FEP; no ordinary commission; Total Payable; auth | existing Admin tests + TID-001 |
| SEC01-06/S9 | Hoja/newnumber;Access/API/Queue/DLQ/privateR2;noCAPI;historyIDs/MO;zeroLabelPrinterdiff/dependency;accounts/rollback | sourcediff/freshreadbacks/regression |
| REL01-04/S9 | Source/build/liveparity;approvedstagingvisual/integration;authorizedcontrolledtests;boundedrollback/no failinggate release | NOT RUN; old approvals not reusable |

## Hono and financial security corrections

Verified advisory set: GHSA-h7mg-cq63-vhpq/CVE-2026-126358 (RegExpRouter wildcard middleware), GHSA-4m76-xfj5-7975/CVE-2026-126357 (mount), GHSA-46wx-v44x-9hh2/CVE-2026-126355 (CSRF helper), GHSA-4h7h-rv7c-7m2v/CVE-2026-126356 (form validator), GHSA-3gg2-335m-rxc6/CVE-2026-126359 (CSS helper). Hono is exactly4.13.16 in package/lock; the five no longer appear in audit. Before-fix wildcard bypass failed tests reproduced two200 responses; after-fix security file9/9 pass, full Vitest395/1 skipped, documented Node52/52, TypeScript/lint pass, production dependency audit0. Full audit retains6 moderate development-tool dependency findings via minimatch GHSA-g3hv-75wg-m249; no unrelated upgrades were made under the bounded scope. Exact routes, edge cases, Git/production boundaries and security invariants are in [SEC-HONO report](GFS_ORDERFLOW_SEC_HONO_001.md).

Hono SEC-HONO-001, FIN-ATOMIC-001, INTENT-030, TID-001 and FEP-001 are complete locally. PENDING-001 report/guards pass synthetic acceptance but live row classification remains unrefreshed and S2 remains partial. Actual Admin route tests cover financial/TID/COD dispatch races; migrations0049/0050/0051 remain unapplied. FIN-MO-002 remains a hard prerequisite before postal settlement. LAUNCH-001 preflight is in progress and blocked on supported live read-only evidence; do not deploy from this matrix.

## Open release gates

The last recorded read-only account/sender/Page/WABA/ad-account/aggregate evidence is dated2026-11-25 and was **not refreshed in LAUNCH-001**; current identities/restrictions remain unverified. At that time the display name was `In Review`, two utility templates were `Active - Quality pending`, and no transactional shipment templates were observed. Per-contact FEP origin/response/expiry remains unavailable; do not automate free-only sends until captured and tested. Pakistan Post API/permission and self-issued VPL/RGL acceptance are absent; registered official IDs/direct link/authorized manual status entry were the documented fallback. COD gross export625 while MO handler requires gross rather than principal550; correction planned, no history changed. No tariff or physical PDF verified. Full release rollback parity remains unproven. These gates keep lead launch/release NO-GO.

S0 accepted units8/10=80%,20% remaining; A06 per-contact FEP evidence and A10 release-specific rollback readiness remain partial. Original23 and notification-number crosswalk are resolved/documented. INTENT-030/S1 and TID-001/S3 are complete locally without production migration; PENDING-001 local acceptance is complete but S2 live reconciliation is not. LAUNCH-001 preflight is PARTIAL/BLOCKED; next single owner action is restore the existing authorized Chrome DevTools MCP and call `list_pages` first. FIN-MO-002 is required before postal settlement activation. Skipped, blocked, inspected or unsupported runner results are not PASS.
