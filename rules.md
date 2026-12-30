# GFS ORDERFLOW Active Rules

## GFS-WEB-021 Revised Acceptance

- Checkout order: Offer > Micronutrients > Province > Delivery Details > Order Summary > Payment & Confirmation. Both payable options precede selection. Accept exact amount, essential terms and Turnstile once before one idempotent order. COD succeeds directly; advance opens its selected verified provider.
- Preserve records/private links and guarded unpaid changes. Under Verification is not approval; no RGL before independently verified genuine credit.
- Start Test Checkout uses existing safe designated synthetic contacts, fresh secure links and atomic test-only resets. Autofill requires a valid test token; public config reveals no contact.
- Website-only Bank Transfer must not enable WhatsApp. Independent account/QR verification remains mandatory; never fabricate evidence.
- Synthetic acceptance is TEST / DO NOT SHIP: no tracking, fulfillment, customer messages or Meta events. Never bypass human verification; report exact owner steps at unavoidable dependencies.
- The historical 22/27 WEB-020 groups and 35/47 baseline overlap. Never sum them, invent the missing 47-row list, or present code/emulation as genuine live acceptance.

This file holds the active mandatory rules. The full earlier rule log is in `docs/archive/` (index: `docs/archive/INDEX.md`).

**Archive precedence:** archived entries remain binding wherever they restrict an action and no newer decision has superseded them. Before changing or mutating any area, search the archive for that area and load only the matching entries. A newer owner decision wins over an older one. Old one-time approvals are never reusable.

## GFS-PRODUCTION-FREEZE-001 (highest priority; overrides every other rule and instruction file)

- Production is frozen as **GFS-STABLE-V1** (tag `GFS-STABLE-V1`, manifest `docs/release/GFS-STABLE-V1.manifest.json`).
- No agent may modify, redeploy, migrate, reconfigure or replace it without the owner's explicit approval of a fully tested replacement. This covers code, database schema, environment variables, flags, payment settings, Meta assets, templates, messages, pricing and business logic.
- Normal customer operations and authorized business transactions continue.
- No experimental or test activity in production. No automatic restore or rollback. Only separately authorized emergency recovery overrides the freeze.
- Keep V1 artifacts, versions and rollback capability. Never overwrite live customer data with an old snapshot.
- All improvements are built and tested in the isolated **GFS-NEXT-V2** worktree (local resources, synthetic data, mocked providers; no production bindings, queues or messaging) until the whole replacement passes every release gate and receives final owner approval.
- Since 2026-12-09 live production is **GFS V2 operational freeze** (Task084; API `c0f335c9`, Admin `7a13c76f`, schema 0060, API code `4aa9835`, Admin code `5a0f9fa`; `docs/release/GFS-V2-TASK084-LIVE.manifest.json`; checkpoint tag `GFS-V2-OPERATIONAL-CHECKPOINT-1`). Rollback: Admin `9bd2de5d`, API `1d129ee1` then `128c4373` (never reverse D1).
- Since 2026-12-10 (Task089): API `c5af1505`, Admin `d2d8e8ba` (code `230e1e6`), schema 0061, OFFER v27, REVIEW v10; `docs/release/GFS-V2-TASK089-LIVE.manifest.json`. Rollback: API `c84972cd` then `c0f335c9`, Admin `22976f1d` then `7a13c76f`; never reverse D1.
- Task103: no change (API `89104d92`, Admin `f54f7c84`). Task102: Admin `f54f7c84` (code `e9095dc`, scoped K140 test classification); API `89104d92`. Task101: API `89104d92` (same code and bundle; window closed). Task100: API `90f42503` (same code and bundle, configuration-only redeploys; window closed). Task098: API `d14704b0` (code `77a4c91`), Admin `c8cd4ef6` (code `77a4c91`), manifest `GFS-V2-TASK098-LIVE.manifest.json` supersedes earlier ones for drift; rollback API `78656543`, Admin `d2d8e8ba`.
- Task095: live API `78656543` (code `e55f314`, operator-expiry chat reset); manifest `GFS-V2-TASK095-LIVE.manifest.json` supersedes the Task093/094 ones for drift. Rollback API `e5e0bb60`.
- Since 2026-12-10 (Task093): API `f96c22e7` (code `252a82e`: approved payment message, typed cancel, tester allowance), Admin `d2d8e8ba`, schema 0061; tracking auto-allocation ON from `2026-12-10T09:46:00.000Z`; COD fallback ON from `2026-12-10T10:01:58Z`; test order flag `false`, allowance `10`; `docs/release/GFS-V2-TASK093-LIVE.manifest.json`. Rollback: API `36f080cb` then `c5af1505`; one feature alone: set its switch `"false"` (references and conversions stay); never reverse D1. Acceptance 37/44 (S1, S3 live closed).
- Check drift read-only, from `.task049-rendering-release`: `node scripts/verify-gfs-stable-v1.mjs --manifest ../.gfs-next-v2/docs/release/GFS-V2-TASK098-LIVE.manifest.json --private ../.audit-local/gfs-v2-task093-private.json`.
- Under `--keep-vars` a variable removed from the config stays live: switch off by setting `"false"`.
- History: **GFS-STABLE-V1.1**: V1 plus the one owner-approved Admin Packing repair (Task063). That approval is used up. The V1 tag and manifest stay unchanged.

## GFS-V2-ISOLATION-001

- The V2 worktree keeps the invalid Cloudflare credential from `node scripts/install-v2-isolation.mjs`; never remove it or run remote commands from V2.
- Task056 regression contracts (`docs/GFS_ORDERFLOW_TASK056_V2_CORE_COMPLETION.md`) must keep passing.
- Task057 contracts: no payment becomes PAID without the single-payment guards; evidence attachment creates no approval or message; one tracking number per order; an older typed message is never applied (the customer is told); postal sync needs recorded authorization and sends nothing by itself.
- Task058: Worker entry files export only functions and handlers; non-local Wrangler configs keep the build block until an approved release; a successful dry-run is not proof that a Worker starts.

## GFS-HISTORICAL-RECONCILIATION-001

Owner decision (2026-12-08): relevant historical payments were received and the orders dispatched or delivered. Missing TIDs or receipts must not block recording this.

- Applies only to orders created before 2026-12-08 00:00 UTC, selected and confirmed by the authorized owner. Never blanket-mark; never confirm never-confirmed, closed, held, archived or incident orders.
- Store it as owner-attested, apart from independently verified payment. Rewrite no order, payment or amount. Invent no TID, tracking number, bank evidence or date.
- Create no message, reminder, dispatch instruction, label or CAPI event. The record is immutable and the order closed to workflow changes.
- This does not authorize Bank Transfer for new payments or change any future payment safeguard.
- Built in V2 only; production use needs release approval.

## GFS-RUNTIME-ACCEPTANCE-001

- A V2 release candidate must pass `npm run test:runtime` (both Workers started in the local runtime on a fresh D1/R2, signed webhooks, Admin actions) and a browser walk-through of changed Admin screens with no console error. Tests, build or dry-run alone are not runtime acceptance.
- D1 reports trigger writes in `meta.changes`. Never test it for exactly 1; use zero versus more than zero. Test databases count through `tests/helpers/d1-changes.ts`.
- Runtime tests use synthetic data only and answer every outbound call locally.

## GFS-POSTAL-TRACKING-001

- No automated request to the Pakistan Post site without recorded written permission; no CAPTCHA or access-control bypass. The GFS tracking record is internal, not an official API. Never invent a shipment event or tariff.
- A locally assigned VPL/RGL reference is not a postal booking.

## GFS-TRACKING-NUMBER-001

- Only an article number issued by Pakistan Post and supplied by the owner is official tracking. Never generate one or present an internal `GFS-` reference as tracking.
- Print no money-order principal or commission without a verified, sourced tariff.

## GFS-SHIPMENT-NOTICE-001

- Shipment notices stay disabled until the owner approves them; free-only, once, never for held, cancelled, archived or owner-attested historical orders. No template is submitted without explicit approval.
- Owner approved submitting the six shipment Utility templates (EN and UR) on 2026-12-08; Meta approved them. This authorizes no send, campaign or paid message. Sending needs separate activation approval.
- No V2 release without a separate final owner approval; incomplete V2 is not deployed.
- The 12 approved template versions and their IDs are in `docs/release/meta-shipment-templates.json`. Never resubmit them.
- A skipped notice records its reason and is looked at again only after a change. A notice is retried only if it never reached the provider; an unknown result is never retried.
- A direct tracking link is built only from a postal article number, never from an internal `GFS-` reference.
- Keep the short COD confirmation wording.
- `SHIPMENT_TEMPLATES_ENABLED` stays `false` until separately approved: it lifts the 24-hour restriction for the 12 approved templates only, and only inside a verified free entry point window. Template use stops at the review date in the code until their status is checked again.

## GFS-VP-MONEY-ORDER-SETTLEMENT-001

- Owner-verified VP money order commission: Rs.75 up to and including Rs.10,000; Rs.100 above Rs.10,000 up to Rs.20,000. Assume no cap, splitting rule or rate above Rs.20,000.
- The commission basis is not confirmed. Where the two possible bases give different results, print no estimate. The operator may settle only with the commission printed on the postal receipt, which must be one of the two tariff readings, plus a written review note kept in the audit.
- A money order below the COD payable is accepted only when amount collected minus commission minus reasoned deductions equals it exactly, with the order's own tracking number and an evidence reference. The commission must match the tariff. The COD fee is never deducted twice.
- Never record money as received from a tariff estimate. The settlement breakdown is immutable. Details: `docs/COD_SETTLEMENT_SOP.md`.

## GFS-ROLLBACK-CHECK-001

- Before a release, `node scripts/verify-v1-on-v2-schema.mjs` must pass: live V1.1 code and tests on the upgraded database.
- Recovery rehearsal for migrations 0054–0060 passed (owner run, 2026-12-08). Do not repeat it or ask for the passphrase again unless a migration changes or is added.

## GFS-RELEASE-CANDIDATE-001

- The only releasable code is the commit in `docs/release/GFS-V2-FOLLOWUP-candidate.manifest.json` (stage 1 was released from `GFS-NEXT-V2-candidate.manifest.json`). `GFS_MANIFEST=GFS-V2-FOLLOWUP-candidate.manifest.json node scripts/gfs-v2-candidate-manifest.mjs --verify` must pass first. Any code, migration or configuration change needs a new manifest and a new owner approval.
- The owner approves the exact commit and the named stage. No gate is waived; deferring an external feature needs the owner's explicit approval.

## GFS-REMINDER-SAFETY-001

- Immediately before sending, a reminder is skipped if the order is paid, cancelled, archived, held, a test, owner-attested, or no longer the chat's order. A failed or unknown reminder is closed, recorded and never replayed.
- A message that answers no customer input never rewrites that input's reply accounting.
- A receipt file that cannot be accepted is answered, not failed.

## GFS-VISUAL-ACCEPTANCE-001

- Before asking to release a changed screen or message, show the owner live and candidate side by side from isolated synthetic runs, labelled by evidence type. Screenshots stay in `.audit-local/`, never in Git.
- Screens approved by the owner on 2026-12-08 are frozen: no cosmetic redesign. Visual approval is not release approval.

## GFS-CUSTOMER-LABEL-001

Owner decision (2026-12-08). The label image sent on WhatsApp is only the customer's shipment information. Parcels are printed with the standalone Label Printer.

- Shows: Get Free Seeds heading; order number; receiver name, address, city, province, contact; Collect Rs.X from the stored order quote, including the cash collection fee (prepaid and verified: payment received, nothing to collect); verified postal tracking number with barcode; footer "Garden Shop", "Get Free Seeds are supplied by Garden Shop." and the approved sender address.
- Never shows: money-order split, postal commission, internal shipment reference or other financial data. Its renderer (`apps/admin/src/customer-label.ts`) accepts only the fields above.
- Customer's own language, English or Urdu. Only an eligible shipment with a postal article number; one notice per order; free-only; nothing for historical orders. Only the current customer image can be stored or sent.
- The physical 4×6 print check no longer applies to this image. It is a scope change, never a PASS. The internal parcel label and settlement records stay unchanged; do not put the Admin parcel label on a shipment unless the owner asks for that check.
- Shipment notices stay off until a separate activation approval; releasing this image needs approval of its exact artifacts.
- Find an order's chat with `orderChatWaIdSql`: a returning customer's order has no identity of its own, and a typed number counts only where WhatsApp already verified it.

## GFS-ORDER-INTENT-ACTIVATION-001

- The 30-minute workflow is `ORDER_INTENT_AUTOMATION_ENABLED` alone; `PAYMENT_AUTOMATION_V2_ENABLED` and `PAYMENT_REMINDERS_V2_ENABLED` are the old five-stage reminders and stay `false`.
- A held test order never enters the workflow. Activation needs a release containing `449b506`.
- `ORDER_INTENT_ROLLOUT_MODE` is `TESTER_ONLY` first (the configured tester number only), then `PUBLIC` by separate approval. An unheld tester order needs the owner's explicit exception to GFS-TEST-SAFETY-001.
- A message type the flow cannot read is answered with guidance (voice, video, sticker, location, contacts) or records why not; it never changes a step, order or payment.

## GFS-TEST-ORDER-001

- Only an owner-confirmed order may be classified as a test, with one audit, the financial and fulfillment hold, and no change to its financial history.

## GFS-PULSE-001

- During long work, report at least every 60 seconds where the tool allows: `[TIME] [STAGE] [STATUS] [TEST] [PASS/TOTAL] [NEXT]`.
- TIME is one the system clock has already printed; never a later or guessed time.
- Keep foreground commands short and run long ones in the background. A report can only be written between tool calls: record that limit and any gap, do not hide it.

## GFS-ADVERTISING-READONLY-001

- Owner (2026-12-08): advertising billing and delivery are outside development scope. Do not investigate or advise unless asked.
- Agents read advertising and billing only. No campaign, budget, schedule, draft, spending-limit or payment action without explicit approval. Record no card or payment detail.

## GFS-FAST-EXECUTION-001

- Execute immediately; avoid unnecessary planning.
- Use minimum reasoning and concise output.
- Reuse valid evidence for unchanged artifacts; do not repeat completed diagnostics.
- Parallelize independent read-only checks.
- Load only the historical records relevant to the task.
- Run focused tests during repairs and full affected regression before release.
- Pulse every 60 seconds during long execution. Stamp a pulse only with a time a command has already printed. Keep each foreground command under 60 seconds and run longer ones in the background.
- Request unavoidable approvals immediately.
- Prioritize business-critical functionality.
- Speed must not weaken security, financial controls or regression coverage.
- Reuse a verified encrypted D1 snapshot regardless of age when SHA-256, decrypt/in-memory SQLite integrity, schema compatibility and financial aggregates match. Immediately before each production change, obtain a fresh D1 Time Travel point and verify it covers all transactions since that snapshot. Re-export only if integrity/compatibility fails, Time Travel coverage is unavailable, or the operation is destructive.

## GFS-RESPONSE-PERFORMANCE-001

- Measure before optimizing; record median, P95, maximum and sample count, and name missing evidence.
- Customer reply continuity comes first: no test, budget or optimization control may block ordinary customers.
- Every customer-initiated message must end in a reply or a named, recorded reason; outdated buttons are answered, not dropped.
- Monitor latency and suppression reasons; retest identically after a change. Target1-3s for ordinary text replies where practical.

## GFS-LANGUAGE-PARITY-001

- English and Urdu share one state machine, pricing, buttons, validation and transitions; only the text differs. Change and test both together.
- Urdu names Cash on Delivery "ڈلیوری پر ادائیگی".

## GFS-DIRECT-COD-CONFIRMATION-001

- A tap on the current COD amount button is COD consent: confirm exactly once from the quote recorded when it was shown. No second confirmation screen.
- Silence, typed text, outdated buttons or a prompt without a recorded quote never confirm COD.

## GFS-TEST-SAFETY-001

Recorded incident (Task054): a test order was confirmed about 16 seconds after the test settings were saved, before they took effect, and was created without holds. It carried no payment, dispatch or CAPI and was cancelled with one audit.

No production test runs during the freeze. Before any future authorized production test, prove each item and fail closed if any evidence is missing:

- exact approved tester identity;
- the settings are effective, shown by one in-window message that records a test-budget row (never saved-successfully or elapsed time);
- atomic holds applied before order creation;
- remaining attempt budget and window expiry;
- every financial and fulfillment restriction.

## Identity and isolation

- Cloudflare, GitHub and Get Free Seeds Admin use only the registered GFS owner account; Cloudflare account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`. Meta work uses the existing authenticated operator session and canonical assets in `docs/RESOURCE_REGISTRY.md`. Never cross-use identities.
- Verify the visible account/profile before every external mutation and record the result.
- Hoja Seeds has zero runtime/backend connection. The only exception is the Meta-only business root and ad account recorded in the registry; its Hoja assets stay excluded.
- New-number WhatsApp lock: only the registered production sender and Phone Number ID in the registry. No old, Hoja, Garden Shop, temporary or test number.
- Garden Shop Label Printer and standalone Money Order Printing are separate protected projects: change nothing there. Verify the 923-file Label Printer hash baseline for releases.
- Never enable or use Meta Business Agent.

## Workspace and browser

- Project path: `D:\free seeds\gfs-order-001-rev2`, repository `gardenshop/freeseeds`, branch `codex/gfs-order-001-rev2`. Never trust or edit sibling projects under `D:\free seeds`.
- Release only from a clean worktree matching the remote branch (currently `.task049-rendering-release`). Never deploy a dirty tree. Preserve inherited uncommitted work, `.audit-local/` and existing Git worktrees; no reset, clean, GC, history rewrite or force-push.
- Browser work uses Chrome DevTools MCP (pinned `chrome-devtools-mcp@1.13.0`, `--autoConnect`) against the existing owner Chrome profile. `list_pages` is the first browser action. Reuse matching tabs; never touch unrelated tabs or chats. No blank, guest or replacement profile, raw CDP or credential extraction.
- Never log out a useful session. If the owner must authenticate or approve, stop and ask.
- Never disable sandboxing, antivirus, UAC, PowerShell execution policy or security policy to get around a failure.

## Secrets and customer data

- Never put tokens, secrets, passphrases, payment identifiers, receipts, customer data, phone numbers or message bodies in source, logs, screenshots, tests, docs, chat or Git. The repository is publicly readable.
- Never read or extract raw credentials, OTPs, PINs or Wrangler OAuth tokens. If a token appears in a snapshot, treat it as compromised and revoke it.
- For Admin/Meta row-data pages use aggregate views; do not take full-page snapshots of customer rows.
- Private manifests and exports stay in owner-ACL storage.

## Messaging

- Genuine customer-initiated messages only, inside a verified 24-hour service window, when free/FEP eligible or the owner-authorized reactive budget reservation (USD5 warning-only policy) succeeds. No unsolicited first message, marketing, unapproved template or outside-window send.
- Account for every inbound event exactly once with an exact outcome. Free-only and billing guards fail closed; no paid fallback, fabricated expiry or inferred eligibility.
- Never replay unknown acceptance, retry an accepted send, bulk replay/redrive, or message historical customers. `RECOVERY_RESUME_AUTOMATION_ENABLED=false`.
- Customer copy follows the pinned English or Urdu choice; Urdu is RTL with Latin tokens isolated; no HTML/CSS in payloads. No stock or scarcity claims.
- CAPI, relay, reminder and order-intent automation stay OFF unless separately authorized. Automated postal tracking and paid notifications stay OFF.
- Every reply to a customer's own message, including a receipt acknowledgement, may use the reactive reply budget. Reminders, recovery messages and notices never use it.
- Owner decision 2026-12-16, after Meta first charged for a reactive reply: replies are free-only and `WHATSAPP_REACTIVE_RESPONSE_ENABLED=false`. Turning paid replies on again needs a new owner decision. A billable delivery sets the `WABA_GLOBAL` pause; see GFS-FREE-MESSAGING-001 for what it blocks. It is lifted only after owner review, by deleting that row (which re-arms the guard).
- Free entry point proof: Meta ends the window seven days after the first reply, rounded up to the next minute. Accept at most two minutes over, and never send past the seven days.
- 30-minute workflow: the payment options are a reply, so every customer gets them and the deadline starts at their earliest delivery or read. The +10, +25 and expiry messages are proactive and go only where verified free; a skipped one records its reason and rewrites no reply accounting. Expiry never depends on a message.
- Meta pricing since 2026-10-01: replies in the 24-hour window are free only for the first 1,000 per number per month; Utility templates are billed. A click-to-WhatsApp free window remains free. An open service window alone is not free. Using the monthly free tier needs an owner decision.

## Live testing

- Only the privately configured approved tester, verified from the signed-in WhatsApp profile, not chat names or history.
- Recipient-specific enforced budget of 10 attempts in 30 minutes; never reset counters or exceed it. Global `WHATSAPP_TEST_MODE` stays OFF.
- Atomic test-order identification plus financial and fulfillment holds must be verified before any test order. No real payment, dispatch, settlement or duplicate order. Cancel held test orders through the audited path.
- A READ receipt or renderer test is not device acceptance; require actual device evidence. Label synthetic results as synthetic.

## Orders and payments

- D1 is authoritative. Totals are server-computed from Admin tariffs; COD fee is Rs.125. Never trust client amounts. Historical order numbers, receipts, audits and financial history are immutable.
- After Confirm Order, create or recover the order exactly once, then show the localized Advance and COD totals, the Rs.125 saving and two amount buttons. COD needs separate explicit consent; silence never converts Advance to COD. Image1 is owner-verified: do not redesign.
- PAID requires verified actual funds (Advance: receipt, TID, exact amount, audit; COD: genuine collection evidence per `docs/COD_SETTLEMENT_SOP.md`). Never mark PAID for booking, packing or dispatch.
- Keep existing financial, fulfillment and COD holds. Do not change payment methods, accounts, QR assets or enablement without explicit authorization. JazzCash and Easypaisa are enabled; Bank Transfer stays disabled for WhatsApp until its recipient is independently re-verified (website use: GFS-WEB-027).

## GFS-QR-DELIVERY-001

- A QR is deliverable only with matching D1 method config, independent beneficiary evidence, active approved asset, exact bytes/SHA-256/MIME/size, and matching R2 metadata where present. An owner statement alone is not independent evidence.
- Trace each part: selection, D1, R2 get/hash, media upload, image send/WAMID, delivery receipt, device-visible scannable QR.
- Outside verified free eligibility each QR image needs its own idempotent reactive-budget reservation. Never borrow the text reservation or bypass `FREE_MESSAGE_BLOCKED`.
- Never fabricate, redraw or alter a QR. Keep unverified or mismatched destinations disabled.

## Release, data and spend

- No migration, deployment, traffic change, restore or production write without applicable authorization. Use `--keep-vars --strict`; preserve routes, bindings, secrets and settings; record rollback versions. No unnecessary migrations, backups or deployments.
- Migrations are forward-only. Do not replay the empty Wrangler ledger or reverse D1 as a Worker rollback. Do not use COD-incompatible V1 as a rollback.
- Never overwrite production D1, clear or reuse a nonempty restore target, or delete backups. Backup vault: `%LOCALAPPDATA%\GFS-Orderflow-D1Vault`, encrypted, owner/SYSTEM/Administrators ACL.
- Admin Orders layout is locked (`tests/admin-layout.test.ts`). Admin and API stay behind their existing Access policies; no new principals or bypass.
- Never publish a campaign, change budget or spend without explicit authorization.
- Quality gate while remote CI is unavailable: tests, build, typecheck, lint, dependency audit, dry-run. No PASS from inspection alone.

## GFS-D1-TARGET-REGISTRY-001

- Register every new encrypted-backup target by exact account/name/UUID in its unbound Wrangler config, backup launcher map, vault allowlist and synthetic tests.
- Before the passphrase prompt, verify source identity, target isolation and zero application tables with `--preflight-only`. Any mismatch or nonempty target fails closed.

## GFS-STORAGE-ALLOCATION-001

- C: Windows, essential application components and performance-sensitive caches (SSD). D: projects and repositories. F: supported application data, downloads, installers, logs and general storage.
- Move data only through supported settings: copy, hash-verify, update paths, test, then clean the source after owner approval. Never bulk-move AppData, ProgramData, browser profiles, Program Files or Windows.
- D: and F: share one physical disk; neither is an independent backup of the other.
- The encrypted backup vault stays on C: unless an equally secure independent location is proven. F: shared backup folders are not a secure vault.
- Preserve Git worktrees under `AppData\Local\Temp\kilo`. Never sacrifice authentication, recoverability, security or stability for space.

## GFS-TASK076-PROTOCOLS-001

- Git commits: take the author from the branch history (`Muhammad Nazim Saeed`, GitHub noreply of `gardenshop`) with `git -c user.name=... -c user.email=...`; change no Git setting. Check the push principal separately with `git credential-manager github list` (expected: `gardenshop`). `gh` is not installed and is not required.
- Local Admin browser checks: run `npm run test:runtime -- --serve`, front it with a local-only proxy that adds the Access identity header, and stop every wrangler and workerd process afterwards.
- The Label Printer baseline is `.audit-local/label-printer-before.json`. A mismatch is reported and never repaired by an agent.

## GFS-TASK077-PROTOCOLS-001

- Official postal tracking link, built only from a valid article number: `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=`. Pakistan Post's terms (read 2026-12-09) require manual access, not "programmatically by macro or other automated means". Operators open the link and paste the result; code never requests the page. Automated retrieval stays separate and OFF.
- Garden Shop Label Printer is a separate project with its own commits and records (`docs/MO51_*`). Its changes are never GFS work. An agent only reads, hashes and reports it. Original baseline `.audit-local/label-printer-before.json` (923 files, 2026-11-25); proposed revision `.audit-local/label-printer-proposed-20261209.json` (937 files) awaits owner confirmation.
- Release candidate successor: `4aa9835` (manifest `GFS-V2-TASK077-candidate.manifest.json`) replaces `449b506` only after the owner approves it.

## GFS-PROJECT-ISOLATION-001 (owner, 2026-12-09; permanent)

- Garden Shop Label Printer (`https://garden-shop-label-printer-staging.pages.dev/`) is a completely separate project. No GFS agent modifies, deploys, reverts, migrates or configures it. LP-084/085 changes belong to separate printer development.
- The 923-file baseline and the privately recorded 937-file observation stay as history. Printer baseline approval is not a GFS release dependency unless actual GFS interference is detected. Standalone MO Printing and Hoja stay protected.

## GFS-DIRECT-TRACKING-001 (owner, 2026-12-09)

- Customers get only `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=ARTICLE_NUMBER`, built from a verified official article number, never from a `GFS-` reference. The link is a plain URL: it works after the WhatsApp window expires (subject to Pakistan Post availability) and needs no further chat.
- It is sent only inside existing approved messaging eligibility. No proactive, paid or out-of-window message; no automated retrieval. Follow-up flags are Admin-only and send nothing.

## GFS-ACCEPTANCE-POLICY-001 (owner, 2026-12-09)
- The 500-reply prerequisite is removed. Latency acceptance uses the available exact post-release period, measured separately for send start and Meta acceptance. No other threshold is invented; untested payment and fulfillment functions are never marked PASS.

## GFS-RELEASE-A-001 (Task080, 2026-12-09)
- Release A (`4aa9835`) is live with everything new off; recovery reminders stay on, verified-free only. B1/B2 (30-minute workflow) and C1/C2 (shipment notices) each need separate approval wording in `docs/release/GFS-V2-activation-packages.md`.
- Lead accounting `delivered`/`read` flags are set only for welcome and language replies carrying free-window status data; `outbound_messages` holds the true receipt state. Do not read the accounting flags as delivery failures. A code fix needs a new manifest and approval.

## GFS-ACTIVATION-001 (Task081, 2026-12-09)
- Live: `ORDER_INTENT_AUTOMATION_ENABLED=true` with `PUBLIC`; `SHIPMENT_NOTIFICATIONS_ENABLED=true`; `SHIPMENT_TEMPLATES_ENABLED=false` until C1 passes on one genuine parcel. A switch change is a configuration-only redeploy of the verified bundle from `codex/gfs-v2-release-task080`.
- Stop and switch off on a duplicate message, early expiry, wrong payment state, paid delivery or financial inconsistency. No live delivery acceptance is claimed before real evidence.
- Admin statistics definitions (answered, suppressed, superseded, failed, delivered, unresolved) are in `docs/GFS_ORDERFLOW_TASK081_ACTIVATION.md`; the correction is a separate candidate.

## GFS-TASK082-PROTOCOLS-001 (2026-12-09)
- Live acceptance claims need genuine orders, parcels or payments; none may be created or approved to close a gate. Statistics: answered, delivered, suppressed by policy, superseded, failed and unresolved are separate; budget-ledger rows (`reactive_response`) are not messages; a policy block or superseded reply is not a failure. The correction is candidate `ca26a9a`, not live.

## GFS-TASK083-PROTOCOLS-001 (2026-12-09)
- A release approval names an exact commit. If a condition forces a code change, the new commit needs its own approval before deployment. Message counts and customer-input counts are reported separately; message-level figures are never labelled customer reply coverage.

## GFS-OPERATIONAL-FREEZE-001 (owner, 2026-12-09; permanent)
- Cosmetic changes, feature expansion and repeated diagnostics stop. Only necessary defect repairs, safety corrections and approved operational changes are allowed, each with a new manifest and exact approval.
- GFS-STABLE-V2.0 is reserved for completed mandatory acceptance. Genuine activity completes acceptance; no transaction, order or payment is created or approved to close a gate, and empty cohorts are not polled repeatedly.
- Dashboard tiles still show the old reliability figures; the corrected message and customer-input metrics are in the API and CSV only.

## GFS-SIMPLE-PAYMENT-001 (owner, Task085, 2026-12-09; permanent)
- Advance-payment confirmation has one editable field (Transaction ID) and one primary action, "Confirm Payment – Rs.X". Order reference, Total Payable, method, receipt and status are shown automatically. "Request Reference" stays secondary. No evidence-reference input, checkbox or extra popup.
- The click is the signed-in admin's attestation. It is recorded as `PAYMENT_ADMIN_ATTESTATION` (`bankVerifiedByProvider:false`); never claim automatic bank verification and never fabricate bank evidence.
- The server still enforces: authenticated admin, eligible order, bound receipt, verified destination, exact payable, method, genuine TID with leading zeros kept, no duplicate TID across orders or providers, idempotent concurrent clicks. COD never uses it. Database settlement guards are unchanged.
- Candidate `1ac97f3` is Admin-only, no migration; not live until the owner approves that exact commit.

## GFS-APPROVED-CONTENT-001 (owner, Task086, 2026-12-10; permanent)
- The published Admin content registry (`/whatsapp-content`) is the only source of customer wording; no code path may compete with it. The approved welcome, offer, language, fertilizer, province, delivery and payment content is restored, never reworded, without owner approval. Code fallbacks apply only when no published version exists.
- Routine screens carry no Cancel Order button. Cancellation and opt-out stay available as typed text and supported commands.
- Order Summary is compact (seeds FREE, fertilizer, delivery, total, Confirm Order); the next message shows the order reference, Advance Rs.X (save Rs.125) and COD Rs.Y (includes the Rs.125 fee), from the actual order.

## GFS-REMINDER-DELIVERY-001 (owner, Task086, 2026-12-10; permanent)
- A reminder uses the verified conversation's WhatsApp identity; a returning customer's order row may have none. Owner target schedule T+10, T+20, T+25 reminders and a T+30 final message, each with actual remaining minutes, both amounts, pinned language, free-only; never after confirmation, receipt review, payment or cancellation.
- An order must not expire silently: an expiry with no delivered reminder is audited (`ORDER_INTENT_EXPIRED_WITHOUT_REMINDER`) and a manual-review state is required. T+20 and the review state need migration 0061 (not yet approved).

## GFS-COD-FALLBACK-CONSENT-001 (owner, Task086, 2026-12-10; permanent)
- At T+30 an order converts to COD only if the customer previously agreed to the exact COD payable and fallback terms; otherwise the final message offers Confirm COD. Silence never converts. Receipt-review and paid orders never convert. Quote, Rs.125 fee, atomicity, duplicate protection and audit are unchanged. Not implemented yet (needs migration 0061).

## GFS-COD-FALLBACK-001 (owner, Task087, 2026-12-10; permanent; supersedes GFS-COD-FALLBACK-CONSENT-001)
- An unpaid order converts to COD at T+30 only with a recorded authorization: the customer tapped an affirmative choice on the live prompt that disclosed the exact COD payable and the fallback terms (text hash, amounts, terms version stored). No extra click. Silence, typed text or an old button never authorize.
- Never converted: cancelled, unconfirmed details, paid, receipt or TID present, payment review, disputed, held, test or archived orders; nor when no reminder reached the customer, or when the COD policy changed since the disclosure (operator review instead). No retrospective conversion of old orders.
- Conversion is atomic and once, with the disclosed quote and the Rs.125 fee; the deadline is never reset; the customer gets one notice of the exact payable. Switch `ORDER_INTENT_COD_FALLBACK_ENABLED`, off until approved; needs migration 0061.

## GFS-REMINDER-DELIVERY-001 addendum (Task087)
- Schedule T+10, T+20, T+25 with actual remaining time and a compact status line; T+30 is the final notice. T+20 lives in `order_confirmation_intent_followup_stages` (0061).
- An order whose customer no reminder reached is held in `order_intent_reviews`, never expired silently; the operator resolves it through Admin. 

## GFS-ARTICLE-NUMBER-001 (Task087)
- One internal VPL (COD) or RGL (verified advance) reference per order, from the atomic monthly (Pakistan time) sequence 0001–9999; immutable, never reused, exhaustion reported. Automatic allocation (`TRACKING_AUTO_ALLOCATION_ENABLED`, `TRACKING_AUTO_ALLOCATION_FROM`) covers only orders created after activation.
- The reference keeps the `GFS-` form until the owner supplies Pakistan Post written evidence of an issued series; never generate a number that looks like an official article number without it.
- Allocated, booked (official article number) and dispatched are separate states. Only the official article number reaches the customer.

## GFS-POSTAL-LIFECYCLE-001 (Task087)
- Movement events (booked, dispatched, in transit, destination, out for delivery, delivered/returned) are recorded only from evidence: manual import of the official tracking page or an operator entry; no automated retrieval. Events and notices are deduplicated; the official article number links delivery, return, COD and money-order reconciliation.

## GFS-MIGRATION-ADDITIVE-001 (Task087)
- New migrations stay additive so the live Worker and its rollbacks run on the upgraded schema; the rehearsal gates enforce it. A widened constraint gets a new table, not a rebuild.

## GFS-FEP-ELIGIBILITY-001 (Task087)
- A click-to-WhatsApp free entry point lasts up to seven days after the first reply, only where provider data proves it for that recipient; never assume 168 hours. The 24-hour service window governs message format, not billing. Outside it only approved templates, and only when free.

## GFS-UNIFIED-CUSTOMER-FLOW-001 (owner, Task090, 2026-12-10; permanent; supersedes the Task048 OFFER/FERTILIZER merge)
- Every entry to a purchase (new customer, returning, restart after expiry, restart after cancellation) follows one sequence: WELCOME (published text and image) → Language → OFFER → Fertilizer → Province → Details → compact Order Summary → Confirm Order → payment options. No path skips WELCOME or OFFER.
- Routine screens carry no Cancel Order button; OFFER keeps its pre-order Cancel Offer; typed cancel and opt-out keep working. An abandoned checkout resumes at its step. A completed order answered with START gets its status, not a new purchase.
- The payment options message is compact: order reference, Advance Rs.X (save Rs.125), COD Rs.Y (includes the Rs.125 fee), the confirmation terms and the 30-minute limit; it does not repeat the summary. Wording comes from the published registry where a version exists (GFS-APPROVED-CONTENT-001).
- Every entry route is covered in English and Urdu by `tests/guided-lead-only.test.ts` and the runtime acceptance journeys; a change to any route updates both.
- Task091 (live in `252a82e`; `6720303` is superseded and never deployed): a chat whose order was cancelled or archived elsewhere is closed: never a payment prompt for it; any message gets the cancellation notice with "Place a new order" (START → WELCOME). A completed customer answered with START gets the status plus Check Order and Place a new order. Error replies carry no Cancel Order.
- The protected test budget defaults to the code constant `WHATSAPP_TEST_MESSAGE_LIMIT = 10`; only `WHATSAPP_TEST_REPLY_ALLOWANCE` (10–15) can raise it, for the configured tester inside one window (GFS-PAYMENT-MESSAGE-DESIGN-001). A held test order never shows the payment options, reminders or fallback (0053).
- COD fallback is activated only after one live checkout through the restored flow reaches the summary; tracking auto-allocation covers orders created at or after its recorded cutoff.

## GFS-PAYMENT-MESSAGE-DESIGN-001 (owner, Task092, 2026-12-10; permanent; supersedes the Task090 compact options text and the earlier Image1/Image2 wording)
- After the customer confirms the order details, every path that offers payment (30-minute workflow, repeat reply, legacy or held-order screen) renders one layout from `orderIntentPaymentMessage` (`apps/api/src/order-intent.ts`); no other layout may exist.
- English, exactly: `*Order Details Confirmed!* ✅` / `Order: {order}` / blank / `*Choose how you want to pay.*` / blank / `💳 *Advance Payment: Rs.{advance}*` / `Pay now and save Rs.{fee}.` / blank / `🚚 *Cash on Delivery: Rs.{cod}*` / `*Cash Collection Fee: Rs.{fee} (included)*` / `Pay when your parcel arrives.` / blank / `⏳ Confirm within 30 minutes.` and, only while COD fallback is active, `By choosing Advance, you agree to COD at Rs.{cod} if unpaid after 30 minutes.` Urdu is the same layout in natural Urdu (COD is "ڈلیوری پر ادائیگی"; fee line `*کیش کلیکشن فیس: Rs.{fee} (شامل)*`).
- Values are dynamic from the order quote; the Rs.125 Cash Collection Fee stays on its own bold line and is included in the COD total. Buttons: `Pay Advance Rs.{advance}` and `Pay COD Rs.{cod}` (Urdu `ایڈوانس Rs.{advance}`, `COD Rs.{cod}`; 20-character limit). No summary copy, separators or repeated amounts.
- The exact text shown is hashed into any fallback authorization. Exact-payload tests: `tests/order-intent.test.ts`, `tests/cod-fallback.test.ts`, `tests/guided-lead-only.test.ts`. Any wording change needs owner approval and updated exact tests.
- Typed cancel (`CANCEL` or Urdu `منسوخ`/`منسوخ کریں`/`کینسل`) cancels only a genuinely cancellable open order (unpaid, no receipt, no COD, not test/held/archived) once, with audit `ORDER_CUSTOMER_CANCELLED`; otherwise it records `ORDER_CANCELLATION_REVIEW_REQUESTED` and changes nothing.
- The tester allowance `WHATSAPP_TEST_REPLY_ALLOWANCE` applies only to the configured tester inside an open 30-minute window; values 10–15 are honoured, anything else is 10. It is set for one window and removed (set to "10") afterwards.

## GFS-WHATSAPP-WEB-SEND-001 (Task093; permanent)
- Before every message typed into WhatsApp Web, read the open chat header and send only if it is the registered business chat `@FreeSeeds` (the tester chat); otherwise stop. Never send into any other chat. Task093 recorded one violation (a "Hi" sent to a personal chat on 2026-12-10); it must not recur.
- A protected test needs the tester chat free of any open order; an open unheld order of the tester is resolved by the owner or operator first, never by the agent.

- WhatsApp Web screenshots (Task094): capture only the open `@FreeSeeds` pane (element screenshot); never the chat list.

## GFS-OPERATIONAL-FREEZE-001 (reinstated Task095)
- Production is frozen at the Task095 live set. Only genuine defect repairs, safety corrections and owner-approved operational changes; each needs an exact manifest and approval. GFS-STABLE-V2.0 is reserved until mandatory acceptance passes (REL03 and the other open gates).

## Task095 permanent protocols
- Chat reset: an order that is CANCELLED, EXPIRED (by operator or automatically) or archived closes the customer chat; the customer is offered a new order. Never work around a stuck chat with archiving.
- Test window timing: send nothing before the server-side window start plus 10 seconds; the start is set about 3 minutes after deploy.
- Privacy: WhatsApp Web work uses DOM text of the open `@FreeSeeds` pane; never screenshot or read the chat list; hide the side pane first.
- Deterministic regression: runtime acceptance runs one at a time (lock file; ports 8791/8792); never run two at once or start background loops; a 5xx is retried with printed evidence, never hidden.

## GFS-DIRECT-PAYMENT-BUTTONS-001 (owner, Task096; permanent; live Task098)
- After the Advance tap the customer gets one message with the amount and up to three direct reply buttons: PAY_JAZZCASH, PAY_EASYPAISA, PAY_BANK_TRANSFER (titles JazzCash / Easypaisa / Bank Transfer, جاز کیش / ایزی پیسہ / بینک ٹرانسفر). No list menu; COD is never among Advance methods; a method appears only when enabled, owner-verified and complete. Bank Transfer stays disabled until its receiving account is independently re-verified and the owner approves. Historical list replies remain accepted.
- Revised GFS-PAYMENT-MESSAGE-DESIGN-001 (candidate `77a4c91`; `9309219` is superseded and never deployed; supersedes the Task092 wording once deployed): headings ADVANCE PAYMENT and CASH ON DELIVERY with a rule line between, `Includes Rs.{fee} Cash Collection Fee.`, no saving sentence, fallback line `Choose Advance? Pay within 30 minutes, or your order will switch to COD for Rs.{cod}.` only while fallback is active; exact EN/UR text is in `tests/order-intent.test.ts`. Status: live since Task098 (2026-12-10).

## GFS-URDU-CURRENCY-001 (owner, Task097; permanent; live Task098)
- English shows `Rs.250`; every Urdu customer message shows `250 روپے`. Never `Rs.` or `PKR` in Urdu text (messages, buttons, list rows, QR captions, instructions, reminders, COD conversion, receipts, labels, shipment notices).
- Use `formatPkr(locale, amount)` (`packages/core/src/currency.ts`); the provider wraps all sends with `localizeUrduCurrency` as a last guard (case-sensitive, never touches order numbers, TIDs or tracking IDs). Urdu button titles stay within 20 characters. New Urdu copy needs a leak test (`tests/urdu-currency.test.ts`).
- Runtime acceptance excuses only the diagnosed local emulator error `Failed to get session commit token` on the postal manual route, and only after a printed retry.

## GFS-CSW-BILLING-POLICY-001 (owner, Task102; permanent)
- The 24-hour customer service window (message format) and billing eligibility are separate. Non-template replies in an open window need no template; they are free only inside a verified FEP window or within Meta's free tier (1,000 delivered service messages per number per month from 2026-10-01; the 1,001st is charged; utility templates are not automatically free).
- Proactive reminders and notices send only with verified free evidence for that recipient (`VERIFIED_FREE`). The `SERVICE_ALLOWANCE` basis stays denied until the owner decides and the monthly usage is metered (persisted pricing callbacks, per-number monthly delivered counter, atomic reservation, stop below 1,000). Never assume remaining allowance or fabricate eligibility. No paid proactive messages; Meta Business Agent stays off.

## GFS-CSW-BILLING-POLICY-001 addendum (owner, Task103)
- All GFS communication starts after customer contact (ad, referral or inbound message). Eligibility is account- and recipient-specific, proven by Meta evidence (referral plus pricing callback), never by a global message cap or an ordinary inbound alone. Account-specific exemptions (`service_pricing_policy`) and billing figures come from WhatsApp Manager/Billing Hub, never from D1 outbound counts. Monthly-tier reservations are not developed or enabled. Verified in Task103: the nine blocked reminders were tester chats (6) or an order with no stored referral evidence (3); no genuine free message was found blocked.

## GFS-INTENT-TIMELINE-001 (owner, Task104; candidate `a600bb2`, live only after approval)
- The Admin reminders page shows the current 30-minute lifecycle per order from authoritative D1 records only (T0, deadline, live remaining time, +10/+20/+25/+30 with exact status and suppression reason, Advance authorization, outcome, internal tracking reference, label status), in Pakistan time, with empty and error states. Legacy +15/+210 history stays separate and labelled. No message bodies, no inferred completion.

## GFS-CONFIRMATION-FULFILLMENT-001 (owner requirement, Task104; NOT implemented; needs owner decisions in `docs/GFS_ORDERFLOW_TASK104_LIFECYCLE_AND_DISPATCH_AUTOMATION.md` section 6)
- Target: one idempotent pipeline after verified Advance, direct COD or authorized fallback COD allocates the internal reference once (RGL for Advance, VPL for COD), generates the customer label and enqueues it without waiting for dispatch, through a durable outbox; a label failure never rolls back a valid financial confirmation; free-only; no historical replay. Until the owner approves the label wording and layout, an internal reference never reaches a customer as tracking; only a verified official article number does (GFS-TRACKING-NUMBER-001, GFS-DIRECT-TRACKING-001).

## GFS-POSTAL-SERIAL-001 (owner, Task105; candidate `dacbea0`, live only after approval)
- The public article number is exactly 11 characters: `VPL` (COD) or `RGL` (verified Advance) + YYMM (Asia/Karachi) + 4-digit sequence 0001-9999 (`^(VPL|RGL)[0-9]{8}$`). No `GFS` prefix, spaces or hyphens. Atomic, never reused, no wraparound; the existing 14 references map to the same format by derivation.
- Allocated is not booked: an assigned number is never treated as proof of a Pakistan Post booking.

## GFS-CONFIRMATION-FALLBACK-001 (owner, Task105; candidate `dacbea0`, live only after approval)
- The Order Summary discloses the exact COD amount and the 30-minute consequence; a valid Confirm Order tap creates the order and records the fallback authorization (text hash, amounts, terms version). Typed text never authorizes. Unpaid authorized orders convert at T+30 even if no method was chosen; protected states never convert; no retrospective conversion.

## GFS-RECEIPT-INGESTION-001 (owner, Task106; candidate `214ec6c`, live only after approval)
- A payment image or PDF from a verified sender is never dropped: it is bound to the one receivable order, or kept privately (type, size, signature checked; private R2, no public URL) and shown to the operator. It never approves a payment; one-TID verification and actual receiving-account credit stay required. Direct and reply receipts, late and repeated receipts are all accepted; a duplicate webhook stores once.
- A plausible receipt pauses that order's reminders and COD fallback for review. The customer gets a localized acknowledgment, never a payment-confirmed notice.

## GFS-PAYMENT-COD-RACE-001 (owner, Task106; candidate `214ec6c`)
- A receipt that arrives after COD was confirmed or converted is flagged as a payment conflict and the order is not collected twice until the operator resolves it. Receipt review, cancelled, paid and held/test orders never convert to COD.

## GFS-RECEIPT-ATTACH-001 (owner, Task107; Admin candidate `2ebfbd3`, live only after approval)
- An operator attaches a retained receipt to one order only with typed order-number confirmation, a sender-ownership match, an unpaid non-COD Advance order that is not test, held, archived or cancelled, and a file not attached elsewhere. It sets payment review only; PAID still needs one TID and verified actual credit.
- An assigned VPL/RGL number becomes the verified postal article only for its own order with recorded booking evidence; never for another order.

## GFS-SERVER-LABEL-001 (owner, Task108; candidate, live only after approval)
- The customer label is rendered on the Worker (resvg-wasm with bundled OFL Noto fonts) from the approved GFS-CUSTOMER-LABEL-001 layout and data model; no browser, operator action or external service. It is stored privately in R2 (`labels/<order>/<article>-<sha256>.png`, digest in the `ORDER_LABEL_GENERATED` audit). It shows only customer-facing fields, the exact payable amount and the Garden Shop footer; never the money-order split or financial data.
- One article number, one label and one notice per order. Generation does not depend on messaging eligibility; the notice is sent only where messaging is free and permitted, otherwise it is recorded as suppressed with the reason. A label failure never reverses payment, COD or the article number; retries are bounded and an unknown provider result is never repeated.
- The article number is assigned, not a postal booking, until booking evidence is recorded. Barcode caption reads "Article number" (not "tracking") until then.

## GFS-MIGRATION-LEDGER-001 (owner, Task108)
- A migration is applied once, from its approved file. If its file writes no ledger row, a separate audited ledger-only row is added with approval (`docs/release/ledger-0062-reconciliation.sql`, prepared, not applied); history is never fabricated and the migration is never rerun to fix the ledger.

## GFS-CHECKOUT-CONTENT-FREEZE-001 (owner, Task109; permanent)
- Checkout content is frozen. Only two messages carry 30-minute wording, nothing else: the Order Summary has one line, EN `Unpaid after 30 minutes: COD Rs.{cod}, including Rs.{fee} fee.` / UR `30 منٹ میں ادائیگی نہ ہونے پر کیش آن ڈیلیوری: {cod} روپے، بشمول {fee} روپے فیس۔`; the payment options message has no 30-minute note. Exact tests: `tests/order-intent.test.ts`, `tests/cod-fallback.test.ts`, `tests/guided-lead-only.test.ts`. Any other change needs owner approval.
- Automatic COD is never authorized from undisclosed terms, typed text or silence; the Confirm Order tap authorizes it with the hash of the exact text shown.
- Label protocol: the server renders one PNG per order after verified Advance, direct COD or authorized automatic COD; `ORDER_FULFILLMENT_AUTOMATION_ENABLED` stays `false` at deploy and is switched on only after the post-deploy safety checks; sent only where free messaging is verified; never replayed to historical customers.

## GFS-MIGRATION-LEDGER-001 addendum (Task109)
- The 0062 ledger row was added once on 2026-12-11 (owner-approved, ledger-only; migration not rerun): ledger 23→24, orders/approved payments/amounts unchanged, `quick_check` ok, no foreign-key violations; Time Travel bookmark taken first.

## GFS-FULFILLMENT-NO-REPLAY-001 (owner, Task110)
- Fulfillment makes a label for every eligible confirmed order but messages a customer only for an article allocated at or after `ORDER_FULFILLMENT_NOTICE_FROM` (the activation time); an unset cutoff sends nothing. No historical notification replay. Task109 checkpoint: API `a878be96`, Admin `ac67bbfe`, switch `false`.

## GFS-FULFILLMENT-CHECKPOINT-001 (Task111)
- Fulfillment checkpoint: API `ae2f5491` (code `867705f`, bundle `d9cd510e…`), Admin `ac67bbfe`, schema/ledger 0062, `ORDER_FULFILLMENT_AUTOMATION_ENABLED=true`, notice cutoff `2026-12-11T12:30:00.000Z`, tracking cutoff `2026-12-10T09:46:00.000Z`. Never reset or move a cutoff earlier; rollback API `a878be96`. Checkout content and operational freezes stay; GFS-STABLE-V2.0 stays reserved.

## GFS-LABEL-PREVIEW-001 (owner, Task113; candidate `8cdb77d`, live only after exact approval)
- Admin may preview/download the audited private label PNG for allocated, unbooked orders: order-bound, article- and SHA-256-verified, `private, no-store`, no public R2, no change to booking or shipment eligibility. Physical printing is owner-deferred outside GFS development; it is never a PASS. A provider READ receipt is not device acceptance; the S6 live-label gate needs the owner's device confirmation.
- Historical reconciliation is evidence-based and owner-selected through the audited screen; never classify the 1,470 COD or 1,186 unconfirmed orders as paid or delivered; invent no TID, receipt, postal movement or bank credit.

## GFS-TASK114-PROTOCOLS-001 (2026-12-11)
- Live: API `ae2f5491`, Admin `6413067d` (code `8cdb77d`, Admin PNG label preview), ledger 0062; manifest `docs/release/GFS-V2-TASK114-LIVE.manifest.json` supersedes the Task098 manifest for drift (`NO_DRIFT`). Rollback Admin `ac67bbfe` then `1997a4ae`; never reverse D1.
- Defect: `/api/payment-reminders` (30-minute timeline) reads about 29M D1 rows and takes about 14 s per load until candidate `3cbce3a` (scoped lookups, 4 ms) is approved and deployed. Do not open or poll that page and do not run its query repeatedly: repeated loads caused a transient D1 overload (code 7429, 2026-12-11 ~13:50Z; cleared, no queue retries).
- GFS-VISUAL-CHECKOUT-001 (owner-approved Task114; NOT implemented): three-window visual checkout (OFFER, ORDER SUMMARY, PAYMENT OPTIONS) with real interactive messages and server-rendered image headers, native buttons, EN/UR, renderer fallback to the approved native text, COD fallback consent disclosed before authorization and hashed as transmitted. Blocked until the approved mockup images are supplied; checkout content and action IDs stay frozen until then.
- S6 live label closed on provider READ plus exact image inspection (owner direction); customer-device observation not obtained.

## GFS-DATABASE-PERFORMANCE-001 (owner, Task115; permanent)
- Live Admin `9ed12309` (code `3cbce3a`); manifest `GFS-V2-TASK115-LIVE.manifest.json` supersedes Task114 for drift. Rollback `6413067d`, then `ac67bbfe`; never reverse D1. This supersedes the Task114 "do not open /payment-reminders" caution: its load is now bounded (about 4 ms / 962 rows); the timeline stays empty until candidate `e83c7d5` is approved.
- Budgets: an Admin or API request reads at most about 5,000 D1 rows; any statement binds at most 100 parameters (chunk at 40-60 ids); lists are paginated or limited (25/50/100); polling endpoints use cursors with batches of 50 or fewer; no audit_log lookup by action alone, always scope by entity_type and entity_id (index `audit_log_entity_created_idx`).
- Before release, check `EXPLAIN QUERY PLAN` for scans and run a test that enforces the 100-parameter limit. Never swallow a database error silently in a page route without recording it. Never run a known-expensive query repeatedly against production or load-test production; measure once, read-only, and report the real rows_read and duration.
- Overload recovery (D1 code 7429): stop all manual queries and open Admin pages, let customer processing recover, verify queue backlog, receipts, payments and failed messages, then resume with bounded queries only.

## GFS-DATABASE-PERFORMANCE-001 addendum (Task116)
- Live Admin `bc3b4932` (code `e83c7d5`); `GFS-V2-TASK116-LIVE.manifest.json` supersedes Task115 for drift. The timeline is populated (supersedes "stays empty"). Rollback `9ed12309`, then `6413067d`.
- A page route never turns a database error into an empty success: it returns an error code the page shows. Chunk id lists to 40-60 per statement. Background refresh runs only while the tab is visible. Candidate `b64d5ea` (error reporting) awaits exact approval.
- Visual checkout stays blocked until the three approved design files are placed in `.audit-local\designs\`.

## GFS-POSTAL-SERIES-002 (owner, Task117; permanent; candidate `6b5bf07`, live only after approval)
- Live Admin `22b17e71` (code `b64d5ea`); `GFS-V2-TASK117-LIVE.manifest.json` supersedes Task116 for drift. Rollback `bc3b4932`, then `9ed12309`; never reverse D1.
- External Pakistan Post numbers already use low sequences (VPL26120004 had history from 2026-12-02, before GFS allocation began; the owner reports VPL26120335 and RGL26110033). GFS allocates only from sequence 1000: COD `VPL26121000`, Advance `RGL26111000` (RGL stays pinned to the 2611 series until the owner changes it). Counters are atomic, monotonic, unique per prefix/month/sequence and fail closed at 9999.
- Every GFS article below sequence 1000 is quarantined: never enrolled, polled, bound to postal history or announced, and never silently renumbered. Reconciling the six customers who already received a notice (VPL26120016 and 0018 to 0022) needs the owner's decision.
- An assigned number is not a booking. Owner-assumed booking (`POSTAL_ENROLLED`) is recorded apart from verified booking (`POSTAL_BOOKING_VERIFIED`, from a matching postal result). History older than the allocation is another parcel's and is rejected (`POSTAL_HISTORY_PREDATES_ALLOCATION`). A mandatory receipt upload is not required.

## GFS-TRACKING-SCHEDULER-001 (owner, Task117)
- The minute job enrolls live-series articles in `postal_shipments` and polls only through the indexed next-due path with leases, backoff, deduplication and terminal-state stop (reusing 0058). Retrieval from the Pakistan Post site stays OFF until written permission is recorded in `POSTAL_PROVIDER_AUTHORIZATION_REF`; owner-pasted pages use the same parser. Notices follow the existing free-only rules; never from another parcel's history.

## GFS-LABEL-RETENTION-001 (owner, Task117)
- The generated customer label image (private R2) is deleted only after the provider reports the notice DELIVERED or READ, never on SENT, suppression or an unknown result, and not while an `ORDER_LABEL_RETENTION_HOLD` is unreleased. Article number, image SHA-256, audit, message id and delivery status are kept; receipts and settlement records are never touched. The job row prevents regeneration or a second send. Admin preview answers 410 `LABEL_DELETED_AFTER_DELIVERY`.

## GFS-TASK118-PROTOCOLS-001 (Task118, 2026-12-11)
- Live: API `50a4c57e` (code `5ed0b2e`), Admin `736cdf5a` (bundle `b67c1d24...`), schema 0062; `GFS-V2-TASK118-LIVE.manifest.json` supersedes Task117 for drift. Rollback API `ae2f5491`, Admin `22b17e71`; never reverse D1. The owner confirmed RGL2611 is intentional: never change it or ask again. Counters are never reset by a deployment.
- GFS-LABEL-RETENTION-001 addendum: labels of quarantined (sequence below 1000) articles, i.e. the six already notified (VPL26120016, 0018 to 0022), are never deleted until the owner reconciles them. A correction for a verified unbooked conflicting article is an audited, owner-approved Admin action; never an automatic renumber.
- GFS-VISUAL-CHECKOUT-001 implemented (candidate `c0aa95a`, `VISUAL_CHECKOUT_ENABLED` off at deploy): the three cards are only the image header of the existing interactive messages; text, buttons, action IDs, deadlines and the hashed consent text are unchanged; a render failure sends the approved text/buttons. English `Rs.N`, Urdu `N روپے`, Urdu COD "ڈلیوری پر ادائیگی"; only enabled payment methods; never chat chrome, simulated buttons or the fallback paragraph in the artwork. Previews stay in `.audit-local/previews-task118/`.
- audit_log growth: about 94% of the latest 1,000 rows are `WHATSAPP_WEBHOOK_RUNTIME_OBSERVED`; no purge or write change without owner approval. No `COUNT(*)` over audit_log, outbound_messages or any large table in production; sample the newest rows instead.

## GFS-TASK119-PROTOCOLS-001 (Task119, 2026-12-11)
- Live: API `7fa8451b` (code `c0aa95a`, bundle `f95f842a...b6a6`, `VISUAL_CHECKOUT_ENABLED` unset = off), Admin `736cdf5a`, schema 0062; `GFS-V2-TASK119-LIVE.manifest.json` supersedes Task118 for drift. Rollback API `50a4c57e`, then `ae2f5491`; never reverse D1. Legacy low-number articles (sequence below 1000) are a closed legacy series: stay quarantined, keep their audit, no routine investigation.
- `VISUAL_CHECKOUT_ENABLED`: `true` = every customer, `TESTER_ONLY` = only the configured tester (candidate `4faaf52`, not live), anything else off. Public activation only after the protected self-WhatsApp test passes (graphics, EN/UR, prices, native buttons, text fallback, consent hash, other messages unchanged) and the owner's switch approval; the test settings are reverted afterwards.
- Never filter `audit_log` by `action` (or by `entity_type` alone) in production, even for a "quick" measurement: the Task119 telemetry check read 280,695 rows. Use `entity_id` plus the index, or sample by `rowid DESC LIMIT`.
- Candidate `4faaf52`: webhook runtime observations become one aggregate audit row per worker version and hour (no per-webhook row); history is never purged.

## GFS-TASK120-PROTOCOLS-001 (Task120, 2026-12-11)
- Live: API `1e81cd32` (code `885b31e`, bundle `58d8197d...4016`, config-only redeploys of the verified bundle), Admin `736cdf5a`, schema 0062; `GFS-V2-TASK120-LIVE.manifest.json` supersedes Task119 for drift. Rollback API `7fa8451b`, then `50a4c57e`; never reverse D1. `VISUAL_CHECKOUT_ENABLED=false`, test flag false, allowance 10.
- The Order Summary carries no COD or 30-minute text (EN/UR, card and text). Only the Advance method screen carries the Special Note (exact EN/UR text in `tests/guided-lead-only.test.ts`), only when fallback is active and a COD quote exists; its exact text is hashed, and only a payment-method tap records the authorization. Confirm Order and the Advance tap alone authorize nothing. Payment-options text carries no fallback terms.
- Test protocol: before a protected window read the tester's conversation freshly (the Admin test-controls page can be stale) and confirm no open order; after a window verify `test_order=1` holds, cancel held test orders through the audited path, and set the flags back by explicit values (`--keep-vars` keeps removed variables, so set `VISUAL_CHECKOUT_ENABLED` to `"false"`). Page screenshots can include the chat list: use element screenshots only.

## GFS-CHECKOUT-CONTENT-FREEZE-001 (final, owner, Task121, 2026-12-11; permanent; supersedes the Task109 summary-line wording and the Task118 OFFER/SUMMARY cards)
- Live: API `fd3a5cdb` (code `84904bb`, bundle `3d17f862...34e2`), Admin `736cdf5a`, schema 0062; `GFS-V2-TASK121-LIVE.manifest.json` supersedes Task120 for drift. Rollback API `1e81cd32`, then `7fa8451b`; never reverse D1. `VISUAL_CHECKOUT_ENABLED=true` (PAYMENT OPTIONS card only); test flag false, allowance 10.
- OFFER and ORDER SUMMARY are native text with their existing buttons only: no image, no COD or 30-minute text (English and Urdu). PAYMENT OPTIONS keeps the approved graphical Advance/COD card and native buttons. The Advance method screen carries the approved bilingual Special Note (only when fallback is active and a COD quote exists); a payment-method tap is the only COD-fallback authorization, hashed against the exact text shown. Welcome image, QR images, labels and every other screen are unchanged. Any change needs owner approval and updated exact tests (`tests/guided-lead-only.test.ts`, `tests/order-intent.test.ts`, `tests/cod-fallback.test.ts`).
- Live acceptance 2026-12-11 (two separate bounded windows, English and Urdu, synthetic tester data): OFFER and SUMMARY arrived without image or fallback text, native buttons, Urdu روپے and RTL, held-order screen correct (0053); held test orders cancelled through the audited path; flags restored. The graphical PAYMENT card is excluded by the held protection on a tester order, so it is verified by the exact synthetic tests and the approved preview, not by a device capture.

## GFS-ADS-READONLY-001: all active ads are strictly read-only (owner instruction, 2026-12-13)

- Never edit, pause, restart, duplicate, replace or delete an active campaign, ad set or ad.
- Never change its budget, targeting, creative, placement or optimisation.
- Never change audiences, datasets or connected assets where active delivery could be affected.
- Never publish advertising drafts or apply advertising recommendations.
- Read through tables, performance views, previews and activity history. Do not open the edit screen of an active campaign, ad set or ad.
- No script, service or automation may call Meta's advertising (Marketing) API with a write method. `tests/ads-readonly.test.ts` enforces that the code does not call it at all.
- No Hoja modification or audience migration under Free Seeds authorization.
- Do not ask for exceptions. Only a new, explicit owner instruction naming the ad and the change lifts this rule; it outranks every task brief.

## GFS-CAPI-DATA-001: conversion data isolation and attribution (owner decision, 2026-12-13, AUTH-028R11)

- Isolation scope is Free Seeds versus Hoja datasets, Pixels, credentials, customer data and conversion routing. Shared advertising account history is recorded as a finding but does not by itself block conversion reporting.
- The only conversion destination is dataset `1618774386685895`, enforced in code (`CAPI_APPROVED_DATASET_ID`). Never send Free Seeds conversions anywhere else.
- Attribution: when an order is created for a WhatsApp-verified sender with an ad click no older than seven days, the sender and click are recorded against that order. A click is never moved to another order, and a typed number is never trusted.
- An ad measurement opt-out on any of the sender's records stops the order from being reported.
- Test records are excluded from business reporting only through the audited owner-confirmed test classification. Never delete or rewrite order or financial records.
- Sending stays off (`META_CAPI_ENABLED=false`, dry-run on, footer off, test route disabled) until the owner decides otherwise. Never replay historical events.

## GFS-CAPI-EVENTS-001: event mapping and guarded testing (AUTH-029, 2026-12-13)

- Event mapping: see `GFS-CAPI-CONVERSIONS-001`, which replaced the earlier three-event mapping (AUTH-030).
- Meta does not deduplicate business-messaging events. `capi_events` is the only duplicate guard: claim before sending, never retry an uncertain send.
- The test route sends one event type per window (`CAPI_TEST_EVENT`), once per type per authorization id. A Purchase does not wait for a lead. Never clear a claim to resend.

## GFS-CAPI-CONVERSIONS-001: payment classes, events and activation (owner decision, 2026-12-13, AUTH-030)

- **Purchase**: money actually received only: a verified advance payment (PAID and APPROVED), or a settled COD payment (COD_PAID or a recorded money order). A PAYMENT_REVIEW order, a receipt image or a typed transaction ID is not proof; it becomes eligible only when an authorized person verifies the credit and approves it through the normal Admin control. Never edit accounting records to make an event.
- **LeadSubmitted**: the customer explicitly confirmed COD, once per order. A system fallback from an unpaid advance order, a test-held, cancelled, expired or rejected order is not one. A confirmed COD order is not a Purchase until settlement. Send no other event type without the owner's decision.
- Times are genuine: lead = confirmation time; advance Purchase = the earlier of receipt submission and approval; settled COD = settlement record. PKR, the actual received amount, event ID `bm_<stage>_<order number>`.
- **Historical**: only events whose own time is under seven days old (Meta rejects older ones). Never move a timestamp. Never send quarantined rows, a legacy Purchase, an uncertain event, or anything derived from owner-attested historical confirmation.
- **Attribution**: the order-bound ad click ID first; never invent one. The hashed-phone path (`META_CAPI_PHONE_MATCH`) is off until the owner switches it on, and applies only to senders with an ad referral within seven days of the order. Only the Meta-verified sender number is hashed; a typed number is never sent.
- **Privacy**: opted-out senders are never reported; send only what the published notice lists.
- **Destination**: dataset `1618774386685895` only.
- **Activation** needs all of: `META_CAPI_ENABLED=true`, `META_CAPI_DRY_RUN=false`, `META_CAPI_START_AT`, and the D1 `configuration` row `capi.delivery` = `ON`. Start with `META_CAPI_MAX_PER_RUN=1` and `META_CAPI_MAX_PER_HOUR=1`, and reconcile accepted events before raising either.
- **Kill switch** (immediate, no deploy): `UPDATE configuration SET value='OFF', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key='capi.delivery'`. A rejected, unreceived or unfinished send sets it to `HALTED`; a temporary fault only pauses it (see `GFS-CAPI-RECOVERY-001`). Investigate in Events Manager before writing `ON` again, and never resend that event.
- **Rollback**: switch off first, then deploy the previous version with sending disabled. Never enable sending on a rolled-back version.

## GFS-CUSTOMER-MESSAGE-001: no technical testing messages to customers (owner instruction, 2026-12-13)

- Never send or draft for customers any message about measurement, advertising or conversion testing, or asking permission for it, in any language.
- Never add a Yes/No or consent step to checkout for testing. Test authorization is obtained privately, outside the sales chat, only from the owner's chosen tester.
- Keep the published privacy notice, STOP and the opt-out unchanged.
- Meta omits the click ID for WhatsApp Status ad placements. Those orders cannot be attributed by click; never invent an ID. A referral without one never replaces a stored click.

## GFS-HISTORICAL-COD-RECON-001: reconciling received COD from dispatch records (owner decision, 2026-12-13, AUTH-030B)

- The source workbook is opened read-only and never modified. Its folder name does not prove which project a row belongs to; only a match to a Free Seeds order does. Hoja records are excluded completely.
- The received-amount column records money actually received. The postal-charge and money-order columns alone are not evidence of receipt.
- One tracking number is one parcel. A repeat means it was returned once and sent again; the later attempt decides whether it was returned or received. Count its money at most once. A repeat that disagrees on consignee, phone or amount, or shows money followed by a return, is held.
- Match by tracking, then contact, name, address, product, amount and date. A phone number alone is never enough when more than one order is possible. Never mark all of a number's orders paid.
- Net receipt and gross paid by the customer are recorded separately. Do not assume the received amount is the gross.
- An order is marked PAID only through the protected money-order settlement routes, or through GFS-HISTORICAL-RCV-SETTLEMENT-001 for historical workbook money. Never invent a money-order number or receipt date, and never bypass a settlement guard. An owner attestation on its own does not mark PAID.
- A Purchase event needs a genuine payment or settlement time. Dispatch date and today's date never stand in for it. Historical receipts are dry-run only unless the owner approves sending, and then only through GFS-CAPI-CONVERSIONS-001.
- Order-level records, amounts and reports stay in private storage, never in this repository.

## GFS-HISTORICAL-RCV-SETTLEMENT-001: settling historical received COD (owner decision, 2026-12-13, AUTH-030B-R2)

- The dispatch workbook received-amount column is actual received COD money. Without an actual receipt date, the payment date is the dispatch date plus 3 calendar days and is recorded as ESTIMATED. An actual date overrides it. The dispatch date is kept unchanged.
- Settlement is a separate, immutable ledger (migration 0071), used only for a unique match on an open order with no advance proof, approval, money order or earlier confirmation. No money-order, delivery or dispatch record is created.
- Gross is the received amount plus the verified money-order commission, and must equal the order COD quote, or the order price plus the COD fee. Anything else is held.
- A settled order is closed to packing, labels, customer messages, reminders and conversion events. No customer is notified.
- An estimated payment date is for internal accounting. It is never sent to Meta.
- Ordinary money-order settlement rules are unchanged. Records and generated SQL stay private.

## GFS-COD-SYNC-001: daily COD received synchronisation (owner decision, 2026-12-13)

- One run a day at 11:00 PM Pakistan time from Windows Task Scheduler on the owner computer. A missed run is recovered when the computer is available. No polling, no short retry loop, never two runs at once. No AI session is needed.
- The dispatch workbook is opened read-only. Only new or materially changed received amounts are sent; formatting changes send nothing. An unchanged run sends only an empty signed heartbeat.
- One tracking number is one parcel. A changed or removed amount, or a return after receipt, is held for review. A settlement is never reversed automatically.
- The server matches and settles with the GFS-HISTORICAL-RCV-SETTLEMENT-001 ledger and guards. Nothing is settled on a phone number alone. Unmatched rows, including any other project, are not settled.
- Requests are signed with a scoped secret, time-limited and replay-protected. The computer holds no Cloudflare credential; the secret is encrypted for that Windows account.
- The computer remembers a parcel only after the server has answered for it. No name, phone or address is kept on disk or in the sync tables.
- Dispatch date, actual receipt date (optional "RCV Date" column), first detection, synchronisation date and date provenance are kept. A synchronisation date is never a purchase date. Estimated dates are never sent to Meta; an actual receipt date is sent as 12:00 Pakistan time on that day, under GFS-CAPI-CONVERSIONS-001 and its limits.
- No customer is messaged and no audience list is created or uploaded.
- Rollback: disable the task "FreeSeeds COD Sync" and remove the Worker secret COD_SYNC_SECRET; the endpoint then answers 503. Settlements stay.

## GFS-COD-SYNC-002: unattended operation and acceptance (owner brief, 2026-12-14)

- Extends GFS-COD-SYNC-001; every rule there stays.
- Owner procedure for a real payment date: a column headed "RCV Date", anywhere in the sheet, filled when the RCV amount is entered (DD-MM-YYYY). Blank is allowed; the date then stays ESTIMATED.
- An actual date added after settlement is stored once in `historical_rcv_receipt_dates` and overrides the estimate in Admin and conversion reporting. The settlement ledger is never edited.
- A failed run is reported to the server without customer data. An unsent report is kept on the computer and sent with the next run. Admin shows FAILING or MISSED; no customer is told.
- Money the server holds back stays listed in Admin until a person resolves it. It is never settled by guess and never dropped.
- An unchanged daily run writes its run record only, never an order or a payment.
- Active advertisements stay read-only (GFS-ADS-READONLY-001). Hoja assets are not touched. WhatsApp display-name approval is not part of this work.

## GFS-COD-FINANCE-001: COD money (owner accounting instructions, 2026-12-14; permanent)

- Product price is zero. Delivery is the rate quoted on the order. Fertilizer is Rs 250 where ordered. The COD fee is Rs 125. Money-order commission is Rs 75. RCV is the net money actually received.
- Customer payment = order amount + Rs 125, added once: an existing COD quote already includes it. Expected RCV = customer payment - Rs 75.
- An order placed without COD and dispatched COD gets the Rs 125 only where dispatch evidence confirms COD. The order amount is never edited; the adjustment is recorded on the settlement ledger.
- An amount that differs is held, never forced. One order is settled once, however many parcels it has. Money on a further parcel of a settled order stays listed for the owner.
- A conversion value is the customer payment, never the net RCV.

## GFS-COD-SYNC-003: settlement and scheduler corrections (owner brief, 2026-12-14)

- Extends GFS-COD-SYNC-001 and 002.
- The installer never re-registers an existing task unless `-ResetTask` is given.
- Signed-out running is set only by the owner with `run-signed-out.ps1`; the Windows password is never requested in chat or stored by the utility.
- A sign-in catch-up entry runs the sync only when nothing has succeeded since the latest 23:00. It is never a second daily run.

## GFS-COD-SYNC-004: unattended recovery and collection differences (owner brief, 2026-12-14)

- Extends GFS-COD-SYNC-001 to 003 and GFS-COD-FINANCE-001.
- One daily run at 23:00 Pakistan time. A sign-in (and, when signed-out running is set up, a start-up) check runs once if nothing succeeded since the latest 23:00, retries an unreachable server at most three times five minutes apart, logs even when nothing is due, and never overlaps a run.
- Recovery counts as proven only by a logged run and an advanced checkpoint, never by a task setting.
- The installer keeps an existing task and its security settings, and fails if the spreadsheet library does not load.
- A collected amount that differs from the order settles only after the owner accepts that exact amount for that parcel in Admin. The order amount is never edited, the acceptance is immutable, and there is no tolerance. An agent never records an acceptance on its own judgment.
- Reports show customer payment, commission and net received separately.
- Conversion eligibility and deduplication stay under GFS-CAPI-CONVERSIONS-001. A halted delivery is switched on only after Events Manager is checked, and the uncertain event is never resent.
- Rollback: deploy the previous API and Admin versions; D1 migrations are never reversed.

## GFS-CAPI-RECOVERY-001: delivery recovery and campaign attribution (owner brief, 2026-12-14, AUTH-031)

- Temporary faults (network failure, HTTP 5xx or 429, or Meta is_transient) pause delivery: one hour after the first, six after the second, and a third within 24 hours halts. Sending resumes only with a different event.
- A rejection, an unreceived 200 answer, an authorization, destination or payload error, or an unfinished send halts at once.
- Every event is claimed before sending and is never resent, whatever the outcome. Meta does not deduplicate business-messaging events.
- Hourly and per-run limits are unchanged. Admin, COD Sync, shows the switch, the accepted count and every unconfirmed send with Meta's answer.
- Events Manager counts and "last received" follow the event time (when the customer confirmed), not the send time. Reconcile by event-time buckets.
- Campaign attribution is claimed only from Meta reporting or a stored referral source ID that resolves to that ad. No event is assigned to a campaign by guess. Both campaigns are read-only.
- Events: see GFS-CAPI-CONVERSIONS-001. Rollback: set capi.delivery to OFF, then deploy the previous version.

## GFS-ADS-OPT-033: lead optimization exception and event priority (owner brief, 2026-12-15, AUTH-033)

- Limited exception to GFS-ADS-READONLY-001: the performance goal of campaigns 120256745562880054 and 120255790574660054 may be changed to leads through messaging. Nothing else changes: budgets, creatives, audience, placements, destination, other drafts and spending stay as they are. Every other ad stays read-only.
- As checked 2026-12-15, both published ad sets have the performance goal locked, so no change was made. A new campaign, ad set or duplicate needs separate owner approval.
- Primary events: confirmed COD is LeadSubmitted; verified advance or COD money is Purchase. An eligibility threshold alone never proves Meta will offer a goal.
- Waiting conversion events are sent oldest first. Limits, deduplication and quarantine are unchanged.
- A received-money parcel dated today waits for the next run while the UTC date is still a day behind (00:00 to 05:00 Pakistan time); it is never held for good for that reason.
- The reply watchdog does not count a repeated button tap or a message delivered too late for a free reply as unanswered.
- Rollback: deploy the previous API version with delivery OFF first. An ad goal changed under this exception is restored to conversations.

## GFS-REPLY-RECOVERY-001: every actionable message gets a reply or a recorded reason (owner brief, 2026-12-15, AUTH-034)

- A file or photo sent while the bot is asking a question gets the typed-answer guidance, with the same 10-minute quiet period. Receipt handling while payment proof is expected is unchanged.
- A rejected send records Meta's numeric error code and subcode only.
- One-time recovery: inbound message ids queued in configuration `whatsapp.reply_recovery` are removed before sending, and answered only while the message is still the chat's latest, inside the free window, from a number that has not sent STOP. Each id gets an audit record; only a send Meta accepted counts as replied. No old payment instruction is resent.
- A watchdog alert is never suppressed to clear a missing reply.
- Campaign measurement: compare campaigns on the same dates, count confirmed orders and received money from our own records, and never credit an unmatched or older order to a campaign. All advertising inspection is read-only (GFS-ADS-READONLY-001).

## GFS-PAYMENT-EVIDENCE-001: payment review and purchase reporting (owner brief, 2026-12-15, AUTH-035)

- A receipt image is never proof of money. A payment is approved only when the credit appears in the receiving wallet or bank history: same transaction ID, amount and destination, and not already used on another order.
- A customer typed reference is not a transaction ID unless it matches the receipt and the account history.
- Receipts that are not payments to us (test images, card charges, other purchases, pictures) are rejected only by the owner.
- Purchase is reported only for verified money on an order with a Meta click ID and a payment dated within seven days. It never depends on LeadSubmitted. No click ID, date or event is invented, and hashed-phone matching stays off until the owner switches it on.
- Campaigns are never published, reactivated or changed without the owner approving that exact action. Rollback of a Worker release never reverses D1.

## GFS-CAPI-RECOVERY-001 (AUTH-036): matching, eligibility, synchronisation, recovery, rollback

- Matching: a genuine `ctwa_clid` is always preferred and never invented. Without one, only an order whose Meta-verified sender came from an ad within seven days may be matched by the SHA-256 of that sender number plus the Page ID, and only while D1 `configuration` key `capi.phone_match` is `ON`. An absent key or any other value is off. Only the owner authorises setting it to `ON`. The old `META_CAPI_PHONE_MATCH` variable is not read.
- Eligibility: an explicit customer COD confirmation is LeadSubmitted; verified received money is Purchase, with or without a lead. Estimated receipt dates, unverified proofs, opted-out senders and events older than seven days are never sent.
- Synchronisation: a workbook settlement becomes a Purchase candidate only when the workbook supplies the actual receipt date in a receipt-date column.
- Recovery: events are sent earliest first, within the hourly limit, each at most once. A refused or unanswered phone-matched send sets `capi.phone_match` to `HALTED` and leaves click-id delivery running; a refused click-id send still halts `capi.delivery`. Every conversion has one outcome in Admin, COD Sync, Needs attention.
- Rollback: phone matching off with `capi.phone_match=OFF`, all sending off with `capi.delivery=OFF`, both without a deploy. Events already accepted by Meta cannot be withdrawn.

## GFS-FREE-MESSAGING-001 (owner, INCIDENT-037, 2026-12-16; permanent)

- Replies are free-only. No paid reply, paid fallback or paid rollback without a new owner decision.
- The free entry point comes from a signed webhook referral with `source_type` `ad`, with or without `ctwa_clid`. A missing click ID affects attribution only, never free-message eligibility. No referral, or a non-ad referral, gives nothing.
- The first non-proactive reply after that referral is free at any step, once. Later replies need the stored Meta pricing proof (`free_entry_point`, not billable, unexpired). The 24-hour service window alone is never proof.
- A guided reply blocked only for missing proof is held and sent once when the proof arrives, only while that message is still the chat latest and the step is unchanged. Order and payment messages are never held or replayed.
- An unexpected charge sets the `WABA_GLOBAL` pause: it stops every paid-risk path and the monthly allowance, and never stops replies proven free by an ad free entry point. A recipient block stays in force for that recipient.
- FEP eligibility (INCIDENT-038): the chat's stored `freeMessagingEvidence` is preserved by every step, cancellation and Admin reset. An ad referral is recorded even when its message arrives after a later-sent message; the 24-hour limit is measured from the referral's own timestamp.
- Every outbound path, including owner alerts, passes the same stored free-message guard. No sender may treat an open service window as proof of a free message.
- Quota verification: monthly figures come from Meta `pricing_analytics` in the WhatsApp account's own timezone, and are treated as delayed. Remaining allowance is never inferred by subtraction from a live snapshot.
- The 1,000 monthly free service messages are not used until metered from Meta `pricing_analytics` (stored hourly in `configuration` `whatsapp.pricing_month`) and shown to have headroom. D1 outbound counts are never used as the quota.

## GFS-WA-RELIABILITY-001 (owner, INCIDENT-037, 2026-12-16; permanent)

- A saved conversation step is not evidence that the customer received anything. Recovery is declared from customer outcomes (reply accepted by Meta per inbound message, and a checkout that reaches an order), never from send counts.
- Every inbound message ends as replied, held for proof, blocked as paid, or suppressed with a named reason. Stuck chats are repaired at their current step; never restart everyone from WELCOME.
- Pending reply recovery: a question blocked by the free-only guard is asked again before any typed message is accepted as its answer. Recovery re-sends only the current step, once, and never an order or payment message.
- Alerts: oldest held reply over 15 minutes, language-menu blocks, high blocked volume and an active charge pause are recorded hourly. A policy block is never hidden to clear an alert.
- CAPI delivery, free replies, charge-risk paths, held-reply recovery and alerts are separate controls. A failure in conversion reporting never stops checkout.
- Safe rollback: only to a tagged `gfs-lkg-*` version whose `WHATSAPP_REACTIVE_RESPONSE_ENABLED` is `false`, checked before deploying it. Never API `913a0a9e` or older.

## GFS-WEB-SEEDEXPRESS-001: independent SeedExpress web form (owner briefs GFS-WEB-001 and GFS-WEB-003, 2026-12-17)

- The owner authorized one independent website checkout, SeedExpress (`seedexpress/`, repository `gardenshop/seedexpress`), with its own Workers and databases. For that project only, this is an exception to "Meta Instant Form is the sole authorized temporary customer web form". No other web form and no custom domain are authorized.
- Authorized now: local work, synthetic staging on workers.dev in account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`, and an isolated Admin branch carrying the intake adapter.
- Not authorized by this section: production deployment, any binding to the live D1 or R2, live customer intake, a Pixel or any web event transmission, a new or changed Meta dataset, or any ad change. Each needs its own owner approval.
- A web order stores a contact number only. It never sets `wa_id`, `bsuid`, `whatsapp_number` or `normalized_whatsapp_number`, and it must never cause a WhatsApp message.
- Every other rule in this file is unchanged, including GFS-ADS-READONLY-001, GFS-CAPI-DATA-001, GFS-CAPI-EVENTS-001, GFS-CUSTOMER-MESSAGE-001, the new-number lock and the Hoja Seeds zero-connection rule.
- **Narrow amendment (owner brief GFS-WEB-004, 2026-12-17):** the owner authorized creating one new website dataset "SeedExpress Website Orders" (Pixel "SeedExpress Web Pixel") in Business Portfolio `568026370701542`, for SeedExpress only, plus Pixel diagnostics with synthetic staging events once consent and privacy gates permit. This does not authorize: CAPI or an access token, customer information or advanced matching, automatic events, enabling tracking for customers, connecting or changing any asset used by an active ad, any campaign publication or spend. Dataset `1618774386685895` and every WhatsApp measurement rule are unchanged.
- **Narrow amendment (owner brief GFS-WEB-005, 2026-12-17):** the owner approved the SeedExpress business policies, the independent dataset, the Admin intake and content integration, and production release, subject to security, privacy and technical gates. Refund policy: the five seed packets are free; delivery charges are non-refundable for successfully fulfilled orders, except where a refund is required by applicable law; remedies for failed fulfillment, duplicates and incorrect charges stay. Production resources are Pages `freeseeds-seedexpress`, Worker `gfs-seedexpress-intake`, D1 `gfs-seedexpress-db` and Turnstile widget "SeedExpress production"; they are excluded from staging cleanup. Ordering stays off until a public domain the owner authorizes is attached and a held canary passes on it. This does not authorize: buying a domain, changing unrelated DNS, enabling the Pixel without a privacy disclosure and a resolved `GFS-CUSTOMER-MESSAGE-001`, any campaign publication or spend, or any change to active ads or WhatsApp behavior.
- **Narrow amendment (owner brief GFS-WEB-006, 2026-12-17):** the owner accepted `https://freeseeds-seedexpress.pages.dev` as the production domain and approved, for SeedExpress and dataset `29441865772131916` only, the Pixel, the Conversions API with its own token, automatic page-detail collection and automatic advanced matching, subject to privacy and security verification, and public launch after mandatory gates pass. Meta script loads only on the public `/offer` page; measurement has a non-blocking off switch and no checkout consent step. Website orders take their `VPL` or `RGL` number from the existing shared allocator and get no automated WhatsApp notification. Cash on Delivery is open; advance payment opens only after one real payment is verified end to end in production. This does not authorize: publishing a campaign or any spend, any change to active ads, any change to the WhatsApp CAPI pipeline or dataset `1618774386685895`, or any change to the API Worker.
- **Narrow amendment (owner brief GFS-WEB-007, 2026-12-17):** SeedExpress accepts one order per normalized contact number per interval published in Admin (15 days). The rule is enforced atomically in the intake Worker; cancelling or archiving an accepted order never resets it. An order is a SeedExpress test order only through a time-limited link issued in Admin Test Controls for a designated number that has no ordinary orders; test orders are never shipped, labelled, measured or messaged, a test reset needs Admin sign-in, confirmation, a reason and an audit row, and it never applies to other orders. Advance payment may be used through such a link while it stays closed to the public. This does not authorize: any change to WhatsApp checkout or its limits, the API Worker, the `RGL` series pin, active ads or spend.
- **Narrow amendment (owner brief GFS-WEB-008, 2026-12-17):** Routine SeedExpress test reset is one Admin input (contact or order number) and one button; it acts only on a designated test number with no genuine orders and records `ADMIN_TEST_RESET`, operator, time, matched order and previous eligibility automatically, without a typed reason. A genuine order is never reset; one created by mistake during Admin testing leaves the eligibility count only through the audited review release, refused once it has a payment, tracking number or dispatch. Test orders show TEST / DO NOT SHIP and a TEST- reference and never a postal number. A genuine COD order is presented as confirmed with its committed VPL.

- **Narrow amendment (owner brief GFS-WEB-009, 2026-12-18):** SeedExpress Reset Order may classify an existing order as a test only when the database proves it is a historical release canary: created under the do-not-ship hold, still held, never released, approved or messaged, on the reserved canary contact with no WhatsApp identity. A reference prefix or contact number alone is never evidence, and no other order sharing that number is classified or changed. A reported reset failure is closed only after the reported reference itself succeeds in production.
- **Narrow amendment (owner brief GFS-WEB-010B, 2026-12-18):** SeedExpress checkout is the approved six-frame flow: offer with its selection checkbox; optional micronutrients; province and delivery fee; the five delivery fields; payment, with the COD fee notice only after COD is chosen; and final review with an unchecked acceptance checkbox. No lengthy acceptance on the first frame. Commercial wording stays dynamic from Admin. Product dosage is published exactly as the owner supplied it; no dosage, composition, benefit or guarantee is invented.
- **Narrow amendment (owner brief GFS-WEB-011, 2026-12-18):** the owner authorized scoped SeedExpress checkout fixes, their release and Admin content corrections. The security widget is never clipped, a disabled Confirm says why, server validation stays mandatory and automation never passes the human check. Policies say one order per mobile number every 15 days. No ad draft that names a Hoja asset may be published. No change to active ads, spend, the RGL series or WhatsApp behaviour is authorized.
- **Narrow amendment (owner brief GFS-WEB-012, 2026-12-18):** scoped SeedExpress website fixes and corrections to the one unpublished SeedExpress draft ad are authorized. The draft stays switched off with no Hoja identity and no messaging add-on; publishing, spend, active ads, the RGL series and WhatsApp behaviour are not authorized. Advance payment stays closed until real wallet payments are verified.
- **Narrow amendment (owner brief GFS-WEB-014, 2026-12-18):** scoped SeedExpress checkout changes and their website release are authorized: an explicit micronutrient choice, named frame buttons, compact phone layout and recovery from stuck states. Advance payment stays closed until a real payment is verified for each wallet. Publishing, spend, active ads, the RGL series and WhatsApp behaviour are not authorized.
- **Narrow amendment (owner brief GFS-WEB-015, 2026-12-18):** the owner authorized public advance payment through every method verified and enabled in Admin Payment Settings, and removal of redundant website-only restrictions, keeping emergency shutdown, payment verification and fraud controls. No account detail is invented and no payment is fabricated. This does not authorize changing WhatsApp configuration, publishing ads or spending.
- **Narrow amendment (owner brief GFS-WEB-016, 2026-12-18):** the owner authorized serving SeedExpress from `fs.gardenshop.pk` (that one hostname and its DNS record, attached to the existing Pages project), the submission and status-recovery fixes, their release, and revoking exposed test links with order history kept. The old address keeps serving until the new one passes, and afterwards for saved order links. No apex nameserver change, unrelated DNS, domain purchase, Hoja, WhatsApp, active ad, publishing or spend is authorized. An order or receipt may be repeated automatically only unchanged and under its original idempotency key.
- **Narrow amendment (owner brief GFS-WEB-017, 2026-12-19):** `freeseeds.hojaseeds.pk` is approved as the SeedExpress hostname, a limited DNS exception to Hoja isolation; every other Hoja resource stays protected, and zone-wide settings need separate authorization. Not applied: the name currently serves the Hoja Seeds storefront, so taking it needs the owner to confirm that loss first. The `fs.gardenshop.pk` plan is abandoned.
- **Narrow amendment (owner brief GFS-WEB-018, 2026-12-19):** `free.hojaseeds.pk` is the approved SeedExpress hostname. Only its one DNS-only CNAME may be added or changed in `hojaseeds.pk`; no other Hoja record, zone setting or resource. No fixed-address records, nameserver change or purchase. This replaces the GFS-WEB-017 proposal to use `freeseeds.hojaseeds.pk`.
- **Payment design baseline (owner brief GFS-WEB-020, 2026-12-19):** the approved EN/UR screens in `seedexpress/evidence/web-019-design/` are the website payment baseline: two tabs (Advance Payment, Cash on Delivery); one card per Admin-verified, enabled method; a compact payment page; method change only before a receipt, with the customer's explicit statement that nothing was paid; "Payment Submitted / Under Verification" afterwards; a tracking number only after verified credit.

- GFS-WEB-021: an unpaid website advance order (no receipt, no decision) holds its delivery address only for the repeat rule's holdMinutes, the same as its phone number. COD, receipt-submitted and paid orders keep the 14-day household claim.
- **Protected (owner brief GFS-WEB-022, 2026-12-19):** SeedExpress never sends a refused or returning customer silently to an earlier step. A returning customer sees their own order (status, total, next action, next eligible date); only the browser session that placed it (15 days) proves ownership, and anyone else sees a restriction and a date only. One Admin-side decision answers "may this number and address order": 15 days per mobile number (published), 14 days per address (shared with WhatsApp), and for an unpaid advance order with no receipt only the published hold time on both. Advance-to-COD conversion is not restored without owner approval. Details: seedexpress docs/ORDER-ELIGIBILITY.md.

## GFS-WEB-023: postal tracking and public COD (owner brief, 2026-12-19) - protected

- **One number.** An order's postal number is its single row in `tracking_references` (VPL for confirmed COD, RGL after verified advance payment). It is never regenerated, renumbered or typed afresh. Admin shows it beside the order reference, in the order list and in search; the customer sees the same number.
- **Lifecycle.** RESERVED (allocated), then BOOKED (Admin records the Pakistan Post booking reference against that number), then DISPATCHED. A reserved number never marks an order dispatched. Test orders get no postal number.
- **Tracking link.** Only `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz={number}`, built from a whole, valid VPL or RGL number. The generic `track.asp` form is never linked from SeedExpress pages or Admin. No link without a valid number; no customer data in the address. The status link stays a SeedExpress URL.
- **Public COD.** COD ordering at https://free.hojaseeds.pk is open. Public advance payment stays disabled until a genuine payment, receipt verification and Admin approval are evidenced for the method; JazzCash, Easypaisa and Bank Transfer are each proven separately.
- **Conversions.** Website events go only to dataset `29441865772131916`: Lead once per accepted order, shared event ID with the browser; Purchase once, only after Admin records the money. Failed or blocked events are never replayed by hand.
- **Targets.** Cloudflare account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; website `gardenshop/seedexpress` (Pages `freeseeds-seedexpress`); intake and Admin `gardenshop/freeseeds` (`gfs-seedexpress-intake`, `getfreeseeds-admin-staging`, which is live). Release Admin and intake before the website; roll back in the reverse order.

## GFS-WEB-024: first-open reliability and launch records (owner brief, 2026-12-20) - protected

- **Cause.** `free.hojaseeds.pk` inherits Encrypted Client Hello from `pages.dev` through its CNAME; this connection has cut the outer name `cloudflare-ech.com` at times. HTTP/3 is not the cause. ECH cannot be switched off on `pages.dev`.
- **DNS ownership.** `hojaseeds.pk` belongs to the Hoja account; only the `free` record is SeedExpress's. The GFS-WEB-018 limit (one DNS-only CNAME, no fixed-address records) stands until the owner lifts it. No zone setting or other record.
- **Acceptance.** `seedexpress/scripts/first-open.mjs`: installed Edge and Chrome, new profile per visit, first attempt only, protocol and ECH state recorded. A retry is never a first-open success; a clean run never closes an intermittent fault.
- **Measurement.** Production checks block Meta's hosts or set Global Privacy Control before any page loads; `/` sends PageView on load.
- **Launch.** No website ad campaign while first open is NO-GO. Verdicts and evidence: `seedexpress/docs/WEB-024-ACCEPTANCE.md`.
- **Monitoring and rollback.** Run the acceptance script before any launch or DNS change; records and rollback in `seedexpress/docs/ROLLBACK.md`.

## GFS-WEB-025: DNS for free.hojaseeds.pk (owner brief and incident, 2026-12-20) - protected

- **Configuration.** `free` in `hojaseeds.pk` (account `85f6a6181b4653c2a45e69cb7ce8a474`) is a DNS-only CNAME to `freeseeds-seedexpress.pages.dev`. Website: Pages `freeseeds-seedexpress` in account `cb5066a6d71ecdee0bd7ed8aacb4d3c2`.
- **Authorization.** The owner approved replacing that CNAME with four address records, for this hostname only. Applied and rolled back the same day. The approval is used up.
- **Never** point a record in a Cloudflare zone straight at Cloudflare addresses: error 1000 took the site down for about 4 minutes, starting 3 minutes after a change that first passed.
- **Testing.** A client-side address override proves nothing about a DNS change. Test on a throwaway name and watch at least 10 minutes.
- **Measurement.** Production test browsers use `seedexpress/scripts/measurement-off.mjs` and fail on any request to Meta.
- **Monitoring and rollback.** `seedexpress/docs/ROLLBACK.md`, GFS-WEB-025; verdicts in `seedexpress/docs/WEB-025-ACCEPTANCE.md`. This supersedes the GFS-WEB-024 fixed-address proposal.

## GFS-WEB-026: advance wallets and Meta campaign records (owner brief, 2026-12-20) - protected

- **Purchase time.** A website Purchase carries the time the money was recorded (approval, COD collection, or the actual receipt date at 12:00 Pakistan time), never the processing time or an estimated date. Older than 7 days is skipped, not back-dated.
- **Delivery proof.** An event is SENT only when Meta's `events_received` matches. Rows are claimed before sending and sent one at a time; no manual replays.
- **Wallets.** `WEB_ADVANCE_METHODS` names the publicly open wallets; empty means none. Each wallet opens only after its own genuine payment, receipt check and Admin approval. Test orders get no RGL number and no Purchase.
- **Campaign.** Draft `120256873379560054` stays unpublished until the owner approves. No Hoja identity, catalog or audience in any Free Seeds ad.
- **Audiences.** `GFS_X_*` and `GFS_PROSPECT_*` are Meta-native. No customer list is uploaded without separate owner authorization. Exclusion is never described as complete.
- Evidence: `seedexpress/docs/WEB-026-ACCEPTANCE.md`.

## GFS-WEB-027: public payment methods, advertising wording and media (owner brief, 2026-12-20) - protected

- **Owner authorization.** The existing Admin payment destinations are approved for SeedExpress: JazzCash, Easypaisa, Bank Transfer, COD. This replaces the GFS-WEB-023 and GFS-WEB-026 rule that each wallet needs its own genuine owner payment before it opens. It does not authorize approving an unpaid order, a fake receipt, a false financial record or an artificial Purchase. Every customer payment still needs receipt, settlement check and Admin approval.
- **Public methods.** `WEB_ADVANCE_METHODS=JAZZCASH,EASYPAISA,BANK_TRANSFER`; missing or empty means no advance method. Destinations come only from the shared `payment_methods` rows; never a second copy.
- **Bank Transfer.** Website-only. It shows after the owner records the website approval in Admin; that approval allows submission and approval of website orders only and never enables WhatsApp.
- **Purchase lifecycle.** One Lead per accepted order; nothing for upload, pending or rejection; one Purchase for a verified advance or settled COD; test orders never send.
- **Ad wording.** Say seasonal, never winter, in ad text and artwork (owner). The number of varieties pictured is not an artwork error.
- **Ad media.** Each ad carries a square and a 9:16 asset; in 9:16, keep the offer and delivery-charge badge between the top 14% and bottom 35%. Verify previews; a blank preview is not a pass.
- **Accounts.** Cloudflare `cb5066a6d71ecdee0bd7ed8aacb4d3c2`; Git `gardenshop/seedexpress` and `gardenshop/freeseeds`; Meta business `568026370701542`, ad account `1198439777611633`, dataset `29441865772131916`. DNS stays as GFS-WEB-025.
- Unchanged: ads unpublished until the owner approves; Hoja separation; no customer-list upload. Evidence: `seedexpress/docs/WEB-027-ACCEPTANCE.md`.

## GFS-WEB-028: continuous seasonal video campaign draft (owner brief, 2026-12-20) - protected

- **Ad content.** Evergreen: say seasonal vegetable seeds, never winter, summer or another season. Artwork may picture any number of varieties; the customer receives 5 free packets according to seasonal stock. State coverage as 2–3 Marla. Website varieties stay controlled by Admin.
- **Draft.** Campaign `120256873379560054` "GFS SeedExpress Seasonal Leads 001": Leads, website, Lead event, PKR 1,000 average daily, continuous, no end date, highest volume, one ad set, one video ad; three poster ads off as reserves. Replaces the PKR 3,000 three-day pilot. No automatic budget increase. This brief authorizes unpublished draft changes only: no publication, activation or spend.
- **Publication.** Owner's separate approval. Publish only this campaign, never all drafts. Never select a Hoja advertiser, identity, catalog or audience.
- **Placements.** A placement without a usable preview is excluded and recorded.
- **Definitions.** Lead: one accepted website order. Purchase: once, after Admin verifies advance funds or records settled COD money. A messaging conversation, an order started, a confirmed, a paid and a delivered order are reported separately.
- **Attribution.** The video ad URL carries ad ID, ad set ID and placement in `utm_term`; checkout stores it with the order. No invented or back-filled attribution; consent rules unchanged; no financial record is edited.
- **Unchanged.** GFS-ADS-READONLY-001, no customer-list upload, DNS as GFS-WEB-025, accounts as GFS-WEB-027, payment rules as GFS-WEB-027.
- Evidence: `seedexpress/docs/WEB-028-ACCEPTANCE.md`.

## GFS-WEB-029: independent Free Seeds advertising identity (owner brief, 2026-12-20) - protected

- Free Seeds advertising uses no Hoja page, Instagram account, catalogue, audience, advertiser or payer. The only approved connection is `https://free.hojaseeds.pk`. Original Hoja assets and the portfolio's legal identity are not changed.
- Advertiser and payer stay empty while Meta marks them optional. If Meta demands them, stop; use only a genuine verified Free Seeds identity.
- One unpublished campaign (`120256873379560054`), one ad set, one video ad (`120256873379580054`); PKR 1,000 average daily, continuous. The owner publishes.
- Account "Test new creative features" stays off.
- Accounts: Meta ad account `1198439777611633`, business `568026370701542`, dataset `29441865772131916`; Cloudflare `cb5066a6d71ecdee0bd7ed8aacb4d3c2`.
- Payments and Purchase rules are unchanged (GFS-WEB-027).
- Evidence: `seedexpress/docs/WEB-029-ACCEPTANCE.md`.

## GFS-WEB-030: launch clearance and monitoring (owner brief, 2026-12-20) - protected

- No publication or spend without the owner's explicit approval of campaign `120256873379560054`, ad set `120256873379570054` and video ad `120256873379580054` (PKR 1,000 average daily, continuous).
- Monitoring: `seedexpress/scripts/campaign-report.ts`, read-only. Cost per confirmed order: below 75 strong, 75-100 acceptable, 101-120 investigate, above 120 urgent review, above 180 corrective action after checking attribution and sample size. Target 100 and break-even 120 are provisional. Nothing changes automatically.
- An unpaid advance order is not a successful conversion. Purchase rules unchanged (GFS-WEB-027).
- Free Seeds advertising stays separate from Hoja (GFS-WEB-029).
- Pending: real-phone acceptance, genuine wallet payments, Bank Transfer approval, live one-click test link.
- Mappings and evidence: `seedexpress/docs/WEB-030-ACCEPTANCE.md`.

## GFS-WEB-031: owner-approved publication (owner brief, 2026-12-20) - protected

- The owner authorised publication and spend of campaign `120256873379560054`, ad set `120256873379570054` and video ad `120256873379580054` only: PKR 1,000 average daily, continuous, no end date. Published 2026-12-20 17:37-17:38 Pakistan time; ad review passed 17:42.
- These are now active: GFS-ADS-READONLY-001 applies. No edit, pause, restart, duplicate, replace or applied recommendation without separate owner authority.
- Historical campaigns stay off.
- Monitoring checkpoints: PKR 500, 1000, 2000, 3000, 5000, 7000; thresholds as GFS-WEB-030; nothing changes automatically.
- Replaces the "unpublished" and "owner publishes" lines of GFS-WEB-029 and GFS-WEB-030.
- Evidence: `seedexpress/docs/WEB-031-ACCEPTANCE.md`.

## GFS-WEB-032: checkout repair, owner test contacts and frame navigation (owner brief, 2026-12-20) - protected

- Root cause recorded: the only live test link belonged to another number, so the owner's test failed at final confirmation and returned to Step 4. JazzCash was not the cause.
- A test link is checked at first open, at eligibility and again at final submission. An invalid, expired or mismatched link stops on its own screen; it never returns silently to a form step and never becomes a real order without a choice by the person.
- A test link belongs to one number: it is filled in and locked. Test and public browser sessions are separate. A plain visit never inherits an old test link.
- Owner test contacts (narrow amendment to GFS-WEB-007 and GFS-WEB-021): a number the owner has explicitly authorised as their own, with an audit record, may be issued test links and have test eligibility reset although it has genuine order history. Its test checkouts are limited only by other test orders. Genuine orders, their restrictions, payments and records are never changed by this.
- Cancel and eligibility reset are separate actions. Only verified, unpaid, unfulfilled test orders without tracking are cancelled, through the audited Admin action, never by editing the database. A matching number alone never makes an order a test.
- Admin search is one field (local or international mobile, FS, TEST, VPL, RGL) with the routine order actions in the main view.
- Frames: offer, fertilizer and province advance on the choice itself; delivery details keep Continue; review and confirmation stay deliberate. A restored selection or arrow-key browsing does not advance. A double tap never skips a frame. Payment is never submitted automatically.
- Offer row: the five packets with the published regular price struck through beside Rs.0. The regular price is editable Admin content; the owner states Rs.500. Delivery charges are not shown on the first frame; they show at province, summary and confirmation.
- Customer wording: "Micronutrients Fertilizer" / "مائیکرونیوٹرینٹس کھاد"; seasonal, never winter. Internal identifiers, 25g, Rs.250 and dosage are unchanged.
- Evidence: `seedexpress/docs/WEB-032-ACCEPTANCE.md`.

## GFS-WEB-033: payment screens, analytics, search pages and release freeze (owner brief, 2026-12-20) - protected

- Test orders never receive a tracking number, from any writer: the order database refuses it (migration 0076). A test order shows test wording and no tracking instructions.
- A genuine advance payment gets exactly one RGL from the existing series when Admin verifies it. Web orders still get no automated WhatsApp notification: no consent, identity or approved template exists for them. Changing that needs a new owner decision.
- Wallet screens say "Till ID" for merchant tills and offer saving the QR picture. The receipt button reads "Upload payment receipt for verification" in both languages. A receipt never means PAID.
- Analytics is GA4 property SeedExpress (Garden Shop Free Seeds account, never the Hoja account), sent without Google's script from a fixed list of fields. No name, phone, address, receipt, transaction ID, order or tracking number, or private link. Test visits send nothing. The one measurement switch and Global Privacy Control turn it off with Meta. The published privacy text names both.
- Only the eight public guide pages, robots.txt and the sitemap are indexable, on free.hojaseeds.pk only. Checkout, offer, status links, API and test links stay noindex. No fake reviews, no ranking promises, say seasonal.
- Retargeting and exclusion audiences are saved inventory. Attaching one to an ad set, or creating a lookalike, needs the owner's separate instruction.
- Release freeze: after acceptance, production changes only by an explicit owner instruction for a release, or emergency recovery per seedexpress/docs/ROLLBACK.md. Order processing, Admin work and certificate renewal continue unchanged.
- Evidence: `seedexpress/docs/WEB-033-ACCEPTANCE.md`.

## GFS-WEB-034 Phase 1: owner decisions (2026-12-21) - protected

- Phase 1 is audit and visual approval only. The GFS-WEB-033 production freeze stands; implementation needs a separate owner approval naming the release.
- Video cover: an ad's thumbnail is a frame of its own video. Never upload a separate cover photo, and never replace the opening of a published video. Active ads stay read-only; any change is a new ad, with the owner's approval.
- Numbers on every Urdu screen, page and creative are standard digits 0-9. Persian (۰-۹) and Arabic-Indic (٠-٩) digits are not displayed. Input fields may still accept them and convert them.
- Ad artwork says seasonal, never winter, in Urdu as well (the word سردیوں is not used).
- Evidence and visuals are kept with the owner reports, not in this public repository.

## GFS-WEB-034R: approved six-frame design (owner brief, 2026-12-21) - protected

- The six-frame design in `SeedExpress-6-Preview.html` is implemented in `seedexpress` branch `codex/gfs-web-034r-six-frame` and is the only checkout layout. Development and staging only until the owner authorises a release; the GFS-WEB-033 production freeze stands.
- `/offer` is frame 1 and stays form-free (Meta's script runs only there). Language travels from `/offer` to checkout. One-tap advance on frames 1-3. Urdu digits 0-9. Seasonal wording.
- The human check is never hidden or automated. Refusals are traced with a fixed reason word; verification is unchanged.
- Active ads stay read-only. A thumbnail correction was authorised only if necessary; evidence showed both published thumbnails are real video frames, so nothing was changed.
- Evidence: `seedexpress/docs/WEB-034R-ACCEPTANCE.md`.

## GFS-WEB-035: payment simplification, checkout diagnostics, website Purchase audit (owner brief, 2026-12-21) - protected

- Frame 5 shows the order and subtotal only. Frame 6 offers Advance Payment or Cash on Delivery first, then only the chosen path, with "Change payment method". Human check, duplicate protection, receipt verification and idempotency are unchanged.
- `checkout_error` carries `error_code`, `frame`, `release_version`, `error_category` and `recovery`; no customer details. Historical GA4 detail that was never recorded is never invented.
- The website Purchase sender (`apps/web-intake/src/meta.ts`) is independent of `RELEASE_CAPI_TRANSMISSION_ENABLED` (which governs only the WhatsApp outbox). One Purchase per Admin-approved payment, event time = approval time. No hand replay and no artificial events. Guard test: `tests/web-purchase-isolation.test.ts`.
- Active ads stay read-only. The older campaign's Rs237 spend on 21 Dec was the owner's own 74 minute run (history shows on and off by the owner's login).
- Evidence: `seedexpress/docs/WEB-035-ACCEPTANCE.md`.

## GFS-WEB-036: traffic reconciliation, checkout errors, attribution diagnostics (owner brief, 2026-12-22) - protected

- Delivery-form validation names the field and reports its own `error_code`; verification is never weakened to lower error counts. GA4 custom dimensions `error_code`, `release_version`, `error_category`, `recovery` exist on the SeedExpress property.
- The website sender keeps `had_fbp`, `had_fbc`, `had_ga`, `ga_status`, `ga_tries`, `meta_status` after identifiers are cleared (website migration 0004, additive, rollback SQL in the website repository). The GA4 copy of a Purchase is retried at most three times and never resends to Meta. Both sides work before the migration is applied. Hashed-phone matching stays off until the owner switches it on.
- Reconciliation and cold-visit audits against production never create sessions or analytics (stub `/api/config`, block beacons). No DNS experiments (error 1000). Active ads stay read-only; no edit screen of an active ad set is opened, so audience exclusions are an owner check.
- Evidence: `seedexpress/docs/WEB-036-ACCEPTANCE.md`.

## GFS-WEB-037: Admin order export repair (owner brief, 2026-12-22) - protected

- Download Excel (CSV) is a CSV and says so. File name `GFS-Orders-YYYY-MM-DD_HH-mm-ss.csv` (Pakistan date and time), set by the server and honoured by the page. No XLSX option exists; any future XLSX must be a genuine XLSX file.
- Columns: all earlier columns unchanged and in order, then Tracking Number, Tracking Status (RESERVED, BOOKED, DISPATCHED, from `attachTracking`, test orders blank) and WhatsApp Number (`+` and the digits of the conversation number, blank when unknown). Contact Number stays the number the customer typed. Cells starting with = + - @ stay defused except a plus sign followed by 8 to 15 digits (the derived WhatsApp column). The reconciliation tab stays refused (409).
- Never leave a CDP/Playwright connection attached to the owner's Chrome while the owner works: it captures downloads under GUID names in a temp folder. Detach (stop the daemon) as soon as automation is done.

- **Owner authorization (2026-12-22):** the owner explicitly approved production deployment of website commit 3512066, Admin commit 956c4cf, migration 0004 and the tested corrective changes within the GFS-WEB-037 brief, and asked that the approval not be requested again for this scope. Scope: website six-frame design, Admin Workers, additive migration 0004, Admin export repair, existing payment methods preserved (JazzCash and Easypaisa). It does not cover Meta ads (read-only), WhatsApp production, customer messages, event replays, or Hoja assets.

- **Released 2026-12-22:** website Pages deployment c2cbb351 (commit e8e8446), intake 0be0f644, Admin console b4b03684 (commit 836d107, rollback target 97809e6e), migration 0004 applied, payment methods unchanged (JazzCash, Easypaisa). Frozen; further production changes need a new owner authorization. Details: seedexpress/docs/WEB-037-ACCEPTANCE.md.

## GFS-WEB-038: stale pages and download safety (owner brief, 2026-12-22) - protected

- **Reopened defects.** Earlier PASS claims on "old design gone" and "downloads open" were reopened. Proven causes: (1) a tab opened before a release keeps its old page, assets and script until it is reloaded; the live site itself serves only the six-frame design on every hostname, user agent, language, IP family and HTTP version tested; (2) an Admin tab opened before a release keeps its old script, so its download was saved as `orders-export (N).csv` while the server data was already new (22 columns). A normal reload fixes both. Neither is a routing, cache or binding fault.
- **Website self-update.** `src/client.ts` checks the live page (`cache: no-store`) when a tab regains focus, becomes visible or is restored, at most every 30 seconds, and reloads only while the customer has entered nothing (first frame, offer box unticked, no order, not busy). A page with entries or an order is never reloaded. Pages from before this release cannot be reached retroactively; a normal reload is enough for them.
- **Release evidence for a visual claim.** A visual or "old design" PASS needs a cold visit AND a pre-release tab reload, in the owner's normal browser, compared with the approved `SeedExpress-6-Preview.html`; status codes, hashes and frame counts alone are not evidence.
- **Download names.** Every Admin download is `GFS-<what>-YYYY-MM-DD_HH-mm-ss.<ext>` in Pakistan time (`apps/admin/src/download-name.ts`): Orders, COD-Sync, Inbound-Analytics, Dispatch-Manifest, Label-<order or article> (svg, png, pdf). Only letters, digits and hyphens survive in the descriptive part. The Admin offers no XLSX; a CSV is labelled CSV.
- **Permanent protection against download capture.** Never leave a CDP, Playwright or MCP connection that sets download behaviour attached to the owner's Chrome; Playwright `connectOverCDP` and `Browser.setDownloadBehavior` are forbidden against the owner's profile (Playwright tests use their own headless Chrome only). The pinned `chrome-devtools-mcp --autoConnect` does not capture downloads (proved: a fresh export clicked through it landed in `Downloads` under its server name). Before and after any automation, run `node scripts/check-download-capture.mjs` in the website repository: it lists automation processes, debug-port clients and any `playwright-artifacts-*` folder holding GUID-named files. Any finding flagged AUTOMATION must be stopped by its own PID before the owner downloads.
- **Secrets in tool output.** `get_network_request` prints request cookies, including the Cloudflare Access session. Never call it on an authenticated Admin request; use response-only checks (`evaluate_script` fetch, header reads) instead.
- Evidence: `seedexpress/docs/WEB-038-ACCEPTANCE.md`.
- **Released 2026-12-22 (owner brief, within the GFS-WEB-037/038 scope; approval is not to be requested again for it):** website Pages `fa37af20` (commit 9399043), Admin version `fafa2563` (commit c94083b, rollback target `b4b03684`; website rollback `c2cbb351`). No migration. Frozen; further production changes need a new owner authorization.

## GFS-WEB-039: final production acceptance (owner brief, 2026-12-22) - protected

- **Trailing slash.** A known public page with a trailing slash redirects (308) to the bare page and keeps the language path and the full query string (`utm_*`, `fbclid`). Never strip parameters; never redirect `/api/...`; unknown paths stay 404.
- **Refresh safety.** An open tab reloads for a newer build only while pristine. A customer who has typed details, chosen a payment method, submitted an order or attached a receipt is never reloaded. The e2e test `a newer build never reloads a page the customer has begun` (EN and UR) guards this.
- **Test teardown.** The e2e fixture settles routes with a bounded 3 second wait before ignoring errors. Do not hide handler failures inside a test, weaken an assertion or skip a test to get a green run; a flaky pair is fixed at its cause.
- **Browsers.** The full e2e suite runs in Chrome, Edge (`playwright.edge.config.ts`) and WebKit on the final code before any release; one run at a time (port 8787). Playwright rewrites tracked `evidence/*.png`: run `git checkout -- evidence` before committing or releasing.
- **Access session exposure.** If a session, cookie or token is ever printed, revoke it at once (Cloudflare One, Team and Resources, Users, select the user, Revoke sessions; never Remove) after verifying the dashboard account identity, and record it. The owner signs in again. Never print request headers, cookies or tokens; no screenshots of them.
- **Audit visits.** Production audits use curl, response-only checks or stubbed visits; never a paid UTM or an unstubbed page visit (it records landing and analytics rows).
- Evidence: `seedexpress/docs/WEB-039-ACCEPTANCE.md`.
- **Released 2026-12-22 (owner brief, within the GFS-WEB-037/038/039 scope):** website Pages `6cae839f-76d1-4171-95db-526b83a5ec41` (commit 43b335c; rollback `fa37af20`). Admin unchanged (`fafa2563`). No migration. Frozen; further production changes need a new owner authorization.

## GFS-FORM-015: More Volume Instant Form (owner brief, 2026-12-30)

- Requested as "GFS-FORM-011"; that number was already used, so it is GFS-FORM-015. State: **unpublished Meta draft** `GFS_FORM_015_MORE_VOLUME_UR` on Page `101192938541236`. No form ID, campaign, ad, spend, deployment or Admin change exists.
- Offer terms for this form only: vegetable 5 or flower 5 packs Rs 0, mixed 10 Rs 250, fertilizer 25g Rs 350, delivery Rs 250/300/350, COD Rs 100. They differ from Admin tariffs (fertilizer Rs 250, COD Rs 125), which are unchanged. Leads from this form must never become orders until the owner settles which tariffs apply and approves the Admin change under GFS-PRODUCTION-FREEZE-001.
- Exact totals use Meta's conditional-answer CSV (`instant-form/gfs-form-015/`, protected by `tests/gfs-form-015-pricing.test.ts`). Meta cannot combine it with conditional logic, and conditional logic allows 12 questions against 18 needed, so there is no decline exit page: a customer who does not accept closes the form.
- Meta offers no Urdu form language; built-in labels stay English. Evidence and open gates: `docs/GFS-FORM-015.md`.

## GFS-FORM-019: Urdu Instant Form attached to the ad draft (owner brief, 2026-12-30) - protected

- The ad draft carries form `1070199238824960`. Submitting, publishing or activating needs a new owner approval.
- Never add a WhatsApp link to an Instant Form or use a redirect to get around Meta's refusal.
- Before publishing, re-check the ad for Advantage+ AI images: they invented prices and promises and must stay off.
- "Chat on WhatsApp" follow-up stays unticked. The live bot is not changed by this work.
- Leads from this form never become orders until the owner settles the tariff difference. Protected by `tests/gfs-form-017-pricing.test.ts`. Evidence: `docs/GFS-FORM-019.md`.
