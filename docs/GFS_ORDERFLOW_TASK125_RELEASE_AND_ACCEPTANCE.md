# GFS-ORDERFLOW-TASK125 release and live acceptance (2026-12-23)

## Release (owner-approved exact artifact bf75032)
- Dry-run from a clean archive of bf75032: API 147a4f2b...ac6c5, Admin 5af40b7b...15490, identical to the approved hashes.
- Pre-deploy: live API 2fcd99b4 / Admin fafa2563; Cloudflare account cb5066a6 (Get Free Seeds) pinned; 17 approved payments, 0 amount mismatches; DLQ/dead-letter rows historical only (Oct 17 - Dec 1); Time Travel bookmark 00000497-0000027a-0000514a-d9a1389042b00fb6072535b58a562622. Drift was NO_DRIFT except the system-written `whatsapp.pricing_month` row (Meta pricing snapshot).
- Deployed with `--keep-vars --strict`, no migration: API 34b2914d-67a4-44f4-ad4d-86807f28396b, Admin ff34d927-e808-4335-8f3b-66a97c65bd51. /health ok. New manifest GFS-V2-TASK125-LIVE = NO_DRIFT. Rollback API 2fcd99b4-e820-40fb-ad57-c351162f57a0, Admin fafa2563-d755-41af-8190-6695f9b847f4.
- Queues getfreeseeds-events-staging and its DLQ exist; no new genuine expiry after deploy.

## Live acceptance
- BLOCKED (owner device): the WhatsApp Web session open in the owner Chrome is a personal profile, not 03354299783 or 03034901810 (the first appears there as a contact). Tester identity cannot be verified from the signed-in profile, so no protected test was started, no test flag or window was changed, and nothing was sent. A page snapshot taken to check the profile also listed the chat list; it was not used or stored (rule: never snapshot the chat list).
- Real-time lifecycle on genuine traffic: observe read-only from new orders after 2026-12-23 ~12:30Z (T0 = order creation, no automatic expiry, review instead). Not yet evidenced.

## Not done
- Offer Design 03: deferred by the owner ("pending now").
- Meta display names (WhatsApp Manager banner: not approved) need owner action in Phone numbers.
- D1 cost review beyond Task122 aggregation: no new cheap statistics available; no scan was run.
