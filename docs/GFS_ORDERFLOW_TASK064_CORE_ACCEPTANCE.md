# Task064: final core acceptance (2026-12-08)

V2 is not released. Live production is GFS-STABLE-V1.1. No production change, setting change or message in this task.

## Recovery and rollback

- Owner ran the recovery rehearsal on `gfs-orderflow-20261207132922Z-fep-005.gfsenc` (SHA-256 `0217cd8360cc6d8f73625d29177d70f92d99699776c10b713e077d4577b30efa`): PASS, migrations 0054–0060, 2,623 orders, totals and existing objects unchanged, integrity ok, 0 foreign key violations, 0 plaintext files. Migrations are unchanged since.
- The 2 earlier V1.1 failures were test assumptions, not incompatibility: one counted migration files, one edited a financial audit row to fake legacy data (0055 now forbids it; no V1.1 code does it). With only those two adjusted: 617 passed, 1 skipped, 0 failed.

## 30-minute workflow (automation OFF live)

- The options reply and the deadline now reach every customer, using the existing reactive budget where no free window exists.
- +10, +25 and expiry messages are free-window only; skipped ones record the reason. Expiry runs without them.
- Fixed: a skipped reminder would have relabelled the customer's already answered message as unresolved.
- Policy checked on [Meta pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing): since 2026-10-01 in-window replies are free only for 1,000 per number per month; Utility templates are billed; free entry point windows (up to 7 days, mobile only) remain free.

## Money order settlement

Where the basis is unclear, the receipt's commission (75 or 100) settles with a review note in the audit; no estimate is printed. Fixed: an order paid by money order showed a false fulfillment hold (V1.1 has the same display).

## Notifications (sending OFF)

12 templates Active, Utility, IDs recorded; none resubmitted. Free-form notices carry the article tracking link. Label image, dispatch and delivery pass in the local runtime; return recording passes there and its message text in tests. No revised template is needed today.

## Performance

Live V1.1, 2026-12-07 12:00 UTC onward: receipt to send start median 3.6 s (P95 5.6 s); receipt to Meta acceptance median 5.7 s (P95 8.0 s). D1 is in Western Europe. The same local flow takes about 0.3 s, so the live difference is mostly sequential database round trips: V1.1 makes about 85 per message, V2 makes 36 (28 before the send). A fall to about 1.5 s before the send is a projection, not a measurement. No further optimization made. Thresholds are in the release plan.

V1.1 records "accepted" only for some replies: 405 messages show "attempted" although their reply was delivered or read. V2 records every acceptance.

## Checks

| Check | Result |
|---|---|
| Tests | 772/772 |
| Runtime acceptance | 92/92 (synthetic). Six consecutive runs passed. One earlier run of nine missed the delivered notice; not reproduced, cause unknown; watch it at notice activation |
| Browser walk-through of the money order form | Refusal and acceptance shown; no unexpected console error |
| V1.1 on schema 0060 | 617 passed, 1 skipped |
| Label | Unchanged, so not re-tested digitally. Physical print and scan pending |
| Packing repair live evidence | None yet: no Packing action since deployment |

## Owner checklist

1. Print `docs/release/GFS-synthetic-test-label.pdf` on 4×6 inch stock at Actual size (100%), fit-to-page off; scan: it must read `VPL00000001`; measure 4×6 inches. It is a synthetic reference, not a shipment.
2. Ask the post office which money order returns VP cash and what its commission is charged on.
3. When you next press Mark Packing on a real COD order, confirm it reports success.
4. Decide when to approve a V2 release (stage 1), and later whether billed or free-tier messages may be used for reminders and shipment notices.
