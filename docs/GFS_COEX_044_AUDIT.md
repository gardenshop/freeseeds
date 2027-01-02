# GFS-COEX-044: final report (2 January 2027, figures as of about 23:00 PKT)

Live acceptance, missing message audit and leads recovery on the second number. Database checks read counts and masked records only. No ad, billing setting or customer chat was edited. One Meta asset was renamed with owner approval. No customer data is recorded here.

**Totals: 6 PASS, 4 PARTIAL, 0 FAIL, 0 BLOCKED.**

## Results

| # | Requirement | Result | Evidence and gap |
|---|---|---|---|
| 1 | Release of 13:46 PKT verified | PASS | API `ab999921` and Admin `c475aa59` served 100%; health 200. |
| 2 | Reminders, buttons, timing, playback | PARTIAL | Since 13:46 PKT: 10 reminders sent (6 timed, 4 on a typed message), all 10 voice notes delivered, 9 read. The 6 timed ones went 5 to 6 minutes after the welcome. 10 reminder order forms sent, 2 opened. V02 and V03 inside one 24-hour journey pass in tests and earlier records. Recordings match their checksums and preview lengths. Playback and how-to button taps were not checked by a person on a phone. |
| 3 | Missing typed message | PARTIAL | The message never reached D1. No webhook of any kind for either number was stored from 07:44 to 09:48 PKT on 2 January, although the four previous days had traffic in those hours. Server logs were off, so the cause is not proven. Logs are now on. A later message with the same ad text arrived and was answered. |
| 4 | 900 allowance, 500 cutoff, 400 reserve, zero cost | PASS | Repaired: the reserve now covers every reminder. Meta meters for January at 22:57 PKT: 28 free (second number), 49 free (original number), 0 paid, cost 0. One billing incident and recipient block from 16 December remain active. |
| 5 | Admin download columns | PASS | Live export: 3,085 orders, 20 columns, the last two are WhatsApp Number and Tracking Number. WhatsApp filled on 3,074; all of the newest 50. Blank tracking in the newest 100 is only on unconfirmed, cancelled or in-review orders. Requested from the signed-in Admin; not opened in a spreadsheet. |
| 6 | Events, attribution, dedup, Lead and Purchase | PARTIAL | 65 LeadSubmitted and 2 Purchase sent, no order twice. Events Manager shows 20 LeadSubmitted on the second number's dataset. 1 January: 12 orders, 8 COD confirmed, 7 reported, 1 without an ad click. 2 January: 2 orders, 1 COD confirmed and reported. Attribution in Ads Manager not verified. Older unsent events, not resent: 2 Purchase failed (October), 2 LeadSubmitted and 1 QualifiedLead unknown (12 and 14 December). |
| 7 | Advertising audit (read only) | PASS (likely cause found; delivery not recovered) | See below. No ad was edited. |
| 8 | Label, COD amount, delivery dates (043B) | PARTIAL | Passing tests only. No live customer label seen. |
| 9 | Test, repair, retest, regression | PASS | See gates below. |
| 10 | Rules, records, rollback, correct accounts | PASS | `rules.md` updated; pushed to `gardenshop/freeseeds`; deployed to the Get Free Seeds Cloudflare account. |

## Advertising

Ad `120257020202410054`. Account activity history: audience change on 1 January about 12:23; bid strategy changed at 22:00 to a Rs5 bid cap, then raised to Rs10, Rs15, Rs20 and Rs25 by the afternoon of 2 January; campaign off 22:38 and on 23:39 on 1 January.

| Day | Conversations | Reach | Cost each | Spend |
|---|---|---|---|---|
| 1 January | 75 | 7,445 | Rs16.67 | about Rs1,250 |
| 2 January to 23:00 | 11 | 454 | Rs6.99 | about Rs77 of Rs1,000 daily budget |

The bid cap is the likely cause. The campaign shows Active.

## Orders

- Welcomed chats: 77 on 1 January (7 ordered), 13 on 2 January (none ordered by 23:00).
- Order forms sent on 2 January, including test chats: 25 sent, 7 opened, 1 reached the address screen, none ordered. No form error was recorded that day.

## Changes made

1. Reserve applies to every reminder; API Worker `observability` enabled (15:59 PKT).
2. Dataset `1006387462267705` renamed from "Hoja Seeds Event Data" to "Free Seeds 0312 Event Data". It was created by WhatsApp on 31 December 2026, owned by Garden Shop `568026370701542`, linked to WhatsApp account `2787084731522350`. The owner confirmed Hoja does not use it. ID and sending unchanged.
3. An opened form no longer stops the timed V01; it waits 10 minutes after the last form activity (17:40 PKT, owner approval). No chat has qualified for this rule since release, so it is proven by tests only. A customer already reminded gets no second timed reminder.
4. Admin Conversations: "Form opened" mark, opening time, "Opened form, not ordered (30 days)" filter (17:40 PKT).
5. Admin "Link sent" mark for a form sent but not opened (18:17 PKT).

The "Form opened" mark is set only by the form endpoint, which accepts signed and encrypted Meta requests. Of 247 forms sent since 3 December, 87 were opened, 78 moved past the first screen, and none opened within 3 seconds of sending.

## Observation

The renamed dataset's History shows "Automatic page and product detail turned on, changed by User, 2 January 2:57 PM", about when the dataset page was first opened for this audit. No setting was clicked, and whether opening the page caused it is unknown. No website is linked to the dataset.

## Gates

Last API release: type check and lint clean, 1,668 tests, runtime 148 of 148, original number 1,160 of 1,160 comparisons identical. The last release changed only Admin display: type check, lint and 1,668 tests; runtime not rerun. Some earlier runtime runs did not finish (editor reload, local test server crash, time limit).

## Live versions and rollback

| Worker | Live | Rollback |
|---|---|---|
| API | `c58c28ef-7f16-4908-8445-478e84b3a96c` | `830fcfff-3b81-4e94-830a-3e540887d586` |
| Admin | `79a0e4e9-d24d-45bf-98c8-5d5eace24fb9` | `ce3ae269-0087-46af-b9bb-4faf439c70cb` |

Never reverse D1.

## Costs

No paid message, paid AI or billing change. Campaign spend is the owner's advertising.

## Remaining

1. Play one reminder on a phone and tap a how-to button.
2. Owner's decision on the bid cap.
3. Check ad attribution for the reported leads in Ads Manager.
4. View one real COD label: amount and delivery dates.
5. If a message goes missing again, read the server logs for that time.

Advanced voice transcription and matching stays on hold.
