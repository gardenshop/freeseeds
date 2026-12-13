import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Binding = { type: string; name: string; text?: string; database_id?: string; bucket_name?: string; queue_name?: string };
type Config = { keep_vars?: boolean; compatibility_date: string; vars: Record<string, string>; version_metadata?: { binding: string }; d1_databases: { binding: string; database_id: string }[]; r2_buckets: { binding: string; bucket_name: string }[]; queues: { producers: { binding: string; queue: string }[] } };
const parity = await import("../scripts/config-parity.mjs" as string) as {
  compareParity(input: Record<string, unknown>): string[];
  REQUIRED_SECRETS: Record<"api" | "admin", string[]>;
};

const read = (app: "api" | "admin") => JSON.parse(readFileSync(`apps/${app}/wrangler.production.jsonc`, "utf8")) as Config;

// A live version that matches the committed config exactly.
function fixture(app: "api" | "admin") {
  const config = read(app);
  const bindings: Binding[] = [
    ...Object.entries(config.vars).map(([name, text]) => ({ type: "plain_text", name, text })),
    ...parity.REQUIRED_SECRETS[app].map((name) => ({ type: "secret_text", name })),
    ...config.d1_databases.map((item) => ({ type: "d1", name: item.binding, database_id: item.database_id })),
    ...config.r2_buckets.map((item) => ({ type: "r2_bucket", name: item.binding, bucket_name: item.bucket_name })),
    ...config.queues.producers.map((item) => ({ type: "queue", name: item.binding, queue_name: item.queue })),
    ...(config.version_metadata ? [{ type: "version_metadata", name: config.version_metadata.binding }] : [])
  ];
  return { app, config, deployedVersionId: "v1", latestVersionId: "v1", live: { resources: { bindings, script_runtime: { compatibility_date: config.compatibility_date } } } };
}

describe("production configuration parity", () => {
  it.each(["api", "admin"] as const)("accepts an unchanged %s release", (app) => {
    expect(parity.compareParity(fixture(app))).toEqual([]);
  });

  it.each([
    ["ORDER_INTENT_AUTOMATION_ENABLED", "false"],
    ["ORDER_INTENT_ROLLOUT_MODE", "TESTER_ONLY"],
    ["SHIPMENT_NOTIFICATIONS_ENABLED", "false"],
    ["META_CAPI_ENABLED", "true"],
    ["META_CAPI_DRY_RUN", "false"],
    ["META_DATASET_ID", "5884814618202496"]
  ])("rejects a changed %s unless it is approved", (name, value) => {
    const input = fixture("api");
    input.config.vars[name] = value;
    expect(parity.compareParity(input)).toEqual([`variable ${name} would change`]);
    expect(parity.compareParity({ ...input, approved: [name] })).toEqual([]);
  });

  it("rejects removed or added variables, changed resources, secrets and an undeployed newer upload", () => {
    const dropped = fixture("api");
    delete dropped.config.vars.VISUAL_CHECKOUT_ENABLED;
    expect(parity.compareParity(dropped)).toEqual(["variable VISUAL_CHECKOUT_ENABLED is live but missing from the config"]);
    const added = fixture("api");
    added.config.vars.META_CAPI_START_AT = "2026-01-01T00:00:00.000Z";
    expect(parity.compareParity(added)).toEqual(["variable META_CAPI_START_AT would be added"]);
    const database = fixture("api");
    database.config.d1_databases[0]!.database_id = "other";
    expect(parity.compareParity(database)).toEqual(["resource bindings differ"]);
    const secrets = fixture("api");
    secrets.live.resources.bindings = [...secrets.live.resources.bindings.filter((item) => item.name !== "META_ACCESS_TOKEN"), { type: "secret_text", name: "META_CAPI_DIAGNOSTIC_TOKEN" }];
    expect(parity.compareParity(secrets)).toEqual(["secret META_ACCESS_TOKEN is missing", "unexpected secret META_CAPI_DIAGNOSTIC_TOKEN"]);
    expect(parity.compareParity({ ...fixture("api"), latestVersionId: "v2" })).toEqual(["the newest uploaded version is not the deployed one"]);
    const keep = fixture("admin");
    delete keep.config.keep_vars;
    expect(parity.compareParity(keep)).toEqual(["keep_vars must be true"]);
  });

  it.each(["api", "admin"] as const)("runs the check as the %s production build", (app) => {
    expect(readFileSync(`apps/${app}/wrangler.production.jsonc`, "utf8")).toContain(`node scripts/config-parity.mjs ${app}`);
  });
});
