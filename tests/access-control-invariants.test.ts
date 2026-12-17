import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import admin from "../apps/admin/src/index";
import api from "../apps/api/src/index";

const SECRET = "synthetic-app-secret";

async function sign(body: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return `sha256=${[...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

// Any database access by a rejected request is a failure.
const untouchableDb = new Proxy({}, { get: () => { throw new Error("rejected request reached the database"); } });

describe("webhooks reject requests without a valid X-Hub-Signature-256", () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  const base = { META_PROVIDER_ENABLED: "true", META_INSTANT_FORM_ENABLED: "true", META_PHONE_NUMBER_ID: "synthetic", DEPLOYMENT_STATE: "LOCAL", DB: untouchableDb };

  for (const path of ["/webhooks/whatsapp", "/webhooks/meta/instant-form"]) {
    it.each([
      ["no signature header", async () => undefined, SECRET],
      ["malformed signature", async () => "sha256=00", SECRET],
      ["wrong scheme", async () => (await sign(body, SECRET)).replace("sha256=", "sha1="), SECRET],
      ["signed with another secret", async () => sign(body, "other-secret"), SECRET],
      ["no app secret configured", async () => sign(body, SECRET), undefined]
    ])(`${path}: %s`, async (_name, signature, appSecret) => {
      const value = await signature();
      const response = await api.fetch(new Request(`https://api.example.test${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(value ? { "x-hub-signature-256": value } : {}) },
        body
      }), { ...base, META_APP_SECRET: appSecret } as never);
      expect(response.status).toBe(403);
    });
  }
});

describe("every Admin route requires the configured Access identity", () => {
  const routes = [...new Map(admin.routes
    .filter((route) => route.method !== "ALL")
    .map((route) => [`${route.method} ${route.path}`, route])).values()];
  const env = { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", DB: untouchableDb } as never;

  it("enumerates the route table", () => {
    expect(routes.length).toBeGreaterThan(20);
  });

  it.each([
    ["no identity", {}],
    ["another identity", { "cf-access-authenticated-user-email": "intruder@example.test" }]
  ] as Array<[string, Record<string, string>]>)("rejects %s on all routes", async (_name, headers) => {
    const allowed: string[] = [];
    for (const route of routes) {
      const path = route.path.replace(/:[A-Za-z0-9_]+(\{[^}]*\})?\??/g, "x").replace(/\*/g, "x");
      const response = await admin.fetch(new Request(`https://admin.example.test${path}`, { method: route.method, headers }), env);
      if (response.status !== 403) allowed.push(`${route.method} ${route.path} -> ${response.status}`);
    }
    expect(allowed).toEqual([]);
  });

  it("rejects every route when ADMIN_EMAIL is not configured", async () => {
    const response = await admin.fetch(new Request("https://admin.example.test/orders", {
      headers: { "cf-access-authenticated-user-email": "" }
    }), { DEPLOYMENT_STATE: "LOCAL", DB: untouchableDb } as never);
    expect(response.status).toBe(403);
  });
});

describe("no tester identity is hard-coded in application code", () => {
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : /\.(ts|tsx|mjs|js)$/.test(entry.name) ? [path] : [];
  });
  const files = ["apps/api/src", "apps/admin/src", "packages/core/src"].flatMap(sources);

  it("never falls back to a literal tester or test recipient", () => {
    const literalFallback = /(COD_TESTER_WA_ID|WHATSAPP_TEST_RECIPIENT)\s*(\?\?|\|\|)\s*["'`]\+?\d/;
    expect(files.filter((file) => literalFallback.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  // domain.ts holds the pre-existing list of retired business sender numbers that must never be messaged.
  it("adds no new literal mobile numbers to application source", () => {
    const literalMobile = /\+?92[ -]?3\d{2}[ -]?\d{7}|["'`]03\d{9}["'`]/;
    // The published business contact number is shown to customers on the privacy and data-deletion pages.
    // The all-zero placeholder is nobody's number: the SeedExpress release canaries were placed with it (GFS-WEB-009).
    const offenders = files.map((file) => file.replace(/\\/g, "/")).filter((file) => literalMobile.test(readFileSync(file, "utf8").replaceAll("+92 304 4429933", "").replaceAll('const CANARY_PHONE = "+923000000000";', "")));
    expect(offenders).toEqual([]);
  });
});
