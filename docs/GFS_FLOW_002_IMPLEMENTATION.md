# GFS-FLOW-002: native WhatsApp Flow and versioned prices

Status: **implemented on branch `codex/gfs-flow-002`, not deployed.** Production is unchanged and the freeze stands.
All evidence below is synthetic (real code, migrations and SQL; Meta mocked). Nothing here is handset acceptance.

## 1. What was built

| Part | Where |
|---|---|
| Versioned prices V1 (125 / 250) and V2 (100 / 350) | `migrations/0080`, `0081`, `packages/core/src/pricing.ts` |
| Admin activation and rollback (`ACTIVATE V1` / `ACTIVATE V2`, audited) | `apps/admin/src/price-schedule.ts`, COD settings page |
| Flow screens, server prices, drafts, one order per token | `apps/api/src/native-flow.ts` |
| Data endpoint `POST /webhooks/whatsapp/flows/order` (signed and encrypted) | `apps/api/src/index.ts` |
| Follow-up: account details and QR (advance), or COD confirmation | `completeNativeFlowOrder` |
| Offer pictures (illustrations) and two new products | `native-flow-assets.ts`; products appear at first V2 activation |

Orders go through the same engine as chat orders, so Admin, the 30-minute reminders, receipts, TID verification, labels
and settlement behave as before.

## 2. Customer steps

Offer → fertilizer → province → delivery details → payment → wallet (advance only) → check → result.
One tap moves on at offer, fertilizer, province, payment and wallet. Only the address form and the final confirmation
have a button; Back is WhatsApp's own arrow. Urdu lines carry the right-to-left mark and English lines the left-to-right
mark; Flow JSON has no alignment setting, and option rows were not mirrored in Meta's preview.

The offer screen no longer states delivery, COD or fertilizer amounts (owner, 2026-12-29). Each amount is shown where
the choice is made. The message that opens the Flow says "Delivery charges apply by province" without amounts, which
GFS-META-TRANSPARENT-PROMOTION-001 does not allow for a seed promotion: **owner wording decision needed**.

## 3. Price rules

- A migration changes no price. Only the Admin activation does.
- Existing orders and quoted prices keep their amounts. Tested: a chat quote made at COD 125 confirms at 125 after V2.
- Rs.100 quotes are kept in additive side tables. A rolled-back Worker shows such an order without a COD option.
- **Rollback order:** `ACTIVATE V1`, then deploy the previous versions. Migrations are never reversed.

## 4. Settings (all absent in production today)

`NATIVE_FLOW_ENABLED` (`TESTER_ONLY` or `true`), `NATIVE_FLOW_ID_EN`, `NATIVE_FLOW_ID_UR`, `NATIVE_FLOW_COEX_ID_EN`,
`NATIVE_FLOW_COEX_ID_UR`, and the existing `FLOW_PRIVATE_KEY`. The Flow also needs the 30-minute workflow admitted for
the sender and V2 active; otherwise the classic chat runs. If Meta refuses the Flow message, the classic button is sent.

## 5. Conflicting texts to change on the activation date (none changed)

| Where | Says today |
|---|---|
| Active ads and their welcome messages (read-only) | COD fee Rs.125, fertilizer Rs.250 |
| Published chat content (FERTILIZER) | Rs.250 (the code shows the live product price instead) |
| WhatsApp Business greeting and quick replies | to be checked on each number |
| Trade and price documents given to Meta | Rs.125 / Rs.250 |

## 6. Release gates (in order)

1. Owner: decide the opening-message wording (section 2).
2. Publish the English and Urdu Flows on each WhatsApp account and register the endpoint public key (irreversible publish; needs approval).
3. Owner: resolve Meta's "Missing valid payment method" if Meta blocks Flow publishing or sending. No billing is added by us.
4. Owner approves the exact commit and bundle hashes; fresh D1 Time Travel point; apply 0080 and 0081; deploy with the Flow off.
5. `TESTER_ONLY`, then activate V2 together with the ad and text changes; real handset tests in both languages and both payment types.
6. `NATIVE_FLOW_ENABLED=true` only after handset acceptance.

Note: V2 is global. Activating it for a tester also changes prices for every customer, so step 5 is the public price date.

## Owner wording revision (2026-12-29)

- Shop line "Garden Shop · WhatsApp 03124093162" on every screen. WhatsApp does not allow other components beside a tap list, so on list screens it sits in the list's description, not pinned to the bottom.
- Fertilizer screen: record picture (old price banner replaced by "25 gram Pack"), record text with the V2 price, usage "spray on your plants", two one-tap links. No dilution amount is recorded anywhere; the owner must supply it before it can be shown.
- "Micronutrients Fertilizer" in the Flow, order summary and confirmation.
- Removed "Items … + delivery" and "Total before payment choice".
- Payment rows: "Pay by JazzCash, Easypaisa or Bank Transfer in Advance" with the saving; COD says "Pay Cash on Delivery". Bank Transfer is still disabled: the method screen offers only enabled methods.
- "پیشگی" → "ایڈوانس" and "ملے جلے" → "مکس", including code-held chat messages. Text published in the content registry (D1) is unchanged until edited in Admin.
- Checks: 1558 unit tests, 13 design tests, typecheck, lint, V1-on-V2 schema check PASS. Runtime acceptance is rerun after this revision.

### Meta Flow Builder validation (2026-12-29)

- First load of the tap-list screens was rejected (6+ JSON errors): every nested list field was declared as text. The declaration now follows the data's shape.
- English draft `4846425032247873` and Urdu draft `1123988537364436` then saved with no JSON errors. Neither is published. Meta shows the Endpoint tab as unconfigured, which is expected.
- Seen in Meta's preview: the offer screen in both languages. The line break before the shop line is not shown there: it runs on after the flower list. Other screens were checked in the local preview only.
- Meta's banner "Missing valid payment method" says free-tier conversations can only be started by customers. No payment method was added; paid messaging stays off.
- Still open: sending the Flow from the coexistence number to a handset needs the endpoint deployed and an approved tester window.

### Offer page layout (owner, 2026-12-29)

The offer page is back to the earlier layout: the three offers first, then the vegetable and flower details, then the shop line, with a Continue button. A tap list cannot carry text under its options, so this one page is choose-then-Continue; the other option pages stay one tap. This supersedes the offer-page mentions of the tap list above.

## Final evidence (2026-12-29, code `73e58e9`)

- 1558 unit tests, 13 design tests, typecheck, lint, dependency audit, V1-on-V2 schema check: PASS.
- Runtime acceptance 147/147 (synthetic, local). An earlier run stopped at 92/93 because the server file was edited while it ran; it is not counted.
- Dry run of both Workers with the local V2 configurations: PASS. The production-config parity check runs only at release from a clean checkout.
- Not done: handset test, sending the Flow from the coexistence number, rollback rehearsal against the currently live commit. None of this is production acceptance.
- Design requirements (17): 16 done, 1 partial (pictures of the seed packs are illustrations until real photographs exist).

## Owner answers (2026-12-29)

- Usage method added to the fertilizer screen (spray and flooding).
- Bank Transfer stays in the payment wording; the owner will activate it. The method screen lists it once it is enabled.
- The opening message no longer mentions delivery. This replaces the earlier open item about its wording.

## Pictures and buttons (owner, 2026-12-29)

- Offer pictures carry the price large in the customer's language: FREE / فری, Rs. 250 / 250 روپے. They are drawn, so a price change means regenerating them with `build.cjs`.
- Fertilizer screen: "Add it" is the green footer button (WhatsApp allows one per screen and cannot colour links); the free choice is a link marked 🌱. Both still move on with one tap.

- Fertilizer buttons (owner, 2026-12-29, latest): green "Add Fertilizer — Rs.350" and a "Skip" link; the "Seeds Only" wording is removed. This replaces the 🌱 link above.

## Protected fertilizer screen (owner, 2026-12-29)

Replaces every earlier description of this screen.

1. Title: Micronutrients Fertilizer / مائیکرو نیوٹرینٹس. Picture, 200 px high.
2. Required radio group "Choose one" / "ایک منتخب کریں", nothing preselected:
   - Add fertilizer — Rs.350 / فرٹیلائزر شامل کریں — 350 روپے
   - Continue with seeds only — Rs.0 extra / صرف بیج کے ساتھ جاری رکھیں — 0 روپے اضافی
   The amount is the option's second line: an option title is limited to 30 characters.
3. Benefits and price, then the usage method, then the shop line.
4. Continue / آگے بڑھیں.

NavigationList was evaluated for one-tap choice and rejected: WhatsApp allows no other component on a screen with a tap list, which would remove the picture, benefits and usage method.
