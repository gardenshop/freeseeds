# GFS-ORDERFLOW-TASK097 Urdu currency, direct buttons and reminder investigation (candidate, NOT live)

Date 2026-12-10. Identities verified: GitHub gardenshop; Cloudflare account cb5066a6d71ecdee0bd7ed8aacb4d3c2; Meta business 568026370701542 / ad account 1198439777611633 (read only). No send, deployment or production write; read-only D1 queries only.

## Candidate
Commit `77a4c91` supersedes `9309219` (never deploy it). It contains the Task096 payment message and direct buttons unchanged plus Task097. API bundle sha256 `e32522e6ad60a05836d41a754b4aae3bb96ef1050b3d28ec0ebdc4211b21a128` (API-only release). Optional Admin bundle `9fca61412f2c75c14799228a2c6d8307a4a672bdc2fd47c99d8c75875b24339b` (Urdu customer label wording and the sanitized 500 diagnostic; live Admin d2d8e8ba stays if not approved). Manifest `GFS-V2-TASK097-urdu-currency-candidate.manifest.json`. No migration. Dry-run PASS. Tests 930/930 (77 files), runtime 120/120 (3 serialised runs after the fix; one earlier run showed the diagnosed emulator error), tsc, eslint, audit 0 vulnerabilities.

## Urdu currency (GFS-URDU-CURRENCY-001)
- One shared formatter `formatPkr(locale, amount)` (English `Rs.250`, Urdu `250 روپے`) in `packages/core/src/currency.ts`, used by the payment message, option and COD buttons, status line, fallback notices, COD confirmations, order summary, recovery messages, order status, cancellation copy, shipment notice and the Urdu customer label.
- A last-line guard `localizeUrduCurrency` wraps the provider (text, QR caption, buttons, list rows, template parameters): any remaining Urdu-script message containing `Rs.` or `PKR` (case-sensitive, anchored so order numbers, TIDs and tracking IDs are never touched) becomes `N روپے`. This also covers published D1 content (welcome, offer, instructions) without a content write.
- Tests: exact EN/UR payloads, identifier-safety unit cases, Urdu button titles within 20 characters for amounts 1 to 99999, provider payload scan, and a rendered Urdu journey scan.
- Not changed: English text, numeric values, stable action ids, customer-entered data.

Before/after (Urdu, fallback active), after: `*آرڈر کی تفصیلات کی تصدیق ہو گئی!* ✅
آرڈر: FS-TEST-0001

*اپنی ادائیگی کا طریقہ منتخب کریں۔*

🟢 *پیشگی ادائیگی*
*250 روپے*
ابھی ادائیگی کریں۔

━━━━━━━━━━━━━━━

🚚 *ڈلیوری پر ادائیگی*
*375 روپے*
*اس میں 125 روپے کیش کلیکشن فیس شامل ہے۔*
پارسل ملنے پر ادائیگی کریں۔

━━━━━━━━━━━━━━━

⏳ پیشگی ادائیگی چنیں؟ 30 منٹ کے اندر ادائیگی کریں، ورنہ آپ کا آرڈر 375 روپے کی ڈلیوری پر ادائیگی میں بدل جائے گا۔`
Buttons: before ایڈوانس Rs.250 / COD Rs.375; after ایڈوانس 250 روپے / COD 375 روپے. English buttons unchanged: Pay Advance Rs.250 / Pay COD Rs.375.
Reminder status line (Urdu): ⏳ 10 منٹ باقی · پیشگی 250 روپے · COD 375 روپے. COD conversion (Urdu): ✅ *آرڈر ڈلیوری پر ادائیگی (COD) کے طور پر کنفرم* / آرڈر: FS-TEST-0001 / پیشگی ادائیگی موصول نہیں ہوئی، اس لیے آپ کی منظوری کے مطابق آرڈر COD پر کنفرم ہو گیا ہے۔ / پارسل پہنچنے پر صرف 375 روپے ادا کریں۔.

## Direct Advance buttons
As Task096: amount message plus direct JazzCash / Easypaisa / Bank Transfer reply buttons (Bank Transfer only when enabled and verified), no list, no COD among them; historical list replies still accepted; deadline unchanged by method choice.

## Reminders: why they were missing (D1 aggregates only, no customer data)
Fourteen non-test intents were created today after 10:00 UTC. Findings:
1. Orders where the customer tapped COD directly: T+10/T+25 correctly SUPPRESSED as INTENT_NO_LONGER_UNRESOLVED because COD was already confirmed.
2. Owner-test orders whose number has no verified free entry-point evidence (for example FS-4YT1-0GG4-BM1R and FS-ASEW-39BJ-P38F): SUPPRESSED FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED. This is the free-only policy working as designed (no paid sends, no fabricated eligibility). Reminders were sent for contacts with verified free evidence (FS-EKYP-3P3K-DMER, FS-VVE8-D8ER-ZAND, FS-0J02-015V-F344: all stages SENT).
3. One order (FS-K140-XEXQ-CDBD) had T+10/20/25 suppressed as ORDER_INTENT_RECIPIENT_UNAVAILABLE. Every recorded condition for it is satisfied now and a test with a customer row lacking wa_id still sends, so the transient cause is NOT proven. The candidate records which check failed (ROW_MISSING, STAGE_NOT_QUEUED, NO_WA_ID, WA_ID_FORMAT, NO_INBOUND_REFERENCE) so a recurrence is diagnosable.
4. The 0053 held status was not the cause: none of these orders was held or a test order.
No silent expiry: every case reached a recorded outcome. No owner screenshots were attached, so no screenshot timestamps were matched.

## Shipment DELIVERED 500: cause found
The sanitized Admin diagnostic captured it: D1_ERROR "Failed to get session commit token: internal error" on POST /api/postal/:orderId/manual, an intermittent error of the local D1 emulator. The idempotent call succeeds on retry. The runtime harness retries (printing a NOTE) and excuses only that exact error on that route; any other error still fails the run. Production has not shown it.

## Bank Transfer
Unchanged: disabled, owner-verification 0, beneficiary/account/QR/instructions present but unverified. Stays OFF until independent receiving-account verification and exact activation approval. JazzCash and Easypaisa are not delayed.

## REL03 and live status
Not deployed, so nothing new is live. REL03 stays open (37/44). After deployment one protected window is needed only to see the new Advance buttons on a device.

## Task095/096/097 requirements
PASS: Urdu currency (all code paths and guard), shared formatter, direct buttons, no COD among Advance methods, no saving sentence, reminders investigated, 500 root cause, runtime lock, tests, candidate and dry-run. PARTIAL: one RECIPIENT_UNAVAILABLE case unexplained (diagnostics added). BLOCKED: Bank Transfer (verification), live visual acceptance and REL03 (need approved deployment), owner-screenshot provenance (none attached). NOT DONE by design: deployment.
