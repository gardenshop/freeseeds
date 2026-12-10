# GFS-ORDERFLOW-TASK096 Payment design and direct Advance buttons (candidate, NOT live)

Date 2026-12-10. Identities verified before actions: GitHub gardenshop; Cloudflare account cb5066a6d71ecdee0bd7ed8aacb4d3c2; Meta business 568026370701542 / ad account 1198439777611633 (read only). No send, deployment or production write in this task except read-only D1 queries.

## Candidate
Commit `9309219`. API bundle sha256 `ce2213abecfcbc695427be2bcb04df8b02374c31e080a1af5c1438d77f5f00f9` (replaces live API 78656543 / e55f314). Admin bundle `b5a21fe694408ff08a6e1dd0ca2a15f6a86ba2ae3c51c3c8aa6231db060782f3` is OPTIONAL (logging only; live Admin stays d2d8e8ba if not approved). Manifest `GFS-V2-TASK096-payment-buttons-candidate.manifest.json`. No migration. Dry-run PASS for both. Tests 924/924 (76 files), runtime 120/120 (4 serialised runs), tsc, eslint, audit 0 vulnerabilities.

## Payment message: before (live) and after (candidate)
Before (EN): Order Details Confirmed ... Choose how you want to pay ... Advance Payment: Rs.X / Pay now and save Rs.125 / Cash on Delivery: Rs.Y / Cash Collection Fee: Rs.125 (included) / Confirm within 30 minutes + fallback line.

After, English (fallback active), exact text:
```
*Order Details Confirmed!* ✅
Order: FS-TEST-0001

*Choose your payment option.*

🟢 *ADVANCE PAYMENT*
*Rs.250*
Pay now.

━━━━━━━━━━━━━━━

🚚 *CASH ON DELIVERY*
*Rs.375*
*Includes Rs.125 Cash Collection Fee.*
Pay when you receive your parcel.

━━━━━━━━━━━━━━━

⏳ Choose Advance? Pay within 30 minutes, or your order will switch to COD for Rs.375.
```
After, Urdu (fallback active):
```
*آرڈر کی تفصیلات کی تصدیق ہو گئی!* ✅
آرڈر: FS-TEST-0001

*اپنی ادائیگی کا طریقہ منتخب کریں۔*

🟢 *پیشگی ادائیگی*
*Rs.250*
ابھی ادائیگی کریں۔

━━━━━━━━━━━━━━━

🚚 *ڈلیوری پر ادائیگی*
*Rs.375*
*اس میں Rs.125 کیش کلیکشن فیس شامل ہے۔*
پارسل ملنے پر ادائیگی کریں۔

━━━━━━━━━━━━━━━

⏳ پیشگی ادائیگی چنیں؟ 30 منٹ کے اندر ادائیگی کریں، ورنہ آپ کا آرڈر Rs.375 کی ڈلیوری پر ادائیگی میں بدل جائے گا۔
```
Buttons unchanged: Pay Advance Rs.X / Pay COD Rs.Y (Urdu: ایڈوانس Rs.X / COD Rs.Y). Without active fallback the last line is the plain 30-minute confirmation. The disclosure text hashed into the fallback authorization is this exact message (unchanged mechanism). The saving sentence is gone everywhere.

## Direct Advance buttons
After the Advance tap the customer gets (EN) `💳 *Advance Payment*\n*Amount: Rs.X*\nSelect your payment method.` or (UR) `💳 *پیشگی ادائیگی*\n*رقم: X روپے*\nادائیگی کا طریقہ منتخب کریں۔`, with up to three reply buttons (ids PAY_JAZZCASH, PAY_EASYPAISA, PAY_BANK_TRANSFER; titles JazzCash / Easypaisa / Bank Transfer, جاز کیش / ایزی پیسہ / بینک ٹرانسفر, all within 20 characters). No list, no COD row. Historical list replies are still parsed (unchanged parser); a COD action from the new Advance buttons message is ignored safely (tested). The COD button stays on the earlier options message. Deadline unchanged by method choice (tested).

## Bank Transfer readiness
Read-only D1: BANK_TRANSFER exists, enabled=0, beneficiary name/account/QR/instructions present, **owner verification flag 0**; JazzCash and Easypaisa enabled and verified. The code offers a method only when enabled, owner-verified, with an active scan-verified QR asset and complete instructions in the customer language, so Bank Transfer appears automatically as the third button once those hold and not before. Blocker: independent re-verification of the receiving account (rules: Bank Transfer stays disabled until re-verified) and your approval. Nothing was enabled; no bank detail is quoted here. Activation needs: an independent beneficiary proof, the QR asset verified in Admin, then a separate approved enablement.

## Shipment DELIVERED 500
Still unexplained. Seen only in the local two-Worker harness, never in production; not reproduced in 14 serialised runs. The candidate Admin build adds a sanitized diagnostic (route pattern, error name, masked 160-character message) so a recurrence names the cause. Not treated as resolved.

## REL03
No owner screenshots were attached to this task, so no new live-rendering evidence. REL03 stays open (37/44). The new layout is not live.

## Requirements: Task095 / Task096
PASS: message layout, saving removed, fee shown included, direct buttons, no COD in Advance, tests, candidate, dry-run, lock kept. BLOCKED: Bank Transfer activation (verification), live visual acceptance (needs approval and a window), REL03. NOT DONE by design: deployment.
