# Task098: localization and payment release (live)

Date: 2026-12-10 (UTC). Owner approved exact API `77a4c91` (sha256 `e32522e6ad60a05836d41a754b4aae3bb96ef1050b3d28ec0ebdc4211b21a128`) and, separately, the Admin bundle (sha256 `9fca61412f2c75c14799228a2c6d8307a4a672bdc2fd47c99d8c75875b24339b`). `9309219` stays superseded and was never deployed.

## Checks before deployment
- Registered identities: GitHub push principal `gardenshop`; Cloudflare account `cb5066a6d71ecdee0bd7ed8aacb4d3c2` (Get Free Seeds).
- Drift NO_DRIFT against the Task095 manifest; bundle hashes matched the approved values; API dry-run PASS (earlier), Admin dry-run PASS.
- Tests 930/930, runtime 120/120 (serialized), tsc, eslint, `npm audit` clean (Task097 record).

## Deployments (configuration unchanged, `--keep-vars --strict`)
| Item | Version | Time (UTC) | Verified |
|---|---|---|---|
| API | `d14704b0` (code `77a4c91`) | 20:08 | health 200; flag `false`, allowance `10`; NO_DRIFT |
| Admin | `c8cd4ef6` (code `77a4c91`) | 20:11 | Access redirect 302 unauthenticated; NO_DRIFT |

Rollback: API `78656543` (then `e5e0bb60`); Admin `d2d8e8ba` (then `22976f1d`). Schema 0061 unchanged; D1 is never reversed. Live manifest: `docs/release/GFS-V2-TASK098-LIVE.manifest.json`.

Financial check (read-only): 8 approved payments, PKR 3,350 total. Task095 recorded 7 and 2,800; the difference is one genuine business approval after that record. The deployments write no data.

Unchanged and verified by drift: Bank Transfer disabled (not owner-verified); shipment templates, legacy reminders and CAPI off; workflow PUBLIC, COD fallback, tracking allocation and shipment notices on.

## Reminder root cause (order FS-K140-XEXQ-CDBD)
- Classified separately: confirmed-COD suppression (`INTENT_NO_LONGER_UNRESOLVED`) is correct; verified-free policy suppression (`FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED`) is the free-only policy working; none of the sampled orders was held or in receipt review.
- `ORDER_INTENT_RECIPIENT_UNAVAILABLE` for this order is **not reproduced**: its stored data passes every recipient condition today, and a unit test with a null customer wa_id still sends. The root cause is unproven. The live build now records the failed condition (`ROW_MISSING`, `STAGE_NOT_QUEUED`, `NO_WA_ID`, `WA_ID_FORMAT`, `NO_INBOUND_REFERENCE`) on any recurrence; this is diagnosis, not a fix. Returning-customer fallback is covered by test.

## Live device verification
Not run in this release step. The held test checkout cannot reach the dual Advance/COD screen, and the payload tests cover the new text. Device evidence of the new payment message and direct buttons needs one protected window by the approved tester (flag stays `false`, allowance `10` until then). REL03 stays open; acceptance stays 37/44. No owner screenshots were provided, so none is claimed.

## Requirements Task095–098
| Requirement | Result |
|---|---|
| Expiry repair live (095) | PASS |
| Direct buttons, no COD in Advance methods (096/098) | PASS live code; device view pending |
| Urdu currency, no Rs./PKR in Urdu (097/098) | PASS live code (tests, provider payload scan); device view pending |
| Bank Transfer button | BLOCKED (disabled until recipient verified) |
| Reminder root cause | BLOCKED (unproven; diagnostics live) |
| Shipment 500 diagnostic | PASS (local emulator error identified; production not affected) |
| Live device acceptance, REL03 | BLOCKED (needs one protected window) |
