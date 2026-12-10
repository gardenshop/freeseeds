# Task091: restored flow released, tracking and COD fallback activated (2026-12-10)

Written for: the owner.

**Live: API `36f080cb` running `ebdd100` (unified customer flow), Admin `d2d8e8ba` unchanged, schema 0061 unchanged. Tracking auto-allocation ON from 09:46:00Z; COD fallback ON from 10:01:58Z. The protected live test stopped after 2 of 10 attempts on a stale chat state; that defect is fixed in candidate `6720303` (not deployed).**

## Deployment
| Step (UTC) | Version | Change |
|---|---|---|
| Before | `c5af1505` | NO_DRIFT; GitHub `gardenshop`, Cloudflare `cb5066a6…` (Get Free Seeds), Meta business `568026370701542` / WABA `2616648355452496` match the registry; bundle `22192560…` = manifest; D1 Time Travel point 09:41:25 |
| 09:41:47 | `2b5f4c1d` | API `ebdd100`; bindings and variables identical to `c5af1505`; health 200; cron ok |
| 09:44:46 | `6609762f` | `TRACKING_AUTO_ALLOCATION_ENABLED=true`, `TRACKING_AUTO_ALLOCATION_FROM=2026-12-10T09:46:00.000Z` |
| 09:49:52 | `9a290bec` | protected test window, tester only, start 09:51:00 |
| 09:52:24 | `3f60508c` | window closed, `WHATSAPP_TEST_ORDER_ENABLED=false` |
| 10:01:58 | `36f080cb` | `ORDER_INTENT_COD_FALLBACK_ENABLED=true` |

Every redeploy after the first was configuration-only: same script (etag equal), `--keep-vars --strict`. Release config `codex/gfs-v2-release-task080` at `5d808a6`. Live manifest `docs/release/GFS-V2-TASK091-LIVE.manifest.json`; NO_DRIFT 10:04 UTC. Integrity after the deploy: 2,739 orders, 6 paid, PKR 2,500 approved, unchanged except new genuine orders.

Effective switches: test order `false`, test mode `false`, 30-minute workflow `true` (PUBLIC), COD fallback `true`, tracking `true` from 09:46:00Z, shipment notifications `true`, shipment templates `false`, five-stage reminders `false`, CAPI `false`, recovery resume `false`. Bank Transfer stays disabled.

Rollback: API `c5af1505` (Release C), then `c84972cd`; Admin unchanged. To stop one feature, set its switch to `"false"`; recorded references and conversions stay. Never reverse D1.

## Live evidence (genuine customers, aggregate, since 09:41:47)
| Item | Evidence | Result |
|---|---|---|
| OFFER after language | 2 OFFER messages, both READ (none were sent before this release) | PASS (live) |
| Compact payment options | 1 options message, READ | PASS (live) |
| COD one-tap | 1 genuine COD confirmation with customer consent audit | PASS (live) |
| Tracking allocation | order created 09:55:50 (after the cutoff), COD confirmed, `GFS-VPL-2612-0001` allocated once at 09:58:15 by the minute job, audit `postalBooking:false`, sequence next = 2; no other references | PASS (live) |
| WELCOME text and image | not readable from aggregates (message bodies are not read) | synthetic PASS; live not proven |
| COD fallback conversion, T+10/20/25 reminders, review list | switched on at 10:01:58 with 0 authorizations, 0 conversions, 0 open intents | not yet exercised live |

## Protected live test (09:51–09:52 UTC)
Protection: the first in-window message recorded a test-budget row (SENT), proving that the signed-in WhatsApp is the configured tester and the window was effective. 2 of 10 attempts used.

| Step | Expected | Actual |
|---|---|---|
| "Hi" | WELCOME | **Defect:** "Choose your payment method." with JazzCash / Easypaisa. The chat was still at the payment step of the Task089 test order, which had been cancelled in Admin. |
| "CANCEL" | cancellation | **Defect:** "Please choose one of the listed options." Typed cancel was refused on that step. |
| Rest | — | Stopped: no supported message returns this chat to WELCOME, and changing its state in production is not authorized. |

No order, payment, COD, dispatch, tracking, revenue or CAPI. Window closed at 09:52:24 and the effective settings were checked. Blocked stages are not claimed as PASS.

The 12-reply limit is not configuration: `WHATSAPP_TEST_MESSAGE_LIMIT = 10` is a code constant. Raising it means a code change with its own manifest and approval. Note that a held test order also switches off the options, reminders and fallback by design (0053), so 12 replies would add only the post-confirmation reply.

## Repair candidate `6720303` (API only, no migration, not deployed)
- A chat whose order was cancelled or archived elsewhere (Admin) is closed before the intent lookup. It never offers payment for a closed order, and any message gets the cancellation notice with **Place a new order**, which leads to WELCOME → OFFER.
- A typed CANCEL on a closed chat is answered, not refused.
- A completed customer who sends START gets the status plus **Check Order** and **Place a new order** (→ WELCOME).
- The two error replies ("no payment method", "options could not be saved") no longer carry Cancel Order. The legacy PAYMENT_GRACE screen keeps its three choices; the 30-minute flow does not use it.
- The save compares against the stored state, so the reset is saved once.

Verification: full suite 911/911 (4 new EN/UR route tests); runtime 120/120 (median 295 ms, P95 484 ms, 108 samples; no processes left); tsc and eslint clean; audit 0. API bundle `4c024a32…`; Admin bundle `2042f773…` = live. Manifest `docs/release/GFS-V2-TASK091-closed-chat-candidate.manifest.json` verified; production dry-run PASS.

Not changed: a typed CANCEL on the legacy payment step of an open order (no 30-minute intent). Cancelling a real order by text needs its own decision.

## Requirement check
| Requirement | Result |
|---|---|
| Deploy `ebdd100` API only; Admin and 0061 preserved | PASS |
| Identities, NO_DRIFT, hash, bindings, rollback | PASS |
| Restored flow live (OFFER, compact options, COD) | PASS (genuine, aggregate) |
| WELCOME text/image live | not proven live (synthetic PASS) |
| One protected test, ≤12 replies | BLOCKED: stale-chat defect after 2 attempts; 12 needs code |
| Cancel Order on error replies removed; Place New Order for completed | in candidate `6720303` |
| COD fallback activated after checks | PASS (10:01:58Z); first live conversions pending genuine orders |
| Tracking from the actual cutoff | PASS; first live allocation `GFS-VPL-2612-0001` |
| No official article fabrication; `GFS-` kept | PASS |
| Test mode explicitly false afterwards | PASS |
| Label Printer, MO Printing, Hoja untouched | PASS |

## Progress
| Stage | % |
|---|---|
| S0 baseline, identities, drift | 100 |
| S1 deploy | 100 |
| S2 customer flow | 85 (closed-chat repair awaiting approval; WELCOME not proven live) |
| S3 protected live test | 20 (blocked) |
| S4 COD fallback | 70 (on; no live conversion yet) |
| S5 tracking | 90 (on; first live allocation verified) |
| S6 payment and operations | 90 (one TID field and one button unchanged; paid 6) |
| S7 regression | 100 |
| S8 documentation | 100 |
| S9 acceptance gates | 35/44 unchanged |

## Approvals needed
1. Deploy API-only candidate `6720303` (closed chats, Place a new order, no Cancel Order on error replies).
2. After it is live: one protected test window, within the existing 10 attempts (the closed tester chat then reaches WELCOME directly), or approve a code change raising the tester limit to 12.
