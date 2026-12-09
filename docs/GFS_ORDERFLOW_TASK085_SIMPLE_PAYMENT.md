# Task085: simplified payment confirmation (GFS-SIMPLE-PAYMENT-001)

Status: candidate `1ac97f3` built and tested in V2; **not deployed**. Manifest `docs/release/GFS-V2-TASK085-simple-payment-candidate.manifest.json` (replaces live API `c0f335c9` unchanged, Admin `7a13c76f`, schema 0060). API bundle hash equals the live one (`4d9ef43d…`); Admin bundle `f4fb4521…`. Rollback: Admin `7a13c76f`. Approval of the exact commit is required.

## Before / after (synthetic)
- Before: TID field, evidence-reference field, verification checkbox, Save Reference, Confirm PAID, popups (5 inputs/actions).
- After: 1 editable field (TID), 1 primary action (Confirm Payment – Rs.X), secondary Request Reference. Order detail and `/payments/verify` use the same flow. Bulk "Mark selected paid" and the statement field are removed; `/verify-received` still accepts old callers, `statementRef` optional.
- Click count: enter TID + 1 click. Screens (private, `.audit-local/`): `task085-after-desktop.png`, `task085-after-mobile.png`.

## Backend
`POST /api/payments/:id/confirm {orderId, reference}`: CSRF/Access, COD rejected, TID validated, method and exact amount checked, same- and cross-method duplicates rejected and audited, then the existing guarded save and approve paths run with a generated attestation reference; supplemental audit row records the attestation. Repeat/concurrent clicks are idempotent. PAID/APPROVED, reminder cancellation and localized Payment Received notice (when eligible) come from the existing approval path.

## Verification
Full suite 875/875, tsc, eslint, npm audit 0. Browser (local synthetic runtime): one text input, no checkbox, prominent amount, mobile and desktop, error shown on failed confirm; only console error was the expected 404 from a synthetic missing payment. Local servers stopped.

## Historical payments
No automatic change. Affected orders (created before 2026-12-08, receipt in review, no TID) are reconciled only via the existing owner-selected Historical Orders protocol (HISTORICAL_OWNER_CONFIRMED, GFS-HISTORICAL-RECONCILIATION-001). A read-only cohort count against production was not run in this pass: **BLOCKED/NOT DONE**.

## Requirements
PASS: one field, one action, auto-display, backend guards, no migration, COD rejection, tests, docs. NOT DONE: production cohort count, live deployment (approval), live acceptance (needs a genuine payment).
