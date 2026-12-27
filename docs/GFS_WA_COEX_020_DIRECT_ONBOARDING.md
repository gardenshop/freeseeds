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

## Owner decision and continuation (2026-12-27)
The owner confirmed the number is their own and told the agent to press Next, a new explicit exception for connecting the Hoja-named profile for coexistence (name unchanged; GFS-COEX-ONBOARDING exceptions otherwise stand). Steps then completed in order, each read before the next click:
- Verify account details (Business-app profile card): Next.
- Business assets: portfolio fixed to **Garden Shop** (cannot be changed); Next.
- WhatsApp Business account: name "Hoja Seeds" (read-only field), time zone Asia/Karachi; text said the WABA is connected to the portfolio and its profile is shared with Garden Shop; Next.
- The dialog then closed. **No QR screen, no SMS or voice code was shown.** Meta Support's "scan a QR" step did not appear.

Read-only checks afterwards (WhatsApp Manager, business 568026370701542):
- Secondary WABA **2787084731522350**, "Owned By Garden Shop", lists the secondary number as **Connected**, quality **High**, display name Hoja Seeds; phone number ID **3765373443479152**. "Add phone number" is disabled on that WABA.
- Production WABA 2616648355452496 lists only the production number, Connected (not touched). The API Setup "From" list still shows the two Meta test numbers, one other Hoja number and the production number; the secondary number was not in that (possibly stale) list.
- Not yet known: whether the dialog attached anything new or only confirmed an existing link, and whether coexistence is active (needs the handset's Business Platform screen or a read-only Graph check).

## Rule conflict (resolved by the owner decision above)
The secondary number's WhatsApp Business app profile is named "Hoja Seeds". GFS rules: Hoja Seeds has zero runtime/backend connection; the only Hoja exceptions are the Meta-only business root and ad account and the one-time COEX-012 sandbox name. Continuing links this profile to the Garden Shop WABA and app. The brief names the number but not the Hoja name, so the owner must decide before Next is pressed again. Closing the dialog discards it; no asset was created, nothing registered or deregistered.

## Next (owner action, one step)
On the handset, in WhatsApp Business: Settings, Account, Business Platform (or the equivalent linked-platform screen). Report exactly what it shows for the Cloud API / Garden Shop connection, without sending a code or scanning anything not requested by Meta. Then the agent runs a read-only Graph check (booleans only) of the staging credential against WABA 2787084731522350.

## Gates
| Gate | State |
|---|---|
| Owner approval of direct route | Done (2026-12-27) |
| Dialog reached, identity verified | Done |
| Meta recognises the number as a Business-app account | Done (account details step, no SMS) |
| Hoja-named profile exception | Granted by the owner 2026-12-27 |
| Add phone number flow finished | Done, but **no QR was shown**; coexistence state unproven |
| Number listed Connected / High on the secondary WABA | Verified read-only |
| Owner QR scan on the handset | Not reached |
| Verify WABA and phone IDs, subscriptions, decline history, enable coexistence for the tester, live C01-C20 | Not started |
| Integration candidate and traffic transition | Not started; separate launch approval |

**FLOW COMPLETED WITHOUT A QR; COEXISTENCE STATE UNVERIFIED. WAITING FOR THE HANDSET CHECK.**
