# Task114: Admin preview release, label acceptance, defect found (2026-12-11)

## 1. Admin preview: LIVE
- Approved exact artifact `8cdb77d`, bundle `95aba2791201eab55a5ffbf0a6f6d62775272fa08e3cd71e6365ad6534ec763c` (full hash equals the Task113 manifest; rebuilt twice from a clean archive before upload, and the uploaded bundle hashed identically). Deployed 2026-12-11T13:39Z with `--keep-vars --strict`, no migration: Admin `6413067d` (rollback `ac67bbfe`, then `1997a4ae`). API unchanged `ae2f5491`.
- Pre-release: Cloudflare account `cb5066a6…` pinned, GitHub `gardenshop`, `NO_DRIFT`, live Admin confirmed `ac67bbfe`, Time Travel bookmark `00000456-00001056-0000513e-01c2152edc715412e5b879740ff01f9b` (informational; no D1 change).
- Live checks (authenticated owner session): both stored labels return 200 `image/png`, `private, no-store`, `nosniff`, bytes and SHA-256 equal the audit (`8193afaa…8288`, `b7bb0969…5362`), download is an attachment named after the article, an unknown order and a traversal id return 404, an unauthenticated request is redirected to Access. R2 stays private.
- Live manifest `docs/release/GFS-V2-TASK114-LIVE.manifest.json`: `NO_DRIFT`.

## 4. S6 live label: CLOSED (per the Task114 direction not to require device observation)
Automatic-COD order, article `VPL26120016`: sent image SHA-256 = generated label SHA-256; one label, one send; provider READ 13:13:32Z; barcode decoded from the stored PNG equals the article; payable amount on the picture 675 روپے = stored COD quote (550 + Rs.125 fee); Urdu = pinned locale; the printed order number is the order's; Garden Shop footer, no money-order split. The direct-COD order was correctly suppressed (`FREE_BILLING_UNKNOWN_OR_MISMATCHED`). Provider READ and exact image inspection are the evidence; a customer-device observation was not obtained. Verified Advance: no instance yet. The local copy of the image was deleted.

## Defect found and incident (candidate repair `3cbce3a`, not live)
The Admin timeline (`/api/payment-reminders`) takes 14.4 s and reads 29.1M D1 rows per load (two audit lookups by action without an order scope), so it has been silently empty and repeated loads overload D1. During this task my repeated loads and read-only checks reached "D1 DB is overloaded" (code 7429) at about 13:50Z. It cleared within minutes: D1 answers, outbound messages continued (latest 13:52Z), the main queue shows 70 ingested, 70 acknowledged, 0 retried, backlog 0. The tab was moved off the page. Repair: scope to the order (4 ms, 962 rows); candidate manifest `GFS-V2-TASK114-candidate.manifest.json`, bundle `64f47188…5bcd`; tests 964/964, runtime 120/120, tsc and ESLint 0, dry-run PASS. Deploying needs exact approval. Until then avoid opening `/payment-reminders`.

## 2-3. Visual checkout: NOT implemented (blocked)
The three approved mockups are not in the repository, `.audit-local` or the project folders. A faithful implementation needs the images (OFFER, ORDER SUMMARY, PAYMENT OPTIONS), and it changes frozen checkout content and the COD-consent flow (separate disclosure message, new interactive image-header messages, renderer fallback, EN/UR). Nothing was built or changed; checkout content and action IDs are untouched.

## 5. Historical and postal
No record was confirmed (selection and the evidence are the owner's). The private checklist stands (`.audit-local/task113-historical-checklist.md`). Postal: still 0 shipments, 0 events; no booking evidence exists. Required: one Pakistan Post booking receipt or manifest line for a genuine order's article.

## 6. Meta and infrastructure
Pricing analytics (2026-12-05 to 12-11): 5,799 delivered, all free, 0 paid, $0.00. Invoice-level billing was not opened: the billing pages sit in a business root that also holds Hoja assets and payment-card details, so it needs your read-out. Receipt attachment: not exercised (no eligible order). Queues/DLQ/R2/drift verified above.

## Acceptance
S6 live label closed: S6 2/3 (66.7%; LABEL01-06 physical printing owner-deferred, not PASS). Total 39/44 = 88.6%. S0 100, S1 100, S2 75, S3 100, S4 100, S5 66.7, S6 66.7, S7 50, S8 50, S9 100. Operational scope 30/30. Actionable software completion: the timeline repair and the visual checkout are open.

## Task105-114
105-111 PASS; 112 PASS; 113 PASS (preview live in 114); 114: Admin preview PASS, S6 live label PASS, timeline defect FOUND (repair candidate), visual checkout BLOCKED (no references), S2/S5/S7/S8 BLOCKED on owner or Pakistan Post.

## Owner checklist
1. Approve deploying Admin `3cbce3a` (bundle `64f47188…5bcd`) to repair the timeline and stop the heavy query.
2. Send the three checkout mockup images (or their file paths). Then I implement, test (EN/UR, fallback, consent) and prepare the artifact for approval.
3. Historical reconciliation: private checklist.
4. Postal: a genuine booking receipt for one article.
5. Invoice-level WhatsApp billing: read-out of Billing Hub, if you want it recorded.
