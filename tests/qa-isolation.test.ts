// GFS-WA-QA-001: the QA Worker must not be able to touch production, and production must not know the QA Worker.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QA_RECIPIENT, productionIdentifiersIn, qaEnvironmentProblems, webhookParties } from "../scripts/qa/isolation";

const stripComments = (text: string) => text.replace(/^\s*\/\/.*$/gm, "");
const qa = JSON.parse(stripComments(readFileSync("apps/api/wrangler.qa.jsonc", "utf8"))) as {
  name: string; main: string; triggers?: unknown; routes?: unknown;
  d1_databases: Array<{ database_id: string; database_name: string }>;
  r2_buckets: Array<{ bucket_name: string }>;
  queues: { producers: Array<{ queue: string }>; consumers: Array<{ queue: string; dead_letter_queue: string }> };
  vars: Record<string, string>;
};
const production = JSON.parse(stripComments(readFileSync("apps/api/wrangler.production.jsonc", "utf8"))) as { name: string; vars: Record<string, string> };
const valid = { ...qa.vars, QA_CONTROL_KEY: "k".repeat(64) };

describe("QA Worker configuration", () => {
  it("contains no production or Hoja identifier", () => {
    expect(productionIdentifiersIn(JSON.stringify(qa))).toEqual([]);
  });

  it("uses its own Worker, database, bucket, queue and dead-letter queue", () => {
    expect(qa.name).not.toBe(production.name);
    expect(qa.d1_databases.map((db) => db.database_name)).toEqual(["getfreeseeds-qa"]);
    expect(qa.r2_buckets.map((bucket) => bucket.bucket_name)).toEqual(["getfreeseeds-qa-receipts"]);
    expect(qa.queues.producers.map((q) => q.queue)).toEqual(["getfreeseeds-qa-events"]);
    expect(qa.queues.consumers.map((q) => [q.queue, q.dead_letter_queue])).toEqual([["getfreeseeds-qa-events", "getfreeseeds-qa-events-dlq"]]);
  });

  it("enters through the mocking wrapper, with no cron and no route", () => {
    expect(qa.main).toBe("../../scripts/qa/api-qa.ts");
    expect(qa.triggers).toBeUndefined();
    expect(qa.routes).toBeUndefined();
  });

  it("mirrors the production checkout settings", () => {
    for (const name of ["WHATSAPP_CHECKOUT_MODE", "COD_V1_ENABLED", "COD_ROLLOUT_MODE", "ORDER_INTENT_AUTOMATION_ENABLED", "ORDER_INTENT_ROLLOUT_MODE", "ORDER_INTENT_COD_FALLBACK_ENABLED", "ORDER_INTENT_REMINDERS_ENABLED", "VISUAL_CHECKOUT_ENABLED", "FLOW_V2", "WHATSAPP_REACTIVE_RESPONSE_ENABLED", "PAYMENT_CHOICE_RECOVERY_ENABLED", "DEPLOYMENT_STATE"]) {
      expect(qa.vars[name], name).toBe(production.vars[name]);
    }
  });

  it("cannot send conversion events", () => {
    expect(qa.vars.META_CAPI_ENABLED).toBe("false");
    expect(qa.vars.META_DATASET_ID).toBeUndefined();
    expect(qa.vars.META_CAPI_PHONE_MATCH).toBe("false");
  });
});

describe("fail-closed environment guard", () => {
  it("accepts the QA configuration", () => {
    expect(qaEnvironmentProblems(valid)).toEqual([]);
  });

  it.each([
    ["production phone number id", { META_PHONE_NUMBER_ID: production.vars.META_PHONE_NUMBER_ID }, "PRODUCTION_IDENTIFIER_IN:META_PHONE_NUMBER_ID"],
    ["production WABA", { META_WABA_ID: production.vars.META_WABA_ID }, "PRODUCTION_IDENTIFIER_IN:META_WABA_ID"],
    ["production dataset", { META_DATASET_ID: production.vars.META_DATASET_ID }, "DATASET_MUST_BE_ABSENT"],
    ["CAPI switched on", { META_CAPI_ENABLED: "true" }, "CAPI_MUST_BE_DISABLED"],
    ["another environment", { GFS_ENVIRONMENT: "PRODUCTION" }, "ENVIRONMENT_IS_NOT_WA_QA"],
    ["no control key", { QA_CONTROL_KEY: "" }, "CONTROL_KEY_MISSING"]
  ])("refuses %s", (_name, change, problem) => {
    expect(qaEnvironmentProblems({ ...valid, ...change })).toContain(problem);
  });
});

describe("recipient allowlist", () => {
  it.each(["920000010002", "+920009999999"])("allows synthetic %s", (number) => {
    expect(QA_RECIPIENT.test(number)).toBe(true);
  });

  it.each(["923001234567", "923044429933", "447700900123", "92000123", ""])("refuses %s", (number) => {
    expect(QA_RECIPIENT.test(number)).toBe(false);
  });

  it("finds customers in both messages and statuses", () => {
    expect(webhookParties({ entry: [{ changes: [{ value: { messages: [{ from: "920000010002" }], statuses: [{ recipient_id: "923001234567" }] } }] }] })).toEqual(["920000010002", "923001234567"]);
    expect(webhookParties(null)).toEqual([]);
  });
});

describe("production isolation", () => {
  it("the production API never imports QA code", () => {
    expect(readFileSync("apps/api/src/index.ts", "utf8")).not.toMatch(/scripts\/qa|__qa/);
  });
});
