// GFS-RUNTIME-ACCEPTANCE-001. Starts the real API and Admin Workers on a fresh local D1/R2 with synthetic
// data (Meta calls are answered inside the API Worker), then drives the critical journeys over HTTP. Local only.
//   npm run test:runtime            run and exit
//   npm run test:runtime -- --serve run, then keep both Workers up for browser checks (Ctrl+C to stop)
import { execFileSync, execSync, spawn } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const serve = process.argv.includes("--serve");
const ADMIN = "http://127.0.0.1:8791", API = "http://127.0.0.1:8792";

// Task095: the Workers use fixed ports, so two overlapping runs corrupt each other (intermittent shipment, journey and harness failures).
// One run at a time: a lock file naming the live process; a second run refuses instead of reporting false failures.
const lockFile = join(tmpdir(), "gfs-runtime-acceptance.lock");
for (let attempt = 0; ; attempt += 1) {
  try { closeSync(openSync(lockFile, "wx")); writeFileSync(lockFile, String(process.pid)); break; } catch {
    const owner = Number(readFileSync(lockFile, "utf8") || 0);
    let alive = false; try { process.kill(owner, 0); alive = owner > 0 && owner !== process.pid; } catch { alive = false; }
    if (alive || attempt > 2) { console.error(`RUNTIME REFUSED: another runtime acceptance run (pid ${owner}) is active; fixed ports 8791/8792 cannot be shared.`); process.exit(2); }
    rmSync(lockFile, { force: true });
  }
}
process.on("exit", () => { try { if (Number(readFileSync(lockFile, "utf8")) === process.pid) rmSync(lockFile, { force: true }); } catch { /* already gone */ } });
const SECRET = "synthetic-runtime-secret", PHONE = "synthetic-phone-id", OWNER = "admin@example.test";
// GFS-WA-COEX-026A: the second (coexistence) number, synthetic. A contact listed in routes writes to that number.
const COEX = { path: "/webhooks/whatsapp-coex", phone: "synthetic-coex-phone-id", secret: "synthetic-runtime-coex-secret" };
const PRIMARY = { path: "/webhooks/whatsapp", phone: PHONE, secret: SECRET };
const routes = new Map();
const COEX_CONTACTS = "923000000301,923000000303,923000000304";
const persist = mkdtempSync(join(tmpdir(), "gfs-runtime-"));
const local = ["--local", "--persist-to", persist, "--config", "apps/api/wrangler.v2-local.jsonc"];
const bin = (await import("node:module")).createRequire(import.meta.url).resolve("wrangler/package.json").replace(/package\.json$/, "bin/wrangler.js");
const cli = (args) => execFileSync(process.execPath, [bin, ...args, ...local], { stdio: "pipe", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, CI: "1" } });

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok) }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` :: ${detail}`}`); };

cli(["d1", "migrations", "apply", "gfs-next-v2-local"]);
const d1Dir = join(persist, "v3", "d1", "miniflare-D1DatabaseObject");
const file = readdirSync(d1Dir).find((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"));
const open = () => { const connection = new DatabaseSync(join(d1Dir, file)); connection.exec("PRAGMA busy_timeout=5000"); return connection; };
let db = open();
const get = (sql, ...values) => db.prepare(sql).get(...values);
const run = (sql, ...values) => db.prepare(sql).run(...values);
const count = (sql) => Number(get(`SELECT COUNT(*) AS n FROM ${sql}`).n);
check("database: all migrations applied to an empty local D1", count("d1_migrations") === readdirSync("migrations").filter((name) => name.endsWith(".sql")).length);

// Synthetic, non-payable seed data.
const stamp = new Date().toISOString();
db.exec("INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES('synthetic-seeds','FREE_5_PACK_VEGETABLE_SEEDS','Synthetic seeds',0,1,'2026-01-01','2026-01-01'),('synthetic-fertilizer','MICRO_NUTRIENTS_FERTILIZER','Synthetic fertilizer',75,1,'2026-01-01','2026-01-01')");
db.exec("INSERT INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES('Synthetic Province',125,1,'2026-01-01','2026-01-01')");
const revision = randomUUID();
run("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)", revision, "COD_CONFIGURATION_UPDATED", "ADMIN", OWNER, "COD_CONFIGURATION", "default", randomUUID(), JSON.stringify({ enabled: true, feePkr: 125, collectionPolicyHash: null, remittancePolicyHash: null }), stamp);
run("UPDATE cod_configuration SET enabled=1,fee_pkr=125,collection_policy_hash=NULL,remittance_policy_hash=NULL,revision=?,updated_by=?,updated_at=? WHERE id='default'", revision, OWNER, stamp);
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const sha = createHash("sha256").update(png).digest("hex");
for (const method of ["JAZZCASH", "EASYPAISA"]) {
  const key = `synthetic-nonpayable/${method}.png`, text = "NON-PAYABLE TEST {amount} {recipientName} {tillId}";
  run("UPDATE payment_methods SET recipient_name=?,till_id=?,qr_r2_key=?,qr_sha256=?,qr_mime_type='image/png',qr_size_bytes=8,instructions=?,instructions_ur=?,reference_instruction=?,reference_instruction_ur=?,heading_ur=?,receipt_instructions=?,receipt_instructions_ur=? WHERE method=?",
    `NON-PAYABLE ${method}`, `TEST-ONLY-${method}`, key, sha, text, text, "TEST {orderNumber}", "TEST {orderNumber}", "NON-PAYABLE TEST", "NON-PAYABLE TEST RECEIPT", "NON-PAYABLE TEST RECEIPT", method);
  run("INSERT INTO payment_qr_assets(id,method,source_r2_key,source_sha256,source_mime_type,source_size_bytes,derivative_r2_key,derivative_sha256,derivative_mime_type,derivative_size_bytes,derivative_width,derivative_height,payload_sha256,decoder_agreement,payload_match,scan_pass,decoder_versions,extractor_version,independent_ownership_verified,independent_evidence_ref,created_at,created_by) VALUES(?,?,?,?,'image/png',8,?,?,'image/png',8,1,1,?,1,1,1,'SYNTHETIC-NOT-SCANNABLE','SYNTHETIC',1,'SYNTHETIC-NON-PAYABLE',?,'TEST_FIXTURE')", randomUUID(), method, key, sha, key, sha, sha, stamp);
  run("UPDATE payment_methods SET qr_owner_verified=1,enabled=1 WHERE method=?", method);
  const qr = join(persist, `${method}.png`);
  writeFileSync(qr, png);
  execFileSync(process.execPath, [bin, "r2", "object", "put", `gfs-next-v2-local/${key}`, "--file", qr, "--content-type", "image/png", ...local], { stdio: "pipe" });
}

// The Workers open the same SQLite file; starting them one at a time with no other open handle avoids lock errors.
db.close();
const logs = [];
const start = (app, port, vars) => {
  const child = spawn(process.execPath, [bin, "dev", "--config", `apps/${app}/wrangler.${app === "api" ? "v2-runtime" : "v2-local"}.jsonc`, "--persist-to", persist, "--port", String(port), "--inspector-port", String(port + 1000), "--show-interactive-dev-session=false", ...(app === "api" ? ["--test-scheduled"] : []), ...vars.flatMap(([k, v]) => ["--var", `${k}:${v}`])], { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (data) => logs.push(`${app} ${data}`));
  child.stderr.on("data", (data) => logs.push(`${app} ${data}`));
  return child;
};
const workers = [];
const startApi = (extra = []) => start("api", 8792, [...extra, ["META_APP_SECRET", SECRET], ["META_ACCESS_TOKEN", "synthetic-runtime-token"], ["META_PHONE_NUMBER_ID", PHONE], ["WHATSAPP_CHECKOUT_MODE", "guided"], ["COD_V1_ENABLED", "true"], ["COD_ROLLOUT_MODE", "PUBLIC"], ["COD_REFERENCE_HMAC_KEY", "synthetic-runtime-hmac-key-0123456789abcdef"],
    ["WHATSAPP_REACTIVE_RESPONSE_ENABLED", "true"], ["WHATSAPP_REACTIVE_RESPONSE_BUDGET_ID", "runtime"], ["WHATSAPP_REACTIVE_RESPONSE_BUDGET_CENTS", "500"], ["WHATSAPP_REACTIVE_RESPONSE_MAX_COST_CENTS", "1"],
    ["COEX_PHONE_NUMBER_ID", COEX.phone], ["COEX_ACCESS_TOKEN", "synthetic-runtime-coex-token"], ["COEX_APP_SECRET", COEX.secret], ["COEX_VERIFY_TOKEN", "synthetic-runtime-verify"], ["COEX_TEST_CONTACTS", COEX_CONTACTS], ["COEX_START_KEYWORDS", "start"]]);
const stop = () => { for (const child of workers) { try { execSync(process.platform === "win32" ? `taskkill /pid ${child.pid} /T /F` : `kill ${child.pid}`, { stdio: "ignore" }); } catch { /* already stopped */ } } };
const waitFor = async (url) => { for (let i = 0; i < 180; i += 1) { try { return await fetch(url); } catch { await new Promise((resolve) => setTimeout(resolve, 1000)); } } throw new Error(`NOT_STARTED ${url}`); };

const latencies = [];
let sequence = 0;
async function webhook(messages, phone, secret, route = routes.get(messages[0]?.from) ?? PRIMARY) {
  phone ??= route.phone; secret ??= route.secret;
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, messages } }] }] });
  const started = performance.now();
  const response = await fetch(`${API}${route.path}`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` }, body });
  await response.arrayBuffer();
  if (response.ok) latencies.push(performance.now() - started);
  return response;
}
const conversation = (from) => { const row = get("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?", from); return row ? { state: row.state, data: JSON.parse(row.state_data) } : undefined; };
const promptContext = (from) => {
  const expected = conversation(from)?.data.currentPromptHash;
  return db.prepare("SELECT provider_message_id AS id FROM outbound_messages WHERE provider_message_id IS NOT NULL ORDER BY updated_at DESC").all().find((row) => createHash("sha256").update(row.id).digest("hex") === expected)?.id;
};
async function say(from, input, extra = {}) {
  const base = { from, id: `rt-${from}-${++sequence}`, timestamp: String(Math.floor(Date.now() / 1000)) };
  const context = typeof input === "string" ? undefined : promptContext(from);
  const message = typeof input === "string" ? { ...base, type: "text", text: { body: input } } : { ...base, type: "interactive", interactive: input, ...(context ? { context: { id: context } } : {}) };
  const sentAt = logs.length;
  let response = await webhook([{ ...message, ...extra }]);
  // Task124 root cause of the intermittent webhook 500: the local wrangler dev ProxyWorker drops the connection ("Network connection lost") before the Worker answers; production is unaffected. The same event id is replayed once (inbound de-duplication makes it idempotent) and the retry is printed as a NOTE.
  if (response.status === 500) await new Promise((resolve) => setTimeout(resolve, 2000));
  if (response.status === 500 && logs.slice(sentAt).join("").includes("Network connection lost")) { console.log(`NOTE webhook ${message.id} retried once after the local ProxyWorker connection loss`); response = await webhook([{ ...message, ...extra }]); }
  if (!response.ok) throw new Error(`WEBHOOK_${response.status}`);
  return message;
}
const button = (id) => ({ type: "button_reply", button_reply: { id, title: id } });
async function reachReview(from, language, beforeContact) {
  await say(from, "START");
  await say(from, button(language === "ur" ? "LANG_UR" : "LANG_EN"));
  // GFS-UNIFIED-CUSTOMER-FLOW-001: the offer follows the language choice, then the fertilizer choice.
  check(`journey ${language.toUpperCase()}: offer follows language`, conversation(from)?.state === "OFFER", `state=${conversation(from)?.state}`);
  await say(from, button("CONTINUE_ORDER"));
  check(`journey ${language.toUpperCase()}: fertilizer follows offer`, conversation(from)?.state === "FERTILIZER", `state=${conversation(from)?.state}`);
  await say(from, button("SEEDS_ONLY"));
  await say(from, { type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
  // Distinct details per customer, or the repeat-order protection refuses the second order.
  const tail = from.slice(-3);
  for (const value of ["Synthetic Customer", `${tail} Synthetic Street`, `Synthetic Park ${tail}`, "Synthetic City"]) await say(from, value);
  beforeContact?.();
  await say(from, `0300${tail}4567`);
}
const orderOf = (from) => get("SELECT o.* FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=? ORDER BY o.created_at DESC LIMIT 1", from);
const sent = () => count("outbound_messages WHERE status='SENT'");

const identity = { "cf-access-authenticated-user-email": OWNER };
const adminGet = (path) => fetch(`${ADMIN}${path}`, { headers: identity });
let csrf;
// The two local Workers share one SQLite file and local D1 does not wait on a lock, so an API background write
// (queue batch timeout 1s) that overlaps an Admin write fails it with SQLITE_BUSY. Production D1 has one writer.
// Before an Admin write, wait until no other connection has committed for 1.5s.
async function quiet() {
  const version = () => get("PRAGMA data_version").data_version;
  for (let seen = version(), still = 0, i = 0; still < 6 && i < 120; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const now = version();
    still = now === seen ? still + 1 : 0;
    seen = now;
  }
}
async function adminPost(path, body) {
  await quiet();
  csrf ??= (await (await adminGet("/api/csrf")).json()).csrfToken;
  return fetch(`${ADMIN}${path}`, { method: "POST", headers: { ...identity, origin: ADMIN, cookie: `__Host-gfs_admin_csrf=${csrf}`, "x-csrf-token": csrf, "content-type": "application/json" }, body: JSON.stringify(body) });
}

try {
  workers.push(start("admin", 8791, [["ADMIN_EMAIL", OWNER], ["LABEL_SENDER", "Garden Shop, C/o City Post Office, Sahiwal"], ["COD_REFERENCE_HMAC_KEY", "synthetic-runtime-cod-reference-key-000000"]]));
  await waitFor(`${ADMIN}/health`);
  workers.push(startApi());
  await waitFor(`${API}/health`);
  db = open();
  check("startup: both Workers serve in the local runtime", true);
  const apiHealth = await (await fetch(`${API}/health`)).json();
  check("health: API", apiHealth.ok === true, JSON.stringify(apiHealth));
  const adminHealth = await (await adminGet("/health")).json();
  check("health: Admin reads the database", adminHealth.ok === true && adminHealth.paymentConfigured === true, JSON.stringify(adminHealth));
  check("auth: Admin refuses a request without identity", (await fetch(`${ADMIN}/api/orders?tab=all`)).status === 403);
  check("auth: Admin refuses another identity", (await fetch(`${ADMIN}/api/orders?tab=all`, { headers: { "cf-access-authenticated-user-email": "other@example.test" } })).status === 403);
  check("auth: Admin refuses a write without CSRF", (await fetch(`${ADMIN}/api/historical/preview`, { method: "POST", headers: identity, body: "{}" })).status === 403);
  check("auth: API refuses a wrong webhook signature", (await webhook([], PHONE, "wrong-secret")).status === 403);
    check("auth: API refuses another sender number", (await webhook([], "another-phone-id")).status === 403);

  // English checkout to a one-tap COD order.
  const english = "923000000201";
  await reachReview(english, "en");
  check("journey EN: reaches order review", conversation(english)?.state === "REVIEW", conversation(english)?.state);
  await say(english, button("CONFIRM_ORDER"));
  check("journey EN: one order created", count("orders") === 1, `orders=${count("orders")} state=${conversation(english)?.state}`);
  await say(english, button("COD"));
  const cod = get("SELECT * FROM cod_order_details WHERE order_id=?", orderOf(english).id);
  check("journey EN: COD confirmed with the Rs.125 fee", cod?.cod_fee_pkr === 125 && orderOf(english).state === "COD_PENDING", `state=${conversation(english)?.state} cod=${JSON.stringify(cod ?? null)}`);

  // Urdu checkout to an advance payment with a receipt.
  const urdu = "923000000202";
  await reachReview(urdu, "ur");
  await say(urdu, button("CONFIRM_ORDER"));
  await say(urdu, button("ADVANCE_PAYMENT"));
  await say(urdu, { type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
  const qrSent = count("outbound_messages WHERE kind='WHATSAPP_PAYMENT_QR' AND status='SENT'");
  await say(urdu, "x", { type: "image", text: undefined, image: { id: "synthetic-runtime-media", mime_type: "image/png" } });
  const advance = orderOf(urdu);
  check("journey UR: payment instructions and QR are sent", qrSent >= 1, `qr=${qrSent} state=${conversation(urdu)?.state}`);
  check("journey UR: receipt is stored and awaits review, not paid", advance?.state === "PAYMENT_REVIEW" && advance.payment_status !== "PAID", `state=${advance?.state}`);

  // Reliability.
  const third = "923000000203";
  await say(third, "START");
  await say(third, button("LANG_EN"));
  await say(third, button("CONTINUE_ORDER"));
  await say(third, button("SEEDS_ONLY"));
  await say(third, { type: "list_reply", list_reply: { id: "PROVINCE_SYNTHETIC_PROVINCE", title: "Synthetic Province" } });
  const typed = await say(third, "Synthetic Customer");
  const before = { sent: sent(), state: conversation(third).state };
  await webhook([typed]);
  check("reliability: a redelivered webhook sends nothing and changes nothing", sent() === before.sent && conversation(third).state === before.state);
  await say(third, "123 Late Street", { timestamp: String(Number(typed.timestamp) - 30) });
  check("reliability: a late message is not applied and gets one notice", conversation(third).state === before.state && count("outbound_messages WHERE kind='LATE_INPUT_NOTICE' AND status='SENT'") === 1);
  await Promise.all([say(third, "123 Synthetic Street"), say(third, "Synthetic Park")]);
  check("reliability: two rapid answers are both handled", conversation(third).state !== before.state, conversation(third).state);

  const stepBefore = conversation(third).state;
  await say(third, "", { type: "audio", text: undefined, audio: { id: "rt-voice" } });
  check("reliability: a voice message gets guidance and keeps the step", conversation(third).state === stepBefore && count("outbound_messages WHERE kind='UNSUPPORTED_INPUT_GUIDANCE' AND status='SENT'") === 1, conversation(third).state);
  await say("923000000204", "", { type: "sticker", text: undefined, sticker: { id: "rt-sticker" } });
  check("reliability: a new customer starting with a sticker gets the language choice", conversation("923000000204")?.state === "LANGUAGE", conversation("923000000204")?.state);
  // Admin pages and their scripts.
  check("page: favicon request does not fail", (await adminGet("/favicon.ico")).status === 204);
  for (const path of ["/", "/orders", "/payments/verify", "/payments/historical", "/conversations", "/analytics", "/lead-analytics", "/tariff", "/cancellations", "/catalog", "/cod-settings", "/meta-activation", "/payment-amount", "/payment-beneficiary-review", "/payment-reminders", "/payment-settings", "/test-controls", "/whatsapp-content", "/postal"]) {
    const response = await adminGet(path);
    const html = await response.text();
    let scriptError = "";
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) { try { new Function(match[1]); } catch (error) { scriptError = String(error); } }
    check(`page ${path} renders and its script parses`, response.status === 200 && !scriptError, `${response.status} ${scriptError}`);
  }
  for (const path of ["/api/orders?tab=all", "/api/orders?tab=verify", "/api/orders?tab=fulfillment", "/api/orders?tab=reconcile", "/api/payments/verify-queue", "/api/historical/summary", "/api/historical/candidates?type=cod", "/api/dispatch-manifest"]) {
    const response = await adminGet(path);
    check(`api ${path}`, response.status === 200, String(response.status));
  }

  // COD fulfillment.
  const order = orderOf(english);
  const allocation = await (await adminPost("/api/tracking-references", { orderIds: [order.id], confirmation: "ALLOCATE 1" })).json();
  check("fulfillment: assigned article number is the 11-character public format", /^VPL[0-9]{8}$/.test(allocation.results?.[0]?.reference ?? ""), JSON.stringify(allocation));
  const move = (from, to) => adminPost(`/api/orders/${order.id}/transition`, { from, to, confirmation: order.order_number });
  const packing = await move("COD_PENDING", "PACKING");
  check("fulfillment: packing", packing.status === 200, `${packing.status} ${await packing.text()}`);
  check("fulfillment: dispatch is refused without a tracking number", (await move("PACKING", "DISPATCHED")).status === 409);
  const asTracking = await (await adminPost(`/api/orders/${order.id}/tracking`, { trackingNumber: allocation.results[0].reference, confirmation: order.order_number })).json();
  check("fulfillment: an assigned article number is refused as postal tracking", asTracking.error === "ASSIGNED_ARTICLE_NOT_POSTAL_BOOKING", JSON.stringify(asTracking));
  const importList = async (mode, article) => (await (await adminPost("/api/tracking-import", { text: `${order.order_number},${article}`, mode, confirmation: "IMPORT 1" })).json()).results?.[0]?.result;
  check("import: preview writes nothing", await importList("preview", "VPL00000001") === "READY" && count("audit_log WHERE action='ORDER_TRACKING_ASSIGNED'") === 0);
  check("import: recorded once with its source", await importList("record", "VPL00000001") === "RECORDED" && await importList("record", "VPL00000001") === "UNCHANGED" && count("audit_log WHERE action='ORDER_TRACKING_ASSIGNED' AND json_extract(metadata_json,'$.source')='IMPORT'") === 1);
  check("fulfillment: tracking assigned", (await adminPost(`/api/orders/${order.id}/tracking`, { trackingNumber: "VPL00000001", confirmation: order.order_number })).status === 200);
  const label = await (await adminGet(`/api/orders/${order.id}/shipping-label?format=4x6`)).text();
  check("label: sender, amount, fee and barcode", label.includes("Garden Shop, C/o City Post Office, Sahiwal") && label.includes(`Collect Rs.${cod?.quoted_total_pkr}`) && label.includes('class="barcode"'));
  const image = await adminGet(`/api/orders/${order.id}/label-image`);
  const svg = await image.text();
  check("label: image has 4x6 inch dimensions and the barcode", svg.includes('width="4in" height="6in"') && svg.includes("<rect x="));
  check("label: image download stored privately", image.status === 200 && count("audit_log WHERE action='ORDER_LABEL_IMAGE_STORED'") === 1, String(image.status));
  const picture = await adminGet(`/api/orders/${order.id}/customer-label`);
  const digest = picture.headers.get("x-customer-label-sha256");
  const pictureSvg = await picture.text();
  check("customer picture: quoted total, tracking and barcode", picture.status === 200 && pictureSvg.includes(`Rs.${cod.quoted_total_pkr}`) && pictureSvg.includes("VPL00000001") && pictureSvg.includes("<rect x="), String(picture.status));
  check("customer picture: no money-order split or internal reference", !/GFS-|\+75|commission|Internal/i.test(pictureSvg));
  const media = (body, sha = digest) => fetch(`${ADMIN}/api/postal/${order.id}/label-media`, { method: "POST", headers: { ...identity, origin: ADMIN, cookie: `__Host-gfs_admin_csrf=${csrf}`, "x-csrf-token": csrf, "content-type": "image/jpeg", "x-customer-label-sha256": sha }, body });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 0xff, 0xd9]);
  check("label message: a non-image is refused", (await media(new Uint8Array([1, 2, 3]))).status === 400);
  check("label message: a picture that is not the current customer picture is refused", (await media(jpeg, "0".repeat(64))).status === 409 && count("audit_log WHERE action='ORDER_LABEL_MEDIA_STORED'") === 0);
  check("label message: stored privately with one event and no send", (await media(jpeg)).status === 200 && (await media(jpeg)).status === 200 && count("postal_events WHERE status='LABEL_PREPARED'") === 1 && count("outbound_messages WHERE kind LIKE '%SHIPMENT%'") === 0);
  const manifest = await (await adminGet("/api/dispatch-manifest")).text();
  check("fulfillment: manifest lists the parcel once with the fee apart", manifest.split("VPL00000001").length === 2 && manifest.includes(`"75","${cod.quoted_total_pkr - 75}"`), manifest.slice(0, 600));
  check("fulfillment: dispatch", (await move("PACKING", "DISPATCHED")).status === 200);
  const pageText = ["Article Tracking No :	VPL00000001", "December 01, 2026", "10:30 AM", "Example GPO", "Sent out for delivery"].join(String.fromCharCode(10));
  const paste = async (text, mode) => { const response = await adminPost(`/api/postal/${order.id}/page`, { text, mode }); return { status: response.status, body: await response.json() }; };
  check("postal: parcel waits on the tracking screen", (await (await adminGet("/api/postal/shipments")).json()).shipments?.some((item) => item.orderId === order.id));
  check("postal: another parcel's page is refused", (await paste(pageText.replace("VPL00000001", "VPL00000002"), "record")).body.error === "ARTICLE_MISMATCH");
  check("postal: preview writes nothing", (await paste(pageText)).body.events?.[0]?.status === "OUT_FOR_DELIVERY" && count("postal_events WHERE source<>'GFS_LABEL'") === 0);
  check("postal: recorded once", (await paste(pageText, "record")).body.added === 1 && (await paste(pageText, "record")).body.added === 0 && count("postal_events WHERE source<>'GFS_LABEL'") === 1);
  const returned = await (await adminPost(`/api/postal/${order.id}/manual`, { status: "RETURNED", date: "2026-12-02" })).json();
  check("postal: manual return stops the parcel", returned.status === "RETURNED" && count("postal_shipments WHERE stopped=1") === 1);
  const closed = await (await adminGet("/api/postal/shipments?closed=1")).json();
  const history = await (await adminGet(`/api/postal/${order.id}/events`)).json();
  check("postal: returned parcel stays visible with its history", closed.shipments?.some((item) => item.orderId === order.id) && history.events?.some((event) => event.status === "RETURNED"));

  // Historical reconciliation on the advance order, treated as historical.
  run("UPDATE orders SET created_at='2026-10-01T00:00:00.000Z' WHERE id=?", advance.id);
  const selection = { orderIds: [advance.id], dimensions: ["PAYMENT", "DISPATCH", "DELIVERY"] };
  const plan = await (await adminPost("/api/historical/preview", selection)).json();
  check("historical: preview shows the exact total", plan.eligibleCount === 1 && plan.totalPkr === advance.total_payable, JSON.stringify(plan));
  const beforeConfirm = sent(), jobs = count("outbox_jobs"), conversions = count("capi_events");
  const confirm = () => adminPost("/api/historical/confirm", { ...selection, reason: "Synthetic: receipt reference was not recorded.", confirmation: plan.confirmation });
  const done = await (await confirm()).json();
  check("historical: confirmed with an audit reference", done.ok === true && done.records === 3 && Boolean(done.batchId), JSON.stringify(done));
  check("historical: repeating changes nothing", (await confirm()).status === 409 && count("historical_owner_confirmations") === 3);
  check("historical: no message, job, approval or CAPI event", sent() === beforeConfirm && count("outbox_jobs") === jobs && count("audit_log WHERE action IN ('PAYMENT_APPROVED','ORDER_PAID')") === 0 && count("capi_events") === conversions, JSON.stringify({ sent: sent() - beforeConfirm, jobs: count("outbox_jobs") - jobs, approvals: count("audit_log WHERE action IN ('PAYMENT_APPROVED','ORDER_PAID')"), capi: count("capi_events") - conversions }));
  check("historical: order and payment unchanged", orderOf(urdu).state === "PAYMENT_REVIEW" && orderOf(urdu).payment_status === advance.payment_status);
  const summary = await (await adminGet("/api/historical/summary")).json();
  check("historical: groups sum to the order count", Object.values(summary.groups).reduce((a, b) => a + b, 0) === count("orders") && summary.groups.HISTORICAL_OWNER_CONFIRMED === 1);

  // Money order net of postal commission on a second COD parcel.
  await reachReview("923000000210", "en");
  await say("923000000210", button("CONFIRM_ORDER"));
  await say("923000000210", button("COD"));
  const parcel = orderOf("923000000210");
  const advance10 = get("SELECT quoted_total_pkr AS gross FROM cod_order_details WHERE order_id=?", parcel.id).gross;
  const step = (from, to) => adminPost(`/api/orders/${parcel.id}/transition`, { from, to, confirmation: parcel.order_number });
  await step("COD_PENDING", "PACKING");
  await adminPost(`/api/orders/${parcel.id}/tracking`, { trackingNumber: "VPL00000009", confirmation: parcel.order_number });
  await step("PACKING", "DISPATCHED");
  await step("DISPATCHED", "DELIVERED");
  await step("DELIVERED", "COLLECTION_PENDING");
  const remit = async (over = {}) => (await adminPost(`/api/orders/${parcel.id}/mark-payment-received`, { confirmation: parcel.order_number, confirmed: true, moNumber: "SYNTHETIC-MO-RUNTIME", amountPkr: advance10 - 75, collectedAmountPkr: advance10, commissionPkr: 75, trackingNumber: "VPL00000009", evidenceReference: "SYNTHETIC-SLIP-RUNTIME", ...over })).json();
  const short = await remit({ amountPkr: advance10 - 100 });
  check("settlement: an unexplained shortfall is refused", short.error === "COD_MO_UNEXPLAINED_SHORTFALL" && count("cod_mo_receipts") === 0, JSON.stringify(short));
  const both = await Promise.all([remit(), remit({ moNumber: "SYNTHETIC-MO-RUNTIME-2" })]);
  check("settlement: exact net amount is accepted once under concurrency", both.filter((result) => result.ok === true).length === 1 && count("cod_mo_settlements") === 1 && count("cod_mo_receipts") === 1, JSON.stringify(both));
  const paid = get("SELECT o.state,p.approved_amount,s.commission_pkr,s.mo_amount_pkr,s.variance_pkr FROM orders o JOIN payments p ON p.order_id=o.id JOIN cod_mo_settlements s ON s.order_id=o.id WHERE o.id=?", parcel.id);
  check("settlement: gross, commission and net are stored apart", paid?.state === "PAID" && paid.approved_amount === advance10 && paid.commission_pkr === 75 && paid.mo_amount_pkr === advance10 - 75 && paid.variance_pkr === 0, JSON.stringify(paid));
  const detail = await (await adminGet(`/api/orders/${parcel.id}`)).json();
  check("settlement: Admin detail shows the breakdown", detail.order?.codMoSettlement?.mo_amount_pkr === advance10 - 75);
  check("settlement: a paid money order is not left on fulfillment hold", detail.order?.fulfillmentHold === false, String(detail.order?.fulfillmentHoldReason));

  // The owner-confirmed test order: classified once, held, and gone from the working queues.
  await reachReview("923000000209", "en");
  await say("923000000209", button("CONFIRM_ORDER"));
  await say("923000000209", button("COD"));
  const incident = orderOf("923000000209");
  if (!serve) {
    run("UPDATE orders SET order_number='FS-261019-000001' WHERE id=?", incident.id);
    const fulfillment = async () => (await (await adminGet("/api/orders?tab=fulfillment")).json()).orders.some((item) => item.id === incident.id);
    const listed = await fulfillment();
    const classify = async () => (await adminPost(`/api/orders/${incident.id}/classify-test`, { confirmation: "CLASSIFY FS-261019-000001 AS TEST" })).json();
    const first = await classify(), second = await classify();
    check("test order: classified once with one audit", first.ok === true && second.alreadyClassified === true && count("audit_log WHERE action='ORDER_CLASSIFIED_TEST'") === 1, JSON.stringify([first, second]));
    check("test order: held and out of the fulfillment queue", listed && !(await fulfillment()) && get("SELECT test_order,state FROM orders WHERE id=?", incident.id).test_order === 1);
  }

  if (serve) {
    // Bulk candidates for the browser journey, one carrying the protected incident number.
    for (const from of ["923000000204", "923000000205", "923000000206"]) {
      await reachReview(from, "en");
      await say(from, button("CONFIRM_ORDER"));
      await say(from, button("COD"));
      run("UPDATE orders SET created_at='2026-09-01T00:00:00.000Z' WHERE id=?", orderOf(from).id);
    }
    run("UPDATE orders SET order_number='FS-261019-000001' WHERE id=?", orderOf("923000000206").id);

    // One unsettled parcel for the browser walk-through of the money order form.
    await reachReview("923000000207", "en");
    await say("923000000207", button("CONFIRM_ORDER"));
    await say("923000000207", button("COD"));
    const open = orderOf("923000000207");
    const walk = (from, to) => adminPost(`/api/orders/${open.id}/transition`, { from, to, confirmation: open.order_number });
    await walk("COD_PENDING", "PACKING");
    await adminPost(`/api/orders/${open.id}/tracking`, { trackingNumber: "VPL00000007", confirmation: open.order_number });
    await walk("PACKING", "DISPATCHED");
    await walk("DISPATCHED", "DELIVERED");
    await walk("DELIVERED", "COLLECTION_PENDING");
    console.log(`WALKTHROUGH order=${open.order_number} id=${open.id} gross=${get("SELECT quoted_total_pkr AS gross FROM cod_order_details WHERE order_id=?", open.id).gross}`);
  }

  if (!serve) {
    // The 30-minute workflow, with its automation switched on in this local runtime only.
    const apiWorker = workers.find((child) => child.spawnargs.includes("8792"));
    try { execSync(process.platform === "win32" ? `taskkill /pid ${apiWorker.pid} /T /F` : `kill ${apiWorker.pid}`, { stdio: "ignore" }); } catch { /* already stopped */ }
    await new Promise((resolve) => setTimeout(resolve, 3000));
    workers.push(startApi([["ORDER_INTENT_AUTOMATION_ENABLED", "true"], ["ORDER_INTENT_ROLLOUT_MODE", "PUBLIC"], ["SHIPMENT_NOTIFICATIONS_ENABLED", "true"], ["SHIPMENT_TEMPLATES_ENABLED", "true"]]));
    await waitFor(`${API}/health`);
    const intentOf = (from) => get("SELECT i.* FROM order_confirmation_intents i JOIN orders o ON o.id=i.order_id JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=?", from);
    // Reminders send only with verified free-entry-point evidence; `free` contacts get synthetic evidence.
    const present = async (from, language = "en", free = true) => {
      await reachReview(from, language, !free ? undefined : () => {
        const now = Date.now(), at = (minutes) => new Date(now + minutes * 60_000).toISOString();
        const data = conversation(from).data;
        data.freeMessagingEvidence = {
          fep: { sourceType: "CTWA_AD", platform: "IOS", clickIdHash: "c".repeat(64), referralAt: at(-5), firstBusinessResponseAt: at(-4), expiryVerified: true, verifiedAt: at(-3), verifiedExpiresAt: at(6 * 24 * 60), expiryEvidenceRef: "synthetic-verified-expiry" },
          pricing: { verified: true, billable: false, basis: "FEP", type: "free_entry_point", category: "REFERRAL_CONVERSION", messageCategory: "SERVICE", pricingModel: "PMP", evidenceRef: "synthetic-verified-pricing", observedAt: at(-4), verifiedAt: at(-3), validUntil: at(60), form: "FREEFORM" }
        };
        run("UPDATE whatsapp_conversations SET state_data=? WHERE wa_id=?", JSON.stringify(data), from);
      });
      await say(from, button("CONFIRM_ORDER"));
      const intent = intentOf(from);
      const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: PHONE }, statuses: [{ id: intent?.presentation_message_id, status: "delivered", timestamp: String(Math.floor(Date.now() / 1000) + 1), recipient_id: from }] } }] }] });
      // Task124: a status callback is idempotent; replay it when the local ProxyWorker drops the connection.
      for (let attempt = 0; attempt < 3; attempt += 1) { try { const sentStatus = await fetch(`${API}/webhooks/whatsapp`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}` }, body }); await sentStatus.arrayBuffer(); if (sentStatus.ok) break; } catch { /* retry */ } await new Promise((resolve) => setTimeout(resolve, 1500)); }
      return intentOf(from);
    };
    const tick = async (minutes) => {
      const response = await fetch(`${API}/cdn-cgi/handler/scheduled?time=${Date.now() + minutes * 60_000}`);
      await response.arrayBuffer();
      return response.ok;
    };
    const unpaid = await present("923000000214", "ur", false);
    check("30 minutes: without a free window the options and the deadline are still given", Boolean(unpaid?.deadline_at) && conversation("923000000214").state === "REVIEW", JSON.stringify(unpaid));
    const silent = await present("923000000212");
    check("30 minutes: delivery of the options starts one 30-minute deadline", Boolean(silent?.presented_at) && Date.parse(silent.deadline_at) - Date.parse(silent.presented_at) === 30 * 60_000, JSON.stringify(silent));
    const decided = await present("923000000213");
    await say("923000000213", button("PAY_COD"));
    check("30 minutes: one COD tap confirms inside the window", orderOf("923000000213").state === "COD_PENDING" && intentOf("923000000213").state === "CONFIRMED_COD", `${orderOf("923000000213").state} ${intentOf("923000000213")?.state} ${decided?.state}`);
    const stages = () => db.prepare("SELECT stage_minutes AS m,status FROM order_confirmation_intent_stages WHERE intent_id=? ORDER BY stage_minutes").all(silent.intent_id);
    check("30 minutes: 10-minute stage is taken once", await tick(11) && stages()[0].status !== "PENDING" && stages()[1].status === "PENDING", JSON.stringify(stages()));
    const stageTen = (intent) => get("SELECT status,last_error FROM order_confirmation_intent_stages WHERE intent_id=? AND stage_minutes=10", intent.intent_id);
    for (let wait = 0; wait < 60 && [silent, unpaid].some((intent) => ["PENDING", "QUEUED", "SENDING"].includes(stageTen(intent).status)); wait++) await new Promise((resolve) => setTimeout(resolve, 500));
    check("30 minutes: the reminder is sent only where delivery is verified free", stageTen(silent).status === "SENT", JSON.stringify(stageTen(silent)));
    check("30 minutes: a reminder that is not free is skipped with its reason", stageTen(unpaid).status === "SUPPRESSED" && stageTen(unpaid).last_error.startsWith("FREE_MESSAGE_BLOCKED:"), JSON.stringify(stageTen(unpaid)));
    await tick(31);
    // Task087 (GFS-REMINDER-DELIVERY-001): a customer no reminder reached is held for operator review, never expired silently.
    check("30 minutes: an order whose customer no reminder reached is held for review, not expired", intentOf("923000000214").state !== "EXPIRED" && orderOf("923000000214").state !== "EXPIRED" && count(`order_intent_reviews WHERE order_id='${unpaid.order_id}' AND reason='NO_REMINDER_DELIVERED' AND resolved_at IS NULL`) === 1, intentOf("923000000214").state);
    check("30 minutes: silence never expires or converts the order; it is held for review (Task123)", intentOf("923000000212").state !== "EXPIRED" && orderOf("923000000212").state === "DETAILS_COMPLETED" && count(`cod_order_details WHERE order_id='${silent.order_id}'`) === 0, `${intentOf("923000000212").state} ${orderOf("923000000212").state}`);
    check("30 minutes: the confirmed order is left alone", orderOf("923000000213").state === "COD_PENDING" && intentOf("923000000213").state === "CONFIRMED_COD");
    await say("923000000212", button("PAY_COD"));
    check("30 minutes: a late COD tap on a held order is explicit consent and confirms once (Task123)", orderOf("923000000212").state === "COD_PENDING" && count(`cod_order_details WHERE order_id='${silent.order_id}'`) === 1);

    // Task076: T+25, Urdu reminder, duplicates, method switching, late receipt and expiry, in the real Worker with its scheduler.
    const lifecycle = await present("923000000215", "ur");
    const stageOf = (intent, m) => get("SELECT status,last_error FROM order_confirmation_intent_stages WHERE intent_id=? AND stage_minutes=?", intent.intent_id, m);
    const settle = async (intent, m) => { for (let wait = 0; wait < 60 && ["PENDING", "QUEUED", "SENDING"].includes(stageOf(intent, m).status); wait++) await new Promise((resolve) => setTimeout(resolve, 500)); return stageOf(intent, m); };
    await say("923000000215", { type: "list_reply", list_reply: { id: "PAY_ADVANCE", title: "advance" } });
    const methodPrompt = promptContext("923000000215");
    await say("923000000215", { type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
    const firstMethod = get("SELECT method FROM payments WHERE order_id=?", lifecycle.order_id)?.method;
    await say("923000000215", { type: "list_reply", list_reply: { id: "PAY_EASYPAISA", title: "Easypaisa" } }, { context: { id: methodPrompt } });
    const secondMethod = get("SELECT method FROM payments WHERE order_id=?", lifecycle.order_id)?.method;
    check("30 minutes UR: advance method can be chosen and switched; the order stays unpaid and the deadline is unchanged", firstMethod === "JAZZCASH" && secondMethod === "EASYPAISA" && orderOf("923000000215").payment_status !== "PAID" && intentOf("923000000215").deadline_at === lifecycle.deadline_at, `${firstMethod} ${secondMethod} ${orderOf("923000000215").state}`);
    await tick(26);
    const t25 = await settle(lifecycle, 25);
    const t25Count = () => count(`outbound_messages WHERE kind='ORDER_INTENT_T25' AND order_id='${lifecycle.order_id}'`);
    check("30 minutes UR: the +25 reminder is sent once where free", t25.status === "SENT" && t25Count() === 1, `${JSON.stringify(t25)} ${t25Count()}`);
    await tick(26); await tick(27);
    check("30 minutes: repeated scheduler ticks send no second reminder", t25Count() === 1 && count(`outbound_messages WHERE kind='ORDER_INTENT_T10' AND order_id='${lifecycle.order_id}'`) <= 1);
    await tick(31);
    check("30 minutes UR: +30 never expires the order (held for review); nothing is paid or COD (Task123)", intentOf("923000000215").state !== "EXPIRED" && orderOf("923000000215").state !== "EXPIRED" && count(`cod_order_details WHERE order_id='${lifecycle.order_id}'`) === 0, `${intentOf("923000000215").state} ${orderOf("923000000215").state}`);
    await say("923000000215", "x", { type: "image", text: undefined, image: { id: "synthetic-runtime-media", mime_type: "image/png" } });
    check("30 minutes: a receipt after +30 never marks the order paid on its own (Task123)", orderOf("923000000215").state !== "EXPIRED" && orderOf("923000000215").payment_status !== "PAID" && count(`payments WHERE order_id='${lifecycle.order_id}' AND approved_amount IS NOT NULL`) === 0, `${orderOf("923000000215").state} ${orderOf("923000000215").payment_status}`);
    check("30 minutes: nobody else's order was touched by these ticks", orderOf("923000000213").state === "COD_PENDING");

    // Shipment notices, switched on in this local runtime only. This contact has verified free evidence.
    const shipped = orderOf("923000000213");
    const notices = (id) => count(`outbound_messages WHERE kind='SHIPMENT_NOTICE' AND status='SENT' AND order_id='${id}'`);
    await adminPost(`/api/orders/${shipped.id}/transition`, { from: "COD_PENDING", to: "PACKING", confirmation: shipped.order_number });
    await adminPost(`/api/orders/${shipped.id}/tracking`, { trackingNumber: "VPL00000003", confirmation: shipped.order_number });
    const shippedDigest = (await adminGet(`/api/orders/${shipped.id}/customer-label`)).headers.get("x-customer-label-sha256");
    await fetch(`${ADMIN}/api/postal/${shipped.id}/label-media`, { method: "POST", headers: { ...identity, origin: ADMIN, cookie: `__Host-gfs_admin_csrf=${csrf}`, "x-csrf-token": csrf, "content-type": "image/jpeg", "x-customer-label-sha256": shippedDigest }, body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0xff, 0xd9]) });
    await tick(0);
    check("shipment: the stored label image is sent once", notices(shipped.id) === 1, String(notices(shipped.id)));
    const today = new Date().toISOString().slice(0, 10);
    for (const [status, expected] of [["DISPATCHED", 2], ["DELIVERED", 3]]) {
      // Before the delivery notice the 24-hour window closes while the verified free entry point stays open.
      if (status === "DELIVERED") {
        const old = (days) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
        const data = conversation("923000000213").data, proof = data.freeMessagingEvidence;
        Object.assign(proof.fep, { referralAt: old(2.002), firstBusinessResponseAt: old(2.001), verifiedAt: old(2), verifiedExpiresAt: old(-4) });
        Object.assign(proof.pricing, { observedAt: old(2), verifiedAt: old(2), validUntil: old(-4) });
        run("UPDATE whatsapp_conversations SET state_data=?,last_inbound_at=? WHERE wa_id=?", JSON.stringify(data), old(2), "923000000213");
      }
      // Only the emulator error "Failed to get session commit token" (Task097) is retried, once. Any other 5xx, a lock included, fails.
      let recordedResponse = await adminPost(`/api/postal/${shipped.id}/manual`, { status, date: today });
      if (recordedResponse.status >= 500) {
        await quiet();
        if (logs.some((line) => /Failed to get session commit token/.test(line))) { console.log(`NOTE shipment record ${status} retried after the local D1 session-token error`); recordedResponse = await adminPost(`/api/postal/${shipped.id}/manual`, { status, date: today }); }
      }
      const recorded = recordedResponse.status, recordedBody = recorded >= 500 ? (await recordedResponse.text()).slice(0, 200) : "";
      const ticks = [await tick(0), await tick(0)];
      check(`shipment: one ${status.toLowerCase()} notice`, notices(shipped.id) === expected, `${notices(shipped.id)} record=${recorded}${recordedBody} ticks=${ticks} rows=${JSON.stringify(db.prepare("SELECT status FROM outbound_messages WHERE kind='SHIPMENT_NOTICE'").all())} log=${logs.filter((line) => /SHIPMENT_|SQLITE|BUSY/.test(line)).join(" | ").slice(0, 400)} ${JSON.stringify(get("SELECT status,needs_review,stopped FROM postal_shipments WHERE order_id=?", shipped.id))} ${JSON.stringify(db.prepare("SELECT status,occurred_at,notified_at FROM postal_events WHERE order_id=? ORDER BY observed_at").all(shipped.id))}`);
    }
    const templates = db.prepare("SELECT provider_message_id AS id FROM outbound_messages WHERE provider_message_id LIKE 'wamid.synthetic.template.%'").all().map((row) => row.id.split(".").slice(3, 5).join(" "));
    check("shipment: outside the 24-hour window the approved template is used", templates.join() === "gfs_shipment_delivered en", `found=${templates.join()}`);
    check("shipment: a parcel without verified free delivery gets no notice", count("outbound_messages WHERE kind='SHIPMENT_NOTICE'") === 3);
  }

  if (!serve) {
    // GFS-WA-COEX-026A: both numbers against one database and one Admin, in the real Workers.
    const [coexA, primaryB, both, coexAdvance, primaryAdvance] = ["923000000301", "923000000302", "923000000303", "923000000304", "923000000305"];
    for (const from of [coexA, both, coexAdvance]) routes.set(from, COEX);
    const channelOf = (from) => get("SELECT channel FROM order_channels WHERE order_id=?", orderOf(from).id)?.channel ?? "PRIMARY";
    const ordersBefore = count("orders");
    await Promise.all([reachReview(coexA, "en"), reachReview(primaryB, "ur")]);
    await Promise.all([say(coexA, button("CONFIRM_ORDER")), say(primaryB, button("CONFIRM_ORDER"))]);
    await Promise.all([say(coexA, button("PAY_COD")), say(primaryB, button("PAY_COD"))]);
    check("unified: concurrent orders from both numbers create exactly two", count("orders") === ordersBefore + 2 && orderOf(coexA).state === "COD_PENDING" && orderOf(primaryB).state === "COD_PENDING", `${count("orders") - ordersBefore} ${orderOf(coexA)?.state} ${orderOf(primaryB)?.state}`);
    check("unified: each order records the number it came from", channelOf(coexA) === "COEX" && channelOf(primaryB) === "PRIMARY", `${channelOf(coexA)} ${channelOf(primaryB)}`);

    // The same customer on both numbers: two independent chats, no lost state, no second order by replay.
    await reachReview(both, "en");
    await say(both, button("CONFIRM_ORDER"));
    const tap = await say(both, button("PAY_COD"));
    const settled = { orders: count("orders"), sent: sent() };
    await webhook([tap]);
    check("unified: a redelivered tap on the coexistence number changes nothing", count("orders") === settled.orders && sent() === settled.sent);
    routes.set(both, PRIMARY);
    await say(both, "START");
    check("unified: the same customer gets an independent chat on the original number", conversation(both)?.state === "LANGUAGE", conversation(both)?.state);
    routes.set(both, COEX);
    await say(both, "START");
    check("unified: returning to the coexistence number restores that chat", conversation(both)?.state === "COD_PENDING" && count("orders") === settled.orders, conversation(both)?.state);

    const stranger = "923000000399";
    routes.set(stranger, COEX);
    const stored = count("whatsapp_events");
    await webhook([{ from: stranger, id: "rt-stranger", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "START" } }]);
    check("unified: nothing is stored or answered for a person outside the allowlist", count("whatsapp_events") === stored && !conversation(stranger));

    // Advance payments with receipts on each number, confirmed in the one Admin.
    const advanceOrder = async (from) => {
      await reachReview(from, "en");
      await say(from, button("CONFIRM_ORDER"));
      await say(from, { type: "list_reply", list_reply: { id: "PAY_ADVANCE", title: "advance" } });
      await say(from, { type: "list_reply", list_reply: { id: "PAY_JAZZCASH", title: "JazzCash" } });
      await say(from, "x", { type: "image", text: undefined, image: { id: `synthetic-distinct-${from}`, mime_type: "image/png" } });
      return orderOf(from);
    };
    const paidCoex = await advanceOrder(coexAdvance), paidPrimary = await advanceOrder(primaryAdvance);
    check("unified: receipts from both numbers await review, not paid", [paidCoex, paidPrimary].every((o) => o.state === "PAYMENT_REVIEW" && o.payment_status !== "PAID"), `${paidCoex.state} ${paidPrimary.state}`);
    const queue = (await (await adminGet("/api/payments/verify-queue")).json()).payments ?? [];
    check("unified: both appear in one verification queue", [paidCoex, paidPrimary].every((o) => queue.some((p) => p.orderId === o.id)), JSON.stringify(queue.map((p) => p.orderNumber)));
    const confirmPayment = async (order, tid) => { const payment = get("SELECT id FROM payments WHERE order_id=?", order.id); return (await adminPost(`/api/payments/${payment.id}/confirm`, { orderId: order.id, reference: tid })).json(); };
    const first = await confirmPayment(paidCoex, "RT026000111");
    check("unified: the coexistence payment is confirmed once", first.ok === true && get("SELECT payment_status FROM orders WHERE id=?", paidCoex.id).payment_status === "PAID", JSON.stringify(first));
    const reused = await confirmPayment(paidPrimary, "RT026000111");
    check("unified: a Transaction ID cannot be reused across numbers", reused.error === "TRANSACTION_REFERENCE_DUPLICATE" && get("SELECT payment_status FROM orders WHERE id=?", paidPrimary.id).payment_status !== "PAID", JSON.stringify(reused));

    // Full lifecycle: article numbers, tracking, labels, dispatch, money order.
    const a = orderOf(coexA), b = orderOf(primaryB);
    const allocated = await (await adminPost("/api/tracking-references", { orderIds: [a.id, b.id], confirmation: "ALLOCATE 2" })).json();
    const references = (allocated.results ?? []).map((item) => item.reference);
    check("unified: article numbers from both numbers never collide", references.length === 2 && new Set(references).size === 2, JSON.stringify(allocated));
    const moveOrder = (o, from, to) => adminPost(`/api/orders/${o.id}/transition`, { from, to, confirmation: o.order_number });
    const track = (o, number) => adminPost(`/api/orders/${o.id}/tracking`, { trackingNumber: number, confirmation: o.order_number });
    for (const o of [a, b]) await moveOrder(o, "COD_PENDING", "PACKING");
    const tracked = (await track(a, "VPL00000031")).status, clash = (await track(b, "VPL00000031")).status, other = (await track(b, "VPL00000032")).status;
    check("unified: one tracking number cannot serve two orders", tracked === 200 && clash !== 200 && other === 200, `${tracked} ${clash} ${other}`);
    for (const o of [a, b]) {
      const image = await adminGet(`/api/orders/${o.id}/customer-label`);
      const svg = await image.text();
      check(`unified: customer label for the ${channelOf(o === a ? coexA : primaryB)} order`, image.status === 200 && svg.includes(o === a ? "VPL00000031" : "VPL00000032"), String(image.status));
      await moveOrder(o, "PACKING", "DISPATCHED");
      await moveOrder(o, "DISPATCHED", "DELIVERED");
      await moveOrder(o, "DELIVERED", "COLLECTION_PENDING");
    }
    const gross = get("SELECT quoted_total_pkr AS gross FROM cod_order_details WHERE order_id=?", a.id).gross;
    const settlement = await (await adminPost(`/api/orders/${a.id}/mark-payment-received`, { confirmation: a.order_number, confirmed: true, moNumber: "SYNTHETIC-MO-COEX", amountPkr: gross - 75, collectedAmountPkr: gross, commissionPkr: 75, trackingNumber: "VPL00000031", evidenceReference: "SYNTHETIC-SLIP-COEX" })).json();
    check("unified: the coexistence COD order settles", settlement.ok === true && get("SELECT state FROM orders WHERE id=?", a.id).state === "PAID", JSON.stringify(settlement));
    const list = async (source) => (await (await adminGet(`/api/orders?tab=all&pageSize=100${source ? `&source=${source}` : ""}`)).json());
    const [all, onlyCoex, onlyPrimary] = [await list(""), await list("COEX"), await list("PRIMARY")];
    const numbers = (data) => data.orders.map((o) => o.orderNumber);
    check("unified: one Admin lists both and filters by source", [a, b].every((o) => numbers(all).includes(o.order_number)) && numbers(onlyCoex).includes(a.order_number) && !numbers(onlyCoex).includes(b.order_number) && numbers(onlyPrimary).includes(b.order_number) && !numbers(onlyPrimary).includes(a.order_number) && onlyCoex.total + onlyPrimary.total === all.total, `${all.total}=${onlyCoex.total}+${onlyPrimary.total}`);
    check("unified: analytics loads with both sources", (await adminGet("/api/analytics")).status === 200);
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  const at = (p) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]);
  console.log(`LATENCY local webhook ms: samples=${sorted.length} median=${at(0.5)} p95=${at(0.95)} max=${at(1)}`);
  // Task097 root cause of the intermittent shipment 500: the local D1 emulator sometimes answers "Failed to get session commit token: internal error" to one Admin request (diagnosed with the sanitized Admin log). The idempotent record call is retried and the retry is printed as a NOTE; only that exact emulator error, and only on that route, is excused.
  const errors = logs.join("").split("\n").filter((line) => /Uncaught|\[ERROR\]|TypeError|SQLITE_ERROR|D1_ERROR/.test(line)).filter((line) => !/ADMIN_REQUEST_FAILED POST \/api\/postal\/:orderId\/manual Error D1_ERROR: Failed to get session commit token/.test(line));
  check("runtime: no uncaught or database error in either Worker log", errors.length === 0, errors.slice(0, 3).join(" | ").slice(0, 600));
} catch (error) {
  check("harness completed", false, `${error?.message ?? error} ${logs.slice(-5).join("").slice(-800)}`);
}

const failed = results.filter((result) => !result.ok).length;
console.log(`RUNTIME ${results.length - failed}/${results.length}`);
if (serve) {
  console.log(`SERVING admin=${ADMIN} identity=${OWNER}`);
  process.on("SIGINT", () => { stop(); process.exit(0); });
} else {
  stop();
  db.close();
  try { rmSync(persist, { recursive: true, force: true }); } catch { /* Windows may still hold the files briefly. */ }
  process.exit(failed ? 1 : 0);
}
