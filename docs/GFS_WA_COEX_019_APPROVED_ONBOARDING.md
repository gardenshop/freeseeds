# GFS-WA-COEX-019 Meta approval and live onboarding attempt

Date: 2026-12-26 (Pakistan time). App 1504680381861367. Support case 1193626810269452. Staging branch `codex/gfs-coex-staging` from `386d813`.
Production, ads, frozen releases and existing customer data: untouched. No paid message, no Worker or configuration change.

## Verified
- App Review: **Submission approved** (submitted 15:01 GMT+5): whatsapp_business_messaging, whatsapp_business_management, public_profile all **Approved**. App is published (Publish page offers only Unpublish). Alert: "Data access renewal is complete". Permissions list shows "Ready to publish" for the three.
- Identity before each step: Facebook personal administrator profile (verified in the account menu). Cloudflare: not used (the staging worktree carries the V2 isolation credential by design; remote commands only from a clean release folder).

## Embedded Signup (staging `/coex/signup`, config 1506968641582057, featureType `whatsapp_business_app_onboarding`, Graph v27.0)
| Attempt | Result |
|---|---|
| 1 (about 1 h after approval) | Refused: "Garden Shop can't onboard customers right now" (session `01a2b20f-0410-729d-bbbd-4a945ab8fe68`). Closed; contact sharing not chosen by the agent. |
| 2 | "Continue as" the administrator, then refused with the same message (session `01a2b211-e1dd-7390-b3e8-9abbb6b17f37`). The contact-sharing button showed a loading state without an agent click. Closed. |

No code was exchanged, no token issued, no sync or subscription made; `COEX_ENABLED` stays `"false"`.

## Checks
- Use cases > Customize > Tech Provider onboarding: still an empty panel.
- Login configuration exists; its name field shows 63/30 characters (over the length limit). Not changed: the configuration opens the coexistence dialog, so it is not the refusal cause. Edit view cancelled without saving.

## Action
- Reopened the existing support case (no duplicate) with the exact message, both session IDs and context; asked what still blocks onboarding, whether it is propagation, and whether connecting the number directly in WhatsApp Manager is the supported route for a business onboarding its own number. Status: Open.

## Gates
| Gate | State |
|---|---|
| Meta approval | Done |
| Embedded Signup for the secondary number | **Blocked by Meta** ("can't onboard customers right now") |
| Activate coexistence for the tester, live C01-C20 | Blocked on onboarding |
| Integration candidate and traffic transition | Not started; separate release approval |

Decision needed only if Meta confirms it: onboarding the number in WhatsApp Manager instead of through this app's Embedded Signup changes the approved method and needs the owner's choice.

**WAITING FOR META.**
