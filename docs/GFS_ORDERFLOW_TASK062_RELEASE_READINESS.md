# Task062 — release readiness (2026-12-08)

## Result

**V2 is not ready to release: 30 of 44 gates pass (68%).** One gate closed in this task (S8 message set). The other 14 need a release, live or external evidence, a physical print, or an owner decision. Production was not changed.

## Gate closed

**S8 MSG01-07 (LOCAL_PASS).** The owner approved the short COD confirmation as the current wording, which was the one open item. All eleven messages exist in English and Urdu; label notice carries the order's own image; events are combined and never repeated; opt-out, block and free eligibility are enforced; only COD orders show an amount; internal references never appear as tracking.

## The 14 open gates

| Gate | Missing evidence | Ready now |
|---|---|---|
| S0 A06 free-window and pricing evidence | Live per-contact pricing evidence | Capture code is live |
| S1 live acceptance | Authorized live test; automation is OFF | Local pass |
| S2 released reconciliation | Release, then owner confirmation | Runtime and browser pass |
| S3 live approval with real funds | Release and a real payment | Local pass |
| S4 live pricing and metrics | Meta pricing data per contact | Local pass |
| S5 Pakistan Post registration and release | External registration; migration 0054 | Runtime pass |
| S6 money-order amounts | Verified tariff, then the FIN-MO-002 settlement change | Arithmetic and boundary tests; disabled without a tariff |
| S6 labels | One physical print and scan | Automated 300 dpi print check |
| S6 live label use | Print check; release | Sender and heading set |
| S7 live tracking | Pakistan Post written permission | Manual import, history, delivery and return |
| S8 live updates | Owner billing decision, templates approved, release | Disabled send path and prepared templates |
| S9 source/build/live parity | Deployment | Candidate hashes and release plan |
| S9 staging visual acceptance | An approved staging environment | Local browser pass |
| S9 controlled live tests | Authorization after the freeze | — |

## V1 Admin repair (awaiting approval)

| Item | Value |
|---|---|
| Branch | `codex/gfs-v1-admin-packing-repair`, commit `365003c` (pushed after a content check) |
| Bundle SHA-256 | `73706c15b55f7e9898a33aa10f0d1bb981b48112333d66cdfcdb95667a929d5c`; rebuilt from the pushed commit with an identical hash |
| Difference from live | 23 bundle lines, Admin only; live base `acaf568f4bf679df1246604c1ff0895303e66454ab559264aeecc6c489112d2e` |
| Unchanged | API, schema, settings, payment and WhatsApp flows |
| Evidence (same artifact, Task060) | tests 610 + 1 skipped; runtime 25/25 (unrepaired 20/25); browser pass |
| Rollback | Admin version `9ba1ae75` |

After approval: deploy the Admin only, confirm Mark Packing reports success, record `GFS-STABLE-V1.1`, keep the V1 manifest and tag.

## Labels and tariff

- Heading "Get Free Seeds" and sender "Garden Shop, C/o City Post Office, Sahiwal" kept.
- New automated check renders the label at 300 dpi on 4×6 in, checks margins and reads the barcode from the pixels, including a very long address.
- Candidate tariff (`docs/release/postal-tariff.candidate.json`) is the Label Printer rule. It has no source or date, so the code refuses to load it. Boundaries and zero remainder are tested.
- A web search returned a summary of an undated Pakistan Post money order page: Rs.75 at Rs.10,000 and Rs.100 at Rs.20,000. The page was not opened, because automated requests to that site are not permitted. At exactly Rs.10,000 the summary suggests 75, the Label Printer charges 100: **unresolved**.
- Values kept apart: customer payable (order gross), COD collection fee (Rs.125), postal commission (tariff), money-order principal (gross minus commission).
- **Known limit:** today's money-order receipt step accepts only the full COD amount. A money order for the smaller principal would be refused until FIN-MO-002 is built.

## Notifications

- Shipment notices are wired to the scheduled run behind `SHIPMENT_NOTIFICATIONS_ENABLED="false"`: free-form and free-only, never test-held, cancelled, archived or owner-attested historical orders, never repeated after an unknown result.
- Six Utility templates are prepared in EN/UR (`docs/release/meta-shipment-templates.json`), **not submitted**.
- **Effect of the free-only rule:** the guard passes a business-started message only inside a verified click-to-WhatsApp free window. Parcels are usually delivered after it, so most customers would get no shipment notice. Reaching them needs billed Utility templates.

## Postal tracking

The screen now shows each parcel's event history and keeps delivered and returned parcels viewable. Nothing contacts Pakistan Post.

## Performance (local, synthetic, 40 ms per statement, n=15 per run)

| Build | Time to send median / P95 / max | Calls (before send) |
|---|---|---|
| Before Task061 | 1356 / 1374 / 1374 ms | 37 (29) |
| Before this task | 1075 / 1101 / 1101 ms | 37 (29) |
| Now, 3 runs | 1029–1031 / 1044–1072 / 1072 ms | 36 (28) |

The one change: a schema presence check is remembered once true. The remaining calls are ordered writes or reads that depend on each other, or content reads that must stay fresh. Concurrent, late and retried messages are covered by the existing regression tests. **Live V1 stays at median 5.8 s; 1–3 s is not demonstrated and cannot be tested during the freeze.**

## Privacy and storage

- The owner's address was removed from all four V2 Admin configs; Admin fails closed without it.
- Older documents in the repository still contain it, as does Git history (not rewritten).
- Storage: C: has 52.5 GB free and the npm cache is already on F:. Removed 13 leftover test folders of this project (about 131 MB). No other relocation is justified.

## Regression

| Check | Result |
|---|---|
| Tests | 757/757 (68 files) |
| Runtime acceptance | 73/73; local webhook median 280 ms, P95 423 ms, max 484 ms (n=44, synthetic) |
| Type check, lint, `npm audit`, isolated dry-runs | Pass, 0 vulnerabilities |
| Stress | 9 of 9 runs clean with three suites at once; 3 shuffled runs clean |
| Browser | Postal history and closed parcels, no console errors; other screens unchanged since Task061 |
| Protected files | 923/923 |

**A second source of intermittent failure was found and fixed.** One loaded run failed on a repeated-receipt test: it reused a second-precision timestamp, so the result depended on whether setup ran in the same clock second. The test now states the timestamp. No product code changed for this. Behavior worth knowing: if a customer sends the same receipt photo again later, it is acknowledged again and not stored twice. This and the time limits fixed in Task061 are likely, not proven, causes of the original unlogged failure.

## Requirements

| Task062 | State | | Task061 | State |
|---|---|---|---|---|
| §1 Freeze | PASS | | Recovery record | PASS (reused) |
| §2 V1 maintenance | READY, awaiting approval | | Tracking safety | PASS |
| §3 Labels and tariff | PARTIAL (tariff, print) | | Labels | PARTIAL |
| §4 Notifications | READY, disabled | | Notifications | Message set now PASS; live open |
| §5 Postal tracking | PASS (manual) | | Speed | PARTIAL |
| §6 Performance | PARTIAL | | Reconciliation and test order | PASS |
| §7 Acceptance | PASS (30/44 stated) | | Regression | PASS |
| §8 Final integration | PASS (candidate, not approved) | | | |
| §9 Privacy and storage | PASS for config | | | |
| §10 Records | PASS | | | |

## Release scope option

Waiting for all 14 is not possible: several need the release first. The owner may approve releasing V2 with these **disabled**: money-order amounts, shipment notices, 30-minute automation, automated tracking and CAPI. That is a scope decision, not a gate pass.
