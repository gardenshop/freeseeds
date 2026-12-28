import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import {
  completeOnboarding, consumeState, decryptToken, encryptToken, issueState, loadOnboarding, onboardingCallRefusal,
  onboardingConfigProblems, onboardingSummary, runPostOnboarding, storedAccessToken, type FetchLike, type OnboardingEnv
} from "../scripts/coex/onboarding";
import { d1Changes } from "./helpers/d1-changes";

// SYNTHETIC: in-memory SQLite stands in for D1; a scripted Graph API stands in for Meta. No live credential.
const APP = "100000000000001", WABA = "300000000000003", PHONE = "400000000000004", KEY = "ab".repeat(32);
const SECRET = "synthetic-app-secret-0123456789", TOKEN = "SYNTHETIC_BUSINESS_TOKEN_xyz", CODE = "AQD-synthetic_code";
const NOW = new Date("2026-12-24T16:00:00.000Z");

let sqlite: DatabaseSync, db: D1Database;
function statement(sql: string) {
  let values: SQLInputValue[] = [];
  const p = {
    bind: (...args: SQLInputValue[]) => { values = args; return p; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values), success: true }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) }, success: true })
  };
  return p;
}
beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("scripts/coex/onboarding-schema.sql", "utf8"));
  db = { prepare: statement } as unknown as D1Database;
});
const env = (extra: Partial<OnboardingEnv> = {}): OnboardingEnv => ({
  DB: db, META_APP_SECRET: SECRET, COEX_META_APP_ID: APP, COEX_GRAPH_VERSION: "v27.0", COEX_SECONDARY_PHONE_NUMBER_ID: PHONE, COEX_TOKEN_KEY: KEY, ...extra
});

type Call = { method: string; path: string; query: URLSearchParams; auth: string | null; body: string };
function graph(overrides: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    const u = new URL(url), method = (init?.method ?? "GET").toUpperCase(), path = u.pathname.replace(/^\/v\d{2}\.\d/, "");
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ method, path, query: u.searchParams, auth, body: typeof init?.body === "string" ? init.body : "" });
    const key = `${method} ${path}${path.endsWith("smb_app_data") ? " " + JSON.parse(String(init?.body)).sync_type : ""}`;
    const defaults: Record<string, unknown> = {
      "GET /oauth/access_token": { access_token: TOKEN, token_type: "bearer" },
      "GET /debug_token": { data: { app_id: APP, is_valid: true, expires_at: 1803312000, scopes: ["whatsapp_business_management", "whatsapp_business_messaging"], granular_scopes: [{ scope: "whatsapp_business_management", target_ids: [WABA] }, { scope: "whatsapp_business_messaging", target_ids: [WABA] }] } },
      [`GET /${PHONE}`]: { is_on_biz_app: true, platform_type: "CLOUD_API", id: PHONE },
      [`POST /${WABA}/subscribed_apps`]: { success: true },
      [`POST /${PHONE}/smb_app_data smb_app_state_sync`]: { request_id: "req-contacts" },
      [`POST /${PHONE}/smb_app_data history`]: { request_id: "req-history" }
    };
    const answer = key in overrides ? overrides[key] : defaults[key];
    if (answer === undefined) return new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 });
    if (answer instanceof Response) return answer;
    return new Response(JSON.stringify(answer), { status: 200 });
  };
  return { calls, fetchFn };
}
const input = async (extra: Record<string, unknown> = {}) => ({ state: await issueState(db, NOW), code: CODE, waba_id: WABA, phone_number_id: PHONE, business_id: "500000000000005", ...extra });

describe("GFS-WA-COEX-009 onboarding: configuration and allowlist (synthetic)", () => {
  it("fails closed without app id, graph version, token key, app secret or secondary id", () => {
    expect(onboardingConfigProblems(env())).toEqual([]);
    expect(onboardingConfigProblems({ DB: db })).toEqual(["APP_ID_MISSING", "GRAPH_VERSION_MISSING", "TOKEN_KEY_MISSING", "APP_SECRET_MISSING", "SECONDARY_PHONE_NUMBER_ID_MISSING"]);
    expect(onboardingConfigProblems(env({ COEX_META_APP_ID: "2354726831735899" }))).toContain("APP_IS_THE_PRODUCTION_APP");
  });
  it("allows only the fixed onboarding calls", () => {
    const ids = { waba: WABA, phone: PHONE }, g = "https://graph.facebook.com/v27.0";
    expect(onboardingCallRefusal(`${g}/oauth/access_token?client_id=${APP}`, "GET", ids)).toBeNull();
    expect(onboardingCallRefusal(`${g}/debug_token?input_token=x`, "GET", ids)).toBeNull();
    expect(onboardingCallRefusal(`${g}/${PHONE}?fields=is_on_biz_app`, "GET", ids)).toBeNull();
    expect(onboardingCallRefusal(`${g}/${WABA}/subscribed_apps`, "POST", ids)).toBeNull();
    expect(onboardingCallRefusal(`${g}/${PHONE}/smb_app_data`, "POST", ids)).toBeNull();
    expect(onboardingCallRefusal(`${g}/${PHONE}/register`, "POST", ids)).toBe("ONBOARDING_CALL_FORBIDDEN");
    expect(onboardingCallRefusal(`${g}/${PHONE}/deregister`, "POST", ids)).toBe("ONBOARDING_CALL_FORBIDDEN");
    expect(onboardingCallRefusal(`${g}/${PHONE}/messages`, "POST", ids)).toBe("ONBOARDING_CALL_FORBIDDEN");
    expect(onboardingCallRefusal(`${g}/act_1/campaigns`, "POST", ids)).toBe("ONBOARDING_CALL_FORBIDDEN");
    expect(onboardingCallRefusal(`${g}/2616648355452496/subscribed_apps`, "POST", { waba: "2616648355452496" })).toBe("ONBOARDING_PRODUCTION_IDENTIFIER");
    expect(onboardingCallRefusal(`https://evil.example/${PHONE}`, "GET", ids)).toBe("ONBOARDING_HOST_FORBIDDEN");
    expect(onboardingCallRefusal(`http://graph.facebook.com/v27.0/debug_token`, "GET", ids)).toBe("ONBOARDING_HOST_FORBIDDEN");
  });
  it("encrypts the token with AES-GCM and never stores plaintext", async () => {
    const sealed = await encryptToken(TOKEN, KEY);
    expect(sealed.ciphertext).not.toContain(TOKEN);
    expect(await decryptToken(sealed.ciphertext, sealed.iv, KEY)).toBe(TOKEN);
    await expect(decryptToken(sealed.ciphertext, sealed.iv, "cd".repeat(32))).rejects.toThrow();
  });
  it("state is one-time and expires after 15 minutes", async () => {
    const s = await issueState(db, NOW);
    expect(await consumeState(db, s, NOW)).toBe(true);
    expect(await consumeState(db, s, NOW)).toBe(false);
    const old = await issueState(db, NOW);
    expect(await consumeState(db, old, new Date(NOW.getTime() + 16 * 60_000))).toBe(false);
    expect(await consumeState(db, "x".repeat(43), NOW)).toBe(false);
    expect(sqlite.prepare("SELECT state_hash FROM coex_signup_state").all().every((r) => !String((r as { state_hash: string }).state_hash).includes(s))).toBe(true);
  });
});

describe("GFS-WA-COEX-009 onboarding: completion (synthetic)", () => {
  it("exchanges the code server-side, validates the token, subscribes and requests both syncs once", async () => {
    const g = graph();
    const r = await completeOnboarding(env(), await input(), g.fetchFn, NOW);
    expect(r.httpStatus).toBe(200);
    expect(r.body).toMatchObject({ status: "COMPLETE", waba_id: WABA, phone_number_id: PHONE, token_stored: true, scopes_ok: true, is_on_biz_app: true, platform_type: "CLOUD_API", subscribed: true, contacts_sync_requested: true, history_sync_requested: true });
    expect(g.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /oauth/access_token", "GET /debug_token", `GET /${PHONE}`, `POST /${WABA}/subscribed_apps`, `POST /${PHONE}/smb_app_data`, `POST /${PHONE}/smb_app_data`
    ]);
    expect(g.calls[0].query.get("client_id")).toBe(APP);
    expect(g.calls[0].query.get("code")).toBe(CODE);
    expect(g.calls[1].query.get("input_token")).toBe(TOKEN);
    expect(g.calls.slice(2).every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(g.calls.some((c) => /register/.test(c.path))).toBe(false);
    const stored = JSON.stringify(sqlite.prepare("SELECT * FROM coex_onboarding").all()) + JSON.stringify(sqlite.prepare("SELECT * FROM coex_signup_state").all());
    expect(stored).not.toContain(TOKEN);
    expect(stored).not.toContain(CODE);
    expect(stored).not.toContain(SECRET);
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
    expect(await storedAccessToken(env(), NOW)).toBe(TOKEN);
  });
  it("refuses a reused or missing state before any Graph call", async () => {
    const g = graph(), i = await input();
    expect((await completeOnboarding(env(), i, g.fetchFn, NOW)).httpStatus).toBe(200);
    const again = await completeOnboarding(env(), i, g.fetchFn, NOW);
    expect(again).toMatchObject({ httpStatus: 403, body: { error: "COEX_SIGNUP_STATE_INVALID" } });
    const g2 = graph();
    expect((await completeOnboarding(env(), { ...i, state: undefined }, g2.fetchFn, NOW)).httpStatus).toBe(403);
    expect(g2.calls).toEqual([]);
  });
  it("rejects production assets and missing ids before exchanging the code", async () => {
    for (const extra of [{ waba_id: "2616648355452496" }, { phone_number_id: "1323932417479627" }, { waba_id: undefined }, { code: "" }]) {
      const g = graph();
      const r = await completeOnboarding(env(), await input(extra), g.fetchFn, NOW);
      expect(r.httpStatus).toBeGreaterThanOrEqual(400);
      expect(g.calls).toEqual([]);
    }
  });
  it("rejects a token for another app, without the scopes, or without the WABA, and stores nothing", async () => {
    const bad = [
      { app_id: "999", is_valid: true, scopes: ["whatsapp_business_management", "whatsapp_business_messaging"], granular_scopes: [{ scope: "whatsapp_business_management", target_ids: [WABA] }] },
      { app_id: APP, is_valid: true, scopes: ["whatsapp_business_management"], granular_scopes: [{ scope: "whatsapp_business_management", target_ids: [WABA] }] },
      { app_id: APP, is_valid: true, scopes: ["whatsapp_business_management", "whatsapp_business_messaging"], granular_scopes: [{ scope: "whatsapp_business_management", target_ids: ["777"] }] },
      { app_id: APP, is_valid: false, scopes: ["whatsapp_business_management", "whatsapp_business_messaging"], granular_scopes: [{ scope: "whatsapp_business_management", target_ids: [WABA] }] }
    ];
    for (const data of bad) {
      const g = graph({ "GET /debug_token": { data } });
      const r = await completeOnboarding(env(), await input(), g.fetchFn, NOW);
      expect(r).toMatchObject({ httpStatus: 403, body: { error: "COEX_TOKEN_REJECTED" } });
      expect(g.calls.length).toBe(2);
    }
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM coex_onboarding").get()).toEqual({ n: 0 });
  });
  it("a failed code exchange stores nothing and returns only the Graph error code", async () => {
    const g = graph({ "GET /oauth/access_token": new Response(JSON.stringify({ error: { code: 100, error_subcode: 36007, message: "secret detail" } }), { status: 400 }) });
    const r = await completeOnboarding(env(), await input(), g.fetchFn, NOW);
    expect(r).toEqual({ httpStatus: 502, body: { error: "COEX_CODE_EXCHANGE_FAILED", code: "GRAPH_100_36007" } });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM coex_onboarding").get()).toEqual({ n: 0 });
  });
  it("a different phone number id keeps the encrypted token but stops before subscribing", async () => {
    const g = graph();
    const r = await completeOnboarding(env({ COEX_SECONDARY_PHONE_NUMBER_ID: "400000000000999" }), await input(), g.fetchFn, NOW);
    expect(r).toMatchObject({ httpStatus: 409, body: { status: "PHONE_ID_MISMATCH", token_stored: true } });
    expect(g.calls.map((c) => c.path)).toEqual(["/oauth/access_token", "/debug_token"]);
  });
  it("a failed sync request is recorded and resume runs only the missing steps, never repeating a sync", async () => {
    const g = graph({ [`POST /${PHONE}/smb_app_data history`]: new Response(JSON.stringify({ error: { code: 131000 } }), { status: 500 }) });
    const r = await completeOnboarding(env(), await input(), g.fetchFn, NOW);
    expect(r).toMatchObject({ httpStatus: 502, body: { status: "HISTORY_SYNC_REQUEST_FAILED", error_code: "GRAPH_131000", contacts_sync_requested: true, history_sync_requested: false } });
    expect(await storedAccessToken(env(), NOW)).toBeNull();
    const g2 = graph();
    const resumed = await runPostOnboarding(env(), (await loadOnboarding(db))!, g2.fetchFn, NOW);
    expect(resumed).toMatchObject({ httpStatus: 200, body: { status: "COMPLETE" } });
    expect(g2.calls.map((c) => `${c.method} ${c.path} ${c.body ? JSON.parse(c.body).sync_type : ""}`.trim())).toEqual([`GET /${PHONE}`, `POST /${PHONE}/smb_app_data history`]);
  });
  it("an expired stored token is never used", async () => {
    await completeOnboarding(env(), await input(), graph().fetchFn, NOW);
    expect(await storedAccessToken(env(), new Date("2027-12-01T00:00:00Z"))).toBeNull();
  });
  it("summary carries no credential", async () => {
    await completeOnboarding(env(), await input(), graph().fetchFn, NOW);
    const s = onboardingSummary(await loadOnboarding(db));
    expect(Object.keys(s)).not.toContain("token_ciphertext");
    expect(JSON.stringify(s)).not.toMatch(/SYNTHETIC_BUSINESS_TOKEN|ciphertext|token_iv/);
  });
});
