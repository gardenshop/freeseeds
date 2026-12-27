# GFS-WA-COEX-020 Direct coexistence onboarding (Meta Support route)

Date: 2026-12-27 (Pakistan time). App 1504680381861367 (Get Free Seeds Coexistence), portfolio 568026370701542, support case 1193626810269452. Staging branch `codex/gfs-coex-staging` from `fd3f146`.
Production number, ads, frozen releases and unrelated apps: untouched. No paid message, no Worker or configuration change, `COEX_ENABLED` stays `"false"`.

## Owner authorization
The owner approved changing the onboarding method from Embedded Signup to direct number connection, as Meta Support instructed on 2026-12-26/27 (case reply: App Dashboard > WhatsApp > API Setup > Add phone number; a number on the WhatsApp Business app "should" be recognised and ask for a QR scan). Secondary number only (kept out of this repository).

## Stop rule (owner)
If Meta asks for SMS or voice verification instead of a Coexistence QR: stop, do not complete registration, do not deregister the number, report to the case.

## Identity (verified before the step)
- Facebook profile in the account menu: the registered operator profile "Saeed A Nazim" (same identity as COEX-016/018/019).
- App and portfolio in the URL and header: 1504680381861367 / 568026370701542.
- Cloudflare and GitHub: not used in this step.

## Observed
| Step | Result |
|---|---|
| API Setup > Step 5 "Add phone number" | Opens the dialog "Add your WhatsApp phone number" (session `devx_onboarding_ALwDoRQv14U4wjZNv2ewUzo`). |
| First screen | Phone number field plus "Choose how you would like to verify your number: Text message (default) / Phone call". No Coexistence or QR option is shown before a number is entered. Next is disabled until a number is entered. |
| Browser state | API Setup "From" list shows only the Meta test number and its test WABA (test WABA 1547337179939904). The secondary WABA is not preselected; the dialog's next stage is "Business assets". |
| Number entry, then Next (owner confirmed the number is active in WhatsApp Business) | Meta recognised it as a Business-app account and showed **"Verify your account details"** (no SMS or voice code; a 5-step flow). The SMS/voice stop rule was **not** triggered. |
| Profile card shown | Business-app profile name **"Hoja Seeds"**, category Other, website gardenshop.pk. Nothing was submitted past this card. |

## Rule conflict (stopped here)
The secondary number's WhatsApp Business app profile is named "Hoja Seeds". GFS rules: Hoja Seeds has zero runtime/backend connection; the only Hoja exceptions are the Meta-only business root and ad account and the one-time COEX-012 sandbox name. Continuing links this profile to the Garden Shop WABA and app. The brief names the number but not the Hoja name, so the owner must decide before Next is pressed again. Closing the dialog discards it; no asset was created, nothing registered or deregistered.

## Pending decision (owner)
(a) Confirm this number's Hoja-named profile may be connected for coexistence, as a new explicit exception (and whether the profile name stays); or (b) stop and use a number whose profile is Garden Shop / Get Free Seeds.

## Gates
| Gate | State |
|---|---|
| Owner approval of direct route | Done (2026-12-27) |
| Dialog reached, identity verified | Done |
| Meta recognises the number as a Business-app account | Done (account details step, no SMS) |
| Hoja-named profile exception | **Owner decision needed** |
| Coexistence QR shown | Not reached |
| Owner QR scan on the handset | Not reached |
| Verify WABA and phone IDs, subscriptions, decline history, enable coexistence for the tester, live C01-C20 | Not started |
| Integration candidate and traffic transition | Not started; separate launch approval |

**STOPPED AT "VERIFY YOUR ACCOUNT DETAILS" FOR THE OWNER'S HOJA DECISION.**
