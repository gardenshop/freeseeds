import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseAnalyticsFilters, readMessageOutcomes } from "../apps/admin/src/analytics";

// Synthetic data. Mirrors the reconciled production pattern: reactive-budget ledger rows are not messages,
// a policy block and a superseded reply are not failures, delivery comes from every reply's own status.
describe("accurate message outcomes (reporting candidate)", () => {
  it("separates answered, delivered, read, policy-suppressed, superseded, failed and unresolved", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE outbound_messages(id TEXT, idempotency_key TEXT, status TEXT, last_error TEXT, created_at TEXT);
      CREATE TABLE whatsapp_lead_accounting(inbound_event_hash TEXT, outcome TEXT, received_at TEXT);`);
    const at = "2026-10-30T10:00:00.000Z";
    const rows: Array<[string, string, string | null]> = [
      ["conversation_reply:a", "READ", null], ["conversation_reply:b", "DELIVERED", null], ["conversation_reply:c", "SENT", null],
      ["reactive_response:d", "SENT", null], ["reactive_response:e", "SENT", null],
      ["payment-choice-recovery:f", "PERMANENT_FAILURE", "FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED"],
      ["conversation_reply:g", "PERMANENT_FAILURE", "WHATSAPP_INBOUND_MESSAGE_STALE"],
      ["conversation_reply:h", "PERMANENT_FAILURE", "META_REJECTED"], ["conversation_reply:i", "UNKNOWN_ACCEPTANCE", null]
    ];
    rows.forEach(([key, status, error], index) => db.prepare("INSERT INTO outbound_messages VALUES(?,?,?,?,?)").run(String(index), key, status, error, at));
    db.prepare("INSERT INTO outbound_messages VALUES('x','conversation_reply:old','READ',NULL,'2026-10-29T10:00:00.000Z')").run();
    for (const outcome of ["UNRESOLVED_UNSUPPORTED_MESSAGE", "UNRESOLVED_NO_RESPONSE", "UNRESOLVED_RESPONSE_DELIVERY_FAILURE", "RESPONSE_READ", "RESPONSE_ACCEPTED", "SUPPRESSED_SERVICE_WINDOW", "PROCESSED_RECEIPT_INPUT"]) db.prepare("INSERT INTO whatsapp_lead_accounting VALUES(?,?,?)").run(outcome, outcome, at);
    const run = async <T>(sql: string, bindings: unknown[]) => db.prepare(sql).all(...(bindings as SQLInputValue[])) as T[];
    const result = await readMessageOutcomes(parseAnalyticsFilters({ from: "2026-10-30", to: "2026-10-30" }), run);
    expect(result).toEqual({ available: true, answered: 3, delivered: 2, read: 1, suppressedByPolicy: 1, superseded: 1, failed: 2, inputs: { total: 6, answered: 2, suppressed: 1, failed: 1, unresolved: 2, coveragePct: 33.33 } });
  });

  it("reports unavailable when the tables are absent", async () => {
    const db = new DatabaseSync(":memory:");
    const run = async <T>(sql: string, bindings: unknown[]) => db.prepare(sql).all(...(bindings as SQLInputValue[])) as T[];
    expect((await readMessageOutcomes(parseAnalyticsFilters({ from: "2026-10-30", to: "2026-10-30" }), run)).available).toBe(false);
  });
});
