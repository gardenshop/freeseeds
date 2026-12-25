# GFS-WA-COEX-011 Future Traffic Transition Plan (plan only)

Status: **plan, nothing authorized.** Owner decision 2026-12-25: after successful coexistence acceptance the future primary number is the secondary number (masked +92 312 ***3162); the production number (masked +92 304 ***9933) stays for existing customers and as backup. No advertisement change and no production traffic switch is authorized by this document. Each phase below needs its own exact owner approval.

## Entry conditions (all required before phase 1)

1. App Review approved (Advanced Access for `whatsapp_business_messaging` and `whatsapp_business_management`).
2. Embedded Signup coexistence onboarding of the secondary number completed (history declined), contact and state syncs accepted.
3. Live C01-C20 passed with the registered tester on a real handset; zero unexpected charges in Meta pricing analytics for the secondary number.
4. Integration branch built per GFS-COEX-ISOLATED-BRANCH-001 merge protocol: coexistence commits ported onto the then-current live commit, full regression, full QA for the new API hash, manifest, rollback plan, exact owner approval.

## Phase 1: shared backend, both numbers, no traffic change

- One API release serves both numbers with per-app webhook authentication (each app's own secret and verify token, GFS-COEX-TWO-APP-001), routing by phone number id and WABA id, separate credentials and an independent `COEX_ENABLED` flag and kill switch per number.
- Customer identity stays the WhatsApp id; a conversation is keyed by (business number, customer). Orders keep one order sequence and one D1, so Admin shows every order once with its business number as a column.
- Human ownership guard on: a staff reply from the Business app (echo) makes the chat human-owned; the bot never answers it until returned.
- Free-only policy unchanged on both numbers.

## Phase 2: new advertisements to the secondary number

- Only new ads, created with separate owner approval; active ads stay read-only (GFS-ADS-READONLY-001) and keep pointing at the production number until they end naturally.
- CAPI, attribution and free entry point evidence are recorded per business number; dataset unchanged (`GFS-CAPI-DATA-001`).

## Phase 3: existing conversations

- Existing customers stay on the production number; no bulk message, no migration notice, no template campaign (messaging rules).
- A returning customer who writes to the secondary number is recognised by WhatsApp id; an open order on the other number is shown, never duplicated.

## Duplicate order protection

- Before creating an order, check open orders for the same WhatsApp id across both numbers; if one exists, the customer continues it (status and payment options), no second order.
- Payment receipts and transaction ids stay globally unique across numbers (existing one-TID rule).
- Admin flags any customer with activity on both numbers in 24 hours.

## Rollback (each phase)

- Phase 1: `COEX_ENABLED="false"` for the secondary number (config-only), or deploy the previous API version; D1 never reversed.
- Phase 2: owner pauses the new ads in Ads Manager (owner action); production ads unaffected.
- Phase 3: nothing to roll back (no customer moved).
- The production number is never deregistered; it remains the backup sender throughout.

## Gates per phase

Regression and QA per GFS-QA-SCOPE-001, drift check, live acceptance with real evidence, zero unexpected charges, owner approval of the exact commit and phase.
