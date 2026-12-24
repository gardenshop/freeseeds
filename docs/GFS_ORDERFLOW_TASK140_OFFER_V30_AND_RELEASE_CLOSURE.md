# GFS ORDERFLOW Task136-140: Offer Design 03, OFFER v30, D1 repairs and release closure

Date: 2026-12-24 (times PKT). Covers Task136, Task138, Task139 and Task140.

## 1. Outcome

- **OFFER v30 is live** (content only, published through live Admin at ~11:46 under the Task140 owner approval). It carries the approved Design 03 header `offer-header.jpg` (SHA-256 `5d4029d0...`, 421,397 bytes, read back from Admin) with native buttons. The stock-availability sentence is replaced in English and Urdu with "five packets from the available seasonal varieties", and the duplicate English "Lettuce" is removed. WELCOME v18 and its image, PROVINCE_DELIVERY v2 (delivery prices), API and Admin are unchanged. Manifest: `docs/release/GFS-V2-TASK140-OFFER-V30.content-manifest.json`.
- **Design 3 needs no API release.** The live registry path already sends the OFFER image, so the flag `OFFER_DESIGN_03_ENABLED` (`codex/gfs-design03`, `1b27d7a`/`9620064`) is redundant and is not released. Its QA (139/139) is kept as history (`GFS-V2-TASK138-design03-candidate.manifest.json`).
- **Task135 API** (`3098d52`, bundle `7d18bb84...`) is owner-approved for deployment after the 18:10 D1 capture; the deployment is supervised, not automatic (owner choice in Task139). Admin `66f4f306` stays unchanged by that deployment.
- **Admin + migration 0076 candidate** `8c28eb4` (Admin bundle `171ddad3...`, migration `d4b4a055...`) passed every local gate and awaits its own exact approval (`GFS-V2-TASK138-admin-candidate.manifest.json`).

## 2. Incident found and corrected (Task139-140)

OFFER v28/v29 (published 11:28-11:30 in Admin) attached the Design 03 **reference frame** (`offer-frame-reference.png`, re-encoded `b2c4116b...`) as the OFFER image. That artwork contains a painted "I Agree & Continue" button and "Next: Delivery", which the rules forbid (customers may tap the picture), and the v29 text restored a stock claim. Evidence that it reached customers is the live code path (published OFFER media are attached at the OFFER step); no device capture. It was live for about 16 minutes before v30 replaced it. The frame media is disabled, not deleted.

## 3. Previews

Synthetic renders of exact payloads from the registry code path (not device captures), all in `.audit-local/task136/preview/`: v29 live vs Design 3 (`task139-offer-v29-preview.png`), proposed v30 (`task139-offer-v30-preview.png`), final v30 (`task140-offer-v30-final.png`). Buttons: `CONTINUE_ORDER` "Continue Order" / "آرڈر جاری رکھیں", `CANCEL_OFFER` "Cancel Offer" / "آفر منسوخ کریں." (the CANCEL_OFFER title is fixed in code; the trailing "." in Urdu needs an API change and was left as is).

## 4. D1 read repairs

Measured read-only (16 h insights after 0075, rows per run, runs): Conversations list 38,032 (466), conversations COUNT with LEFT JOIN 19,472 (467), outbound by customer 104,243 (72), COUNT(*) conversations 16,574 (206), 24 h active CASE count 16,570 (175).

| Query | Repair | Where |
|---|---|---|
| Conversations list | newest activity window through indexes, full-sort fallback, randomized equivalence tests | `150a8df` |
| 24 h active count | two indexed range counts | `150a8df` |
| Page count and summary total | stored count `admin_row_counts` kept exact by triggers; `COUNT(*)` fallback without 0076 | `8c28eb4` + 0076 |
| Customer history fallback | index `outbound_messages(customer_id, created_at)` | 0076 |
| COD guards / fulfillment enqueue | indexed audit lookups, `tracking_references` drive | `3098d52` (Task135) |

**Still expensive:** Orders counts (`readOrderCounts`, about 42,251 rows per run, 176 runs in 16 h, driven by the open Orders tab). Exact results need stored per-order flags, which means another migration; not changed (Orders layout is locked). Post-release savings must be measured from a fresh insights window.

## 5. Gates

| Artifact | Unit | Typecheck/lint/audit | Runtime | QA | Browser |
|---|---|---|---|---|---|
| Task135 `3098d52` (API 7d18bb84) | 1316/1316 | 0/0/0 | 120/120 | 139/139 (QA e10e047e, 10:51) | n/a |
| Admin+0076 `8c28eb4` (API 7d18bb84, Admin 171ddad3) | 1330/1330 | 0/0/0; V1-on-V2 PASS to 0076 | 97/97 (12:04) | reuse 139/139 (same API hash) | PASS, no console error |
| Design 3 `9620064` (API 68d76809), not released | offer tests pass | 0/0/0 | 97/97 | 139/139 (QA 280397d4, 11:18-12:03) | PASS |
| OFFER v30 (content) | exact payload capture EN/UR | n/a | n/a | n/a | Admin readback, no console error |

## 6. Scheduled D1 capture

One-time Windows task "GFS Task139 D1 capture (read-only, one-time)" at 18:10 (`.audit-local/task139-d1-capture.mjs`): it stops before any call unless `wrangler whoami` lists account `cb5066a6...`, writes only to `.audit-local/task136/d1-24h-1810/`, refuses a second run, and performs no deploy. It needs the owner signed in to Windows. The in-session wake-up was cancelled to prevent a duplicate.

## 7. Task123-140

| Task | Result |
|---|---|
| 123-133 | PASS (see Task133 report) |
| 134 | PASS (production recheck; review orders left to the owner) |
| 135 | PASS (candidate, QA 139/139); deployment pending: approved, supervised after the 18:10 capture |
| 136 | PASS (Design 3 built behind a flag, Admin index reads, parallel-development rule) |
| 137 | not a separate brief in this record |
| 138 | PASS (0076 and stored count, previews); QA run once on the final Design 3 hash |
| 139 | PASS (v29 incident found, previews, capture scheduled) |
| 140 | PASS (OFFER v30 published and verified); Task135 deployment and 0076 approval pending |

## 8. O01-O23

Unchanged from Task133 except: O04/O05 live evidence (Task128/133), O09 live (Task131), O10/O14/O15 label automation live. Open: O06, O07, O12 (owner decisions), O16 (blocked externally by the tracking site's terms), O19/O20 acceptance from genuine traffic, O23 handover (this report).

## 9. Stage gates

39/44 = 88.6%, unchanged: S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100. The open gates (S2, S5, S6 deferred, S7, S8) are external or owner scope.

## 10. Remaining launch work

1. Supervised Task135 API deployment after the 18:10 capture (fresh Time Travel point, bundle hash check, `--keep-vars --strict`; rollback API f1dc359d then d8e56ea8).
2. Owner approval of Admin `8c28eb4` + migration 0076 (exact hashes in the manifest), then apply and deploy.
3. Decision on stored Orders counts (another migration) if the Orders reads must fall under 10,000 rows per run.
4. Six review orders awaiting the owner (GFS-REVIEW-RECONCILIATION-001).
5. External/owner gates S2, S5-S8.
