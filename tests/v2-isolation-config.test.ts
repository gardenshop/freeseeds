import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("GFS-NEXT-V2 local isolation", () => {
  it.each(["apps/api/wrangler.v2-local.jsonc", "apps/admin/wrangler.v2-local.jsonc"])("%s shares no production resource", (path) => {
    const config = readFileSync(path, "utf8");
    for (const production of ["17b7e9f6-e08b-4bff-a756-10de30b49ab1", "getfreeseeds-", "cb5066a6d71ecdee0bd7ed8aacb4d3c2", "META_PHONE_NUMBER_ID", "META_WABA_ID"]) {
      expect(config).not.toContain(production);
    }
    expect(config).toContain('"META_PROVIDER_ENABLED": "false"');
  });

  it("offers no script that deploys or reaches remote resources", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    for (const command of Object.values(scripts)) expect(command).not.toMatch(/wrangler [^&|]*(deploy|publish|--remote)|versions (upload|deploy)/);
  });

  it("starts local development from the isolated configs", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(scripts["dev:api"]).toContain("apps/api/wrangler.v2-local.jsonc");
    expect(scripts["dev:admin"]).toContain("apps/admin/wrangler.v2-local.jsonc");
  });
});
