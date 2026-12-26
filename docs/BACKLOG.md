# GFS ORDERFLOW Backlog

Items deferred by the owner. Each ships only inside the next necessary API release, as part of its candidate, full isolated QA and exact owner approval. Nothing here is a reason to deploy on its own.

| Id | Item | Source | Change | Notes |
|---|---|---|---|---|
| BL-001 | Typed-cancel reply shows the WELCOME promotional banner (painted "Apply on WhatsApp" button) | Task146 F1, Task147 section 3 | `guidedReplyMediaKey` (`apps/api/src/index.ts`): drop the `normalized === "CANCEL"` condition; WELCOME stays on entry to Language | Cosmetic; deferred by owner in Task148. Add one exact test (CANCEL returns no media). Changes the API hash. |
| BL-002 | Drift check flags the hourly `whatsapp.pricing_month` meter as `configuration` drift | Task147 | `scripts/verify-gfs-stable-v1.mjs`: exclude that runtime row from the `configuration` fingerprint | Tooling only; no production effect. Until then compare per row (GFS-TASK147-PROTOCOLS-001). |
| BL-003 | Typed text at the payment options never confirms; most no-choice orders end in review | Task152 | Owner decides: button guidance in the reply, or an explicit typed COD keyword (needs a GFS-DIRECT-COD-CONFIRMATION-001 change) | Changes the API hash; EN/UR exact tests. |
| BL-004 | Reminder "Allow COD" consent is recorded as `PAY_ADVANCE`; reason `FALLBACK_NOT_DELIVERABLE` used for no-consent reviews | Task152 | Own consent action; separate review reason for no consent | Reporting clarity; changes the API hash. |
| BL-005 | Reviewed orders get no T+30 message | Task152 | Owner decides whether a free-only final notice is sent | Customer-visible wording needs approval. |
| BL-006 | Legacy `PAYMENT_CHOICE_RECOVERY_ENABLED=true` is dormant for intent orders | Task152 | Set `"false"` after the freeze | Config-only; owner approval. |
