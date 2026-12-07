# Task056 — V2 core completion (2026-12-08)

## Result

Core V2 work is built and passes locally. **V2 is not ready to release.** No production code, schema, configuration, setting or message was changed. Production stays frozen as GFS-STABLE-V1.

## Requirements

| Task056 requirement | State | Evidence or remaining work |
|---|---|---|
| Freeze, drift check at start and end | Done | NO_DRIFT |
| V2 technical isolation | Partial | Invalid Cloudflare credential in V2 makes remote commands fail; config and script guard tests. The machine login still exists outside V2. |
| Admin artifact provenance | **Open** | Version `9ba1ae75` is active; source `67555a8` is still inferred from timing. Cloudflare's version tag cannot be compared with a local bundle hash. |
| One-tap COD in the 30-minute workflow | Done (V2) | EN/UR tests, including duplicate, stale, typed, expired, cancelled, switched and under-review cases. Automation stays OFF in production. |
| Admin A–G filters, history, safe actions | Done (V2) | Counts validated read-only against live data (below). |
| Financial verification | Done (V2) | Existing guards for method, destination, amount, receipt, settlement evidence, leading zeros and duplicate references; financial audit rows are now append-only. |
| Reconciliation steps for the 2 conflicts | Done | Private note, not in Git. |
| Reply speed | Partial | D1 calls for an ordinary typed reply 85 → 45 in the synthetic harness. Production latency not re-measured; last measure median 5.4 s against a 1–3 s target. |
| Message ordering | Partial | Concurrent messages are handled in send order. An older message arriving after a newer one has finished is dropped with a recorded reason and no reply. |
| VPL/RGL references and labels | Partial | Allocation action, collect amount including the COD fee, prepaid wording. No barcode, PDF/image, or VPL principal/commission split. |
| Postal booking and tracking | Blocked | Needs written permission or an official API, and a verified tariff (FIN-MO-002). |
| Zero regression | Done | See gate. |
| Documentation, identities, push | Done | `docs/RESOURCE_REGISTRY.md`. |
| Storage relocation | Not done | No move was proven unable to disrupt tools. |
| Repository privacy | Not done | Needs separate owner approval. |

Task055 items still open: Admin provenance, reply-time target, storage allocation, repository privacy, and disposal of `.audit-local/task055-admin-67555a8` (verified as a disposable copy of commit `67555a8`; removal needs owner approval).

## Defects found and fixed in V2

1. Switching from Advance to COD failed: the database guard only accepts COD from `DETAILS_COMPLETED`. The unpaid order now returns to that state first. V1's payment-reminder COD fallback may meet the same guard; this is not verified, and reminders are OFF.
2. Buttons on timer reminders did nothing because the reminder was not recorded as the current prompt.
3. Taps after expiry could get no reply.
4. A payment receipt sent after expiry got no reply. It is now answered in the customer's language; nothing is attached or changed, and an audit row records it. Admin has no queue for these.
5. COD chosen from the advance method list was rejected as invalid.

## Regression contracts

- A tap on the current COD amount button confirms once, from the recorded quote. Typed text, foreign or outdated buttons never confirm.
- The 30-minute deadline never moves on switching. Expiry is applied before the input or image is read.
- A payment under review is never converted to COD or expired.
- Advance selection does not confirm an order.
- Reconciliation groups do not overlap.
- Financial audit rows cannot be updated or deleted.
- An internal VPL/RGL reference is not a postal booking and does not allow dispatch.
- The label shows the COD total including the fee; settlement keeps the principal.
- An ordinary typed reply stays within 48 D1 calls.
- V2 has no script or configuration that reaches production.

Tests: `tests/guided-lead-only.test.ts` (Task056 groups), `tests/order-intent.test.ts`, `tests/v2-isolation-config.test.ts`, `tests/release-migration-compat.test.ts`.

The one previously skipped test covered the removed two-step Urdu COD screen and was deleted.

## Candidate migrations (never applied to production)

`0054` tracking references, `0055` append-only financial audit, `0056` per-chat turns.

## Gate

670/670 tests, 0 skipped, 57 files; type check, lint clean; `npm audit` 0 vulnerabilities; both local-config dry-runs pass; Label Printer 923/923 identical.

## Live read-only check (2026-12-07 22:15 UTC, aggregates only, 0 rows written)

V2 group query on production data: A 0, B 1,424, C 74, D 0, E 1,142 (1 archived), F 1, G 2. Matches the expected snapshot.

## Working in V2

- After a new checkout run `node scripts/install-v2-isolation.mjs`.
- The drift check cannot run from V2. Run it from the release worktree: `node scripts/verify-gfs-stable-v1.mjs --private "../.audit-local/gfs-stable-v1-private.json"`.

## Blockers needing the owner

1. **Bank evidence for the 2 conflicts** — follow the private note. Admin has no audited action to attach evidence to an already-approved payment.
2. **Bank Transfer** — provide independent proof of the beneficiary account; it stays OFF.
3. **Live acceptance** — receipt/TID approval with real funds, COD, and Urdu QR need a separately authorized test after the freeze permits it.
4. **Postal** — written permission or API access, and the verified tariff.
5. **Release** — migration and rollback rehearsal, provenance, and explicit approval of the complete replacement.

Stage percentages: `docs/GFS_ORDERFLOW_ACCEPTANCE_REGISTER.md`.
