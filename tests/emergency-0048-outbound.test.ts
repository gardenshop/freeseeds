import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, it } from "vitest";
import { diagnoseEmergency0048Outbound } from "../apps/api/src/emergency-0048-outbound";
import { evaluateFreeWhatsAppOutbound, FEP_OPENING_POLICY_VERSION } from "../packages/core/src/free-messaging";

it("reuses the free evaluator for synthetic CTWA and never falls back to paid", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  const openingResponse = { sourceType: "CTWA_AD" as const, clickIdHash: "a".repeat(64), referralAt: "2026-01-01T11:00:00Z", policyVerified: true as const, policyRef: FEP_OPENING_POLICY_VERSION, sourceEvidenceRef: "synthetic-evidence" };
  const input = { now, lastInboundAt: "2026-01-01T11:00:00Z", form: "FREEFORM" as const, category: "SERVICE" as const, locale: "en" as const, allowFepOpeningResponse: true, evidence: { openingResponse } };
  expect(evaluateFreeWhatsAppOutbound(input)).toMatchObject({ eligible: true, basis: "FEP_OPENING_RESPONSE" });
  expect(evaluateFreeWhatsAppOutbound({ ...input, now: new Date("2026-01-02T11:00:00Z") })).toMatchObject({ eligible: false });
  expect(evaluateFreeWhatsAppOutbound({ ...input, optedOut: true })).toEqual({ eligible: false, reason: "CUSTOMER_OPTED_OUT" });
  expect(evaluateFreeWhatsAppOutbound({ ...input, billingIncidentActive: true })).toMatchObject({ eligible: false });
  expect(evaluateFreeWhatsAppOutbound({ ...input, evidence: {} })).toEqual({ eligible: false, reason: "FREE_BILLING_UNKNOWN_OR_MISMATCHED" });
  expect(evaluateFreeWhatsAppOutbound({ ...input, form: "TEMPLATE", evidence: {} })).toMatchObject({ eligible: false });
});

it("holds fresh and historical events on actual synthetic schema 0048 without writes or CAPI", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= 48).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
    sqlite.exec("INSERT INTO whatsapp_events VALUES ('synthetic-old','message:synthetic-old','MESSAGE','hash','RECOVERY_SUPPRESSED','corr','2020-01-01')");
    const before = sqlite.prepare("SELECT total_changes() AS changes").get();
    const db = { prepare(sql: string) { return { bind: (...args: SQLInputValue[]) => ({ first: async () => sqlite.prepare(sql).get(...args) ?? null }), first: async () => sqlite.prepare(sql).get() ?? null }; } } as unknown as D1Database;
    const input = { db, eventId: "synthetic-new", waId: "synthetic-recipient", now: new Date("2026-01-01T12:00:00Z"), activationCutoffSeconds: 1767260000, eventTimestampSeconds: 1767268000 };
    expect(await diagnoseEmergency0048Outbound(input)).toEqual({ eligible: false, reason: "BILLING_BLOCK_STORAGE_UNAVAILABLE" });
    expect(await diagnoseEmergency0048Outbound({ ...input, eventId: "synthetic-old" })).toEqual({ eligible: false, reason: "HISTORICAL_OR_DUPLICATE_EVENT" });
    expect(await diagnoseEmergency0048Outbound({ ...input, eventTimestampSeconds: input.activationCutoffSeconds })).toEqual({ eligible: false, reason: "FRESHNESS_UNVERIFIED" });
    expect(sqlite.prepare("SELECT total_changes() AS changes").get()).toEqual(before);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM capi_events").get()).toEqual({ count: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM outbox_jobs").get()).toEqual({ count: 0 });
  } finally { sqlite.close(); }
});
