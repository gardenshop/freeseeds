# GFS-FLOW-001 / 001A: revised customer Flow (design for owner approval)

Status: **DESIGN ONLY, revision 001A, 2026-12-29. Not implemented, not published.** Branch `codex/gfs-flow-001-design` from `5248bb6`. Production, ads, prices, Workers and published Flows were not changed. Two unpublished **draft** Flows (English, Urdu) were created in the Coexistence account to validate the JSON.

## 1. Files

| File | What it is |
|---|---|
| `design/flow001/preview.html` | Interactive preview, English and Urdu |
| `design/flow001/screenshots/` | Meta Flow Builder renders (`meta-builder.*`) and browser captures of the preview (`all-screens.*`, `mobile-offer.*`) |
| `design/flow001/flow.en.draft.json`, `flow.ur.draft.json` | Draft Flow JSON, as validated in Meta |
| `design/flow001/assets/` | Illustrative packet artwork: 5, 5 and 10 packets |
| `design/flow001/JOURNEYS.md` | 12 journeys and price matrix |
| `design/flow001/FLOWER_CATALOGUE.md` | Internal master list of 49 names with review flags |
| `docs/GFS_FLOW_001A_PRICE_AUDIT.md` | Price consistency audit |
| `design/flow001/core.cjs`, `build.cjs`, `test.cjs` | Rules and mock endpoint; `node design/flow001/build.cjs <node_modules>`; `node --test design/flow001/test.cjs` |

## 2. Live values and proposed values

Read from production D1 with `SELECT` only on 2026-12-29 (account `cb5066a6…` verified).

| Item | Live now | New design (owner-confirmed, not deployed) |
|---|---|---|
| Vegetable 5 packs | FREE | FREE |
| Flower 5 packs | no product | FREE |
| Mixed 10 packs | no product | Rs.250 |
| Fertilizer 25 g | Rs.250 | **Rs.350** |
| COD cash collection fee | Rs.125 | **Rs.100** |
| Delivery: Punjab / Sindh, KPK, Islamabad, AJK, GB / Balochistan | 250 / 300 / 350 | unchanged |
| JazzCash, Easypaisa | enabled, owner-verified | unchanged |
| Bank Transfer | disabled | hidden until re-verified and approved |

## 3. Screens

| # | Screen | Content | Button |
|---|---|---|---|
| 1 | Choose your seeds | Delivery range, COD fee and fertilizer price stated up front; 3 offers with picture; full vegetable and flower lists below | Continue |
| 2 | Fertilizer (optional) | No / Add (price shown); nothing preselected | Continue |
| 3 | Delivery province | 7 provinces, each with its fee | Continue |
| 4 | Delivery details | Name, mobile, address, nearby place, city; running total | Continue |
| 5 | Payment | Advance total (saving shown) / COD total (fee shown) | Continue |
| 6 | Advance payment | Advance only: enabled wallets, 30-minute COD note | Continue |
| 7 | Check your order | Every line, total, payment, address | Confirm order Rs.X / Confirm COD Rs.X |
| 8 | Your order | Reference and next steps | Done |

COD skips screen 6. The screen 7 button is the one explicit confirmation; for COD it names COD and the exact amount. No extra consent step or checkbox.

Account numbers and QR images are not in the Flow. They follow in chat through the existing verified delivery path (GFS-QR-DELIVERY-001).

## 4. Checked against Meta documentation (read 2026-12-29)

Sources: Flows [components](https://developers.facebook.com/docs/whatsapp/flows/reference/components), [Flow JSON](https://developers.facebook.com/docs/whatsapp/flows/reference/flowjson), [changelog](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelogs.md), [best practices](https://developers.facebook.com/docs/whatsapp/flows/guides/bestpractices), [endpoint guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/implementingyourflowendpoint).

| Point | Documented | Design |
|---|---|---|
| Version | Flow JSON 7.3 recommended; data API 4.0 recommended (the Flow JSON page still says 3.0) | 7.3 / 4.0, confirm in Flow Builder |
| Components per screen | 50 | 7 at most |
| Radio options | 1–20; title 30, description 300, metadata 20; image 100 KB | 7 at most; images under 25 KB |
| Footer label | 35 | checked for every journey |
| TextInput / TextArea label | 20 | checked |
| Routing model | forward routes, up to 10 branches; terminal screen needs a Footer | 8 branches; COD branch from screen 5 |
| Dynamic prices | need a data endpoint for live values | every amount comes from the endpoint; none fixed in the JSON |
| Conditional display | `visible`, routing by endpoint response | screen 6 and its note |
| Endpoint timeout | 10 seconds | plan below |

### Verified in Meta Flow Builder (2026-12-29)

Account checked first: business Garden Shop `568026370701542`, Coexistence WhatsApp account `2787084731522350`, number Connected, quality High, business verification Verified. Drafts `4846425032247873` (EN) and `1123988537364436` (UR): saved with **no validator errors**, all 8 screens rendered. Publish was not used; no endpoint or key was connected. The account shows "Missing valid payment method".

- Found and fixed: Meta cuts a radio description after three lines, so variety lists moved to text below the choices.
- `media-size: large` accepted.
- **Urdu:** letters join correctly and paragraphs align right. The layout is **not mirrored** and option labels stay left-aligned.

**Still unconfirmed:** appearance on a real handset; sending a Flow from the Coexistence number to a customer (Meta's coexistence page neither lists Flows as unsupported nor confirms them); the endpoint exchange (the Builder preview used example data).

## 5. The 12 journeys and price matrix

See `design/flow001/JOURNEYS.md`. Total = seeds + fertilizer + delivery + COD fee. Lowest Rs.250 (free offer, Punjab, advance). Highest Rs.1050 (mixed, fertilizer, Balochistan, COD).

## 6. Validation

| Input | Rule | On failure |
|---|---|---|
| Offer, fertilizer, province, payment | must be a listed, enabled id | same screen, message |
| Full name / address / nearby / city | 2–120 / 5–500 / 2–160 / 2–100 characters (as `FlowSubmission`) | same screen, field message |
| Mobile | `03XXXXXXXXX`, one optional hyphen (as production) | same screen; `+92` form is refused, as today |
| Wallet | enabled and verified only | refused |
| Amounts | server only; client values ignored | — |
| Price changed after screen 7 was shown | compare with the recorded quote | show the new total; create nothing |
| Flow token | signed, unexpired, bound to the sender | refused |
| Repeat confirm, back, reopen | one token, one order | stored result shown |
| Same household within 14 days | existing cooldown lock | screen 8 shows the existing order (backend work; not in the mock) |

## 7. Proposed order data mapping

| Flow value | Stored as |
|---|---|
| offer | `orders.offer_code`, `order_items`: `FREE_5_PACK_VEGETABLE_SEEDS` (exists), `FREE_5_PACK_FLOWER_SEEDS` and `MIXED_10_SEED_PACKS` (new) |
| offer price | `orders.seed_price` (0 or 250) |
| fertilizer | `fertilizer_selected`, `fertilizer_fee`, `order_items` |
| province, delivery | `orders.province`, `delivery_fee` |
| total before COD fee | `orders.total_payable`, `payments.expected_amount` |
| COD choice and fee | `cod_order_details` quoted fee and total, per order |
| name, address, nearby, city, mobile | `customers` delivery snapshot |
| sender | `trustedWaId` from the signed token, never a typed number |
| wallet | existing `selectPaymentMethod` |
| flow token | `order_requests.idempotency_key = META_FLOW:<token>` |
| number used | `order_channels` |
| quote shown, fallback note | `order_confirmation_intents`, note text hash |

## 8. Abandonment

| Where the customer stops | Handling |
|---|---|
| Never opens the Flow | nothing is sent; their next message offers it again |
| Closes on screens 1–6 | no order. Draft kept per token for 24 hours, then deleted. Next message reopens a fresh Flow |
| Closes on screen 7 | no order, nothing authorized |
| Closes after confirm, before Done | order exists once; chat shows its reference and next steps |
| COD confirmed | `COD_PENDING`, no reminder |
| Advance confirmed, unpaid | existing 30-minute lifecycle: reminders only where free; converts to COD only with the recorded authorization; otherwise operator review |
| Token expired | refused; a new Flow is sent on the next message |
| Endpoint down or Flow unsupported | existing chat checkout stays as the fallback |

No unsolicited, paid or outside-window message in any case.

## 9. Backend integration plan (after approval)

0. **Database.** The live tables reject any COD fee other than 125 (migrations 0039, 0050, 0061; settlement triggers 0071–0074). Rs.100 needs additive replacement tables and triggers.
1. **Offer-scoped pricing.** The fertilizer price and COD fee are single global settings shared with the live chat checkout. Changing them changes that checkout too. Add an additive, versioned price set for this Flow, or decide to change prices everywhere at once.
2. **COD Rs.100 needs code.** 125 is hard-coded: the API COD gate (`apps/api/src/index.ts`, requires `fee_pkr` 125), Admin COD settings (`apps/admin/src/index.ts`), COD sync fallback `total_payable+125` (`apps/admin/src/cod-sync.ts`), reminder eligibility (`payment-reminders-v2.ts`), cancellation wording, labels and tests. Settlement must read each order's quoted fee; existing Rs.125 orders must keep settling at 125.
3. **Catalog.** Two new products; approved assortments and pictures; Admin, packing and label wording for flower and mixed orders.
4. **Endpoint.** Reuse the existing decryption and signed token in `/webhooks/whatsapp/flows`; replace the old screen handler; add a short-lived draft store; answer well inside 10 seconds.
5. **One order engine** (GFS-WA-UNIFIED-ORDER-FLOW-001): create through `persistFlowSubmission` with the order-intent data, so holds, COD consent, reminders, receipts and TID verification stay the same.
6. **Completion.** Handle the `nfm_reply`, set the chat state, send account details and QR for advance orders under the free-messaging guard.
7. **Both numbers.** Publish the Flow and register the endpoint key for each WhatsApp account; verify coexistence support first.
8. **Release.** Flag off by default, additive migration, isolated QA, handset acceptance in both languages, exact approval. Freeze stays until then.

## 10. Owner decisions before implementation

1. **Scope of Rs.350 / Rs.100:** every checkout on one date, or this Flow only. See the price audit: Rs.100 needs database migrations and code, not only settings.
2. **Catalogue review:** flagged names and duplicates, the 'Marigold' mapping, Urdu spellings, and stock for the seasonal assortment.
3. **Pictures:** approve the illustrations or supply real photographs of the packets.
4. **Bank Transfer:** stays hidden unless the account is re-verified and you approve it.

## 11. What the tests prove

- `node --test design/flow001/test.cjs`: 13 of 13. Per language, 12 journeys × 7 provinces × each wallet (126 runs), limits, one order per token, refused input, changed price; parity; catalogue; generated files.
- Real Chrome: 252 click-through runs (both languages) at each of 1280×900, 390×844 and 360×640 mobile emulation: no console errors, broken images or horizontal overflow.
- Meta Flow Builder: JSON accepted and rendered.

Not proven: handset appearance, sending, the live endpoint, or any backend behaviour.
