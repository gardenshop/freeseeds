# GFS-ORDERFLOW-TASK049 Image 1 Payment Choice

## Rendering Root Cause and Separate Release (2026-12-07)

- Confirmed source root cause: when COD was available, REVIEW confirmation went directly to `COD_CONFIRM`, bypassing `PAYMENT_CHOICE`. A COD-focused screenshot therefore could not establish what the customer saw immediately after Confirm Order. The prior trace interpretation below is historical and superseded.
- Isolated correction: create/recover the order once on Confirm Order, use its persisted canonical amount and authoritative reference, send localized Image1 and amount-bearing buttons, then accept Advance or COD choice. COD proceeds to a distinct explicit-consent prompt. Cancellation remains available before confirmation; existing order/financial guards are unchanged.
- Exact English contract: `Advance Payment: Rs.{advance_total}`, `Pay now and save Rs.125.`, `Cash on Delivery: Rs.{cod_total}`, `Pay upon delivery, including Rs.125 COD fee.` Buttons: `Pay Advance Rs.{advance_total}` and `Pay COD Rs.{cod_total}`. Urdu contract is separately handler-tested. All values come from the canonical quote and provider button limits fail closed.
- Rendering-only candidate is based on remote SHA `1b62805d40e568fc710e11edc4dae9d183ec0ec0`; it contains only API handler, synthetic handler tests and project records. It excludes migration0053 and all recipient-budget/order-hold work; schema remains0052. Owner authorized one API-only deployment after the exact artifact, account, active version/rollback, full affected tests, and production-config dry-run pass. No customer message or order is included in that authority.
- Isolated full regression:597 passed/1 skipped (52 files); guided handler123 passed/1 skipped; TypeScript build, lint, full and production dependency audits (0 vulnerabilities), diff check and production-config dry-run pass. The Windows schema0052 migration hash test now normalizes CRLF to LF before comparing the pinned repository bytes; no migration file changed.
- Wrangler4.149.0 dry-run module SHA-256: `BEB0B21C7D93543095F8287F86C7FE200DA9F690DB7B9DD258E35B455EE3A0D1`; production config SHA-256: `7443CB841A0004F89E7126036569E8CEC2D56DB326CDA7BB392EBFC95ACF79AF`; upload bundle 1414.50 KiB / gzip249.09 KiB. Protected Label Printer manifest:923/923 identical.
- Cloudflare identity was reverified as the registered Get Free Seeds account before deployment; Meta Business Suite was read-only verified against the registered Garden Shop business/WABA. API version `a0149cc8-51ba-4e83-897e-e8be297b580c` is active at100%, deployed with `--keep-vars --strict`, existing D1/R2/Queue/Cron, routes, URLs, secrets and vars preserved. Previous API `f3d9a475-df72-4c04-aaed-43e44cfc0826` remains available as the rollback target. Schema0052 unchanged; COD125, USD5 reactive warning-only configuration, CAPI OFF, test mode OFF and Recovery OFF preserved.
- This authorization covered deployment only, not customer-side messaging. No WhatsApp message/order/device capture was made after deployment; device acceptance is still unverified and READ status is not claimed as acceptance. No test budget/window, order, payment, fulfillment, settlement or migration was changed.
- Separate safeguard readiness: migration `0053_test_order_financial_fulfillment_hold.sql` SHA-256 `916D7571EA8EEA5810F628BDEB4F3BCAEC2520E7E7648F09045BE68607A4F2EC` is additive (3 defaulted columns, index, 9 database triggers; no historical backfill). The full `0001`–`0053` chain applied successfully to a new local-only synthetic D1 at `.task049-local-d1-test`; read-only schema verification confirmed markers0052/0053 and all9 triggers. Recipient-budget/order-hold focused regressions:214 passed/1 skipped. Schema0052 remains the live production schema. Registry backup evidence predates later Recovery payloads; a fresh encrypted canonical backup and restoration/integrity evidence are required before any production migration. No migration authorization is claimed or executed.
- Actual JazzCash/Easypaisa QR asset verification, end-to-end method switching/device rendering, live WhatsApp/Admin reference correlation, Urdu device confirmation, Bank Transfer recovery, and audited held-order cancellation remain unverified. A cached order-reference code risk was fixed to use the persisted summary; no live mismatch has been proven. S0–S9 completion percentages were not recalculated by this scoped release and remain unasserted.

## Fast Live Acceptance Follow-Up (2026-12-07)

- Chrome inventory was performed first. The available WhatsApp Web owner profile is historically recorded as not matching the approved tester; no customer chat was inspected for acceptance, no message was sent, and no order was created. No post-deploy visible WhatsApp payload is evidenced. Device acceptance remains blocked until the authorized tester/device can be safely used; READ/aggregate status is insufficient.
- Actual QR/beneficiary recovery remains blocked by historical evidence: payment methods were disabled with ownership flags unset; prior Bank Transfer QR did not match configured bank destination. Do not enable any destination. Fixed locally: if R2 custom metadata includes a payment method or SHA-256, it must agree with selected config; missing metadata is allowed only because approved D1 provenance and the full object-byte hash remain mandatory. Synthetic mismatches fail closed.
- Method switching regression now selects Easypaisa after pending JazzCash and proves the stale JazzCash outbox job becomes `QUARANTINED_PAYMENT_METHOD_SUPERSEDED` without a send. Full isolated suite599 passed/1 skipped; focused QR/method/confirmation tests181 passed/1 skipped; build/lint pass, audit remains0 vulnerabilities. The initial fail was an incorrect expected quarantine status and was corrected to the actual safe status.
- Rendering count reconciliation: clean schema0052 release baseline597/1 skipped plus two new QR/switch regressions equals599/1. The previous mixed-workspace611/1 included 12 separate safeguard tests that remain local/unreleased; focused safeguard suite214/1 and synthetic-D1 migration rehearsal passed, but production0053 was declined. No required rendering coverage was removed.
- QR follow-up commit `7fe46f846e3c0d3a446c9b8dec72a650a3e2eda0` is pushed and passed approval, but was not deployed: the required immediate `wrangler whoami` failed because the stored token expired and Cloudflare auth was unreachable. Stop until the owner reauthenticates the CLI as the registered GFS account; no dashboard/API workaround. No payment setting, QR asset, schema, test budget/window, held order, cancellation, payment or fulfillment changed. Latest remote branch SHA is `7fe46f846e3c0d3a446c9b8dec72a650a3e2eda0`.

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
