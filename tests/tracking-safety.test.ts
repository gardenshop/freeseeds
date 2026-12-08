// Internal references must never look like, or be accepted as, postal tracking; amounts need a sourced tariff.
import { describe, expect, it } from "vitest";
import { normalizeArticleId } from "../packages/core/src/postal";
import { moneyOrderAmounts, parsePostalTariff } from "../packages/core/src/postal-amounts";

// Synthetic tariff for exercising the arithmetic. It is not a Pakistan Post tariff.
const synthetic = parsePostalTariff(JSON.stringify({ version: "synthetic-1", source: "test fixture", effectiveFrom: "2026-01-01", bands: [{ from: 1, to: 999, commission: 75 }, { from: 1000, to: 1999, commission: 100 }] }));

describe("internal shipment references", () => {
  it("are not article numbers", () => {
    for (const value of ["GFS-VPL-2612-0001", "GFS-RGL-2612-9999"]) expect(normalizeArticleId(value)).toBeNull();
  });
});

describe("money-order amounts (AMT01, AMT03, AMT04)", () => {
  it("solves principal plus commission equal to the gross", () => {
    expect(moneyOrderAmounts(625, synthetic)).toEqual({ ok: true, principal: 550, commission: 75, tariffVersion: "synthetic-1" });
    expect(moneyOrderAmounts(1074, synthetic)).toMatchObject({ principal: 999, commission: 75 });
    expect(moneyOrderAmounts(1100, synthetic)).toMatchObject({ principal: 1000, commission: 100 });
  });

  it("fails closed without a tariff, a solution or a single solution", () => {
    expect(moneyOrderAmounts(625, null)).toEqual({ ok: false, reason: "TARIFF_NOT_CONFIGURED" });
    expect(moneyOrderAmounts(1090, synthetic)).toEqual({ ok: false, reason: "NO_PRINCIPAL" });
    const falling = parsePostalTariff(JSON.stringify({ version: "s", source: "s", effectiveFrom: "2026-01-01", bands: [{ from: 1, to: 999, commission: 75 }, { from: 1000, to: 1999, commission: 50 }] }));
    expect(moneyOrderAmounts(1060, falling)).toEqual({ ok: false, reason: "AMBIGUOUS_PRINCIPAL" });
    for (const bad of [undefined, "", "{", "{\"bands\":[]}", JSON.stringify({ version: "s", effectiveFrom: "x", bands: [{ from: 1, to: 2, commission: 1 }] })]) expect(parsePostalTariff(bad)).toBeNull();
  });
});
