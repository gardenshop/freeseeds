import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { unstable_dev } from "wrangler";

const config = "apps/api/wrangler.cutover-recovery-027.jsonc";
const tempRoot = join(process.env.LOCALAPPDATA ?? "C:/Users/nazim/AppData/Local", "Temp", "kilo");
const persistTo = await mkdtemp(join(tempRoot, "gfs-recovery-runtime-"));
const wrangler = join(process.cwd(), "node_modules/wrangler/bin/wrangler.js");
execFileSync(process.execPath,[wrangler,"d1","migrations","apply","getfreeseeds-staging","--local","--persist-to",persistTo,"--config",config],{cwd:process.cwd(),stdio:"ignore"});
const secret = "synthetic-local-recovery-secret";
const bindings = {
  DEPLOYMENT_STATE: "LOCAL_RECOVERY_INTEGRATION",
  LOCAL_RECOVERY_TEST_TOKEN: "synthetic-local-test-token",
  RECOVERY_MODE: "true",
  META_PROVIDER_ENABLED: "true",
  META_PHONE_NUMBER_ID: "synthetic-local-phone-id",
  META_APP_SECRET: secret,
  META_ACCESS_TOKEN: "synthetic-local-token",
  META_CAPI_ENABLED: "true",
  PAYMENT_CHOICE_RECOVERY_ENABLED: "false",
  PAYMENT_AUTOMATION_V2_ENABLED: "false",
  PAYMENT_REMINDERS_V2_ENABLED: "false",
  ORDER_INTENT_AUTOMATION_ENABLED: "false"
};

const start = (recoveryMode) => unstable_dev("tests/fixtures/recovery-runtime-worker.mjs", {
  config,
  envFiles: [],
  local: true,
  persist: true,
  persistTo,
  port: 0,
  logLevel: "error",
  vars: { ...bindings, RECOVERY_MODE: recoveryMode ? "true" : "false" },
  experimental: { disableExperimentalWarning: true, showInteractiveDevSession: false, testScheduled: true, watch: false }
});

const requestBody = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: bindings.META_PHONE_NUMBER_ID }, messages: [{
    from: "923009990001",
    id: "synthetic-workerd-recovery-inbound",
    timestamp: String(Math.floor(Date.now() / 1000) - 25 * 60 * 60),
    type: "text",
    text: { body: "SYNTHETIC EXPIRED LOCAL RECOVERY EVENT" }
  }] } }] }]
});
const payloadHash = createHash("sha256").update(requestBody).digest("hex");
const webhookRequest = (baseUrl) => new Request(`${baseUrl}/webhooks/whatsapp`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(requestBody).digest("hex")}`
  },
  body: requestBody
});
const tick = (worker) => worker.fetch(`http://${worker.address}:${worker.port}/__scheduled?cron=*+*+*+*+*`);

let worker;
try {
  worker = await start(true);
  const baseUrl = `http://${worker.address}:${worker.port}`;
  const request=webhookRequest(baseUrl);
  const accepted = await worker.fetch(request.url,{method:request.method,headers:Object.fromEntries(request.headers),body:requestBody});
  assert.equal(accepted.status, 200, `Recovery Worker should acknowledge only after local R2 readback; local status ${accepted.status}: ${await accepted.text()}`);
  await tick(worker);
  const testHeaders={"x-local-recovery-test-token":bindings.LOCAL_RECOVERY_TEST_TOKEN};
  const recoveryStateResponse=await worker.fetch(`http://${worker.address}:${worker.port}/__local/recovery-state?payloadHash=${payloadHash}`,{headers:testHeaders});
  const recoveryState=await recoveryStateResponse.json();
  assert.equal(recoveryState.markerStatus,"RECOVERY_PAYLOAD_RECONCILED","Recovery Cron must reconcile the real local D1/R2 bindings");
  assert.equal(recoveryState.r2Verified,true,"R2 body must remain readable and hash-verified in workerd");
  await worker.stop();
  worker = await start(false);
  await tick(worker);
  const queueSeedResponse=await worker.fetch(`http://${worker.address}:${worker.port}/__local/queue-disposition`,{method:"POST",headers:testHeaders});
  const queueSeed=await queueSeedResponse.json();
  assert.equal(queueSeedResponse.status,202);
  assert.equal(queueSeed.acknowledged,true,"actual Worker Queue handler must acknowledge quarantined CAPI");
  assert.equal(queueSeed.status,"QUARANTINED_CAPI_RELEASE_OFF");
  const response=await worker.fetch(`http://${worker.address}:${worker.port}/__local/recovery-state?payloadHash=${payloadHash}`,{headers:testHeaders});
  const finalState=await response.json();
  assert.equal(finalState?.markerStatus,"RECOVERY_PAYLOAD_RESUMED","Cron must read persisted R2 and finish resumption");
  assert.equal(finalState?.eventStatus,"SUPPRESSED_SERVICE_WINDOW","expired event must have an explicit no-send disposition");
  assert.equal(finalState?.r2Verified,true,"R2 evidence remains durable after Worker restart");
  console.log("PASS local workerd webhook, D1/R2, Cron restart/resume and Queue handler; provider network not invoked");
} finally {
  if (worker) await worker.stop();
  await rm(persistTo, { recursive: true, force: true });
}
