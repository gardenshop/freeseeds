# Task104: order lifecycle audit, Admin timeline, label automation (decision needed)

Date: 2026-12-11 (UTC). Production unchanged (API `89104d92`, Admin `f54f7c84`, schema 0061). The Chrome DevTools MCP is still disconnected, so no browser check and no identity check on Meta were possible; GitHub `gardenshop` and Cloudflare `cb5066a6…` were already checked this session.

## 1. Baseline
`GFS-V2-FINAL-OPERATIONAL` preserved; NO_DRIFT, API 200, Admin 302 at 06:51 UTC (Task103). DLQ contents not inspectable without a consumer; not done.

## 2. Message ownership inventory
Registry-managed (16 keys with draft, preview, publish, rollback; EN/UR): WELCOME, OFFER, FERTILIZER, PROVINCE_DELIVERY, FIELD_FULL_NAME, FIELD_DELIVERY_ADDRESS, FIELD_NEARBY_PLACE, FIELD_CITY, FIELD_CONTACT_NUMBER, REVIEW, CONFIRMATION, PAYMENT, RECEIPT, ORDER_STATUS, SUPPORT, VALIDATION.
Code-managed (not in the registry): the payment options layout `orderIntentPaymentMessage` (hashed into the COD fallback authorization), the direct Advance-method prompt and buttons, the T+10/+20/+25/+30 reminder copy, COD fallback conversion and confirmation notices, closed-chat and status notices, cancellation feedback, QR captions and method instructions (payment-method rows), shipment and tracking notices (`postal-sync.ts`). Moving the code-managed set into the registry changes final transmitted text and fallback authorization hashes, so it is a separate approved step, not done here. Outside 24 hours only the approved Meta templates, and only where free.

## 3. Admin 30-minute timeline (built; candidate not deployed)
Before: the reminders page showed only the legacy "Schedule / delivery timeline" mixing the old five-stage schedules with the +15/+210 recovery stages. After: a new section "30-minute order lifecycle (current)" above a section renamed "Legacy recovery history (+15/+210; not used for current 30-minute orders)". Per order: link to the order, intent state, T0 and deadline in PKT, live remaining time (ticks every second, refresh every 60 s and on demand), options message state, +10/+20/+25/+30 each with due time, stage status, exact suppression reason and message status/time, Advance authorization, outcome (COD by authorized fallback, COD confirmed, Advance verified, operator review, cancelled, expired), internal tracking reference (labelled internal, not a postal tracking number), and customer label status. Data come from `order_confirmation_intents`, both stage tables, `outbound_messages`, `audit_log`, `order_intent_reviews`, `tracking_references`, `postal_shipments`; nothing is inferred and no message body is read. Empty and error states render. Code: `apps/admin/src/intent-timeline.ts`; tests: `tests/intent-timeline.test.ts` (3).
Candidate `a600bb2`: Admin-only, no migration, no API change. Admin bundle sha256 `29b2b4bf6a43f1bbdbc5ce4102e598ecdd7031d5ae2afd0f88c200b54cc2a0e0`; API bundle unchanged `e32522e6…a128`; manifest `GFS-V2-TASK104-timeline-candidate.manifest.json`; dry-run PASS. Checks: vitest 934/934 (78 files), runtime 120/120 (median 282 ms, P95 487 ms, n=108), tsc, eslint, `npm audit` clean. The Admin browser walk-through was not possible (browser MCP down); the page was verified through its served HTML and API tests only. Rollback Admin `f54f7c84`.

## 4. Expiry audit (genuine, created since fallback activation 2026-12-10 10:01Z; read-only D1)
7 expired orders:
| Cause | Count | Orders |
|---|---|---|
| No payment method chosen, no authorization; all four reminders delivered/read; expired at deadline (policy: no COD without authorization) | 5 | `FS-VVE8-D8ER`, `FS-0J02-015V`, `FS-RERF-ZJC0`, `FS-6TFW-1A06`, `FS-H2G7-8GJG` |
| Advance authorized, reminders blocked by billing policy, held in review, then expired by the operator (tester orders) | 2 | `FS-4YT1-0GG4`, `FS-ASEW-39BJ` |
| Confirmed COD, receipt review, customer cancellation, recipient failure, state inconsistency overwriting COD | 0 | |
`FS-6TFW-1A06-NNXN` trail: submitted 05:38:18, options 05:38:20 (read), reminders 05:49, 05:59, 06:04, 06:09 (all read), expired 06:09:15 with no authorization, no COD and no review row. The customer read every message and tapped nothing, so conversion was not permitted; the system worked as designed. Consistency across genuine intents: CONFIRMED_COD orders are COD_PENDING (16) or COLLECTION_PENDING (1); no COD order was expired; 3 expired intents (2 tester orders and one more) have a chat still PAYMENT_PENDING, which the chat-reset logic closes on the next message. No defect was proven, so no repair is prepared. No historical conversion.
Note: a customer who only reads the options and never taps Advance or COD cannot be converted under GFS-COD-FALLBACK-001; changing that is a policy decision (silence would authorize a charge), not a defect.

## 5. Confirmation to tracking and label (audit since cutoff 2026-12-10 09:46Z; genuine orders)
- Tracking allocation: 13 COD confirmations (12 COD_PENDING, 1 COLLECTION_PENDING) each have one VPL reference; the 1 verified Advance (PAID) has one RGL reference. 14 of 14 allocated, no duplicates.
- Label and tracking notice: 0 of 14. No `SHIPMENT_NOTICE` was queued. The existing notice path (`runShipmentNotifications`, `dispatchShipmentNotifications`) is triggered by a postal shipment row with an official article number plus a stored label image (`readLabelMedia`); `postal_shipments` holds 0 rows because no official article number has been entered. It therefore never fires after confirmation. Missing trigger: an internal-reference label step after confirmation, which does not exist by design (GFS-TRACKING-NUMBER-001, GFS-DIRECT-TRACKING-001, GFS-CUSTOMER-LABEL-001 allow only an official article number to reach the customer).
- The label renderer lives in the Admin Worker; the API Worker would need the rendered image or a shared renderer. Provider acceptance, delivery and read for labels: none exist.

## 6. Label automation: BLOCKED on owner decisions (no code written)
It would send a customer label carrying an internal reference, which reverses the owner rules above and changes the owner-approved label layout (GFS-VISUAL-ACCEPTANCE-001). Needed from the owner, in one reply:
1. Confirm that a customer may receive a label showing an internal VPL/RGL reference, and the exact wording that marks it as not a postal tracking number (EN and UR).
2. Approve the label layout for that case (what replaces "verified postal tracking number with barcode"; whether a barcode of the internal reference is shown).
3. Confirm sending is free-only (verified free evidence per recipient, like reminders) and not a paid or template message outside the window.
Then the build is: one idempotent confirmation pipeline shared by Advance approval, direct COD and fallback COD; atomic once-only allocation (already exists); label render in a durable outbox with retry and observable pending states; failure never rolls back the confirmation; no replay for historical orders; EN/UR tests for direct COD, fallback COD, Advance, duplicates, expiry race, receipt review, missing recipient, tracking uniqueness, label retry and billing suppression. It likely needs a migration for the outbox state (to be justified then) or reuse of `outbound_messages`.

## 7. Task103/104 requirements
| Requirement | Result |
|---|---|
| Baseline protected, NO_DRIFT | PASS |
| Admin 30-minute timeline built and tested | PASS (candidate, not deployed; browser walk-through BLOCKED) |
| Expiry root-cause audit | PASS (no defect found) |
| Tracking funnel audit | PASS (14/14 allocated; labels 0/14, cause identified) |
| Immediate label automation | BLOCKED (owner decisions above) |
| GFS-owned templates inventory | PASS (inventory); migration of code-managed copy not done |
| Meta billing audit (Task103) | BLOCKED (browser MCP) |
Acceptance unchanged: 38/44 (86.4%); operational scope 30/30.
