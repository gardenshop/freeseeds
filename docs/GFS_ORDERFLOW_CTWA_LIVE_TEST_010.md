# GFS-ORDERFLOW-CTWA-LIVE-TEST-010

- Date: 2026-11-29
- Repository: `gardenshop/freeseeds`
- Branch: `codex/gfs-order-001-rev2`
- Baseline HEAD/origin: `0ce753bcca859c66cc30fe41eb6563d525b76549`

## Disposition

**PARTIAL / LIVE TEST BLOCKED / LAUNCH NO-GO.** Authenticated API candidate health and isolated settings passed. Authenticated Admin health reached the Worker but failed its isolated path guard. A minimal local correction allows only GET `/health` under isolation and passes focused/full regression, but it has not been uploaded. No deploy, relay, callback, production setting, campaign, D1 business-data, order/payment, or Meta action was performed. No customer-data route or record was read.

## Identity Lock

- Existing Chrome profile: `gisupp@gmail.com`; Cloudflare account: Get Free Seeds `cb5066a6d71ecdee0bd7ed8aacb4d3c2`.
- Meta business/portfolio: Garden Shop, `568026370701542`.
- Ad account: Creeper Seeds, `1198439777611633`.
- Existing WABA: Get Free Seeds, `2616648355452496`.
- Existing phone: `+923044429933`, phone ID `1323932417479627`.
- Integration: existing Meta Cloud API.

Cloudflare Profile settings displayed the existing profile email `gisupp@gmail.com` as verified; the existing Chrome session was reused. The current authenticated dashboard showed the locked Cloudflare/Meta assets and selected WABA phone. No asset, profile, integration or campaign was changed. Do not switch profile/account or create, claim, transfer, or replace assets. The existing active ad, production sender, callback, and normal customer handling remain the only allowed context.

Cloudflare's read-only Deployments view for `getfreeseeds-api-staging` in the `Production` environment showed version prefix `8e9c3192` at100%, matching the supplied full current version `8e9c3192-7206-4342-ad54-b0730cbe6138`. This verifies version identity only; no production configuration, route, binding, secret or token was changed and no secret value was accessed.

## Candidate Acceptance

The existing owner-only Cloudflare Access app `GFS Isolated Candidate Preview` (`81c76a39-6961-4a2e-9d75-918b24bf5821`) and policy (`b3acdd4f-9767-4d28-a55d-0a8e771d476c`) cover both candidate hosts. The current candidate versions remain API `936b9ba4-66e1-4519-ab08-9d1ae1bc4152` and Admin `a959c57e-ea58-43d5-a061-ef8bed71438a`, each at100%; previews are disabled. This is isolated routing, not production routing.

| Check | Result | Evidence |
|---|---|---|
| Authenticated API `/health` | PASS | HTTP200 from the existing authenticated profile. Health reported `ISOLATED_WHATSAPP_TEST`, Recovery Mode true, provider `meta` but provider disabled, test mode false, automation false, payment-choice recovery false, CAPI false. No customer/order data was returned. |
| API D1 binding | PASS | Cloudflare settings show only the isolated restore D1 binding plus platform version metadata; no production D1, Queue, Cron, or R2 binding. |
| Authenticated Admin `/health` | FAIL | The Worker responded `ISOLATED_WHATSAPP_TEST_PATH_ONLY` because the global isolated-path guard permitted only the send-test POST. This was not an Access denial and does not prove provider failure. |
| Admin binding/settings | PASS | Settings show only the isolated restore D1 plus platform metadata; Recovery Mode true; provider, test mode, automation, and CAPI false; no Queue/Cron/R2 or production binding. |
| Access authorization | PASS | Existing owner-only Access policy covers both exact hosts; authenticated API health and Admin Worker response were obtained in the existing owner profile. No clean/guest/replacement profile was launched. |
| Financial/fulfillment/billing remote acceptance | BLOCKED | Admin health failed before its response; no customer/order/payment route or write was attempted. Existing local synthetic safeguards are not substituted for remote runtime acceptance. |
| Production customer-data exposure | PASS | Only health/settings metadata and aggregate Meta insights were read; no production customer/order endpoint, message body, contact, or record was opened. |

### Local Correction

`apps/admin/src/index.ts` now allows authenticated `GET /health` in `ISOLATED_WHATSAPP_TEST`, retaining the existing single send-test path and denying other paths/methods. `tests/admin-payment-health.test.ts` asserts health state/recovery, no D1 changes/private QR reads, and 404 isolation for `/orders` and `POST /health`. This correction is local only; the current remote Admin candidate is unchanged.

## Existing WhatsApp Evidence

Phone Manager currently lists the locked phone as **Connected / High** with the visible name label **Get Free Seeds In Review**. Previously authorized Graph v26 evidence reports registration **EXPIRED**, name **DECLINED**, and required messaging/management permissions. Preserve both observations without inferring either operational success or failure. Do not change/resubmit the display name, re-register, request SMS, resubscribe WABA, open another support case, create assets, or activate Meta Business Agent.

The existing WhatsApp Manager view for Nov1-28,2026 showed approximate aggregate metrics:60,081 messages sent,60,033 messages delivered,60,440 messages received;60,039 free messages delivered, of which59,100 were free-entry-point and939 free customer-service;0 paid messages and `$0.00` approximate charges. Meta states these values are approximate. They evidence account-level activity only, not a current test-contact response, provider acceptance/delivery, FEP eligibility, or invoice truth.

The prior diagnostic context has `META_APP_ID` unset. WABA subscribed status is known, but the exact API application-subscription identity remains **UNKNOWN**; it was not possible to resolve through the currently available authorized read-only view without repeating/changing API credentials or configuration. No token was rotated and no config changed.

## Controlled Test Status

- Test contact: existing private owner-supplied contact reused; intentionally not copied into this report, Git, logs, screenshots, or test output.
- Outbound attempts: **0/10**. Test window: **not started**. WAMID/provider error: **none**. No live greeting or response occurred.
- Referral, accepted/delivered response, FEP pricing classification, exact provider expiry, English/Urdu rendering, localized buttons, and paragraph sequence: **NOT OBSERVED**.
- Existing ad was not opened/edited/boosted/activated. Owner mobile greeting was not requested because all prerequisites have not passed.
- No order/payment/COD/fulfillment/CAPI side effects, paid fallback, retry on unknown acceptance, or billing incident occurred. Monthly allowance remains disabled; existing WABA-wide billing-pause protection is unchanged.
- No evidence from this30-minute ceiling can establish seven-day delivery behavior.

## Requirement Comparison

| Requirement | Result |
|---|---|
| Branch, repo, baseline SHA, and origin identity | PASS |
| Current production API version identity | PASS | Cloudflare showed `8e9c3192` at100%, matching the supplied full version ID. |
| Permanent profile/business/ad-account/WABA/phone/integration lock | PASS for observed dashboard identities; no mutation |
| Previously accepted backup/restore/migrations/API token diagnostic/Hono patch/rollback work | PASS as retained; none repeated |
| API candidate remote health, isolated DB and recovery/provider flags | PASS |
| Admin candidate remote health | FAIL; local fix not deployed |
| Access and isolated resource bindings | PASS |
| Remote financial/fulfillment/billing response acceptance | BLOCKED pending corrected Admin candidate and separate authorization |
| Existing operational capability | BLOCKED; aggregate activity only, statuses conflict, no test-contact outcome |
| Exact API application-subscription identity | BLOCKED/UNKNOWN (`META_APP_ID` unset) |
| Signed CTWA referral, provider acceptance/delivery, free pricing and FEP expiry | BLOCKED; no test initiated |
| EN/UR client rendering and localized controls | BLOCKED; no test initiated |
| No message/customer/financial side effects | PASS; 0 sends, 0 writes, no customer route |
| Launch | **NO-GO** |

## Test Results

- Focused Admin payment-health test: **34/34 PASS**.
- Full Vitest: **539 passed,1 skipped** across44 files.
- TypeScript build: **PASS**.
- ESLint: **PASS**.
- Documented Node safety suite: **52/52 PASS**. Isolated restore/candidate **13/13**, focused migration/recovery/Meta **49/49**, production dependency audit0, and six registered development findings are carried forward from accepted baseline; audits were not repeated. Protected Label Printer hashes were freshly rechecked: **923 identical,0 changed,0 missing**.
- Diff check: **PASS**. Inherited `docs/CHANGELOG.md`, `docs/COD_SETTLEMENT_SOP.md`, `docs/FINAL_REPORT.md`, and `.audit-local/` remain untouched and excluded.

## S0-S9 Progress

| Stage | Complete | Remaining | State |
|---|---:|---:|---|
| S0 | 80% | 20% | A06/A10 partial; this task does not close them |
| S1 | 100% | 0% | Local acceptance only |
| S2 | 0% | 100% | Not accepted |
| S3 | 100% | 0% | Local acceptance only |
| S4 | 0% | 100% | Partial local controls; operational exit not accepted |
| S5 | 0% | 100% | Blocked |
| S6 | 0% | 100% | Blocked |
| S7 | 0% | 100% | Blocked |
| S8 | 0% | 100% | Blocked |
| S9 | 0% | 100% | Blocked |

Overall stage exits remain **2/10 complete,8/10 remaining**. Preserve O01-O23, GFS-ORDER-001 REV.2, FIN-MO-002, migration0049 forward-only and unchanged0050, postal requirements, COD Rs.125, historical holds/six held COD records, EN/UR, the three permanent accountability/free-only/no-Meta-Agent protections, new-number lock, Hoja Seeds zero connection, standalone MO, and protected Label Printer.

## Exact Remaining Authorization

The existing approval of one private contact and at most10 attempts within30 minutes does **not** by itself authorize a deployment or production relay change. Before any live initiation, obtain one explicit, narrow authorization for (1) replacing only the existing isolated Admin candidate with the tested health correction and verifying its Access/D1/flags, and (2) activating only the existing production API's recipient-selective relay for the existing private test contact to the exact isolated API/Admin target, leaving the existing Meta callback and all ordinary recipients unchanged. No production migration, broad deployment, asset/name/registration/support change, campaign activation, or unrelated recipient path is included.

Only after the isolated Admin health and all remote financial/fulfillment/billing checks pass may the owner, in the existing authorized mobile profile, open the already-running Creeper Seeds CTWA ad and send its prefilled greeting. Synchronize the one fixed30-minute window; enforce the shared atomic10-attempt cap; stop at10 attempts,30 minutes, provider restriction, unknown free eligibility, or unknown acceptance. Never retry uncertain acceptance or use paid fallback. Record only sanitized evidence; never expose the private contact or authentication factors.
