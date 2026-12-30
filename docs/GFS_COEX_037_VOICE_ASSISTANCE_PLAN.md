# GFS-COEX-037: voice assistance plan

Plan only. Nothing transcribes or answers by voice in production. Work starts after the video is approved.

| Stage | Work | Exit test |
|---|---|---|
| 1. Voice library | Admin-managed, owner-approved recordings (welcome, prices, delivery, payment, COD fee, help), versioned with price | Each recording matches live prices; a price change disables stale ones |
| 2. Staff-sent | Staff pick a recording and send it inside the free window | Free-only guard covers audio; send recorded |
| 3. Transcription trial | Offline comparison of speech-to-text options on consented, owner-approved samples: Urdu, Roman Urdu, Punjabi, Sindhi, Pashto and Balochi accents | Measured error rate per accent; cost and data handling confirmed from the provider's terms |
| 4. Intent suggestion | Admin shows a suggested intent for the chat's current step; staff decide | Agreement with staff measured; no automatic send |
| 5. Limited automation | Informational answers only, above a measured confidence threshold | Separate owner approval |

Rules for every stage:

- Intent is matched against the current order step. A voice note never confirms an order, chooses a payment, or cancels.
- Low confidence, money, complaints or two misses go to a person.
- Customer audio is not stored by default; any sample needs consent, private storage, a deletion date and no use in Git, logs or training.
- Paid messaging stays off.

Today a voice note gets the existing typed guidance and appears in Admin when unanswered.
