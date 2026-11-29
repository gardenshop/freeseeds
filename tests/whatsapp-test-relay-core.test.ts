import { afterEach, describe, expect, it, vi } from "vitest";
import { anonymizeTestWebhookPayload, createMetaActivationService, createWhatsAppProvider, createProductionRelayRecipientBlocker, createSignedTestRelayRequest, isolatedTestConversationKey, isolatedTestRelayUrl, splitTestWebhookPayload, validateAnonymizedTestWebhookPayload, validateSignedTestRelayRequest } from "@gfs/core";

const relayRecipient = "15555550101";
const ordinaryRecipient = "15555550102";
const relayUrl = "https://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp";

afterEach(() => vi.unstubAllGlobals());

describe("production relay protocol and recipient guard", () => {
  it("preserves ordinary payloads byte-for-byte when no test recipient is present", () => {
    const payload = { object: "whatsapp_business_account", entry: [{ id: "phone", changes: [{ field: "messages", value: { messaging_product: "whatsapp", messages: [{ id: "ordinary", from: ordinaryRecipient, type: "text" }] } }] }] };
    const result = splitTestWebhookPayload(payload, relayRecipient);
    expect(result).toEqual({ production: payload });
    expect(result.production).toBe(payload);
    expect(result.test).toBeUndefined();
  });

  it("splits mixed messages and statuses, strips test contact metadata from production, and preserves referral/pricing for the candidate", async () => {
    const payload = {
      object: "whatsapp_business_account",
      entry: [{ id: "phone", time: 7, changes: [{ field: "messages", value: {
        messaging_product: "whatsapp",
        metadata: { phone_number_id: "phone", display_phone_number: "business" },
        contacts: [{ wa_id: relayRecipient, profile: { name: "synthetic private" } }, { wa_id: ordinaryRecipient, profile: { name: "synthetic ordinary" } }],
        messages: [
          { id: "test-inbound", from: relayRecipient, type: "text", text: { body: "synthetic greeting" }, referral: { source_type: "ad", source_id: "synthetic-ad", ctwa_clid: "synthetic-clid" } },
          { id: "ordinary-inbound", from: ordinaryRecipient, type: "text", text: { body: "synthetic ordinary" } }
        ],
        statuses: [
          { id: "test-outbound", recipient_id: relayRecipient, status: "delivered", timestamp: "8", pricing: { billable: false, category: "service" }, conversation: { expiration_timestamp: "99" } },
          { id: "ordinary-outbound", recipient_id: ordinaryRecipient, status: "read", timestamp: "9" }
        ],
        errors: [{ code: 1, title: "discard when mixed" }]
      } }] }]
    };
    const result = splitTestWebhookPayload(payload, relayRecipient);
    expect(result.error).toBeUndefined();
    const productionValue = (result.production as typeof payload).entry[0]!.changes[0]!.value;
    const testValue = (result.test as typeof payload).entry[0]!.changes[0]!.value;
    expect(productionValue.messages?.map((message) => message.id)).toEqual(["ordinary-inbound"]);
    expect(productionValue.statuses?.map((status) => status.id)).toEqual(["ordinary-outbound"]);
    expect(productionValue.contacts?.map((contact) => contact.wa_id)).toEqual([ordinaryRecipient]);
    expect(productionValue.errors).toBeUndefined();
    expect(testValue.messages?.[0]).toMatchObject({ id: "test-inbound", referral: { source_type: "ad", ctwa_clid: "synthetic-clid" } });
    expect(testValue.statuses?.[0]).toMatchObject({ recipient_id: relayRecipient, pricing: { billable: false, category: "service" }, conversation: { expiration_timestamp: "99" } });
    expect(testValue.contacts).toBeUndefined();
    expect(JSON.stringify(result.production)).not.toContain("synthetic private");
    expect(JSON.stringify(result.production)).not.toContain(relayRecipient);
    const conversationKey = await isolatedTestConversationKey(relayRecipient, "synthetic-relay-hmac-secret-0123456789");
    const anonymized = anonymizeTestWebhookPayload(result.test, relayRecipient, conversationKey);
    expect(conversationKey).toMatch(/^ISOLATED_TEST:[a-f0-9]{64}$/);
    expect(JSON.stringify(anonymized)).not.toContain(relayRecipient);
    expect(JSON.stringify(anonymized)).not.toContain("synthetic private");
    expect(validateAnonymizedTestWebhookPayload(anonymized, conversationKey)).toBe(true);
  });

  it("fails closed on unclassifiable message payloads instead of forwarding them to production", () => {
    const payload = { object: "whatsapp_business_account", entry: [{ id: "phone", changes: [{ field: "messages", value: { messages: [{ id: "test", from: relayRecipient }], unrecognized: { body: "do not leak" } } }] }] };
    expect(splitTestWebhookPayload(payload, relayRecipient)).toEqual({ error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" });
  });

  it("restricts relay URLs to the isolated API webhook host and path", () => {
    expect(isolatedTestRelayUrl(relayUrl)).toBe(relayUrl);
    expect(isolatedTestRelayUrl("http://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp")).toBeUndefined();
    expect(isolatedTestRelayUrl("https://example.test/webhooks/whatsapp")).toBeUndefined();
    expect(isolatedTestRelayUrl(`${relayUrl}/extra`)).toBeUndefined();
    expect(isolatedTestRelayUrl(`${relayUrl}?next=https://example.test`)).toBeUndefined();
    expect(isolatedTestRelayUrl("https://user:pass@getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp")).toBeUndefined();
  });

  it("signs forwarded bodies and uses Access Service Auth without following login redirects", async () => {
    const signingSecret = "synthetic-relay-hmac-secret-0123456789";
    const request = await createSignedTestRelayRequest({ url: relayUrl, payload: { object: "whatsapp_business_account", entry: [] }, relaySecret: signingSecret, accessClientId: "synthetic-access-client-id", accessClientSecret: "synthetic-access-client-secret", nowMs: 1_800_000_000_000 });
    expect(request?.url).toBe(relayUrl);
    expect(request?.init).toMatchObject({ method: "POST", redirect: "manual" });
    const headers = new Headers(request?.init.headers);
    expect(headers.get("CF-Access-Client-Id")).toBe("synthetic-access-client-id");
    expect(headers.get("CF-Access-Client-Secret")).toBe("synthetic-access-client-secret");
    const rawBody = new TextEncoder().encode(String(request?.init.body)).buffer as ArrayBuffer;
    const signature = headers.get("x-gfs-test-relay-signature");
    const timestamp = headers.get("x-gfs-test-relay-timestamp");
    expect(await validateSignedTestRelayRequest({ rawBody, timestamp, signature, relaySecret: signingSecret, nowSeconds: 1_800_000_000 })).toBe(true);
    expect(await validateSignedTestRelayRequest({ rawBody, timestamp, signature, relaySecret: "wrong-relay-key-with-more-than-thirty-two-characters", nowSeconds: 1_800_000_000 })).toBe(false);
    expect(await validateSignedTestRelayRequest({ rawBody: new TextEncoder().encode("forged").buffer as ArrayBuffer, timestamp, signature, relaySecret: signingSecret, nowSeconds: 1_800_000_000 })).toBe(false);
    expect(await validateSignedTestRelayRequest({ rawBody, timestamp: String(1_800_000_000 - 301), signature, relaySecret: signingSecret, nowSeconds: 1_800_000_000 })).toBe(false);
    expect(await createSignedTestRelayRequest({ url: relayUrl, payload: {}, relaySecret: signingSecret, accessClientId: "synthetic-id", nowMs: 1_800_000_000_000 })).toBeUndefined();
  });

  it("blocks the exact recipient before every provider send or upload and permits ordinary recipients", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => String(input).endsWith("/media")
      ? Response.json({ id: "synthetic-media-id" })
      : Response.json({ messages: [{ id: "synthetic-message-id" }] }));
    vi.stubGlobal("fetch", fetcher);
    const provider = createWhatsAppProvider("meta", { enabled: true, graphVersion: "v26.0", phoneNumberId: "synthetic-phone-id", accessToken: "synthetic-provider-token", outboundRecipientGuard: createProductionRelayRecipientBlocker("true", relayRecipient) });
    const image = { body: new ArrayBuffer(1), mimeType: "image/jpeg" as const };
    const qr = { body: new ArrayBuffer(1), mimeType: "image/png" };
    const sends = [
      () => provider.sendText(relayRecipient, "synthetic"),
      () => provider.sendImage(relayRecipient, "synthetic", image),
      () => provider.sendInteractive(relayRecipient, "synthetic", [], image),
      () => provider.sendList(relayRecipient, "synthetic", "open", [], image),
      () => provider.sendTemplate(relayRecipient, "synthetic", []),
      () => provider.sendFlow(relayRecipient, "synthetic-flow", "synthetic-token"),
      () => provider.sendPaymentInstructions(relayRecipient, "synthetic", qr),
      () => provider.sendPaymentQr(relayRecipient, qr),
      () => provider.sendConfirmation(relayRecipient, "synthetic")
    ];
    for (const send of sends) await expect(send()).rejects.toThrow("WHATSAPP_TEST_RECIPIENT_ROUTED_TO_CANDIDATE");
    expect(fetcher).not.toHaveBeenCalled();
    await expect(provider.sendText(ordinaryRecipient, "synthetic ordinary")).resolves.toEqual({ providerMessageId: "synthetic-message-id" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const invalidGuard = createProductionRelayRecipientBlocker("true", undefined);
    expect(() => invalidGuard?.assertRecipient(ordinaryRecipient)).toThrow("WHATSAPP_TEST_RELAY_CONFIGURATION_INVALID");
  });

  it("suppresses the fixed diagnostic send action while the relay is active", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      if (init?.method === "POST") return Response.json({ id: "unexpected-send" });
      const url = String(input);
      if (url.includes("subscribed_apps")) return Response.json({ data: [] });
      if (url.includes("permissions")) return Response.json({ data: [] });
      return Response.json({ id: "synthetic-phone-id", status: "CONNECTED" });
    });
    const service = createMetaActivationService({ accessToken: "synthetic-provider-token", phoneNumberId: "synthetic-phone-id", wabaId: "synthetic-waba-id", appId: "synthetic-app-id", providerEnabled: true, testSendBlocked: true, fetcher });
    const result = await service.action("send-test", {});
    expect(result).toMatchObject({ executed: false, reason: "META_TEST_SEND_DISABLED_DURING_RELAY" });
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });
});
