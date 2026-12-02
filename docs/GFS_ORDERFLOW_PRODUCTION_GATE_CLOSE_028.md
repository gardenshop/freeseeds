# GFS-ORDERFLOW-PRODUCTION-GATE-CLOSE-028

Date: 2026-12-02
Repository: `gardenshop/freeseeds`
Branch baseline: `codex/gfs-order-001-rev2` at `6f0dbbe43584d32db2dbb598971fd083cbfb4ccd`
Integrated source: `581eab69b13f219edf47e5cff607c83f85fa6ec6`

## Disposition

**Canonical resource mapping and local config correction PASS. API Recovery version upload BLOCKED by a public Version URL. Admin Recovery upload and production activation remain STOPPED.** No migration, deployment, route/traffic change, Access/binding/secret change, Admin upload, or live message occurred.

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

- One authorized API `versions upload` completed for `getfreeseeds-api-staging`; no deploy/split/promotion followed.
- Remote version readback confirmed the expected code/bindings, `RECOVERY_MODE=true`, provider ingress enabled, CAPI/relay/intent automation off, and secret binding names (values not read).
- **Stop condition:** Cloudflare returned `has_preview=true` despite `preview_urls:false`. The inactive version may expose production D1/R2/Queue/secret bindings. No preview URL was opened or tested. Its version ID and any URL are intentionally omitted from this shared report until containment.
- Dashboard shows the active API version `8e9c3192` at100%; the uploaded Recovery version is Ready but has no active traffic percentage. No Admin Recovery version was uploaded.

## Manual Preview Containment

Cloudflare documents a Worker-level [Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/) switch: **Workers & Pages -> `getfreeseeds-api-staging` -> Settings -> Domains & Routes -> Version URLs -> Disable**. It disables Version URLs and aliases for **all versions of this API Worker**, not only the new version. It preserves the existing workers.dev production callback route and does not change active traffic, bindings, secrets, or Access. The current Dashboard More Options menu has only Promote/Split/View logs, and Wrangler4.149.0 has no `versions delete` command.

The owner authorized the API Worker-wide Version URLs disable, but the Dashboard Domains route now reports the Dashboard temporarily unavailable, so no preview containment change was made. Manually disable API Version URLs and confirm the Worker setting is Disabled while the API remains `8e9c3192` at100%. Because `versions upload` ignored `preview_urls:false`, also disable Version URLs for `getfreeseeds-admin-staging` before any Admin Recovery upload. Do not promote, split, delete through an unverified endpoint, or visit the preview URL. If the worker-wide setting is not acceptable or cannot be applied without changing other production settings, stop for separate owner authorization.

## Task028 Validation

| Check | Result |
|---|---|
| Canonical resource mapping | PASS; IDs/names checked against the registry and active API/Admin metadata. |
| Corrected normal/Recovery config invariants | PASS, focused3/3. |
| API/Admin normal and Recovery Wrangler dry-runs | PASS,4/4; no upload except the authorized API Recovery version. |
| API Recovery upload | BLOCKED; remote metadata has `has_preview=true`. |
| Admin Recovery upload | STOPPED pending preview containment. |
| Active API traffic | PASS; `8e9c3192` remains100%. |
| Production migrations/activation/live CTWA | NOT AUTHORIZED / NOT RUN. |

Task027 retained results remain553 passed/1 skipped, Node safety63/63, TypeScript/build/lint, full and production audits0, API artifact SHA `0b4b516daf34966f11a577a70ed4bc73c2931b5a70c260c3f384af767610db4a`, Admin artifact SHA `fd429ca229280388b784f674ee3ad2af3459a115bf4f218a36784c36e5695fb2`, and protected Label Printer hashes923/923. Task028 changed configuration/docs only; no application source or dependencies changed.

Production migration/launch remains **NO-GO** until Version URLs are disabled for the API Worker, the Admin Recovery version can be uploaded without a public preview, and the separate financial/postal/cutover authorization gates in `GFS_ORDERFLOW_REV2_CUTOVER_READY_027.md` are closed.
