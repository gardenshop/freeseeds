import { normalizeWhatsAppWaId } from "./domain";

// GFS-FLOW-002 versioned pricing. V1 is the schedule every existing order was quoted on; V2 applies only after the owner
// activates it in Admin. Amounts already stored on an order, its items, its intent or its COD record never change.
export const PRICE_SCHEDULES = {
  V1: { codFeePkr: 125, fertilizerPricePkr: 250 },
  V2: { codFeePkr: 100, fertilizerPricePkr: 350 }
} as const;
export type PriceScheduleVersion = keyof typeof PRICE_SCHEDULES;

/** The fee the original 0050/0061 tables accept. Any other scheduled fee is stored in the 0080 columns and tables. */
export const LEGACY_COD_FEE_PKR = PRICE_SCHEDULES.V1.codFeePkr;

export function isScheduledCodFee(feePkr: number): boolean {
  return Object.values(PRICE_SCHEDULES).some((schedule) => schedule.codFeePkr === feePkr);
}

/** SQL for the COD fee in force when the order row `alias` was created. `alias` is a fixed table alias, never input. */
export function orderCodFeeSql(alias: string): string {
  return `COALESCE((SELECT s.cod_fee_pkr FROM price_schedules s WHERE s.activated_at<=${alias}.created_at ORDER BY s.activated_at DESC,s.rowid DESC LIMIT 1),${LEGACY_COD_FEE_PKR})`;
}

/** Published fertilizer wording names one amount; it must always be the amount that is actually charged. */
export function alignFertilizerPrice(text: string, pricePkr: number): string {
  if (!Number.isSafeInteger(pricePkr) || pricePkr <= 0) return text;
  return text.replace(/(Rs\.?\s?|PKR\s?)(?:250|350)(?!\d)/g, `$1${pricePkr}`).replace(/(?<!\d)(?:250|350)(\s?روپے)/g, `${pricePkr}$1`);
}

/**
 * GFS-HONOURED-AD-PRICE-001. Customers who arrived through an ad that promised an earlier fertilizer price keep it.
 * The list lives in D1 configuration so it needs no deploy: {"pricePkr":250,"ads":["<Meta ad id>"],"until":null}.
 * "until" is set when those ads are updated; only clicks received before it keep the price.
 */
export const HONOURED_FERTILIZER_KEY = "pricing.honoured_fertilizer";

export async function honouredFertilizerPrice(db: D1Database, waId: string | undefined, currentPkr: number): Promise<number> {
  const buyer = waId ? normalizeWhatsAppWaId(waId) : undefined;
  if (!buyer) return currentPkr;
  const row = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(HONOURED_FERTILIZER_KEY).first<{ value: string | null }>();
  if (!row?.value) return currentPkr;
  let offer: { pricePkr?: unknown; ads?: unknown; until?: unknown };
  try {
    offer = JSON.parse(row.value) as typeof offer;
  } catch {
    offer = {};
  }
  const price = Number(offer?.pricePkr);
  const ads = Array.isArray(offer?.ads) ? offer.ads.filter((ad): ad is string => typeof ad === "string" && ad !== "").slice(0, 50) : [];
  const until = typeof offer?.until === "string" ? offer.until : null;
  if (!Number.isSafeInteger(price) || price <= 0 || !ads.length || (until !== null && !Number.isFinite(Date.parse(until)))) {
    // eslint-disable-next-line no-console -- a broken setting must be visible; the line carries no customer data
    console.error(JSON.stringify({ event: "HONOURED_PRICE_SETTING_INVALID" }));
    return currentPkr;
  }
  if (price >= currentPkr) return currentPkr;
  const touch = await db.prepare(`SELECT 1 AS yes FROM ctwa_attribution_touches WHERE wa_id=? AND lower(source_type)='ad' AND source_id IN (${ads.map(() => "?").join(",")})
    AND (? IS NULL OR julianday(received_at)<julianday(?)) LIMIT 1`).bind(buyer, ...ads, until, until).first();
  return touch ? price : currentPkr;
}
