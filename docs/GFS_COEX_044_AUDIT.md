# GFS-COEX-044: live acceptance, missing message audit, leads recovery (2027-01-02)

Read-only checks used aggregate or single-record D1 reads. No ad, billing setting or customer chat was changed. One Meta asset was renamed with owner approval (below). No customer data is recorded here.

## Results

| # | Requirement | Result | Evidence and gap |
|---|---|---|---|
| 1 | Release of 13:46 PKT | PASS | API `ab999921` and Admin `c475aa59` served 100%; health 200. |
| 2 | Handset tests of the three reminders | BLOCKED | Needs a real phone. Recordings pass their checksums and match the preview lengths (11.8, 6.7, 11.4 s). V01, V02, V03 on later messages pass in tests. Live records before this release: V01 timed 32 sent and 1 rejected by Meta, V01 typed 2, V02 2 sent and 1 partial (fixed earlier the same day). |
| 2 | 24-hour rule and second or third reminders | PASS (tests and records) | One journey per 24 hours limits journeys, not V02 or V03 inside one. |
| 3 | Missing typed message | PARTIAL | Never reached D1. No webhook of any kind for either number was stored from 07:44 to 09:48 PKT on 2 January; the same hours on the four previous days had traffic. Delivery by Meta or refusal by the Worker cannot be told apart, because server logs were off. Logs are now on. Cause not proven. |
| 4 | 900 allowance, 500 cutoff, 400 reserve, zero cost | PASS after repair | The reserve covered only the timed V01; typed-message reminders could use it. Repaired. Meta meters for both numbers: 0 paid messages, 0 cost. One billing incident and recipient block from 16 December remain active. |
| 5 | Admin download columns | PARTIAL | Last 44 orders all have a WhatsApp number. 26 of the older 156 have none recorded. Tracking is blank only where none is allocated (unpaid, or old archived). Download not clicked in the live Admin. |
| 6 | Events, dataset `1006387462267705` | PARTIAL | 65 LeadSubmitted and 2 Purchase sent across both numbers, all distinct, no order twice. 1 January: 12 orders (8 COD confirmed, 2 details only, 2 unpaid advance), 7 of the 8 reported, 1 without an event as expected without an ad click. Events Manager shows 20 LeadSubmitted received on this dataset. Attribution in Ads Manager not verified. |
| 7 | Advertising audit (read only) | PASS (cause identified) | Ad `120257020202410054`. Account activity history: audience change on 1 January about 12:23; bid strategy changed at 22:00 to a Rs5 bid cap, then raised to Rs10, Rs15, Rs20 and Rs25 by 2 January; campaign off 22:38 and on 23:39 on 1 January. 1 January: 75 conversations, reach 7,445, about Rs16.67 each. 2 January to 14:56: 3 conversations, reach 33, status Active. The cap near or below the usual cost per conversation is the likely cause. No ad was edited. |
| 8 | Label, COD amount, delivery dates (043B) | PARTIAL | Covered by the passing tests. No live customer label seen. |

## Dataset name (changed with owner approval)

- Dataset `1006387462267705`, the second number's own dataset, was named "Hoja Seeds Event Data". Settings showed creator WhatsApp on 31 December 2026, owner Garden Shop `568026370701542`, linked to WhatsApp account `2787084731522350`, no website or catalog.
- The owner confirmed Hoja does not use it. Renamed to "Free Seeds 0312 Event Data" on 2 January 2027 and checked after reload. ID and sending configuration unchanged.

## Repair in this task

- Reserve applies to every reminder; past it a typed message gets the order form button alone.
- API Worker `observability` enabled.
- Released 2 January 15:59 PKT: API `830fcfff-3b81-4e94-830a-3e540887d586` at 100%, health 200. Admin unchanged.
- Rollback: API `ab999921-0548-41e5-b61f-2d3600e6845b`. Never reverse D1.

## Reminder after an unfinished form, and Admin (owner, 2 January)

- Two welcomed chats on 2 January got no timed V01 because of stop rules, not a fault: one had opened the order form, one had tapped the order button. From 1 January 11:21 to 2 January 16:30 PKT: 62 welcomed, 3 ordered, 35 reminded without ordering, 13 opened the form with no order and no reminder, 11 other.
- Changed with owner approval: an opened form no longer stops the timed V01; it waits 10 minutes after the last form activity.
- Admin Conversations shows a "Form opened" mark, the opening time, and a filter "Opened form, not ordered (30 days)". Checked live: 50 chats listed.
- Released 17:40 PKT: API `c58c28ef-7f16-4908-8445-478e84b3a96c`, Admin `ce3ae269-0087-46af-b9bb-4faf439c70cb`. Rollback: API `830fcfff-3b81-4e94-830a-3e540887d586`, Admin `c475aa59-8bbf-433f-8325-984fe17a440d`.
- Gates: type check and lint clean, 1,668 tests, runtime 148 of 148, original number 1,160 of 1,160 comparisons identical. No reminder by the new rule has been seen on a real phone yet.

## Form marks check (2 January)

- The mark is set only by the form endpoint, which accepts signed and encrypted Meta requests; sending the link is recorded separately. 247 forms sent since 3 December: 87 opened, 78 of them moved past the first screen, 9 loaded only the first screen, none opened within 3 seconds of sending. No record needed correcting.
- Added "Link sent" for a form sent but not opened. Released 18:17 PKT: Admin `79a0e4e9-d24d-45bf-98c8-5d5eace24fb9`, rollback `ce3ae269-0087-46af-b9bb-4faf439c70cb`. Checked live: opened, link-sent and unmarked chats all appear as expected.

## Costs

No paid message, paid AI or billing change.

## Gates before release

Typecheck and lint clean; 1,667 of 1,667 tests; flow parity with `f4c7da3` 232 of 232 identical; runtime acceptance 148 of 148. Three earlier runtime runs did not finish (editor reload, local test server crash, time limit); apart from the harness itself, no check failed in them.
