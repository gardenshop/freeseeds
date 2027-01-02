# GFS ORDERFLOW Active Rules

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
- Keep existing financial, fulfillment and COD holds. Do not change payment methods, accounts, QR assets or enablement without explicit authorization. JazzCash and Easypaisa are enabled; Bank Transfer stays disabled until its recipient is independently re-verified.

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

## GFS-WA-QA-001 (owner, WA-TEST-039, 2026-12-16; permanent)

- WhatsApp checkout changes are tested on the isolated QA environment, never with production chats or test messages from the production sender: Worker `getfreeseeds-api-qa`, D1 `getfreeseeds-qa`, R2 `getfreeseeds-qa-receipts`, queue `getfreeseeds-qa-events` and its `-dlq`.
- The QA Worker runs the production API code unmodified through `scripts/qa/api-qa.ts`. Meta calls are answered and recorded inside it; no other outbound request is allowed.
- It fails closed: it serves nothing if its configuration contains a production or Hoja identifier, if CAPI is not off, or if its database does not carry the QA marker. It accepts and answers only synthetic `92000…` numbers.
- QA never receives a production token, app secret, dataset id, database, bucket or queue, and never customer data. Its secrets are random, set with `wrangler secret`, and kept outside Git.
- Acceptance run: `node scripts/qa/acceptance.mjs <qa-secrets.json>` (English and Urdu, COD and advance, STOP, CANCEL, duplicates, delayed webhooks, provider failure, reminders, expiry, pricing guards). Guard tests: `tests/qa-isolation.test.ts`.
- A QA or Meta sandbox pass proves checkout behaviour only. It never counts as proof that a production message is free, and QA pricing fixtures are never treated as Meta billing evidence.
- A Meta test number, when used, lives in its own QA app so production webhook subscriptions are never changed. No payment method and no paid test messages.
- Simulated purchases and QA events never go to the production conversion dataset. A STOP opt-out is never removed to enable a test.
- Rollback: deleting the QA Worker and its four resources has no effect on production.

## GFS-TASK123-PROTOCOLS-001 (owner, Task123, 2026-12-23; permanent)

- Timer origin: the 30-minute lifecycle T0 is the moment the order reaches DETAILS_COMPLETED (order creation). Delivery receipts, payment selection and method changes never move T0. Stages are T+10, T+20, T+25, T+30 from that origin.
- No automatic expiry of a genuine order. Missing consent, ambiguous receipts, a disabled fallback or undelivered required notices go to operator review. Only the operator (or the customer cancelling) expires or cancels. Held test orders keep their cleanup expiry. No retrospective conversion of historical orders.
- Consent: COD fallback applies only after the customer explicitly accepts it (payment-method tap on the disclosed Advance screen, or the ACCEPT_COD_FALLBACK button on a reminder); the exact transmitted text hash and event hash are recorded. Confirm Order alone never authorizes. Do not restore the Order Summary paragraph.
- Tester billing: paid messaging is allowed only to the two numbers the owner authorized in Task123, capped at USD 1 total, only after the exact artifact is approved and actual account pricing and free-tier state are verified; stop if cost cannot be bounded. No global billing change, no paid message to any other recipient. Official rates (Pakistan, from 2026-10-01): service USD 0.015 per delivered message after 1,000 free per phone number per month.

## GFS-TASK124-PROTOCOLS-001 (owner, Task124, 2026-12-23; permanent)

- Desktop ad entry: Meta documents free entry points only for Android/iOS app clicks. Never click an ad CTA from desktop to manufacture a referral (artificial ad engagement); never treat an ad preview or a desktop session as free; never fabricate referral, click-id or pricing evidence. Verify referral and click-id from real inbound events (aggregate D1) and pricing from WhatsApp Manager analytics, read-only.
- Ads Manager, Billing Hub and WhatsApp Manager inspection is read-only: no card pages, no Hoja assets, no setting changes.
- QA secrets: the QA Worker secrets are random and private (`.audit-local`, never Git). When lost they are rotated on the QA Worker only (`wrangler secret put`), never production.
- Runtime harness: a local ProxyWorker connection loss is retried once per idempotent event and printed as a NOTE; any other failure is a real failure.
- A candidate is not deployed until the owner approves its exact commit and bundle hashes; live acceptance follows only after that.

## GFS-TASK125-PROTOCOLS-001 (permanent)

- Before any protected live test, verify from the signed-in WhatsApp profile that it is one of the two authorized tester numbers; a personal profile in which a tester is only a contact is not a tester. Never snapshot the chat list; use element-level reads of the open business chat only.

## GFS-TASK126-PROTOCOLS-001 (permanent)

- Hot-path reads on large tables (`whatsapp_events` has about 197,000 rows) must be indexed before release; check `wrangler d1 insights` after every release and treat a recurring query reading more than 10,000 rows per run as a defect.
- Display-name rejection: never resubmit blindly; wait for the pending review, then submit only a guideline-compliant brand name. No ad or billing change is part of that remedy.

## GFS-TASK127-PROTOCOLS-001 (permanent)

- Before any remote Wrangler command, `wrangler whoami` must list account `cb5066a6d71ecdee0bd7ed8aacb4d3c2` under the registered owner login, and every remote command pins `CLOUDFLARE_ACCOUNT_ID=cb5066a6d71ecdee0bd7ed8aacb4d3c2` (a second account is visible and is never used).
- A migration-only change whose clean-archive bundles equal the live served bundles is not redeployed.

## GFS-TASK128-PROTOCOLS-001 (permanent)

- Live set after Task128: API 34b2914d, Admin ff34d927 (code bf75032), D1 ledger 0075; drift manifest `docs/release/GFS-V2-TASK128-LIVE.manifest.json` supersedes Task125. Rollback API 2fcd99b4, Admin fafa2563; never reverse D1 (0075 indexes are additive and invisible to rollback Workers).
- A protected tester window is opened only when tester replies can actually be sent free or within an enforced tester-scoped cap; otherwise no configuration is changed.
- Measure D1 savings from `wrangler d1 insights` windows that start after the change; rolling 24 h figures mix before and after.
- Freeze: the live set above is verified functionality; further changes need a new manifest and exact approval.

## GFS-TESTER-ALLOWANCE-001 (owner, Task129; candidate 85361a0, live only after exact approval)

- Paid replies to testers only through `TESTER_PAID_ALLOWANCE_*`: at most two registered recipients (secret), combined cap at most USD 1 (1,000 milli-USD) enforced atomically, at least the verified service rate reserved per message, expiry at most two hours ahead, every reservation counted and never reused, unknown acceptance held. Charge pause, opt-out and recipient blocks still deny. The global reactive budget stays off.
- Order journeys list only the held tester (`COD_TESTER_WA_ID`). After each window set `TESTER_PAID_ALLOWANCE_ENABLED` to `"false"` explicitly (`--keep-vars`).

## GFS-TASK130-PROTOCOLS-001 (permanent)

- Live set: API d8e56ea8 (code 85361a0), Admin ff34d927, ledger 0075; `docs/release/GFS-V2-TASK130-LIVE.manifest.json` supersedes Task128 for drift. Rollback API 34b2914d, then 2fcd99b4; never reverse D1.
- Before any paid tester send, prove the charge path: an authorized tester charge must not create a billing incident, recipient block or `WABA_GLOBAL` pause (candidate 544d17a). Until that is live, `TESTER_PAID_ALLOWANCE_ENABLED` stays `"false"`.
- Freeze: the live set above is verified functionality.

## GFS-TASK131-PROTOCOLS-001 (permanent)

- Before calling an article "missing", compare D1 `tracking_references` and the order's ORDER-scoped audits with what Admin shows; a blank Admin Tracking field means no operator-recorded postal booking, not a missing allocation. Never renumber or reassign an existing article to repair a display.
- Release bundle hashes are computed with the node_modules junction at the uppercase `D:/free seeds/...` path; drive-letter case changes only esbuild path comments, and a hash mismatch from it is never a reason to redeploy or to doubt a live artifact.
- A candidate is deployed only under an approval that names its exact commit and bundle hashes; "the approved candidate" never extends to a successor commit.

## GFS-TASK132-PROTOCOLS-001 (permanent)

- Live set: API 6de821e5 (code 8ea5893, bundle 96580434...; current config version after restore 89c983e2, same bundle), Admin 66f4f306 (bundle fca0ab69...), ledger 0075; `docs/release/GFS-V2-TASK132-LIVE.manifest.json` supersedes Task130 for drift (private baseline `.audit-local/gfs-v2-task132-private.json`). Rollback API d8e56ea8 then 34b2914d, Admin ff34d927 then fafa2563; never reverse D1.
- `TESTER_PAID_ALLOWANCE_RECIPIENTS` holds only the registered tester (suffix 1810); set by piping from D1, never printed. A window needs a signed-in tester WhatsApp Web tab kept open; if it disappears, restore the flags at once.
- `wrangler deploy --outdir` is relative to the config folder (`apps/<app>/`); hash the uploaded bundle there.
- Freeze: the live set above is verified functionality.

## GFS-QA-SCOPE-001 (owner, Task133; permanent; refines GFS-WA-QA-001)

- Run the full isolated QA suite (`node scripts/qa/acceptance.mjs`) only when the API release bundle SHA-256 changes, and always before releasing a changed API hash.
- For the same exact API hash, cite the previous complete QA result (hash, QA Worker version, PASS/TOTAL, time) and run focused tests for any changed Admin, configuration or documentation work.
- After each code change: reproduce the issue, repair it, retest (focused tests, then the affected regression).

## GFS-TASK133-PROTOCOLS-001 (permanent)

- Live set: API config version f1dc359d (code 8ea5893, bundle 96580434...), Admin 66f4f306, ledger 0075; `docs/release/GFS-V2-TASK133-LIVE.manifest.json` supersedes Task132 for drift (private baseline `.audit-local/gfs-v2-task133-private.json`). Rollback unchanged; never reverse D1.
- Record a new drift baseline only after tester windows close, so window config versions are not reported as drift.
- Before calling an automatic expiry a Task123 defect, compare its time with the deploy time of the first API containing `60e8ea8`; earlier expiries are history, never revived automatically.
- Freeze: the live set above is verified functionality.

## GFS-REVIEW-RECONCILIATION-001 (owner, Task135, 2026-12-24; permanent)

- Genuine unpaid orders in operator review stay open: never expired or converted by an agent, singly or in bulk. Only the owner decides their outcome.
- Admin "resolve" is used only where its recorded outcome is accurate: an order already PAID with verified approval is resolved as `PAID`; a customer-confirmed COD order as `CUSTOMER_CONFIRMED`. Never use it to expire a review, and never on an order cancelled by an operator (it would record `CANCELLED_BY_CUSTOMER`, which is false). Those reviews stay open until an accurate resolution exists (workflow gap recorded in Task135).
- Count open reviews from Admin `/api/order-intent-reviews` (all open rows), not from a 24-hour intent query.

## GFS-PARALLEL-DEVELOPMENT-001 (owner, Task136, 2026-12-24; permanent)

- A candidate under QA or awaiting approval is never modified. Parallel work starts in its own worktree and branch from that candidate commit (Task136: `.gfs-design03`, `codex/gfs-design03`), with `node scripts/install-v2-isolation.mjs` and the shared `node_modules` junction; no remote command runs from a V2 worktree.
- The QA Worker `getfreeseeds-api-qa` holds one candidate at a time. Deploy to it only from a clean archive, after checking that no `scripts/qa/acceptance.mjs` process is running and that the previous result is recorded (API hash, QA Worker version, PASS/TOTAL, time). Never overwrite an active QA Worker.
- Full QA runs once per final changed API bundle hash: combine pending API changes first, then run QA. A run whose hash is superseded before it finishes is stopped and recorded as not counted; a result is reused only for a byte-identical hash.
- Each candidate keeps its own manifest; a combined candidate names its parent commits and hashes. An earlier candidate stays releasable on its own QA result, and an approval never carries over to a successor commit.
- New customer-visible behaviour ships behind a flag that is off by default; its wording stays in the published registry (GFS-APPROVED-CONTENT-001), and switching it on is a separate owner approval.

## GFS-TASK140-PROTOCOLS-001 (owner, Task138-140, 2026-12-24; permanent)

- Design 3 reaches customers only through the published content registry: OFFER v30 (published 2026-12-24 ~11:46 PKT) carries the approved `offer-header.jpg` (SHA-256 `5d4029d0...`, stored as both master and variant, media `64f92089`) with native buttons. The API flag `OFFER_DESIGN_03_ENABLED` (branch `codex/gfs-design03`, `1b27d7a`/`9620064`) is redundant and is not released.
- A registry image never shows painted buttons, chat chrome or a "Next" step: the Design 03 reference frame (media `db3e44e7`, published by mistake in v28/v29) is disabled and kept. Rolling back to v29 first needs that media re-enabled; check before using the rollback.
- Approved artwork is uploaded as the exact approved bytes (master = variant) and its served SHA-256 is read back after publishing. Every Admin write is preceded by an Access identity check against the registered owner, and is recorded in `.audit-local`.
- Customer wording changes only with an owner-approved preview of the exact EN and UR payload rendered from the live registry code path; no stock or scarcity wording (OFFER v30 replaced "based on stock availability").
- Scheduled work: an in-session wake-up dies with the session. A production deployment never runs unattended; a one-time Windows task may run only a read-only, account-pinned capture that stops before any call unless `wrangler whoami` lists the GFS account, and is deleted after it runs.
- Migration 0076 (`admin_row_counts` with insert/delete triggers, `outbound_messages_customer_created_idx`) is additive; Admin falls back to `COUNT(*)` without it. It is applied only after its own owner approval, a fresh Time Travel point and the rollback check; the stored count is exact through inserts, upserts and deletes (tests).

## GFS-TASK141-143-PROTOCOLS-001 (owner, Task141-143, 2026-12-24; permanent)

- OFFER shows exactly one native button, CONTINUE_ORDER, titled from the published registry label (v31: "I Agree & Continue" / "متفق ہوں، آگے بڑھیں"). The Cancel Offer button is removed from OFFER only; typed cancel (CANCEL, منسوخ, منسوخ کریں, کینسل), STOP and outdated CANCEL_OFFER taps keep working. The registry keeps a CANCEL_OFFER label because its validator requires one; no code shows it.
- A registry image is uploaded as the exact approved bytes. The Admin upload button re-encodes ("Optimizing"), so approved artwork is sent by a guarded script from the page's file input, master = variant, after the SHA-256 and the Access identity are checked; the served hash is read back.
- A combined API candidate replaces separately approved parents only under its own approval naming commit and hashes (Task142: API 53d59c8 / 33777246..., Admin 8c28eb4 / 171ddad3..., 0076 / d4b4a055...). Migration files are hashed as committed (LF); a CRLF checkout hashes differently and is never applied.
- Release config parity (`scripts/config-parity.mjs`) needs a git HEAD: run it from a clean detached checkout of the release commit with no .env; deploy from the staged archive whose dry-run hashes equal the approved ones.
- Province step (Task143, candidate, flag `PROVINCE_BUTTONS_ENABLED`, off by default): at most three native buttons, one per delivery fee, built from the live tariffs; never hard-coded fees. A shared-fee button records the group; the province is resolved from the city, then address and nearby place, only on one unambiguous match; otherwise the customer chooses from a list. Quotes always use the resolved province's tariff and the Rs.125 COD fee.

## GFS-TASK146-PROTOCOLS-001 (owner, Task145-146, 2026-12-24; permanent)

- Live set: API config version `a8e0e635` (code `34dad17`, bundle `caed15fa...`, `PROVINCE_BUTTONS_ENABLED=true`), Admin `c90a8ad6` (bundle `171ddad3...`), ledger 0076, OFFER v31 (media `45b0d8c5`, `13a5c07d...`); `docs/release/GFS-V2-TASK146-LIVE.manifest.json` supersedes Task133 for drift (private `.audit-local/gfs-v2-task146-private.json`). Rollback API `f1dc359d` then `d8e56ea8`, Admin `66f4f306` then `ff34d927`, buttons alone by `PROVINCE_BUTTONS_ENABLED="false"`, OFFER v30 only after re-enabling media `64f92089`; never reverse D1.
- A deployment gated on a scheduled capture may proceed earlier only with the owner's decision; capture first, record the exact window in minutes and normalize to 24 h. Release-time D1 comparisons use windows that contain no deployment.
- Config parity: live-only variables left by a closed tester window are named in `GFS_APPROVED_CHANGES` only when `--keep-vars` keeps them unchanged and the window switch is `"false"`; record them in the manifest. Any other difference blocks the release.
- Tester windows are opened and closed by `.audit-local/task146-window.mjs` (same bundle, account check, read-back of every variable). A failed close is checked with `deployments status` before one retry; the allowance and test window expire by themselves.
- WhatsApp Web captures: hide the chat list with `display:none` (visibility is not enough), then crop to the chat pane; delete at once, unused, any capture that shows the list. Bring the tab forward and scroll to the end before reading.
- Task123 tester cap: 930 of 1,000 milli-USD used (Task133 540, Task146 390). A further paid window needs a new owner decision.

## GFS-TASK147-PROTOCOLS-001 (Task147, 2026-12-24; permanent)

- Never run `PRAGMA quick_check`, `integrity_check` or any full-database scan on production D1: on the 460 MB database it caused overload 7429 (2026-12-24 ~15:25 PKT). Integrity checks run only on an encrypted snapshot or restore target. Pace manual production queries at least 1.5 s apart and prefer `rowid DESC LIMIT` samples; recovery follows GFS-DATABASE-PERFORMANCE-001.
- The drift check reports `configuration` when only the row `whatsapp.pricing_month` (hourly Meta pricing meter written by the Worker) changed. Before calling it drift, compare per table and per row; that row alone is runtime metering, not a configuration change.
- Live set unchanged from GFS-TASK146-PROTOCOLS-001 and frozen as verified functionality. The typed-cancel WELCOME banner correction (section 3 of `docs/GFS_ORDERFLOW_TASK147_FINAL_PRODUCTION_CLOSURE.md`) changes the API hash: new candidate, full QA and exact approval first.
- Pending genuine orders are reconciled only by the owner or operator in Admin from the private action list (`.audit-local/task147/`); an agent never expires, cancels, approves or converts them.

## GFS-TASK148-HANDOVER-001 (owner, Task148, 2026-12-24; permanent)

- The live set (API `a8e0e635`, Admin `c90a8ad6`, schema 0076, OFFER v31, province buttons ON) is frozen as the handover baseline. No development or deployment without a necessary defect, safety or owner-approved change.
- Deferred items live in `docs/BACKLOG.md`; they ship only inside the next necessary API release (new hash, full QA, exact approval), never as a reason to deploy.
- Open order counts are exclusive groups (review, rejected, stale unpaid, recent unpaid); intent reviews are an overlay on those orders, never added to the total.
- Local one-time tasks may compare private captures and delete completed scheduled tasks; they make no network call and change no production resource.

## GFS-WA-UNIFIED-ORDER-FLOW-001 (owner, GFS-WA-COEX-024, 2026-12-28; permanent; candidate, live only after exact approval)

- One order engine, one operational Admin and one authoritative production order database serve both numbers. Never write a second order implementation or keep a second production order store.
- Each number keeps its own webhook path, app secret, sender credentials and conversation state (`conversation_channel_state`); a reply or notice never leaves through the wrong app.
- Every order records its number (`order_channels`); Admin shows it and filters by it. Order, tracking, payment, label and settlement rules do not differ by number.
- On the shared coexistence number only automation leads are stored or answered (start keyword, approved ad referral, or an existing coexistence order chat). A manual reply from the Business app pauses the bot.
- Synthetic or staging orders are never copied into production, and the staging Worker is never bound to the production database.
- Before every release that touches the order flow, content, prices or settings: full regression and `node scripts/coex/flow-parity.mjs <live commit> --side candidate` and `--side unified`, with every difference explained.
- Active ads stay read-only (GFS-ADS-READONLY-001).

## GFS-COEX-FREEZE-RELEASE-GATE-001 (owner, GFS-WA-COEX-026A, 2026-12-28; permanent)

- The Task151 production freeze stays in force until every mandatory pre-release gate in `docs/GFS_WA_COEX_026A_RELEASE_GATES.md` is PASS and the owner approves the exact commit and bundle hashes. No agent lifts it, and no freeze exception is requested while a gate is PENDING, PARTIAL, BLOCKED or FAILED.
- Before approval there is no production deployment, migration, traffic switch, webhook change or campaign publication. QA, the runtime harness and coexistence staging stay isolated; their orders are never copied into production.
- Synthetic, runtime, QA or mock evidence is never reported as real handset acceptance.
- Unified Admin: both numbers save into one database and one Admin, proven for concurrent orders, the same customer on both numbers, payment review, tracking, labels, dispatch and settlement.
- Release order after approval: additive migrations, API and Admin restricted to authorized testers, verification of both numbers, takeover, payments, tracking and messaging charges; any critical failure stops traffic and rolls back (never reverse D1).
- Public coexistence ad traffic and campaign publication need a second approval after production verification. Existing active campaigns stay unchanged.
- Rollback must be proven before approval: live code passes on the upgraded schema, and the coexistence settings can be emptied without a deploy of new code.

## GFS-COEX-027-LAUNCH-APPROVAL-001 (owner, GFS-WA-COEX-027, 2026-12-28; this release only)

- The owner approved: backup vault permission repair, project authentication, staging tests, and, only after every launch-critical gate passes, the Task151 freeze exception, production integration and publication of "GFS WhatsApp Coexistence Seasonal Leads 001" (Leads, WhatsApp +923124093162, maximize leads through messaging, broad, highest volume, no cost goal, PKR 1,000 daily, dataset 1618774386685895 only if verified eligible).
- Order: deploy restricted to testers, verify both live numbers and Admin, genuine test orders, then ad-originated traffic, then publication. A defect means stop, repair, retest; rollback at once if existing operations are affected.
- Critical gates are never waived or reported PASS without evidence. Classification: `docs/GFS_WA_COEX_027_RELEASE_GATES.md`.
- Active ads stay unchanged; no budget increase, no traffic redirection. The approval is used up by this release and does not extend to any other change.

## GFS-WA-ZERO-PAID-MESSAGING-001 (owner, GFS-WA-COEX-028, 2026-12-28; permanent)

- Paid WhatsApp messaging is off on both numbers and is never turned on as a fallback. `WHATSAPP_REACTIVE_RESPONSE_ENABLED` stays `false`; only the owner can change this.
- A reply may leave only under a verified free entry point window from an ad, or under the number's monthly free service allowance inside the customer's actual 24-hour window. Anything unknown blocks the send.
- The allowance is counted per number with a local cap of 900 (Meta's free tier is 1,000), including Meta's metered usage and every reservation and retry. Any paid message or cost in the month, or a stale or failed meter, blocks that number's allowance. Ad-window messages do not use it.
- An ad window is used and shown only with its verified expiry; never assume seven days.
- A blocked send is recorded and shown in Admin under PAID BLOCKED for manual handling in the Business app. Order and chat state are kept; nothing is replayed automatically.
- Never send to anyone who has not written first. A staff reply pauses the bot. Orders from both numbers stay in one database and one Admin.
- This supersedes GFS-COEX-FREE-TIER-001 for production, and replaces the USD reactive budget as a permitted path for customer replies.

## GFS-META-REJECTION-ESCALATION-001 (owner, GFS-COEX-031, 2026-12-28; permanent)

- On an ad rejection, record the ad ID, date, exact policy and appeal state from Meta's own screens before changing anything. Keep confirmed findings separate from hypotheses.
- One review or support case per matter; follow up on it, never open duplicates, and never re-upload a rejected creative unchanged or work around enforcement.
- State only verified facts. Mark owner statements as such. No claim of zero complaints, delivery volume or business age without records. Evidence is aggregate or redacted and goes only to the official private support channel.
- Ad copy states the delivery charge and the COD fee; never "pay only the delivery fee".
- Unrelated ads stay read-only. A rejection is never a reason to change working production logic.
- Status (COEX-032, 2026-12-28): ad 120255790574680054 is final with no further review; ad 120256998650140054 is in review; Meta states human review is unavailable. Do not resubmit or open duplicates.
- Record: `docs/GFS_COEX_031_AD_REJECTION.md`, `docs/GFS_COEX_032_META_ESCALATION.md`.

## GFS-META-TRADE-EVIDENCE-001 (owner, GFS-COEX-033, 2026-12-28; permanent, protected)

- Trade evidence shown to Meta states its basis: verified production record, seller ledger, or owner statement. Leads, order records, confirmed orders, prepared labels, booked, delivered and returned are never merged or relabelled.
- "Dispatched" needs Post Office acceptance or booking proof; a prepared label or ledger row is not proof. Delivery confirmation is not required to show dispatch.
- Original dispatch files, parcel codes, names, addresses, phone numbers and financial records never enter Git. Keep them in owner-ACL storage; share only aggregates or redacted samples, through official private channels.
- No invented certification, endorsement or complaint-free claim. A wrong figure already sent is corrected on the same request.
- One individual review per eligible rejected ad; never resubmit a pending or final one; follow up on the same support matter, no duplicate requests. No replacement ad to get around a decision.
- Record: `docs/GFS_COEX_033_ALL_ADS_AND_EVIDENCE.md`.
- Every future seed ad states the amounts: packets Rs.0, delivery Rs.250-350, COD fee Rs.125 only for COD, optional fertilizer Rs.250 (verify against production tariffs). Never "pay only delivery" or "delivery charges apply" without amounts. Record: `docs/GFS_COEX_034_BUSINESS_MODEL_CLARIFICATION.md`.

## GFS-META-TRANSPARENT-PROMOTION-001 (owner, GFS-COEX-035, 2026-12-28; permanent, protected)

- Every seed promotion states complete pricing in the creative, primary text, welcome message and the actual order flow: packets Rs.0; delivery Rs.250 Punjab, Rs.300 Sindh/KPK/Islamabad/AJK/GB, Rs.350 Balochistan; COD fee Rs.125 only for COD, with no advance payment; optional fertilizer 25g Rs.250, not compulsory. Verify against production tariffs before use.
- Never "completely free", "pay only delivery" or charges without amounts; no unsupported value claims or false urgency. Show the actual seed packets.
- A change to a price updates all four places together. Do not publish a new ad before pending reviews are decided, or resubmit a substantially identical rejected ad.
- Record: `docs/GFS_COEX_035_COMPLIANT_AD_PREPARATION.md`.

## GFS-META-SINGLE-VARIABLE-AD-TEST-001 (owner, GFS-COEX-036, 2026-12-28; permanent)

- To compare ads, duplicate the whole source campaign; only the primary text is the intentional variable. Do not accept Meta's pre-ticked duplication recommendations.
- The source stays read-only. Verify by export after reload and record every remaining difference.
- Record: `docs/GFS_COEX_036_DUPLICATE_PARITY.md`.

## GFS-FLOW-001 (owner, 2026-12-29, revised 001A; design only, protected)

- `docs/GFS_FLOW_001_DESIGN.md`, `docs/GFS_FLOW_001A_PRICE_AUDIT.md` and `design/flow001/` are a design awaiting owner approval. No implementation, Flow publication, price change, Worker deployment or migration without that approval; the freeze and release gates still apply.
- Owner-confirmed for the design: vegetable 5 and flower 5 packs free, mixed 10 packs Rs.250, fertilizer Rs.350, COD fee Rs.100, delivery unchanged. Production stays authoritative until a released change (fertilizer Rs.250, COD Rs.125). Never change a setting alone: the live API and database require 125.
- Flower master list: keep the owner's names exactly; show customers only the 14 approved varieties; the vegetable list stays as published. Assortments are seasonal and subject to availability; never invent stock.
- Pictures show exactly the pack count and are labelled illustrations until real photographs exist. Bank Transfer stays hidden until re-verified and approved.
- Draft Flows `4846425032247873` (EN) and `1123988537364436` (UR) in WhatsApp account `2787084731522350` are validation drafts: never publish them without approval.
- Any change regenerates with `build.cjs` and passes `node --test design/flow001/test.cjs`, English and Urdu together.

## GFS-FLOW-002 and GFS-PRICING-VERSIONS-001 (owner, 2026-12-29; permanent, protected)

- Approved for implementation, not release: fertilizer Rs.350 and COD fee Rs.100 in every ordering path; delivery unchanged; native Flow offers 5 vegetable packs free, 5 flower packs free, 10 mixed packs Rs.250. Sunflower is shown last.
- Prices are versioned: V1 (COD 125, fertilizer 250) and V2 (COD 100, fertilizer 350). Only the Admin action `ACTIVATE V1` or `ACTIVATE V2` changes them (`POST /api/price-schedule`); never edit the settings or `price_schedules` by hand. Migrations 0080 and 0081 change no price.
- An existing order or a price already quoted keeps its amounts, before and after any activation. Never rewrite a historical amount.
- A fee other than 125 is stored in the 0080/0081 side tables; read intents and fallback records through their views (`order_intents_priced`, `..._all`). Code must accept both fees.
- Rollback: activate V1 first, then deploy the previous Workers; a rolled-back Worker requires fee 125. Never reverse D1.
- One release, one date: V2 is activated only when the published chat wording, ad creatives and texts, the greeting and the Flow state the same amounts. Active ads are not edited without separate authorization (GFS-ADS-READONLY-001).
- The native Flow is off unless `NATIVE_FLOW_ENABLED` is `TESTER_ONLY` or `true`; it needs the four Flow IDs (per number and language), `FLOW_PRIVATE_KEY` and active V2. One tap on an option moves on; only the address form and the final confirmation have a button. Every Urdu line carries the right-to-left mark, every English line the left-to-right mark.
- The offer page is the exception (owner, 2026-12-29): three offers, then the seed details, then Continue.
- One Flow token creates at most one order. An advance order is never marked paid by the Flow. Paid messaging stays off. Record: `docs/GFS_FLOW_002_IMPLEMENTATION.md`.
- Owner wording (2026-12-29): every Flow step carries "Garden Shop · WhatsApp 03124093162"; the product is named "Micronutrients Fertilizer" / "مائیکرو نیوٹرینٹس فرٹیلائزر"; the fertilizer screen shows the record picture, text and usage method (spray on plants); no running total before the payment choice; COD says "Pay Cash on Delivery"; Urdu uses "ایڈوانس ادائیگی" (not "پیشگی") and "مکس" (not "ملے جلے") in the Flow and in code-held chat wording. Owner usage method: spray 2–3 g in 1–2 L water every 15 days; flooding 3–4 g in 20 L water. State no other dose. The message that opens the Flow mentions no delivery fee (owner, 2026-12-29; newer than the welcome-message clause of GFS-META-TRANSPARENT-PROMOTION-001 for this message only); the customer sees it on choosing the province. The payment wording keeps Bank Transfer; the method stays disabled until its recipient is re-verified and the owner activates it.
- Owner wording (2026-12-29): Urdu says "فری", never "مفت", in the Flow, its pictures and code-held chat wording.
- Fertilizer screen (owner, GFS-FLOW-002 UI correction, 2026-12-29; protected, supersedes the earlier button and Skip wording): picture, then one required radio group with nothing preselected, "Add fertilizer" (Rs.350) and "Continue with seeds only" (Rs.0 extra), above the benefit and usage text, then one Continue button. No link, no skip. English and Urdu together. A tap list is not used here because it cannot share a screen with the picture or text. Specification: docs/GFS_FLOW_002_IMPLEMENTATION.md, "Protected fertilizer screen".\n
## GFS-FLOW-003 (owner, 2026-12-29)

- The owner approved the scoped production release once every mandatory gate passes. It is stopped: the running ad states fertilizer Rs.250 and the Flow Rs.350. Owner decision (2026-12-29): launch with the new prices after the ad is updated. Do not activate V2 until the running ad states Rs.350; do not edit ads without an instruction naming the ad and change. Gates, release order and rollback: `docs/GFS_FLOW_003_LAUNCH.md`.

## GFS-HONOURED-AD-PRICE-001 (owner, 2026-12-29; permanent, protected)

- Fertilizer is Rs.350 (V2). Customers from a listed ad that promised Rs.250 keep Rs.250, from the server-recorded ad click only, never from typed text or a client value. Stored orders and quotes never change.
- The list is D1 `configuration` `pricing.honoured_fertilizer`; verify it by read-back before activating V2. Do not remove an ad from the list; set `until` when its text is updated. This supersedes the "V2 waits until the running ad states Rs.350" condition above.

## GFS-FLOW-ENTRY-001 (owner, GFS-FLOW-PRODUCTION-FINAL, 2026-12-29; candidate, live only after exact approval)

- One invitation: at the language step, a configured number sends one Flow message (welcome picture, English and Urdu text, one order button) instead of language buttons plus a separate form invitation. The language is chosen on the first screen of the bilingual Flow, on every invitation; a customer with an earlier Flow order sees their language listed first (owner report, 2026-12-29: the language screen must open). This supersedes the WELCOME, Language, OFFER message sequence of GFS-UNIFIED-CUSTOMER-FLOW-001 for those numbers only.
- While an invitation is under 10 minutes old, further messages are recorded (`NATIVE_FLOW_INVITE_OUTSTANDING`), not answered; `START` always sends it again. Without `NATIVE_FLOW_*_ID_BI` nothing changes.
- The bilingual Flow is generated by `build.cjs` from the same two screen sets; never edit its JSON by hand. Change and test both languages together.
- Live test orders from a Flow are genuine orders: add each to the owner-confirmed test list, classify it in Admin and cancel it; never dispatch it.

## GFS-NO-WAIT-TIMERS-001 (owner, GFS-FLOW-FINAL-LAUNCH, 2026-12-29; permanent; newer than and superseding the COD fallback, reminder and 30-minute clauses above)

- No automatic COD conversion (`ORDER_INTENT_COD_FALLBACK_ENABLED=false`) and no unsolicited reminders (`ORDER_INTENT_REMINDERS_ENABLED=false`). COD only on the customer choosing it. An unpaid advance order stays open and goes to operator review; nothing is sent for it.
- One recovery reply per chat per 5 minutes for repeated or unrecognised text, voice notes and stickers, and for a repeat of the Flow invitation; `START` restarts. Valid input, Flow submissions, payment instructions and confirmations are never delayed. Silent cases record a reason.
- Human takeover after a staff reply is unchanged.
- Approval: the owner approved candidate 821539f with these corrections and production release once the critical gates pass, with no further approval unless a business rule changes or a critical gate fails.

## GFS-FLOW-CLOSE-001 (owner, GFS-FLOW-FINAL-CLOSE, 2026-12-29; permanent)

- The one welcome is text only (no picture until the owner supplies approved vegetable-and-flower artwork without forbidden wording). It states mixed-pack price, the delivery range, the COD fee and this customer's fertilizer price, all read from the live settings.
- A cancellation message matches the order: nothing created; unpaid order named as cancelled with no payment recorded; or recorded for review. Never claim an existing order was not created, or a payment refunded.
- Production activation is approved once the critical tests pass.
- Public since 2026-12-30 on the second number only (`NATIVE_FLOW_ENABLED=true`); record and rollback in `docs/STATUS.md`. Any further change needs its own tested release.

## GFS-FLOW-LIVE-ACCEPTANCE-001 (owner, 2026-12-30; permanent)

- A staff reply from the business phone pauses the bot in that chat for 5 minutes (was 30), renewed by each further reply. A closed conversation stays closed. There is no separate hold or release button; adding one needs its own release.
- English customer messages write amounts as "Rs.250", never "PKR 250". Source wording and the outbound guard both follow this, so a hashed disclosure equals the text sent.
- Test orders are classified only when the project records prove they were tests; an order is never marked as a test just because it came from the tester number.
- The original number's welcome artwork (forbidden wording) is a separate pending task in `docs/BACKLOG.md`.

## GFS-RECEIPT-NO-ORDER-NUMBER-001 (owner, 2026-12-30; permanent; newer than the order-number question of GFS-RECEIPT-INGESTION-001)

- A customer is never asked to send an order number for a receipt. With several unpaid advance orders the file goes to the order the chat is paying, else the newest one awaiting advance. A file that cannot be attached is kept privately and answered "under review"; the operator attaches it in Admin. Attaching never marks an order paid.
- A status reply for a confirmed Cash on Delivery order carries no payment-method notice.
- Owner (2026-12-30): the welcome message no longer states the Cash on Delivery fee, in either language (newer than the welcome-message clauses of GFS-FLOW-CLOSE-001 and GFS-META-TRANSPARENT-PROMOTION-001). The customer sees the fee on choosing the payment.

## GFS-SMART-WELCOME-001 (owner, 2026-12-30; permanent; newer than the welcome-wording clauses of GFS-FLOW-CLOSE-001, GFS-HONOURED-AD-PRICE-001 display and GFS-META-TRANSPARENT-PROMOTION-001 for this one message)

- One invitation, chosen by source: an ad referral on the message, or one recorded for the chat within 24 hours, gets "Tap below to place your order." (with Urdu). Everyone else, including unknown source, gets the short direct welcome ending "Delivery charges apply." Both carry the Order Now button, no prices and no picture. Exact text is in `nativeFlowWelcomeMessage` and `tests/native-flow.test.ts`.
- Complete pricing, delivery fees, fertilizer and the COD fee are shown inside the Flow before confirmation; keep it so.
- Meta's ad greeting cannot open this Flow: an ad-greeting Flow must be static and single-screen with no data exchange. The greeting is part of the ad and is never edited under this rule.
- Owner (2026-12-30): the direct welcome carries the owner-supplied square artwork `design/welcome/invitation.jpg` (R2 `welcome/invitation-d5d6e735911d.jpg`, hash-checked; text only if absent). The ad welcome has no picture. This ends the text-only condition of GFS-FLOW-CLOSE-001. Known points stated to the owner: it shows petunia (not among the 14 approved flowers), says مفت and carries the Get Free Seeds logo.

## GFS-SMART-REMINDER-001 (owner, 2026-12-30; permanent for this experiment; narrows GFS-NO-WAIT-TIMERS-001 "no unsolicited reminders" for it only)

- A three-day controlled experiment on the second number only: eligible customers are split at random, half get one reminder and half none. Both groups are recorded and judged by the same eligibility check.
- Not started: after 30 minutes. Form opened or partly filled: after 30 minutes without activity. Advance order unpaid: after 2 hours. One reminder per customer per experiment; never retried.
- Never: confirmed COD, paid, cancelled, receipt or late-payment review, STOP or opt-out, a chat with a staff reply, a direct customer. No expiry, conversion or payment change.
- Sent only with the stored free ad-window proof inside an open 24-hour window. Paid messaging stays off and the monthly allowance is never used.
- Owner wording only (`smartReminderContent`); no offers or urgency. Switch: D1 `configuration` `reminder.smart` through `scripts/smart-reminder.mjs` (`off` stops it at once). Anything unreadable or outside its dates is off.
- Order: deploy, `tester` mode, a real handset test from an ad click by the tester, then `on`.

## GFS-LEAD-FUNNEL-001 (owner, 2026-12-30; permanent)

- Every form session records its invitation, opening, screens shown, refusals and order in `whatsapp_flow_events`: step names and times only, never an answer, name, number or message. Recording never delays or blocks a reply or an order.
- Report only what is observable. A missing read receipt is not "unread"; a tap that sends nothing is not tracked; sessions before recording started are not counted. The tester and proven test orders are excluded.
- Where the bilingual form is configured for the number in use, no experiment or cohort (including `FLOW_V2`) takes the form away from a customer.
- Admin "Lead Analytics" (`/lead-analytics`) is read-only; a read failure shows an error, never zeros. Findings: `docs/GFS_LEAD_FUNNEL_001.md`.

## GFS-FLOW-003 corrections (owner, GFS-FLOW-003 continue and close, 2026-12-30; permanent; newer than the screen-footer and payment-wording clauses of GFS-FLOW-002 and the quiet clause of GFS-FLOW-ENTRY-001)

- The province, payment and payment-method screens carry no Garden Shop contact line above the choices. Payment screens name only switched-on methods; no Bank Transfer wording while it is disabled.
- Confirm Order closes the Flow (endpoint `SUCCESS` response) and the confirmation or payment instructions follow in the chat. A reopened ordered Flow shows the stored order. Consent, verification and one order per token are unchanged.
- The confirmation is sent even if the customer writes again while it is being prepared, and only once.
- A city that belongs to another province is questioned once; the typed address and chosen province are never changed by the system.
- After the invitation, a different text, voice note or sticker gets one short pointer to the Order Now button per five minutes; repeats stay silent with a recorded reason; `START` sends the invitation again. Human takeover is unchanged.
- The API Worker is placed next to its D1 primary (`placement.region`). Check the `Cf-Placement` header and measured reply times after a release.

## GFS-WA-VIDEO-ASSISTED-ORDERING-001 and GFS-WA-VIDEO-WELCOME-001 (owner, GFS-COEX-037/038, 2026-12-30)

- The guide video is published only after the owner approves the video itself; a release also needs exact commit and bundle hashes. `VIDEO_WELCOME_ENABLED` is off unless `TESTER_ONLY` or `true`.
- Owner (2026-12-30, newer than the once-only and price-matched clauses): the video is the header of the one Order Now invitation, shown to every sender who gets that invitation, including returning and older-ad customers (who are still charged their honoured price). A missing video or failed upload sends the invitation without it.
- The video states live prices and delivery. A price or flow change turns it off until a new approved video replaces it (new hash, new R2 key).
- No real customer data in the video. It never redirects to another ordering flow.

## GFS-WA-NO-SILENT-FAILURE-001 (owner, GFS-COEX-037, 2026-12-30; permanent)

- Every customer message ends in a reply or a recorded reason shown in Admin in plain words. A quiet period or staff takeover is never hidden.
- Audits report only what records show; the form-closed message and repeated button taps are not counted as unanswered.
- Never enable paid messaging to clear a waiting chat; staff answer from the Business app.
- Record: `docs/GFS_COEX_037_VIDEO_ORDERING_AND_REPLY_AUDIT.md`.
- Owner approval (GFS-COEX-038, 2026-12-30): the video is approved subject to verified pricing, critical QA and real handset acceptance; production release for both numbers needs no further routine approval once those pass. Tester first, then public.
- A changed tariff stops the video until a new approved one replaces it (`videoPricesMatch`). Paid messaging is unchanged by this.
- One interactive message carries the video, the approved welcome text and the Order Now button. The video's first frame is its titled thumbnail; never start it on a blank frame.

## GFS-WA-FIRST-ORDER-INVITATION-001 (owner, GFS-COEX-038, 2026-12-30; permanent)

- A customer with no chat yet gets the order invitation for their first message of any type; only reactions and system notices are recorded without one. No second message is required.
- If no free route exists, never pay: record PAID BLOCKED, show the chat in Admin for the Business app.
- Never resend an invitation to clear a waiting list; recovery excludes answered, human-owned and opted-out chats.

## GFS-WA-ORDER-SUMMARY-001 (owner, GFS-COEX-038, 2026-12-30; permanent)

- After a form order, one itemized summary from the stored order: reference, seeds, fertilizer, delivery, COD fee, total, payment status. It is part of the confirmation or payment message, never an extra one.
- Never describe an unpaid Advance order as paid or an unconfirmed COD order as confirmed. An internal reference is never presented as postal tracking. The free-only guard applies.
- A lead form alone opens no WhatsApp window.

## Owner decision (2026-12-30): paid messaging stays off for one month

- Paid WhatsApp messaging stays off on both numbers. Review after one month of records, on or after 2027-01-30: free replies used per number and chats blocked as PAID BLOCKED. Turning it on still needs a new owner decision.

## GFS-WA-POST-ORDER-QUIET-001 (owner, 2026-12-31; permanent)

- Once an order is placed, an acknowledgement, question, voice note or sticker gets no automatic prompt; record it and show it to staff in Admin. START, status words, buttons, receipts and a new ad click are still answered.
## GFS-META-AD-038-001 (owner, 2026-12-31; this campaign only)

- The owner authorised editing and resubmitting campaign `120257020202400054` only; every other ad stays read-only (GFS-ADS-READONLY-001). Budget, audience, exclusions, bidding, objective, performance goal and WhatsApp destination stay unchanged, and the primary text is not rewritten by an agent.
- Do not resubmit while the ad states a price that differs from what its customers are charged.
- Never set a second-number conversion account before Meta shows it linked to the receiving dataset; a second-number fault must not halt original-number delivery.
- Do not remove or disconnect any dataset globally. Record: `docs/GFS_META_AD_038.md`.

## GFS-META-COEX-CAPI-001 (owner, GFS-COEX-040, 2026-12-31; permanent)

- Each number reports to its own WhatsApp account's dataset. The original number stays on `1618774386685895`. The second number (account `2787084731522350`) uses only the dataset Meta returns for that account, stored in D1 `configuration` `capi.coex_dataset`; the owner approved creating it. This extends the one-destination clause of GFS-CAPI-DATA-001 to that one dataset.
- The second number has its own switch, `capi.delivery.coex`. Its faults never halt `capi.delivery`; `capi.delivery` off or halted still stops all sending. Kill switch: set either value to `OFF`, no deploy.
- Events, identity, deduplication, seven-day limit, opt-out and no-resend rules are unchanged. Tokens stay in the Worker and are never logged or stored.

## GFS-WA-CONVERSION-FUNNEL-001 (owner, GFS-COEX-040, 2026-12-31; permanent)

- Judge the order funnel from matched-period records: invited, delivered, read, form opened, each screen, confirmed. Never infer a tap or an open that no record shows.
- Change the welcome only on evidence and after its acceptance; compare the same periods. No automatic order confirmation, no paid message, no more than the one approved reminder.
- Do not raise ad spend until confirmed-order conversion is established.

## GFS-WELCOME-LOCK-001 (owner, GFS-COEX-041, 2026-12-31; permanent, protected; newer than every earlier welcome-wording, invitation and video-header rule, including the welcome clauses of GFS-SMART-WELCOME-001, GFS-WA-VIDEO-WELCOME-001 and GFS-META-TRANSPARENT-PROMOTION-001 and the "فری, never مفت" wording rule for this one message)

- One welcome on the second number: the approved guide video as header, the exact text in `WELCOME_LOCK` (`apps/api/src/native-flow.ts`) and exactly three reply buttons: `Order Now`, `آرڈر کریں`, `آرڈر کیسے کریں؟`. Add no COD fee, translation, greeting or other text. Change nothing without the owner's authorization.
- The COD fee and full payable amount stay disclosed in advertising and in the order form before confirmation.
- A button tap gets one message carrying the order form; the video is not resent unless the welcome went without it. The same button within five minutes is recorded, not answered.
- The welcome states amounts: while the live tariffs differ from `VIDEO_PRICES` the earlier invitation is sent instead. A failed video sends the same text and buttons without it.
- Switch `WELCOME_BUTTONS_ENABLED`: `TESTER_ONLY` until a real handset test passes, then `true` on the owner's approval of the release. Anything else is off.
- Paid messaging stays off.

## GFS-COEX-VOICE-PILOT-001 (owner, GFS-COEX-043A, 2026-12-31; public on the second number from 2027-01-01)

- Three prerecorded Urdu voice reminders (V01-V03) with fresh order buttons for confused customers, built on branch `codex/gfs-coex043a-voice-pilot`. Owner approval 2027-01-01 ("approve all version and live for public"): recordings V01-V03 approved and a controlled production release on the second number authorized, with migration 0084. No campaign edit, merge, billing change or change to the original number. No real handset test was completed before release.
- Switch `VOICE_REMINDER_PILOT`: `true` admits second-number chats only; `TESTER_ONLY` admits only the numbers in `VOICE_REMINDER_TESTERS`; anything else is off. With `true` the timed V01 also needs `VOICE_TIMED_REMINDER_FROM`; unset it to stop only the timer.
- Reminder layout (owner approval 2027-01-01, "yes, approved, release it to production"): the voice note, then a form button `Order Now|آرڈر کریں` that opens the language-choosing form in one tap, then reply buttons `آرڈر کیسے کریں؟` and `How to Order?`, each answered with the guide video and an order-form button. New V01 wording approved, beginning "فری بیجوں". With fewer than three free sends assured, only the form button goes. This replaces the recording-then-one-button-message layout.
- Owner, 2027-01-02 ("check why voice reminder pilot not working in recent chats... repair it, and deploy again"): (a) the timed V01 also goes without an ad window, from the second number's monthly free messages, only while at least 400 of them would stay unused; (b) an opened form no longer ends the journey: nothing is timed over it, a later typed message is still answered; (c) a customer message arriving while a reminder is going out no longer drops its remaining parts. These replace the earlier "only with stored free ad-window proof" and "form opened" stop clauses. Paid messaging stays off.
- GFS-COEX-044 (owner, 2027-01-02): the 400-message reserve covers every reminder, not only the timed one. Without an ad window, once fewer than three messages remain above the reserve, the timed V01 is not sent and a typed message gets the order form button alone.
- GFS-COEX-044: API server logs stay enabled so that a customer message missing from D1 can be traced. No customer data is written to them by code.
- Roll back at once on critical errors, duplicate messages, wrong orders or unexpected charges: redeploy the previous Worker versions; never reverse D1.
- The welcome (GFS-WELCOME-LOCK-001), videos, forms, prices and order rules are not changed. No published Flow is edited and no language step is added.
- A journey starts only when a welcome is sent to an admitted chat, so nothing is retroactive. At most three reminders per journey: V01 after 5 minutes of inactivity or one new unresolved message; V02 and V03 on later messages only. Each is claimed once and never resent, including after a restart or an unknown result.
- Reminders stop on: order button tapped, a valid typed step, an order, a staff reply, STOP or opt-out. An opened form no longer stops them (owner, 2027-01-02: "yes, do both and release after tests pass"). After the third, the chat is flagged for staff and nothing more is sent.
- Reminders are at least 60 seconds apart; a message inside that gap is recorded and not answered.
- Every send passes the free-only guard. The timed reminder needs stored free ad-window proof. When only one free send can be assured, only the buttons are sent. When none, the journey stops and Admin shows why.
- Public timed V01 (owner approval 2027-01-01, "yes, build and test it, then release to production"): on the second number, once after 5 quiet minutes, or 10 quiet minutes after the last order-form activity when the form was opened without an order (owner, 2027-01-02), only with stored free ad-window proof, and only for welcomes at or after `VOICE_TIMED_REMINDER_FROM`. This is an exception to GFS-NO-WAIT-TIMERS-001 "no unsolicited reminders" for V01 alone.
- No paid messaging, paid AI, transcription, dynamic speech, customer audio download or keyword bank.

## GFS-COEX-LABEL-LOCK-001 (owner, GFS-COEX-043B, 2026-12-31; locked design; newer than the amount-box and footer clauses of GFS-CUSTOMER-LABEL-001)

- Scope: only the label picture sent to the customer on WhatsApp (`renderCustomerLabelSvg`). Physical postal labels, money orders and printer operations are protected and unchanged.
- Kept: heading, order number, receiver details, article or tracking number and its barcode, and the prepaid wording (payment received, nothing to collect).
- Amount box: `COD Rs.{amount}` only, from the order's stored quote. Urdu shows `COD {amount} روپے` (GFS-URDU-CURRENCY-001). No fee line.
- Sender block: `Garden Shop` and `WhatsApp: 0312 4093162` only. No shipper address and no supplier description.
- Any change needs the owner's authorization and a live-versus-candidate picture from synthetic data.
- Delivery estimate, inside the existing notices only; it never causes a message. Punjab and Islamabad 2–3 working days, Sindh 3–4, KPK, AJK and Gilgit Baltistan 3–5. Balochistan and unknown provinces: nothing until the owner confirms a range.
- Before confirmed dispatch: the working-day range. With the confirmed dispatch notice: calendar dates counted from the dispatch day in Pakistan, skipping Sundays, fixed national holidays and `DELIVERY_HOLIDAYS`. Dates are shown only if they fall within `DELIVERY_CALENDAR_THROUGH`; otherwise the range stays. Approved templates are not changed.
- Tests: `tests/customer-label.test.ts`, `tests/delivery-estimate.test.ts`, `tests/label-preview.test.ts`, `tests/order-fulfillment.test.ts`.

## GFS-INTELLIGENT-RESPONSE-LOCK-001 (owner, GFS-COEX-045, 2027-01-02; built and tested in isolation, not released)

- An automatic answer to a customer's question comes only from the response bank: approved and active content, unchanged since approval. No generated text, no generated voice, no guess. Drafts, approved-only, disabled or altered content is never sent; the API checks it and the database refuses an unapproved activation, any edit of a saved version and any deletion.
- Each response has one rule set (keywords, synonyms, exclusions, languages, order stages, offers, action, priority) and four variants: Urdu text, English text, Urdu voice, English voice. Every change is a new version; an older approved version can be restored.
- Only the Super Admin (`SUPER_ADMIN_EMAIL`, or `ADMIN_EMAIL` while that is unset) creates, records, approves, activates, disables or restores. This is checked on the server. Staff may read activity and close a review, nothing else.
- Text is answered with text and voice with a recording, in the customer's language. Roman Urdu and tested local variants count as Urdu. Unknown, conflicting, negated, unclear or repeated questions go to staff review and the existing replies continue unchanged.
- Order input comes first. A keyword never confirms an order, chooses a payment, fills a detail or moves a step. Words of consent cannot be keywords. Steps that wait for typed details are never read as questions. At other question steps the step's own message still follows the answer.
- After an order the bank is silent (GFS-WA-POST-ORDER-QUIET-001) unless the owner approves `RESPONSE_BANK_AFTER_ORDER`.
- Prices in texts are live. A recording that speaks a price stops when that price changes.
- Every answer leaves through the free-only guarded sender, keeps the 400-message reserve and the 900 cap, and is never resent after an unknown result. No paid fallback.
- Transcription: Cloudflare Whisper Large V3 Turbo, with at most 5,000 of the 10,000 free daily neurons reserved in the database before each use, 60 seconds a note, 5 notes a chat a day, each note once. At the limit, staff review. Audio is never stored; customers' words are deleted after 30 days. This replaces the "no transcription, customer audio download or keyword bank" clause of GFS-COEX-VOICE-PILOT-001 for this feature only.
- Switches: `RESPONSE_BANK_ENABLED` (`TESTER_ONLY` with `RESPONSE_BANK_TESTERS`; `true` = second number only; anything else off), `VOICE_TRANSCRIPTION_ENABLED`, and the Admin stop button (`response.bank`), which works at once.
- The pilot recordings V01-V03 are in the bank as released. Existing transactional messages are listed there as protected and are not managed by it.
- Release order: content approval, migration 0085 alone, Workers with the switch on `TESTER_ONLY`, a real handset test, then `true` on the owner's approval. Roll back by the stop button, then the previous Worker versions; never reverse D1.
