# GFS-ORDERFLOW-TASK095 Expiry repair and live acceptance

Date 2026-12-10. Identities verified before actions: GitHub `gardenshop`; Cloudflare account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; Meta business `568026370701542` / ad account `1198439777611633` (Chrome, read only).

## 1. Intermittent shipment checks: root cause
- Symptom: runtime 117/120 (three shipment checks) in some runs; 120/120 in others.
- Mechanism seen: the Admin "record DELIVERED" call answered HTTP 500 `ADMIN_REQUEST_FAILED` once (captured in a run with retry logging; the retry succeeded). The cause of that single 500 was not captured (Admin does not log it); it occurred only in the local two-Worker harness with a shared SQLite file.
- Proven defect in the harness: the Workers use fixed ports 8791/8792, so overlapping runs (I started a background loop that kept running) corrupted each other and produced many other false failures. Fix: a lock file serialises runs; a second run refuses with exit 2.
- Mitigation kept and made visible: the idempotent record call retries up to 3 times and prints `NOTE ...` on any 5xx, never hiding it.
- Not claimed: that the single 500 is explained. Production relevance: none seen (D1 in production does not share a file lock); open item: Admin `onError` logs nothing, so a production 500 would be invisible. Recorded as a hardening candidate, not changed (artifact frozen).
- Result after the lock: runtime 120/120 on 6 consecutive clean runs; no further failures when runs did not overlap.
- Tests: 920/920 (76 files; added archived-order restart EN/UR and payment-review-not-closed). tsc and eslint clean; audit 0 vulnerabilities. Commit `8069bbd` changes only tests and the runtime script; its API bundle is byte-identical to the approved `fd8851ff…` (rebuilt and compared).

State matrix (EN/UR where applicable): expired by operator, expired automatically, cancelled, archived, completed, open payment, receipt review, returning customer, stale buttons, START/CANCEL: all covered by tests in `tests/guided-lead-only.test.ts`; no duplicate order or financial mutation in any.

## 2. Release
Drift NO_DRIFT, hash `fd8851ff…` matches, dry-run PASS, deployed API-only 15:11:15 UTC (`67fbea19`); Admin `d2d8e8ba` and schema 0061 unchanged; health 200; paid payments 7 (one real payment approved by the business since Task094), no financial change by this work. Rollback: API `e5e0bb60`.

## 3. Protected live test (window 15:15:30 to 15:21:48 UTC, API `39a2252d` then `78656543`)
Tester order `FS-4YT1-0GG4-BM1R` remained EXPIRED with its audit. Business chat `@FreeSeeds` header checked before every send; no send before activation (first send 15:16:05, window start 15:15:30). 14 of 15 allowed messages used.
Observed live (DOM text of the business pane): restart after operator expiry (closed-chat notice with new-order button), WELCOME text and image, language buttons, OFFER, fertilizer screen, province list (Punjab Rs.250), name, address, nearby place, city, contact (synthetic details), compact order summary (Free seeds, Delivery Rs.250, Total Rs.250), Confirm Order, held payment screen, typed CANCEL (held order: recorded for review, nothing changed), Admin visibility (order listed, dispatch blocked), audited Admin cancellation, chat released again ("Place a new order").
Not observed live: the two-button Advance/COD payment layout (a held test order never receives it by design), the bold fee line and 30-minute fallback terms (same), reminders, Urdu path end to end. These are covered only by exact-payload tests, not claimed live.
Evidence limits: one screenshot of the WELCOME screen (private, `.audit-local/t095`); later screenshots were denied by the tool permission classifier, so evidence is DOM text. WELCOME version, OFFER and REVIEW wording versions were not displayed to the customer, so v13/v27/v10 identity is by content only.
Protection: held order test=1, financial/fulfillment hold=1, no payment method, COD, intent, tracking or revenue. Cleanup: order cancelled through Admin (audited, history preserved); window closed 15:21:48 (`78656543`): flag false, allowance 10. Real new orders in the window: 0.

## 4. Gates
37/44 unchanged. S1 and S3 stay closed on genuine evidence. REL03 stays OPEN: the dual payment layout and fallback terms are unobserved on a device (needs a genuine authorization hash or a device view).

## 5. State
Live: API `78656543` (code `e55f314`), Admin `d2d8e8ba`, schema 0061; manifest `GFS-V2-TASK095-LIVE.manifest.json`; NO_DRIFT. Switches: workflow PUBLIC, COD fallback, tracking (from 09:46Z), shipment notices ON; templates, legacy reminders, CAPI, Bank Transfer OFF; test flag false, allowance 10. Operational checkpoint tag `GFS-V2-OPERATIONAL-CHECKPOINT-2`; GFS-STABLE-V2.0 reserved.
