# GFS-LP-088 Uniform internal label geometry (CUSTOM 190.5 x 254 mm sheet)

Scope: label (non-MO) rendering only. `src/mo/` and the MO PDF generator are unchanged (no diff); MO N2 smoke passes. Synthetic data only; no physical printing. The A4 layout and the CUSTOM paper contract (190.5 x 254 mm, 63 x 42 mm cells, 3 x 6, 0.5 / 0.333 mm gaps, calibrated cell origins, outline) are unchanged.

## A. Exact reason margins differed by column and row

LP-087 proved that Preview, Image Print and PDF draw the *same* label, but it never compared one label with another. `labelContentTransform()` gave every slot the **same scale** but a **per-slot offset**: the content was centred in *that slot's own* allowed interval. The interval of an outer column/row is cut by the printer's non-imageable edge measured from the **sheet** edge (`HP_P2055_SAFE_EDGE_MM` = 4.233 + 1 = 5.233 mm); interior slots only by their own border. So the identical-size content sat at a different place in each label:

| Axis | Slot position | Offset of the content inside the label |
| --- | --- | --- |
| X | column 1 / 2 / 3 | +4.072 / +1.974 / -0.124 mm |
| Y | row 1 / rows 2-5 / row 6 | +4.940 / +2.798 / +0.656 mm |

Physical sheet-edge constraint and internal label geometry were one number. LP-088 separates them: the sheet-edge constraint now only decides the size of ONE common safe rectangle; the internal geometry is a single table.

## B. All 18 slots, before / after (PDF, mm, relative to each label's own origin; Preview and Image Print identical to 0.002 mm)

Before (LP-087, uniform synthetic batch):

| Slot(s) | Left | Right | Top | Bottom |
| --- | --- | --- | --- | --- |
| col 1, rows 2-5 | 5.26 | 0.88 | 3.22 | 3.20 |
| col 2, rows 2-5 | 3.16 | 2.98 | 3.22 | 3.20 |
| col 3, rows 2-5 | 1.06 | 5.07 | 3.22 | 3.20 |
| row 1 (all columns) | as column | as column | 5.36 | 1.05 |
| row 6 (all columns) | as column | as column | 1.07 | 5.34 |

Worst deviation of any internal box versus slot 1: **4.287 mm** (Preview, Image Print), **4.818 mm** (PDF).

After (all 18 slots, slots 1-18 identical):

| Left | Right | Top | Bottom | Content W x H |
| --- | --- | --- | --- | --- |
| 5.00 | 5.00 | 5.30 | 5.13 (PDF) / 5.15 (DOM) | 53.00 x 31.57 mm |

Worst deviation versus slot 1: **0.000 mm** Preview, **0.000 mm** Image Print, **0.001 mm** PDF (gates: 0.02 / 0.02 / 0.01 mm). Every text run, shape, element rect, barcode envelope and font size is compared, not only the outer border.

Identical internal blocks (mm, label coordinates, same in every slot): tracking text 29.9 x 2.9, barcode 29.9 x 8.25 (ink 27.82 x 8.05), divider, VPL capsule 22.2 x 5.4, destination 22.2 x 5.65, order/contact row 53.0 x 3.8, To box 53.0 x 11.7 (name 45.2 x 2.3, address 52.0 x 6.43, Near by 2.2), Product 53.0 x 2.2, footer 53.0 x 2.3. The table is `SAFE_FRAME_LAYOUT` in `src/layout.ts`.

## The physical constraint (reported, not hidden)

Uniform geometry means the content must fit the area printable in **every** slot: the intersection of all 18 slot intervals = the largest common safe rectangle. Column 1 is bounded on the left by the sheet edge (cell starts at 0.25 mm, safe edge 5.233 mm), column 3 on the right, row 1 at the top, row 6 at the bottom. The rectangle is `safeFrameRect()`: x 4.983 - 58.017 mm, y 5.066 - 36.935 mm, i.e. **53.03 x 31.87 mm** (margins ~5.0 mm left/right, ~5.1 mm top/bottom), 63.9 % of the 63 x 42 label. The content uses 53.00 x 31.57 mm of it (99 %).

The previous per-slot content box (56.87 x 35.59 mm, 76.5 % of the label) was larger only because edge labels were allowed to run right up to their inner border on the side facing the sheet interior. Equal margins on all labels cannot exceed the common rectangle. Each 1 mm that the printer allowance (`HP_P2055_PRINT_ALLOWANCE_MM`, currently 1 mm on top of the 4.233 mm imageable edge) can be reduced after physical calibration adds 2 mm to both frame dimensions. Not changed here (printer-safe margins must not be compromised).

To keep legibility inside the smaller rectangle the layout was recomposed instead of merely scaled: the A4-derived internal slack (To box, footer, gaps, the empty area above the VPL capsule, the address indented under "To:") was reclaimed, the address uses the full box width, and the right zone is one column for VPL + city + province.

## C / D. Area, barcode and font results (CUSTOM, PDF pt)

| Item | LP-087 | LP-088 |
| --- | --- | --- |
| Content box | 56.87 x 35.59 mm (76.5 %) | 53.00 x 31.57 mm (63.2 %), 99 % of the common safe rectangle |
| Barcode ink W x H | 27.8 x 8.16 mm | 27.82 x 8.05 mm (gates 27.5 / 8.0), modules >= 0.19 mm, quiet zones kept |
| Tracking text | 7.23 | 7.04 (gate 7.0) |
| City (RGL expanded / VPL) | 10.89 / 9.85 | 9.02 / 9.11 |
| Province (RGL / VPL) | 6.24 / 4.93 | 6.24 / 4.93 |
| VPL amount / caption / commission | 11.26 / 3.89 / 3.38 | 9.95 / 3.71 / 2.99 |
| To tag | 6.57 | 6.76 |
| Receiver | 6.57 | 6.38 |
| Address, 1-2 lines / 3 lines | 7.22 / 5.72 | 7.23 / 5.54 |
| Near by, landmark | 6.24 | 6.05 |
| Order ID value | 7.22 | 7.23 |
| Contact (11 digits, centred; icon replaces caption) | 7.88 | 7.88 |
| Product label / value | 4.93 / 6.38 | 4.93 / 5.63 |
| From / Sender | 7.51 / 6.57 | 6.20 / 6.20 |
| Footer address | 5.25 | 5.26 |

Honest result: because uniformity forces the common rectangle, **fonts could not be increased across the board**. Address, reference, province, product label and footer address are unchanged; the barcode keeps its width and loses 0.1 mm of height; city, VPL amount, product value and From/Sender are smaller (the right zone is 22 mm instead of 26 mm; the footer rows lost height). Long addresses still fit (3 lines at 5.54 pt; before 5.72 pt). What improved is consistency (identical in all 18 labels, zero blank slack inside the frame, no label with ~1 mm side margin) and the removal of the unequal blocks.

## E. Visual evidence

Actual PDF rasters (8x) and DOM screenshots were inspected for the RGL, VPL and long-address batches: `F:\Garden-Shop-Label-Printer-Workspace\evidence\lp088-final-{rgl,vpl,long}` (`labels-CUSTOM.pdf`, `preview-CUSTOM.png`, `print-CUSTOM.png`, `parity.json`) and `pdf\lp088-rgl-p1.png`. The raster overlay (`npm run test:label-overlay`) passes (best-alignment shift <= 0.066 mm).

## Code changes

- `src/engine.ts`: `PaperPreset.safeFrame`; CUSTOM sets it (default ON).
- `src/layout.ts`: `SAFE_FRAME_LAYOUT`, `safeFrameRect()`, `layoutUnit()`, `layoutParams()`; `labelBoxes()` returns the frame table for `safeFrame` presets; `labelContentTransform(preset, slot)` returns ONE transform for every slot (scale 1, one offset) and the identity for other presets; `resolveLabelGeometry` also returns `unitX/unitY` (padding unit) and `fontScale` (`SAFE_FRAME_FONT_SCALE` 0.876). `recipientBoxes`, `destinationBoxes`, `vplContentBoxes` read their constants from `layoutParams()` (A4 values unchanged).
- `src/main.ts`: `currentPaperPreset()` clears `safeFrame` when the "HP P2055 safe area" box is unchecked (that path keeps the scaled A4 layout exactly as before); all renderers use `geometry.unitX/unitY/fontScale`.
- Tests: `tests/label-uniformity-audit.mjs` (`npm run test:label-uniformity`), uniform datasets and an all-slot uniformity analysis in `tests/label-parity-audit.mjs`, `tests/lib/uniformity-table.mjs`, 4 new engine tests (164 total), bar filter of `tests/label-geometry-audit.mjs`.

## Permanent protections

1. `labelContentTransform` must return the same transform for every slot; the engine test and `test:label-uniformity` fail on any column/row dependent offset, size, font or margin (tolerance 0.02 mm DOM, 0.01 mm PDF).
2. Sheet-edge constraints may only change `safeFrameRect()`, never an individual slot.
3. Uniformity is measured on all 18 slots against each label's own origin in Preview, Image Print and PDF - equal outer borders or a screenshot rebaseline are never proof.
4. `test:label-parity`, `test:label-overlay`, `test:label-geometry` and `test:browser` remain required gates.

## Mobile icon (owner request during LP-088)

The "Contact Number" caption is replaced by a mobile-phone icon (rounded body, white screen, home dot) at the left of the contact cell, on every label preset. The icon is one shared definition (`CONTACT_ICON`, `contactIcon` box in both layout tables): an inline SVG in Preview/Image Print and a vector path/rectangle/circle in the PDF. The caption row is no longer needed, so the number now uses the whole cell height (CUSTOM 7.51 -> 7.88 pt cap) and stays centred with all 11 digits. Parity, uniformity (all 18 slots) and geometry gates pass with the icon; `test-evidence/approved-label-layout.png` was re-baselined deliberately after viewing it (A4 VPL label with the icon, 1.86 % pixel change).

## Urdu / mixed-language defects found and fixed while verifying (pre-existing since LP-087, not caused by the new layout)

Real-Chrome and PDF-raster inspection of an Urdu batch (`uniform-urdu`, `uniform-urdu-long`) found four defects that the earlier Latin-only gates could not see. The live LP-087 build reproduced the first one (Urdu province: "Download PDF" never finished).

| # | Defect | Fix |
| --- | --- | --- |
| 1 | PDF: the province pill width was measured with pdf-lib's Helvetica, which cannot encode Urdu: `makePdf` threw, the error path never reported it and the download silently never started. | Complex-script province is measured with the canvas like the DOM (`src/main.ts`). |
| 2 | PDF: centred Urdu (city, province) was right-anchored at the box middle, so half the word fell outside its image ("ساہیوا"). | `textAlign = "center"` for centred text. |
| 3 | PDF: Urdu text was always black, so the white province text on the black pill was invisible. | The requested colour is applied to the raster text. |
| 4 | Image Print: the popup measured Urdu before the Noto Naskh faces were loaded (fallback font): the province pill was 7.21 mm wide against 8.16 mm in Preview. | The popup waits for both faces before measuring. |

After the fixes the Urdu batches pass preview/print uniformity at 0.000 mm and PDF at 0.001 mm for all 18 slots, the 18-label Urdu PDF generates in ~12 s, and the PDF raster shows the full city, the white province and the complete address. The text-parity compare cannot match Urdu because the PDF draws it as images; it is checked through uniformity, the raster and the Preview/Print compare instead (`LP_PARITY_REPORT_ONLY=1`).

## Known limitation

Preview/Print fit text from browser-laid-out boxes (1/64 px grid) while the PDF and the blocker use exact millimetres. For a multi-line address whose height lands within ~0.02 px of a font-size step the Preview may pick one 0.25 px step differently from the PDF (about 3 %). The mixed 40-label audit and the uniform batches pass; re-run `npm run test:label-parity` after any change to a box height in `SAFE_FRAME_LAYOUT`.

## Release and live verification

Deployed to Pages `garden-shop-label-printer-staging` as `90b381d1-596e-444f-a004-eb266c7f6418` (source `1f177ac`; account `cb5066a6d71ecdee0bd7ed8aacb4d3c2` "Get Free Seeds" verified before each deploy). Rollback: `e45bb206-9cc8-4f7d-927d-6c9eb7bdefa3` (`adff823`), then `942c6fc2-499e-49db-a525-32e1409b8894` (LP-087).

Live results (synthetic 18-row Latin and Urdu batches, CUSTOM): Preview and Image Print - 18 labels, 0 blocked, worst deviation vs slot 1 0.000 mm, margins 4.997 / 5.001 / 5.302 / 5.097 mm, sheet 190.5 x 254 mm. Live PDF (Latin) - all 18 slots identical, 254 text items compared, worst deviation 0 mm/pt, font sizes equal to the local build. Live PDF (Urdu) - downloads, 129 text items identical in all slots; raster of slots 1 and 18 shows the centred city, white province on the black pill, the mobile icon and the full address. No physical print was made.

## Not covered

Physical calibration on the real printer (margins, scan test of the barcode on paper). The Urdu text parity compare (images in the PDF).
