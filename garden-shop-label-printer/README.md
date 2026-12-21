# Garden Shop Label Printer

LP-078 local verification: transactional synthetic A/B/invalid/A import and nine Receiver ink cases pass; N76 amount-only PDF downloads with 76 pages and pairs 1/39 and 38/76. Full browser regression, distinct-value N76 print acceptance and staging release remain incomplete; see `docs/MO51_LP078_DECISIONS.md`.

LP-079 additionally fixes a superseded oversized import race and tests saved presets, cancellation and delayed imports. The independent label, MO and N500 groups and distinct-record N76 synthetic PDF/print test passed locally; current evidence and remaining limits are recorded in `docs/MO51_LP079_DECISIONS.md`.

LP-080 preserves inter-word whitespace when measuring shaped MO text. The owner-reported Receiver warnings remain unproven for the actual batch, and the saved layout is unchanged; see `docs/MO51_LP080_DECISIONS.md` for the synthetic-only evidence and approval gate.

LP-081 identifies the Receiver warnings as top-edge ink false positives (tall Urdu marks above the line box), repairs only the vertical validator rule, adds an operator-triggered numeric-only layout diagnostics export, and records the N76 acceptance and the unresolved value-dependent 17pt Sender geometry in `docs/MO51_LP081_DECISIONS.md`. Rollback: revert the LP-081 commit.

LP-084 deploys 62be264 to the existing staging Pages project (`83397c63`, rollback `9563b12b`) and records live import, Receiver, N2 and owner-sample N76 PDF results; N76 live Print remains unverified. See `docs/MO51_LP084_RELEASE_REPORT.md`.

LP-085 verifies N76 Print MO Batch live with no source change (popup targets the exact 76-page PDF blob; dialog requested and cancelled unprinted). See `docs/MO51_LP085_PRINT_ACCEPTANCE.md`.

LP-086 corrects label geometry: one shared content scale for all 18 CUSTOM slots, equal columns/rows, larger barcode and tracking text, centred 11-digit phone, with a PDF-measuring gate (`npm run test:label-geometry`). MO is untouched. See `docs/MO51_LP086_LABEL_GEOMETRY.md`.

LP-087 makes Preview, Image Print and PDF one resolved geometry (shared transform, fit table, baseline model, exact-width strokes, Bold 700 without kerning) and moves development output to `F:\Garden-Shop-Label-Printer-Workspace`. Gates: `npm run test:label-parity` and `npm run test:label-overlay`. MO is untouched. See `docs/MO51_LP087_GEOMETRY_PARITY.md`.

LP-088 makes every label internally identical: one transform and one compact layout (`SAFE_FRAME_LAYOUT`) inside the largest common printer-safe rectangle for all 18 CUSTOM slots, proven per slot in Preview, Image Print and PDF with `npm run test:label-uniformity`. MO is untouched. See `docs/MO51_LP088_GEOMETRY_UNIFORMITY.md`.

LP-089: A4 PDF, Image Print and Sheet Preview were re-measured against each other (content fills the 65 x 44 mm label, MediaBox 210 x 297 mm, no preset-switch drift); no geometry change was needed. `npm run test:label-preset-switch` now guards CUSTOM -> A4 -> CUSTOM switching and repeated PDF downloads. See `docs/MO51_LP089_A4_GEOMETRY_DECISION.md`.

Independent browser-based spreadsheet import, label preview, A4/custom print/PDF, and privacy-minimized operational monitoring. This application does not connect to the existing Garden Shop order systems. Excel parsing uses `read-excel-file` in-browser; files are not sent to the monitoring service.

## GFS-LP-040 Tracking Prefix and Commission Rules

- Tracking classification trims and normalizes case/whitespace for the prefixes `RGL`, `UMS`, `VPL`, and `VPP`. It never changes the actual tracking value passed to Code 128. Unsupported prefixes fail closed with an editable error; they never get an assumed VPL fee.
- RGL/UMS omit the whole amount box and use its top-right space to show destination city/province prominently. They do not calculate commission; any declared amount in the source is ignored for label display.
- VPL/VPP use their own heading and display `declaredAmount+commission` on one line: the declared value is bold/prominent and the fee is lighter at 30% of the fitted main font. The fee is label display only and must not modify order payment/COD amounts.
- VPL/VPP require an entered, positive whole-rupee amount no higher than Rs. 100,000. Plain digits, standard comma grouping, and legacy `Rs`, `COD`, `VPL`/`VPP`, `/-` notation are accepted; missing, zero, negative, decimal, malformed and over-limit inputs block output with a clear correction path. No silent amount cap or amount rewrite.
- Exact commission in integer rupees: add Rs. 100 per complete Rs. 20,000. A zero remainder adds Rs. 0; a positive remainder below Rs. 10,000 adds Rs. 75; Rs. 10,000 to below Rs. 20,000 adds Rs. 100. Maximum Rs. 500. The same validated display model drives Image Print and Save PDF.
- Preserve the expanded LP-039 label layout and outer sheet/cell geometry below. HP P2055dn protection is page-edge-aware (5.233 mm target), affects only content at sheet edges, and is not borderless printing. Do not reduce all labels or fields to accommodate commission.

## MO-51 Local Preview and PDF Packet (I2/I3/LP-047)

- `MO Print` is a separate paired preview, blank manual-completion PDF packet, and visibly marked user-confirmed DRAFT packet for selected valid VPL/VPP records. It uses the uploaded blank two-sided MO-51 artwork, locally bundled Noto Naskh Arabic, I1 cut-and-stack pairing and the same renderer for PDF raster content. Existing label data and label output are unchanged. RGL/UMS/unknown/invalid rows are excluded with reasons.
- The form source declares 148 × 220 mm despite its A5 title. I2 uniformly scales each complete source face into a 148.5 × 210 mm half of A4 landscape. The original uploaded file remains unchanged. I3 adds a blank manual-completion packet; LP-047 adds MO-session candidate review. All mapping fields default blank and a user must explicitly confirm candidates/manual text. Any populated DRAFT PDF is prominently marked `USER-CONFIRMED DRAFT · NOT POSTAL VERIFIED`; it is not an official completed order. No print action is enabled.
- Sender CNIC # is optional and volatile within the MO Print session. Accept 13 digits with optional hyphens, preserve leading zeroes, and display in 5-7-1 groups. Blank is allowed; invalid nonblank input withholds the paired preview/export. The app never persists, logs, transmits, imports it, adds it to labels, or copies it into another party's form fields. It appears in an explicitly downloaded MO PDF only when entered by the user. Tests use synthetic identity values only.
- LP-046's authoritative mapping is original HTML section 1 = FRONT (Month Stamp, VP/service, amount, sender/receiver and intimation; optional sender CNIC) and section 2 = BACK (M.O.-51 Revised title, Pakistan Money Order, office, stamps and signatures). PDF page 1 is front, page 2 back, repeated per sheet. This visual face mapping does not approve a physical duplex flip/rotation. Unresolved postal roles and unknown MO fields remain blank; local preview/PDF is not official-form, staging, audit, payment, postal or physical-printer acceptance.
- Official Pakistan Post public pages confirm VPL/VPP article-side service descriptions and fees, but not mapping parcel sender/receiver to MO remitter/payee or whether COD declared principal belongs in MO “For Rs.”. The 48-field unresolved register is `docs/MO51_LP047_FIELD_REGISTER.md`; the blank manual-completion packet remains separate.
- LP-047 candidate controls are explicitly user-confirmed for that MO session only. They do not certify legal roles or which fields are mandatory. Manual amount words, MO number, offices, postcodes, dates, stamps and signatures remain blank. Field provenance and official-document blockers are recorded in `docs/MO51_LP047_DECISIONS.md`.

## MO-51 Mapped Layout and Batch Output (LP-048/049)

- The separate MO-51 layout editor lets the user drop imported source fields onto either face, move/resize/align/wrap text and adjust its font. The origin is the top-left of one 148.5 × 210 mm half in millimetres. The editor supports paired front/back, front-only, back-only PDFs and the local `Print MO Batch` browser-print flow. The blank manual-completion packet and LP-047 user-confirmed DRAFT path remain separate. A mapped layout does not assert official postal meaning or acceptance.
- Cut-and-stack uses `S = ceil(N/2)`: sheet `i` places eligible row `i` left and `i+S` right when present, on matching front/back slots. Each paired sheet emits front then back. An odd final right half is blank on both faces. The supplied form's section 1 is FRONT and section 2 is BACK; physical duplex rotation remains configurable but uncalibrated.
- Layout persistence contains only field/source IDs and geometry. Import mapping persistence contains only source header names. Customer rows and Sender CNIC are not stored with either definition. Sender CNIC remains optional, front-only, pinned and volatile to the MO session. Record values are incorporated only in a PDF the user deliberately downloads/prints.
- The user-tested workbook header mapping is recorded without customer values in `docs/MO51_LP049_DECISIONS.md`. `Order Date` numeric Excel serials use the workbook date system and the user-selected `DD-MM-YY` Month Stamp format. Phone text cells preserve their leading zeroes. Addresses retain a raw-source restore copy; display normalization collapses layout whitespace and standardizes only a fixed list of common English address terms while preserving other text/Urdu.
- `COD` maps only to validated declared principal; commission/fees remain separate. Missing source data and overflow block the mapped batch rather than being invented, silently dropped or truncated. The reusable source mapping is not legal role/field verification; unknown official roles, date semantics, postal-required fields and signatures remain unverified.
- Mapped MO PDF generation records `PDF_GENERATED` through the existing monitor path only after a PDF blob is produced. The audit payload contains eligible row and page counts only; no source values, names, phone numbers, addresses or CNIC are sent. A monitor error never cancels or fabricates the local PDF.
- Permanent decision, local actual-workbook verification and synthetic regression evidence: `docs/MO51_LP048_DECISIONS.md` and `docs/MO51_LP049_DECISIONS.md`. The browser suite tests N=1,2,3,5,50,99,100,101,500; paired/front/back output; the N=100 1/51 and 50/100 cut-stack boundaries; N=500 populated PDF performance/cancellation; print popup; and preview/PDF MediaBox parity. All committed test data remains synthetic.
- Local PASS is not authenticated staging/audit/served-asset acceptance, physical printer/duplex calibration or official postal acceptance. Chrome DevTools MCP availability, authorized account/Access and physical printing remain distinct release gates. Verify the exact account in CLI and Dashboard before any Cloudflare mutation; preserve Access and never upload the real workbook/customer data.

## MO-51 Layout Editor Improvements (LP-051)

- The mapped-layout editor fits both A5-half previews within its available workspace on narrow and wide screens. Fit-to-width and zoom are screen-only; they do not alter saved millimetre geometry or PDF/printer dimensions. Source/property panels remain reachable, and the canvas may scroll when zoomed beyond fit.
- Palette fields can be dragged or selected then placed by clicking a face. Placed fields support pointer move and corner resize. The editor shows the selected sample value separately from its source-binding label; duplicate same-source placements at the same location select the existing field.
- Font-size +/- and numeric controls, wrap/alignment, and bold styling apply to the shared layout. Existing saved definitions without `bold` remain compatible and load as non-bold. Layout persistence contains only definitions, source IDs and geometry; it never stores sample/customer values or Sender CNIC.
- **Preview Final MO** opens a clean rendered front/back preview without editor controls, binding badges, or handles. It supports sample/sheet navigation, selected-field formatting, PDF download and print. Opening the preview does not automatically invoke the browser print dialog.
- Before mapped output, validation blocks missing sources, overflow, or geometric intersections between mapped fields and the pinned session-only Sender CNIC. Correct the layout rather than relying on clipped, overlapping or invented values. Blank/manual-completion and explicitly user-confirmed DRAFT paths remain separate; no official postal role or acceptance is implied.
- LP-051 decisions and synthetic local regression evidence are recorded in `docs/MO51_LP051_DECISIONS.md`. Local tests/build/browser checks do not establish staging acceptance, audit-chain acceptance, physical duplex/printer calibration, or official postal acceptance. Do not deploy LP-051 while the recorded Access-session and audit-contract blockers remain unresolved.

## LP-059 MO PDF popup lifecycle

- `Print MO Batch` verifies the popup's exact generated blob URL and `application/pdf` content type before calling `print()`. After verification, keep that blob URL available while the browser PDF viewer is open; Chrome may replace the popup target, so `popup.closed` polling is not a reliable early-revocation signal.
- Revoke the URL on explicit failure, or after the bounded 30-minute fallback. The local browser regression fetches and parses the PDF after the viewer has opened; this is a local lifecycle check, not staging or physical-print acceptance.
- LP-059's N42 staging run used synthetic records only and rendered a 42-page PDF, but the blob became unreadable while the PDF viewer remained open. The targeted polling removal is locally validated and still needs a staging retest. Do not change the monitor Worker/D1 or spoof the `PDF_GENERATED` template version to bypass its separate HTTP 400 contract blocker. See `docs/MO51_LP059_ACCEPTANCE.md`.

## LP-060 Final MO layout repair

- The default layout remains intentionally empty. Only an explicitly selected palette source creates a field; new fields receive source-appropriate initial size/font/wrapping and remain editable. This improves first placement without silently binding records or rewriting customized layouts.
- Edit overlays and binding tags are translucent so they do not paint over printed artwork. The editor carries each saved millimetre coordinate; the clean preview/PDF use that same geometry. Text is not silently clipped, shrunk or truncated; output diagnostics remain fail-closed.
- Legacy Sender/Receiver correction is transactional: save must succeed before the current in-memory layout changes. A storage failure leaves the old definition and PDF/print correction gate intact. Successful correction preserves IDs, bindings, custom dimensions, font, weight, alignment, wrapping and unrelated fields.
- Print MO Batch still verifies the exact generated blob URL and `application/pdf` before printing. After verification, do not revoke based on `popup.closed`/`pagehide`; retain the blob through viewer close and apply the bounded 30-minute cleanup. Local popup/visual evidence and staging status are recorded in `docs/MO51_LP060_DECISIONS.md`.

## LP-061 Mapped MO output unblock

- Existing mapped layouts are checked against every selected source row and both active print faces before mapped Download/Print controls enable. The check measures rendered grapheme boxes, source-text bounds and non-line static artwork boxes; the explicit declared-principal box is the only principal overprint allowance. Editor labels/handles are never part of printable measurements.
- `Repair Layout` is MO-only and opt-in: it creates a proposed source-preserving layout, shows a clean preview and all-record validation, and leaves the current saved layout unchanged until **Apply Repair**. Apply persists field definitions only. Unsupported/ambiguous/back/Intimation fields remain unmoved with direct-adjustment diagnostics; no default bindings or customer/CNIC values are introduced.
- The validated N100 synthetic flow downloads a 100-page A4-landscape PDF and opens that generated PDF blob for Print MO Batch. Lower Intimation amount/date/tracking/Receiver anchors are source-profiled when explicitly mapped. See `docs/MO51_LP061_DECISIONS.md` for visual proof, coverage and remaining staging/audit gates.

## LP-062 Existing-layout recovery and staging status

- Use **Review Layout → Repair Layout → Preview Changes → Apply Repair → Download/Print**. The proposal does not change the saved layout until Apply; full-batch errors continue to block both output actions. Direct adjustment is available for unresolved mapped fields.
- This section records the earlier LP-062 checkpoint, when the official MCP tool was unavailable and the live Dashboard had not been checked. LP-063's refreshed deployment/authentication state is recorded in `docs/MO51_LP063_DECISIONS.md`.

## LP-063 Final MO print unblock

- Build the static app with the Dashboard-listed staging Monitor/Admin origins, and upload `dist/` only. LP-063 adds safe explicit font proposals for legacy oversized fields and a separate lower-Intimation Price Payable slot for `sourceAmount`; declared principal still uses only the validated principal source, never commission.
- Existing saved layouts stay unchanged until Apply. LP-063 found a lower-Intimation SenderName duplicate overlapping protected stamp artwork; the owner later explicitly approved removing only that duplicate in LP-064, leaving the lower Sender-block field and the 15 approved adjustments intact.
- A fresh same-profile staging tab must be structurally empty before synthetic import. Do not touch the existing populated/shared tabs. See `docs/MO51_LP063_DECISIONS.md` for the verified deployment, live Access gate and saved-layout issue.
- Keep `PDF_GENERATED` HTTP 400 separate; do not change Worker/D1/Access policy or spoof versions.

## LP-064 Field duplication and responsive N100 validation

- Saved MO field IDs must be unique. Clean preview/PDF output contains exactly one value node per configured field ID in each intended form slot and no editor badges, handles or selection overlays. Repeated sources are allowed only at distinct designated MO positions; never deduplicate by matching text, since values may intentionally repeat between the main form and lower Intimation.
- Keep the upper Receiver / lower Sender order and optional Sender CNIC on the Sender identity line. `declaredPrincipal` remains commission-excluded; `sourceAmount` remains the separate lower Price Payable source. Preserve stamps/signatures and all approved field bindings/positions unless a specific collision is independently demonstrated.
- Full-batch validation caches static artwork geometry only for the duration of one check, keyed by face/rotation/slot. It never caches record values. Report progress after every face, force layout after font readiness, and use a task yield rather than animation-frame-only waits in background tabs. Keep output disabled after cancellation until a fresh validation passes.
- Local synthetic verification: N100 first pair 1/51, last pair 50/100; 100 paired PDF pages over 50 A4-landscape sheets. The repaired-layout check recorded 4 static-artwork measurements / 196 cache hits and 4.365 s. N2/N42/N100/N500, browser/PDF and existing-label regressions are recorded in `docs/MO51_LP064_DECISIONS.md`.
- LP-064 is deployed to staging as `f5f40d5f-4d68-4693-9da6-0024ca249f19` (rollback `4fe92786-94b7-43e5-aca6-4a337bf98648`). A fresh empty synthetic tab served the LP-064 JS/CSS markers; N100 validated in 9.111 s. Clean preview has no editor controls. The final staging PDF download was started but its completion/print target could not be verified after MCP disconnected; the earlier pre-LP-064 staging blob target and the final local PDF/print regressions passed. Physical duplex/postal checks remain untested. The Monitor `PDF_GENERATED` HTTP 400 remains separate.

## LP-065 Amount fidelity, glyph validation and PDF timing

- In Edit fields, the preview iframe is the only paint source for field values. Editor overlays retain selection outlines, resize handles and binding labels, but never paint a second value. Clean preview/PDF contain one value node per configured field ID/half.
- The shared text span uses full field width and inherits saved `text-align`, font, bold and wrapping. The PDF overlay clones the same rendered field style. `declaredPrincipal` remains commission-excluded; `sourceAmount` remains separate on Price Payable.
- Overflow/collision checks use Canvas actual-ink metrics positioned from the CSS line-box baseline; Range rectangles identify wrapped-line indexes, not the ink's vertical origin. Actual glyph overflow and static-artwork intersections still block. Repeated diagnostics are grouped by affected-record count while every selected face is checked. Only the Month Stamp border is allowed to receive `orderDate`; its printed label remains checked.
- PDF rendering generates paired HTML once per sheet, parses overlay DOM once per face, runs one local field check per raster, reuses static artwork only, and does not cache row-value overlays across records. Phase timing separates validation, DOM preparation, html2canvas, raster readback/image encoding, PDF assembly/save, and browser download.
- Synthetic evidence: N2 shows one centered `550` per form and a matching 2-page PDF raster; N42 pairs 1/22 and 21/42; full-layout N96 pairs 1/49 and 48/96; N100 pairs 1/51 and 50/100. N96 local PDF download is about 40.5 s, versus the owner-reported 5–7 minutes. N2/N42/N96/N100 and the final original-label regression are recorded in `docs/MO51_LP065_DECISIONS.md`.
- LP-065 source is live as Pages deployment `3a683220-964b-4eaa-b624-433f6263c620` (`e2b2df8`). LP-070 verified it read-only. Live MO/label acceptance remains blocked until a demonstrably empty synthetic-only state is available in the authorized profile; the Monitor HTTP 400 remains separate.

## Chrome MCP Profile Policy (LP-070)

- Use official Chrome DevTools MCP with the already-open, authorized `gisupp@gmail.com` Chrome profile and authenticated session. Call `chrome_devtools.list_pages` first; do not launch duplicate Chrome, another profile, Incognito or an isolated browser.
- Before a Cloudflare mutation, verify the authenticated identity and correct account. Never access credentials/cookies/tokens or inspect, snapshot, export, change or reuse customer records in a populated tab or restored application storage.
- Staging synthetic acceptance requires a demonstrably empty, test-only application state. A new same-profile tab is not proof of isolation. If that state cannot be established safely, stop that acceptance gate without reading values. A supported MCP reconnect is limited to one attempt; never bypass Access.
- Preserve production security and all existing protected-system rules. Full policy: `RULES.md`, **CHROME MCP PROFILE POLICY**.
- LP-070 MCP page listing found the authenticated Get Free Seeds Dashboard (`cb5066a6d71ecdee0bd7ed8aacb4d3c2`) and an existing staging tab. The staging tab was not inspected because its stored application state was not independently established as synthetic-only. N2, N100 PDF/Print MO Batch and existing-label staging acceptance are therefore **BLOCKED / NOT TESTED**; no deployment or protected-service change was made. See `docs/MO51_LP070_DECISIONS.md`.

## City Ink-Bounds Correction (LP-072)

- The saved City field is `x=78.65, y=95.38, w=29.72, h=4.8 mm`, 10 pt, left aligned and wrapped. On Urdu glyphs, Chrome Range bounds can begin 4 px above the CSS line box; using `Range.top` as a font baseline falsely put actual ink 0.85 px outside an 18.14 px field. Layout validation now positions Canvas ink metrics from the text span's CSS line-box baseline and uses Range geometry only to identify wrapped lines. No tolerance was widened; true out-of-field glyphs and protected-artwork collisions still block. See `docs/MO51_LP072_DECISIONS.md`.
- LP-072 local synthetic N2, 76-record/38-sheet and N100 checks exercise the saved City geometry and affected Urdu-script shapes. Live staging N2 PDF/Print MO target and N76 validation passed on the deployed source; N100 PDF parsing/raster verifies pairs 1/51 and 50/100. Deployment, served assets, rollback and label regression evidence are in `docs/MO51_LP072_DECISIONS.md`.

## Import Reset and Receiver Validation (LP-076)

Selecting a workbook is transactional: the file is parsed first and only a valid file atomically replaces the active batch (rows, selection, MO state, validation state, pending PDF/print work); invalid or superseded imports leave the existing batch intact, and the same filename can be re-selected. Saved layouts, saved mapping presets and printer settings persist; record values and Sender CNIC are never stored. MO text-fit validation now uses true painted ink per line instead of rounded canvas metrics. Details: docs/MO51_LP076_DECISIONS.md. Tests: `npm run test:import-reset`, `npm run test:mo-receiver`.

## MO PDF Optimization Decision (LP-074)

- The legacy PNG renderer remains the production default. Predictor-15 increased full-form N2/N76 PDF size; direct RGBA overlay runs were pixel-identical in a warmed N76 comparison but had variable timing, so no raw mode is released by default. Grouped crops were also rejected after N2 regressed.
- Local same-layout N76 legacy output was 3.61 MB / 142.7 s; the direct-overlay candidate ranged 3.58–3.61 MB and 66.6–240.3 s across runs. These runs do not establish a reliable speed or size improvement against the owner-reported staging baseline of 22.1 MB / ~233 s. See `docs/MO51_LP074_DECISIONS.md`.
- N100 local PDF parsing/raster verified page 1 pair 1/51, page 99 pair 50/100 and page 100 back; an N3 odd batch verified the blank right half. Full unit suite passed 157/157 and build passed. Staging was not changed while the optimization candidate failed the release gate; `legacy-png` remains default.

## MO-51 Sender/Receiver Front Positions (LP-052)

- On MO FRONT / HTML section 1, the complete Receiver block (Urdu caption, receiver name/address/phone lines and its postcode boxes) is upper; the complete Sender block (Urdu caption, sender name/address/contact lines, optional Sender CNIC line and postcode boxes) is lower. The form's BACK / HTML section 2, stamps, and imported sender/receiver values are unchanged. The renderer moves presentation blocks only; mapping sources are never exchanged.
- Sender CNIC is still optional, Sender-only, MO-only and volatile to the current session; it is pinned into the lower Sender identity block and never added to saved layout bindings, customer records, logs or monitoring.
- New layouts use schema v2 with explicit current party-position version. Pre-LP-052 schema-v1 layouts load without loss and show a one-click **Correct Sender/Receiver Positions** action when old placements are detected. The correction translates only Sender fields still in the old upper region and Receiver fields still in the old lower region by the existing 27 mm block offset; it preserves field IDs, bindings, dimensions, font, weight, alignment, wrapping, all other front fields and the entire back layout. Out-of-bounds correction fails without changing the saved input. PDF and print are blocked until the correction succeeds.
- The mapped A4 sheet remains 297 × 210 mm landscape, two 148.5 × 210 mm halves, paired by the existing cut-and-stack `ceil(N/2)` rule. Fit/zoom are view-only; mapping, principal, exact tracking and row identity are unchanged. No commission is added and no postal field is invented or claimed to be officially verified.
- LP-052 tests and synthetic raster evidence are recorded in `docs/MO51_LP052_DECISIONS.md`. They do not verify staging, physical duplex alignment or official postal acceptance.

## LP-053 Secure Staging Release Gate

- Source LP-052 is pushed at `248e8c8b0b65591d78095f0442849f65bccfe1d3`. Local LP-051/052 tests and build passed at that source. The current staging Pages deployment remains LP-050 (`f2141840-4291-496d-909f-93131b0fb9de`, source `b0671ed`); the prior successful Pages deployment is `13081dbe-5090-4ad5-97bb-7ea5eafd9931`. CLI history is not Dashboard confirmation of the active version.
- LP-050 exposed an Access session cookie. Do not reuse or disclose it. Cloudflare documents application-scoped token revocation at Zero Trust → Access controls → Applications → select the verified staging Access application → Edit → **Revoke existing tokens**. Verify the Get Free Seeds account and exact application/hostnames first; this action revokes that application's sessions without changing policy. Wait for invalidation, then authenticate in a fresh isolated context and verify the Dashboard identity before staging work. If authorized Dashboard controls are unavailable, remain local-only.
- A CLI-only identity/project check is not Dashboard identity or permission verification. The existing Monitor Worker still rejects `PDF_GENERATED` for `gfs-paper-presets-v4` with HTTP 400; this is an independent audit gate and must not be bypassed by a Worker edit or template-version spoof.
- Full security/release state and the precise owner action are in `docs/MO51_LP053_RELEASE.md`. No LP-053 deployment or staging acceptance is claimed.

## LP-054 LP-052 Protected Staging Attempt

- Source remains `248e8c8b0b65591d78095f0442849f65bccfe1d3`; read-only Wrangler confirms Get Free Seeds account `cb5066a6d71ecdee0bd7ed8aacb4d3c2` and the existing Pages project. Latest CLI history is still LP-050 deployment `f2141840-4291-496d-909f-93131b0fb9de` (source `b0671ed`); prior successful rollback is `13081dbe-5090-4ad5-97bb-7ea5eafd9931`.
- The owner reports successful app-scoped Access token revocation and fresh login to the staging Import screen; do not retest or reuse the exposed token. No staging deployment has yet occurred in LP-054. Official Chrome DevTools MCP is configured but `chrome_devtools.list_pages` was not exposed; without it, do not automate staging or bypass the authenticated browser.
- Same-HEAD unit/build/browser+PDF/original-label regressions pass. LP-052 static release and staging acceptance remain pending the browser-bridge recovery and mandatory identity/page inspection. Audit HTTP 400 remains a separate Worker contract blocker; physical duplex remains unverified. Full diagnostics: `docs/MO51_LP054_RELEASE.md`.

## LP-055 Chrome MCP Recovery and Release Gate

- Expected HEAD `1d05f5bdedf667acd8aa93be01cb4cb48ac635b7` is on the target branch. Unit tests pass 140/140 and the staging-configured build passes. LP-054 browser/PDF and original-label evidence remains applicable because printer source, tests and package manifests are unchanged; existing generated evidence was not rewritten.
- The official `chrome-devtools-mcp@1.13.0` registration is enabled, but the current VS Code gateway log contains only `Initialized` and this agent has no `chrome_devtools.list_pages` action. The only supported next action is VS Code/Kilo **Developer: Reload Window**; after recovery, `list_pages` must be the first browser action.
- Wrangler read-only identity and the existing Pages project pass. Dashboard identity, active deployment and verified rollback remain unconfirmed; therefore LP-055 did not deploy or run authenticated staging acceptance. The staging-configured `dist` must not be published until those Dashboard gates pass.
- The Monitor's prior `PDF_GENERATED` HTTP 400 for `gfs-paper-presets-v4` remains an independent audit blocker. No Worker, D1, Access, Admin/API, WhatsApp, COD/payment, Meta or production change occurred. Details: `docs/MO51_LP055_RELEASE.md`.

## LP-056 Staging Release and Acceptance

- Official `chrome_devtools.list_pages` was available after the VS Code/Kilo reload. Dashboard identity and the existing Access app/policy were verified without mutation. Static staging deployment `5307cf95-851e-4757-b341-becfeaae1788` is successful from source `eba513247c580ba5120c01e9fc17eabf3e485586`; the pre-release successful version `f2141840-4291-496d-909f-93131b0fb9de` is the rollback reference.
- Fresh unit tests pass 140/140 and the staging-endpoint build passes. Authenticated synthetic N42 import, first 1/22 preview, front/back role separation, legacy correction, editor interactions, session-only optional CNIC, and clean A4 preview were partially accepted.
- Staging print acceptance stopped when the newly opened Print MO Batch popup rendered a pre-existing populated label view instead of PDF. The tab was not edited or exported and was closed; do not share the session/tool output because one snapshot incidentally exposed customer data. N42 final pair, N100, actual PDF raster, and staging original-label regression remain unverified.
- Monitor `gfs-paper-presets-v4` `PDF_GENERATED` HTTP 400 remains blocked; a synthetic `FILE_PROCESSED` request also failed with `ERR_QUIC_PROTOCOL_ERROR`. No Worker/D1/Access/other protected system changed. Details: `docs/MO51_LP056_RELEASE.md`.

## LP-050 protected staging state

- Static LP-050 source `b0671eddaacff76cb67f82ebff2a56319ccb128a` is deployed to the existing staging Pages project as deployment `f2141840-4291-496d-909f-93131b0fb9de` (15 static assets, no Worker). The pre-release successful deployment `13081dbe-5090-4ad5-97bb-7ea5eafd9931` is the immediate rollback target; Access and the stable URL are unchanged.
- Synthetic staging N=42 import, per-batch source mapping, field binding/preview and a 42-page paired PDF passed. The existing browser-local saved mapping profile was left unchanged; synthetic batch mapping selected `Order Reference/ID` instead of a prefilled `Order Date` for Order ID. The reusable 11-field layout remains saved as definitions-only (source IDs/geometry); update and save the import header map after reauthentication before future imports.
- **Staging acceptance is blocked:** the existing monitor Worker rejects the actual mapped-PDF `PDF_GENERATED` event with HTTP 400 because its allowed template versions are `gfs-a4-18-v2`/`v3`, while this app emits `gfs-paper-presets-v4`. The event is not appended; the audit summary was `VERIFIED` before the synthetic run only. Do not change the Worker/Access or relabel the MO form to force acceptance. Stage Print MO Batch, existing label flow and post-event audit-chain verification remain untested.
- The staged synthetic batch had a pre-existing device mapping preset that assigned `Order Date` to `Order ID`; the test corrected that column for the current batch without saving over the user's preset. Correct the saved source map in the Import screen before relying on it for future batches.

## Local development

Requires Node.js 20.19+ and npm. The automated browser/PDF screenshot smoke also requires Node.js 22.13+ and Google Chrome (or set `CHROME_PATH` to a compatible Chrome binary).

```powershell
cd "D:\free seeds\garden-shop-label-printer"
npm.cmd ci
npm.cmd run dev
```

Open the loopback URL shown by Vite. The default local mode has no monitoring backend configured; imports, previews, printing and PDF generation remain local. The app does not retain customer rows after the tab closes.

## Build and tests

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
npm.cmd run test:label-geometry
```

`test:browser` starts an isolated Vite server, imports synthetic `.xlsx` and `.csv` files, verifies A4 and custom grids, compares preview/browser-print/PDF geometry, checks both PDF MediaBoxes, decodes all 500 A4 and all 500 custom Code 128 values over every sheet, creates/rasterizes 1- and 28-page PDFs for both presets, and saves synthetic screenshots under `test-evidence/`. PDFs there are git-ignored. No customer fixture is used.

## Reinstalled Windows Toolchain (2026-11-16)

- Node.js 24.22.3, npm/npx 11.19.1 already existed portably at `E:\DevTools\Node\node-v24.22.3-win-x64`; no reinstall was needed. That directory was appended to USER PATH, retaining `F:\Git\cmd`. New PowerShell resolves `node`; use `npm.cmd`/`npx.cmd` because execution policy remains `Restricted` and was not changed.
- npm cache is `F:\npm-cache`; npm prefix remains with the existing portable Node install on E:. No global package was installed. Git 2.56.1 and Git Credential Manager 2.9.1 are on F:; GCM verified `gardenshop`.
- Chrome 157.0.8103.79 and Edge 157.0.4341.60 are already installed on C:. Project lockfile, node_modules, Vitest, Playwright and ZXing are present; no `npm ci` or browser download was needed. The project-local Wrangler is 4.149.0; no global Wrangler install was made.
- Fresh-environment validation: 42/42 unit tests, TypeScript/Worker/Vite build, and the complete Playwright browser/PDF suite PASS, including A4/custom 500-label barcode decoding and 28-page PDF pagination. Wrangler `whoami` now confirms `Get Free Seeds` / `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; explicit-account read-only inventory confirms the existing Pages project, monitor Worker, and audit D1. Dashboard identity/Access were not freshly inspected because Chrome DevTools MCP is not exposed. No Cloudflare mutation/deploy occurred.
- Kilo Code 7.8.27 has an additive USER-level `C:\Users\nazim\.config\kilo\kilo.json` registration pinned to official `chrome-devtools-mcp@1.13.0`, launched with the absolute Node/npx path and F: npm cache. The current VS Code/Kilo host started before this config was added; `KILO_EXPERIMENTAL_DISABLE_FILEWATCHER=true`, and a fresh Agent Manager local session still did not expose `chrome_devtools.list_pages`. A full Kilo window reload is needed. The DevToolsActivePort marker exists, but its contents and the Chrome remote-debugging permission UI were not inspected.

## Staging Build

The default build is intentionally local-only. Before building assets for the authorized staging Pages project, configure the public monitor and Admin URLs in the build environment; do not set `VITE_MONITOR_URL` to an empty value or the deployed app will disable monitoring:

```powershell
$env:VITE_MONITOR_URL = "https://garden-shop-label-printer-monitor-staging.get-free-seeds.workers.dev"
$env:VITE_ADMIN_URL = "https://getfreeseeds-admin-staging.get-free-seeds.workers.dev/"
npm.cmd run build
# From dist only: use Wrangler CWD=dist (no Worker config is present there).
Set-Location "D:\free seeds\garden-shop-label-printer\dist"
$env:CLOUDFLARE_ACCOUNT_ID = "cb5066a6d71ecdee0bd7ed8aacb4d3c2"
npx.cmd --no-install wrangler whoami
npx.cmd --no-install wrangler pages deploy . --project-name garden-shop-label-printer-staging --branch main --commit-hash 880736940168eccb0b2e2de4cd4ee35e25fa7781 --commit-message "GFS-LP-040 VPL VPP commission layouts" --commit-dirty false
Set-Location "D:\free seeds\garden-shop-label-printer"
Remove-Item Env:CLOUDFLARE_ACCOUNT_ID
Remove-Item Env:VITE_MONITOR_URL
Remove-Item Env:VITE_ADMIN_URL
```

Recheck account identity and the Dashboard before each Cloudflare mutation. Confirm the new production deployment and perform a fresh-cache browser check for `Audit service configured` before treating the deployment as ready.

## Approved Geometry and Content Rules

- **HP P2055dn content protection:** custom-sheet content transforms are calculated per slot against the complete sheet's printable bounds. Only the outer rows/columns need the 5.233 mm safe-edge adjustment (4.233 mm driver-reported non-imageable edge + 1 mm allowance); interior labels retain the full content layout. Image Print and Save PDF use the same slot transform. This protects content from the measured hardware margin but does not make the printer borderless; keep the exact sheet and cell geometry below unchanged.
- **A4 preset:** portrait 210 × 297 mm; 65 × 44 mm labels; 3 × 6; 1 mm gutters; x starts 6.5, 72.5, 138.5 mm and y starts 14, 59, 104, 149, 194, 239 mm. The PDF MediaBox is 595.2756 × 841.8898 pt.
- **Custom preset:** portrait 190.5 × 254 mm; 63 × 42 mm labels; exactly 18 per sheet; horizontal gap 0.5 mm and vertical gap 0.333 mm. Nominal x starts are 0.25, 63.75, 127.25 mm; y starts are 0.1675, 42.5005, 84.8335, 127.1665, 169.4995, 211.8325 mm. The PDF MediaBox is 540 × 720 pt. Browser CSS grid measurements may vary by less than 0.03 mm from nominal due to subpixel layout; PDF coordinates use exact millimeter constants.
- The custom sheet has only 0.25 mm side and 0.1675 mm top/bottom margins. The UI warns that many printers/drivers will clip it; use compatible near-edge hardware and calibrate on plain paper before label stock. Preset switching changes layout only, never imported orders or reserved tracking references.
- Each label uses a 0.4 mm inset 64.2 × 43.2 mm outer border. `src/layout.ts` is the millimeter source of truth. Tracking text is x=1.7, y=0.8, w=31.5, h=2.0 mm; vector Code 128 is x=1.7, y=3.0, w=31.5, h=8.4 mm. The top barcode/VPL region ends at y=14.5 mm and is shorter than the 15.8 mm TO frame. VPL is x=44.4, y=0.5, w=19.4, h=7.0 mm; destination starts below at y=7.7 mm. Order/contact share y=14.8..19.5 mm; TO is x=1.3, y=19.8, w=62.4, h=15.8 mm; Product is y=35.9..39.0; the one-line footer is y=39.2..43.4 mm.
- Preview, browser print, and PDF share preset-derived geometry. Names, addresses, nearby, city, province and Urdu are measured using active fonts. Unfit rows are outlined and marked non-printable in preview; they remain editable with original imported text and are excluded from PDF/print, while other valid rows continue. Noncritical optional-field warnings do not block a batch.
- VPL/VPP use a bordered amount block with the prefix heading and a fitted one-line declared-value/commission pair. RGL/UMS have no amount block and expand the city/province display into the freed top-right area. The province is white on black. Printing defaults to black-and-white; Garden Shop can optionally use green. Footer text is `From: Garden Shop | C/o City Post Office, Sahiwal` on one row.
- Printed references use `FS-YYMM-XXXXX`; YYMM is the browser-local calendar month at first reservation and XXXXX is generated with Web Crypto, never a counter. IndexedDB collision-checks and maps source Order ID/tracking to the reference. Re-imports/reprints in that browser profile retain it. Offline cross-device uniqueness cannot be guaranteed and is called out in the UI; retain site data for reprints.
- Address normalization standardizes only common unambiguous English terms, preserves source text and Urdu, and supports multiline editing. Printed references remain separate from original Order IDs; source IDs are not modified. IndexedDB maps source Order ID + tracking to the stable printed reference; the offline cross-device uniqueness limitation is disclosed in-app.
- Accepted phone forms normalize to exactly 11 digits beginning `03`: 10 digits beginning `3` receive a leading zero, and `+92`/`92` plus a valid 10-digit mobile become local form. Invalid/incomplete phones are flagged and block print/PDF until corrected. Exact duplicate contact tokens are removed only from the displayed address; source address is retained. Test fixtures use synthetic digits only; never store real order phones in tests or evidence.
- Order ID uses normal weight; the contact number is bold in the divided row. Product remains present. Footer is exactly `From: Garden Shop | C/o City Post Office, Sahiwal`. Code 128 auto-switches between B/C sets, includes ≥10X horizontal quiet zones, remains vector in PDF, and is proportionally fit only while module width stays at least 0.19 mm. Unusable values are flagged instead of silently shrinking or clipping.

V4 local verification (2026-11-16): 42 unit tests, TypeScript/Worker checks plus Vite build, and the complete Playwright browser/PDF regression passed on the reinstalled Windows environment. Browser evidence verifies both page sizes, custom print/preview alignment, exact MediaBoxes across all 28 pages, stable references, and 500 Code 128 decodes for each preset. The overlong-address row remains editable and is explicitly excluded from output. The screenshot baseline was deliberately refreshed after visual inspection to reflect the requested TO hierarchy and final V4 geometry. No physical print is claimed. Wrangler CLI identity and explicit-account resource inventory pass; Dashboard identity/Access and live deployment acceptance remain unverified because Chrome DevTools MCP is not exposed. No Pages upload or other remote mutation occurred.

The repository-wide regression suite also passed 269 tests and the root build passed. Focused ESLint passed for the changed Admin source/helper/tests. The repository-wide lint command still fails while traversing unrelated dirty agent worktrees; those files were not changed or staged. Root `npm audit` reports six moderate development-tool advisories; `npm audit --omit=dev` reports zero. No existing WhatsApp/API/Admin Worker was deployed or changed.

## Staging Deployment Status

### GFS-LP-037 Unified Print/PDF Geometry

Both `#printNow` and `#savePdf` now use one canonical custom content transform, derived from the HP P2055dn's 4.233 mm non-imageable edge plus a 1 mm safety allowance (5.233 mm safe page edge). The paper, 63 × 42 mm cells, 18 positions and 0.5/0.333 mm gaps do not move. The first column's content inset is deliberately about 4.983 mm relative to that label edge, and the top row inset is about 5.0655 mm; these are hardware-protection insets, not misalignment. The custom print popup has a single preset-specific `@page` rule. Its custom **screen-only** top margin is now zero; print body margins remain zero. A4 is unchanged.

Root cause confirmed by paired synthetic output: before repair, Image Print applied the HP insets only in CSS; Save PDF used the original un-inset boxes. Label 1 Order ID x was 5.447 mm in Image Print vs 1.510 mm in PDF; column 2 was 65.001 vs 65.010 mm. Both page MediaBoxes were already 540 × 720 pt, so the reported 15 mm right margin was not an internal PDF page margin. The former 12 mm `@media screen` popup margin plus the HP top inset explained the screen preview's apparent ~15–16 mm top gap. The current P2055dn Windows default remains Letter/Simplex: select the 190.5 × 254 mm custom portrait form in the browser and driver, Actual Size/100%, no Fit/Shrink, headers/footers off, duplex off, and Tray 1/manual feed where supported.

Vector PDF bar placement now matches the browser Canvas quiet-zone origin; the paired raster comparison is within 0.25 mm and all 18 barcodes decode in both outputs. Text glyph rasterization still differs between Chromium/Arial and the PDF font renderer; field boxes share geometry, do not clip, and are not claimed pixel-identical. A4 browser print remains within 0.25 mm of nominal 210 × 297 mm, and the downloaded A4/custom PDF regression remains unchanged.

Validation: **43 unit tests PASS**, TypeScript/Worker build PASS, and the full browser suite PASS with `[3, 18, 500, 500]` barcode counts and 28-page A4/custom PDFs. Current owner screenshots were not attached or found in the project; fresh synthetic paired renders/diff were generated only under the approved temp directory. Physical HP calibration is still **NOT TESTED**; request one plain-paper sheet after deployment and measure four edges. Do not use pre-cut stock until it passes.

### GFS-LP-037 Staging Deployment

Source `0e64a6fd45e1e65e6fe92cd398b3b2445da9ccb1` is active in the existing staging Pages project as **`aae85a83-663d-449f-a20c-52418ed5b5e3`**, `https://aae85a83.garden-shop-label-printer-staging.pages.dev`. The stable URL is `https://garden-shop-label-printer-staging.pages.dev`; Dashboard confirms Production/Success and rollback to prior active **`a8287aa3-31dc-4446-a6be-c3127fac0e80`**. Only standalone `dist/` files and `_headers` were uploaded; the Worker config was ignored.

Fresh Wrangler/Dashboard preflight confirmed Get Free Seeds / `cb5066a6d71ecdee0bd7ed8aacb4d3c2`, active Super Admin, and the existing Super-Admin-only staging Access rule. Monitor Worker and audit D1 remain unchanged. **Live acceptance is BLOCKED** at a new isolated tab's Access challenge; no synthetic XLSX/CSV, print/PDF, `PDF_GENERATED`, or audit-chain query was performed. Do not use the two populated tabs. One owner action: sign in as the authorized Super Admin in the isolated staging tab and return to the blank import page. Physical HP calibration remains NOT TESTED and requires one later plain-paper sheet.

### GFS-LP-036 Staging Deployment

**PASS — static V4 deployed** to the existing `garden-shop-label-printer-staging` Pages project from branch `codex/garden-shop-label-printer-mvp`, source `cb52289fc7287d05f2ec1ebc182bd108d9120731`. Deployment ID: **`a8287aa3-31dc-4446-a6be-c3127fac0e80`** at `https://a8287aa3.garden-shop-label-printer-staging.pages.dev`; stable URL: `https://garden-shop-label-printer-staging.pages.dev`. Wrangler lists it first in Production with source `cb52289`; the stable URL loaded the Label Printer blank screen. The verified pre-deploy active rollback is **`2420ee42-08ac-4d0d-a620-caa7197f0966`** (the earlier successful deployment `f80abfe1` precedes it).

Fresh Wrangler 4.149.0 `whoami` at `2026-11-17T12:36:40.354+05:00` verified `gisupp@gmail.com`, Get Free Seeds, account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. Dashboard verified Super Admin and the existing Access app `ed474c4d-2dcf-4f48-8e53-c321b8d2723d` with Allow restricted to that Super Admin identity. A clean isolated request reached Access sign-in. No Access policy changes.

Upload used the staging-configured standalone Vite `dist/` and only five static files plus `_headers` (eight assets reused). Wrangler explicitly ignored the project Worker config because it lacks `pages_build_output_dir`; no Worker deploy occurred. Monitor Worker remains `89a245c0-2532-4b02-8def-4cd675f9a845`; audit D1 remains `e2f5c4e0-d86a-48ea-af65-9786a58a70c7` (2 tables, 94.2 kB); neither was mutated.

**Live acceptance BLOCKED at fresh-context Access sign-in:** the new isolated browser tab is challenged. The existing shared populated Label Printer tab was not inspected or touched. No synthetic XLSX/CSV, live print/PDF, `PDF_GENERATED`, audit-chain `VERIFIED`, or served-marker assertion was performed in this run. Complete Super Admin Access sign-in in the isolated tab and return to the blank import screen; then perform only synthetic acceptance and report checks. Physical HP calibration remains NOT TESTED and still requires one later plain-paper sheet.

### GFS-LP-035 HP P2055dn Image Print

The Image Print popup previously loaded `/label.css` twice. The second load followed the popup's custom `@page` rule and its A4 rule won the CSS cascade: browser print output was A4 (210 × 297 mm) while the label sheet remained 190.5 × 254 mm. The popup now reuses its already loaded stylesheet. Browser print-to-PDF confirms the Image Print MediaBox is 540 × 720 pt (190.5 × 254 mm), one page for 18 labels. Download PDF is unchanged.

On custom preset, **HP LaserJet P2055dn safe-area content inset** is enabled by default. It adjusts only the label-content layer in Image Print; the cut cells remain 63 × 42 mm at the same 3 × 6 positions, with 0.5/0.333 mm gutters. The optional profile is device-specific; disable it only for hardware with a verified larger/borderless imageable area. A4 and downloadable PDFs are unaffected.

Windows' currently installed `HP LaserJet P205X series PCL6 Class Driver` defaults to Letter and Simplex. The driver lists Tray 1/Manual Feed and permits custom paper dimensions in a range that contains 190.5 × 254 mm, but no matching named form is currently listed. A non-persisting in-memory custom-form query reports a 182.033 × 245.533 mm imageable region, 4.233 mm from each sheet edge. This is a driver capability report, not a physical measurement; the HP P2055dn is not borderless.

Before printing: define/select **190.5 × 254 mm portrait** in both browser and HP driver; select **Actual size / 100%**, not Fit/Shrink; turn browser headers/footers and duplex off; choose Tray 1/manual feed where supported. The exact sheet origin/cell positions remain locked and are not a software alignment knob.

Validation: 18-label custom Image Print page size/positions and all 18 post-inset Code 128 canvases pass at 4× browser raster density; print content boxes fit the driver-reported imageable area. The full browser suite also decoded `[3, 18, 500, 500]` barcode batches and retained 28-page A4/custom PDFs. All 42 unit tests, TypeScript checks and Vite build pass. These are software/browser results, **not physical printer calibration**.

**Physical gate NOT TESTED:** request exactly one synthetic 18-label custom calibration sheet on plain paper, with the P2055dn profile enabled and settings above. Return the sheet or four measured edge offsets; do not waste stock or claim print-ready until checked. Do not use pre-cut stock yet.

**LP-035 staging deployment BLOCKED:** only read-only CLI history was available, with prior deployment `2420ee42-08ac-4d0d-a620-caa7197f0966` / source `c7dc3fb`; its active Dashboard status was not freshly verified. Current `wrangler whoami` returned `No API token found`, and the final Kilo CLI Dashboard `list_pages` preflight timed out. No Cloudflare mutation/deploy was attempted. Restore official Wrangler OAuth, verify the GFS Dashboard identity and Access in a working Kilo Code session, then deploy only this standalone app's `dist/` and record the new ID/rollback.

### GFS-LP-034 Current V4 Release

V4 source `c7dc3fbb150b7a8b10807d89afb49a052dda04de` from `D:\free seeds`, branch `codex/garden-shop-label-printer-mvp`, was built with the documented monitor/Admin URLs and uploaded starting `2026-11-16T22:48:53Z`. New Pages deployment: **`2420ee42-08ac-4d0d-a620-caa7197f0966`** at `https://2420ee42.garden-shop-label-printer-staging.pages.dev`. Dashboard confirms it active on `https://garden-shop-label-printer-staging.pages.dev`. Static `dist/` assets/_headers only were uploaded; Wrangler ignored the ancestor Worker config. Verified pre-upload active rollback: **`2db928f2-0ccd-4f7a-aa9a-19db2bfc29d4`**. These observations supersede historical status below.

Fresh OAuth and Dashboard verified Get Free Seeds / `cb5066a6d71ecdee0bd7ed8aacb4d3c2`, with active Super Admin authorization. Chrome MCP listing/snapshots worked directly; the Kilo CLI tool is `chrome-devtools_list_pages`. No MCP/Chrome configuration was changed. Access retains the Super Admin-only email allow policy. Monitor `89a245c0-2532-4b02-8def-4cd675f9a845` remains at 100%; audit D1 `e2f5c4e0-d86a-48ea-af65-9786a58a70c7` retains 2 tables / 94.2 kB. Neither was mutated.

Fresh TypeScript/Worker/Vite build PASS. Prior 42 local tests and A4/custom 500-label decoding/PDF results remain local evidence, not live acceptance. Protected presets are unchanged: A4 210 x 297 mm / labels 65 x 44 mm / 18 per page / 1 mm gaps; custom 190.5 x 254 mm / labels 63 x 42 mm / 18 per page / 0.5 x 0.333 mm gaps.

**Live acceptance BLOCKED at owner login:** isolated context `gfs-lp034-synthetic`, tab 10, reached Cloudflare Access sign-in. Sign in there as the authorized Super Admin and return to the blank import screen before synthetic import. Do not use the populated shared tab or copy authentication state. Fresh served-asset inspection, live XLSX/CSV import, both downloaded PDFs/previews, fit/contact/reference/barcode checks, `PDF_GENERATED` and audit-chain VERIFIED are not yet tested. Physical printer/ruler/stock and approved staff roster remain separate gates. Production and unrelated dirty files were not changed.

The owner authorized an isolated staging canary. Current resources and identities are inventoried in `RULES.md`: staging D1 and migration, Pages project/deployment, dedicated Access app for the Pages/Worker hosts, monitor Worker, and encrypted audit/Admin secrets. The Access policy currently permits only the verified Super Admin because no staff roster/group was supplied. Before **each next** Cloudflare mutation, run `npx wrangler whoami`, confirm the `Get Free Seeds` account ID in the Dashboard, and record the timestamp/resource/action. Never use Hoja Seeds or existing production/V2 bindings.

The latest read-only Pages history entry is `f80abfe1-52fc-4f03-b6f1-a35388c01d7f` on `garden-shop-label-printer-staging.pages.dev`; `3b9404e3-92a5-4e02-9bd4-b626f96eb833` is the older entry. Wrangler 4.149.0 confirms the expected account by CLI, but Dashboard selector/Access and the active-version indicator are not verified in the current agent. If staging is later deployed, confirm `f80abfe1` remains active before designating it as rollback target. No new Pages upload, Worker/D1/Access change, or production mutation occurred. A shared/default Chrome tab was not interacted with. No physical printer test or Admin Worker deployment was performed.

Local migration/schema smoke also passed against Wrangler's local emulator. This is separate from the remote staging D1. Roll back only isolated Pages/Worker versions; preserve audit history and the D1 database.

## Print calibration

1. Verify `Get Free Seeds` / `cb5066a6d71ecdee0bd7ed8aacb4d3c2` in the Dashboard. In the isolated Chrome context, sign in through Cloudflare Access using the authorized Super Admin account; do not reuse a tab with existing order rows.
2. Confirm the isolated session returns to the blank staging import screen and says `Audit service configured`. Upload only `test-evidence/staging-acceptance-18.csv`; confirm 18 rows and no warnings/placeholders before exporting.
3. Use the intended printer/driver with plain A4 paper first. Select A4 portrait and Actual size/100%; disable browser headers/footers and do not select label stock yet.
4. Measure the printed label outline and A4 origin/grid with a ruler: each label must be 65 × 44 mm, with the documented 6.5/72.5/138.5 mm x starts and 14/59/104/149/194/239 mm y starts.
5. Scan every printed Code 128 tracking value and verify the 10X side quiet zones, VPL box, full address/contact row, and one-line footer are not clipped.
6. If scale/offset is wrong, correct only printer-driver scaling/margins, then print and measure a new plain-paper sheet. Do not compensate by changing the approved app geometry.
7. Use approved pre-cut stock only after the plain-paper measurements pass and the owner confirms the printer/stock pair.

A browser print request and a staff confirmation are separate audit records; neither is printer telemetry or independently verified physical output.

## Privacy and integration

Excel data stays in browser memory. Only event category, counts, batch ID, template version, staff pseudonym and bounded error code reach monitoring. No addresses, contact values, order/customer/product names, workbook or PDF content are transmitted. The `/labels-printing` Admin redirect and Operations-card injector are historical, committed source but are not in the active Admin Worker. This premium-design repair changed no Admin/API/WhatsApp/COD/payment/production resources. The live Admin home still has no Label Printer card; active Admin version `3e4b7c26...` remains at 100% because its source baseline is unreconciled. See `ADMIN_INTEGRATION_PROPOSAL.md`.

## Current Verification Evidence

GFS-LP-040 local verification: 82/82 unit tests and TypeScript/Worker/Vite build PASS. Browser/PDF tests pass for all four synthetic prefix types, unknown prefix/over-limit amount blocking and correction path, same commission values in Image Print and Save PDF, `[3, 18, 500, 500]` Code 128 decodes, 28-page A4/custom batch PDFs, and unchanged paper geometry. Boundary table and visual evidence are recorded in `RELEASE_NOTES.md`; four-prefix Image Print/PDF and preview screenshots were visually inspected in the isolated temporary evidence directory. The approved single-label screenshot baseline was refreshed to the intentionally changed commission layout. Commit `a1aeca5311154af7dc27eaffe05f564c82ce2a92` is pushed to the required branch. Wrangler confirms the expected Cloudflare CLI account and the existing Pages project; Dashboard identity/active deployment and live acceptance remain blocked on authorized Chrome DevTools. No Pages deploy or physical HP printer test is claimed.

V4 has local synthetic screenshots for the custom preset and custom 500-row acceptance; these generated image files remain local and are not published. `test-evidence/pdf-overflow-filtered.png` shows a valid selected row exporting while an impossible overlong row is excluded.

- `test-evidence/staging-label-preview.png`: prior compact-layout defect screenshot.
- `test-evidence/label-preview-synthetic.png`, `label-preview-500-v2.png`, `label-preview-overflow.png`, and `label-preview-mobile.png`: local synthetic content and narrow-screen previews.
- `test-evidence/approved-label-layout.png`: fixed single-label screenshot baseline checked against a 1.5% pixel-difference ceiling plus exact geometry.
- `test-evidence/browser-print-sheet.png`, `pdf-sample-page.png`, and `pdf-500-first-page.png`: local browser-print/PDF comparisons, including the 28-page synthetic batch.
- `test-evidence/staging-premium-preview.png`, `staging-premium-print.png`, and `staging-label-preview-xlsx-urdu.png` are historical synthetic screenshots from Pages `434ea52f`/`f80abfe1`; they are not acceptance evidence for current Page `3b9404e3`.
- `test-evidence/staging-acceptance-18.csv`: synthetic 18-row CSV for final isolated-session acceptance; it has not yet been uploaded to staging.
- `test-evidence/admin-home-live-no-label-card.png`: historical Admin state only; this task made no Admin changes.
- Latest read-only Pages deployment entry is `f80abfe1-52fc-4f03-b6f1-a35388c01d7f` at `garden-shop-label-printer-staging.pages.dev`; `3b9404e3-92a5-4e02-9bd4-b626f96eb833` is the older version. Monitor Worker `89a245c0-2532-4b02-8def-4cd675f9a845` and audit D1 `e2f5c4e0-d86a-48ea-af65-9786a58a70c7` were read-only verified; Access identity remains historical until Dashboard inspection. Confirm the active Pages version in Dashboard before assigning a rollback target.
- A shared browser tab exposed pre-existing rows; no screenshot, edit or export was taken from it. The isolated Access context is awaiting authorized login. The 15 historical orders were not present in fixtures; protected root `images/` was not inspected. Printer/stock calibration is not tested.
- The owner reference was checked visually and the local screenshot baseline protects the implementation; an automated pixel diff against the original attachment is not available. Physical printer, stock, and ruler calibration remain untested.

## LP-057 MO Layout and Print Safety

- Application source commit `b09769198aaecee33cdc35ba80b9c1657ea6ccf4` is pushed and deployed; a test-only distinct-value fixture/documentation follow-up is committed separately on the same branch. The fix anchors optional Sender CNIC to the semantic Sender line, diagnoses field/static-artwork collisions with row and field names and a direct select action, and fails closed unless Print MO Batch's exact PDF blob target verifies. Edit-mode sample duplication is intentional; final batch output is per-record.
- Local gates: **151 unit tests**, staging-configured TypeScript/Worker/Vite build, and the complete isolated synthetic browser/PDF/existing-label suite pass. The final per-row-distinct fixture run completes N42/N100/N500 pairing, PDF raster comparisons and existing-label regressions with `browserErrors: []`. Actual N42/N100 PDF raster pages were visually inspected; N42 pairs 1/22 through 21/42 and N100 pairs 1/51 through 50/100, with distinct tracking, principal, receiver name/address, phone and date values. N1/2/3/5/123/124/500 imposition, odd blanks and mixed prefixes are covered.
- Successful static Pages deployment: `0e27536b-630d-4910-ab95-3ec55d2e870b`, source `b09769198aaecee33cdc35ba80b9c1657ea6ccf4`, 15 assets; immediate rollback `5307cf95-851e-4757-b341-becfeaae1788`. Stable URL serves the new hashed JS/CSS. No Worker, D1, Access policy, Admin/API, WhatsApp, COD/payment, Meta, or production-routing change occurred.
- Live staging acceptance remains **BLOCKED**: the isolated context reached Access sign-in; after a reload, the shared staging page restored a populated profile. One snapshot incidentally exposed customer values in session/tool output; no import, edit, print, export, or project-file copy followed. Treat the session output as sensitive. Do not reuse the populated tab; complete Access sign-in in a fresh isolated context before live synthetic tests. See `docs/MO51_LP057_DECISIONS.md`.
- Monitor `PDF_GENERATED` HTTP 400 for `gfs-paper-presets-v4` remains **BLOCKED** and separately unauthorized to repair. Physical duplex and postal acceptance remain **NOT TESTED**.

## LP-058 Final MO Staging Acceptance

- LP-057 source/test fixes are deployed successfully as Pages deployment `0e27536b-630d-4910-ab95-3ec55d2e870b` from source `b09769198aaecee33cdc35ba80b9c1657ea6ccf4`; immediate successful rollback is `5307cf95-851e-4757-b341-becfeaae1788`. The final documentation follow-up is pushed; no Worker/D1/Access/API/Admin/WhatsApp/COD/payment/Meta/production change occurred.
- Local gates pass: 151 unit tests, staging-configured build, and complete isolated synthetic browser/PDF/existing-label regressions. N42/N100 distinct-value pairing and actual PDF raster geometry were visually verified locally.
- Live staging acceptance is **BLOCKED**: the isolated context reached Access sign-in, and the shared staging page restored a populated profile. One snapshot incidentally exposed customer values in session/tool output; no record was modified/exported and no values were copied to files. Treat the session output as sensitive; do not use the populated tab. Complete Access sign-in in a fresh isolated context before live tests. Details: `docs/MO51_LP058_ACCEPTANCE.md`.
- Monitor `PDF_GENERATED` HTTP 400 for `gfs-paper-presets-v4` remains **BLOCKED**. Physical duplex and postal acceptance are **NOT TESTED**.
