# GFS-FLOW-003: production launch gate report (2026-12-29)

Result: **not launched.** Nothing was deployed, migrated, published or changed in production or in any ad.

## Stop condition: price conflict with the running ad

Read only, from Ads Manager and the public Ad Library (Library ID 30061906910067558, ad `GFS_NC001_VIDEO`, the one ad delivering at the time of the check):

| Item | Running ad | Approved for the Flow |
|---|---|---|
| Fertilizer 25g | Rs.250 | Rs.350 |
| COD fee | not stated in the primary text | Rs.100 |
| Delivery | Rs.250 / 300 / 350 | unchanged |

The task says to stop the affected rollout when prices cannot be coordinated without changing a protected ad. Price schedule V2 is global (both numbers, chat and Flow), and the Flow runs only with V2 active. So neither V2 nor the Flow may be switched on.

Owner options:

1. **Keep fertilizer at Rs.250 for this launch, with COD Rs.100 (recommended).** No ad is touched. Needs a changed price schedule, updated wording and tests; fertilizer moves to Rs.350 after the ad ends.
2. **Change the running ad to Rs.350 first.** Needs explicit authorization naming the ad and the change. An edit can send the ad back to review.
3. **Launch at Rs.350 only after the running ad ends.** No work on the ad; the launch waits.

## Gates

| Gate | Result | Evidence or what remains |
|---|---|---|
| Unit tests, design tests, typecheck, lint (`941d75b`) | PASS | 1560/1560, 14/14, clean |
| Runtime acceptance (`941d75b`) | PASS | 147/147, synthetic, local |
| Dependency audit, V2 dry run | PASS at `73e58e9` | repeat on the final commit |
| Live V1.1 code and tests on the upgraded schema | PASS at `73e58e9` | `scripts/verify-v1-on-v2-schema.mjs` |
| Live API source `b7d460e` on schema with 0080 and 0081 | PARTIAL | 1547/1549. The 2 failures are migration guards: two new migration files, and 0081 drops and recreates the trigger `historical_rcv_settlement_guard`. No behaviour test failed |
| Release keeps live code | PASS | `b7d460e` is an ancestor of the candidate |
| Production Coexistence number | PASS | Connected, quality High, same WhatsApp account as the draft Flows |
| Price coordination with ads | FAIL | above |
| Published chat wording states the new prices | FAIL | the registry still states the old fertilizer price and "مفت" |
| Full isolated QA on the final bundle | NOT RUN | the price decision changes the bundle hash |
| Recovery rehearsal for 0080 and 0081 | BLOCKED | owner passphrase |
| Flow endpoint deployed, private key set, public key registered | NOT DONE | nothing deployed |
| Meta validation and publishing of EN and UR Flows | NOT DONE | needs the endpoint |
| Real handset acceptance, both languages | NOT RUN | needs published or test Flows and the owner's handset; confirms Urdu layout |
| Billing warning ("Missing valid payment method") | NOTED | no billing added; delivery of a Flow message inside the free window is unproven until the handset test |
| Bank Transfer | OFF | recipient not re-verified |
| Monitoring | PARTIAL | `scripts/flow-monitor.sql` (read only, tested on an empty local schema). No Admin screen |
| Automatic routing fallback | PARTIAL | a refused Flow message falls back to the chat steps. There is no automatic rollback; rules.md forbids one |

## Release order once the price is decided

1. Make the price and wording change; full tests, then QA once on the final bundle.
2. Owner names the exact commit and bundle hashes. Recovery rehearsal. Fresh D1 Time Travel point.
3. Apply 0080 and 0081, then API and Admin with `--keep-vars --strict`, `NATIVE_FLOW_ENABLED=TESTER_ONLY`, Coexistence Flow IDs only (the original number gets none).
4. Set `FLOW_PRIVATE_KEY`, register the public key on the Coexistence number, set the Flow endpoint, publish both Flows.
5. Activate the price schedule together with the published wording. Handset acceptance in both languages.
6. Set `NATIVE_FLOW_ENABLED=true`. Run the monitoring queries once after the first orders.

## Rollback points (read 2026-12-29)

- API `65d4c7bb-b2a3-42ce-a23a-503310b28ff7`, Admin `353dac70-9ced-429d-8a21-db65c99568f2`, schema 0079.
- Flow off: `NATIVE_FLOW_ENABLED="false"`. Prices: `ACTIVATE V1` before deploying older Workers. Never reverse D1.
- Draft Flow IDs: EN `4846425032247873`, UR `1123988537364436`.

## Owner decision (2026-12-29): launch with the new prices

The ad will be updated; the launch uses fertilizer Rs.350 and COD fee Rs.100. V2 is not activated until the running ad states Rs.350. No agent edits the ad without an instruction naming it and the change.

Text to change in `GFS_NC001_VIDEO` (primary text): the fertilizer line from 250 to 350 روپے, and add the COD fee line `کیش آن ڈیلیوری فیس: 100 روپے (صرف کیش آن ڈیلیوری پر)`. Check the welcome message and video for the same amounts.

Isolated QA: database upgraded with 0080 and 0081, QA Worker version `d3a307da-5ef2-4840-b100-22e1310d7933`, code `c7a607c`. It covers the chat checkout on price schedule V1, not the native Flow. A first run was stopped and not counted: it reused synthetic numbers from an earlier run.

## Final decision (owner, 2026-12-29): Rs.350 standard, Rs.250 honoured for existing ads

Code `e3d694c`. Customers whose recorded first or latest ad click is from a listed ad are charged Rs.250 for fertilizer, in the Flow and in the chat checkout; everyone else pays Rs.350. Stored orders and quotes are unchanged. Unit tests 1565/1565, design 14/14, typecheck and lint clean.

Setting, written at release together with `ACTIVATE V2` (D1 `configuration`, key `pricing.honoured_fertilizer`), then read back:

```json
{"pricePkr":250,"ads":["120255790574680054","120256745562890054","120256760658530054","120256998650140054","120257005291920054"],"until":null}
```

The IDs are the ads with click-to-WhatsApp customers in the newest 3,000 touch records (read 2026-12-29). When an ad's text states Rs.350, set `until` to that time: clicks before it keep Rs.250. A new ad ID pays Rs.350 without any change.

Limits: a customer whose click Meta did not report (for example one who typed the number after seeing an ad) cannot be verified and pays Rs.350, shown before confirming. Only the first and latest clicks are kept.

## GFS-FLOW-FINAL-CLOSE: order form public on the second number (2026-12-30 00:29 PKT)

Live: API `55c8ba2e-ec39-4c34-9da4-4cc51c29224f` (commit `86e0403`, bundle SHA-256 starts `a27b91907d372a12741c`), Admin `e9d206d2-3f1c-4374-b494-81557b1e990a`, `NATIVE_FLOW_ENABLED=true`. Only the second number has Flow IDs: bilingual `1866200621184596`, EN `4846425032247873`, UR `1123988537364436`. The original number is unchanged. No migration.

Rollback: form to the tester only by `NATIVE_FLOW_ENABLED="TESTER_ONLY"` and a config-only deploy; previous versions `284e3faf` (same code, restricted), then `1ed2bcf2`. Never reverse D1. Time Travel point before the public switch: `000004a1-0000001e-00005150-630032270214a8cc88fa68d7bb37ab75`.

Fixed: START after a cancellation showed the old language buttons instead of the invitation (`66bd402`, with a regression test that fails without the fix).

Simulated on `66bd402` (same bundle as live): unit 1569/1569, runtime 147/147, isolated QA 137/137 (QA Worker `284c40f9`); unit 1569/1569 again on `86e0403`.

WhatsApp Web, approved tester, real messages: `66bd402` restricted build: invitation on START, English form, 10 mixed packs, fertilizer declined, Balochistan, Rs.600 advance by Easypaisa with instructions and QR, truthful CANCEL, START after cancel, flower offer with fertilizer to a Rs.700 COD summary then abandoned, repeat greeting inside 5 minutes not answered. Earlier build `c901bd4f`: Urdu form, all province rates, invalid phone, COD/advance totals, one recovery reply in 5 minutes, CANCEL. The owner's own Urdu COD order was on an earlier build.

Not tested on a handset: voice notes, receipt or transaction-ID upload, the Rs.250 honoured older-ad price (the tester has no ad click), English COD confirmation, Urdu on the final build. No payment or dispatch was made.

Test orders: `FS-FQFJ-EJ1W-WVTH` and `FS-NA5M-GG10-8V1R` cancelled through the customer path (audit kept, not classified as test); `FS-PKT2-9XZK-QDEF` (owner) is COD_PENDING, classified test with a hold: do not dispatch.

Monitoring: 00:30 to 00:38 PKT had no inbound message, so public customer traffic is not yet verified. Free-message meter at 00:36 PKT, second number: 135 service messages, 0 paid, cost 0 (local cap 900). Original number: 1001 free, 54 paid, cost 0.81 earlier in the month, so its monthly allowance stays blocked.
