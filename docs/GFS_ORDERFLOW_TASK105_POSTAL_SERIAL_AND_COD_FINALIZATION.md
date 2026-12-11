# Task105: postal serial and automatic COD finalization

Candidate commit `dacbea0` (branch `codex/gfs-next-v2`). Not deployed. Live is unchanged: API `89104d92`, Admin `55cd5d8a` (a600bb2).

## Done
- Admin timeline `a600bb2` deployed as Admin `55cd5d8a` (rollback `f54f7c84`). Live manifest updated; drift check: NO_DRIFT. Browser walk-through of the page: BLOCKED (Chrome MCP did not connect).
- Expiry root cause of `FS-H2G7-8GJG-TEHC`: no fallback authorization existed (authorization was recorded only on an Advance tap), and the summary disclosed neither the COD amount nor the 30-minute consequence. In the 30-minute workflow there was also no Confirm Order step before the options.
- Fix (candidate): the Order Summary now carries concise EN/UR COD terms; the order and intent are created on a valid Confirm Order tap; that tap records the authorization (`CONFIRM_ORDER`) with the SHA-256 of the exact text shown, the amounts and the terms version. Typed text never authorizes. The payment-option layout is unchanged. An Advance tap still records a second-chance authorization. Receipt, cancelled, paid, held/test and ineligible orders stay protected by the existing conversion guards. No retrospective conversion.
- Public article number: 11 characters, `^(VPL|RGL)[0-9]{8}$` (prefix + YYMM + 4-digit sequence), from the same atomic Asia/Karachi monthly sequence (0001-9999, no reuse, no wraparound). The 14 existing references keep their immutable stored strings and are shown through the derived public number, so no migration is needed. An assigned number is refused as postal tracking (`ASSIGNED_ARTICLE_NOT_POSTAL_BOOKING`).

## Not done
- Immediate customer label automation (API-side renderer, durable outbox, bounded retry, visible state): NOT STARTED.
- Postal tracking connector (adapter, event storage, scheduler, import, notification engine): NOT STARTED.
- Admin browser verification of the timeline and the order/conversation views: BLOCKED.
- Task103 Meta billing audit: BLOCKED.

## Evidence
vitest 940/940 (79 files); runtime 120/120; tsc, eslint, npm audit clean; wrangler dry-run PASS for both Workers.
API bundle `aed873b0bd63742b3d429cd847ba45467bfb3b72a621a052dee1128c6a75d5fc`; Admin bundle `e72c804b4660803df351cb835344f7c80fc5e9f117478283d46cdffc25e40521`. No migration. Rollback: API `89104d92`, Admin `55cd5d8a`; never reverse D1.
