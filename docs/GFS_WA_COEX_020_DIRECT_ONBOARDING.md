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
| Number entry | Country Pakistan (+92) and the secondary number entered. **Next not yet pressed**: the automation permission layer blocked the click, because Next may send a verification SMS to the handset. |

Nothing was submitted: no code requested, no number created in the WABA, no registration, no deregistration. The dialog is open with the number typed; closing it discards it.

## Pending decision (owner)
Pressing Next is the point where Meta either recognises the Business-app number and shows a Coexistence QR, or sends an SMS code. Pressing it needs the owner's own confirmation in this session. If an SMS or voice code screen appears, the stop rule applies at once and nothing is entered.

## Gates
| Gate | State |
|---|---|
| Owner approval of direct route | Done (2026-12-27) |
| Dialog reached, identity verified | Done |
| Meta recognises the number and shows a Coexistence QR | **Not yet known** (needs Next) |
| Owner QR scan on the handset | Not reached |
| Verify WABA and phone IDs, subscriptions, decline history, enable coexistence for the tester, live C01-C20 | Not started |
| Integration candidate and traffic transition | Not started; separate launch approval |

**WAITING FOR THE NEXT-BUTTON DECISION.**
