import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type WranglerConfig = {
  name: string;
  account_id: string;
  workers_dev?: boolean;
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
      triggers: { crons: ["* * * * *"] },
      d1_databases: [{ binding: "DB", database_name: "getfreeseeds-staging", database_id: "17b7e9f6-e08b-4bff-a756-10de30b49ab1" }],
      r2_buckets: [{ binding: "RECEIPTS", bucket_name: "getfreeseeds-receipts-staging" }],
      queues: { producers: [{ binding: "EVENTS", queue: "getfreeseeds-events-staging" }], consumers: [{ queue: "getfreeseeds-events-staging", dead_letter_queue: "getfreeseeds-events-staging-dlq" }] },
      vars: { RECOVERY_MODE: "true", META_PROVIDER_ENABLED: "true", META_CAPI_ENABLED: "false", WHATSAPP_TEST_RELAY_ENABLED: "false", PAYMENT_AUTOMATION_V2_ENABLED: "false", PAYMENT_REMINDERS_V2_ENABLED: "false", PAYMENT_UTILITY_TEMPLATES_APPROVED: "false" }
    });
    expect(config.vars.META_ACCESS_TOKEN).toBeUndefined();
    expect(config.routes).toBeUndefined();
  });

  it("keeps Admin on the effective D1/R2/Queue and blocks mutations/Meta paths in Recovery Mode", () => {
    const config = readConfig("apps/admin/wrangler.cutover-recovery-027.jsonc");
    expect(config).toMatchObject({
      name: "getfreeseeds-admin-staging",
      account_id: "cb5066a6d71ecdee0bd7ed8aacb4d3c2",
      d1_databases: [{ binding: "DB", database_name: "getfreeseeds-staging", database_id: "17b7e9f6-e08b-4bff-a756-10de30b49ab1" }],
      r2_buckets: [{ binding: "RECEIPTS", bucket_name: "getfreeseeds-receipts-staging" }],
      queues: { producers: [{ binding: "EVENTS", queue: "getfreeseeds-events-staging" }] },
      vars: { RECOVERY_MODE: "true", META_PROVIDER_ENABLED: "true", META_CAPI_ENABLED: "false", WHATSAPP_TEST_RELAY_ENABLED: "false" }
    });
    expect(config.vars.META_ACCESS_TOKEN).toBeUndefined();
    expect(config.routes).toBeUndefined();
  });
});
