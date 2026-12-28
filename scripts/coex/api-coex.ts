// GFS-WA-COEX-005. The production API code, unmodified, on independent coexistence staging resources.
// Fails closed: serves nothing unless the environment, database and recipients prove they are the staging setup.
import production from "../../apps/api/src/index";
import { loadControl, setControl } from "../../apps/api/src/coexistence-control";
import { PRODUCTION_IDENTIFIERS, coexEnvironmentProblems, coexOutboundRefusal, coexPartyRefusal, coexWebhookRefusal } from "./isolation";
import { SIGNUP_PATH, signupResponse } from "./signup-page";
import { configureTesterFreeTier } from "../../packages/core/src/coex-tester-free-tier";
import { refreshTesterFreeTierMeter, testerFreeTierPolicyFromEnv } from "./free-tier-meter";
import { SIGNUP_COMPLETE_PATH, completeOnboarding, issueState, loadOnboarding, numberStatus, onboardingSummary, runPostOnboarding, storedAccessToken } from "./onboarding";

type CoexEnv = Parameters<typeof production.scheduled>[1] & {
  COEX_CONTROL_KEY?: string; COEX_SECONDARY_PHONE_NUMBER_ID?: string; COEX_TEST_CONTACTS?: string; COEX_BUSINESS_NUMBER?: string;
  COEX_META_APP_ID?: string; COEX_SIGNUP_CONFIG_ID?: string; COEX_GRAPH_VERSION?: string; COEX_TOKEN_KEY?: string;
  COEX_TESTER_FREE_TIER_ENABLED?: string; COEX_TESTER_FREE_TIER_MONTHLY_CAP?: string; COEX_WABA_ID?: string;
};

const realFetch = globalThis.fetch.bind(globalThis);
let secondaryId = "";
let recipients: string[] = [];

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = input instanceof Request ? input : null;
  const url = request ? request.url : String(input);
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  const body = typeof init?.body === "string" ? init.body : request && method !== "GET" ? await request.clone().text() : "";
  const refusal = secondaryId ? coexOutboundRefusal({ url, method, body: init?.body instanceof FormData ? "" : body }, secondaryId, recipients) : "COEX_NOT_CONFIGURED";
  if (refusal) throw new Error(refusal);
  return realFetch(input, init);
}) as typeof fetch;

/** Onboarding Graph calls use the real fetch; scripts/coex/onboarding.ts applies its own fixed allowlist. */
const onboardingFetch = (url: string, init?: RequestInit) => realFetch(url, init);

function configure(env: CoexEnv): void {
  secondaryId = env.COEX_SECONDARY_PHONE_NUMBER_ID ?? "";
  recipients = (env.COEX_TEST_CONTACTS ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  // GFS-WA-COEX-011: the tester-only free monthly allowance; off unless every input is configured.
  configureTesterFreeTier(testerFreeTierPolicyFromEnv(env));
}

/** When no token secret is set, the staging Worker sends with the encrypted business token from onboarding. */
async function withToken(env: CoexEnv): Promise<CoexEnv> {
  if (env.META_ACCESS_TOKEN) return env;
  const token = await storedAccessToken(env, new Date());
  return token ? { ...env, META_ACCESS_TOKEN: token } : env;
}

async function refusal(env: CoexEnv): Promise<Response | null> {
  const problems = coexEnvironmentProblems(env as unknown as Record<string, unknown>);
  if (!problems.length) {
    const marker = await env.DB.prepare("SELECT value FROM coex_marker").first<{ value: string }>().catch(() => null);
    if (marker?.value !== "GFS_WA_COEX_005") problems.push("DATABASE_IS_NOT_THE_COEX_STAGING_DATABASE");
  }
  return problems.length ? Response.json({ error: "COEX_ISOLATION_REFUSED", problems }, { status: 503 }) : null;
}

/** GFS-WA-COEX-022: without these rows the unchanged production code can only answer "choose a listed option" or hide COD. */
async function missingReferenceData(db: D1Database): Promise<string[]> {
  const checks: Array<[string, string]> = [
    ["PRODUCTS", "SELECT COUNT(*) AS n FROM products"],
    ["DELIVERY_RATES", "SELECT COUNT(*) AS n FROM province_delivery_rates"],
    ["AUDITED_COD_CONFIGURATION", "SELECT COUNT(*) AS n FROM cod_configuration c JOIN audit_log a ON a.id=c.revision AND a.action='COD_CONFIGURATION_UPDATED' AND a.actor_id=c.updated_by AND a.created_at=c.updated_at WHERE c.enabled=1"]
  ];
  const missing: string[] = [];
  for (const [name, sql] of checks) if (!(await db.prepare(sql).first<{ n: number }>().catch(() => null))?.n) missing.push(name);
  return missing;
}

function authorized(request: Request, env: CoexEnv): boolean {
  const given = request.headers.get("x-coex-key") ?? "", expected = env.COEX_CONTROL_KEY ?? "";
  if (!expected || given.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1) difference |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

export default {
  async fetch(request: Request, env: CoexEnv, ctx: ExecutionContext): Promise<Response> {
    configure(env);
    const refused = await refusal(env);
    if (refused) return refused;
    const url = new URL(request.url), path = url.pathname;
    if (path === SIGNUP_PATH) {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      const state = await issueState(env.DB, new Date()).catch(() => "");
      return signupResponse({ appId: env.COEX_META_APP_ID, configId: env.COEX_SIGNUP_CONFIG_ID, graphVersion: env.COEX_GRAPH_VERSION }, PRODUCTION_IDENTIFIERS, state);
    }
    if (path === SIGNUP_COMPLETE_PATH) {
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
      if (request.headers.get("origin") !== url.origin) return Response.json({ error: "COEX_SIGNUP_ORIGIN_FORBIDDEN" }, { status: 403 });
      if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return Response.json({ error: "COEX_SIGNUP_CONTENT_TYPE" }, { status: 415 });
      const text = await request.text();
      if (text.length > 4096) return Response.json({ error: "COEX_SIGNUP_BODY_TOO_LARGE" }, { status: 413 });
      let input: Record<string, unknown> = {};
      try { input = JSON.parse(text) as Record<string, unknown>; } catch { return Response.json({ error: "COEX_SIGNUP_BODY_INVALID" }, { status: 400 }); }
      const result = await completeOnboarding(env, input, onboardingFetch, new Date());
      return Response.json(result.body, { status: result.httpStatus, headers: { "cache-control": "no-store" } });
    }
    if (path.startsWith("/__coex/")) {
      if (!authorized(request, env)) return new Response("Forbidden", { status: 403 });
      if (path === "/__coex/onboarding") return Response.json(onboardingSummary(await loadOnboarding(env.DB).catch(() => null)));
      if (path === "/__coex/onboarding/resume" && request.method === "POST") {
        const row = await loadOnboarding(env.DB);
        if (!row) return Response.json({ error: "COEX_NO_ONBOARDING" }, { status: 404 });
        const result = await runPostOnboarding(env, row, onboardingFetch, new Date());
        return Response.json(result.body, { status: result.httpStatus });
      }
      // Meta Support's first onboarding check (case 1193626810269452). Read-only; returns the two fields and nothing else.
      if (path === "/__coex/number" && request.method === "GET") {
        const current = await withToken(env);
        return Response.json(await numberStatus(secondaryId, current.META_ACCESS_TOKEN ?? "", env.COEX_GRAPH_VERSION, onboardingFetch));
      }
      const { waId } = (request.method === "POST" ? await request.json().catch(() => ({})) : {}) as { waId?: string };
      const allowed = recipients.map((c) => c.replace(/\D/g, ""));
      if (path !== "/__coex/health" && path !== "/__coex/meter" && (!waId || !allowed.includes(waId.replace(/\D/g, "")))) return Response.json({ error: "COEX_CONTACT_NOT_ALLOWLISTED" }, { status: 400 });
      if (path === "/__coex/meter" && request.method === "POST") {
        if (!testerFreeTierPolicyFromEnv(env)) return Response.json({ error: "COEX_TESTER_FREE_TIER_OFF" }, { status: 409 });
        const status = await refreshTesterFreeTierMeter(env.DB, env, new Date(), onboardingFetch, true);
        const row = await env.DB.prepare("SELECT value FROM configuration WHERE key='coex.pricing_month'").first<{ value: string }>();
        return Response.json({ status, snapshot: row ? JSON.parse(row.value) as unknown : null });
      }
      if (path === "/__coex/health") return Response.json({ ok: true, enabled: env.COEX_ENABLED === "true", testerFreeTier: testerFreeTierPolicyFromEnv(env) !== null, missingReferenceData: await missingReferenceData(env.DB) });
      if (path === "/__coex/state") return Response.json(await loadControl(env.DB, waId!.replace(/\D/g, "")));
      if (path === "/__coex/return-to-bot") return Response.json(await setControl(env.DB, waId!, "RETURN_TO_BOT", new Date().toISOString()));
      if (path === "/__coex/close") return Response.json(await setControl(env.DB, waId!, "CLOSE", new Date().toISOString()));
      return new Response("Not found", { status: 404 });
    }
    if (request.method === "POST" && path === "/webhooks/whatsapp") {
      let payload: unknown = null;
      try { payload = await request.clone().json(); } catch { /* the production handler rejects it */ }
      const rejected = coexWebhookRefusal(payload, env.COEX_SECONDARY_PHONE_NUMBER_ID ?? "");
      if (rejected && payload !== null) return Response.json({ error: rejected }, { status: 403 });
      const outsider = payload === null ? null : coexPartyRefusal(payload, recipients, env.COEX_BUSINESS_NUMBER ?? "");
      if (outsider) return Response.json({ ok: true, ignored: outsider }, { status: 200 });
      // A tester message may need a reply under the free allowance: refresh the meter first (fails closed on error).
      if (testerFreeTierPolicyFromEnv(env) && JSON.stringify(payload ?? {}).includes("\"messages\"")) await refreshTesterFreeTierMeter(env.DB, env, new Date(), onboardingFetch).catch(() => "FAILED");
    }
    return production.fetch(request, await withToken(env), ctx);
  },
  async scheduled(controller: ScheduledController, env: CoexEnv, ctx: ExecutionContext): Promise<void> {
    configure(env);
    if (await refusal(env)) return;
    await production.scheduled(controller, await withToken(env), ctx);
  },
  async queue(batch: Parameters<typeof production.queue>[0], env: CoexEnv): Promise<void> {
    configure(env);
    if (await refusal(env)) { batch.retryAll({ delaySeconds: 60 }); return; }
    await production.queue(batch, await withToken(env));
  }
};
