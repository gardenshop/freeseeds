# GFS-COEX-043A basic voice reminder pilot

Isolated development record, 2026-12-31. Nothing in production, no customer message, no campaign or billing change.

## Public release (2027-01-01 00:58 PKT)

The owner approved all three recordings and public release. The sections below record the isolated work before that approval.

- Live: API `6df01450-f7ff-4d1b-9f36-28ffb58b5bb1`, Admin `42dde1c3-c722-4c1e-a1e9-1989c5c3ba55`, commit `0933c835`, migration 0084 applied as a single file. Do not run `d1 migrations apply` on production: its migration log is empty.
- Switch: `VOICE_REMINDER_PILOT=true`, second-number chats only. The timed reminder is off; welcome buttons remain tester only. The release also carries the COEX-041 direct-entry form code.
- Gates: type check, lint, unit 1662/1662, runtime 148/148, config parity, flow parity on the original number 1160/1160 identical (second number: the same 4 first-message differences as before).
- Recordings uploaded to production storage and read back with matching hashes.
- Real handset test: not done.
- Free-allowance note: reminders in direct (non-ad) chats count against the 900 free messages a month on the second number.

## Timed V01 (2027-01-01)

First morning: 17 customer chats entered the pilot, none qualified for a reminder. The owner approved the timed V01 for the second number (GFS-COEX-VOICE-PILOT-001): once after 5 quiet minutes, form not opened, free ad window proven, welcomes from `VOICE_TIMED_REMINDER_FROM` only. Stop the timer alone by removing that variable. Gates: type check, lint, unit 1663/1663, runtime 148/148, flow parity unchanged. API only; no migration. Rollback API `6df01450`.

## New layout and V01 (2027-01-01, afternoon)

Owner approved the new V01 ("فری بیجوں ...") and the layout: voice note, one-tap form button, two how-to reply buttons that send the video. Gates: type check, lint, unit 1664/1664, runtime 148/148, original number identical (1160/1160). API only; no migration. Recording `voice/v01-a2cdb4cc800d.ogg`. Rollback API `f833807e` (the earlier recording stays in storage). Real handset check not done.

## Repair and order download (2027-01-02)

Owner found recent chats without reminders. Causes: returning customers without a new ad click had no free ad window; an opened form ended the journey; a message arriving mid-send dropped the last two parts. Changes are in GFS-COEX-VOICE-PILOT-001. Admin order download gained "WhatsApp Number" and "Tracking Number". Gates: type check, lint, unit 1665/1665, runtime 148/148, original number 1160/1160 identical. No migration. Rollback API `cc5bc464`, Admin `42dde1c3`.

## Baseline (read-only, aggregate, 2026-12-31 17:17Z)

- Live: API `2f5b3d7b` (commit `cb193ee`), Admin `b7cd24c4`. COEX-041 is not in production.
- 7 days, second number: 104 invited, 36 opened the form (35%), 10 ordered (10%). Ads 84 invited / 8 ordered; direct 20 / 2.
- Largest drop is between the welcome and opening the form. Voice notes from customers are rare (about 3 chats in 7 days).
- Unanswered or withheld inbound in 7 days: staff-owned chat 46, unsupported input 27, original number blocked on paid usage 19, already confirmed 18, invitation outstanding 14, billing unknown 12.
- The attached specification file and the earlier GFS-COEX-043 specification were not found; the pasted task text was used as scope.

## Candidate

- Recordings (drafts, synthetic ur-PK voice, awaiting owner approval): `design/voice/v01.ogg` to `v03.ogg`, mono Opus, hashes pinned in `apps/api/src/voice-pilot.ts`.
- Migration `0084` (additive: `voice_journeys`, `voice_reminders`). Admin Messaging page shows reminders, delivery, progress, staff review and blocked reasons. Playback and button views are not collected; ad spend is not stored, so cost per order is not calculated.
- Compatibility: WhatsApp reply buttons cannot sit on an audio message, so each reminder is the recording followed by the button message. When only one free send can be assured, only the buttons go.

## Evidence

| Check | Result |
| --- | --- |
| Isolated QA Worker `getfreeseeds-api-qa-voice` version `688d3839`, synthetic testers, mocked Meta | 13/13 PASS |
| Local runtime acceptance | 148/148 PASS (a first run stopped at a local emulator crash) |
| Full unit suite | 1639/1640, then the one migration pin fixed and its file 56/56 |
| Typecheck, lint, V1 on V2 schema | PASS |
| Flow parity against `cb193ee`, original number | 1160/1160 identical |
| Flow parity, second-number entry point | 4 differences on two first-message journeys; the live commit shows the same 4 |
| Dependency audit | 6 findings (4 high, 2 moderate) in existing development dependencies; no dependency changed |
| Real handset (recordings play, buttons, form opens) | BLOCKED: needs an approved test route |

## Open before release

- Owner approval of the recordings and the combined button.
- Public timed reminders stay blocked.
- The branch is built on unreleased COEX-041, so a release would include it unless rebased.

## Rollback

Redeploy API `2f5b3d7b-44ed-4d50-b075-24a4d0feb292` and Admin `b7cd24c4-76df-4bf7-9c79-70f4aad6d1bd` with `wrangler rollback`. Migration 0084 is additive and stays; never reverse D1. Pre-release D1 bookmark: `000004a8-00001d1a-00005152-18cca4f827ffc295b84fedf6bf1e68d7`.
