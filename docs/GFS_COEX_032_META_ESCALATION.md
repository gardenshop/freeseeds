# GFS-COEX-032: both ad reviews and Meta escalation (2026-12-28, times PKT)

Read on Meta's own screens through the operator session, ad account `1198439777611633`, business `568026370701542`.

## Ad rejection register

| Ad ID | Campaign / ad set | Rejected | Policy | Review state at 20:57 |
|---|---|---|---|---|
| 120255790574680054 | Free Seeds 21-10-2026 | 24 Dec | Prohibited Commercial Practices (financial, insurance or debt relief) | Upheld 27 Dec (case 1849026676423545, closed). Meta: no further review available |
| 120256998650140054 | GFS Coexistence Leads 28-12-2026 / GFS_NC001_PK_BROAD | 28 Dec | Same | Review requested 28 Dec about 20:41, **In review** (Meta: usually within 2 days) |

Account Quality, last 90 days: 6 further rejected ads available for review (two from Free Seeds 13-12-2026, four from Free Seeds 21-10-2026), all Prohibited Commercial Practices. No review was requested for them.

## Escalation

- Submitted once through Meta's business support chat (conversation "Rejected Seed Ads Review"), requesting a support case and a human, higher-level review of both ads, with the five questions of COEX-032.
- **No case ID was issued.** Active support cases: none.
- Meta's answer: ad 120255790574680054 decision upheld, no further review; ad 120256998650140054 already under review; "Human or manual review is not available for this customer through any support surface."
- Not answered by Meta: the offending element, whether the classification is wrong, account-level restrictions, required corrections.
- Do not open a duplicate or repeat the request while ad B is in review.

## Findings

Confirmed:
- Ad A said "Pay only Delivery Fee" and did not mention the PKR 125 COD fee.
- Ad B caption: "5 free seasonal vegetable seed packs. Delivery charges apply. Message us on WhatsApp to order." (Urdu equivalent above it). It does **not** state the PKR 125 COD fee, so it does not meet GFS-META-REJECTION-ESCALATION-001. Video frames and audio were not inspected.
- Production tariffs (read-only, 28 Dec): seeds PKR 0; delivery PKR 250 (Punjab), 350 (Balochistan), 300 (all other provinces); fertilizer PKR 250; COD fee PKR 125.
- The ad account shows only "Some ads rejected". Other restricted ad accounts show "Pay current balance" (billing) and were not touched.
- Winter Seeds 01-09-2026 (reach 354,610) and Leads Winter Seeds 15-12-2026 ran and are not in the 90-day rejected list. Their creative was not compared element by element.

Hypothesis (not confirmed by Meta): "free" plus a fee payable first reads as an advance-fee offer, one of the examples in the policy.

## Correction for a future ad (prepared, not published)

"Five free seed packs. Delivery charges apply. Cash on Delivery carries an additional Rs.125 collection fee. Fertilizer is optional."

This fixes the disclosure gap. It keeps the free-plus-fee framing, so it may still be classified the same way. Publishing needs separate approval and must not be used to evade the rejection.

## Evidence used and documents still needed

Used: aggregate records of 12 Oct to 28 Dec (as in COEX-031, read 20:30); owner statements (about five years of business; earlier similar ads), labelled as such.
Owner to supply, private channels only: business registration or tax certificate, genuine packet photos, courier or post dispatch evidence, document showing the relationship between the portfolio's legal name and the customer-facing name.

## Production check (read-only, about 20:50)

- API health OK. Three orders from the second number are saved (COD pending, not test orders) and each shows in Admin with source Coexistence.
- Free allowance: original 1,001 of 900 (blocked for allowance replies until Meta's monthly reset); coexistence 117 of 900.
- Meta month-to-date paid service messages: original 54 (unchanged, US$0.81), coexistence 0 (cost 0), meter read 20:46.
- Blocked sends: 0. One billing incident on record is dated 16 Dec. No system send pause.
- Since 17:40: replies delivered or read; 11 held because a person owned the chat; 2 unsupported message type.
- No full regression run: no code, configuration or data was changed.
