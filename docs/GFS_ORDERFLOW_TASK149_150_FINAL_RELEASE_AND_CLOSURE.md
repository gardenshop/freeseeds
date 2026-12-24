# GFS ORDERFLOW Task149-150: Province Correction, Final Release and Closure

Date: 2026-12-24. Owner approval (Task150): API commit `9f8ef602d8c5c205100c65ad1ecff86d4e8289d2`, bundle `80c1fa735f29acf2027351f600cc90710656486cfb7b2010d186dc1d12a53bbb`, province-correction wording.

## 1. Change (API only)

- Urdu shared-fee button: "دیگر صوبے 300 روپے" (was "دیگر علاقے").
- A shared-fee tap (Rs.300: Sindh, Islamabad, GB, KPK, AJK) shows the exact provinces at once, at the province step (owner decision "Ask at province step"). After the city the flow always goes to the contact number; the province is never asked again.
- A recognized city (one unambiguous match, city field only) in another enabled province corrects the province; the Order Summary shows "Province: X (based on your city)" / "صوبہ: X (آپ کے شہر کے مطابق)" above the delivery fee; delivery, Advance and COD (Rs.125) follow the corrected tariff. Address text never overrides. Sessions started before the release keep their one-time clarification.
- Unchanged: three buttons (Punjab Rs.250, SD/ISB/GB/KP/AJK Rs.300, Balochistan Rs.350), tariffs, COD fee, Admin `c90a8ad6` (171ddad3...), schema 0076, OFFER v31, REVIEW v10, flags, secrets.

## 2. Tests

- Regression 1,399/1,399 (106 files), lint and typecheck pass. New exact tests: all seven regions EN and UR (fees and payment buttons), unrecognized city, city conflicts (group and single button, EN/UR, summary line and fee), address-only mention, ambiguous city, repeated tap, out-of-group pick, pre-release sessions.
- Full isolated QA on `80c1fa73...` (QA Worker `6c28d590`): run 1 138/139 (pricingGuards NO_OPENING_RESPONSE: the harness reads the opening reply without waiting; not counted); run 2 139/139 (18:38-19:35 PKT).
- Synthetic EN/UR payload preview: `.audit-local/task149/preview-payloads.json` (private).

## 3. Release (registered account `cb5066a6...`)

| Step | Result |
|---|---|
| Account | `wrangler whoami` lists the GFS account; id pinned |
| Artifact | stage dry-run and uploaded bundle both `80c1fa73...` |
| Parity | PARITY_OK against `a8e0e635` (named: `PROVINCE_BUTTONS_ENABLED`, live `true`, plus the five Task132 tester leftovers; tester switches `false`) |
| Payments before | 0 amount, receipt, COD mismatches; COD fee 125; 169 approved, Rs.72,375 |
| Restore point | Time Travel bookmark `00000499-0000851f-0000514b-e50a883e...` (19:40 PKT) |
| Deploy | 2026-12-24T14:40:55Z (19:40:55 PKT), `--keep-vars --strict`, version `bdfd391b` at 100% |
| Bindings | 70 before, 70 after, 0 differences |
| Health | ok; Admin `c90a8ad6` at 100% unchanged |
| Drift baseline | `GFS-V2-TASK150-LIVE.manifest.json` recorded; versus Task146 only `apiVersion` and the hourly `whatsapp.pricing_month` row differ; payment fingerprints identical |
| After deploy (14:43Z) | payments identical; ledger 0076, stored count = live count (16,675); 1 genuine order since deploy (Punjab Rs.250, COD = Advance + 125, options read); 0 duplicates; 0 overdue outbox; tracking RGL 1003-1006, VPL 1070-1118, none below 1000; billing 0 pauses or incidents |

Rollback: API `a8e0e635` then `f1dc359d`; Admin unchanged; never reverse D1.

Evidence limits: no paid tester window (70 milli-USD left, no approval), so no device capture of the new province screens; they are proven by exact tests, QA and synthetic payloads. Live acceptance comes from genuine orders.

## 4. D1 monitoring

The deployment lies inside the Task146 post-release window (from 2026-12-24T10:00:20Z). The 2026-12-25 14:35 capture is therefore MIXED_VERSION (about 280 min of `a8e0e635`, the rest `bdfd391b`); the local comparison at 15:05 labels it so. The change adds no D1 query shape (one existing tariff read moved), so the comparison remains indicative; a clean `bdfd391b` comparison needs a window starting after 14:40:55Z.

## 5. O01-O23, stages, Task123-150

- O19, O20 closed (Task147); O23 closed (Task148). Open: O06, O07, O12 (owner), O16 (external).
- Stage gates 39/44 = 88.6%: S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100. Open gates: S2 (owner reconciliation), S5 and S7 (Pakistan Post), S6 (commission basis, printing deferred), S8 (template billing).
- Task123-148 PASS (142 superseded by 145); 149 PASS (candidate, QA 139/139); 150 PASS (released and verified).

## 6. Freeze and closure

Final production version: API `bdfd391b` (code `9f8ef60`, bundle `80c1fa73...`), Admin `c90a8ad6`, schema 0076, OFFER v31, province buttons ON. Software development is closed. Remaining work is operational (Admin payment review, operator reviews, D1 comparison) and external (Pakistan Post, template billing). Operational launch: GO. GFS-STABLE-V2.0 (44/44): NO-GO until the five owner or external gates close.
