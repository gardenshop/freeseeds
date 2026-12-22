// GFS-WA-QA-001. The production API Worker, unmodified, on isolated QA resources.
// Every Meta call is answered here and recorded in qa_outbound; no other outbound request is allowed.
// The one exception is the restricted handset transport in meta-test-transport.ts, which is off by default.
import production from "../../apps/api/src/index";
import { QA_RECIPIENT, qaEnvironmentProblems, webhookParties } from "./isolation";
import { mayReachMeta, metaTestProblems, metaTestRequested, prepareInbound } from "./meta-test-transport";

type QaEnv = Parameters<typeof production.scheduled>[1] & { QA_CONTROL_KEY?: string };

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let db: D1Database | undefined;
let current: Record<string, unknown> = {};
const realFetch = globalThis.fetch.bind(globalThis);

/** A billable status from Meta stops all real sends until a person deletes the row. */
const BILLABLE_LATCH = "__qa_billable__";
async function realSend(input: RequestInfo | URL, init: RequestInit | undefined, url: URL): Promise<Response | null> {
  if (!db || !metaTestRequested(current)) return null;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const body = typeof init?.body === "string" ? init.body : input instanceof Request && url.pathname.endsWith("/messages") ? await input.clone().text() : init?.body;
  if (!await mayReachMeta(current, url, method, body)) throw new Error("WA_QA_REAL_REQUEST_REFUSED");
  const used = await db.prepare("SELECT COUNT(*) AS n,SUM(wa_id=?) AS billable FROM qa_outbound WHERE wa_id=? OR provider_message_id LIKE 'wamid.%'").bind(BILLABLE_LATCH, BILLABLE_LATCH).first<{ n: number; billable: number | null }>();
  if (Number(used?.billable ?? 0) > 0) throw new Error("WA_QA_BILLABLE_LATCH");
  if (Number(used?.n ?? 0) >= 2000) throw new Error("WA_QA_SEND_CAP");
  const response = await realFetch(input, init);
  if (method === "POST" && url.pathname.endsWith("/messages") && typeof body === "string") {
    const answer = await response.clone().json().catch(() => null) as { messages?: Array<{ id?: string }> } | null;
    const to = String((JSON.parse(body) as { to?: unknown }).to ?? "");
    if (to) await db.prepare("INSERT INTO qa_outbound(wa_id,provider_message_id,http_status,body) VALUES(?,?,?,?)").bind(to.replace(/^\+/, ""), answer?.messages?.[0]?.id ?? null, response.status, body).run();
  }
  return response;
}

async function mockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const real = await realSend(input, init, url);
  if (real) return real;
  if (url.hostname === "synthetic-media.invalid") return new Response(png, { headers: { "content-type": "image/png" } });
  if (url.hostname !== "graph.facebook.com" || !db) throw new Error("WA_QA_NETWORK_FORBIDDEN");
  if (url.pathname.endsWith("/media")) return Response.json({ id: `qa-media-${crypto.randomUUID()}` });
  if (!url.pathname.endsWith("/messages")) return Response.json({ url: "https://synthetic-media.invalid/receipt.png", mime_type: "image/png", file_size: png.byteLength });
  const body = typeof init?.body === "string" ? init.body : input instanceof Request ? await input.clone().text() : "{}";
  const message = JSON.parse(body) as { to?: string; status?: string };
  if (message.status === "read") return Response.json({ success: true });
  const to = String(message.to ?? "").replace(/^\+/, "");
  if (!QA_RECIPIENT.test(to)) throw new Error("WA_QA_RECIPIENT_NOT_ALLOWLISTED");
  const fault = await db.prepare("DELETE FROM qa_faults WHERE id=(SELECT id FROM qa_faults WHERE wa_id=? ORDER BY id LIMIT 1) RETURNING http_status").bind(to).first<{ http_status: number }>();
  const id = fault ? null : `wamid.qa.${crypto.randomUUID()}`;
  await db.prepare("INSERT INTO qa_outbound(wa_id,provider_message_id,http_status,body) VALUES(?,?,?,?)").bind(to, id, fault?.http_status ?? 200, body).run();
  if (fault) return Response.json({ error: { message: "Synthetic provider rejection", type: "OAuthException", code: fault.http_status === 429 ? 130429 : 131026 } }, { status: fault.http_status });
  return Response.json({ messages: [{ id }] });
}
globalThis.fetch = mockFetch as typeof fetch;

async function refusal(env: QaEnv): Promise<Response | null> {
  const problems = qaEnvironmentProblems(env as unknown as Record<string, unknown>);
  if (!problems.length) {
    const marker = await env.DB.prepare("SELECT value FROM qa_marker").first<{ value: string }>().catch(() => null);
    if (marker?.value !== "GFS_WA_QA_001") problems.push("DATABASE_IS_NOT_THE_QA_DATABASE");
  }
  return problems.length ? Response.json({ error: "WA_QA_ISOLATION_REFUSED", problems }, { status: 503 }) : null;
}

function authorized(request: Request, env: QaEnv): boolean {
  const given = request.headers.get("x-qa-key") ?? "", expected = env.QA_CONTROL_KEY ?? "";
  if (!expected || given.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1) difference |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

export default {
  async fetch(request: Request, env: QaEnv, ctx: ExecutionContext): Promise<Response> {
    db = env.DB;
    current = env as unknown as Record<string, unknown>;
    const refused = await refusal(env);
    if (refused) return refused;
    const path = new URL(request.url).pathname;
    if (path.startsWith("/__qa/")) {
      if (!authorized(request, env)) return new Response("Forbidden", { status: 403 });
      if (path === "/__qa/sql") {
        const { sql, args = [] } = await request.json() as { sql: string; args?: unknown[] };
        return Response.json((await env.DB.prepare(sql).bind(...args).all()).results);
      }
      if (path === "/__qa/r2") {
        const { key } = await request.json() as { key: string };
        if (!key.startsWith("synthetic-nonpayable/")) return new Response("Bad key", { status: 400 });
        await env.RECEIPTS.put(key, png, { httpMetadata: { contentType: "image/png" } });
        return Response.json({ ok: true });
      }
      if (path === "/__qa/tick") {
        const { time } = await request.json() as { time: number };
        await production.scheduled({ scheduledTime: time, cron: "* * * * *", noRetry() {} } as ScheduledController, env, ctx);
        return Response.json({ ok: true });
      }
      return new Response("Not found", { status: 404 });
    }
    if (request.method === "POST" && path === "/webhooks/whatsapp" && metaTestRequested(current)) {
      const problems = metaTestProblems(current);
      if (problems.length) return Response.json({ error: "WA_QA_META_TEST_REFUSED", problems }, { status: 503 });
      const inbound = await prepareInbound(current, await request.text(), request.headers.get("x-hub-signature-256") ?? "");
      if (inbound.kind === "refused") return Response.json({ error: inbound.reason }, { status: 403 });
      if (inbound.kind === "billable") {
        await env.DB.prepare("INSERT INTO qa_outbound(wa_id,provider_message_id,http_status,body) VALUES(?,NULL,0,'{}')").bind(BILLABLE_LATCH).run();
        return Response.json({ stopped: "WA_QA_BILLABLE_LATCH" });
      }
      const headers = new Headers(request.headers);
      headers.set("x-hub-signature-256", inbound.signature);
      headers.delete("content-length");
      return production.fetch(new Request(request.url, { method: "POST", headers, body: inbound.body }), env, ctx);
    }
    if (request.method === "POST" && path === "/webhooks/whatsapp") {
      let payload: unknown = null;
      try { payload = await request.clone().json(); } catch { /* the production handler rejects it */ }
      if (webhookParties(payload).some((party) => !QA_RECIPIENT.test(party))) return Response.json({ error: "WA_QA_RECIPIENT_NOT_ALLOWLISTED" }, { status: 403 });
    }
    return production.fetch(request, env, ctx);
  },
  async scheduled(controller: ScheduledController, env: QaEnv, ctx: ExecutionContext): Promise<void> {
    db = env.DB;
    current = env as unknown as Record<string, unknown>;
    if (await refusal(env)) return;
    await production.scheduled(controller, env, ctx);
  },
  async queue(batch: Parameters<typeof production.queue>[0], env: QaEnv): Promise<void> {
    db = env.DB;
    current = env as unknown as Record<string, unknown>;
    if (await refusal(env)) { batch.retryAll({ delaySeconds: 60 }); return; }
    await production.queue(batch, env);
  }
};
