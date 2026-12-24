# GFS-WA-COEX-005 registers: isolated development and staging integration

Date: 2026-12-24 (Pakistan time). Status: staging code complete and tested locally; **nothing deployed, nothing live-verified**. Production is untouched (GFS-PRODUCTION-FREEZE-001).

## 1. Branch and worktree register

| Item | Value |
|---|---|
| Worktree | `.gfs-coex` (git worktree, `node_modules` shared with `.gfs-next-v2`, V2 isolation installed) |
| Branch | `codex/gfs-coex` |
| Base commit | `1873cce` |
| Production baseline | latest LIVE manifest `GFS-V2-TASK133-LIVE.manifest.json`: code `8ea5893` (an ancestor of this branch) |
| Not production | `main` and the default branch are not production; this branch is not production |
| Unrelated candidate changes carried by this branch | `apps/admin/src/conversations.ts`, small edits in `apps/api/src/index.ts`, `order-fulfillment.ts`, `order-intent-fallback.ts`, migration `0076_admin_read_counters.sql` |
| Consequence | the production integration candidate is rebuilt from `8ea5893`; this branch is never merged as is |

## 2. Environment and account isolation register

| Resource | Staging | Production (never touched) |
|---|---|---|
| Worker | `getfreeseeds-api-coex` (no cron) | `getfreeseeds-api` |
| D1 | `getfreeseeds-coex-staging` (id placeholder until created) | production D1 |
| R2 / queue | `getfreeseeds-coex-staging-receipts`, `getfreeseeds-coex-staging-events` (+ `-dlq`) | production bindings |
| Sender | secondary number only (Phone Number ID held as a Worker secret; masked `+92 312 ***3162`) | `+92 304 ***9933` |
| Credentials | own Worker secrets, set with `wrangler secret`, never in Git | production secrets |
| Webhook | separate Worker URL, own endpoint | production endpoint |
| Cloudflare account | `cb5066a6d71ecdee0bd7ed8aacb4d3c2` only, verified by `wrangler whoami` before any remote command | same account, different resources |
| GitHub principal | `gardenshop` (checked with `git credential-manager github list`, 2026-12-24) | n/a |

Fail-closed guards (`scripts/coex/isolation.ts`, `scripts/coex/api-coex.ts`, tests `tests/coexistence-isolation.test.ts`): wrong environment name, any production identifier, CAPI on, dataset present, short control key, secondary id missing or equal to the production id, sender id different from the secondary, missing webhook signature secret, missing or malformed contact allowlist, paid replies on, paid tester allowance on, reminders on, global test mode on, missing `coex_marker` table. Outbound: Graph API only, only the secondary number, only allowlisted recipients, no template, no register or deregister path. Inbound: a payload naming the production phone number id is rejected with 403 `COEX_PRODUCTION_NUMBER_REJECTED`.

## 3. Migration register

| Migration | Content | Compatibility |
|---|---|---|
| `0077_coex_conversation_control.sql` | new tables `coex_conversation_control`, `coex_echo_events`, `coex_field_counters`; no change to any existing table; no message bodies, history or contact content stored | additive and forward-only (GFS-MIGRATION-ADDITIVE-001); every earlier Worker and rollback runs on the upgraded schema; test asserts it contains only `CREATE TABLE IF NOT EXISTS coex_*`; hash pinned in `tests/release-migration-compat.test.ts` |
| `scripts/coex/staging-marker.sql` | staging-only `coex_marker`; **not a shipped migration** | never applied to production |

Finding recorded: `whatsapp_lead_accounting` has a closed CHECK list (0052) that cannot be widened additively. Coexistence suppressions are therefore recorded as `SUPPRESSED_TEST_POLICY` with reason `COEX_<outcome>`, while `whatsapp_events.status` keeps `SUPPRESSED_COEX`.

## 4. Completed-feature protection register

A feature is listed as protected only after verification. Evidence is synthetic (documentation-derived payloads, in-memory SQLite); none of it is live handset evidence.

| Feature | Files | Verified by | Protected |
|---|---|---|---|
| Pure webhook routing, echo parsing, takeover state machine, default-deny gate, history import blocked | `packages/core/src/coexistence.ts` | `tests/coexistence.test.ts` (17) | yes (synthetic) |
| D1 persistence, exactly-once echo ledger, optimistic concurrency, inbound filter, return-to-bot, close | `apps/api/src/coexistence-control.ts`, migration 0077 | `tests/coexistence-control.test.ts` (22) | yes (synthetic) |
| Webhook wiring behind `COEX_ENABLED` (off by default) | `apps/api/src/index.ts` | `tests/coexistence-route.test.ts` (7) | yes (synthetic) |
| Staging isolation guard and control surface | `scripts/coex/*`, `apps/api/wrangler.coex-staging.jsonc` | `tests/coexistence-isolation.test.ts` (24), local `wrangler deploy --dry-run` | yes (synthetic) |
| Live handset behaviour (C01-C20) | n/a | not run | **no** |

## 5. Test register (this branch, 2026-12-24)

| Check | Result |
|---|---|
| Focused coexistence tests | 70 of 70 pass |
| Full suite, `COEX_ENABLED` unset (default off) | 109 files, 1,401 tests, all pass |
| Enabled path | covered by `tests/coexistence-route.test.ts` through the real `/webhooks/whatsapp` handler; the full legacy suite does not set the flag |
| `tsc --noEmit` | clean |
| eslint on changed and new files | clean |
| `wrangler deploy --dry-run` (local, no network) | builds |
| Guard tests updated by review | `tests/ads-readonly.test.ts` (new Graph caller `scripts/coex/isolation.ts`, names the host only to refuse everything else), `tests/release-migration-compat.test.ts` (0077 name and hash) |

Defect found and repaired during this work: the route test showed a 500 when a coexistence suppression was written to `whatsapp_lead_accounting` (CHECK list). Repaired as described in section 3, then retested.

No "zero regression" claim is made for production: this is the branch's own suite. Production-number behaviour with the flag off is unchanged by construction (every new code path is behind `coexEnabled`) and by the flag-off route test, and must be re-proved on the integration candidate.

## 6. C01-C20 live gate register

Unchanged from `GFS-WA-COEX-004` (private, ignored by Git): every live gate is **PENDING**. MOCK PASS only: C06, C15, C16, C19. PASS on documentary evidence: C18, C20. C07 and C08 need genuinely elapsed windows. No gate is marked live PASS.

## 7. Integration and rollback plan

1. Staging acceptance (owner handset steps below), then live gates C01-C20.
2. Identify the latest approved production commit (today `8ea5893` via the newest LIVE manifest).
3. New branch from it; port only the reviewed coexistence files (`packages/core/src/coexistence.ts`, `apps/api/src/coexistence-control.ts`, the guarded `index.ts` hunks, migration 0077, tests); inspect the full diff.
4. Full regression with coexistence disabled and enabled; prove production-number behaviour identical; QA suite once per changed API bundle hash (GFS-QA-SCOPE-001).
5. PR, release manifest, rollback plan; owner approves the exact commit. No force-push, no history rewrite.

Rollback: `COEX_ENABLED="false"` (configuration only), then the previous Worker version; DB compatibility: 0077 is additive and invisible to earlier Workers; webhook rollback: re-point the secondary number's webhook subscription, production webhook is never edited; emergency isolation of the secondary number: the owner disconnects it in the Business app (Settings, Account, Business Platform), which emits `PARTNER_REMOVED`. None of this requires deregistering the production number.

## 8. Open items and external blockers

| Item | State |
|---|---|
| Reminder and order-intent queue do not check human ownership | open; `ORDER_INTENT_AUTOMATION_ENABLED` must stay `false` in coexistence environments (enforced by the isolation guard) |
| Staging D1, R2, queue creation and deploy | not done: needs `wrangler whoami` listing the GFS account, from a clean archive outside the V2 worktree (GFS-V2-ISOLATION-001, GFS-PARALLEL-DEVELOPMENT-001); `database_id` is a placeholder |
| Pakistan eligibility for coexistence, official Pakistan rates, secondary number `platform_type`, app Advanced Access state | not established (BLOCKED in earlier reports) |
| New-number-lock exemption for the secondary number | owner approved using it in COEX-004; record it in `docs/DECISIONS.md` before any runtime use |
| Payment method and spending cap | not approved; no paid messaging |
| Display-name conflict on the production number, admin two-factor gap | owner actions, unchanged |

Owner gates (stop points), exact steps: (1) confirm business verification covers the portfolio that owns the app and complete App Review consent for `whatsapp_business_messaging` and `whatsapp_business_management` (two screen recordings); (2) in Embedded Signup choose the Business-app onboarding option for the secondary number; (3) on the handset, in WhatsApp Business app 2.24.17 or later, scan the QR code, tap Connect and **decline history sharing**; (4) enter any verification code yourself; never share it in chat. Meta payment method and spending cap: only on a separate, explicit decision.
