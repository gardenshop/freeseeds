# GFS-LP-076 Excel Import Reset and Receiver Ink Validation

## Root causes

- **Stale import.** `parseFile` overwrote `headers`, `rawRows`, `mapping` and `batchId` in place before validation, while the previous `rows`, `selected`, MO state and full-batch validation state survived until Review was applied. Review, Labels and MO Print kept showing the old batch while a new file was being mapped. The file input value was never cleared, so reselecting the same filename fired no `change` event. Slower parses had no generation guard.
- **Receiver false positive.** Canvas `actualBoundingBox` is rounded outward (~1-1.4 px) and was measured per isolated grapheme. For 12pt Urdu in an 18.1 px field the validator reported ~19 px ink where painted ink is ~17.3 px. The reported 72x17 in 381x18 case is this fit-within-1px condition, not geometry or alignment. A 14pt name (true ink > field) still blocks.

## Changes (src/main.ts, src/mo/renderer.ts only)

- Transactional `parseFile` + `resetBatchState()` + `importGeneration`; input cleared on click/selection; sample load and Start another batch use the same reset.
- `paintedInkMetrics`: per-line shaped text painted on a 4x scratch canvas; falls back to canvas metrics if readback is unavailable.
- No change to PDF pipeline (legacy PNG remains default), WhatsApp, Admin/API, COD/payments, Meta, Workers, D1, Access, routing; no Hoja connection.

## Evidence (synthetic data only)

- `tests/import-reset-smoke.mjs`: A(3) -> B(4, same filename) -> invalid file -> A(3). Review and MO Print show only the latest batch; old batch is unreachable while mapping; invalid file keeps the previous valid batch. Fails on the previous code ("old batch must not remain reachable"), passes now.
- `tests/mo-receiver-ink-smoke.mjs`: Receiver fields 100.8x4.8 mm, 102.2x13 mm, 67.5x4.8 mm; 11pt/12pt Urdu+Latin pass for Left/Center/Right; 14pt still blocks. Before: 11pt/12pt flagged.
- Unit 157/157, build PASS. Browser/PDF regression results and deployment are recorded in the final report.
