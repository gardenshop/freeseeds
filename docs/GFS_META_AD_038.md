# GFS-META-AD-038: campaign correction and second-number conversions (31 Dec 2026)

Baseline: `GFS_META_AD_AUDIT_037.md`. Status: **blocked before any change**. No Meta, Worker, database or ad setting was changed. GFS-COEX-039 stays on hold.

## Blocker 1: the ad's price claim (stops resubmission)

Primary text says "Pay only Rs. 250 Delivery Fee". Live delivery is Rs.250, 300 or 350 by province, Cash on Delivery adds Rs.100, and the ad targets all of Pakistan. Any edit (dataset tick or media) resubmits the ad, so no ad edit is made until the owner decides.

Proposed replacement (not applied): "Delivery Rs.250-350 by province. Cash on Delivery Rs.100 extra. Optional fertilizer Rs.350." The rest of the text is unchanged.

## Blocker 2: the second number has no dataset link

- Dataset `1618774386685895` lists only WhatsApp account `2616648355452496`. No dataset was seen for account `2787084731522350`. Entry `1504680381861367` "Get Free Seeds Coexistence" is an app entry, not a dataset.
- WhatsApp Manager and Business Settings showed no linking control. The Events Manager messaging wizard links a Facebook Page and accepts business terms; it was cancelled.
- Meta's documented route is `POST /<WABA_ID>/dataset` (returns the existing dataset or creates one), needing `whatsapp_business_management` and `whatsapp_business_manage_events`. The documentation says linking an existing dataset is supported but does not say how.
- **Do not set `META_COEX_WABA_ID` before the link is confirmed.** In the current code a rejected event halts delivery for both numbers, and the rejected event is never resent.

## Work needed once the dataset ID is known

If it differs from `1618774386685895`: per-number dataset in `capi-bm.ts`, a separate halt switch for the second number, tests, rules update, QA and a release on top of the current live commit. If it is the same: the variable, plus the separate halt switch.

## Placement creatives

Not produced. This computer has no Urdu speech voice and no video encoder on its path. Narration needs an owner recording or approval to use an online voice service.

## Coordination

Another session released API `1dab3ab8` and Admin `b7cd24c4` (code `de6b763`, records `7366a12` on `codex/gfs-coex037`). Any Worker change for this task starts from that head.
