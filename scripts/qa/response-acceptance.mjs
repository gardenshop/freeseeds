// GFS-INTELLIGENT-RESPONSE-LOCK-001. The response bank on the isolated voice QA Worker, with real Whisper on the free quota.
//   QA_TESTERS=<numbers the Worker was deployed with> node scripts/qa/response-acceptance.mjs <QA secrets JSON> <seed folder>
// Synthetic customers and synthetic voice clips only; Meta is mocked inside the Worker. Not proof of handset delivery.
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const QA = "https://getfreeseeds-api-qa-voice.get-free-seeds.workers.dev";
const { QA_CONTROL_KEY, META_APP_SECRET } = JSON.parse(readFileSync(process.argv[2], "utf8")), seedFolder = process.argv[3];
const control = async (path, body) => {
  const response = await fetch(`${QA}/__qa/${path}`, { method: "POST", headers: { "x-qa-key": QA_CONTROL_KEY, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`QA_${path}_${response.status} ${(await response.text()).slice(0, 300)}`);
  return response.json();
};
const all = (sql, ...args) => control("sql", { sql, args });
const get = async (sql, ...args) => (await all(sql, ...args))[0];
const results = [];
const check = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` :: ${detail}`}`); };
const people = String(process.env.QA_TESTERS ?? "").split(",").filter(Boolean), person = () => people.shift() ?? (() => { throw new Error("MORE_TESTERS_NEEDED"); })();

const stamp = new Date().toISOString();
const put = async (key, file) => control("r2", { key, audio: readFileSync(file).toString("base64") });
await Promise.all([
  ...readdirSync("scripts/qa/audio").map((name) => put(`synthetic-nonpayable/qa-audio-${name}`, join("scripts/qa/audio", name))),
  ...JSON.parse(readFileSync(join(seedFolder, "keys.json"), "utf8")).map((key) => put(key, join(seedFolder, key)))
]);
for (const [id, code, price] of [["qa-veg", "FREE_5_PACK_VEGETABLE_SEEDS", 0], ["qa-flower", "FREE_5_PACK_FLOWER_SEEDS", 0], ["qa-mixed", "MIXED_10_PACK_SEEDS", 250], ["qa-fert", "MICRO_NUTRIENTS_FERTILIZER", 350]])
  await all("INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES(?,?,?,?,1,?,?) ON CONFLICT(code) DO UPDATE SET price_pkr=excluded.price_pkr,enabled=1", id, code, code, price, stamp, stamp);
await all("UPDATE province_delivery_rates SET delivery_fee_pkr=CASE WHEN province='Punjab' THEN 250 WHEN province='Balochistan' THEN 350 ELSE 300 END");
await all("UPDATE cod_configuration SET enabled=1,fee_pkr=100,revision=?,updated_at=? WHERE id='default'", randomUUID(), stamp);
await all("DELETE FROM configuration WHERE key='response.bank'");
const spent = Number((await get("SELECT COALESCE(SUM(neurons),0) AS n FROM ai_usage_reservations WHERE day=?", stamp.slice(0, 10))).n);

async function post(value) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "qa-synthetic-phone-id" }, ...value } }] }] });
  const response = await fetch(`${QA}/webhooks/whatsapp`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", META_APP_SECRET).update(body).digest("hex")}` }, body });
  if (response.status !== 200) throw new Error(`WEBHOOK_${response.status} ${(await response.text()).slice(0, 200)}`);
}
const say = (wa, input, id = `qa-${randomUUID()}`, extra = {}) => post({ messages: [{ from: wa, id, timestamp: String(Math.floor(Date.now() / 1000)), ...(typeof input === "string" ? { type: "text", text: { body: input } } : input), ...extra }] });
const clip = (name) => ({ type: "audio", audio: { id: `qa-audio-${name}`, voice: true, mime_type: "audio/ogg; codecs=opus" } });
const sent = async (wa) => (await all("SELECT body FROM qa_outbound WHERE wa_id=? AND http_status=200 ORDER BY id", wa)).map((row) => JSON.parse(row.body));
const kind = (message) => message.type === "audio" ? "audio" : message.interactive?.type ?? message.type;
const text = (message) => message.text?.body ?? message.interactive?.body?.text ?? "";
const turns = (wa) => all("SELECT input_kind,language,input_text,intent_id,response_part,status,reason FROM response_turns WHERE wa_id=? ORDER BY created_at,rowid", wa);
/** An ad click plus Meta's free-entry pricing status: the recorded free window, as production receives it. */
async function welcomed(wa) {
  await say(wa, "Hello", undefined, { referral: { source_type: "ad", source_id: "qa-synthetic-ad", ctwa_clid: `qa-click-${wa}` } });
  const row = await get("SELECT provider_message_id AS id FROM qa_outbound WHERE wa_id=? AND http_status=200 ORDER BY id LIMIT 1", wa), now = Math.floor(Date.now() / 1000);
  for (const status of ["sent", "delivered"]) await post({ statuses: [{ id: row.id, status, timestamp: String(now), recipient_id: wa, conversation: { id: `qa-conversation-${wa}`, origin: { type: "referral_conversion" }, expiration_timestamp: String(now + 72 * 3600) }, pricing: { billable: false, pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" } }] });
  return (await sent(wa)).length;
}
// Everyone is welcomed first, ten at a time, so the cases themselves run quickly.
const openings = new Map();
for (let i = 0; i < people.length; i += 10) await Promise.all(people.slice(i, i + 10).map(async (wa) => openings.set(wa, await welcomed(wa))));
const opened = (wa) => openings.get(wa);
const ask = async (input) => { const wa = person(), from = opened(wa); await say(wa, input); return { wa, out: (await sent(wa)).slice(from), turn: (await turns(wa)).at(-1) }; };

// Drafts never leave. Each run adds its own new version of one text, so the check holds however often it is run.
await all("UPDATE response_versions SET state='DISABLED' WHERE intent_id='price.total' AND part='EN_TEXT' AND state='ACTIVE'");
await all("INSERT INTO response_versions(id,intent_id,part,version,content_json,content_sha256,state,created_at,created_by,state_at,state_by) SELECT ?1,intent_id,part,MAX(version)+1,content_json,content_sha256,'DRAFT',?2,'qa-synthetic',?2,'qa-synthetic' FROM response_versions WHERE intent_id='price.total' AND part='EN_TEXT'", randomUUID(), stamp);
const quiet = await ask("price?");
check("drafts are never sent", !text(quiet.out.at(-1) ?? {}).includes("10-packet mix"), JSON.stringify(quiet.out.map(text)));
await all("UPDATE response_versions SET state='APPROVED',approved_at=?1,approved_by='qa-synthetic' WHERE state='DRAFT'", stamp);
const waiting = await ask("price?");
check("approved but not active is never sent", !text(waiting.out.at(-1) ?? {}).includes("10-packet mix"));
await all("UPDATE response_versions SET state='ACTIVE' WHERE state='APPROVED' AND version=(SELECT MAX(version) FROM response_versions l WHERE l.intent_id=response_versions.intent_id AND l.part=response_versions.part)");

await Promise.all([
  ...[["How can I order the seeds?", "order.how", "en"], ["order kaise karna hai", "order.how", "ur"], ["بھائی اس کی قیمت کیا ہے", "price.total", "ur"], ["delivery charges?", "delivery.charges", "en"], ["samajh nahi aa rahi", "help.confused", "ur"], ["beej kiven mangwaiye", "order.how", "ur"]].map(async ([message, intent, language]) => {
    const { out, turn } = await ask(message);
    check(`text → text: ${message}`, out.map(kind).join() === "flow" && turn?.intent_id === intent && turn.language === language && turn.status === "SENT", JSON.stringify([out.map(kind), turn]));
  }),
  ...[["en_order", "order.how", "en"], ["en_cod", "cod.info", "en"], ["en_days", "delivery.time", "en"], ["ur_order", "order.how", "ur"], ["ur_price", "price.total", "ur"], ["ur_delivery", "delivery.charges", "ur"], ["ur_button", "help.button_missing", "ur"], ["ur_cod", "cod.info", "ur"]].map(async ([name, intent, language]) => {
    const { out, turn } = await ask(clip(name));
    check(`voice → voice: ${name}`, out.map(kind).join() === "audio,flow" && out[0].audio.voice === true && turn?.intent_id === intent && turn.language === language && turn.status === "SENT", JSON.stringify([out.map(kind), turn]));
  }),
  ...[["ur_yes"], ["ur_addr"], ["ur_neg"], ["ur_off"], ["noise"], ["silence"], ["ur_order_noisy"], ["pa_order"]].map(async ([name]) => {
    const { wa, turn } = await ask(clip(name)), orders = await get("SELECT COUNT(*) AS n FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=?", wa), chat = await get("SELECT state FROM whatsapp_conversations WHERE wa_id=?", wa);
    check(`not answered, no order action: ${name} (${turn?.reason})`, turn?.status === "REVIEW" && orders.n === 0 && chat.state === "LANGUAGE", JSON.stringify([turn, chat]));
  }),
  ...["do you sell tractors", "delivery charges and fertilizer price?", "mujhe order nahi karna hai", "yes ok do it"].map(async (message) => {
    const { turn } = await ask(message);
    check(`staff review: ${message} (${turn?.reason})`, turn?.status === "REVIEW", JSON.stringify(turn));
  })
]);

const twice = person(), from = opened(twice);
await Promise.all([1, 2, 3].map(() => say(twice, clip("ur_price"), `qa-same-${twice}`)));
check("one voice note delivered three times at once gets one answer and one transcription", (await sent(twice)).slice(from).map(kind).join() === "audio,flow" && (await turns(twice)).length === 1, JSON.stringify((await sent(twice)).slice(from).map(kind)));
await say(twice, "قیمت کیا ہے");
check("the same question again goes to staff", (await turns(twice)).at(-1).reason === "ASKED_AGAIN");

const day = stamp.slice(0, 10), filler = `qa-filler-${randomUUID()}`, used = Number((await get("SELECT COALESCE(SUM(neurons),0) AS n FROM ai_usage_reservations WHERE day=?", day)).n);
await all("INSERT INTO ai_usage_reservations(inbound_hash,day,audio_seconds,neurons,status,created_at,updated_at) VALUES(?,?,1,?,'USED',?,?)", filler, day, 5000 - used - 46, stamp, stamp);
const full = await ask(clip("ur_price"));
check("at the free quota limit nothing is transcribed and the usual reply continues", full.turn?.reason === "FREE_AI_QUOTA_REACHED" && !full.turn.input_text && !full.out.some((m) => m.type === "audio" && full.turn.status === "SENT"), JSON.stringify(full.turn));
await all("DELETE FROM ai_usage_reservations WHERE inbound_hash=?", filler);

await all("UPDATE province_delivery_rates SET delivery_fee_pkr=260 WHERE province='Punjab'");
const stale = await ask(clip("ur_delivery")), fresh = await ask("delivery charges?");
check("a recording with an old price is held back, the text has the new price", stale.turn?.reason === "RECORDED_PRICE_OUTDATED" && text(fresh.out.at(-1)).includes("Rs.260"), JSON.stringify([stale.turn, fresh.out.map(text)]));
await all("UPDATE province_delivery_rates SET delivery_fee_pkr=250 WHERE province='Punjab'");

const done = person(); await all("UPDATE whatsapp_conversations SET state='COMPLETE' WHERE wa_id=?", done);
await say(done, clip("ur_price")); await say(done, "price?");
check("after an order the bank stays quiet", (await turns(done)).length === 0);
await all("INSERT INTO configuration(key,value,environment,is_secret,updated_at) VALUES('response.bank','OFF','WA_QA',0,?)", stamp);
const off = await ask("delivery charges?");
check("the stop switch ends answers at once", !off.turn && !text(off.out.at(-1) ?? {}).includes("Punjab: Rs."));
await all("DELETE FROM configuration WHERE key='response.bank'");
await all("UPDATE response_versions SET state='DISABLED' WHERE intent_id='delivery.charges' AND part='EN_TEXT' AND state='ACTIVE'");
const disabled = await ask("delivery charges?");
check("a disabled answer stops at once", disabled.turn?.reason === "NO_ACTIVE_VARIANT", JSON.stringify(disabled.turn));
await all("UPDATE response_versions SET state='ACTIVE' WHERE intent_id='delivery.charges' AND part='EN_TEXT' AND state='DISABLED'");
const restored = await ask("delivery charges?");
check("a restored answer is sent again", restored.turn?.status === "SENT", JSON.stringify(restored.turn));
const outsider = `92000${String(Date.now() % 1000).padStart(3, "0")}9999`; await welcomed(outsider); await say(outsider, clip("ur_price")); await say(outsider, "price?");
check("a number outside the tester list is untouched", (await turns(outsider)).length === 0);

const total = Number((await get("SELECT COALESCE(SUM(neurons),0) AS n FROM ai_usage_reservations WHERE day=?", day)).n);
console.log(`RESPONSE_QA ${results.filter(Boolean).length}/${results.length}; neurons reserved by this run: ${total - spent}`);
process.exit(results.every(Boolean) ? 0 : 1);
