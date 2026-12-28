# GFS-WA-COEX-027: launch gates and acceptance register (2026-12-28)

Status: **NO-GO**. Production unchanged (API `bdfd391b`, Admin `c90a8ad6`, schema 0076). Candidate `5aef449`. Campaign unpublished.

This register also serves as the register named by GFS-COEX-FREEZE-RELEASE-GATE-001.

## Pre-release gates

| Gate | State | Evidence |
|---|---|---|
| Full regression | PASS | 1,534/1,534 (synthetic) |
| Parity with live, original number | PASS | 232/232 steps identical (synthetic) |
| Parity with live, coexistence route | PASS | only the start rule differs (synthetic) |
| Live code on the upgraded schema | PASS | 1,400 pass unedited; the migration-list file passes 50/50 with only 0077 and 0078 added to its list in a temporary copy |
| Recovery rehearsal, migrations 0054-0078 | PASS | verified 0053 backup: integrity ok, 0 foreign-key violations, objects and totals unchanged |
| Backup vault access | PASS | owner, SYSTEM and Administrators only; 22/22 file hashes unchanged. The vault is a junction to F:, which GFS-STORAGE-ALLOCATION-001 does not allow; open |
| Unified Admin, both numbers, real Workers | RUNNING | runtime harness with two-number journeys |
| Isolated QA for the new API bundle | RUNNING | |
| Live handset acceptance (critical rows below) | BLOCKED | tester reply cap has 12 of 50 left; handset actions needed |
| Rollback | PARTIAL | schema compatibility proven; the settings-off step is not rehearsed |
| Production settings and webhook for the second number | PENDING | after the gates above |

## C01-C20

Critical means a failure would lose orders, message the wrong person, charge money or damage existing chats.

| Gate | Class | State | Why |
|---|---|---|---|
| C01 Business App stays connected | Critical | PARTIAL | the number must stay usable by staff |
| C02 Chat history accessible | Noncritical | PENDING | the bot neither reads nor writes history |
| C03 Incoming on both | Critical | PARTIAL | staff must see what customers send |
| C04 API replies appear in app | Critical | PENDING | needed to supervise and take over |
| C05 Manual replies reach customer | Critical | PENDING | human support |
| C06 Manual replies produce echoes | Critical | PENDING (mock pass) | takeover depends on the echo |
| C07 Manual reply after 24 h | Noncritical | PENDING | Business App behaviour; needs elapsed time; the bot sends nothing here |
| C08 After free window | Noncritical | PENDING | same; automated sends outside the window are blocked in code and tested synthetically |
| C09 No API charge for manual messages | Critical | PENDING | unexpected charges |
| C10 Manual replies do not extend API window | Noncritical | PENDING | the free guard reads only customer messages and Meta pricing evidence |
| C11 Contacts accessible | Noncritical | PENDING | no import or sync into GFS |
| C12 Calls stay in app | Noncritical | PENDING | the bot handles no calls |
| C13 Web and companions | Noncritical | PENDING | staff convenience |
| C14 Catalogue, status, labels, quick replies | Noncritical | PENDING | Business App features the bot does not use |
| C15 Takeover stops the bot | Critical | PENDING (mock pass) | bot must not talk over staff |
| C16 Existing chats trigger no automation | Critical | PENDING (mock pass) | unrelated chats |
| C17 Receipts and media | Critical | PENDING (mock pass) | payments |
| C18 Production number unchanged | Critical | PASS (documentary, re-verify after release) | |
| C19 No history import | Critical | PENDING (mock pass; disabled in code) | privacy |
| C20 | as recorded in COEX-022 | PASS | |

Also critical and not yet run live on the candidate: English and Urdu COD and Advance journeys, each enabled payment method, returning customer and repeat order.
