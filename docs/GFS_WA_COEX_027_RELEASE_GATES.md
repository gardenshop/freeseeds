# GFS-WA-COEX-027: launch gates and acceptance register (2026-12-28)

Status: **NO-GO**. Production unchanged (API `bdfd391b`, Admin `c90a8ad6`, schema 0076). Candidate `46737c8` (adds GFS-DELIVERY-BUTTONS-002); coexistence staging version `8f64d08d`. Campaign unpublished.

This register also serves as the register named by GFS-COEX-FREEZE-RELEASE-GATE-001.

## Pre-release gates

| Gate | State | Evidence |
|---|---|---|
| Full regression | PASS | 1,534/1,534 on `46737c8` (synthetic) |
| Parity with live, original number | PASS | 232/232 steps identical (synthetic) |
| Parity with live, coexistence route | PASS | only the start rule differs (synthetic) |
| Live code on the upgraded schema | PASS | 1,400 pass unedited; the migration-list file passes 50/50 with only 0077 and 0078 added to its list in a temporary copy |
| Recovery rehearsal, migrations 0054-0078 | PASS | verified 0053 backup: integrity ok, 0 foreign-key violations, objects and totals unchanged |
| Backup vault access | PASS | owner, SYSTEM and Administrators only; 22/22 file hashes unchanged. The vault is a junction to F:, which GFS-STORAGE-ALLOCATION-001 does not allow; open |
| Unified Admin, both numbers, real Workers | PASS | runtime harness 147/147 on `46737c8` (mocked Meta) |
| Isolated QA for the new API bundle | RUNNING | version `b64dd18b` |
| Live handset acceptance (critical rows below) | PARTIAL | journeys below; Business App checks still open |
| Rollback | PASS (synthetic) | schema compatibility proven; emptying the coexistence setting leaves the original number and Admin working (unit test) |
| Production settings and webhook for the second number | PENDING | after the gates above |

## C01-C20

Critical means a failure would lose orders, message the wrong person, charge money or damage existing chats.

| Gate | Class | State | Why |
|---|---|---|---|
| C01 Business App stays connected | Critical | PASS | staff sent from the Business App on 2026-12-28 while the API stayed connected |
| C02 Chat history accessible | Noncritical | PENDING | the bot neither reads nor writes history |
| C03 Incoming on both | Critical | PASS | owner screenshot: the customer's messages and receipt are visible in the Business App, 15:35 PKT |
| C04 API replies appear in app | Critical | PASS | owner screenshot: the bot's API replies are visible in the Business App, 15:35 PKT |
| C05 Manual replies reach customer | Critical | PASS | manual reply reached the tester handset, 15:32 PKT |
| C06 Manual replies produce echoes | Critical | PASS | staging received and applied the echo, 15:32 PKT |
| C07 Manual reply after 24 h | Noncritical | PENDING | Business App behaviour; needs elapsed time; the bot sends nothing here |
| C08 After free window | Noncritical | PENDING | same; automated sends outside the window are blocked in code and tested synthetically |
| C09 No API charge for manual messages | Critical | PASS (re-check after release) | Meta pricing at 15:38 PKT, after the 15:32 manual message: regular volume 0, cost 0; Meta analytics can lag |
| C10 Manual replies do not extend API window | Noncritical | PENDING | the free guard reads only customer messages and Meta pricing evidence |
| C11 Contacts accessible | Noncritical | PENDING | no import or sync into GFS |
| C12 Calls stay in app | Noncritical | PENDING | the bot handles no calls |
| C13 Web and companions | Noncritical | PENDING | staff convenience |
| C14 Catalogue, status, labels, quick replies | Noncritical | PENDING | Business App features the bot does not use |
| C15 Takeover stops the bot | Critical | PASS | the tester's next message was recorded as SUPPRESSED_COEX and nothing was sent |
| C16 Existing chats trigger no automation | Critical | PENDING (mock pass) | unrelated chats |
| C17 Receipts and media | Critical | PASS | tester receipts were stored and approved for both methods; payment QR delivered and read |
| C18 Production number unchanged | Critical | PASS (documentary, re-verify after release) | |
| C19 No history import | Critical | PASS | no history import: code disabled, and only the message-echo field has been received |
| C20 | as recorded in COEX-022 | PASS | |

## Live journeys on coexistence staging (registered tester, 2026-12-28)

| Journey | Result |
|---|---|
| English fertilizer COD | PASS on `5aef449` |
| Urdu seeds COD, shared-fee button, city gives the province | PASS on `46737c8` |
| English Advance, JazzCash, receipt, Admin approval to PAID | PASS on `46737c8` |
| Urdu Advance, Easypaisa, receipt, Admin approval to PAID | PASS on `46737c8` |

Receipts were labelled synthetic images; no money moved. Meta pricing observed: 0 paid messages, cost 0 (last reading 15:38 PKT).

## Findings, both pre-existing shared behaviour

- A repeat customer's record carries no WhatsApp ID, so the "payment received" confirmation is skipped with `PAYMENT_CONFIRMATION_RECIPIENT_UNVERIFIED`. First-order confirmation on the coexistence number is therefore not yet proven live. Follow-up.
- With two advance orders open, a receipt is kept for manual matching; typing the order number does not attach it. Sending the receipt again after one order is paid attaches it. Follow-up.
