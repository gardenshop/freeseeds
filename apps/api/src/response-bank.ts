// GFS-INTELLIGENT-RESPONSE-LOCK-001. Answers a customer's question from the Super Admin's approved bank: text with text,
// a voice note with a recording. Nothing is generated, nothing in an order changes, and whatever is not clearly matched is
// left to the existing replies and to staff. Every message leaves through the shared free-only sender.
import { RESPONSE_PARTS, honouredFertilizerPrice, matchResponse, normalizeMessage, oggOpusInfo, parseResponseRules, renderResponseText, spokenPricesHold,
  type MatchableIntent, type ResponseLanguage, type ResponsePart, type ResponsePrices, type ResponseRules, type ResponseStage, type TextContent, type VoiceContent } from "@gfs/core";
import { allowanceSpare } from "./voice-pilot";
import { evaluateStoredFreeWhatsAppOutbound } from "../../../packages/core/src/free-messaging.js";

export type TranscriptionBinding = { run(model: string, input: Record<string, unknown>): Promise<unknown> };
export type ResponseBankEnv = { RESPONSE_BANK_ENABLED?: string; RESPONSE_BANK_TESTERS?: string; RESPONSE_BANK_AFTER_ORDER?: string; VOICE_TRANSCRIPTION_ENABLED?: string; AI_DAILY_NEURON_CAP?: string; AI?: TranscriptionBinding };

export const TRANSCRIPTION_MODEL = "@cf/openai/whisper-large-v3-turbo";
/** Cloudflare includes 10,000 neurons a day; the model uses 46.63 for a minute of audio. Half is the most this may reserve. */
export const AI_FREE_DAILY_NEURONS = 10_000;
export const AI_DAILY_CAP = 5_000;
export const NEURONS_PER_MINUTE = 47;
export const MAX_VOICE_MS = 60_000;
const MAX_VOICE_BYTES = 1_000_000;
const MAX_TRANSCRIPTS_PER_CHAT = 5;
const MIN_LOG_PROBABILITY = -0.8;
const REPEAT_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
export const INPUT_TEXT_DAYS = 30;
export const RESPONSE_KIND = "RESPONSE_BANK";

const digits = (value: string | undefined) => String(value ?? "").replace(/\D/g, "");
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
export const sha256 = async (value: string | ArrayBuffer) => hex(await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : value));

/** Public use is the second number only, as with the voice reminders. D1 `response.bank` = OFF stops it at once. */
export async function responseBankAdmits(env: ResponseBankEnv, db: D1Database, waId: string, channel: () => Promise<string>): Promise<boolean> {
  const mode = env.RESPONSE_BANK_ENABLED;
  if (mode !== "true" && mode !== "TESTER_ONLY") return false;
  if (mode === "TESTER_ONLY" && !String(env.RESPONSE_BANK_TESTERS ?? "").split(",").map(digits).filter(Boolean).includes(digits(waId))) return false;
  if (mode === "true" && await channel() !== "COEX") return false;
  try {
    return (await db.prepare("SELECT value FROM configuration WHERE key='response.bank'").first<{ value: string }>())?.value !== "OFF";
  } catch { return false; }
}

const STAGES: Record<string, { stage: ResponseStage; detailStep?: true }> = {
  LANGUAGE: { stage: "BEFORE_ORDER" },
  OFFER: { stage: "ORDERING" }, FERTILIZER: { stage: "ORDERING" }, PRODUCT: { stage: "ORDERING" }, PROVINCE: { stage: "ORDERING" }, REVIEW: { stage: "ORDERING" },
  FULL_NAME: { stage: "ORDERING", detailStep: true }, ADDRESS: { stage: "ORDERING", detailStep: true }, NEARBY: { stage: "ORDERING", detailStep: true }, CITY: { stage: "ORDERING", detailStep: true }, CONTACT: { stage: "ORDERING", detailStep: true },
  PAYMENT_METHOD: { stage: "PAYMENT" }, PAYMENT_PENDING: { stage: "PAYMENT" },
  COD_PENDING: { stage: "AFTER_ORDER" }, PAYMENT_REVIEW: { stage: "AFTER_ORDER" }, COMPLETE: { stage: "AFTER_ORDER" }
};

/** Typed words the order flow itself understands. They are never read as a question. */
const ORDER_INPUT = /^(START|STATUS|CHECK_ORDER|HELP|SUPPORT|BACK|YES|NO|COD|ADVANCE|CANCEL\w*|CONFIRM\w*|PLACE_ORDER|NEW_ORDER|GET_FREE_PACKS|CONTINUE_ORDER|KEEP_ADVANCE|ADD_FERTILIZER|SEEDS_ONLY|ADVANCE_PAYMENT|JAZZ_?CASH|EASY_?PAISA|BANK_TRANSFER|(PAY|LANG|PROVINCE)_\w+|\d+|(?=\S*\d)[A-Z0-9-]{6,40})$/i;

/** A province, language or payment name on its own is an answer to the order flow, not a question. */
const ORDER_NAME = new Set(["urdu", "english", "اردو", "انگلش", "punjab", "پنجاب", "sindh", "سندہ", "kpk", "islamabad", "اسلام اباد", "ajk", "azad kashmir", "ازاد کشمیر", "gilgit baltistan", "گلگت بلتستان", "balochistan", "بلوچستان", "خیبر پختونخوا", "جاز کیش", "ایزی پیسہ", "کیش ان ڈیلیوری", "cash on delivery", "ایڈوانس اداییگی", "advance payment", "advance"].map(normalizeMessage));

/** The stage in which a question may be answered, or undefined when the message belongs to the order flow. */
export function questionStage(state: string, text: string | undefined): { stage: ResponseStage; detailStep: boolean } | undefined {
  const entry = STAGES[state];
  if (!entry) return undefined;
  if (text !== undefined) {
    // Where the customer is typing a name or an address, every text is that answer. In review it is a payment reference.
    if (entry.detailStep || state === "PAYMENT_REVIEW") return undefined;
    if (ORDER_INPUT.test(text.trim().replace(/\s+/g, "_"))) return undefined;
    // Before an order these names are not choices yet, so "cash on delivery" is a question there.
    if (entry.stage !== "BEFORE_ORDER" && ORDER_NAME.has(normalizeMessage(text)) || entry.stage === "BEFORE_ORDER" && /^(urdu|english|اردو|انگلش)$/.test(normalizeMessage(text))) return undefined;
  }
  return { stage: entry.stage, detailStep: Boolean(entry.detailStep) };
}

type ActivePart = { version: number; content: unknown };
type ActiveIntent = MatchableIntent & { rulesVersion: number; parts: Partial<Record<ResponsePart, ActivePart>> };

/** Only what is enabled, approved and active, and only if the stored content is exactly what was approved. */
export async function loadActiveBank(db: D1Database): Promise<ActiveIntent[]> {
  const rows = (await db.prepare(`SELECT v.intent_id,v.part,v.version,v.content_json,v.content_sha256 FROM response_versions v JOIN response_intents i ON i.id=v.intent_id
      WHERE v.state='ACTIVE' AND v.approved_at IS NOT NULL AND v.approved_by IS NOT NULL AND i.enabled=1 AND i.kind='ANSWER'`).all<{ intent_id: string; part: ResponsePart; version: number; content_json: string; content_sha256: string }>()).results ?? [];
  const intents = new Map<string, { rules?: ResponseRules; rulesVersion: number; parts: ActiveIntent["parts"] }>();
  for (const row of rows) {
    if (!RESPONSE_PARTS.includes(row.part) || await sha256(row.content_json) !== row.content_sha256) continue;
    const intent = intents.get(row.intent_id) ?? { rulesVersion: 0, parts: {} };
    const content = JSON.parse(row.content_json) as unknown;
    if (row.part === "RULES") {
      const parsed = parseResponseRules(content);
      if ("rules" in parsed) { intent.rules = parsed.rules; intent.rulesVersion = row.version; }
    } else intent.parts[row.part] = { version: row.version, content };
    intents.set(row.intent_id, intent);
  }
  return [...intents].flatMap(([id, intent]) => intent.rules ? [{ id, rules: intent.rules, rulesVersion: intent.rulesVersion, parts: intent.parts }] : []);
}

/** Live amounts for this customer, including an honoured advertised price. */
export async function responsePrices(db: D1Database, waId: string): Promise<{ prices: ResponsePrices; honoured: boolean }> {
  const products = new Map(((await db.prepare("SELECT code,price_pkr FROM products WHERE enabled=1 AND code IN ('MIXED_10_PACK_SEEDS','MICRO_NUTRIENTS_FERTILIZER')").all<{ code: string; price_pkr: number }>()).results ?? []).map((row) => [row.code, Number(row.price_pkr)]));
  const cod = await db.prepare("SELECT fee_pkr FROM cod_configuration WHERE id='default' AND enabled=1").first<{ fee_pkr: number }>();
  const rates = (await db.prepare("SELECT province,delivery_fee_pkr FROM province_delivery_rates WHERE enabled=1").all<{ province: string; delivery_fee_pkr: number }>()).results ?? [];
  // One amount may be stated for a group of provinces only while they all share it.
  const shared = (test: (province: string) => boolean) => { const fees = new Set(rates.filter((rate) => test(rate.province)).map((rate) => Number(rate.delivery_fee_pkr))); return fees.size === 1 ? [...fees][0] : undefined; };
  const standard = products.get("MICRO_NUTRIENTS_FERTILIZER"), fertilizer = standard === undefined ? undefined : await honouredFertilizerPrice(db, waId, standard);
  const all: ResponsePrices = { deliveryPunjab: shared((name) => /punjab/i.test(name)), deliveryBalochistan: shared((name) => /baloch/i.test(name)), deliveryOther: shared((name) => !/punjab|baloch/i.test(name)), codFee: cod ? Number(cod.fee_pkr) : undefined, fertilizerPrice: fertilizer, mixedPrice: products.get("MIXED_10_PACK_SEEDS") };
  return { prices: Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)), honoured: fertilizer !== undefined && fertilizer !== standard };
}

export function neuronCap(env: ResponseBankEnv): number {
  const value = Number(env.AI_DAILY_NEURON_CAP ?? AI_DAILY_CAP);
  return Number.isInteger(value) && value >= 0 ? Math.min(value, AI_DAILY_CAP) : 0;
}

/** One statement, so concurrent notes cannot pass the daily limit together, and one message is never transcribed twice. */
export async function reserveTranscription(db: D1Database, inboundHash: string, durationMs: number, cap: number, now: Date): Promise<boolean> {
  const neurons = Math.ceil(durationMs / 60_000) * NEURONS_PER_MINUTE, day = now.toISOString().slice(0, 10), at = now.toISOString();
  const result = await db.prepare(`INSERT OR IGNORE INTO ai_usage_reservations(inbound_hash,day,audio_seconds,neurons,status,created_at,updated_at)
    SELECT ?1,?2,?3,?4,'RESERVED',?5,?5 WHERE (SELECT COALESCE(SUM(neurons),0) FROM ai_usage_reservations WHERE day=?2)+?4<=?6`).bind(inboundHash, day, durationMs / 1000, neurons, at, cap).run();
  return Number(result.meta?.changes ?? 0) > 0;
}

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("TIMEOUT")), ms); })]).finally(() => clearTimeout(timer));
};

function base64(body: ArrayBuffer): string {
  const bytes = new Uint8Array(body);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** The note's words, or why it goes to staff. The audio is held in memory only. */
export async function transcribe(env: ResponseBankEnv, db: D1Database, input: { inboundHash: string; waId: string; download: () => Promise<ArrayBuffer> }, now: Date): Promise<{ text: string } | { reason: string } | { elsewhere: true }> {
  if (env.VOICE_TRANSCRIPTION_ENABLED !== "true" || !env.AI) return { reason: "TRANSCRIPTION_OFF" };
  const used = await db.prepare("SELECT COUNT(*) AS n FROM response_turns WHERE wa_id=? AND input_kind='VOICE' AND created_at>?").bind(input.waId, new Date(now.getTime() - DAY_MS).toISOString()).first<{ n: number }>();
  if (Number(used?.n ?? 0) >= MAX_TRANSCRIPTS_PER_CHAT) return { reason: "VOICE_LIMIT_FOR_CHAT" };
  // Meta can deliver one message several times at once. Only the delivery that holds the reservation goes on.
  const taken = async (): Promise<{ reason: string } | { elsewhere: true } | undefined> => {
    const row = await db.prepare("SELECT created_at FROM ai_usage_reservations WHERE inbound_hash=?").bind(input.inboundHash).first<{ created_at: string }>();
    return row ? Date.now() - Date.parse(row.created_at) < 60_000 ? { elsewhere: true } : { reason: "TRANSCRIPTION_INTERRUPTED" } : undefined;
  };
  const before = await taken();
  if (before) return before;
  let body: ArrayBuffer;
  try { body = await withTimeout(input.download(), 4_000); } catch { return { reason: "AUDIO_DOWNLOAD_FAILED" }; }
  const info = body.byteLength <= MAX_VOICE_BYTES ? oggOpusInfo(body) : undefined;
  if (!info) return { reason: "AUDIO_NOT_READABLE" };
  if (info.durationMs > MAX_VOICE_MS) return { reason: "AUDIO_TOO_LONG" };
  if (!await reserveTranscription(db, input.inboundHash, info.durationMs, neuronCap(env), now)) return await taken() ?? { reason: "FREE_AI_QUOTA_REACHED" };
  const settle = (status: "USED" | "FAILED") => db.prepare("UPDATE ai_usage_reservations SET status=?,updated_at=? WHERE inbound_hash=?").bind(status, new Date().toISOString(), input.inboundHash).run();
  try {
    // Measured 2027-01-02: with the language set, Urdu stays in Urdu script and English speech is still written in English;
    // without it, Urdu often came back in Hindi script.
    const result = await withTimeout(env.AI.run(TRANSCRIPTION_MODEL, { audio: base64(body), language: "ur", vad_filter: true, condition_on_previous_text: false }), 9_000) as { text?: unknown; segments?: Array<{ avg_logprob?: number; no_speech_prob?: number }> };
    await settle("USED");
    const text = typeof result?.text === "string" ? result.text.trim().slice(0, 2000) : "";
    const segments = Array.isArray(result?.segments) ? result.segments : [];
    if (!text || !segments.length || segments.some((segment) => !(Number(segment.avg_logprob) >= MIN_LOG_PROBABILITY) || Number(segment.no_speech_prob ?? 0) > 0.6)) return { reason: "AUDIO_UNCLEAR" };
    return { text };
  } catch {
    await settle("FAILED");
    return { reason: "TRANSCRIPTION_FAILED" };
  }
}

export type ResponsePorts = {
  bucket: R2Bucket;
  humanOwned(): Promise<boolean>;
  formReady(): Promise<boolean>;
  sendText(body: string, language: ResponseLanguage, key: string, withForm: boolean): Promise<boolean>;
  sendAudio(audio: { body: ArrayBuffer; mimeType: "audio/ogg"; filename: string }, language: ResponseLanguage, key: string): Promise<boolean>;
  sendForm(language: ResponseLanguage, key: string): Promise<boolean>;
};
export type ResponseInput = { inboundId: string; waId: string; state: string; language?: ResponseLanguage; text?: string; download?: () => Promise<ArrayBuffer> };
/** ANSWERED: nothing more may be sent for this message. PASS: the existing reply continues unchanged. */
export type ResponseOutcome = "ANSWERED" | "PASS" | "STAFF_OWNS_CHAT";

export async function answerFromBank(env: ResponseBankEnv, db: D1Database, input: ResponseInput, ports: ResponsePorts, now = new Date()): Promise<ResponseOutcome> {
  const where = questionStage(input.state, input.text);
  if (!where || where.stage === "AFTER_ORDER" && env.RESPONSE_BANK_AFTER_ORDER !== "true") return "PASS";
  const inboundHash = await sha256(input.inboundId), voice = input.text === undefined;
  const earlier = await db.prepare("SELECT status FROM response_turns WHERE inbound_hash=?").bind(inboundHash).first<{ status: string }>();
  if (earlier) return earlier.status === "REVIEW" ? "PASS" : "ANSWERED";
  const bank = await loadActiveBank(db);
  if (!bank.some((intent) => voice ? intent.parts.UR_VOICE ?? intent.parts.EN_VOICE : intent.parts.UR_TEXT ?? intent.parts.EN_TEXT)) return "PASS";

  const at = now.toISOString(), id = crypto.randomUUID();
  const record = async (row: { text?: string; language?: ResponseLanguage; intent?: ActiveIntent; part?: ResponsePart; version?: number; status: "CLAIMED" | "REVIEW"; reason?: string; key?: string }): Promise<boolean> =>
    Number((await db.prepare(`INSERT OR IGNORE INTO response_turns(id,inbound_hash,wa_id,input_kind,stage,language,input_text,intent_id,rules_version,response_part,response_version,status,reason,outbound_key,review_state,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, inboundHash, input.waId, voice ? "VOICE" : "TEXT", where.stage, row.language ?? null, row.text?.slice(0, 2000) ?? null, row.intent?.id ?? null, row.intent?.rulesVersion ?? null, row.part ?? null, row.version ?? null, row.status, row.reason ?? null, row.key ?? null, row.status === "REVIEW" ? "OPEN" : null, at, at).run()).meta?.changes ?? 0) > 0;

  let text = input.text;
  if (text === undefined) {
    const heard = await transcribe(env, db, { inboundHash, waId: input.waId, download: input.download! }, now);
    if ("elsewhere" in heard) return "ANSWERED";
    if ("reason" in heard) {
      if (heard.reason !== "TRANSCRIPTION_OFF") await record({ status: "REVIEW", reason: heard.reason });
      return "PASS";
    }
    text = heard.text;
  }
  const { prices, honoured } = await responsePrices(db, input.waId);
  const match = matchResponse(text, bank, { chatLanguage: input.language, stage: where.stage, offer: honoured ? "HONOURED_AD" : "STANDARD", detailStep: where.detailStep });
  if (!match.matched) {
    // A greeting or an "ok" is not a question; details the customer typed are not kept here.
    if (voice || !["TRIVIAL", "HAS_DETAILS"].includes(match.reason)) await record({ text: match.reason === "HAS_DETAILS" ? undefined : text, language: match.language, status: "REVIEW", reason: match.candidates.length ? `${match.reason}: ${match.candidates.join(", ")}` : match.reason });
    return "PASS";
  }
  const intent = bank.find((item) => item.id === match.intentId)!, language = match.language;
  const part = `${language === "ur" ? "UR" : "EN"}_${voice ? "VOICE" : "TEXT"}` as ResponsePart, variant = intent.parts[part];
  const review = async (reason: string): Promise<"PASS"> => { await record({ text, language, intent, part, version: variant?.version, status: "REVIEW", reason }); return "PASS"; };
  if (!variant) return review("NO_ACTIVE_VARIANT");
  const repeated = await db.prepare("SELECT 1 AS yes FROM response_turns WHERE wa_id=? AND intent_id=? AND status IN ('SENT','PARTIAL','CLAIMED','UNKNOWN') AND created_at>? LIMIT 1").bind(input.waId, intent.id, new Date(now.getTime() - REPEAT_MS).toISOString()).first();
  if (repeated) return review("ASKED_AGAIN");

  const withForm = intent.rules.action === "ORDER_FORM" && where.stage === "BEFORE_ORDER";
  let body: string | undefined, audio: { body: ArrayBuffer; mimeType: "audio/ogg"; filename: string } | undefined;
  if (voice) {
    const content = variant.content as VoiceContent;
    if (!spokenPricesHold(content.prices, prices)) return review("RECORDED_PRICE_OUTDATED");
    const stored = await (await ports.bucket.get(content.key).catch(() => null))?.arrayBuffer();
    if (!stored || await sha256(stored) !== content.sha256) return review("RECORDING_UNAVAILABLE");
    audio = { body: stored, mimeType: "audio/ogg", filename: "answer.ogg" };
  } else {
    body = renderResponseText((variant.content as TextContent).text, prices);
    if (!body) return review("PRICE_UNAVAILABLE");
  }
  if (withForm && !await ports.formReady()) return review("ORDER_FORM_UNAVAILABLE");
  const free = await evaluateStoredFreeWhatsAppOutbound(db, input.waId, language, now);
  const window = free.eligible && free.basis === "FEP", spare = async (messages: number) => window || allowanceSpare(db, input.waId, now, messages);
  // The approved words point to the button, so a recording is not sent when its button could not follow.
  // A typed question at a step is followed by that step's own message.
  if (!await spare(voice && withForm || !voice && where.stage === "ORDERING" ? 2 : 1)) return review("FREE_RESERVE_REACHED");
  if (await ports.humanOwned()) { await review("STAFF_TAKEOVER"); return "STAFF_OWNS_CHAT"; }

  const key = `response_bank:${inboundHash}`;
  if (!await record({ text, language, intent, part, version: variant.version, status: "CLAIMED", key })) return "ANSWERED";
  const answered = audio ? await ports.sendAudio(audio, language, key) : await ports.sendText(body!, language, key, withForm);
  const formSent = audio && withForm && answered ? await ports.sendForm(language, `${key}:form`) : true;
  let status = answered ? formSent ? "SENT" : "PARTIAL" : "NOT_SENT", reason: string | null = answered ? formSent ? null : "FORM_NOT_SENT" : null;
  if (!answered) {
    const outbound = await db.prepare("SELECT status,last_error FROM outbound_messages WHERE idempotency_key=?").bind(key).first<{ status: string; last_error: string | null }>();
    reason = outbound?.last_error ?? "NOT_SENT";
    if (outbound?.status === "UNKNOWN_ACCEPTANCE") status = "UNKNOWN";
  }
  await db.prepare("UPDATE response_turns SET status=?,reason=?,review_state=?,updated_at=? WHERE id=?").bind(status, reason, !answered || intent.rules.action === "STAFF_REVIEW" ? "OPEN" : null, new Date().toISOString(), id).run();
  return "ANSWERED";
}

/** Closes sends cut off by a restart as unknown (never sent again) and clears customers' words after the retention period. */
export async function maintainResponseBank(db: D1Database, now: Date): Promise<void> {
  await db.prepare("UPDATE response_turns SET status='UNKNOWN',reason='INTERRUPTED_NOT_RESENT',review_state='OPEN',updated_at=? WHERE status='CLAIMED' AND created_at<? AND created_at>?")
    .bind(now.toISOString(), new Date(now.getTime() - 5 * 60_000).toISOString(), new Date(now.getTime() - DAY_MS).toISOString()).run();
  if (now.getUTCMinutes() === 0) await db.prepare("UPDATE response_turns SET input_text=NULL WHERE created_at<? AND input_text IS NOT NULL").bind(new Date(now.getTime() - INPUT_TEXT_DAYS * DAY_MS).toISOString()).run();
}
