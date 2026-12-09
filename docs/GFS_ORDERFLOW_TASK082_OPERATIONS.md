# Task082: live verification and reporting candidate (2026-12-09)

Written for: you, as owner.

**Gates stay 34/44 (77%); none closed.** S0-S9: 100, 83, 75, 75, 100, 67, 33, 50, 50, 60%. No deployment or migration in this task. GFS-STABLE-V2.0 is not established: live acceptance of the new workflows has no genuine activity yet.

## Live verification (17:27-17:33 UTC)
- Identities: GitHub `gardenshop`; Cloudflare account `cb5066a6...`; Meta WhatsApp Manager "Get Free Seeds".
- NO_DRIFT against `GFS-V2-TASK081-LIVE.manifest.json`; API health 200; versions unchanged (API `c0f335c9`, Admin `9bd2de5d`, schema 0060); rollback and the `GFS-V2-RELEASE-A` tag unchanged.
- Switches as set in Task081: 30-minute workflow ON/PUBLIC; shipment notices ON; templates OFF; recovery reminders ON; legacy reminders, CAPI and Bank Transfer OFF.
- Money unchanged: 2,719 orders, PKR 866,950, 2 paid.
- Customers since 16:57 UTC: 28 replies sent (4 delivered, 24 read), none failed, no queue. **No new order and no 30-minute request has ever been created** (0 intents in total).
- Meta billing (WhatsApp Manager, Dec 3-9): 5,302 delivered, all free (344 customer service, 4,958 free entry point), 0 paid, about $0.00.

## 30-minute workflow: live acceptance BLOCKED on genuine activity
Nothing to inspect: no order since activation, so T0, +10, +25, +30, language parity, method switching, late receipt and duplicate prevention have no live evidence. They stay proved only by the isolated runtime and clock tests. No automation was disabled because nothing misbehaved. It needs the first genuine order (any customer); review it then.

## Shipment workflow and C1: BLOCKED on a genuine parcel
D1 holds 0 postal shipments, 0 postal events and 0 stored customer labels; the 3 orders with tracking assignments are earlier ones, none ready for a notice. C1 cannot pass and C2 stays off. Exact steps when a parcel exists (owner or operator):
1. Pack and dispatch a genuine confirmed order; record the Pakistan Post article number from the receipt.
2. Admin: assign the article number; render and save the customer label (Collect Rs.X including the cash collection fee, Garden Shop footer, no VPL split or internal reference).
3. Open `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=<article>` yourself and paste the first movement into Admin tracking import.
4. Confirm the customer messaged within 24 hours (verified free); then one notice or one skip reason appears. Check delivery and that billing stays free; then record C1 PASS and C2 may be switched on under your conditional approval.

## Payment and settlement: BLOCKED on genuine evidence
No payment was approved or created. Required from you for S3 and S6: (a) one real customer payment with its receipt, TID, exact amount and the bank or wallet credit; (b) for COD, the postal collection or remittance record and, for a money order, the receipt with its printed commission and your review note. Nothing is approved without them.

## Remaining gates (original 44; O01-O23 unchanged)
| Gate | Remaining action | Evidence | Dependency |
|---|---|---|---|
| S1 live acceptance | First 5 genuine orders reviewed | none yet (0 intents) | customer activity |
| S2 released reconciliation and owner confirmation | Owner confirms eligible historical orders in the live view | view live (Task069) | owner |
| S3 live approval | One real payment approved through V2 | none | customer funds |
| S5 registration | Pakistan Post registration of VPL/RGL | none | outside party |
| S6 LABEL01-06 | Physical print and scan | deferred, not passed | hardware |
| S6 live label use | Real parcel label from V2 | none | physical print, parcel |
| S7 live tracking | Manual links work now; automated retrieval needs written permission or an official API | links verified in Admin | outside party |
| S8 live updates | C1 on a genuine parcel, then C2 | templates Active; switch on | genuine parcel |
| S9 REL02 | Your statement accepting the deployed Admin screens (verified live: `/postal` with follow-up flag, no console error) | deployed Admin `9bd2de5d` | owner |
| S9 REL03 | Controlled tests: your monitored-rollout alternative is recorded; needs the genuine activity above | rollout live | owner and activity |
S0 and S4 stay closed. S2 REL02 needs one sentence, not a new approval of a screen already approved on 2026-12-08: "Accept the deployed Admin screens as REL02".

## Admin statistics candidate (not deployed)
Commit `ca26a9a` (manifest `GFS-V2-TASK082-statistics-candidate.manifest.json`, verified; API bundle unchanged `4d9ef43d`, Admin bundle `06b687ae...`; its `replaces` field shows the stage 1 default, the real baseline is live Admin `9bd2de5d`). Adds `messageOutcomes` to `/api/analytics` and the CSV, read only, no financial mutation, no schema change, existing fields untouched. Metrics: answered, delivered, read, suppressedByPolicy, superseded, failed (provider or send error only), unresolved; `coveragePct = answered / (answered + unresolved)`; budget-ledger rows excluded.
Validated against real D1 for 2026-12-09 UTC (read only): answered 943, delivered 943 (read 861), suppressedByPolicy 15, superseded 3, failed 0, unresolved 18, coverage 98.1%. These count messages (payment instructions and recovery included), not inputs, so they differ from the older per-lead figures. The Admin analytics page has no new tiles; it shows the figures via the API and CSV.

## Tests
Full suite 865/865 (863 earlier plus 2 new, both candidate-only); `tsc` clean; lint clean on the changed files; no runtime change needed (Admin analytics only). Browser, audit and dry-run were not re-run for this read-only change; the live Worker is untouched.

## Requirement comparison
| Requirement | Result |
|---|---|
| Live verification, identities, NO_DRIFT, switches, rollback | PASS |
| 30-minute live acceptance | BLOCKED (no genuine order) |
| Shipment workflow, C1, C2 | BLOCKED (no genuine parcel) |
| Payment and settlement | BLOCKED (no genuine evidence) |
| Remaining gates | OPEN (table above) |
| Statistics candidate | PASS (built, tested, manifested; not deployed) |
| Zero regression | PASS (865/865) |
| GFS-STABLE-V2.0 | NOT established |
