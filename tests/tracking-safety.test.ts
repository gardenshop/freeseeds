// Internal references must never look like, or be accepted as, postal tracking; amounts need a sourced tariff.
import { readFileSync } from "node:fs";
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

describe("candidate tariff rule (unverified)", () => {
  const file = JSON.parse(readFileSync("docs/release/postal-tariff.candidate.json", "utf8"));

  it("cannot activate: no source or effective date", () => {
    expect(parsePostalTariff(JSON.stringify(file))).toBeNull();
  });

  const tariff = parsePostalTariff(JSON.stringify({ ...file, source: "test only", effectiveFrom: "2026-01-01" }));
  const commission = (principal: number) => tariff!.bands.find((band) => principal >= band.from && principal <= band.to)?.commission;

  it("charges each boundary and a zero remainder as the Label Printer rule does", () => {
    const cases: Array<[number, number | undefined]> = [[0, undefined], [1, 75], [9999, 75], [10000, 100], [19999, 100], [20000, 100], [20001, 175], [30000, 200], [40000, 200], [80001, 475], [90000, 500], [100000, 500], [100001, undefined]];
    for (const [principal, expected] of cases) expect(commission(principal), String(principal)).toBe(expected);
  });

  it("blocks a gross that no principal reconciles", () => {
    expect(moneyOrderAmounts(625, tariff)).toMatchObject({ principal: 550, commission: 75 });
    expect(moneyOrderAmounts(10074, tariff)).toMatchObject({ principal: 9999 });
    for (const gross of [75, 10075, 10099]) expect(moneyOrderAmounts(gross, tariff)).toEqual({ ok: false, reason: "NO_PRINCIPAL" });
    expect(moneyOrderAmounts(10100, tariff)).toMatchObject({ principal: 10000, commission: 100 });
  });
});
