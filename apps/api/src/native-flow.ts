// GFS-FLOW-002. The native WhatsApp Flow: screens, server-side drafts, server-calculated prices and the one-time order.
// The client never sends a price, and one Flow token creates at most one order. Screen ids and payload names are those of
// design/flow001 (GFS-FLOW-001A). Payment instructions and the COD confirmation are sent by the caller.
import { resolveProvinceFromDetails } from "../../../packages/core/src/province-buttons.js";
import { formatPkr, FlowSubmission, honouredFertilizerPrice, isScheduledCodFee, OrderCooldownError, persistFlowSubmission, quoteOrder, type MetaFlowPayload, type OrderIntentPersistence, type PaymentMethod } from "@gfs/core";
import { FERTILIZER_IMAGE, OFFER_IMAGES } from "./native-flow-assets.js";
import { SCREEN_LABELS } from "./native-flow-labels.js";
import { codFallbackDisclosure, type CodFallbackDisclosure } from "./order-intent-fallback.js";
import { ORDER_INTENT_VERSION } from "./order-intent.js";

export type Locale = "en" | "ur";
export const NATIVE_FLOW_OFFERS = { VEG5: "FREE_5_PACK_VEGETABLE_SEEDS", FLOWER5: "FREE_5_PACK_FLOWER_SEEDS", MIXED10: "MIXED_10_PACK_SEEDS" } as const;
type Offer = keyof typeof NATIVE_FLOW_OFFERS;
export const NATIVE_FLOW_DRAFT_HOURS = 24;

export type NativeFlowCod = { feePkr: number; revision: string; collectionPolicyHash: string | null; remittancePolicyHash: string | null };
export type NativeFlowConfig = { cod?: NativeFlowCod; methods: ReadonlyArray<PaymentMethod>; codFallbackActive: boolean };

/** Off unless switched on. Each WhatsApp account has its own published Flow per language. */
export type NativeFlowSettings = { mode: "OFF" | "TESTER_ONLY" | "PUBLIC"; video?: "OFF" | "TESTER_ONLY" | "PUBLIC"; buttons?: "OFF" | "TESTER_ONLY" | "PUBLIC"; tester?: string; ids: Record<"PRIMARY" | "COEX", Partial<Record<Locale | "both", string>>> };
export function nativeFlowSettings(env: { NATIVE_FLOW_ENABLED?: string; NATIVE_FLOW_ID_EN?: string; NATIVE_FLOW_ID_UR?: string; NATIVE_FLOW_COEX_ID_EN?: string; NATIVE_FLOW_COEX_ID_UR?: string; NATIVE_FLOW_ID_BI?: string; NATIVE_FLOW_COEX_ID_BI?: string; VIDEO_WELCOME_ENABLED?: string; WELCOME_BUTTONS_ENABLED?: string; COD_TESTER_WA_ID?: string }): NativeFlowSettings {
  return {
    video: env.VIDEO_WELCOME_ENABLED === "true" ? "PUBLIC" : env.VIDEO_WELCOME_ENABLED === "TESTER_ONLY" ? "TESTER_ONLY" : "OFF",
    mode: env.NATIVE_FLOW_ENABLED === "true" ? "PUBLIC" : env.NATIVE_FLOW_ENABLED === "TESTER_ONLY" ? "TESTER_ONLY" : "OFF",
    buttons: env.WELCOME_BUTTONS_ENABLED === "true" ? "PUBLIC" : env.WELCOME_BUTTONS_ENABLED === "TESTER_ONLY" ? "TESTER_ONLY" : "OFF",
    tester: env.COD_TESTER_WA_ID,
    ids: { PRIMARY: { en: env.NATIVE_FLOW_ID_EN, ur: env.NATIVE_FLOW_ID_UR, both: env.NATIVE_FLOW_ID_BI }, COEX: { en: env.NATIVE_FLOW_COEX_ID_EN, ur: env.NATIVE_FLOW_COEX_ID_UR, both: env.NATIVE_FLOW_COEX_ID_BI } }
  };
}
export function nativeFlowAdmits(settings: NativeFlowSettings, waId: string): boolean {
  if (settings.mode === "PUBLIC") return true;
  const digits = (value: string | undefined) => String(value ?? "").replace(/\D/g, "");
  return settings.mode === "TESTER_ONLY" && digits(settings.tester) !== "" && digits(settings.tester) === digits(waId);
}

export type NativeFlowDraft = {
  channel: "PRIMARY" | "COEX";
  /** Sent as the one bilingual invitation: the form opens on the language screen. */
  bilingual?: boolean;
  offer?: Offer; fertilizer?: boolean; province?: string;
  details?: { fullName: string; contactNumber: string; deliveryAddress: string; nearbyPlace: string; city: string };
  payment?: "ADVANCE" | "COD"; method?: PaymentMethod; quoted?: number;
  intentId?: string; orderNumber?: string; advanceTotal?: number;
  /** The city the customer was asked to check against the chosen province; sending it again keeps both as typed. */
  cityChecked?: string;
  codQuote?: { baseAmountPkr: number; feePkr: number; totalPkr: number; policyRevision: string; collectionPolicyHash: string | null; remittancePolicyHash: string | null };
  disclosure?: CodFallbackDisclosure;
};
export type NativeFlowDraftRow = { token_hash: string; wa_id: string; locale: Locale; state: string; order_id: string | null; completed_at: string | null; expires_at: string };

const VEGETABLES = { en: "Lettuce, Spinach, Carrot, Radish, Cherry Radish, Turnip, Cauliflower, Cabbage, Broccoli, Peas, Fenugreek, Coriander, Onion, Tomato, Chili, and Shimla Chili", ur: "سلاد پتا، پالک، گاجر، مولی، سلاد مولی، شلجم، پھول گوبھی، بند گوبھی، بروکلی، مٹر، میتھی، دھنیا، پیاز، ٹماٹر، ہری مرچ اور شملہ مرچ" };
export const FLOWERS: ReadonlyArray<readonly [string, string]> = [["Zinnia", "زینیا"], ["Cosmos", "کاسموس"], ["Morning Glory", "مارننگ گلوری"], ["Portulaca", "پورٹولاکا"], ["Vinca", "ونکا"], ["Yellow Celosia", "پیلا سیلوشیا"], ["Phlox", "فلاکس"], ["Hollyhock", "ہولی ہاک"], ["Gaillardia", "گیلارڈیا"], ["Gazania", "گزانیا"], ["Wild Pansy", "وائلڈ پینزی"], ["Nigella", "نائجیلا"], ["Marigold", "گیندا"], ["Sunflower", "سورج مکھی"]];
const PROVINCE_UR: Record<string, string> = { "Punjab": "پنجاب", "Sindh": "سندھ", "KPK": "خیبر پختونخوا", "Islamabad": "اسلام آباد", "AJK": "آزاد کشمیر", "Gilgit Baltistan": "گلگت بلتستان", "Balochistan": "بلوچستان" };
// Shown at the foot of every screen (owner, 2026-12-29).
const SHOP: Record<Locale, string> = { en: "Garden Shop · WhatsApp 03124093162", ur: "Garden Shop · واٹس ایپ 03124093162" };
// Heading of a free offer in the list; the order summary keeps OFFER_TEXT, which already states the price.
const FREE_TITLE: Record<Locale, Partial<Record<Offer, string>>> = { en: { VEG5: "5 Free Vegetable Packs", FLOWER5: "5 Free Flower Packs" }, ur: { VEG5: "5 فری سبزی پیکٹ", FLOWER5: "5 فری پھول پیکٹ" } };
const OFFER_TEXT: Record<Locale, Record<Offer, readonly [string, string]>> = {
  en: { VEG5: ["5 Vegetable Seed Packs", "Seasonal. See list below."], FLOWER5: ["5 Flower Seed Packs", "Seasonal. See list below."], MIXED10: ["10 Mixed Packs (5+5)", "5 vegetable + 5 flower."] },
  ur: { VEG5: ["سبزی کے بیج: 5 پیکٹ", "موسمی۔ فہرست نیچے ہے۔"], FLOWER5: ["پھولوں کے بیج: 5 پیکٹ", "موسمی۔ فہرست نیچے ہے۔"], MIXED10: ["مکس 10 پیکٹ (5+5)", "5 سبزی + 5 پھول۔"] }
};
const METHOD_TITLE: Record<Locale, Partial<Record<PaymentMethod, string>>> = { en: { JAZZCASH: "JazzCash", EASYPAISA: "Easypaisa", BANK_TRANSFER: "Bank Transfer" }, ur: { JAZZCASH: "جاز کیش", EASYPAISA: "ایزی پیسہ", BANK_TRANSFER: "بینک ٹرانسفر" } };
const FIELD_ERROR: Record<Locale, Record<string, string>> = {
  en: { fullName: "Please enter your full name.", deliveryAddress: "Please enter the complete address.", nearbyPlace: "Please enter a nearby famous place.", city: "Please enter your city.", contactNumber: "Enter a mobile number like 03XXXXXXXXX." },
  ur: { fullName: "اپنا پورا نام لکھیں۔", deliveryAddress: "مکمل پتہ لکھیں۔", nearbyPlace: "قریبی مشہور جگہ لکھیں۔", city: "اپنا شہر لکھیں۔", contactNumber: "موبائل نمبر 03XXXXXXXXX کی طرح لکھیں۔" }
};

// Flow JSON has no alignment property: the direction mark of the language leads every displayed line, so Urdu is shown
// right to left and right aligned, English left to right.
function directed(locale: Locale, value: unknown, key = ""): unknown {
  if (typeof value === "string") {
    if (/^(id|image|name|order_number|payload|offer|fertilizer|province|payment|method)$/.test(key) || value === "" || value === "-") return value;
    const mark = locale === "ur" ? "\u200F" : "\u200E";
    return value.split("\n").map((line) => `${mark}${line}`).join("\n");
  }
  if (Array.isArray(value)) return value.map((item) => directed(locale, item, key));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, directed(locale, item, name)]));
  return value;
}

// One tap on an option moves to the next step (NavigationList).
function navItem(field: string, id: string, title: string, description = "", metadata = "", image = "") {
  return { id, "main-content": { title, ...(description ? { description } : {}), ...(metadata ? { metadata } : {}) }, ...(image ? { start: { image } } : {}), "on-click-action": { name: "data_exchange", payload: { [field]: id } } };
}

export function nativeFlowEntryMessage(locale: Locale): { body: string; cta: string } {
  return directed(locale, locale === "ur"
    ? { body: "اپنے بیج منتخب کریں اور یہیں آرڈر کریں۔ سبزی یا پھول کے 5 پیکٹ فری، مکس 10 پیکٹ 250 روپے۔", cta: "آرڈر کریں" }
    : { body: "Choose your seeds and order here. 5 vegetable or 5 flower seed packs are free; 10 mixed packs are Rs.250.", cta: "Order now" }) as { body: string; cta: string };
}

/**
 * The single invitation to a customer whose language is not yet known (owner, GFS-SMART-WELCOME-001). After an ad the
 * Meta greeting has already introduced the offer, so only the order button is explained. Prices are shown in the Flow.
 */
export function nativeFlowWelcomeMessage(fromAd: boolean, video = false): { body: string; cta: string } {
  const lines = (mark: string, text: string[]) => text.map((line) => mark + line).join("\n");
  const body = fromAd
    ? `${lines("\u200E", ["Tap below to place your order."])}\n${lines("\u200F", ["آرڈر کرنے کے لیے نیچے بٹن دبائیں۔"])}`
    : `${lines("\u200E", ["🌱 Welcome to Garden Shop!", "Select your seeds and place your order. Delivery charges apply."])}\n\n${lines("\u200F", ["🌱 گارڈن شاپ میں خوش آمدید!", "اپنے پسندیدہ بیج منتخب کریں اور آرڈر کریں۔ ڈیلیوری چارجز لاگو ہوں گے۔"])}`;
  // Under the video, say plainly which button to press: WhatsApp's own button cannot be styled or animated.
  const pointer = `${lines("\u200F", ["*👇 آرڈر کرنے کے لیے نیچے بٹن دبائیں 👇*"])}\n${lines("\u200E", ["*👇 Press the Order Now button below 👇*"])}`;
  return { body: video ? `${body}\n\n${pointer}` : body, cta: "Order Now | آرڈر کریں" };
}

/**
 * GFS-WELCOME-LOCK-001: the owner-approved welcome and its three buttons. The wording is locked; change it only on the
 * owner's instruction. It states amounts, so it is sent only while videoPricesMatch holds.
 */
export const WELCOME_LOCK = {
  body: ["\u200E🌱 Welcome to Get Free Seeds!", "\u200Fسبزیوں یا پھولوں کے 5 پیکٹ بیج مفت", "\u200Fڈیلیوری: 250 روپے سے", "\u200Fاختیاری کھاد: 350 روپے", "\u200F👇 آرڈر کرنے کے لیے بٹن دبائیں"].join("\n\n"),
  buttons: [{ id: "WELCOME_ORDER_EN", title: "Order Now" }, { id: "WELCOME_ORDER_UR", title: "آرڈر کریں" }, { id: "WELCOME_GUIDE", title: "آرڈر کیسے کریں؟" }]
};
export type WelcomeButtonId = "WELCOME_ORDER_EN" | "WELCOME_ORDER_UR" | "WELCOME_GUIDE" | "VOICE_HOWTO_UR" | "VOICE_HOWTO_EN";

export function welcomeButtonsAdmit(settings: NativeFlowSettings, waId: string): boolean {
  return Boolean(settings.buttons) && settings.buttons !== "OFF" && nativeFlowAdmits({ ...settings, mode: settings.buttons! }, waId);
}

/** The one message that carries the order form after a welcome button tap. */
export function welcomeTapMessage(id: WelcomeButtonId, videoShown: boolean): { locale: Locale; body: string; cta: string } {
  if (id === "WELCOME_ORDER_EN") return { locale: "en", body: "\u200ETap below to place your order.", cta: "Order Now" };
  // The voice reminder's two how-to buttons (GFS-COEX-VOICE-PILOT-001) use these wordings; the welcome carries neither.
  if (id === "VOICE_HOWTO_EN") return { locale: "en", body: videoShown ? "\u200EWatch the video above, then tap below to place your order." : "\u200EWatch the video, then tap below to place your order.", cta: "Order Now" };
  if (id === "WELCOME_ORDER_UR") return { locale: "ur", body: "\u200Fآرڈر کرنے کے لیے نیچے بٹن دبائیں۔", cta: "آرڈر کریں" };
  return { locale: "ur", body: videoShown ? "\u200Fاوپر دی گئی ویڈیو دیکھیں، پھر آرڈر کے لیے نیچے بٹن دبائیں۔" : "\u200Fویڈیو دیکھیں، پھر آرڈر کے لیے نیچے بٹن دبائیں۔", cta: "آرڈر کریں" };
}

/** GFS-WA-VIDEO-ASSISTED-ORDERING-001. Off unless switched on; the tester mode admits the registered tester only. */
export function videoWelcomeAdmits(settings: NativeFlowSettings, waId: string): boolean {
  return Boolean(settings.video) && settings.video !== "OFF" && nativeFlowAdmits({ ...settings, mode: settings.video! }, waId);
}

/** The amounts the guide video speaks and shows. A changed tariff stops the video until it is replaced. */
export const VIDEO_PRICES = { mixedPkr: 250, fertilizerPkr: 350, codFeePkr: 100, punjabPkr: 250, balochistanPkr: 350, otherPkr: 300 } as const;

export async function videoPricesMatch(db: D1Database): Promise<boolean> {
  try {
    const products = new Map(((await db.prepare("SELECT code,price_pkr FROM products WHERE enabled=1 AND code IN ('FREE_5_PACK_VEGETABLE_SEEDS','FREE_5_PACK_FLOWER_SEEDS','MIXED_10_PACK_SEEDS','MICRO_NUTRIENTS_FERTILIZER')").all<{ code: string; price_pkr: number }>()).results ?? []).map((row) => [row.code, Number(row.price_pkr)]));
    const fertilizer = products.get("MICRO_NUTRIENTS_FERTILIZER");
    const codFee = await db.prepare("SELECT fee_pkr FROM cod_configuration WHERE id='default' AND enabled=1").first<{ fee_pkr: number }>();
    const rates = (await db.prepare("SELECT province,delivery_fee_pkr FROM province_delivery_rates WHERE enabled=1").all<{ province: string; delivery_fee_pkr: number }>()).results ?? [];
    return products.get("FREE_5_PACK_VEGETABLE_SEEDS") === 0 && products.get("FREE_5_PACK_FLOWER_SEEDS") === 0 && products.get("MIXED_10_PACK_SEEDS") === VIDEO_PRICES.mixedPkr
      && fertilizer === VIDEO_PRICES.fertilizerPkr && Number(codFee?.fee_pkr) === VIDEO_PRICES.codFeePkr && rates.length > 0
      && rates.every((rate) => Number(rate.delivery_fee_pkr) === (/punjab/i.test(rate.province) ? VIDEO_PRICES.punjabPkr : /baloch/i.test(rate.province) ? VIDEO_PRICES.balochistanPkr : VIDEO_PRICES.otherPkr));
  } catch {
    return false;
  }
}

/** The approved guide video, held in private storage and checked before use. */
export const WELCOME_VIDEO = { key: "welcome/order-guide-25ec40637696.mp4", sha256: "25ec4063769604d767b431ed26a395da02d45589034246fa6f57631c0c303330" };

export async function welcomeVideo(bucket: R2Bucket, video = WELCOME_VIDEO): Promise<{ body: ArrayBuffer; mimeType: "video/mp4"; filename: string } | undefined> {
  try {
    const body = await (await bucket.get(video.key))?.arrayBuffer();
    if (!body) return undefined;
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", body))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return digest === video.sha256 ? { body, mimeType: "video/mp4", filename: "order-guide.mp4" } : undefined;
  } catch {
    return undefined;
  }
}

/** True only for a referral from an ad recorded in the last day; the webhook stores nothing else, so unknown is direct. */
export function openedByAd(evidence: unknown, now = Date.now()): boolean {
  const at = Date.parse((evidence as { openingResponse?: { referralAt?: string } } | undefined)?.openingResponse?.referralAt ?? "");
  return now - at < 24 * 60 * 60 * 1000;
}

/** Owner-supplied welcome artwork (design/welcome/invitation.jpg), held in private storage and checked before use. */
export const WELCOME_ART = { key: "welcome/invitation-d5d6e735911d.jpg", sha256: "d5d6e735911d9bc99d7945e0a8e26e0a41d896b76b8311ebbcc3845fec3c763e" };

/** A missing or altered file means a text-only welcome, never a blocked one. */
export async function welcomeArt(bucket: R2Bucket, art = WELCOME_ART): Promise<{ body: ArrayBuffer; mimeType: "image/jpeg"; filename: string } | undefined> {
  try {
    const body = await (await bucket.get(art.key))?.arrayBuffer();
    if (!body) return undefined;
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", body))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return digest === art.sha256 ? { body, mimeType: "image/jpeg", filename: "welcome.jpg" } : undefined;
  } catch {
    return undefined;
  }
}

export async function nativeFlowTokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The Flow is offered only once every offer it shows can be sold: the extra products appear with the V2 price schedule. */
export async function nativeFlowCatalogReady(db: D1Database): Promise<boolean> {
  try {
    const row = await db.prepare("SELECT COUNT(*) AS count FROM products WHERE enabled=1 AND code IN (?,?,?)").bind(...Object.values(NATIVE_FLOW_OFFERS)).first<{ count: number }>();
    const table = await db.prepare("SELECT 1 AS yes FROM sqlite_master WHERE type='table' AND name='whatsapp_flow_drafts'").first();
    return Number(row?.count ?? 0) === 3 && Boolean(table);
  } catch {
    return false;
  }
}

/** A random, unguessable token; only its hash is stored. */
export async function createNativeFlowDraft(db: D1Database, waId: string, locale: Locale, channel: "PRIMARY" | "COEX" = "PRIMARY", now = new Date(), bilingual = false): Promise<string> {
  const token = `nf1.${[...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  await db.prepare("INSERT INTO whatsapp_flow_drafts(token_hash,wa_id,locale,state,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?,?)")
    .bind(await nativeFlowTokenHash(token), waId, locale, JSON.stringify({ channel, ...(bilingual ? { bilingual } : {}) }), now.toISOString(), now.toISOString(), new Date(now.getTime() + NATIVE_FLOW_DRAFT_HOURS * 3_600_000).toISOString()).run();
  return token;
}

export async function readNativeFlowDraft(db: D1Database, tokenHash: string): Promise<NativeFlowDraftRow | null> {
  return db.prepare("SELECT token_hash,wa_id,locale,state,order_id,completed_at,expires_at FROM whatsapp_flow_drafts WHERE token_hash=?").bind(tokenHash).first<NativeFlowDraftRow>();
}

export type NativeFlowResult = { response: MetaFlowPayload; tokenHash?: string; orderCreated?: boolean };
export type NativeFlowHooks = {
  /** Whether this customer may enter the 30-minute order workflow that the Flow's orders use. */
  admitted(waId: string): boolean;
  /** Puts the chat on the number the Flow was sent from before the order is recorded. */
  beforeOrder?(waId: string, channel: "PRIMARY" | "COEX"): Promise<void>;
};

export async function handleNativeFlowRequest(db: D1Database, payload: MetaFlowPayload, config: (locale: Locale) => Promise<NativeFlowConfig>, hooks: NativeFlowHooks, now = new Date()): Promise<NativeFlowResult> {
  const version = typeof payload.version === "string" ? payload.version : "3.0";
  const reply = (body: Record<string, unknown>) => ({ response: { version, ...body } as MetaFlowPayload });
  const action = String(payload.action ?? "");
  if (action.toLowerCase() === "ping") return reply({ data: { status: "active" } });
  const input = payload.data && typeof payload.data === "object" ? payload.data as Record<string, unknown> : {};
  if (input.error !== undefined) return reply({ data: { acknowledged: true } });
  const token = typeof payload.flow_token === "string" ? payload.flow_token : "";
  const tokenHash = token ? await nativeFlowTokenHash(token) : "";
  const row = tokenHash ? await readNativeFlowDraft(db, tokenHash) : null;
  if (!row || (!row.order_id && row.expires_at <= now.toISOString()) || !hooks.admitted(row.wa_id)) return reply({ data: { error: "FLOW_TOKEN_INVALID", error_message: "This order form has expired. Send START to continue. / یہ فارم ختم ہو گیا ہے۔ START بھیجیں۔" } });

  const action0 = action.toUpperCase();
  const screenNow = String(payload.screen ?? "").toUpperCase();
  const stored = JSON.parse(row.state) as NativeFlowDraft;
  if (stored.bilingual && !row.order_id) {
    const chosen = screenNow === "LANGUAGE" && action0 === "DATA_EXCHANGE" && (input.language === "en" || input.language === "ur") ? input.language : null;
    if (chosen) {
      await db.prepare("UPDATE whatsapp_flow_drafts SET locale=?,updated_at=? WHERE token_hash=? AND order_id IS NULL").bind(chosen, now.toISOString(), tokenHash).run();
      row.locale = chosen;
    } else if (action0 === "INIT" || screenNow === "LANGUAGE") {
      const choice = (id: Locale, title: string) => navItem("language", id, title);
      const items = [choice("ur", "\u200Fاردو"), choice("en", "\u200EEnglish")];
      return { ...reply({ screen: "LANGUAGE", data: { items: row.locale === "en" ? items.reverse() : items } }), tokenHash };
    }
  }

  const locale = row.locale;
  const T = (en: string, ur: string) => locale === "ur" ? ur : en;
  const m = (amount: number) => formatPkr(locale, amount);
  const prov = (name: string) => T(name, PROVINCE_UR[name] ?? name);
  let draft = JSON.parse(row.state) as NativeFlowDraft;
  const cfg = await config(locale);
  const show = (screen: string, data: Record<string, unknown>, error?: string): NativeFlowResult => {
    const shown = directed(locale, error ? { ...data, error_message: error } : data) as Record<string, unknown>;
    // The bilingual Flow has no fixed text of its own: each screen's texts travel with its data.
    return { ...reply({ screen, data: draft.bilingual ? { ...SCREEN_LABELS[screen]?.[locale], ...shown } : shown }), tokenHash };
  };
  const save = () => db.prepare("UPDATE whatsapp_flow_drafts SET state=?,updated_at=? WHERE token_hash=? AND order_id IS NULL").bind(JSON.stringify(draft), now.toISOString(), tokenHash).run();

  const rates = async () => (await db.prepare("SELECT province,delivery_fee_pkr FROM province_delivery_rates WHERE enabled=1 ORDER BY delivery_fee_pkr,CASE province WHEN 'Punjab' THEN 0 ELSE 1 END,province").all<{ province: string; delivery_fee_pkr: number }>()).results ?? [];
  const seedPrices = async () => new Map(((await db.prepare("SELECT code,price_pkr FROM products WHERE enabled=1 AND code IN (?,?,?)").bind(...Object.values(NATIVE_FLOW_OFFERS)).all<{ code: string; price_pkr: number }>()).results ?? []).map((item) => [item.code, Number(item.price_pkr)]));
  const fertilizerPrice = async () => honouredFertilizerPrice(db, row.wa_id, Number((await db.prepare("SELECT price_pkr FROM products WHERE code='MICRO_NUTRIENTS_FERTILIZER' AND enabled=1").first<{ price_pkr: number }>())?.price_pkr ?? NaN));
  const quote = async () => quoteOrder(db, { productCode: NATIVE_FLOW_OFFERS[draft.offer!], province: draft.province!, fertilizerSelected: draft.fertilizer === true }, { waId: row.wa_id });
  const codAllowed = Boolean(cfg.cod && isScheduledCodFee(cfg.cod.feePkr));
  const fee = codAllowed ? cfg.cod!.feePkr : 0;
  const note = (codTotal: number) => T(`⚠️ If payment is not made within 30 minutes, your order will be dispatched on Cash on Delivery with an additional ${m(fee)} cash collection fee. Total COD amount: ${m(codTotal)}.`,
    `⚠️ اگر 30 منٹ کے اندر ایڈوانس ادائیگی نہ کی گئی تو آپ کا آرڈر ڈلیوری پر ادائیگی پر بھیج دیا جائے گا، جس میں ${m(fee)} اضافی کیش کلیکشن فیس شامل ہوگی۔ ڈلیوری پر کل ادائیگی: ${m(codTotal)}۔`);
  const fallbackActive = () => cfg.codFallbackActive && codAllowed;
  const methodTitle = (method: PaymentMethod) => METHOD_TITLE[locale][method] ?? method;

  const build: Record<string, () => Promise<Record<string, unknown>>> = {
    OFFER: async () => {
      const prices = await seedPrices();
      const flowers = FLOWERS.map((item) => item[locale === "ur" ? 1 : 0]).join(locale === "ur" ? "، " : ", ");
      const offer = (id: Offer) => {
        const price = prices.get(NATIVE_FLOW_OFFERS[id]) ?? 0;
        return navItem("offer", id, OFFER_TEXT[locale][id][0], price ? T(`Seeds Rs.${price}`, `بیج ${price} روپے`) : T("5 Packs Free", "5 پیکٹ فری"), OFFER_TEXT[locale][id][1], OFFER_IMAGES[locale][id]);
      };
      return {
        offers: (Object.keys(NATIVE_FLOW_OFFERS) as Offer[]).map((id) => {
          const price = prices.get(NATIVE_FLOW_OFFERS[id]) ?? 0;
          return { id, title: (!price && FREE_TITLE[locale][id]) || OFFER_TEXT[locale][id][0], description: OFFER_TEXT[locale][id][1], ...(price ? { metadata: T(`Seeds Rs.${price}`, `بیج ${price} روپے`) } : {}), image: OFFER_IMAGES[locale][id] };
        }),
        vegetable_list: T(`Subject to availability: ${VEGETABLES.en}.`, `دستیابی کے مطابق: ${VEGETABLES.ur}۔`),
        flower_list: T(`Subject to availability: ${flowers}.`, `دستیابی کے مطابق: ${flowers}۔`)
      };
    },
    FERTILIZER: async () => {
      const price = await fertilizerPrice();
      return {
        image: FERTILIZER_IMAGE,
        text: T(`For bigger fruits & vegetables, and more vibrant flowers, use our Micronutrients Fertilizer!\n\n✅ ${m(price)}\n✅ Bigger fruits & veggies\n✅ Better taste\n✅ More flowers 🌸`,
          `بڑے پھل اور سبزیاں، اور زیادہ پھول پانے کے لیے ہمارا مائیکرو نیوٹرینٹس فرٹیلائزر استعمال کریں۔\n\n✅ صرف ${m(price)}\n✅ بڑے پھل اور سبزیاں\n✅ بہتر ذائقہ\n✅ زیادہ پھول 🌸`),
        usage: T("How to use:\nSpray: mix 2–3 grams in 1–2 litres of water and spray every 15 days.\nFlooding: mix 3–4 grams in 20 litres of water and flood the plants.", "استعمال کا طریقہ:\nاسپرے: 2 سے 3 گرام 1 سے 2 لیٹر پانی میں ملا کر ہر 15 دن بعد اسپرے کریں۔\nپانی کے ساتھ: 3 سے 4 گرام 20 لیٹر پانی میں ملا کر پودوں کو پانی دیں۔"),
        options: [
          { id: "yes", title: T("Add fertilizer", "فرٹیلائزر شامل کریں"), description: m(price) },
          { id: "no", title: T("Continue with seeds only", "صرف بیج کے ساتھ جاری رکھیں"), description: T(`${m(0)} extra`, `${m(0)} اضافی`) }
        ]
      };
    },
    PROVINCE: async () => ({ label: T("Select your province", "اپنا صوبہ منتخب کریں"), description: T("The delivery fee depends on the province.", "ڈلیوری فیس صوبے کے مطابق ہے۔"), items: (await rates()).map((item) => navItem("province", item.province, prov(item.province), "", T("Delivery ", "ڈلیوری ") + m(Number(item.delivery_fee_pkr)))) }),
    DETAILS: async () => ({}),
    PAYMENT: async () => {
      const total = (await quote()).totalPayablePkr;
      const items = [];
      const saving = codAllowed ? T(` Save ${m(fee)}.`, ` ${m(fee)} بچائیں۔`) : "";
      // Only the methods that are switched on are named.
      const names = cfg.methods.map(methodTitle);
      const listed = names.length > 1 ? `${names.slice(0, -1).join(T(", ", "، "))}${T(" or ", " یا ")}${names.at(-1)}` : names[0];
      if (cfg.methods.length) items.push(navItem("payment", "ADVANCE", T("Advance: ", "ایڈوانس ادائیگی: ") + m(total), "", T(`Pay by ${listed} in advance.`, `${listed} سے ایڈوانس ادا کریں۔`) + saving));
      if (codAllowed) items.push(navItem("payment", "COD", T("Cash on Delivery: ", "ڈلیوری پر ادائیگی: ") + m(total + fee), "", T(`Includes ${m(fee)} cash collection fee. Pay Cash on Delivery.`, `${m(fee)} کیش کلیکشن فیس شامل ہے۔ ڈلیوری پر ادائیگی کریں۔`)));
      return { label: T("How will you pay?", "ادائیگی کیسے کریں گے؟"), description: T("Choose one.", "ایک انتخاب کریں۔"), items };
    },
    METHOD: async () => {
      const total = (await quote()).totalPayablePkr;
      return { label: T("Advance amount: ", "ایڈوانس ادائیگی: ") + m(total), description: fallbackActive() ? note(total + fee) : T("Choose your payment method.", "ادائیگی کا طریقہ منتخب کریں۔"), items: cfg.methods.map((method) => navItem("method", method, methodTitle(method))) };
    },
    SUMMARY: async () => {
      const current = await quote();
      const cod = draft.payment === "COD";
      const total = current.totalPayablePkr + (cod ? fee : 0);
      draft.quoted = total;
      await save();
      const seed = current.items.find((item) => item.type === "PRODUCT")?.lineTotalPkr ?? 0;
      const fertilizer = current.items.find((item) => item.type === "FERTILIZER")?.lineTotalPkr ?? 0;
      const lines = [`${OFFER_TEXT[locale][draft.offer!][0]} — ${seed ? m(seed) : T("FREE", "فری")}`, `${T("Micronutrients Fertilizer", "مائیکرو نیوٹرینٹس فرٹیلائزر")} — ${fertilizer ? m(fertilizer) : T("not added", "شامل نہیں")}`, `${T("Delivery", "ڈلیوری")} (${prov(current.province)}) — ${m(current.deliveryFeePkr)}`];
      if (cod) lines.push(`${T("COD collection fee", "کیش کلیکشن فیس")} — ${m(fee)}`);
      const details = draft.details!;
      return {
        lines: lines.join("\n"),
        total: T("Total: ", "کل رقم: ") + m(total),
        pay: cod ? T("Cash on Delivery — pay the courier or postman.", "ڈلیوری پر ادائیگی — پارسل ملنے پر۔") : T("Advance by ", "ایڈوانس ادائیگی: ") + methodTitle(draft.method!),
        deliver_to: [details.fullName, details.contactNumber, details.deliveryAddress, details.nearbyPlace, `${details.city}, ${prov(current.province)}`].join("\n"),
        cta: cod ? T(`Confirm COD ${m(total)}`, `تصدیق ڈلیوری پر ادائیگی ${m(total)}`) : T(`Confirm order ${m(total)}`, `آرڈر تصدیق ${m(total)}`)
      };
    },
    RESULT: async () => {
      const cod = draft.payment === "COD", amount = draft.quoted!;
      return {
        heading: cod ? T("Order confirmed", "آرڈر کنفرم ہو گیا") : T("Order placed — payment due", "آرڈر درج — ادائیگی باقی"),
        reference: T("Order: ", "آرڈر: ") + draft.orderNumber,
        instructions: cod
          ? T(`Keep ${m(amount)} in cash. Pay Cash on Delivery.`, `${m(amount)} نقد تیار رکھیں۔ ڈلیوری پر ادائیگی کریں۔`)
          : T(`Pay ${m(amount)} by ${methodTitle(draft.method!)}. Account details and QR arrive in this chat. Then send a photo of your payment receipt here. Your order is not marked paid until we verify it.`,
            `${methodTitle(draft.method!)} سے ${m(amount)} ادا کریں۔ اکاؤنٹ کی تفصیل اور QR اسی چیٹ میں آئیں گے۔ پھر ادائیگی کی رسید کی تصویر یہاں بھیجیں۔ تصدیق تک آرڈر ادا شدہ نہیں ہوگا۔`),
        order_number: draft.orderNumber
      };
    }
  };
  const view = async (screen: string, error?: string) => show(screen, await build[screen]!(), error);

  const here = String(payload.screen ?? "").toUpperCase();
  // The confirm tap closes the form; the confirmation or payment instructions arrive in the chat.
  const done = (): NativeFlowResult => ({ ...reply({ screen: "SUCCESS", data: { extension_message_response: { params: { flow_token: token } } } }), tokenHash, orderCreated: true });
  // One token creates at most one order: a repeated confirm only closes the form; reopening it shows the stored result.
  if (row.order_id) return action0 === "DATA_EXCHANGE" && here === "SUMMARY" ? done() : { ...await view("RESULT"), orderCreated: true };
  if (action === "INIT" || here === "LANGUAGE") return view("OFFER");
  const prerequisites: Record<string, Array<keyof NativeFlowDraft>> = { FERTILIZER: ["offer"], PROVINCE: ["offer", "fertilizer"], DETAILS: ["offer", "fertilizer", "province"], PAYMENT: ["offer", "fertilizer", "province", "details"], METHOD: ["offer", "fertilizer", "province", "details", "payment"], SUMMARY: ["offer", "fertilizer", "province", "details", "payment"] };
  if ((prerequisites[here] ?? []).some((key) => draft[key] === undefined)) return view("OFFER", T("Please start again.", "دوبارہ شروع کریں۔"));
  if (action === "BACK") return view(build[here] && here !== "RESULT" ? here : "OFFER");
  const choose = T("Please choose an option.", "ایک انتخاب کریں۔");

  if (here === "OFFER") {
    if (!Object.hasOwn(NATIVE_FLOW_OFFERS, String(input.offer))) return view("OFFER", choose);
    draft.offer = input.offer as Offer; await save(); return view("FERTILIZER");
  }
  if (here === "FERTILIZER") {
    if (input.fertilizer !== "yes" && input.fertilizer !== "no") return view("FERTILIZER", choose);
    draft.fertilizer = input.fertilizer === "yes"; await save(); return view("PROVINCE");
  }
  if (here === "PROVINCE") {
    const chosen = (await rates()).find((item) => item.province === input.province);
    if (!chosen) return view("PROVINCE", choose);
    draft.province = chosen.province; await save(); return view("DETAILS");
  }
  if (here === "DETAILS") {
    const text = (key: string) => String(input[key] ?? "").trim();
    const values = { fullName: text("fullName"), contactNumber: text("contactNumber").replace("-", ""), deliveryAddress: text("deliveryAddress"), nearbyPlace: text("nearbyPlace"), city: text("city") };
    const checked = FlowSubmission.safeParse(values);
    if (!checked.success) return view("DETAILS", FIELD_ERROR[locale][String(checked.error.issues[0]?.path[0])] ?? choose);
    // A city known to be in another province is questioned once. Nothing the customer typed is changed.
    const elsewhere = resolveProvinceFromDetails((await rates()).map((item) => item.province), { city: values.city });
    if (elsewhere && elsewhere !== draft.province && draft.cityChecked !== values.city) {
      draft.cityChecked = values.city; await save();
      return view("DETAILS", T(`${values.city} is in ${elsewhere}, but you chose ${draft.province}. Go back to change the province, or tap Continue again if your address is correct.`,
        `${values.city} ${prov(elsewhere)} میں ہے، لیکن آپ نے ${prov(draft.province!)} منتخب کیا ہے۔ صوبہ بدلنے کے لیے واپس جائیں، یا پتہ درست ہے تو دوبارہ جاری رکھیں۔`));
    }
    draft.details = values; await save(); return view("PAYMENT");
  }
  if (here === "PAYMENT") {
    if (input.payment !== "ADVANCE" && input.payment !== "COD" || input.payment === "COD" && !codAllowed || input.payment === "ADVANCE" && !cfg.methods.length) return view("PAYMENT", choose);
    draft.payment = input.payment; delete draft.method; await save();
    return view(input.payment === "COD" ? "SUMMARY" : "METHOD");
  }
  if (here === "METHOD") {
    if (draft.payment !== "ADVANCE" || !cfg.methods.includes(input.method as PaymentMethod)) return view("METHOD", T("That method is not available.", "یہ طریقہ دستیاب نہیں۔"));
    draft.method = input.method as PaymentMethod;
    // The method tap on the screen carrying the note is the only authorization for the COD fallback (GFS-CHECKOUT-CONTENT-FREEZE-001).
    delete draft.disclosure;
    if (fallbackActive()) { const total = (await quote()).totalPayablePkr; draft.disclosure = await codFallbackDisclosure(note(total + fee), locale, total, total + fee, fee); }
    await save(); return view("SUMMARY");
  }
  if (here !== "SUMMARY") return view("OFFER");

  if (draft.payment === "ADVANCE" && !cfg.methods.includes(draft.method!)) return view("METHOD", choose);
  if (draft.payment === "COD" && !codAllowed) return view("PAYMENT", choose);
  const current = await quote();
  const total = current.totalPayablePkr + (draft.payment === "COD" ? fee : 0);
  // A price or tariff changed since the summary was shown: show the new total, create nothing.
  if (total !== draft.quoted) return view("SUMMARY", T("The price was updated. Please check the new total.", "قیمت تبدیل ہوئی ہے۔ نئی رقم دیکھیں۔"));
  if (draft.disclosure && (draft.disclosure.advanceTotalPkr !== current.totalPayablePkr || draft.disclosure.codFeePkr !== fee)) return view("METHOD", T("The price was updated. Please choose the method again.", "قیمت تبدیل ہوئی ہے۔ طریقہ دوبارہ منتخب کریں۔"));
  const conversation = await db.prepare("SELECT id FROM whatsapp_conversations WHERE wa_id=?").bind(row.wa_id).first<{ id: string }>();
  if (!conversation) return view("SUMMARY", T("Please send START and try again.", "START بھیج کر دوبارہ کوشش کریں۔"));
  await hooks.beforeOrder?.(row.wa_id, draft.channel);
  draft.intentId ??= crypto.randomUUID();
  draft.advanceTotal = current.totalPayablePkr;
  draft.codQuote = codAllowed ? { baseAmountPkr: current.totalPayablePkr, feePkr: fee, totalPkr: current.totalPayablePkr + fee, policyRevision: cfg.cod!.revision, collectionPolicyHash: cfg.cod!.collectionPolicyHash, remittancePolicyHash: cfg.cod!.remittancePolicyHash } : undefined;
  await save();
  const orderIntent: OrderIntentPersistence = { intentId: draft.intentId, conversationId: conversation.id, version: ORDER_INTENT_VERSION, locale,
    ...(draft.codQuote ? { codFeePkr: fee, codTotalPkr: draft.codQuote.totalPkr, codPolicyRevision: draft.codQuote.policyRevision, collectionPolicyHash: draft.codQuote.collectionPolicyHash, remittancePolicyHash: draft.codQuote.remittancePolicyHash } : {}) };
  let orderId: string;
  try {
    const result = await persistFlowSubmission(db, { ...draft.details!, productCode: NATIVE_FLOW_OFFERS[draft.offer!], province: draft.province!, fertilizerSelected: draft.fertilizer === true }, undefined, `FLOW2:${tokenHash}`, row.wa_id, orderIntent);
    orderId = result.orderId; draft.orderNumber = result.orderNumber;
  } catch (error) {
    if (!(error instanceof OrderCooldownError)) throw error;
    return view("SUMMARY", T("A recent order already exists for this household. Send START to check it.", "اس گھرانے کا ایک حالیہ آرڈر موجود ہے۔ معلوم کرنے کے لیے START بھیجیں۔"));
  }
  // The customer's address is on the order now; the draft keeps only what the confirmation needs.
  draft = { channel: draft.channel, bilingual: draft.bilingual, payment: draft.payment, method: draft.method, quoted: draft.quoted, intentId: draft.intentId, orderNumber: draft.orderNumber, advanceTotal: draft.advanceTotal, codQuote: draft.codQuote, disclosure: draft.disclosure };
  await db.prepare("UPDATE whatsapp_flow_drafts SET state=?,order_id=?,updated_at=? WHERE token_hash=?").bind(JSON.stringify(draft), orderId, now.toISOString(), tokenHash).run();
  return done();
}
