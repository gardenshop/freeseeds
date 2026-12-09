# Release and activation approval package (prepared, nothing enabled)

Written for: you, as owner. Three actions, A then B then C. Each needs its own approval. Updated by Task074; it replaces the Task073 version.

## Before any of them

Stage 1 acceptance: after 2026-12-09 16:03 UTC (21:03 Pakistan), with at least 500 comparable replies and no rollback threshold crossed. Only then is GFS-STABLE-V2.0 tagged.

Rollback thresholds (approved, Task066): send start median over 4.5 s or P95 over 7 s; Meta acceptance median over 6.5 s; unresolved or suppressed inputs over 6%; any order or payment inconsistency. Nothing rolls back automatically.

## A: combined code release, everything new OFF

| Item | Value |
|---|---|
| Commit | `449b506` (contains `ac361b5` and `ab79fa9`; no other candidate is needed) |
| Manifest | `GFS-V2-FOLLOWUP-candidate.manifest.json`, verified before deploying |
| Database | No migration; stays at 0060 |
| API settings | `ORDER_INTENT_AUTOMATION_ENABLED=false`, `ORDER_INTENT_ROLLOUT_MODE=TESTER_ONLY`, `SHIPMENT_NOTIFICATIONS_ENABLED=false`, `SHIPMENT_TEMPLATES_ENABLED=false`. `ORDER_INTENT_ROLLOUT_MODE` and `SHIPMENT_TEMPLATES_ENABLED` are new |
| Customers see | Correct customer label; guidance for voice, video, sticker, location and contact messages; a restarted chat keeps the earlier order's language |
| Operator sees | "Receipts sent after the request expired" on "Confirm received payments" |
| Accept when | Health passes, served code equals the manifest, 0 migrations pending, thresholds hold, no paid delivery |
| Rollback | API `128c4373-3b84-4071-8f54-d830b8434697`, Admin `785633c4-db69-4c9f-beda-813d79b2d58d` |
| Approval words | "Approve release of 449b506, everything off" |

## B: controlled 30-minute workflow (needs A)

Switch only these. `PAYMENT_AUTOMATION_V2_ENABLED` and `PAYMENT_REMINDERS_V2_ENABLED` stay `false`: they are the old five-stage reminders, which never expire an order.

### B1: your phone only

| Item | Value |
|---|---|
| Change | `ORDER_INTENT_AUTOMATION_ENABLED=true`; `ORDER_INTENT_ROLLOUT_MODE` stays `TESTER_ONLY`. Every other customer is unaffected |
| First confirm | The configured tester number is your phone. If none is configured, nobody enters the workflow |
| Test | Start from your click-to-WhatsApp advertisement (without that, +10 and +25 are not free and are skipped). Reach the payment options, then do nothing |
| Pass | Options once; deadline 30 minutes from delivery; one reminder at +10 and at +25; expired at +30; no COD, no payment, no second order. Then tap the old COD button: nothing is confirmed |
| Exception you must accept | This is a real, **unheld** order without the 10-message test budget, because a held test order cannot run reminders or expiry. It departs from the test-safety rule. It is never paid, confirmed or dispatched |
| Rollback | `ORDER_INTENT_AUTOMATION_ENABLED=false`. An open request still expires |
| Approval words | "Approve tester-only activation of the 30-minute workflow, with one unheld test order from my phone" |

### B2: all customers (needs B1 passed)

| Item | Value |
|---|---|
| Change | `ORDER_INTENT_ROLLOUT_MODE=PUBLIC` |
| Watch | The first 5 genuine orders. This is rollout evidence, not a replacement for B1 |
| Stop at once if | An order gets no options; a duplicate order; automatic COD; a reminder to a confirmed or paid order; `ORDER_INTENT_EXPIRY_FAILED` in the log; any paid delivery |
| Rollback | Back to `TESTER_ONLY`, or the first switch to `false` |
| Approval words | "Approve public activation of the 30-minute workflow" |

## C: shipment notices (needs A; independent of B)

Test and held orders are never messaged, so acceptance uses one genuine parcel. Before switching on, confirm no older unsent postal event exists; for the first 24 hours record events for that parcel only. The operator saves the customer image per parcel.

### C1: inside the 24-hour window only

| Item | Value |
|---|---|
| Change | `SHIPMENT_NOTIFICATIONS_ENABLED=true` |
| Reach | Only customers who messaged in the last 24 hours and are verified free. Most dispatch and delivery notices are skipped, each with a recorded reason |
| Pass | One notice or one skip reason per event; no repeat; right customer and language; no internal label; no paid delivery |
| Rollback | Set to `false` |
| Approval words | "Approve activation of shipment notices, first parcel observed" |

### C2: approved templates after 24 hours (needs C1; changes a standing rule)

| Item | Value |
|---|---|
| Change | `SHIPMENT_TEMPLATES_ENABLED=true` |
| Effect | Outside the 24-hour window, one of the 12 approved templates is sent **only** where Meta's free entry window (up to 7 days from the advertisement) is proven. Otherwise nothing is sent |
| Covers | Label (with the customer image), dispatched, out for delivery (COD or prepaid), delivered, returned. Other updates have no template and are skipped |
| Limit | Templates carry the tracking number but no link. Sending stops on 2027-03-08 until their approval status is checked again |
| Not yet proven | Meta has never billed or delivered one of these here. Check the first delivery shows free; a billed one triggers the existing billing pause |
| Rollback | Set to `false` |
| Approval words | "Approve shipment templates after 24 hours, free entry window only" |

## Your other decisions

| Decision | Effect |
|---|---|
| Confirm the two 30-minute reminders replace the old notifications "2 and 5" | Closes O07 |
| Confirm historical orders on the reconciliation screen | Closes the S2 live gate |
| Say whether the deployed Admin screens are accepted | Closes S9 REL02 |

Still off and not packaged: automated postal retrieval, CAPI, Bank Transfer.

## Task075 addendum: held test lifecycle (optional replacement for B1)

Prepared in `docs/release/proposals/`, not part of `449b506`. Adopting it needs a new candidate, manifest, migration 0061 (trigger replacement), a repeated recovery rehearsal and your approval. It would let a held test order run reminders and expiry with no unheld order and no exception to the test-safety rule. Until then B1 is the only production route. Details: `docs/GFS_ORDERFLOW_TASK075_TEST_LIFECYCLE.md`.

## Task076 update

Runtime acceptance is now 104 checks (T+25, Urdu, method switching, repeated ticks, late receipt added). The minimum protected-test amendment is B1 as written (one unheld tester order, no schema change); the proposal remains optional. Approve each of A, B1, B2, C1, C2 once; the scopes are unchanged. After 16:03 UTC and 500 replies I will read live evidence once; GFS-STABLE-V2.0 is tagged only then.

## Task077 update

**A is now commit `4aa9835`** (successor of `449b506`; adds the Admin follow-up flag only; manifest `GFS-V2-TASK077-candidate.manifest.json`; no migration, schema 0060; rollback API `128c4373…`, Admin `785633c4…`). Approval words: "Approve release of 4aa9835, everything off". `449b506` stays verified as the fallback. B1, B2, C1, C2 are unchanged and apply to either.

**D is withdrawn (Task078).** The Label Printer is a separate project (GFS-PROJECT-ISOLATION-001); its baseline is not a GFS release dependency.

**Gate wording (S5/S7):** say whether to split each into manual links and automated retrieval (deferred).

## Task078 final package (one checklist)

A, B1, B2, C1, C2 as above; D removed. Direct tracking link (GFS-DIRECT-TRACKING-001) needs no extra approval beyond C for sending.

## Task080 update
A is executed and used up (API `1d129ee1`, Admin `9bd2de5d`). Remaining: B1/B2 and C1/C2 as written above; rollback for any switch is turning it off.

## Task081 update
B2 (via the monitored-rollout alternative) and C1 are executed and used up. Remaining: C2 ("Approve shipment templates after 24 hours, free entry window only" is already given conditionally; it waits for C1 evidence) and live acceptance.

## Task082 update
Statistics candidate `ca26a9a` (Admin only, no migration, API unchanged) is a further optional release: "Approve release of ca26a9a Admin statistics". Everything else waits on genuine activity.

## Task083 update
Statistics release: "Approve release of 5a0f9fa Admin statistics" (supersedes ca26a9a). Rollback Admin `9bd2de5d`.

## Task084 update
Statistics release executed and used up. Remaining approvals: none outstanding; C2 only after C1 passes (already conditionally approved).
