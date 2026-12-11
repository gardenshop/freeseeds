# Task108: server-side label and fulfillment automation (2026-12-11)

## Released this task
- Admin `2ebfbd3` (bundle `254729c5…64db`, hash verified) live as Admin `1997a4ae`, `--keep-vars --strict`, no migration. Rollback Admin `3638dbdb`. NO_DRIFT. Receipt attachment: automated tests pass; browser check BLOCKED (Chrome MCP did not connect).

## Candidate (not live; needs approval)
- Server-side renderer `apps/api/src/label-render.ts`: resvg-wasm 2.6.2 plus bundled Noto Sans / Noto Naskh Arabic (OFL). No browser. Approved SVG layout reused (moved to `packages/core`); only change: barcode caption reads "Article number" / "پارسل نمبر" for an assigned number.
- Fulfillment job `apps/api/src/order-fulfillment.ts`, run from the minute scheduler behind `ORDER_FULFILLMENT_AUTOMATION_ENABLED`:
  - Covers all three confirmation paths (verified Advance, direct COD, authorized automatic COD) because it acts on the allocated article (VPL/RGL), which allocation already issues for exactly those states; it needs no per-path hook, so none can be missed.
  - Durable idempotent D1 outbox row `order_fulfillment:<order>`; states queued / generated / suppressed / sent / unknown / failed; 5 bounded retries with backoff; unknown provider result never repeated; stale in-flight job recovered only if no message row exists.
  - Label PNG (800px) stored privately in R2; audit `ORDER_LABEL_GENERATED` with SHA-256. Generated regardless of messaging eligibility; sent as one image with the article notice only where free messaging is verified, else suppressed with the exact reason. Provider delivered/read states come from the existing receipt handling of `outbound_messages`.
  - Only references allocated at or after `TRACKING_AUTO_ALLOCATION_FROM`; never test, held, cancelled, archived, historical orders. A failure never touches payment, COD or the article.
- Admin timeline shows the article ("assigned article; tracking after Pakistan Post registration") and label generated / job / message state.
- No new migration. Ledger reconciliation for 0062 is prepared (`docs/release/ledger-0062-reconciliation.sql`), not applied.
- New config for API: `ORDER_FULFILLMENT_AUTOMATION_ENABLED=true`, `LABEL_SENDER`.

## Evidence
- vitest 959/959 (was 951), runtime 120/120, tsc, eslint, `npm audit` clean.
- Worker bundle: 6,283 KiB, gzip 2,286 KiB (wasm attached automatically as a compiled module by `--no-bundle` deploy; dry-run PASS).
- Rendered in local workerd: EN and UR PNG about 110-117 KB, 200 OK. Wall timings (111-318 ms) are indicative only because workerd freezes timers between I/O; CPU time under the production limit is not measured and needs the first live run.
- Barcode decoded from the PNG pixels (EN and UR). Samples in `.audit-local/task108/` (not in Git).

## Limits
- Browser, Meta and queue/DLQ checks: BLOCKED. Real WhatsApp device delivery of the image: not proven.
- FS-8D6C-C0MD-70PW (PAID 550) stays PAID. It was allocated after the cutoff, so on activation it gets a label; its notice will be suppressed unless free eligibility is verified (its conversation has none).
- Postal: existing 0058 tables, manual import and duplicate-safe notices reused; booking evidence is required before an assigned article becomes tracking (Task107). No new event adapter was built; automatic retrieval stays OFF.

## Historical receipts (private checklist; nothing sent)
- FS-7BQ9-7JY4-6NW4 (PAYMENT_PENDING) and FS-VBNF-E8KD-SPFS (EXPIRED): no stored receipt; the owner must check the receiving account. If a payment is confirmed, resend wording (send only after checking credit and free eligibility):
  - EN: "We could not match the payment receipt for order {order}. Please send the receipt image or PDF again with the transaction ID so we can verify it."
  - UR: "آرڈر {order} کی ادائیگی کی رسید ہم میچ نہیں کر سکے۔ براہِ کرم رسید کی تصویر یا PDF ٹرانزیکشن آئی ڈی کے ساتھ دوبارہ بھیجیں تاکہ ہم تصدیق کر سکیں۔"
