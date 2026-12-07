# GFS-ORDERFLOW-TASK053 Fast Response and Live Acceptance (2026-12-07)

## Releases (owner approved)

- `30b4692` code deployed as `c57be892`; Smart Placement (`4206cf6`) deployed as `90b52486`.
- Active API `64ef45ba` (same code and placement; later versions are tester-setting changes only). Rollback `71c0a8b3`. Admin `9ba1ae75`. Schema0053.
- Registered Cloudflare account verified before mutations. Fresh Time Travel bookmark taken before deploys and the test window.

## Live acceptance (approved tester, device evidence from WhatsApp Web)

- Identity: a future-start window held the tester's reply (`WHATSAPP_TEST_WINDOW_NOT_STARTED`) before any order; zero attempts used.
- The tester chat had an audited Admin conversation reset; earlier orders were preserved.
- Walk to review ran without the flag; one window followed;5 of10 attempts used; flag and window removed afterwards.
- One held order (`test_order=1`, hold=1), Rs.500, Urdu RTL, cancelled through Admin with one audit. No payment, COD row, dispatch or live CAPI job.
- JazzCash and Easypaisa QR images received; each decodes to its active approved asset. Admin showed the same reference, amount and method.
- FAIL found: tapping the other method button after a first choice got no reply and did not switch. Typing the method name switched correctly.
- COD consent and Image1 were not exercised with a held order. Receipt/TID not exercised live. The caption `Payment QR` is not localized.

## Button defect fix (`66c2662`, not deployed)

- Cause: in payment states, any tap not on the latest prompt returned silently.
- The order's own payment buttons may switch the method before payment; other outdated buttons get one order-status answer with no state change; repeats stay silent.
- Gate: tests612 passed/1 skipped, build, lint, audit0, dry-run, Label Printer923/923. Needs deployment approval.

## Latency (application time: message persisted to reply acceptance saved)

| Sample | n | Median s | P95 s | Max s |
|---|---|---|---|---|
| Before,09:00-18:05Z | 521 | 7.19 | 9.08 | 27.86 |
| Before, last2h | 119 | 7.36 | 11.40 | 12.89 |
| After Smart Placement (tester traffic only) | 10 | 5.50 | 8.15 | 8.15 |

- Preliminary: no other customer traffic after placement yet; remeasure on at least100 organic replies. Dashboard shows placement Smart.
- Device-observed reply times after placement:7.2-10.7s. No device baseline exists before it.
- Target1-3s is not met. Round-trip reduction (77-95 per message) not started.

## Unanswered and failed messages

- 24h no-response:36.6 are interactive taps in COD states (silent-drop path above);15 older interactive and15 text events are not classified further.
- 24h permanent failures:12 payment reminders held by the free-only guard,3 stale inbound.5 QR skips predate the QR fix.
- Nothing was replayed or sent to recover them.
- DLQ backlog0, retries0 (24h). Main queue average backlog0 (dashboard period).
- Meta WhatsApp Manager, 1-7 Dec:7715 delivered, all free; paid0; approximate charges USD0.00. The USD31.78 figure is an internal estimate, not a charge.
