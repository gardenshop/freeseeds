# GFS ORDERFLOW Task118 - Safe article release and visual checkout (2026-12-11)

## 1-2. Article safety and release: DONE (live)
- Owner approved RGL2611 and the reserved starts. Checked before deploy: counters VPL 2612 next 23, RGL 2612 next 4; 25 references (22 VPL, 3 RGL), last allocation 15:18Z, none after the Task117 report; no genuine allocation yet in the new series.
- Approved 6b5bf07 would have deleted the labels of the six notified, quarantined orders on its next minute run (all READ or DELIVERED). Minimal successor `5ed0b2e` skips every article below sequence 1000; Admin bundle unchanged (`b67c1d24...`). API bundle `c53b2a06b432324bbef37cac25e3a91188aa109f877fb4f4f04c9ec83688f4ab` replaces the approved `1178fabaf...` (the owner-anticipated corrected successor).
- Deployed 2026-12-11T20:50Z, `--keep-vars --strict`, no migration, Time Travel bookmark `00000457-000027ce-0000513e-07a5aea03fa83695c65eabebef178bae` taken first: API `50a4c57e-409d-47c8-bcc7-076313643301`, Admin `736cdf5a-ce11-4870-9f15-acfbeb30061b`. Identities: GitHub `gardenshop`, Cloudflare `cb5066a6...`. `NO_DRIFT` on `GFS-V2-TASK118-LIVE.manifest.json`.
- After deploy (read-only, entity-scoped): `postal_shipments` 0 (every existing article is quarantined, nothing enrolled), 0 labels deleted, counters unchanged. The counter jumps to 1000 on the first genuine allocation (not yet observed).
- R2 retention settings (`getfreeseeds-receipts-staging`): no object lock rules; the only lifecycle rule aborts incomplete multipart uploads after 7 days; R2 has no object versioning, so a delete is permanent and immediate. Deletion semantics verified by `head` after `delete` in tests. Receipts under other prefixes are never touched.
- Admin: after deletion the preview answers 410 `LABEL_DELETED_AFTER_DELIVERY` and the timeline shows "delivered, image deleted".

## Six notified numbers: investigation and correction procedure
VPL26120016 and VPL26120018 to 0022 were notified (five READ, one DELIVERED) with text that promised tracking only after Pakistan Post registration and no link; no postal history was ever bound or announced for them (`postal_shipments` is empty). Their labels and evidence are preserved by the code guard (equivalent to a retention hold). Procedure, for owner action only: (1) owner states per number whether that parcel was booked under that number; (2) a booked number is kept and the order's official article recorded; (3) an unbooked conflicting number is corrected by an audited, owner-approved Admin action that issues a new number from the 1000+ series and sends no unsolicited message (a customer is told only through an eligible free reply); no automatic renumbering exists or is shipped.

## 3-4. Postal automation and retention: live as in Task117 (enrollment, chronology, quarantine, indexed due polling, no receipt upload, Pakistan Post retrieval off).

## 5. Visual checkout: implemented, NOT live (candidate `c0aa95a`)
- API-only (bundle `f95f842af60a0f34456ebe1f2cf9010502609037285898c420d8a134b797b6a6`, 3,989,783 bytes, +21 KB), switch `VISUAL_CHECKOUT_ENABLED` unset (off). Previews in `.audit-local\previews-task118\` (offer, summary, payment, English and Urdu).
- Measured (local, synthetic, resvg-wasm): cold render 27-39 ms, cached 0 ms, PNG 39-83 KB, width 800. Worker CPU in production not measured (not deployed).
- Fallback tested (renderer unavailable: text and buttons identical, no header); enabled path tested end to end (header present on OFFER, SUMMARY, PAYMENT; buttons and action IDs unchanged).
- Limits: no JazzCash/Easypaisa logos (not fabricated), no device observation, previews are renderer output, not WhatsApp screenshots.

## 6. D1 (no full-table production counts this round)
Measured: database 396.6 MB, 74 tables. Sample of the newest 1,000 audit_log rows: 937 are `WHATSAPP_WEBHOOK_RUNTIME_OBSERVED` (avg 130 B); the other actions are single digits. So recent audit growth is dominated by one low-value event, written for each webhook. Plan (nothing destructive implemented): (a) owner decision to stop writing or aggregate it (code change, no migration); (b) a bounded purge of rows older than N days in chunks of 50 by primary key, only after (a) and with an index decision; (c) table-level size attribution from an encrypted snapshot instead of production. Not measured: per-table bytes, read/write metrics trends (dashboard analytics not opened this round).

## 7-8. Tests and closure
vitest 995/995 (12 new this task), runtime 120/120 in three consecutive serialized runs, tsc 0, eslint 0, audit 0. Earlier 115/120 run: the local emulator D1 session-token error with 2x latency during a busy period; not reproduced in three clean runs, root cause inside the local emulator not isolated. Queue consumer present, staging DLQ empty, Admin timeline and /postal load without console errors. Receipt-attachment and change-poll browser checks remain covered by tests only. Acceptance 39/44 unchanged: no genuine postal booking or historical evidence yet. Task105-118: no known regression; open: visual activation, S2, S5, S7, S8 evidence, S6 physical printing deferred.
