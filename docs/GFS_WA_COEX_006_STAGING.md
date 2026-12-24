# GFS-WA-COEX-006: clean staging deployment and live onboarding

Written 2026-12-24, Pakistan time. **Staging is deployed and fail-closed. No live onboarding and no handset gate has been done. Production is unchanged.**

## 1. Baseline correction

The brief named `8ea5893` as production. The verified live set is newer: Task146, live since 14:27 PKT on 2026-12-24.

| Component | Live value |
|---|---|
| Code | `34dad17` |
| API | `a8e0e635` |
| Admin | `c90a8ad6` |
| Ledger | 0076 |

Evidence: `GFS-V2-TASK146-LIVE.manifest.json`, confirmed by `wrangler deployments status` at 19:30 and again at 19:35 PKT. Migration 0076 is therefore production schema, not an unrelated candidate, and 0077 follows it.

## 2. Clean candidate

`codex/gfs-coex-staging` was branched from `34dad17`. Only the coexistence files from `codex/gfs-coex` (`1cf86af`) were ported. The development branch `codex/gfs-coex` is preserved unchanged.

| Commit | Content |
|---|---|
| `d36a2e4` | Port of the coexistence files, plus the human-ownership guard |
| `7e5c978` | Staging D1 id bound in the staging config |

## 3. Development gaps closed

| Gap | Resolution | Evidence |
|---|---|---|
| Reminders and other automated sends to human-owned chats | `withCoexistenceOwnershipGuard` covers all sends. Reminder stages close with `COEX_HUMAN_OWNED_NO_BOT_REPLY`. | Provider tests on 8 send types × 3 states. Guided reminder tests: 3 suppressed, 1 passed through. A mutation test proves both layers. |
| Takeover and resume | Echo → HUMAN_ACTIVE. Window expiry → BOT_PAUSED (no auto-resume by default). Return-to-bot happens only through the authenticated control surface. | Control and route tests |
| Duplicate webhooks | Echo ledger is exactly-once, including recovery of an interrupted claim. Duplicate inbound messages are recorded once. | Control and route tests |
| Lead-accounting compatibility | The accounting row gets `SUPPRESSED_TEST_POLICY` with reason `COEX_<outcome>`. The event row gets `SUPPRESSED_COEX`. | Route test |
| Receipt images and documents | Kept for intake during a takeover. No bot acknowledgement is sent. | Route test |
| History import | `mayImportHistory` is always false. History is counted only, never stored. | Unit tests |
| Unauthorized contacts | Refused with a named reason when no allowlist is set or the contact is not on it. | Unit and route tests |
| Clean baseline | Candidate is on `34dad17`. The full suite passes. | 110 files, 1,468 tests |

## 4. Staging resources and isolation evidence

The resource list is in `docs/RESOURCE_REGISTRY.md` and `docs/release/GFS-WA-COEX-006-staging.manifest.json`.

Remote checks against version `790fd4f3` passed 10/10, run twice:
- Control access: refused without a key or with a wrong key; with the key it reports healthy and `enabled:false`.
- Unsigned webhook: rejected.
- Wrongly signed webhook: rejected.
- Signed webhook for the secondary number: accepted.
- Signed webhook naming the production number: 403 `COEX_PRODUCTION_NUMBER_REJECTED`.
- Signed webhook for any other number: rejected.
- Staff echo with the flag off: accepted and ignored.
- Health: OK.

Fail-closed was also shown before any secret was set: every route returned 503 with the missing items named.

Staging D1 state: zero coex rows, zero outbound messages, zero orders.

## 5. Meta findings (read-only, 2026-12-24)

| Item | Finding |
|---|---|
| Secondary number registration type | WhatsApp Manager labels it "WhatsApp Business App". The API fields (`platform_type`) are unread because no token is used. Proof comes from the onboarding attempt: error 3441030 would mean it is already on Cloud API. |
| Advanced Access | App `2354726831735899` holds `whatsapp_business_messaging` and `whatsapp_business_management` at Standard access only ("Ready for testing"). It is not a Tech Provider. Coexistence onboarding through Embedded Signup needs Advanced Access through App Review (errors 2655111 / 3441107 otherwise). |
| Pakistan eligibility | Not on any unsupported list found. A third-party table lists Pakistan as supported. Meta's official unsupported-countries section was not retrieved. Eligibility is established only by the onboarding attempt (error 3441042 if unavailable). |
| Rates | Service messages in Pakistan are recorded at USD 0.015 after 1,000 free per number per month, effective 2026-10-01 (GFS-TASK123-PROTOCOLS-001). Staging sends replies only, free-only, and never templates. Marketing, utility and authentication rates are not needed and were not retrieved. |
| Embedded Signup v4 | Set `featureType: whatsapp_business_app_onboarding`. v2 and v3 are deprecated. |
| Staging webhook subscriptions | `messages`, `smb_message_echoes`, `smb_app_state_sync`, `account_update` (`history` only to record a decline). These go on a **separate staging Meta app** pointed at the staging Worker URL. The production app's subscriptions are never changed. |

## 6. Owner gates (stop points)

1. **Staging Meta app.** Choose one route:
   - Approve creating a separate app "GFS Coexistence Staging" in the Garden Shop portfolio. You place its app secret and a system-user token into the staging Worker yourself, using `wrangler secret put` from the archive folder.
   - Or approve using the existing app's Tech Provider route. That route must not change the production webhook subscription.
2. **App Review.** Request Advanced Access for `whatsapp_business_messaging` and `whatsapp_business_management`. Meta requires two screen recordings, and you must give the consent.
3. **Authorized test contacts.** Provide the test numbers privately; they replace the synthetic allowlist entry.
4. **Handset.**
   - Update WhatsApp Business to 2.24.17 or later.
   - Start Embedded Signup and choose the existing Business app number.
   - Scan the QR code and tap Connect.
   - **Decline history sharing.**
   - Enter any code yourself; never share it.
5. **Payment method and spending cap.** Not approved. No paid message is possible from staging: replies are free-only and templates are blocked.

After gates 1–4, `COEX_ENABLED` is switched on for staging only. Then C01–C20 are run with the authorized contacts, using genuinely elapsed windows for C07 and C08.

## 7. C01–C20

Every live gate is **PENDING**. MOCK PASS only: C06, C15, C16, C19. PASS on documentary evidence: C18, C20. No mock result is counted as live.

## 8. Rollback

| Scope | Action |
|---|---|
| Staging | Set `COEX_ENABLED="false"` (configuration only), or delete `getfreeseeds-api-coex` and its D1, R2, queue and DLQ. |
| Number | You disconnect the secondary number in the Business app: Settings → Account → Business Platform. |
| Production | Untouched. The production number is never deregistered. |
