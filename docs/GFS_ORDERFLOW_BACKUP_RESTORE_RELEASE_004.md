# GFS-ORDERFLOW-BACKUP-RESTORE-RELEASE-004

**Date:** 2026-11-28

**Repository:** `gardenshop/freeseeds`
**Branch:** `codex/gfs-order-001-rev2`
**Verified base HEAD/remote before this closeout:** `60e611a8575eaf98bfcc37f8166e18876676414c`

**Current decision (2026-11-29):** encrypted backup and exact isolated restore/migrations0049 -> unchanged0050 ->0051 ->0052 are **PASS**. Final target62 tables/530,408 aggregate rows; schema/count/financial fingerprints match; quick-check OK and FK0. API/Admin candidates are attached at100% on workers.dev hosts behind a separate owner-only Access app; version previews false; rollback/resumption passed. Clean unauthenticated contexts redirect to Access; authenticated responses await owner sign-in. Production D1/Workers/routes and `getfreeseeds-v2-restore-check` remain untouched. Production API token is valid with expected WABA/phone identity and messaging/management scopes; Graph registration remains EXPIRED/name DECLINED. The active production baseline still has a moderate Hono4.13.13 advisory. Live WhatsApp is **NO-GO**. Current gates are in [LIVE-ACCEPTANCE-009](GFS_ORDERFLOW_LIVE_ACCEPTANCE_009.md); backup evidence is in [BACKUP-EXECUTE-008](GFS_ORDERFLOW_BACKUP_EXECUTE_008.md).

## Exact Previous Fixture Disposition

The same sanitized b426-vs-candidate comparison now has8 inbound event IDs across7 recipient-hash leads:

- Five new contacts have signed, authenticated CTWA ad-referral evidence and no device/OS field. All five qualify for the one-time CSW opening reply.
- A new, structurally valid text inquiry lacks referral and prior pricing evidence. It is not malformed, but its origin cannot be classified as CTWA or ordinary; it remains `UNRESOLVED_FREE_ELIGIBILITY` / `FREE_BILLING_UNKNOWN_OR_MISMATCHED` and receives no send.
- A returning lead without prior persisted referral/FEP evidence is not deemed free merely because it is returning; it remains unresolved.
- A subsequent message with no new referral from a contact whose earlier signed CTWA and matched provider FEP status established actual `referral_conversion`, expiry and PMP/free-entry-point pricing reuses that persisted evidence and is replied to. A referral is not required on every subsequent webhook event while retained evidence remains valid.

Legacy `b426ba47` (source commit `901f3f6`) attempts all8 CSW-open replies. Candidate makes6 eligible/attempted/provider-accepted/delivered replies (6/6 eligible events, 5/5 eligible contacts), 2 inbound events/leads remain unresolved, 0 failed, 0 suppressed, 2 read and 0 duplicate accepted replies. This is synthetic provider coverage only; it is not live delivery or a production lead count. The old baseline's accepted/delivered rate is unavailable.

## Billing, Quota, and Agent Controls

- A provider callback with explicit `pricing.billable=true` and DELIVERED/READ now creates a hash-only incident. It adds a recipient block if a valid recipient identifier is supplied and a WABA-wide circuit-breaker pause even if recipient/timestamp fields are missing. The shared free-only guard covers API/Admin/Cron/Queue; Admin alerts. No auto-resume, paid fallback or subscription bypass is implemented. Internal payment/order/COD/fulfillment states continue.
- The monthly free-service allowance remains disabled. WAM dashboards are approximate and cannot prove an exact phone/month balance across human/external senders. Do not count the one-per-customer FEP basis as monthly quota.
- Meta Business Agent remains **Set up**/disabled.

## Meta Status and Restricted Action

The authenticated Meta Phone Manager read shows a Phone Numbers row with an **In Review** name label, active Profile name `Get Free Seeds` **Rejected**, phone **Connected**, quality **High**, and Messaging Limits **Current**. The owner says `Free Seeds In Pakistan` is already under review and explicitly says **do not resubmit/change it**. No display-name submission occurred.

A read-only Graph v26 status call through the Admin-configured token reports `registrationStatus=EXPIRED`, `name_status=DECLINED`, quality GREEN, WABA subscribed, and management/messaging permissions granted. LIVE-ACCEPTANCE-009 separately verified the production API token: valid, correct WABA/phone IDs, same two required scopes granted, registration EXPIRED/name DECLINED/quality GREEN. The production API's META_APP_ID is unset, so API-context app-subscription match is unknown. Phone Manager Connected is an availability state, not proof that Graph registration is current. No Graph permission may be inferred from quality/Messaging Limits alone.

The owner authorized one existing-number SMS-code attempt. The protected Admin Meta Activation action returned `META_GRAPH_REQUEST_FAILED`/HTTP400 and was not applied. **No SMS/OTP was issued or entered.** Do not retry until Meta support/owner confirms the existing-number recovery requirement and grants one narrowly scoped retry authorization. If later authorized: Request SMS code once → owner enters the OTP privately in the protected form → Verify code → owner enters the existing two-step PIN privately → Register phone → reread Graph status. WABA is already subscribed; do not resubscribe. Never place OTP/PIN/credentials in chat. Meta Business Agent stays unconfigured.

## Backup and Restore State (Current)

- Official Chrome DevTools MCP `list_pages` and sanitized account/target checks were run before each D1 mutation. Wrangler account/user identity and exact source/target IDs were checked in-process. Cloudflare account was Get Free Seeds.
- Owner's exact encrypted artifact remains `%LOCALAPPDATA%\GFS-Orderflow-D1Vault\gfs-orderflow-20261129055926Z.gfsenc`,245862619 bytes; SHA-256 `8f76e7beacc27404cf3154099290b075b0a1e87710c0859fa9577fd7d2a06f46`. DPAPI/recovery-key/artifact validation PASS; no plaintext backup file. No additional export.
- Three initial import attempts failed on empty target; corrected source-data table and FK ordering and staged Wrangler acceptance. The final exact-target import/migration state is verified after `0052`:62 tables,530,408 aggregate rows, exact schema/count/financial fingerprints, `quick_check=ok`, FK0. The original SQL dump's child inserts preceded `orders` DDL/data; the in-memory import transform places all table DDL first, table rows in FK parent-first topological order, and preserves `sqlite_sequence` reset. Full transformed data validated in memory with FK enforcement before upload.
- Migrations applied individually and accepted only on `getfreeseeds-v2-restore-fep-002`: `0049` (checksum `01fd20cb7294c9401efa3773f5ecb05f4373972969c86de74493e546df34fec6`), unchanged `0050` (`d3aad32271a7988fd44d34fc36e03486c68d4551237dc68c696bb3bafba4e5b4`), `0051` (`900c4410796cb0de20da568088a7563f670be758454f129d38fd28207606a47a`) and `0052` (`2e5f1460f5c65c64668ea9f1473cb0611c571db3cf23d62bc9756b0b2c7931d0`). Each had before/after schema/count/financial/integrity/FK checks. `0049` remains forward-only; `0050` source/checksum unchanged.
- Production `cod_schema_migrations` remains at0048, native `d1_migrations` empty, and no production migration applied. Existing nonempty `getfreeseeds-v2-restore-check` was not reset or touched. No production D1/Worker/route write, message, relay or campaign occurred.

## Candidate Isolation and Approval (Current)

- A separate Access app `GFS Isolated Candidate Preview` (`81c76a39-6961-4a2e-9d75-918b24bf5821`) uses owner-only policy `b3acdd4f-9767-4d28-a55d-0a8e771d476c` and covers only the API/Admin test Workers. Existing production Admin Access applications were not modified.
- Current API/Admin versions `936b9ba4-66e1-4519-ab08-9d1ae1bc4152`/`a959c57e-ea58-43d5-a061-ef8bed71438a` are100%; prior candidates `94b1...`/`c742...` were each deployed at100% then latest resumed. Workers.dev hosts are enabled behind Access; version previews false; no custom routes, Cron, Queue or R2. Provider, sends, automation, CAPI and relay OFF; `RECOVERY_MODE=true`.
- Clean unauthenticated browser contexts redirect to Cloudflare/Google Access and show no Worker content. Authenticated owner runtime checks remain pending private sign-in. No customer/order endpoints were accessed.
- The version rollback/resumption exercise is complete; do not repeat without a real regression. No production route/trigger/callback change is authorized.
- The private export-input gate is closed. The authorized Meta AI support message returned self-service/no case reference; owner requests no follow-up unless real messaging fails. Production API token diagnostic ran temporarily and passed, then rolled back; production version previews are now disabled. Active Hono4.13.13 advisory still needs separate production-patch authorization. No SMS retry, display-name edit or Business Agent activation.

### Local Passphrase/Export Procedure

Run this exact command from a **local interactive PowerShell session**. The Node launcher does not execute a `.ps1` file or change/bypass execution policy. It runs the synthetic vault checks, verifies the account/source/empty isolated target and vault, then prompts through a local Windows PowerShell `SecureString` input. It obtains and validates a new Time Travel reference internally; neither the reference nor passphrase is displayed or recorded. Do not paste the passphrase into chat or put it in command history/arguments.

```powershell
node 'D:\free seeds\gfs-order-001-rev2\scripts\run-gfs-d1-encrypted-backup.mjs'
```

The launcher fails closed unless source account/D1, target ID/emptiness, vault ACL/capacity, authorization gates and fresh Time Travel age all match. It streams Wrangler export directly into ciphertext, verifies both DPAPI and recovery-key decryption in memory, and emits only sanitized artifact status/hash/size. Stop if any check fails. After a successful export, restore only to `getfreeseeds-v2-restore-fep-002`, verify schema/financial invariants, then validate the authorized isolated migration sequence. Never reset `getfreeseeds-v2-restore-check` or restore/deploy to production.

**Historical EXECUTION-CLOSE-008 launcher diagnostics (superseded):** the initial `.ps1` and early Node launcher runs failed on execution policy, vault file owner, and malformed inline PowerShell syntax. The helper fixes made the synthetic checks and private prompt pass; the owner then completed the authorized encrypted export and recovery verification. Current backup/restore/migration and candidate states are in the current decision at the top and [BACKUP-EXECUTE-008](GFS_ORDERFLOW_BACKUP_EXECUTE_008.md). No passphrase, Time Travel reference or plaintext SQL is recorded here.

## Final Verification

### 2026-11-29 Ciphertext Owner Repair

The synthetic run confirmed `VAULT_ACL_FILE_OWNER` while the vault-directory owner check passed. The helper now explicitly assigns the current Windows user as owner of only the new, exclusively created ciphertext partial file before writing encrypted contents, then validates its owner and inherited ACL. It does not change the vault directory, existing artifacts, allowed principals, rights, or inheritance policy. Final ciphertext validation is retained. Failure closes/deletes the partial file. This addresses Windows token default-owner behavior without relaxing the security gate. The owner subsequently passed the synthetic, prompt, encrypted export, DPAPI and recovery-key verification. This is historical repair detail; see current evidence above.

### 2026-11-29 Private Prompt Syntax Repair

The owner's next full run passed both synthetic tests and failed before private input at `private_recovery_prompt`. The generated command incorrectly placed a semicolon between the PowerShell `try` and `finally` blocks; parser-only reproduction confirmed the syntax error. The command was corrected. A dedicated regression test now parses the actual generated prompt and exercises SecureString conversion/private-pipe output/cleanup with synthetic input. The owner then entered the recovery passphrase privately and completed the encrypted export. This historical prompt error is resolved; current validation/evidence is above.

- Historical baseline: Vitest534/1 skipped across44 files; Node safety52/52; credential-scope dummy test PASS; TypeScript/lint PASS. Use latest BACKUP-EXECUTE-008 validation for current total.
- API/Admin candidate versions are attached at100% behind owner-only Access; preview URLs false, provider/automation/relay OFF, no custom route. Production repo dependency audit0; active deployed API baseline Hono4.13.13 has one moderate advisory; six registered development findings unchanged; 923/923 protected Label Printer hashes identical.
- WhatsApp remains **NO-GO** while registration reports `EXPIRED`/name declined, authenticated candidate response and genuine CTWA/free-window tests are pending, and the live Hono patch needs separate authorization. Production API token permission/identity read passed. No live message, production migration/restore, or route/callback change occurred.
- S0 **80%** (8/10), S1/S3 local exits **100%**, S2 and S4–S9 operational exits **0%**; overall stage exits **2/10 (20%)**.
