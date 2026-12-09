# Task077: official tracking, Label Printer provenance, successor candidate

Written for: you, as owner. Work on 2026-12-09, 11:00 to 11:11 UTC. No deployment, migration, setting, message or production write. Drift: NO_DRIFT at 11:00 UTC (end result in STATUS).

## Result

**Gates 34/44 (77%); none closed.** Tracking is built and tested for manual use; the gates that depend on it need the release and genuine parcels. Live acceptance is still before its window (16:03 UTC). A successor candidate `4aa9835` replaces `449b506` for approval.

## 1. Pakistan Post tracking

| Requirement | State |
|---|---|
| Official link `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=` | Already the only link built (`pakistanPostViewUrl`), from a valid article only; an internal `GFS-` reference never becomes one. Tested, and seen in the local Admin |
| Article validation, duplicates, order association | Domestic (3 letters + 8 digits) and international (2 + 9 + 2) forms; one number per order; existing tests pass |
| Admin tracking dashboard, history, manual result import (paste or list), delivery/return classification | Already built (Task057/058); `/postal` re-checked in Chrome, no console error |
| Customer tracking links | In free-form notices after dispatch; templates carry no link (cannot be edited without resubmission) |
| Follow-up reminders | **New**: Admin-only flag "follow up (N days idle)" for open shipments (3 days at destination, out for delivery, attempted, collection or return; 5 days otherwise). Working defaults for the operator, not postal rules. Sends nothing, contacts no one |
| Terms of use (read 2026-12-09) | Visitors must access the information "manually by request and not programmatically by macro or other automated means"; no clause on linking or on registration for tracking. So manual links and operator-pasted results fit; automated retrieval does not. The tracking page itself answered "down for maintenance" at that one read |

Automated retrieval stays separate and OFF. No page was requested by code.

**S5 and S7:** the gates are worded as registration and permission for the postal feed. Your direction removes the need for registration for manual use, but I cannot rewrite a gate. Proposal for you: split each into a manual-link part (supported; closes with live evidence after release and one genuine parcel) and an automated-retrieval part (deferred). Neither is marked PASS now.

## 2. Label Printer provenance (read only; nothing changed)

- Baseline: `.audit-local/label-printer-before.json`, 923 files, recorded 2026-11-25.
- Provenance: the folder is its own project inside the shared `D:\free seeds` Git repository. Four commits by "Get Free Seeds Engineering" on 2026-12-09 (13:08 to 15:09 Pakistan) touch it: fix preserving printer imports (`83c206f`), Urdu ink edge fix and MO diagnostics (`62be264`), staging release and live MO verification (`8f6952d`, LP-084), N76 print acceptance (`9149e05`, LP-085). They come from the printer project's own records (`docs/MO51_*`), not from GFS Orderflow work. No uncommitted source change.
- Difference: 3 baseline files removed (old `dist` bundles) and 17 added (new bundles, 7 MO decision and report documents, 7 test scripts); 8 files edited. Proposed revised baseline: **937 files**, hashed now, kept privately at `.audit-local/label-printer-proposed-20261209.json` (not in Git).
- Both baselines are preserved; the original stays the record until you confirm. Nothing was reverted or overwritten.

## 3. Live acceptance

Not measurable: the window opens 16:03 UTC (21:03 Pakistan) and needs 500 replies (last count 176). Nothing polled or generated. One read after 16:03 UTC. If the count is short I will propose one extended window.

## 4. Successor candidate `4aa9835`

Adds only the follow-up flag (`packages/core/src/postal.ts`, `apps/admin/src/postal-admin.ts`). No migration (schema 0060), no new setting. Manifest `GFS-V2-TASK077-candidate.manifest.json` verified; api `4d9ef43d…8167757a`, admin `4b5f64e2…3cb0ba2` (full hashes in the manifest). `449b506` stays verified and is the fallback if you do not want the flag. Tests: **863/863** (847 candidate + 11 proposal + 5 new); runtime **104/104** rerun on this code; lint, type check, audit pass.

## 5 and 6. Activation and shipment notices

Unchanged: `ORDER_INTENT_AUTOMATION_ENABLED` alone; legacy five-stage reminders off; shipment notices off. Meta re-read through Chrome (business 568026370701542, WhatsApp account 2616648355452496 "Get Free Seeds"): all 12 `gfs_shipment_*` templates, English and Urdu, are **Active - Quality pending**, texts as registered. Actual free delivery is still unproven until the first send. Safest live test: package B1 (one unheld tester-only order). Remaining limitation: a held test order cannot run reminders or expiry without replacing migration 0053's triggers (not adopted).

## Requirements

| Section | Status |
|---|---|
| 1 Tracking | PASS built and tested for manual use; S5/S7 gates BLOCKED pending your wording decision and release |
| 2 Label Printer | PASS provenance recorded; baseline confirmation is approval item D |
| 3 Live acceptance | BLOCKED until 16:03 UTC and 500 replies |
| 4 Combined release | PASS prepared (successor `4aa9835`) |
| 5 30-minute activation | BLOCKED on your approval; evidence unchanged |
| 6 Shipment notices | PASS verified (Meta Active); activation BLOCKED |
| 7 Close S0–S9 | FAIL as a whole: 34/44 |
| 8 Zero regression | PASS |
| 9 Records and push | PASS |
