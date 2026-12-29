import { afterEach, describe, expect, it, vi } from "vitest";
import { createWhatsAppProvider, formatPkr, localizeUrduCurrency, formatCustomerOrderStatus, provinceDeliveryListRows } from "@gfs/core";
import { orderIntentCodConfirmationText, orderIntentCodFallbackConfirmedText, orderIntentFallbackNotice, orderIntentOptionRows, orderIntentPaymentMessage, orderIntentStatusLine } from "../apps/api/src/order-intent";
import { paymentReceivedText } from "../apps/api/src/payment-confirmation";

// GFS-URDU-CURRENCY-001: English keeps Rs.250; Urdu is always 250 روپے. No Rs. or PKR may reach an Urdu customer.
const LEAK = /(?<![A-Za-z0-9-])(Rs\.|PKR)(?![A-Za-z0-9-])/;

describe("GFS-URDU-CURRENCY-001", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("formats by locale and never touches identifiers", () => {
    expect(formatPkr("en", 250)).toBe("Rs.250");
    expect(formatPkr("ur", 250)).toBe("250 روپے");
    expect(localizeUrduCurrency("ادا کریں Rs.250 اور PKR 1,250 اور Rs. 375 اور PKR125 اور 500 PKR")).toBe("ادا کریں 250 روپے اور 1,250 روپے اور 375 روپے اور 125 روپے اور 500 روپے");
    expect(localizeUrduCurrency("ٹریکنگ GFS-VPL-2612-0004 TID 123456789012 آرڈر FS-ABCD-0000-RS12")).toBe("ٹریکنگ GFS-VPL-2612-0004 TID 123456789012 آرڈر FS-ABCD-0000-RS12");
    expect(localizeUrduCurrency("Pay Rs.250 or PKR 300")).toBe("Pay Rs.250 or PKR 300");
  });

  it("renders every Urdu customer text without Rs. or PKR and keeps English unchanged", () => {
    const urdu = [
      orderIntentPaymentMessage("ur", "FS-TEST-0001", 250, 375, 125, true), orderIntentPaymentMessage("ur", "FS-TEST-0001", 250, 375, 125), orderIntentPaymentMessage("ur", "FS-TEST-0001", 250, undefined, 125),
      orderIntentStatusLine("ur", "10 منٹ", 250, 375), orderIntentFallbackNotice("ur", 375), orderIntentCodFallbackConfirmedText("FS-TEST-0001", 375, "ur"), orderIntentCodConfirmationText("FS-TEST-0001", 375, "ur"),
      ...orderIntentOptionRows("ur", 250, 375).map((row) => row.title), paymentReceivedText(250, "FS-TEST-0001", "ur"),
      ...provinceDeliveryListRows([{ province: "Punjab", delivery_fee_pkr: 250 }], "ur").map((row) => row.description),
      formatCustomerOrderStatus({ orderNumber: "FS-TEST-0001", state: "COD_PENDING", paymentStatus: "PENDING", codQuotedTotalPkr: 375, totalPayablePkr: 250 } as never, "ur")
    ];
    for (const text of urdu) expect(text, text).not.toMatch(LEAK);
    expect(orderIntentPaymentMessage("ur", "FS-TEST-0001", 250, 375, 125, true)).toContain("250 روپے");
    expect(orderIntentPaymentMessage("en", "FS-TEST-0001", 250, 375, 125, true)).toContain("Rs.250");
    expect(orderIntentOptionRows("en", 250, 375).map((row) => row.title)).toEqual(["Pay Advance Rs.250", "Pay COD Rs.375"]);
  });

  it("keeps Urdu button titles within the 20-character Meta limit for every supported amount", () => {
    for (let advance = 1; advance <= 99999; advance += advance < 2000 ? 1 : 997) {
      for (const title of orderIntentOptionRows("ur", advance, advance + 125).map((row) => row.title)) expect([...title].length, title).toBeLessThanOrEqual(20);
    }
    for (const title of ["جاز کیش", "ایزی پیسہ", "بینک ٹرانسفر"]) expect([...title].length).toBeLessThanOrEqual(20);
  });

  it("guards every outbound Urdu payload at the provider: text, caption, buttons, list rows and template parameters", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { body?: string }) => { sent.push(JSON.parse(String(init?.body ?? "{}"))); return new Response(JSON.stringify({ messages: [{ id: "wamid.synthetic" }] }), { status: 200 }); }));
    const provider = createWhatsAppProvider("meta", { enabled: true, phoneNumberId: "1", accessToken: "synthetic" });
    await provider.sendText("923000000001", "قیمت Rs.250 ہے");
    await provider.sendInteractive("923000000001", "رقم PKR 375", [{ id: "PAY_COD", title: "ایڈوانس Rs.375" }]);
    await provider.sendList("923000000001", "فیس Rs. 250", "انتخاب", [{ id: "P", title: "پنجاب", description: "ڈلیوری فیس: Rs. 250" }]);
    await provider.sendTemplate("923000000001", "synthetic_template", ["PKR 375"], "ur");
    const serialized = JSON.stringify(sent);
    expect(serialized.match(LEAK)?.input?.slice(Math.max(0, (serialized.match(LEAK)?.index ?? 0) - 80), (serialized.match(LEAK)?.index ?? 0) + 40) ?? "").toBe("");
    expect(serialized).toContain("250 روپے");
    expect(serialized).toContain("ایڈوانس 375 روپے");
  });
});

describe("English outbound currency (GFS-FLOW-LIVE-ACCEPTANCE-001)", () => {
  it("writes Rs. for every PKR amount and leaves identifiers and Urdu handling alone", async () => {
    const { localizeOutboundCurrency } = await import("../packages/core/src/currency");
    expect(localizeOutboundCurrency("Pay PKR 600 to Garden Shop. Fee PKR125, total 700 PKR.")).toBe("Pay Rs.600 to Garden Shop. Fee Rs.125, total Rs.700.");
    expect(localizeOutboundCurrency("Delivery Fee: PKR \u2066350\u2069")).toBe("Delivery Fee: Rs.\u2066350\u2069");
    expect(localizeOutboundCurrency("Order FS-PKR2-9XZK, currency PKR.")).toBe("Order FS-PKR2-9XZK, currency PKR.");
    expect(localizeOutboundCurrency("کل PKR 250")).toBe("کل 250 روپے");
  });
});
