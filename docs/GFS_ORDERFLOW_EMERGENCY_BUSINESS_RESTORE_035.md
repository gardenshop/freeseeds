# GFS ORDERFLOW Emergency Business Restore 035

**BLOCKED. No rollback or production mutation was performed.**

- Historical API `8e9c3192-7206-4342-ad54-b0730cbe6138` was available and previously assigned 100%, but predates full-body Recovery durability and had unsafe payment-choice recovery/provider configuration for the current retained backlog.
- The initially supplied Admin UUID ending in `c36c` was not found; the corrected historical version is `3e4b7c26-c36d-4d1c-baeb-d26629a9b4a1`. No version was deployed.
- Preserve the Recovery API `4aabf445-9a2e-4554-9db7-c23cec6578cf` and Admin `de4ee5b1-9754-41b0-a6a7-9b213bf87046` assignments, all retained payloads/markers, financial/COD holds, backups, restore targets and private lead export. No database rewind, replay, CAPI, Meta Agent or paid fallback.
- The private export is `%LOCALAPPDATA%\GFS-Orderflow-D1Vault\GFS-Recovery-Leads-03-Dec-2026-to-Current.xlsx`, with cutoff `2026-12-04T16:44:02.142Z`, 454 identifiable leads and 97.9% inbound body coverage. Twelve pre-Recovery D1 references remain unresolved separately; do not assume loss or fabricate their bodies.
- Existing order intake stopped at `2026-12-03T07:36:41Z`; no live restoration has been verified. Recommend owner pause affected advertising until a safely tested candidate has actual free-delivery and customer-processing acceptance. Do not change campaigns without separate approval.
