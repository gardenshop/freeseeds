import { afterEach, expect, it, vi } from "vitest";
import { MetaWhatsAppProvider } from "../packages/core/src/provider";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("logs only Meta's numeric codes for a rejected send", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: 131009, error_subcode: 2494010, message: "bad 923000000009", error_data: { details: "923000000009" } } }), { status: 400 })));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const provider = new MetaWhatsAppProvider({ enabled: true, graphVersion: "v26.0", phoneNumberId: "synthetic-phone", accessToken: "synthetic-token" });
  await expect(provider.sendText("923000000009", "synthetic body")).rejects.toThrow("META_MESSAGE_SEND_400");
  expect(warn.mock.calls).toEqual([["META_SEND_REJECTED", 400, 131009, 2494010]]);
});
