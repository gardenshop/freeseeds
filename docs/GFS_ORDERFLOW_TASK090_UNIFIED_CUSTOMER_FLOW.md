# Task090: unified customer flow repair candidate (2026-12-10)

Written for: the owner.

**Candidate `ebdd100` (API only, no migration, Admin unchanged) restores WELCOME and OFFER on every entry route, removes the routine Cancel Order button and shortens the payment options message. Not deployed. Live stays API `c5af1505`, Admin `d2d8e8ba`, schema 0061.**

## Root cause (from the Task089 live test)
1. Language selection always sent the neutral "Choose your language" text: `sendConversationReply` replaced the body for `LANGUAGE_SELECTION`, so the published WELCOME v13 text was never sent on any route (new, returning, expired or cancelled restart).
2. The Task048 merge sent customers from Language straight to a Fertilizer screen that carried OFFER wording and a Cancel Order button, so OFFER v27 was skipped for everyone.
3. The options message after Confirm Order repeated the full summary before the amounts.

## Changes (API only)
| Area | Before | After |
|---|---|---|
| Language prompt (all routes) | neutral "Choose your language / اپنی زبان منتخب کریں" | published WELCOME text, English then Urdu, with the WELCOME image; neutral prompt only when no published version exists |
| After Language | Fertilizer screen + Cancel Order | OFFER v27 (Continue / Cancel Offer), then Fertilizer v15 (Add Fertilizer / Seeds Only) |
| Fertilizer and other routine screens | Cancel Order button | none; typed cancel and opt-out unchanged |
| REVIEW | code rewrote the published text | published REVIEW v10 text only |
| Options after Confirm Order | repeated summary + long terms | `Order: FS-…`, 30-minute limit, Advance PKR X (save PKR 125), COD PKR Y (includes PKR 125 fee), one line of terms; same in Urdu |
| "Nothing was changed" repeat reply | literal `\n\n` | real line break |

Kept on purpose: the Cancel Order button on two error replies ("no payment method", "options could not be saved") and on the legacy PAYMENT_GRACE screen, which the 30-minute flow does not use; COMPLETE + START gives the order status, not a new purchase; an abandoned checkout resumes at its step.

## Content mapping (registry ↔ runtime)
| Screen | Registry | Runtime after repair |
|---|---|---|
| Entry / language | WELCOME v13 | sent (text + image) on every route |
| After language | OFFER v27 | sent |
| Fertilizer | FERTILIZER v15 | sent, no Cancel Order |
| Province, details | published versions | unchanged |
| Order Summary | REVIEW v10 | sent verbatim (override removed) |
| Payment options | no registry entry (code text) | compact message above |
| CONFIRMATION v5 | registry | not used by the 30-minute flow (unchanged) |
No content version was changed or published.

## Before / after messages (English; Urdu mirrors)
Before, after Confirm Order: full order summary repeated, then "Confirm within 30 minutes …" with long COD and advance paragraphs.
After:
```
Order: FS-XXXX-XXXX-XXXX
Confirm within 30 minutes.
Advance: PKR X (save PKR 125)
Cash on Delivery: PKR Y (includes PKR 125 fee)
Tapping COD confirms now. Advance confirms your order when payment is received.
```
Buttons unchanged: the two amount buttons.

## Route coverage (synthetic)
| Route | EN | UR |
|---|---|---|
| New customer → WELCOME → OFFER → Fertilizer | PASS | PASS |
| Language re-prompt shows WELCOME | PASS | PASS |
| Restart after expiry → WELCOME → OFFER → … → compact options | PASS | PASS |
| Restart after cancellation → WELCOME → OFFER | PASS | PASS |
| Abandoned checkout resumes; typed CANCEL works | PASS | — (same state machine) |
| Runtime journeys (both Workers, signed webhooks): OFFER after language, Fertilizer after Continue, one order | PASS | PASS |

## Verification
| Gate | Result |
|---|---|
| Full suite | 907/907 (76 files) |
| Runtime acceptance (both Workers, fresh D1/R2) | 120/120 (104 earlier + 16 new OFFER/Fertilizer checks); local webhook median 292 ms, P95 471 ms, max 529 ms, 108 samples; no wrangler/workerd left |
| tsc, eslint, npm audit | clean, clean, 0 vulnerabilities |
| Bundles from `ebdd100` | API `22192560…` (new); Admin `2042f773…` = live Admin bundle, so Admin is not redeployed |
| Manifest | `docs/release/GFS-V2-TASK090-restart-flow-candidate.manifest.json`, `--verify` PASS |
| Dry-run (production config, `--keep-vars --strict`) | PASS, 1486 KiB; `WHATSAPP_TEST_ORDER_ENABLED="false"`; fallback and tracking switches absent (off) |
| Migration inventory test | names 0049–0061 and file hashes checked (replaces the count pin) |
| Schema | 0061, unchanged; no migration |
| Drift | NO_DRIFT 14:08 local against `GFS-V2-TASK089-LIVE.manifest.json` |
| Content registry | no version changed or published; Task089 parity evidence reused |
| Admin browser walk | not needed: Admin bundle unchanged |
| Protected projects | Label Printer, MO Printing, Hoja untouched |
| Live device evidence | none (synthetic only); needs the protected live test after release |

## 10-reply protected test budget (S4)
The restored flow needs 11 replies to reach the payment options (welcome, offer, fertilizer, province, five detail prompts, summary, options). The budget is 10. Also, a held test order switches off the 30-minute workflow and COD by design (0053), so a protected test can never show the options, reminders or fallback. Nothing was reset or bypassed. Minimum amendment for your decision (no code written): raise the tester-only budget to 12 replies in 30 minutes for one window, which reaches the options but still not reminders or fallback; or the GFS-ORDER-INTENT-ACTIVATION-001 unheld-tester exception for one order, which reaches all of them and is then cancelled through the audited path.

## Activation scopes (prepared, not executed)
- COD fallback: set `ORDER_INTENT_COD_FALLBACK_ENABLED="true"` (configuration-only redeploy of the live bundle from `codex/gfs-v2-release-task080`). Applies only to orders whose customer tapped the disclosed fallback choice after activation. Rollback: set `"false"`; converted orders stay converted (audited).
- Tracking auto-allocation: `TRACKING_AUTO_ALLOCATION_ENABLED="true"` and `TRACKING_AUTO_ALLOCATION_FROM=<activation time, UTC ISO>`; only orders created after the cutoff; internal `GFS-` references, never shown as tracking. Rollback: set `"false"`; allocated references stay (immutable).

## Rollback for this candidate
API `c5af1505` (current live). Admin is unchanged. Never reverse D1.

## Approvals needed
1. Release the candidate `ebdd100` (API only).
2. One protected live test after release, with one of the two budget options above.
3. Activation of COD fallback and tracking auto-allocation (each separately, with the cutoff time).
