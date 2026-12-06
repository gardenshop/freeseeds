# GFS-REACTIVE-RESPONSE-001

## Policy

This policy supersedes conflicting free-only blocking rules only for genuine customer-initiated replies inside a verified Meta 24-hour customer-service window. It does not authorize unsolicited first messages, proactive marketing, templates outside approval, Meta Business Agent, CAPI, or messages outside the service window.

- Direct, returning, referral and CTWA customers may receive normal guided order-flow replies inside the verified service window.
- Verified FEP evidence remains preferred and is treated as free when its existing evidence rules pass.
- Unknown monthly free allowance alone does not block a service-window reply when this policy's explicit budget is enabled and a reservation succeeds.
- `WHATSAPP_REACTIVE_RESPONSE_ENABLED` defaults false. Activation requires an immutable `WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID`, an owner-authorized ceiling, and a conservative maximum per-send reservation.
- The proposed initial ceiling is USD 5.00, represented as `WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS=500`. The reviewed synthetic configuration uses `WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS=2` per reply until the applicable current Meta rate is independently confirmed. No rate or account-wide guarantee is claimed here because the official pricing surface was unavailable during this run.
- D1 reservations use `WHATSAPP_REACTIVE_RESERVATION` rows with the immutable budget ID and inbound event ID. Reservations are atomic, duplicate-safe, single-in-flight, and count toward the hard ceiling before provider send.
- Provider acceptance is settled as `SENT`; definitive rejection is `REJECTED`; unknown acceptance is held as `UNKNOWN_ACCEPTANCE` and blocks later reactive sends until independently resolved.
- The application ceiling controls only sends made through this application. It cannot guarantee account-wide spending against other senders or external Meta activity.

## Scope

- Normal guided progression remains `WELCOME -> LANGUAGE -> OFFER/FERTILIZER -> PROVINCE -> DELIVERY -> REVIEW -> PAYMENT -> ADVANCE/COD`.
- Existing EN/UR, payment, COD125, deadline, prompt, duplicate, CAS, FEP and no-order-fabrication protections remain active.
- No final test order confirmation is allowed under this policy without separate authorization.
- Production activation requires a separate narrow deployment and spending authorization naming the exact artifact, budget ID, ceiling, maximum reservation and environment values.
