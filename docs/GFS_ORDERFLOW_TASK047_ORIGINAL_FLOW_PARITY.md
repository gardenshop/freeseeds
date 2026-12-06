# GFS-ORDERFLOW-TASK047 Original Flow Parity

## Historical Comparison

- Historical Worker `8e9c3192-7206-4342-ad54-b0730cbe6138` had `PAYMENT_CHOICE_RECOVERY_ENABLED=true`; current production now restores that flag without rolling back source, D1 or schema0052.
- Current payment handlers retain QR ownership/provenance checks, exact order amount checks, method-switch guards, receipt association and duplicate/unknown-acceptance protections.
- Bank Transfer remains disabled because canonical ownership/QR evidence is not verified. It was not enabled or fabricated.

## Live Evidence

- Existing held order remains `PAYMENT_PENDING`, selected method `EASYPAISA`, review `PENDING`; no payment, receipt, settlement, dispatch or second order occurred.
- JazzCash text instructions delivered for PKR250 with verified TILL and receipt-request wording.
- Easypaisa text instructions delivered for PKR250 with verified merchant TILL/QR wording and receipt-request wording.
- The held order's historical QR rows remain `SKIPPED` from the pre-reactive free-only path. WhatsApp Web showed no actual QR image for this held order after the safe retry attempts; no internal action ID was fabricated and no blind replay was performed.
- Canonical aggregate history contains QR `READ` rows for other payment instructions, but that is not positive QR evidence for this held order. Task047 QR acceptance remains BLOCKED for the held record.

## Release

- Final QR retry artifact SHA-256: `ebf3118df49e88cb396526976909049f319b54e8b20e225b6d49058c7575cfbb`.
- Production config SHA-256: `692242ee786fc9666c0136da9f4305814d3020365d7c65296f0bea58360d3660`.
- Final active API version: `61aefff0-d6cc-4967-acae-f20859900d2c`, 100%. Admin remains `4a1078fa-9bc9-451f-8dfc-ef5999bd4a86`.
- Full suite:603 passed/1 skipped; build, typecheck, lint, audit, dry-run and protected Label Printer923/923 passed.
- Reactive warning-only reservations remain application estimates; actual provider charges are unknown and not represented as zero.

## Remaining Acceptance

- JazzCash text: PASS.
- Easypaisa text: PASS.
- JazzCash/Easypaisa device QR image: BLOCKED for the held historical order; no safe active payment-choice control remains to request a fresh QR without replaying or creating another order.
- COD quote: PASS at PKR375 including COD125; final COD confirmation not performed.
- Advance: option displayed; payment not performed.
- Bank Transfer: BLOCKED pending verified ownership/QR evidence.
- English flow: live progression and payment text PASS through held order.
- Urdu flow: not run; separate test authorization/order would be required.

## Urdu Acceptance Follow-up (2026-12-06)

- A separate bounded Urdu journey was authorized and progressed through RTL welcome/content, Punjab/Rs250, synthetic name/address/nearby/city/contact inputs and a review summary. Urdu wording and RTL rendering were visible and delivered.
- The live pre-deploy confirmation response exposed a real defect: the published confirmation content contained review-only placeholders (`orderSummaryItems`, `deliveryFee`, `orderTotal`). The API guard was corrected to reject those placeholders for `CONFIRMATION` and use the verified localized fallback.
- Corrected API version `ef1d97b9-3d9d-4af2-bc2b-8c186c21322c` is deployed at100%; no new order, payment, settlement, dispatch or migration occurred. The old malformed confirmation was not replayed.
- Urdu test order creation remains held at the explicit confirmation boundary; no final order exists from this Urdu journey. The corrected confirmation will require a fresh authorized customer action if further live evidence is needed.
