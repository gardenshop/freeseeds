# Task070: customer WhatsApp label and live acceptance (2026-12-08)

Written for: you, as owner.

## Result

- **Customer label built and tested in isolation (candidate `4ff83fa`). Not deployed.**
- **Live V2 stage 1 is unchanged.** Early live evidence is good. The 24-hour comparison is not possible until 2026-12-09 16:03 UTC (21:03 Pakistan), so GFS-STABLE-V2.0 is not created yet.

## Fault found in the live design

The picture saved for the customer message was the internal label, including the money-order split and internal reference. Shipment notices are off and no such picture has been saved in production (0 records), so no customer received one. Until the candidate is released, do not switch notices on.

## Customer label (GFS-CUSTOMER-LABEL-001)

| Requirement | Evidence | State |
|---|---|---|
| Required content and Garden Shop footer | Tests; rendered examples | PASS |
| No split, commission, internal reference or financial data | Separate renderer with a fixed field list; tests EN and UR; runtime | PASS |
| Amount from the stored order quote | Route reads the immutable COD quote; Rs.325 and Rs.625 cases | PASS |
| Prepaid wording only after verified payment | Test through the real approval path | PASS |
| Mobile readability | Smallest text 16 of 400 units (about 14 px on a 360 px screen) | PASS (digital) |
| Long address, English and Urdu | Rendered and tested | PASS |
| Barcode | Decoded from four browser-rendered images and from tests | PASS (digital) |
| Resolution and size | 1080 × 1825–2144 JPEG, 212–220 KB (WhatsApp limit 5 MB) | PASS |
| One notice per order; no history sending | Existing single event per order; nothing created for past orders | PASS (tests) |
| Admin label page: preview and save in the local app | Image saved, nothing sent, no console error | PASS (local) |
| Delivery on a real phone through WhatsApp | Needs release and activation | BLOCKED |

Examples (synthetic data, rendered in Chrome with the Admin page's own code): `.audit-local/task070-visual/overview.jpg` and `en-cod.jpg`, `ur-cod.jpg`, `en-prepaid.jpg`, `ur-prepaid.jpg`.

Saving is refused unless the order is an eligible shipment with a postal article number, payment is verified (prepaid) and the picture is the current one. A picture is never sent if the tracking number changed after it was saved.

No template change is needed: the notice is a free-form image, sent only where verified free. The twelve approved shipment templates are unchanged.

## Candidate

| Item | Value |
|---|---|
| Commit | `4ff83facc326ad532ffcac5bb32dc4c496c5d340` |
| API bundle SHA-256 | `0b2e05fa3b2dd100dcb78866b4b2c7131dc04ae4e97a1353cc93dd315e05e75d` |
| Admin bundle SHA-256 | `a501de14f43886f8beac4ef3991fbde5fe4ed59a69ad7c98524ac5f27a0cc097` |
| Manifest | `release/GFS-V2-LABEL-candidate.manifest.json` |
| Migrations, settings | None new |
| Rollback if released | API `128c4373`, Admin `785633c4` |
| Checks | Tests 807/807, typecheck, lint, audit 0, dry-run, runtime 95/95, protected files 923/923 |

## Live evidence, 16:02:50 to 16:34 UTC

| Item | State |
|---|---|
| Messages answered | PASS: 24 of 24 |
| New order and one-tap COD | PASS: one; Rs.500 + Rs.125 = Rs.625; confirmed once |
| Easypaisa instructions and QR | PASS: delivered |
| JazzCash QR, payment switching | PENDING |
| Receipt acknowledgement, unusable-file reply | PENDING: no receipt yet |
| Free-window proof | PASS for 1; rate needs 24 hours |
| Reminder formatting | PENDING: none sent; 1 blocked for lack of free proof and closed cleanly |
| Stale reminder suppression | PENDING |
| Packing, dispatch, settlement | PENDING: no action yet |
| Money consistency | PASS: 2,690 orders, PKR 858,300, 2 paid |

Message volume fell after the release (about a quarter of the same half hour yesterday at 16:28). Meta's own count of received messages rose by 9 while ours rose by about 10, webhooks return 200 and the share handled is unchanged, so messages are not being lost. The cause is not established; check ad delivery for today.

## Speed and billing

| Measure | Baseline median / P95 | Since release median / P95 / max | Samples |
|---|---|---|---|
| Send start | 3.4 / 5.3 s | 2.6 / 3.2 / 3.9 s | 23 of 500 needed |
| Meta acceptance | 5.6 / 7.6 s | 4.2 / 6.1 / 7.4 s | 24 |

These are not yet a result. Queue: 2 producers, 1 consumer; no dead-letter consumer or backlog action taken; one reminder job quarantined by design. Meta (2–8 December): 6,254 delivered, all free, 0 paid.

## Receipts without an acknowledgement

11, read only. At 16:28 UTC, 3 could still be messaged (13.3, 13.4 and 16.2 hours left). All were earlier blocked by the free-only guard. Nothing was sent or approved; live Admin has no manual send.

## Acceptance

32/44 (73%), unchanged. The physical 4×6 print gate (S6) is deferred by your scope change and stays open; it is not passed.

| Stage | S0 | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Complete | 90% | 83% | 75% | 75% | 80% | 67% | 33% | 50% | 50% | 60% |
| Remaining | 10% | 17% | 25% | 25% | 20% | 33% | 67% | 50% | 50% | 40% |

## Requirements

| Task070 section | Status |
|---|---|
| 1 Protect live V2 | PASS: NO_DRIFT at start and end |
| 2 Owner label requirements | PASS |
| 3 Architecture and rendered examples | PASS |
| 4 Delivery path | PASS in tests; live delivery BLOCKED |
| 5 Live acceptance | BLOCKED: partly passed, rest awaits genuine activity |
| 6 24-hour comparison | BLOCKED until 2026-12-09 16:03 UTC |
| 6 Billing | PASS |
| 7 GFS-STABLE-V2.0 | BLOCKED |
| 8 Zero regression | PASS |
| 9 Records and push | PASS |
| 9 Genuine-clock pulse | FAIL: at least two gaps over 60 seconds, and one pulse stamped 16:37 was written at 16:36 |

Task069 items still open are the pending rows above, the 24-hour comparison and the V2.0 baseline. Its label print check is replaced by your scope change.
