import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import api, { productionWhatsAppProvider } from "../apps/api/src/index";
import { createSignedTestRelayRequest, isolatedTestConversationKey, isolatedTestRelayUrl, splitTestWebhookPayload, validateAnonymizedTestWebhookPayload, validateSignedTestRelayRequest } from "@gfs/core";

const relayRecipient = "15555550101";
const ordinaryRecipient = "15555550102";
const relayUrl = "https://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp";
const phoneId = "synthetic-phone-id";
const metaSecret = "synthetic-meta-app-secret";
const relaySecret = "synthetic-relay-secret-key-with-32-characters";

afterEach(() => vi.unstubAllGlobals());

function createD1(sqlite: DatabaseSync): D1Database {
  const prepare = (sql: string) => {
    let values: SQLInputValue[] = [];
    const statement = {
      bind: (...args: SQLInputValue[]) => { values = args; return statement; },
      first: async <T>() => sqlite.prepare(sql).get(...values) as T | undefined ?? null,
      all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
      run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } })
    };
    return statement as unknown as D1PreparedStatement;
  };
  return {
    prepare,
    batch: async (statements: D1PreparedStatement[]) => {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  } as unknown as D1Database;
}

function applyProductionMigrations0048(sqlite: DatabaseSync): string[] {
  const files = readdirSync("migrations")
    .filter((name) => /^\d{4}.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= 42)
    .sort((left, right) => Number(left.slice(0, 4)) - Number(right.slice(0, 4)));
  for (const file of files) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  sqlite.exec(readFileSync("tests/production-schema-0048-additions.sql", "utf8"));
  return [...files, "production-schema-0048-additions.sql"];
}

async function metaSignature(raw: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(metaSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  return `sha256=${[...signature].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function testMessage(id: string, from: string, body: string) {
  return { id, from, timestamp: "1785000000", type: "text", text: { body } };
}

function webhook(messages: Array<ReturnType<typeof testMessage>>) {
  return { object: "whatsapp_business_account", entry: [{ id: phoneId, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: phoneId, display_phone_number: "synthetic-business" }, contacts: messages.map((message) => ({ wa_id: message.from, profile: { name: "Synthetic" } })), messages } }] }] };
}

describe("production 0048 test relay helpers", () => {
  it("preserves ordinary payloads byte-for-byte when no test recipient is present", () => {
    const payload = { object: "whatsapp_business_account", entry: [{ id: "phone", changes: [{ field: "messages", value: { messaging_product: "whatsapp", messages: [{ id: "ordinary", from: ordinaryRecipient, type: "text" }] } }] }] };
    const result = splitTestWebhookPayload(payload, relayRecipient);
    expect(result).toEqual({ production: payload });
    expect(result.production).toBe(payload);
    expect(result.test).toBeUndefined();
  });

  it("splits mixed messages and statuses, strips test contact metadata from production, and preserves referral/pricing for the candidate", () => {
    const payload = {
      object: "whatsapp_business_account",
      entry: [{ id: "phone", time: 7, changes: [{ field: "messages", value: {
        messaging_product: "whatsapp",
        metadata: { phone_number_id: "phone", display_phone_number: "business" },
        contacts: [{ wa_id: relayRecipient, profile: { name: "private test" } }, { wa_id: ordinaryRecipient, profile: { name: "synthetic ordinary" } }],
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
    expect(JSON.stringify(result.production)).not.toContain("private test");
    expect(JSON.stringify(result.production)).not.toContain(relayRecipient);
  });

  it("fails closed on unclassifiable message payloads instead of forwarding them to production", () => {
    const payload = { object: "whatsapp_business_account", entry: [{ id: "phone", changes: [{ field: "messages", value: { messages: [{ id: "test", from: relayRecipient }], unrecognized: { body: "do not leak" } } }] }] };
    expect(splitTestWebhookPayload(payload, relayRecipient)).toEqual({ error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" });
  });

  it("restricts the relay URL to the isolated API webhook host and path", () => {
    expect(isolatedTestRelayUrl(relayUrl)).toBe(relayUrl);
    expect(isolatedTestRelayUrl("http://getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp")).toBeUndefined();
    expect(isolatedTestRelayUrl("https://example.test/webhooks/whatsapp")).toBeUndefined();
    expect(isolatedTestRelayUrl(`${relayUrl}/extra`)).toBeUndefined();
    expect(isolatedTestRelayUrl(`${relayUrl}?next=https://example.test`)).toBeUndefined();
    expect(isolatedTestRelayUrl("https://user:pass@getfreeseeds-api-wa-test.get-free-seeds.workers.dev/webhooks/whatsapp")).toBeUndefined();
  });

  it("signs the forwarded body and adds host-scoped Access Service Auth without following login redirects", async () => {
    const request = await createSignedTestRelayRequest({
      url: relayUrl,
      payload: { object: "whatsapp_business_account", entry: [] },
      relaySecret: "synthetic-relay-hmac-secret-0123456789",
      accessClientId: "synthetic-access-client-id",
      accessClientSecret: "synthetic-access-client-secret",
      nowMs: 1_800_000_000_000
    });
    expect(request?.url).toBe(relayUrl);
    expect(request?.init).toMatchObject({ method: "POST", redirect: "manual" });
    const headers = new Headers(request?.init.headers);
    expect(headers.get("CF-Access-Client-Id")).toBe("synthetic-access-client-id");
    expect(headers.get("CF-Access-Client-Secret")).toBe("synthetic-access-client-secret");
    const rawBody = new TextEncoder().encode(String(request?.init.body)).buffer as ArrayBuffer;
    const verified = await validateSignedTestRelayRequest({ rawBody, timestamp: headers.get("x-gfs-test-relay-timestamp"), signature: headers.get("x-gfs-test-relay-signature"), relaySecret: "synthetic-relay-hmac-secret-0123456789", nowSeconds: 1_800_000_000 });
    expect(verified).toBe(true);
    expect(await validateSignedTestRelayRequest({ rawBody, timestamp: headers.get("x-gfs-test-relay-timestamp"), signature: headers.get("x-gfs-test-relay-signature"), relaySecret: "wrong-relay-key-with-more-than-thirty-two-characters", nowSeconds: 1_800_000_000 })).toBe(false);
    expect(await validateSignedTestRelayRequest({ rawBody, timestamp: String(1_800_000_000 - 301), signature: headers.get("x-gfs-test-relay-signature"), relaySecret: "synthetic-relay-hmac-secret-0123456789", nowSeconds: 1_800_000_000 })).toBe(false);
    expect(await createSignedTestRelayRequest({ url: relayUrl, payload: {}, relaySecret: "synthetic-relay-hmac-secret-0123456789", accessClientId: "synthetic-id", nowMs: 1_800_000_000_000 })).toBeUndefined();
  });

  it("blocks the exact test recipient before every Graph send or media upload, while allowing ordinary recipients", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => String(input).endsWith("/media")
      ? Response.json({ id: "synthetic-media-id" })
      : Response.json({ messages: [{ id: "synthetic-message-id" }] }));
    vi.stubGlobal("fetch", fetcher);
    const provider = productionWhatsAppProvider({
      WHATSAPP_PROVIDER: "meta",
      META_PROVIDER_ENABLED: "true",
      META_GRAPH_VERSION: "v26.0",
      META_PHONE_NUMBER_ID: "synthetic-phone-id",
      META_ACCESS_TOKEN: "synthetic-provider-token",
      WHATSAPP_TEST_RELAY_ENABLED: "true",
      WHATSAPP_TEST_RECIPIENT: relayRecipient
    } as never);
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
    const invalidGuard = productionWhatsAppProvider({ WHATSAPP_PROVIDER: "meta", META_PROVIDER_ENABLED: "true", WHATSAPP_TEST_RELAY_ENABLED: "true" } as never);
    await expect(invalidGuard.sendText(ordinaryRecipient, "synthetic")).rejects.toThrow("WHATSAPP_TEST_RELAY_CONFIGURATION_INVALID");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("runs the exact production API source against migrations 0001-0048 and keeps test-only events out of production D1", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      const migrations = applyProductionMigrations0048(sqlite);
      expect(migrations.at(-1)).toBe("production-schema-0048-additions.sql");
      expect(sqlite.prepare("SELECT version FROM cod_schema_migrations WHERE version IN ('0043','0047','0048') ORDER BY version").all()).toEqual([{ version: "0043" }, { version: "0047" }, { version: "0048" }]);
      expect(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='whatsapp_lead_accounting'").get()).toBeUndefined();
      sqlite.prepare("INSERT INTO whatsapp_content_version_action_labels(template_key,version,action_id,label_en,label_ur,created_at,created_by) VALUES('OFFER',1,?,?,?,?,?)").run("CONTINUE_ORDER", "Continue Order", "آرڈر جاری", "synthetic", "test");
      sqlite.prepare("INSERT INTO whatsapp_content_version_action_labels(template_key,version,action_id,label_en,label_ur,created_at,created_by) VALUES('OFFER',1,?,?,?,?,?)").run("CANCEL_ORDER", "Cancel Offer", "آفر منسوخ", "synthetic", "test");
      const db = createD1(sqlite);
      const relayCalls: Array<{ payload: unknown; headers: Headers }> = [];
      const graphMessages: Array<Record<string, unknown>> = [];
      let relayStatus = 200;
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
        if (String(input) === relayUrl) {
          relayCalls.push({ payload: JSON.parse(String(init?.body)), headers: new Headers(init?.headers) });
          return new Response(JSON.stringify({ accepted: true }), { status: relayStatus, headers: { "content-type": "application/json" } });
        }
        if (String(input).endsWith("/messages")) {
          graphMessages.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return Response.json({ messages: [{ id: `synthetic-ordinary-${graphMessages.length}` }] });
        }
        throw new Error("UNEXPECTED_SYNTHETIC_FETCH");
      }));
      const env = {
        DB: db,
        RECEIPTS: { get: async () => null, put: async () => undefined } as unknown as R2Bucket,
        EVENTS: { send: async () => undefined } as unknown as Queue,
        DEPLOYMENT_STATE: "PRODUCTION_INTEGRATION_READY",
        WHATSAPP_PROVIDER: "meta",
        META_PROVIDER_ENABLED: "true",
        META_GRAPH_VERSION: "v26.0",
        META_ACCESS_TOKEN: "synthetic-provider-token",
        META_PHONE_NUMBER_ID: phoneId,
        META_APP_SECRET: metaSecret,
        WHATSAPP_TEST_RELAY_ENABLED: "true",
        WHATSAPP_TEST_RECIPIENT: relayRecipient,
        WHATSAPP_TEST_RELAY_URL: relayUrl,
        WHATSAPP_TEST_RELAY_SECRET: relaySecret,
        WHATSAPP_TEST_RELAY_ACCESS_CLIENT_ID: "synthetic-access-id",
        WHATSAPP_TEST_RELAY_ACCESS_CLIENT_SECRET: "synthetic-access-secret",
        PAYMENT_CHOICE_RECOVERY_ENABLED: "true"
      } as never;
      const post = async (payload: unknown, signature?: string) => {
        const raw = JSON.stringify(payload);
        return api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": signature ?? await metaSignature(raw) }, body: raw }), env, {} as ExecutionContext);
      };

      const testOnly = webhook([testMessage("test-inbound-0048", relayRecipient, "synthetic test greeting")]);
      const testResponse = await post(testOnly);
      expect(testResponse.status).toBe(200);
      expect(await testResponse.json()).toMatchObject({ accepted: true, eventCount: 0, autoReplies: 0 });
      expect(relayCalls).toHaveLength(1);
      const conversationKey = await isolatedTestConversationKey(relayRecipient, relaySecret);
      expect(relayCalls[0]!.payload).toMatchObject({ entry: [{ changes: [{ value: { messages: [{ id: "test-inbound-0048", from: conversationKey }] } }] }] });
      expect(JSON.stringify(relayCalls[0]!.payload)).not.toContain(relayRecipient);
      expect(validateAnonymizedTestWebhookPayload(relayCalls[0]!.payload, conversationKey)).toBe(true);
      expect(relayCalls[0]!.headers.get("CF-Access-Client-Id")).toBe("synthetic-access-id");
      expect(relayCalls[0]!.headers.get("x-gfs-test-relay-signature")).toMatch(/^sha256=[a-f0-9]{64}$/);
      expect(await validateSignedTestRelayRequest({ rawBody: new TextEncoder().encode(JSON.stringify(relayCalls[0]!.payload)).buffer as ArrayBuffer, timestamp: relayCalls[0]!.headers.get("x-gfs-test-relay-timestamp"), signature: relayCalls[0]!.headers.get("x-gfs-test-relay-signature"), relaySecret, nowSeconds: Math.floor(Date.now() / 1000) })).toBe(true);
      expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events WHERE provider_event_id=?").get(`message:test-inbound-0048`)).toEqual({ count: 0 });
      expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(relayRecipient)).toEqual({ count: 0 });
      expect(graphMessages).toHaveLength(0);

      const mixed = webhook([
        testMessage("test-mixed-0048", relayRecipient, "synthetic test message"),
        testMessage("ordinary-mixed-0048", ordinaryRecipient, "synthetic ordinary message")
      ]);
      const mixedRaw = JSON.stringify(mixed);
      const first = await post(mixed);
      expect(first.status).toBe(200);
      expect(await first.json()).toMatchObject({ accepted: true, eventCount: 1, autoReplies: 0 });
      expect(relayCalls).toHaveLength(2);
      const productionEventIds = sqlite.prepare("SELECT provider_event_id FROM whatsapp_events ORDER BY provider_event_id").all() as Array<{ provider_event_id: string }>;
      expect(productionEventIds.map((row) => row.provider_event_id)).toContain("message:ordinary-mixed-0048");
      expect(productionEventIds.map((row) => row.provider_event_id)).not.toContain("message:test-mixed-0048");
      expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(relayRecipient)).toEqual({ count: 0 });
      expect(graphMessages).toHaveLength(1);
      expect(graphMessages[0]!.to).toBe(ordinaryRecipient);
      const forwardedMixed = relayCalls[1]!.payload as ReturnType<typeof webhook>;
      const forwardedValue = forwardedMixed.entry[0]!.changes[0]!.value;
      expect(forwardedValue.messages?.map((message) => message.id)).toEqual(["test-mixed-0048"]);
      expect(forwardedValue.messages?.[0]?.from).toBe(conversationKey);
      expect(JSON.stringify(relayCalls[1]!.payload)).not.toContain(ordinaryRecipient);
      expect(JSON.stringify(relayCalls[1]!.payload)).not.toContain(relayRecipient);

      const replay = await post(mixed, await metaSignature(mixedRaw));
      expect(replay.status).toBe(200);
      expect(graphMessages).toHaveLength(1);
      expect(relayCalls).toHaveLength(3);
      expect(JSON.stringify(relayCalls[1]!.payload)).toBe(JSON.stringify(relayCalls[2]!.payload));

      relayStatus = 302;
      const accessRedirect = await post(testOnly);
      expect(accessRedirect.status).toBe(503);
      expect(await accessRedirect.json()).toEqual({ error: "WHATSAPP_TEST_RELAY_UNAVAILABLE" });
      expect(graphMessages).toHaveLength(1);

      const beforeEvents = sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events").get() as { count: number };
      const forged = await post(testOnly, "sha256=" + "0".repeat(64));
      expect(forged.status).toBe(403);
      expect(relayCalls).toHaveLength(4);
      expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_events").get()).toEqual(beforeEvents);

      const missingAccessEnv = Object.assign({}, env, { WHATSAPP_TEST_RELAY_ACCESS_CLIENT_SECRET: undefined }) as never;
      const missingAccess = await api.fetch(new Request("https://api.example.test/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": await metaSignature(JSON.stringify(testOnly)) }, body: JSON.stringify(testOnly) }), missingAccessEnv, {} as ExecutionContext);
      expect(missingAccess.status).toBe(503);
      expect(await missingAccess.json()).toEqual({ error: "WHATSAPP_TEST_RELAY_CONFIGURATION_INVALID" });
      expect(relayCalls).toHaveLength(4);
      expect(sqlite.prepare("SELECT COUNT(*) AS count FROM whatsapp_conversations WHERE wa_id=?").get(relayRecipient)).toEqual({ count: 0 });
    } finally {
      sqlite.close();
    }
  });
});
