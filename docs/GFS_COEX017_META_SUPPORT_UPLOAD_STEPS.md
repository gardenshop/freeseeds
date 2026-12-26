# COEX-017: Meta support upload troubleshooting and App Review submission

Support report: 1193626810269452 (existing case; one reply added, no duplicate). App: 1504680381861367. App Review draft/submission: 1504691331860272 (preserved, never deleted or recreated).
Date: 2026-12-26 (Pakistan time). Production, ads and frozen releases: untouched.

## Root cause
The recordings were produced by Chrome's screencast as **AV1 video in a fragmented MP4** (`moof` boxes, `av01` sample entry, no audio). The App Review upload control silently did nothing with them: no file kept, only the `destinationcmsid` call, no upload request, no error message. The same files transcoded to a **progressive H.264 MP4** (High profile, yuv420p, standard video range, `+faststart`, no audio) uploaded to 100% and were kept.

Rule for every future App Review recording: encode as H.264 (yuv420p, +faststart) in a progressive MP4 before upload. Do not upload raw screencast output.

## Identity check
- Visible identity before each step: the personal administrator profile (not a Page). Recorded; no switch needed.
- Step B used a Chrome Incognito window opened by the agent; the owner signed in. No credentials, cookies or authorization headers were read or stored.

## Attempts (App Review > Allowed usage > Upload screencast)
| Step | Environment | File | Result |
|---|---|---|---|
| A, 2 attempts | Normal profile, personal profile | original AV1 MP4 | FAIL: no file kept / chip cleared at 0.0%. |
| B, 3 routes | Incognito, extensions off, same administrator: input injection, button chooser, synthetic drag-and-drop | original AV1 MP4 | FAIL: drag-and-drop showed 0.0% and stalled; no upload request in 30 s. |
| Diagnosis | Network reachable (upload hosts open on 443, no hosts overrides); container/codec inspected | | AV1 fragmented MP4 identified. |
| Fix | Transcoded with portable ffmpeg (hash-verified download, kept outside the repo) | H.264 progressive MP4 | **PASS**: messaging and management both uploaded to 100%, "Your video is now processing". |
| C | Different computer or Windows account | n/a | Not needed. |

Private files (owner-only `.audit-local/coex012/`): `coex017-messaging-app-review-h264.mp4`, `coex017-management-app-review-h264.mp4`. Not committed.

## Draft state and submission
- whatsapp_business_messaging, whatsapp_business_management, public_profile: Allowed usage complete. Test calls: messaging and management Completed.
- Access Verification: Meta support confirmed it is deprecated and not required; business verification shows Verified and is connected to the app.
- Reviewer instructions (pre-filled): reviewed, unchanged.
- Support reply posted on the existing case with the result and the root cause (no private data).
- Submitted for review 2026-12-26 under the owner's standing approval; Meta status **Review in progress** (stated review time: up to 20 days).

## Still outstanding
- Verify Meta approval (Advanced Access).
- Secondary number onboarding (Embedded Signup was refused before approval).
- Live C01-C20.
- Confirm the two videos finish processing (Meta will notify).
