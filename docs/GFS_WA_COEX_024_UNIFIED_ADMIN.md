# GFS-WA-COEX-024: unified Admin for both WhatsApp numbers (candidate, not released)

Status: **NO-GO**. Nothing in production has changed.

## Why the two coexistence test orders were not in Admin
The coexistence Worker writes to its own staging database by design. The production Admin reads only the production database, and a lookup there for both order numbers returned no row.

## What the candidate does
- The production API gets a second webhook path, `/webhooks/whatsapp-coex`, with its own secrets. It admits only automation leads, then uses the same order engine.
- Migration `0078_whatsapp_channels.sql` (additive): conversation state per number and the number each order came from.
- Admin shows each order's source and filters All / Original WhatsApp / Coexistence. A database without the new table still loads.
- Everything is inert until the `COEX_PHONE_NUMBER_ID` setting is configured.

## Defects from COEX-023 (fixed in the candidate, not live)
| | Defect | Fix |
|---|---|---|
| A | No booking-reference field | Assign Tracking asks for it when the assigned article number is entered |
| B | No new order after a paid COD order | The chat closes once the money is recorded |
| C | Urdu currency shown before the amount | Amount first, then روپے |
| D | "Zong Device" as business name | Not a defect: it is the tester phone's saved contact name; Meta's display name is Garden Shop |

## Evidence (all synthetic, not live)
- 114 test files, 1,531 tests pass; typecheck and lint clean.
- Byte parity against live commit `9f8ef60`, 21 journeys, 232 steps, 1,160 comparisons:
  - original number on the new code: 6 differences, all the Urdu currency fix;
  - coexistence number through the new webhook: 10 differences, 6 the same fix and 4 from the start rule (a first message that is neither a greeting nor an ad referral gets no reply).

## Open before release
- Live tests C01-C20: 2 pass, 2 partial, 16 pending (measured on staging, before this candidate).
- Click-to-WhatsApp eligibility of the coexistence number: not yet checked.
- Release plan, rollback and a single approval request.

## Owner decisions needed
- Notices go from the number the customer last wrote to (where the free window is), which may differ from the order's number.
- Coexistence orders are left out of conversion reporting.
- Whether a non-greeting first message on the coexistence number should be answered.
