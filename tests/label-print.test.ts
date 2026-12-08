// Digital print check: the label rendered at 300 dpi on 4x6 inch stock, with the barcode read back from pixels.
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS } from "../apps/admin/src/code128";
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

/** Reads one horizontal line as a scanner would: bar and space widths, in groups of six, plus the stop. */
function scan(dark: (x: number, y: number) => boolean, y: number): string | null {
  let first = 0, last = WIDTH - 1;
  while (first < WIDTH && !dark(first, y)) first += 1;
  while (last > first && !dark(last, y)) last -= 1;
  const runs: number[] = [];
  for (let x = first, start = first; x <= last + 1; x += 1) {
    if (x > last || dark(x, y) !== dark(start, y)) { runs.push(x - start); start = x; }
  }
  if (runs.length < 13 || (runs.length - 7) % 6 !== 0) return null;
  const values: number[] = [];
  for (let i = 0; i < runs.length - 7; i += 6) {
    const group = runs.slice(i, i + 6);
    const module = group.reduce((a, b) => a + b, 0) / 11;
    values.push(CODE128_PATTERNS.indexOf(group.map((run) => Math.round(run / module)).join("")));
  }
  const [start, ...rest] = values;
  const checksum = rest.pop()!;
  if (start !== 104 || rest.some((v) => v < 0) || rest.reduce((sum, v, i) => sum + v * (i + 1), 104) % 103 !== checksum) return null;
  return String.fromCharCode(...rest.map((v) => v + 32));
}

function barcodeLine(dark: (x: number, y: number) => boolean): string | null {
  for (let y = HEIGHT - 1; y > 0; y -= 4) {
    const text = scan(dark, y);
    if (text) return text;
  }
  return null;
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
    expect(barcodeLine(label.dark)).toBe("VPL00000001");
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
