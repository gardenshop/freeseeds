import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// GFS-ADS-READONLY-001: nothing in this repository may change advertising. The safest form of that is to have no
// advertising (Marketing) API call at all. Reading ads by script would need its own reviewed, GET-only exception here.
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name).replaceAll("\\", "/");
  if (entry.isDirectory()) return ["node_modules", ".wrangler", "dist"].includes(entry.name) ? [] : sources(path);
  return /\.(ts|mts|js|mjs|cjs|ps1|py|cs)$/.test(entry.name) ? [path] : [];
});
const files = ["apps", "packages", "scripts"].flatMap(sources).map((path) => [path, readFileSync(path, "utf8")] as const);

const MARKETING_API = /ads_management|\bact_(\d|\$|\{)|\/(adaccounts|campaigns|adsets|ads|adcreatives|adimages|advideos|customaudiences|customconversions)\b[^"'`\n]*access_token|graph\.facebook\.com[^"'`\n]*\/(adaccounts|campaigns|adsets|ads|adcreatives|customaudiences|customconversions)\b|facebook-nodejs-business-sdk/i;

// Every file that may talk to Meta. A new caller has to be added here on purpose.
const GRAPH_CALLERS = [
  "apps/admin/src/index.ts",
  "apps/api/src/index.ts",
  "packages/core/src/capi-bm.ts",
  "packages/core/src/capi-provider.ts",
  "packages/core/src/capi-test.ts",
  "packages/core/src/meta-activation.ts",
  "packages/core/src/provider.ts",
  "packages/core/src/reply-watchdog.ts",
  "scripts/runtime/api-mock-graph.ts"
];

describe("GFS-ADS-READONLY-001", () => {
  it("has no advertising API call anywhere in the code", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter(([, text]) => MARKETING_API.test(text)).map(([path]) => path)).toEqual([]);
  });

  it("limits Graph API callers to the reviewed list", () => {
    expect(files.filter(([, text]) => text.includes("graph.facebook.com")).map(([path]) => path).sort()).toEqual(GRAPH_CALLERS);
  });

  it("detects the calls it is meant to block", () => {
    for (const call of ["`https://graph.facebook.com/v27.0/act_${id}/campaigns`", "https://graph.facebook.com/v27.0/123/adsets", "scope=ads_management"]) expect(MARKETING_API.test(call)).toBe(true);
    expect(MARKETING_API.test("https://graph.facebook.com/v27.0/123/messages")).toBe(false);
  });
});
