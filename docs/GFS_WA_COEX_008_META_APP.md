# GFS-WA-COEX-008: Get Free Seeds Coexistence Meta app

Status 2026-12-24 (PKT). Staging only. Production was not touched by COEX-008. Live baseline moved during this task through the separate Task149-150 release: API `bdfd391b` (code `9f8ef60`, live 2026-12-24 19:41 PKT), Admin `c90a8ad6`, ledger 0076, Task151 seven-day freeze to 2026-12-31 19:41 PKT. The coexistence candidate is still built on `34dad17`; any future integration candidate must be rebased onto the then-live commit (section 7).

Evidence types used in this document:
- **LIVE:** observed in the Meta dashboard or against the deployed staging Worker.
- **MOCK:** synthetic tests.
- **PENDING:** not yet demonstrated.

## 1. App

| Item | Value | Evidence |
|---|---|---|
| Name | Get Free Seeds Coexistence | LIVE |
| App id | 1504680381861367 | LIVE |
| Portfolio | Garden Shop 568026370701542, business verification complete | LIVE |
| Created by | registered owner session (identity checked before creation; password re-entered by the owner) | LIVE |
| Use case | Connect with customers through WhatsApp | LIVE |
| Publish status | Unpublished | LIVE |
| Permissions | whatsapp_business_messaging and whatsapp_business_management, Standard access ("Ready for testing") | LIVE |
| Tech Provider | declared by the owner 2026-12-24 | LIVE |
| Advanced Access / App Review | not requested | PENDING |
| Existing app 2354726831735899 | not opened for editing, unchanged | LIVE |

## 2. Staging webhook

- Callback: `https://getfreeseeds-api-coex.get-free-seeds.workers.dev/webhooks/whatsapp`. Meta "Verify and save" succeeded (LIVE).
- The verify token went from owner-ACL storage to the field through the clipboard. It was never printed, and the clipboard was cleared afterwards.
- Subscribed fields (v27.0): `account_update`, `history`, `messages`, `smb_app_state_sync`, `smb_message_echoes`. Every other field is unsubscribed (LIVE, read back).
- `history` is received only so that a decline is recorded. Import is disabled in code (`mayImportHistory` is always false).
- While the app is unpublished, Meta sends only dashboard test webhooks, so no production data arrives.
- POST signature validation uses `META_APP_SECRET` (HMAC-SHA256 of `X-Hub-Signature-256`). Earlier remote checks: unsigned → 403, wrong signature → 403, valid signature → 200 (LIVE, using a synthetic secret). The new app's real secret is not set yet (owner gate, section 5).

## 3. Gates (previous → current)

| Gate | COEX-006 | COEX-008 |
|---|---|---|
| Separate coexistence app | not created | **created** (LIVE) |
| Staging webhook verified by Meta | n/a | **PASS** (LIVE) |
| Field subscriptions limited to coexistence | n/a | **PASS** (LIVE) |
| Independent app secret and token on staging | synthetic | PENDING (owner `wrangler secret put`) |
| Tech Provider | not possible on old app | **declared** (owner, LIVE) |
| Advanced Access / App Review | n/a | PENDING (needs Tech Provider and owner consent) |
| Embedded Signup configuration | prepared in code | **created** `1506968641582057`; signup page `/coex/signup` live on staging `f80ad3a1`; Login settings and domain set (LIVE). Handset run PENDING |
| Secondary number registration type | Business app (COEX-003) | unchanged; re-check at onboarding (error 3441030 = already on Cloud API) |
| Pakistan eligibility | third-party list only | PENDING (Meta returns 3441042 if the region is unsupported; only a real onboarding attempt decides) |
| Pakistan service rate | USD 0.015 after 1,000 free (GFS-TASK123) | unchanged; no paid message authorized |
| Handset onboarding, history declined | PENDING | PENDING (owner QR scan and confirmation) |
| C01-C20 live acceptance | PENDING | PENDING (no mock counted) |
| `COEX_ENABLED` | false | false |

## 4. App Review preparation (truthful; implemented functionality only)

These requests are submitted only after the Tech Provider declaration, and only with the owner's consent.

**whatsapp_business_messaging (Advanced).** Use: Garden Shop answers customers who message its own coexistence number. The order bot replies inside the customer service window. When a staff member replies from the WhatsApp Business app, the bot stops for that chat until staff return it to the bot. No marketing, no templates, no messages to people who have not written first.
- Screen recording 1: a customer message arrives, the bot reply appears on the handset, then a staff reply from the Business app makes the bot go silent (shown in the staging control `/__coex/state`), then return-to-bot resumes replies.

**whatsapp_business_management (Advanced).** Use: read the business's own WABA and phone number, and manage webhook subscriptions for coexistence onboarding through Embedded Signup with `featureType: whatsapp_business_app_onboarding`. History sharing is declined.
- Screen recording 2: Embedded Signup with "connect existing WhatsApp Business app number", the QR scan, history declined, then the phone number listed in the WABA.

**Data handling answers.**
- Data: message content, sender WhatsApp id and order details, processed only to fulfil the customer's own order.
- Storage: Cloudflare D1/R2, owner account.
- Never sold or shared.
- No ads data use.
- Retention follows the existing order records.
- Deletion on request through the owner.
- No history import.

Recordings must be captured from the real staging flow after the live gates pass. Nothing is staged or simulated for review.

## 5. Owner gates (exact steps)

1. **Tech Provider declaration (irreversible).** Dashboard of app 1504680381861367 → "Become a Tech Provider" → "Yes, I'm a Tech Provider". Only the owner decides this.
2. **App secret to staging.** App settings → Basic → App secret → Show (password). Then in PowerShell:
   ```
   cd F:\GFS-Releases\coex-staging-7e5c978\apps\api
   $env:CLOUDFLARE_ACCOUNT_ID="cb5066a6d71ecdee0bd7ed8aacb4d3c2"
   npx wrangler whoami
   npx wrangler secret put META_APP_SECRET --config wrangler.coex-staging.jsonc
   ```
   Check that `wrangler whoami` lists the GFS account before running the last line. Paste the secret at the prompt; never in chat.
3. **Access token.** Create a system user in Garden Shop Business settings with an admin role on the coexistence app and the secondary WABA, generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`, then run `npx wrangler secret put META_ACCESS_TOKEN --config wrangler.coex-staging.jsonc`.
4. **Test contacts.** The owner names the approved test handset numbers. They are set as `COEX_TEST_CONTACTS` through `wrangler secret put` (comma-separated, digits only).
5. **Handset onboarding.** WhatsApp Business app 2.24.17 or later on the +92 312 ***3162 phone. Open the Embedded Signup link, choose to connect the existing number, scan the QR in the Business app, tap Connect, **decline** chat history sharing, and enter any code yourself.

## 6. Unified-backend design (not executed)

- **One code base, two app profiles.** The `META_APPS` config maps app id → {secret, verify token, access token, allowed phone ids, allowed WABA ids, flag}. A webhook is matched to its app by signature: the secret that validates `X-Hub-Signature-256` decides the app. The payload is then checked against that app's phone and WABA allowlist, and rejected otherwise.
- **Routing** uses `metadata.phone_number_id` and `entry.id` (WABA). The production number always goes to the frozen production path. The coexistence number goes to the coexistence path. An unknown pair gets 403 and is recorded.
- **Identity.** The conversation key is (phone_number_id, wa_id), so the same customer on two business numbers has two conversations. Orders carry `channel_phone_number_id`. Admin filters by channel. A customer is never auto-merged across channels.
- **Data isolation.** Staging data stays in the staging D1 and is never copied into production. At cutover the coexistence channel starts empty in production.
- **Flags and shutdown.** `COEX_ENABLED` per app profile, plus an emergency `META_APP_<id>_DISABLED` that answers 200 to Meta and processes nothing (recorded reason). The production profile is unaffected by any coexistence flag.
- **Sends.** Each send uses the token and phone id of the conversation's channel. The ownership guard applies only to coexistence channels.

## 7. Migration and cutover plan (prepared, not executed)

1. Live acceptance C01-C20 passes on staging with real handset evidence.
2. Integration candidate branch from the then-live production commit. Port only the reviewed coexistence code and the app-profile router. Migrations stay additive (0077 plus the channel column).
3. Full regression with coexistence off and on. Prove the production number's behaviour is byte-identical on the exact payload tests. Run isolated QA once for the new API hash.
4. Manifest, rollback versions, fresh D1 Time Travel point.
5. Owner approval naming the exact commit and bundle hashes.
6. Deploy with `--keep-vars --strict` and the coexistence profile disabled. Then the owner switches the coexistence app's webhook from the staging Worker to production, and enables the flag.
7. Rollback: disable the flag (no deploy). Point the coexistence webhook back to staging. Redeploy the previous API version if needed. Never reverse D1.

## 8. Repository

- Worktree `.gfs-coex-staging`, branch `codex/gfs-coex-staging`. Records: `rules.md` GFS-COEX-TWO-APP-001, `docs/DECISIONS.md`, `docs/RESOURCE_REGISTRY.md`, this file.
- No code change in COEX-008 so far.

## 9. Onboarding order (after Tech Provider)

1. Owner sets the real `META_APP_SECRET`, `META_ACCESS_TOKEN` and `COEX_TEST_CONTACTS` on the staging Worker (section 5); isolation checks are re-run.
2. The app is published (privacy and data deletion URLs already set) so Meta delivers real webhooks; before that, real events would fail the synthetic signature check.
3. Owner opens `https://getfreeseeds-api-coex.get-free-seeds.workers.dev/coex/signup` signed in to Facebook as the app admin, runs the flow, declines history, and sends back the WABA and phone number ids shown.
4. Within 24 hours Meta requires the contact-sync and history-sync requests (`POST /<PHONE_NUMBER_ID>/smb_app_data`, `sync_type` `smb_app_state_sync` then `history`); with history declined Meta answers the history webhook with error 2593109, which staging records as a decline. Staging stores counts only. The owner runs these calls with the system-user token (commands supplied then); otherwise the number must be offboarded and onboarded again.
5. No `/register` call for a coexistence number. Health check: `GET /<PHONE_NUMBER_ID>?fields=is_on_biz_app,platform_type` expects `true` and `CLOUD_API`. Throughput is fixed at 20 mps.
