# GFS-WA-COEX-011 App Review and Future Primary Number (staging)

Date: 2026-12-25 PKT. Scope: coexistence staging only (app `1504680381861367`, Worker `getfreeseeds-api-coex`, WABA `2787084731522350`). Production, active ads and the Task151 freeze untouched. No credential, phone number or message body in this record.

## Owner decisions (2026-12-25)

- After successful coexistence acceptance the **future primary number is the secondary number** (masked +92 312 ***3162). The production number (masked +92 304 ***9933) stays for existing customers and as backup. No ad change and no production traffic switch is authorized now; see `docs/GFS_WA_COEX_011_TRAFFIC_TRANSITION_PLAN.md` (plan only).
- The secondary number's **free monthly service allowance may carry replies to the registered tester only**, with a hard no-paid policy.
- Non-test customer messages stay discarded before storage (party filter, GFS-COEX-PARTY-FILTER-001) until commercial acceptance and owner approval.

## Messaging test call (App Review)

Testing page at 12:28 PKT: `whatsapp_business_messaging` 0 of 1, `whatsapp_business_management` Completed, `public_profile` 0. Meta states test data can take up to 24 hours to appear; the COEX-010 no-send messaging calls (media upload, read, delete on the secondary number) are inside that window. Not polled repeatedly.

## Security incident and remediation

- 12:1x PKT: "Generate access token" on the app's API Setup page opened a Facebook Login for Business dialog whose default was "all current and future WhatsApp accounts". The connection completed before it could be narrowed. The resulting short-lived user token (about 1.5 h) for the coexistence app had no target restriction, so it could have reached the production WABA. It lived only in the API Setup page; it was never snapshotted, printed or stored.
- Use: one in-page send attempt of the `hello_world` template from the Meta test number; refused 404 / 132001 (template not present). Nothing was sent.
- Remediation 12:2x PKT: the "Get Free Seeds Coexistence" business integration was removed from the owner's Facebook profile (active integrations 5 → 4; the production "Get Free Seeds" integration untouched). Verified: the page token now fails `GET /me` with 190 / 466 (session invalidated) and is refused on the production WABA; the staging system-user token is still valid (system user, coexistence app, never expires, `whatsapp_business_management`, `whatsapp_business_messaging`, `public_profile`), still refused on the production WABA (HTTP 400), and the secondary WABA's subscribed apps are still only the coexistence app.
- Protocol: never press "Generate access token" on the API Setup page; when any Login for Business dialog is unavoidable, the owner selects only the named account before continuing.

## Repair: tester-only free monthly allowance (GFS-COEX-FREE-TIER-001)

- `packages/core/src/coex-tester-free-tier.ts`; hook in `evaluateStoredFreeWhatsAppOutbound` (option `allowTesterFreeTier`), passed only by direct replies (non-proactive) and payment parts in `apps/api/src/index.ts`. Held replies, reminders, shipment notices, fulfilment, Admin and watchdog never pass it. The policy is configured only by `scripts/coex/api-coex.ts`; the production Worker never configures it, so its behaviour is unchanged.
- A reply is allowed only when every check passes: recipient is a configured tester; the only gap is missing free-billing proof (opt-out, block, closed window, charge pause still deny); service window open with 1 minute margin; not within 14 h of a month boundary; Meta pricing analytics for the secondary number fresh (≤ 60 min), same month, **zero paid volume and zero cost**; metered free volume plus local reservations ≤ 900; atomic local monthly reservation ≤ cap (50, maximum 200). A billable delivery still sets the `WABA_GLOBAL` pause, which denies this basis.
- Meter: `scripts/coex/free-tier-meter.ts`, refreshed before tester webhooks (at most every 30 min; failed reads retried after 5 min and stored as errors, which deny). Meta answers a number without usage with the account id alone; that counts as zero only when the id equals the configured WABA.
- Isolation: enabling it requires `COEX_WABA_ID` (production id refused), a cap 1-200 and the business number; otherwise the Worker refuses to serve.
- Tests: 12 new (`tests/coex-tester-free-tier.test.ts`); `tests/ads-readonly.test.ts` reviewed caller list extended (pricing analytics GET only). Full suite 113 files / 1506 tests PASS; typecheck and lint clean.
- Commits `0a0b92a`, `3cc5537` (meter route), `3ca484d` (zero-usage answer). Staging versions `ae4e2f88`, `f4ded611`, then live `a89e70a3-29df-43f5-a8ce-d4adc7c3f928`; each deployed from a clean archive under `F:\GFS-Releases` after `wrangler whoami` showed the owner login on `cb5066a6...`.
- Remote verification on `a89e70a3`: isolation 10/10, completion 8/8, outsider drop 1/1; `/__coex/health` reports `testerFreeTier: true`, `enabled: false`; key-guarded meter (403 without key) read Meta: month 2026-12, free 0, paid 0, cost 0.

## App Review status

- Submission `1504691331860272`: **Not submitted** (draft). Descriptions, data handling and reviewer instructions saved (COEX-010). Missing: screencasts for both permissions, the messaging test call being counted, the owner's allowed-usage agreement and Submit.
- Genuine recording options: live onboarding is blocked by Meta ("Garden Shop can't onboard customers right now"). The Meta test number (phone id `856755960854355`, test WABA `1547337179939904`, free for 90 days) could carry a real demo only if staging accepts that number's webhooks (its isolation guard refuses any other phone id today) and the tester is verified as a test recipient by a code sent to the handset. Owner decision required; no footage was made or fabricated.

## C01-C20

Not run, never simulated. Blocked by coexistence onboarding (Embedded Signup needs Advanced Access).
