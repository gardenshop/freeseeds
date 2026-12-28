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
- 114 test files, 1,531 tests pass; typecheck and lint clean; runtime acceptance 120/120.
- Byte parity against live commit `9f8ef60`, 21 journeys, 232 steps, 1,160 comparisons:
  - original number on the new code: 6 differences, all the Urdu currency fix;
  - coexistence number through the new webhook: 10 differences, 6 the same fix and 4 from the start rule (a first message that is neither a greeting nor an ad referral gets no reply).

## Open before release
- Live tests C01-C20: 2 pass, 2 partial, 16 pending (measured on staging, before this candidate).
- Isolated QA suite for the new API bundle (GFS-QA-SCOPE-001): not run.
- Release manifest with bundle hashes, then a single approval request.

## Owner decisions needed
- Notices go from the number the customer last wrote to (where the free window is), which may differ from the order's number.
- Coexistence orders are left out of conversion reporting.
- Whether a non-greeting first message on the coexistence number should be answered.

## Click-to-WhatsApp ad readiness (2026-12-28)
- Ad account 1198439777611633, Page "Free Seeds In Pakistan" (101192938541236).
- +92 312 4093162 is offered in the ad set's WhatsApp number list and was accepted with no verification or connection step. The Page's default is still +92 304 4429933.
- An unpublished draft, "DRAFT do not publish - GFS coexistence 4093162" (campaign 120256998401460054), has that number selected. It has no creative, audience or budget review and was not published. Existing ads were not opened or changed.
- WhatsApp Manager shows the number Connected, quality High, and a "Missing valid payment method" notice on the account.
- Not checked: ad delivery, billing, referral data from a real ad click, and the free-entry-point window on this number.

## Release plan (needs explicit approval; the freeze applies)
1. Confirm production is still commit 9f8ef60; take a D1 Time Travel point and verify the encrypted snapshot.
2. Apply migrations 0077 and 0078 (both additive), before any Worker.
3. Deploy API and Admin from a clean archive with --keep-vars --strict. With no coexistence settings, only the Urdu currency, paid-COD reorder and booking-reference fixes change behaviour.
4. Set COEX_PHONE_NUMBER_ID, COEX_ACCESS_TOKEN, COEX_APP_SECRET, COEX_VERIFY_TOKEN, COEX_TEST_CONTACTS and COEX_START_KEYWORDS (tester only, COEX_PUBLIC_LEADS unset).
5. Point the coexistence app's webhook at /webhooks/whatsapp-coex. The existing app is not touched.
6. Run one tester order end to end and check it in Admin.
7. Separately approved: COEX_PUBLIC_LEADS=true with COEX_ALLOWED_AD_SOURCE_IDS, and publishing the new ad.

Rollback: set COEX_PHONE_NUMBER_ID to an empty value (--keep-vars keeps removed settings), point the coexistence webhook back to staging, and redeploy the previous versions if needed. Migrations are not reversed.
