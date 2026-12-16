// Meta sets a free entry point window to end seven days after our first reply, rounded up to the next minute.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { evaluateStoredFreeWhatsAppOutbound, FEP_OPENING_POLICY_VERSION } from "../packages/core/src/free-messaging";
import { persistInboundConversationActivity, persistWebhookRecords } from "../packages/core/src/webhook";
import { d1Changes } from "./helpers/d1-changes";

const sender = "920000000000";
const DAY = 24 * 60 * 60;
type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[] }>; run: () => Promise<{ meta: { changes: number } }> };

async function setup(windowSeconds: number) {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...(args as never[]))) } })
  });
  const db = { prepare: (sql: string) => statement(sql), batch: async (list: Statement[]) => { for (const item of list) await item.run(); return []; } } as unknown as D1Database;
  const replied = Math.floor(Date.now() / 1000) - 30;
  const at = (seconds: number) => new Date(seconds * 1000).toISOString();
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("synthetic-first-reply")))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const openingResponse = { sourceType: "CTWA_AD", clickIdHash: "a".repeat(64), referralAt: at(replied - 5), policyVerified: true, policyRef: FEP_OPENING_POLICY_VERSION, sourceEvidenceRef: "synthetic", firstResponseMessageIdHash: hash, firstResponseAttemptedAt: at(replied), firstBusinessResponseAt: at(replied) };
  sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,last_inbound_at,created_at,updated_at) VALUES('w',?,'NEW',?,?,?,?)").run(sender, JSON.stringify({ language: "en", freeMessagingEvidence: { openingResponse } }), at(replied - 5), at(replied - 5), at(replied - 5));
  const callback = async (status: Record<string, unknown>) => {
    const payload = { entry: [{ changes: [{ value: { statuses: [{ id: "synthetic-first-reply", recipient_id: sender, pricing: { billable: false, pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" }, ...status }] } }] }] };
    await persistWebhookRecords(db, payload, new TextEncoder().encode(JSON.stringify(payload)).buffer as ArrayBuffer, crypto.randomUUID());
  };
  await callback({ status: "sent", timestamp: String(replied), conversation: { id: "c", expiration_timestamp: String(replied + windowSeconds), origin: { type: "referral_conversion" } } });
  await callback({ status: "delivered", timestamp: String(replied + 2) });
  return { db, replied };
}

describe("ad referrals and charge pauses", () => {
  const inbound = async (referral: Record<string, string> | undefined) => {
    const { db } = await setup(7 * DAY - 60);
    const from = "920000000001";
    const now = Math.floor(Date.now() / 1000);
    const payload = { entry: [{ changes: [{ value: { messages: [{ id: "synthetic-inbound", from, type: "text", timestamp: String(now), text: { body: "hello" }, ...(referral ? { referral } : {}) }] } }] }] };
    await persistWebhookRecords(db, payload, new TextEncoder().encode(JSON.stringify(payload)).buffer as ArrayBuffer, crypto.randomUUID());
    await persistInboundConversationActivity(db, [{ id: "synthetic-inbound", from, kind: "text", providerTimestamp: new Date(now * 1000).toISOString(), ...(referral ? { referral: { sourceType: referral.source_type!, ...(referral.ctwa_clid ? { ctwaClid: referral.ctwa_clid } : {}) } } : {}) }]);
    return evaluateStoredFreeWhatsAppOutbound(db, from, "en", new Date(), { allowFepOpeningResponse: true });
  };
  it("gives the free first reply to an ad referral that has no click id", async () => {
    expect(await inbound({ source_type: "ad", source_id: "synthetic-ad" })).toMatchObject({ eligible: true, basis: "FEP_OPENING_RESPONSE" });
  });
  it("still gives it to an ad referral with a click id", async () => {
    expect(await inbound({ source_type: "ad", ctwa_clid: "synthetic-click" })).toMatchObject({ eligible: true, basis: "FEP_OPENING_RESPONSE" });
  });
  it.each([["no referral", undefined], ["a post referral", { source_type: "post" }]])("gives nothing to %s", async (_name, referral) => {
    expect(await inbound(referral)).toMatchObject({ eligible: false });
  });
  it("keeps verified free replies going while a charge pause is active, and nothing else", async () => {
    const { db } = await setup(7 * DAY - 60);
    const hash = "b".repeat(64), at = new Date().toISOString();
    await db.prepare("INSERT INTO whatsapp_billing_incidents(provider_message_hash,recipient_hash,category_hash,evidence_hash,detected_at,status) VALUES(?,?,?,?,?,'ACTIVE')").bind(hash, "c".repeat(64), hash, hash, at).run();
    await db.prepare("INSERT INTO whatsapp_system_send_pauses(pause_key,incident_provider_message_hash,reason_code,status,created_at) VALUES('WABA_GLOBAL',?,'CONFIRMED_BILLABLE_DELIVERY_REQUIRES_OWNER_REVIEW','ACTIVE',?)").bind(hash, at).run();
    expect(await evaluateStoredFreeWhatsAppOutbound(db, sender)).toMatchObject({ eligible: true, basis: "FEP" });
    await db.prepare("UPDATE whatsapp_conversations SET state_data='{\"language\":\"en\"}' WHERE wa_id=?").bind(sender).run();
    expect(await evaluateStoredFreeWhatsAppOutbound(db, sender)).toEqual({ eligible: false, reason: "GLOBAL_BILLING_INCIDENT_PAUSE" });
  });
});

describe("ad referral that arrives after the customer's next message", () => {
  // WhatsApp can deliver two quick messages in reverse order: the ad click is sent first and arrives second.
  const arrive = async (referralAgeSeconds: number) => {
    const { db } = await setup(7 * DAY - 60);
    const from = "920000000002";
    const now = Math.floor(Date.now() / 1000);
    for (const message of [
      { id: "synthetic-second-sent", at: now, referral: undefined },
      { id: "synthetic-first-sent", at: now - referralAgeSeconds, referral: { source_type: "ad", ctwa_clid: "synthetic-click" } }
    ]) {
      const payload = { entry: [{ changes: [{ value: { messages: [{ id: message.id, from, type: "text", timestamp: String(message.at), text: { body: "hello" }, ...(message.referral ? { referral: message.referral } : {}) }] } }] }] };
      await persistWebhookRecords(db, payload, new TextEncoder().encode(JSON.stringify(payload)).buffer as ArrayBuffer, crypto.randomUUID());
      await persistInboundConversationActivity(db, [{ id: message.id, from, kind: "text", providerTimestamp: new Date(message.at * 1000).toISOString(), ...(message.referral ? { referral: { sourceType: "ad", ctwaClid: "synthetic-click" } } : {}) }]);
    }
    const row = await db.prepare("SELECT last_inbound_message_id AS id FROM whatsapp_conversations WHERE wa_id=?").bind(from).first<{ id: string }>();
    return { latest: row?.id, decision: await evaluateStoredFreeWhatsAppOutbound(db, from, "en", new Date(), { allowFepOpeningResponse: true }) };
  };
  it("keeps the ad click, without moving the latest message back", async () => {
    expect(await arrive(2)).toMatchObject({ latest: "synthetic-second-sent", decision: { eligible: true, basis: "FEP_OPENING_RESPONSE" } });
  });
  it("gives nothing when the late ad click is more than 24 hours old", async () => {
    expect(await arrive(DAY + 60)).toMatchObject({ latest: "synthetic-second-sent", decision: { eligible: false } });
  });
});

describe("free entry point evidence", () => {
  it.each([["inside seven days", 7 * DAY - 60], ["rounded up to the next minute", 7 * DAY + 60]])("is accepted when the window ends %s", async (_name, seconds) => {
    const { db } = await setup(seconds);
    expect(await evaluateStoredFreeWhatsAppOutbound(db, sender)).toMatchObject({ eligible: true, basis: "FEP" });
  });

  it("never allows a send past seven days from the first reply", async () => {
    const { db, replied } = await setup(7 * DAY + 60);
    const late = new Date((replied + 7 * DAY - 30) * 1000);
    expect(await evaluateStoredFreeWhatsAppOutbound(db, sender, undefined, late)).toMatchObject({ eligible: false });
  });

  it("rejects a window that is longer than Meta grants", async () => {
    const { db } = await setup(7 * DAY + 3600);
    expect(await evaluateStoredFreeWhatsAppOutbound(db, sender)).toMatchObject({ eligible: false, reason: "FREE_BILLING_UNKNOWN_OR_MISMATCHED" });
  });
});
