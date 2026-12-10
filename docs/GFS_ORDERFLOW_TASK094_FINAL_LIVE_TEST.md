# GFS-ORDERFLOW-TASK094 Final live test and production freeze (partial; blocked on one approval)

Date 2026-12-10. Identities verified: GitHub `gardenshop`; Cloudflare account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; Admin on the registered staging Worker.

## Done
- Tester order `FS-4YT1-0GG4-BM1R`: unpaid, no receipt, no TID, payment PENDING with no approved amount. Resolved in the existing Admin review (`EXPIRED_BY_OPERATOR`) at 13:59 UTC through the Admin page; one audit `ORDER_INTENT_REVIEW_RESOLVED`; order and payment EXPIRED; open reviews 0; paid payments still 6. No payment mutation, COD, dispatch or message.
- Window: opened 14:00 UTC (API `d62a0658`, allowance 15, start 14:01:30Z), closed 14:03 UTC (API `e5e0bb60`, flag false, allowance 10). Same script `252a82e` throughout.
- Test messages: two "Hi" into `@FreeSeeds` (header checked each time; the business chat was selected by search). The first was sent 15 s before the window start (my timing error): no reply, no effect. The second received only the order-status reply with Check Order.
- No test order, hold, payment, COD, dispatch or tracking was created.

## Defect found (live)
After an operator expiry the chat state stays PAYMENT_PENDING while order and intent are EXPIRED. The Task091 closed-chat reset covered cancelled and archived orders but not EXPIRED, so the customer is stuck on an order-status loop and cannot start a new checkout.

## Candidate (not deployed)
Commit `e55f314`: closed-order check also covers `state='EXPIRED'` (one SQL condition) plus EN/UR tests. Tests 917/917 (76 files), tsc and eslint clean, audit 0 vulnerabilities, runtime 120/120 (one earlier run showed 117/120 on three shipment checks; an immediate rerun passed 120/120, no code change; recorded as flaky timing). Bundle API `fd8851ff4d320ef46571bd38d0ace7432b32ec088c24e56c300d32c031d3c054`; Admin unchanged `2042f773…`; manifest `GFS-V2-TASK094-expiry-chat-candidate.manifest.json`; production dry-run PASS.

## Incident protocol
- Task093: one "Hi" went to a personal chat by my error (not contacted again).
- Task094: while selecting the business chat a screenshot showed the chat list (personal names and previews). Nothing was read, sent or changed there. Rule: screenshots of WhatsApp Web use element screenshots of the open `@FreeSeeds` pane, never the full list.

## Status
Live: API `e5e0bb60` (code `252a82e`), Admin `d2d8e8ba`, schema 0061; test flag false, allowance 10; NO_DRIFT vs `GFS-V2-TASK094-LIVE.manifest.json`. REL03 stays open; acceptance 37/44. The live checkout test needs the chat release fix (approval below) or an Admin archive of the expired order.
