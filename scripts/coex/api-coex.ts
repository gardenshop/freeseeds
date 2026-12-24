// GFS-WA-COEX-005. The production API code, unmodified, on independent coexistence staging resources.
// Fails closed: serves nothing unless the environment, database and recipients prove they are the staging setup.
import production from "../../apps/api/src/index";
import { loadControl, setControl } from "../../apps/api/src/coexistence-control";
import { PRODUCTION_IDENTIFIERS, coexEnvironmentProblems, coexOutboundRefusal, coexWebhookRefusal } from "./isolation";
import { SIGNUP_PATH, signupResponse } from "./signup-page";

type CoexEnv = Parameters<typeof production.scheduled>[1] & { COEX_CONTROL_KEY?: string; COEX_SECONDARY_PHONE_NUMBER_ID?: string; COEX_TEST_CONTACTS?: string; COEX_META_APP_ID?: string; COEX_SIGNUP_CONFIG_ID?: string; COEX_GRAPH_VERSION?: string };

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

function configure(env: CoexEnv): void {
  secondaryId = env.COEX_SECONDARY_PHONE_NUMBER_ID ?? "";
  recipients = (env.COEX_TEST_CONTACTS ?? "").split(",").map((c) => c.trim()).filter(Boolean);
}

async function refusal(env: CoexEnv): Promise<Response | null> {
  const problems = coexEnvironmentProblems(env as unknown as Record<string, unknown>);
  if (!problems.length) {
    const marker = await env.DB.prepare("SELECT value FROM coex_marker").first<{ value: string }>().catch(() => null);
    if (marker?.value !== "GFS_WA_COEX_005") problems.push("DATABASE_IS_NOT_THE_COEX_STAGING_DATABASE");
  }
  return problems.length ? Response.json({ error: "COEX_ISOLATION_REFUSED", problems }, { status: 503 }) : null;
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
    const path = new URL(request.url).pathname;
    if (path === SIGNUP_PATH) {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      return signupResponse({ appId: env.COEX_META_APP_ID, configId: env.COEX_SIGNUP_CONFIG_ID, graphVersion: env.COEX_GRAPH_VERSION }, PRODUCTION_IDENTIFIERS);
    }
    if (path.startsWith("/__coex/")) {
      if (!authorized(request, env)) return new Response("Forbidden", { status: 403 });
      const { waId } = (request.method === "POST" ? await request.json().catch(() => ({})) : {}) as { waId?: string };
      const allowed = recipients.map((c) => c.replace(/\D/g, ""));
      if (path !== "/__coex/health" && (!waId || !allowed.includes(waId.replace(/\D/g, "")))) return Response.json({ error: "COEX_CONTACT_NOT_ALLOWLISTED" }, { status: 400 });
      if (path === "/__coex/health") return Response.json({ ok: true, enabled: env.COEX_ENABLED === "true" });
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
    }
    return production.fetch(request, env, ctx);
  },
  async scheduled(controller: ScheduledController, env: CoexEnv, ctx: ExecutionContext): Promise<void> {
    configure(env);
    if (await refusal(env)) return;
    await production.scheduled(controller, env, ctx);
  },
  async queue(batch: Parameters<typeof production.queue>[0], env: CoexEnv): Promise<void> {
    configure(env);
    if (await refusal(env)) { batch.retryAll({ delaySeconds: 60 }); return; }
    await production.queue(batch, env);
  }
};
