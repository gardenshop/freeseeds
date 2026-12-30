import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// GFS-FORM-017 protected test: the Urdu Instant Form cascade must carry exactly the owner's totals.
const rows: string[][] = readFileSync("instant-form/gfs-form-017/gfs-form-017-pricing.csv", "utf8")
  .replace(/^\uFEFF/, "")
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => [...line.replaceAll("\u200f", "").matchAll(/("([^"]*)"|[^,]+)(,|$)/g)].map((match) => match[2] ?? match[1]!));

const amount = (text: string) => Number(/(\d+) روپے/.exec(text)?.[1] ?? Number.NaN);

describe("GFS-FORM-017 pricing cascade", () => {
  it("has each of the 36 paths exactly once", () => {
    expect(rows).toHaveLength(36);
    expect(new Set(rows.map((row) => `${row[0]}|${row[1]}|${row[2]}|${row[3]!.includes("کیش آن")}`)).size).toBe(36);
  });

  it("uses only the approved amounts", () => {
    const values = (column: number) => [...new Set(rows.map((row) => (row[column]!.includes("نہیں") ? 0 : amount(row[column]!))))].sort((a, b) => a - b);
    expect(values(0)).toEqual([0, 250]);
    expect(values(1)).toEqual([0, 350]);
    expect(values(2)).toEqual([250, 300, 350]);
  });

  it("shows the exact payable total on every row", () => {
    for (const [offer, fert, province, payment] of rows) {
      const cod = payment!.includes("کیش آن") ? 100 : 0;
      const extra = fert!.includes("نہیں") ? 0 : amount(fert!);
      expect(amount(payment!)).toBe(amount(offer!) + extra + amount(province!) + cod);
    }
  });
});
