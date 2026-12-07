# GFS-ORDERFLOW Task054: language parity and direct COD (2026-12-07/08)

## Release

- API active `2af4c35e` (code `3bc514b`); rollback `2b08ffe0` (code `66c2662`). Admin `9ba1ae75` unchanged. Schema 0053 unchanged. No test settings present.
- Intermediate versions: `2b08ffe0` (approved button switching), `4149faba` (`51673ae`, rolled back as a precaution), `0b27e24b` (`3bc514b`).
- Gate on `3bc514b`: 619 passed / 1 skipped; build, lint, dry-run pass; dependency audit 0 and 923/923 protected hashes on the preceding candidate (no dependency change after it).

## Language parity

- Cause of the reported difference: the held-test-order restriction (no COD), not the language. Ordinary English and Urdu share one path.
- Held orders appended the published payment text (repeated reference and amount, mentioned COD). Removed in both languages.

## Changes

- A tap on the live `Pay COD Rs.X` / `COD Rs.X` button confirms COD from the quote recorded when Image1 was shown. Audit records consent source, order number and prompt hash. Typed text, or a prompt without a recorded quote, shows Image1 again.
- `COD_CONFIRM` remains only for chats already on it and for the intent-automation path (OFF). Update that path before ever enabling it.
- Advance step: one short line plus the verified methods. The published `PAYMENT` template text is no longer used at this step.
- Payment-recovery buttons are now registered as the live prompt (taps on them were treated as outdated).
- Urdu COD wording "ڈلیوری پر ادائیگی" (owner), including published recovery copy at render time. Image1 text changed for that term only.
- Urdu QR caption localized. A different button on a used prompt now gets a status reply.
- Silent exits record a named reason.
- A chat pointing at a held test order now gets replies, not linked to that order. Safeguard triggers unchanged.

## Live evidence (one window, 5 of 10 attempts)

| Check | Result |
|---|---|
| English held order: single reference and amount, methods only | PASS |
| JazzCash and Easypaisa QR delivered; button switching | PASS |
| English held order cancelled, one audit | PASS |
| Urdu ordinary order: Advance 250 / COD 375, new wording | PASS (display only) |
| Urdu held order, Urdu QR caption, live COD confirmation | NOT TESTED live (synthetic PASS) |

Screenshots are kept outside the repository.

## Incidents

1. Tester chat returned HTTP 500 on every message: it pointed at a cancelled held order and the safeguard rejected the linked reply. Present before Task054. Fixed and verified live. The precautionary rollback did not change the symptom.
2. The Urdu confirmation ran about 16 seconds after the test settings were saved, before they took effect, and created an unheld tester order. No payment, COD, dispatch or ad event; cancelled with one audit. The holds had not been verified before the order. See rule below.
3. Admin cancel returned `ORDER_NOT_ELIGIBLE_FOR_CANCELLATION` although the cancellation committed (held and unheld). Open defect; verify in D1.

## Response time and unanswered messages

- Received to accepted since Smart Placement: n=61, 5 recipients, median 5.7s, P95 8.4s, max 9.6s. Earlier: median 7.2s, P95 9.1s (n=521, persisted to accepted). Under 100 samples; not a verified improvement. Target 1-3s not met. Database round trips not yet reduced.
- 24h before this release: 34 with no recorded outcome (30 customers): 25 arrived within 15s of another message from the same customer, 7 15-120s after, 2 first message. Also 25 unsupported message types, 9 free-eligibility unknown, 3 stale, 2 media without receipt workflow.
- Actual Meta charges not rechecked (last reading 1-7 Dec: USD 0.00). Nothing replayed.

## Open

Remaining O01-O23 / S0-S9 (not revalidated; last recorded 20%), response-time work, Admin cancel status, published `CONFIRMATION` Urdu wording (not sent at runtime), storage allocation, repository privacy approval, live COD/receipt/TID. Bank Transfer stays disabled.
