# Task088: Releases A and B live, content corrected, Release C held at the migration step (2026-12-10)

Written for: the owner.

**Live: API `c84972cd` (code `0d7fd41`), Admin `22976f1d` (code `1ac97f3`), schema 0060. OFFER v27 and REVIEW v10 published. Migration 0061 and Release C not applied: the agent's permission system refused the production migration; every gate before it passed.**

## Live now
| Item | Value |
|---|---|
| API | `c84972cd-e3b7-438d-ba4e-4f33f83e5b63`, deployed 08:05:16 UTC, bundle `483a549a...` = manifest `GFS-V2-TASK086-flow-repair-candidate` |
| Admin | `22976f1d-afcc-46d6-b92f-1bd3fa7e7a50`, deployed 08:06:50 UTC, bundle `f4fb4521...` = manifest `GFS-V2-TASK085-simple-payment-candidate` |
| Release config | `codex/gfs-v2-release-task080` at `d436605`, unchanged; uploaded `--no-bundle --keep-vars --strict` |
| Schema | 0060 (69 tables, 65 indexes, 83 triggers) |
| Content | OFFER v27 (only "Limited Stock" / "(محدود اسٹاک)" removed), REVIEW v10 (last line "Please confirm your order." / "اپنے آرڈر کی تصدیق کریں۔") |
| Manifest | `docs/release/GFS-V2-TASK088-LIVE.manifest.json`; private payment baseline `.audit-local/gfs-v2-task088-private.json`; NO_DRIFT 08:14:59 UTC |
| Rollback | API `c0f335c9` (then `1d129ee1`, `128c4373`); Admin `7a13c76f` (then `9bd2de5d`); content: Admin Rollback to OFFER v26 / REVIEW v9; never reverse D1 |
| Switches | unchanged: 30-minute workflow ON/PUBLIC, shipment notices ON, recovery reminders ON; templates, legacy five-stage reminders, CAPI, Bank Transfer OFF |

## Checks
- Identity: GitHub `gardenshop`; Cloudflare account `cb5066a6...`; Meta business `568026370701542`, ad account `1198439777611633` (Chrome, read only).
- Before: NO_DRIFT 08:03 UTC; both candidate manifests rebuilt and verified (`CANDIDATE_VERIFIED`); release worktree clean and equal to its remote; release config unchanged since `4aa9835`; wrangler dry-run of both uploads OK; Time Travel bookmark taken 08:04:57 UTC (kept privately).
- After A: health 200, 5 API secret names unchanged, 100% on the new version, drift only `apiVersion`.
- After B: Access 302, 3 Admin secret names unchanged; `/orders`, `/payments/verify`, `/conversations`, `/postal`, `/analytics`, `/whatsapp-content` 200 in the owner browser; no console error except the expected 404 for the Release C review endpoint.
- Payment screens (live, structure only): `/payments/verify` and the order payment panel each have one text field (TID), "Confirm Payment – Rs.X", no checkbox, no evidence-reference field; order panel keeps the secondary "Request Reference". After screenshot privately in `.audit-local/`. No live "before" screenshot was taken before deploying; the before state is the Task085 local record.
- After content: drift only versions and content tables (88→90 versions, 123→127 action labels); new manifest recorded, NO_DRIFT.

## Release C (230e1e6, migration 0061)
| Gate | Result |
|---|---|
| Additive, pinned hash `65a4575c...` | PASS |
| Recovery rehearsal on the encrypted 2026-12-07 snapshot (`0217cd83...`, user-protected key, no passphrase) | PASS: 0054–0061 applied, integrity ok, 0 foreign-key errors, existing objects and totals unchanged, 0 plaintext files |
| 0061 on the exported live schema (no data), applied twice | PASS: +4 tables, +2 indexes, +10 triggers, 0 existing objects changed, integrity ok |
| V1.1 rollback code on 0054–0061 (`verify-v1-on-v2-schema`) | PASS |
| Bundles of `230e1e6` | API `cc1a5d57...`, Admin `2042f773...`; dry-run OK |
| Production aggregates before | 2,735 orders, PKR 873,150 payable, 6 paid, every order has a payment, PKR 2,500 approved, `quick_check` ok |
| Time Travel bookmark | taken 08:12:19 UTC (kept privately) |
| Apply 0061 | **BLOCKED**: refused by the agent permission system; nothing written |
| Deploy C | not started (depends on 0061) |

To finish: allow the agent to run `wrangler d1 execute getfreeseeds-staging --remote --file <0061>` (or run it yourself from `.gfs-v2-release`), then API and Admin are uploaded from `.audit-local/task088-release/*-230e1e6/index.js` with the same command as A/B. New switches stay off by absence.

## Tracking series
Production has 0 postal shipments and 0 internal references. Pakistan Post's own articles use VPL+YYMM+4 digits, but those are issued at booking; no evidence shows GFS may issue them. The internal `GFS-VPL/RGL-YYMM-NNNN` form stays; official numbers are entered only from the post office.

## Live WhatsApp test
Not run. It is meant to cover the full released flow; it waits for Release C, so the one approved test also shows T+20, the status line and the fallback disclosure. A held test order cannot run reminders (GFS-ORDER-INTENT-ACTIVATION-001); reminder timing stays runtime-tested unless the owner accepts the B1-style unheld exception.

## Requirements
| Requirement | Result |
|---|---|
| Release A deployed exact, verified | PASS |
| Release B deployed exact, verified in browser | PASS |
| REVIEW v10, OFFER Limited Stock removed | PASS |
| CONFIRMATION v5 | No change needed: used only with the workflow off; the live flow uses the code layout |
| Offer "Cancel Offer" | Kept (pre-order screen; no order exists yet); Review, payment options and reminders have no Cancel |
| Wrangler dry-run, README, RESOURCE_REGISTRY | PASS |
| 0061 gates | PASS; apply BLOCKED |
| Release C | BLOCKED |
| Live test | NOT RUN (waits for C) |
| Switch activation | NOT DONE (needs C and separate approval) |
| NO_DRIFT start and end | PASS |
