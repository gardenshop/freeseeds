# GFS-LP-087 Exact label geometry parity and temp-storage migration

Scope: label (non-MO) rendering and the developer test workspace only. `src/mo/` and the MO PDF generator are unchanged (no diff). Synthetic data only; no physical printing. The legacy PNG renderer stays the MO default; the 17 pt Sender stays unchanged; Sender CNIC stays optional and MO-only.

## Root causes (measured, not assumed)

The audit `tests/label-parity-audit.mjs` measures every text run and every shape of the same synthetic batch in the Preview DOM, the Image Print popup DOM and the generated PDF content streams, in millimetres relative to each label cell. Run against the previous commit `f317977` it reported **519 failures**. They came from ten independent causes:

| # | Cause | Where it showed |
| --- | --- | --- |
| 1 | Preview never applied `labelContentTransform`; Image Print used a per-slot CSS transform; the PDF mapped each box. Three different transforms. | CUSTOM Preview vs Print text up to 5.6 mm apart |
| 2 | CSS `font-weight` 800/900 renders in **Arial Black** on Windows Chrome (digit advance 0.667 em vs 0.556 em). The PDF can only draw Helvetica-Bold (Arial Bold metrics). The engine also measured with `900`. | text runs up to 20 % wider in the DOM |
| 3 | DOM fit used `clientWidth/Height` (integer, circular for content-sized elements). | mid-word wraps ("Syntheti/c City") |
| 4 | The PDF had no vertical centring (DOM flex-centres) and no horizontal paddings. | baselines 0.5-1 mm off |
| 5 | Different fit tables: city max 20 vs 15, province 9.5 vs 8.5, footer 12/9 vs 9/7, "To:" fitted vs fixed, landmark bold in CSS but regular in the PDF, caption sizes fixed vs fitted. | font sizes up to 37.9 % (A4) / 56.8 % (CUSTOM) apart |
| 6 | PDF strokes were centred on the box edge; a CSS border sits inside the box. | every internal frame half a stroke off |
| 7 | The province pill hugged its text in the DOM but was full width in the PDF. | pill widths |
| 8 | The VPL capsule layout differed (padding, gap, amount box). | amount box |
| 9 | CSS `letter-spacing` (headings 0.06 em, prefix 0.04 em, amount -0.035 em) cannot be reproduced in a PDF. | run widths |
| 10 | pdf-lib `drawText({ maxWidth })` splits a run that is a hair wider than its box into two lines. | one DOM line became two PDF runs |

Two further defects were found only after the parity audit passed, by measuring strokes and rasters instead of outer extents:

| # | Cause | Fix |
| --- | --- | --- |
| 11 | Chrome **kerns** ("11" in "1150", "To") while the PDF text operator never kerns, and pdf-lib `widthOfTextAtSize` *includes* AFM kerning (so measured PDF widths were under-stated by up to 5 %). | `font-kerning: none` on `.label`, `ctx.fontKerning = "none"` in every fit, un-kerned `plainWidth()` in the PDF |
| 12 | Chrome **snaps CSS border widths to whole device pixels**: 0.2 mm became 0.265 mm and the 0.5 mm VPL border became 0.265 mm, while the PDF stroked 0.2 / 0.5 mm. The `.label::before` outline was also content-box (extra 0.27 mm on the right/bottom) and sat 0.1-0.43 mm from the PDF stroke. | every label stroke is an exact-width inset `box-shadow` (never snapped); outline box recomputed from percentages (zoom-safe) |

Equal outer borders were never treated as sufficient: the audit also compares stroke thickness (0.04 mm gate), text size, run width, baseline, barcode bar extents and a raster overlay.

## Shared geometry model (permanent)

- `src/layout.ts` is the single source: `resolveLabelGeometry(preset, slot, hpSafe)` returns the transform, `fontScale = min(scaleX, scaleY)` and every box already resolved (the label outline is the calibrated physical border and is never transformed). The printer-safe adjustment is resolved once per slot; no renderer shrinks or repositions content again.
- `TEXT_FIT` holds every fit parameter (max, min, weight, wrap, line height). Preview, Image Print, the blocker (`overflowingLayoutFields`) and the PDF read it. Fit measuring uses weight 700 and no kerning.
- `chromeBaselinePx()` is the one baseline model (rounded ascent/descent, half-leading). The PDF places glyphs with it.
- Preview and Image Print render absolutely positioned resolved boxes (`.layout-box`, `--sx/--sy/--fs`), no CSS transform. Image Print no longer carries a per-slot CSS transform (this supersedes the LP-086 `hpP2055SafeCss` popup transform).
- PDF text is drawn at the size the fit produced; the province pill is not re-fitted inside the hugging pill.

## Visible changes (owner should know)

- Label text uses Arial/Helvetica **Bold (700)** in all three outputs instead of Arial Black in the Preview/Image Print. This is the only weight the PDF can reproduce; the Preview now shows what prints. `test-evidence/approved-label-layout.png` was re-baselined deliberately after viewing both images.
- Landmark is bold in the PDF (it already was in the CSS); the province pill hugs its text in the PDF (as in the Preview); the order/product frame is square-cornered in the PDF (as in the Preview); headings no longer carry CSS letter-spacing.
- The CUSTOM preset (190.5 x 254 mm, 63 x 42 mm, 3 x 6 = 18, gaps 0.5 / 0.333 mm), A4 and all paper margins/outlines are unchanged.

## Before / after (synthetic 40-row batch, A4 and CUSTOM, first/middle/last PDF pages)

Same audit, same data. Before = commit `f317977`; after = this change. Tolerances are rendering precision only: position 0.30 mm (Chrome snaps glyph origins to whole CSS px), font size 3 %, run width 1.5 %, shape edge 0.25 mm, stroke 0.04 mm.

| Measure | Before (f317977) | After |
| --- | --- | --- |
| Audit failures | 519 | **0** |
| A4 text position, Preview vs PDF | up to 3.381 mm | 0.298 mm |
| CUSTOM text position, Preview vs PDF | up to 6.26 mm | 0.271 mm |
| CUSTOM text position, Preview vs Print | up to 5.602 mm | **0 mm** |
| Font size mismatch (A4 / CUSTOM) | 37.9 % / 56.8 % | **0 %** |
| Text run width mismatch (A4 / CUSTOM) | 60 % / 75.7 % | 0.1 % / 0.1 % |
| DOM text runs with no identical PDF run (wrapped differently), Preview+Print comparisons (A4 / CUSTOM) | 66 / 98 | 0 / 0 |
| Shape edges, Preview vs PDF (A4 / CUSTOM) | 0.293 / 3.874 mm | 0.070 / 0.096 mm |
| Shape edges, Preview vs Print | 0 / 4.881 mm | 0 / 0 mm |
| Barcode bars, Preview vs PDF (A4 / CUSTOM) | 0.007 / 3.95 mm | 0.007 / 0.005 mm |
| Barcode bars, Preview vs Print (CUSTOM) | 3.948 mm | 0 mm |
| Stroke thickness (outline / frames / VPL) | DOM 0.265 mm vs PDF 0.2 / 0.3 / 0.5 mm | equal (0.2 / 0.3 / 0.5 mm) |
| Raster overlay at 15.1 px/mm (best-alignment shift) | n/a | <= 0.148 mm (mostly 0-0.066 mm = 1 device px) |
| Raster overlay unmatched ink | n/a | 0.3 - 3 % |

The 0.298 / 0.271 mm residual is the DOM rasteriser, not geometry: Chrome snaps glyph origins/baselines to whole CSS pixels (0.265 mm) and rounds font ascent/descent; the Preview and Image Print agree with each other exactly.

Overlay slots: 0 (corner), 2 (edge), 7 (interior), 15 and 17 (corner) of the A4 and CUSTOM sheets, for both Preview and Image Print (20 comparisons). Overlay images: red = DOM only, blue = PDF only, black = both; stored in the workspace evidence folder.

## Gates (permanent)

1. `npm run test:label-parity`: Preview == Image Print == PDF for text (left, right, baseline, size, run width), shapes (extents and stroke thickness), the label outline and barcode bar extents, on A4 and CUSTOM. It fails closed on any mismatch beyond the tolerances above.
2. `npm run test:label-overlay`: the same plus the raster overlay at 4 x device scale (best-alignment shift <= 0.2 mm, unmatched ink <= 6 %). The DOM crop uses the label's exact fractional origin (Playwright element screenshots round the clip out to whole CSS px and fake a 0.26 mm shift).
3. `npm run test:label-geometry` (LP-086 PDF gate) and `npm run test:browser` stay mandatory. Code 128 of every value must decode from Preview (verified flag), Image Print canvases and PDF raster.
4. Never reintroduce: CSS `font-weight` above 700 on label text, CSS letter-spacing on label text, `maxWidth` in label `drawText`, CSS borders on label strokes, kerned PDF width measuring, or a second safe-area transform in any renderer.
5. Never rebaseline a screenshot to hide a parity mismatch; the parity audit, not the screenshot, is the geometry authority.

## Temp-storage policy

Development output moved off the C drive. Workspace: `F:\Garden-Shop-Label-Printer-Workspace\{evidence,tmp,cache,pdf,playwright,migrated-from-C,migrated-from-D}`.

- `tests/lib/workspace.mjs` is imported first by every browser/PDF test. It sets `EVIDENCE_DIR`, `TMP_DIR`, `PDF_DIR`, `CACHE_DIR`, `PLAYWRIGHT_DIR` and sets `TEMP/TMP/TMPDIR` for the test process and its children only. Override the root with `LP_WORKSPACE`, individual evidence with `LP_TEST_EVIDENCE_DIR`.
- `scripts/project-env.ps1` (dot-source it) sets TEMP/TMP for the current shell session only.
- **No system-wide TEMP/TMP change.** The authorised Chrome profile, browser profiles, credentials, documents, system files and unrelated application data are not moved or deleted. No blanket C-drive cleanup was run.
- Moved: `%LOCALAPPDATA%\Temp\kilo\gfs-lp086` (C drive) (100 files, 14,665,658 bytes) copied with robocopy, SHA256-verified file by file, then the originals removed (`migrated-from-C`). 121 other matching project folders under `Temp\kilo` were already empty. The npm cache was already on `F:\npm-cache`.
- Left in place on purpose (needs a separate owner decision): `Temp\kilo\gfs-web021-security` (259.6 MB, not a label-printer artifact), the shared `D:\Temp\kilo` (790 MB, on D, mixed with unrelated tools), the system temp (2660 MB, not project-owned) and `ms-playwright` (180 MB shared tool).
- Space actually recovered on C: about 15 MB (C 45.016 -> 45.031 GB free). The label printer's own artifacts were small; most of C's use is not project data.

## Verified release evidence

- Source `69b70dd` (pushed non-force to `codex/garden-shop-label-printer-mvp`, remote verified equal) deployed (static `dist` only) to Pages `garden-shop-label-printer-staging` as `942c6fc2-499e-49db-a525-32e1409b8894`, after verifying the Cloudflare dashboard identity through the Chrome DevTools MCP in the existing profile: account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`, title "Get Free Seeds", project `garden-shop-label-printer-staging`.
- Rollback: `44504651-840c-4826-bcbd-cddb5f7975b0` (source `fc6f85d`, LP-086), then `83397c63-f3e6-4f00-8997-a549d3e46e56`.
- Live bundle `index-CHGoniBI.js` / `index-R-qjEnYY.css` equals the local build; `label.css` equals `dist/label.css` byte for byte.
- Live synthetic 40-row import (0 flagged), real MCP clicks only, no physical print (`window.open` was wrapped on the synthetic tab so the popup `print()` was a no-op; no print dialog opened):
  - A4 Preview: 18/18 barcodes verified, 12 text runs within 0.011 mm of the local audit (font sizes within 0.001 px). Image Print popup: all 12 values identical to the live Preview, 3 sheets, 18/18 barcodes drawn.
  - Downloaded A4 PDF vs the audited local PDF: 3 pages, 719 text runs and 1,940 shapes, maximum difference 0.
  - CUSTOM: Image Print sheet 190.5 x 254 mm, labels 62.997 x 41.999 mm, columns 0.248 / 63.745 / 127.241 mm, 3 sheets, 18/18 barcodes, text within 0.012 mm of the local audit; downloaded CUSTOM PDF vs the audited local PDF: 719 text runs, 1,940 shapes, maximum difference 0.
  - The downloaded test PDFs were deleted from Downloads.
- Local gates before release: unit 160/160, `npm run build`, `npm run test:label-parity` (A4 + CUSTOM, 0 failures), `npm run test:label-overlay` (20 overlays, 0 failures), `npm run test:label-geometry` (0 failures), full `tests/browser-smoke.mjs` (exit 0, includes Code 128 decode of Preview/Image Print/PDF values), MO N2 amount, receiver-ink (9 cases) and import-reset smokes (all exit 0). `src/mo` has no diff. MO N500 was not repeated.
- The Monitor HTTP 400 is a separate known issue and was not touched.
