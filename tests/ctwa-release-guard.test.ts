import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { configureCtwaAttribution, ctwaAttributionEnabled, minimizeCtwaReferral, recordCtwaTouches } from "../packages/core/src/ctwa-attribution";
import { MetaWhatsAppProvider } from "../packages/core/src/provider";

// Release guard: production captures Click-to-WhatsApp referrals. A release that drops any link of
// that chain loses ad attribution silently, so it must fail here. Behaviour is covered end to end in
// guided-lead-only.test.ts (META-CTWA-ATTRIBUTION-001).
const source = (path: string) => readFileSync(path, "utf8");

describe("release guard: Click-to-WhatsApp referral capture is present", () => {
  it("keeps the webhook, order and migration wiring", () => {
    const api = source("apps/api/src/index.ts");
    expect(api).toMatch(/configureCtwaAttribution\(c\.env\.CTWA_ATTRIBUTION_CAPTURE\)/);
    expect(api).toMatch(/await recordCtwaTouches\(c\.env\.DB,/);
    expect(source("packages/core/src/flow.ts")).toMatch(/await getFirstCtwaTouch\(/);
    expect(existsSync("migrations/0070_ctwa_attribution_touches.sql")).toBe(true);
  });

  it("still reads the click and ad identifiers from an inbound message", () => {
    const provider = new MetaWhatsAppProvider({} as never);
    const [event] = provider.parseInboundEvent({ entry: [{ changes: [{ value: { messages: [{
      from: "923001234567", id: "synthetic-guard", timestamp: "1790000000", type: "text", text: { body: "synthetic" },
      referral: { ctwa_clid: "synthetic-click", source_id: "synthetic-ad", source_type: "ad" }
    }] } }] }] });
    expect(minimizeCtwaReferral(event?.referral)).toMatchObject({ ctwaClid: "synthetic-click", sourceId: "synthetic-ad" });
    expect(typeof recordCtwaTouches).toBe("function");
  });

  it("is enabled by the CTWA_ATTRIBUTION_CAPTURE value \"true\" only", () => {
    configureCtwaAttribution("true");
    expect(ctwaAttributionEnabled()).toBe(true);
    configureCtwaAttribution(undefined);
    expect(ctwaAttributionEnabled()).toBe(false);
  });
});
