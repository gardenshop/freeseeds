# GFS-FORM-015: More Volume Instant Form (2026-12-30)

## Done (verified in Meta's builder, account: Page 101192938541236, Business 568026370701542)
- Draft `GFS_FORM_015_MORE_VOLUME_UR` saved: More Volume, no OTP, no review step, no email, no CNIC.
- Urdu intro with all charges; vegetable and flower artwork (WhatsApp button cropped off).
- Four-level cascade from `instant-form/gfs-form-015/gfs-form-015-pricing.csv`; 36/36 totals read back from the saved draft (Rs 250 to Rs 1,050).
- Delivery fields in order: Full name, Phone number, Street address, City (hint asks for landmark and Tehsil).
- Privacy link `https://gardenshop.pk/privacy-policy/` (HTTP 200). It is a general Garden Shop policy and does not mention lead ads.
- Ending: Urdu text, "Go to website" `https://gardenshop.pk/`, Messenger off, no WhatsApp action.

## Platform limits found
- Conditional-answer CSV and conditional logic are mutually exclusive.
- Conditional logic stops at 12 questions; exact totals by branching need 18.
- No Urdu form language.
- Meta's phone preview does not open dependent lists, so totals were read through the builder's cascade dropdowns. No lead was submitted; no live-device test exists.
- The ending link is the same for every lead, so it cannot show one order's total securely.

## Not done
- Publish the form (irreversible: a published form cannot be edited).
- Lead retrieval: app 2354726831735899 has only the WhatsApp use case (no Lead Ads permissions). Production has `META_INSTANT_FORM_ENABLED=false` and an older form ID in the repository config; live secrets and webhook subscription were not checked.
- Admin parser and tariffs for these fields; advance payment page with per-order private links.
- Campaign, ad set, ad and budget. No ad or campaign was opened or changed.
- Tests for declined, invalid values, duplicates, COD, advance and payment handling need the published form and intake.

## Re-running the path test
Open the draft, Questions step, expand the conditional card, then evaluate `instant-form/gfs-form-015/preview-path-test.js` in the page. It submits nothing.
