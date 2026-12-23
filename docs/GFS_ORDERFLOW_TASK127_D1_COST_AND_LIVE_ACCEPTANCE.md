# GFS-ORDERFLOW-TASK127 D1 cost optimization and live acceptance (2026-12-23)

## 1. Migration 0075 candidate (local verification complete)
- Candidate commit `3f80e01bcc58a4d8e850fb709f0551d51856d486` (tree `2855453874a4…`). Manifest: `docs/release/GFS-V2-TASK127-candidate.manifest.json`.
- Migration `0075_whatsapp_events_hot_path_indexes.sql`: SHA-256 (LF) `1e4199e925d905f64f3a7b61ce7e2819a4542ef1a76273b1f9b9a639a26a4854`. Additive only: `whatsapp_events(correlation_id)` and `whatsapp_events(event_type,status,created_at,id)`, ledger row 0075. Idempotent (second apply changes nothing).
- Runtime code between live `bf75032` and `3f80e01` differs only by this file. Clean-archive dry-run bundles are byte-identical to the live served bundles (API `147a4f2b…`, Admin `5af40b7b…`): **no Worker deploy is needed**. Step 2 is the migration only.
- Synthetic benchmark (197,000 synthetic rows, node:sqlite, no production data):
  - Correlation `COUNT(*)` (webhook): SCAN → SEARCH USING COVERING INDEX; median 14.276 → 0.004 ms.
  - Recovery `RECOVERY_PAYLOAD_PENDING_0052` replay and `RECOVERY_PAYLOAD_STORE_PENDING` repair (both run every minute): SCAN + temp B-tree → SEARCH USING INDEX (event_type=? AND status=?), no temp B-tree; median 0.469 → 0.033 ms.
  - Resume markers (automation off): SEARCH on matching rows only; 17.034 → 0.011 ms.
  - Results identical before/after; `integrity_check` ok; `foreign_key_check` 0; row count unchanged.
  - Write overhead: 4,000 inserts + 4,000 status updates 40.6 → 73.1 ms median (n=5). D1 rows_written per insert about 4 → 6, per status update 1 → 2. Storage +15.4 MB on 197,000 rows.
- Gates: vitest 1293/1293, tsc 0, ESLint 0, npm audit 0, dry-run PASS, runtime acceptance 120/120 (0075 on a fresh local D1), `verify-v1-on-v2-schema` PASS (0054–0075).

## 2. D1 cost: before / expected after (estimate, not measured)
- Before (Task126 `wrangler d1 insights`, 24 h): the three scans read about 1.08 billion rows a day (about 32 billion a month).
- Expected after: each lookup reads only matching index entries (a few rows for the correlation count; pending markers only for recovery), so those three statements fall from about 1.08 billion to well under 1 million rows a day. Extra rows written estimated at about 10,000 a day from table growth (about 197,000 rows in about 67 days), roughly 0.3 million a month.
- Actual after-change cost is **not measured**: it needs the migration and a post-change `wrangler d1 insights` read.

## 3. Blockers found
- **Cloudflare identity mismatch:** local Wrangler OAuth is signed in to a different Cloudflare account, not the registered GFS account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. No remote command was run. Step 2, the post-change insights and the production lifecycle reads need the owner to sign Wrangler in to the registered account.
- Migration approval: not given yet.

## 4. Tester, orders, Meta
- WhatsApp Web profile (identity key, not the chat list) matches one of the two authorized tester numbers (verified privately). The protected EN/UR test still needs a test window (configuration-only redeploy, test-order holds), which needs the registered Cloudflare account and explicit window approval. Nothing was sent.
- Genuine post-Task125 orders: not checked (production read blocked by the identity mismatch).
- Meta display name "Get Free Seeds": In Review, Connected. No submission, no ad change. Offer Design 03 stays deferred.

## 5. Status
- Task123 lifecycle live evidence BLOCKED; Task124 PASS; Task125 deploy PASS, tester acceptance BLOCKED; Task126 PASS except tester and orders; Task127 item 1 PASS, items 2–4 BLOCKED (approval, identity, test window), item 5 PASS (monitored), items 6–8 PASS for the work possible.
- S0–S9: 39/44 = 88.6% unchanged. Not 100%.
- Correction (Task128): the identity mismatch above was a filtering error; the registered account was available. See the Task128 report.
