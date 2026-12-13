import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type WranglerConfig = {
  name: string;
  account_id: string;
  workers_dev?: boolean;
  preview_urls?: boolean;
  triggers?: Record<string, unknown>;
  d1_databases: Array<Record<string, unknown>>;
  r2_buckets: Array<Record<string, unknown>>;
  queues: Record<string, unknown>;
  vars: Record<string, string>;
  routes?: unknown;
};

const readConfig = (path: string) => JSON.parse(readFileSync(path, "utf8")) as WranglerConfig;

describe("Task027 recovery deployment profiles", () => {
  it("keeps API on the effective Worker/D1/Queue/R2/Cron while preserving signed inbound and suppressing outbound", () => {
    const config = readConfig("apps/api/wrangler.cutover-recovery-027.jsonc");
    expect(config).toMatchObject({
      name: "getfreeseeds-api-staging",
      account_id: "cb5066a6d71ecdee0bd7ed8aacb4d3c2",
      workers_dev: true,
      preview_urls: false,
      triggers: { crons: ["* * * * *"] },
      d1_databases: [{ binding: "DB", database_name: "getfreeseeds-staging", database_id: "17b7e9f6-e08b-4bff-a756-10de30b49ab1" }],
      r2_buckets: [{ binding: "RECEIPTS", bucket_name: "getfreeseeds-receipts-staging" }],
      queues: { producers: [{ binding: "EVENTS", queue: "getfreeseeds-events-staging" }], consumers: [{ queue: "getfreeseeds-events-staging", dead_letter_queue: "getfreeseeds-events-staging-dlq" }] },
      vars: { RECOVERY_MODE: "true", META_PROVIDER_ENABLED: "true", META_CAPI_ENABLED: "false", WHATSAPP_TEST_RELAY_ENABLED: "false", ORDER_INTENT_AUTOMATION_ENABLED: "false", WHATSAPP_TEST_MODE: "false", PAYMENT_AUTOMATION_V2_ENABLED: "false", PAYMENT_REMINDERS_V2_ENABLED: "false", PAYMENT_UTILITY_TEMPLATES_APPROVED: "false" }
    });
    expect(config.vars.META_ACCESS_TOKEN).toBeUndefined();
    expect(config.routes).toBeUndefined();
  });

  it("keeps Admin on the effective D1/R2/Queue and blocks mutations/Meta paths in Recovery Mode", () => {
    const config = readConfig("apps/admin/wrangler.cutover-recovery-027.jsonc");
    expect(config).toMatchObject({
      name: "getfreeseeds-admin-staging",
      account_id: "cb5066a6d71ecdee0bd7ed8aacb4d3c2",
      preview_urls: false,
      d1_databases: [{ binding: "DB", database_name: "getfreeseeds-staging", database_id: "17b7e9f6-e08b-4bff-a756-10de30b49ab1" }],
      r2_buckets: [{ binding: "RECEIPTS", bucket_name: "getfreeseeds-receipts-staging" }],
      queues: { producers: [{ binding: "EVENTS", queue: "getfreeseeds-events-staging" }] },
      vars: { RECOVERY_MODE: "true", META_PROVIDER_ENABLED: "true", META_CAPI_ENABLED: "false", WHATSAPP_TEST_RELAY_ENABLED: "false" }
    });
    expect(config.vars.META_ACCESS_TOKEN).toBeUndefined();
    expect(config.routes).toBeUndefined();
  });

  it("corrects production configs to the owner-confirmed canonical live resources", () => {
    const api = readConfig("apps/api/wrangler.production.jsonc");
    const apiRecovery = readConfig("apps/api/wrangler.cutover-recovery-027.jsonc");
    expect(api).toMatchObject({
      name: "getfreeseeds-api-staging",
      account_id: "cb5066a6d71ecdee0bd7ed8aacb4d3c2",
      workers_dev: true,
      preview_urls: false,
      d1_databases: [{ binding: "DB", database_name: "getfreeseeds-staging", database_id: "17b7e9f6-e08b-4bff-a756-10de30b49ab1" }],
      r2_buckets: [{ binding: "RECEIPTS", bucket_name: "getfreeseeds-receipts-staging" }],
      queues: { producers: [{ binding: "EVENTS", queue: "getfreeseeds-events-staging" }], consumers: [{ queue: "getfreeseeds-events-staging", dead_letter_queue: "getfreeseeds-events-staging-dlq" }] },
      triggers: { crons: ["* * * * *"] },
      vars: { RECOVERY_MODE: "false", META_PROVIDER_ENABLED: "true", META_CAPI_ENABLED: "false", WHATSAPP_TEST_RELAY_ENABLED: "false", ORDER_INTENT_AUTOMATION_ENABLED: "true", ORDER_INTENT_ROLLOUT_MODE: "PUBLIC", SHIPMENT_NOTIFICATIONS_ENABLED: "true", CAPI_CONSENT_LINE: "false", META_CAPI_DRY_RUN: "true", META_DATASET_ID: "1618774386685895", WHATSAPP_TEST_MODE: "false" }
    });
    expect(api.d1_databases).toEqual(apiRecovery.d1_databases);
    expect(api.r2_buckets).toEqual(apiRecovery.r2_buckets);
    expect(api.queues).toEqual(apiRecovery.queues);
    expect(api.triggers).toEqual(apiRecovery.triggers);
    expect(api.routes).toBeUndefined();

    const admin = readConfig("apps/admin/wrangler.production.jsonc");
    const adminRecovery = readConfig("apps/admin/wrangler.cutover-recovery-027.jsonc");
    expect(admin).toMatchObject({
      name: "getfreeseeds-admin-staging",
      account_id: "cb5066a6d71ecdee0bd7ed8aacb4d3c2",
      workers_dev: true,
      preview_urls: false,
      d1_databases: [{ binding: "DB", database_name: "getfreeseeds-staging", database_id: "17b7e9f6-e08b-4bff-a756-10de30b49ab1" }],
      r2_buckets: [{ binding: "RECEIPTS", bucket_name: "getfreeseeds-receipts-staging" }],
      queues: { producers: [{ binding: "EVENTS", queue: "getfreeseeds-events-staging" }] },
      vars: { RECOVERY_MODE: "false", META_PROVIDER_ENABLED: "true", META_CAPI_ENABLED: "false", WHATSAPP_TEST_RELAY_ENABLED: "false", META_CALLBACK_URL: "https://getfreeseeds-api-staging.get-free-seeds.workers.dev/webhooks/whatsapp" }
    });
    expect(admin.d1_databases).toEqual(adminRecovery.d1_databases);
    expect(admin.r2_buckets).toEqual(adminRecovery.r2_buckets);
    expect(admin.queues).toEqual(adminRecovery.queues);
    expect(admin.routes).toBeUndefined();
  });
});
