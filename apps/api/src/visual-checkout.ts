// GFS-VISUAL-CHECKOUT-001 (owner-approved designs, Task118): server-rendered graphic headers for OFFER, ORDER SUMMARY and
// PAYMENT OPTIONS. The card is only the picture sent as the header of a real interactive message; the message body, the
// native buttons and every action ID are unchanged, so the accessible text (including the COD consent terms that are
// hashed into a fallback authorization) is exactly what it was. The artwork never shows chat chrome, simulated buttons or
// the highlighted fallback paragraph. Any failure returns undefined and the caller sends the approved text/buttons.
import { measureRun, renderSvgPng } from "./label-render";

export type VisualLocale = "en" | "ur";
export type VisualMethod = "JAZZCASH" | "EASYPAISA" | "BANK_TRANSFER";
export type OfferCard = { screen: "OFFER"; locale: VisualLocale; startingDeliveryFeePkr: number; methods: VisualMethod[] };
export type SummaryCard = { screen: "SUMMARY"; locale: VisualLocale; freePacks: number; extras: Array<{ name: string; amountPkr: number }>; deliveryFeePkr: number; totalPkr: number };
export type PaymentCard = { screen: "PAYMENT"; locale: VisualLocale; advancePkr: number; codPkr: number; codFeePkr: number };
export type CheckoutCard = OfferCard | SummaryCard | PaymentCard;

const W = 800, MARGIN = 28;
const ARABIC = /[؀-ۿ]/;
const COLOR = { green: "#1b7a34", dark: "#0f5a26", pale: "#e8f5e1", cream: "#fff3c4", yellow: "#ffe14d", red: "#b3141a", ink: "#1d2b1f", white: "#ffffff", line: "#bfdcb8" };
const METHOD_NAME: Record<VisualMethod, Record<VisualLocale, string>> = {
  JAZZCASH: { en: "JazzCash", ur: "جاز کیش" }, EASYPAISA: { en: "Easypaisa", ur: "ایزی پیسہ" }, BANK_TRANSFER: { en: "Bank Transfer", ur: "بینک ٹرانسفر" }
};

const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** English shows Rs.250; Urdu shows 250 روپے (GFS-URDU-CURRENCY-001). The number and the word are separate runs. */
const money = (locale: VisualLocale, amount: number): Seg[] => locale === "ur" ? [{ t: String(amount), latin: true }, { t: "روپے" }] : [{ t: `Rs.${amount}`, latin: true }];

type Seg = { t: string; latin?: boolean; fill?: string; size?: number; bold?: boolean };
const familyOf = (seg: Seg): "Noto Sans" | "Noto Naskh Arabic" => (seg.latin || (!ARABIC.test(seg.t) && /[A-Za-z0-9]/.test(seg.t)) ? "Noto Sans" : "Noto Naskh Arabic");

/** One line of single-script runs placed by measured width: logical order runs left to right (English) or right to left (Urdu). */
function line(locale: VisualLocale, segs: Seg[], y: number, o: { size: number; bold?: boolean; fill?: string; x0?: number; x1?: number; align?: "center" | "edge" }): string {
  const x0 = o.x0 ?? MARGIN, x1 = o.x1 ?? W - MARGIN, gap = o.size * 0.3;
  const runs = segs.map((seg) => {
    const size = seg.size ?? o.size, bold = seg.bold ?? o.bold ?? false, family = familyOf(seg);
    return { seg, size, bold, family, w: measureRun(seg.t, size, bold, family) };
  });
  const natural = runs.reduce((sum, run, index) => sum + run.w + (index ? gap : 0), 0);
  // A line that is too wide for its box shrinks to fit instead of overflowing the artwork.
  const fit = Math.min(1, (x1 - x0) / natural);
  if (fit < 1) for (const run of runs) { run.size = Math.floor(run.size * fit * 100) / 100; run.w *= fit; }
  const total = natural * fit - (fit < 1 ? gap * (1 - fit) * (runs.length - 1) : 0);
  const rtl = locale === "ur";
  let cursor = (o.align ?? "center") === "center" ? (rtl ? (x0 + x1) / 2 + total / 2 : (x0 + x1) / 2 - total / 2) : rtl ? x1 : x0;
  return runs.map((run) => {
    const x = rtl ? cursor : cursor;
    const out = `<text x="${x.toFixed(1)}" y="${y}" font-size="${run.size}" text-anchor="${rtl ? "end" : "start"}" font-family="${run.family}" direction="${run.family === "Noto Sans" ? "ltr" : "rtl"}"${run.bold ? ' font-weight="700"' : ""} fill="${run.seg.fill ?? o.fill ?? COLOR.ink}">${escapeXml(run.seg.t)}</text>`;
    cursor += rtl ? -(run.w + gap) : run.w + gap;
    return out;
  }).join("");
}
const rect = (x: number, y: number, w: number, h: number, fill: string, r = 22, stroke?: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="3"` : ""}/>`;
const wrap = (height: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}"><rect width="${W}" height="${height}" fill="${COLOR.white}"/>${body}</svg>`;
const seeds = (x: number, y: number) => ["#c8873a", "#d9a05b", "#c8873a"].map((fill, index) => `<g transform="translate(${x + index * 34},${y - index * 6}) rotate(${index * 6 - 6})">${rect(0, 0, 58, 78, fill, 8)}<ellipse cx="29" cy="40" rx="17" ry="20" fill="${["#c0392b", "#3d9a4a", "#e6812b"][index]}"/></g>`).join("");
const tick = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${COLOR.green}"/><path d="M${cx - r * 0.45} ${cy} l${r * 0.3} ${r * 0.35} l${r * 0.6} ${-r * 0.7}" fill="none" stroke="#fff" stroke-width="${r * 0.22}" stroke-linecap="round" stroke-linejoin="round"/>`;
const truck = (x: number, y: number) => `<rect x="${x}" y="${y}" width="52" height="34" rx="5" fill="#f2a516"/><rect x="${x + 52}" y="${y + 10}" width="22" height="24" rx="4" fill="#e08e0b"/><circle cx="${x + 14}" cy="${y + 38}" r="8" fill="#333"/><circle cx="${x + 60}" cy="${y + 38}" r="8" fill="#333"/>`;

const VEGETABLES = { en: "lettuce, spinach, carrot, radish, turnip, cauliflower, cabbage, broccoli, peas, fenugreek, coriander, onion, tomato, chilli", ur: "سلاد پتا، پالک، گاجر، مولی، شلجم، پھول گوبھی، بند گوبھی، بروکلی، متر، میتھی، دھنیا، پیاز، ٹماٹر، مرچ" };

function offerSvg(card: OfferCard): string {
  const { locale: l } = card, ur = l === "ur";
  const T = ur ? { head: "بہترین سبزیوں کے بیج گھر بیٹھے حاصل کریں!", banner: ["موسمی سبزیوں کے بیج کے", "5 مفت پیکٹس!"], deliv: "ڈیلیوری فیس صرف:", noExtra: "ایڈوانس پیمنٹ پر بھی کوئی اضافی ڈیلیوری فیس نہیں ہے۔", easy: "ایڈوانس پیمنٹ کے آسان طریقے:", incl: "بیج کے پیکٹس میں شامل سبزیاں، اسٹاک کے مطابق:", cta: "یہ فائدہ مند آفر حاصل کرنے کے لیے ابھی اپنا آرڈر جاری رکھیں!" }
    : { head: "Get quality vegetable seeds at home!", banner: ["5 FREE packs of", "seasonal vegetable seeds!"], deliv: "Delivery fee from just", noExtra: "No extra delivery fee on Advance payment either.", easy: "Easy Advance payment options:", incl: "Packs include (subject to current stock):", cta: "Continue your order now to claim this offer!" };
  let y = 56, body = line(l, [{ t: T.head }], y, { size: 33, bold: true });
  body += rect(MARGIN, 84, W - 2 * MARGIN, 150, COLOR.dark, 34) + seeds(ur ? 60 : W - 190, 110);
  const textX0 = ur ? 250 : MARGIN + 20, textX1 = ur ? W - MARGIN - 20 : W - 220;
  body += line(l, [{ t: T.banner[0], fill: COLOR.white }], 140, { size: 30, bold: true, x0: textX0, x1: textX1 });
  body += line(l, [{ t: T.banner[1], fill: COLOR.yellow, size: 48 }], 204, { size: 48, bold: true, x0: textX0, x1: textX1 });
  body += rect(MARGIN, 252, W - 2 * MARGIN, 82, COLOR.pale, 24) + truck(ur ? MARGIN + 24 : W - MARGIN - 100, 274);
  body += line(l, [{ t: T.deliv, size: 32 }, ...money(l, card.startingDeliveryFeePkr).map((seg) => ({ ...seg, size: 44, fill: COLOR.red, bold: true }))], 308, { size: 32, bold: true, x0: ur ? MARGIN + 110 : MARGIN + 20, x1: ur ? W - MARGIN - 20 : W - MARGIN - 110 });
  body += rect(MARGIN, 348, W - 2 * MARGIN, 70, COLOR.cream, 24) + tick(ur ? W - MARGIN - 50 : MARGIN + 50, 383, 22);
  body += line(l, [{ t: T.noExtra }], 392, { size: 24, bold: true, x0: ur ? MARGIN + 20 : MARGIN + 90, x1: ur ? W - MARGIN - 90 : W - MARGIN - 20 });
  y = 432;
  if (card.methods.length) {
    body += rect(MARGIN, y, W - 2 * MARGIN, 112, COLOR.white, 24, COLOR.dark);
    body += line(l, [{ t: T.easy }], y + 40, { size: 26, bold: true, fill: COLOR.dark });
    const names = card.methods.map((method) => METHOD_NAME[method][l]);
    const slot = (W - 2 * MARGIN - 40) / names.length;
    names.forEach((name, index) => {
      const cx = MARGIN + 20 + slot * (index + 0.5);
      body += line(l, [{ t: name }], y + 88, { size: 30, bold: true, x0: cx - slot / 2, x1: cx + slot / 2 });
    });
    y += 128;
  }
  body += rect(MARGIN, y, W - 2 * MARGIN, 170, COLOR.pale, 24);
  body += line(l, [{ t: T.incl, fill: COLOR.dark }], y + 42, { size: 25, bold: true });
  const words = VEGETABLES[l].split(ur ? "، " : ", ");
  const rows: string[][] = [[]];
  for (const word of words) {
    const current = rows[rows.length - 1]!;
    const candidate = [...current, word].join(ur ? "، " : ", ");
    if (measureRun(candidate, 23, false, ur ? "Noto Naskh Arabic" : "Noto Sans") > W - 2 * MARGIN - 60 && current.length) rows.push([word]); else current.push(word);
  }
  rows.slice(0, 3).forEach((row, index) => { body += line(l, [{ t: row.join(ur ? "، " : ", ") + (index === rows.length - 1 ? "" : ur ? "،" : ",") }], y + 82 + index * 38, { size: 23, x0: MARGIN + 30, x1: W - MARGIN - 30 }); });
  y += 190;
  body += rect(MARGIN, y, W - 2 * MARGIN, 80, COLOR.pale, 24, COLOR.line) + line(l, [{ t: T.cta }], y + 50, { size: 25, bold: true, fill: COLOR.dark });
  return wrap(y + 96, body);
}

function summarySvg(card: SummaryCard): string {
  const { locale: l } = card, ur = l === "ur";
  const T = ur ? { title: "آرڈر کا خلاصہ", packs: [{ t: "مفت بیج پیکٹس" }, { t: String(card.freePacks), latin: true }, { t: "پیک" }] as Seg[], delivery: "ڈیلیوری فیس", total: "کل آرڈر:", confirm: "اپنے آرڈر کی تصدیق کریں۔" }
    : { title: "Order Summary", packs: [{ t: `FREE seed packs (${card.freePacks} packs)` }] as Seg[], delivery: "Delivery fee", total: "Order total:", confirm: "Please confirm your order." };
  let y = 20, body = rect(MARGIN + 40, y, W - 2 * MARGIN - 80, 92, COLOR.green, 46) + line(l, [{ t: T.title, fill: COLOR.white }], y + 62, { size: 44, bold: true });
  y += 116;
  // Row labels sit on the reading side and amounts on the opposite side.
  const entry = (label: string | Seg[], amount: Seg[] | null, fill: string) => {
    const labelSvg = line(l, typeof label === "string" ? [{ t: label }] : label, y + 58, { size: 30, bold: true, align: "edge", x0: MARGIN + 28, x1: W - MARGIN - 28 });
    // The amount is placed on the opposite edge by mirroring the alignment.
    const amountSvg = amount ? line(l === "ur" ? "en" : "ur", [...amount].reverse().map((seg) => ({ ...seg, fill: COLOR.red, bold: true, size: 36 })), y + 60, { size: 36, bold: true, align: "edge", x0: MARGIN + 28, x1: W - MARGIN - 28 }) : "";
    const out = rect(MARGIN, y, W - 2 * MARGIN, 92, fill, 24) + labelSvg + amountSvg;
    y += 106; return out;
  };
  body += entry(T.packs, [{ t: ur ? "مفت" : "FREE", fill: COLOR.green }], COLOR.pale);
  for (const extra of card.extras) body += entry(extra.name, money(l, extra.amountPkr), COLOR.pale);
  body += entry(T.delivery, money(l, card.deliveryFeePkr), COLOR.cream);
  y += 4;
  body += rect(MARGIN, y, W - 2 * MARGIN, 112, COLOR.dark, 30)
    + line(l, [{ t: T.total, fill: COLOR.white }], y + 72, { size: 38, bold: true, align: "edge", x0: MARGIN + 28, x1: W - MARGIN - 28 })
    + line(l === "ur" ? "en" : "ur", [...money(l, card.totalPkr)].reverse().map((seg) => ({ ...seg, fill: COLOR.yellow, bold: true, size: 50 })), y + 76, { size: 50, bold: true, align: "edge", x0: MARGIN + 28, x1: W - MARGIN - 28 });
  y += 132;
  body += rect(MARGIN, y, W - 2 * MARGIN, 70, COLOR.pale, 24) + line(l, [{ t: T.confirm }], y + 46, { size: 28, bold: true, fill: COLOR.dark });
  return wrap(y + 86, body);
}

function paymentSvg(card: PaymentCard): string {
  const { locale: l } = card, ur = l === "ur";
  const T = ur ? { title: ["آپ کے آرڈر کی تفصیلات", "تصدیق ہو گئی!"], choose: "اپنی ادائیگی کا طریقہ منتخب کریں:", rec: "تجویز کردہ اور آسان طریقہ", adv: "ایڈوانس ادائیگی", cod: "ڈلیوری پر ادائیگی", incl: ["اس میں", "کیش کلیکشن فیس شامل ہے۔"] }
    : { title: ["Your order details", "are confirmed!"], choose: "Choose your payment method:", rec: "Recommended and easy", adv: "Advance Payment", cod: "Cash on Delivery (COD)", incl: ["Includes a", "cash collection fee."] };
  let y = 20, body = rect(MARGIN, y, W - 2 * MARGIN, 150, COLOR.dark, 40) + tick(ur ? MARGIN + 80 : W - MARGIN - 80, y + 75, 44);
  body += line(l, [{ t: T.title[0], fill: COLOR.white }], y + 64, { size: 34, bold: true, x0: ur ? MARGIN + 150 : MARGIN + 20, x1: ur ? W - MARGIN - 20 : W - MARGIN - 150 });
  body += line(l, [{ t: T.title[1], fill: COLOR.yellow }], y + 116, { size: 44, bold: true, x0: ur ? MARGIN + 150 : MARGIN + 20, x1: ur ? W - MARGIN - 20 : W - MARGIN - 150 });
  y += 172;
  body += rect(MARGIN, y, W - 2 * MARGIN, 64, COLOR.cream, 24) + line(l, [{ t: T.choose }], y + 43, { size: 28, bold: true });
  y += 96;
  body += rect(MARGIN, y, W - 2 * MARGIN, 250, COLOR.green, 34, COLOR.dark) + rect(W / 2 - 190, y - 22, 380, 44, COLOR.yellow, 22) + line(l, [{ t: T.rec }], y + 8, { size: 24, bold: true, x0: W / 2 - 190, x1: W / 2 + 190 });
  body += line(l, [{ t: T.adv, fill: COLOR.white }], y + 92, { size: 46, bold: true });
  body += rect(W / 2 - 230, y + 116, 460, 92, COLOR.cream, 46) + line(l, money(l, card.advancePkr).map((seg) => ({ ...seg, fill: COLOR.red, bold: true, size: 62 })), y + 186, { size: 62, bold: true, x0: W / 2 - 230, x1: W / 2 + 230 });
  const saved = Math.max(0, card.codPkr - card.advancePkr);
  if (saved > 0) body += line(l, [{ t: ur ? "ایڈوانس پر" : "Pay", fill: COLOR.yellow }, ...money(l, saved).map((seg) => ({ ...seg, fill: COLOR.yellow })), { t: ur ? "کی بچت" : "less than COD", fill: COLOR.yellow }], y + 236, { size: 26, bold: true, x0: MARGIN + 20, x1: W - MARGIN - 20 });
  y += 276;
  body += rect(MARGIN, y, W - 2 * MARGIN, 220, COLOR.pale, 30) + truck(ur ? W - MARGIN - 110 : MARGIN + 36, y + 70);
  body += line(l, ur ? [{ t: T.cod }, { t: "COD", latin: true }] : [{ t: T.cod }], y + 56, { size: 34, bold: true, fill: COLOR.dark, x0: ur ? MARGIN + 20 : MARGIN + 150, x1: ur ? W - MARGIN - 150 : W - MARGIN - 20 });
  body += rect(ur ? MARGIN + 60 : MARGIN + 190, y + 74, W - 2 * MARGIN - 250, 70, COLOR.cream, 35) + line(l, money(l, card.codPkr).map((seg) => ({ ...seg, fill: COLOR.red, bold: true, size: 50 })), y + 127, { size: 50, bold: true, x0: ur ? MARGIN + 60 : MARGIN + 190, x1: ur ? W - MARGIN - 190 : W - MARGIN - 60 });
  body += line(l, [{ t: T.incl[0] }, ...money(l, card.codFeePkr).map((seg) => ({ ...seg, fill: COLOR.red, bold: true })), { t: T.incl[1] }], y + 190, { size: 25, bold: true, x0: MARGIN + 20, x1: W - MARGIN - 20 });
  y += 240;
  return wrap(y, body);
}

export function checkoutCardSvg(card: CheckoutCard): string {
  const numbers = card.screen === "OFFER" ? [card.startingDeliveryFeePkr] : card.screen === "SUMMARY" ? [card.freePacks, card.deliveryFeePkr, card.totalPkr, ...card.extras.map((extra) => extra.amountPkr)] : [card.advancePkr, card.codPkr, card.codFeePkr];
  // Fail closed: only whole, non-negative rupee amounts are ever drawn.
  if (numbers.some((value) => !Number.isInteger(value) || value < 0)) throw new Error("VISUAL_CARD_AMOUNT_INVALID");
  return card.screen === "OFFER" ? offerSvg(card) : card.screen === "SUMMARY" ? summarySvg(card) : paymentSvg(card);
}

export type RenderedCard = { png: Uint8Array; width: number; height: number; milliseconds: number };
const cache = new Map<string, RenderedCard>();

/** Renders one card (cached per exact content; the cards are small and few). Throws on any problem so callers fall back. */
export async function renderCheckoutCard(card: CheckoutCard): Promise<RenderedCard> {
  const key = JSON.stringify(card);
  const cached = cache.get(key);
  if (cached) return cached;
  const started = Date.now();
  const rendered = await renderSvgPng(checkoutCardSvg(card), W);
  // WhatsApp header images are limited to 5 MB; the cards are far smaller, and anything unexpected falls back.
  if (rendered.png.length > 1_500_000) throw new Error("VISUAL_CARD_TOO_LARGE");
  const result = { ...rendered, milliseconds: Date.now() - started };
  if (cache.size >= 64) cache.clear();
  cache.set(key, result);
  return result;
}

/** The header image for a message, or undefined (the caller keeps the approved text/buttons) on any failure. */
export async function checkoutHeaderImage(card: CheckoutCard): Promise<{ body: ArrayBuffer; mimeType: "image/png"; filename: string } | undefined> {
  try {
    const rendered = await renderCheckoutCard(card);
    return { body: rendered.png.slice().buffer as ArrayBuffer, mimeType: "image/png", filename: `${card.screen.toLowerCase()}-${card.locale}.png` };
  } catch {
    return undefined;
  }
}
