# LP-084 MO staging release and live verification

Date: 2026-12-09 (PKT). Source: `62be264` on `codex/garden-shop-label-printer-mvp` (local = remote before this docs commit).

## Identity and MCP
- Official Chrome DevTools MCP `list_pages` PASS in the existing Chrome profile. Dashboard tab showed Get Free Seeds, account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; `wrangler whoami` reported `gisupp@gmail.com` for the same account. No new profile, Access bypass or raw CDP.

## Deployment (Pages `garden-shop-label-printer-staging` only)
- New deployment `83397c63-f3e6-4f00-8997-a549d3e46e56` (source 62be264), built from a clean tree: tsc + vite build PASS, 157/157 unit tests PASS.
- Served bundle `assets/index-D02EJqyt.js` matches `dist`.
- Rollback: previous `9563b12b-ad84-48b0-ad9d-a8555c4633bd` (83c206f), then `5b0fdf8b-a0a2-410d-ae99-2208b209d125`. No Worker/D1/Access/Admin/API/WhatsApp/COD/payment/Meta/routing change.

## Live acceptance (existing Access-authenticated profile; synthetic CSV batches plus the owner-supplied sample workbook, counts only recorded)
- Import replacement A(3) -> B(4): PASS, no stale A rows in Review/MO; Review disabled while mapping.
- N2 (synthetic): Receiver validation PASS; PDF 2 pages, A4 landscape, 567,842 bytes, ~4.4 s; Print MO Batch PASS (verified blob PDF target, print dialog requested, dialog closed unprinted).
- Owner sample (79 rows, 76 eligible): full-batch validation PASS (76 records, 38 sheets, ~3.3 s), no Receiver overflow block. PDF download 76 pages A4 landscape, 4,063,973 bytes, ~51.8 s. Preview pairs: sheet 1 = records 1/39, sheet 38 = records 38/76; front 13 fields per half, back 0 (static artwork), distinct per record.
- Existing label Review/Sheet preview/Print views render for the batch (79 review rows). Full label regression reused from same-source local acceptance.
- N76 Print MO Batch live: **INCONCLUSIVE**. The about:blank print popup closed (~60 s, build throttled to ~3+ min in a backgrounded harness tab) before the PDF was ready, so the app failed closed with `MO_PRINT_TARGET_REJECTED` and requested no print. Fail-closed behaviour is correct; whether a foreground real Chrome session keeps the popup alive for N76 is unproven. N2 print passes.

## Unchanged / open gates
- 17pt Sender unchanged; genuine overflow still blocks. Legacy PNG renderer remains default.
- Open: N76 live Print in foreground Chrome; physical duplex/printer calibration; independent postal audit; Monitor HTTP 400.
- Downloaded test PDFs may exist in the operator's Downloads folder (owner sample data): delete when done.
