# Task086: silent expiry, reminders and checkout content

Evidence is read-only D1 aggregates (no phone numbers or message bodies), taken 2026-12-10 07:03–07:08 UTC. Chrome DevTools MCP failed to connect this session (CONNECT_TIMEOUT), so no browser review of the live content page or new screenshots was possible: **BLOCKED**.

## Incident (all 15 intents since the 30-minute workflow went public, 2026-12-09 18:01Z to 2026-12-10 05:48Z)
| Outcome | Count | Cause |
|---|---|---|
| CANCELLED | 9 | Audit `ORDER_INTENT_CANCELLED`, actor CUSTOMER, 30–180 s after the payment options appeared: the **Cancel Order** button sat beside Pay Advance / Pay COD (and on Review). All 9 were tapped, none timed out. |
| CONFIRMED_COD | 2 | Customer tapped the COD amount; reminders correctly suppressed. |
| EXPIRED, all three messages delivered | 2 | Reminders T+10, T+25, T+30 SENT (one READ); customer stayed silent. Correct. |
| EXPIRED, **no reminder** | 2 | (a) 1cab8c35 (conversation about 18:10Z): the returning customer's order row has no WhatsApp identity; the reminder query read `customers.wa_id`, found none, and suppressed all three stages as `ORDER_INTENT_RECIPIENT_UNAVAILABLE` although the customer had read both messages. **Code defect, fixed in the candidate.** (b) 8dd44b2e (today 05:48Z): all three stages suppressed `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED`; no free-window proof, so the free-only rule correctly sent nothing and the order expired unannounced. **Policy-correct but silent: needs the migration below.** |
Reminder delivery: 2 of 4 expiries (50%) were warned; 2 of 15 intents (13%) were affected by a defect or block. Stage rows: 6 SENT, 39 SUPPRESSED (37 because the order was already confirmed or cancelled).
History: pre-2026-12-08 cancellations came from the old cancel path and are unrelated to this workflow; nothing was reactivated or replayed.

## Repairs in the candidate (API only, no migration)
1. Reminder recipient: `COALESCE(customers.wa_id, conversation wa_id)`, also for the opt-out check. Test fails without the fix, passes with it.
2. Cancel Order removed from Review, payment options, the payment list and every reminder. Natural-language `CANCEL`, STOP-style commands and the legacy button id still cancel (typed text tested; an outdated tap is answered, not dropped).
3. An expiry with no delivered reminder writes `ORDER_INTENT_EXPIRED_WITHOUT_REMINDER` (stage reasons, once per order) so the operator can see it.

## Not done: needs owner approval of a schema change (migration 0061)
- **T+20 stage** (T10/T20/T25/T30): `order_confirmation_intent_stages.stage_minutes` is constrained to (10,25,30); SQLite needs a table rebuild.
- **Manual-review state** for undelivered reminders and **COD fallback consent** (customer agrees to exact COD payable and terms; auto-convert only then): `order_confirmation_intents.state` is constrained and has no consent record.
- A silent customer is never auto-converted to COD. Proposed approval wording: "Approve preparing migration 0061 (stage 20, MANUAL_REVIEW state, COD fallback consent) in V2 for isolated testing", then a separate approval to release it.

## Content
- Registry (`whatsapp_content_templates`) was not edited since 2026-11-02; WELCOME v13, OFFER v26, FERTILIZER v15, REVIEW v9 are the approved published versions and the runtime reads them. Hardcoded `LOCALE_FALLBACKS` differ in wording but apply only when a published version is missing.
- Competing content: registry CONFIRMATION v5 is overridden by the code layout (it lacks `{codFee}`), so edits there change nothing. REVIEW v9 still says "confirm or cancel"; the owner should republish it as "confirm" from the Admin content page (a production write, not done).
- Compact Order Summary and the separate payment-choice message (Advance / Cash on Delivery, Rs.125 saving) are already in the live code; screen comparison against old screenshots is BLOCKED.

## Task085 completion
Candidate `1ac97f3` unchanged. Historical read-only counts (non-COD, not cancelled/expired): before 2026-12-08, receipt in review: 38 without TID + 32 with TID; no receipt: 252; rejected 5; already paid 2. After the cutoff, in review: 3 without + 1 with TID (genuine, normal confirm path). Reconciliation only through the owner-selected Historical Orders protocol.

## Release
API correction is a separate artifact from the Admin payment correction; deploy only the API bundle for this task. Neither is deployed.

## Candidate and verification
- API candidate `0d7fd41` (manifest `docs/release/GFS-V2-TASK086-flow-repair-candidate.manifest.json`, replaces live API `c0f335c9`): API bundle `483a549a…` (live `4d9ef43d…`). Its Admin bundle `f4fb4521…` equals the Task085 payment candidate `1ac97f3`; deploy the API bundle alone for this task and the Admin bundle alone for Task085. Schema 0060, no migration. Rollback: API `c0f335c9`, Admin `7a13c76f`.
- Tests 876/876 (+1), tsc and eslint clean, npm audit 0, runtime 104/104 (local webhook median 284 ms, P95 537 ms, 99 samples).
- Not run: browser/screenshots (Chrome DevTools MCP unavailable), wrangler dry-run, drift check this stage.

## Requirements
PASS: incident diagnosis, recipient repair, Cancel removal, silent-expiry audit, historical counts, Task085 regression. BLOCKED: browser content review and screenshots; T+20, manual-review state and COD fallback consent (migration 0061 approval). NOT DONE: republishing REVIEW v9 wording (production content write).
