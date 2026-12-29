# GFS-FLOW-001A price consistency audit (2026-12-29, read-only)

Confirmed by the owner for the new design: fertilizer **Rs.350** (live Rs.250), COD fee **Rs.100** (live Rs.125), mixed 10 packs Rs.250. Delivery 250 / 300 / 350 unchanged. **Nothing was changed in production.**

## Where the old amounts are stated or enforced

| Channel | What it says or does now | Source | To move to 350 / 100 |
|---|---|---|---|
| Product table (chat checkout) | fertilizer 250 (`MICRO_NUTRIENTS_FERTILIZER`, and `fertilizer_price_pkr` on the vegetable product) | D1 `SELECT` today | Admin price change, both values |
| COD setting | fee 125 | D1 `cod_configuration`, today | blocked by the next two rows |
| **Database rules** | COD fee must equal 125: `order_confirmation_intents` (migration 0050), fallback conversions (0061), reminder fallback (0039); settlement triggers add 125 (0071, 0072, 0074) | repository | **new additive migrations**; SQLite checks cannot be edited in place |
| API | COD offered only if fee is 125 (`apps/api/src/index.ts:1650`); fallback `?? 125` (2393–2394); reminders require 125 (`payment-reminders-v2.ts:178-179`) | repository | code release |
| Admin | COD settings accept only 125 (`apps/admin/src/index.ts:928,948`); COD sync assumes `total_payable+125` (`cod-sync.ts:21,127`) | repository | code release; old orders must keep 125 |
| Cancellation replies | "PKR 125" in three texts (`packages/core/src/cancellation.ts:39,74,79`) | repository | code release, EN and UR |
| Published FERTILIZER v15 | "Rs.250" / "250 روپے" | published content, today | publish a new version |
| Published CONFIRMATION, REVIEW, PAYMENT | amounts are placeholders filled from the order | published content, today | follows the order |
| Payment card image, labels | drawn from the order's quote | repository | follows the order |
| Payment method instructions | no 125 or 250 found | D1 flags today | none |
| Ads: creative, primary text | states 250 delivery range, COD 125, fertilizer 250 | record `GFS_COEX_035` (28 Dec); ads **not reopened today** | new creative and text; active ads are read-only |
| WhatsApp Business welcome message | delivery range only; COD fee not stated | record `GFS_COEX_035` (28 Dec), not re-read today | owner edits it |
| Project rules | `rules.md` states Rs.125 and Rs.250 (orders, COD finance, ad pricing) | repository | owner decision, then update |
| Tests and QA script | 125 in 20 test files and `scripts/qa/acceptance.mjs` | repository | update with the code |

Not audited: printed material, social posts outside Ads Manager, and any manual quoting by staff.

## Consequences

- Changing only the settings would **stop COD** (the API refuses a fee other than 125).
- The two amounts move in opposite directions: fertilizer buyers pay Rs.100 more, COD buyers pay Rs.25 less.
- GFS-META-TRANSPARENT-PROMOTION-001 requires creative, text, welcome message and order flow to change together.
- Existing orders must keep their quoted 125 for settlement, labels and conversion values.

## Decision still needed

Apply the new amounts to **every** checkout on one date, or only to the new Flow? The design works either way; this Flow-only choice needs separate price storage.
