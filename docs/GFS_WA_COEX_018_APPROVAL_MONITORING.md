# GFS-WA-COEX-018 Meta approval monitoring and live readiness

Date: 2026-12-26 (Pakistan time). App 1504680381861367. Submission 1504691331860272. Support case 1193626810269452.
Production, ads, frozen releases: untouched. No paid messaging.

## Verified (read-only)
| Item | Result |
|---|---|
| App Review status | **Review in progress**: whatsapp_business_messaging, whatsapp_business_management, public_profile (stated review time: up to 20 days). Submitted 2026-12-26 ~13:13 PKT. |
| Uploaded videos | **Processed and playable** in the submission view: messaging 41.6 s, management 11.1 s (same durations as the uploaded files). |
| Support case | Closed by Meta on 2026-12-26 13:21 PKT after confirming the fix. Meta: Embedded Signup should work after Advanced Access; if still refused after approval, reopen with the exact message. No action requested. |
| Commit 33f2285 | Present on remote `codex/gfs-order-001-rev2` (checked with `git ls-remote`; the local tracking ref is stale because the fetch refspec is narrow). |
| Reconciliation | 33f2285 cherry-picked onto `codex/gfs-coex-staging` in its own clean worktree (one trivial conflict in `docs/DECISIONS.md`, both entries kept). No reset, no overwrite of other branches or worktrees. |

## Meta requests for information
None as of this record. If Meta asks, answer on the existing review or case; do not open a duplicate.

## Live onboarding checklist (run only after Meta approves Advanced Access)
1. Confirm approval: App Review shows Approved for all three; Testing page still "complete".
2. Verify identity: signed in as the app administrator; Cloudflare account is the registered GFS owner account.
3. Confirm gates in `GFS_WA_COEX_006_STAGING.md` section 6 (webhook, secrets present, `COEX_ENABLED` still false until step 6).
4. Open `/coex/signup` on the coexistence staging Worker; start official Embedded Signup for the registered secondary number only. The new-number lock and Hoja zero-connection rule stay in force.
5. In the flow: keep Business app chats, **decline history sharing**. The owner enters any code; never share or log it.
6. Worker runs token exchange, `debug_token` check, subscription and both syncs automatically; verify each result and the status page. Then set `COEX_ENABLED="true"` for staging only.
7. Run C01-C20 with authorized contacts and real handset evidence (manual messaging, API sync, human takeover, payment handling, no unexpected charge). Genuinely elapsed windows for C07 and C08. Mock results are never counted as live.
8. After every change: Repair, Test, Regression test, Verify. Rerun the required suites before any release.
9. Rollback: `COEX_ENABLED="false"`; owner can disconnect the number in the Business app. Production is unaffected.

## Not started (needs separate approval)
- Clean production integration candidate and traffic transition: plan exists in `GFS_WA_COEX_011_TRAFFIC_TRANSITION_PLAN.md`. No production deployment without separate release approval.

## Gates and completion
| Gate | State |
|---|---|
| Recordings uploaded and processed | Done |
| App Review submitted | Done |
| Meta approval | **Waiting for Meta** |
| Embedded Signup for the secondary number | Blocked on approval |
| Live C01-C20 | Blocked on onboarding |
| Production candidate and transition | Not started; separate approval |

Estimated overall completion: about 45% (preparation and submission done; approval, onboarding, live tests and release remain).

**WAITING FOR META.**
