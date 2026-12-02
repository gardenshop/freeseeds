import api from "../../apps/api/src/index.ts";
import { webhookPayloadHash } from "@gfs/core";

function authorized(request, env) {
  return env.DEPLOYMENT_STATE === "LOCAL_RECOVERY_INTEGRATION" && Boolean(env.LOCAL_RECOVERY_TEST_TOKEN) && request.headers.get("x-local-recovery-test-token") === env.LOCAL_RECOVERY_TEST_TOKEN;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/__local/") && !authorized(request, env)) return new Response("Not Found", { status: 404 });
    if (url.pathname === "/__local/recovery-state" && request.method === "GET") {
      const payloadHash = url.searchParams.get("payloadHash") ?? "";
      const marker = await env.DB.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=? AND event_type='RECOVERY_PAYLOAD'").bind(`recovery-payload:${payloadHash}`).first();
      const event = await env.DB.prepare("SELECT status FROM whatsapp_events WHERE provider_event_id=?").bind("message:synthetic-workerd-recovery-inbound").first();
      let r2Verified = false;
      if (payloadHash) {
        try {
          const body = await env.RECEIPTS.get(`recovery-inbound/${payloadHash}.json`);
          r2Verified = Boolean(body && await webhookPayloadHash(await body.arrayBuffer()) === payloadHash);
        } catch { r2Verified = false; }
      }
      return Response.json({ markerStatus: marker?.status ?? null, eventStatus: event?.status ?? null, r2Verified });
    }
    if (url.pathname === "/__local/queue-disposition" && request.method === "POST") {
      const idempotencyKey = `local-capi-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    await env.DB.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES(?,?, 'CAPI_LEAD',?,?, 'PENDING',0,?,?,?)")
      .bind(crypto.randomUUID(), idempotencyKey, "local-test-only", "{}", now, now, now).run();
      const body={ kind: "CAPI_LEAD", idempotencyKey, entityId: "local-test-only", schemaVersion: 1 };
      await env.EVENTS.send(body);
      let acknowledged=false;
      await api.queue({queue:"getfreeseeds-events-staging",messages:[{body,attempts:0,ack:()=>{acknowledged=true;},retry:()=>{throw new Error("CAPI quarantine must not retry");}}]},env,ctx);
      const status=await env.DB.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").bind(idempotencyKey).first();
      return Response.json({ accepted: true, acknowledged, status:status?.status??null }, { status: 202 });
    }
    if (url.pathname === "/__local/queue-state" && request.method === "GET") {
      const status = await env.DB.prepare("SELECT status FROM outbox_jobs WHERE idempotency_key=?").bind(url.searchParams.get("idempotencyKey") ?? "").first();
      return Response.json({ status: status?.status ?? null });
    }
    return api.fetch(request, env, ctx);
  },
  scheduled(controller, env, ctx) {
    return api.scheduled(controller, env, ctx);
  },
  queue(batch, env, ctx) {
    return api.queue(batch, env, ctx);
  }
};
