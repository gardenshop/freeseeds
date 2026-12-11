// GFS-VISUAL-CHECKOUT-001 (Task118): the three approved cards, rendered from dynamic synthetic data.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { prepareLabelRenderer } from "../apps/api/src/label-render";
import { checkoutCardSvg, checkoutHeaderImage, renderCheckoutCard, type CheckoutCard } from "../apps/api/src/visual-checkout";

const PNG = [0x89, 0x50, 0x4e, 0x47];
const cards = (locale: "en" | "ur"): CheckoutCard[] => [
  { screen: "OFFER", locale, startingDeliveryFeePkr: 250, methods: ["JAZZCASH", "EASYPAISA"] },
  { screen: "SUMMARY", locale, freePacks: 5, extras: [{ name: locale === "ur" ? "مائیکرو نیوٹرینٹس کھاد" : "Micro Nutrients Fertilizer", amountPkr: 300 }], deliveryFeePkr: 250, totalPkr: 550 },
  { screen: "PAYMENT", locale, advancePkr: 550, codPkr: 675, codFeePkr: 125 }
];
beforeAll(async () => { await prepareLabelRenderer(readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm")); });

describe("visual checkout cards", () => {
  it.each(["en", "ur"] as const)("renders OFFER, SUMMARY and PAYMENT in %s as real PNG headers, small and fast", async (locale) => {
    mkdirSync("../.audit-local/previews-task118", { recursive: true });
    for (const card of cards(locale)) {
      const rendered = await renderCheckoutCard(card);
      expect(PNG.every((value, index) => rendered.png[index] === value)).toBe(true);
      expect(rendered.width).toBe(800);
      expect(rendered.height).toBeGreaterThan(300);
      expect(rendered.png.length).toBeLessThan(400_000);
      writeFileSync(`../.audit-local/previews-task118/${card.screen.toLowerCase()}-${locale}.png`, rendered.png);
    }
  });
  it("draws the actual amounts, in each language's currency form, and no chat chrome or fallback paragraph", () => {
    const en = cards("en").map(checkoutCardSvg).join(" "), ur = cards("ur").map(checkoutCardSvg).join(" ");
    for (const value of ["Rs.250", "Rs.550", "Rs.675", "Rs.125", "Rs.300"]) expect(en).toContain(value);
    expect(ur).not.toMatch(/Rs\.|PKR/);
    for (const value of ["250", "550", "675", "125", "300"]) expect(ur).toContain(`>${value}</text>`);
    expect(ur).toContain("روپے");
    expect(ur).toContain("ڈلیوری پر ادائیگی");
    expect(`${en} ${ur}`).not.toMatch(/30 minutes|30 منٹ|18:16|Type a message/i);
  });
  it("shows only enabled payment methods and none when none are enabled (Bank Transfer hidden while off)", () => {
    const base = { screen: "OFFER", locale: "en", startingDeliveryFeePkr: 250 } as const;
    const some = checkoutCardSvg({ ...base, methods: ["JAZZCASH", "EASYPAISA"] });
    expect(some).toContain("JazzCash"); expect(some).toContain("Easypaisa"); expect(some).not.toContain("Bank Transfer");
    expect(checkoutCardSvg({ ...base, methods: [] })).not.toContain("Easy Advance payment");
  });
  it("emphasises Advance through the actual lower cost", () => {
    expect(checkoutCardSvg({ screen: "PAYMENT", locale: "en", advancePkr: 550, codPkr: 675, codFeePkr: 125 })).toContain("Rs.125");
    expect(checkoutCardSvg({ screen: "PAYMENT", locale: "en", advancePkr: 550, codPkr: 675, codFeePkr: 125 })).toContain("less than COD");
  });
  it("fails closed on an invalid amount and falls back (undefined header) on any rendering failure", async () => {
    expect(() => checkoutCardSvg({ screen: "PAYMENT", locale: "en", advancePkr: -1, codPkr: 1, codFeePkr: 125 })).toThrow("VISUAL_CARD_AMOUNT_INVALID");
    expect(await checkoutHeaderImage({ screen: "PAYMENT", locale: "en", advancePkr: Number.NaN, codPkr: 1, codFeePkr: 125 })).toBeUndefined();
    const ok = await checkoutHeaderImage(cards("en")[2]!);
    expect(ok?.mimeType).toBe("image/png");
  });
  it("benchmarks rendering (cold and cached)", async () => {
    const timings: number[] = [];
    for (let index = 0; index < 5; index += 1) { const started = performance.now(); await renderCheckoutCard({ screen: "SUMMARY", locale: "ur", freePacks: 5, extras: [], deliveryFeePkr: 200 + index, totalPkr: 200 + index }); timings.push(performance.now() - started); }
    const cachedStart = performance.now(); await renderCheckoutCard({ screen: "SUMMARY", locale: "ur", freePacks: 5, extras: [], deliveryFeePkr: 200, totalPkr: 200 }); 
    // eslint-disable-next-line no-console -- benchmark evidence for the release report
    console.info("VISUAL_BENCH_MS", JSON.stringify({ cold: timings.map((value) => Math.round(value)), cached: Math.round(performance.now() - cachedStart) }));
    expect(Math.max(...timings)).toBeLessThan(2000);
  });
});
