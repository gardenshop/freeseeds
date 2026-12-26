# GFS-WA-COEX-016: Access Verification and App Review progress (2026-12-25)

Status: **Access Verification has no separate start control in the UI; business verification is complete. Test calls complete. Video upload still refused. App Review: Not submitted.** No code, Worker, ad or production change.

## 1. Access Verification (owner approved, existing verification, identity unchanged)

- App dashboard, Verification page: business portfolio Garden Shop is listed **Verified** and connected to the app.
- Business Settings, Security Center: Business Verification use case is already "App requires access to permissions on Meta for Developers" (other option: "Setting up a WhatsApp Business account"), verified entry present. Nothing was selected, changed or submitted; no documents were needed or sent.
- App Review submission step "Verification" only points to the Verification page above.
- Use cases > Customize > Tech Provider onboarding renders an empty panel (reloaded once; same). Meta's public Tech Provider page lists only business verification then App Review and does not mention a separate Access Verification step. To be raised in the existing report (no duplicate case).

## 2. Test calls (status change)

Testing page 2026-12-25 evening: "Testing complete"; whatsapp_business_messaging Completed, whatsapp_business_management Completed, public_profile 18 API test calls. The messaging call recognised well inside Meta's 24 hours. The planned 26 Dec recheck is no longer needed.

## 3. App Review draft

- Reviewer instructions: rewritten to match what the recordings really show (sandbox test number, app reply, management reads; live number not shown; reviewer role limitation stated). The earlier draft claimed Urdu/English order flow and staff takeover recordings that do not exist; corrected. Business named only as "Garden Shop" (owner instruction).
- Allowed usage descriptions (messaging, management) reviewed; "Get Free Seeds" removed from the messaging text.
- Screencast upload retried once automatically after the status change: the file chooser accepted nothing (0 files, no preview). Still refused. Not retried again. A private window without extensions is an owner action.
- Not done (owner gates): agreement ticks, Submit, upload by owner.

## 4. Remaining

1. Update support report 1193626810269452 (Tech Provider onboarding blank, Access Verification missing from UI, test calls now complete, upload still refused). Use sanitized text, "Garden Shop" only.
2. Owner tries the video upload in a private window with extensions off.
3. Owner ticks agreements and submits.
4. After approval: Embedded Signup for the secondary number, decline history, then live C01-C20.

## 5. Support report update

Posted a sanitized follow-up in report 1193626810269452 (no duplicate case): test calls complete, business verification Verified, no Access Verification control found, Tech Provider onboarding panel empty, upload still refused. Asked where Access Verification starts and for a supported upload route. Status Open; waiting for Meta.

## 6. Upload retried in other browsers (2026-12-25 evening)

- Owner tried the upload in Edge (normal, non-automated window): file box stays empty, nothing kept. Same in Chrome 159. A Chrome attempt once showed "Invalid file type: submit a video/* MIME type file" (empty browser-reported type under automation); the same real MP4 injected with type video/mp4 passes that check and is still not kept. Windows maps .mp4 to video/mp4; all four files are valid MP4 (ftyp isom). Conclusion: the form's upload step fails on Meta's side (destinationcmsid 0).
- Posted a sanitized follow-up in report 1193626810269452 asking for a supported way to submit the recordings. Status Open.
- Meta guides read (screen-recordings guide, Developing for Success video page): recordings must show login, permission grant, feature use and data use; English or captions; 1080p or better. Our recordings lack the login/grant step and captions: re-recording is an optional owner decision.
- Direct Support (business.facebook.com/direct-support) offers private questions with "Add file" and WABA selection. Not used: it would be a second case; needs owner approval.

## 7. Direct Support (owner approved one question)

Direct Support in Business Manager is a Meta AI business assistant chat, not a case form. Add file did nothing there (attach silently failed), so the question was sent as text only, without claiming attachments. Its answer: developer and app issues belong to Developer Support Home (developers.facebook.com/support); existing cases unchanged. No Direct Support case was created (list shows none), so there is no duplicate. The upload problem stays in report 1193626810269452. State: **WAITING FOR META**.

## 8. Upload cause checks (read-only)

Owner confirmed Add file fails in Direct Support too (only Select WABA works): every Meta file upload fails in the owner browsers. From this PC rupload/upload/graph/fbcdn hosts answer normally (HTTP 400/204 without payload is expected), no proxy, DNS is the router: not a network block. Business Support Home shows no portfolio-level restriction or messaging-account issue (older ad-account restrictions, May 2026 and Aug 2025, are pre-existing and untouched). No evident local cause: Meta-side defect remains the conclusion; state WAITING FOR META.

## 9. Meta reply 19:34 PKT and our answer

- Meta (Katherine): **Access Verification is deprecated**, nothing to complete; business verification Verified and connected, so the only remaining step is App Review for Advanced Access to whatsapp_business_messaging and whatsapp_business_management. Test calls: nothing more needed. The ticket is now **private**. Meta asked for: a screen recording of the failure, the exact error text, the uploader user ID; keep the draft submission unchanged (do not delete or recreate).
- Done: recorded the failure (Allowed usage, choose MP4, No file chosen, Save) as `coex016-upload-failure.mp4` (private folder, never Git) and attached it to the private ticket (Add Attachment works in the bug report); posted exact error text and context. Status Open.
- Not done: the uploader user ID. An agent-side attempt to put it into the comment was blocked by the safety classifier; it is left for the owner to post (Graph API Explorer: GET me?fields=id, or the numeric Facebook ID) in the private ticket. No token is needed or to be shown.
- Observation: Add Attachment in the bug report works, so file upload is not broken on every Meta page; the failing paths are the App Review form and the two chat boxes.

## 10. Uploader user ID

Graph API Explorer could not produce the ID: the "User or Page" dropdown did not accept a selection in the owner browser, so no token was generated (GET me?fields=id answered error 2500, no active token; nothing was exposed). The numeric ID is not recorded here. Posted to the private ticket: the uploader is the app administrator who created it (profile address of the ticket creator), asking Meta to resolve the ID or name another way. Status Open; WAITING FOR META. Second control on a Meta page that does not respond for this account (after the upload box).

## 11. Meta reply (Dave Rodrigo) and COEX-017 plan

- Meta confirmed: the recording arrived with the ticket; the user ID is not needed (they identify the admin from their records); the Explorer "User or Page" dropdown problem is noted alongside the upload issue. Their records show the file never reaches Meta from the App Review form, so the failure happens before the upload starts, not because of the file.
- Meta asks, in order, stopping when the upload works: (A) switch to the personal Facebook profile if a Page profile is active, retry; (B) private window (Chrome Incognito or Edge InPrivate, no extensions), log in as the admin, retry; (C) a different computer or Windows user account. If all fail, a short recording of the private-window attempt. Keep the draft unchanged.
- COEX-017 (owner approved all permitted troubleshooting) executes A, then B, then C. Status 2026-12-26: the Chrome DevTools MCP server failed to connect (timeout), so browser steps wait for it to be reconnected; owner may do each step by hand meanwhile. No result recorded yet.
