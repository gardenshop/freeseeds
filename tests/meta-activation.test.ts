import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../apps/admin/src/index";
import api from "../apps/api/src/index";
import { createMetaActivationService, createWhatsAppTestOutboundGuard, formatWhatsAppText } from "@gfs/core";

const accessHeaders = { "cf-access-authenticated-user-email": "admin@example.test" };

afterEach(() => vi.unstubAllGlobals());

describe("Meta activation safety boundary", () => {
  it("verifies CAPI capabilities with a separate temporary binding and no writes", async () => {
    const capiToken = "capi-token-fixture-not-for-output";
    const diagnosticToken = "diagnostic-token-fixture-32-characters-long";
    const calls: Array<{ url: string; method: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? "GET" });
      if (url.includes("/me?fields=id")) return Response.json({ id: "100092499606905", name: capiToken });
      if (url.includes("/1210750267244729?fields=id")) return Response.json({ id: "1210750267244729" });
      if (url.includes("/subscribed_apps")) return Response.json({ data: [{ whatsapp_business_api_data: { id: "2354726831735899" } }] });
      if (url.includes("/permissions")) return Response.json({ data: [{ permission: "whatsapp_business_manage_events", status: "granted" }, { permission: "whatsapp_business_management", status: "granted" }, { permission: "whatsapp_business_messaging", status: "granted" }] });
      if (url.includes("/2616648355452496?fields=id")) return Response.json({ id: "2616648355452496" });
      return Response.json({ id: "1323932417479627", status: "CONNECTED" });
    }));
    const response = await api.fetch(new Request("https://api.example.test/_internal/meta-capi-capabilities", { headers: { Authorization: `Bearer ${diagnosticToken}` } }), {
      META_CAPI_DIAGNOSTIC_TOKEN: diagnosticToken,
      META_CAPI_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() + 60_000).toISOString(),
      META_CAPI_TOKEN: capiToken,
      META_DATASET_ID: "1210750267244729",
      META_WABA_ID: "2616648355452496",
      META_APP_ID: "2354726831735899",
      META_PHONE_NUMBER_ID: "1323932417479627",
      META_GRAPH_VERSION: "v27.0"
    } as never);
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ diagnostic: "META_CAPI_TOKEN_CAPABILITIES", credentialValid: true, credentialValidity: "VALID", datasetAccessible: true, wabaAccessible: true, sendsEvents: false, writesDatabase: false });
    expect((body.requiredPermissions as Record<string, boolean>).whatsapp_business_manage_events).toBe(true);
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    expect(calls.every((call) => !call.url.includes("access_token=") && !call.url.includes(capiToken))).toBe(true);
    expect(JSON.stringify(body)).not.toContain(capiToken);
  });

  it("fails closed for expired or query-string diagnostic requests", async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    const env = {
      META_CAPI_DIAGNOSTIC_TOKEN: "diagnostic-token-fixture-32-characters-long",
      META_CAPI_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() - 1_000).toISOString(),
      META_CAPI_TOKEN: "capi-token-fixture-not-for-output"
    };
    const expired = await api.fetch(new Request("https://api.example.test/_internal/meta-capi-capabilities", { headers: { Authorization: "Bearer diagnostic-token-fixture-32-characters-long" } }), env as never);
    const query = await api.fetch(new Request("https://api.example.test/_internal/meta-capi-capabilities?x=1", { headers: { Authorization: "Bearer diagnostic-token-fixture-32-characters-long" } }), { ...env, META_CAPI_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() + 60_000).toISOString() } as never);

    expect(expired.status).toBe(404);
    expect(query.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reports unknown rather than invalid when Graph transport fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network fixture"); }));
    const diagnosticToken = "diagnostic-token-fixture-32-characters-long";
    const response = await api.fetch(new Request("https://api.example.test/_internal/meta-capi-capabilities", { headers: { Authorization: `Bearer ${diagnosticToken}` } }), {
      META_CAPI_DIAGNOSTIC_TOKEN: diagnosticToken,
      META_CAPI_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() + 60_000).toISOString(),
      META_CAPI_TOKEN: "capi-token-fixture-not-for-output",
      META_DATASET_ID: "1210750267244729",
      META_WABA_ID: "2616648355452496",
      META_APP_ID: "2354726831735899",
      META_PHONE_NUMBER_ID: "1323932417479627",
      META_GRAPH_VERSION: "v27.0"
    } as never);
    const body = await response.json() as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.credentialValid).toBeNull();
    expect(body.credentialValidity).toBe("UNKNOWN");
    expect((body.graphErrors as Array<Record<string, unknown>>).some((error) => error.kind === "NETWORK_ERROR")).toBe(true);
  });

  it("does not call Graph or expose a token when the secret binding is missing", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const service = createMetaActivationService({ accessToken: undefined, phoneNumberId: "phone-id", wabaId: "waba-id", appId: "app-id", fetcher });
    const status = await service.status();

    expect(fetcher).not.toHaveBeenCalled();
    expect(status.graph).toEqual({ configured: false, version: "v26.0", permissions: [] });
    expect(JSON.stringify(status)).not.toContain("token");
    expect(status.phone.state).toBe("not_configured");
    expect(status.wabaSubscription.state).toBe("not_configured");
  });

  it("sanitizes Graph errors and whitelists read fields", async () => {
    const token = "secret-token-fixture";
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: { message: `leaked ${token}`, access_token: token }, id: "phone-id", status: "ACTIVE" }), { status: 500 }));
    const service = createMetaActivationService({ accessToken: token, phoneNumberId: "phone-id", wabaId: "waba-id", appId: "app-id", fetcher });
    const status = await service.status();

      expect(fetcher).toHaveBeenCalledTimes(4);
    expect(status.graph.error).toEqual({ code: "META_GRAPH_REQUEST_FAILED", status: 500 });
    expect(JSON.stringify(status)).not.toContain(token);
    expect(JSON.stringify(status)).not.toContain("leaked");
    expect(status.phone.registrationStatus).toBeUndefined();
  });

  it("uses the official Graph read endpoints only through the secret-backed client", async () => {
    const token = "secret-token-fixture";
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "phone-id", display_phone_number: "+923000000000", verified_name: "Free Seeds", name_status: "APPROVED", quality_rating: "GREEN", status: "CONNECTED", internal_secret: token }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ whatsapp_business_api_data: { id: "app-id" }, access_token: token }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ permission: "whatsapp_business_messaging", status: "granted" }, { permission: "whatsapp_business_management", status: "granted" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "waba-id" }), { status: 200 }));
    const status = await createMetaActivationService({ accessToken: token, phoneNumberId: "phone-id", wabaId: "waba-id", appId: "app-id", fetcher }).status();

    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    expect(status.phone).toMatchObject({ state: "available", idMatchesConfig: true, displayNumber: "+923000000000", verifiedName: "Free Seeds", nameStatus: "APPROVED", qualityRating: "GREEN", registrationStatus: "CONNECTED" });
    expect(status.wabaSubscription.idMatchesConfig).toBe(true);
    expect(status.wabaSubscription).toMatchObject({ state: "subscribed", subscribed: true });
    expect(JSON.stringify(status)).not.toContain(token);
  });

  it("keeps protected OTP/PIN fields out of the action response and performs no send", async () => {
    const response = await admin.fetch(new Request("https://admin.example.test/api/meta-activation/actions/controlled-test", {
      method: "POST",
      headers: { ...accessHeaders, "content-type": "application/json" },
      body: JSON.stringify({ otp: "123456", pin: "987654", password: "not-for-logs", accessToken: "request-token" })
    }), { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", META_PHONE_NUMBER_ID: "phone-id", META_WABA_ID: "waba-id", META_APP_ID: "app-id" } as never);
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ action: "controlled-test", executed: false, reason: "READ_ONLY_ACTIVATION" });
    expect(JSON.stringify(body)).not.toMatch(/123456|987654|not-for-logs|request-token/);
    expect(body).not.toHaveProperty("otp");
    expect(body).not.toHaveProperty("pin");
    expect((body.status as Record<string, unknown>).controlledTest).toEqual({ allowed: true, sendsMessages: false, performsMutations: false });
  });

  it("calls the official activation endpoints with allowlisted arguments and rereads status", async () => {
    const token = "fixture-token-not-for-output";
    const otp = "123456";
    const pin = "987654";
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ id: "opaque-result" }), { status: 200 });
      const url = String(input);
      return url.includes("subscribed_apps")
        ? new Response(JSON.stringify({ data: [] }), { status: 200 })
        : new Response(JSON.stringify({ id: "phone-id", status: "PENDING" }), { status: 200 });
    });
    const service = createMetaActivationService({ accessToken: token, phoneNumberId: "phone-id", wabaId: "waba-id", appId: "app-id", fetcher });

    const request = await service.action("request-code", { codeMethod: "SMS", locale: "en_US" });
    const duplicate = await service.action("request-code", { codeMethod: "SMS", locale: "en_US" });
    const verify = await service.action("verify-code", { otp });
    const register = await service.action("register", { pin });
    const subscribe = await service.action("subscribe-app");
    const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");

    expect(request).toMatchObject({ action: "request-code", executed: true, reason: "GRAPH_MUTATION_APPLIED" });
    expect(duplicate.reason).toBe("META_REQUEST_CODE_ALREADY_SENT");
    expect(verify.executed).toBe(true);
    expect(register.executed).toBe(true);
    expect(subscribe.executed).toBe(true);
    expect(posts).toHaveLength(4);
    expect(posts[0]?.[0]).toBe("https://graph.facebook.com/v26.0/phone-id/request_code");
    expect(JSON.parse(String(posts[0]?.[1]?.body))).toEqual({ code_method: "SMS", locale: "en_US" });
    expect(posts[1]?.[0]).toBe("https://graph.facebook.com/v26.0/phone-id/verify_code");
    expect(JSON.parse(String(posts[1]?.[1]?.body))).toEqual({ code: otp });
    expect(posts[2]?.[0]).toBe("https://graph.facebook.com/v26.0/phone-id/register");
    expect(JSON.parse(String(posts[2]?.[1]?.body))).toEqual({ messaging_product: "whatsapp", pin });
    expect(posts[3]?.[0]).toBe("https://graph.facebook.com/v26.0/waba-id/subscribed_apps");
    expect(posts[3]?.[1]?.body).toBeUndefined();
    expect(JSON.stringify({ request, duplicate, verify, register, subscribe })).not.toMatch(new RegExp(`${token}|${otp}|${pin}`));
  });

  it("keeps status-only activation actions from mutating Graph", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    const service = createMetaActivationService({ accessToken: "fixture-token", phoneNumberId: "phone-id", wabaId: "waba-id", appId: "app-id", fetcher });
    const result = await service.action("provider");

    expect(result).toMatchObject({ action: "provider", executed: false, reason: "READ_ONLY_ACTIVATION" });
    expect(fetcher.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);
  });

  it("blocks all Meta mutations and diagnostic direct sends while the bounded relay is active", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("subscribed_apps")) return Response.json({ data: [] });
      if (url.includes("permissions")) return Response.json({ data: [] });
      return Response.json({ id: "synthetic-phone-id", status: "CONNECTED" });
    });
    vi.stubGlobal("fetch", fetcher);
    const service = createMetaActivationService({ accessToken: "synthetic-provider-token", phoneNumberId: "synthetic-phone-id", wabaId: "synthetic-waba-id", appId: "synthetic-app-id", providerEnabled: true, mutationsBlockedDuringRelay: true, fetcher });
    for (const action of ["request-code", "verify-code", "register", "subscribe-app", "send-test"] as const) {
      const response = await service.action(action, {});
      expect(response).toMatchObject({ executed: false, reason: "META_ACTIONS_DISABLED_DURING_RELAY" });
    }
    expect(fetcher.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);

    const adminFetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("subscribed_apps")) return Response.json({ data: [] });
      if (url.includes("permissions")) return Response.json({ data: [] });
      return Response.json({ id: "synthetic-phone-id", status: "CONNECTED" });
    });
    vi.stubGlobal("fetch", adminFetcher);
    const adminEnv = { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", META_PROVIDER_ENABLED: "true", META_ACCESS_TOKEN: "synthetic-provider-token", META_PHONE_NUMBER_ID: "synthetic-phone-id", META_WABA_ID: "synthetic-waba-id", META_APP_ID: "synthetic-app-id", WHATSAPP_TEST_RELAY_ENABLED: "true", WHATSAPP_TEST_RECIPIENT: "15555550101", DB: { prepare: () => { throw new Error("DIAGNOSTIC_ROUTE_MUST_NOT_QUERY_D1"); } } } as never;
    for (const action of ["send-test", "request-code", "register", "subscribe-app"]) {
      const response = await admin.fetch(new Request(`https://admin.example.test/api/meta-activation/actions/${action}`, { method: "POST", headers: { ...accessHeaders, "content-type": "application/json" }, body: "{}" }), adminEnv);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "META_ACTIONS_DISABLED_DURING_RELAY" });
    }
    for (const path of ["send-welcome-media-test", "retry-failed-reply", "send-flow-test"]) {
      const response = await admin.fetch(new Request(`https://admin.example.test/api/meta-activation/actions/${path}`, { method: "POST", headers: { ...accessHeaders, "content-type": "application/json" }, body: "{}" }), adminEnv);
      expect(response.status).toBe(503);
    }
    expect(adminFetcher.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);
  });

  it("keeps the activation API behind Access", async () => {
    const response = await admin.fetch(new Request("https://admin.example.test/api/meta-activation/status"), { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
    expect(response.status).toBe(403);
  });

  it("sends only the fixed test message to the fixed recipient through Graph", async () => {
    const token = "fixture-send-test-token";
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ messages: [{ id: "wamid.test-message-1" }], access_token: token }), { status: 200 });
      return new Response(JSON.stringify({ id: "phone-id", status: "CONNECTED", access_token: token }), { status: 200 });
    });
    const service = createMetaActivationService({ accessToken: token, providerEnabled: true, phoneNumberId: "phone-id", wabaId: "waba-id", appId: "app-id", sendTestRecipient: "+15555550123", fetcher });

    const result = await service.action("send-test", { locale: "en", freeMessageEligibilityVerified: true });
    const post = fetcher.mock.calls.find(([, init]) => init?.method === "POST");

    expect(result).toMatchObject({ action: "send-test", executed: true, reason: "META_TEST_MESSAGE_SENT", messageId: "wamid.test-message-1", httpStatus: 200 });
    expect(post?.[0]).toBe("https://graph.facebook.com/v26.0/phone-id/messages");
    expect(post?.[1]?.headers).toMatchObject({ Authorization: `Bearer ${token}` });
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "+15555550123",
      type: "text",
      text: { preview_url: false, body: formatWhatsAppText("This is a Garden Shop WhatsApp test message.", "en") }
    });
    expect(JSON.stringify(result)).not.toContain(token);
  });

  it("returns only sanitized Graph failure details for the send action", async () => {
    const token = "fixture-send-error-token";
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ error: { code: "131000", message: `secret ${token} must not escape` }, access_token: token }), { status: 400 });
      return new Response(JSON.stringify({ id: "phone-id", access_token: token }), { status: 200 });
    });
    const result = await createMetaActivationService({ accessToken: token, providerEnabled: true, phoneNumberId: "phone-id", sendTestRecipient: "+15555550123", fetcher }).action("send-test", { locale: "ur", freeMessageEligibilityVerified: true });

    expect(result).toMatchObject({ action: "send-test", executed: false, reason: "META_GRAPH_REQUEST_FAILED", error: { code: "131000", status: 400 } });
    expect(JSON.stringify(result)).not.toContain(token);
    expect(JSON.stringify(result)).not.toContain("must not escape");
  });

  it("gates the production API-token diagnostic with a short-lived separate bearer and returns only redacted read state", async () => {
    const apiToken = "synthetic-api-access-token-do-not-return";
    const diagnosticToken = "synthetic-diagnostic-bearer-with-at-least-32-bytes";
    const wabaId = "synthetic-waba-id";
    const phoneId = "synthetic-phone-id";
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${phoneId}`)) return new Response(JSON.stringify({ id: phoneId, status: "EXPIRED", name_status: "DECLINED", quality_rating: "GREEN", display_phone_number: "+15555550123" }), { status: 200 });
      if (url.pathname.endsWith(`/${wabaId}/subscribed_apps`)) return new Response(JSON.stringify({ data: [{ whatsapp_business_api_data: { id: "synthetic-app-id" } }] }), { status: 200 });
      if (url.pathname.endsWith("/me/permissions")) return new Response(JSON.stringify({ data: [{ permission: "whatsapp_business_messaging", status: "granted" }, { permission: "whatsapp_business_management", status: "granted" }] }), { status: 200 });
      if (url.pathname.endsWith(`/${wabaId}`)) return new Response(JSON.stringify({ id: wabaId, name: "must not escape" }), { status: 200 });
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetcher);
    try {
      const env = { META_DIAGNOSTIC_TOKEN: diagnosticToken, META_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() + 5 * 60_000).toISOString(), META_ACCESS_TOKEN: apiToken, META_GRAPH_VERSION: "v26.0", META_PHONE_NUMBER_ID: phoneId, META_WABA_ID: wabaId, META_APP_ID: "synthetic-app-id" } as never;
      const denied = await api.fetch(new Request("https://api.example.test/_internal/meta-capabilities"), env);
      expect(denied.status).toBe(404);
      expect(fetcher).not.toHaveBeenCalled();

      const response = await api.fetch(new Request("https://api.example.test/_internal/meta-capabilities", { headers: { authorization: `Bearer ${diagnosticToken}` } }), env);
      const body = await response.json() as Record<string, unknown>;
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(body).toMatchObject({ diagnostic: "META_API_TOKEN_CAPABILITIES", graphVersion: "v26.0", tokenValid: true, wabaIdentityMatches: true, phoneIdentityMatches: true, messagingPermission: true, managementPermission: true, wabaAppSubscribed: true, registrationStatus: "EXPIRED", displayNameStatus: "DECLINED", qualityRating: "GREEN" });
      expect(JSON.stringify(body)).not.toContain(apiToken);
      expect(JSON.stringify(body)).not.toContain(diagnosticToken);
      expect(JSON.stringify(body)).not.toContain(phoneId);
      expect(JSON.stringify(body)).not.toContain(wabaId);
      expect(JSON.stringify(body)).not.toContain("+15555550123");
      expect(JSON.stringify(body)).not.toContain("must not escape");
      expect(fetcher.mock.calls).toHaveLength(4);
      expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });

  it("fails closed for diagnostic token reuse, excessive lifetime, query strings, and expired keys", async () => {
    const secret = "synthetic-diagnostic-bearer-with-at-least-32-bytes";
    const env = { META_DIAGNOSTIC_TOKEN: secret, META_ACCESS_TOKEN: secret, META_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() + 5 * 60_000).toISOString() };
    const reused = await api.fetch(new Request("https://api.example.test/_internal/meta-capabilities", { headers: { authorization: `Bearer ${secret}` } }), env as never);
    expect(reused.status).toBe(404);
    const tooLong = await api.fetch(new Request("https://api.example.test/_internal/meta-capabilities", { headers: { authorization: `Bearer ${secret}` } }), { ...env, META_ACCESS_TOKEN: "other-api-token", META_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() + 60 * 60_000).toISOString() } as never);
    expect(tooLong.status).toBe(404);
    const query = await api.fetch(new Request("https://api.example.test/_internal/meta-capabilities?token=not-allowed", { headers: { authorization: `Bearer ${secret}` } }), { ...env, META_ACCESS_TOKEN: "other-api-token" } as never);
    expect(query.status).toBe(404);
    const expired = await api.fetch(new Request("https://api.example.test/_internal/meta-capabilities", { headers: { authorization: `Bearer ${secret}` } }), { ...env, META_ACCESS_TOKEN: "other-api-token", META_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() - 1_000).toISOString() } as never);
    expect(expired.status).toBe(404);
  });

  it("retains safe Graph action diagnostics without returning provider text or secrets", async () => {
    const token="fixture-registration-token";
    const fetcher=vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      if(init?.method==="POST") return new Response(JSON.stringify({error:{message:`Registration unavailable ${token} for customer`,type:"OAuthException",code:100,error_subcode:2388006,fbtrace_id:"safeTrace_123"}}),{status:400});
      return new Response(JSON.stringify({id:"phone-id",status:"EXPIRED"}),{status:200});
    });
    const result=await createMetaActivationService({accessToken:token,phoneNumberId:"phone-id",wabaId:"waba-id",appId:"app-id",fetcher}).action("request-code",{codeMethod:"SMS",locale:"en_US"});

    expect(result).toMatchObject({executed:false,reason:"META_GRAPH_REQUEST_FAILED",error:{code:"100",subcode:"2388006",message:"GRAPH_OAuthException",fbtraceId:"safeTrace_123",status:400}});
    expect(JSON.stringify(result)).not.toContain(token);
    expect(JSON.stringify(result)).not.toContain("Registration unavailable");
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://graph.facebook.com/v26.0/phone-id/request_code");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({code_method:"SMS",locale:"en_US"});
  });

  it("fails closed for send-test without verified free-message evidence or a selected locale", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const service = createMetaActivationService({ accessToken: "synthetic-token", providerEnabled: true, phoneNumberId: "synthetic-phone-id", fetcher });
    expect(await service.action("send-test")).toMatchObject({ executed: false, reason: "WHATSAPP_FREE_MESSAGE_SUPPRESSED" });
    expect(await service.action("send-test", { freeMessageEligibilityVerified: true })).toMatchObject({ executed: false, reason: "CUSTOMER_LOCALE_UNKNOWN" });
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("requires a runtime recipient instead of a compiled test number", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const result = await createMetaActivationService({ accessToken: "synthetic-token", providerEnabled: true, phoneNumberId: "synthetic-phone-id", fetcher }).action("send-test", { locale: "en", freeMessageEligibilityVerified: true });
    expect(result).toMatchObject({ executed: false, reason: "META_TEST_RECIPIENT_REQUIRED" });
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("applies the shared atomic test budget to the Admin direct-Graph send path", async () => {
    const db = {
      prepare(_sql: string) {
        const statement = {
          bind(..._values: unknown[]) { return statement; },
          async run() { return { meta: { changes: 1 } }; },
          async first() { return { created_at: "2026-11-27T13:00:00.000Z" }; }
        };
        return statement;
      }
    } as unknown as D1Database;
    const now = new Date("2026-11-27T13:00:01.000Z");
    const outboundGuard = createWhatsAppTestOutboundGuard(db, { enabled: "true", deploymentState: "ISOLATED_WHATSAPP_TEST", recipient: "+15555550123", windowStart: "2026-11-27T13:00:00.000Z" }, () => now);
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => init?.method === "POST"
      ? new Response(JSON.stringify({ messages: [{ id: "synthetic-admin-provider-id" }] }), { status: 200 })
      : new Response(JSON.stringify({ id: "synthetic-phone-id", status: "CONNECTED" }), { status: 200 }));
    const service = createMetaActivationService({ accessToken: "synthetic-token", providerEnabled: true, phoneNumberId: "synthetic-phone-id", sendTestRecipient: "+15555550123", outboundGuard, fetcher });
    const result = await service.action("send-test", { locale: "en", freeMessageEligibilityVerified: true });
    expect(result).toMatchObject({ executed: true, reason: "META_TEST_MESSAGE_SENT" });
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("restricts an isolated Admin Worker to the budgeted send-test action", async () => {
    const env = { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", WHATSAPP_TEST_MODE: "true" } as never;
    const response = await admin.fetch(new Request("https://admin.example.test/api/payment-configuration", { method: "POST", headers: accessHeaders }), env);
    expect(response.status).toBe(404);
  });

  it("blocks isolated Admin send-test when test mode is not explicitly enabled", async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    try {
      for (const enabled of [undefined, "false", "invalid"]) {
        const response = await admin.fetch(new Request("https://admin.example.test/api/meta-activation/actions/send-test", { method: "POST", headers: accessHeaders }), { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", WHATSAPP_TEST_MODE: enabled, META_PROVIDER_ENABLED: "true" } as never);
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "WHATSAPP_TEST_MODE_DISABLED" });
      }
      expect(fetcher).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it("rejects an arbitrary recipient at the Access-protected endpoint", async () => {
    const response = await admin.fetch(new Request("https://admin.example.test/api/meta-activation/actions/send-test", {
      method: "POST",
      headers: { ...accessHeaders, "content-type": "application/json" },
      body: JSON.stringify({ to: "+923000000000" })
    }), { ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", META_ACCESS_TOKEN: "fixture-token", META_PROVIDER_ENABLED: "true", META_PHONE_NUMBER_ID: "phone-id" } as never);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "META_SEND_TEST_RECIPIENT_FIXED" });
  });
});
