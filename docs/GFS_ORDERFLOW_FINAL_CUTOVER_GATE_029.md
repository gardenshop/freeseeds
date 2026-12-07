# GFS-ORDERFLOW-FINAL-CUTOVER-GATE-029

Date: 2026-12-02
Repository: `gardenshop/freeseeds`
Branch: `codex/gfs-order-001-rev2`
Source commit: `715a328` (`fix: archive Recovery webhook payloads durably`)
Source parent: `9a567ba2508bbc0cb9ab176154661f08a487ce74`

## Disposition

**Task029 local API Recovery durability repair and synthetic acceptance PASS. Production cutover remains NO-GO.** The previously uploaded API Recovery version `0851c4bf-1d85-4e0e-9a08-f94ff660aa8d` predates this repair and is not cutover-safe. A corrected artifact was built locally only; its replacement upload requires separate narrow authorization. No production migration, Worker upload/deployment, route or traffic change, relay/CAPI activation, live message, or financial action occurred.

## Repair and Data Handling

- While API Recovery Mode is active, signed inbound payloads containing message or status events are archived under `recovery-inbound/<sha256>.json` in the already-bound private `RECEIPTS` bucket. The exact raw signed body is content-addressed; R2 metadata records purpose/hash, and storage is read back and rehashed before the webhook is acknowledged.
- Existing `whatsapp_events` stores a hash-only D1 marker. If R2 persistence/readback fails, the handler returns HTTP503 with `Retry-After: 60`; it does not return success. A later provider retry can complete the same content-addressed write and marker idempotently.
- After all five schema0052 accounting tables exist, the API scheduled Recovery path reads at most100 pending envelopes per tick, verifies object metadata and SHA-256, parses the archived payload, replays idempotent webhook persistence, reconciles corresponding deferred inbound accounting/status evidence, and marks the marker reconciled only when no relevant work remains. It performs no outbound send. Older 0048-0051 Recovery ticks leave archived envelopes pending until the full accounting schema is available.
- Payloads remain in the existing private bucket after reconciliation. This change adds no automatic expiration or seven-day retention promise. Retention/deletion requires an authorized disposition and must account for unresolved recovery evidence. Raw bodies contain customer/provider data and must never be copied into D1, logs, fixtures, screenshots, or reports; tests use synthetic identities and bodies only.
- No new bucket, binding, D1 migration, public URL, route, secret, or customer-data read was introduced. Hoja Seeds remains unconnected; the canonical new-number WhatsApp lock remains unchanged.

## Validation

| Check | Result |
|---|---|
| Full Vitest | PASS: 558 passed, 1 skipped, 46 files. |
| TypeScript | PASS: `tsc --noEmit`. |
| ESLint | PASS. |
| API Recovery Wrangler dry-run | PASS; 1,375,496-byte `index.js`, SHA-256 `48fa1babc4993fb49bb2fbec667ee11ae9c55ccfddf96ac890f5286bab437b84`. |
| API Recovery config | SHA-256 `1e8e9ee00cf77b486e845e92fbfdb88f8a66d7a7c2ea6c79f4cfa06514ea3f26`. |
| Synthetic coverage | PASS: durable raw-body readback, hash/metadata validation, failed-store non-acknowledgment/retry, mixed message/status replay, and 101 envelopes processed as 100+1. |
| Protected Label Printer manifest | PASS: 923 identical, 0 changed, 0 missing; manifest remains untracked and excluded. |

The first full-suite run exposed the 101-envelope test exceeding Vitest's default 5-second per-test timeout and duplicated identical retry coverage. The duplicate was removed and the backlog test now has a 15-second bound; the subsequent full suite passed. The supported npm PowerShell shim is blocked by the host's Restricted policy; validation invoked the installed Node entry points directly, without changing policy.

## Production State and Blockers

- Canonical target remains Get Free Seeds account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`, API `getfreeseeds-api-staging`, Admin `getfreeseeds-admin-staging`, and D1 `getfreeseeds-staging` (`17b7e9f6-e08b-4bff-a756-10de30b49ab1`). This report is source/test/build evidence, not fresh external identity verification or a claim that these resources were mutated.
- API remains active on `8e9c3192-7206-4342-ad54-b0730cbe6138` at100%. API Recovery `0851c4bf-1d85-4e0e-9a08-f94ff660aa8d` and Admin Recovery `e377e637-c882-4e72-9999-b7e0e61214d6` remain the Task028 uploaded inactive versions; neither contains the Task029 correction. Preview/version URLs remain disabled under Task028; do not access them or enable them.
- Admin deployment assignment and Dashboard request-share metrics remain discrepant; reconcile before any cutover. Preserve both historical PAID/APPROVED reconciliation holds, COD Rs.125, payment/receipt history, COD and fulfillment safeguards, billing pauses, free-only enforcement, and CAPI/relay OFF.
- The isolated fep-003 encrypted backup and `0049` -> unchanged `0050` -> `0051` -> `0052` rehearsal remain accepted and immutable. Do not repeat export/restore. A fresh authorized encrypted backup is required immediately before any separately approved production migration.
- Production migration/activation remains NO-GO pending Admin traffic reconciliation, current source/config/binding and rollback preflight, financial/TID evidence disposition, applicable postal requirements, fresh backup timing, and a separate consolidated cutover authorization. No live WhatsApp/CTWA send or relay action is included.

## Corrected Artifact and Replacement Gate

The local API artifact was produced with Wrangler4.149.0 from the Task029 source and `apps/api/wrangler.cutover-recovery-027.jsonc`; it binds the existing D1/R2/Queue and Recovery settings. It is held only under `C:\Users\nazim\AppData\Local\Temp\kilo\gfs-orderflow-task029-final\api-recovery`. No Admin artifact change is required for this API-only source repair.

The corrected API Recovery artifact is **not uploaded**. Before one replacement upload, obtain specific authorization for only that upload, verify the visible Cloudflare identity/account before the mutation, confirm exact Worker/config/bindings and preview URL containment, preserve current secrets/variables through the supported strict keep-vars upload path, then independently read back the new immutable version ID, artifact/config identity and zero traffic assignment. Do not attach/deploy/split traffic, change Worker URLs, migrate D1, or test a preview under upload-only authorization. If any identity/config/preview check differs, stop before upload. Existing stale Recovery version must not be treated as corrected fallback.

## Cutover Sequence (Runbook Only; Each Production Write Separately Authorized)

1. Reconcile Admin assignment/request-share evidence and all current Worker IDs, source/config provenance, bindings, Access, Recovery flags and version URL settings. Verify Get Free Seeds account identity before each external mutation; never use the Hoja-linked account.
2. Resolve financial/TID holds and postal/provider requirements without fabricating evidence or altering historical rows. Keep CAPI, relay, Meta Agent, campaigns, payments and live sends outside authorization unless separately named.
3. Before any production migration, verify the existing encrypted backup by SHA, recovery-key decrypt, in-memory SQLite quick/FK, schema compatibility and financial aggregates. Age alone is not expiry. Immediately before migration, verify a current D1 Time Travel recovery point covers changes since the snapshot. Re-export only if integrity/compatibility or Time Travel coverage is insufficient, or if the change is destructive; never overwrite prior artifacts or restore production automatically.
4. Under one explicit consolidated cutover authorization, upload corrected API Recovery and compatible Admin Recovery versions, verify full version IDs/config/secret names/bindings and preview containment, then deploy Recovery-only according to the approved sequence. API inbound R2 archival must be confirmed before accepting success; Admin remains write-blocked. Do not use old versions as post-0049 rollback.
5. Keep both Workers in Recovery Mode. Apply only `0049` forward-only, verify; apply byte-identical `0050`, verify; apply `0051`, verify; then `0052`, verify. Use targeted files and exact checksum/readback gates; never replay Wrangler's empty legacy ledger, reverse migrations, or restore over later live data.
6. Reconcile archived envelope markers and all deferred event/accounting/status states using scheduled Recovery ticks (maximum100 envelopes per tick). Verify R2 existence/hash, zero pending storage-failure markers, no relevant pending reconciliation, no unresolved DLQ/billing pause, no outbound sends, and unchanged financial/hold fingerprints. Account for R2 payload retention as indefinite until separately authorized disposition; do not claim auto-expiry.
7. Only after migration and version-specific tests/readbacks pass may a separately authorized normal REV.2 candidate be prepared/uploaded. Keep Recovery versions available; require separate authorization to route or set Recovery Mode false. Stop and remain in Recovery on mismatch, 5xx, missing/hash-invalid payload, unaccounted inbound, billable/unknown send, financial drift, Access/config drift or unexplained backlog. Never roll D1 backward.

## Explicitly Not Authorized

Task029 does not authorize replacement API upload, Admin upload, version attachment/deployment, traffic split/promotion, preview/version URL enablement or access, D1 migration/restore, Queue/DLQ redrive, Recovery disablement, relay/CAPI/Meta/campaign/number change, payment/settlement/dispatch mutation, customer message, or live CTWA test. Each requires its own clear authorization and verified preflight.
