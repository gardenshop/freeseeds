# GFS ORDERFLOW Acceptance Register

Current register for S0–S9 and O01–O23. Assessed 2026-12-08 against GFS-STABLE-V1 and the Task058 GFS-NEXT-V2 branch. It replaces the earlier "2/10 stages = 20%" figure; older entries are history.

**Method.** A gate is one acceptance group from `GFS_ORDER_001_TEST_MATRIX.md` (S0 uses its ten audit units), plus one live gate where the stage needs real-world proof. A gate passes only on test or live evidence. Percent = gates passed / gates total. It measures acceptance, not effort.

## Stages

| Stage | Passed | Done | Remaining | Evidence | Exact remaining work |
|---|---|---|---|---|---|
| S0 Audit and isolation | 9/10 | 90% | 10% | Live | Per-contact free-window and pricing evidence (A06). |
| S1 30-minute confirmation | 5/6 | 83% | 17% | V2 local | Live acceptance and enablement (automation is OFF). |
| S2 History reconciliation | 2/4 | 50% | 50% | V2 + live read | Event-denominated abandonment rate. Release of the V2 reconciliation view and owner confirmation; decision on the protected incident order. |
| S3 Receipt/TID approval | 3/4 | 75% | 25% | Local, code live | Live receipt/TID approval acceptance with real funds. |
| S4 Free-only messaging | 4/5 | 80% | 20% | Local, guard live | Per-contact pricing evidence and metrics. |
| S5 VPL/RGL references | 2/3 | 67% | 33% | V2 local | Pakistan Post registration (external) and migration 0054 release. |
| S6 Labels and amounts | 0/3 | 0% | 100% | PARTIAL / BLOCKED | Barcode, reprint mark, manifest, image export and private copy built. Remaining: physical print; VPL principal/commission needs a verified tariff (FIN-MO-002). |
| S7 Postal tracking | 1/2 | 50% | 50% | LOCAL_PASS (mock) | Live: written permission or an official API, provider status mapping and scheduling. Website automation is prohibited. |
| S8 Customer shipment updates | 0/2 | 0% | 100% | PARTIAL | EN/UR copy, eligibility and reserved mock sending built. Remaining: own-label media, approved templates, real sending. |
| S9 Release | 1/5 | 20% | 80% | PARTIAL | Source/build/live parity, staging visual acceptance, controlled tests, 0054 migration and rollback rehearsal, owner approval. |

**Total: 27/44 gates = 61%; 39% remaining. Stages fully accepted: 0/10.** LOCAL_PASS: S1, S3–S5, S7 evidence. LIVE_PASS: S0 and the read-only part of S2. S9 rehearsals are synthetic only.

## Added gates (not part of the 44)

| Gate | State |
|---|---|
| N01 V2 cannot reach production with its own credential | Pass (local); machine login remains outside V2 |
| N02 Messages handled in order | Pass (local); a late older message is not applied and gets an EN/UR notice |
| N03 Financial audit append-only | Pass (local); migration 0055 unreleased |
| N04 Late receipt answered without state change | Pass (local) |
| N05 Production reply median 1–3 s | Open; V1 median 5.8 s, P95 8.6 s (n=1,259, since 2026-12-07) |
| N06 Exact Admin artifact provenance | Pass (live read-only): commit `67555a8`, byte-identical |
| N07 One-step confirmation of received payments | Pass (local) |
| N08 Code rollback compatible with 0054–0059 | Pass (synthetic) |
| N09 Owner-attested historical reconciliation | Pass (local); unreleased |
| N10 Both V2 Workers start in the local runtime | Pass (local); Admin failed from Task056 until Task058 |
| N11 Non-local configs refuse to build | Pass (local) |

## Live A–G partition (read-only, 2026-12-07 22:15 UTC, aggregate only, re-validated with the V2 query)

| A verified paid | B confirmed COD | C awaiting verification | D unconfirmed, free-eligible | E unconfirmed, excluded | F shipped | G conflict |
|---|---|---|---|---|---|---|
| 0 | 1,424 | 74 | 0 | 1,142 | 1 | 2 |

D is 0 because no per-contact free-eligibility evidence is stored. No sequence is authorized for any historical order. The 2 conflicts are paid-marked records lacking the required approval evidence; keep them held until the owner confirms (the Bank Transfer one is the protected incident order). Return/RTO rates are UNKNOWN (no postal events).

## Owner requirements O01–O23

| State | Items |
|---|---|
| Done and live | O01, O02, O11, O17, O18, O21, O22 |
| Code live, live acceptance open | O19 (simpler V2 screen built), O20 |
| Built locally or in V2, not enabled | O04, O05, O08, O09, O13 |
| Partial | O03, O06, O07, O10, O12, O23 |
| Not built | O14, O15 |
| Blocked externally | O16 |

## V2 backlog

| Item | State |
|---|---|
| Admin cancel/archive falsely "not eligible" | Fixed in V2 |
| Rapid typed answers lost on concurrent save | Fixed in V2 |
| Verified advance shown as conflict after packing | Fixed in V2 |
| One-tap COD inside the 30-minute workflow | Fixed in V2 |
| 77–95 D1 calls per message | Reduced in V2 (85 → 39 synthetic); production time open |
| Older message arriving after a newer one applied to the wrong field | Fixed in V2 (customer is told) |
| Remaining unanswered messages (unsupported types, unknown free eligibility) | Open |
| No Admin queue for receipts sent after expiry | Open |
| Audited evidence attachment for approved payments | Built in V2 |
| Urdu protected QR caption and live COD acceptance | Open; needs an authorized live test |
| Published Urdu confirmation template uses the old COD term (not sent at runtime) | Open |
| Bank Transfer beneficiary verification | Blocked on independent evidence; stays disabled |

## Final V2 release gates

All mandatory gates PASS; no open critical or high defect; no known regression; full tests, build, type check, lint and audit; EN/UR integration acceptance; migration and recovery rehearsal; rollback compatibility; production data preserved; exact artifact and configuration verification; explicit final owner approval. No partial replacement. **None of this is met today.**
