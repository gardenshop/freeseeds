# GFS-ORDERFLOW-TASK034

Date: 2026-12-03
Repository: `gardenshop/freeseeds`
Branch: `codex/gfs-order-001-rev2`
Source baseline: `0c12a52819551f636bdfb0b5a3255fe2256fa331`

## Result

**MCP, identity and pre-upload gates PASS. Four authorized versions uploaded and read back; all are inactive. Production cutover is NOT AUTHORIZED and has not started.** Chrome DevTools `list_pages` was the first browser action. The existing authenticated Cloudflare session and Wrangler OAuth matched `gisupp@gmail.com`, account `Get Free Seeds`, ID `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. A second Wrangler account was listed but never targeted.

Dashboard verified the canonical API and Admin Workers. Production Worker URLs remain ON; effective Preview URL switches remain OFF after all uploads. API Production is `8e9c3192-7206-4342-ad54-b0730cbe6138` at100%. Admin Production remains `3e4b7c26-c36d-4d1c-baeb-d26629a9b4a1` at100% and `de0425d2-44b4-47ed-a276-c89eaa01c7cb` at0%. Schema remains0048. No deployment, migration, route/traffic change, outbox write, live send, or Access/settings change occurred.

`has_preview=true` in Worker version metadata is not effective preview availability: both Worker-level Preview URL switches were visibly OFF after upload. No preview URL was printed, opened, or visited. Admin Worker production and preview URL coverage remains protected by the existing Access app. Its ordered policy is Allow with one include principal, `gisupp@gmail.com`; the same reusable policy is attached to four applications, including Garden Shop Label Printer. No policy or destination was changed.

## Uploaded Versions

All four uploads used Wrangler4.149.0 `versions upload --keep-vars --strict`. The accepted Task032 module/config hashes were matched to the upload configs. Per-Worker remote script ETags match between Recovery and normal versions. Wrangler `versions view` confirmed each UUID, version number, author and bindings; the authenticated Dashboard Deployments lists explicitly show each new version `Ready`, and none is in the active deployment assignment. Active deployment readback after uploads still shows the pre-existing weights above.

| Profile | Frozen module SHA-256 | Frozen config SHA-256 | Remote version | Number | Remote script ETag | State |
|---|---|---|---|---:|---|---|
| API Recovery | `70f8f70a2e19d2b1fd23952aa27885856bd560d1fdee6699fb3a504fdb3fa9d1` | `539e4b731f494bf1c3a99c64c63f39f734e85146c5d318c828d55752a77aaf69` | `4aabf445-9a2e-4554-9db7-c23cec6578cf` | 133 | `1e68887f81f88099d7351d4c6b230cd038ee1e2956932391e84d03413f90fc88` | Uploaded, Ready/unassigned; Recovery ON |
| API normal REV.2 | `70f8f70a2e19d2b1fd23952aa27885856bd560d1fdee6699fb3a504fdb3fa9d1` | `6a4848dc4b60bfeb75f6745a169076f949e211fe7f07897cb696dea7dc02222f` | `2a6643ab-0869-44bf-9e31-5af093ac6b91` | 134 | `1e68887f81f88099d7351d4c6b230cd038ee1e2956932391e84d03413f90fc88` | Uploaded, Ready/unassigned; Recovery OFF; release automation flags OFF |
| Admin Recovery | `382c5bb790b63d71225e09e1a9f64b47b8ceed4b0f9e30159c78c3c22173321c` | `e4c5f4b5561616dcade3d5583f7f23e771a75d99486b7bbbb9356e7e152fc026` | `de4ee5b1-9754-41b0-a6a7-9b213bf87046` | 126 | `802869c754bd4c5c24fc9b584c38f8a9fa95651b53598bf3162494299d4e2b36` | Uploaded, Ready/unassigned; Recovery ON |
| Admin normal REV.2 | `382c5bb790b63d71225e09e1a9f64b47b8ceed4b0f9e30159c78c3c22173321c` | `4b3eef23d5c058bd1980fb0d9f0bafce20c40ff620387ba4594d8593be7f0573` | `bb26344d-7efa-46c8-9cfc-f3b1bf0c1e4f` | 127 | `802869c754bd4c5c24fc9b584c38f8a9fa95651b53598bf3162494299d4e2b36` | Uploaded, Ready/unassigned; Recovery OFF; release automation flags OFF |

All uploads preserve canonical bindings: D1 `getfreeseeds-staging` / `17b7e9f6-e08b-4bff-a756-10de30b49ab1`, R2 `getfreeseeds-receipts-staging`, Queue `getfreeseeds-events-staging`, and their existing named secrets (presence only; secret values were not read). API retains its configured Cron/Queue triggers in the uploaded version. CAPI is false in each uploaded version; automation/test-relay flags in the normal profiles are false. No resource was created or rebound. Stale Recovery `9dc3890b` and `e377e637` were not activated; do not use them.

## Frozen Operational State

- CAPI remains OFF. Preserve all pending and dead-letter CAPI records.
- Preserve all four currently ineligible payment instructions; no send, bulk retry, deletion, replay, or row mutation.
- Preserve historical financial holds, both PAID/APPROVED evidence conflicts and six COD holds; COD Rs.125 and payment history remain unchanged.
- Preserve `GFS-ZERO-MISSED-LEADS-001`, `GFS-FREE-ONLY-001`, `GFS-NO-META-AGENT-001`, `GFS-RECOVERY-RESUME-001`, the new-number WhatsApp lock, Hoja Seeds zero-connection rule, O01-O23, REV.2, FIN-MO-002, postal requirements, Access, Label Printer and standalone MO Printing.
- Do not change provider/relay/CAPI/payment/order-intent/reminder/utility or monthly allowance settings. Do not start live CTWA until the consolidated authorization and each runtime gate pass. Reuse only the existing private approved contact and its 10-attempt/30-minute scope.
- Independent postal automation and FIN-MO-002 remain deferred unless verified mandatory for the authorized operation.

## Executable Cutover Runbook (Not Executed)

Every item below is future execution and requires the single consolidated authorization requested after this preflight. Reverify `list_pages`, visible account, and `wrangler whoami` before each remote mutation. Stop on any account, version, binding, flag, Access, Preview, financial, integrity, Queue/DLQ, billing, or free-eligibility mismatch.

1. **Enter coordinated Recovery.** Deploy only the new Recovery versions, after authorization, at API100% and Admin100%; do not use `wrangler rollback` or the stale Recovery versions.

   ```powershell
   node node_modules/wrangler/bin/wrangler.js versions deploy 4aabf445-9a2e-4554-9db7-c23cec6578cf@100% --name getfreeseeds-api-staging --config apps/api/wrangler.cutover-recovery-027.jsonc
   node node_modules/wrangler/bin/wrangler.js versions deploy de4ee5b1-9754-41b0-a6a7-9b213bf87046@100% --name getfreeseeds-admin-staging --config apps/admin/wrangler.cutover-recovery-027.jsonc
   ```

   Verify Recovery ON, Admin write denial, signed inbound validation, complete private R2 archive/readback before ACK, no send, canonical bindings, unchanged Access/production URL/Preview OFF, and existing Queue/Cron/DLQ continuity. Keep CAPI and all outbound automations OFF; preserve pending/dead-letter rows.

2. **Fresh encrypted production backup.** Immediately before migration, reverify canonical D1/account identity and create a new encrypted backup using the existing private helper. Do not overwrite or substitute the isolated fep-003 rehearsal artifact. Verify ciphertext SHA-256/size, DPAPI and recovery-key readability, ACL/encryption/capacity, and zero plaintext export files. Recreate/read back a Time Travel recovery reference within30 minutes of migration start.

   ```powershell
   node scripts/run-gfs-d1-encrypted-backup.mjs
   ```

   Enter any passphrase only in the helper's hidden local prompt. Never pass it in arguments/environment output or store it in Git. Stop if target, identity, encryption, checksum, restore-readability or Time Travel verification fails.

3. **Forward-only migrations.** Confirm production schema0048, take before-state schema/integrity/count/financial fingerprints and require a protected write window with no concurrent financial activity. Apply each exact file separately; never use the empty native Wrangler migrations ledger. `0049` is forward-only, `0050` is byte-identical and unchanged, and no downgrade/restore over newer writes is allowed.

   | Migration | SHA-256 |
   |---|---|
   | `migrations/0049_cod_mo_global_reference_claims.sql` | `01fd20cb7294c9401efa3773f5ecb05f4373972969c86de74493e546df34fec6` |
   | `migrations/0050_order_confirmation_intents.sql` (unchanged) | `d3aad32271a7988fd44d34fc36e03486c68d4551237dc68c696bb3bafba4e5b4` |
   | `migrations/0051_order_confirmation_intent_state_guards.sql` | `900c4410796cb0de20da568088a7563f670be758454f129d38fd28207606a47a` |
   | `migrations/0052_whatsapp_lead_accounting_and_billing_incidents.sql` | `2e5f1460f5c65c64668ea9f1473cb0611c571db3cf23d62bc9756b0b2c7931d0` |

   ```powershell
   node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0049_cod_mo_global_reference_claims.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
   node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0050_order_confirmation_intents.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
   node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0051_order_confirmation_intent_state_guards.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
   node node_modules/wrangler/bin/wrangler.js d1 execute getfreeseeds-staging --remote --file migrations/0052_whatsapp_lead_accounting_and_billing_incidents.sql --config apps/api/wrangler.cutover-recovery-027.jsonc
   ```

   After each migration reverify identity, exact marker/object delta, aggregate counts, unchanged financial/hold fingerprints, `PRAGMA quick_check`=`ok`, and empty `PRAGMA foreign_key_check`. Stop at the first mismatch.

4. **Coordinated normal deployment.** Only after all migration/integrity gates pass, deploy API normal `2a6643ab-0869-44bf-9e31-5af093ac6b91` and Admin normal `bb26344d-7efa-46c8-9cfc-f3b1bf0c1e4f` at100% each, replacing the prior active assignment only under the consolidated authorization. Verify authenticated runtime, version-specific health/UI, bindings, Access, current Recovery state, R2 durability, webhook/Queue/Cron/DLQ and all disabled automation flags. No legacy rollback; on failure restore only the new Recovery UUIDs above at100%, under the same authorization, keeping D1 at its highest successful schema.

   ```powershell
   node node_modules/wrangler/bin/wrangler.js versions deploy 2a6643ab-0869-44bf-9e31-5af093ac6b91@100% --name getfreeseeds-api-staging --config apps/api/wrangler.production.jsonc
   node node_modules/wrangler/bin/wrangler.js versions deploy bb26344d-7efa-46c8-9cfc-f3b1bf0c1e4f@100% --name getfreeseeds-admin-staging --config apps/admin/wrangler.production.jsonc
   ```

5. **Financial/outbox safety.** Preserve CAPI pending/dead-letter rows and every payment-instruction status. Leave the four ineligible instructions unsent; no bulk retry, deletion, redrive, customer send or inferred free eligibility. Preserve held financial/COD history and billing pauses. No automation is resumed unless the authorization names it and its independent gates pass.

6. **Controlled CTWA.** Only after approved runtime readiness, reuse the existing private authorized contact and the 10-attempt/30-minute cap. Verify recipient isolation, authentic CTWA referral, actual free eligibility, provider acceptance/delivery, exact pricing/free classification, provider-observed expiry and EN/UR rendering. No paid fallback, no retry on unknown acceptance, no campaign/sender/name/registration/callback changes, and no assumption that30 minutes proves seven-day eligibility. Stop immediately on recipient, price, expiry, referral, response, rendering, duplicate, 4xx/5xx or billing uncertainty.

7. **Safe resumption/rollback.** Resume only explicitly authorized automation after current order/payment/provider/free-evidence revalidation and zero unresolved acceptance. Recovery event processing remains serialized/idempotent; expired INTENT deadlines are not restarted. Keep CAPI OFF and preserve every pending/dead-letter record. Preserve the new-number lock and Hoja zero-connection rule. On any stop condition, keep or restore only the compatible new Recovery versions by exact UUID; never restore V1, `9dc3890b`, `e377e637`, or lower the database schema.

   ```powershell
   node node_modules/wrangler/bin/wrangler.js versions deploy 4aabf445-9a2e-4554-9db7-c23cec6578cf@100% --name getfreeseeds-api-staging --config apps/api/wrangler.cutover-recovery-027.jsonc
   node node_modules/wrangler/bin/wrangler.js versions deploy de4ee5b1-9754-41b0-a6a7-9b213bf87046@100% --name getfreeseeds-admin-staging --config apps/admin/wrangler.cutover-recovery-027.jsonc
   ```

## Verification And Stage Gates

- Reused accepted evidence without rerunning unchanged regression: Vitest568 passed/1 skipped, Node52/52, Workerd integration, audits0, four dry-runs, and four prior dry-run acceptance checks.
- Fresh Label Printer manifest check:923 identical,0 changed,0 missing. No Label Printer, standalone MO Printing, or Hoja file changed.
- No Task033 report was present in the target repository or local project-session search; no Task033 outcome is inferred.
- Stage gates (acceptance, not effort): S0 80%, S1 100%, S2 0%, S3 100%, S4-S9 0%; operational exits remain2/10 complete and8/10 remaining. CTWA attempts0/10; 30-minute timer not started.
- Task031: PASS for local recovery/outbox safety and accepted tests. Task032: PASS for accepted artifacts/local gates; its upload block is resolved by this Task034. Task033: BLOCKED/not verifiable; no report found. Task034: PASS for MCP, identity, uploads and remote readback; BLOCKED for production cutover pending the consolidated authorization and its gated execution.

## Consolidated Cutover Authorization Requested

Authorize the above coordinated production sequence using only these exact versions: API Recovery `4aabf445-9a2e-4554-9db7-c23cec6578cf`, API normal `2a6643ab-0869-44bf-9e31-5af093ac6b91`, Admin Recovery `de4ee5b1-9754-41b0-a6a7-9b213bf87046`, Admin normal `bb26344d-7efa-46c8-9cfc-f3b1bf0c1e4f`. Scope is Recovery entry, fresh encrypted backup and fresh Time Travel reference, exact forward-only migrations, normal deployment only at explicitly authorized weights, controlled private CTWA within the approved10-attempt/30-minute bound, safe resumption only after all gates, and rollback only to the new Recovery versions. Preserve all CAPI/payment/dead-letter/financial/COD holds; no bulk retry/delete/replay or unapproved send. This request does not authorize an immediate write before the new authorization is granted and each step's live preflight passes.

No deployment, migration, route/traffic change, outbox mutation, live send, or production Access/settings mutation was performed in Task034.
