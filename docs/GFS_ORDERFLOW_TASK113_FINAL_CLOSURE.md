# Task113: final acceptance and project freeze (2026-12-11)

Production unchanged: API `ae2f5491`, Admin `ac67bbfe`, ledger 0062, fulfillment ON, tracking cutoff `2026-12-10T09:46:00.000Z`, notice cutoff `2026-12-11T12:30:00.000Z`. No deploy, migration, configuration or data write. The implemented change is a candidate and is not live.

## 1. Admin label preview (candidate `8cdb77d`, not live)
- `GET /api/orders/:id/label-png` (and `?download=1`), behind the existing Admin Access policy. It reads the latest audited `ORDER_LABEL_GENERATED` record, checks the order exists, the current article equals the audited article, loads `labels/<order>/<article>-<sha>.png` from the private bucket, checks the PNG signature and that the SHA-256 equals the audit, then serves it `image/png`, `private, no-store`, `nosniff`, sandbox CSP, with `X-Label-SHA256` and `X-Label-Article`. It never renders and never makes the object public.
- Allocated but unbooked orders are viewable. `/customer-label` and booking eligibility are unchanged (still `SHIPMENT_NOT_ELIGIBLE` until booking).
- Failure codes: `ORDER_NOT_FOUND` 404, `LABEL_NOT_GENERATED` 404, `LABEL_IMAGE_MISSING` 404, `LABEL_ARTICLE_MISMATCH` / `LABEL_DIGEST_MISMATCH` / `LABEL_NOT_PNG` 409, `LABEL_PREVIEW_UNAVAILABLE` 503. The 30-minute timeline row gets View PNG / Download links once a label exists.
- Tests (`tests/label-preview.test.ts`, synthetic): English and Urdu render served byte-for-byte, SHA matches, barcode decodes to the article, private headers, download disposition, unbooked order still not shippable; wrong-order and traversal ids; missing image, tampered bytes, non-PNG, changed article, wrong mime, no Access header. The payable amount and text are covered by `tests/label-render.test.ts` (same renderer); the preview returns exactly the stored bytes.
- Not done: a browser walk-through of the new route, because it is not deployed. It is the first check after an approved deployment.

## 2. Live acceptance (read-only, aggregates, 13:17-13:18Z)
- Orders since activation 3 (total 2772): one unpaid pending, one direct COD, one authorized automatic COD.
- Automatic COD (created 12:38:57Z, converted at the T+30 fallback): one 11-character `VPL` article, one job, one label (13:09:15Z, Urdu), one `ORDER_ARTICLE_NOTICE` SENT 13:09:27Z (1 attempt), provider status READ at 13:13:32Z. The sent image SHA-256 equals the generated label SHA-256 (`8193afaa…8288`); one label audit, one sent audit; the bytes are re-hashed against the payload digest before sending.
- Direct COD (created 13:00:09Z): article, job, label (13:01:15Z, Urdu), notice suppressed `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED`; 0 attempts, no paid fallback. This is the correct fail-closed result.
- Verified Advance: none has occurred; missing evidence is a post-cutoff verified Advance order.
- Provider READ is not device observation. The device view of the image, and the barcode and payable amount on the received picture, need the owner's confirmation. The S6 live-label gate is therefore NOT closed.
- Totals: 19 jobs (1 SENT, 18 SUPPRESSED), 19 labels, 1 notice, 0 failures, 0 retries, no duplicate, no historical replay.

## 3. Historical reconciliation
No record was confirmed or changed. The private checklist is `.audit-local/task113-historical-checklist.md` (owner ACL, not in Git). Counts reconciled: the summary groups sum exactly to the total (2771 at 12:50Z) and include orders after the 2026-12-08 cutoff, so they are not the confirmable cohort; 1,186 unconfirmed + 23 closed = 1,209 = 43.7% of 2,765 genuine requests. Candidates (pre-cutoff, eligible): approved 2 (already PAID, independently verified), receipt in review 68, single-method pending 256, COD at least 711 (query cap 200). The 1,470 confirmed-COD and 1,186 unconfirmed orders are not classified as paid or delivered. Independently verifiable records first; every confirmation is owner-selected through the audited screen.

## 4. Postal acceptance
`postal_shipments` 0 rows, `postal_events` 0 rows, 19 assigned references, 0 shipment notices. No booking, movement or official article exists. Required evidence (no new letter needed): for one genuine order, a Pakistan Post booking receipt or manifest line showing that order's 11-character article number, entered through the existing booking-evidence path, then the official tracking result pasted manually (0058 import). S5, S7 and S8 stay open.

## 5. Omitted audits
- Browser (MCP restored, `list_pages` first; tabs shift when the owner works, so pages were re-listed): Cloudflare queues, DLQ, R2 privacy, Admin timeline and receipts sections (0 console errors), Meta WhatsApp Manager. A guessed Meta URL redirected to Business Suite (Hoja Seeds profile visible); nothing was read or changed there.
- Meta pricing analytics, 2026-12-05 to 12-11: 5,799 messages delivered, all free (515 free customer service, 5,284 free entry point), 0 paid, utility 0, approximate charges $0.00. 30-day template insights: not enough data. Invoice-level billing was not opened.
- CPU: dashboard shows per-request Worker CPU only (API 11 ms, Admin 2.1 ms); it is not label-rendering CPU and not memory. Label-render CPU in production is unavailable (no analytics token); local render 110-320 ms is a local figure only.
- Wrangler sees two accounts; every command pinned `CLOUDFLARE_ACCOUNT_ID=cb5066a6…`.
- Admin receipt attachment: not exercised (needs an eligible genuine order and a state change; no test transaction created).

## 6. Release and regression
Vitest 964/964 (960 + 4 new), runtime 120/120 (serialized), `tsc --noEmit` 0, ESLint 0, `npm audit --omit=dev` 0, Admin `wrangler deploy --dry-run` PASS from a clean archive of `8cdb77d` with release config `948a42a`: bundle `95aba279…c763c`. Manifest `docs/release/GFS-V2-TASK113-candidate.manifest.json`. Rollback Admin `ac67bbfe` then `1997a4ae`; never reverse D1. Deploy needs exact owner approval of `8cdb77d` / that bundle.

## 7-8. Acceptance (original register, unchanged)
S0 10/10 100%; S1 6/6 100%; S2 3/4 75%; S3 4/4 100%; S4 5/5 100%; S5 2/3 66.7%; S6 1/3 33.3%; S7 1/2 50%; S8 1/2 50%; S9 5/5 100%. Total 38/44 = 86.4%; operational scope 30/30. Physical printing is owner-deferred, not PASS. Active software completion: no open software defect; the single remaining software item is the owner decision to deploy the Admin preview candidate. GFS-STABLE-V2.0 stays reserved. The Task111 fulfillment checkpoint (tag unchanged) and the checkout and operational freezes stay.

## Task105-113
| Task | Result |
|---|---|
| 105 article format | PASS |
| 106 receipt safety | PASS |
| 107 receipt attach | PASS (UI check pending an eligible order) |
| 108 server label | PASS |
| 109 content freeze, ledger 0062 | PASS |
| 110 no-replay cutoff | PASS |
| 111 activation, backlog | PASS |
| 112 audit and regression | PASS; live acceptance partial |
| 113 Admin preview | IMPLEMENTED, candidate not live; live label evidence PARTIAL (provider READ); S2, S5, S6 device, S7, S8 BLOCKED on owner/external |

## Owner checklist (one list)
1. Approve deploying Admin `8cdb77d` (bundle `95aba279…c763c`) if you want the preview live; then open `/payment-reminders` and View PNG for the automatic-COD order.
2. Confirm on the customer's device that the sent label image is visible with the right article, barcode and amount (closes the S6 live-label gate).
3. S2: work through `.audit-local/task113-historical-checklist.md` in the Historical screen.
4. S5/S7/S8: when a real parcel is booked, enter the Pakistan Post booking receipt reference for that order's article, then paste the official tracking result.
5. Next verified Advance order: rerun the Task113 queries.
