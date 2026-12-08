# Release and activation approvals (prepared, nothing enabled)

Written for: you, as owner. Each scope is approved on its own. Updated by Task073; it replaces the Task072 version, whose 30-minute switches were wrong.

## Common prerequisite

Stage 1 acceptance: after 2026-12-09 16:03 UTC with 500 comparable replies and no rollback threshold crossed. Only then is GFS-STABLE-V2.0 tagged and any scope below used.

Rollback for either release: API `128c4373-3b84-4071-8f54-d830b8434697`, Admin `785633c4-db69-4c9f-beda-813d79b2d58d`. No migration is involved; the database stays at 0060.

## Scope 1: release (choose one)

| | 1A: label only | 1B: label and Task073 fixes |
|---|---|---|
| Commit | `ac361b5` | `ab79fa9` |
| Manifest | `GFS-V2-LABEL-candidate.manifest.json` | `GFS-V2-FOLLOWUP-candidate.manifest.json` |
| Contains | Corrected customer label | 1A, replies to voice, video, sticker, location and contact messages, late-receipt list, 30-minute test-order fixes |
| Evidence | Tests 812/812, runtime 95/95 | Tests 821/821, runtime 97/97, build, type check, lint |
| Browser check | Not needed again | "Confirm received payments" checked, no console error |
| Notices and automation | Off | Off |
| Approval words | "Approve release of ac361b5, notices off" | "Approve release of ab79fa9, notices off" |

Recommended: 1B. Scope 2 requires it.

## Scope 2: 30-minute payment workflow

| Item | Value |
|---|---|
| Change | API `ORDER_INTENT_AUTOMATION_ENABLED` from `false` to `true`. Nothing else |
| Do not change | `PAYMENT_AUTOMATION_V2_ENABLED` and `PAYMENT_REMINDERS_V2_ENABLED` stay `false`: they start the old five-stage advance reminders, which never expire an order |
| Needs first | Release 1B |
| Test limit | A held test order cannot run this workflow: its safeguards forbid COD and expiry. No held-order production test exists |
| Instead: observed activation | Switch on while you are available; check the first 5 genuine new orders for one options message, a deadline starting at delivery, +10 and +25 only where free (otherwise a recorded reason), expiry at +30, no automatic COD, no duplicate order |
| Stop at once if | An order gets no options; a duplicate order; a message to a confirmed or paid order; `ORDER_INTENT_EXPIRY_FAILED` in the log; any paid delivery in Meta |
| Off | Set it back to `false`. Open requests still expire at their deadline; their reminders stop |
| Not satisfied by this | Gate S9 REL03 (authorized controlled tests) |
| Approval words | "Approve observed activation of the 30-minute workflow" |

## Scope 3: shipment notices

| Item | Value |
|---|---|
| Change | API `SHIPMENT_NOTIFICATIONS_ENABLED` from `false` to `true` |
| Needs first | Release 1A or 1B; the operator saves the customer image per parcel |
| Reach | Plain messages only, so only customers who messaged in the last 24 hours and are verified free. Most dispatch and delivery notices will be skipped, each with a recorded reason. The 12 approved templates are not used |
| First parcel | Test and held orders are never messaged, so the test is one genuine parcel. For the first 24 hours record postal events for that parcel only |
| Check | One notice or one skip reason per event; no repeat; no internal label; 0 paid messages |
| Off | Set back to `false` |
| Approval words | "Approve activation of shipment notices, first parcel observed" |

## Your other decisions

| Decision | Effect |
|---|---|
| Allow approved templates outside the 24-hour window, only inside a proven free entry window | Lets notices reach more customers free. It changes a standing messaging rule; I would then build it, switched off |
| Confirm that the two 30-minute reminders replace the old notifications "2 and 5" | Closes O07 |
| Confirm historical orders on the reconciliation screen | Closes the S2 live gate |
| Say whether the deployed Admin screens are accepted | Closes S9 REL02 |

Still off and not packaged: automated postal retrieval, CAPI, Bank Transfer.
