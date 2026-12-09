// Task077: official tracking link, article validation and the operator follow-up flag (synthetic).
import { describe, expect, it } from "vitest";
import { normalizeArticleId, pakistanPostViewUrl, postalFollowUp } from "../packages/core/src/postal";

const now = new Date("2026-12-20T12:00:00.000Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

describe("official tracking link and article numbers", () => {
  it("builds the official page link only from a valid article", () => {
    expect(pakistanPostViewUrl("VPL00000001")).toBe("https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=VPL00000001");
    expect(normalizeArticleId(" vpl 0000-0001 ")).toBe("VPL00000001");
    expect(normalizeArticleId("RG123456789PK")).toBe("RG123456789PK");
    for (const bad of ["GFS-20261209-0001", "VPL1234", "", null, undefined, "VPL00000001; DROP"]) expect(normalizeArticleId(bad)).toBeNull();
  });
  it("encodes anything unexpected so the link cannot be altered", () => {
    expect(pakistanPostViewUrl("A&B=1")).toBe("https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=A%26B%3D1");
  });
});

describe("operator follow-up flag", () => {
  it("flags a quiet in-transit shipment after five days, not before", () => {
    expect(postalFollowUp("IN_TRANSIT", ago(4), now)).toEqual({ needed: false, idleDays: 4 });
    expect(postalFollowUp("IN_TRANSIT", ago(5), now)).toEqual({ needed: true, idleDays: 5 });
  });
  it("flags a parcel at the destination or out for delivery after three days", () => {
    for (const status of ["OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED", "AVAILABLE_FOR_COLLECTION", "RETURN_INITIATED"]) {
      expect(postalFollowUp(status, ago(2), now).needed).toBe(false);
      expect(postalFollowUp(status, ago(3), now).needed).toBe(true);
    }
  });
  it("never flags a closed shipment or one without a recorded time", () => {
    expect(postalFollowUp("DELIVERED", ago(30), now).needed).toBe(false);
    expect(postalFollowUp("RETURNED", ago(30), now).needed).toBe(false);
    expect(postalFollowUp("IN_TRANSIT", null, now).needed).toBe(false);
    expect(postalFollowUp("IN_TRANSIT", "not a date", now).needed).toBe(false);
  });
});
