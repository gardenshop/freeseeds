# Activation packages (prepared, nothing enabled)

Each switch is a production configuration change. It needs its own release configuration, manifest and owner approval. Order: label release first, then one activation at a time, each observed for 24 hours.

## A. 30-minute payment workflow

| Item | Value |
|---|---|
| Change | API `PAYMENT_AUTOMATION_V2_ENABLED` and `PAYMENT_REMINDERS_V2_ENABLED` from `false` to `true`, together |
| Before | Stage 1 accepted (GFS-STABLE-V2.0); one authorized controlled test under GFS-TEST-SAFETY-001 |
| Behaviour | Payment options are a reply and reach every customer; +10, +25 and expiry messages go only where verified free; expiry never depends on a message |
| Check after | One schedule per new order; no message to paid, held, cancelled or test orders; skipped reasons recorded; 0 paid messages in Meta |
| Off | Set both back to `false`. Open schedules stop sending; no data is removed |
| Approval | "Prepare activation of the 30-minute workflow with one controlled test" |

## B. Shipment notices

| Item | Value |
|---|---|
| Change | API `SHIPMENT_NOTIFICATIONS_ENABLED` from `false` to `true` |
| Before | Corrected customer label released; operator saves the customer image per parcel; separate owner activation approval |
| Behaviour | At most one notice per shipment event; free-only; only the current customer image; nothing for historical, held or test orders |
| Check after | Each notice or skip has a record; 0 repeats; 0 unknown sends retried; 0 paid messages in Meta |
| Off | Set back to `false`. Nothing queued is sent later without it |
| Approval | "Prepare activation of shipment notices" |

Reach limit for both: proactive messages need free-window proof, which exists only for chats that came from an ad and ends seven days after the first reply.

Still off and not packaged: automated postal retrieval, CAPI, order-intent automation, Bank Transfer.
