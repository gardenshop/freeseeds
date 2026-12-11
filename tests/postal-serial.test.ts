import { describe, expect, it } from "vitest";
import { isArticleNumber, publicArticleNumber, PUBLIC_ARTICLE_SQL } from "../packages/core/src/tracking-allocation";

describe("GFS-POSTAL-SERIAL-001 public article number", () => {
  it("is exactly 11 characters and derived from prefix, month and sequence", () => {
    expect(publicArticleNumber("VPL", "2612", 1)).toBe("VPL26120001");
    expect(publicArticleNumber("RGL", "2701", 9999)).toBe("RGL27019999");
    expect(publicArticleNumber("VPL", "2612", 13)).toHaveLength(11);
  });
  it("rejects invalid months, sequences and shapes", () => {
    expect(() => publicArticleNumber("VPL", "2613", 1)).toThrow();
    expect(() => publicArticleNumber("VPL", "2600", 1)).toThrow();
    expect(() => publicArticleNumber("VPL", "2612", 0)).toThrow();
    expect(() => publicArticleNumber("VPL", "2612", 10000)).toThrow();
    for (const bad of ["GFS-VPL-2612-0001", "VPL 2612 0001", "VPL2612-0001", "VPL26120000", "VPL26130001", "XYZ26120001", "VPL261200011", "vpl26120001"]) expect(isArticleNumber(bad)).toBe(false);
    for (const good of ["VPL26120001", "RGL26129999"]) expect(isArticleNumber(good)).toBe(true);
  });
  it("derives the same public number for the existing legacy rows in SQL", () => {
    expect(PUBLIC_ARTICLE_SQL("t")).toBe("t.prefix||t.month||printf('%04d',t.sequence)");
  });
});
