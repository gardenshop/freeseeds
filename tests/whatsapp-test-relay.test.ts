import { describe, expect, it } from "vitest";
import { anonymizeTestWebhookPayload, createSignedTestRelayRequest, isolatedTestConversationKey, isolatedTestRelayUrl, splitTestWebhookPayload, validateAnonymizedTestWebhookPayload, validateSignedTestRelayRequest } from "@gfs/core";

const testWaId = "+15555550123";
const ordinaryWaId = "+15555550124";
const relaySecret = "synthetic-relay-hmac-secret-0123456789";
const relayUrl = "https://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp";

describe("isolated CTWA webhook relay", () => {
  const payload = () => ({
    object: "whatsapp_business_account",
    entry: [{ id: "synthetic-waba", changes: [{ field: "messages", value: {
      messaging_product: "whatsapp",
      metadata: { phone_number_id: "synthetic-business-phone" },
      contacts: [{ wa_id: testWaId.slice(1), profile: { name: "Synthetic" } }, { wa_id: ordinaryWaId.slice(1), profile: { name: "Synthetic ordinary" } }],
      messages: [{ id: "synthetic-test-inbound", from: testWaId.slice(1), type: "text", text: { body: "Synthetic greeting" }, referral: { source_type: "ad", source_id: "synthetic-ad", ctwa_clid: "synthetic-clid" } }, { id: "synthetic-ordinary-inbound", from: ordinaryWaId.slice(1), type: "text", text: { body: "Synthetic ordinary" } }],
      statuses: [{ id: "synthetic-test-status", recipient_id: testWaId.slice(1), status: "delivered" }, { id: "synthetic-ordinary-status", recipient_id: ordinaryWaId.slice(1), status: "read" }]
    } }] }]
  });

  it("preserves ordinary events and isolates only the allowlisted recipient in mixed batches", () => {
    const split = splitTestWebhookPayload(payload(), testWaId);
    const testValue = (split.test as ReturnType<typeof payload>).entry[0]!.changes[0]!.value;
    const productionValue = (split.production as ReturnType<typeof payload>).entry[0]!.changes[0]!.value;
    expect(testValue.messages?.map((message) => message.id)).toEqual(["synthetic-test-inbound"]);
    expect(testValue.statuses?.map((status) => status.id)).toEqual(["synthetic-test-status"]);
    expect(testValue.contacts).toBeUndefined();
    expect(productionValue.messages?.map((message) => message.id)).toEqual(["synthetic-ordinary-inbound"]);
    expect(productionValue.statuses?.map((status) => status.id)).toEqual(["synthetic-ordinary-status"]);
    expect(productionValue.contacts?.map((contact) => contact.wa_id)).toEqual([ordinaryWaId.slice(1)]);
    expect(JSON.stringify(split.production)).not.toContain(testWaId.slice(1));
  });

  it("keeps ordinary payloads unchanged when no test-recipient event is present", () => {
    const ordinary = { object: "whatsapp_business_account", entry: [{ id: "synthetic-waba", changes: [{ field: "messages", value: { messages: [{ id: "ordinary", from: ordinaryWaId.slice(1) }] } }] }] };
    expect(splitTestWebhookPayload(ordinary, testWaId)).toEqual({ production: ordinary });
  });

  it("fails closed on malformed mixed-recipient data", () => {
    const malformed = { object: "whatsapp_business_account", entry: [{ id: "synthetic-waba", changes: [{ field: "messages", value: { messages: [{ id: "test", from: testWaId.slice(1) }], unexpected: { body: "must not leak" } } }] }] };
    expect(splitTestWebhookPayload(malformed, testWaId)).toEqual({ error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" });
  });

  it("replaces the private recipient with a keyed synthetic conversation identity", async () => {
    const split = splitTestWebhookPayload(payload(), testWaId);
    const key = await isolatedTestConversationKey(testWaId, relaySecret);
    const forwarded = anonymizeTestWebhookPayload(split.test, testWaId, key);
    expect(key).toMatch(/^ISOLATED_TEST:[a-f0-9]{64}$/);
    expect(validateAnonymizedTestWebhookPayload(forwarded, key)).toBe(true);
    expect(JSON.stringify(forwarded)).not.toContain(testWaId.slice(1));
    expect((forwarded as ReturnType<typeof payload>).entry[0]!.changes[0]!.value.contacts).toBeUndefined();
    expect((forwarded as ReturnType<typeof payload>).entry[0]!.changes[0]!.value.messages?.[0]?.from).toBe(key);
    expect(await isolatedTestConversationKey(testWaId, relaySecret)).toBe(key);
  });

  it("accepts only the exact isolated HTTPS workers.dev path", () => {
    expect(isolatedTestRelayUrl(relayUrl)).toBe(relayUrl);
    expect(isolatedTestRelayUrl("http://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp")).toBeUndefined();
    expect(isolatedTestRelayUrl("https://example.com/webhooks/whatsapp")).toBeUndefined();
    expect(isolatedTestRelayUrl(`${relayUrl}?redirect=1`)).toBeUndefined();
    expect(isolatedTestRelayUrl(`${relayUrl}/extra`)).toBeUndefined();
  });

  it("signs relayed requests with Access service auth and rejects forged, stale or missing credentials", async () => {
    const key = await isolatedTestConversationKey(testWaId, relaySecret);
    const split = splitTestWebhookPayload(payload(), testWaId);
    const forwarded = anonymizeTestWebhookPayload(split.test, testWaId, key);
    const request = await createSignedTestRelayRequest({ url: relayUrl, payload: forwarded, relaySecret, accessClientId: "synthetic-access-id", accessClientSecret: "synthetic-access-secret", nowMs: 1_800_000_000_000 });
    const headers = new Headers(request?.init.headers);
    const rawBody = new TextEncoder().encode(String(request?.init.body)).buffer as ArrayBuffer;
    expect(request?.init.redirect).toBe("manual");
    expect(headers.get("CF-Access-Client-Id")).toBe("synthetic-access-id");
    expect(headers.get("CF-Access-Client-Secret")).toBe("synthetic-access-secret");
    expect(await validateSignedTestRelayRequest({ rawBody, timestamp: headers.get("x-gfs-test-relay-timestamp"), signature: headers.get("x-gfs-test-relay-signature"), relaySecret, nowSeconds: 1_800_000_000 })).toBe(true);
    expect(await validateSignedTestRelayRequest({ rawBody: new TextEncoder().encode("forged").buffer as ArrayBuffer, timestamp: headers.get("x-gfs-test-relay-timestamp"), signature: headers.get("x-gfs-test-relay-signature"), relaySecret, nowSeconds: 1_800_000_000 })).toBe(false);
    expect(await validateSignedTestRelayRequest({ rawBody, timestamp: String(1_800_000_000 - 301), signature: headers.get("x-gfs-test-relay-signature"), relaySecret, nowSeconds: 1_800_000_000 })).toBe(false);
    expect(await createSignedTestRelayRequest({ url: relayUrl, payload: forwarded, relaySecret, accessClientId: "synthetic-access-id", nowMs: 1_800_000_000_000 })).toBeUndefined();
  });
});
