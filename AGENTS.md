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
- **GFS-FLOW-001:** revised Flow (001A) is design only until owner approval; new prices are not live and its Meta drafts are never published (`docs/GFS_FLOW_001_DESIGN.md`). Full rule in `rules.md`.
- **GFS-FLOW-002 / GFS-PRICING-VERSIONS-001:** native Flow implemented but off; V2 prices apply only after the Admin activation in a coordinated release; old quotes keep their amounts; activate V1 before any rollback. Full rule in `rules.md`.
- **GFS-FLOW-003:** owner chose the new prices; V2 waits until the running ad states them (`docs/GFS_FLOW_003_LAUNCH.md`).
- **GFS-HONOURED-AD-PRICE-001:** fertilizer Rs.350; customers from the listed older ads keep Rs.250; set the list before activating V2. Full rule in `rules.md`.

- **GFS-FLOW-ENTRY-001:** one bilingual Flow invitation replaces the language buttons and the separate form invitation; candidate until the owner approves its commit. Full rule in `rules.md`.

- **GFS-NO-WAIT-TIMERS-001:** no automatic COD and no payment reminders; one recovery reply per 5 minutes. Full rule in `rules.md`.

- **GFS-FLOW-CLOSE-001:** text-only welcome with accurate charges; truthful cancellation messages. Full rule in `rules.md`.

- **GFS-FLOW-LIVE-ACCEPTANCE-001:** 5-minute pause after a staff reply; "Rs." in English; classify only proven test orders. Full rule in `rules.md`.
- **GFS-SMART-WELCOME-001:** short source-based welcome; prices live in the Flow. Full rule in `rules.md`.

- **GFS-SMART-REMINDER-001:** one reminder, free ad window only, A/B for three days, off unless `reminder.smart` turns it on. Full rule in `rules.md`.
- **GFS-LEAD-FUNNEL-001:** record observable form steps without customer data; never claim the unobservable; no cohort takes the form away. Full rule in `rules.md`.
- **GFS-FLOW-003 corrections:** Flow closes on Confirm Order; only enabled payment methods are named; one follow-up pointer per five minutes. Full rule in `rules.md`.
- **GFS-WA-VIDEO-ASSISTED-ORDERING-001:** guide video welcome is off until the owner approves video and release; sent once, never blocks ordering. Full rule in `rules.md`.
- **GFS-WA-NO-SILENT-FAILURE-001:** every customer message gets a reply or a reason visible in Admin; never pay to clear it. Full rule in `rules.md`.
- **GFS-WA-FIRST-ORDER-INVITATION-001 / GFS-WA-ORDER-SUMMARY-001:** every new customer's first message gets the order invitation; form orders get one itemized summary from the stored order. Full rules in `rules.md`.
