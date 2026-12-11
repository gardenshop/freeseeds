# Task103: account-specific free-messaging verification

Date: 2026-12-11 (UTC). Owner decision: all GFS communication begins after customer contact (ads, referrals, inbound); use actual Meta account billing evidence; no global 1,000 cap; no monthly-tier reservation development or activation.

## 1. Meta account billing audit: BLOCKED (browser)
The Chrome DevTools MCP failed to connect (CONNECT_TIMEOUT), so WhatsApp Manager pricing analytics, Billing Hub, invoices and pending charges could not be read. The Graph call `GET /{WABA_ID}?fields=id,name,service_pricing_policy` needs the Meta access token, which agents never read; it is not run. No Meta figure is reported and none is estimated. D1 outbound rows are not delivered or billable messages.
Exact steps for the owner (or retry once the browser MCP reconnects): in the signed-in Meta Business profile (business `568026370701542`), open WhatsApp Manager > Insights/pricing analytics for the registered sender and read, for October, November, December month-to-date, the last 7 days and since 2026-12-09: delivered messages and cost by pricing type (free entry point, free customer service, regular), category (service, utility, marketing, authentication) and Meta Business Agent; then Billing Hub invoices and pending charges. Record only aggregates.

## 2. Policy interpretation (unchanged from Task102, now scoped to this account)
Customer-initiated contact opens the 24-hour customer service window (message format). A qualifying click-to-WhatsApp ad referral opens a free entry point (up to 7 days; proof comes from the referral plus the provider pricing callback `free_entry_point`). An ordinary inbound or referral alone does not prove FEP. The ordinary monthly service tier and any account-specific exemption (`service_pricing_policy`: PAID_EXEMPT vs REGULAR) are not verified here and are not used by the guard. No global cap is applied by the code or this record. No Meta setting or billing change was made; Business Agent stays off.

## 3. The nine blocked reminder stages (genuine orders; D1, no personal data)
All nine `FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED` stages belong to three orders, none with any stored free-messaging evidence (no referral, pricing or FEP record on the conversation):
- `FS-4YT1-0GG4` and `FS-ASEW-39BJ`: the tester's own chat orders (owner tests, not ad contacts): blocked correctly (6 stages).
- `FS-Z8WC-HB77` (2026-12-10 05:48 UTC, 3 stages): no referral evidence stored, and the inbound was fresh (service window open). Whether it came from an ad cannot be proven from D1 because raw webhook payloads are not stored (hashes only). Same-hour ad conversations did carry full CTWA evidence, so capture was working. Verdict: not proven free-eligible; no repair prepared; eligibility is not inferred.
Genuine ad conversations with full evidence (referral `CTWA_AD`, pricing `free_entry_point`, FEP `CTWA_AD`) all had their reminders sent when still unresolved; the rest were already confirmed or cancelled. Two ad conversations (`FS-D7AZ-CG1X`, `FS-TCQ3-TMGF`) hold a referral but no pricing record and were suppressed as already resolved, so they do not show a blocked free message. Result: no genuine free message was found blocked; no code change, candidate or manifest.

## 4. Reminder reconciliation (genuine orders, 2026-12-11 06:50 UTC)
35+ genuine intents (activation to now). Stage rows by outcome:
| Stage | Sent | Pending (not due) | Already resolved | Policy block | Payment-review protected | Under review | Recipient unavailable | Overdue |
|---|---|---|---|---|---|---|---|---|
| T+10 | 10 | 0 | 25 | 3 | 1 | 0 | 1 | 0 |
| T+20 | 6 | 1 | 14 | 2 | 1 | 0 | 0 | 0 |
| T+25 | 9 | 1 | 25 | 3 | 1 | 0 | 1 | 0 |
| T+30 | 9 | 1 | 25 | 1 | 1 | 2 | 1 | 0 |
Total sent 34 (up from 25 at Task102; the new chains are post-release 2026-12-11 04:21 and 05:38 UTC and one in progress). Messages with a delivery record: T+10 8 read + 2 delivered; T+20 4+2; T+25 7+2; T+30 7+2: every sent reminder reached delivered or read; provider failures 0. The 13:01 UTC 2026-12-10 COD 375 conversion stands (authorized 12:31; 3 reminders delivered; one conversion). No duplicates, no silent expiries, no overdue stages. Main queue: one consumer. DLQ: no consumer (not inspected for contents). No causal attribution to conversions is claimed.

## 5. Protection
No deployment, flag or configuration change. NO_DRIFT, API 200, Admin 302 (Access) at 06:51 UTC; GitHub `gardenshop`; API `89104d92`, Admin `f54f7c84`, schema 0061. Tests unchanged (931/931, runtime 120/120; no code changed).

## 6. Task102/103 requirements
| Requirement | Result |
|---|---|
| Admin e9095dc, K140 classified, analytics excluded | PASS |
| Meta account billing analytics, invoices, service_pricing_policy | BLOCKED (browser MCP down; token not read) |
| No global 1,000 cap applied; monthly tier not enabled | PASS |
| Nine blocked reminders explained | PASS (6 tester chats; 3 Z8WC unproven, no repair) |
| Reminder reconciliation, no duplicates/silent expiry/overdue | PASS |
Acceptance unchanged: 38/44 (86.4%); operational scope 30/30.
