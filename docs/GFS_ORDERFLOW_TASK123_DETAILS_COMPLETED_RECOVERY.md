# GFS-ORDERFLOW-TASK123 DETAILS_COMPLETED recovery (2026-12-23)

Status: CANDIDATE built and tested locally. NOT deployed (no exact-artifact approval yet). No paid test message sent.

## 1. Verified baseline (the Task122 numbers were stale)
- Remote `codex/gfs-next-v2` was `151cebab` (PR #49 merged upstream work: free-messaging, reliability and QA rules); live API `2fcd99b4`, Admin `fafa2563`. Drift against the Task121 manifest: DRIFT (others deployed). A new live manifest is needed before any release.

## 2. Why customers were lost (bounded indexed read-only D1, aggregate only)
- Since 2026-12-10: 262 genuine orders -> 146 converted (55.7%), 73 expired (27.9%), 25 still DETAILS_COMPLETED (9.5%).
- 76 intents expired: options delivered/read 76/76, reminders sent 70-71/76, yet only 3 held a COD authorization and 4 had chosen a method. The customers were warned and never consented or paid; with no authorization the old lifecycle expired the order.
- 22 older intents stayed open past their deadline (ADVANCE_PENDING 8, AWAITING_DECISION 13, COD_CONFIRM_PENDING 1).
- ~27 orders got no T+10/T+25 reminder: `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED` (free-only guard). They were correctly held in review at T+30.
- 8 genuine DETAILS_COMPLETED orders since Dec 15 had no intent at all and no outbound message (options message never delivered/blocked); the clock never started. Cause in code: T0 was anchored only by the provider delivery receipt of the options message, so an undelivered options message left no T0, no stages and no review.
- T0 gap: for 239/242 intents the delivery anchor was within one minute of order creation.

## 3. Repair (existing lifecycle, no new workflow, no migration)
1. T0 = DETAILS_COMPLETED (intent creation) for every path. `anchorOrderIntentOnDelivery` now delegates to one anchor using `created_at`; `anchorUndeliveredOrderIntents` (minute job) anchors still-unanchored intents created 2-28 minutes ago, so no historical order is revived or converted. Payment selection or method change never moves T0.
2. No automatic expiry for genuine orders: missing consent or a disabled fallback opens an operator review (existing reason `FALLBACK_NOT_DELIVERABLE`, details `reason: NO_CONSENT|FALLBACK_DISABLED`). Held test orders keep their cleanup expiry. An unresolved past-deadline request stays actionable: the customer's own COD amount tap is explicit consent and confirms once (deadline guards no longer close an unresolved intent; operator expiry/state still does).
3. Explicit consent before abandoning payment selection: the T+10 and T+20 reminders (fallback switch on, COD quote present, no authorization yet) add a concise EN/UR disclosure and a third native button `ACCEPT_COD_FALLBACK` ("Allow COD" / "COD کی اجازت"). The tap records `order_intent_cod_fallback_authorizations` with the SHA-256 of the exact transmitted reminder text and the event hash. Confirm Order and the Advance tap alone still authorize nothing. The Order Summary paragraph is not restored.
4. T+25 advisory for authorized customers: "If unpaid after five minutes, your order converts to Cash on Delivery for Rs.N" / Urdu `N روپے`.
5. T+30 conversion, VPL on COD, RGL on verified Advance, cancellation/receipt/TID/paid/test/conflict safeguards are unchanged.
6. Admin lifecycle table: countdown now runs for every open state and shows "held for review" past the deadline; T0, four stages and outcome were already shown.

## 4. Tests
- Focused: order-intent, cod-fallback, guided-lead-only (EN and UR consent, held review, COD after deadline, operator-expiry path), test-order-intent-lifecycle.
- Full vitest 1292/1292, tsc clean, ESLint clean (0 warnings).
- `npm audit --omit=dev`: 1 low (hono advisory, Lambda-adapter specific, not used by Workers); no fix applied.
- `npm run test:runtime`: FAIL at HEAD without these changes too (WEBHOOK_500 early in the EN journey; identical failure on a clean archive of the pre-change commit). Environment/upstream-merge issue, NOT caused by this candidate; not fixed here. Gate NOT PASS.
- QA environment acceptance (`scripts/qa/acceptance.mjs`) not run: needs the QA secrets file.

## 5. Billing (official Meta policy read in the owner Chrome session, 2026-12-23)
- Non-template service messages only inside the 24h customer service window; charged per DELIVERED message; first 1,000 service messages per business phone number per month free (from Oct 1 2026 charged from the 1,001st); free entry point window (CTWA, 7 days) makes responses free; templates are categorized (utility/marketing/authentication).
- Pakistan list rates effective 2026-10-01 (USD): service 0.015, utility 0.015, authentication 0.015, marketing 0.0473.
- Worst case at the USD 1 cap: 66 service messages. The planned two-number test needs about 20 messages (about USD 0.30 if all were billable).
- NOT verified: this account's actual monthly free-tier usage and billing state (WhatsApp Manager / billing pages). Paid live test BLOCKED until verified and until the exact artifact is approved.

## 6. Requirement status
- PASS: baseline verification; investigation; repair implemented and unit-tested; pricing policy and Pakistan rates; Admin countdown.
- FAIL: runtime acceptance (pre-existing).
- BLOCKED (owner gate): deploy of this candidate; live EN/UR 30-minute cycle; two-number billing test; actual account pricing evidence; live VPL/RGL observation.
- Acceptance register unchanged at 39/44 (S0-S9 unchanged; no gate newly proven).

## 7. Owner actions (one list)
1. Approve the exact candidate artifact (commit and bundle hash will be named in the deploy gate) for API and Admin deployment with `--keep-vars --strict`.
2. Confirm the account's free-tier/billing view (or authorize read-only access to WhatsApp Manager billing) so the USD 1 test can be bounded.
3. Decide whether to fix the runtime harness failure first.
