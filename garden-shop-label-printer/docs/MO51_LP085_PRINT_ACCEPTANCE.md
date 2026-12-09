# LP-085 N76 Print MO Batch acceptance

Date: 2026-12-09 (PKT). Source unchanged: deployed `62be264`, Pages `83397c63-f3e6-4f00-8997-a549d3e46e56`, rollback `9563b12b-ad84-48b0-ad9d-a8555c4633bd`. No source change, no redeploy. Account Get Free Seeds `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; existing `gisupp@gmail.com` Chrome profile via official Chrome DevTools MCP.

## Verified (synthetic-only batches, instrumented fresh tab, real MCP click, tab foreground)
- N2: popup about:blank ~6 s, then exact generated `blob:` URL with `application/pdf` (570,283 bytes); print requested after verification.
- N76: validation PASS (76 records, 38 sheets, 2.9 s). Popup stayed alive 76 s on about:blank while the PDF built; the PDF blob (`application/pdf`, 3,589,841 bytes) was created at +76.2 s, the popup resolved to that exact blob URL 74 ms later, then the app reported `Verified MO PDF opened; browser print dialog requested`. Chrome viewer showed title "MO-51 user-defined layout batch", page counter `1 / 76`. Page size A4 landscape was verified on the same generator output in LP-084 (841.89 x 595.28 pt, 76/76 pages).
- Closing the popup cancelled the dialog; nothing was sent to a printer; no label or customer tab opened; saved layout key untouched; no `MO_PRINT_*` console error.

## Cause of the LP-084 failure
- No application code closes the popup during the build (only `failClosed`, cancel, reset and catch paths). In LP-084 each failure coincided with a harness `evaluate_script` that stayed pending near the ~60 s MCP protocol timeout (or a background tab); LP-085 kept every call under 30 s and the identical flow passed. This is correlation, not a proven mechanism: do not claim a Chrome-backgrounding root cause.
- The app already fails closed (`MO_PRINT_TARGET_REJECTED`, no print) if the popup is lost; strict blob-URL and PDF MIME validation is unchanged.

## Operator guidance
- For large batches (N76 ~75 s) keep the MO tab in front and the blank print tab open until the PDF appears; do not close it. Cancel the print dialog unless physically printing.
- Test PDFs `mo51-layout-batch-76-forms (4).pdf` ((4) byte-identical to the captured test download) and `(5)` were removed from Downloads; no other file touched.

## Still open
Physical duplex calibration, independent postal audit, Monitor HTTP 400 (separate).
