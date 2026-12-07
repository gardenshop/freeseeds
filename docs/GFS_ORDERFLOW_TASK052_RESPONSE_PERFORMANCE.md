# GFS-ORDERFLOW-TASK052 Live Test and Response Performance (2026-12-07)

## Candidate (not deployed)

- Source commit `30b4692`: tester window/budget now restrict only the configured recipient (future, expired, malformed and exhausted windows do not affect others); every accepted conversation reply is recorded in lead accounting.
- Gate: tests610 passed/1 skipped, build, lint, audit0, API dry-run, Label Printer923/923. Active API remains `71c0a8b3` (rollback target).

## Latency baseline (before any optimization)

Sample: latest inbound per conversation, previous24h at17:47Z, n=315 (256 with a conversation reply). Provider input timestamps have1s precision. Seconds: median / P95 / max.

| Stage | Median | P95 | Max |
|---|---|---|---|
| Customer send to D1 persisted (Meta + webhook) | 1.46 | 2.35 | 3.01 |
| Persisted to reply started (application) | 4.55 | 6.28 | 25.50 |
| Reply started to Meta acceptance saved (checks + Graph call) | 2.30 | 3.58 | 23.41 |
| Application total | 7.08 | 9.06 | 27.86 |
| Customer send to acceptance | 8.41 | 10.60 | 29.38 |
| Acceptance to delivery webhook (still-unread only, n=45) | 1.51 | 41.57 | 1821 |

- All256 replies exceeded3s, all because of application time.
- Not measurable: device appearance, exact provider delivery time, Graph call duration alone. Inbound replies do not use a queue.

## Root cause

- Synthetic probe:77 (welcome),89 (language, fertilizer),95 (confirm) sequential D1 round trips per inbound.
- D1 is in WEUR. A sampled webhook was served from SEA (one sample; placement not statistically established).
- Server SQL time is small (per-reply budget sum3.5ms over4770 rows), so round-trip count times distance dominates.

## Proposed corrections (not applied)

1. Enable Workers Smart Placement for the API (configuration only, reversible); remeasure identically.
2. Then reduce round trips: batch reads, drop repeated conversation/outbox lookups. Keep idempotency, CAS, financial checks and evidence.

## Blockage audit (read-only aggregates)

| Metric | 24h | 7d |
|---|---|---|
| Inbound / unique contacts | 1790 / 310 | 2857 / 888 |
| Replies read / delivered / permanent failure / skipped | 1481 / 240 / 15 / 5 | 6912 / 824 / 628 / 19 |
| Service window closed or stale | 3 | 331+ |
| Free-eligibility suppression (inbound) | 9 | 290 |
| No response recorded | 34 | 75+ |
| Unsupported message type | 25 | 49 |

- Lead-accounting accepted counts are understated until the candidate is deployed.
- 24h permanent failures:12 payment-choice reminders blocked by the free-only guard (not reactive replies),3 stale inbound. QR skipped5 (before the QR fix).
- Reminder blocks are recorded against the customer's last inbound, which likely explains the9 free-eligibility entries.
- Open:34 inbound with no response (19 interactive,15 text) need handler-level diagnosis.
- Billing incidents0, send blocks0, system pauses0. Reactive reservations: estimated USD31.78 sent, above the USD5 warning, replies continuing: warning-only confirmed. Estimates are not charges; actual Meta charges were not checked.
- Dead letters:2 payment-instruction jobs from 2026-12-01. Queue backlog not measured.

## Live test limits

- Held test orders offer only JazzCash and Easypaisa, so COD consent, the Rs.125 COD total and Advance/COD buttons cannot be covered by a held order.
- Plan: walk the tester to order review before opening the window, then confirm and test both QRs and switching inside the10-attempt window.
- Not run: no deployment approval and no tester WhatsApp session open.
