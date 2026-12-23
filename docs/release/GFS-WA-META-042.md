# GFS-WA-META-042 findings (2026-12-23)

Read-only investigation. No ad, Pixel, dataset, permission, draft or setting was changed; no message was sent.

## 1. Meta error #1634013 and the existing ad

- Campaign id `120255790574660054` is the campaign, not the ad. The ad is `Free Seeds 21-10-2026` (`120255790574680054`). Briefs should say which object an id names.
- Ad set result: Messaging conversations started (5,721 results, 7-day click / 1-day view). It is a click-to-WhatsApp campaign.
- The ad's Tracking section already shows dataset **Get Free Seeds Event Data `1618774386685895`** (the ad account default). Nothing needs connecting to report to the working dataset.
- The error appears in the standalone editor in a session marked **Unpublished edits** on the active ad ("Review 1 error", at publish validation). That session was not touched, discarded or retried.
- Meta publishes no documentation for #1634013, so the cause is UNVERIFIED. Candidates, none proven: a draft edit or duplicate of a live messaging-optimised ad rejected at validation. Proving one needs a write attempt, which GFS-ADS-READONLY-001 forbids.
- Pixel `5884814618202496` ("Get Free Seeds"): no events in the last 28 days, no integrations, no websites, no WhatsApp account. Dataset `1618774386685895`: Conversions API integration, WhatsApp Business account `2616648355452496`, LeadSubmitted 34 total (last 2026-12-22 15:10Z).
- Account-level association is not needed for reporting: the ad already reports against `1618774386685895`. Do not reassign it to Pixel 5884.
- Proposed, needs owner approval, not done: leave the ad alone. If a Pixel is wanted later, create a new campaign and pick the dataset at creation.

## 2. QA sender

- App `1719046063273181` (Free Seeds QA, unpublished) is offered only the Meta test sender `+1 555 897 9372` (phone id `856755960854355`, messaging account `1547337179939904`), which is on the prohibited list. No token was generated and nothing was sent.
- Meta's page says test numbers send free for 90 days, but the only one offered is the prohibited one. A clean sender needs a number the owner registers in a new QA WABA (owner enters the OTP) or a separate business portfolio, which the identity rules forbid. Owner decision required. Handset testing: NOT TESTED.
- The owner's designated tester number is not registered as a recipient. Registering it needs a WhatsApp OTP to that handset, entered by the owner.

## 3. Button-tap race

Fixed on branch `gfs-042-button-race` (commit 0cd0335), separate from PR #52. Full unit suite 1357/1357 with no expected failure; build and lint clean. Local runtime harness: see section 5.

## 4. CAPI and COD (production D1, read-only aggregate SELECTs, 2026-12-23)

| event | status | count |
|---|---|---|
| LeadSubmitted | SENT | 34 (matches Events Manager) |
| LeadSubmitted | UNKNOWN_ACCEPTANCE | 2 (quarantined, never resend) |
| QualifiedLead | UNKNOWN_ACCEPTANCE | 1 (quarantined) |
| Purchase | FAILED | 2 (the two expired orders; never redate or resend) |
| Lead (legacy) | QUARANTINED_CAPI_RELEASE_OFF | 2,965 |

- `capi.delivery` = ON; `capi.phone_match` and `capi.single_event` are not set.
- Fresh Purchase candidates: none. The recent approved advance orders (2026-12-20, 12-21) are website orders with no WhatsApp identity or ad click; they belong to the website dataset. Last settled COD was 2026-12-15.
- COD sync task: last run 2026-12-22 18:00Z OK, 0 uploaded, 0 settled, 384 duplicates guarded; next 2026-12-23 18:00Z.

## 5. Regression

- Unit 1357/1357, `tsc` build and `eslint` clean.
- `npm audit`: 3 dev-tooling advisories (hono, semver, vite) unchanged from the base commit; not fixed here (no `--force`).
- `npm run test:runtime` on this Windows machine stops partway with `WEBHOOK_500` (10/11 to 16/17, varying). The base commit `105c91c` fails identically, each webhook takes about 4.5 s, and the harness logs hold no server exception: environmental, not a regression, not a pass. It needs a rerun on the machine that produced 120/120.
- The 139-check QA E2E needs the QA secrets file kept outside Git; not run.
