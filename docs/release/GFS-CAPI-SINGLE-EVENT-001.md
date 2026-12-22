# GFS-CAPI-SINGLE-EVENT-001 runbook

Sends one owner-authorized hashed-phone conversion event. No migration and no new variable or secret.

## Release

- Needs the owner's approval of the exact commit. Deploy from a clean worktree at that commit, with `--keep-vars --strict`.
- Deploying sends nothing: with no `capi.single_event` row the new code is idle.
- After deploy: health is ready, all production variables unchanged, `capi.delivery` still `ON`, `capi.phone_match` still unset.
- Rollback: deploy the previous version. It ignores the row, and already excludes `META_CAPI_PHONE_*` rows from its halt checks. Never reverse D1.

## Arm (one owner authorization = one run of this statement)

Replace the four placeholders. `expiresAt` is ISO UTC, at most 72 hours ahead and before the event's own send-before time. Use a new `id` each time.

```sql
INSERT INTO configuration(key,value,environment,updated_at)
VALUES('capi.single_event',
  json_object('state','ARMED','id','<new-random-id>','order','<order number>','event','Purchase','valuePkr',<amount>,'expiresAt','<ISO UTC>'),
  'production',strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
WHERE json_extract(configuration.value,'$.state')='CLOSED';
```

It changes nothing while another authorization is ARMED or CLAIMED. The next scheduled minute acts on it.

## Check

```sql
SELECT value FROM configuration WHERE key='capi.single_event';
SELECT event_name,send_status,last_error,last_response,sent_at FROM capi_events WHERE event_id='bm_purchase_<order number>';
```

| `outcome` | Meaning |
|---|---|
| `SENT` | Meta answered 200 with `events_received: 1` |
| `FAILED` | Meta refused it |
| `UNKNOWN_ACCEPTANCE`, `INTERRUPTED` | May or may not have arrived. Check Events Manager. Never resend |
| anything else | Nothing was transmitted; the value names the reason |

## Revoke before it is taken

```sql
UPDATE configuration SET value=json_set(value,'$.state','CLOSED','$.outcome','REVOKED')
WHERE key='capi.single_event' AND json_extract(value,'$.state')='ARMED';
```

`capi.delivery` = `OFF` also stops it.
