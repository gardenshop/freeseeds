# GFS-WA-META-043 (2026-12-23)

Reuses META-042 evidence. Integrated candidate: branch `gfs-043-rc` = PR #52 (105c91c) + race fix (0cd0335) + META-042 docs (76a79c1) + audit fixes.

## Sender authorization result
- Owner authorized +1 555 897 9372 as sender with the condition "verify it is a Meta-provided QA resource and does not belong to Hoja or production".
- WhatsApp Manager (portfolio 568026370701542, WABA "Garden Shop") lists the number with display name "Hoja Seeds", status Connected, quality High, and the banner "Missing valid payment method: free tier conversations can only be initiated by your customers".
- The condition fails: the number is Hoja-branded and connected. No token was generated, nothing was sent, no recipient was registered. Handset QA stays BLOCKED until the owner supplies a clean sender (steps in the final report).
- The two owner-supplied recipient numbers (kept out of Git) stay test recipients only; their WhatsApp accounts are not migrated.

## WEBHOOK_500 (root cause found)
- The 500 body was `Error: Network connection lost` from miniflare `entry.worker.js`, not application code.
- The runtime harness keeps its local D1 SQLite in the OS temp folder. On this machine TEMP is on a 5400 rpm HDD (F:), so each webhook took 4-9 s and the local proxy dropped the connection at a varying step (10/11 to 18/19).
- With TEMP and TMP on the SSD (C:) the harness passed 120/120, twice on the RC and once after the dependency update. Run the harness with TEMP on an SSD.

## Dependency audit
- `npm audit fix` (no force) cleared semver and vite; hono pinned 4.13.16 -> 4.13.28 (patch, exact). `npm audit`: 0 vulnerabilities. Unit 1357/1357, build, lint and runtime 120/120 repeated after the change.

## QA credentials
- QA-only `QA_CONTROL_KEY` and `META_APP_SECRET` were regenerated and set with `wrangler secret put` on `getfreeseeds-api-qa` only (account cb5066a6...). They are stored outside Git in the owner's home folder. Production secrets untouched.
- The RC was deployed to the QA Worker only.

## Release gates
- Config parity: `PARITY_OK` for api (live version 2fcd99b4-e820-40fb-ad57-c351162f57a0) and admin (fafa2563-d755-41af-8190-6695f9b847f4). The API live version is the rollback target.
- Schema: no new migration in the RC; QA D1 reports no migrations to apply.
- Rollback: redeploy API version 2fcd99b4... (`wrangler rollback`); `capi.delivery` unchanged; never reverse D1.
- Production deploy: NOT done; needs owner approval.

## CAPI (read-only, 2026-12-23)
- LeadSubmitted SENT 34 (last send 2026-12-22T15:10:15Z). UNKNOWN_ACCEPTANCE: LeadSubmitted 2 (META_CAPI_NETWORK, META_CAPI_500 code 2), QualifiedLead 1 (META_CAPI_NETWORK). Outcome unknown, so never resent (Meta does not dedupe messaging events).
- Purchase FAILED 2: both `META_CAPI_DISABLED_UNTIL_CLEAN_EVENT_SOURCE` in October 2026 after 5 attempts; expired, never resent or redated.
- Legacy Lead QUARANTINED_CAPI_RELEASE_OFF 2971. Config: `capi.delivery` ON only; no `capi.phone_match`, no `capi.single_event`.
- No fresh eligible Purchase candidate. Ad attribution is not proven by API acceptance and was not measured separately.

## Meta error #1634013
- Still unverified. It appears in the owner's unpublished standalone editing session on the active ad. Reproducing or repairing it means working in the active ad's editor, which GFS-ADS-READONLY-001 forbids. Ads Manager still shows "Review and publish" for the owner's pending edit; it was not touched.

## META-044 closure (2026-12-23)
- QA E2E `scripts/qa/acceptance.mjs` against the QA Worker running this candidate: 139/139, no failures (about 45 minutes; each control call takes 0.5-0.9 s).
- QA webhook: callback `https://getfreeseeds-api-qa.get-free-seeds.workers.dev/webhooks/whatsapp` verified and saved in app 1719046063273181 with a fresh QA-only verify token (set on the QA Worker only, kept outside Git). GET challenge: right token 200, wrong token 403. Field `messages` subscribed. The dashboard "Send to My Server" sample was not sent.
- The app page states: unpublished apps receive only test webhooks sent from the dashboard; no real messages, including from admins, developers and testers, until the app is published.
- The +1 555 897 9372 number is Meta's single test number for the QA app (free for 90 days), in the "Garden Shop" WABA that shows 0 deliveries and $0.00, separate from the WABA with 15,036 deliveries. Its display name reads "Hoja Seeds", which could not be proven cosmetic. The Hoja-labelled WABA is not subscribed to the QA app.
- `scripts/qa/meta-test-transport.ts` forbids phone ID 856755960854355. Removing it was blocked as a guard change and was not made; it needs the owner's explicit confirmation.
- Real replies also need the QA app's access token and app secret on the QA Worker (set by the owner without showing them), the transport variables, a recipient allowlist hash, and recipient verification on the test number (OTP entered by the owner).

## META-045 sender isolation findings (2026-12-23, read-only, Meta Business Settings)
- Test sender phone ID 856755960854355 sits in WABA 1547337179939904, named "Garden Shop", owned by portfolio "Garden Shop", with no payment method and exactly one linked number. It is the QA app's single test number.
- The production WABA is 2616648355452496 ("Get Free Seeds", card on file). Three separate "Hoja Seeds" messaging accounts and a WhatsApp Business App exist in the portfolio; none is the test WABA.
- QA app 1719046063273181 has one assigned person and no connected assets; the separate "Hoja Lead Integration" app is not linked to the test WABA in anything visible.
- Verdict: no asset relationship to Hoja or production was found; "Hoja Seeds" is the number's display name. This cannot be proven by Meta's UI alone, so the QA-only allowlist change stays a proposal until the owner approves it. The proposal is kept outside Git for review.
- The dashboard "messages" sample was sent to the QA callback twice. Worker log tailing returned no output, so processing is NOT verified. The QA Worker holds a random app secret, so it would reject a dashboard-signed sample until the owner puts the real QA app secret on the QA Worker.
