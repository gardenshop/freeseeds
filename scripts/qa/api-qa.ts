// GFS-WA-QA-001. The production API Worker, unmodified, on isolated QA resources.
// Every Meta call is answered here and recorded in qa_outbound; no other outbound request is allowed.
import production from "../../apps/api/src/index";
import { QA_RECIPIENT, qaEnvironmentProblems, webhookParties } from "./isolation";

type QaEnv = Parameters<typeof production.scheduled>[1] & { QA_CONTROL_KEY?: string };

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let db: D1Database | undefined;
let files: R2Bucket | undefined;
/** A synthetic voice note stored by the acceptance run; its media ID names the clip. */
const clipOf = (path: string) => /\/(qa-audio-[a-z_]+)$/.exec(path)?.[1];

async function mockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const clip = clipOf(url.pathname);
  if (url.hostname === "synthetic-media.invalid" && clip) { const stored = await files?.get(`synthetic-nonpayable/${clip}.ogg`); return stored ? new Response(await stored.arrayBuffer(), { headers: { "content-type": "audio/ogg" } }) : new Response("Not found", { status: 404 }); }
  if (url.hostname === "synthetic-media.invalid") return new Response(png, { headers: { "content-type": "image/png" } });
  if (url.hostname !== "graph.facebook.com" || !db) throw new Error("WA_QA_NETWORK_FORBIDDEN");
  if (url.pathname.endsWith("/media")) return Response.json({ id: `qa-media-${crypto.randomUUID()}` });
  if (clip) return Response.json({ url: `https://synthetic-media.invalid/${clip}`, mime_type: "audio/ogg; codecs=opus" });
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
    files = env.RECEIPTS;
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
        const { key, audio } = await request.json() as { key: string; audio?: string };
        if (!key.startsWith("synthetic-nonpayable/") && !(audio && key.startsWith("responses/"))) return new Response("Bad key", { status: 400 });
        await env.RECEIPTS.put(key, audio ? Uint8Array.from(atob(audio), (char) => char.charCodeAt(0)) : png, { httpMetadata: { contentType: audio ? "audio/ogg" : "image/png" } });
        return Response.json({ ok: true });
      }
      if (path === "/__qa/tick") {
        const { time } = await request.json() as { time: number };
        await production.scheduled({ scheduledTime: time, cron: "* * * * *", noRetry() {} } as ScheduledController, env, ctx);
        return Response.json({ ok: true });
      }
      return new Response("Not found", { status: 404 });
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
    if (await refusal(env)) return;
    await production.scheduled(controller, env, ctx);
  },
  async queue(batch: Parameters<typeof production.queue>[0], env: QaEnv): Promise<void> {
    db = env.DB;
    if (await refusal(env)) { batch.retryAll({ delaySeconds: 60 }); return; }
    await production.queue(batch, env);
  }
};
