import { describe, expect, it } from "vitest";
import { coexEnvironmentProblems, coexOutboundRefusal, coexPartyRefusal, coexWebhookRefusal, webhookParties, webhookPhoneNumberIds } from "../scripts/coex/isolation";

// SYNTHETIC values only. The staging identifiers below are invented, not real Meta ids.
const SECONDARY = "900000000000001";
const CONTACT = "920000000099";
const good = () => ({
  GFS_ENVIRONMENT: "COEX_STAGING", META_CAPI_ENABLED: "false", COEX_CONTROL_KEY: "k".repeat(40),
  COEX_SECONDARY_PHONE_NUMBER_ID: SECONDARY, META_PHONE_NUMBER_ID: SECONDARY, META_APP_SECRET: "s".repeat(32),
  COEX_TEST_CONTACTS: CONTACT, WHATSAPP_REACTIVE_RESPONSE_ENABLED: "false", ORDER_INTENT_AUTOMATION_ENABLED: "false"
});

describe("coexistence staging isolation (synthetic)", () => {
  it("accepts a correct staging environment", () => expect(coexEnvironmentProblems(good())).toEqual([]));

  it.each([
    ["wrong environment name", { GFS_ENVIRONMENT: "PRODUCTION" }, "ENVIRONMENT_IS_NOT_COEX_STAGING"],
    ["CAPI on", { META_CAPI_ENABLED: "true" }, "CAPI_MUST_BE_DISABLED"],
    ["dataset present", { META_DATASET_ID: "123" }, "DATASET_MUST_BE_ABSENT"],
    ["short control key", { COEX_CONTROL_KEY: "short" }, "CONTROL_KEY_MISSING"],
    ["secondary is the production phone id", { COEX_SECONDARY_PHONE_NUMBER_ID: "1323932417479627", META_PHONE_NUMBER_ID: "1323932417479627" }, "SECONDARY_IS_THE_PRODUCTION_NUMBER"],
    ["sender differs from secondary", { META_PHONE_NUMBER_ID: "900000000000002" }, "META_PHONE_NUMBER_ID_IS_NOT_THE_SECONDARY"],
    ["no app secret (signature check would be skippable)", { META_APP_SECRET: "" }, "WEBHOOK_SIGNATURE_SECRET_MISSING"],
    ["no contact allowlist", { COEX_TEST_CONTACTS: "" }, "TEST_CONTACT_ALLOWLIST_MISSING"],
    ["paid replies on", { WHATSAPP_REACTIVE_RESPONSE_ENABLED: "true" }, "PAID_REPLIES_MUST_BE_OFF"],
    ["paid tester allowance on", { TESTER_PAID_ALLOWANCE_ENABLED: "true" }, "PAID_TESTER_ALLOWANCE_MUST_BE_OFF"],
    ["reminders on without coexistence", { ORDER_INTENT_AUTOMATION_ENABLED: "true", COEX_ENABLED: "false" }, "REMINDERS_OFF_UNTIL_HUMAN_OWNERSHIP_GUARD_EXISTS"],
    ["global test mode on", { WHATSAPP_TEST_MODE: "true" }, "GLOBAL_TEST_MODE_MUST_BE_OFF"],
    ["production D1 name in a var", { SOME_VAR: "getfreeseeds-staging" }, "PRODUCTION_IDENTIFIER_IN:SOME_VAR"]
  ])("refuses: %s", (_name, change, problem) => expect(coexEnvironmentProblems({ ...good(), ...change })).toContain(problem));

  it("refuses the production number in the coexistence test environment", () => {
    const payload = { entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "1323932417479627" } } }] }] };
    expect(coexWebhookRefusal(payload, SECONDARY)).toBe("COEX_PRODUCTION_NUMBER_REJECTED");
    expect(coexWebhookRefusal({ entry: [{ changes: [{ field: "smb_message_echoes", value: { metadata: { phone_number_id: "900000000000009" } } }] }] }, SECONDARY)).toBe("COEX_PHONE_NUMBER_ID_MISMATCH");
    expect(coexWebhookRefusal({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: SECONDARY } } }] }] }, SECONDARY)).toBeNull();
    expect(webhookPhoneNumberIds(null)).toEqual([]);
  });

  describe("outbound guard", () => {
    const send = (body: unknown, path = `/v26.0/${SECONDARY}/messages`, method = "POST") => coexOutboundRefusal({ url: `https://graph.facebook.com${path}`, method, body: JSON.stringify(body) }, SECONDARY, [CONTACT]);
    it("allows a free-form text to an allowlisted contact from the secondary number", () => expect(send({ to: CONTACT, type: "text", text: { body: "x" } })).toBeNull());
    it("allows read receipts and read-only media lookups", () => {
      expect(send({ status: "read", message_id: "wamid.x" })).toBeNull();
      expect(coexOutboundRefusal({ url: "https://graph.facebook.com/v26.0/123456", method: "GET", body: "" }, SECONDARY, [CONTACT])).toBeNull();
    });
    it("allows downloading received media from Meta's media host, and nothing else there", () => {
      const call = (url: string, method: string) => coexOutboundRefusal({ url, method, body: "" }, SECONDARY, [CONTACT]);
      expect(call("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1", "GET")).toBeNull();
      expect(call("https://lookaside.fbsbx.com/whatsapp_business/attachments/", "POST")).toBe("COEX_OUTBOUND_HOST_FORBIDDEN");
      expect(call("http://lookaside.fbsbx.com/x", "GET")).toBe("COEX_OUTBOUND_HOST_FORBIDDEN");
      expect(call("https://lookaside.fbsbx.com.example.com/x", "GET")).toBe("COEX_OUTBOUND_HOST_FORBIDDEN");
    });
    it("refuses other hosts", () => expect(coexOutboundRefusal({ url: "https://example.com/x", method: "POST", body: "{}" }, SECONDARY, [CONTACT])).toBe("COEX_OUTBOUND_HOST_FORBIDDEN"));
    it("refuses a recipient outside the allowlist", () => expect(send({ to: "920000000555", type: "text" })).toBe("COEX_OUTBOUND_RECIPIENT_NOT_ALLOWLISTED"));
    it("refuses templates (proactive, billable)", () => expect(send({ to: CONTACT, type: "template" })).toBe("COEX_OUTBOUND_TEMPLATE_FORBIDDEN"));
    it("refuses sending from the production phone number id", () => expect(send({ to: CONTACT, type: "text" }, "/v26.0/1323932417479627/messages")).toBe("COEX_OUTBOUND_PRODUCTION_IDENTIFIER"));
    it("refuses sending from any other phone number id", () => expect(send({ to: CONTACT, type: "text" }, "/v26.0/900000000000777/messages")).toBe("COEX_OUTBOUND_PATH_FORBIDDEN"));
    it("refuses a production identifier inside a body", () => expect(send({ to: CONTACT, type: "text", text: { body: "923044429933" } })).toBe("COEX_OUTBOUND_PRODUCTION_IDENTIFIER"));
    it("refuses account-management and deregister paths", () => {
      expect(send({}, `/v26.0/${SECONDARY}/deregister`)).toBe("COEX_OUTBOUND_PATH_FORBIDDEN");
      expect(send({}, `/v26.0/${SECONDARY}/register`)).toBe("COEX_OUTBOUND_PATH_FORBIDDEN");
    });
  });
});

describe("coexistence staging party filter (GFS-WA-COEX-010, synthetic)", () => {
  const BUSINESS = "920000000011";
  const OUTSIDER = "920000000055";
  const wh = (value: Record<string, unknown>) => ({ object: "whatsapp_business_account", entry: [{ id: "0", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: SECONDARY }, ...value } }] }] });
  it("lets an allowlisted tester's message through", () => {
    expect(coexPartyRefusal(wh({ contacts: [{ wa_id: CONTACT }], messages: [{ from: CONTACT }] }), [CONTACT], BUSINESS)).toBeNull();
  });
  it("drops a message from anyone else before it is stored", () => {
    expect(coexPartyRefusal(wh({ contacts: [{ wa_id: OUTSIDER }], messages: [{ from: OUTSIDER }] }), [CONTACT], BUSINESS)).toBe("COEX_PARTY_NOT_ALLOWLISTED");
  });
  it("drops a mixed batch that names an outsider", () => {
    expect(coexPartyRefusal(wh({ messages: [{ from: CONTACT }, { from: OUTSIDER }] }), [CONTACT], BUSINESS)).toBe("COEX_PARTY_NOT_ALLOWLISTED");
  });
  it("checks delivery statuses, staff echoes and synced contacts", () => {
    expect(coexPartyRefusal(wh({ statuses: [{ recipient_id: OUTSIDER }] }), [CONTACT], BUSINESS)).toBe("COEX_PARTY_NOT_ALLOWLISTED");
    expect(coexPartyRefusal(wh({ message_echoes: [{ from: BUSINESS, to: CONTACT }] }), [CONTACT], BUSINESS)).toBeNull();
    expect(coexPartyRefusal(wh({ message_echoes: [{ from: BUSINESS, to: OUTSIDER }] }), [CONTACT], BUSINESS)).toBe("COEX_PARTY_NOT_ALLOWLISTED");
    expect(coexPartyRefusal(wh({ state_sync: [{ contact: { phone_number: "+" + OUTSIDER } }] }), [CONTACT], BUSINESS)).toBe("COEX_PARTY_NOT_ALLOWLISTED");
  });
  it("passes payloads that name no person (account updates, empty batches)", () => {
    expect(webhookParties(wh({ messages: [] }))).toEqual([]);
    expect(coexPartyRefusal(wh({}), [CONTACT], BUSINESS)).toBeNull();
    expect(coexPartyRefusal(null, [CONTACT], BUSINESS)).toBeNull();
  });
  it("normalises formatting before comparing", () => {
    expect(coexPartyRefusal(wh({ messages: [{ from: "+" + CONTACT }] }), ["+" + CONTACT.slice(0, 2) + " " + CONTACT.slice(2)], BUSINESS)).toBeNull();
  });
});
