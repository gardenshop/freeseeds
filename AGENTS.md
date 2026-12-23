**GFS-PRODUCTION-FREEZE-001 (highest priority):** production is frozen as GFS-STABLE-V1. Do not modify, redeploy, migrate or reconfigure it without the owner's explicit approval of a fully tested replacement. Full rule: top of `rules.md`.

Read `rules.md` before doing anything.

- Then read only what the task needs: the newest section of `docs/STATUS.md`, the matching task report in `docs/`, and searched entries from `docs/PLAN.md`, `docs/RESOURCE_REGISTRY.md`, `docs/DECISIONS.md` and `docs/archive/`.
- Current task record: `docs/GFS_ORDERFLOW_TASK074_FINAL_RELEASE.md` (branch `codex/gfs-next-v2`).
- Preserve the new-number WhatsApp lock and Hoja Seeds zero-connection rule.
- Verify external dashboard account identity before every mutation and record the result.
- Do not expose secrets or real customer data in source, logs, screenshots, tests, or documentation.
- **GFS-ADS-READONLY-001:** all active ads are strictly read-only: no edit, pause, restart, duplicate, replace, publish, or change to anything that affects their delivery. Full rule in `rules.md`.
- **GFS-CAPI-DATA-001:** one conversion dataset, order-bound verified attribution, opt-out respected, sending off. Full rule in `rules.md`.
- **GFS-CAPI-EVENTS-001:** durable deduplication, never retry an uncertain send, one guarded test send per type. Full rule in `rules.md`.
- **GFS-CAPI-CONVERSIONS-001:** Purchase only for received money, LeadSubmitted only for explicit COD, seven-day event age, hashed-phone path off, one dataset, D1 kill switch. Full rule in `rules.md`.
- **GFS-HISTORICAL-COD-RECON-001:** dispatch records are read-only; one tracking number is one parcel; PAID only with a real MO number and receipt date; private records stay out of this repo. Full rule in `rules.md`.
- **GFS-HISTORICAL-RCV-SETTLEMENT-001:** historical workbook money settles only through the 0071 ledger; payment date is dispatch plus 3 days, marked ESTIMATED, never sent to Meta. Full rule in `rules.md`.
- **GFS-COD-SYNC-001:** daily 11 PM read-only workbook sync through a signed narrow endpoint; only changed received amounts; never auto-reverse; estimated dates never reach Meta. Full rule in `rules.md`.
- **GFS-COD-SYNC-002:** optional "RCV Date" column gives the actual payment date; failed or missed runs and held money show in Admin; unchanged runs write no order or payment. Full rule in `rules.md`.
- **GFS-COD-FINANCE-001:** COD fee Rs 125 added once, commission Rs 75, RCV is net; mismatches held; one order settled once; conversion value is the customer payment. Full rule in `rules.md`.
- **GFS-COD-SYNC-003:** the installer keeps an existing task; only the owner enables signed-out running. Full rule in `rules.md`.
- **GFS-CUSTOMER-MESSAGE-001:** never message customers about measurement or testing, and add no consent step to checkout. Full rule in `rules.md`.
- **GFS-COD-SYNC-004:** catch-up after a missed run; an amount difference settles only with the owner's recorded acceptance. Full rule in `rules.md`.
- **GFS-CAPI-RECOVERY-001:** temporary Meta faults pause and resume with a new event; persistent errors halt; no event is ever resent; campaign attribution only from evidence. Full rule in `rules.md`.
- **GFS-ADS-OPT-033:** a limited exception allows only the two named campaigns' performance goal to change to messaging leads; it is locked in Ads Manager today, and replacements need approval. Full rule in `rules.md`.
- **GFS-REPLY-RECOVERY-001:** unanswered actionable messages are recovered once, inside the free window, never after STOP; campaign results are compared from matched records only. Full rule in `rules.md`.
- **GFS-PAYMENT-EVIDENCE-001:** approve money only against wallet or bank history; Purchase only for verified, click-identified, recent payments. Full rule in `rules.md`.
- **GFS-CAPI-RECOVERY-001:** click id first; hashed-phone matching only while the owner has set `capi.phone_match` to `ON`; WhatsApp replies are free-only. Full rules in `rules.md`.
- **GFS-FREE-MESSAGING-001:** free-only replies; an ad referral opens the free window with or without a click ID; a charge pause never stops verified free replies; the free-window record is never dropped mid-chat; monthly quota is read in the WhatsApp account timezone. Full rule in `rules.md`.
- **GFS-WA-RELIABILITY-001:** a saved step is not a delivered reply; declare recovery only from customer outcomes; re-ask a blocked question before taking an answer; roll back only to a tagged free-only version. Full rule in `rules.md`.
- **GFS-WA-QA-001:** test WhatsApp checkout only on the isolated `getfreeseeds-api-qa` environment (mocked Meta, synthetic numbers, fail-closed); a QA pass is never proof of free production delivery. Full rule in `rules.md`.
- **GFS-CAPI-ACCEPTANCE-001:** `capi.phone_match=ON` releases all eligible phone-matched events, not one; keep it off; canaries use a single-event authorization. Full rule in `rules.md`.
- **GFS-CAPI-SINGLE-EVENT-001:** a hashed-phone canary is one owner-authorized `capi.single_event` row: one order, one attempt, closes itself. Never use `capi.phone_match=ON` for a canary. Full rule and rollback in `rules.md`.
- **GFS-WA-QA-001 (sender and recipient):** test recipients are not senders; no Hoja or production sender in QA; real Meta QA only through the restricted transport. Full rule in `rules.md`.
- **GFS-WA-META-042:** no Pixel or dataset change on a published ad; never send from the QA app offered Meta test sender. Full rule in `rules.md`.
- **GFS-WA-META-043:** the +1 555 897 9372 test sender is Hoja-branded and must not be used; run the runtime harness with TEMP on an SSD. Full rule in `rules.md`.
