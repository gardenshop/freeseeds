import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runCapiControlledTest, type CapiTestSettings } from "../packages/core/src/capi-test";
import type { CapiDb } from "../packages/core/src/capi-bm";

let sqlite: DatabaseSync;
const db: CapiDb = {
  prepare(sql) {
    return {
      bind(...values) {
        const statement = sqlite.prepare(sql);
        const args = values as (string | number | null)[];
        return {
          first: async <T>() => (statement.get(...args) ?? null) as T | null,
          all: async <T>() => ({ results: statement.all(...args) as T[] }),
          run: async () => ({ meta: { changes: Number(statement.run(...args).changes) } })
        };
      }
    };
  }
};

const now = new Date("2026-12-14T10:00:00.000Z");
const tester = "923000000009";
const key = "synthetic-test-key-0123456789abcdef0123";
const settings: CapiTestSettings = { key, testerWaId: tester, expiresAt: "2026-12-14T10:20:00.000Z", globalEnabled: false, datasetId: "1618774386685895", wabaId: "synthetic-waba", token: "synthetic-capi-token" };
const request = { authorization: `Bearer ${key}`, testEventCode: "TEST12345" };
const accepted = () => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ events_received: 1, fbtrace_id: "synthetic-trace" }), { status: 200 }));

function touch(waId: string, options: { clid?: string | null; type?: string; at?: string } = {}) {
  sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) VALUES (?,'LAST',?,?,?,?)")
    .run(waId, options.clid === undefined ? "synthetic-clid" : options.clid, options.type ?? "ad", `event-${waId}`, options.at ?? "2026-12-14T09:00:00.000Z");
}
function order(waId: string, options: { at?: string; state?: string } = {}) {
  const at = options.at ?? "2026-12-14T09:10:00.000Z";
  sqlite.prepare("INSERT OR IGNORE INTO customers(id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES(?,?,'Synthetic','Synthetic','Synthetic','Synthetic','03000000000','923000000000','synthetic',?,?)").run(`customer-${waId}`, waId, at, at);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES(?,?,?,'SYNTHETIC',5,0,125,125,?,'UNPAID',?,?)").run(`order-${waId}-${at}`, `SYN-${waId.slice(-2)}-${at}`, `customer-${waId}`, options.state ?? "NEW", at, at);
}
const run = (override: Partial<CapiTestSettings> = {}, ask: Parameters<typeof runCapiControlledTest>[2] = request, transport = accepted()) =>
  runCapiControlledTest(db, { ...settings, ...override }, ask, now, transport).then((result) => ({ result, transport }));

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
});

describe("AUTH-029 controlled conversion test", () => {
  it("sends one lead event for the tester's own ad click and records only sanitized evidence", async () => {
    touch(tester);
    touch("923000000001", { clid: "another-customer-clid" });
    order(tester);
    const { result, transport } = await run();
    expect(result).toMatchObject({ status: 200, outcome: "ACCEPTED_BY_API", eventsReceived: 1, traceId: "synthetic-trace" });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(String(transport.mock.calls[0]![0])).toBe("https://graph.facebook.com/v27.0/1618774386685895/events");
    const body = JSON.parse(String(transport.mock.calls[0]![1]?.body));
    expect(body.test_event_code).toBe("TEST12345");
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ event_name: "LeadSubmitted", user_data: { ctwa_clid: "synthetic-clid" } });
    expect(body.data[0].user_data.ph).toBeUndefined();
    const stored = JSON.stringify(sqlite.prepare("SELECT * FROM audit_log").all());
    for (const secret of ["synthetic-clid", "synthetic-capi-token", key, tester]) expect(stored).not.toContain(secret);
    expect(sqlite.prepare("SELECT event_name,send_status FROM capi_events").all().map((row) => ({ ...row }))).toEqual([{ event_name: "LeadSubmitted", send_status: "SENT" }]);
  });

  it.each<[string, Partial<CapiTestSettings>, Parameters<typeof runCapiControlledTest>[2], number, string]>([
    ["no key configured", { key: undefined }, request, 404, "NOT_FOUND"],
    ["a short key", { key: "short" }, { ...request, authorization: "Bearer short" }, 404, "NOT_FOUND"],
    ["no tester", { testerWaId: undefined }, request, 404, "NOT_FOUND"],
    ["an expired window", { expiresAt: "2026-12-14T09:59:59.000Z" }, request, 404, "NOT_FOUND"],
    ["a window over 30 minutes", { expiresAt: "2026-12-14T11:00:00.000Z" }, request, 404, "NOT_FOUND"],
    ["a wrong key", {}, { ...request, authorization: "Bearer wrong" }, 404, "NOT_FOUND"],
    ["global sending on", { globalEnabled: true }, request, 409, "GLOBAL_SENDING_IS_ON"],
    ["another dataset", { datasetId: "5884814618202496" }, request, 409, "DATASET_NOT_APPROVED"],
    ["no test event code", {}, { authorization: request.authorization }, 400, "TEST_EVENT_CODE_REQUIRED"]
  ])("rejects %s without a request", async (_name, override, ask, status, outcome) => {
    touch(tester);
    const { result, transport } = await run(override, ask);
    expect(result).toEqual({ status, outcome });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    ["no referral", undefined],
    ["a referral without a click id", { clid: null }],
    ["a referral that is not from an ad", { type: "post" }],
    ["a click older than seven days", { at: "2026-12-06T09:00:00.000Z" }]
  ])("rejects %s", async (_name, options) => {
    touch("923000000001");
    if (options) touch(tester, options);
    const { result, transport } = await run();
    expect(result.outcome).toBe("NO_ELIGIBLE_AD_REFERRAL");
    expect(transport).not.toHaveBeenCalled();
  });

  it.each<[string, string, { at?: string; state?: string } | undefined]>([
    ["no order", tester, undefined],
    ["another number's order", "923000000001", {}],
    ["an order placed before the click", tester, { at: "2026-12-14T08:00:00.000Z" }],
    ["a cancelled order", tester, { state: "CANCELLED" }]
  ])("rejects %s as the lead", async (_name, waId, options) => {
    touch(tester);
    if (options) order(waId, options);
    const { result, transport } = await run();
    expect(result.outcome).toBe("NO_QUALIFYING_LEAD");
    expect(transport).not.toHaveBeenCalled();
  });

  it("never sends a second event under the same authorization, even with a new expiry", async () => {
    touch(tester);
    order(tester);
    const transport = accepted();
    await run({}, request, transport);
    expect((await run({ expiresAt: "2026-12-14T10:29:00.000Z" }, request, transport)).result.outcome).toBe("ALREADY_USED");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("rejects an opted-out tester", async () => {
    touch(tester);
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('o','AD_MEASUREMENT_OPTED_OUT','CUSTOMER','AD_MEASUREMENT_OPT_OUT',?,'c','{}',?)").run(tester, now.toISOString());
    const { result, transport } = await run();
    expect(result.outcome).toBe("TESTER_OPTED_OUT");
    expect(transport).not.toHaveBeenCalled();
  });

  it("sends once when called twice together, and again never", async () => {
    touch(tester);
    order(tester);
    const transport = accepted();
    const results = await Promise.all([run({}, request, transport), run({}, request, transport)]);
    expect(results.map((item) => item.result.outcome).sort()).toEqual(["ACCEPTED_BY_API", "ALREADY_USED"]);
    expect((await run({}, request, transport)).result.outcome).toBe("ALREADY_USED");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("does not retry an uncertain send", async () => {
    touch(tester);
    order(tester);
    const failing = vi.fn(async () => { throw new Error("network"); });
    expect((await run({}, request, failing as never)).result.outcome).toBe("UNKNOWN_ACCEPTANCE");
    expect((await run({}, request, failing as never)).result.outcome).toBe("ALREADY_USED");
    expect(failing).toHaveBeenCalledTimes(1);
  });
});

describe("per-event authorization", () => {
  const pay = (review: string, approved: number) => {
    const row = sqlite.prepare("SELECT id FROM orders").get() as { id: string };
    sqlite.prepare("UPDATE orders SET state='PAID',payment_status='PAID' WHERE id=?").run(row.id);
    sqlite.prepare("INSERT INTO payments (id,order_id,expected_amount,approved_amount,review_state,approved_at,created_at,updated_at) VALUES ('p',?,250,?,?,?,?,?)")
      .run(row.id, approved, review, "2026-12-14T09:30:00.000Z", now.toISOString(), now.toISOString());
  };
  const lead = async () => { touch(tester); order(tester); expect((await run()).result.outcome).toBe("ACCEPTED_BY_API"); };

  it.each(["QualifiedLead", "Purchase"])("holds %s until the lead was accepted", async (event) => {
    touch(tester);
    order(tester);
    const { result, transport } = await run({ event });
    expect(result.outcome).toBe("FIRST_EVENT_NOT_ACCEPTED");
    expect(transport).not.toHaveBeenCalled();
  });

  it("refuses an event type that is not mapped", async () => {
    touch(tester);
    expect((await run({ event: "Contact" })).result.outcome).toBe("EVENT_NOT_SUPPORTED");
  });

  it("sends a qualified lead once, under its own authorization", async () => {
    await lead();
    const { result, transport } = await run({ event: "QualifiedLead" });
    expect(result).toMatchObject({ outcome: "ACCEPTED_BY_API" });
    expect(JSON.parse(String(transport.mock.calls[0]![1]?.body)).data[0].event_name).toBe("QualifiedLead");
    expect((await run({ event: "QualifiedLead" })).result.outcome).toBe("ALREADY_USED");
  });

  it("never sends Purchase for a confirmed COD order", async () => {
    await lead();
    sqlite.prepare("UPDATE orders SET state='COLLECTION_PENDING',payment_status='COD_PENDING'").run();
    const { result, transport } = await run({ event: "Purchase" });
    expect(result.outcome).toBe("NO_QUALIFYING_ACTION");
    expect(transport).not.toHaveBeenCalled();
  });

  it("sends Purchase with the verified amount", async () => {
    await lead();
    expect((await run({ event: "Purchase" })).result.outcome).toBe("NO_QUALIFYING_ACTION");
    pay("APPROVED", 250);
    const { result, transport } = await run({ event: "Purchase" });
    expect(result.outcome).toBe("ACCEPTED_BY_API");
    expect(JSON.parse(String(transport.mock.calls[0]![1]?.body)).data[0]).toMatchObject({ event_name: "Purchase", custom_data: { currency: "PKR", value: 250 } });
  });

  it("does not resend an event that live sending already holds", async () => {
    touch(tester);
    order(tester);
    const row = sqlite.prepare("SELECT id,order_number,customer_id FROM orders").get() as { id: string; order_number: string; customer_id: string };
    sqlite.prepare("INSERT INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) VALUES ('e',?,'LeadSubmitted',?,?,'SENT',?,?)")
      .run(`bm_leadsubmitted_${row.order_number}`, row.id, row.customer_id, now.toISOString(), now.toISOString());
    const { result, transport } = await run();
    expect(result.outcome).toBe("EVENT_ALREADY_RECORDED");
    expect(transport).not.toHaveBeenCalled();
  });
});
