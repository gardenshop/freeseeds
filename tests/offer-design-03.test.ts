import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyOfferDesign03, OFFER_DESIGN_03_FILENAME, OFFER_DESIGN_03_SHA256, sendOfferDesign03WithFallback } from "../apps/api/src/offer-design-03";

const welcome = { buttons: [{ id: "LANG_EN", title: "English" }, { id: "LANG_UR", title: "اردو" }] };
const offerEn = { buttons: [{ id: "CONTINUE_ORDER", title: "Continue Order" }, { id: "CANCEL_OFFER", title: "Cancel Offer" }] };
const offerUr = { buttons: [{ id: "CONTINUE_ORDER", title: "آرڈر جاری رکھیں" }, { id: "CANCEL_OFFER", title: "آفر منسوخ کریں" }] };
const flowV2Entry = { buttons: [{ id: "CONTINUE_ORDER", title: "آرڈر جاری رکھیں" }, { id: "LANG_EN", title: "English" }] };
const sha = (body: ArrayBuffer) => createHash("sha256").update(Buffer.from(body)).digest("hex");

describe("Offer Design 03: image-only, off by default", () => {
  it.each(["CONVERSATION_OFFER", "LANGUAGE_SELECTION"])("returns the identical options object when off (%s)", (kind) => {
    for (const options of [offerEn, offerUr, flowV2Entry, welcome]) {
      expect(applyOfferDesign03({ enabled: false, kind, options })).toBe(options);
    }
  });

  it.each([["en", offerEn], ["ur", offerUr]] as const)("attaches the approved header to the %s OFFER with the same buttons", (_locale, options) => {
    const result = applyOfferDesign03({ enabled: true, kind: "CONVERSATION_OFFER", options });
    expect(result.buttons).toBe(options.buttons);
    expect(result.image?.mimeType).toBe("image/jpeg");
    expect(result.image?.filename).toBe(OFFER_DESIGN_03_FILENAME);
    expect(Buffer.from(result.image!.body).subarray(0, 3).toString("hex")).toBe("ffd8ff");
    expect(sha(result.image!.body)).toBe(OFFER_DESIGN_03_SHA256);
  });

  it("attaches the header to the Flow V2 Urdu entry and keeps its Continue and English routes", () => {
    const result = applyOfferDesign03({ enabled: true, kind: "LANGUAGE_SELECTION", options: flowV2Entry });
    expect(result.buttons).toBe(flowV2Entry.buttons);
    expect(sha(result.image!.body)).toBe(OFFER_DESIGN_03_SHA256);
  });

  it("leaves the welcome (published bilingual text and image) untouched", () => {
    const withImage = { ...welcome, image: { body: new ArrayBuffer(4), mimeType: "image/png" as const, filename: "welcome.png" } };
    expect(applyOfferDesign03({ enabled: true, kind: "LANGUAGE_SELECTION", options: withImage })).toBe(withImage);
  });

  it("never touches delivery, summary, payment, lists, flows or unknown combinations", () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["CONVERSATION_REPLY", offerEn],
      ["CONVERSATION_REVIEW", { buttons: [{ id: "PLACE_ORDER", title: "Confirm Order" }, { id: "BACK", title: "Back" }] }],
      ["CONVERSATION_REPLY", { buttons: [{ id: "PAY_ADVANCE", title: "Pay Advance Rs.350" }, { id: "PAY_COD", title: "Pay COD Rs.475" }] }],
      ["CONVERSATION_OFFER", flowV2Entry],
      ["CONVERSATION_OFFER", { ...offerEn, flow: { id: "existing" } }],
      ["CONVERSATION_OFFER", { ...offerEn, list: { buttonText: "x", rows: [] } }],
      ["CONVERSATION_OFFER", { buttons: [...offerEn.buttons, { id: "SUPPORT", title: "Support" }] }],
      ["CONVERSATION_OFFER", {}],
    ];
    for (const [kind, options] of cases) expect(applyOfferDesign03({ enabled: true, kind, options })).toBe(options);
  });

  it("gives every message its own copy of the approved bytes", () => {
    const first = applyOfferDesign03({ enabled: true, kind: "CONVERSATION_OFFER", options: offerEn }).image!;
    new Uint8Array(first.body).fill(0);
    const second = applyOfferDesign03({ enabled: true, kind: "CONVERSATION_OFFER", options: offerEn }).image!;
    expect(sha(second.body)).toBe(OFFER_DESIGN_03_SHA256);
  });

  it("contains no customer wording of its own (GFS-APPROVED-CONTENT-001)", () => {
    const source = readFileSync("apps/api/src/offer-design-03.ts", "utf8");
    expect(source).not.toMatch(/[\u0600-\u06FF]/);
    expect(source).not.toMatch(/Seed Packets|Delivery charges|Welcome to/);
  });
});

describe("Offer Design 03: media fallback", () => {
  const image = applyOfferDesign03({ enabled: true, kind: "CONVERSATION_OFFER", options: offerEn }).image!;

  it.each(["META_MEDIA_UPLOAD_RETRYABLE", "META_MEDIA_UPLOAD_400"])("sends the same text and buttons without the header after %s", async (code) => {
    const calls: boolean[] = [];
    const result = await sendOfferDesign03WithFallback(image, async (header) => {
      calls.push(Boolean(header));
      if (header) throw new Error(code);
      return "sent";
    });
    expect(result).toBe("sent");
    expect(calls).toEqual([true, false]);
  });

  it.each(["META_MESSAGE_ACCEPTANCE_UNKNOWN", "META_MESSAGE_SEND_429", "META_MESSAGE_SEND_400"])("never retries after %s", async (code) => {
    let calls = 0;
    await expect(sendOfferDesign03WithFallback(image, async () => { calls++; throw new Error(code); })).rejects.toThrow(code);
    expect(calls).toBe(1);
  });
});
