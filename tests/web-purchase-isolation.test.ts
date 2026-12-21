import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** GFS-WEB-035: the website Purchase sender is separate from the WhatsApp conversion outbox and its release switch. */
describe("website Purchase sender isolation", () => {
  const sender = readFileSync("apps/web-intake/src/meta.ts", "utf8");

  it("does not read the WhatsApp release switch", () => {
    expect(sender).not.toContain("RELEASE_CAPI_TRANSMISSION_ENABLED");
    expect(sender).not.toMatch(/capi_events|outbox_jobs/);
  });

  it("sends only to the website dataset path with its own flag, and only for money recorded by Admin", () => {
    expect(sender).toContain("META_CAPI_ENABLED");
    expect(sender).toMatch(/payment_status\s*=\s*'PAID'|PAID/);
    expect(sender).toMatch(/approved_at/);
    expect(sender).toMatch(/events_received/);
  });
});
