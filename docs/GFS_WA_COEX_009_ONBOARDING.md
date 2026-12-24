# GFS-WA-COEX-009 Approved Automated Onboarding (staging)

Date: 2026-12-24 PKT. Scope: the independent coexistence staging project only (app `1504680381861367`, Worker `getfreeseeds-api-coex`, secondary WABA `2787084731522350`). Production, active advertisements and the Task151 seven-day freeze were not touched. No credential, phone number or message body appears in this record.

## Gate results

| Gate | Result | Evidence |
|---|---|---|
| 1 Embedded Signup readiness | PASS (implementation) | Server-side completion `POST /coex/signup/complete` (state hash, 15 min TTL, single use; same-origin JSON only; code exchange; `debug_token` app/validity/scope/WABA check; AES-GCM token storage; phone id must equal the configured secondary id; `subscribed_apps`; contact then history sync, each once). Focused 20/20, full suite 112 files / 1488 tests, typecheck and lint clean. Staging D1 tables `coex_signup_state`, `coex_onboarding` applied (staging only). Deploy `1192b829-48be-4468-bcdf-b5d494f3dad1` (code `064a0ed`). Remote checks 10/10 isolation + 8/8 completion endpoint. |
| 2 App secret | PASS | Staging secret `META_APP_SECRET` set from the app dashboard after owner re-authentication; never printed. App token identity check returned the coexistence app. Signed-webhook checks PASS. |
| 3 Access token | PASS | System user "Coexistence Bot" `61598183572891` (Employee). Assets: only the coexistence app (partial: develop, insights, test) and only WABA `2787084731522350` (full; the only level that covers sending). Token: system-user type, coexistence app, no expiry, scopes `whatsapp_business_management`, `whatsapp_business_messaging` (+ default `public_profile`). `debug_token` valid; reads the secondary WABA; production WABA `2616648355452496` refused (HTTP 400). Stored as staging secret `META_ACCESS_TOKEN` and in owner-ACL private storage. Token history: the first token was lost from the clipboard before storage and was revoked; the second was stored, then its value appeared in a local page-snapshot file (never in chat, Git or logs), so under the snapshot rule the file was deleted and all Coexistence Bot tokens were revoked (Meta then reported it invalid). The third (current) token was generated with the same settings, validated, stored, and no saved snapshot contains a token. Remote checks 18/18 after storage. Lesson: never take a page snapshot while a token dialog is open; read only booleans/lengths by script. |
| 4 Test contacts | PASS | `COEX_TEST_CONTACTS` = the single registered approved tester, verified by one bounded read-only query of held test orders. No customer number used. |
| 5 Meta approval | PARTIAL | Privacy and data-deletion URLs on the staging host. App Published (no public messaging: `COEX_ENABLED` stays `false`). Business verification: Verified. Test API calls made 2026-12-24 for both permissions (read-only: WABA, phone numbers, templates, subscribed apps, business profile, phone health). No send. App Review not submitted: Meta can take up to 24 h to register test calls; submission needs owner consent and truthful recordings. |
| 6 Handset onboarding | BLOCKED (external) | Signup page and popup loaded with the correct app, configuration `1506968641582057` and `featureType whatsapp_business_app_onboarding`. After the owner continued, Meta showed "Garden Shop can't onboard customers right now" (session `01a2a8ca-dc33-76bd-abfc-4fc18ac110be`). No code issued, nothing stored. Requires Advanced Access / App Review for the Tech Provider. Phone health now: `is_on_biz_app=true`, `platform_type=CLOUD_API`, quality GREEN. |
| 7 Live tests C01-C20 | PENDING | Not run, never simulated. |

## Cleanup item

- A duplicate empty system user "CoexistenceStaging" `61598215401612` was created by a form that reported an error. It has no assets and no token. The UI offers no delete option; leave unused and remove when Meta offers removal.

## Next actions (in order)

1. After Meta registers the test calls, prepare the App Review submission (Advanced Access for both permissions) with truthful screen recordings; submit only with owner consent.
2. After approval, retry onboarding at `/coex/signup`; the Worker then runs the exchange, subscription and both syncs automatically within Meta's deadlines (history declined).
3. Run C01-C20 with real handset evidence.

## Rollback

`COEX_ENABLED="false"` (already), revoke the Coexistence Bot tokens, remove its assets, or delete the staging Worker and resources. Production is unaffected.
