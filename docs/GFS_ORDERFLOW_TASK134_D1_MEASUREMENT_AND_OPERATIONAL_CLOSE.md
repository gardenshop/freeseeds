# GFS-ORDERFLOW-TASK134: D1 measurement and operational close (2026-12-24, times PKT)

## 1. D1 24-hour measurement
- Window: 2026-12-23 17:57 to 2026-12-24 17:57 PKT, the first complete 24 hours after migration 0075.
- Status: pending. The measurement runs after the window closes; results are appended below.

## 2. Production recheck (00:31–00:45 PKT)
- Account `cb5066a6…` pinned.
- **API:** `f1dc359d` serves 100% (code `8ea5893`, bundle `96580434…`). Health 200.
- **Admin:** `66f4f306`. Health returns 403, which is the existing Access policy and expected.
- **Drift:** equivalent to NO_DRIFT. The only difference is the hourly system row `whatsapp.pricing_month` (updated 00:17 PKT; the same benign case recorded in Task129). There are 51 configuration rows, and no other key changed.
- **Payment integrity:** ledger 0075 (29 rows), 17 approved payments, Rs.71,875; 0 mismatches in amounts, receipts or COD; 3,016 orders.
- **Scheduler and queues:** the latest lifecycle stage was updated 00:32 PKT; 0 overdue stages; 0 stale outbox jobs; 0 dead letters in 24 h.
- **R2:** receipts bucket r2.dev access disabled.
- **Tester settings (live version vars):**
  - `TESTER_PAID_ALLOWANCE_ENABLED=false`
  - `WHATSAPP_TEST_ORDER_ENABLED=false`
  - `WHATSAPP_TEST_REPLY_ALLOWANCE=10`
  - `WHATSAPP_REACTIVE_RESPONSE_ENABLED=false`
- **Admin articles (live, Access session):**
  - Search returns exactly the matching order for direct COD `VPL26121101`, automatic COD `VPL26121099` and verified Advance `RGL26111005`.
  - The first list page shows an article on 9 of 25 rows.
- No failure was found, so no repair was needed. No code, configuration or API hash changed, so the QA 139/139 result for `96580434…` stays valid (GFS-QA-SCOPE-001).

## 3. Operator-review orders
Admin lists 30 open reviews: 6 opened since Task123 went live, and 24 older ones from 11–15 Dec. The six Task123 reviews were checked individually: FS-66YP-P08C-NZGV, FS-KA2W-0N2T-BX9C, FS-PD4Q-3MJ1-SB9F, FS-51YP-47T0-5FHF, FS-J97S-F34A-M6RM and FS-JFJC-QQFV-48BV.

All six showed the same facts:
- genuine order (not test, no hold);
- payment PENDING, no method chosen and no TID;
- no receipt, no COD row and no fallback consent;
- the +10 and +25 reminders were SENT, and T+30 was suppressed as under review;
- no newer intent in the same chat, and the chat state is REVIEW.

The only Admin action available, "resolve", would expire each order. Expiry is irreversible and a business decision. No order was expired or converted. All six are left for the owner's decision.

Of the older reviews, FS-8D6C-C0MD-70PW is now PAID and FS-J1MX-6BD7-RPBZ is CANCELLED. Resolving either would only record that outcome, but that also waits for the owner's instruction.

## 4. Meta (read-only)
- WhatsApp Manager, Get Free Seeds account: display name "Get Free Seeds" is In Review; status Connected; quality High. Nothing was submitted.
- Active ads were not opened for editing. Offer Design 03 stays deferred. Shipment templates stay off. No Pakistan Post evidence was waived.
