import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// GFS-CUSTOMER-MESSAGE-001: customers are never asked about, or told of, a measurement test.
const FORBIDDEN = [
  /پیمائش\s*کا\s*ٹیسٹ/,
  /Meta\s*کو\s*(ایک\s*بار\s*)?بھیج/,
  /اجازت[^\n]{0,120}Meta|Meta[^\n]{0,120}اجازت/,
  /(measurement|tracking|conversion|CAPI)\s+test[^\n]{0,80}(reply|yes|allow|permission|consent)/i,
  /(do you|will you|may we|can we)\s+(allow|consent|agree)[^\n]{0,120}(Meta|measurement|advertis)/i
];
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (name === "node_modules" || name.startsWith(".")) return [];
  return statSync(path).isDirectory() ? files(path) : /\.(ts|js|mjs|cjs|sql|json|jsonc)$/.test(name) ? [path] : [];
});
const matches = (text: string) => FORBIDDEN.filter((pattern) => pattern.test(text));

describe("no technical testing messages to customers", () => {
  it("has none in code, templates or migrations", () => {
    const sources = ["apps", "packages", "migrations", "scripts"].flatMap(files);
    expect(sources.length).toBeGreaterThan(50);
    expect(sources.filter((path) => matches(readFileSync(path, "utf8")).length)).toEqual([]);
  });

  it("would catch the prohibited wording and its English form", () => {
    expect(matches("ہم اپنے اشتہارات کی پیمائش کا ٹیسٹ کر رہے ہیں۔ کیا آپ اجازت دیتے ہیں کہ آپ کے آرڈر کی اطلاع ایک بار Meta کو بھیجی جائے؟")).not.toEqual([]);
    expect(matches("Do you allow us to send your order to Meta once?")).not.toEqual([]);
    expect(matches("This is a measurement test. Reply Yes or No.")).not.toEqual([]);
  });

  it("leaves the published privacy wording and STOP alone", () => {
    const api = readFileSync("apps/api/src/index.ts", "utf8");
    expect(api).toContain("To opt out, send STOP in the same WhatsApp conversation.");
    expect(matches(api)).toEqual([]);
  });
});
