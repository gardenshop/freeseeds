import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS, code128Svg, code128Values } from "../apps/admin/src/code128";

describe("Code 128 labels", () => {
  it("holds a structurally valid symbol table", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    for (const pattern of CODE128_PATTERNS.slice(0, 106)) {
      const widths = [...pattern].map(Number);
      expect(widths).toHaveLength(6);
      expect(widths.reduce((sum, width) => sum + width, 0)).toBe(11);
      // Every Code 128 symbol has an even total bar width.
      expect((widths[0]! + widths[2]! + widths[4]!) % 2).toBe(0);
    }
    expect(CODE128_PATTERNS[106]).toBe("2331112");
  });

  it("encodes set B with its checksum and refuses unprintable text", () => {
    // start 104; P=48 J=42 1=17; (104 + 48*1 + 42*2 + 17*3) % 103 = 81
    expect(code128Values("PJ1")).toEqual([104, 48, 42, 17, 81, 106]);
    expect(code128Svg("PJ1")).toContain("<rect");
    expect(code128Values("")).toBeUndefined();
    expect(code128Svg("اردو")).toBe("");
  });
});
