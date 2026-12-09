# GFS-LP-081 MO Receiver Ink Root Cause, Diagnostics and N76 Acceptance

## A. Receiver root cause (reproduced with synthetic values at the exact saved geometry)
- Saved boxes: Receiver name x 7.65 y 85.78 w 100.72 h 4.8 mm, 10pt, wrapped; Receiver address x 7.65 y 91.82665 w 102.14836 h 12.90402 mm, 7.5pt, wrapped; Intimation Receiver name x 39.65998 y 178.27735 w 67.5 h 4.8 mm, 10pt, unwrapped. Layout schema v2, party-position version 2. None were changed.
- Failing edge: **TOP only**. Text is top-anchored in a `line-height:1.2` line box (16 px for 10pt, 12 px for 7.5pt) inside an 18.14 px / 48.77 px field. Urdu with stacked marks or tall letters paints above that line box while the field keeps unused room below (bottom clearance 1.4–4.4 px). LEFT, RIGHT and BOTTOM never failed for these cases. Reproduced: ink 93×14.75 px top −1.00 px; 45×15.25 px top −0.75 px (bottom +3.64 px). Owner figures (72×17 px in an 18 px field, 214×13 px) are the same class: ink height fits the field height but starts above its top.
- Not a collision: the separate printed-artwork and field-to-field ink overlap checks passed for those cases. It was a field-bounds false positive in the vertical rule, not a genuine overflow.

## B. Repair (validator only; no layout, font, binding or rendering change)
- Vertical rule in `findMoLayoutDiagnostics`: a field passes vertically when the whole ink block is no taller than the field (+0.5 px) **and** its bottom stays inside (+0.5 px). Ink taller than the field, ink below it, and any LEFT/RIGHT excursion still fail. Artwork-overlap, field-overlap, missing-value and Sender CNIC checks are unchanged and fail-closed.
- Before/after (synthetic, px; field 380.67×18.14): ink 93.33×14.75, edges L/T/R/B 0/−1.00/287.34/4.39 → blocked before, PASS after; ink 44.92×15.25, 0/−0.75/335.75/3.64 → blocked before, PASS after; ink 293.28 px wide in a 255.11 px field (right −38.17) → still blocked; ink 272.33 px wide (left −17.22) → still blocked. Sweep: 72 field reports, 3 top-only excursions now pass, 2 genuine horizontal overflows still fail.
- The whitespace-preserving shaped-line measurement from LP-080 is retained.

## C. Privacy-safe diagnostics
- `collectMoInkEdgeReports` (renderer) and an operator-triggered **Export numeric layout diagnostics** button (shown only when validation blocks) write JSON with: renderer version `LP-081.1`, layout revision (FNV hash of field geometry/bindings, no values), field id/source/face/slot/source-row number, X/Y/W/H mm, font pt, bold, wrap, alignment, ink-edge distances (px, negative = outside), overflow direction/distance, and artwork collision coordinates (mm). It never contains names, addresses, phones, tracking, CNIC or cell values; `tests/mo-diagnostics-export-smoke.mjs` asserts sentinel customer strings are absent. Nothing is sent over the network.

## D. Separate 17pt Intimation SenderName (unchanged, font NOT reduced)
- Saved box x 2.80483 y 180.98287 w 33.11459 h 9.99196 mm, 17pt, centered, wrapped. Geometry facts: one line = 27.2 px (≈16.75 px ink); box height 37.75 px holds **one** line; width 125 px holds about 11 Latin characters. Two lines need 48.2 px ink (bottom −12.55 px, ink to y ≈ 194.3 mm) and collide with Tracking (saved box y 191.704 mm); three lines need 71 px.
- This is value-dependent: synthetic “Synthetic Sender N” wraps and is blocked; short values (“Seed N”) pass at 17pt. The owner reported no Sender warning in the real batch, so the conflict is synthetic-only unless the exported diagnostics show otherwise.
- Options if a real value ever blocks (none applied; saved layout untouched): (1) single line by widening to ≤ 57 mm (x 2.8→59.3, left of Phone at x 59.81) and moving down ≈ 2 mm so ink clears the Intimation Receiver name — must be re-checked against name ink; (2) a taller box does **not** help because the second line still reaches Tracking; (3) a font reduction (9pt previously proposed) was declined by the owner and requires fresh explicit approval. Moving the box up collides with printed artwork at x 12.2 mm, y 160.2 mm.
- Do not claim full-layout PASS for a batch whose real sender values wrap; the validator blocks it.

## E. N2/N76 acceptance (synthetic, local, no physical printer)
- `tests/mo-n76-acceptance-smoke.mjs` (`MODE=fit`) uses the full 14-field saved layout (17pt sender kept), 76 distinct synthetic records including Latin, Urdu, mixed script and tall-mark Urdu: validation PASS (76 records / 38 sheets); download 76 pages, every page A4 landscape; first pair 1/39, final pair 38/76 on front and back; PDF-vs-preview raster difference 0.016–0.035 on pages 1, 2, 75, 76; record-8 tall-mark Receiver name/address legible on its writing lines; no duplicate fields; layout storage byte-identical; Print MO Batch opened a `blob:` `application/pdf` (print stubbed). `MODE=long` proves long sender values remain blocked.
- N2 coverage remains `tests/mo-n2-amount-smoke.mjs` and the browser MO group (unchanged source behaviour).

## F. Verification record
- Unit 157/157 (exit 0); `npm run build` exit 0; focused: Receiver 9 cases, whitespace, import-reset race, layout-repair (N100 PDF + print stub), ink sweep, diagnostics export, N76 fit/long all exit 0; browser groups `label` (barcodes 3/18/500/500, 28-page PDFs) and `mo-non-stress` exit 0. No N500 MO run. Evidence was written to the temp directory, not tracked evidence.

## G. Release state
- The Chrome DevTools MCP is not exposed in this session; Dashboard identity, active-deployment/rollback verification, Pages deployment and served-asset/PDF verification are **BLOCKED**, not attempted. Active Pages deployment on record is `9563b12b-ad84-48b0-ad9d-a8555c4633bd`; rollback candidate `5b0fdf8b-a0a2-410d-ae99-2208b209d125`. Rollback of this change: revert the LP-081 commit (renderer vertical rule, diagnostics export, tests/docs); no data cleanup. Monitor HTTP 400 remains separate. No WhatsApp, Admin/API, COD, payment, Meta, Worker, D1, Access, Hoja or routing change.

## H. Accepted protocols (anti-drift)
- Judge overflow by per-edge ink distances and artwork collisions, never by rounded sizes alone. Vertical containment = ink height within field height and bottom inside; horizontal and bottom stay strict.
- Never rewrite approved saved layouts, shrink fonts silently, disable validation or force PDF/Print. Request fresh approval for any font change.
- Diagnostics are numeric-only and operator-triggered. Use distinct synthetic records for acceptance; do not inspect populated customer tabs.
