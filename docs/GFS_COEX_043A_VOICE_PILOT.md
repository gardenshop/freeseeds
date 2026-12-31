# GFS-COEX-043A basic voice reminder pilot

Isolated development record, 2026-12-31. Nothing in production, no customer message, no campaign or billing change.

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

Unset `VOICE_REMINDER_PILOT`. Migration 0084 is additive and stays. Production was not changed, so nothing there to roll back.
