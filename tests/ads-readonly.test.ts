import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../apps/admin/src/index";

// GFS-ADS-READONLY-001: nothing in this repository may change advertising. The safest form of that is to have no
// advertising (Marketing) API call, no Meta SDK and no browser automation of Meta's ad tools at all. Reading ads by script would need its own reviewed, GET-only exception here.
const CODE = /\.(ts|mts|js|mjs|cjs|ps1|py|cs|sh|bat|cmd|yml|yaml)$/;
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name).replaceAll("\\", "/");
  if (entry.isDirectory()) return ["node_modules", ".wrangler", "dist"].includes(entry.name) ? [] : sources(path);
  return CODE.test(entry.name) ? [path] : [];
});
// Everything that can run: services, shared code, manual scripts, CI workflows and files at the repository root.
const rootFiles = readdirSync(".", { withFileTypes: true }).filter((entry) => entry.isFile() && CODE.test(entry.name)).map((entry) => entry.name);
const files = [...["apps", "packages", "scripts", ".github"].flatMap(sources), ...rootFiles].map((path) => [path, readFileSync(path, "utf8")] as const);
const manifests = ["package.json", ...["apps", "packages"].flatMap((dir) => readdirSync(dir).map((name) => `${dir}/${name}/package.json`))]
  .flatMap((path) => { try { return [[path, readFileSync(path, "utf8")] as const]; } catch { return []; } });
// Indirect routes to the same thing: Meta's SDKs, Graph batch calls and scripted use of Ads Manager.
const INDIRECT = /facebook-nodejs-business-sdk|facebook[-_]business|adsmanager\.facebook\.com|business\.facebook\.com\/(adsmanager|latest\/ad)|graph\.facebook\.com[^"'`\n]*[?&]batch=/i;

const MARKETING_API = /ads_management|\bact_(\d|\$|\{)|\/(adaccounts|campaigns|adsets|ads|adcreatives|adimages|advideos|customaudiences|customconversions)\b[^"'`\n]*access_token|graph\.facebook\.com[^"'`\n]*\/(adaccounts|campaigns|adsets|ads|adcreatives|customaudiences|customconversions)\b|facebook-nodejs-business-sdk/i;

// Every file that may talk to Meta. A new caller has to be added here on purpose.
const GRAPH_CALLERS = [
  "apps/admin/src/index.ts",
  "apps/api/src/index.ts",
  "packages/core/src/capi-bm.ts",
  "packages/core/src/capi-provider.ts",
  "packages/core/src/capi-test.ts",
  "packages/core/src/free-service-allowance.ts",
  "packages/core/src/meta-activation.ts",
  "packages/core/src/provider.ts",
  "packages/core/src/reply-watchdog.ts",
  "scripts/coex/free-tier-meter.ts", // GFS-WA-COEX-011: one GET of the secondary WABA's WhatsApp pricing_analytics (message volume and cost); no ads path
  "scripts/coex/isolation.ts", // GFS-WA-COEX-005: outbound allowlist guard for the staging Worker; names the host only to refuse everything else
  "scripts/coex/onboarding.ts", // GFS-WA-COEX-009: fixed Embedded Signup completion calls only (oauth, debug_token, phone health, subscribed_apps, smb_app_data); no ads path
  "scripts/qa/api-qa.ts", "scripts/runtime/api-mock-graph.ts"
];

describe("GFS-ADS-READONLY-001", () => {
  it("has no advertising API call anywhere in the code", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter(([, text]) => MARKETING_API.test(text)).map(([path]) => path)).toEqual([]);
  });

  it("limits Graph API callers to the reviewed list", () => {
    expect(files.filter(([, text]) => text.includes("graph.facebook.com")).map(([path]) => path).sort()).toEqual(GRAPH_CALLERS);
  });

  it("has no indirect route to advertising: SDK, batch call or Ads Manager automation", () => {
    expect([...files, ...manifests].filter(([, text]) => INDIRECT.test(text)).map(([path]) => path)).toEqual([]);
    expect(INDIRECT.test("await page.goto('https://adsmanager.facebook.com/adsmanager/manage')")).toBe(true);
  });

  it("detects the calls it is meant to block", () => {
    for (const call of ["`https://graph.facebook.com/v27.0/act_${id}/campaigns`", "https://graph.facebook.com/v27.0/123/adsets", "scope=ads_management"]) expect(MARKETING_API.test(call)).toBe(true);
    expect(MARKETING_API.test("https://graph.facebook.com/v27.0/123/messages")).toBe(false);
  });
});

describe("GFS-ADS-READONLY-001: Admin writes to Meta only for its own WhatsApp flows", () => {
  afterEach(() => vi.unstubAllGlobals());
  const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
  const env = { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", META_ACCESS_TOKEN: "synthetic-token", META_WABA_ID: "100000000000001" } as never;

  async function post(path: string) {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      return new Response(JSON.stringify(init?.method === "POST" ? { success: true } : { data: [{ id: "200000000000002" }] }), { status: 200 });
    }));
    const csrf = await admin.fetch(new Request("https://admin.example.test/api/csrf", { headers: auth }), env);
    const { csrfToken } = await csrf.json() as { csrfToken: string };
    const response = await admin.fetch(new Request(`https://admin.example.test/api/meta-activation/flows/${path}`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json", "x-csrf-token": csrfToken, cookie: csrf.headers.get("set-cookie")!.split(";", 1)[0]!, origin: "https://admin.example.test" },
      body: JSON.stringify({ flowJson: {} })
    }), env);
    return { status: response.status, writes: calls.filter((call) => call.startsWith("POST ")) };
  }

  it.each(["publish", "assets", "endpoint"])("refuses %s on an object that is not one of its flows", async (route) => {
    for (const id of ["120255790574660054", "act_1198439777611633"]) expect(await post(`${id}/${route}`)).toEqual({ status: 404, writes: [] });
  });

  it.each(["publish", "assets", "endpoint"])("still allows %s on its own flow", async (route) => {
    const { status, writes } = await post(`200000000000002/${route}`);
    expect(status).toBe(200);
    expect(writes).toHaveLength(1);
  });
});
