# Task072: advertising diagnosis, live acceptance and stabilization

Measured 2026-12-08, 20:16–20:27 UTC (9 December, early morning in Pakistan). Read only: no deployment, migration, setting, advertising change, payment or message. Money is Pakistani rupees; hours are Pakistan time (the ad account's zone).

## Urgent: advertising payment

Meta shows a failed payment and a balance past due of **Rs3,958.13**: "Pay now to keep your ads running." A charge of Rs4,445.67 failed on 7 December; Rs2,000 (7 December) and Rs1,500 (8 December) were paid. No account spending limit is set.

## Why leads fell

**The application loses none.** Meta's conversations started and new chats in our database match hour by hour on 7 and 8 December (for example 51 against 52 in the 11:00 hour of 8 December).

Spend and conversations, one campaign, one ad set, one ad:

| Date | Spend | Spent before 12:00 | Spend 18:00–23:00 | Conversations 18:00–23:00 |
|---|---|---|---|---|
| 2 Dec | 1,418 | 23% | 841 | 201 |
| 3 Dec | 956 | 35% | 421 | 86 |
| 4 Dec | 1,432 | 27% | 793 | 155 |
| 7 Dec | 1,761 | 62% | 401 | 72 |
| 8 Dec | 1,217 | 78% | 177 | 35 |

Campaign change history, all made by hand from the owner's Ads account:

| When | Change |
|---|---|
| 5 Dec 00:58 to 19:56 | Paused |
| 5 Dec 23:29 to 6 Dec 12:37 | Paused |
| 7 Dec 12:14 to 16:10 | Paused |
| 7 Dec 16:10 | Daily budget Rs1,500 reduced to Rs1,000 |
| 8 Dec | No change |

**Established:** the low days 5–7 December include those pauses. On 8 December, the first full day at Rs1,000, Rs949 was spent before noon; from 12:00 to 19:00 spend was Rs4–16 an hour, and the evening, which brought most conversations earlier in the week, got little. Cost per thousand impressions also rose (about 59 on 4 December, 89–95 on 7–8 December).

**Not established:** why Meta spent so early on 8 December. A reduced budget used up in the morning fits the figures, but Meta states no reason. One day is not a pattern.

Delivery now: campaign, ad set and ad active, no end date, ad quality above average on all three rankings, no restriction notice. The ad has an unpublished edit; it was not opened, published or discarded.

**Recommended, owner decision:** pay the balance first. Then leave the campaign unpaused for two or three days and compare spend by hour. If the evening is still empty, restore the daily budget toward Rs1,500.

## Live acceptance

| Item | State |
|---|---|
| Free-window proof, one-tap COD, new order, Easypaisa QR | PASS (earlier evidence) |
| JazzCash QR, payment switching, receipt acknowledgement, invalid-file reply | PENDING: none since the release (0 receipts) |
| Sent reminder, line breaks, stale reminder suppression | PENDING: 0 sent |
| Packing, dispatch, settlement | PENDING: no operator action |

Receipts without an acknowledgement: 11 (7 Easypaisa, 4 JazzCash), all in review. At 20:23 UTC three were inside the 24-hour window with 9.4, 9.5 and 12.3 hours left; eight have expired. Nothing was sent or approved.

## Speed, messages and charges

| Measure | Baseline median / P95 | Since release median / P95 / max | Samples |
|---|---|---|---|
| Send start | 3.4 / 5.3 s | 2.5 / 5.7 / 8.9 s | 173 of 500 needed |
| Meta acceptance | 5.6 / 7.6 s | 4.2 / 7.6 / 10.5 s | 172 |

**The higher send-start P95 is a change of mix, not slower code.** Like for like, both groups are faster:

| Replies | Before median / P95 | After median / P95 | Samples before, after |
|---|---|---|---|
| Payment step | 4.2 / 7.2 s | 2.8 / 6.5 s | 92, 45 |
| All others | 3.4 / 5.2 s | 2.4 / 3.9 s | 1,300, 128 |

The payment step, the slowest, rose from 7% to 26% of replies. 10 of the 14 slowest replies followed another message from the same chat within 10 seconds.

Of 178 messages, 172 were answered. Six were not: 2 older messages deliberately not applied (answered on the next message) and 4 unsupported message types, 2 of which got no later reply. No pending input, unsettled send or queue failure record. No rollback threshold is crossed; the result waits for 24 hours and 500 replies.

Meta WhatsApp charges, 3–9 December: 4,359 delivered, all free (4,043 free entry point, 316 customer service), 0 paid, US$0.00.

## Customer label

Candidate `ac361b5` is unchanged and its manifest verifies. New tests cover every combination: new and returning customer, English and Urdu, cash on delivery and prepaid. They are tests only; no release artifact changed, so the Task071 runtime result (95/95) still applies. One send route, gated on the customer design and current tracking number; no internal label can reach a customer through it.

Release waits for production acceptance. Then: "Approve release of ac361b5, notices off". `4ff83fa` must never be deployed.

Activation packages (nothing enabled): `release/GFS-V2-activation-packages.md`.

## Baseline and acceptance

GFS-STABLE-V2.0 was not created. 33/44 (75%), unchanged.

| Stage | S0 | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Complete | 100% | 83% | 75% | 75% | 80% | 67% | 33% | 50% | 50% | 60% |
| Remaining | 0% | 17% | 25% | 25% | 20% | 33% | 67% | 50% | 50% | 40% |

Open: physical print (deferred), Pakistan Post registration and tracking permission (external), 30-minute workflow live, reconciliation view live, a real payment approval, live pricing metrics, live label, notices on, deployed-screen acceptance, authorized controlled tests.

## Requirements

| Task072 section | Status |
|---|---|
| 1 Protect production | PASS: NO_DRIFT at start and end; live V2 and V1.1 rollback versions kept |
| 2 Browser connection and identities | PASS |
| 3 Advertising diagnosis | PASS for what happened; Meta's reason for early spending on 8 December not established |
| 4 Live acceptance | BLOCKED: awaits genuine activity |
| 5 24-hour comparison | BLOCKED until 2026-12-09 16:03 UTC and 500 replies |
| 5 Tail, unanswered audit, charges | PASS |
| 6 Customer label | PASS in tests; release BLOCKED on acceptance and approval |
| 7 GFS-STABLE-V2.0 | BLOCKED |
| 7 Activation packages | PASS |
| 8 Zero regression | PASS: tests 812/812, typecheck (build), lint, audit 0, candidate manifest verified, protected files 923/923; runtime 95/95 carried over for the unchanged candidate |
| 9 Records and push | PASS |
| 9 GFS-PULSE-001 | PASS with limits: every time was printed by the clock first and no gap between reports exceeded 60 seconds, but reports appear only between tool calls, a few reused the last printed time, and the harness once asked for an update |

| Earlier open item (Tasks 069–071) | Status |
|---|---|
| Lead-volume cause | Resolved above, except Meta's pacing reason |
| Live label delivery | BLOCKED: release and activation |
| Unsupported message types unanswered | FAIL: known open defect, not changed |
| Urdu QR caption live check, published Urdu template old COD term | BLOCKED: need an authorized test or owner publication |
