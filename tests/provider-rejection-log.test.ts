import { afterEach, expect, it, vi } from "vitest";
import { MetaWhatsAppProvider } from "../packages/core/src/provider";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("logs only Meta's numeric codes for a rejected send", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: 131009, error_subcode: 2494010, message: "bad 923000000009", error_data: { details: "923000000009" } } }), { status: 400 })));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const provider = new MetaWhatsAppProvider({ enabled: true, graphVersion: "v26.0", phoneNumberId: "synthetic-phone", accessToken: "synthetic-token" });
  await expect(provider.sendText("923000000009", "synthetic body")).rejects.toMatchObject({ message: "META_MESSAGE_SEND_400", meta: { metaCode: 131009, metaSubcode: 2494010 } });
  expect(warn.mock.calls).toEqual([["META_SEND_REJECTED", 400, 131009, 2494010]]);
});

it("never puts an image header on a list message", async () => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ messages: [{ id: "wamid.synthetic" }] }), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const provider = new MetaWhatsAppProvider({ enabled: true, graphVersion: "v26.0", phoneNumberId: "synthetic-phone", accessToken: "synthetic-token" });
  await provider.sendList("923000000009", "synthetic body", "Choose", [{ id: "A", title: "One" }], { bytes: new Uint8Array([1]), mimeType: "image/png" } as never);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(String(fetcher.mock.calls[0]![0])).toContain("/messages");
  expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body)).interactive.header).toBeUndefined();
});
