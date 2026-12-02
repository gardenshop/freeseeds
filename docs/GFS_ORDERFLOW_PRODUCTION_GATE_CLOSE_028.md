# GFS-ORDERFLOW-PRODUCTION-GATE-CLOSE-028

Date: 2026-12-02
Repository: `gardenshop/freeseeds`
Branch baseline: `codex/gfs-order-001-rev2` at `6f0dbbe43584d32db2dbb598971fd083cbfb4ccd`
Integrated source: `581eab69b13f219edf47e5cff607c83f85fa6ec6`

## Disposition

**Canonical resource mapping and local config correction PASS. API/Admin Recovery version uploads completed without deployment; Worker-level Version URLs are disabled on both. Production activation remains STOPPED.** No migration, traffic/deployment assignment, Access/binding/secret change, or live message occurred.

## Verified Canonical Mapping

Owner confirmed the staging-named resources are canonical. Targeted Dashboard/version metadata, Wrangler account identity, inventory, and the Resource Registry agree:

| Resource | Canonical identity | State |
|---|---|---|
| Cloudflare account | Get Free Seeds / `cb5066a6d71ecdee0bd7ed8aacb4d3c2` | Wrangler identity matched `gisupp@gmail.com`; other account was not targeted. |
| API Worker | `getfreeseeds-api-staging` | Active `8e9c3192-7206-4342-ad54-b0730cbe6138`, traffic100%. |
| Admin Worker | `getfreeseeds-admin-staging` | Existing split observed as `3e4b7c26`93.8% / pre-existing `de0425d2`6.2%; Task028 did not change it. |
| D1 | `getfreeseeds-staging`, `17b7e9f6-e08b-4bff-a756-10de30b49ab1` | Bound to canonical API/Admin; schema0048 before cutover. |
| R2 | `getfreeseeds-receipts-staging` | Existing receipt bucket; unchanged. |
| Queue | `getfreeseeds-events-staging`, `7cf7cec3-e79c-42cf-a13a-55aa3b3d5524` | Two producers, one consumer. |
| DLQ | `getfreeseeds-events-staging-dlq`, `4e0ec451-3b62-4fe5-b074-9ee2c5f9af7a` | Preserved; no redrive or consumer changes. |
| Cron | API `* * * * *`; no Admin Cron | API trigger and registry agree; unchanged. |
| Admin Access | `Get Free Seeds Admin Staging` app `ea91b1bf-02c1-46d3-921a-ea2f507fb150`; owner policy `b3acdd4f-9767-4d28-a55d-0a8e771d476c` | Existing policy covers canonical Admin Worker and preview destinations; no Access change. |
| Callback | Existing API staging webhook URL | Active Admin metadata and corrected local config match; no callback change. |

The local `wrangler.production.jsonc` API/Admin configs now use the verified canonical resource identifiers; separate `*-prod` resources were not created, renamed, or switched. Both normal and Recovery configs set `preview_urls:false`; Recovery sets `RECOVERY_MODE=true`, keeps signed API webhook ingress enabled, and leaves CAPI/relay/intent automation off.

## API Recovery Upload

- API Recovery version: `0851c4bf-1d85-4e0e-9a08-f94ff660aa8d`, #131, remote script ETag `87ab609804ac065a8a9d9f1a5fedd653ef79f316e17776b168978bdb52503140`.
- Admin Recovery version: `e377e637-c882-4e72-9999-b7e0e61214d6`, #125, remote script ETag `0004bd21e43853beee51c574785de4b5adaa9b471befb49283a7b0c4eda1df2a`.
- Both readbacks show the expected canonical D1/R2/Queue bindings and Recovery/CAPI/relay/automation flags. Secret binding names are present; values were not read. Cloudflare metadata still reports `has_preview=true` for each, but the Worker-level Version URLs switch is now unchecked/off on both Workers. No preview URL was opened or tested.
- API Dashboard confirms Production Worker URL ON and Preview URLs OFF; Admin confirms Production Worker URL ON, Preview URLs OFF, and the existing Access policy applies. No route, split, promotion, binding, secret or Access change was made. API active `8e9c3192` remains100%; the new Recovery versions show no assigned traffic.
- Admin Dashboard request-share metrics showed `de0425d2`5.8%/`3e4b7c26`94.2%; Wrangler’s latest deployment assignment remains baseline `3e4b7c26`100%/candidate `de0425d2`0%. No Task028 deployment altered either. Treat this reporting discrepancy as a cutover gate; do not change traffic.

## Manual Preview Containment

Cloudflare documents a Worker-level [Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/) switch: **Workers & Pages -> Worker -> Settings -> Domains & Routes -> Version URLs -> Disable**. It disables Version URLs and aliases for all versions of that Worker, not just a particular version, while preserving the production workers.dev route. Wrangler4.149.0 has no `versions delete` command; the version menu has no per-version disable/delete item. The owner disabled Version URLs on both API/Admin Workers; Production Worker URLs remain ON. The switch does not change traffic, bindings, secrets or Access.

No preview URL was visited. `versions upload` did not apply `preview_urls:false` to the Worker-level setting; the separate Dashboard Version URLs switch is the authoritative preview-routing control. Keep both Worker switches OFF and both Production Worker URLs ON. Do not promote, split, delete through an unverified endpoint, or re-enable Version URLs.

## Task028 Validation

| Check | Result |
|---|---|
| Canonical resource mapping | PASS; IDs/names checked against the registry and active API/Admin metadata. |
| Corrected normal/Recovery config invariants | PASS, focused3/3. |
| API/Admin normal and Recovery Wrangler dry-runs | PASS,4/4; all four profiles built locally. |
| API/Admin Recovery version uploads | PASS (inactive only); IDs/ETags above; `has_preview=true` metadata, Version URLs disabled on both Workers, no traffic assignment. |
| Preview URL routing | PASS | Worker-level Version URLs OFF on API and Admin; Production Worker URLs ON. |
| Active Admin traffic interpretation | BLOCKED for cutover | Dashboard request-share metrics and Wrangler deployment assignment disagree; no route mutation was performed. |
| Active API traffic | PASS; `8e9c3192` remains100%. |
| Production migrations/activation/live CTWA | NOT AUTHORIZED / NOT RUN. |

Task027 retained results remain553 passed/1 skipped, Node safety63/63, TypeScript/build/lint, full and production audits0, API artifact SHA `0b4b516daf34966f11a577a70ed4bc73c2931b5a70c260c3f384af767610db4a`, Admin artifact SHA `fd429ca229280388b784f674ee3ad2af3459a115bf4f218a36784c36e5695fb2`, and protected Label Printer hashes923/923. Task028 changed configuration/docs only; no application source or dependencies changed.

Production migration/launch remains **NO-GO**. Version URLs are disabled and both Recovery versions are uploaded inactive, but the Admin deployment traffic discrepancy, unresolved financial/postal gates, fresh-backup requirement, and separate cutover authorization remain open.
