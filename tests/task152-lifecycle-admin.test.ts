// Task152: Admin shows each order's actual 30-minute lifecycle (T0, deadline, elapsed time, +10/+20/+25 status,
// +30 outcome, COD consent and the plain review reason) and keeps the legacy +15/+210 history separate. Synthetic data only.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";
import { INTENT_TIMELINE_MARKUP, INTENT_TIMELINE_SCRIPT, intentReviewLabel, readIntentTimeline } from "../apps/admin/src/intent-timeline";
import { conversationsDashboardPageHtml } from "../apps/admin/src/conversations-dashboard";

type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[]; meta: { rows_read: number } }>; run: () => Promise<{ meta: { changes: number } }> };

function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => { if (next.length > 100) throw new Error("D1: too many bound parameters (limit 100)"); return statement(sql, next); },
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])), meta: { rows_read: 1 } }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } })
  });
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: async (items: Statement[]) => Promise.all(items.map((item) => item.run())) } };
}

const T0 = "2026-12-25T12:07:31.000Z", DEADLINE = "2026-12-25T12:37:31.000Z";
function seed(sqlite: DatabaseSync, n: string, opts: { intentState?: string; orderState?: string; review?: [string, Record<string, unknown>]; consentAt?: string; cod?: boolean } = {}) {
  sqlite.exec("INSERT OR IGNORE INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at,wa_id) VALUES('c','Synthetic Customer','1 Synthetic Street','Synthetic Park','Synthetic City','03000000000','923000000000','h','2026-12-25T00:00:00Z','2026-12-25T00:00:00Z','923000000000')");
  sqlite.exec("INSERT OR IGNORE INTO whatsapp_conversations(id,wa_id,state,created_at,updated_at) VALUES('conv','923000000000','REVIEW','2026-12-25T00:00:00Z','2026-12-25T00:00:00Z')");
  const orderState = opts.orderState ?? "DETAILS_COMPLETED";
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at,test_order,financial_fulfillment_hold) VALUES(?,?,'c','FREE',1,0,250,250,?,?,?,?,0,0)")
    .run(`o-${n}`, n, orderState, orderState === "COD_PENDING" ? "COD_PENDING" : orderState === "CANCELLED" ? "CANCELLED" : "PENDING", T0, T0);
  sqlite.prepare("INSERT INTO order_confirmation_intents(intent_id,workflow_version,order_id,conversation_id,state,advance_total_pkr,cod_enabled,cod_fee_pkr,cod_total_pkr,presentation_message_id,presented_at,deadline_at,created_at,updated_at) VALUES(?,'GFS-ORDERFLOW-INTENT-030-V1',?,'conv',?,250,1,125,375,?,?,?,?,?)")
    .run(`i-${n}`, `o-${n}`, "AWAITING_DECISION", `pm-${n}`, T0, DEADLINE, T0, T0);
  for (const [m, status, why] of [[10, "SENT", null], [25, "SENT", null], [30, "SUPPRESSED", "ORDER_INTENT_UNDER_REVIEW"]] as const)
    sqlite.prepare("INSERT INTO order_confirmation_intent_stages(intent_id,stage_minutes,due_at,status,idempotency_key,last_error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(`i-${n}`, m, new Date(Date.parse(T0) + m * 60000).toISOString(), status, `k-${n}-${m}`, why, T0, T0);
  sqlite.prepare("INSERT INTO order_confirmation_intent_followup_stages(intent_id,stage_minutes,due_at,status,idempotency_key,created_at,updated_at) VALUES(?,20,?,'SENT',?,?,?)").run(`i-${n}`, new Date(Date.parse(T0) + 20 * 60000).toISOString(), `k-${n}-20`, T0, T0);
  for (const kind of ["ORDER_INTENT_T10", "ORDER_INTENT_T20", "ORDER_INTENT_T25"])
    sqlite.prepare("INSERT INTO outbound_messages(id,idempotency_key,order_id,customer_id,kind,status,attempt_count,created_at,updated_at) VALUES(?,?,?,'c',?,'READ',1,?,?)").run(`m-${n}-${kind}`, `mk-${n}-${kind}`, `o-${n}`, kind, T0, T0);
  if (opts.review) sqlite.prepare("INSERT INTO order_intent_reviews(intent_id,order_id,reason,details_json,opened_at) VALUES(?,?,?,?,?)").run(`i-${n}`, `o-${n}`, opts.review[0], JSON.stringify(opts.review[1]), "2026-12-25T12:38:15.000Z");
  if (opts.consentAt) sqlite.prepare("INSERT INTO order_intent_cod_fallback_authorizations(intent_id,order_id,advance_total_pkr,cod_fee_pkr,cod_total_pkr,terms_version,disclosure_sha256,locale,consent_action,consent_event_sha256,authorized_at) VALUES(?,?,250,125,375,'GFS-COD-FALLBACK-001-V1',?,'en','PAY_ADVANCE',?,?)")
    .run(`i-${n}`, `o-${n}`, "a".repeat(64), "b".repeat(64), opts.consentAt);
  // Consent is recorded while the intent is open (the database guard requires it); the outcome state follows.
  if (opts.intentState) sqlite.prepare("UPDATE order_confirmation_intents SET state=? WHERE intent_id=?").run(opts.intentState, `i-${n}`);
  if (opts.cod) sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,test_hold,status,created_at,updated_at) VALUES(?,250,125,375,0,'COD_PENDING',?,?)").run(`o-${n}`, T0, T0);
}
const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
const call = (db: unknown, path: string) => app.fetch(new Request(`https://admin.example.test${path}`, { headers: auth }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);

describe("Task152 review wording", () => {
  it("names the stored reason plainly and never calls a delivered no-consent order undelivered", () => {
    expect(intentReviewLabel("FALLBACK_NOT_DELIVERABLE", "NO_CONSENT", 3)).toBe("No Advance or COD choice and no COD consent at T+30 (reminders sent 3/3)");
    expect(intentReviewLabel("FALLBACK_NOT_DELIVERABLE", "FALLBACK_DISABLED", 2)).toBe("COD consent recorded, but automatic COD is switched off (reminders sent 2/3)");
    expect(intentReviewLabel("FALLBACK_NOT_DELIVERABLE", null, 0)).toBe("COD consent recorded, but no reminder reached the customer (reminders sent 0/3)");
    expect(intentReviewLabel("NO_REMINDER_DELIVERED", null, null)).toBe("No reminder reached the customer and no COD consent");
    expect(intentReviewLabel("LATE_PAYMENT_EVIDENCE", null, 3)).toContain("Payment evidence");
    expect(intentReviewLabel(null, "NO_CONSENT", 3)).toBeNull();
  });
});

describe("Task152 30-minute lifecycle on the reminders page", () => {
  it("returns T0, deadline, the four stages with delivery status, the review detail and consent time from D1", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-T152-A", { review: ["FALLBACK_NOT_DELIVERABLE", { remindersDelivered: 3, reason: "NO_CONSENT", fallbackAuthorized: false }] });
    seed(sqlite, "FS-TEST-T152-B", { intentState: "CONFIRMED_COD", orderState: "COD_PENDING", cod: true, consentAt: "2026-12-25T12:09:00.000Z", review: ["FALLBACK_NOT_DELIVERABLE", { remindersDelivered: 3, reason: "NO_CONSENT" }] });
    const body = await (await call(db, "/api/payment-reminders")).json() as { intentTimeline: Array<Record<string, unknown> & { orderNumber: string; stages: Array<{ stage: number; status: string; reason: string | null; message: { status: string } | null }> }> };
    const a = body.intentTimeline.find((r) => r.orderNumber === "FS-TEST-T152-A")!;
    expect(a).toMatchObject({ t0: T0, deadlineAt: DEADLINE, intentState: "AWAITING_DECISION", reviewReason: "FALLBACK_NOT_DELIVERABLE", reviewDetail: "NO_CONSENT", remindersDelivered: 3, reviewOpenedAt: "2026-12-25T12:38:15.000Z", consentAt: null,
      reviewLabel: "No Advance or COD choice and no COD consent at T+30 (reminders sent 3/3)" });
    expect(a.stages.map((s) => [s.stage, s.status, s.message?.status ?? null])).toEqual([[10, "SENT", "READ"], [20, "SENT", "READ"], [25, "SENT", "READ"], [30, "SUPPRESSED", null]]);
    expect(a.stages[3].reason).toBe("ORDER_INTENT_UNDER_REVIEW");
    const b = body.intentTimeline.find((r) => r.orderNumber === "FS-TEST-T152-B")!;
    expect(b).toMatchObject({ codConfirmed: true, consentAt: "2026-12-25T12:09:00.000Z", reviewReason: "FALLBACK_NOT_DELIVERABLE" });
    expect(JSON.stringify(body)).not.toMatch(/923000000000|03000000000|Synthetic Street/);
  });

  it("reads only the requested orders, within the 100-parameter limit", async () => {
    const { sqlite, db } = database();
    for (let i = 1; i <= 55; i++) seed(sqlite, `FS-TEST-T152-${String(i).padStart(3, "0")}`);
    const scoped = await readIntentTimeline(db as never, 50, ["FS-TEST-T152-002", "FS-TEST-T152-007"]);
    expect(scoped.map((r) => r.orderNumber).sort()).toEqual(["FS-TEST-T152-002", "FS-TEST-T152-007"]);
    const many = await readIntentTimeline(db as never, 50, Array.from({ length: 55 }, (_, i) => `FS-TEST-T152-${String(i + 1).padStart(3, "0")}`));
    expect(many).toHaveLength(50);
    expect(await readIntentTimeline(db as never, 50, [])).toEqual([]);
  });

  it("shows elapsed time after the deadline, consent, the plain review reason and an open review on a finished order", () => {
    expect(() => new Function(INTENT_TIMELINE_SCRIPT)).not.toThrow();
    expect(INTENT_TIMELINE_SCRIPT).toContain("'deadline passed '+dur(-ms)+' ago'");
    expect(INTENT_TIMELINE_SCRIPT).toContain("r.reviewLabel||r.reviewReason");
    expect(INTENT_TIMELINE_SCRIPT).toContain("Review still open");
    expect(INTENT_TIMELINE_SCRIPT).toContain("'COD consent '+pkt(r.consentAt)");
    expect(INTENT_TIMELINE_SCRIPT).not.toContain("Advance authorized (fallback terms)");
    expect(INTENT_TIMELINE_MARKUP).toContain("T0 (the moment the order reached DETAILS_COMPLETED)");
    expect(INTENT_TIMELINE_MARKUP).toContain("nothing is expired or converted automatically");
  });
});

describe("Task152 conversation detail", () => {
  it("adds each linked order's 30-minute lifecycle and labels +15/+210 as the separate legacy history", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-T152-C", { review: ["FALLBACK_NOT_DELIVERABLE", { remindersDelivered: 3, reason: "NO_CONSENT" }] });
    const body = await (await call(db, "/api/conversations/conv")).json() as { intentLifecycle: Array<Record<string, unknown>>; intentLifecycleError: string | null; recoveryTimeline: unknown[] };
    expect(body.intentLifecycleError).toBeNull();
    expect(body.intentLifecycle).toHaveLength(1);
    expect(body.intentLifecycle[0]).toMatchObject({ orderNumber: "FS-TEST-T152-C", t0: T0, deadlineAt: DEADLINE, reviewDetail: "NO_CONSENT" });
    expect(body.recoveryTimeline).toEqual([]);
    const html = conversationsDashboardPageHtml();
    expect(html).toContain("30-minute lifecycle of linked orders (current)");
    expect(html).toContain("Legacy +15 / +210 recovery history");
    expect(html).toContain("not used for current 30-minute orders");
    expect(html.indexOf("30-minute lifecycle of linked orders")).toBeLessThan(html.indexOf("Legacy +15 / +210 recovery history"));
    const script = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
    expect(() => new Function(script)).not.toThrow();
  });

  it("reports a lifecycle read failure instead of an empty lifecycle", async () => {
    const { sqlite, db } = database();
    seed(sqlite, "FS-TEST-T152-D");
    const failing = { ...db, prepare: (sql: string) => { if (sql.includes("order_confirmation_intents i JOIN orders o")) throw new Error("D1_ERROR: simulated"); return db.prepare(sql); } };
    const response = await call(failing, "/api/conversations/conv");
    expect(response.status).toBe(200);
    const body = await response.json() as { intentLifecycle: unknown[]; intentLifecycleError: string | null };
    expect(body.intentLifecycle).toEqual([]);
    expect(body.intentLifecycleError).toBe("TIMELINE_QUERY_FAILED");
  });

  it("labels the analytics +15/+210 tiles as legacy", async () => {
    const { db } = database();
    const html = await (await call(db, "/analytics")).text();
    expect(html).toContain("Legacy +15 SENT/provider accepted");
    expect(html).toContain("Legacy +210 READ");
  });
});
