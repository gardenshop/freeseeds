# GFS-ORDERFLOW-RECOVERY-ACTIONABILITY-031

Date: 2026-12-02
Repository: `gardenshop/freeseeds`
Branch: `codex/gfs-order-001-rev2`
Task031 base: `95d37a72d286ddef525b8de50f27f2654225b7ba`
Implementation commit: `31bf705ff95e576c7d0217506bfceb23dd6ae847`

## Disposition

**Recovery actionability and local outbox safeguards PASS. Production remains NO-GO and unchanged.** Task031 performed no Cloudflare mutation, production D1 read/write, Worker upload/deployment, Queue/DLQ operation, route/traffic change, provider request, customer message, or live CTWA attempt. Production is still on API `8e9c3192` / Admin `3e4b7c26`, schema0048. Uploaded API Recovery `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` and Admin Recovery `e377e637-c882-4e72-9999-b7e0e61214d6` predate Task031 changes and must not be activated.

## Recovery-Resume Behavior

- Recovery intake keeps the Task029 contract: preserve the complete original signed body in the private `RECEIPTS` R2 bucket, key it by SHA-256, verify metadata/body readback before acknowledgment, and keep only the hash marker/accounting in D1. A failed write/readback remains non-acknowledging. A provider retry for an existing `RECOVERY_PAYLOAD_STORE_PENDING` marker retries the same content-addressed archive before any normal-mode processing.
- Recovery Cron reconciliation remains no-send and runs only when the schema0052 accounting ledger is available. At normal-mode resumption, INTENT-030 expiry is applied first; pending Recovery payload/status reconciliation then runs before other automation. Normal mode processes up to100 inbound messages per scheduled tick, globally serialized by a D1 lock with stale-lock recovery. R2 body and SHA are reverified before each envelope is resumed.
- Each inbound message is isolated from the verified original body and internally re-invoked through the actual webhook/business handler with the original provider event ID/timestamp plus a secret HMAC proof bound to the original payload hash and event ID. This preserves original text, referral and timestamps; per-message order is stable by provider timestamp. The original signed body remains unchanged in R2. The synthetic body/proof is never returned or logged.
- Provider callbacks without the internal resume proof cannot reprocess `RECOVERY_SUPPRESSED`/terminal events. A final message status is not treated as actionable again. A process interruption leaves the event/marker resumable; existing outbound idempotency is consulted before replay. Accepted/delivered/read and explicit unknown-acceptance evidence are preserved. Stale `SENDING`, `UNKNOWN_ACCEPTANCE`, or other unverified acceptance is marked unresolved and never retried blindly. Only an explicit safe nonacceptance may use bounded retry.
- Current conversation/order state and free eligibility are revalidated by the normal handler. No paid fallback exists. Expired service/FEP windows, unsupported inputs, superseded states, invalid timestamps, or missing evidence become explicit suppressed/unresolved outcomes. Unresolved R2 evidence is retained; no automatic R2 deletion or seven-day delivery claim.
- Recovery Mode returns before all send paths. Normal resumption is unavailable until schema0052 exists; normal scheduled/Queue paths fail closed on schema0048. No new migration was added. Existing0049 stays forward-only;0050 remains unchanged;0051/0052 protections are unchanged.

## Outbox Disposition

- CAPI is permanently disabled for this release by a shared compile-time release guard in API/Admin paths. New lead CAPI records are retained as `QUARANTINED_CAPI_RELEASE_OFF`, not queued for transmission. Admin purchase CAPI creation is disabled. API scheduled disposition and the Queue consumer quarantine eligible pending CAPI jobs in bounded batches; accepted/provider-ID evidence is preserved as SENT and unverified prior attempts become `UNKNOWN_ACCEPTANCE`. Existing dead-letter/permanent-failure records are preserved. Nothing is transmitted, deleted, bulk-retried, or replayed.
- Payment-instruction outbox work is checked per order before Queue dispatch and again in the Queue handler: order existence/amount/number, current PAYMENT_PENDING/PENDING state, unarchived/non-COD state, selected method, payment review/TID/receipt evidence, verified payment configuration, current free eligibility, and text/QR provider idempotency. Paid, COD, cancelled, expired, archived, superseded, evidenced, invalid, or non-free instructions are quarantined with explicit reason status. A known free-window/provider rejection or R2 QR-not-found may retry only within the bounded safe policy. Stale SENDING or unknown acceptance becomes terminal and is never resent.
- Other unknown kinds and aged campaign/recovery jobs are quarantined; DEAD_LETTER, PERMANENT_FAILURE, SENT, and UNKNOWN_ACCEPTANCE remain terminal. A known explicit 429/media rejection is distinguishable from unknown acceptance. Queue/Cron do not delete the D1 outbox record or revive a historical campaign.
- INTENT-030 expired deadlines are never restarted. The already-defined final T+30 expiry notice is not a new deadline or a reopened order; its existing state/deadline remains immutable.
- All outbox transitions above are code-path behavior tested locally only. The Task030 aggregate snapshot (`CAPI_LEAD/PENDING=2540`, `CAPI_PURCHASE/DEAD_LETTER=2`, payment instructions/PENDING=4) is historical and was not refreshed in Task031. No production row was read or changed. The 4 pending instructions still need a separately authorized production disposition if an outbox mutation is required.

## Task030/031 Requirement Status

| Requirement | Status | Result |
|---|---|---|
| Task030 complete-body Recovery archive | PASS (local implementation) | Signature, bytes, R2 readback/hash, failure non-ack and retry remain covered. Existing uploaded9dc/e377 are stale relative to Task031. |
| Task030 Admin assignment vs request share | PASS (carried forward) | Configured100/0 versus dashboard request-share6.4/93.6 remains distinct; no route change. |
| Task030 Preview containment and Access | PASS (carried forward) | Effective Preview URLs OFF; Admin Access unchanged; `has_preview` metadata is not enablement. |
| Task031 ordering/timestamps/actionability | PASS (synthetic) | Original provider timestamp/order replay, multi-message recipient, current-state/free checks, response evidence and duplicate callback tests. |
| Task031 concurrent/restart/backlog recovery | PASS (synthetic) | Global lock/marker recovery, interrupted processing with unknown acceptance held, concurrent schedules, 101-event work split100+1. |
| Task031 no Recovery sends | PASS | Recovery handler and scheduled tests assert no provider send; local Workerd Recovery intake is no-send. |
| Task031 accepted/delivered/read and unknown acceptance | PASS | Status callback/schema tests plus Queue/outbound idempotency; stale/unknown acceptance is terminal. |
| Task031 expired/superseded/unresolved event reasons | PASS (synthetic) | Expired service windows are explicitly `SUPPRESSED_SERVICE_WINDOW`; malformed/integrity/unknown paths retain reason codes and archived evidence. |
| Task031 INTENT-030 deadlines | PASS (synthetic) | Deadline remains unchanged, state expires before resume, no COD order/restarted schedule; existing final T+30 expiry notice is preserved. |
| Task031 CAPI OFF and pending/dead-letter preservation | PASS locally / BLOCKED in production | API/Admin hard-off, local100+1 quarantine, no CAPI provider call, dead-letter rows untouched. No production outbox action authorized/performed. |
| Task031 four payment-instruction checks | PASS locally / BLOCKED in production | Paid/COD/cancelled/expired, archived, method supersession, receipt/TID and amount mismatch fixtures quarantine. Valid synthetic order is dispatched after per-order/free checks with duplicate text/QR protection. Production rows were not inspected or modified. |
| Task031 other failed/dead-letter work | PASS locally | Unknown acceptance/unsupported/aged/terminal classification tested; no automatic deletion or blind/bulk retry. Production backlog not re-read. |
| Task031 normal Worker profiles/schema compatibility | PASS locally | API/Admin Recovery and normal profiles build/dry-run; schema0048 normal-mode guard and schema0052 replay tests pass. No deploy/migration. |
| Task031 production activation/migration/outbox changes | PASS (not performed) | No production mutation under Task031. |
| Coordinated production authorization | BLOCKED / NOT REQUESTED | Production outbox state, activation, current remote upload/deployment and live acceptance require separate owner authorization and preflight. |

## Validation

- Full Vitest:568 passed,1 skipped,47 files.
- Focused recovery/outbox suite:51 passed; focused payment/financial/free/intent suite:215 passed,1 skipped.
- Node safety:52/52 from the documented Task026 set; the earlier63/63 remains historical evidence, not claimed as rerun.
- TypeScript `tsc --noEmit`, ESLint: PASS.
- Full dependency audit and production audit:0 findings; package manifests were not changed.
- API/Admin Recovery and normal REV.2 Wrangler strict/keep-vars dry-runs: PASS; none uploaded.
- Local Workerd/Miniflare integration: signed synthetic webhook -> actual local D1/R2 -> Recovery Cron -> Worker restart -> normal resume; R2 hash/readback verified. A local-only test wrapper also exercised the Queue producer binding and actual API Queue handler for CAPI quarantine. The expired fixture caused no provider request. No customer/production payload was loaded.
- Protected Label Printer baseline recheck at publication:923 identical,0 changed,0 missing.

## Local Artifact Identity

The API/Admin script SHA-256 is identical between Recovery and normal profiles because Recovery/provider settings are Worker variables/configuration, not code. The config hashes differ. These are local dry-run artifacts only; no remote Task031 version ID exists.

| Profile | Module SHA-256 | Config SHA-256 |
|---|---|---|
| API Recovery (dry-run bundle1,392.55 KiB) | `70f8f70a2e19d2b1fd23952aa27885856bd560d1fdee6699fb3a504fdb3fa9d1` | `1e8e9ee00cf77b486e845e92fbfdb88f8a66d7a7c2ea6c79f4cfa06514ea3f26` |
| Admin Recovery (dry-run bundle1,390.93 KiB) | `382c5bb790b63d71225e09e1a9f64b47b8ceed4b0f9e30159c78c3c22173321c` | `e4c5f4b5561616dcade3d5583f7f23e771a75d99486b7bbbb9356e7e152fc026` |
| API normal REV.2 | `70f8f70a2e19d2b1fd23952aa27885856bd560d1fdee6699fb3a504fdb3fa9d1` | `1658d789c25ed88b194c27fbd551f6ecae493c55e64f441e9f0d976c59513ca5` |
| Admin normal REV.2 | `382c5bb790b63d71225e09e1a9f64b47b8ceed4b0f9e30159c78c3c22173321c` | `4b3eef23d5c058bd1980fb0d9f0bafce20c40ff620387ba4594d8593be7f0573` |

The previously uploaded API Recovery `9dc3890b-c9a4-4a0a-a667-a6245aa65b82` and Admin Recovery `e377e637-c882-4e72-9999-b7e0e61214d6` are not these Task031 artifacts and must not be activated. Replacement inactive upload/deployment requires separate authorization. Artifact temp output was kept under the approved Kilo temp directory and not added to Git.

## Remaining Production Gates

1. Active API `8e9c3192` still predates Task029/031 full-body durability/actionability. A separately authorized replacement Recovery upload and Recovery-only deployment are required before the production runtime uses this fix. Task031 did not perform either operation.
2. The corrected API/Admin artifacts have no remote version IDs; issue separate authorization for one replacement inactive upload of the exact Task031 hashes, verify account identity/settings/version URLs, then verify new IDs remain unassigned.
3. The 4 previously observed payment-instruction outbox rows require owner-authorized current-row validation and, if appropriate, per-row disposition. CAPI stays OFF; preserve pending/dead-letter evidence. Task031 changed no production outbox rows.
4. Keep the two historical PAID/APPROVED conflicts individually held and six COD records held. Postal automation and FIN-MO-002 remain deferred; no code dependency was introduced, but confirm they are nonmandatory for the selected launch.
5. Production schema0048 and existing financial data remain untouched. A fresh encrypted backup and exact0049 -> unchanged0050 ->0051 ->0052 sequence are still required under a future consolidated authorization.
6. Do not run live CTWA/mobile acceptance until remote Recovery durability, Access/preview, outbox reconciliation, artifacts, backup and migration gates pass. Preserve the approved private contact and10-attempt/30-minute cap; attempts remain0/10 and timer not started.

No replacement-upload authorization or production cutover authorization was requested. The production path remains blocked until the separate manual gates above are completed.

## S0-S9 Status

Operational stage-exit percentages remain unchanged from Task030 because no production gate was activated:

| Stage | Complete | Remaining |
|---|---:|---:|
| S0 | 80% | 20% |
| S1 | 100% | 0% |
| S2 | 0% | 100% |
| S3 | 100% | 0% |
| S4-S9 | 0% | 100% |

Accepted operational stage exits remain2/10 (20% complete,80% remaining). Task031 closes local code/test gates, not live deployment/cutover gates.
