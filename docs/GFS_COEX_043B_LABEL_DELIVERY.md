# GFS-COEX-043B customer label and delivery estimate

Released to production 2027-01-01 with GFS-COEX-043A (API `6df01450`, Admin `42dde1c3`). Real handset check of the label picture not done; holiday calendar unset, so only day ranges are shown.

Isolated development record, 2026-12-31. Nothing in production, no customer message.

## What changes on release

- Customer WhatsApp label (Worker PNG and Admin picture): `COD Rs.{amount}` box, no fee line, no shipper address or supplier text, `Garden Shop` and `WhatsApp: 0312 4093162`. Physical labels, money orders and printing are untouched.
- Article-number notice: one more line with the working-day range. This notice is enabled in the production settings, so it applies to the next one sent.
- Dispatch notice (free-form): dates or the range. Approved templates are unchanged and carry no estimate.
- Renderer fix: a number after a Latin word now stays in its order inside an Urdu line ("COD 625").
- Labels already generated and waiting keep the old design; sent labels are not replaced.
- Both API and Admin must be deployed.

## Holiday calendar

No official 2027 list was found on 2026-12-31. Without `DELIVERY_CALENDAR_THROUGH` the notices state working days only. When the list is confirmed, set `DELIVERY_HOLIDAYS` (announced and moon-dependent days) and `DELIVERY_CALENDAR_THROUGH`.

## Evidence

- Full suite 1660/1660. One earlier run had a single failure in `guided-lead-only.test.ts` that did not recur in four later runs.
- Typecheck, lint, V1 on V2 schema: PASS.
- Barcode read back from the rendered images; live-versus-candidate pictures from synthetic data are kept outside Git in `.audit-local/coex043b/`.
- Seen in the live label too and not changed: the comma on an Urdu city and province line sits at the wrong end.
- Label and estimate were tested locally; no label was sent to a handset.

## Rollback

Redeploy the previous API and Admin versions (`2f5b3d7b`, `b7cd24c4`). No migration or data change belongs to 043B.

## Combined QA of 043A and 043B

| Check | Result |
| --- | --- |
| Isolated QA Worker `getfreeseeds-api-qa-voice` version `9202db9c` (code `209eabb`); acceptance run on the same code with fresh synthetic testers | 13/13 PASS |
| Local runtime acceptance | 148/148 PASS |
| Flow parity against `cb193ee`, original number | 1160/1160 identical |
| Flow parity, second-number entry point | the 4 first-message differences the live commit also shows |
| Admin build (dry run) and Messaging page viewed in a browser with synthetic data | PASS |
| Paid messages, paid AI, billing changes | none |
| Real handset: recordings, buttons, form, label picture | NOT TESTED |

Release decision: NO-GO until the handset test passes and the owner approves the recordings, the combined button and the release.
