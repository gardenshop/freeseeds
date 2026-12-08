// D1 counts rows written by triggers in meta.changes, so a saved action must never be tested for exactly one row.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Admin write confirmation", () => {
  it("tests D1 row counts for zero versus more than zero only", () => {
    expect(readFileSync("apps/admin/src/index.ts", "utf8")).not.toMatch(/meta\??\.changes[^;&|]{0,8}?(===|!==)\s*1(?![0-9])/);
  });
});
