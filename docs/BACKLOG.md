# GFS ORDERFLOW Backlog

Items deferred by the owner. Each ships only inside the next necessary API release, as part of its candidate, full isolated QA and exact owner approval. Nothing here is a reason to deploy on its own.

| Id | Item | Source | Change | Notes |
|---|---|---|---|---|
| BL-001 | Typed-cancel reply shows the WELCOME promotional banner (painted "Apply on WhatsApp" button) | Task146 F1, Task147 section 3 | `guidedReplyMediaKey` (`apps/api/src/index.ts`): drop the `normalized === "CANCEL"` condition; WELCOME stays on entry to Language | Cosmetic; deferred by owner in Task148. Add one exact test (CANCEL returns no media). Changes the API hash. |
| BL-002 | Drift check flags the hourly `whatsapp.pricing_month` meter as `configuration` drift | Task147 | `scripts/verify-gfs-stable-v1.mjs`: exclude that runtime row from the `configuration` fingerprint | Tooling only; no production effect. Until then compare per row (GFS-TASK147-PROTOCOLS-001). |
