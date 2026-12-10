# Task087: COD fallback, T+10/20/25/30 reminders, tracking allocation

Built and tested in V2 only. Nothing was deployed, migrated, published or sent. Production NO_DRIFT at 07:53 UTC (2026-12-10).

## Root causes carried from Task086
- 9 of 15 intents cancelled through the Cancel Order button: removed in API candidate `0d7fd41` (Release A).
- 1 silent expiry from a missing recipient on a returning customer's order row: fixed in `0d7fd41`.
- 1 silent expiry because no reminder was provably free: policy-correct send block, but the order then expired unannounced. Fixed here: such an order is now held for operator review (below).
- Unpaid orders that chose advance and never paid expired with no recovery path: fixed here by the authorized COD fallback.

## Migration 0061 (prepared and tested in isolation; not applied anywhere)
`migrations/0061_order_intent_cod_fallback_and_t20.sql`, SHA-256 (LF) `65a4575c…e447`. Purely additive: no existing table, index, trigger or row is altered, dropped, updated or deleted. The existing gates (`v2-upgrade-rehearsal`, `recovery-rehearsal`, `release-migration-compat`) pass with it, so the live Worker (`c0f335c9`) and its rollbacks keep working on the upgraded schema.
- `order_confirmation_intent_followup_stages`: the T+20 row (same shape as the stage table, which keeps its 10/25/30 constraint). Two new triggers suppress it on paid, receipt review, COD, cancelled or expired, like the existing triggers do for T+10/T+25.
- `order_intent_cod_fallback_authorizations`: one immutable row per intent; a trigger refuses any amount that differs from the intent's own quote.
- `order_intent_cod_fallback_conversions`: one immutable row per converted order.
- `order_intent_reviews`: operator review, opened once, closed once with actor and outcome, never deleted.
- Numbering: an unadopted Task075 proposal file is also named 0061 (`docs/release/proposals/`); if it is ever adopted it must become 0062.
- Recovery rehearsal on a production export was not repeated (owner passphrase); rules require it because a migration was added: **BLOCKED (owner)**.

## Repaired flow (switch `ORDER_INTENT_COD_FALLBACK_ENABLED`, default off)
1. Order Summary and payment options (one message, as live). With the switch on, the options are compact and disclose the fallback:
   - EN: "Confirm within 30 minutes. / Advance: PKR 250 (save PKR 125) / Cash on Delivery: PKR 375 (includes PKR 125 fee) / Tapping COD confirms now. If you choose advance and payment is not received within 30 minutes, your order is confirmed automatically as Cash on Delivery for PKR 375."
   - UR: same content; Cash on Delivery is "ڈلیوری پر ادائیگی".
   The SHA-256 of the exact text shown is kept with the conversation.
2. A tap on **Pay Advance Rs.X** on that live prompt (or on a reminder's Pay Advance button) records the authorization once: amounts, terms version, text hash, locale, hashed event. No extra click. Typed text, an old button or a prompt without the disclosure records nothing.
3. Reminders T+10, T+20, T+25: actual remaining time, a compact status line ("⏳ 9 minutes 30 seconds left · Advance PKR 250 · COD PKR 375") and, where authorized, one line on the fallback. Free-only as before. A stale stage is suppressed once the next is due.
4. T+30:
   - paid, receipt or TID, review, cancelled, archived, held: unchanged handling (never converted);
   - authorized and at least one reminder delivered, switch on: atomic conversion to `COD_PENDING` with the authorized quote (COD guards, Rs.125 fee and policy revision unchanged; audit `COD_ORDER_CONFIRMED` with `consentSource: COD_FALLBACK_AUTHORIZATION`, plus `COD_FALLBACK_CONVERTED`), then one T+30 notice: "Order confirmed as Cash on Delivery … Pay only Rs.375 when the parcel arrives." The deadline is never reset;
   - no reminder delivered (authorized or not): **operator review**, order unchanged, no expiry, no message, T+30 suppressed with `ORDER_INTENT_UNDER_REVIEW`;
   - COD policy changed since the disclosure, or the conversion fails: operator review;
   - not authorized but warned: expires as before.
5. Late receipt at the deadline of an authorized order: review (`LATE_PAYMENT_EVIDENCE`); an order under review still accepts a receipt, which moves it to payment review.
6. Admin: `GET /api/order-intent-reviews` (order number, reason, times only) and `POST /api/order-intent-reviews/:intentId/resolve {confirmation: orderNumber}`: expires a still-unpaid order (releases its household lock) or closes the review with the order's own outcome. No message. No screen change (layout frozen).

## Tracking (GFS-ARTICLE-NUMBER-001)
- Existing allocator (0054) kept: separate VPL/RGL sequences per Pakistan month, 0001–9999, immutable, unique, exhaustion reported, never reused. It now lives in `packages/core/src/tracking-allocation.ts` (Admin re-exports it unchanged).
- New: `TRACKING_AUTO_ALLOCATION_ENABLED` + `TRACKING_AUTO_ALLOCATION_FROM` (activation time). The minute job allocates the one reference for each COD-confirmed (including fallback) or verified-advance order created after that time; historical orders are never renumbered. A lost race reports `EXISTING` and is audited once (`TRACKING_REFERENCE_ALLOCATED`, `postalBooking:false`).
- Format stays `GFS-VPL-YYMM-NNNN` / `GFS-RGL-YYMM-NNNN`. The requested `VPLYYMMXXXX` looks like a Pakistan Post article number. No Pakistan Post–issued series or range is recorded anywhere in the repository, so generating it would invent official article numbers. **BLOCKED (owner evidence)**: the written series/range allocation from Pakistan Post. With it, the change is the reference format only.
- Allocated ≠ booked ≠ dispatched: allocated = `tracking_references`; booked = official article number entered (`ORDER_TRACKING_ASSIGNED`, unique per 0057); dispatched = order state with that evidence. The customer label and tracking link use only the official article number (unchanged).
- Postal tracking: official link only; no automated retrieval (Pakistan Post terms). Manual result import unchanged. Movement-chain automation: **NOT DONE** (manual only, by rule).

## Seven-day free window
Already enforced in code (window = seven days after the first reply, ≤2 min tolerance, recipient-specific proof, no assumption of 168 hours). No code change. Shipment templates stay off; 12 approved templates unchanged. Revised activation scope: send T+10/20/25 and shipment events only with recipient-specific proof; nothing paid.

## Content (Chrome DevTools MCP, read-only, aggregate)
Registry: WELCOME v13, OFFER v26, FERTILIZER v15, REVIEW v9, CONFIRMATION v5; draft = published, unchanged.
- In the live 30-minute flow the summary and options are built in code, so REVIEW v9 and CONFIRMATION v5 are not used there (CONFIRMATION v5 does contain `{codFee}`; the Task086 note that it lacks it was wrong). They apply only with the workflow off.
- Proposed REVIEW v10 (owner publishes in Admin; a production content write, not done): last line "Please confirm your order." / "اپنے آرڈر کی تصدیق کریں۔".
- OFFER v26 contains stock wording ("based on stock availability", "Limited Stock"), which the messaging rules prohibit. Owner decision needed; not changed.
- Comparison with actual live customer messages: not done (would expose message bodies). **BLOCKED** without a synthetic live run.

## Releases
- A: API `0d7fd41` (unchanged, manifest `GFS-V2-TASK086-flow-repair-candidate.manifest.json`).
- B: Admin `1ac97f3` (unchanged, `GFS-V2-TASK085-simple-payment-candidate.manifest.json`).
- C: this commit + migration 0061, all three switches off. Release C requires: approval of the exact commit, applying 0061 (with recovery rehearsal), then separate activation approvals for `ORDER_INTENT_COD_FALLBACK_ENABLED` and `TRACKING_AUTO_ALLOCATION_ENABLED`. A and B do not depend on C.

## Verification
Tests 900/900 (+24 since Task086), tsc and eslint clean, npm audit 0, runtime 104/104 (one check changed from "expiry does not depend on any reminder" to "an unreached customer is held for review"; local webhook median 325 ms, P95 661 ms, max 805 ms, 99 samples). New tests: `tests/cod-fallback.test.ts`, `tests/tracking-auto-allocation.test.ts`, webhook-level fallback tests in `guided-lead-only.test.ts`. Not run: wrangler dry-run (V2 credential is invalid by design; dry-run belongs to release), browser walk-through of Task085/086 Admin screens.

## Requirements (Task085/086/087)
PASS: T+20 stage; compact reminders with actual time and both amounts; disclosure before the advance choice; authorization without extra click; atomic, single, audited conversion; never for cancelled, paid, receipt, TID, review, held; no deadline reset; late receipt safe; no silent expiry (review); Cancel button removal (A); recipient repair (A); additive 0061 with compatibility, re-apply and integrity tests; automatic single allocation with month rollover, concurrency, exhaustion, no historical renumbering; NO_DRIFT.
BLOCKED: VPLYYMMXXXX format (Pakistan Post series evidence); recovery rehearsal for 0061 (owner passphrase); live-message comparison; all deployments and switches (approval); live acceptance (genuine orders).
NOT DONE: Task085/086 Admin browser before/after; REVIEW v10 publish; automated postal movement chain (prohibited); customer delivery of internal references (prohibited).

## Owner decisions needed
1. The live 30-minute flow has no separate Confirm Order tap; this design treats the **Pay Advance Rs.X** tap on the disclosed options as the affirmative confirmation. Confirm or ask for a separate Confirm Order step.
2. Pakistan Post series evidence for raw VPL/RGL numbers, or keep the internal `GFS-` form.
3. REVIEW v10 and OFFER v26 stock wording.
4. Release A, B, C approvals as above.
