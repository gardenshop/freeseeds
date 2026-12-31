// GFS-CUSTOMER-LABEL-001: what the customer's shipment picture shows, and what it must never show.
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { renderCustomerLabelSvg, type CustomerLabel } from "../apps/admin/src/customer-label";
import { readBarcode } from "./helpers/code128-scan";

const base: CustomerLabel = {
  locale: "en", orderNumber: "FS-TEST-0000-0001", receiverName: "Synthetic Customer", address: "1 Synthetic Street", landmark: "Synthetic Park",
  city: "Synthetic City", province: "Synthetic Province", contact: "0300 0000000", collectPkr: 625, tracking: "VPL00000001", sender: "Garden Shop, C/o City Post Office, Sahiwal"
};
const long = "Synthetic Mohalla Near The Old Water Tank Behind Government School Street Number Seventeen House Number Two Hundred And Five Second Floor";
const urduLong = "مصنوعی محلہ پرانی پانی کی ٹینکی کے قریب سرکاری سکول کے پیچھے گلی نمبر سترہ مکان نمبر دو سو پانچ دوسری منزل";
const plain = (svg: string) => svg.replace(/<svg class="barcode".*?<\/svg>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("customer shipment picture", () => {
  it("shows the receiver, the quoted amount with the fee, tracking and the Garden Shop footer", () => {
    const text = plain(renderCustomerLabelSvg(base));
    for (const value of ["Get Free Seeds", "Order FS-TEST-0000-0001", "Synthetic Customer", "1 Synthetic Street", "Synthetic City, Synthetic Province", "0300 0000000",
      "COD Rs.625", "VPL00000001", "Garden Shop", "WhatsApp: 0312 4093162"]) expect(text).toContain(value);
    expect(text).not.toMatch(/Collect|collection fee|supplied|Post Office|Sahiwal/);
  });

  it("takes the amount from its input and says nothing is due on a prepaid order", () => {
    expect(plain(renderCustomerLabelSvg({ ...base, collectPkr: 325 }))).toContain("COD Rs.325");
    const prepaid = plain(renderCustomerLabelSvg({ ...base, collectPkr: null }));
    expect(prepaid).toContain("Payment received.");
    expect(prepaid).toContain("Nothing to collect.");
    expect(prepaid).not.toMatch(/COD|Collect|collection fee/);
  });

  it.each(["en", "ur"] as const)("%s: carries no money-order split, commission or internal reference", (locale) => {
    const svg = renderCustomerLabelSvg({ ...base, locale });
    expect(plain(svg)).not.toMatch(/550\s*\+\s*75|\+\s*75|commission|money order|Internal|GFS-|REPRINT/i);
  });

  it("uses Urdu wording, right to left, with the approved cash on delivery term", () => {
    const svg = renderCustomerLabelSvg({ ...base, locale: "ur" });
    for (const value of ["وصول کنندہ", "COD 625 روپے", "WhatsApp: 0312 4093162", "پوسٹل ٹریکنگ نمبر", "VPL00000001"]) expect(svg).toContain(value);
    expect(svg).toContain('direction="rtl"');
    expect(svg).not.toMatch(/کیش آن ڈیلیوری|Rs\.|Sahiwal|فیس|فراہم/);
  });

  it("escapes customer text", () => {
    expect(renderCustomerLabelSvg({ ...base, receiverName: "<script>&\"" })).not.toContain("<script>");
  });

  it.each([
    ["en cash on delivery", base],
    ["ur cash on delivery, long address", { ...base, locale: "ur" as const, address: urduLong, landmark: urduLong }],
    ["en prepaid, long address", { ...base, collectPkr: null, address: long, landmark: long, receiverName: long.slice(0, 80) }],
    ["ur prepaid", { ...base, locale: "ur" as const, collectPkr: null }]
  ])("%s: readable on a phone, barcode reads back, small enough for WhatsApp", async (_name, label) => {
    const svg = renderCustomerLabelSvg(label);
    // On a 360 px wide phone, 16 units of 400 is about 14 px.
    for (const [, size] of svg.matchAll(/font-size="(\d+)"/g)) expect(Number(size)).toBeGreaterThanOrEqual(16);
    const height = Number(/viewBox="0 0 400 (\d+)"/.exec(svg)![1]);
    expect(height).toBeLessThanOrEqual(1300);
    const image = sharp(Buffer.from(svg), { density: 72 * 1080 / 400 }).resize({ width: 1080 }).flatten({ background: "#fff" });
    const jpeg = await image.clone().jpeg({ quality: 92 }).toBuffer();
    expect(jpeg.length).toBeLessThan(1_000_000);
    const { data, info } = await sharp(jpeg).greyscale().raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(1080);
    expect(readBarcode((x, y) => data[(y * info.width + x) * info.channels]! < 128, info.width, info.height)).toBe("VPL00000001");
  });
});
