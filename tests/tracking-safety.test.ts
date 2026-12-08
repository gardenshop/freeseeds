// Internal references must never look like, or be accepted as, postal tracking; amounts need a sourced tariff.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeArticleId } from "../packages/core/src/postal";
import { commissionFor, moneyOrderAmounts, parsePostalTariff } from "../packages/core/src/postal-amounts";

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

describe("verified VP money order tariff", () => {
  const file = readFileSync("docs/release/postal-tariff.json", "utf8");
  const tariff = parsePostalTariff(file)!;
  const onPrincipal = parsePostalTariff(JSON.stringify({ ...JSON.parse(file), basis: "MO_PRINCIPAL" }))!;

  it("loads with its source, owner verification date and unconfirmed basis", () => {
    expect(tariff).toMatchObject({ version: "pakpost-vpmo-2023-09-17", effectiveFrom: null, ownerVerifiedOn: "2026-12-08", basis: "UNCONFIRMED" });
    expect(parsePostalTariff(JSON.stringify({ ...JSON.parse(file), ownerVerifiedOn: undefined }))).toBeNull();
  });

  it("charges 75 up to and including 10,000, 100 up to 20,000 and nothing beyond", () => {
    const cases: Array<[number, number | null]> = [[0, null], [1, 75], [9999, 75], [10000, 75], [10001, 100], [20000, 100], [20001, null]];
    for (const [principal, expected] of cases) expect(commissionFor(principal, principal, onPrincipal), String(principal)).toBe(expected);
    expect(onPrincipal.bands).toHaveLength(2);
  });

  it("computes only where both readings of the basis agree", () => {
    expect(moneyOrderAmounts(625, tariff)).toMatchObject({ principal: 550, commission: 75 });
    expect(moneyOrderAmounts(10000, tariff)).toMatchObject({ principal: 9925, commission: 75 });
    for (const gross of [10001, 10075, 10076, 10100]) expect(moneyOrderAmounts(gross, tariff), String(gross)).toEqual({ ok: false, reason: "COMMISSION_BASIS_UNCONFIRMED" });
    expect(moneyOrderAmounts(10101, tariff)).toMatchObject({ principal: 10001, commission: 100 });
    expect(moneyOrderAmounts(20000, tariff)).toMatchObject({ principal: 19900, commission: 100 });
    for (const gross of [75, 20001, 20101]) expect(moneyOrderAmounts(gross, tariff), String(gross)).toEqual({ ok: false, reason: "NO_PRINCIPAL" });
  });
});
