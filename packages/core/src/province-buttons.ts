// GFS-DELIVERY-BUTTONS-001 (owner, Task143): the province step shows at most three native reply buttons, one per
// delivery fee, built from the live Admin tariffs (province_delivery_rates). Fees are never hard-coded here.
// A fee shared by several provinces becomes one group button; the actual province is resolved later from the
// Task149: tapping a shared-fee button asks for the exact province at once (province stage only); a recognized
// city that conflicts with the choice corrects the province before the Order Summary. Never asked after the city.
import { formatPkr } from "./currency";
import type { ProvinceDeliveryRow } from "./province-list";

type ProvinceName = { key: string; en: string; ur: string; abbr: string; aliases: string[] };

// Canonical display order and names. Keys are the D1 province names (matched case-insensitively).
const PROVINCES: ProvinceName[] = [
  { key: "punjab", en: "Punjab", ur: "پنجاب", abbr: "PB", aliases: ["punjab", "پنجاب"] },
  { key: "sindh", en: "Sindh", ur: "سندھ", abbr: "SD", aliases: ["sindh", "sind", "سندھ"] },
  { key: "islamabad", en: "Islamabad", ur: "اسلام آباد", abbr: "ISB", aliases: ["islamabad", "ict", "اسلام آباد", "اسلام اباد"] },
  { key: "gilgit baltistan", en: "Gilgit-Baltistan", ur: "گلگت بلتستان", abbr: "GB", aliases: ["gilgit baltistan", "gilgit-baltistan", "gilgit", "baltistan", "گلگت", "بلتستان"] },
  { key: "kpk", en: "Khyber Pakhtunkhwa", ur: "خیبر پختونخوا", abbr: "KP", aliases: ["kpk", "k.p.k", "khyber pakhtunkhwa", "khyber pakhtoonkhwa", "pakhtunkhwa", "خیبر پختونخوا", "خیبرپختونخوا", "پختونخوا"] },
  { key: "ajk", en: "Azad Jammu & Kashmir", ur: "آزاد جموں و کشمیر", abbr: "AJK", aliases: ["ajk", "azad kashmir", "azad jammu kashmir", "azad jammu and kashmir", "azad jammu & kashmir", "آزاد کشمیر", "آزاد جموں و کشمیر"] },
  { key: "balochistan", en: "Balochistan", ur: "بلوچستان", abbr: "BL", aliases: ["balochistan", "baluchistan", "بلوچستان"] }
];

// Well-known cities with one unambiguous province. A city not listed here is never guessed.
const CITIES: Record<string, string[]> = {
  punjab: ["lahore", "rawalpindi", "faisalabad", "multan", "gujranwala", "sialkot", "sargodha", "bahawalpur", "sahiwal", "sheikhupura", "jhang", "gujrat", "kasur", "okara", "dera ghazi khan", "rahim yar khan", "chakwal", "attock", "jhelum", "mianwali", "لاہور", "راولپنڈی", "فیصل آباد", "ملتان", "گوجرانوالہ", "سیالکوٹ", "سرگودھا", "بہاولپور", "ساہیوال"],
  sindh: ["karachi", "hyderabad", "sukkur", "larkana", "nawabshah", "mirpur khas", "mirpurkhas", "jacobabad", "shikarpur", "khairpur", "thatta", "badin", "dadu", "sanghar", "umerkot", "کراچی", "حیدرآباد", "حیدر آباد", "سکھر", "لاڑکانہ", "نوابشاہ"],
  islamabad: ["islamabad", "اسلام آباد", "اسلام اباد"],
  "gilgit baltistan": ["gilgit", "skardu", "hunza", "ghizer", "astore", "chilas", "diamer", "ghanche", "shigar", "nagar", "گلگت", "سکردو", "ہنزہ"],
  kpk: ["peshawar", "mardan", "abbottabad", "swat", "mingora", "kohat", "bannu", "dera ismail khan", "d.i khan", "di khan", "charsadda", "nowshera", "mansehra", "swabi", "haripur", "chitral", "dir", "malakand", "karak", "lakki marwat", "پشاور", "مردان", "ایبٹ آباد", "سوات", "کوہاٹ", "بنوں"],
  ajk: ["muzaffarabad", "mirpur azad kashmir", "rawalakot", "kotli", "bagh", "bhimber", "neelum", "مظفرآباد", "مظفر آباد", "راولاکوٹ", "کوٹلی"],
  balochistan: ["quetta", "gwadar", "turbat", "khuzdar", "sibi", "zhob", "chaman", "loralai", "hub", "کوئٹہ", "گوادر", "تربت", "خضدار"]
};

const MAX_BUTTON_TITLE = 20;
export const PROVINCE_GROUP_PREFIX = "PROVINCE_GROUP_";

function info(province: string): ProvinceName | undefined {
  const key = province.trim().replace(/\s+/g, " ").toLowerCase();
  return PROVINCES.find((item) => item.key === key);
}

export function provinceActionId(province: string): string {
  return `PROVINCE_${province.trim().toUpperCase().replace(/ /g, "_")}`;
}

export type ProvinceFeeGroup = { feePkr: number; provinces: string[] };

/** Groups enabled tariffs by fee (ascending), provinces in canonical order. */
export function provinceFeeGroups(rows: ProvinceDeliveryRow[]): ProvinceFeeGroup[] {
  const order = (name: string) => { const index = PROVINCES.findIndex((item) => item === info(name)); return index < 0 ? PROVINCES.length : index; };
  const byFee = new Map<number, string[]>();
  for (const row of rows) byFee.set(row.delivery_fee_pkr, [...(byFee.get(row.delivery_fee_pkr) ?? []), row.province.trim()]);
  return [...byFee.entries()].sort((a, b) => a[0] - b[0]).map(([feePkr, provinces]) => ({ feePkr, provinces: provinces.sort((a, b) => order(a) - order(b) || a.localeCompare(b)) }));
}

export type ProvinceDeliveryButtons = { buttons: Array<{ id: string; title: string }>; body: string };

/**
 * Three-button layout, or undefined when the tariffs do not fit it (more than three fees, a province without a
 * display name, or a title over the WhatsApp limit); the caller then keeps the existing province list.
 */
export function provinceDeliveryButtons(rows: ProvinceDeliveryRow[], locale: "en" | "ur"): ProvinceDeliveryButtons | undefined {
  if (!rows.length) return undefined;
  for (const row of rows) if (!Number.isSafeInteger(row.delivery_fee_pkr) || row.delivery_fee_pkr < 0) return undefined;
  const groups = provinceFeeGroups(rows);
  if (groups.length > 3 || rows.some((row) => !info(row.province))) return undefined;
  const buttons = groups.map((group) => {
    const names = group.provinces.map((name) => info(name)!);
    if (group.provinces.length === 1) {
      const title = locale === "ur" ? `${names[0].ur} ${formatPkr("ur", group.feePkr)}` : `${names[0].en} ${formatPkr("en", group.feePkr)}`;
      return { id: provinceActionId(group.provinces[0]), title };
    }
    const title = locale === "ur" ? `دیگر صوبے ${formatPkr("ur", group.feePkr)}` : `${names.map((name) => name.abbr).join("/")} ${group.feePkr}`;
    return { id: `${PROVINCE_GROUP_PREFIX}${group.feePkr}`, title };
  });
  if (buttons.some((button) => [...button.title].length > MAX_BUTTON_TITLE)) return undefined;
  const body = groups.map((group) => {
    const names = group.provinces.map((name) => (locale === "ur" ? info(name)!.ur : info(name)!.en));
    return `${names.join(locale === "ur" ? "، " : ", ")}: ${formatPkr(locale, group.feePkr)}`;
  }).join("\n");
  return { buttons, body };
}

function normalizeText(value: string): string {
  return ` ${value.toLowerCase().replace(/[.,;:()\-_/\\|،۔]+/g, " ").replace(/\s+/g, " ").trim()} `;
}

function mentions(text: string, phrase: string): boolean {
  return normalizeText(text).includes(normalizeText(phrase));
}

/**
 * Resolves the delivery province from the customer's details. The city is read first: one listed city or one
 * province name decides. Otherwise the address and nearby place are read the same way. Returns undefined when
 * nothing, or more than one province, is found: the customer is then asked.
 */
export function resolveProvinceFromDetails(enabledProvinces: string[], details: { city?: string; address?: string; nearby?: string }): string | undefined {
  const lookup = (text: string | undefined): string[] => {
    if (!text?.trim()) return [];
    const found = new Set<string>();
    for (const province of enabledProvinces) {
      const item = info(province);
      if (!item) continue;
      if (item.aliases.some((alias) => mentions(text, alias)) || (CITIES[item.key] ?? []).some((city) => mentions(text, city))) found.add(province);
    }
    return [...found];
  };
  const fromCity = lookup(details.city);
  if (fromCity.length === 1) return fromCity[0];
  if (fromCity.length > 1) return undefined;
  const fromAddress = lookup(`${details.address ?? ""} ${details.nearby ?? ""}`);
  return fromAddress.length === 1 ? fromAddress[0] : undefined;
}

/** Display name of an enabled province for customer text, or undefined when unknown. */
export function provinceDisplayName(province: string, locale: "en" | "ur"): string | undefined {
  const item = info(province);
  return item ? (locale === "ur" ? item.ur : item.en) : undefined;
}
