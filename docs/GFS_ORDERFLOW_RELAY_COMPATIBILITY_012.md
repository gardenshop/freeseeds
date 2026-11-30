# GFS-ORDERFLOW-RELAY-COMPATIBILITY-012

- Date: 2026-11-29
- Repository: `gardenshop/freeseeds`
- Main branch baseline: `codex/gfs-order-001-rev2` at `824211f994163793b25f96fc09d444349edd2d1b`
- Production API baseline: version `8e9c3192-7206-4342-ad54-b0730cbe6138`, source lineage `901f3f6`, D1 marker0048
- Production Admin baseline: version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1`, Wrangler label `GFS-COD-MO-12 visible COD MO action`

## Disposition

**LOCAL COMPATIBILITY PATCHES PASS; UPDATED ADMIN ARTIFACT APPROVAL REQUIRED; EXECUTION BLOCKED PENDING ACTIVE SOURCE PROVENANCE AND PRIVATE CONFIGURATION; LIVE CTWA TEST NOT STARTED; LAUNCH NO-GO.** The prior conditional approval covered Admin commit `1634906`; a minimal config correction removed the unconfigured Admin payment-recovery variable and advanced the overlay to `8317330`. No production Worker, Access policy/token, secret, D1, Meta setting, or outbound message changed. Production overlays are published separately; the full development candidate is not used for Production.

## Source-Lineage Overlays

| Target | Active version / source base | Prepared branch / commit | Scope and state |
|---|---|---|---|
| Production API | `8e9c3192-7206-4342-ad54-b0730cbe6138`, Hono4.13.16; base `901f3f6`; D1 `getfreeseeds-staging`, marker0048 | `codex/gfs-relay-api-0048-012`, `8aa7358dad74e1dbe426817674146068d19e8a68` | Relay split, internal HMAC/Access headers, exact outbound block, disabled default; no0052 dependency. Not deployed. |
| Production Admin | active version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` at100%, label `GFS-COD-MO-12 visible COD MO action` | `codex/gfs-relay-admin-551c-012`, `83173302ffc02706835296c17651c84a7e2e5920` | Exact recipient provider guard, disables fixed diagnostic Meta sends and Meta mutations during relay, Hono4.13.16; relay disabled; does not add the absent Admin recovery flag; updated approval required; not deployed. |
| Isolated API/Admin | API candidate `936b9ba4-66e1-4519-ab08-9d1ae1bc4152`; Admin candidate health correction `3e778783-14d9-430b-b41e-ecfdc8b6be0a` | Main development branch starts at `824211f`; candidate receiver changes are local source only | Receiver HMAC validation, synthetic conversation namespace, recovery-mode test-only exception and relay defaults OFF. Never deploy the main development source to Production. |

### Admin Provenance Checks

- The existing GISUPP Chrome/Cloudflare profile was reverified. Deployments shows active Admin version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` at100%, uploaded `2026-11-05T05:55:27.281Z`, source `Unknown (version_upload)`, no tag, message `GFS-COD-MO-12 visible COD MO action`.
- `wrangler versions list` returns that same version and metadata. `wrangler versions view` for the full version ID returns Cloudflare error100146 (“version could not be found”) and no source bundle. `wrangler deployments list` shows later traffic assignments to this version but no source SHA.
- Cloudflare Quick Edit selected latest version `bd242216-e3fe-4adf-89a2-dd613aba2ea2`, not active `3e4b7c26`; it is not evidence for the active source.
- Git history finds commit `551c2eec1c621616e6e3c7aa07336049412fe430` (“feat: show COD MO action on order details”) at `2026-11-05T11:00:40+05:00`, 5m13s after the Worker version upload. Matching intent/time is correlation, not byte-identical proof.
- The historical `551c2ee` lockfile pins Hono4.13.13; the prepared Admin overlay pins Hono4.13.16 to maintain the requested invariant. This dependency delta is part of the proposed Admin artifact; any rebase or alternate source bundle changes the approval artifact and requires updated approval.
- No `.github/workflows` or local release manifest/checksum for this version exists. No local or remote tag for `GFS-COD-MO-12`/`551c2ee` was found; `gh` is not installed, so Actions artifact lookup is unavailable.
- Read-only Cloudflare `GET /workers/scripts/getfreeseeds-admin-staging/versions/3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` returns100146. `GET /deployments` confirms the active3e4b version is assigned100%, but does not include source hashes. Unpinned script/content bodies were stored only in protected temp and module-hashed; both endpoints return ETag `2e0d11a0d962a62b53600bede692255ecbc25325b03ee8db4d3da127c7c4b351` and module SHA-256 `6fd900138e8f8aeef51035bf58fa447fb064fa6e226cb4d4aee488f1be4ab49f` (1,323,158 bytes). Reproducing latest non-active commit `ae4a5cb93fd4a26e396359bcefb31ae4518604c0` with Wrangler4.149.0 yields that exact module hash. A pristine `551c2ee` build yields `651eaeb3199f1809b1ca6dae93e45e066eac0738f3a7135ac97d205be3e1c838` (1,310,289 bytes). The fetched unpinned artifact therefore maps to non-active `bd242216`, not active3e4b; its ETag is not treated as a content SHA.
- Official API `GET /workers/scripts/{script}` and `GET /content/v2` returned HTTP200 with the same unpinned ETag `2e0d11a0d962a62b53600bede692255ecbc25325b03ee8db4d3da127c7c4b351`. Bodies were retained only in `C:\Users\nazim\AppData\Local\Temp\kilo\relay-provenance-014`; raw source is not printed or committed. The module hash was `6fd900138e8f8aeef51035bf58fa447fb064fa6e226cb4d4aee488f1be4ab49f` (1,323,158 bytes).
- A pristine `551c2ee` dry-run using its historical lockfile, Wrangler4.149.0 and compatibility date2026-09-27 produced `index.js` hash `651eaeb3199f1809b1ca6dae93e45e066eac0738f3a7135ac97d205be3e1c838` (1,310,289 bytes), not the unpinned module hash.
- Rebuilding Editor's non-active latest source commit `ae4a5cb93fd4a26e396359bcefb31ae4518604c0` produced `index.js` hash `6fd900138e8f8aeef51035bf58fa447fb064fa6e226cb4d4aee488f1be4ab49f`, an exact match to unpinned `/script` and `/content/v2`. This associates the retrieved content with non-active version `bd242216`, not active `3e4b7c26`. The ETag is not treated as SHA-256.

**Admin provenance is unresolved.** Do not deploy the Admin overlay until the exact active source SHA/bundle is independently matched; if it differs from `551c2ee`, stop and rebase/retest. No profile replacement or secret/source readback was used.

### Safe Alternative Assessment

- **A. Patch the retrieved active bundle:** unavailable. The only downloadable script/content is unpinned and matches non-active `bd242216`, not active3e4b. Applying the relay patch to that body would be a guessed Admin source deployment.
- **B. Known-source Admin replacement/canary:** the prepared `551c2ee` overlay can be built/deployed to the already owner-only isolated Admin candidate with isolated D1, Recovery ON and provider OFF for UI/route compatibility checks. Replacing Production Admin from that known source is a materially changed artifact; it needs separate approval, a protected 0%-traffic/canary plan, exact compatibility testing and rollback to3e4b. Not performed.
- **C. Access-only recipient block:** not safe. Access can restrict routes/identity but cannot inspect a recipient stored in Worker/D1 payloads; blocking broad Admin send routes could interrupt normal operations and still does not prove every outbound path.

**Smallest safe alternative now:** do not activate the relay or ask for the mobile greeting. Obtain the active Admin release bundle/source mapping from the original uploader, or authorize the known-source candidate/production replacement separately. No recipient-protection bypass is acceptable.

## Relay Design

- Original Meta webhook signature is validated on the active production API against the original raw body before parsing or splitting.
- Only the exact runtime-secret test recipient is split from `messages.from`, `statuses.recipient_id`, and associated `contacts.wa_id`. Ordinary entries in mixed batches remain on the existing Production API path; test-only batches perform no Production D1 insert. Unclassifiable mixed payloads fail closed. Ordinary-only payloads pass through unchanged.
- Before forwarding, the test-only payload is redacted: contact arrays/errors are removed and recipient identifiers are replaced with `ISOLATED_TEST:<HMAC>`, derived from the private recipient and a separate 32+ character relay secret. No private phone or profile name is forwarded or persisted in the isolated conversation key.
- Production signs the transformed body with `WHATSAPP_TEST_RELAY_SECRET`, a short-lived timestamp, and HMAC-SHA256. Candidate rejects missing/forged/stale relay signatures and rejects raw Meta signatures when test mode is enabled. Candidate accepts the test payload only when its derived synthetic conversation key matches its private recipient secret.
- Production API sends to only the exact host/path `https://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp`; Cloudflare Access client ID/secret headers are required and redirects are manual, so a login redirect is never interpreted as relay success. No public bypass or global service policy is prepared.
- Candidate D1 conversation, lead-accounting, and status state use only the keyed synthetic ID. The provider receives the private test recipient only at the final send call. Free eligibility reads the synthetic FEP conversation while checking recipient-specific send-block/opt-out state against the actual configured recipient. This prevents using restored historical conversations and preserves billing/opt-out protections.
- API `MetaWhatsAppProvider` blocks only the test recipient before all text/template/flow/interactive/list/image/QR/confirmation sends and before media upload. All API webhook/Cron/Queue senders use the guarded provider factory. Admin uses the same exact recipient block; fixed welcome-media/flow/retry diagnostics and all Meta activation mutations are disabled while relay mode is active. Ordinary recipients remain allowed.
- The test path bypasses generic Recovery Mode only for authenticated, HMAC-verified, allowlisted CTWA/language events on `DEPLOYMENT_STATE=ISOLATED_WHATSAPP_TEST`; all other paths/messages retain recovery/isolation denials. Test flow cannot create orders, payment/dispatch state, COD or CAPI events. Shared atomic budget remains10 attempts/one fixed30-minute window; duplicate inbound IDs and uncertain outbound acceptance cannot trigger another send.
- Runtime flags in both production-overlay configs default relay OFF; `PAYMENT_CHOICE_RECOVERY_ENABLED=true`, existing D1/Queue/Cron/R2/callbacks, Hono4.13.16 and all production bindings/triggers are preserved. No migration is added or applied. The current development source remains dependent on0052 and is explicitly not a production build input.

## PASS/FAIL/BLOCKED Comparison

| Requirement | Result | Evidence / remaining gate |
|---|---|---|
| Account/profile and asset lock | PASS (Cloudflare) / PASS (retained Meta lock) | Existing Chrome Cloudflare Profile settings verified `gisupp@gmail.com`; account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. Ads Manager tab retained the locked account/business IDs; the Meta asset lock is otherwise retained from prior accepted read-only verification. No profile substitution or Meta action. |
| Fresh Production API readback | PASS | Cloudflare Deployments showed version `8e9c3192` at100%. Settings show production D1, EVENTS Queue, receipts R2, every-minute Cron, `PAYMENT_CHOICE_RECOVERY_ENABLED=true`, provider true, CAPI false, and no relay config. No values/secrets changed. |
| Fresh Production Admin readback | PASS / source hash BLOCKED | Deployment list shows `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` at100%; settings show production D1/Queue/R2, no Cron/Queue consumer, existing callback/provider settings, no relay config and no `PAYMENT_CHOICE_RECOVERY_ENABLED` variable. Wrangler source is `Unknown (version_upload)`; `versions view` returns100146/no bundle. Quick Edit `bd242216` is non-active. |
| Existing candidate interactive Access | PASS | `GFS Isolated Candidate Preview` (`81c76a39-6961-4a2e-9d75-918b24bf5821`) remains owner-only for `gisupp@gmail.com`, all candidate traffic and previews require login. It has no service-token policy; no Access setting changed. |
| Version-to-artifact association | BLOCKED | The direct version endpoint is100146; unpinned script/content module hashes match non-active `bd242216` and do not match the reproducible `551c2ee` build. No artifact is proven to be active3e4b source. |
| Production API source/D1 compatibility | PASS (local) | Overlay derives from `901f3f6`, Hono4.13.16, and a fresh SQLite schema fixture through0048. Production code has no `whatsapp_lead_accounting`/0052 reference; test-only events do not write Production D1. |
| Production API bindings/triggers and recovery/payment settings | PASS (local config) | Wrangler config retains production D1, EVENTS queue consumer, every-minute Cron and `PAYMENT_CHOICE_RECOVERY_ENABLED=true`; relay false. No migration/config was applied remotely. |
| Production Admin recipient block | PASS (local overlay) / BLOCKED (exact live source match) | Admin branch guards every provider method, blocks fixed diagnostics and Meta mutations during relay. Active deployment's Git SHA is not exposed; confirm source match before deployment. |
| Original webhook signature / transformed relay integrity | PASS (local tests) | Original signature checked before split; transformed body has a separate 32+ character HMAC, timestamp window, exact path, Access headers and manual redirect behavior. Forged/stale inputs fail. |
| Mixed recipients and ordinary customer continuity | PASS (local tests) | Synthetic SQLite run on schema0048 relays only test events, stores only ordinary event IDs in Production D1, and accepts/sends an ordinary response. Test recipient never appears in Production D1 or forwarded body. |
| Recipient isolation across API/Admin/Cron/Queue/direct diagnostics | PASS (local tests) | All provider send/upload variants block only the exact recipient; normal recipients remain allowed. Queue/Cron call sites use the guarded API factory. Admin direct Graph diagnostic sends/Meta mutations return a relay-mode denial before D1/Graph writes. |
| Synthetic candidate state / restored-history safety | PASS (local tests) | Fresh in-memory test DB; candidate conversation/lead state uses keyed synthetic ID; no conversation/lead row keyed by the private recipient; orders/payments/CAPI remain zero. Actual recipient block/opt-out check is retained. |
| Recovery, free-only, FEP opening and atomic budget | PASS (local tests) | Recovery remains on for ordinary candidate paths; only signed isolated test-mode opening can bypass the generic recovery stop. Qualifying opening does not require pre-open FEP; billing/global pause, recipient block, no paid fallback, duplicate/replay, 10-attempt budget and 30-minute bound remain enforced. |
| Remote rollback/relay cleanup | BLOCKED | No production/candidate overlay was deployed, so new-version rollback, callback drain and secret/Access-token cleanup were not executed. Prior accepted candidate rollback proof remains historical only. |
| Cloudflare Access service-auth policy | BLOCKED | Code sends scoped Access headers; existing candidate Access is owner-only and requires login on all URLs. No path-specific service-token application/policy or token was created. |
| Candidate provider/test-recipient provisioning | BLOCKED | Read-only candidate API settings show provider/test mode off, Recovery ON and no provider credential/authorized recipient secret configured. No value was read/copied/generated or placed in tools/source. Owner-private provisioning is part of the consolidated approval. |
| Active Admin source checksum | BLOCKED | Wrangler version/deployment lists, version view, Cloudflare Editor, Git history/tags, local manifests and Actions checks do not prove the active version matches `551c2ee`. Require the active source SHA/bundle before deployment. |
| Live CTWA/FEP provider test | BLOCKED | Attempts0/10; timer not started; no WAMID/provider error, referral, acceptance/delivery/read, actual price, FEP expiry, English/Urdu render, localized buttons or paragraph sequence observed. No mobile greeting was requested. |
| Production/Meta/customer/billing side effects | PASS (unchanged) | No Worker production deployment, relay toggle, Access change, secret write, token rotation, callback/campaign/Meta/D1 migration, customer/order/payment mutation, paid send or support action occurred. |
| Launch | **BLOCKED / NO-GO** | Remote source/Access/credential preflight and mobile initiation are pending. |

## Validation

Newly executed:

- Production API source-base full regression: **334/334 PASS** across26 files, serial run; focused API relay/schema0048 suite **14 passed,1 skipped**; TypeScript build/lint pass; production audit0; API Worker dry-run pass.
- Production Admin source-base full regression: **382 passed,1 skipped** across34 files; focused relay/Meta activation tests pass; TypeScript build/lint pass; production audit0; Admin Worker dry-run pass.
- Current main development branch full regression: **544 passed,1 skipped** across44 files; focused synthetic relay/FEP/budget/meta tests pass; TypeScript build/lint pass; production audit0.
- Node safety suite **52/52 PASS**; protected Label Printer hashes **923 identical,0 changed,0 missing**.
- Worker dry-runs for both production-lineage overlays and both isolated candidates: **PASS**; no upload/deploy.
- No Worker deploy, external Access policy change, secret provisioning, D1 restore/migration, Meta mutation or live message.

## S0-S9 Progress

| Stage | Complete | Remaining | State |
|---|---:|---:|---|
| S0 | 80% | 20% | A06/A10 partial |
| S1 | 100% | 0% | Local accepted only |
| S2 | 0% | 100% | Not accepted |
| S3 | 100% | 0% | Local accepted only |
| S4 | 0% | 100% | Operational exit not accepted |
| S5 | 0% | 100% | Blocked |
| S6 | 0% | 100% | Blocked |
| S7 | 0% | 100% | Blocked |
| S8 | 0% | 100% | Blocked |
| S9 | 0% | 100% | Blocked |

Stage exits remain **2/10 complete,8/10 remaining**. Preserve O01-O23, REV.2, FIN-MO-002,0049-forward-only/unchanged0050, postal, COD Rs.125, six held COD records, EN/UR, GFS-ZERO-MISSED-LEADS-001, GFS-FREE-ONLY-001, GFS-NO-META-AGENT-001, all six registered development findings, new-number lock, Hoja zero-connection, standalone MO Printing, protected Label Printer, and inherited dirty docs/`.audit-local/`.

## Consolidated Narrow Approval Request

The owner selected **Approve conditional rollout** for API commit `8aa7358...` and Admin commit `1634906...`. A subsequent parity correction removed an Admin configuration variable not present in the active Admin settings and advanced that overlay to `8317330...`; the previous approval does not cover this changed artifact. Obtain one updated consolidated approval for the corrected Admin commit. No production action has occurred.

1. Deploy the published API relay-only overlay branch `codex/gfs-relay-api-0048-012` (commit `8aa7358dad74e1dbe426817674146068d19e8a68`) over active API version `8e9c3192-7206-4342-ad54-b0730cbe6138`, and, after updated approval, the corrected Admin relay-block overlay branch `codex/gfs-relay-admin-551c-012` (commit `83173302ffc02706835296c17651c84a7e2e5920`) over active Admin version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1`. Deploy only after read-only Cloudflare identity/version/binding/trigger and exact source verification. **If the Admin source does not match the prepared `551c2ee` baseline, stop and rebase; do not deploy.** Keep new versions100%, no traffic split, migrations, callback/routes, queue/cron, normal customer handling, payments, or campaign changes.
2. Add a path-specific Cloudflare Access Service Auth application/policy for only `getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp`, authorizing one temporary Service Token and the existing `gisupp@gmail.com` interactive owner. Keep the existing broad owner-only candidate Access app unchanged; no public bypass, Admin-host service token, or global service policy.
3. Privately provision only the needed secrets: HMAC relay key and Access client ID/secret on the Production API; exact test-recipient block secret on Production API/Admin; the same HMAC key, provider access token, and authorized recipient on the isolated API. Do not reveal values in chat/logs/tests/docs; do not rotate the existing Meta token. Keep candidate Recovery ON, provider/test-send OFF until the fixed window is armed.
4. After all remote recipient-block, Access, HMAC, D1/0048, ordinary-flow, duplicate, free-only, budget and rollback checks pass, arm one10-attempt/30-minute window. The owner then privately opens the already-running Creeper Seeds CTWA ad on mobile and sends its prefilled greeting. Stop on unknown acceptance/free eligibility, any billing/provider restriction, timeout or10 attempts; no retries/paid fallback.
5. Disable relay/test flags, reconcile callbacks/statuses, verify ordinary delivery, then remove the service token/policy and test-only secrets. Keep the Meta callback and ordinary send path unchanged. Do not infer seven-day delivery from this test.

## Required Owner Manual Step

The existing `gisupp@gmail.com` Chrome profile and Cloudflare identity are verified. Active Admin `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` is at100%, but Wrangler lists Source `Unknown (version_upload)`, `versions view` returns100146/no bundle, Quick Edit selects non-active `bd242216`, local/remote tags/manifests are absent, and `gh` is unavailable. The `551c2ee` commit is 5m13s later and only correlates by release title/time. The owner must provide the exact active deployed source SHA/bundle or authorize a rebase from a verifiable artifact; if that is unavailable, do not deploy Admin and stop relay activation rather than weaken the recipient block. After exact source match, privately provision Worker secrets and the path-scoped Access Service Token through protected Cloudflare mechanisms; do not paste or read back values. Do not initiate the mobile ad greeting until all remote guards pass.
