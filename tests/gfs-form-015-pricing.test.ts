import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// GFS-FORM-015 protected test: the uploaded Instant Form cascade must carry exactly the owner's totals.
const rows: string[][] = readFileSync("instant-form/gfs-form-015/gfs-form-015-pricing.csv", "utf8")
  .replace(/^\uFEFF/, "")
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => [...line.matchAll(/("([^"]*)"|[^,]+)(,|$)/g)].map((match) => match[2] ?? match[1]!));

const offers: Record<string, number> = { "5 سبزی بیج پیکٹ: Rs.0": 0, "5 پھول بیج پیکٹ: Rs.0": 0, "10 مکس پیکٹ (5+5): Rs.250": 250 };
const fertilizer: Record<string, number> = { "25g مائیکرو نیوٹرینٹس: Rs.350": 350, "صرف بیج: Rs.0 اضافی": 0 };
const delivery: Record<string, number> = { "پنجاب: Rs.250": 250, "سندھ، KPK، اسلام آباد، AJK، GB: Rs.300": 300, "بلوچستان: Rs.350": 350 };

describe("GFS-FORM-015 pricing cascade", () => {
  it("has each of the 36 combinations exactly once", () => {
    expect(rows).toHaveLength(36);
    expect(new Set(rows.map((row) => `${row[0]}|${row[1]}|${row[2]}|${row[3]!.includes("کیش")}`)).size).toBe(36);
  });

  it("shows the exact payable total and acceptance wording on every row", () => {
    for (const [offer, fert, province, payment] of rows) {
      const cod = payment!.includes("کیش") ? 100 : 0;
      const total = offers[offer!]! + fertilizer[fert!]! + delivery[province!]! + cod;
      expect(payment).toBe(`منظور: ${cod ? "کیش آن ڈیلیوری" : "ایڈوانس"}، کل Rs.${total}`);
    }
  });
});
