# GFS-ORDERFLOW-TASK126 live acceptance and closure status (2026-12-23)

## 1. Production verification (read-only, ~11:55Z)
- API 34b2914d, Admin ff34d927 (100%), ledger 0074, `verify-gfs-stable-v1.mjs` against GFS-V2-TASK125-LIVE = NO_DRIFT.
- Financial: 17 APPROVED payments, 0 amount mismatches. New dead-letter outbox rows since deploy: 0; overdue queued jobs: 0 (older 27 DEAD_LETTER rows are Oct 17 - Dec 1 history).
- Queues: `getfreeseeds-events-staging` and `-dlq` exist (DLQ has no consumers or producers). R2 `getfreeseeds-receipts-staging`: r2.dev public access disabled, no custom domain (unauthenticated r2.dev URL answers 401).
- Scheduler: minute job live; no genuine order created since 08:53Z, so no post-deploy lifecycle has run yet.

## 2. Tester session: BLOCKED (owner QR login)
- The WhatsApp Web session in the owner Chrome is a personal account whose number ends 1054; neither authorized tester ends <tester-B suffix> or <tester-A suffix>. Nothing was sent and no test flag or window was touched.
- Owner step (QR login is unavoidable): on the tester phone (<tester-B> or <tester-A>) open WhatsApp > Settings > Linked devices > Link a device, and scan the QR code shown in the WhatsApp Web tab of the owner Chrome (first sign the personal account out of that tab only if you agree to it). Then tell me; I verify the number from the signed-in profile and run the protected EN/UR tests.

## 3. Genuine post-deploy orders
- None yet. Before-deployment baseline (2026-12-10..23): 262 genuine orders, 146 converted (55.7%), 73 expired (27.9%), 25 still DETAILS_COMPLETED (9.5%). After-deployment comparison cannot be computed (0 orders).

## 4. Meta display name
- WhatsApp Manager > Phone numbers (read-only): the single number shows display name "Get Free Seeds" with status "In Review", Connected, quality Medium. The "display names were not approved" banner refers to an earlier submission. Remedy within Meta rules: wait for the current review; if rejected, submit a name that matches the business/website brand and follows the display-name guidelines (no generic terms, no unrelated brand); no ad change and no charge is involved. No submission was made.

## 5. D1 costs (existing `wrangler d1 insights`, last 24 h)
- Three full scans of `whatsapp_events` dominate: `COUNT(*) ... WHERE correlation_id=?` (2,572 runs, avg 197,019 rows each, 507 M rows), and two RECOVERY_PAYLOAD scans (1,484 and 1,449 runs, ~197 k rows each, 293 M and 286 M). About 1.08 billion rows read per day (about 32 billion per month) from these three alone.
- Repair candidate (commit on top of bf75032): migration `0075_whatsapp_events_hot_path_indexes.sql` (forward-only, additive: `whatsapp_events(correlation_id)` and `whatsapp_events(event_type,status,created_at,id)`; ledger row 0075). Local query plans: SEARCH ... USING (COVERING) INDEX for all three. Gates: vitest 1293/1293, tsc, ESLint, audit 0; runtime acceptance 120/120. It needs MIGRATION AND DEPLOY approval (not requested yet; no remote change made).
- Next scans by cost: tracking article lookup (14,656 rows x 1,451) and conversation dashboard (37,912 x 268); not urgent.

## 6. O01-O23 (recovered from docs/GFS_ORDER_001_CURRENT_AUDIT.md, register and Task122 audit)
O01 audit COD_PENDING/DETAILS_COMPLETED states: done/live. O02 customers with neither COD nor paid Advance: done/live. O03 abandonment investigation: live (Task073; Task123 refreshed the cause analysis). O04 30-minute reminders: live and rebuilt in Task123 (T0 at DETAILS_COMPLETED), live acceptance open. O05 advance/COD/cancel within 30 minutes: live, acceptance open. O06 safely resolve unclear historical orders: partial (owner confirmation). O07 revise notifications 2 and 5: partial (owner confirmation). O08 VPL for COD: built; first genuine VPL26121000-26121004 verified (Task122). O09 RGL for paid Advance: built, awaiting a genuine verified Advance. O10 individual label then send: built/off. O11 COD gross rule: done/live. O12 gross export / commission basis: open (owner). O13 Advance label without amount: built. O14/O15 send label with VPL/RGL and link: built, off. O16 official tracker one-click: blocked externally (site terms). O17 free-only messaging: done/live. O18 paid-order confirmation: done/live. O19 simplified Admin approval: code live, acceptance open. O20 TID uniqueness: code live, acceptance open. O21 reuse audit: done. O22 task register: done. O23 plan/handover/protocols: partial. (Statuses carried from the register; items needing live traffic stay open.)

## 7. Requirement status (Tasks 123-126)
- Task123: repair built/tested/deployed (PASS); real-time live lifecycle BLOCKED.
- Task124: PASS (gates) ; desktop ad entry intentionally not performed.
- Task125: deploy PASS; tester acceptance BLOCKED.
- Task126: items 1, 4, 7 PASS; item 2 BLOCKED (QR login); item 3 BLOCKED (no orders yet); item 5 PASS (deferred); item 6 index candidate ready, new approval needed; item 8 below.
- S0-S9 and 44 gates: 39/44 = 88.6% unchanged (S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100). Open five need external/owner or genuine-movement evidence. Not 100%; launch readiness: core checkout and fulfillment operating; live evidence of the 30-minute repair outstanding. Freeze: functionality deployed at bf75032 is frozen except by the pending index candidate.
