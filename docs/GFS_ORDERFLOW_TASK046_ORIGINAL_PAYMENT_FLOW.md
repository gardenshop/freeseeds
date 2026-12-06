# GFS-ORDERFLOW-TASK046 Original Payment Flow

## Release

- Historical Worker `8e9c3192-7206-4342-ad54-b0730cbe6138` and current source were compared without rollback. The concrete customer-facing configuration delta was `PAYMENT_CHOICE_RECOVERY_ENABLED`: historical true, current false. The original flag was restored while preserving current callback/CAS/security code.
- Final payment-instruction corrective API version: `8aee3841-930c-4ea4-ae53-f1098ea8f16d`, 100%.
- Final artifact SHA-256: `43e523b874c021a03befb3f0d8a906a2df21c9397ce524b2691b408f3c3f1a23`.
- Production config SHA-256: `692242ee786fc9666c0136da9f4305814d3020365d7c65296f0bea58360d3660`.
- Admin remains `4a1078fa-9bc9-451f-8dfc-ef5999bd4a86`; schema0052, canonical D1, routes, CAPI OFF, Recovery OFF and test mode OFF remain unchanged.

## Billing Warning Policy

- `GFS-REACTIVE-RESPONSE-001` is warning-only at the proposed USD5 threshold. Estimated reservations no longer block otherwise eligible service-window replies. Duplicate retries and the same-event unknown-acceptance hold remain protected.
- Estimated reservations, actual provider-confirmed charges, verified nonbillable deliveries and unknown charges remain distinct. The application cannot guarantee account-wide spend against external senders.

## Live Held Order

- The existing approved WhatsApp journey created one authorized held test order before the final payment fix. It remains `PAYMENT_PENDING` with `EASYPAISA` selected and no payment/receipt/settlement.
- After the final payment fix, actual JazzCash instructions were delivered for PKR250 with verified TILL/instruction text and receipt-request wording.
- Actual Easypaisa instructions were delivered for PKR250 with verified merchant TILL/QR wording and receipt-request wording.
- No real payment, receipt upload, TID, payment approval, dispatch, fulfillment, COD confirmation or second order occurred.
- The live test order remains held and must not be packed, dispatched, settled or treated as a genuine customer order.

## Payment Method Status

| Method | Status | Evidence |
| --- | --- | --- |
| JazzCash | PASS | Actual delivered PKR250 instructions and receipt request. |
| Easypaisa | PASS | Actual delivered PKR250 merchant-TILL/QR instructions and receipt request. |
| Bank Transfer | BLOCKED | Canonical method disabled; ownership/QR evidence is not verified. It was not enabled or fabricated. |
| COD | PARTIAL | Actual PKR375 quote with COD125 was delivered; final COD confirmation was not performed. |
| Advance | PARTIAL | Advance option was displayed; no payment method confirmation or payment was performed. |

## Verification

- Full regression: 603 passed, 1 skipped.
- Build, typecheck, lint, audit, Worker dry-run and protected Label Printer 923/923 passed.
- Reactive reservations after the live test: 32 SENT (64 estimated cents) and one rejected pre-fix reservation (2 cents). No actual provider charge was asserted; unavailable charges remain unknown.
- No D1/order/payment mutation beyond the single previously authorized held test order and its method selection. No final confirmation or settlement was performed.

Task046 status: original guided/payment response path restored for verified JazzCash/Easypaisa instructions; Bank Transfer remains blocked pending ownership evidence; COD/Advance final payment acceptance remains intentionally incomplete.
