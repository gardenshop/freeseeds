import { describe, expect, it } from "vitest";
import { PRODUCTION_IDENTIFIERS } from "../scripts/coex/isolation";
import { SIGNUP_PATH, signupConfigProblems, signupPageHtml, signupResponse } from "../scripts/coex/signup-page";

// Synthetic identifiers only.
const ok = { appId: "100000000000001", configId: "200000000000002", graphVersion: "v27.0" };
const STATE = "S".repeat(43);

describe("GFS-WA-COEX-008 Embedded Signup page (synthetic)", () => {
  it("serves only with a complete, non-production configuration", () => {
    expect(signupConfigProblems(ok, PRODUCTION_IDENTIFIERS)).toEqual([]);
    expect(signupConfigProblems({}, PRODUCTION_IDENTIFIERS)).toEqual(["SIGNUP_APP_ID_MISSING", "SIGNUP_CONFIG_ID_MISSING", "SIGNUP_GRAPH_VERSION_MISSING"]);
    expect(signupConfigProblems({ ...ok, appId: "2354726831735899" }, PRODUCTION_IDENTIFIERS)).toContain("SIGNUP_APP_IS_THE_PRODUCTION_APP");
    expect(signupConfigProblems({ ...ok, graphVersion: "latest" }, PRODUCTION_IDENTIFIERS)).toContain("SIGNUP_GRAPH_VERSION_MISSING");
  });

  it("refuses with 503 and no page when misconfigured", async () => {
    const r = signupResponse({ ...ok, appId: "2354726831735899" }, PRODUCTION_IDENTIFIERS);
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ error: "COEX_SIGNUP_REFUSED" });
  });

  it("launches coexistence onboarding with the configured ids", () => {
    const html = signupPageHtml(ok, "n0nce", STATE);
    expect(html).toContain('"featureType":"whatsapp_business_app_onboarding"');
    expect(html).toContain('"config_id":"200000000000002"');
    expect(html).toContain('"response_type":"code"');
    expect(html).toContain('appId:"100000000000001"');
    expect(html).toContain('version:"v27.0"');
    expect(html).toContain("FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING");
    expect(html).toContain("<b>Decline</b> sharing chat history");
  });

  it("sends the code once, same-origin only, with the state; never displays or stores it", () => {
    const html = signupPageHtml(ok, "n0nce", STATE);
    expect(html.match(/fetch\(/g)).toHaveLength(1);
    expect(html).toContain("fetch('/coex/signup/complete',{method:'POST',credentials:'omit'");
    expect(html).toContain('STATE="' + STATE + '"');
    expect(html).not.toMatch(/XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.cookie/);
    expect(html).not.toMatch(/show\([^)]*[^_.a-z]code\b/);
    expect(html).not.toMatch(/show\([^)]*authResponse/);
    expect(html).toContain("if(sent) return; sent=true;");
  });
  it("refuses to serve without a one-time state", () => {
    expect(signupResponse(ok, PRODUCTION_IDENTIFIERS).status).toBe(503);
    expect(signupResponse(ok, PRODUCTION_IDENTIFIERS, "short").status).toBe(503);
  });

  it("accepts window messages only from facebook.com origins", () => {
    const html = signupPageHtml(ok, "n0nce", STATE);
    const source = /if\(!\/(.+?)\/\.test\(event\.origin\)\) return;/.exec(html)![1].replace(/\\\\/g, "\\");
    const re = new RegExp(source);
    expect(re.test("https://www.facebook.com")).toBe(true);
    expect(re.test("https://web.facebook.com")).toBe(true);
    expect(re.test("https://evilfacebook.com")).toBe(false);
    expect(re.test("https://facebook.com.evil.example")).toBe(false);
    expect(re.test("http://www.facebook.com")).toBe(false);
  });

  it("is served with a nonce CSP, no caching and no framing", async () => {
    const r = signupResponse(ok, PRODUCTION_IDENTIFIERS, STATE);
    expect(r.status).toBe(200);
    const csp = r.headers.get("content-security-policy")!;
    const nonce = /'nonce-([a-f0-9]{32})'/.exec(csp)![1];
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).toContain("connect-src 'self'");
    expect(r.headers.get("cache-control")).toBe("no-store");
    const html = await r.text();
    for (const tag of html.match(/<(script|style)\b[^>]*>/g)!) expect(tag).toContain(`nonce="${nonce}"`);
    expect(SIGNUP_PATH).toBe("/coex/signup");
  });
});
