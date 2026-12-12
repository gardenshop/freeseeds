import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCapiPayload, pakistanE164Digits, planCapiEvents, runCapiDryRun, sendCapiEvents, type CapiDb, type CapiOrderRow, type CapiSettings } from "../packages/core/src/capi-bm";

const now = new Date("2026-12-12T10:00:00.000Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
let sqlite: DatabaseSync;

const db: CapiDb = {
  prepare(sql: string) {
    return {
      bind(...values: unknown[]) {
        const args = values as SQLInputValue[];
        return {
          first: async <T>() => (sqlite.prepare(sql).get(...args) ?? null) as T | null,
          all: async <T>() => ({ results: sqlite.prepare(sql).all(...args) as T[] }),
          run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } })
        };
      }
    };
  }
};

function seed(id: string, options: { clid?: string | null; state?: string; paymentStatus?: string; review?: string; approved?: number; at?: string; testOrder?: number } = {}) {
  const at = options.at ?? hoursAgo(2);
  const wa = `synthetic-${id}`;
  sqlite.prepare("INSERT INTO customers (id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(`c-${id}`, wa, "Synthetic", "Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567", "03001234567", `h-${id}`, at, at);
  sqlite.prepare("INSERT INTO orders (id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(`o-${id}`, `SIM-${id}`, `c-${id}`, "SYNTHETIC", 1, 0, 250, 250, options.state ?? "DETAILS_COMPLETED", options.paymentStatus ?? "PENDING", at, at, options.testOrder ?? 0, options.testOrder ?? 0, options.testOrder ? "RECIPIENT_SCOPED_TEST_ORDER" : null);
  if (options.review) sqlite.prepare("INSERT INTO payments (id,order_id,expected_amount,approved_amount,review_state,approved_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(`p-${id}`, `o-${id}`, 250, options.approved ?? null, options.review, options.approved ? at : null, at, at);
  if (options.clid !== null) sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,inbound_event_id,received_at) VALUES (?,'FIRST',?,?,?)")
    .run(wa, options.clid ?? `clid-${id}`, `e-${id}`, new Date(Date.parse(at) - 60_000).toISOString());
}

const settings: CapiSettings = { enabled: true, dryRun: false, token: "synthetic-capi-token", datasetId: "synthetic-dataset", wabaId: "synthetic-waba", startAt: hoursAgo(24) };
const accepted = () => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ events_received: 1, fbtrace_id: "synthetic-trace" }), { status: 200 }));
const stored = () => sqlite.prepare("SELECT event_id,send_status FROM capi_events ORDER BY event_id").all().map((row) => ({ ...row }));
const sentBodies = (transport: ReturnType<typeof accepted>) => transport.mock.calls.map((call) => JSON.parse(String(call[1]?.body)).data[0]);

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
});

describe("business messaging CAPI planning", () => {
  const row: CapiOrderRow = { order_id: "o", order_number: "SIM-1", customer_id: "c", state: "DETAILS_COMPLETED", payment_status: "PENDING", duplicate_review_required: 0, created_at: hoursAgo(1), normalized_phone: "03001234567", city: "Synthetic City", ctwa_clid: "clid", review_state: "PENDING", approved_amount: null, approved_at: null, historical_amount: null, historical_received_at: null };
  const stages = (patch: Partial<CapiOrderRow>) => planCapiEvents({ ...row, ...patch }).map((event) => event.stage);

  it("plans nothing without a click id", () => expect(stages({ ctwa_clid: null })).toEqual([]));
  it("reports Purchase only for verified funds or a settled money order", () => {
    expect(stages({})).toEqual(["LeadSubmitted", "QualifiedLead"]);
    expect(stages({ state: "PAYMENT_REVIEW", review_state: "REVIEW" })).not.toContain("Purchase");
    expect(stages({ state: "COLLECTION_PENDING", payment_status: "COD_PENDING", review_state: "COD_PENDING" })).not.toContain("Purchase");
    expect(stages({ state: "PAID", payment_status: "PAID", review_state: "PENDING" })).not.toContain("Purchase");
    for (const review_state of ["APPROVED", "COD_PAID"]) expect(stages({ state: "PAID", payment_status: "PAID", review_state, approved_amount: 250, approved_at: hoursAgo(1) })).toContain("Purchase");
    expect(stages({ state: "PAID", payment_status: "PAID", historical_amount: 250, historical_received_at: hoursAgo(1) })).toContain("Purchase");
  });
  it("withholds lead stages for abandoned orders and QualifiedLead for duplicates", () => {
    expect(stages({ state: "CANCELLED" })).toEqual([]);
    expect(stages({ duplicate_review_required: 1 })).toEqual(["LeadSubmitted"]);
  });
  it("normalises Pakistani mobiles and hashes them", async () => {
    for (const value of ["03001234567", "3001234567", "+92 300 1234567", "00923001234567"]) expect(pakistanE164Digits(value)).toBe("923001234567");
    expect(pakistanE164Digits("12345")).toBeUndefined();
    const payload = await buildCapiPayload(planCapiEvents(row)[0]!, "synthetic-waba");
    expect(payload).toMatchObject({ event_name: "LeadSubmitted", event_id: "bm_leadsubmitted_SIM-1", action_source: "business_messaging", messaging_channel: "whatsapp", user_data: { ctwa_clid: "clid", whatsapp_business_account_id: "synthetic-waba" } });
    expect(payload.user_data.ph?.[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(payload)).not.toContain("923001234567");
  });
});

describe("business messaging CAPI sending", () => {
  it("never sends when dry-run is enabled", async () => {
    seed("dry-run");
    const transport = accepted();
    expect(await sendCapiEvents(db, { ...settings, dryRun: true }, now, transport)).toEqual({ sent: 0, failed: 0, unknown: 0 });
    expect(transport).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it.each([["flag off", { enabled: false }], ["no token", { token: undefined }], ["no dataset", { datasetId: undefined }], ["no start time", { startAt: undefined }]] as const)("sends nothing with %s", async (_name, patch) => {
    seed("1");
    const transport = accepted();
    await sendCapiEvents(db, { ...settings, ...patch }, now, transport);
    expect(transport).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it("sends each order stage once, with its own token and pinned version", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250 });
    const transport = accepted();
    expect(await sendCapiEvents(db, settings, now, transport)).toEqual({ sent: 3, failed: 0, unknown: 0 });
    expect(await sendCapiEvents(db, settings, now, transport)).toEqual({ sent: 0, failed: 0, unknown: 0 });
    expect(transport).toHaveBeenCalledTimes(3);
    expect(String(transport.mock.calls[0]![0])).toBe("https://graph.facebook.com/v27.0/synthetic-dataset/events");
    expect((transport.mock.calls[0]![1]!.headers as Record<string, string>).Authorization).toBe("Bearer synthetic-capi-token");
    expect(sentBodies(transport).find((body) => body.event_name === "Purchase").custom_data).toEqual({ currency: "PKR", value: 250 });
    expect(stored().map((row) => row.send_status)).toEqual(["SENT", "SENT", "SENT"]);
  });

  it("skips events before the start time, older than seven days, test orders and orders without a click id", async () => {
    seed("before", { at: hoursAgo(30) });
    seed("test", { testOrder: 1 });
    seed("noclid", { clid: null });
    seed("old", { at: hoursAgo(24 * 9) });
    const transport = accepted();
    await sendCapiEvents(db, settings, now, transport);
    await sendCapiEvents(db, { ...settings, startAt: hoursAgo(24 * 30) }, now, transport);
    expect(sentBodies(transport).map((body) => body.event_id).filter((id) => /test|noclid|old/.test(id))).toEqual([]);
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("never replays quarantined rows or a legacy Purchase", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250 });
    const insert = sqlite.prepare("INSERT INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)");
    insert.run("q", "lead_SIM-1", "Lead", "o-1", "c-1", "QUARANTINED_CAPI_RELEASE_OFF", now.toISOString(), now.toISOString());
    insert.run("f", "purchase_SIM-1", "Purchase", "o-1", "c-1", "FAILED", now.toISOString(), now.toISOString());
    const transport = accepted();
    await sendCapiEvents(db, settings, now, transport);
    expect(sentBodies(transport).map((body) => body.event_name)).toEqual(["LeadSubmitted", "QualifiedLead"]);
    expect(stored().filter((row) => !String(row.event_id).startsWith("bm_")).map((row) => row.send_status)).toEqual(["QUARANTINED_CAPI_RELEASE_OFF", "FAILED"]);
  });

  it("does not retry a rejected or uncertain send", async () => {
    seed("1");
    let call = 0;
    const transport = vi.fn(async () => { if (++call === 1) return new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 }); throw new Error("offline"); });
    expect(await sendCapiEvents(db, settings, now, transport)).toEqual({ sent: 0, failed: 1, unknown: 1 });
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("retries only explicitly allowlisted reset rows with the same event ids", async () => {
    seed("retry");
    const first = vi.fn(async () => { throw new Error("offline"); });
    await sendCapiEvents(db, { ...settings, testOrderId: "o-retry" }, now, first);
    sqlite.prepare("UPDATE capi_events SET send_status='PENDING',attempt_count=0,last_error=NULL").run();
    const second = accepted();
    expect(await sendCapiEvents(db, { ...settings, testOrderId: "o-retry" }, now, second)).toEqual({ sent: 2, failed: 0, unknown: 0 });
    expect(stored().map((row) => row.event_id)).toEqual(["bm_leadsubmitted_SIM-retry", "bm_qualifiedlead_SIM-retry"]);
  });

  it("classifies network, timeout and server failures without exposing the token", async () => {
    seed("diag");
    const diagnostics = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const network = vi.fn(async () => { throw new Error("connect ECONNREFUSED Bearer synthetic-capi-token"); });
    expect(await sendCapiEvents(db, { ...settings, diagnostics: true }, now, network)).toEqual({ sent: 0, failed: 0, unknown: 2 });
    expect(String(diagnostics.mock.calls.at(-1)?.[0])).not.toContain("synthetic-capi-token");
    expect(String(diagnostics.mock.calls.at(-1)?.[0]).length).toBeLessThan(600);
    sqlite.prepare("DELETE FROM capi_events").run();
    const timeout = vi.fn(async () => await new Promise<Response>(() => undefined));
    expect(await sendCapiEvents(db, { ...settings, diagnostics: true, timeoutMs: 5 }, now, timeout)).toEqual({ sent: 0, failed: 0, unknown: 2 });
    expect((sqlite.prepare("SELECT last_error FROM capi_events").get() as { last_error: string }).last_error).toBe("META_CAPI_TIMEOUT");
    sqlite.prepare("DELETE FROM capi_events").run();
    const server = vi.fn(async () => new Response(JSON.stringify({ error: { code: 190, error_subcode: 33, fbtrace_id: "trace" } }), { status: 502 }));
    expect(await sendCapiEvents(db, { ...settings, diagnostics: true }, now, server)).toEqual({ sent: 0, failed: 0, unknown: 2 });
    expect((sqlite.prepare("SELECT last_error FROM capi_events").get() as { last_error: string }).last_error).toBe("META_CAPI_502");
    diagnostics.mockRestore();
  });
});

describe("business messaging CAPI dry run", () => {
  it("builds and counts payloads without network calls, event rows or identifiers in logs", async () => {
    seed("1", { clid: "synthetic-secret-clid" });
    seed("2", { state: "PAID", paymentStatus: "PAID", review: "COD_PAID", approved: 250 });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const lines: string[] = [];
    expect(await runCapiDryRun(db, "synthetic-waba", now, (line) => lines.push(line))).toBe(true);
    expect(await runCapiDryRun(db, "synthetic-waba", now, (line) => lines.push(line))).toBe(false);
    vi.unstubAllGlobals();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
    expect(lines).toHaveLength(5);
    expect(lines.join()).not.toMatch(/synthetic-secret-clid|923001234567|03001234567|synthetic-waba|[0-9a-f]{64}/);
    const summary = JSON.parse(String((sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='CAPI_DRY_RUN'").get() as { metadata_json: string }).metadata_json));
    expect(summary).toEqual({ ordersWithClid: 2, withHashedPhone: 2, withinSevenDays: 5, LeadSubmitted: 2, QualifiedLead: 2, Purchase: 1 });
  });
});
