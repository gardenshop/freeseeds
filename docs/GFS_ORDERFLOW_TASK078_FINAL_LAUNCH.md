# Task078: final launch

Gates stay 34/44 (77%); none closed. No production change; drift NO_DRIFT at 15:47 UTC. Candidate `4aa9835` (fallback `449b506`) unchanged.

## Records
- `GFS-PROJECT-ISOLATION-001` and `GFS-DIRECT-TRACKING-001` added to `rules.md`; package D (Label Printer baseline) withdrawn from the release package.
- Tracking: link only from `pakistanPostViewUrl` (tests in `postal-follow-up`, `shipment-notifications`); plain URL, so it does not depend on the WhatsApp window; follow-up flags Admin-only.

## Live acceptance, read once at 16:04 UTC (21:04 Pakistan), Admin analytics aggregates, synthetic-free
| Window (UTC) | Inbound | Eligible/accepted | Delivered | Failed | Suppressed | Unresolved | Coverage | Median | P95 | Queue/dead | Billing incidents |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-09 | 172 | 171/171 | 149 | 0 | 0 | 1 | 100% | 5.05 s | 6.41 s | 0/0 | 0 |
| 2026-12-08 | 391 | 386/386 | 351 | 0 | 0 | 5 | 100% | 5.75 s | 7.12 s | 0/0 | 0 |

Reconciliation balanced; no duplicate responses. Orders 12-09: 26 submitted, 0 paid or fulfilled.

## Verdict: not complete (BLOCKED on sample and evidence)
- 500 comparable replies are not reached for 12-09 alone (171). 12-08 contains pre-release hours, so adding it is not comparable.
- The analytics endpoint gives one latency series (median/P95), not send-start and Meta-acceptance separately; the rollback thresholds were not applied to the separate series. 12-08 P95 7.12 s is a flagged margin, not a threshold ruling.
- Genuine payment and fulfillment evidence: none new (0 paid or fulfilled).
- Proposed single alternative for owner approval: extend the observation window until 500 accepted replies exist after the release, read once (about 2 more days at ~170 per day), with the same thresholds and the separate series read from D1. No traffic generated.
- GFS-STABLE-V2.0 is not tagged.
