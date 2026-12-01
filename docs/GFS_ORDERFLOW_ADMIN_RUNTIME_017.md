# GFS-ORDERFLOW-ADMIN-RUNTIME-017

- Date: 2026-12-01
- Main: `codex/gfs-order-001-rev2`, starting SHA `5555abda220c0bf392108c99c3768f1760427fa1`
- Admin: `codex/gfs-relay-admin-551c-012`, source SHA `de6f132824868782e980dd94297b62bb1a740da2`
- API overlay: `codex/gfs-relay-api-0048-012`, SHA `8aa7358dad74e1dbe426817674146068d19e8a68`
- Production Admin rollback: `3e4b7c26`; API baseline: `8e9c3192`; production schema0048

## Disposition

**WRANGLER AUTH PASS / ISOLATED CANDIDATE DEPLOY PASS / ANONYMOUS ACCESS CHALLENGE PASS / OWNER RUNTIME ACCEPTANCE BLOCKED / PRODUCTION AND RELAY NO-GO.** Only the isolated Admin candidate was deployed. Production Admin/API, relay, credentials, Meta and campaigns remain unchanged. No live message or timer.

## Authentication and Deployment

- Existing Wrangler OAuth was already active; no `wrangler login`, credential refresh, token rotation or API token was created. `wrangler whoami` matched `gisupp@gmail.com` and Get Free Seeds account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`.
- Wrangler also listed a second account. All mutating commands were pinned with process-only `CLOUDFLARE_ACCOUNT_ID=cb5066a6d71ecdee0bd7ed8aacb4d3c2` and the candidate config's identical `account_id`; no command targeted another account. No token value was read or disclosed.
- Admin source `de6f132824868782e980dd94297b62bb1a740da2`, candidate config SHA-256 `C57B12E1D524675B2328C7AC69F68A9FA7BB270EBB675E2CE8818BD906E3CE3E`, and compiled bundle SHA-256 `D38BD4B6D1ED5EC502B3CC9DC02A12D518FB6C585A28702361E166D5E4573422` matched the accepted task016 artifact/config.
- Deployed only `apps/admin/wrangler.safe-candidate.jsonc` with `--keep-vars --strict` to Worker `getfreeseeds-admin-safe-016`. Cloudflare version `967f6d64-e240-4901-8690-02bc67c830d1`, deployment `e16d5582-6393-4c02-b1e0-d0654b4d6013`, and100% of this new candidate Worker. Deploy output: 1,290.49 KiB upload, 237.94 KiB gzip, 12 ms startup.
- Read-only Wrangler deployment history confirmed version `967f6d64-e240-4901-8690-02bc67c830d1` at100%. Exact bindings/flags: only candidate D1 `getfreeseeds-admin-safe-016-synthetic`; `ISOLATED_ADMIN_SAFE_CANDIDATE`, Recovery Mode true, owner email allowlist, candidate D1 ID; Meta provider/CAPI, relay and reference automation false. No Queue/R2/payment binding, production route, preview URL, secret or token was added.

## Candidate D1 and Access

- Original restore target `getfreeseeds-v2-restore-fep-002` remains276.72 MB and untouched. New D1 `a9d031fc-72b1-40b2-9f66-b67faff18762` was migrated only through0047 and seeded with the synthetic schema0048 sidecar.
- Aggregate-only readback confirmed marker1/schema48, synthetic customer count1, order count2, and zero leads, payments, receipts, attribution, CAPI, WhatsApp events/conversations, outbound messages, outbox jobs, duplicates, COD details and MO receipts. The three bootstrap payment-method rows are disabled and destination-free. No customer/order row values were queried.
- Exact-host owner-only Access app `GFS Admin Safe Candidate 016` (`86d33132-ec66-4792-a472-5faeb65d2bbb`) uses the existing single-email `Get Free Seeds Admin Operator` policy. No policy edit, bypass or Service Auth policy was added.
- Credentialless GET to candidate `/health` returned the Cloudflare Access sign-in page, `Sign in to GFS Admin Safe Candidate 016`. Anonymous edge traffic is challenged before the Worker.

## PASS / FAIL / BLOCKED

| Requirement | Status | Evidence / remaining |
|---|---|---|
| Wrangler identity | PASS | Existing OAuth active; exact target Get Free Seeds account confirmed. Process-scoped account ID used on writes. |
| Candidate deployment/version | PASS | Version `967f6d64-e240-4901-8690-02bc67c830d1` at100%; one D1 binding; Recovery ON; provider/CAPI/relay OFF; previews disabled. |
| Synthetic D1 isolation | PASS | Marker48, one synthetic customer/two synthetic orders, operational evidence counts0; no restored records read. |
| Anonymous Access denial | PASS | Credentialless HTTP request received the candidate Access sign-in page. |
| Authenticated owner `/health` HTTP200 | BLOCKED | Chrome DevTools MCP tools are not exposed in this session; no owner-authenticated browser request was made. |
| Authenticated Orders/read allowlist | BLOCKED | Requires the existing owner Chrome profile; local tests cover the exact synthetic reads. |
| Remote mutation/provider/Graph denial | PASS locally / remote BLOCKED | Recovery suite40/40 blocks all registered state-changing routes, every provider send method and Meta paths. No authenticated remote negative request was sent. |
| Production Admin compatibility | BLOCKED | Local source/feature tests pass and live UI/settings were read-only compared, but exact deployed source/route parity for active3e4b remains unknown. Resolve before promotion. |
| Production/API/relay/CTWA | BLOCKED / not done | No production Worker/D1/route mutation, service auth, HMAC/provider credential, relay activation, test timer or send. |

## Owner Runtime Acceptance

The only outstanding candidate action is owner-authenticated browser acceptance. Use the existing `gisupp@gmail.com` Chrome profile, not a blank/replacement profile:

1. Open `https://getfreeseeds-admin-safe-016.get-free-seeds.workers.dev/health` and complete the existing Cloudflare Access sign-in in that profile. Do not send an OTP or credential in chat.
2. Confirm HTTP200, `ok=true`, and state `ISOLATED_ADMIN_SAFE_CANDIDATE`.
3. Open `/orders` and confirm only the two synthetic records are shown; do not export or inspect unrelated customer data.
4. Confirm a state-changing action is rejected with503 by Recovery Mode and that no provider/Meta send is possible. Do not attempt any operation outside this isolated candidate.

Production promotion remains blocked until candidate acceptance passes and unexplained live compatibility gaps are resolved. Production API relay, Service Auth/HMAC/provider provisioning, and CTWA remain off. Preserve rollback target3e4b7c26.

## Tests and Project State

- Admin full regression422 passed/1 skipped; recovery suite40/40; API334/334; Node safety52/52; build/lint/production dependency audit and candidate/production dry-runs passed.
- Main source was unchanged; its baseline remains544 passed/1 skipped. Protected hashes923/923 unchanged; no Label Printer, standalone MO Printing, or Hoja source changes.
- Git branches before this report: Admin `de6f132824868782e980dd94297b62bb1a740da2`, API `8aa7358dad74e1dbe426817674146068d19e8a68`, main `5555abda220c0bf392108c99c3768f1760427fa1`. See remote SHA verification after the report commit.
- S0 remains80% complete/20% remaining; S1/S3 local100%; S2/S4-S9 operational acceptance0%; stage exits2/10. Candidate deployment is not a production stage exit.

**Launch decision: NO-GO.** Candidate is deployed but owner runtime acceptance and production compatibility review remain pending. No production replacement, relay activation or live CTWA send is authorized by this report.
