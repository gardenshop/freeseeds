# GFS ORDERFLOW Task147: Final Production Closure

Date: 2026-12-24, 15:20-15:40 PKT. Read-only throughout: no deployment, migration, configuration, content, order or payment change. All remote commands ran on the registered account `cb5066a6...` (pinned).

## 1. Live verification

| Item | Result | Evidence |
|---|---|---|
| API | `a8e0e635` at 100% (code `34dad17`, bundle `caed15fa...`, `PROVINCE_BUTTONS_ENABLED=true`) | deployments status |
| Admin | `c90a8ad6` at 100%; unauthenticated request 302 to Access | deployments status, HTTP |
| Health | ok | `/health` |
| Schema | ledger 0076; stored Conversations count = live count | D1 |
| OFFER | v31 published (single native button) | registry, Task146 device capture |
| Province buttons | ON; since release 5 Punjab Rs.250, 1 KPK Rs.300 orders, 0 fee mismatches | D1 |
| Payment integrity | 0 amount, receipt or COD mismatches; COD fee 125 everywhere; 169 approved payments | D1 |
| Scheduler and queues | 0 overdue jobs; only CAPI quarantine (sending off, by design) and 1 held free-only reply (watchdog alert at 15:00 is this reply) | D1 |
| VPL/RGL | RGL2611 1003-1006, VPL2612 1070-1115; none below 1000; format valid; no duplicate per order | D1 |
| Billing | 0 active pauses, 0 new incidents or blocks | D1 |
| Private receipts | R2 public access disabled, no custom domain | Cloudflare |
| Drift | Only `configuration` differs, and only the `whatsapp.pricing_month` row (hourly Meta pricing meter, updated 10:17Z by the Worker). Versions, schema, secrets, tariffs, content and payment fingerprints match. Runtime metering, not configuration drift. | drift script plus per-table comparison |

Incident during verification: `PRAGMA quick_check` on the 460 MB production database caused a D1 overload (7429) at about 15:25 PKT. Manual queries stopped about 100 s; a bounded check then showed 42 outbound messages since 15:15 all DELIVERED, READ or SENT, 0 failures. The check was removed and queries paced 1.5 s apart; the rerun had no overload. New rule: GFS-TASK147-PROTOCOLS-001.

## 2. Payment screen evidence: live versus automated

Since release (2026-12-24 09:27Z), genuine traffic only; no order, payment or failure was created.

| Behaviour | Live genuine evidence | Automated evidence |
|---|---|---|
| Dynamic amounts | 6 orders: COD = Advance + 125 on all 6; 0 mismatches | exact tests, QA 139/139 |
| Native Advance/COD buttons | 6 ORDER_INTENT_OPTIONS delivered or read; states AWAITING_DECISION 5, ADVANCE_PENDING 1 | QA, exact payload tests |
| Payment card image | Delivered messages carry no per-message image proof (render failure is silent by design); no text-fallback audit recorded | QA, approved preview |
| Text-only fallback | Not triggered live (0 `WHATSAPP_IMAGE_TEXT_FALLBACK`) | Task144 tests: card or text, never both |
| Duplicate protection | 0 customers with two open orders, 0 orders with two payments or articles, 0 reused TIDs | QA duplicate cases |
| Consent-based COD | No new COD rows since release; all-time 19 fallback conversions, 0 without consent | cod-fallback tests |
| Advance approval and TID uniqueness | 16 Advance approvals since 2026-12-10 through the simplified Admin path, each with its own TID (16 distinct) and exact amount; latest 2026-12-24 09:39Z | Admin tests |

QA 139/139 reused for the unchanged API hash `caed15fa...` (no full QA rerun).

## 3. Cancel reply audit (no change made)

Current: a typed cancel (`CANCEL`, `منسوخ`) returns the WELCOME v18 promotional banner above the reply text, including when the order cannot be cancelled ("review requested"). The banner shows a painted "Apply on WhatsApp" button the customer cannot tap. Capture: `.audit-local/task146/live-ur-05-held-payment-typed-cancel.png` (private). Cause: `guidedReplyMediaKey` (`apps/api/src/index.ts:954`) returns `WELCOME` whenever `normalized === "CANCEL"`. Behaviour unchanged since `8ea5893`.

Recommended correction: remove the `normalized === "CANCEL"` condition so cancel replies are text with their buttons only. WELCOME stays on every entry to Language (START, greeting, restart after cancellation), which the existing tests pin. No test pins CANCEL to WELCOME; one new exact test would.

Cost: new API bundle hash, so a new candidate, full isolated QA, and owner approval of the exact commit and hashes before deployment.

## 4. Pending order reconciliation (no order changed)

Open genuine orders: DETAILS_COMPLETED 906, PAYMENT_PENDING 247, PAYMENT_REVIEW 67, PAYMENT_REJECTED 9. Order-level list: `.audit-local/task147/reconciliation-actions.private.csv` (112 action rows) and `pending-orders.private.json`.

| Group | Count | Action (owner or operator) |
|---|---|---|
| A Payment review | 67 (all with receipt, 30 with TID) | Check each against JazzCash/Easypaisa history; approve in Admin only on matching credit (GFS-PAYMENT-EVIDENCE-001), else reject |
| B Payment rejected | 9 | Confirm rejection or ask the customer for a correct receipt when they write |
| C Open intent reviews | 36: FALLBACK_NOT_DELIVERABLE 23 (17 DETAILS_COMPLETED, 5 PAYMENT_PENDING, 1 CANCELLED), NO_REMINDER_DELIVERED 13 | Owner decides each (GFS-REVIEW-RECONCILIATION-001); never auto-expired; the cancelled one stays open until an accurate resolution exists |
| D Stale unpaid | about 1,135 older than 7 days, no receipt (DETAILS_COMPLETED 888, PAYMENT_PENDING 247) | Needs an owner policy: keep open, or operator-expire in Admin with reason; no bulk agent action |
| E Recent | 18 under 7 days | No action; the 30-minute workflow is handling them |

## 5. O01-O23 and stages

Closed in Task147 on genuine evidence: O19 (simplified Admin approval, 16 live approvals) and O20 (TID uniqueness, 16 distinct TIDs, 0 reuse across all approvals).

Still open: O06, O07, O12 (owner), O16 (external), O23 (handover: this report plus the checklist below).

Stage gates unchanged: 39/44 = 88.6% (S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100). The five open gates need the owner or outside parties; no software work closes them.

## 6. Owner approval checklist

1. Cancel banner (section 3): approve building the one-line candidate, or keep the current behaviour.
2. Group A: verify 67 receipts against wallet history in Admin.
3. Group C: decide the 36 intent reviews.
4. Group D: policy for about 1,135 stale unpaid orders.
5. O06: confirm historical order resolution in Admin (S2).
6. O07: confirm notifications 2 and 5 wording.
7. O12 / S6: VP money-order commission basis.
8. S8: shipment template billing decision and activation.
9. Tester budget: 70 milli-USD remains; a device check of the card or fallback needs a new window decision.

External: Pakistan Post registration (S5) and written tracking permission (S7, O16).

## 7. D1 measurement

Windows task "GFS Task146 D1 capture (read-only, one-time)" is Ready for 2026-12-25 14:35 PKT (window from 2026-12-24T10:00:20Z). Baseline: 915-minute window, factor 1.5738, top-20 reads 57.45M (about 90.4M per 24 h); rolling 24 h 257.3M rows read, 474k written. The comparison follows the capture; closure does not wait for it.

## 8. Task123-147

| Task | Result |
|---|---|
| 123-134 | PASS (earlier reports) |
| 135-140 | PASS (D1 fixes, Design 3 via registry, 0076, OFFER v30) |
| 141, 143, 144 | PASS, live (single OFFER button, province buttons, card or text) |
| 142 | superseded by 145 |
| 145-146 | PASS: approved release, live EN/UR journeys |
| 147 | PASS: live verified, read-only; O19/O20 closed; cancel fix and reconciliation prepared, not applied |

## 9. Launch decision

- Operational launch at the live set: **GO**. It is serving genuine customers with no financial, duplicate, billing or delivery defect found.
- GFS-STABLE-V2.0 (44/44): **NO-GO** until the five owner or external gates close.
- Estimated closure: owner items 1-7 about 2-4 hours of Admin work; D1 comparison 2026-12-25 about 14:50 PKT; external items depend on Pakistan Post (no estimate).
