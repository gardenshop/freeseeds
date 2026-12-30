# GFS-COEX-038: missing invitations, video welcome, order summary

## Findings (read-only, 2026-12-30, aggregates only; second number unless stated)

- 79 new chats since 2026-12-28: 75 answered on the first message (median 6.8 s, maximum 9.4 s).
- **Root cause of silent first messages:** message types other than voice, video, sticker, location and contacts were discarded at intake. 3 new customers got nothing until they wrote again. 22 such messages since 28 Dec across new and existing chats.
- 1 first message arrived too late for a free reply and was answered on the next one.
- **Automatic app greeting:** not the cause on this evidence. Echoes of business messages appear in only 12 chats, so greetings are not arriving as staff takeovers. An app greeting is sent by the phone and is not visible to the server.
- **Greeting only, never anything else:** cannot be seen in server records if no webhook arrived. No screenshot was received.
- **App greeting with an order button:** a Business app greeting is plain text; it cannot carry the order form button.
- Waiting chats: none lacks an invitation that could be sent. Unanswered first-step chats already had the button delivered; others are staff-handled or blocked on the original number. Nothing was resent.

## Changes

- First message of any type from a new customer opens the chat with the invitation.
- Video welcome: price gate, titled first frame, tester mode that ignores the tester's history. After a button tap the order form is a second message: WhatsApp reply buttons cannot open the form.
- Order summary inside the COD confirmation and ahead of the Advance payment instructions.
- Admin waiting list: status groups; chats at the first step show whether the invitation was delivered.

Video: 50.8 s (owner revision: large titled thumbnail with WhatsApp 03124093162, hold on Order Now, pauses, slower cash-on-delivery line), 720x1280, 1.52 MB, SHA-256 `25ec4063769604d767b431ed26a395da02d45589034246fa6f57631c0c303330`.

## Owner change (2026-12-30): video with Order Now

The video now heads the single Order Now invitation; the three reply buttons and the second message are removed. It is shown to every sender who receives that invitation. It applies only to the number that has the bilingual form. Cover: the owner-chosen garden design with WhatsApp 03124093162 (final video 57.3 s, 2.0 MB, SHA-256 `25ec40637696...`, ending with an animated Order Now instruction; the message adds a pointer to the button). Messaging cost rules are unchanged.

## Public release (2026-12-31 PKT)

The owner reported a successful handset test and approved the video for all incoming customers. `VIDEO_WELCOME_ENABLED=true`, API `c71a9e3d` (same bundle `efca8465...`, configuration only; QA 137/137 for that hash). Rollback: `636c0442` (tester only). Paid messaging off. It applies to the second number; the original number has no bilingual form. Admin `1ca8f6ef` (rollback `8f9eb5bf`) released the same night with the waiting-list status column; the handset test order `FS-V6K9-KV6P-G4SS` is classified test with a hold (still COD_PENDING): do not dispatch.

## Owner change (2026-12-31): no prompts after an order

A typed message, voice note or sticker after an order is placed (COD_PENDING, PAYMENT_REVIEW, COMPLETE) gets no automatic prompt. It is recorded as `ORDER_PLACED_NO_BOT_REPLY` and listed in Admin as AFTER ORDER. START, status words, buttons, receipts and a new ad click are unchanged. Released 04:44 PKT: API `1dab3ab8` (rollback `c71a9e3d`), Admin `b7cd24c4` (rollback `1ca8f6ef`), commit `de6b763`; unit 1608/1608, runtime 148/148, QA 137/137.
