# GFS ORDERFLOW Task117 - Postal series, scheduler, label retention (2026-12-11)

## 1. Admin release: DONE
Admin `22b17e71` (code `b64d5ea`, bundle `e72002a6...fe8c`, verified identical before upload; `--keep-vars --strict`; no migration). Identities: GitHub `gardenshop`, Cloudflare `cb5066a6...` "Get Free Seeds". Live check: timeline table populated, no error banner, 0 console errors. Drift `NO_DRIFT` (`GFS-V2-TASK117-LIVE.manifest.json`). Rollback `bc3b4932`.

## 2. Article numbers: collision confirmed, candidate built
- Allocator state (read-only): VPL 2612 sequences 1 to 22, RGL 2612 sequences 1 to 3, all allocated 2026-12-10 onward. `VPL26120004` has postal history from 2026-12-02, so the low range overlaps numbers issued outside GFS; the owner also reports `VPL26120335` and `RGL26110033`.
- Six customers have received an article notice carrying a low number (VPL26120016, 0018 to 0022; five READ, one DELIVERED). Those notices stated that tracking would follow Pakistan Post registration and carried no tracking link. Whether those parcels were booked under those numbers is unknown: owner reconciliation needed.
- Candidate `6b5bf07` (not live): allocation from 1000 (`VPL26121000`, `RGL26111000` pinned to 2611), quarantine below 1000, fail-closed at 9999. RGL 2611 is consistent with the owner-reported external RGL26110033; the series is only owner-evidenced, not independently verifiable here.
## 3. Scheduler (candidate)
Enrollment without receipts, assumed vs verified booking audits, chronology check (rejects history older than the allocation, the VPL26120004 case), quarantine, indexed next-due polling (`EXPLAIN` asserted in a test). Retrieval from the Pakistan Post site remains disabled (no authorization reference). The screenshot fixture was not on disk; the parser already reads a real page format (existing tests).
## 4. D1 audit (read-only, bounded, measured once)
Database 396.6 MB, 74 tables. Rows: audit_log 286,372; outbound_messages 95,974; outbox_jobs 5,961; orders 2,778; customers 2,773; postal_shipments 0. The count query itself read 393,858 rows in 855 ms (not repeated). Observations: size is large relative to order volume, likely webhook/recovery payload and audit growth (table-level sizes not measured: no dbstat access attempted to avoid load). Candidate adds per-minute: one enrollment select (indexed by NOT EXISTS on the postal_shipments primary key), one retention select over outbox_jobs (5.9k rows, status filtered). No migration. Cost implication of the candidate: negligible against the free D1 allowance; no before/after measurement is possible until deployed.
## 5. Label retention (candidate)
Implemented as GFS-LABEL-RETENTION-001; R2 deletion verified by `head` after delete in tests. R2 versioning/object-lock: not enabled on this bucket as far as the registry records; not independently verified.
## 6. Visual checkout: NOT implemented
The three design images are now on disk (reviewed). Implementation needs an API candidate (server-rendered headers, native buttons, fallback, consent hash) and was not started in this stage.
## 7. Tests
vitest 983/983 (15 new), runtime 120/120 (serialized clean rerun; one overlapped run 115/120 from the known local emulator D1 session-token error), tsc 0, eslint 0, audit 0.
## 8. Gates
Acceptance 39/44 unchanged (no genuine postal booking evidence yet). Task105 to 117: no regressions known; visual checkout BLOCKED→pending implementation; S2/S5/S7/S8 owner-evidence gated.
