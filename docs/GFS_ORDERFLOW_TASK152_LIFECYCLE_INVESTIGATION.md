# GFS-ORDERFLOW Task152: 30-minute lifecycle investigation (2026-12-26)

Scope: GFS-ORDERFLOW only. Read-only against production (account `cb5066a6…` verified before every run, SELECT only, 1.5 s pacing, bounded by index or `rowid DESC LIMIT`, no PRAGMA, no full scan). The Task151 freeze is respected: nothing was deployed, migrated, reconfigured, expired, converted or replayed. Aggregates only; no customer data.

## 1. Answer

Orders that stay at DETAILS_COMPLETED with no Advance or COD choice are **not caused by API `bdfd391b`**. They are the designed Task123 outcome: no automatic expiry, so at T+30 an order with no choice and no COD consent opens an operator review.

- The pattern starts on 2026-12-23 at 17:50 PKT. That is the first such order after the Task123 deploy (`60e8ea8`, 16:42 PKT) and a day before `bdfd391b`. Before Task123 the same orders expired automatically with a T+30 message.
- The scheduler is healthy. After the release, 44 of 44 stage jobs were sent, with a maximum queue lag of 28.7 s. No stage was overdue, no open intent was overdue without a review, and every reminder that should have gone out went out.
- Behaviour: of 31 reviewed orders, 26 customers wrote after the options message (17 before the deadline), and every inbound got a reply. After the release, all 16 replies on reviewed orders answered **typed text**; there were no button taps. Customers type at the payment options instead of tapping. By GFS-DIRECT-COD-CONFIRMATION-001, typed text never confirms COD. With no consent, T+30 opens a review and the customer gets no final message.
- Contributing factors:
  - The review label `FALLBACK_NOT_DELIVERABLE` is misleading: the reminders *were* delivered (3 of 3).
  - The "Allow COD" reminder button records its consent with the consent action `PAY_ADVANCE`, so the two consent sources cannot be told apart.
  - The post-release sample is small (n=17, including the 25 Dec public holiday).
- One anomaly is unexplained and flagged for the operator: order …52WS received two COD taps about 37 minutes after the deadline and is unchanged at DETAILS_COMPLETED.

## 2. Lifecycle check (T0, T+10, T+20, T+25, T+30)

| Stage | Post-release result |
|---|---|
| T+10 | 15 SENT, 2 SUPPRESSED (intent no longer unresolved) |
| T+20 | 14 SENT, 3 SUPPRESSED |
| T+25 | 14 SENT, 3 SUPPRESSED |
| T+30 | 1 SENT (fallback notice), 13 SUPPRESSED (order under review), 3 SUPPRESSED (confirmed or cancelled) |

- Eligible reminders after the release: 43. Sent: 43. Delivered or read: 43 (100%). Missed: 0.
- Send lag: median 39.6 s, maximum 69.1 s.
- Reminders stop on confirmation or cancellation as designed.
- No order was paid during a running timer, so receipt protection had nothing to act on.

## 3. Conversion by cohort (genuine intents only; test orders excluded)

| Metric | Pre-Task123 (n=49) | Task123, before `bdfd391b` (n=38) | After `bdfd391b` (n=17) |
|---|---|---|---|
| Advance selected | 22.4% | 21.1% | 11.8% |
| Advance paid | 2.0% | 2.6% | 0% |
| COD total | 55.1% | 50.0% | 23.5% |
| – direct COD tap | 44.9% | 39.5% | 17.6% |
| – consent-based conversion | 10.2% | 10.5% | 5.9% |
| Awaiting payment / open | 0% | 42.1% | 64.7% |
| Open operator reviews | 0% | 47.4% | 76.5% |
| Auto-expired | 38.8% | 0% | 0% |
| Cancelled | 2.0% | 5.3% | 11.8% |
| No choice at all | 32.7% | 39.5% | 70.6% |
| Reminders delivered or read | 97.3% (71/73) | 89.7% (61/68) | 100% (43/43) |
| Missed reminders | 0 | 0 | 0 |

The post-release COD figure is lower, but the sample is small and includes a holiday. No code path changed between the Task123 cohort and the post-release cohort that could reduce taps (`9f8ef60` changed only the province step).

## 4. The five screenshot orders (…VZTC, …R5RX, …CVZ7, …X9PE, …HPYQ)

All five are genuine, DETAILS_COMPLETED / PENDING, and not archived. Each has an intent, T+10/T+20/T+25 sent, and T+30 suppressed as under review. Each review is `FALLBACK_NOT_DELIVERABLE`, sub-reason `NO_CONSENT`, with 3 reminders delivered and no consent.

- Two customers replied with typed text only.
- …CVZ7 tapped Advance but chose no method.
- Two did not write after the options message.

Each review opened 31 minutes after creation (deadline plus scheduler tick). This is designed behaviour; they wait for the operator.

## 5. Old +15 / +210 timeline

- This is a **separate legacy recovery mechanism**, not wording for the current flow. It is still switched on (`PAYMENT_CHOICE_RECOVERY_ENABLED=true`) but dormant for current orders, because orders with a 30-minute intent are excluded.
- The last real send was created on 2026-12-09. Since 20 December there have been only 6 SKIPPED rows, and none after the release.
- 52 historical rows stuck in SENDING (7-8 December) must never be replayed.
- Admin labelled them as if current. The candidate labels them "Legacy".

## 6. Admin correction (candidate, not live)

Branch `codex/gfs-task152-admin-lifecycle` (Admin only; API unchanged, no migration):

- **Conversations detail.** A new "30-minute lifecycle of linked orders (current)" section shows, for each linked order:
  - T0 and the deadline;
  - remaining or elapsed time;
  - status of T+10, T+20 and T+25 (stage record and delivery callback);
  - the T+30 outcome;
  - COD consent time;
  - the review reason in plain words with reminders delivered N/3;
  - all times in PKT.

  It has its own error state, which is never shown as an empty result. The legacy +15/+210 history follows, labelled as a separate older mechanism.
- **Reminders page timeline.** The same plain-language review label is used, with the consent column and "deadline passed … ago · operator review".
- **Analytics tiles.** These are renamed "Legacy +15 / +210 …".
- **Bounded reads.** Lookups are scoped to the conversation's order numbers (at most 50 bound, within the 100-parameter limit), and index lookups are made by intent id.

## 7. Recommendations (owner decisions; nothing applied)

1. **During the freeze:** the operator resolves the open reviews in Admin. Per GFS-REVIEW-RECONCILIATION-001, agents never expire or convert them. Look at …52WS, …CYBX (COD pending with an open review) and the three cancelled orders with open reviews.
2. **Admin candidate:** the owner may approve releasing it under the exact commit and bundle hashes. It changes the Admin bundle only; the API QA result is reused (139/139 on bundle `80c1fa73…`).
3. **Next necessary API release (backlog):**
   - Decide how typed text at the payment options is handled. Options are guidance that names the buttons, or an explicit typed "COD" keyword (this needs a change to GFS-DIRECT-COD-CONFIRMATION-001).
   - Decide whether reviewed orders get a T+30 notice.
   - Record "Allow COD" consent under its own consent action.
   - Rename the review reason for orders that had no consent.
4. **After the freeze:** set `PAYMENT_CHOICE_RECOVERY_ENABLED="false"`. It is dormant now, and the change needs its own approval.

## 8. Candidate evidence (2026-12-26, synthetic data only)

| Gate | Result |
|---|---|
| Focused Task152 and affected Admin tests | 44/44 |
| Full regression (`vitest run`) | 1406/1406 (107 files) |
| Typecheck (`tsc --noEmit`) / lint (`eslint .`) | 0 errors / 0 errors |
| Dependency audit (`npm audit --omit=dev`) | 0 vulnerabilities |
| Runtime acceptance (both Workers, fresh local D1/R2) | 97/97, no Worker error |
| Browser walk-through (local proxy, Chrome DevTools) | Conversation lifecycle and reminders timeline correct for review, consent-COD and running-timer cases; live countdown ticks; 0 console errors |
| API QA | Not rerun: API hash unchanged; reused 139/139 on bundle `80c1fa73…` (QA Worker `6c28d590`, 24 Dec) |
| Admin production bundle hash and dry-run | Computed only at an approved release, under the config-parity gate |

Synthetic screenshots are kept privately in `.audit-local/task152/screens/` and are not in Git.
