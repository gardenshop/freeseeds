# GFS-ORDERFLOW-TASK049 Image 1 Payment Choice

## Approved Contract

- Immediately after explicit order confirmation, send one localized payment-choice message containing order reference, canonical Advance total, COD total, COD125 fee and savings.
- Buttons are dynamic and native: `Pay Advance Rs.{advance_total}` and `Pay COD Rs.{cod_total}` in English; localized Urdu equivalents. Button lengths are validated against the provider limit.
- Advance proceeds to available verified payment methods and their text/QR/receipt flow. COD proceeds to exact COD consent and `COD_PENDING`.
- Review confirmation, explicit order confirmation, payment selection, receipt/TID review and cancellation remain. No redundant consent was removed.
- COD is omitted from the message/buttons when COD admission is not active; Advance remains available.

## Release

- Artifact SHA-256: `87135a5584894867e69b80514efd626d429207616a4b67fa81c2877aa5be990e`.
- Config SHA-256: `692242ee786fc9666c0136da9f4305814d3020365d7c65296f0bea58360d3660`.
- Active API: `f3d9a475-df72-4c04-aaed-43e44cfc0826`, 100%.
- Admin: `4a1078fa-9bc9-451f-8dfc-ef5999bd4a86`.
- Schema0052, canonical D1, reactive warning-only policy, CAPI OFF, Recovery OFF, test mode OFF and Bank Transfer disabled state preserved.

## Verification

- Full suite:603 passed/1 skipped.
- Build, typecheck, lint, audit, dry-run and protected Label Printer923/923 passed.
- Synthetic dynamic totals covered Advance250/COD375, Advance500/COD625 and Advance600/COD725 through canonical arithmetic and button-length validation.
- No new order, payment, receipt, dispatch, QR replay or Admin mutation occurred during this deployment.

## Outstanding

- Positive device evidence for QR images remains blocked on the existing held-order record; text delivery is not QR acceptance.
- Bank Transfer remains blocked pending verified destination/ownership evidence.
- The held order remains protected; no final payment or settlement was made.
- WhatsApp/Admin reference parity and fresh Urdu confirmation device retest remain unresolved.

## Live Rendering Trace (2026-12-07)

- The 12:56 PKT interval occurred after Image1 API deployment `f3d9a475-df72-4c04-aaed-43e44cfc0826`. Aggregate D1 rows include a read `PAYMENT_CHOICE` outbound row and one `COD_ORDER_CONFIRMED` audit with payment review `COD_PENDING`.
- The screenshot showing COD-focused buttons is consistent with the required post-COD-consent branch, not evidence that the initial Image1 payment-choice renderer was bypassed. Raw action context is not emitted into the aggregate report; no code change or replay was made.
- Image1 remains covered by focused/full source tests; device-level dynamic-button evidence is not claimed from this trace alone.

## Final Live Rendering Trace (2026-12-07 13:06 PKT)

- Active API at the event was `f3d9a475-df72-4c04-aaed-43e44cfc0826`, deployed before the event. D1 recorded a read `PAYMENT_CHOICE` outbound row in the interval.
- The same interval recorded one `COD_ORDER_CONFIRMED` audit and payment review state `COD_PENDING`. The screenshot's `Confirm COD Order`/`Advance Payment` buttons are therefore the required post-COD-consent branch, not the initial Image1 payment-choice renderer.
- No CMS override, feature flag or legacy handler defect was proven. No code change, replay, order creation or billing change was made for this trace.
