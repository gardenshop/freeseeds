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
- Check drift read-only with `node scripts/verify-gfs-stable-v1.mjs`.
- Owner decision (2026-12-25): the production freeze stands until 1 January 2027. No release or production change before then without a separate explicit owner approval.

## GFS-FAST-EXECUTION-001

- Execute immediately; avoid unnecessary planning.
- Use minimum reasoning and concise output.
- Reuse valid evidence for unchanged artifacts; do not repeat completed diagnostics.
- Parallelize independent read-only checks.
- Load only the historical records relevant to the task.
- Run focused tests during repairs and full affected regression before release.
- Pulse every 60 seconds during long execution.
- Request unavoidable approvals immediately.
- Prioritize business-critical functionality.
- Speed must not weaken security, financial controls or regression coverage.
- Reuse a verified encrypted D1 snapshot regardless of age when SHA-256, decrypt/in-memory SQLite integrity, schema compatibility and financial aggregates match. Immediately before each production change, obtain a fresh D1 Time Travel point and verify it covers all transactions since that snapshot. Re-export only if integrity/compatibility fails, Time Travel coverage is unavailable, or the operation is destructive.

## GFS-PARALLEL-EXECUTION-001 (owner, 2026-12-25)

- Detect CPU cores, RAM and current utilisation before a long run; size parallel work to leave headroom (record the figures once per task).
- Run independent tasks concurrently within those limits. While tests, builds or audits run, do other independent authorized work; do not idle-wait.
- Parallel only where there is no conflicting file, database, port or browser operation. Runtime acceptance and anything using fixed ports run alone; one browser tab is never driven by two tasks.
- Avoid unnecessary reasoning, repeated investigations and duplicate reports; reuse valid evidence.
- Use lightweight models for routine automation and stronger models for complex debugging when the client offers a choice.
- Pulse about every 60 seconds during long execution, in this format: `[TIME PKT] [TASK] [RUNNING/PASS/FAIL] [COMPLETION %] [ACTIVE TASKS] [NEXT STEP]`.
- After every modification, test the affected functionality; repair and retest until every applicable check passes. A pass needs a run, not inspection.
- Record approved decisions and final implementations in the repository docs so later tasks do not drift from them.

## GFS-META-ADS-001 (owner, 2026-12-25)

- Active Meta ads, campaigns, ad sets, budgets, targeting, creatives, placements, Pixel/CAPI and Advantage+ settings are read-only unless the owner approves a specific change. No new ads, designs, videos or campaigns without that approval.
- Opening an ad editor can create an Ads Manager draft: prefer read views (Account Quality, previews); if the editor is needed, record it and clean up only a draft proven empty and created by the agent.
- A Meta review or appeal is filed only on the owner's explicit instruction, once, for the named ad (scope "Only this rejected ad"), with facts verified from evidence. Never claim that every policy is satisfied. Record the confirmation, timestamp and status; Meta's confirmation may show no case ID.
- Pricing truth: seeds PKR 0, mandatory province delivery charge, COD collection fee shown before COD consent (GFS-DIRECT-COD-CONFIRMATION-001). Ad copy must not say "pay only the delivery fee" without the COD fee and delivery amounts. No unevidenced claims (land coverage, yield, taste).
- Score every future ad with `docs/meta/PRE_PUBLICATION_AD_CHECKLIST.md`; passing it is not a guarantee of approval.
- Hoja Seeds, SeedExpress, WhatsApp Coexistence, Label Printer and ePost stay separate; the Garden Shop portfolio's legal name is Hoja Seeds (Meta-only exception already in the registry).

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
- CAPI, relay, reminder and order-intent automation stay OFF unless separately authorized.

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
