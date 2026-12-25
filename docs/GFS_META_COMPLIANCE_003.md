# GFS-META-COMPLIANCE-003 (2026-12-25, times PKT unless noted)

Scope (owner, mid-task): examine the **existing** ads; report any Meta policy issue; file a review for the rejected ad only if no issue is found. No new ads, no new images. Active ads, campaigns, ad sets, settings and production were read only.

Branch `codex/gfs-meta-compliance003` (worktree `.gfs-meta003`, from `codex/gfs-next-v2` `1873cce`). Uncommitted.

## 1. Live release facts

- Live (Task133 manifest): API `f1dc359d` (code `8ea5893`), Admin `66f4f306`, ledger 0075. Task135 API and Admin `8c28eb4`+0076 were approved or pending after that; not re-verified here.
- Config source `apps/api/wrangler.production.jsonc`: `ORDER_INTENT_AUTOMATION_ENABLED=true`, `ORDER_INTENT_COD_FALLBACK_ENABLED=true`, guided checkout. No live customer message was captured (no test sends allowed).
- Live Admin prices (read only): Punjab 250; Sindh, KPK, Islamabad, AJK, Gilgit Baltistan 300; Balochistan 350; seeds 0; fertilizer 250; COD fee 125. Matches the brief.

## 2. "COD charge appears after Order Received"

| Question | Finding |
|---|---|
| Still in production? | Partly. Published CONFIRMATION v5 ("Order Received!" then the COD fee note) still exists in the registry, but the live guided intent path does not use it: Confirm Order creates the order and sends "Order Details Confirmed" with **both** totals and the Rs.125 fee in one message (`order-intent.ts` `orderIntentPaymentMessage`). CONFIRMATION is reachable only on the non-intent path. |
| Where is the fee first disclosed? | Province list rows show the delivery fee. The Order Summary (REVIEW v10) shows delivery fee and the **Advance** total only (owner decision Task120: no COD terms there). COD fee and total appear on the next message. |
| Binding moment | The tap on the amount button (COD: direct consent, `GFS-DIRECT-COD-CONFIRMATION-001`; Advance: method prompt discloses the 30-minute fallback to COD with its total). So no binding COD commitment precedes disclosure. |
| Weak point | "Confirm Order" and "Order Details Confirmed" read as a commitment, and Confirm Order already creates a provisional order with the household lock while only the Advance total has been shown. |
| EN and UR | Same state machine; both languages carry the same amounts (tests below). |
| Advance vs COD | COD only. Advance sees the fallback note at the method prompt. |

## 3. Candidate (no behaviour change until content is published)

- `packages/core/src/whatsapp-content.ts`: new placeholder `{codTotal}`; `dropCodAmountLines()`.
- `apps/api/src/index.ts`: Order Summary now receives `codFee` and `codTotal` (from COD settings, never hardcoded); lines needing them are dropped for customers who cannot choose COD.
- Published REVIEW v10 has no COD placeholder, so live text is unchanged. **Owner decision:** publish REVIEW v11 (draft in `tests/meta-compliance-003.test.ts`) to show both totals on the summary; this reverses the Task120 choice. Suggested button label "Continue to Payment" instead of "Confirm Order".
- Not changed: "Order Details Confirmed" heading (hardcoded, many exact-payload tests).

Tests (synthetic, local): `tests/meta-compliance-003.test.ts` 62 tests: 7 provinces x EN/UR x Advance/COD x fertilizer yes/no = 56 matrix cases (quote, totals, both amounts and fee in the payment message, binding button amount, proposed summary), dynamic price changes, missing-rate rejection, placeholder safety. Existing suites cover cancellation, duplicates, intent expiry, Admin visibility. Full vitest 106 files / 1,392 tests PASS; `tsc --noEmit` exit 0; eslint on changed files exit 0. Runtime acceptance, dependency audit and wrangler dry-run: see section 9.

## 4. Business identity and assets (read only)

| Item | Observed |
|---|---|
| Portfolio | Garden Shop `568026370701542`; **legal business name "Hoja Seeds"**, Lahore address, website hojaseeds.pk; verified 2026-03-02 |
| Ad account | "creeper seeds" `1198439777611633` (matches registry) |
| Pages in the portfolio | Hoja Seeds `200402333163427`; Free Seeds In Pakistan - www.gardenshop.pk `101192938541236` (@FreeSeedsPK, 15K followers, Nurseries and Gardening Store, Sahiwal); Garden Shop `2100449876700596` (primary); Dutch Seeds Export; Pepper and Chili Seeds; Cheery Tomato Seeds |
| Pages in ad creative data | `1382864624913760`, `101192938541236`, `200402333163427`. `1382864624913760` is not in the portfolio's Pages list and its public URL is unavailable. Per-ad Page attribution is unresolved. |
| Ad preview name | "Get Free Seeds" (both ads) |
| WABA / number | WhatsApp Manager asset `2616648355452496`: display name Get Free Seeds, +92 304 4429933, Connected, quality High, name status "In Review". Business Settings lists a separate "Get Free Seeds" WABA row `28891069777250513` plus four "Hoja Seeds" WABAs. Not reconciled. |

Relationship: one portfolio legally named Hoja Seeds hosts Garden Shop, Free Seeds In Pakistan and Get Free Seeds assets. The customer sees "Get Free Seeds" (ad, WhatsApp) with, in the WhatsApp header art, "Garden Shop" signage. This is a genuine inconsistency to explain to customers and reviewers; it is not proof of a violation. Nothing was renamed, moved or unlinked.

## 5. Existing ads (read only)

| | Active 120256745562890054 | Rejected 120255790574680054 |
|---|---|---|
| Campaign | Free Seeds 13-12-2026 (the only campaign ON) | Free Seeds 21-10-2026 (off) |
| Primary text | "Get Gift 5 Winter Vegetables Seeds Packs, Pay only Delivery Fee, For Details and Order Click Book Now" | "Get Free Winter Vegetables Seeds, Pay only Delivery Fee, For Details and Order Click Book Now" |
| Description / headline | "Click Book Now" / none | not read |
| CTA | Send WhatsApp message | Book now |
| Media | 2 uploaded media, video 0:24, partially optimized; image generation offered, not applied; translation offered, not applied; "Optimize text per person" enabled | Advantage+ image generation **applied, 3 media** |
| Meta status | Ad itself not listed; two variants "Free Seeds 13-12-2026_Group_1" (`120256747403940054`, `120256747403970054`) flagged since Dec 13 | Rejected Dec 24, "prohibited financial, insurance or debt relief opportunities" (Prohibited Commercial Practices); 7 ads available for review, 0 in review |

Not inspected (limits): original video file, frames, audio and music rights, placement previews, generated variants, destination detail of the 13-12 flagged variants (their dialog did not reopen), per-ad Page ID.

## 6. Policy issues found

1. **Price disclosure (real).** Both ads say "Pay only Delivery Fee"; COD adds a Rs.125 collection fee and neither gives delivery amounts. Meta's Unacceptable Business Practices and Prohibited Commercial Practices pages treat misleading free-offer schemes and unclear pricing as violations. The WhatsApp flow itself discloses correctly before the binding tap.
2. **CTA and wording.** "Book now" / "Click Book Now" implies a booking; "Gift" is loose.
3. **Identity (to confirm).** Legal name Hoja Seeds versus Get Free Seeds; Page `1382864624913760` outside the portfolio; WABA IDs differ between two Meta screens.
4. **Unsupported claims** in the WhatsApp OFFER (v31): "Free Seeds Enough for 2-3 Marla land"; FERTILIZER v15: "Bigger fruits and veggies, better taste, more flowers". No evidence on file. OFFER **v31** (published 14:28 on 2026-12-24 by the owner) differs from the Task140 record (v30): the "five packets from the available seasonal varieties" sentence is gone, so the variety-availability disclosure is no longer shown, and the image is now a PNG.
5. **Image honesty.** The Design 03 header (`offer-header.jpg`) looks AI-rendered (seven packets, warehouse scene) for a five-packet offer; provenance not verified.
6. **Misclassification (probable).** The cited reason (financial, insurance or debt relief) does not describe a vegetable-seed offer. It is probably an automated misclassification, but items 1-2 mean the ad is not clean.
7. **Escalation risk.** Active-campaign variants are already flagged; the ad account has 7 open flags.

## 7. Review eligibility and submission

**Not submitted.** The owner condition (file only if no issue is found) is not met because of items 1, 2 and 3. No case ID exists. If the owner chooses to file as is, the factual text is: "This ad promotes free vegetable seed packets delivered by post, available through a WhatsApp chat. It does not offer a loan, credit, insurance or debt relief. The seeds cost Rs.0; the customer pays a province delivery charge, and Cash on Delivery has a Rs.125 collection fee, stated in the chat before the customer commits. We ask for a human review of the classification." Filing it as written would not mention the missing fee in the ad copy.

## 8. Evidence of legitimacy (aggregate, UTC 2026-11-25 to 2026-12-24, Admin `/api/analytics`)

Customer inbound messages 30,062; unique contacts 5,612; orders submitted 928; COD confirmed 470; Advance selected 113 (pending 86); paid or fulfilled 35; reply coverage 99.06% of received leads. Packed, dispatched, delivered, returned and refund counts were **not collected** (the Orders count query is D1 expensive, and postal tracking may not be fetched). Stock and the 2-3 marla claim: no evidence; recommend removing or replacing with a packet-weight statement.

## 9. Release requirements and rollback

Needed before any release: runtime acceptance (started; result below), `npm audit`, wrangler dry-run with bundle hash, manifest, owner approval of REVIEW v11 if wanted, exact deployment approval. Rollback: the code change is inert without v11; revert by redeploying the previous API version (`f1dc359d` or the then-live version); content rollback `POST /api/whatsapp-content/REVIEW/rollback {version:10}`; never reverse D1.

## 10. Unchanged production evidence

Only reads: Admin GET APIs, Ads Manager, Account Quality, Business Settings, WhatsApp Manager and a public Page view in the existing owner session. Opening the ad editor twice created an Ads Manager "Default draft" entry (shown as 2026-12-25 01:30, account time) that I left without saving (not verified as deleted; a draft is not live); nothing was saved, published or toggled. The ad-ID search box typed an ID into a filter only.

> Update 2026-12-25 (004): the review for ad 120255790574680054 was submitted and is In review; see `docs/GFS_META_COMPLIANCE_004.md`. Section 7 above is superseded.
