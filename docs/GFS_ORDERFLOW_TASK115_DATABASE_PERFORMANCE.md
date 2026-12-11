# Task115: database performance repair and visual checkout status (2026-12-11)

## 1. Database repair: LIVE (3cbce3a)
- Approved exact artifact: `3cbce3a`, bundle `64f471887364c1b20d45eef0160a27866681a1491982340adc3f1fc5e7a75bcd` (full hash equals the Task114 candidate manifest; rebuilt from a clean archive and the uploaded bundle hashed identically). Deployed 2026-12-11T14:08Z, `--keep-vars --strict`, no migration: Admin `9ed12309`; rollback `6413067d`, then `ac67bbfe`. API unchanged `ae2f5491`.
- Pre-release: Cloudflare account `cb5066a6…` pinned, GitHub `gardenshop`, `NO_DRIFT`, local `EXPLAIN QUERY PLAN` showed all three audit lookups `SEARCH … audit_log_entity_created_idx`, no scan.
- Real production results (separate from the target): before, the timeline query took 14,382 ms and read 29,121,281 rows (read-only measurement); after, the equivalent query took 4 ms and read 962 rows; one bounded request to `/api/payment-reminders` returned 200 in 1,932 ms for the whole endpoint. `/payment-reminders` was not opened before the repair.

## Second defect found (candidate `e83c7d5`, not live)
After the repair the timeline still returned `[]`. Cause: the stage query binds each of 60 ids twice (120 bound parameters), above D1's limit of 100; the error is swallowed by the route (`catch {}`), so the page was empty since release. Proven by a new test that enforces the 100-parameter limit and seeds 70 intents (it failed with `[]`, passes after the fix). Fix: reads in chunks (40 ids per stage query, 60 per message query). The local audit of other Admin queries found one more risk: the orders change-poll bound up to 100 ids plus filter bindings; its batch is capped at 50. Other spread-binds are bounded (page sizes 25/50/100; the historical screen already chunks). One note without change: a rare manual-tracking duplicate check scans `audit_log` by action only (operator action, not a poll).
Candidate manifest `docs/release/GFS-V2-TASK115-candidate.manifest.json`: bundle `efe27088…d49d023a`; vitest 965/965, runtime 120/120, tsc and ESLint 0, dry-run PASS. Deploying needs exact approval of `e83c7d5`.

## Incident check (overload about 13:50Z)
D1 answers normally; main queue 70 in, 70 acknowledged, 0 retried, backlog 0; no new receipts or unmatched receipts since 13:30Z (none lost); approved payments unchanged at 10, no `PAYMENT_APPROVED`, attestation or COD-conversion audits in the window (no duplicate financial events); 21 outbound messages in 13:40-14:00Z (13 READ, 6 DELIVERED, 2 SENT) and one `PERMANENT_FAILURE`, a proactive T+25 reminder blocked by the verified-free guard at 13:44Z (a policy result before the overload, not an error).

## 2-3. Visual checkout: BLOCKED (design files not found)
`GFS-approved-checkout-designs.zip` and `01-offer.png`, `02-order-summary.png`, `03-payment-options.png` are not in the project folders, Downloads (listing and name search), Desktop, Documents, `.audit-local` or the repository. Attachments in a chat are not on this machine. No design was invented and nothing in checkout was changed: content, action IDs and COD authorization are untouched. Implementation (server-rendered graphics, native buttons, EN/UR, hashed consent text, fallback) starts when the files are on disk.

## 4-5. Audits and gates
Verified this task: Cloudflare account pinned, GitHub `gardenshop`, `NO_DRIFT` against `GFS-V2-TASK115-LIVE.manifest.json`, queue and receipt checks above. PNG preview was verified live in Task114. Not repeated (to protect the database): receipt attachment (no eligible order), invoice-level billing (Hoja and payment-card exposure; owner read-out). Historical reconciliation, postal booking, S6 physical printing (deferred): unchanged, owner/external; the private checklist stands.

## Acceptance
Unchanged: 39/44 = 88.6%. S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100; operational scope 30/30.

## Task105-115
105-111 PASS; 112 PASS; 113 PASS; 114 PASS (preview, S6 live label), 115: database repair 1 PASS (4 ms/962 rows), timeline second defect FOUND (repair candidate), visual checkout BLOCKED (files missing), S2/S5/S7/S8 BLOCKED on owner or Pakistan Post.

## Owner checklist
1. Approve Admin `e83c7d5` (bundle `efe27088…d49d023a`) so the timeline shows data.
2. Put the three design images on this computer (for example `D:\free seeds\gfs-order-001-rev2\.audit-local\designs\`) or give me their path.
3. Historical checklist, postal booking receipt, optional Billing Hub read-out (as in Task114).
