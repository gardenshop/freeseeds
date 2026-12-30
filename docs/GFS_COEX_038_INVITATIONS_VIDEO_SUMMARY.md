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

Video: 50.8 s (owner revision: large titled thumbnail with WhatsApp 03124093162, hold on Order Now, pauses, slower cash-on-delivery line), 720x1280, 1.52 MB, SHA-256 `95e8cd8680bd5182950de3c3ca8d4acd172330cffb7e11160e2da43786f75e84`.
