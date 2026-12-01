# GFS-ORDERFLOW-RELEASE-CANARY-024

Date: 2026-12-01

**Result: conditional read-only production canary PASS; full production promotion/migration BLOCKED and not authorized.** No ordinary production traffic was routed to the candidate. No financial, operational, provider, Graph, D1, Access, Meta, relay, callback, or message mutation occurred.

## Identity and Preflight

- `chrome-devtools_list_pages` was called first in the existing GISUPP profile. Cloudflare identity matched Get Free Seeds account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`.
- Production Worker: `getfreeseeds-admin-staging`; baseline version `3e4b7c26-c36c-4d1c-baeb-d26629a9b4a1` at100% before canary. Previous zero-weight version `ce023b54-4d38-43e5-842e-faa706e7606c` was in the active deployment.
- Wrangler's version-deployment dry-run could not resolve the legacy active baseline through the newer Versions API (`100146 version not found`); it failed before mutation. The supported Cloudflare Dashboard Split Versions UI was then used to attach the accepted version at0% and retain baseline3e4b7c26 at100%.
- Worker Access policy requires the GISUPP operator on all Worker URLs; the `/health` hostname path has a separate Service Auth policy and was not used or bypassed. Preview/Version URLs are disabled. No Access policy, URL/Access route, custom domain, binding, secret, cron, queue consumer, or D1 configuration was changed. The active two-version set changed only by replacing the inactive zero-weight `ce023b54` slot with the new zero-weight canary; its version remains in history.
- Production config `apps/admin/wrangler.jsonc` SHA-256: `9844D585EC5D51291A1454CBA86946B2CC44E45449959008024B05582204E05A`. Known-source artifact SHA-256: `582F0400307709A5FA5BC7B89818A16B1DC2B07CC66C3F05EB196463D2527D39` (1,333,764 bytes). The artifact matches the accepted TID source and was uploaded to the existing Worker only.

## Canary Routing

- Uploaded version: `de0425d2-44b4-47ed-a276-c89eaa01c7cb`.
- Cloudflare version override: `Cloudflare-Workers-Version-Overrides: getfreeseeds-admin-staging="de0425d2-44b4-47ed-a276-c89eaa01c7cb"` from the owner-authenticated existing production Admin page.
- Configured default weights during canary: baseline `3e4b7c26…`100%, candidate `de0425d2…`0%. The old inactive `ce023b54…` zero-weight version was replaced in the active two-version set and remains in version history. The dashboard's observed candidate request share (6.2%) came from the owner override requests; it was not a general traffic split. Baseline remained the only default-routed version.
- The candidate Orders response included the candidate-only TID acknowledgment script marker absent from the baseline UI. The candidate version row recorded requests with zero errors. Version override headers were cleared after testing; no automatic promotion occurred.
- The production UI loaded two same-origin read GETs. Additional version-overridden page/API pagination, payment-status and fulfillment filters returned HTTP200. Three earlier exploratory requests returned400 because the probe used unsupported page sizes/status; after switching to the documented page sizes and status values they returned200. These were input-validation responses, not a source/runtime defect; no write occurred.
- The canary completed with more than two authenticated reads: Orders UI, its two underlying list/detail GETs, and additional all-orders, pagination, payment-status, and fulfillment filters. Valid GET checks returned HTTP200. The in-page read-only harness recorded GET-only same-origin requests, zero blocked writes and zero external requests.
- Three initial probe queries returned HTTP400 because the test harness supplied unsupported page sizes/status values. They were corrected to supported page sizes/status values; corrected read-only queries returned HTTP200. These were expected input-validation responses, not a source/runtime defect; no D1 change or side effect resulted.

## Compatibility and Protections

- Existing production UI exposed COD MO, labels, tracking and Orders controls; the known-source canary preserves these and adds the finalized TID same-provider/cross-provider guard and acknowledgment UI. This is a UI/route comparison only; it does not prove exact historical binary/source parity for active version `3e4b7c26`.
- The candidate version uses the existing schema0048-compatible TID code; no migration was run. TID normal-mode synthetic tests remain local, with `RECOVERY_MODE=false` and the explicit schema48 marker. Production financial/operational writes were not attempted.
- The canary was read-only. No Graph request, provider send, CAPI event, relay call, payment/COD/fulfillment action, customer mutation, or D1 write occurred. No real order fields, screenshots, or access credentials were recorded.
- The current default route remains baseline3e4b7c26 at100% with candidatede0425d2 at0%. This canary is not production promotion.
- `/health` was intentionally not used in this production canary because it is covered by the separate Service Auth health policy; the owner-only Orders/API routes supplied the canary reads. No Service Auth token was consumed or provisioned.

## Release Decision

- Option A is the shortest Admin TID correction: known-source code on schema0048, no migration, same existing Admin Worker. It is suitable for a separately authorized Admin release only after production route/source parity and rollback gates are accepted.
- Option B is safer for the broader WhatsApp/lead-accountability launch than further temporary relay development because it coordinates the REV.2 API/Admin protections and avoids a drifting intermediate Worker. It requires a fresh encrypted backup, migration rehearsal/readback, `0049` forward-only, `0050` unchanged, then `0051`/`0052`; none was run here. TID alone has no `0049–0052` dependency.
- Recommendation: stop temporary relay development and plan one coordinated REV.2 launch after the remaining source-parity/backup/authorization gates. Keep the existing Admin version3e4b7c26 as rollback. No full promotion, migration, relay activation, Service Auth/HMAC provisioning, or live send is authorized under this task.
- Future limited canary stop conditions: any identity mismatch, candidate/version marker mismatch, non-200 for an expected read, any non-GET request, any outbound provider/Graph traffic, any D1/write/flag change, missing version telemetry, or failed rollback path. Restore the prior production version/routing immediately on any discrepancy.

## Tests and Publication

- Fresh in this task: owner identity/read-only production canary and canary-specific version override evidence.
- Retained from task023: Admin428 passed/1 skipped; TID34/34; Recovery40/40; Access12/12; full/production dependency audits0; build/lint/dry-runs pass.
- Retained baselines: Main544 passed/1 skipped; API334/334; Node52/52. No source change occurred in this task.
- Protected hashes: 923/923 identical.
- Admin branch/remote: `codex/gfs-relay-admin-551c-012` at `6b1efcc4d17b0521891e70116c9e8196897e9da4`.
- Main branch/remote before this report: `codex/gfs-order-001-rev2` at `0b50ca9e24fdb5e3658bb92f4851de7da94e7167`.
- API branch/remote unchanged at `8aa7358dad74e1dbe426817674146068d19e8a68`.
- S0 remains80%; S1/S3 local100%; S2/S4-S9 operational exits0%; stage exits2/10. No production rollout approval is requested or inferred.
