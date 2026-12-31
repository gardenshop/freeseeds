// GFS-COEX-VOICE-PILOT-001. The pilot against its own isolated QA Worker (never production, never the shared QA Worker).
//   node scripts/qa/voice-acceptance.mjs <path to the QA secrets JSON, kept outside the repository>
// Synthetic customers only; Meta is mocked inside the Worker. This proves behaviour, not delivery to a handset.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const QA = "https://getfreeseeds-api-qa-voice.get-free-seeds.workers.dev";
const { QA_CONTROL_KEY, META_APP_SECRET } = JSON.parse(readFileSync(process.argv[2], "utf8"));
const control = async (path, body) => {
  const response = await fetch(`${QA}/__qa/${path}`, { method: "POST", headers: { "x-qa-key": QA_CONTROL_KEY, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`QA_${path}_${response.status} ${(await response.text()).slice(0, 300)}`);
  return response.json();
};
const all = (sql, ...args) => control("sql", { sql, args });
const get = async (sql, ...args) => (await all(sql, ...args))[0];
const results = [];
const check = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` :: ${detail}`}`); };

// Current tariffs, so the locked welcome (which states amounts) applies.
async function seed() {
  const stamp = new Date().toISOString();
  for (const [id, code, price] of [["qa-veg", "FREE_5_PACK_VEGETABLE_SEEDS", 0], ["qa-flower", "FREE_5_PACK_FLOWER_SEEDS", 0], ["qa-mixed", "MIXED_10_PACK_SEEDS", 250], ["qa-fert", "MICRO_NUTRIENTS_FERTILIZER", 350]])
    await all("INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES(?,?,?,?,1,?,?) ON CONFLICT(code) DO UPDATE SET price_pkr=excluded.price_pkr,enabled=1", id, code, code, price, stamp, stamp);
  for (const [province, fee] of [["Punjab", 250], ["Sindh", 300], ["Balochistan", 350]])
    await all("INSERT OR IGNORE INTO province_delivery_rates(province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES(?,?,1,?,?)", province, fee, stamp, stamp);
  await all("UPDATE province_delivery_rates SET delivery_fee_pkr=CASE WHEN province='Punjab' THEN 250 WHEN province='Balochistan' THEN 350 ELSE 300 END");
  await all("UPDATE cod_configuration SET enabled=1,fee_pkr=100,revision=?,updated_at=? WHERE id='default'", randomUUID(), stamp);
}

const run = String(Date.now() % 1000).padStart(3, "0");
let serial = 0;
const testers = () => `92000${run}${String(++serial).padStart(4, "0")}`;
async function post(value) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "qa-synthetic-phone-id" }, ...value } }] }] });
  const response = await fetch(`${QA}/webhooks/whatsapp`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", META_APP_SECRET).update(body).digest("hex")}` }, body });
  return { status: response.status, text: await response.text() };
}
async function say(wa, input, extra = {}, id = `qa-${randomUUID()}`) {
  const base = { from: wa, id, timestamp: String(Math.floor(Date.now() / 1000)) };
  const message = typeof input === "string" ? { ...base, type: "text", text: { body: input } } : { ...base, ...input };
  const response = await post({ messages: [{ ...message, ...extra }] });
  if (response.status !== 200) throw new Error(`WEBHOOK_${response.status} ${response.text.slice(0, 200)}`);
}
const sent = async (wa) => (await all("SELECT body FROM qa_outbound WHERE wa_id=? AND http_status=200 ORDER BY id", wa)).map((row) => JSON.parse(row.body));
const kinds = async (wa) => (await sent(wa)).map((message) => message.type === "audio" ? "audio" : message.interactive?.type ?? message.type);
const age = async (wa, minutes = 2) => {
  const shift = `-${minutes} minutes`;
  await all("UPDATE voice_reminders SET claimed_at=strftime('%Y-%m-%dT%H:%M:%fZ',claimed_at,?) WHERE journey_id IN (SELECT id FROM voice_journeys WHERE wa_id=?)", shift, wa);
  await all("UPDATE voice_journeys SET started_at=strftime('%Y-%m-%dT%H:%M:%fZ',started_at,?) WHERE wa_id=?", shift, wa);
  await all("UPDATE whatsapp_conversations SET last_inbound_at=strftime('%Y-%m-%dT%H:%M:%fZ',last_inbound_at,?) WHERE wa_id=?", shift, wa);
};
const journey = (wa) => get("SELECT stop_reason,review_at,blocked_reason FROM voice_journeys WHERE wa_id=?", wa);
/** An ad click plus Meta's free-entry pricing status: the recorded free window, as production receives it. */
async function welcomed(wa) {
  await say(wa, "Hello", { referral: { source_type: "ad", source_id: "qa-synthetic-ad", ctwa_clid: `qa-click-${wa}` } });
  const row = await get("SELECT provider_message_id AS id FROM qa_outbound WHERE wa_id=? AND http_status=200 ORDER BY id LIMIT 1", wa);
  const now = Math.floor(Date.now() / 1000);
  for (const status of ["sent", "delivered"]) await post({ statuses: [{ id: row.id, status, timestamp: String(now), recipient_id: wa, conversation: { id: `qa-conversation-${wa}`, origin: { type: "referral_conversion" }, expiration_timestamp: String(now + 72 * 3600) }, pricing: { billable: false, pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" } }] });
}
const tick = () => control("tick", { time: Date.now() });
const button = (id) => ({ type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: id } } });

await seed();
const list = String(process.env.QA_TESTERS ?? "").split(",").filter(Boolean);
const person = () => list.shift() ?? testers();

const a = person();
await welcomed(a);
const opening = (await sent(a))[0];
check("welcome: video header and the three locked buttons", opening.interactive?.header?.type === "video" && opening.interactive.action.buttons.map((b) => b.reply.title).join("|") === "Order Now|آرڈر کریں|آرڈر کیسے کریں؟", JSON.stringify(opening.interactive?.action));
for (let episode = 1; episode <= 3; episode += 1) { await age(a); await say(a, `help ${episode}`); }
const after = await sent(a);
check("V01-V03: each a voice message followed by the buttons", (await kinds(a)).slice(1).join() === "audio,button,audio,button,audio,button", (await kinds(a)).join());
check("voice messages are sent as voice", after.filter((m) => m.type === "audio").every((m) => m.audio.voice === true && m.audio.id));
check("buttons are within Meta's 20 characters", after.filter((m) => m.interactive?.type === "button").every((m) => m.interactive.action.buttons.every((b) => b.reply.title.length <= 20)));
check("three reminders flag staff review", Boolean((await journey(a))?.review_at));
await age(a); await say(a, "still stuck");
check("nothing is sent after the third", (await sent(a)).length === after.length);

const b = person();
await welcomed(b); await age(b);
await Promise.all([say(b, "one", {}, `qa-same-${b}`), say(b, "one", {}, `qa-same-${b}`), say(b, "two")]);
check("repeated and concurrent webhooks send one reminder", (await sent(b)).filter((m) => m.type === "audio").length === 1, (await kinds(b)).join());

const c = person();
await welcomed(c); await age(c, 6); await tick(); await tick();
check("the timer sends V01 once after five quiet minutes", (await sent(c)).filter((m) => m.type === "audio").length === 1, (await kinds(c)).join());
await age(c, 20); await tick();
check("no automatic second timed reminder", (await sent(c)).filter((m) => m.type === "audio").length === 1);

const d = person();
await welcomed(d); await age(d); await say(d, { type: "audio", audio: { id: "qa-voice-note", mime_type: "audio/ogg" } });
check("a voice note is answered with a reminder", (await sent(d)).some((m) => m.type === "audio"), (await kinds(d)).join());
await age(d); await say(d, button("WELCOME_ORDER_UR"));
check("the order button opens the form and stops reminders", (await sent(d)).at(-1).interactive?.type === "flow" && (await journey(d))?.stop_reason === "ORDER_BUTTON_TAPPED", JSON.stringify(await journey(d)));
await age(d); const before = (await sent(d)).length; await tick();
check("nothing is sent after the order started", (await sent(d)).length === before);

const outsider = `92000${run}9999`;
await welcomed(outsider); await age(outsider, 6); await say(outsider, "help"); await tick();
check("a number outside the tester list gets no reminder", !(await sent(outsider)).some((m) => m.type === "audio") && !(await journey(outsider)));

console.log(`VOICE_QA ${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
