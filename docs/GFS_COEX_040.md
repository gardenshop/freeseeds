# GFS-COEX-040: conversion recovery, second-number conversions, campaign correction (31 Dec 2026)

Supersedes the blocked state in `GFS_META_AD_038.md`. Times are Pakistan time.

## Funnel, second number (Admin Lead Analytics, 7 days; form recording starts 30 Dec 10:32)

| Step | Leads | Of invited |
|---|---|---|
| Invited (55 from an ad) | 67 | 100% |
| Delivered / read | 67 / 56 | 100% / 84% |
| Opened the form | 22 | 33% |
| Language | 20 | 30% |
| Offer | 15 | 22% |
| Fertilizer / province | 14 / 14 | 21% |
| Address | 11 | 16% |
| Payment choice | 9 | 13% |
| Summary | 8 | 12% |
| Confirmed (all COD) | 6 | 9% (27% of openers) |

Stopped at: did not open 45, language 2, offer 5, fertilizer 1, province 0, address 3, payment choice 2, method 1, summary 2. No send failures and no recorded form errors.

## Causes

- Main loss: customers read the invitation and do not tap Order Now (45 of 67 did not open). Records do not show why.
- Ad text said "Pay only Rs. 250 Delivery Fee" while delivery is Rs.250-350, COD adds Rs.100 and fertilizer is Rs.350. A likely source of pricing doubt; not proven.
- Inside the form the largest single drop is at the offer screen (5).
- Free-only blocking is small on the second number (3 blocked, 5 waiting rows).
- The continuation reminder never reached customers: `reminder.smart` stayed in tester mode and its window ended 31 Dec 10:51.
- Not examined: individual abandoned chats (no message bodies read) and a fresh Android or Web form walk-through. Six genuine confirmed orders are the only evidence the form works end to end.

## Welcome

Keep the video. Listed sessions: opened before the video 7/29, after 8/21; confirmed 3/29 and 1/21. Samples are small. No image-first candidate was found built. Reply time rose from about 3 s to about 7 s with the video; reusing the uploaded media id is a candidate fix, not built.

## Second-number conversions

- Each number reports to its own WhatsApp account's dataset. The second number asks Meta for its account's dataset (returns the existing one or creates it) on the hourly run and stores it in `capi.coex_dataset`.
- Separate switch `capi.delivery.coex` and separate fault breaker. Code: `packages/core/src/capi-bm.ts`; config `META_COEX_WABA_ID`. Commits `7ed92e7`, `cb193ee`.
- Rollback: set `capi.delivery.coex` to `OFF`; or deploy API `1dab3ab8`.

## Campaign correction (only `120257020202400054`, published 31 Dec)

- Text now: "Five seed packets Rs.0. Delivery Rs.250–350 by province. Cash on Delivery Rs.100 extra. Optional fertilizer Rs.350."
- Media: `gfs040-9x16.mp4` (Stories, Reels, in-stream, apps), `gfs040-4x5.mp4` (Feeds), `gfs040-1x1.mp4` (search, apps), Urdu narration. Previous: `video-square-corrected-silent.mp4`, `video-portrait-corrected-silent.mp4`.
- Website pixel `29441865772131916` unticked on this ad only. Four Advantage+ creative changes turned off.
- Unchanged: budget PKR 1,000/day, audience, objective, bidding, destination, headline, welcome template.
- Open: the saved ad greeting states the delivery range but not the COD fee or fertilizer price.
- The editor showed Meta error #1634019 before publishing; Meta then accepted the publish and showed "Processing".

## Baseline before the change (29-31 Dec)

Spend Rs.859.76; 70 conversations at Rs.12.28; Facebook Feed Rs.14.29 and Facebook Reels Rs.8.79 per conversation; about Rs.215 per confirmed order. After-figures need matching days.

## Release (31 Dec)

API `2f5b3d7b-44ed-4d50-b075-24a4d0feb292` (commit `cb193ee`, bundle `8d69d282…9c600`), deployed 12:26. Gates: QA 137/137, runtime 148/148, type check, lint, config parity, unit tests (one changed expectation re-run by file, full suite not repeated after it). Rollback API `1dab3ab8`. Admin unchanged (`b7cd24c4`). No migration.
