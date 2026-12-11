// GFS-INTENT-TIMELINE-001: the Admin reminders page shows the current 30-minute lifecycle from D1 records only.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";
import { INTENT_TIMELINE_SCRIPT, UNMATCHED_RECEIPTS_SCRIPT } from "../apps/admin/src/intent-timeline";

type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[] }>; run: () => Promise<{ meta: { changes: number } }> };

function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => { if (next.length > 100) throw new Error("D1: too many bound parameters (limit 100)"); return statement(sql, next); },
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } })
  });
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: async (items: Statement[]) => Promise.all(items.map((item) => item.run())) } };
}

const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
const call = (db: unknown, path: string) => app.fetch(new Request(`https://admin.example.test${path}`, { headers: auth }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);

function seed(sqlite: DatabaseSync, number: string, intentState: string, test = 0) {
  const now = "2026-12-10T10:00:00.000Z";
  sqlite.exec("INSERT OR IGNORE INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES('c','Synthetic Customer','1 Synthetic Street','Synthetic Park','Synthetic City','03000000000','923000000000','h','2026-12-10','2026-12-10')");
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason) VALUES(?,?,'c','SYNTHETIC',1,0,250,250,'PAYMENT_PENDING','PENDING',?,?,?,?,?)").run(`o-${number}`, number, now, now, test, test, test ? "RECIPIENT_SCOPED_TEST_ORDER" : null);
  sqlite.prepare("INSERT INTO order_confirmation_intents(intent_id,workflow_version,order_id,conversation_id,state,advance_total_pkr,cod_enabled,cod_fee_pkr,cod_total_pkr,cod_policy_revision,collection_policy_hash,remittance_policy_hash,presentation_message_id,presented_at,deadline_at,created_at,updated_at) VALUES(?,'GFS-ORDERFLOW-INTENT-030-V1',?,'conv',?,250,1,125,375,'r','a','b',?,?,?,?,?)")
    .run(`i-${number}`, `o-${number}`, intentState, `pm-${number}`, now, "2026-12-10T10:30:00.000Z", now, now);
  for (const [minutes, status, why] of [[10, "SENT", null], [25, "SUPPRESSED", "FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED"], [30, "SENT", null]] as const)
    sqlite.prepare("INSERT INTO order_confirmation_intent_stages(intent_id,stage_minutes,due_at,status,idempotency_key,last_error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(`i-${number}`, minutes, "2026-12-10T10:10:00.000Z", status, `k-${number}-${minutes}`, why, now, now);
  sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,customer_id,kind,status,attempt_count,created_at,updated_at) VALUES(?,?,?,'c','ORDER_INTENT_T10','READ',1,?,?)").run(`m-${number}`, `mk-${number}`, `o-${number}`, now, now);
}

describe("30-minute order lifecycle on the reminders page", () => {
  it("reports a failed read as an error, never as an empty successful timeline", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-TIMELINE-ERR", "EXPIRED");
    const failing = { ...db, prepare: (sql: string) => { if (sql.includes("order_confirmation_intent_followup_stages")) throw new Error("D1_ERROR: simulated partial-query failure"); return db.prepare(sql); } };
    const body = (await (await call(failing, "/api/payment-reminders")).json()) as { intentTimeline: unknown[]; intentTimelineError: string | null };
    expect(body.intentTimeline).toEqual([]);
    expect(body.intentTimelineError).toBe("TIMELINE_QUERY_FAILED");
    const ok = (await (await call(db, "/api/payment-reminders")).json()) as { intentTimeline: unknown[]; intentTimelineError: string | null };
    expect(ok.intentTimelineError).toBeNull();
    expect(ok.intentTimeline).toHaveLength(1);
  });
  it("shows the error text and refreshes only while the tab is visible", () => {
    expect(INTENT_TIMELINE_SCRIPT).toContain("This is not an empty result");
    expect(INTENT_TIMELINE_SCRIPT).toContain("if(!document.hidden)load()");
    expect(() => new Function(INTENT_TIMELINE_SCRIPT)).not.toThrow();
  });

  it("stays within D1's 100 bound-parameter limit and returns the 60 newest intents with their stages", async () => {
    const { sqlite, db } = database();
    for (let n = 1; n <= 70; n++) seed(sqlite, `FS-TEST-TL-${String(n).padStart(3, "0")}`, "EXPIRED");
    const body = (await (await call(db, "/api/payment-reminders")).json()) as { intentTimeline: Array<{ stages: Array<{ stage: number; status: string }> }> };
    expect(body.intentTimeline).toHaveLength(60);
    expect(body.intentTimeline.every((row) => row.stages.find((s) => s.stage === 10)?.status === "SENT")).toBe(true);
  });

  it("returns authoritative stages, messages, deadline and states, with no message bodies", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-TIMELINE-A", "ADVANCE_PENDING");
    seed(sqlite, "FS-TEST-TIMELINE-B", "EXPIRED");
    const response = await call(db, "/api/payment-reminders");
    expect(response.status).toBe(200);
    const body = await response.json() as { intentTimeline: Array<Record<string, unknown> & { orderNumber: string; stages: Array<{ stage: number; status: string; reason: string | null; message: unknown }> }> };
    expect(body.intentTimeline).toHaveLength(2);
    const a = body.intentTimeline.find((row) => row.orderNumber === "FS-TEST-TIMELINE-A")!;
    expect(a).toMatchObject({ intentState: "ADVANCE_PENDING", t0: "2026-12-10T10:00:00.000Z", deadlineAt: "2026-12-10T10:30:00.000Z", testOrder: false, advanceAuthorized: false, trackingReference: null, label: null });
    expect(a.stages.map((stage: { stage: number; status: string }) => [stage.stage, stage.status])).toEqual([[10, "SENT"], [20, "NOT_SCHEDULED"], [25, "SUPPRESSED"], [30, "SENT"]]);
    expect(a.stages[0].message).toMatchObject({ status: "READ" });
    expect(a.stages[2].reason).toBe("FREE_MESSAGE_BLOCKED:FREE_BILLING_UNKNOWN_OR_MISMATCHED");
    expect(body.intentTimeline.find((row) => row.orderNumber === "FS-TEST-TIMELINE-B")!).toMatchObject({ intentState: "EXPIRED", testOrder: false });
    expect(JSON.stringify(body.intentTimeline)).not.toMatch(/"body"|03000000000|923000000000/);
  });

  it("shows authorization, COD conversion and the internal reference as internal, never as postal tracking", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-TIMELINE-C", "CONFIRMED_COD");
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('a1','COD_FALLBACK_AUTHORIZED','CUSTOMER','x','ORDER','o-FS-TEST-TIMELINE-C','c1',?,'2026-12-10T10:01:00.000Z'),('a2','COD_FALLBACK_CONVERTED','SYSTEM','x','ORDER','o-FS-TEST-TIMELINE-C','c2',?,'2026-12-10T10:30:00.000Z')")
      .run(JSON.stringify({ intentId: "i-FS-TEST-TIMELINE-C" }), JSON.stringify({ intentId: "i-FS-TEST-TIMELINE-C" }));
    sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES('o-FS-TEST-TIMELINE-C','VPL26120001','VPL','2612',1,'SYSTEM','2026-12-10T10:30:00.000Z')").run();
    const row = ((await (await call(db, "/api/payment-reminders")).json()) as { intentTimeline: Array<Record<string, unknown> & { orderNumber: string; stages: Array<{ stage: number; status: string; reason: string | null; message: unknown }> }> }).intentTimeline[0]!;
    expect(row).toMatchObject({ advanceAuthorized: true, codConverted: true, trackingReference: "VPL26120001", officialArticle: false, orderId: "o-FS-TEST-TIMELINE-C", labelGenerated: false });
  });

  it("renders the current section above a separately labelled legacy history, in Pakistan time", async () => {
    const { db } = database();
    expect(() => new Function(UNMATCHED_RECEIPTS_SCRIPT)).not.toThrow();
    const html = await (await call(db, "/payment-reminders")).text();
    expect(html).toContain("30-minute order lifecycle (current)");
    expect(html).toContain("Legacy recovery history (+15/+210; not used for current 30-minute orders)");
    expect(html.indexOf("30-minute order lifecycle")).toBeLessThan(html.indexOf("Legacy recovery history"));
    expect(html).toContain("Asia/Karachi");
    expect(html).toContain("No 30-minute orders recorded.");
    expect(html).toContain("assigned article; tracking after Pakistan Post registration");
  });

  it("lists a retained receipt file for review without any customer number, ahead of the timeline", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-RCPT-A", "AWAITING_DECISION");
    sqlite.prepare("INSERT INTO unmatched_payment_receipts(id,event_id_hash,wa_id,provider_media_id,r2_object_key,sha256,mime_type,size_bytes,reason,candidate_order_id,conflict,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("u1", "h".repeat(64), "923000000000", "media-1", "receipts/UNMATCHED/2026-12-11/x", "a".repeat(64), "application/pdf", 10, "NO_ELIGIBLE_PAYMENT_ORDER", "o-FS-TEST-RCPT-A", "COD_ALREADY_CONFIRMED", "OPEN", "2026-12-11T08:00:00.000Z");
    const body = await (await call(db, "/api/payment-reminders")).json() as { unmatchedReceipts: Array<Record<string, unknown>> };
    expect(body.unmatchedReceipts).toEqual([{ id: "u1", at: "2026-12-11T08:00:00.000Z", reason: "NO_ELIGIBLE_PAYMENT_ORDER", conflict: "COD_ALREADY_CONFIRMED", status: "OPEN", mime: "application/pdf", sizeBytes: 10, orderNumber: "FS-TEST-RCPT-A", orderState: expect.any(String), fileKey: "receipts/UNMATCHED/2026-12-11/x" }]);
    expect(JSON.stringify(body.unmatchedReceipts)).not.toContain("923000000000");
    const html = await (await call(db, "/payment-reminders")).text();
    expect(html.indexOf("Receipts needing review")).toBeGreaterThan(-1);
    expect(html.indexOf("Receipts needing review")).toBeLessThan(html.indexOf("30-minute order lifecycle (current)"));
  });
});
