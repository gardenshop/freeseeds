# GFS-NEXT-V2 release plan (candidate only; not approved)

Nothing here may be run without the owner's explicit approval of the final candidate.

## Candidate

| Item | Value |
|---|---|
| Branch | `codex/gfs-next-v2` (candidate: the commit that adds this file, or a later one with identical bundle hashes) |
| API bundle SHA-256 (isolated build) | `5288b9346edf472e8d5b53480f0ec5be4d3fc990a379eeb3546a56478d6e51c7` |
| Admin bundle SHA-256 (isolated build) | `212947d443255cdc37090d87c253ed53b92d13ddb8666d7625b0a90fece6f48f` |
| Migrations | 0054–0059, additive and re-runnable; unchanged since the real-data rehearsal |

| Migration | SHA-256 (first 16) |
|---|---|
| 0054 internal tracking references | `5d06b363cdb82a2a` |
| 0055 financial audit append-only | `947e47f222c55c46` |
| 0056 chat turns | `4c83b1b9df6bbc33` |
| 0057 unique tracking numbers | `3caa57582db447a4` |
| 0058 postal tracking | `7e64fa67687685b5` |
| 0059 historical owner confirmations | `ab3bdd7b6401e272` |

## Switches that stay off at release

`SHIPMENT_NOTIFICATIONS_ENABLED`, `ORDER_INTENT_AUTOMATION_ENABLED`, `PAYMENT_AUTOMATION_V2_ENABLED`, `PAYMENT_REMINDERS_V2_ENABLED`, `META_CAPI_ENABLED`: `false`. `POSTAL_TARIFF`: not set, so no money-order amount prints. Pakistan Post is never contacted. Bank Transfer stays disabled.

## Preconditions

1. Every mandatory gate passes, or the owner records a scope decision naming what ships disabled.
2. `node scripts/verify-gfs-stable-v1.mjs` reports `NO_DRIFT`.
3. A release commit removes the build block from the two production configs; the release worktree is clean and equals the remote branch.
4. Verify the Cloudflare account and record it.

## Sequence

1. Record the live API and Admin version ids. Take a D1 Time Travel bookmark and confirm it covers everything since the verified snapshot.
2. Apply 0054 to 0059 one file at a time (do not replay the Wrangler ledger). After each, confirm its row in `cod_schema_migrations`. V1 code keeps working on this schema.
3. Deploy the API, then the Admin, each with `--keep-vars --strict`.
4. `ADMIN_EMAIL` is no longer in the config. `--keep-vars` keeps the value already on the live Worker. On any new Worker set it as a secret; without it Admin refuses everyone.
5. Check both health endpoints, sign in to Admin, open Orders, Postal tracking and Historical orders. Change nothing in these checks.
6. Watch reply outcomes and errors; write the new release manifest. Keep the V1 manifest and tag.

## Rollback

- Redeploy the recorded API and Admin versions. Never reverse D1; the new tables and triggers are ignored by V1.
- V1 Admin on schema 0059 still shows its known Packing error, so roll Admin back to the repaired V1.1 version if that has been deployed.
- Append-only and unique-tracking triggers remain after a code rollback. This is intended.

## Recovery

Use the D1 Time Travel bookmark or the encrypted snapshot, only under a separate emergency authorization, and never overwrite newer live data with an older snapshot.
