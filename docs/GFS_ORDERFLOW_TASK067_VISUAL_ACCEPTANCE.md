# Task067: visual acceptance before stage 1 (2026-12-08)

## Decision

Stage 1 is ready for the owner's decision. Nothing has been deployed. Candidate `a4df1db7` is superseded by `9ec6dd4d`.

> Approve release of 9ec6dd4d, stage1, recovery on, listed deferrals accepted

## Private evidence (not in Git)

Folder `.audit-local/task067-visual-review/` under the project root: `GFS-Task067-visual-acceptance.pdf` (19 pages: before, after, change, benefit, risk), screenshots, and two 4×6 label PDFs. All data is synthetic.

Method: live sources (API `3bc514b`, Admin `365003c`) and the candidate ran locally side by side with identical synthetic input; Meta calls were answered inside the Worker. WhatsApp images are rendered previews of the exact payloads, not phone screenshots.

## Findings

- WhatsApp checkout, prices, one-tap COD, both QR methods, switching and sent reminders: identical in English and Urdu apart from order numbers, except the line-break fix below.
- **New defect, also live now:** the four published reminder templates hold line breaks as typed `\n`, which customers receive as written. Fixed in `9ec6dd4d` when the message is built; stored rows are unchanged.
- Defects present in live V1.1 and fixed only in the candidate: the line breaks, stuck reminders, relabelled reply accounting, reminders to superseded or closed orders, unusable receipt files unanswered.
- Admin: three new pages (Confirm Received Payments, Historical Orders, Postal Tracking), a reconciliation group filter, an internal reference button, a money-order form replacing pop-ups, and a new label. Nothing else removed.
- The new pages have no link back to Admin home.
- The new label prints a money-order split (for a Rs.250 parcel, 175+75; both commission readings agree at this amount).
- Receipts, read-only: 11 orders in payment review have no accepted acknowledgement; 3 (all from 8 December) are inside the service window, 8 are not. Nothing was resent.

## Artifacts

Full SHA-256 values: `docs/release/GFS-NEXT-V2-candidate.manifest.json`. Commit `9ec6dd4d6a835287d4c45c4db9fc6805eb022fc4`; API bundle starts `6fe812965b672c68`; Admin bundle `0526e86975e7c349`, unchanged. Migrations 0054–0060 unchanged. Rollback: API `2af4c35e`, Admin `670d1150`; never reverse D1.

Stage 1 settings, scope, deferrals and rollback thresholds are those in the Task066 report. Full acceptance, separate from stage 1 readiness, stays 31/44 (70%).

## Requirement check

| Requirement | Result |
|---|---|
| Production unchanged; NO_DRIFT at start and end | PASS |
| Before/after of the twelve areas | PASS (live money-order pop-ups are described in text; WhatsApp is rendered, not on a device) |
| New and removed functions listed | PASS |
| Private screenshots and one PDF on D:, outside Git | PASS |
| Stage 1 scope and switches | PASS (configuration comparison reused from Task066) |
| Receipt responses, stale reminder suppression, free-window correction | PASS (tests) |
| Unacknowledged receipts reviewed read-only | PASS |
| Label size and barcode, digital | PASS: 4×6 in, `VPL00000001`, 0.52 mm bar width |
| Label physical print and scan | BLOCKED: owner action |
| Repair, retest, full regression | PASS: 792/792, typecheck, lint, runtime 92/92, audit 0, 923/923 |
| New manifest for the changed candidate | PASS |
| Pulse every 60 seconds in the requested format | FAIL: progress was reported, not in that format or interval |
| Task066 pre-release gates | PASS |
| Task066 release and post-release acceptance | BLOCKED: no approval |

## Manual task for label acceptance

Print `label-print-test-4x6.pdf` on the label printer at 100% (no "fit to page"), then scan the barcode with a phone. It must read `VPL00000001`. Label acceptance stays open until that is reported.
