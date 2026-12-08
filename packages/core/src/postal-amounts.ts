// Money-order amounts for VPL (docs/GFS_ORDER_001_AMOUNT_CONTRACT.md): P + C = G in whole rupees.
// No tariff ships with the code. Without a configured, sourced tariff nothing is computed, printed or settled.
// `basis` records what the commission is assessed on. Until Pakistan Post's basis is confirmed ("UNCONFIRMED"),
// an amount is used only when both possible readings give the same commission.

export type CommissionBasis = "MO_PRINCIPAL" | "GROSS_COLLECTED" | "UNCONFIRMED";
export type PostalTariff = { version: string; source: string; effectiveFrom?: string | null; ownerVerifiedOn?: string; basis?: CommissionBasis; bands: Array<{ from: number; to: number; commission: number }> };

export type MoAmounts =
  | { ok: true; principal: number; commission: number; tariffVersion: string }
  | { ok: false; reason: "TARIFF_NOT_CONFIGURED" | "GROSS_INVALID" | "NO_PRINCIPAL" | "AMBIGUOUS_PRINCIPAL" | "COMMISSION_BASIS_UNCONFIRMED" };

const whole = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const named = (value: unknown): boolean => typeof value === "string" && Boolean(value.trim());

export function parsePostalTariff(json: string | undefined): PostalTariff | null {
  if (!json?.trim()) return null;
  try {
    const value = JSON.parse(json) as PostalTariff;
    // A tariff needs a source and either its stated effective date or the date the owner verified it.
    if (!named(value.version) || !named(value.source) || !(named(value.effectiveFrom) || named(value.ownerVerifiedOn))) return null;
    if (value.basis !== undefined && !["MO_PRINCIPAL", "GROSS_COLLECTED", "UNCONFIRMED"].includes(value.basis)) return null;
    if (!Array.isArray(value.bands) || !value.bands.length) return null;
    const bands = [...value.bands].sort((a, b) => a.from - b.from);
    const valid = bands.every((band, index) => whole(band.from) && whole(band.to) && whole(band.commission)
      && band.from >= 1 && band.to >= band.from && (index === 0 || band.from > bands[index - 1]!.to));
    return valid ? { ...value, bands } : null;
  } catch {
    return null;
  }
}

const rate = (value: number, tariff: PostalTariff): number | null =>
  tariff.bands.find((band) => value >= band.from && value <= band.to)?.commission ?? null;

/** The tariff commission for a money order of `principal` when `gross` was collected; null when not established. */
export function commissionFor(principal: number, gross: number, tariff: PostalTariff): number | null {
  const basis = tariff.basis ?? "MO_PRINCIPAL";
  const onPrincipal = rate(principal, tariff);
  const onGross = rate(gross, tariff);
  if (basis === "MO_PRINCIPAL") return onPrincipal;
  if (basis === "GROSS_COLLECTED") return onGross;
  return onPrincipal === onGross ? onPrincipal : null;
}

export function moneyOrderAmounts(gross: number, tariff: PostalTariff | null): MoAmounts {
  if (!tariff) return { ok: false, reason: "TARIFF_NOT_CONFIGURED" };
  if (!whole(gross) || gross < 1) return { ok: false, reason: "GROSS_INVALID" };
  const solutions = [...new Set(tariff.bands.map((band) => band.commission))]
    .map((commission) => ({ principal: gross - commission, commission }))
    .filter(({ principal, commission }) => principal >= 1 && commissionFor(principal, gross, tariff) === commission);
  // Two valid principals need a postal selection rule; picking one silently is not allowed.
  if (solutions.length > 1) return { ok: false, reason: "AMBIGUOUS_PRINCIPAL" };
  if (!solutions.length) {
    const unconfirmed = tariff.basis === "UNCONFIRMED" && rate(gross, tariff) !== null;
    return { ok: false, reason: unconfirmed && rate(gross - rate(gross, tariff)!, tariff) !== null ? "COMMISSION_BASIS_UNCONFIRMED" : "NO_PRINCIPAL" };
  }
  return { ok: true, principal: solutions[0]!.principal, commission: solutions[0]!.commission, tariffVersion: tariff.version };
}
