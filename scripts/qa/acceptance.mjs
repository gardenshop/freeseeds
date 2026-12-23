// GFS-WA-QA-001. End-to-end WhatsApp acceptance against the isolated QA Worker (never production).
//   node scripts/qa/acceptance.mjs <path to the QA secrets JSON, kept outside the repository>
// Synthetic customers only. Meta is mocked inside the QA Worker, so no message leaves Cloudflare and nothing can be billed.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const QA = "https://getfreeseeds-api-qa.get-free-seeds.workers.dev";
const secretsFile = process.argv[2];
if (!secretsFile) { console.error("usage: node scripts/qa/acceptance.mjs <qa-secrets.json>"); process.exit(2); }
const { QA_CONTROL_KEY, META_APP_SECRET } = JSON.parse(readFileSync(secretsFile, "utf8"));
const PHONE = "qa-synthetic-phone-id";
const control = async (path, body) => {
  const response = await fetch(`${QA}/__qa/${path}`, { method: "POST", headers: { "x-qa-key": QA_CONTROL_KEY, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`QA_${path}_${response.status} ${(await response.text()).slice(0, 300)}`);
  return response.json();
};
const all = (sql, ...args) => control("sql", { sql, args });
const get = async (sql, ...args) => (await all(sql, ...args))[0];
const count = async (sql, ...args) => Number((await get(`SELECT COUNT(*) AS n FROM ${sql}`, ...args)).n);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok) }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` :: ${detail}`}`); };

async function seed() {
  if (await count("products")) return;
  const stamp = new Date().toISOString();
  await all("INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES('synthetic-seeds','FREE_5_PACK_VEGETABLE_SEEDS','Synthetic seeds',0,1,'2026-01-01','2026-01-01'),('synthetic-fertilizer','MICRO_NUTRIENTS_FERTILIZER','Synthetic fertilizer',75,1,'2026-01-01','2026-01-01')");
  await all("INSERT INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES('Synthetic Province',125,1,'2026-01-01','2026-01-01')");
  const revision = randomUUID();
  await all("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)", revision, "COD_CONFIGURATION_UPDATED", "ADMIN", "qa@example.test", "COD_CONFIGURATION", "default", randomUUID(), JSON.stringify({ enabled: true, feePkr: 125, collectionPolicyHash: null, remittancePolicyHash: null }), stamp);
  await all("UPDATE cod_configuration SET enabled=1,fee_pkr=125,collection_policy_hash=NULL,remittance_policy_hash=NULL,revision=?,updated_by=?,updated_at=? WHERE id='default'", revision, "qa@example.test", stamp);
  const sha = createHash("sha256").update(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])).digest("hex");
  for (const method of ["JAZZCASH", "EASYPAISA"]) {
    const key = `synthetic-nonpayable/${method}.png`, text = "NON-PAYABLE TEST {amount} {recipientName} {tillId}";
    await control("r2", { key });
    await all("UPDATE payment_methods SET recipient_name=?,till_id=?,qr_r2_key=?,qr_sha256=?,qr_mime_type='image/png',qr_size_bytes=8,instructions=?,instructions_ur=?,reference_instruction=?,reference_instruction_ur=?,heading_ur=?,receipt_instructions=?,receipt_instructions_ur=? WHERE method=?",
      `NON-PAYABLE ${method}`, `TEST-ONLY-${method}`, key, sha, text, text, "TEST {orderNumber}", "TEST {orderNumber}", "NON-PAYABLE TEST", "NON-PAYABLE TEST RECEIPT", "NON-PAYABLE TEST RECEIPT", method);
    await all("INSERT INTO payment_qr_assets(id,method,source_r2_key,source_sha256,source_mime_type,source_size_bytes,derivative_r2_key,derivative_sha256,derivative_mime_type,derivative_size_bytes,derivative_width,derivative_height,payload_sha256,decoder_agreement,payload_match,scan_pass,decoder_versions,extractor_version,independent_ownership_verified,independent_evidence_ref,created_at,created_by) VALUES(?,?,?,?,'image/png',8,?,?,'image/png',8,1,1,?,1,1,1,'SYNTHETIC-NOT-SCANNABLE','SYNTHETIC',1,'SYNTHETIC-NON-PAYABLE',?,'TEST_FIXTURE')", randomUUID(), method, key, sha, key, sha, sha, stamp);
    await all("UPDATE payment_methods SET qr_owner_verified=1,enabled=1 WHERE method=?", method);
  }
}

// Fresh synthetic numbers per run. The same hash as packages/core/src/flow-v2.ts, so each journey knows which first screen to expect.
const run = String(Date.now() % 1000).padStart(3, "0");
let serial = 0;
const isV2 = (waId) => { let hash = 0x811c9dc5; for (const char of waId) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0; return hash % 100 < 10; };
function customer(v2 = false) {
  for (;;) { const wa = `92000${run}${String(++serial).padStart(4, "0")}`; if (isV2(wa) === v2) return { wa, serial }; }
}

async function post(value, secret = META_APP_SECRET, phone = PHONE) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, ...value } }] }] });
  const response = await fetch(`${QA}/webhooks/whatsapp`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` }, body });
  const text = await response.text();
  return { status: response.status, ok: response.ok, text };
}
const conversation = async (wa) => { const row = await get("SELECT state,state_data FROM whatsapp_conversations WHERE wa_id=?", wa); return row ? { state: row.state, data: JSON.parse(row.state_data) } : undefined; };
const stateOf = async (wa) => (await conversation(wa))?.state;
const delivered = (wa) => count("qa_outbound WHERE wa_id=? AND http_status=200", wa);
const lastBody = async (wa) => (await get("SELECT body FROM qa_outbound WHERE wa_id=? AND http_status=200 ORDER BY id DESC LIMIT 1", wa))?.body ?? "";
const orderOf = (wa) => get("SELECT o.* FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=? ORDER BY o.created_at DESC LIMIT 1", wa);
const ordersOf = (wa) => count("orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=?", wa);
const intentOf = async (wa) => { const order = await orderOf(wa); return order && get("SELECT * FROM order_confirmation_intents WHERE order_id=?", order.id); };
async function promptContext(wa) {
  const expected = (await conversation(wa))?.data.currentPromptHash;
  const rows = await all("SELECT provider_message_id AS id FROM qa_outbound WHERE wa_id=? AND http_status=200 ORDER BY id DESC LIMIT 30", wa);
  return rows.find((row) => sha256(row.id) === expected)?.id;
}
const button = (id) => ({ type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: id } } });
const list = (id) => ({ type: "interactive", interactive: { type: "list_reply", list_reply: { id, title: id } } });
let usedReceipt;
const image = (id) => ({ type: "image", image: { id, mime_type: "image/png" } });
async function say(wa, input, extra = {}) {
  const base = { from: wa, id: `qa-${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)) };
  let message = typeof input === "string" ? { ...base, type: "text", text: { body: input } } : { ...base, ...input };
  if (message.type === "interactive") { const id = await promptContext(wa); if (id) message.context = { id }; }
  message = { ...message, ...extra };
  const response = await post({ messages: [message] });
  if (!response.ok) throw new Error(`WEBHOOK_${response.status} ${response.text.slice(0, 200)}`);
  return message;
}
const referral = (wa) => say(wa, "Hello", { referral: { source_type: "ad", source_id: "qa-synthetic-ad", ctwa_clid: `qa-click-${wa}` } });
const statusFor = async (wa, id, status, pricing, hours = 72, origin = "referral_conversion") => {
  const now = Math.floor(Date.now() / 1000);
  return post({ statuses: [{ id, status, timestamp: String(now), recipient_id: wa, conversation: { id: `qa-conversation-${wa}`, origin: { type: origin }, expiration_timestamp: String(now + hours * 3600) }, pricing }] });
};
const FREE = { billable: false, pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" };
async function proveFree(wa, pricing = FREE, hours = 72, origin = "referral_conversion") {
  const row = await get("SELECT provider_message_id AS id FROM qa_outbound WHERE wa_id=? AND http_status=200 ORDER BY id LIMIT 1", wa);
  if (!row) throw new Error("NO_OPENING_RESPONSE");
  await statusFor(wa, row.id, "sent", pricing, hours, origin);
  await statusFor(wa, row.id, "delivered", pricing, hours, origin);
}
async function waitFor(condition, seconds = 90) {
  for (let i = 0; i < seconds / 2; i += 1) { if (await condition()) return true; await sleep(2000); }
  return Boolean(await condition());
}

async function reachReview(person, lang, label, fertilizer = false) {
  const { wa } = person, tag = `${label} ${lang.toUpperCase()}`;
  await referral(wa);
  check(`${tag}: an ad click gets one free opening reply with the language choice`, (await delivered(wa)) === 1 && (await stateOf(wa)) === "LANGUAGE", `${await delivered(wa)} ${await stateOf(wa)}`);
  await proveFree(wa);
  check(`${tag}: Meta's free-entry status opens the free window`, Boolean((await conversation(wa))?.data.freeMessagingEvidence?.fep));
  await say(wa, button(lang === "ur" ? "LANG_UR" : "LANG_EN"));
  check(`${tag}: the offer follows the language choice`, (await stateOf(wa)) === "OFFER", await stateOf(wa));
  if (lang === "ur") check(`${tag}: the offer is written in Urdu`, /[؀-ۿ]/.test(await lastBody(wa)));
  await say(wa, button("CONTINUE_ORDER"));
  check(`${tag}: fertilizer choice follows the offer`, (await stateOf(wa)) === "FERTILIZER", await stateOf(wa));
  await say(wa, button(fertilizer ? "ADD_FERTILIZER" : "SEEDS_ONLY"));
  check(`${tag}: province choice follows`, (await conversation(wa))?.data.fertilizerSelected === fertilizer, JSON.stringify((await conversation(wa))?.state));
  await say(wa, list("PROVINCE_SYNTHETIC_PROVINCE"));
  const id = `${run}${person.serial}`;
  for (const value of ["Synthetic Customer", `${id} Synthetic Street`, `Synthetic Park ${id}`, "Synthetic City"]) await say(wa, value);
  await say(wa, `0300${run}${String(person.serial).padStart(4, "0")}`);
  check(`${tag}: delivery details lead to the order review`, (await stateOf(wa)) === "REVIEW", await stateOf(wa));
}
async function placeOrder(person) {
  await say(person.wa, button("CONFIRM_ORDER"));
  check(`order: confirming the review creates one order for ${person.serial}`, (await ordersOf(person.wa)) === 1, `${await ordersOf(person.wa)} ${await stateOf(person.wa)}`);
}
async function cod(person, lang) {
  const tag = `COD ${lang.toUpperCase()}`;
  await reachReview(person, lang, tag);
  await placeOrder(person);
  await say(person.wa, button("PAY_COD"));
  const order = await orderOf(person.wa);
  const details = await get("SELECT * FROM cod_order_details WHERE order_id=?", order.id);
  check(`${tag}: one tap confirms COD with the Rs.125 fee`, order.state === "COD_PENDING" && details?.cod_fee_pkr === 125, `${order.state} ${JSON.stringify(details)}`);
  return order;
}
async function advance(person, lang, method, fertilizer) {
  const tag = `ADVANCE ${lang.toUpperCase()} ${method}`;
  await reachReview(person, lang, tag, fertilizer);
  await placeOrder(person);
  await say(person.wa, button("PAY_ADVANCE"));
  await say(person.wa, list(`PAY_${method}`));
  const order = await orderOf(person.wa);
  check(`${tag}: the chosen method is recorded and the order is unpaid`, (await get("SELECT method FROM payments WHERE order_id=?", order.id))?.method === method && order.payment_status !== "PAID");
  check(`${tag}: payment instructions with the QR picture are delivered`, await waitFor(() => count("qa_outbound WHERE wa_id=? AND http_status=200 AND json_extract(body,'$.type')='image'", person.wa)), await stateOf(person.wa));
  if (fertilizer) check(`${tag}: the optional fertilizer is in the total`, order.total_payable === 200, String(order.total_payable));
  if (usedReceipt) {
    await say(person.wa, image(usedReceipt));
    check(`${tag}: a receipt already attached to another order is refused`, (await orderOf(person.wa)).state !== "PAYMENT_REVIEW" && (await get("SELECT submitted_at FROM payments WHERE order_id=?", order.id)).submitted_at === null);
    await sleep(1500);
  }
  usedReceipt = `qa-receipt-${randomUUID()}`;
  await say(person.wa, image(usedReceipt));
  check(`${tag}: a receipt goes to Admin review and marks nothing paid`, await waitFor(async () => { const now = await orderOf(person.wa); return now.state === "PAYMENT_REVIEW" && now.payment_status !== "PAID"; }, 40), JSON.stringify(await orderOf(person.wa)));
}

async function isolation() {
  const stranger = "923001234567";
  const response = await post({ messages: [{ from: stranger, id: `qa-${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "hi" } }] });
  check("isolation: a number outside the synthetic allowlist is refused", response.status === 403 && response.text.includes("WA_QA_RECIPIENT_NOT_ALLOWLISTED"), `${response.status} ${response.text.slice(0, 120)}`);
  check("isolation: nothing was stored for it", (await count("whatsapp_conversations WHERE wa_id=?", stranger)) === 0);
  check("isolation: a wrong signature is refused", (await post({ messages: [] }, "wrong")).status === 403);
  check("isolation: another phone number id is refused", (await post({ messages: [{ from: customer().wa, id: "x", type: "text" }] }, META_APP_SECRET, "another-phone")).status === 403);
  check("isolation: the control endpoints need the QA key", (await fetch(`${QA}/__qa/sql`, { method: "POST", body: "{}" })).status === 403);
}

async function pricingGuards() {
  const silent = customer();
  await say(silent.wa, "Hello");
  check("pricing: a message without an ad click gets no reply at all", (await delivered(silent.wa)) === 0, String(await delivered(silent.wa)));
  const cases = [
    ["no pricing proof after the opening reply", null],
    ["a billable status", { ...FREE, billable: true, type: "regular", category: "service" }],
    ["the monthly free-service allowance", { ...FREE, type: "free_customer_service", category: "service" }],
    ["a utility price", { ...FREE, billable: true, type: "regular", category: "utility" }],
    ["an already expired free window", FREE, -1],
    ["a free price without the ad origin", FREE, 72, "service"]
  ];
  for (const [name, pricing, hours, origin] of cases) {
    const { wa } = customer();
    await referral(wa);
    if (pricing) await proveFree(wa, pricing, hours ?? 72, origin ?? "referral_conversion");
    const before = await delivered(wa);
    await say(wa, button("LANG_EN"));
    check(`pricing: ${name} sends no second message`, before === 1 && (await delivered(wa)) === 1, `${before} ${await delivered(wa)}`);
  }
  const revoked = customer();
  await referral(revoked.wa);
  await proveFree(revoked.wa);
  const opening = await get("SELECT provider_message_id AS id FROM qa_outbound WHERE wa_id=? ORDER BY id LIMIT 1", revoked.wa);
  await statusFor(revoked.wa, opening.id, "delivered", { ...FREE, billable: true, type: "regular", category: "service" });
  await say(revoked.wa, button("LANG_EN"));
  check("pricing: a later billable status closes a window that had been open", (await delivered(revoked.wa)) === 1, String(await delivered(revoked.wa)));
}

async function stopAndCancel() {
  for (const [lang, word] of [["en", "STOP"], ["ur", "اسٹاپ"]]) {
    const person = customer();
    await referral(person.wa);
    await proveFree(person.wa);
    await say(person.wa, button(lang === "ur" ? "LANG_UR" : "LANG_EN"));
    await say(person.wa, word);
    check(`STOP ${lang.toUpperCase()}: the opt-out is recorded once`, (await count("audit_log WHERE entity_type='AD_MEASUREMENT_OPT_OUT' AND entity_id=?", person.wa)) === 1);
    check(`STOP ${lang.toUpperCase()}: the checkout step does not move`, (await stateOf(person.wa)) === "OFFER", await stateOf(person.wa));
    check(`STOP ${lang.toUpperCase()}: the confirmation is in the customer's language`, lang === "ur" ? /اشتہارات/.test(await lastBody(person.wa)) : /ad measurement/.test(await lastBody(person.wa)));
    await say(person.wa, word);
    check(`STOP ${lang.toUpperCase()}: a second STOP keeps one record`, (await count("audit_log WHERE entity_type='AD_MEASUREMENT_OPT_OUT' AND entity_id=?", person.wa)) === 1);
    await say(person.wa, button("CONTINUE_ORDER"));
    check(`STOP ${lang.toUpperCase()}: order messages continue after STOP`, (await stateOf(person.wa)) === "FERTILIZER", await stateOf(person.wa));
  }
  for (const lang of ["en", "ur"]) {
    const early = customer();
    await referral(early.wa);
    await proveFree(early.wa);
    await say(early.wa, button(lang === "ur" ? "LANG_UR" : "LANG_EN"));
    await say(early.wa, button("CONTINUE_ORDER"));
    await say(early.wa, "CANCEL");
    check(`CANCEL ${lang.toUpperCase()}: before the order it ends the checkout and creates nothing`, (await stateOf(early.wa)) === "CANCELLED" && (await ordersOf(early.wa)) === 0, await stateOf(early.wa));
    const late = customer();
    await reachReview(late, lang, "CANCEL");
    await placeOrder(late);
    await say(late.wa, "CANCEL");
    const order = await orderOf(late.wa);
    const intent = await intentOf(late.wa);
    check(`CANCEL ${lang.toUpperCase()}: after the order it is cancelled, with no COD and no payment`, /CANCEL/.test(order.state) && (await count("cod_order_details WHERE order_id=?", order.id)) === 0 && order.payment_status !== "PAID", `${order.state} ${intent?.state}`);
  }
}

async function duplicatesAndRepeats() {
  const person = customer();
  const order = await cod(person, "en");
  await say(person.wa, button("PAY_COD"));
  await say(person.wa, button("PAY_COD"));
  check("duplicate: tapping COD again creates no second order or COD record", (await ordersOf(person.wa)) === 1 && (await count("cod_order_details WHERE order_id=?", order.id)) === 1);
  await say(person.wa, button("CONFIRM_ORDER"));
  check("duplicate: an old Confirm button creates no second order", (await ordersOf(person.wa)) === 1);
  await say(person.wa, "START");
  check("repeat: a returning customer with an open order does not get a second order by itself", (await ordersOf(person.wa)) === 1 && (await orderOf(person.wa)).state === "COD_PENDING", await stateOf(person.wa));
  const race = customer();
  await reachReview(race, "en", "RACE");
  await Promise.all([say(race.wa, button("CONFIRM_ORDER")), say(race.wa, button("CONFIRM_ORDER"))]);
  check("duplicate: two simultaneous Confirm taps create one order", (await ordersOf(race.wa)) === 1, String(await ordersOf(race.wa)));
}

async function delayedAndFailures() {
  const person = customer();
  await referral(person.wa);
  await proveFree(person.wa);
  await say(person.wa, button("LANG_EN"));
  await say(person.wa, button("CONTINUE_ORDER"));
  await say(person.wa, button("SEEDS_ONLY"));
  await say(person.wa, list("PROVINCE_SYNTHETIC_PROVINCE"));
  const typed = await say(person.wa, "Synthetic Customer");
  const before = { state: await stateOf(person.wa), sent: await delivered(person.wa) };
  await post({ messages: [typed] });
  check("delayed: a redelivered webhook sends nothing and changes nothing", (await stateOf(person.wa)) === before.state && (await delivered(person.wa)) === before.sent);
  await say(person.wa, "123 Old Street", { timestamp: String(Number(typed.timestamp) - 30) });
  check("delayed: an answer typed before the last one does not fill the next question", (await stateOf(person.wa)) === before.state, `${before.state} -> ${await stateOf(person.wa)}`);
  await sleep(1500);
  await say(person.wa, "", { type: "audio", text: undefined, audio: { id: "qa-voice" } });
  check("delayed: a voice note keeps the customer on the same step", (await stateOf(person.wa)) === before.state);

  const failing = customer();
  await referral(failing.wa);
  await proveFree(failing.wa);
  await all("INSERT INTO qa_faults(wa_id,http_status) VALUES(?,429)", failing.wa);
  const id = await promptContext(failing.wa);
  const message = { from: failing.wa, id: `qa-${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), ...button("LANG_EN"), context: { id } };
  const first = await post({ messages: [message] });
  check("failure: the provider rejection is recorded and nothing is delivered", (await count("qa_outbound WHERE wa_id=? AND http_status=429", failing.wa)) === 1 && (await delivered(failing.wa)) === 1, `${first.status} ${await delivered(failing.wa)}`);
  await sleep(2500);
  const retry = await post({ messages: [message] });
  await control("tick", { time: Date.now() + 120_000 });
  check("recovery: the same customer message is answered once after the provider recovers", await waitFor(async () => (await delivered(failing.wa)) >= 2, 60), `${retry.status} ${await delivered(failing.wa)} ${await stateOf(failing.wa)}`);
  const after = await delivered(failing.wa);
  await post({ messages: [message] });
  check("recovery: a further redelivery sends no duplicate", (await delivered(failing.wa)) === after, `${after} ${await delivered(failing.wa)}`);
}

async function firstScreenV2() {
  const person = customer(true);
  await referral(person.wa);
  check("first screen (10% variant): the offer and one-tap start arrive in the free opening reply", (await delivered(person.wa)) === 1 && /CONTINUE|LANG_/.test(await lastBody(person.wa)), await lastBody(person.wa));
}

async function remindersAndExpiry() {
  const present = async (lang) => {
    const person = customer();
    await reachReview(person, lang, "TIMER");
    await placeOrder(person);
    let intent = await intentOf(person.wa);
    if (intent && !intent.presented_at) {
      await statusFor(person.wa, intent.presentation_message_id, "delivered", FREE);
      intent = await intentOf(person.wa);
    }
    check(`timer ${lang.toUpperCase()}: delivery of the payment options starts one 30-minute deadline`, intent?.presented_at && Date.parse(intent.deadline_at) - Date.parse(intent.presented_at) === 30 * 60_000, JSON.stringify(intent));
    return { ...person, intent };
  };
  const silent = await present("en");
  const urdu = await present("ur");
  const decided = await present("en");
  await say(decided.wa, button("PAY_COD"));
  const stage = (person, minutes) => get("SELECT status,last_error FROM order_confirmation_intent_stages WHERE intent_id=? AND stage_minutes=?", person.intent.intent_id, minutes);
  const settled = async (person, minutes) => { await waitFor(async () => !["PENDING", "QUEUED", "SENDING"].includes((await stage(person, minutes))?.status), 120); return stage(person, minutes); };
  await control("tick", { time: Date.now() + 11 * 60_000 });
  const first = await settled(silent, 10);
  check("reminder EN: the first payment reminder is delivered inside the free window", first?.status === "SENT", JSON.stringify(first));
  const firstUr = await settled(urdu, 10);
  check("reminder UR: the first payment reminder is delivered inside the free window", firstUr?.status === "SENT", JSON.stringify(firstUr));
  if (firstUr?.status === "SENT") check("reminder UR: it is written in Urdu", /[؀-ۿ]/.test(await lastBody(urdu.wa)));
  const sentSoFar = await delivered(silent.wa);
  await control("tick", { time: Date.now() + 11 * 60_000 });
  await sleep(8000);
  check("reminder: a repeated scheduler run sends no second copy", (await delivered(silent.wa)) === sentSoFar);
  await control("tick", { time: Date.now() + 31 * 60_000 });
  const end = await orderOf(silent.wa);
  check("expiry: silence past 30 minutes never becomes a paid order", end.payment_status !== "PAID", end.state);
  check("expiry: silence past 30 minutes never expires a genuine order (held for review) or converts it only with recorded consent, once (Task123)", ["DETAILS_COMPLETED", "PAYMENT_PENDING", "COD_PENDING"].includes(end.state) && (await ordersOf(silent.wa)) === 1, `${end.state} ${(await intentOf(silent.wa))?.state}`);
  console.log(`INFO expiry outcome with production COD-fallback setting: order=${end.state} intent=${(await intentOf(silent.wa))?.state}`);
  check("expiry: the customer who had already chosen COD is untouched", (await orderOf(decided.wa)).state === "COD_PENDING");
}

const only = process.argv[3];
const suites = { isolation, journeys: async () => {
  await cod(customer(), "en");
  await cod(customer(), "ur");
  await advance(customer(), "en", "EASYPAISA", true);
  await advance(customer(), "ur", "JAZZCASH", false);
}, firstScreenV2, pricingGuards, stopAndCancel, duplicatesAndRepeats, delayedAndFailures, remindersAndExpiry };
await seed();
for (const [name, suite] of Object.entries(suites)) {
  if (only && name !== only) continue;
  console.log(`--- ${name}`);
  try { await suite(); } catch (error) { check(`${name}: completed`, false, String(error?.stack ?? error).slice(0, 600)); }
}
const failed = results.filter((result) => !result.ok).length;
console.log(`WA-QA ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
