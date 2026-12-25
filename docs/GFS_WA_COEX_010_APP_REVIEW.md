# GFS-WA-COEX-010 Meta App Review and Live Acceptance (staging)

Date: 2026-12-25 PKT. Scope: coexistence staging only (app `1504680381861367`, Worker `getfreeseeds-api-coex`, WABA `2787084731522350`). Production, active ads and the Task151 freeze untouched. No credential, phone number or message body in this record.

## Baseline verified

- Cloudflare: owner login on account `cb5066a6...`; staging version before this task `f39bee58` (code of `1192b829` plus secret-change versions only).
- Git: `codex/gfs-coex-staging` at `78b93ee`, equal to GitHub, clean.
- Active token: system user, coexistence app, never expires, `whatsapp_business_management`, `whatsapp_business_messaging` (+ default `public_profile`); production WABA refused (HTTP 400). Revoked COEX-009 token reported invalid.
- Leak scan (case-sensitive, token-shaped strings and the exact active token) over the repository, its history, release archives and the session scratchpad: none. The first case-insensitive scan matched base64 font data only.
- Chrome DevTools MCP: session start timed out once; diagnosed (server answers in 1.8 s, sees Chrome), the owner reconnected it.

## App Review (submission draft `1504691331860272`)

| Item | State |
|---|---|
| Status | **Not submitted** (draft; not under Meta review) |
| Business verification | Verified (Garden Shop) |
| Test calls | management: Completed; messaging: 0 of 1 at check time. A no-send call (upload, read, delete of a synthetic 1-pixel media file on the secondary number) and `GET /me` were made 2026-12-25; Meta registers them within 24 h. |
| App settings | Icon (existing Get Free Seeds logo, upscaled, white background), category Business and pages, Website platform, Site URL `/coex/signup` (the site root returns 404). |
| Allowed usage | Truthful descriptions saved for both WhatsApp permissions (only implemented behaviour). Screencasts not yet uploaded. Allowed-usage agreement checkboxes left for the owner. |
| Data handling | Owner answers 2026-12-25: processor Cloudflare, Inc. (IT solutions and cloud processing; country United States of America), responsible entity Garden Shop (Pakistan), no national-security disclosures in 12 months, policies: legality review, challenge unlawful requests, data minimisation. |
| Reviewer instructions | Saved: test steps for `/coex/signup`, server-side checks, customer-initiated messaging only, Facebook Login (Login for Business for Embedded Signup only) = Yes. |

## Direct path (owner decision 2026-12-25)

- Repair: staging now drops, before the production handler, any webhook payload naming a person outside the test allowlist (senders, contacts, status recipients, staff echoes, synced contacts; `coexPartyRefusal`). Tests 6 new; full suite 112 files / 1494 tests; typecheck and lint clean. Commit `3c2b173`, staging version `458d62bc-3537-4909-a423-1b43d5b65f53`. Remote checks 10/10 isolation, 8/8 completion, 1/1 signed outsider dropped (200 `COEX_PARTY_NOT_ALLOWLISTED`).
- The coexistence app was subscribed to WABA `2787084731522350` (verified by ID first). Subscribed apps now: only `1504680381861367`.
- Contact sync `POST /<secondary>/smb_app_data` returned 131000 subcode 10: "only available to WhatsApp Business App phone numbers onboarded on to WhatsApp Business Platform". Phone status reads `is_on_biz_app=true`, `platform_type=CLOUD_API`, `status=CONNECTED`, but coexistence onboarding is not complete. It can be completed only through Embedded Signup, which Meta blocks until Advanced Access is approved.

## Blockers

1. External: Embedded Signup (coexistence onboarding) needs Advanced Access, which needs App Review with genuine end-to-end screencasts.
2. Owner policy: staging replies are free-only (`WHATSAPP_REACTIVE_RESPONSE_ENABLED=false`); without a free entry point a tester reply is blocked. Using the monthly free service tier for the tester needs an owner decision (GFS-CSW-BILLING-POLICY-001).

## C01-C20

Not run, never simulated.
