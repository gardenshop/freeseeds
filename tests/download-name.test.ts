import { describe, expect, it } from "vitest";
import { downloadName, pakistanStamp } from "../apps/admin/src/download-name";

describe("GFS-WEB-038 download names", () => {
  it("uses Pakistan date and time to the second", () => {
    expect(pakistanStamp(new Date("2026-12-22T09:14:01Z"))).toBe("2026-12-22_14-14-01");
    expect(pakistanStamp(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01_01-00-00");
  });
  it("is descriptive, has the right extension and can never carry a path or header-breaking character", () => {
    expect(downloadName("Orders", "csv", new Date("2026-12-22T09:14:01Z"))).toBe("GFS-Orders-2026-12-22_14-14-01.csv");
    expect(downloadName("Label-VPL26120001", "png", new Date("2026-12-22T09:14:01Z"))).toBe("GFS-Label-VPL26120001-2026-12-22_14-14-01.png");
    expect(downloadName('..\\evil"\r\nSet-Cookie: x', "csv", new Date("2026-12-22T09:14:01Z"))).toBe("GFS-evil-Set-Cookie-x-2026-12-22_14-14-01.csv");
    expect(downloadName("", "csv", new Date("2026-12-22T09:14:01Z"))).toBe("GFS-File-2026-12-22_14-14-01.csv");
  });
  it("two downloads a second apart never share a name", () => {
    expect(downloadName("Orders", "csv", new Date("2026-12-22T09:14:01Z"))).not.toBe(downloadName("Orders", "csv", new Date("2026-12-22T09:14:02Z")));
  });
});
