# GFS-ORDERFLOW-ADMIN-PROVENANCE-014

- Date: 2026-11-30
- Repository: `gardenshop/freeseeds`
- Main branch baseline at task start: `bf092a26047b238ccc2d30baef9f30b879563511`
- Active Production Admin: `getfreeseeds-admin-staging`, version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1`
- Cloudflare account: Get Free Seeds, `cb5066a6d71ecdee0bd7ed8aacb4d3c2`

## Result

**ADMIN SOURCE PROVENANCE UNRESOLVED; ADMIN DEPLOYMENT STOPPED; NO LIVE TEST.** The owner approved the corrected conditional rollout for Admin overlay commit `83173302ffc02706835296c17651c84a7e2e5920`, but that approval remains gated on exact source provenance and private preflight. The active Worker reports `Source: Unknown (version_upload)`; available unpinned script content is proven to be from non-active version `bd242216`, not active `3e4b7c26`. No production/API/Admin Worker, Access policy, token, secret, D1, Meta asset, callback, campaign, or message was changed.

## Identity and Current Runtime

The existing Cloudflare profile page verified `gisupp@gmail.com` in account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. The previously locked Garden Shop/Creeper Seeds/Get Free Seeds assets remain unchanged; no Meta mutation or support action occurred.

Read-only Cloudflare settings show:

- Production API `getfreeseeds-api-staging`, version `8e9c3192-7206-4342-ad54-b0730cbe6138` at100%, D1 `getfreeseeds-staging` at accepted marker0048, existing EVENTS Queue and every-minute Cron, `PAYMENT_CHOICE_RECOVERY_ENABLED=true`, provider enabled, CAPI off, and no relay configuration.
- Production Admin `getfreeseeds-admin-staging`, version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` at100%, production D1/Queue/R2 bindings, no Cron/Queue consumer, existing callback/provider settings, and no `PAYMENT_CHOICE_RECOVERY_ENABLED` or relay variable.
- Existing candidate Access app `GFS Isolated Candidate Preview` remains owner-only for `gisupp@gmail.com` on all candidate URLs/previews. No Service Auth policy/token was created.
- Candidate API settings remain provider/test-send off and Recovery Mode on; provider credentials and the authorized private recipient are not configured. No credential value or contact was read or copied.

## Provenance Methods Exhausted

1. Cloudflare Deployments shows active Admin version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` at100%, uploaded `2026-11-05T05:55:27.281Z`, source `Unknown (version_upload)`, no tag, label `GFS-COD-MO-12 visible COD MO action`.
2. `wrangler versions list` returns the version metadata. The exact official `GET /client/v4/accounts/cb5066a6d71ecdee0bd7ed8aacb4d3c2/workers/scripts/getfreeseeds-admin-staging/versions/3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` returns100146 and no version bundle. `GET /deployments` lists deployment/traffic versions but no source hash.
3. Official unpinned `GET /workers/scripts/getfreeseeds-admin-staging` and `GET /content/v2` returned HTTP200 with ETag `2e0d11a0d962a62b53600bede692255ecbc25325b03ee8db4d3da127c7c4b351`. The raw response bodies were saved only under `C:\Users\nazim\AppData\Local\Temp\kilo\relay-provenance-014`; no source code was printed or committed.
4. The unpinned content module `index.js` was1,323,158 bytes, SHA-256 `6fd900138e8f8aeef51035bf58fa447fb064fa6e226cb4d4aee488f1be4ab49f`. It exactly matches a reproducible Wrangler4.149.0 dry-run of non-active commit `ae4a5cb93fd4a26e396359bcefb31ae4518604c0`, labeled `bd242216` in the Cloudflare Editor/version list. This does not match active3e4b.
5. A pristine checkout of suspected source commit `551c2eec1c621616e6e3c7aa07336049412fe430` was rebuilt using its historical lockfile, Wrangler4.149.0, and compatibility date2026-09-27. Its `index.js` was1,310,289 bytes, SHA-256 `651eaeb3199f1809b1ca6dae93e45e066eac0738f3a7135ac97d205be3e1c838`, not the unpinned Cloudflare module hash.
6. Commit551c2ee (“feat: show COD MO action on order details”) was created `2026-11-05T11:00:40+05:00`, 5m13s after the Worker upload. Matching title/time is not proof of identical upload content. The historical lockfile pins Hono4.13.13; the prepared overlay pins Hono4.13.16 per the current invariant.
7. No local `.github/workflows`, release manifest, local/remote tag or checksum maps active3e4b to a Git commit. `gh` is not installed, so GitHub Actions artifacts could not be queried. The only existing direct-API credential was the Wrangler OAuth in the local config, whose scopes include Worker/script write permissions. It was used only for the requested GETs; no credential value was printed, created or changed and no write API was called. No separately scoped read-only token was available; do not perform further API retrieval under this credential.

**Provenance conclusion:** The unpinned content endpoints are demonstrably non-active. The active Admin source cannot be established by the available official APIs/build records. Do not deploy Admin commit8317330 to active3e4b on timestamp/label correlation alone.

## Safe Alternatives

- **Active-bundle patch:** not available; the version-specific GET returns100146 and no active bundle. The `bd242216` content cannot be treated as active source.
- **Known-source Admin replacement/canary:** overlay branch `codex/gfs-relay-admin-551c-012` commit `83173302ffc02706835296c17651c84a7e2e5920` is fully tested on its source base. It can be considered for an isolated owner-only canary with synthetic D1 and provider off, then a separate approved Production replacement with rollback. That is a changed artifact and requires separate approval; no canary/deployment was performed in this task.
- **Access-only alternative:** insufficient. Access cannot inspect recipient values in Worker/D1 payloads; blocking broad Admin routes could interrupt ordinary Admin operations and still does not prove every send path. No recipient-protection bypass is safe.

**Smallest safe action now:** retain current Production Admin/API versions and normal customer handling. Obtain the original upload artifact/build manifest that maps active version3e4b to source, or separately authorize a known-source Admin replacement/canary. Do not relay, send, or activate the mobile greeting until Admin recipient blocking is deployed and remotely verified.

## Conditional Rollout Status

The corrected Admin artifact commit8317330 has conditional owner approval, but exact source provenance is unresolved. A protected path-scoped Access Service Auth application, temporary service token, shared relay HMAC secret, provider credential, and private test-recipient provisioning are not present. Do not enter credentials in chat; configure only through approved protected secret mechanisms after source approval.

If a future deployment is authorized, preserve API version8e9c/Hono4.13.16/payment recovery true/D1 marker0048/Cron/Queue, existing callback and ordinary recipients. Deploy only the API relay branch `codex/gfs-relay-api-0048-012` commit `8aa7358dad74e1dbe426817674146068d19e8a68` and the then-approved Admin source. Enforce the one-contact, atomic10-attempt/30-minute window, stop on unknown acceptance/free eligibility/billing, disable and reconcile callbacks, remove temporary Access/secret material, and verify normal handling. No migration, Meta re-registration, paid fallback or seven-day claim.

## PASS/FAIL/BLOCKED

| Requirement | Result |
|---|---|
| Existing GISUPP profile and Cloudflare account identity | PASS |
| Active Admin Worker/version/traffic identity | PASS |
| Exact active Admin source provenance | BLOCKED; APIs expose no version-pinned bundle and unpinned content is non-active |
| Minimum-scope API credential | BLOCKED for further retrieval; existing Wrangler OAuth has write scopes, although only GETs were called |
| Production API/D1/Queue/Cron/Recovery baseline | PASS (read-only) |
| API relay and D1-0048 compatibility overlay | PASS (local tests/build/dry-run) |
| Admin recipient/diagnostic guard overlay | PASS (local tests/build/dry-run); active source match BLOCKED |
| HMAC, mixed recipients, ordinary response, replay, recipient blocks | PASS (local synthetic tests) |
| Host/path Access Service Auth | BLOCKED; no policy/token created |
| Private provider/recipient provisioning | BLOCKED; no values supplied or read |
| Live message attempts/window | PASS (zero attempts; no window started) |
| Referral, provider acceptance/delivery, pricing/FEP expiry, EN/UR rendering | BLOCKED; not observed |
| Production/Meta/D1/customer/financial mutation | PASS (none) |
| Launch | **BLOCKED / NO-GO** |

## Validation and S0-S9

- Main suite **544 passed,1 skipped**; API source-lineage suite **334/334**; Admin suite **382 passed,1 skipped**.
- Node safety **52/52**; TypeScript build/lint pass; production dependency audit0; API/Admin/isolated Worker dry-runs pass.
- Protected Label Printer hashes **923 identical,0 changed,0 missing**.
- No Production deployment, Access policy/token, secret, D1 migration/query, Meta change, live send, WAMID or FEP/pricing evidence.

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

Overall stage exits remain **2/10 complete,8/10 remaining**. Preserve O01-O23, REV.2, FIN-MO-002,0049-forward-only/unchanged0050, postal requirements, COD Rs.125, six held COD records, EN/UR, three GFS guarantees, new-number lock, Hoja zero-connection, standalone MO, protected Label Printer and inherited dirty docs/`.audit-local/`.
