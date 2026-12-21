# GFS-LP-089 A4 PDF / Image Print geometry check - decision record

Branch `codex/garden-shop-label-printer-mvp`, starting HEAD `994381b`, deployment `90b381d1-596e-444f-a004-eb266c7f6418` (rollback `e45bb206-9cc8-4f7d-927d-6c9eb7bdefa3`, then `942c6fc2-499e-49db-a525-32e1409b8894`).

## Report

The owner reported that the A4 PDF / Image Print shrink and centre the internal content (gaps on all four sides) while the A4 Sheet Preview uses nearly the whole label.
No owner screenshot was attached to the task, so the report was checked against measurements of the actual outputs. **The reported defect could not be reproduced in any A4 output**, local or live, and no production code was changed.

## Measurements (millimetres, relative to each label's own origin; A4 label 65 x 44 mm)

| Output | Left | Right | Top | Bottom | Content |
| --- | --- | --- | --- | --- | --- |
| Sheet Preview (DOM layout boxes) | 0.996 | 1.302 | 0.496 | 0.604 | 62.7 x 42.9 |
| Image Print popup (DOM layout boxes) | 0.996 | 1.302 | 0.496 | 0.604 | identical to Preview |
| PDF (vector ink, local build) | 1.30 | 1.30 | 0.50 | 1.10 | 62.4 x 42.4 |
| PDF downloaded from the live site (A4, synthetic) | 1.30 | 1.30 | 0.50 | 1.03 | same shapes and fonts as local |

* The A4 PDF MediaBox is 210 x 297 mm; CUSTOM is 190.5 x 254 mm. Outline 64.2 x 43.2 mm inside the 65 x 44 mm cell, content spans 0.4-64.6 mm x 0.4-43.6 mm.
* A4 uses `IDENTITY_LABEL_CONTENT_TRANSFORM` (scale 1, offset 0) and the unscaled `LABEL_LAYOUT`; only CUSTOM has `safeFrame: true`. The HP safe-area checkbox exists on CUSTOM only and cannot change A4.
* A PDF created by the owner on the live site at 16:08 on 2026-12-21 (A4 sheet) was measured numerically only (no content viewed): shapes 0.4-64.6 mm x 0.4-43.6 mm, first text at 1.3 mm, last baseline at 42.36 mm - the same geometry as the synthetic A4 PDF. It is not shrunk.
* CUSTOM -> A4 -> CUSTOM -> A4 (and CUSTOM with the safe-area option off) in one page session with seven real PDF downloads: every repeat of the same preset is identical (margins, outline, font set, MediaBox). No stale preset state or CUSTOM geometry reaches A4.

## Why LP-088 parity tests passed

They did not miss a PDF-only shrink: there is none. The remaining blind spots were (a) the presets were always run A4 first then CUSTOM, never CUSTOM -> A4 or repeated downloads in the same page, and (b) no absolute "content fills the label" gate existed, only relative output-to-output comparison. If a future change shrank A4 in all three outputs at once, the relative gates would pass.

## What changed

Tests and documentation only:

* `tests/label-preset-switch-audit.mjs` (`npm run test:label-preset-switch`, optional `LP_SWITCH_DATASET=urdu`): CUSTOM, A4, CUSTOM, A4, CUSTOM (safe-area off), A4, CUSTOM in one session; Sheet Preview, Image Print popup and a real PDF download at every step. Gates: MediaBox per preset, all 18 slots equal to slot 1, A4 content margins <= 1.5 / 1.5 / 1.0 / 1.3 mm (left / right / top / bottom; no inner gap), CUSTOM margins in the accepted 4.8-5.5 mm safe frame, Preview = Image Print (0.02 mm), Preview vs PDF (0.6 mm, DOM element box against PDF ink), repeated PDFs identical.
* The known multiline-address font-step limitation (Preview may differ from the PDF by one 0.25 px step, about 3 %) does not occur on the A4 audits (mixed 40 labels, long and Urdu batches pass), so it was left unchanged.

## Permanent protections

1. A4 geometry stays `IDENTITY_LABEL_CONTENT_TRANSFORM` + `LABEL_LAYOUT`; never apply the safe frame, a scale or an offset to a preset without `safeFrame: true`.
2. Any change that moves content must keep `npm run test:label-preset-switch`, `test:label-parity`, `test:label-uniformity` and `test:label-geometry` green.
3. If the owner still sees a shrunken A4 PDF, capture the PDF itself (not only a screenshot) and the exact state (preset, safe-area option, browser and PDF viewer zoom); a PDF viewer "fit to page" or print dialog "Fit" scaling is outside the PDF geometry.

## Not covered

Physical calibration. The live A4 comparison used synthetic data.
