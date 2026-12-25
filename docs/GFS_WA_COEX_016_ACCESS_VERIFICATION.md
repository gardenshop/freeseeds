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
