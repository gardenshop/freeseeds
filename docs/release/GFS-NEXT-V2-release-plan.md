# GFS-NEXT-V2 release plan (candidate only; not approved)

Nothing here may be run without the owner's explicit approval of the final candidate.

## Candidate

| Item | Value |
|---|---|
| Branch | `codex/gfs-next-v2` (candidate: the commit that adds this file, or a later one with identical bundle hashes) |
| API bundle SHA-256 (isolated build) | `82e1046c43eef6a74bce2bcf91b426cf1099c1cc55faa46017cf8c5bbd76ef79` |
| Admin bundle SHA-256 (isolated build) | `1bd652e63143e2f6c4e4b07cb59bb186a8c0c69cd402dae4f4ee95eff4ff64dd` |
| Migrations | 0054–0060, re-runnable. 0054–0059 add only; 0060 also replaces six settlement guards. Rehearsed on real data (owner run, 2026-12-08) |

| Migration | SHA-256 (first 16) |
|---|---|
| 0054 internal tracking references | `5d06b363cdb82a2a` |
| 0055 financial audit append-only | `947e47f222c55c46` |
| 0056 chat turns | `4c83b1b9df6bbc33` |
| 0057 unique tracking numbers | `3caa57582db447a4` |
| 0058 postal tracking | `7e64fa67687685b5` |
| 0059 historical owner confirmations | `ab3bdd7b6401e272` |
| 0060 money order net settlement | `df03af9ef0cf23b4` |

## Switches that stay off at release

`SHIPMENT_NOTIFICATIONS_ENABLED`, `ORDER_INTENT_AUTOMATION_ENABLED`, `PAYMENT_AUTOMATION_V2_ENABLED`, `PAYMENT_REMINDERS_V2_ENABLED`, `META_CAPI_ENABLED`: `false`. `POSTAL_TARIFF`: the owner-verified VP tariff; without it no money-order amount prints. Pakistan Post is never contacted. Bank Transfer stays disabled.

## Preconditions

0. `node scripts/verify-v1-on-v2-schema.mjs` and `npm run test:runtime` pass on the candidate. The recovery rehearsal is already done; repeat it only if a migration changes.
1. Every mandatory gate passes, or the owner records a scope decision naming what ships disabled.
2. `node scripts/verify-gfs-stable-v1.mjs --manifest docs/release/GFS-STABLE-V1.1.manifest.json` reports `NO_DRIFT`.
3. A release commit removes the build block from the two production configs; the release worktree is clean and equals the remote branch.
4. Verify the Cloudflare account and record it.

## Sequence

1. Record the live API and Admin version ids. Take a D1 Time Travel bookmark and confirm it covers everything since the verified snapshot.
2. Apply 0054 to 0060 one file at a time (do not replay the Wrangler ledger). After each, confirm its row in `cod_schema_migrations`. V1 code keeps working on this schema.
3. Deploy the API, then the Admin, each with `--keep-vars --strict`.
4. `ADMIN_EMAIL` is no longer in the config. `--keep-vars` keeps the value already on the live Worker. On any new Worker set it as a secret; without it Admin refuses everyone.
5. Check both health endpoints, sign in to Admin, open Orders, Postal tracking and Historical orders. Change nothing in these checks.
6. Watch reply outcomes and errors; write the new release manifest. Keep the V1 manifest and tag.

## Staged acceptance

Each stage needs its own owner approval and passes before the next. Stages waive no requirement.

1. Core: migrations and both Workers with every switch off. Check ordering, one-tap COD in English and Urdu, QR delivery, Admin queues, on genuine traffic only.
2. Owner operations: historical reconciliation and money order settlement on real records the owner chooses.
3. 30-minute workflow switched on.
4. Shipment notices switched on, after the billing decision.

## Latency acceptance and rollback thresholds

Compare 24 hours and at least 500 replies, aggregate queries only.

| Measure | V1.1 baseline (2026-12-08) | Accept | Ask the owner to roll back |
|---|---|---|---|
| Receipt to send start, median / P95 | 3.6 s / 5.6 s (n=1,633) | median at most 3.6 s; about 1.5 s expected | median over 4.5 s or P95 over 7 s |
| Receipt to Meta acceptance, median / P95 | 5.7 s / 8.0 s (n=1,240, V1.1 records only part) | not worse | median over 6.5 s |
| Inbound messages unresolved or suppressed | 4.0% (68 of 1,718) | at most 4.0% | over 5% |

The 1–3 s target stays. No rollback is automatic.

## Rollback

- Redeploy the recorded API and Admin versions. Never reverse D1; the new tables and triggers are ignored by V1.
- Roll Admin back to V1.1 (`670d1150`), not to `9ba1ae75`.
- A money order settled net of commission stays recorded; V1.1 shows it as paid but cannot create new net settlements.
- Append-only and unique-tracking triggers remain after a code rollback. This is intended.

## Recovery

Use the D1 Time Travel bookmark or the encrypted snapshot, only under a separate emergency authorization, and never overwrite newer live data with an older snapshot.
