# Task071: lead reduction, live acceptance and customer label

Measured 2026-12-08, 19:59–20:13 UTC. Production was read only: no deployment, migration, setting, advertising change or message.

## Lead reduction

New WhatsApp chats per day (UTC), aggregate only. 5–6 December were recovery days and are left out.

| 1 Dec | 2 Dec | 3 Dec | 4 Dec | 7 Dec | 8 Dec (to 19:59) |
|---|---|---|---|---|---|
| 452 | 364 | 254 | 301 | 219 | 191 |

| Hours, Pakistan time | 7 Dec | 8 Dec |
|---|---|---|
| 05:00–14:00 | 103 | 137 |
| 14:00–21:00 | 89 | 33 |
| 21:00–01:00 (after the release) | 22 | 21 |

- The slump is the Pakistani afternoon and evening (10:00–15:59 UTC: 25 new chats against 86). It began about six hours before the release at 16:03 UTC.
- The reported quarter was one half hour: 2 new chats against 7. Too few to read.
- The application is not losing leads: 178 messages since the release, 172 answered, 4 unsupported message types, 2 older messages, 0 left pending. Task070 matched Meta's received count.
- After the release 10 of 21 new chats came from an ad, against 172 of 197 in the 24 hours before.
- Orders follow chats: 42 of 191 new chats on 8 December had an order, 31 of 219 on 7 December.

**Finding:** the reduction starts before the application, in who reaches WhatsApp. **The root cause is not established.** Ads Manager was not readable (browser tool failed to connect). A daily budget used up in the morning would fit the pattern; it is a hypothesis only.

**Check in Ads Manager, read only:** delivery status of each campaign, ad set and ad; spend by hour of day against the daily budget; account spending limit and payment status; rejected or limited ads; schedule; reach, CPM, CTR, conversations started and cost per conversation for 1–8 December.

## Live acceptance since the release

| Item | State |
|---|---|
| New orders and one-tap COD | PASS: 3 orders, 2 COD confirmations |
| Easypaisa instructions and QR | PASS (Task070) |
| Free-window proof | PASS: 10 of 10 ad chats; 9 of 172 in the previous 24 hours |
| JazzCash QR, payment switching | PENDING |
| Receipt acknowledgement, invalid-file reply | PENDING: no receipt arrived |
| Reminder formatting | PENDING: none sent |
| Reminder without free proof | PASS: 5 blocked and closed; they were non-ad chats or chats from before the release |
| Stale message suppression | PASS: 2 older messages not applied |
| Stale reminder suppression | PENDING |
| Packing, dispatch, settlement | PENDING: no operator action |
| Money | 2,692 orders, PKR 858,850, 2 paid, 0 settlements |

### Receipts without an acknowledgement

11 (7 Easypaisa, 4 JazzCash), all in review. At 20:04 UTC, 3 were still inside the 24-hour window, with 9.7, 9.8 and 12.6 hours left. None has free-window proof. Nothing was sent or approved.

## Speed (interim, not a result)

| Measure | Baseline median / P95 | Since release median / P95 / max | Samples |
|---|---|---|---|
| Send start | 3.4 / 5.3 s | 2.5 / 5.7 / 8.9 s | 173 |
| Meta acceptance | 5.6 / 7.6 s | 4.2 / 7.6 / 10.5 s | 172 |
| Unanswered or suppressed | 5.0% | 3.4% | 6 of 178 |

No rollback threshold is crossed. The comparison needs 24 hours (to 2026-12-09 16:03 UTC) and 500 replies. Meta charges were not re-read (browser unavailable); the last reading was 0 paid for 2–8 December.

## Customer label

The four English and Urdu examples were inspected again and meet the owner's list.

**Defect found and fixed.** A returning customer's order keeps its own details record without the chat identity (7 of 87 orders since 7 December). In candidate `4ff83fa` their label came out in English even for Urdu chats, and their shipment notice would have been skipped. The number on the order is now matched, only against an identity WhatsApp has already verified (`orderChatWaIdSql`). Two tests reproduced it first. `4ff83fa` is superseded and must not be released.

**Internal labels cannot reach a customer** in the candidate: one send route, only the current customer design for the current tracking number, digest checked, no fallback to an older picture, and an unknown send is never retried. Live production has 0 stored label pictures, 0 notices and notices off.

| Candidate | Value |
|---|---|
| Commit | `ac361b518ee33ac9225aaba5abc81054ce3fde50` |
| API bundle SHA-256 | `19db9bf457ba2ce3e2443c32aa365c8884ced61fe038ca8c626ee83a5fe6bcbd` |
| Admin bundle SHA-256 | `4e1227ddb69a4936930296ea05ab7f9a2acceeef4fa8e585ed01cfc85290cac1` |
| Manifest | `release/GFS-V2-LABEL-candidate.manifest.json` (verified) |
| Migrations, settings | None new |
| Rollback if released | API `128c4373`, Admin `785633c4` |
| Checks | Tests 809/809, typecheck, lint, audit 0, dry-run, runtime 95/95, protected files 923/923 |

No screen changed, so there is no new browser walk-through; the change is which chat is looked up.

Release only with this approval, after the 24-hour comparison: "Approve release of ac361b5, notices off".

## Next automation readiness (nothing enabled)

| Feature | Ready | Still needed |
|---|---|---|
| 30-minute workflow | Local and runtime tests pass | Your approval, one authorized controlled test, then both payment switches together |
| Shipment notices | Built and off | Release the corrected label, then separate activation approval |

Limits to expect: proactive messages go only where verified free. A chat that did not come from an ad gets no reminder or notice, and the free window ends seven days after the first reply, so a parcel updated later than that gets none.

## Baseline and acceptance

GFS-STABLE-V2.0 was not created: the 24-hour comparison and several live items are open.

33/44 (75%). A06, per-contact free-window proof stored in production, closed on live evidence. The physical print gate stays deferred and open.

| Stage | S0 | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Complete | 100% | 83% | 75% | 75% | 80% | 67% | 33% | 50% | 50% | 60% |
| Remaining | 0% | 17% | 25% | 25% | 20% | 33% | 67% | 50% | 50% | 40% |

## Requirements

| Task071 section | Status |
|---|---|
| 1 Protect production | PASS: NO_DRIFT at start and end; V1.1 rollback versions kept |
| 2 Lead investigation: database, queue and webhook side | PASS |
| 2 Lead investigation: Meta advertising side and root cause | BLOCKED: browser tool did not connect |
| 3 Live acceptance | BLOCKED: partly passed, rest awaits genuine activity |
| 4 Performance comparison | BLOCKED until 2026-12-09 16:03 UTC and 500 replies |
| 4 Meta charges | BLOCKED: browser unavailable |
| 5 Customer label | PASS after repair, with a new candidate |
| 6 GFS-STABLE-V2.0 | BLOCKED |
| 7 Automation readiness | PASS |
| 8 Zero regression | PASS: the checks above |
| 9 Records and push | PASS |
| 9 Genuine-clock pulse | FAIL: one 91-second gap at the start, and one pulse stamped 20:02:45 before any command had printed that time. The rule now requires a printed time |

| Task070 item still open | Status |
|---|---|
| Live label delivery | BLOCKED: release and activation |
| Rest of live acceptance and the comparison | BLOCKED, as above |
| GFS-STABLE-V2.0 | BLOCKED |
