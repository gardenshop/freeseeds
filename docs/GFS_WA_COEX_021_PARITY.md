# GFS-WA-COEX-021: live coexistence verification and production flow parity

Date: 2026-12-28 (Pakistan time). Staging only. Production Workers, database, number, webhooks, ads and frozen release: read-only.

## 1. Meta connection checks (case 1193626810269452)

| Check | Result | Evidence |
|---|---|---|
| `is_on_biz_app` / `platform_type` for phone id `3765373443479152` | PASS: `true` / `CLOUD_API`, HTTP 200 | key-guarded `GET /__coex/number` on staging |
| Tester message reaches the webhook | PASS | staging D1 events from 2026-12-28 02:58 PKT |
| API reply delivered to the tester | PASS | outbound rows `READ`, delivery status events |
| API reply visible in the Business app on the secondary phone | NOT YET VERIFIED | needs a handset observation |

Sanitized result posted on the case on 2026-12-28. Auto lists left on. Nothing registered, deregistered or re-run.

## 2. Root cause of the fertilizer buttons

Staging D1 had **0 products and 0 delivery tariffs** (only migrations had been applied). Both taps were received, validated and consumed (`SEEDS_ONLY` recorded). At the move to the province step there was no tariff to offer, so the handler kept the state (`nextState = state`) and sent the "choose a listed option" message with a fresh prompt. It was not a button id, language, echo, takeover or queue fault.

Before: every tap on either button repeated the invalid-selection message.
After: the tariffs and catalog exist, so the province step can be built. **Live retest on the handset is still pending.**

## 3. Production baseline used

API `bdfd391b` (code `9f8ef60`, Task149/150), Admin `c90a8ad6`, ledger 0076, Task151 freeze to 2026-12-31 19:41 PKT. Staging had been built on `34dad17`; the one missing production fix (`9f8ef60`, province settled at the province step) is now ported.

## 4. Parity

`node scripts/coex/parity-check.mjs bdfd391b-421f-4ccb-a659-36aa669cb0d2` (2026-12-28):

PASS: products, delivery tariffs, COD configuration, published English and Urdu text (OFFER v31), button labels, images, payment methods; checkout mode, FLOW_V2, COD enabled and public, province buttons, visual checkout, order-intent automation and rollout, payment automation V2, reminders V2.

| Difference | Production | Staging | Reason | Status |
|---|---|---|---|---|
| Order-intent COD fallback | on | off | no reminders in staging | BLOCKED |
| Payment choice recovery | on | off | proactive send; templates refused | BLOCKED |
| Fulfillment notices | on | off | external side effect | intended |
| Tracking allocation | on | off | dispatch side effect | intended |
| Shipment notifications | on | off | external side effect | intended |
| Cron (30-minute lifecycle, reminders) | every minute | none | GFS-COEX-FREE-TIER-001 forbids reminders | BLOCKED: owner decision |
| Start of a new conversation | any message | `hi`, `hello`, `start`, `salam`, `السلام علیکم`, or an existing conversation | default-deny coexistence gate (C16) | intended |
| Meta CAPI | on | off | isolation | intended |
| Operator receipt review | Admin Worker | no staging Admin | not built | BLOCKED |

Payment methods are exact copies of the two approved, evidence-verified production methods (QR hashes checked). **A tester must not pay**: the recipients are real.

## 5. Changes

| Commit | Content |
|---|---|
| `1de6bc2` | Port of `9f8ef60` |
| `52ea42a`, `91f4f5f` | Staging flags (coexistence, COD, visual checkout, order intent, province buttons); reminder guard now requires `COEX_ENABLED="true"`; read-only number check |

Staging data: reference rows and 12 R2 objects copied from production (read-only source); staff identifiers replaced; no customer, order, payment or message data. New secret `COD_REFERENCE_HMAC_KEY` (staging-only value, private storage).

Deployed: `getfreeseeds-api-coex` version `21041a0c-dd97-4113-8310-a4c9dfb82482` (code `91f4f5f`).

## 6. Tests

| Test | Result |
|---|---|
| Full suite (coexistence off and enabled paths) | 1,521 / 1,521 |
| `tsc --noEmit`, eslint, deploy dry run | PASS |
| Remote isolation checks (no key, unsigned, wrong signature, production id, other id, signed empty, outsider) | PASS |
| Free allowance meter | 7 of 50 used in December, cost 0 |

## 7. Live acceptance

| Item | Result |
|---|---|
| Journeys 1-4 (EN/UR, seeds or fertilizer, COD) | PENDING |
| Journeys 5-6 (EN/UR Advance) | PENDING (no money to be paid) |
| 7 province/city correction, 8 invalid input, 9 duplicates | PENDING live |
| 10 takeover and resume, 11 receipt media | PENDING |
| 12 existing conversation continuation | PENDING |
| Handset access, incoming, automated replies in the app, manual replies and echoes | PENDING |
| C07/C08 elapsed messaging windows | PENDING (not simulated) |
| Mock only: C06, C15, C16, C19. Documentary: C18, C20 | unchanged |

The numbered C01-C20 definitions are in the private COEX-004 register, which was not found during this task.

## 8. Verdict

**NO GO** for public traffic or merge. Open: live retest and journeys, Business app visibility, reminder lifecycle decision, operator review path, separate owner launch approval.
