# GFS-COEX-045: Intelligent bilingual response bank

Built on branch `codex/gfs-coex045-response-bank` from the live commit `83379b2`. Nothing in production was changed. The original GFS-COEX-043 specification is not in the repository; the scope is the 045 task with the 043A, 043B and 044 records.

## What was built

| Part | Where |
|---|---|
| Matching, rules and price placeholders | `packages/core/src/response-matching.ts` |
| Voice note length and format check | `packages/core/src/ogg-opus.ts` |
| Answering, transcription, quota, switches | `apps/api/src/response-bank.ts`, called from `apps/api/src/index.ts` |
| Super Admin screen and API | `apps/admin/src/response-bank.ts`, `response-bank-page.ts` (`/responses`) |
| Tables and database guards | `migrations/0085_response_bank.sql` (additive) |
| 13 draft responses, 26 draft recordings | `design/responses/`; seed and preview scripts in `scripts/responses/` |
| Isolated acceptance | `scripts/qa/response-acceptance.mjs` on `getfreeseeds-api-qa-voice` |

The voice reminders V01-V03 now take their recording from the bank. Without migration 0085 they use the released files, so either release order is safe.

## Evidence

| Check | Result |
|---|---|
| Unit suite, type-check, lint | 1,746 of 1,746; both clean |
| Existing journeys repeated with the bank on and filled | 441 of 441 |
| Isolated Worker with real Whisper | 37 of 37: four text and voice combinations, languages, negation, noise, quota limit, three simultaneous copies, stale price, stop switch, disable and restore, tester limit |
| Runtime journeys, EN and UR orders and payments | 148 of 148 |
| Message-by-message comparison with the live commit, bank off | 21 of 21 journeys, no difference |
| Live commit's own tests on schema 0085 (code rollback) | 478 of 478 in five files |
| Admin page in a temporary browser | Play, record, convert, save, approve and activate, review, try, protected list; no console error; no overflow at 390 px |

Defects found and repaired during testing: the same voice note delivered several times at once got the generic text instead of the answer; an answer at an order step replaced the step's buttons; the Admin conversion query failed.

## Transcription measured on 2027-01-02

- 36 trial calls on 18 synthetic clips. With the language set to Urdu, clear Urdu and English were written correctly; without it, Urdu sometimes came back in Hindi script. Silence and noise gave no text.
- A spoken Punjabi order question and a noisy Urdu one were misheard and went to staff review. Typed Punjabi variants match.
- The clips are computer voices. Accuracy on real customers' voices is not known yet.

## Cost

- WhatsApp: free messages only, unchanged 900 cap and 400 reserve.
- AI: 47 neurons reserved for each started minute, so about 106 short notes a day under the 5,000 cap. Cloudflare's daily free amount is 10,000. The account used none in the 30 days before this task. The billing plan could not be read, so use above the free amount is treated as chargeable and is never reached.

## Customer questions

Production does not store message text, so questions could not be read. Counts of unanswered messages (14 days) and the task's topic list shaped the drafts. Once live, unmatched questions appear in Admin and show what to add.

## COEX-044 leftovers

| Item | Status |
|---|---|
| Real COD label | Done. The stored label of a real order shows the stored total (650) and the correct sender block. Labels are deleted after delivery by the existing rule, so delivered ones cannot be re-read. The delivery range is in the message text, which is not stored. |
| Missing message | Not proven. The message never reached the database, and the logs were off at that time. Logs have been on since; no new gap has been reported. |
| Handset playback and how-to button | Open. Needs a person with the test phone. |

## Release, after approval

1. Owner approves the content (preview page) and the release.
2. Run migration 0085 alone; copy the recordings to the private bucket; run the draft seed.
3. Deploy Admin. The owner approves and activates the responses there.
4. Deploy the API with the `AI` binding, `RESPONSE_BANK_ENABLED=TESTER_ONLY`, the tester number as a secret and `VOICE_TRANSCRIPTION_ENABLED=true`.
5. Handset test on the second number. Then `RESPONSE_BANK_ENABLED=true` on the owner's approval.

Rollback: the stop button in Admin; then API `c58c28ef-7f16-4908-8445-478e84b3a96c` and Admin `79a0e4e9-d24d-45bf-98c8-5d5eace24fb9`. Migration 0085 stays.

## Owner decisions

- Answers after an order are off. Switching them on changes GFS-WA-POST-ORDER-QUIET-001.
- The draft recordings were made with Microsoft Edge's online voices through an unofficial tool. Its terms for business use were not confirmed, so the owner's own recordings are recommended before public use.
- There is one Admin account today. Separate staff logins need Cloudflare Access users and `SUPER_ADMIN_EMAIL`.
