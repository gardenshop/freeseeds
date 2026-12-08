import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The Orders page reloads the open order only when renderList hands back the selected id.
describe("orders page detail refresh", () => {
  it("keeps the selected order id through the reconciliation wrapper", () => {
    const source = readFileSync("apps/admin/src/index.ts", "utf8");
    expect(source).toContain("const id=pendingReconRenderList(data);if(tab!=='reconcile')return id;");
    expect(source).toContain("writes, or messages';return id}");
    expect(source).toContain("const id=renderList(data);syncUrl();if(id)await show(id)");
  });
});
