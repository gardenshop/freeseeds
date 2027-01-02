// GFS-INTELLIGENT-RESPONSE-LOCK-001. Pure matching of a customer's words to an approved intent: no AI, no guess. Anything
// unknown, conflicting, negated or weak is returned as a reason for staff review. Nothing here can change an order.
export type ResponseLanguage = "ur" | "en";
export type ResponseStage = "BEFORE_ORDER" | "ORDERING" | "PAYMENT" | "AFTER_ORDER";
export type ResponseOffer = "STANDARD" | "HONOURED_AD";
export type ResponseAction = "NONE" | "ORDER_FORM" | "STAFF_REVIEW";
export const RESPONSE_STAGES: readonly ResponseStage[] = ["BEFORE_ORDER", "ORDERING", "PAYMENT", "AFTER_ORDER"];
export const RESPONSE_OFFERS: readonly ResponseOffer[] = ["STANDARD", "HONOURED_AD"];
export const RESPONSE_ACTIONS: readonly ResponseAction[] = ["NONE", "ORDER_FORM", "STAFF_REVIEW"];

export type ResponseRules = {
  keywords: string[];
  synonyms: string[];
  exclusions: string[];
  languages: ResponseLanguage[];
  stages: ResponseStage[];
  offers: ResponseOffer[];
  action: ResponseAction;
  priority: number;
};
export type MatchableIntent = { id: string; rules: ResponseRules };
export type MatchReason = "TRIVIAL" | "NO_MATCH" | "CONFLICT" | "NEGATED" | "LOW_CONFIDENCE" | "HAS_DETAILS";
export type MatchResult = { matched: true; intentId: string; phrase: string; language: ResponseLanguage } | { matched: false; reason: MatchReason; language: ResponseLanguage; candidates: string[] };

/** An intent this many points higher answers a message that also touches another topic; otherwise staff decide. */
export const PRIORITY_MARGIN = 10;
const MAX_TOKENS = 25;

const LETTERS: Record<string, string> = { "ي": "ی", "ى": "ی", "ئ": "ی", "ك": "ک", "ه": "ہ", "ة": "ہ", "ۃ": "ہ", "ھ": "ہ", "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ؤ": "و", "ں": "ن", "ۂ": "ہ", "ۓ": "ے" };

/** Lower-case words with Urdu letter forms, digits, marks and punctuation made uniform. */
export function normalizeMessage(text: string): string {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/./gu, (char) => LETTERS[char] ?? char)
    .replace(/['’`]/g, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
}

/** Roman Urdu has no fixed spelling, so common variants (kaise, kaisay, kesy) are brought to one form on both sides. */
export function foldRoman(token: string): string {
  if (!/^[a-z]+$/.test(token)) return token;
  return token.replace(/ph/g, "f").replace(/w/g, "v").replace(/q/g, "k").replace(/a[iy]|e[iy]/g, "e").replace(/ee/g, "i").replace(/oo/g, "u").replace(/(.)\1+/g, "$1").replace(/[iy]$/, "e");
}
const tokensOf = (text: string) => normalizeMessage(text).split(" ").filter(Boolean).map(foldRoman);
const folded = (words: string) => new Set(words.split(/\s+/).map((word) => tokensOf(word)[0]!).filter(Boolean));

const NEGATIONS = folded("nahi nahin nahe nai nhi nhe nei mat not dont doesnt didnt cannot cant never no نہیں نہی مت");
/** "na" is also a friendly tag at the end of a sentence, so it negates only in the middle of one. */
const SOFT_NEGATIONS = folded("na نہ نا");
const TRIVIAL = folded("hi hello helo hey salam slam assalam asalam aslam assalamualaikum asslamualaikum aoa alaikum alikum walaikum wasalam o ok okay okey acha achha theek thik thek hai he ji jee g han haan haa yes no nahi thanks thank you shukria shukriya jazakallah bhai sir madam plz please dear good morning evening bro السلام علیکم اسلام سلام وعلیکم جی ہاں ہان نہیں اچھا ٹھیک ہے شکریہ بھائی اوکے پلیز");
const ROMAN_URDU = folded("hai hain hen kya kia ka ki ke ko kaise kese kitna kitne kitni karna karein karen kar krna krne nahi mujhe muje mera meri chahiye chaiye chahye kab kahan kon konsa kaun se say aur ya bhi wala wali raha rahi milega milenge milta bhej bhejo batao bata bataen btao hoga hogi kiven kivain kinna kinne kinni asan aap ap tusi sanu menu mainu kithe kadon samajh smjh paisa paise beej mangwana mangwane dain dein lena lene hy h");
/** Words that could be read as consent. They can never be a keyword. */
const CONSENT = folded("yes ok okay confirm confirmed han haan haa ji jee done agree theek thik order kardo kardein sahi ہاں جی ٹھیک کنفرم تصدیق منظور اوکے");

/** The language to answer in. Roman Urdu is Urdu. */
export function detectResponseLanguage(text: string): ResponseLanguage {
  if (/[\u0600-\u06ff]/.test(text)) return "ur";
  return tokensOf(text).some((token) => ROMAN_URDU.has(token)) ? "ur" : "en";
}

type Span = { start: number; end: number; used: number[]; size: number; phrase: string };

/** The phrase's words in order, with at most two other words between them. */
function findPhrase(tokens: string[], phrase: string): Span | undefined {
  const words = tokensOf(phrase);
  if (!words.length) return undefined;
  for (let start = 0; start < tokens.length; start += 1) {
    if (tokens[start] !== words[0]) continue;
    const used = [start];
    for (let i = start + 1; i < tokens.length && used.length < words.length && i - start < words.length + 2; i += 1) if (tokens[i] === words[used.length]) used.push(i);
    if (used.length === words.length) return { start, end: used.at(-1)!, used, size: words.length, phrase };
  }
  return undefined;
}

export type MatchContext = { stage: ResponseStage; offer: ResponseOffer; /** A step that waits for typed details: one word is never enough there. */ detailStep?: boolean; /** The language chosen in the chat, used when one or two Latin words leave it open ("price?"). */ chatLanguage?: ResponseLanguage };

export function matchResponse(text: string, intents: readonly MatchableIntent[], context: MatchContext): MatchResult {
  const tokens = tokensOf(text), language = tokens.length <= 2 && context.chatLanguage ? /[\u0600-\u06ff]/.test(text) ? "ur" : context.chatLanguage : detectResponseLanguage(text);
  const none = (reason: MatchReason, candidates: string[] = []): MatchResult => ({ matched: false, reason, language, candidates });
  if (!tokens.length || tokens.every((token) => TRIVIAL.has(token))) return none("TRIVIAL");
  // A number this long is a phone number, a payment reference or an address, never a question.
  if (tokens.filter((token) => /^\d+$/.test(token)).join("").length >= 7) return none("HAS_DETAILS");
  const found: Array<{ intent: MatchableIntent; span: Span }> = [];
  for (const intent of intents) {
    const rules = intent.rules;
    if (!rules.stages.includes(context.stage) || !rules.offers.includes(context.offer) || !rules.languages.includes(language)) continue;
    if (rules.exclusions.some((phrase) => findPhrase(tokens, phrase))) continue;
    let best: Span | undefined;
    for (const phrase of [...rules.keywords, ...rules.synonyms]) {
      const span = findPhrase(tokens, phrase);
      if (span && (!best || span.size > best.size)) best = span;
    }
    if (best) found.push({ intent, span: best });
  }
  if (!found.length) return none("NO_MATCH");
  // "I don't understand" is a phrase of its own; only a "not" that belongs to no phrase turns a request around.
  const owned = new Set(found.flatMap(({ span }) => span.used));
  const negated = (span: Span) => tokens.some((token, index) => !owned.has(index) && (NEGATIONS.has(token) || SOFT_NEGATIONS.has(token) && index < tokens.length - 1)
    && (index > span.start && index <= span.end + 2 || index < span.start && index >= span.start - 2));
  const standing = found.filter(({ span }) => !negated(span));
  if (!standing.length) return none("NEGATED", found.map(({ intent }) => intent.id));
  if (standing.length < found.length) return none("CONFLICT", found.map(({ intent }) => intent.id));
  const overlaps = (a: Span, b: Span) => a.used.some((index) => b.used.includes(index));
  // Of two readings of the same words the longer one holds.
  const readings = standing.filter((item) => !standing.some((other) => other !== item && overlaps(item.span, other.span) && other.span.size > item.span.size));
  const highest = Math.max(...readings.map(({ intent }) => intent.rules.priority));
  const contenders = readings.filter(({ intent }) => highest - intent.rules.priority < PRIORITY_MARGIN);
  const phrases = contenders.filter(({ span }) => span.size > 1);
  const pool = phrases.length ? phrases : contenders;
  if (pool.length > 1) return none("CONFLICT", pool.map(({ intent }) => intent.id));
  const winner = pool[0]!;
  if (tokens.length > MAX_TOKENS || winner.span.size === 1 && (tokens.length > 6 || context.detailStep)) return none("LOW_CONFIDENCE", [winner.intent.id]);
  return { matched: true, intentId: winner.intent.id, phrase: winner.span.phrase, language };
}

const list = (value: unknown, max: number): string[] | undefined => {
  if (!Array.isArray(value) || value.length > max) return undefined;
  const items = value.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean);
  return items.every((item) => item.length <= 80) ? [...new Set(items)] : undefined;
};
const subset = <T extends string>(value: unknown, allowed: readonly T[]): T[] | undefined => Array.isArray(value) && value.length > 0 && value.every((item) => (allowed as readonly unknown[]).includes(item)) ? [...new Set(value as T[])] : undefined;

/** Checks rules before they are saved and again before they are used. Returns the reason they are refused. */
export function parseResponseRules(value: unknown): { rules: ResponseRules } | { error: string } {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const keywords = list(input.keywords, 80), synonyms = list(input.synonyms, 200), exclusions = list(input.exclusions, 80);
  if (!keywords?.length || !synonyms || !exclusions) return { error: "KEYWORDS_INVALID" };
  const languages = subset(input.languages, ["ur", "en"] as const), stages = subset(input.stages, RESPONSE_STAGES), offers = subset(input.offers, RESPONSE_OFFERS);
  if (!languages || !stages || !offers) return { error: "APPLICABILITY_INVALID" };
  if (!RESPONSE_ACTIONS.includes(input.action as ResponseAction)) return { error: "ACTION_INVALID" };
  const priority = Number(input.priority);
  if (!Number.isInteger(priority) || priority < 0 || priority > 100) return { error: "PRIORITY_INVALID" };
  for (const phrase of [...keywords, ...synonyms]) {
    const words = tokensOf(phrase);
    if (!words.length || words.every((word) => CONSENT.has(word) || TRIVIAL.has(word) || NEGATIONS.has(word) || /^\d+$/.test(word) || word.length < 2)) return { error: `KEYWORD_TOO_AMBIGUOUS: ${phrase}` };
  }
  return { rules: { keywords, synonyms, exclusions, languages, stages, offers, action: input.action as ResponseAction, priority } };
}

export const RESPONSE_PLACEHOLDERS = ["deliveryPunjab", "deliveryOther", "deliveryBalochistan", "codFee", "fertilizerPrice", "mixedPrice"] as const;
export type ResponsePlaceholder = typeof RESPONSE_PLACEHOLDERS[number];
export type ResponsePrices = Partial<Record<ResponsePlaceholder, number>>;

/** Fills live amounts into an approved text. A missing amount means the text is not sent. */
export function renderResponseText(text: string, prices: ResponsePrices): string | undefined {
  let complete = true;
  const body = text.replace(/\{([A-Za-z]+)\}/g, (_, name: string) => {
    const value = (RESPONSE_PLACEHOLDERS as readonly string[]).includes(name) ? prices[name as ResponsePlaceholder] : undefined;
    if (value === undefined || !Number.isSafeInteger(value) || value < 0) complete = false;
    return String(value);
  });
  return complete ? body : undefined;
}

/** A recording that speaks amounts is used only while every one of them is still true for this customer. */
export function spokenPricesHold(spoken: ResponsePrices | undefined, prices: ResponsePrices): boolean {
  return Object.entries(spoken ?? {}).every(([name, value]) => prices[name as ResponsePlaceholder] === value);
}

export function responseTextProblem(text: unknown, language: ResponseLanguage): string | undefined {
  if (typeof text !== "string" || !text.trim()) return "TEXT_REQUIRED";
  if (text.length > 1000) return "TEXT_TOO_LONG";
  for (const [, name] of text.matchAll(/\{([^}]*)\}/g)) if (!(RESPONSE_PLACEHOLDERS as readonly string[]).includes(name!)) return `UNKNOWN_PLACEHOLDER: ${name}`;
  if (/https?:|www\./i.test(text)) return "LINKS_NOT_ALLOWED";
  const urdu = /[\u0600-\u06ff]/.test(text);
  if (language === "ur" ? !urdu : urdu) return "WRONG_LANGUAGE";
  if (language === "ur" && /[٠-٩۰-۹]/.test(text)) return "USE_STANDARD_DIGITS";
  return undefined;
}

export type ResponsePart = "RULES" | "UR_TEXT" | "EN_TEXT" | "UR_VOICE" | "EN_VOICE";
export const RESPONSE_PARTS: readonly ResponsePart[] = ["RULES", "UR_TEXT", "EN_TEXT", "UR_VOICE", "EN_VOICE"];
export type TextContent = { text: string };
export type VoiceContent = { key: string; sha256: string; durationMs: number; script: string; prices?: ResponsePrices };
