# Task075: protected test limitation, final acceptance status

Written for: you, as owner. Work on 2026-12-09, 10:15 to about 10:25 UTC. No deployment, migration, setting, message or production write. Drift check: NO_DRIFT at 10:15 UTC.

## Result

**Gates stay 34/44 (77%); none closed.** Live acceptance cannot complete yet: it opens at 16:03 UTC (21:03 Pakistan) and needs 500 replies (last count 176). Nothing was polled or generated to hurry it.

## Protected test limitation: cause and prepared fix

A held test order cannot run reminders or expiry because three triggers from migration 0053 refuse exactly those writes: the reminder job, the reminder message, and the change to EXPIRED. The app also switches the workflow off for held test orders.

Prepared, **not adopted** (files in `docs/release/proposals/`):

| Item | What it does |
|---|---|
| `0061_test_order_intent_lifecycle.sql` | Replaces the three triggers with the same rules plus three exceptions. Each needs `test_order=1`, the hold set, a matching request, and no receipt, COD or payment evidence. Expiry is allowed only after the recorded deadline |
| `task075-test-lifecycle-switch.patch` | New `ORDER_INTENT_TEST_LIFECYCLE_ENABLED` (default off). With it on and `TESTER_ONLY`, only the configured tester's held test order enters the workflow. An ordinary customer never gets a test order |

Still blocked on a held order (tested): payment approval, receipts, COD, PAID, packing, dispatch, settlement, quote change, shipment notices, CAPI and any other message kind. Revenue reporting already excludes test orders.

## Why it is not in the candidate

It replaces triggers, so it breaks the additive-only migration guards (4 existing tests) and the recovery rehearsal would have to be repeated with your passphrase. Adopting it changes `449b506`, needs a new manifest, a new approval and a rollback rehearsal. I left the candidate, its 847 tests and its manifest untouched. Decision for you: adopt it (a new candidate follows, ready within one task), or use the package B1 exception (one unheld order from your phone).

## Evidence (synthetic, controlled clock, real migrations and real expiry and reminder code)

`tests/test-order-intent-lifecycle.test.ts`, 11 tests, English and Urdu: T+10 and T+25 queued once at their times and not before; a repeated event queues nothing more; no early expiry (also refused by the trigger on a direct write); expiry at T+30 once with the hold kept and one audit; T+30 notice queued; receipts refused before and after expiry on a held order; payment, COD, packing, quote and foreign jobs refused; an ordinary order behaves as before.
Not covered (stays open): method switching and a late receipt through the live webhook path on a held order, and the whole workflow through the Worker runtime. These need the patch applied in a runtime acceptance run before any production test.

## Checks

Tests 858/858 (847 + 11), type check pass, lint pass on the new test. Runtime 98/98 and protected 923/923 are unchanged because no application code or migration changed; not rerun.

## Requirements

| Task section | Status |
|---|---|
| 1 No repeated work; drift | PASS (NO_DRIFT at start; end in STATUS) |
| 2 Final live acceptance | BLOCKED until 16:03 UTC and 500 replies |
| 3 Test limitation | PARTIAL: cause found, fix built and tested synthetically, not adopted; runtime path and production authorization open |
| 4 Combined release, browser | NOT STARTED this task; browser acceptance of the label still open |
| 5 Automation activation | BLOCKED on approvals; unchanged |
| 6 S0–S9 | FAIL as a whole: 34/44 |
| 7 Approval package | PARTIAL: package updated with this decision; V2.0 tag BLOCKED |
| 8 Zero regression | PASS |
| 9 Pulse | PARTIAL: gaps between reports exist; only printed clock times were used |
