// GFS-WA-QA-001: the handset transport reaches Meta only from a clean test sender, to an allowlisted recipient, in an open window.
import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FORBIDDEN_TEST_SENDERS, mayReachMeta, metaTestProblems, prepareInbound } from "../scripts/qa/meta-test-transport";

const tester = "920000099999", stranger = "923001234567", phone = "555000111222333";
const now = Date.parse("2026-12-17T10:00:00.000Z");
const env = { QA_TRANSPORT: "meta_test", QA_TEST_PHONE_NUMBER_ID: phone, META_PHONE_NUMBER_ID: phone, QA_RECIPIENT_SHA256: createHash("sha256").update(tester).digest("hex"), QA_ZERO_CHARGE_CONFIRMED: "NO_PAYMENT_METHOD", QA_SEND_UNTIL: new Date(now + 3_600_000).toISOString(), META_ACCESS_TOKEN: "synthetic", META_APP_SECRET: "synthetic-secret" };
const messages = new URL(`https://graph.facebook.com/v25.0/${phone}/messages`);
const text = (to: string) => JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: "synthetic" } });
const send = (patch: Record<string, unknown> = {}, body = text(tester), url = messages) => mayReachMeta({ ...env, ...patch }, url, "POST", body, now);

describe("outbound", () => {
  it("allows a text to the allowlisted tester", async () => expect(await send()).toBe(true));
  it.each<[string, Record<string, unknown>]>([
    ["the transport is off", { QA_TRANSPORT: undefined }],
    ["no sender is configured", { QA_TEST_PHONE_NUMBER_ID: "", META_PHONE_NUMBER_ID: "" }],
    ["the sender differs from the Worker's", { META_PHONE_NUMBER_ID: "555000111222999" }],
    ["no allowlist", { QA_RECIPIENT_SHA256: "" }],
    ["zero charge is unconfirmed", { QA_ZERO_CHARGE_CONFIRMED: "" }],
    ["the window has passed", { QA_SEND_UNTIL: new Date(now - 1).toISOString() }],
    ["the window is open-ended", { QA_SEND_UNTIL: new Date(now + 30 * 86_400_000).toISOString() }],
    ["no token", { META_ACCESS_TOKEN: "" }]
  ])("refuses when %s", async (_name, patch) => expect(await send(patch)).toBe(false));
  it.each(FORBIDDEN_TEST_SENDERS)("refuses production or Hoja sender %s", async (id) => {
    expect(await send({ QA_TEST_PHONE_NUMBER_ID: id, META_PHONE_NUMBER_ID: id }, text(tester), new URL(`https://graph.facebook.com/v25.0/${id}/messages`))).toBe(false);
    expect(metaTestProblems({ ...env, QA_TEST_PHONE_NUMBER_ID: id, META_PHONE_NUMBER_ID: id }, now)).toContain("TEST_SENDER_FORBIDDEN");
  });
  it("refuses any other recipient", async () => expect(await send({}, text(stranger))).toBe(false));
  it("refuses templates, which can be billed", async () => expect(await send({}, JSON.stringify({ to: tester, type: "template", template: { name: "x" } }))).toBe(false));
  it.each([`https://graph.facebook.com/v25.0/999999999999999/messages`, `https://graph.facebook.com/v25.0/1618774386685895/events`, `https://graph.facebook.com/v25.0/${phone}/register`, `https://graph.facebook.com/v25.0/${phone}/deregister`, `https://example.test/v25.0/${phone}/messages`])("refuses %s", async (url) => expect(await send({}, text(tester), new URL(url))).toBe(false));
  it("refuses an unreadable body", async () => expect(await send({}, "not json")).toBe(false));
  it("allows media metadata reads but no other host", async () => {
    expect(await mayReachMeta(env, new URL("https://graph.facebook.com/v25.0/123456"), "GET", null, now)).toBe(true);
    expect(await mayReachMeta(env, new URL("https://example.test/v25.0/123456"), "GET", null, now)).toBe(false);
  });
});

describe("inbound", () => {
  const raw = (value: unknown) => JSON.stringify({ entry: [{ changes: [{ value }] }] });
  const sign = (body: string, secret = env.META_APP_SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const take = (body: string, signature = sign(body)) => prepareInbound(env, body, signature, now);

  it("refuses a wrong signature", async () => {
    const body = raw({ messages: [{ from: tester }] });
    expect(await take(body, sign(body, "other"))).toEqual({ kind: "refused", reason: "SIGNATURE_INVALID" });
  });
  it("refuses a message or status from anyone else", async () => {
    for (const value of [{ messages: [{ from: stranger }] }, { statuses: [{ recipient_id: stranger }] }, { messages: [{ from: tester }, { from: stranger }] }]) expect(await take(raw(value))).toEqual({ kind: "refused", reason: "WA_QA_RECIPIENT_NOT_ALLOWLISTED" });
  });
  it("adds the synthetic referral and re-signs", async () => {
    const result = await take(raw({ messages: [{ from: tester, type: "text" }] }));
    expect(result.kind).toBe("forward");
    if (result.kind !== "forward") return;
    expect(JSON.parse(result.body).entry[0].changes[0].value.messages[0].referral.source_type).toBe("ad");
    expect(result.signature).toBe(sign(result.body));
  });
  it("reports a billable status and never rewrites it as free", async () => {
    expect(await take(raw({ statuses: [{ recipient_id: tester, status: "delivered", pricing: { billable: true } }] }))).toEqual({ kind: "billable" });
  });
});
