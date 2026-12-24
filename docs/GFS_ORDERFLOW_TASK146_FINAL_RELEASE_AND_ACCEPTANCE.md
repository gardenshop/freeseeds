# GFS ORDERFLOW Task146: Final Production Release and Acceptance (covers Task141-146)

Date: 2026-12-24 (times PKT). Owner present. Manifest: `docs/release/GFS-V2-TASK146-LIVE.manifest.json` (supersedes Task133 for drift; private baseline `.audit-local/gfs-v2-task146-private.json`). Evidence: `.audit-local/task146/`.

## 1. What is live

| Item | Value |
|---|---|
| Code | combined candidate `34dad17` (Task135 D1 fixes, Task141 single OFFER button, Task143 three province buttons, Task144 payment card or text, never both) |
| API | config version `a8e0e635` (first deploy `01ff7195`), bundle `caed15fa...` (equal to the QA bundle) |
| Admin | `c90a8ad6`, bundle `171ddad3...` |
| D1 | ledger 0076 (`admin_row_counts` + 2 triggers, `outbound_messages_customer_created_idx`) |
| Content | OFFER v31 (media `45b0d8c5`, SHA-256 `13a5c07d...`, 2,788,089 bytes, read back), WELCOME v18 and PROVINCE_DELIVERY v2 unchanged |
| Switches | `PROVINCE_BUTTONS_ENABLED=true`, `VISUAL_CHECKOUT_ENABLED=true`, tester allowance `false`, test order `false`, allowance 10, reactive replies `false` |
| Prices | Punjab Rs.250; Sindh, Islamabad, Gilgit Baltistan, KPK, AJK Rs.300; Balochistan Rs.350; COD fee Rs.125 (rates fingerprint unchanged since Task133) |
| Drift | NO_DRIFT 15:04:37 |

## 2. Release sequence (all on the registered account `cb5066a6...`, verified before each remote command)

1. QA 139/139 on the exact API hash `caed15fa` (QA Worker `fd694491`, 13:20:28-14:15:08, QA_EXIT=0). Not repeated: the API hash did not change.
2. D1 capture (owner choice: capture now instead of 18:10): 915 minutes since the last Worker deployment (23:06:46 yesterday to 14:22:25), normalized x1.574 to 24 h. The superseded 18:10 Windows task was deleted.
3. Financial integrity before: 0 amount, receipt and COD mismatches; quick_check ok. Rollback versions present (API f1dc359d, d8e56ea8; Admin 66f4f306, ff34d927). Time Travel bookmark `00000499-00004508-0000514b-c7e845448a7fb85d49438ab26ae3a294` at 14:23:59.
4. Migration 0076 applied once from the LF bytes (`d4b4a055...`) at 14:24. After: ledger 30 rows, 0076 once, four objects present, stored conversation count equal to the live count, aggregates unchanged, quick_check ok.
5. Parity from the detached checkout of `34dad17`: Admin OK; API OK after naming five live-only items left from the Task132 tester window (four allowance variables and the recipients secret). `--keep-vars` keeps them unchanged; the allowance switch is `false`.
6. Admin deployed once (`c90a8ad6`, 14:26:51), API deployed once (`01ff7195`, 14:27:25); uploaded bundles equal the approved hashes; health 200; both 100%.
7. OFFER v31 published by the guarded scripts (owner identity hash, exact-bytes upload, draft 31, new media active, `64f92089` disabled, publish, served bytes read back). No console error.
8. Province buttons on (`9f87a442`, config-only, same bundle) after verification.
9. Two protected tester windows (below), each opened and closed by a config-only redeploy of the same bundle with read-back of every variable. The second close failed once at upload (Cloudflare code 10021, nothing deployed, verified); one retry succeeded.
10. Read-only D1 capture scheduled 24 h after the release: Windows task "GFS Task146 D1 capture (read-only, one-time)", 2026-12-25 14:35, window from 15:00:20 today; delete it after it runs.

## 3. Live journeys (registered tester, suffix 1810, profile verified in WhatsApp Web; every send checked the `@FreeSeeds` header)

Screenshots are cropped to the open chat pane only (`.audit-local/task146/live-*.png`). One early capture showed the chat list: it was deleted at once, unused; captures then hid the list with `display:none` and were cropped to the pane.

| Step | English (W1, 14:40-14:47) | Urdu (W2, 14:52-15:00) |
|---|---|---|
| Closed chat after cancellation | notice + Place a new order | notice + Place a new order (cancellation from W1 honoured) |
| WELCOME | image + language buttons | same |
| OFFER v31 | image, one button "I Agree & Continue" | image, one button "متفق ہوں، آگے بڑھیں" |
| Fertilizer | Free Seeds Only | کھاد + مفت بیج (250 روپے) |
| Province | 3 buttons: Punjab Rs.250 / SD/ISB/GB/KP/AJK 300 / Balochistan Rs.350; full names in the body | 3 buttons: پنجاب 250 روپے / دیگر علاقے 300 روپے / بلوچستان 350 روپے; no "Rs." in Urdu |
| Region resolution | group button + Karachi: resolved to Sindh silently | group button + لاہور (outside the group): clarification "درست ڈیلیوری کے لیے..." with the full province list; Punjab chosen |
| Summary | delivery PKR 300, total 300; no COD or 30-minute text | fertilizer 250 + delivery 250 = 500 روپے |
| Order | one held test order FS-A17J-PN7T-XV1W (test=1, hold=1, no COD row, intent or article) | one held test order FS-01CC-FRQN-P1ZS (same holds) |
| Payment screen | held Advance screen Rs.300, JazzCash / Easypaisa (held orders never get the COD card, by design) | held Advance 500 روپے, جاز کیش / ایزی پیسہ |
| Duplicate | second tap on the used Confirm button was not transmitted by WhatsApp Web; one order, no extra paid send | n/a |
| Cancellation | Admin cancel (audited, 200) | typed "منسوخ": refused for the held order with review audit (1) and Check Order; then Admin cancel (200) |

Cost: W1 12 messages / 180 milli-USD, W2 14 / 210 milli-USD (total 390 of the remaining 460; Task123 cap now 930 of 1,000 used). No charge pause, billing incident or recipient block. Both test orders CANCELLED with test=1.

Not device-verified (by design or unsafe live): the graphical Advance/COD card (held tester orders never receive it) and the text-only fallback (cannot be forced safely). Both are proven by QA 139/139 and the exact tests (Task144: card body EN/UR, upload 400/network fallback, send 400 fallback, 500/network no retry). Live evidence from genuine customers since 14:27: payment options, T+10 reminders, article notice, payment approval, label generation and postal enrolment all delivered or recorded; sample of 51 genuine messages, 0 failed; no `WHATSAPP_IMAGE_TEXT_FALLBACK` audit (no image failure occurred).

## 4. Findings

- F1 (existing behaviour, not a regression; owner decision): the typed-cancel review reply carries the WELCOME v18 image (owner-approved artwork that shows a painted "واٹس ایپ پر اپلائی کریں" button). The image selection code is identical in the previous live code `8ea5893`. Not changed (no unrelated changes).
- F2: the province clarification list shows the Admin province names (English) in the Urdu flow, as the earlier province list did; the fee description is Urdu.
- F3: WhatsApp Web stops rendering the chat when the tab is not in front; automation must scroll to the end and bring the tab forward before reading.

## 5. D1

Before (rolling 24 h, Cloudflare): 257.3M rows read, 96,874 read queries. Since the last deployment (915 min): top-20 queries 57.45M rows read (about 90.4M per 24 h). The 0076 objects target two Admin reads measured in Task138 (Conversations totals about 16,500 rows per load; per-customer message history about 104,000 rows per load). The post-release figure comes from the scheduled 24 h capture; no saving is claimed before it.

## 6. Task123-146

| Task | Result |
|---|---|
| 123-134 | PASS (earlier reports) |
| 135 | PASS, live in 34dad17 |
| 136-140 | PASS (Design 3 via registry, 0076, OFFER v30) |
| 141 | PASS, live: single OFFER button, OFFER v31 |
| 142 | superseded by 145 (combined candidate); its QA result stays recorded |
| 143 | PASS, live: three province buttons ON, region resolution and clarification verified live EN/UR |
| 144 | PASS, live: payment card or text, never both (QA + exact tests; genuine payment options delivered) |
| 145 | PASS: approved release executed (capture, Time Travel, 0076, Admin, API, OFFER v31, buttons) |
| 146 | PASS with two noted limits: graphical card and text fallback not device-verifiable on a held tester order |

## 7. O01-O23 and stages

Unchanged from Task140: open O06, O07, O12 (owner decisions), O16 (external: tracking site terms), O19/O20 (acceptance from genuine traffic), O23 handover (this report). Stage gates 39/44 = 88.6%: S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100.

## 8. Remaining launch blockers (outside this release)

1. External: Pakistan Post registration and tracking permission (S5, S7); shipment template billing decision (S8).
2. Owner: S2 reconciliation confirmation; S6 commission basis; six review orders (GFS-REVIEW-RECONCILIATION-001); F1 decision.
3. Measurement: post-release D1 comparison on 2026-12-25 14:35; decision on stored Orders counts if Orders reads must fall under 10,000 rows per run.
4. Tester cap: 70 milli-USD of the Task123 USD 1 remains; further device windows need a new owner decision.
