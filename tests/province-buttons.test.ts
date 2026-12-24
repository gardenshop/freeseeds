import { describe, expect, it } from "vitest";
import { provinceDeliveryButtons, provinceFeeGroups, resolveProvinceFromDetails } from "../packages/core/src/province-buttons";

const rows = [["AJK", 300], ["Balochistan", 350], ["Gilgit Baltistan", 300], ["Islamabad", 300], ["KPK", 300], ["Punjab", 250], ["Sindh", 300]].map(([province, fee]) => ({ province: String(province), delivery_fee_pkr: Number(fee) }));
const enabled = rows.map((row) => row.province);

describe("Task143 province buttons", () => {
  it("groups the seven provinces by fee in display order", () => {
    expect(provinceFeeGroups(rows)).toEqual([
      { feePkr: 250, provinces: ["Punjab"] },
      { feePkr: 300, provinces: ["Sindh", "Islamabad", "Gilgit Baltistan", "KPK", "AJK"] },
      { feePkr: 350, provinces: ["Balochistan"] }
    ]);
  });

  it("builds exact EN and UR titles within 20 characters", () => {
    expect(provinceDeliveryButtons(rows, "en")?.buttons.map((b) => b.title)).toEqual(["Punjab Rs.250", "SD/ISB/GB/KP/AJK 300", "Balochistan Rs.350"]);
    expect(provinceDeliveryButtons(rows, "ur")?.buttons.map((b) => b.title)).toEqual(["پنجاب 250 روپے", "دیگر علاقے 300 روپے", "بلوچستان 350 روپے"]);
  });

  it("follows tariff changes and refuses layouts that do not fit", () => {
    const changed = rows.map((row) => row.province === "Punjab" ? { ...row, delivery_fee_pkr: 260 } : row);
    expect(provinceDeliveryButtons(changed, "en")?.buttons[0].title).toBe("Punjab Rs.260");
    expect(provinceDeliveryButtons(rows.map((row) => row.province === "Sindh" ? { ...row, delivery_fee_pkr: 275 } : row), "en")).toBeUndefined();
    expect(provinceDeliveryButtons([...rows, { province: "Synthetic Province", delivery_fee_pkr: 300 }], "en")).toBeUndefined();
    expect(provinceDeliveryButtons([], "en")).toBeUndefined();
    expect(provinceDeliveryButtons(rows.map((row) => ({ ...row, delivery_fee_pkr: -1 })), "en")).toBeUndefined();
  });

  it.each([
    [{ city: "Karachi" }, "Sindh"], [{ city: "کراچی" }, "Sindh"], [{ city: "Islamabad" }, "Islamabad"], [{ city: "Skardu" }, "Gilgit Baltistan"],
    [{ city: "Peshawar" }, "KPK"], [{ city: "Mardan" }, "KPK"], [{ city: "Muzaffarabad" }, "AJK"], [{ city: "Quetta" }, "Balochistan"], [{ city: "Lahore" }, "Punjab"],
    [{ city: "Synthetic Town", address: "Street 4, Hyderabad Sindh" }, "Sindh"], [{ city: "Synthetic Town", address: "Mirpur, Azad Kashmir" }, "AJK"]
  ])("resolves %o to %s", (details, province) => {
    expect(resolveProvinceFromDetails(enabled, details)).toBe(province);
  });

  it.each([[{ city: "Synthetic Town" }], [{ city: "Lahore Karachi" }], [{ city: "", address: "" }], [{ city: "Synthetic Town", address: "Peshawar Road, Quetta" }]])("does not guess for %o", (details) => {
    expect(resolveProvinceFromDetails(enabled, details)).toBeUndefined();
  });
});
