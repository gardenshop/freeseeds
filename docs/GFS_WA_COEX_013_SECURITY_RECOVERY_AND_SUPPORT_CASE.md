# GFS-WA-COEX-013 Security Recovery and App Review Upload Support Case

Date: 2026-12-25 PKT. Scope: coexistence app `1504680381861367`, staging only. Production, active ads, production credentials and unrelated accounts untouched. No cookie, token, header or phone number in this record.

## 1. Security recovery (verified before App Review work resumed)

| Step | Result |
|---|---|
| Account Centre, Where you're logged in (before) | 3 sessions: this Windows PC, two Samsung Galaxy S9+ (Lahore, today 06:13 and 09:29). Notice "unrecognized logins" shown on the overview page. |
| Termination | Only the exposed Windows PC session ended, by logging out of this Chrome profile through the Facebook account menu (13:5x PKT). The two phone sessions were not touched. |
| Re-login | Owner logged in again (new session). |
| Verification (14:0x PKT) | Device list: this device (new session) plus the same two Samsung sessions; notice no longer shown. Owner confirmed both Samsung devices are theirs. |
| Records | `rules.md` (COEX-013 incident record), commit `fa8b4dd`. |

No cookie, token or authorization header was captured in any file, snapshot or log during recovery. Earlier exposure (network-request inspection) is recorded in COEX-012.

## 2. App Review state (14:0x PKT)

| Item | Previous (COEX-012) | Now |
|---|---|---|
| Submission `1504691331860272` | Not submitted | Not submitted |
| `whatsapp_business_management` test call | Completed | Completed |
| `whatsapp_business_messaging` test call | 0 of 1 | 0 of 1 (sandbox send HTTP 200 at 13:02; Meta says up to 24 h to appear) |
| `public_profile` | 0 | 0 (no API call required; agreement step only) |
| Screencast upload | refused | refused again after session recovery (one supported-interface retry by the owner, 14:0x) |

Official requirements checked: a separate clip per permission, showing the permission in use (Meta also expects the grant flow); high resolution recommended; no published size/format limit for the App Review recording field. Our files: MP4 (ISO base media), 88 KB to 524 KB, 1536x674 viewport capture, silent.

## 3. Sanitized upload error evidence

- Owner file selection by button and by drag-and-drop in two tabs and two sessions: no file name, preview or progress appears; Save does not retain a file.
- Page-level network trace (response body only, headers never recorded): the form's upload-destination call (`/business/async/destinationcmsid/`) answers `{"destinationcmsid":"0"}`; no upload request to any media host follows.
- Console: only `ErrorUtils ... Run.onLeave called unexpectedly. This is not supported in Comet!` plus two generic browser issues; no upload error is shown to the user.
- Browser: Google Chrome 159, Windows, no extensions involved in the owner's manual attempts; app role: administrator; business verified.
- Owner-requested agent attempt in the recovered session (14:1x PKT, supported file input, one try): same result (no file, preview or progress). Three independent attempts in the recovered session are now recorded.
- Retries stopped per instruction; none further until Meta responds.

## 4. Draft Meta Developer Support case (for the owner to submit)

Category: App Review / Tools. Title: "App Review screencast upload does nothing; destinationcmsid returns 0 (app 1504680381861367)".

> Our app "Get Free Seeds Coexistence" (app ID 1504680381861367, business Garden Shop, verified) has an App Review draft submission (ID 1504691331860272). In Allowed usage, for whatsapp_business_management and whatsapp_business_messaging, the "Upload file" and drag-and-drop controls accept no video: nothing appears and Save keeps no file. We tried a valid MP4 (under 1 MB) in Chrome 159 on Windows, in two tabs and after signing out and back in. The page asks /business/async/destinationcmsid/ for an upload destination and receives {"destinationcmsid":"0"}, then makes no upload request. The only console error is "Run.onLeave called unexpectedly. This is not supported in Comet!". The management test call shows Completed; the messaging test call shows 0 of 1 although we sent a successful message from the Meta test number (HTTP 200) about an hour earlier.
> Please enable or repair screencast uploads for this submission, or tell us a supported way to attach the recordings. We also request guidance on onboarding the already registered WhatsApp Business app number through Embedded Signup coexistence, which currently shows "Garden Shop can't onboard customers right now" before Advanced Access.
> Note: our demonstration used Meta's test number, whose display name is "Hoja Seeds", and is a sandbox demonstration only, not live coexistence.

## 5. Remaining gates

1. Meta registers the messaging test call (up to 24 h from 13:02 PKT, i.e. by about 13:00 PKT on 2026-12-26).
2. Owner submits the support case (or Meta enables uploads), then videos are attached.
3. Owner ticks the allowed-usage agreements and submits; Meta reviews.
4. After approval: Embedded Signup onboarding (history declined, handset conversations preserved), then live C01-C20.

## 6. Support case submitted (COEX-014, owner-approved)

- Channel: Meta Developer Support, Bug Tool (`developers.facebook.com/support/bugs/`). The "App Review & Compliance" ticket form was not usable: its only topics are "Data Handling Questions" and "App Re-review" (the latter only for a Meta-initiated re-review; answering Yes would have been untrue, so nothing was submitted there). The Bug Tool rejects the "App Review" product for general questions, so the product chosen was Developer Tools > App Dashboard > Access Verification (Tech Providers).
- Bug report **1193626810269452**, created 2026-12-25 14:11 PKT by the owner's account, status **Open**, type Platform Technical Integrations, business Garden Shop, affected app the coexistence app. Content: the three problems (screencast upload with `destinationcmsid` 0 and three unsuccessful attempts, messaging test call not counted, Embedded Signup restriction), requests (fix or an official alternative recording route, test-call confirmation, onboarding guidance) and the Hoja-name sandbox disclosure. No credential, cookie, token, phone number or customer data.
- Confidentiality: the report was created **Public** (the wizard's default; there is no later switch). Meta states that app IDs, API calls and access tokens are always kept private. The public text names the owner's profile, the app name and the app ID in the title; nothing else sensitive. Recordings were deliberately **not** attached (public report).
- Next: Meta replies appear on the report; recheck with the messaging test call after 13:00 PKT on 2026-12-26. No further upload retries until Meta's status or instructions change.
