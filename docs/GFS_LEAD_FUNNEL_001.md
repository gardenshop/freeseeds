# GFS-LEAD-FUNNEL-001: why leads do not proceed

Read-only production check on 2026-12-30, about 09:00 Pakistan time: the 14 most recent customers of the second number, tester excluded. Aggregates only.

## Observed (14 leads, all from a click-to-WhatsApp ad)

| Measure | Result |
|---|---|
| First reply accepted | 14 of 14; median 7.8 s, slowest 9.3 s |
| Invitation delivered | 14 of 14 (8 with a read receipt; the other 6 may also have been read) |
| Send failures | 0 |
| Sent the order form | 11 |
| Sent the old language buttons instead | 1 (the `FLOW_V2` 10% experiment) |
| Before the form went public | 2 (1 of them ordered through the chat) |
| Form step saved | 0 of 11 |
| Opened the form | not recorded at the time; unknown |
| Typed again and got no answer (5-minute quiet period) | 3 of 11 |
| Orders | 1 of 14 (COD, awaiting dispatch) |

Since the form went public: 11 customers invited, none saved a step, no order. WhatsApp Manager shows no form figures below 100 views and runs 48-60 hours late.

## Causes

1. **Nothing recorded form openings.** The form is sent with `flow_action: data_exchange`, so opening it does call our endpoint, but the first screen saved nothing. Fixed: openings and screens are now recorded.
2. **10% of customers did not get the form.** `FLOW_V2=10` still diverted them to the old chat experiment. Fixed where the bilingual form is configured.
3. **A typed follow-up gets no answer** for 5 minutes after the invitation. This is the owner's quiet-period rule; not changed.
4. **The first reply takes 7-9 s** against a 1-3 s target. Not changed; the steps inside it are not yet measured.
5. Not proven: the short ad welcome or the language screen may put people off. The new records will show whether they open the form and where they stop.

## What is recorded and what cannot be

Recorded: invitation (ad, direct or reminder; ad ID), delivery and read receipts, form opening, each screen shown, refusals and device errors, order, payment choice, verified payment, last activity, reply time.

Not observable: a tap that sends nothing, typing, closing the form, reading without a read receipt.

## After the GFS-FLOW-003 release (2026-12-30 10:51 PKT)

- Latest 14 ad leads: all got a reply on this visit (first reply 6.3-9.3 s); 13 had a form invitation and none saved a step. Opens before 10:32 PKT are unknown and stay unknown.
- Recording is live from 10:32 PKT: invitation, open, each screen, refusals and order. The first real sessions will show whether leads open the form or stop before it.
