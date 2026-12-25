# GFS-WA-COEX-012 Token Remediation and Meta Test-Number Sandbox Demonstration

Date: 2026-12-25 PKT. Scope: coexistence app `1504680381861367` and Meta's test number only. **This is a sandbox demonstration, not successful live Coexistence.** The secondary number is still not coexistence-onboarded; C01-C20 not run. Production, active ads, production credentials and unrelated accounts untouched. No credential, phone number or message body of a customer in this record.

## Token remediation

| Time (PKT) | Token | Grant target | Action | Verified |
|---|---|---|---|---|
| 12:1x | API Setup user token #1 (COEX-011) | all WhatsApp accounts | business integration removed | 190/466, production refused |
| ~12:45 | user token #2 (appeared in an owner screenshot) | all WhatsApp accounts; production WABA readable (200) | `DELETE /me/permissions` from the page script | 190/466, production 401 |
| ~12:50 | user token #3 | all WhatsApp accounts | revoked the same way | 190/466, production 401 |
| ~12:55 | user token #4 | **only** WABA `1547337179939904` (test) | used for the demo, revoked 13:0x | test WABA 401 after revoke |

- Cause: the Login for Business dialog defaults to "Opted in to all current and future WhatsApp accounts"; a single-account grant needs "Opt in to current WhatsApp accounts only" **and** ticking only the one account in the list that follows.
- Token #4 checked by script (booleans only): valid, user token, coexistence app, one WhatsApp target = test WABA; production, secondary and Hoja WABAs 400; test WABA 200.
- The staging system-user token was re-verified after the revocations: valid, never expires, production WABA 400, secondary WABA subscribed apps only the coexistence app.
- No token was printed, snapshotted or stored. Page fields holding tokens or numbers were masked before any recording.

## Owner exception (2026-12-25)

Meta's test number (phone id `856755960854355`, WABA `1547337179939904`, labelled "Garden Shop" in the account list) has the approved display name **"Hoja Seeds"**. The owner chose to run the demo with that name visible as an explicit, one-time exception to the Hoja zero-connection rule. The name is disclosed in the App Review notes. No Hoja account, number or setting was used or changed; the real Hoja WABAs refused the token.

## Demonstration (genuine, sandbox)

- Tester identity: the API Setup recipient matched the registered tester by SHA-256 comparison (no number shown).
- Incoming: the tester sent a message to the test number at 12:59 PKT (owner device screenshot). Meta's webhook for it reached staging and was refused (staging accepts only the secondary number's id); nothing was stored.
- Reply: `POST /856755960854355/messages`, free-form text, HTTP 200, message id received, 13:02 PKT; shown delivered in the tester's WhatsApp at 13:02 (owner device screenshot). One free test-number message; no other recipient; no paid message.
- Management (read-only): test WABA info, phone numbers (1), message templates (0), subscribed apps (the coexistence app); all HTTP 200; no change.
- Recordings (private, `.audit-local/coex012/`, never in Git): `coex012-messaging-sandbox-browser.mp4`, `coex012-management-sandbox-browser.mp4`, each with an on-screen banner "SANDBOX DEMONSTRATION ... Not live Coexistence". The owner's handset recording is needed for the upload.

## App Review

- Submission `1504691331860272`: **Not submitted**.
- Testing page 13:0x PKT: management Completed; messaging 0 of 1 (Meta: counts can take up to 24 h; calls made 12:xx-13:02 with the coexistence app's token on the test number and earlier on the secondary number).
- Remaining: messaging test call registered; screencasts uploaded with the sandbox and Hoja-name disclosure; owner's allowed-usage agreement and Submit.

## Screencast upload attempt (13:2x-13:5x PKT)

- Videos prepared (private, `.audit-local/coex012/`): messaging `coex012-messaging-app-review.mp4` (41 s: title cards, the browser API reply, the tester's chat pane showing the reply at 13:02; chat list hidden) and management `coex012-management-sandbox-browser.mp4`. All valid MP4 (ISO base media).
- The App Review form accepts one video per permission. Automated file selection and three owner attempts (button and drag-and-drop, fresh tab) did not upload. Meta's upload-destination call answered `{"destinationcmsid":"0"}` each time (no destination issued), so the upload is refused server-side; nothing was saved to the submission.
- Status: submission `1504691331860272` still **Not submitted**; messaging test call 0 of 1.

## Incident: session cookies in tool output

- 13:5x PKT: a DevTools network-request inspection, intended to save only the response body to a file, also printed the request headers in the agent session, including the owner's Facebook session cookies. They were not written to Git, documents or logs in the repository; both saved files were deleted. Under the secrets rule the session is treated as compromised; ending it (Facebook Settings, Where you're logged in) is the owner's decision because it signs out the operator browser session.
- Protocol: never call network-request inspection on an authenticated Meta page; use page-level `fetch` results reduced to booleans instead.
