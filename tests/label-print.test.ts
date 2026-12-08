// Digital print check: the label rendered at 300 dpi on 4x6 inch stock, with the barcode read back from pixels.
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { readBarcode } from "./helpers/code128-scan";
import { renderShippingLabelSvg } from "../apps/admin/src/label-image";
import { moneyOrderAmounts, parsePostalTariff } from "../packages/core/src/postal-amounts";

const WIDTH = 1200, HEIGHT = 1800;

async function print(order: Record<string, unknown>, extra: Parameters<typeof renderShippingLabelSvg>[1]) {
  const svg = renderShippingLabelSvg(order, extra);
  const viewHeight = Number(/viewBox="0 0 400 (\d+)"/.exec(svg)![1]);
  const raster = sharp(Buffer.from(svg), { density: 300 }).resize(WIDTH, HEIGHT, { fit: "contain", background: "#fff" }).flatten({ background: "#fff" }).greyscale();
  const { data, info } = await raster.raw().toBuffer({ resolveWithObject: true });
  const dark = (x: number, y: number) => data[(y * info.width + x) * info.channels]! < 128;
  return { viewHeight, info, dark };
}

const order = { orderNumber: "FS-TEST-0000-0001", customerName: "Synthetic Customer", deliveryAddress: "1 Synthetic Street", landmark: "Synthetic Park", city: "Synthetic City", province: "Synthetic Province", contactNumber: "00000000000", paymentMethod: "COD", codQuotedTotalPkr: 625 };
const extra = { sender: "Garden Shop, C/o City Post Office, Sahiwal", tracking: "VPL00000001", internalReference: "GFS-VPL-2612-0001" };
const long = "Synthetic Mohalla Near The Old Water Tank Behind Government School Street Number Seventeen House Number Two Hundred And Five";

describe("4x6 inch label print check", () => {
  it.each([
    ["ordinary", order, extra],
    ["long address, reprint and money order", { ...order, customerName: `${long.slice(0, 60)}`, deliveryAddress: long, landmark: long }, { ...extra, priorPrints: 2, moneyOrder: "VPL 550+75" }]
  ])("%s: fills one page inside the margins and the barcode reads back", async (_name, value, options) => {
    const label = await print(value, options);
    expect([label.info.width, label.info.height]).toEqual([WIDTH, HEIGHT]);
    for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < 24; x += 1) expect(label.dark(x, y) || label.dark(WIDTH - 1 - x, y)).toBe(false);
    for (let x = 0; x < WIDTH; x += 1) for (let y = 0; y < 24; y += 1) expect(label.dark(x, y) || label.dark(x, HEIGHT - 1 - y)).toBe(false);
    expect(readBarcode(label.dark, WIDTH, HEIGHT)).toBe("VPL00000001");
    // A taller label is shrunk to fit the stock; beyond this the print gets too small to read comfortably.
    expect(label.viewHeight).toBeLessThanOrEqual(720);
  });
});

describe("synthetic test label content", () => {
  it("carries the approved heading and sender, the full amount to collect and the verified money order split", () => {
    const amounts = moneyOrderAmounts(order.codQuotedTotalPkr, parsePostalTariff(readFileSync("docs/release/postal-tariff.json", "utf8")));
    if (!amounts.ok) throw new Error(amounts.reason);
    const svg = renderShippingLabelSvg(order, { ...extra, moneyOrder: `VPL ${amounts.principal}+${amounts.commission}` });
    // Long lines wrap inside the label, so the sender is checked by its parts.
    for (const text of ["Get Free Seeds", "From: Garden Shop", "Sahiwal", "Collect Rs.625 (includes COD fee)", "VPL 550+75", "VPL00000001"]) expect(svg).toContain(text);
    for (const file of ["apps/admin/wrangler.jsonc", "apps/admin/wrangler.production.jsonc"]) expect(readFileSync(file, "utf8")).toContain('"LABEL_SENDER": "Garden Shop, C/o City Post Office, Sahiwal"');
  });
});
