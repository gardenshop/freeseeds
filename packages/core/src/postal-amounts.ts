// Money-order principal for VPL output (docs/GFS_ORDER_001_AMOUNT_CONTRACT.md): P + C(P) = G in whole rupees.
// No tariff ships with the code. Without a configured, sourced tariff nothing is computed or printed.

export type PostalTariff = { version: string; source: string; effectiveFrom: string; bands: Array<{ from: number; to: number; commission: number }> };

export type MoAmounts =
  | { ok: true; principal: number; commission: number; tariffVersion: string }
  | { ok: false; reason: "TARIFF_NOT_CONFIGURED" | "GROSS_INVALID" | "NO_PRINCIPAL" | "AMBIGUOUS_PRINCIPAL" };

const whole = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

export function parsePostalTariff(json: string | undefined): PostalTariff | null {
  if (!json?.trim()) return null;
  try {
    const value = JSON.parse(json) as PostalTariff;
    if (![value.version, value.source, value.effectiveFrom].every((text) => typeof text === "string" && text.trim())) return null;
    if (!Array.isArray(value.bands) || !value.bands.length) return null;
    const bands = [...value.bands].sort((a, b) => a.from - b.from);
    const valid = bands.every((band, index) => whole(band.from) && whole(band.to) && whole(band.commission)
      && band.from >= 1 && band.to >= band.from && (index === 0 || band.from > bands[index - 1]!.to));
    return valid ? { ...value, bands } : null;
  } catch {
    return null;
  }
}

export function moneyOrderAmounts(gross: number, tariff: PostalTariff | null): MoAmounts {
  if (!tariff) return { ok: false, reason: "TARIFF_NOT_CONFIGURED" };
  if (!whole(gross) || gross < 1) return { ok: false, reason: "GROSS_INVALID" };
  const solutions = tariff.bands
    .map((band) => ({ principal: gross - band.commission, commission: band.commission, band }))
    .filter(({ principal, band }) => principal >= band.from && principal <= band.to);
  // Two valid principals need a postal selection rule; picking one silently is not allowed.
  if (solutions.length !== 1) return { ok: false, reason: solutions.length ? "AMBIGUOUS_PRINCIPAL" : "NO_PRINCIPAL" };
  return { ok: true, principal: solutions[0]!.principal, commission: solutions[0]!.commission, tariffVersion: tariff.version };
}
