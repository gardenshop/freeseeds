# GFS-NEXT-V2 release plan (candidate only; not approved)

Nothing here may be run without the owner's explicit approval of the final candidate.

## Candidate

| Item | Value |
|---|---|
| Branch | `codex/gfs-next-v2` |
| Exact commit, bundles, release configuration and migrations | `GFS-NEXT-V2-candidate.manifest.json` |
| Verify | `node scripts/gfs-v2-candidate-manifest.mjs --verify` |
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

## Configuration compared with live (read-only, 2026-12-08)

Bindings (D1, R2, queue, version metadata) are identical and no existing value changes. New: `SHIPMENT_NOTIFICATIONS_ENABLED=false` (API), `POSTAL_TARIFF` and `LABEL_SENDER` (Admin). Kept by `--keep-vars`: the reactive budget settings and recovery start time (API), `ADMIN_EMAIL` and `META_FLOW_ID` (Admin). Secrets are untouched by a deploy. Cron stays every minute; queue consumer and dead-letter queue are unchanged.

## What stage 1 changes for customers

- Free-window proof starts being accepted. Replies to ad customers are then recorded as free instead of using the reply budget.
- A payment receipt is always acknowledged inside the service window.
- Existing payment-choice recovery stays on in stage 1. Blocked reminders close cleanly; there is no backlog replay. Volume and open items: `../GFS_ORDERFLOW_TASK066_CONTROLLED_RELEASE.md`.
- Payment reminders arrive with real line breaks instead of typed `
`.
- A receipt file that cannot be accepted is answered with a request for a photo or PDF.

## Preconditions

0. `node scripts/gfs-v2-candidate-manifest.mjs --verify`, `node scripts/verify-v1-on-v2-schema.mjs` and `npm run test:runtime` pass on the candidate. The recovery rehearsal is already done; repeat it only if a migration changes.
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

1. Core: migrations and both Workers with every new switch off; the existing payment-choice recovery stays on. Check ordering, one-tap COD in English and Urdu, QR delivery, Admin queues, on genuine traffic only.
2. Owner operations: historical reconciliation and money order settlement on real records the owner chooses.
3. 30-minute workflow switched on.
4. Shipment notices switched on, after the billing decision.

## Latency acceptance and rollback thresholds

Run `latency-acceptance.sql` over 24 hours with at least 500 replies, before and after.

| Measure | V1.1 baseline (2026-12-07 12:00 to 12-08 12:00 UTC) | Accept | Ask the owner to roll back |
|---|---|---|---|
| App: receipt to send start, median / P95 / max | 3.6 / 5.6 / 4,485 s (n=1,625) | median at most 3.6 s | median over 4.5 s or P95 over 7 s |
| With Meta: receipt to acceptance, median / P95 / max | 5.7 / 8.0 / 4,486 s (n=1,222, V1.1 records only part) | not worse | median over 6.5 s |
| Inputs unresolved or suppressed | 4.9% (83 of 1,699) | at most 4.9% | over 6% |

Meta's delivery time to the phone is not measured. The maximum is a rare late retry and is reported, not used as a threshold. About 1.5 s to send start is a projection for V2. The 1–3 s target stays. No rollback is automatic.

## Rollback

- Redeploy the recorded API and Admin versions. Never reverse D1; the new tables and triggers are ignored by V1.
- Roll Admin back to V1.1 (`670d1150`), not to `9ba1ae75`.
- A money order settled net of commission stays recorded; V1.1 shows it as paid but cannot create new net settlements.
- Append-only and unique-tracking triggers remain after a code rollback. This is intended.

## Recovery

Use the D1 Time Travel bookmark or the encrypted snapshot, only under a separate emergency authorization, and never overwrite newer live data with an older snapshot.
