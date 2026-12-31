// GFS-COEX-LABEL-LOCK-001: provincial delivery estimates. All dates are synthetic.
import { describe, expect, it } from "vitest";
import { deliveryEstimateLine, holidayCalendar } from "../packages/core/src/delivery-estimate";
import { fulfillmentNoticeText } from "../apps/api/src/order-fulfillment";
import { planShipmentNotification } from "../apps/api/src/postal-sync";

const open = holidayCalendar("", "2027-12-31");
// Monday 4 January 2027, noon in Pakistan.
const monday = "2027-01-04T07:00:00.000Z";

describe("delivery estimate", () => {
  it.each([["Punjab", 2, 3], ["Islamabad", 2, 3], ["Sindh", 3, 4], ["KPK", 3, 5], ["Khyber Pakhtunkhwa", 3, 5], ["AJK", 3, 5], ["Gilgit Baltistan", 3, 5], ["GB", 3, 5]])("%s: %i to %i working days before dispatch", (province, low, high) => {
    expect(deliveryEstimateLine("en", province)).toBe(`Estimated delivery: ${low}–${high} working days after dispatch.`);
    expect(deliveryEstimateLine("ur", province)).toBe(`متوقع ترسیل: روانگی کے بعد ${low} سے ${high} کام کے دن۔`);
  });

  it.each(["Balochistan", "Unknown Province", "", undefined])("says nothing for %s", (province) => {
    expect(deliveryEstimateLine("en", province)).toBeNull();
    expect(deliveryEstimateLine("en", province, { at: monday, calendar: open })).toBeNull();
  });

  it("states dates from the dispatch day", () => {
    expect(deliveryEstimateLine("en", "Punjab", { at: monday, calendar: open })).toBe("Estimated delivery: 6 January – 7 January.");
    expect(deliveryEstimateLine("ur", "Sindh", { at: monday, calendar: open })).toBe("متوقع ترسیل: 7 جنوری سے 8 جنوری۔");
  });

  it("skips Sunday, fixed holidays and configured holidays", () => {
    // Friday 8 January: Saturday 9 is counted, Sunday 10 is not.
    expect(deliveryEstimateLine("en", "Punjab", { at: "2027-01-08T07:00:00.000Z", calendar: open })).toBe("Estimated delivery: 11 January – 12 January.");
    // Monday 22 March: 23 March is Pakistan Day.
    expect(deliveryEstimateLine("en", "Punjab", { at: "2027-03-22T07:00:00.000Z", calendar: open })).toBe("Estimated delivery: 25 March – 26 March.");
    expect(deliveryEstimateLine("en", "Punjab", { at: monday, calendar: holidayCalendar("2027-01-05, 2027-01-06", "2027-12-31") })).toBe("Estimated delivery: 8 January – 9 January.");
  });

  it("uses the Pakistan calendar day of the dispatch", () => {
    // 20:00 UTC on Monday is already Tuesday in Pakistan.
    expect(deliveryEstimateLine("en", "Punjab", { at: "2027-01-04T20:00:00.000Z", calendar: open })).toBe("Estimated delivery: 7 January – 8 January.");
  });

  it("keeps the working-day range beyond the confirmed calendar, without one, or without a readable dispatch time", () => {
    const range = "Estimated delivery: 2–3 working days after dispatch.";
    expect(deliveryEstimateLine("en", "Punjab", { at: monday, calendar: holidayCalendar("", "2027-01-06") })).toBe(range);
    expect(deliveryEstimateLine("en", "Punjab", { at: monday, calendar: holidayCalendar() })).toBe(range);
    expect(deliveryEstimateLine("en", "Punjab", { at: "not a date", calendar: open })).toBe(range);
  });
});

describe("delivery estimate inside the existing notices", () => {
  const base = {
    orderNumber: "FS-SYNTHETIC-1", locale: "en" as const, currentStatus: "DISPATCHED" as const, trackingNumber: "VPL00000001", freeSendEligible: true, optedOut: false,
    province: "Punjab", calendar: open, events: [{ dedupeKey: "d", status: "DISPATCHED" as const, notified: false, occurredAt: monday }]
  };
  const text = (input: Parameters<typeof planShipmentNotification>[0]) => {
    const plan = planShipmentNotification(input);
    if (!plan.send) throw new Error(plan.reason);
    return plan.text;
  };

  it("adds the range to the article notice, and nothing for Balochistan or an unknown province", () => {
    for (const locale of ["en", "ur"] as const) {
      const plain = fulfillmentNoticeText(locale, "FS-1", "VPL00000001");
      expect(fulfillmentNoticeText(locale, "FS-1", "VPL00000001", "Sindh")).toBe(`${plain}\n${deliveryEstimateLine(locale, "Sindh")}`);
      expect(fulfillmentNoticeText(locale, "FS-1", "VPL00000001", "Balochistan")).toBe(plain);
    }
  });

  it("adds dates to the dispatch notice, also when transit arrives with it", () => {
    expect(text(base)).toContain("\nEstimated delivery: 6 January – 7 January.");
    expect(text({ ...base, locale: "ur" })).toContain("\nمتوقع ترسیل: 6 جنوری سے 7 جنوری۔");
    expect(text({ ...base, currentStatus: "IN_TRANSIT", events: [...base.events, { dedupeKey: "t", status: "IN_TRANSIT", notified: false, occurredAt: monday }] })).toContain("6 January – 7 January");
  });

  it("adds nothing without a confirmed dispatch event, after delivery or for Balochistan", () => {
    expect(text({ ...base, currentStatus: "IN_TRANSIT", events: [{ dedupeKey: "t", status: "IN_TRANSIT", notified: false, occurredAt: monday }] })).not.toContain("Estimated");
    expect(text({ ...base, currentStatus: "DELIVERED", events: [{ dedupeKey: "x", status: "DELIVERED", notified: false, occurredAt: monday }] })).not.toContain("Estimated");
    expect(text({ ...base, province: "Balochistan" })).not.toContain("Estimated");
  });

  it("leaves the approved template and its parameters unchanged", () => {
    const plan = planShipmentNotification({ ...base, freeSendEligible: false, templateEligible: true });
    expect(plan).toMatchObject({ send: true, template: { name: "gfs_shipment_dispatched", parameters: ["FS-SYNTHETIC-1", "VPL00000001"] } });
  });
});
