**GFS-PRODUCTION-FREEZE-001 (highest priority):** production is frozen as GFS-STABLE-V1. Do not modify, redeploy, migrate or reconfigure it without the owner's explicit approval of a fully tested replacement. Full rule: top of `rules.md`.

Read `rules.md` before doing anything.

- Then read only what the task needs: the newest section of `docs/STATUS.md`, the matching task report in `docs/`, and searched entries from `docs/PLAN.md`, `docs/RESOURCE_REGISTRY.md`, `docs/DECISIONS.md` and `docs/archive/`.
- Current task record: `docs/GFS_ORDERFLOW_TASK055_PRODUCTION_FREEZE_NEXT_STAGE.md` (in `.task049-rendering-release` until merged into this folder).
- Preserve the new-number WhatsApp lock and Hoja Seeds zero-connection rule.
- Verify external dashboard account identity before every mutation and record the result.
- Do not expose secrets or real customer data in source, logs, screenshots, tests, or documentation.
