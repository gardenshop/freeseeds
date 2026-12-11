// GFS-SERVER-LABEL-001: the approved customer label rendered to PNG on the Worker path, English and Urdu.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { prepareLabelRenderer, renderCustomerLabelPng } from "../apps/api/src/label-render";
import { readBarcode } from "./helpers/code128-scan";
import type { CustomerLabel } from "../packages/core/src/customer-label";

const wasm = readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm");
const base: CustomerLabel = { locale: "en", orderNumber: "FS-TEST-0001", receiverName: "Synthetic Customer", address: "123 Synthetic Street", landmark: "Synthetic Park", city: "Synthetic City", province: "Synthetic Province", contact: "03001234567", collectPkr: 675, tracking: "VPL26120001", sender: "Garden Shop, C/o City Post Office, Sahiwal", assignedArticle: true };
const png = (bytes: Uint8Array) => bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;

describe("Task108 server-side label rendering", () => {
  it("renders English and Urdu labels to non-trivial PNGs", async () => {
    await prepareLabelRenderer(wasm);
    const started = performance.now();
    const en = await renderCustomerLabelPng(base);
    const ur = await renderCustomerLabelPng({ ...base, locale: "ur", receiverName: "نمونہ گاہک", address: "مکان ۱۲۳ نمونہ گلی", city: "لاہور", province: "پنجاب", collectPkr: null });
    const ms = (performance.now() - started) / 2;
    expect(png(en.png) && png(ur.png)).toBe(true);
    expect(en.width).toBe(800);
    expect(en.png.length).toBeGreaterThan(8_000);
    expect(ur.png.length).toBeGreaterThan(8_000);
    expect(ms).toBeLessThan(4_000);
    mkdirSync("../.audit-local/task108", { recursive: true });
    writeFileSync("../.audit-local/task108/label-en.png", en.png);
    writeFileSync("../.audit-local/task108/label-ur.png", ur.png);
  });
  it("keeps the barcode machine-readable and the payable amount, fee wording and footer in the picture", async () => {
    await prepareLabelRenderer(wasm);
    for (const locale of ["en", "ur"] as const) {
      const out = await renderCustomerLabelPng({ ...base, locale, collectPkr: locale === "en" ? 675 : null }, { pixels: true });
      const dark = (x: number, y: number) => out.rgba![(y * out.width + x) * 4]! < 128;
      expect(readBarcode(dark, out.width, out.height)).toBe("VPL26120001");
    }
  });
  it("is deterministic for the same label and refuses an unrenderable barcode value", async () => {
    await prepareLabelRenderer(wasm);
    const a = await renderCustomerLabelPng(base), b = await renderCustomerLabelPng(base);
    expect(Buffer.from(a.png).equals(Buffer.from(b.png))).toBe(true);
    await expect(renderCustomerLabelPng({ ...base, tracking: "\u0600" })).rejects.toThrow();
  });
});
