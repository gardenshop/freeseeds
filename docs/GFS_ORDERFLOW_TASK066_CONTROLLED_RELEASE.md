# Task066: controlled V2 release, GO/NO-GO (2026-12-08)

## Decision

**GO for stage 1**, subject to the owner's approval. Nothing has been deployed.

Candidate `871deb59` is superseded: it was not safe with reminders on. The approval to give is:

> Approve release of a4df1db7, stage1, recovery on, listed deferrals accepted

## Defects found and fixed in this task

All four also exist in live V1.1.

| Defect | Effect | Fix |
|---|---|---|
| A reminder that could not be sent wrote a status the table rejects | 50 live reminder stages stuck as sending, no suppression record, queue run failed | Stage closes as failed with an audit record |
| A reminder was not marked as proactive | The customer's already answered message was relabelled unresolved | Reminders and the three Admin notices no longer rewrite reply accounting |
| No check that the chat is still on that order, or that the order is open | An older, held or owner-attested order could be reminded | Skipped, checked immediately before sending |
| An unreadable receipt file (wrong type or over 10 MB) failed the webhook | No reply; Meta redelivers | The customer is asked for a photo or PDF, in their language |

## Exact artifacts

`docs/release/GFS-NEXT-V2-candidate.manifest.json` (full SHA-256 values). `--verify` passed.

| Item | Value |
|---|---|
| Commit | `a4df1db7d8e1b844bbf5181c82f33e29db0f3986` |
| API bundle (starts) | `ce5808feb9a740a4` |
| Admin bundle (starts) | `0526e86975e7c349` (unchanged from `871deb59`) |
| Migrations 0054–0060 | unchanged from the rehearsal |
| Live now | API `2af4c35e`, Admin `670d1150`, schema 0053 |

## Gates

| Gate | Result |
|---|---|
| Tests, typecheck, lint | 790/790, clean |
| Runtime acceptance | 92/92 |
| Dependency audit | 0 vulnerabilities |
| Label Printer hashes | 923/923 |
| Admin browser walk-through | reused: Admin bundle identical |
| V1.1 on upgraded database | reused: 617 passed, 1 skipped; migrations and V1.1 unchanged |
| Recovery rehearsal | reused: migrations unchanged |
| Production drift | NO_DRIFT |
| Migration preconditions on live | 0053 applied, 0054–0060 objects absent, six guards present, no duplicate tracking numbers |
| Configuration and bindings | identical; only new values are `SHIPMENT_NOTIFICATIONS_ENABLED=false`, `POSTAL_TARIFF`, `LABEL_SENDER` |
| Recovery point | D1 Time Travel available; take a fresh bookmark immediately before migrating |
| Queue backlog | none pending |
| Totals before release | 2,684 orders, PKR 855,800 payable, 2 paid (PKR 1,100) |

## Stage 1 scope

On: existing payment-choice recovery reminders. Off: all new automation, 30-minute workflow, shipment notices, postal retrieval, CAPI, Bank Transfer. Checkout is unchanged. Admin gains the V2 screens, including the new shipping label.

## Expected reminders

- No backlog is replayed. Only stages still pending are processed; stuck and skipped stages stay closed.
- Every reminder attempt on 7–8 December was blocked (51). Orders run at about 40 a day.
- Expect at most about 20–50 reminder messages a day, only where Meta's free window is proven, so at no charge. The real number is not known until measured; existing chats whose proof was discarded may stay blocked.
- Meta documents the ad free window as "up to 7 days" and documents no rounding. The two-minute tolerance rests on observed webhooks; no send goes past the earlier of Meta's expiry and seven days.

## Receipts

Tested: English and Urdu acknowledgement, repeated and redelivered receipts, a late-delivered receipt, unreadable files, review state. No receipt approves a payment.

Live, since 1 December: 11 orders in payment review have no accepted acknowledgement; 3 still have an open service window. Nothing is replayed automatically. Review them in Admin.

## Open items you accept by approving

| Item | State |
|---|---|
| Physical 4×6 scan of the new label (VPL00000001) | Not done. Recommended before approval: print `docs/release/GFS-synthetic-test-label.pdf` and scan it |
| Pakistan Post registration, live tracking, commission basis (O12 basis, O16) | External; features stay off |
| Label and tracking link to customers (O10, O14, O15) | Off |
| Return and abandonment analysis (O03), historical cleanup (O06), notification numbering (O07), documentation (O23) | Deferred; no checkout, payment or dispatch safeguard depends on them |
| Voice, video and sticker messages | Recorded with a reason, not answered (as live) |
| Published Urdu confirmation template wording | Old wording, as live |

Acceptance stays 31/44 (70%). The other 13 gates need the label scan, external parties or live evidence after release.

## Release sequence

As in `docs/release/GFS-NEXT-V2-release-plan.md`: account check, version and Time Travel record, 0054 to 0060 one at a time, API, Admin, `--keep-vars --strict`, read-only checks. No production test order.

## Rollback thresholds

Ask the owner to roll back if app send-start median exceeds 4.5 s or P95 7 s, Meta acceptance median exceeds 6.5 s, unresolved or suppressed inputs exceed 6%, or any order or payment inconsistency appears. The fix to reminder accounting lowers the unresolved figure by itself, so compare it with that in mind. Roll back to API `2af4c35e` and Admin `670d1150`; never reverse D1. Nothing rolls back automatically.
