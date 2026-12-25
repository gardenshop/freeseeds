# GFS-META-COMPLIANCE-004 (2026-12-25, times PKT)

Owner authorised exactly one Meta review request for ad 120255790574680054. Scope: examine existing ads only; no new ads, designs, videos or campaigns. Production, active ads and the uncommitted compliance003 candidate were not changed or published. Predecessor record: `docs/GFS_META_COMPLIANCE_003.md`.

## 1. Review submission (done)

| Item | Result |
|---|---|
| Ad | Free Seeds 21-10-2026, ID 120255790574680054 (rejected 2026-12-24, "prohibited financial, insurance or debt relief opportunities", Prohibited Commercial Practices) |
| Interface | Meta Business Support Home, Account Quality, ad account `1198439777611633`, portfolio `568026370701542` (both match the registry) |
| Scope chosen | "Only this rejected ad" (6 other flagged ads untouched) |
| Reason chosen | "Something else", with free text (the "my ad follows your policies" option was not used because it overstates what was verified) |
| Text sent | Seed packets for home gardening; no loans, credit, insurance, investment or debt relief; seeds PKR 0; province-dependent delivery charge; COD adds a collection fee that the WhatsApp chat shows, with the COD total, before the customer taps COD; asks for manual review of the classification |
| Confirmation | "In review. You'll hear back from us within 2 days", dated Dec 25, 2026, submitted about 14:48 PKT (09:48 UTC) |
| Case ID | None shown by Meta in the confirmation or the list. Tracking is by ad ID and the Account Quality "In review" counter. |
| Status after submit | Account Quality counters: Available for review 7 to 6, In review 0 to 1, Approved 0, Remains rejected 0. The ad stays restricted while in review. |

The ad copy itself still says "Pay only Delivery Fee" and omits the COD fee and delivery amounts (finding 1 of the 003 report). The appeal text does not claim the ad copy is complete.

## 2. Evidence for the appeal text

- The order flow is as described in 003 section 2 (source and configuration evidence; no live customer message was captured).
- Active Admin orders (counts only): 2 in DISPATCHED, 0 in DELIVERED among non-archived orders; 928 orders submitted 2026-11-25 to 2026-12-24. Delivery at scale is therefore **not independently evidenced** here; historical orders were reconciled by owner attestation (GFS-HISTORICAL-RECONCILIATION-001). The appeal makes no fulfilment claim.
- Previous rejection history of the exact ad: Account Quality (90 days) shows one rejection, Dec 24. The ad's campaign (off) had 5,080 messaging conversations started over its life per Ads Manager. The campaign's activity history was not retrieved.
- The active campaign's history shows the ad "Not Approved" on Dec 14 05:14, edited by the owner, then Approved by Meta the same day.

## 3. Unresolved from 001-003

| Item | Status |
|---|---|
| Exact Page, WABA and recipient identity | WhatsApp Manager asset `2616648355452496` = Get Free Seeds, +92 304 4429933, Connected, High, name status "In Review". Business Settings lists a differently numbered "Get Free Seeds" WABA row. Page IDs in ad data: `1382864624913760`, `101192938541236`, `200402333163427`; per-ad attribution not resolved. Needs the owner (a Page-level view of each ad). |
| Garden Shop and Get Free Seeds relationship | Portfolio legal name is Hoja Seeds; `101192938541236` "Free Seeds In Pakistan - www.gardenshop.pk" is owned by the portfolio. Authorisation paperwork is not in the repo. Owner to confirm. |
| Video, visual claims, audio rights, generated variants | Not inspected (no media file access without mutation). Rejected ad has Meta image generation applied to 3 media; active ad does not. |
| COD fee before consent | Confirmed in source and configuration (sections 2 and 3 of 003); no live capture. |
| Genuine seed fulfilment | Partial (section 2). |
| Accidental draft | Ads Manager shows "Review and publish" disabled and no draft indicator or pending change; the "Default draft" entry seen in the editor data is not a pending draft. Nothing was deleted. |

## 4. Verification

- Active ad 120256745562890054 and campaign: toggles and statuses match the baseline taken before submission (only Free Seeds 13-12-2026 ON). The campaign activity history has no entry later than Dec 24 8:06 PM (account time), made by the owner before this session. The two flagged "Group_1" variants of the active campaign remain flagged and were not touched.
- Compliance003 candidate (`codex/gfs-meta-compliance003`, worktree `.gfs-meta003`) stays uncommitted and unpublished.

## 5. Regression (candidate, synthetic and local)

Vitest 106 files / 1,392 tests PASS; `tsc --noEmit` 0; ESLint (changed files) 0; `npm audit --omit=dev` 0 vulnerabilities; local runtime acceptance 120/120 PASS (0 failures; webhook latency median 4116 ms, P95 5740 ms, 112 samples, local synthetic); Wrangler dry-run: the production config refuses with `RELEASE_NOT_APPROVED` (the release guard is intentional and was not bypassed); the same code with the QA config dry-runs clean, bundle SHA-256 `c3eb3355...b494e`, nothing uploaded.

## 6. Rules and drift

`rules.md` gained GFS-PARALLEL-EXECUTION-001 and GFS-META-ADS-001 and a freeze line (freeze stands until 1 January 2027). The V2 worktree copy of `rules.md` is a separate, newer file and still needs the same two sections.

## 7. Open stages

1. Meta decision on the review (up to 2 days).
2. Owner: Page, WABA and legal-seller identity confirmation; supply or confirm genuine packet photos and media rights.
3. Owner decision on REVIEW v11 and ad-copy price wording before any new creative (no creative is proposed here).
4. Two flagged variants in the active campaign (separate review, not requested).
