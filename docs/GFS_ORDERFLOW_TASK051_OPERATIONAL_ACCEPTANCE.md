# GFS-ORDERFLOW-TASK051 Final Operational Acceptance (2026-12-07)

## Guarded test window: NOT OPENED

- Defect: with `WHATSAPP_TEST_ORDER_ENABLED=true`, `createRecipientAttemptBudgetGuard` rejects every recipient other than the tester, also after the30-minute window, until the flag is removed. Enabling it on production would stop replies to genuine customers. Do not set the flag with the current artifact.
- A proposed fix (limit only the tester; pass others through) was stopped by the session permission check and needs an explicit owner decision. No source change was made to the guard.
- Budget capacity: a synthetic journey from START to order review already attempts9 replies, so10 attempts cannot also cover confirmation, two payment methods and cancellation.

## Lead accounting defect: fixed in source, not deployed

- Only the welcome reply recorded provider acceptance; later replies stayed `ELIGIBLE_RESPONSE_ATTEMPTED` although delivered. Reproduced synthetically (9 attempted,1 accepted), then fixed.
- Production aggregates for 2026-12-07 at17:38Z: 1305 attempted, 256 accepted; the accepted count is explained by welcome replies, while conversation replies show READ/DELIVERED in the outbox. Historical rows are not backfilled.
- Gate: tests609 passed/1 skipped, build, lint, audit0, API dry-run, Label Printer923/923.
- Deployment needs authorization. Active API remains `71c0a8b3`; rollback unchanged.

## Read-only production evidence (aggregates, rows written0)

- Active API `71c0a8b3`, Admin `9ba1ae75`, schema0053,37 triggers (verified earlier this session day).
- 2026-12-07 orders created: COD_PENDING15, DETAILS_COMPLETED11, PAYMENT_PENDING7.
- 2026-12-07 payment QR parts: READ2 (14:29Z and14:37Z, after the QR fix); SKIPPED/FREE_MESSAGE_BLOCKED5 (07:24Z-12:03Z). A READ receipt is not device acceptance; method per image was not checked.

## Open

- Device acceptance of both QRs, switching, Urdu/RTL and audited cancellation: BLOCKED on the test-window decision.
- Bank Transfer disabled. Postal tracking and labels not built; registration/permission still unverified.
- Authoritative release source is `.task049-rendering-release`. The primary folder holds older uncommitted variants and must not be deployed.
