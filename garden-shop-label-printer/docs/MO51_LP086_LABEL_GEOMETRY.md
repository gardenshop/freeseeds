# GFS-LP-086 Label geometry and barcode correction

Scope: label (non-MO) rendering only. `src/mo/` and the MO PDF generator are unchanged. Synthetic data only; no physical printing.

## Root cause (measured from the PDF content streams, not the HTML preview)

- Outline boxes were already equal (62.225 mm on CUSTOM, 64.2 mm on A4). The unequal look came from the content inside them.
- The old `labelContentTransform` gave each edge column/row its own offset and scale and left interior cells unscaled, while the outer border was never transformed. CUSTOM content right edges were 62.9 / 61.7 / 58.0 mm, column 0 was shifted +4.98 mm and the phone x differed per column (45.6 / 44.4 / 40.6 mm); row 0 was squeezed until its bottom touched the border.
- The CSS `.label::before` outline was hard-coded to 64.2x43.2 mm and was clipped on 63x42 CUSTOM cells.
- Tracking text sat in a 2 mm box (5.6 pt A4, 4.7-5.4 pt CUSTOM); the barcode box was 31.5x8.4 mm and height-limited.
- The overflow blocker used unscaled boxes and line height 1 while the PDF used scaled boxes and 1.08, so long addresses were dropped in the PDF with no warning.
- The PDF vector barcode ignored JsBarcode's group `translate(marginLeft, marginTop)`, so bars sat about 1 mm left of the canvas/print output (also on A4).

## Shared geometry model

- `labelContentTransform` (src/layout.ts): ONE scale per axis for all 18 CUSTOM slots; only the offset differs, centred in each slot's allowed interval. The interval is the intersection of the label's own border minus `LABEL_BORDER_CLEARANCE_MM` (0.4) and, for sheet-edge slots, the HP P2055dn safe edge (5.233 mm = 4.233 hardware edge + 1 mm). A4 and other presets are identity.
- Content bounds include a `TEXT_EM_ALLOWANCE_MM` (0.35) so glyph em boxes never poke through the safe edge.
- The barcode scales with the content (no counter-scale). Footprint width = min(box width, natural width x 1.5); only bar height grows. The module check includes the content scale (>= 0.19 mm).
- Preview, Image Print and PDF read the same boxes, transform and fit constants (`TRACKING_TEXT_FONT_PX` 13..6.5, line height 1.16; `CONTACT_TEXT_PADDING_MM` 0.9).

## Before / after (synthetic 40-row run, A4 and CUSTOM PDFs, 3 pages each)

| Measure | Before | After |
| --- | --- | --- |
| CUSTOM outline columns | 62.225 mm equal | 62.225 mm equal (unchanged) |
| CUSTOM outline rows | 41.236 mm equal | 41.236 mm equal (unchanged) |
| CUSTOM cell gaps (page grid) | 0.5 / 0.333 mm | 0.5 / 0.333 mm (unchanged) |
| CUSTOM content width per column | differed (right edge 62.9 / 61.7 / 58.0) | identical (about 57.1-57.2 x 35.7 mm) |
| CUSTOM barcode ink | about 27.2-29.1 x about 7 mm, varied | 27.8 x 8.16 mm, identical |
| CUSTOM tracking font | 4.7-5.4 pt | 7.23 pt |
| CUSTOM border clearance L/R/T/B | uneven, row 0 bottom 0 | 0.67 / 0.40 / 0.69 / 0.82 mm minimum |
| A4 barcode ink | 29.7 x 8.4 mm | 30.5 x 9.76 mm |
| A4 tracking font | 5.63 pt | 8.63 pt |
| Phone | left aligned, clipped at 40.6 mm column | centred with 0.9 mm padding, 11 digits, >= 5.9 mm right clearance |
| Long address | silently dropped in PDF | rendered, or blocked consistently |

Width gain is small on purpose: the divider and the amount column bound the barcode, and quiet zones and module width must stay scannable.

## Permanent regression rules

1. Never give edge slots a different scale from interior slots; only offsets may differ per slot. This supersedes the LP-039 rule that interior rows stay full size.
2. Measure the PDF (`npm run test:label-geometry`), not the HTML. The audit gates equal outlines, equal content size, border clearance >= 0.3 mm, barcode >= 8.0 mm high / 27.5 mm wide on CUSTOM, tracking >= 7 pt, 11-digit phones with >= 1.5 mm clearance, MediaBox, page and label counts, and the locked 63.5 / 42.333 mm pitches.
3. The blocker must use the same transform, font fit and line height as the PDF.
4. Keep MO and label rendering separate. Do not touch `src/mo/`.
5. Barcode decode checks crop exactly the barcode canvas (bars plus its own quiet zones); a wider crop pulls in the divider.
6. The A4 VPL capsule touches the top border (0.1 mm clearance). This is pre-existing and unchanged.
7. `test-evidence/approved-label-layout.png` was re-baselined deliberately for the owner-requested larger tracking text, taller barcode and centred phone.

## Verification

Unit 157/157, `npm run build`, full `tests/browser-smoke.mjs` (preview/print/PDF consistency, Code 128 decode of every value, N500 label sheets), MO N2 PDF/Print smoke, MO receiver-ink and import-reset smokes, geometry audit and visual inspection of first, middle and last pages of both PDFs. The owner's screenshots were not visible to the assistant; the geometry was reproduced from synthetic records.

## Staging release

- Source `fc6f85d` deployed (static `dist` only) to Pages `garden-shop-label-printer-staging` as `44504651-840c-4826-bcbd-cddb5f7975b0` after verifying the Cloudflare dashboard identity (Get Free Seeds, account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`, `gisupp@gmail.com` profile). Rollback: `83397c63-f3e6-4f00-8997-a549d3e46e56` (`62be264`), then `9563b12b-ad84-48b0-ad9d-a8555c4633bd`.
- Live bundle `index-CYmDUUBe.js` / `index-CDNg8l5T.css` equals the local build. Live synthetic 40-row import (0 flagged) with the CUSTOM preset downloaded a 3-page 190.5 x 254 mm PDF; page 1 shows 18 equal labels with long addresses, centred 11-digit phones and the larger barcode/tracking text. No physical print; the live Image Print popup was not re-run (covered by the local browser smoke).
