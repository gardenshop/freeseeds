import { afterEach, describe, expect, it, vi } from "vitest";
import admin, { productionAdminWhatsAppProvider } from "../apps/admin/src/index";

const testRecipient = "15555550101";
const ordinaryRecipient = "15555550102";
const accessHeaders = { "cf-access-authenticated-user-email": "admin@example.test", "content-type": "application/json" };

afterEach(() => vi.unstubAllGlobals());

function testEnv(overrides: Record<string, unknown> = {}) {
  return {
    DEPLOYMENT_STATE: "PRODUCTION_INTEGRATION_READY",
    ADMIN_EMAIL: "admin@example.test",
    META_PROVIDER_ENABLED: "true",
    META_GRAPH_VERSION: "v26.0",
    META_PHONE_NUMBER_ID: "synthetic-phone-id",
    META_WABA_ID: "synthetic-waba-id",
    META_APP_ID: "synthetic-app-id",
    META_ACCESS_TOKEN: "synthetic-provider-token",
    WHATSAPP_TEST_RELAY_ENABLED: "true",
    WHATSAPP_TEST_RECIPIENT: testRecipient,
    DB: { prepare: () => { throw new Error("ADMIN_DIAGNOSTIC_MUST_NOT_QUERY_D1"); } },
    RECEIPTS: { get: async () => null },
    ...overrides
  } as never;
}

describe("production Admin relay safeguards", () => {
  it("blocks the exact test recipient before every provider send or upload and permits ordinary recipients", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => String(input).endsWith("/media")
      ? Response.json({ id: "synthetic-media-id" })
      : Response.json({ messages: [{ id: "synthetic-message-id" }] }));
    vi.stubGlobal("fetch", fetcher);
    const provider = productionAdminWhatsAppProvider(testEnv());
    const image = { body: new ArrayBuffer(1), mimeType: "image/jpeg" as const };
    const qr = { body: new ArrayBuffer(1), mimeType: "image/png" };
    const sends = [
      () => provider.sendText(testRecipient, "synthetic"),
      () => provider.sendImage(testRecipient, "synthetic", image),
      () => provider.sendInteractive(testRecipient, "synthetic", [], image),
      () => provider.sendList(testRecipient, "synthetic", "open", [], image),
      () => provider.sendTemplate(testRecipient, "synthetic", []),
      () => provider.sendFlow(testRecipient, "synthetic-flow", "synthetic-token"),
      () => provider.sendPaymentInstructions(testRecipient, "synthetic", qr),
      () => provider.sendPaymentQr(testRecipient, qr),
      () => provider.sendConfirmation(testRecipient, "synthetic")
    ];
    for (const send of sends) await expect(send()).rejects.toThrow("WHATSAPP_TEST_RECIPIENT_ROUTED_TO_CANDIDATE");
    expect(fetcher).not.toHaveBeenCalled();
    await expect(provider.sendText(ordinaryRecipient, "synthetic ordinary")).resolves.toEqual({ providerMessageId: "synthetic-message-id" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const failClosed = productionAdminWhatsAppProvider(testEnv({ WHATSAPP_TEST_RECIPIENT: undefined }));
    await expect(failClosed.sendText(ordinaryRecipient, "synthetic")).rejects.toThrow("WHATSAPP_TEST_RELAY_CONFIGURATION_INVALID");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("disables fixed-recipient Admin diagnostics before D1 or Graph writes while the relay is active", async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    const paths = [
      "/api/meta-activation/actions/send-welcome-media-test",
      "/api/meta-activation/actions/retry-failed-reply",
      "/api/meta-activation/actions/send-flow-test"
    ];
    for (const path of paths) {
      const response = await admin.fetch(new Request(`https://admin.example.test${path}`, { method: "POST", headers: accessHeaders, body: "{}" }), testEnv());
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "META_DIAGNOSTIC_SEND_DISABLED_DURING_RELAY" });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("refuses the direct Meta send-test action during relay even though its recipient is fixed in the base source", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("subscribed_apps")) return Response.json({ data: [] });
      if (url.includes("permissions")) return Response.json({ data: [] });
      return Response.json({ id: "synthetic-phone-id", status: "CONNECTED" });
    });
    vi.stubGlobal("fetch", fetcher);
    const response = await admin.fetch(new Request("https://admin.example.test/api/meta-activation/actions/send-test", { method: "POST", headers: accessHeaders, body: "{}" }), testEnv());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "META_ACTIONS_DISABLED_DURING_RELAY" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
