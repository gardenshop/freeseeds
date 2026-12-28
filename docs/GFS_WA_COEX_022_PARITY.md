# GFS-WA-COEX-022: production flow parity (2026-12-28)

Verdict: **NO-GO** for launch. Synthetic parity passes; live acceptance is mostly not done.

## Baseline

- Live, unchanged: code `9f8ef60`, API `bdfd391b-421f-4ccb-a659-36aa669cb0d2`, Admin `c90a8ad6-e92d-4ef7-89e5-8ac656b594f0`, ledger 0076. Production was only read.
- Staging branch `codex/gfs-coex-staging` differs from `9f8ef60` in application code only by coexistence additions.

## Method

`node scripts/coex/flow-parity.mjs <live commit> --live <API version> --reference <sql> --r2 <dir>` runs the live code and the staging code on isolated in-memory copies with identical synthetic inputs (21 journeys, 232 steps, English and Urdu, mocked Meta). Reference SQL and media hold payment details and stay outside Git. Each step compares status, conversation state, outbound calls (full bytes), orders and audit actions.

Result: 299 production calls, 110,408 bytes, 1,160 comparisons; 925 byte-identical, 1,146 identical after replacing the two phone number ids; 14 differences.

## Difference register

| # | Difference | Count | Class | Status |
|---|---|---|---|---|
| D1 | COD button missing: COD settings were copied without their audit record | part of 111 | Defect (data) | Repaired; guarded by `parity-check.mjs` and `/__coex/health` |
| D2 | Staging flags off: COD fallback, payment recovery, fulfillment, tracking allocation, shipment notices; no cron | part of 111 | Defect (config) | Repaired |
| D3 | Receipt images could not be downloaded: outbound guard refused Meta's media host | found by the harness | Defect (code) | Repaired: GET on `lookaside.fbsbx.com` only; tests added |
| D4 | Random order references, non-numeric test media id | part of 111 | Harness artifact | Repaired |
| D5 | Staging logs `CAPI_DRY_RUN` after scheduled runs | 10 | Intended: conversion sending is off in staging | Open by design |
| D6 | First message that is not a start keyword and carries no ad source ("price?", "Assalam o alaikum"): production answers, staging stays silent | 4 | Intended safety exception: protects ordinary chats on a shared number | **Owner decision needed before launch** |

Unexplained differences: 0.

## Coexistence-only exceptions

- App and phone identity, echo sync, human takeover and pause/resume, test allowlist.
- Default-deny start gate (D6); CAPI off (D5); no templates; only the secondary number sends.
- Tester free allowance covers direct replies only, so reminders and notices need verified free-entry-point evidence.
- Article numbers allocated in staging are test data: never write one on a parcel.

## Staging Admin

`node scripts/coex/admin-staging.mjs <COD key file> <empty env file>`, then `http://127.0.0.1:8794`. Production Admin code, staging D1/R2/queue, local only. Checked: Orders, content and review pages load, no console errors, foreign origin refused. Not yet exercised: receipt approval and order operations (no staging order exists yet).

## C01-C20

Live and synthetic are separate. Source: the COEX-004 acceptance register (private).

| Gate | Live | Synthetic |
|---|---|---|
| C01 Business App stays connected | Partial: `is_on_biz_app=true`, `CLOUD_API` | - |
| C02 Chat history accessible | Pending | - |
| C03 Incoming on both | Partial: API side received; app side not checked | - |
| C04 API replies appear in app | Pending (replies were delivered and read) | - |
| C05 Manual replies reach customer | Pending | - |
| C06 Manual replies produce echoes | Pending | Pass (mock) |
| C07 Manual reply after 24 h | Pending | - |
| C08 After free window | Pending | - |
| C09 Manual messages have no API charge | Pending | - |
| C10 Manual replies do not extend API window | Pending | - |
| C11 Contacts accessible | Pending | Pass (never imported) |
| C12 Calls stay in app | Pending | - |
| C13 Web and companions | Pending | - |
| C14 Catalogue, status, labels, quick replies | Pending | - |
| C15 Takeover prevents bot replies | Pending | Pass (mock) |
| C16 Existing chats trigger no automation | Pending | Pass (mock) |
| C17 Receipts and media | Pending | Pass (mock, after D3) |
| C18 Production number unchanged | Pass | - |
| C19 No history import | Pending | Pass (mock) |
| C20 Restrictions documented | Pass (documentation) | - |

## Safety during live testing

Staging shows the real JazzCash and Easypaisa QR codes, as parity requires. The only protection against an accidental payment is that the sole allowlisted tester is told not to pay; it is procedural, not technical.

## Pricing (read 2026-12-28)

Meta's pricing page: 1,000 free delivered service messages per business phone number per month, charged from the 1,001st; click-to-WhatsApp free window up to 7 days. It does not cover Business App manual messages (C09 stays open). Staging meter for December: 0 cost.

## Rollback

Staging only: roll back to Worker version `21041a0c-dd97-4113-8310-a4c9dfb82482`, or set `COEX_ENABLED="false"`. Production is unaffected.
