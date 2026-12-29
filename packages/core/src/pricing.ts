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
