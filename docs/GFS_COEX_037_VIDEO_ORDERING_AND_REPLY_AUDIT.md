# GFS-COEX-037: video-guided ordering and reply audit

Status: **candidate only, not deployed**. The owner has not yet approved the video or a release.

## 1. Reply audit (read-only, taken 2026-12-30 about 19:36 PKT, aggregates only)

Scope: chats with a customer message since 2026-12-28.

| Number | Chats | Last message needs nothing more | Waiting |
|---|---|---|---|
| Second (coexistence) | 74 | 65 | 9 |
| Original | 8 | 6 | 2 |

Second number, 9 waiting:

| Cause | Chats | Note |
|---|---|---|
| Order button sent minutes earlier (greeting limit) | 4 | 1 had a later staff reply |
| Staff had replied, so the bot stayed quiet | 3 | 1 had a later staff reply |
| Voice or unsupported message | 1 | |
| Superseded by another message from the same customer | 1 | |

Two chats first counted as unanswered were false alarms: their last message was the one WhatsApp sends when the order form closes, and each had already read the confirmation.

Original number: 2 chats are waiting because the free-only guard stopped the reply (paid usage was recorded this month). Staff should answer from the Business app.

Not found: window-expiry mistakes, missing ad referral treated as blocking, webhook or queue errors, or an eligible free reply that was wrongly blocked.

## 2. Free messaging audit

- Meta's published pricing (read 2026-12-30): 1,000 free service messages per number per month from 2026-10-01. Ad free entry point: Android and iOS only, up to seven days after a business reply within 24 hours. The page does not address coexistence.
- Second number meter: 172 free, 0 paid, cost 0, local cap 900.
- Original number meter: 1,001 free, 54 paid, cost USD 0.81. Its monthly allowance is correctly blocked until the month resets.
- Paid messaging stays off. Nothing was changed.
- Live prices: fertilizer Rs.350 (Rs.250 only for listed older ads), COD fee Rs.100, delivery Rs.250 / 300 / 350. The task text's Rs.250 and Rs.125 are outdated.

## 3. Video

File: `design/welcome/order-guide-ur.mp4`, 50.8 s, 720x1280, H.264 (yuv420p) with AAC, 1.52 MB, SHA-256 `95e8cd8680bd5182950de3c3ca8d4acd172330cffb7e11160e2da43786f75e84`.

Voice: Microsoft online text-to-speech (ur-PK, Uzma); only the script text was sent. All customer details shown are synthetic.

### Script and storyboard

| # | Screen | Urdu narration |
|---|---|---|
| 1 | Three pack pictures | گارڈن شاپ سے بیج آرڈر کرنا بہت آسان ہے۔ |
| 2 | Welcome message (replica), language screen | آرڈر کریں کا بٹن دبائیں، پھر اردو چنیں۔ |
| 3 | Offer screen | سبزی کے پانچ پیکٹ فری، یا پھولوں کے پانچ پیکٹ فری، یا دس مکس پیکٹ ڈھائی سو روپے میں۔ ڈلیوری چارجز الگ ہیں۔ |
| 4 | Fertilizer (rebuilt from approved wording) | چاہیں تو پچیس گرام مائیکرو نیوٹرینٹس فرٹیلائزر، ساڑھے تین سو روپے میں شامل کریں۔ یہ لازمی نہیں۔ |
| 5 | Province screen | اپنا صوبہ چنیں۔ ڈلیوری پنجاب میں ڈھائی سو، بلوچستان میں ساڑھے تین سو، اور باقی علاقوں میں تین سو روپے۔ |
| 6 | Details screen, synthetic text | اپنا نام، موبائل نمبر اور مکمل پتہ لکھیں۔ |
| 7 | Payment and method screens | ایڈوانس ادائیگی جاز کیش یا ایزی پیسہ سے کریں، یا ڈلیوری پر ادا کریں۔ ڈلیوری پر ادائیگی میں سو روپے کیش کلیکشن فیس اضافی ہے۔ |
| 8 | Summary and Confirm Order | کل رقم دیکھیں اور آرڈر کی تصدیق کریں۔ |

For owner review: the welcome bubble is a replica, the fertilizer screen is rebuilt (the capture was blank), and a price change needs a new video.

## 4. Video welcome (candidate)

- Switch `VIDEO_WELCOME_ENABLED`: unset or anything else is off; `TESTER_ONLY` is the registered tester; `true` is everyone. It needs the bilingual Flow.
- One video for a new customer's first ordering journey. Not sent on `START`, to a chat with an order, or twice.
- Buttons: اردو میں آرڈر کریں / Order in English (both open the order form; the chosen language is listed first) / مدد چاہیے (plain help reply, recorded for staff).
- Missing or altered video: the ordinary invitation. Upload failure: the same text and buttons without video.
- Each new customer costs one more free message than today, against the 900 cap.
- No order link is used, so attribution is unchanged and nothing redirects to another flow.
- Video storage at release: R2 key `welcome/order-guide-95e8cd8680bd.mp4`.

## 5. Admin

The messaging page lists chats waiting for a reply (last 24 hours, 100 most recent chats, newest 500 accounting rows) with a plain reason and whether staff replied since. It is read-only and needs no migration.

## 6. Release plan (needs owner approval of exact commit and bundle hashes)

1. Full isolated QA for the changed API hash.
2. Upload the video to R2 and read its hash back.
3. Deploy API and Admin with `VIDEO_WELCOME_ENABLED=TESTER_ONLY`; no migration.
4. Handset test on Android and linked WhatsApp Web: playback, three buttons, Urdu, both languages, COD and advance totals, repeat customer, staff takeover, unified Admin, free-message guard.
5. Set `true` only after that passes and the owner approves.

Rollback: set `VIDEO_WELCOME_ENABLED` to `"false"`; if needed, deploy the previous API and Admin versions. Never reverse D1.

Not done: deployment, staging or handset testing, live retest.
