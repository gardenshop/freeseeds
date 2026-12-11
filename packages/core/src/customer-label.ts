// GFS-CUSTOMER-LABEL-001: the shipment picture sent to the customer on WhatsApp. It is not a parcel label.
// Only the fields below can appear. Money-order split, commission, internal references and other
// financial records are not accepted as input.
import { code128Svg } from "./code128";

export const CUSTOMER_LABEL_DESIGN = "GFS-CUSTOMER-LABEL-001";

export type CustomerLabel = {
  locale: "en" | "ur";
  orderNumber: string;
  receiverName: string;
  address: string;
  landmark?: string;
  city: string;
  province: string;
  contact: string;
  /** Amount to collect from the stored order quote; null for a prepaid order whose payment is verified. */
  collectPkr: number | null;
  tracking: string;
  sender: string;
  /** Task108: the number is a locally assigned article number, not yet a verified postal booking. */
  assignedArticle?: boolean;
};

const WIDTH = 400, MARGIN = 20, INNER = WIDTH - MARGIN * 2;
const escapeXml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-ﻼ]/;
// Keeps a Latin number or code in its own direction inside an Urdu line.
const isolate = (value: string) => `⁦${value}⁩`;

function wrap(value: string, size: number): string[] {
  const width = Math.floor(INNER / (size * 0.58));
  const lines: string[] = [];
  for (const word of value.split(/\s+/).filter(Boolean)) {
    for (let rest = word; rest; rest = rest.slice(width)) {
      const part = rest.slice(0, width), last = lines.at(-1);
      if (last !== undefined && `${last} ${part}`.length <= width) lines[lines.length - 1] = `${last} ${part}`;
      else lines.push(part);
    }
  }
  return lines;
}

const COPY = {
  en: {
    order: (n: string) => `Order ${n}`,
    receiver: "Receiver",
    collect: (amount: number) => `Collect Rs.${amount}`,
    fee: "Including cash collection fee",
    paid: ["Payment received.", "Nothing to collect."],
    tracking: "Postal tracking number",
    article: "Article number",
    supplied: ["Get Free Seeds are supplied", "by Garden Shop."],
    comma: ", "
  },
  ur: {
    order: (n: string) => `آرڈر ${isolate(n)}`,
    receiver: "وصول کنندہ",
    collect: (amount: number) => `وصول کی جانے والی رقم ${amount} روپے`,
    fee: "ڈلیوری پر ادائیگی کی فیس شامل ہے",
    paid: ["ادائیگی موصول ہو گئی۔", "کچھ وصول نہیں کرنا۔"],
    tracking: "پوسٹل ٹریکنگ نمبر",
    article: "پارسل نمبر",
    supplied: [`${isolate("Get Free Seeds")}، ${isolate("Garden Shop")} کی`, "جانب سے فراہم کیے جاتے ہیں۔"],
    comma: "، "
  }
} as const;

export function renderCustomerLabelSvg(label: CustomerLabel): string {
  const copy = COPY[label.locale], rtl = label.locale === "ur";
  let y = 12, body = "";
  const text = (value: string, size = 18, options: { bold?: boolean; center?: boolean; fill?: string } = {}) => {
    for (const line of wrap(value, size)) {
      const arabic = ARABIC.test(line);
      y += Math.round(size * (arabic ? 1.75 : 1.35));
      // In right-to-left text "start" is the right edge.
      const x = options.center ? WIDTH / 2 : rtl ? WIDTH - MARGIN : MARGIN;
      const anchor = options.center ? "middle" : rtl && !arabic ? "end" : "start";
      body += `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" direction="${arabic ? "rtl" : "ltr"}"${options.bold ? ' font-weight="700"' : ""}${options.fill ? ` fill="${options.fill}"` : ""}>${escapeXml(line)}</text>`;
    }
  };
  const rule = () => { y += 14; body += `<line x1="${MARGIN}" y1="${y}" x2="${WIDTH - MARGIN}" y2="${y}" stroke="#111" stroke-width="1.5"/>`; };

  text("Get Free Seeds", 30, { bold: true, center: true, fill: "#14532d" });
  text(copy.order(label.orderNumber), 18, { bold: true, center: true });
  rule();
  text(copy.receiver, 16, { fill: "#444" });
  text(label.receiverName, 22, { bold: true });
  text(label.address);
  if (label.landmark) text(label.landmark);
  text([label.city, label.province].filter(Boolean).join(copy.comma), 20, { bold: true });
  text(label.contact);

  y += 14;
  const top = y, at = body.length;
  if (label.collectPkr === null) for (const line of copy.paid) text(line, 24, { bold: true, center: true });
  else {
    text(copy.collect(label.collectPkr), rtl ? 24 : 32, { bold: true, center: true });
    text(copy.fee, 17, { center: true });
  }
  y += 16;
  body = `${body.slice(0, at)}<rect x="${MARGIN - 6}" y="${top}" width="${INNER + 12}" height="${y - top}" rx="10" fill="#fff7d6" stroke="#111" stroke-width="2"/>${body.slice(at)}`;

  text(label.assignedArticle ? copy.article : copy.tracking, 16, { center: true, fill: "#444" });
  const barcode = code128Svg(label.tracking);
  if (!barcode) throw new Error("CUSTOMER_LABEL_BARCODE_UNAVAILABLE");
  body += barcode.replace("<svg ", `<svg x="${MARGIN}" y="${y + 10}" width="${INNER}" height="80" `);
  y += 92;
  text(label.tracking, 22, { bold: true, center: true });

  rule();
  text("Garden Shop", 30, { bold: true, center: true, fill: "#14532d" });
  for (const line of copy.supplied) text(line, 16, { center: true });
  text(label.sender.replace(/^\s*Garden Shop\s*,\s*/i, ""), 16, { center: true });

  const height = y + 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" font-family="Arial,'Segoe UI','Noto Naskh Arabic',sans-serif" fill="#111"><rect width="${WIDTH}" height="${height}" fill="#fff"/>${body}</svg>`;
}
