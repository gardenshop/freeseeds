import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as adminEntry from "../apps/admin/src/index";
import * as apiEntry from "../apps/api/src/index";

describe("GFS-NEXT-V2 local isolation", () => {
  it.each(["apps/api/wrangler.v2-local.jsonc", "apps/admin/wrangler.v2-local.jsonc"])("%s shares no production resource", (path) => {
    const config = readFileSync(path, "utf8");
    for (const production of ["17b7e9f6-e08b-4bff-a756-10de30b49ab1", "getfreeseeds-", "cb5066a6d71ecdee0bd7ed8aacb4d3c2", "META_PHONE_NUMBER_ID", "META_WABA_ID"]) {
      expect(config).not.toContain(production);
    }
    expect(config).toContain('"META_PROVIDER_ENABLED": "false"');
  });

  it("keeps the runtime-acceptance config off production and its Meta calls inside the Worker", () => {
    const config = readFileSync("apps/api/wrangler.v2-runtime.jsonc", "utf8");
    for (const production of ["17b7e9f6-e08b-4bff-a756-10de30b49ab1", "getfreeseeds-", "cb5066a6d71ecdee0bd7ed8aacb4d3c2"]) expect(config).not.toContain(production);
    expect(config).toContain('"main": "../../scripts/runtime/api-mock-graph.ts"');
    expect(readFileSync("scripts/runtime/api-mock-graph.ts", "utf8")).toContain("RUNTIME_ACCEPTANCE_NETWORK_FORBIDDEN");
  });

  it("offers no script that deploys or reaches remote resources", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    for (const command of Object.values(scripts)) expect(command).not.toMatch(/wrangler [^&|]*(deploy|publish|--remote)|versions (upload|deploy)/);
  });

  it.each(["api", "admin"].flatMap((app) => ["", ".production", ".cutover-recovery-027", ".whatsapp-test"].map((name) => `apps/${app}/wrangler${name}.jsonc`)))("%s refuses to build or deploy", (path) => {
    const build = readFileSync(path, "utf8").split("\n").find((line) => line.trim().startsWith('"build":'));
    // Production builds only through the parity gate, which fails without the owner's approved commit.
    expect(build).toContain(path.endsWith("wrangler.production.jsonc") ? `node scripts/config-parity.mjs ${path.split("/")[1]}` : "process.exit(1)");
  });

  it("exports only handlers and functions from the Worker entries, or the runtime will not start", () => {
    for (const entry of [adminEntry, apiEntry]) for (const [name, value] of Object.entries(entry)) if (name !== "default") expect([name, typeof value]).toEqual([name, "function"]);
  });

  it("never treats D1's meta.changes as exactly one row, because trigger writes are counted too", () => {
    for (const directory of ["apps/api/src", "apps/admin/src", "packages/core/src"]) for (const name of readdirSync(directory).filter((file) => file.endsWith(".ts"))) {
      expect([name, readFileSync(`${directory}/${name}`, "utf8").match(/meta\??\.changes[^;&|]{0,8}?(===|!==)\s*1(?![0-9])/)?.[0]]).toEqual([name, undefined]);
    }
  });

  it("starts local development from the isolated configs", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(scripts["dev:api"]).toContain("apps/api/wrangler.v2-local.jsonc");
    expect(scripts["dev:admin"]).toContain("apps/admin/wrangler.v2-local.jsonc");
  });
});
