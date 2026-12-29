// GFS-URDU-CURRENCY-001 (owner, Task097): one locale-aware currency format for every customer-facing message.
// English keeps "Rs.250"; Urdu always reads "250 روپے". Numbers, account identifiers, TIDs and tracking IDs are never touched.
export type CurrencyLocale = "en" | "ur" | string | undefined;

export function formatPkr(locale: CurrencyLocale, amount: number | string): string {
  const value = typeof amount === "number" ? String(Math.round(amount)) : String(amount).trim();
  return locale === "ur" ? `${value} روپے` : `Rs.${value}`;
}

const AMOUNT = String.raw`\d[\d,]*(?:\.\d+)?`;
const URDU_SCRIPT = /[\u0600-\u06FF]/;

/**
 * Last-line guard applied to every Urdu outbound WhatsApp text (published content, QR captions, legacy paths):
 * "Rs.250", "Rs. 250", "PKR 250" and "250 PKR" become "250 روپے". Text without Urdu script is returned unchanged.
 */
export function localizeUrduCurrency(text: string, force = false): string {
  if (!text || (!force && !URDU_SCRIPT.test(text))) return text;
  // Case-sensitive and anchored away from letters, digits and hyphens so order numbers and identifiers are never rewritten.
  return text
    .replace(new RegExp(String.raw`(?<![A-Za-z0-9-])[\u2066-\u2068]?(?:Rs\.|PKR)\u2069?[ \t]*[\u2066-\u2068]?(${AMOUNT})\u2069?`, "g"), (match: string, amount: string) => /[\u2066-\u2069]/.test(match) ? `\u2066${amount}\u2069 روپے` : match)
    .replace(new RegExp(String.raw`(?<![A-Za-z0-9-])(?:Rs\.|PKR)\s*(${AMOUNT})`, "g"), "$1 روپے")
    .replace(new RegExp(String.raw`(?<![A-Za-z0-9-])(${AMOUNT})\s*(?:Rs\.|PKR)(?![A-Za-z0-9-])`, "g"), "$1 روپے")
    .replace(/(?<![A-Za-z0-9-])(?:Rs\.|PKR)(?![A-Za-z0-9-])/g, "روپے");
}

/**
 * The one guard for outbound text (owner, GFS-FLOW-LIVE-ACCEPTANCE-001): English writes "Rs.250", never "PKR 250";
 * text containing Urdu follows localizeUrduCurrency. Order numbers and identifiers are never touched.
 */
export function localizeOutboundCurrency(text: string): string {
  if (!text || URDU_SCRIPT.test(text)) return localizeUrduCurrency(text);
  return text
    .replace(new RegExp(String.raw`(?<![A-Za-z0-9-])PKR[ \t]*(?=[\u2066-\u2068]?\d)`, "g"), "Rs.")
    .replace(new RegExp(String.raw`(?<![A-Za-z0-9-])(${AMOUNT})[ \t]*PKR(?![A-Za-z0-9-])`, "g"), "Rs.$1");
}
