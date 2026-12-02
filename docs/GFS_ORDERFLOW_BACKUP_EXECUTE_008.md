# GFS-ORDERFLOW-BACKUP-EXECUTE-008

## GFS-ORDERFLOW-REV2-CUTOVER-PREP-026 Addendum (2026-12-02)

- A new owner authorization selected isolated target `getfreeseeds-v2-restore-fep-003` (`b91257f8-a43b-4a9a-9aca-678d4a372ead`); earlier fep-002 evidence and this document's historical checkpoint remain untouched. The dedicated fep-003 launcher/config has no Worker/Queue/R2/Access binding.
- Encrypted artifact `gfs-orderflow-20261202053750Z-fep-003.gfsenc`; SHA-256 `0e1dd7d6ea736c53083719040282742a4854c0e6be23ac8a1c22186c8b94c2e9`; ciphertext 270,776,029 bytes. DPAPI and recovery-key decrypt verification passed; plaintext files0. Passphrase was entered only through the hidden local SecureString prompt and is not recorded.
- Restore completed only on fep-003. Fresh Cloudflare dashboard/account identity was verified before restore and each migration write. `0049`, unchanged `0050`, `0051`, `0052` all passed their exact source checksums and isolated post-state acceptance. Final target:62 tables, schema/count/financial checks PASS, quick_check `ok`, FK violations0. No production write, Worker deployment, route change, relay/CAPI activation, or message occurred.

## Authorization And Boundaries

Owner explicitly authorized one encrypted production D1 export into `%LOCALAPPDATA%\GFS-Orderflow-D1Vault`, restore only to `getfreeseeds-v2-restore-fep-002`, isolated `0049 -> unchanged0050 -> 0051 -> 0052` validation/application, and isolated candidate API/Admin uploads after restore acceptance. This supersedes earlier withheld-export statements for this scope only. No production migration/deployment/restore, live send, relay activation, campaign, callback or routing change is authorized. Do not reset `getfreeseeds-v2-restore-check`.

Preserve GFS-ZERO-MISSED-LEADS-001, GFS-FREE-ONLY-001, GFS-NO-META-AGENT-001, billing pauses, disabled monthly allowance, all payment/financial/COD Rs.125 and historical evidence/holds, six held COD records, EN/UR, Access, CAPI OFF, O01-O23/REV.2, FIN-MO-002, postal requirements, six registered development findings, Label Printer, standalone MO Printing, new-number lock and Hoja zero connection.

## Backup Execution Evidence

- Baseline branch `codex/gfs-order-001-rev2`, repository `gardenshop/freeseeds`, local/origin baseline `b78af200559d8670bcc14cedcb790374482dd6f0`.
- Owner interactive launcher completed on 2026-11-29 before the 06:01 UTC result. Artifact name `gfs-orderflow-20261129055926Z.gfsenc` in the approved private vault; ciphertext bytes **245862619**.
- Ciphertext SHA-256 **8f76e7beacc27404cf3154099290b075b0a1e87710c0859fa9577fd7d2a06f46**. Parent independently hashed the local artifact and obtained the same value.
- Export and artifact verification **PASS**; AES-256-GCM, CurrentUser DPAPI, recovery-key usability, vault security, source/account/target verification, fresh internal Time Travel reference and zero retained plaintext backup files reported **PASS**.
- The private passphrase was supplied only through local SecureString input. No secret or bookmark is persisted in source or reports. Mutable secret buffers/environment are cleared in finally; JavaScript/PowerShell immutable strings cannot promise deterministic memory erasure and process exit remains part of the boundary.
- Official Chrome DevTools MCP `list_pages` ran first. A sanitized read-only check of the existing Cloudflare D1 tab confirmed Get Free Seeds/account `cb5066a6d71ecdee0bd7ed8aacb4d3c2` and canonical source D1 `17b7e9f6-e08b-4bff-a756-10de30b49ab1`.

## Launcher Repairs And Tests

The entry point is `scripts/run-gfs-d1-encrypted-backup.mjs`; no PowerShell execution-policy override is used. The helper explicitly sets the current user as owner of its newly exclusively created ciphertext partial file before writing and validates unchanged inherited access rules. It never rewrites directory ACLs or existing artifacts. Private prompt generation keeps PowerShell try/finally together; a regression test parses the actual generated prompt and round-trips synthetic SecureString data privately. Errors contain only sanitized stage/reason codes.

Final verification: **535 Vitest passed, 1 skipped (44 files)**, build/lint **PASS**, production dependency audit **0 vulnerabilities**, Node safety **52/52**, release-migration/RECOVERY_MODE **31/31**, restore/prompt/candidate safeguards **12/12**, 923/923 protected Label Printer hashes identical. Synthetic vault/recovery/tamper/SQL-memory/named-pipe and actual prompt tests pass. These do not constitute live message coverage or deployed Worker rollback proof.

## Isolated Restore And Migrations

- The first three ingests failed closed. The first reported `RESTORE_INGEST_FAILED`; after adding safe classification, the next diagnosed `SQL_TABLE_MISSING_ORDERS`, then `SQL_FOREIGN_KEY`. Read-only status after each confirmed empty/healthy target and zero rows written; no reset or migration occurred in those failed attempts.
- Inspection of the hash-verified SQL showed all 51 table definitions and 530,405 inserts, with seven parent-ordering violations across the FK graph. Source table DDL/data were interleaved; the D1 importer enforces table/FK ordering. Official D1 guidance confirms referenced tables must exist and recommends deferred-FK checking. The in-memory-only restore transform now sends all table DDL first, deletes only the dump's `sqlite_sequence` row before sequence replay, then sends inserts in parent-before-child topological order with `PRAGMA defer_foreign_keys=ON`. Cyclic graphs and unsupported DML fail closed.
- Full transformed snapshot replayed in memory with FK enforcement ON: schema/count/financial fingerprints identical to source; quick check OK; zero FK violations. No payload/schema rows were printed.
- The corrected remote import completed on the exact approved target. The initial wrapper exited `RESTORE_API_HTTP_400` in its post-ingest query acceptance path; it was not treated as success. An independent, read-only Wrangler acceptance then matched all 51 tables, 530,404 aggregate rows, schema fingerprint `99b7012ced8d95834cf6f92294467c7efea2a21b6e6230c648b9712034f4028e`, financial fingerprint `679009a738c75f71ce8e2a9dcc0112a1d9906930c548ef39c2b24e69a058f825`, quick check OK, and FK violations zero. Plaintext was never written to disk. The acceptance implementation was corrected to query through staged Wrangler readbacks.
- Migrations applied separately to the isolated target, in exact order: `0049` PASS (`01fd20cb7294c9401efa3773f5ecb05f4373972969c86de74493e546df34fec6`), unchanged `0050` PASS (`d3aad32271a7988fd44d34fc36e03486c68d4551237dc68c696bb3bafba4e5b4`), `0051` PASS (`900c4410796cb0de20da568088a7563f670be758454f129d38fd28207606a47a`), `0052` PASS (`2e5f1460f5c65c64668ea9f1473cb0611c571db3cf23d62bc9756b0b2c7931d0`). Each stage verified pre-state, file checksum, post-schema, all table counts, financial fingerprints, quick check and FK check. Final state: **62 tables, 530,408 aggregate rows**, unchanged financial aggregates, quick check OK, zero FK violations. All writes were isolated-target writes; production remained unchanged.
- Local `RECOVERY_MODE` and release-migration compatibility tests pass (31/31 across `release-migration-compat.test.ts` and `recovery-mode.test.ts`). This proves synthetic/source behavior only, not a deployed Worker rollback. `0049` is forward-only, and `0050` is intentionally unchanged/unmarked in `cod_schema_migrations`.

The known Wrangler named-pipe Content-Length defect remains avoided: decrypted SQL stays in memory, converted to a size-known buffer and uploaded with exact length/etag. No plaintext SQL/backup file is permitted. Never reset `getfreeseeds-v2-restore-check`.

This paragraph describes the **BACKUP-EXECUTE-008 checkpoint** before LIVE-ACCEPTANCE-009 runtime authorization. At that checkpoint, the candidate hostnames were disabled and the uploaded versions unattached. LIVE-ACCEPTANCE-009 supersedes it: an owner-only Access application was installed first, then API/Admin workers.dev hosts enabled under that app with version previews false and no custom routes. Current versions are attached at100%; prior version switches/rollback/resumption were exercised. See [LIVE-ACCEPTANCE-009](GFS_ORDERFLOW_LIVE_ACCEPTANCE_009.md) for current state and the private-login blocker.

## Meta Read-Only Evidence And Support Draft

At the BACKUP-EXECUTE-008 checkpoint the protected Admin Meta Activation GET reported Graph v26, scopes granted, WABA subscribed, quality GREEN, active name DECLINED and registration EXPIRED. This was the Admin token context. LIVE-ACCEPTANCE-009 later completed a temporary read-only diagnostic in the production API token context and rolled back to baseline. Do not infer API-token capability from this historical Admin status; see [LIVE-ACCEPTANCE-009](GFS_ORDERFLOW_LIVE_ACCEPTANCE_009.md) for the actual diagnostic result and current Hono advisory.

A sanitized read-only check of the existing WhatsApp Manager tab also confirmed the expected WABA, Connected, High and In Review labels on 2026-11-29. No form/button was used. Business Agent status was not visible on that phone tab; its earlier off/setup observation is historical, and no activation is performed.

Prepared support request at BACKUP-EXECUTE-008 checkpoint (no send at that time; LIVE-ACCEPTANCE-009 records the later authorized assistant message):

> Subject: Existing Cloud API phone registration EXPIRED while WhatsApp Manager reports Connected
>
> For our existing Get Free Seeds WABA and phone selected in this authenticated support context, Graph v26.0 returns registration EXPIRED, name_status DECLINED, quality GREEN and subscribed app status. WhatsApp Manager previously reported Connected/High and the alternate display name Free Seeds In Pakistan is already under review. An earlier owner-authorized request_code action returned HTTP400; no OTP was issued or entered. Its old diagnostic path did not retain Graph code/subcode/trace ID, so we cannot reconstruct the cause. Diagnostic handling has been repaired, but we have deliberately not retried.
>
> Please explain the registration-status discrepancy and confirm the supported existing-number recovery sequence and required production-token capabilities. Confirm whether pending display-name review affects registration. Do not change/resubmit the display name or activate Meta Business Agent. We will perform no additional SMS/registration operation until the correct recovery requirement is established and separately authorized. Tokens, PINs, OTPs and customer data are not attached.

No request-code retry, display-name mutation, registration, WABA resubscription or Business Agent activation occurred.

## Acceptance And Launch

Encrypted backup, isolated restore, and migrations0049/unchanged0050/0051/0052 **PASS**. Isolated candidate attachment/rollback/resumption and Access edge protection are covered in LIVE-ACCEPTANCE-009. Production API-token parity awaits preview-URL safety resolution before its separately authorized temporary diagnostic deployment. The authorized Meta AI support message was sent; the assistant returned self-service and no human case reference. WhatsApp launch **NO-GO**.

S0 remains80% complete/20% remaining (8/10 audit units; backup alone does not close A10). S1/S3 local units100%/0% remaining; S2/S4-S9 operational exits0%/100% remaining. Overall stage exits2/10 (20% complete/80% remaining), not an engineering-effort estimate. Update only after demonstrated acceptance; no synthetic-to-live coverage claim.

Runtime/access/token/support status was subsequently advanced under LIVE-ACCEPTANCE-009. The candidates are now attached behind an owner-only Access app (workers.dev host enabled behind Access, version previews false), with rollback/resumption switching tested; user-authenticated response checks still require owner sign-in. See [LIVE-ACCEPTANCE-009](GFS_ORDERFLOW_LIVE_ACCEPTANCE_009.md) for current status. This does not alter the locked backup or restore evidence above.
