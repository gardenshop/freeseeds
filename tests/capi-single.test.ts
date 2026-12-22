// GFS-CAPI-SINGLE-EVENT-001: one authorized order and stage, one attempt, closed whatever happens. Synthetic data only.
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendCapiEvents, type CapiDb, type CapiSettings } from "../packages/core/src/capi-bm";
import { CAPI_SINGLE_EVENT_KEY, sendSingleAuthorizedCapiEvent, type CapiSingleAuthorization } from "../packages/core/src/capi-single";

const now = new Date("2026-12-17T10:00:00.000Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
let sqlite: DatabaseSync;
let serial = 0;

function database(fail: (sql: string) => boolean = () => false): CapiDb {
  return {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          const args = values as SQLInputValue[];
          const guard = () => { if (fail(sql)) throw new Error("SYNTHETIC_WORKER_DIED"); };
          return {
            first: async <T>() => { guard(); return (sqlite.prepare(sql).get(...args) ?? null) as T | null; },
            all: async <T>() => { guard(); return { results: sqlite.prepare(sql).all(...args) as T[] }; },
            run: async () => { guard(); return { meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }; }
          };
        }
      };
    }
  };
}
const db = database();

/** A paid advance order (Purchase) or a confirmed COD order (LeadSubmitted), from an ad with or without a click id. */
function seed(id: string, options: { paid?: boolean; clid?: string; at?: string; test?: boolean } = {}) {
  const at = options.at ?? hoursAgo(90);
  const wa = `9230000000${String(serial++).padStart(2, "0")}`;
  const paid = options.paid ?? true;
  sqlite.prepare("INSERT INTO customers (id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(`c-${id}`, wa, "Synthetic", "Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567", "03001234567", `h-${id}`, at, at);
  sqlite.prepare("INSERT INTO orders (id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(`o-${id}`, `SIM-${id}`, `c-${id}`, "SYNTHETIC", 1, 0, 250, 250, paid ? "PAID" : "COD_PENDING", paid ? "PAID" : "COD_PENDING", at, hoursAgo(1), 0, 0, null);
  if (paid) sqlite.prepare("INSERT INTO payments (id,order_id,expected_amount,approved_amount,review_state,submitted_at,approved_at,created_at,updated_at) VALUES (?,?,?,?,'APPROVED',?,?,?,?)")
    .run(`p-${id}`, `o-${id}`, 250, 250, at, hoursAgo(1), at, hoursAgo(1));
  else sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',?,?,'{}',?)")
    .run(`cod-${id}`, `o-${id}`, `cod-${id}`, at);
  sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) VALUES (?,'FIRST',?,'ad',?,?)")
    .run(wa, options.clid ?? null, `e-${id}`, new Date(Date.parse(at) - 60_000).toISOString());
  if (options.test) sqlite.prepare("UPDATE orders SET financial_fulfillment_hold=1,financial_fulfillment_hold_reason='SYNTHETIC_HOLD' WHERE id=?").run(`o-${id}`);
  return wa;
}

const settings: CapiSettings = { enabled: true, dryRun: false, token: "synthetic-capi-token", datasetId: "1618774386685895", wabaId: "synthetic-waba", startAt: hoursAgo(120), phoneMatchPageId: "synthetic-page" };
const answer = (status: number, body: unknown) => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
const accepted = () => answer(200, { events_received: 1, fbtrace_id: "synthetic-trace" });
const set = (key: string, value: string) => sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES(?,?,'production',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(key, value, hoursAgo(48));
const get = (key: string) => (sqlite.prepare("SELECT value FROM configuration WHERE key=?").get(key) as { value: string } | undefined)?.value;
const arm = (patch: Partial<CapiSingleAuthorization> = {}) => set(CAPI_SINGLE_EVENT_KEY, JSON.stringify({ state: "ARMED", id: "synthetic-auth", order: "SIM-target", event: "Purchase", valuePkr: 250, expiresAt: later(120).toISOString(), ...patch }));
const auth = () => JSON.parse(get(CAPI_SINGLE_EVENT_KEY)!) as CapiSingleAuthorization;
const stored = () => sqlite.prepare("SELECT event_id,send_status,last_error FROM capi_events ORDER BY event_id").all().map((row) => ({ ...row }));
const run = (transport: typeof fetch, at = now, over: Partial<CapiSettings> = {}, using = db) => sendSingleAuthorizedCapiEvent(using, { ...settings, ...over }, at, transport);

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  serial = 0;
  set("capi.delivery", "ON");
  seed("target");
});

describe("exact scope", () => {
  it("sends the authorized Purchase once, hashed, without a click id, then closes", async () => {
    const wa = seed("other-purchase");
    for (let i = 0; i < 15; i += 1) seed(`lead-${i}`, { paid: false });
    arm();
    const transport = accepted();
    expect(await run(transport)).toEqual({ outcome: "SENT", attempted: true });
    expect(transport).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(transport.mock.calls[0]![1]!.body));
    expect(sent.data).toHaveLength(1);
    expect(sent).not.toHaveProperty("test_event_code");
    expect(sent.data[0]).toMatchObject({ event_name: "Purchase", event_id: "bm_purchase_SIM-target", custom_data: { currency: "PKR", value: 250 }, user_data: { page_id: "synthetic-page", whatsapp_business_account_id: "synthetic-waba" } });
    expect(sent.data[0].user_data).not.toHaveProperty("ctwa_clid");
    expect(sent.data[0].user_data.ph[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(sent)).not.toContain(wa);
    expect(auth()).toMatchObject({ state: "CLOSED", outcome: "SENT" });
    expect(stored()).toEqual([{ event_id: "bm_purchase_SIM-target", send_status: "SENT", last_error: null }]);
  });

  it("releases nothing else, on this run, later runs or the normal sender", async () => {
    seed("other-purchase");
    for (let i = 0; i < 15; i += 1) seed(`lead-${i}`, { paid: false });
    arm();
    const transport = accepted();
    for (let minute = 0; minute < 30; minute += 1) await run(transport, later(minute));
    await sendCapiEvents(db, { ...settings, maxPerRun: 20 }, later(31), transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(stored()).toHaveLength(1);
    expect(get("capi.phone_match")).toBeUndefined();
  });

  it("does nothing at all without an authorization", async () => {
    const transport = accepted();
    expect(await run(transport)).toEqual({ outcome: "IDLE", attempted: false });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<CapiSingleAuthorization>, string]>([
    ["another stage of the order", { event: "LeadSubmitted" }, "EVENT_NOT_ELIGIBLE"],
    ["an unknown order", { order: "SIM-missing" }, "ORDER_NOT_ELIGIBLE"],
    ["a different amount", { valuePkr: 375 }, "VALUE_MISMATCH"],
    ["no amount", { valuePkr: undefined }, "INVALID"],
    ["an unknown event type", { event: "AddToCart" as never }, "INVALID"],
    ["an open-ended expiry", { expiresAt: later(60 * 24 * 30).toISOString() }, "INVALID"],
    ["an expired authorization", { expiresAt: later(-1).toISOString() }, "EXPIRED"]
  ])("refuses %s and closes", async (_name, patch, outcome) => {
    arm(patch);
    const transport = accepted();
    expect(await run(transport)).toEqual({ outcome, attempted: false });
    expect(transport).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
    expect(auth()).toMatchObject({ state: "CLOSED", outcome });
  });

  it("closes on a malformed row", async () => {
    set(CAPI_SINGLE_EVENT_KEY, "ON");
    const transport = accepted();
    expect((await run(transport)).outcome).toBe("INVALID");
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("eligibility", () => {
  it("refuses an opted-out sender", async () => {
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('stop','SYNTHETIC_STOP','CUSTOMER','AD_MEASUREMENT_OPT_OUT','923000000000','stop','{}',?)").run(hoursAgo(1));
    arm();
    const transport = accepted();
    expect((await run(transport)).outcome).toBe("ORDER_NOT_ELIGIBLE");
    expect(transport).not.toHaveBeenCalled();
  });

  it("refuses a STOP that lands between loading the order and sending", async () => {
    arm();
    const transport = accepted();
    const racing = database((sql) => {
      if (sql.startsWith("UPDATE configuration")) sqlite.prepare("INSERT OR IGNORE INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('stop','SYNTHETIC_STOP','CUSTOMER','AD_MEASUREMENT_OPT_OUT','923000000000','stop','{}',?)").run(hoursAgo(1));
      return false;
    });
    expect((await run(transport, now, {}, racing)).outcome).toBe("OPTED_OUT");
    expect(transport).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it.each([["a held order", { test: true }, "ORDER_NOT_ELIGIBLE"], ["an order with a click id", { clid: "synthetic-click" }, "HAS_CLICK_ID"], ["a payment older than the send window", { at: hoursAgo(167.5) }, "EVENT_OUTSIDE_WINDOW"]])("refuses %s", async (_name, options, outcome) => {
    seed("case", { ...options });
    arm({ order: "SIM-case" });
    const transport = accepted();
    expect((await run(transport, now, { startAt: hoursAgo(400) })).outcome).toBe(outcome);
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(["bm_purchase_SIM-target", "purchase_SIM-target"])("refuses when %s already exists", async (eventId) => {
    sqlite.prepare("INSERT INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,attempt_count,created_at,updated_at) VALUES ('old',?,'Purchase','o-target','c-target','FAILED',1,?,?)").run(eventId, hoursAgo(200), hoursAgo(200));
    arm();
    const transport = accepted();
    expect((await run(transport)).outcome).toBe("ALREADY_CLAIMED");
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([["CAPI disabled", { enabled: false }], ["dry run", { dryRun: true }], ["no token", { token: undefined }], ["another dataset", { datasetId: "1" }], ["no Page", { phoneMatchPageId: undefined }], ["a test event code", { testEventCode: "TEST1" }]] as const)("leaves the authorization unused with %s", async (_name, over) => {
    arm();
    const transport = accepted();
    expect((await run(transport, now, over)).outcome).toBe("IDLE");
    expect(transport).not.toHaveBeenCalled();
    expect(auth().state).toBe("ARMED");
  });

  it.each(["OFF", "HALTED"])("sends nothing while capi.delivery is %s", async (value) => {
    set("capi.delivery", value);
    arm();
    const transport = accepted();
    expect((await run(transport)).outcome).toBe("IDLE");
    expect(transport).not.toHaveBeenCalled();
  });

  it("rechecks the kill switch in the claiming statement itself", async () => {
    arm();
    const transport = accepted();
    const racing = database((sql) => { if (sql.startsWith("UPDATE configuration")) set("capi.delivery", "OFF"); return false; });
    expect((await run(transport, now, {}, racing)).outcome).toBe("IDLE");
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("one attempt", () => {
  it("lets one of ten concurrent runs send", async () => {
    arm();
    const transport = accepted();
    const results = await Promise.all(Array.from({ length: 10 }, () => run(transport)));
    expect(transport).toHaveBeenCalledTimes(1);
    expect(results.filter((result) => result.attempted)).toHaveLength(1);
  });

  it("does not send again while the first request is still in flight", async () => {
    arm();
    let release!: () => void;
    const slow = vi.fn(() => new Promise<Response>((resolve) => { release = () => resolve(new Response(JSON.stringify({ events_received: 1 }))); }));
    const first = run(slow as never);
    await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(1));
    expect((await run(slow as never, later(1))).outcome).toBe("IDLE");
    release();
    expect((await first).outcome).toBe("SENT");
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it("bounds the request with a timeout", async () => {
    arm();
    const transport = accepted();
    await run(transport);
    expect(transport.mock.calls[0]![1]!.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["timeout", () => vi.fn(async () => { throw new DOMException("synthetic", "TimeoutError"); }), "UNKNOWN_ACCEPTANCE"],
    ["lost response", () => vi.fn(async () => { throw new TypeError("synthetic connection reset"); }), "UNKNOWN_ACCEPTANCE"],
    ["Meta 500", () => answer(500, {}), "UNKNOWN_ACCEPTANCE"],
    ["200 without a receipt", () => answer(200, { events_received: 0 }), "UNKNOWN_ACCEPTANCE"],
    ["Meta rejection", () => answer(400, { error: { code: 100 } }), "FAILED"]
  ])("%s: recorded as %s, closed, never retried", async (_name, make, status) => {
    arm();
    const transport = make() as unknown as ReturnType<typeof accepted>;
    expect(await run(transport)).toEqual({ outcome: status, attempted: true });
    for (const minute of [1, 11, 61, 119, 600]) await run(transport, later(minute));
    expect(transport).toHaveBeenCalledTimes(1);
    expect(auth()).toMatchObject({ state: "CLOSED", outcome: status });
    expect(stored()).toEqual([{ event_id: "bm_purchase_SIM-target", send_status: status, last_error: expect.stringMatching(/^META_CAPI_PHONE_SINGLE_/) }]);
  });
});

describe("Worker restart", () => {
  it("dies after the claim and before the request: nothing sent, closed by a later run", async () => {
    arm();
    const transport = accepted();
    await expect(run(transport, now, {}, database((sql) => sql.startsWith("INSERT OR IGNORE INTO capi_events")))).rejects.toThrow("SYNTHETIC_WORKER_DIED");
    expect(auth().state).toBe("CLAIMED");
    expect((await run(transport, later(5))).outcome).toBe("IDLE");
    expect((await run(transport, later(11))).outcome).toBe("INTERRUPTED");
    expect(transport).not.toHaveBeenCalled();
    expect(auth()).toMatchObject({ state: "CLOSED", outcome: "INTERRUPTED" });
  });

  it("dies after Meta answered and before the answer was saved: uncertain, never resent", async () => {
    arm();
    const transport = accepted();
    await expect(run(transport, now, {}, database((sql) => sql.startsWith("UPDATE capi_events SET send_status=?")))).rejects.toThrow("SYNTHETIC_WORKER_DIED");
    expect(stored()).toEqual([{ event_id: "bm_purchase_SIM-target", send_status: "SENDING", last_error: "META_CAPI_PHONE_SINGLE_IN_FLIGHT" }]);
    expect((await run(transport, later(11))).outcome).toBe("INTERRUPTED");
    await run(transport, later(120));
    expect(transport).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual([{ event_id: "bm_purchase_SIM-target", send_status: "UNKNOWN_ACCEPTANCE", last_error: "META_CAPI_PHONE_SINGLE_INTERRUPTED" }]);
  });
});

describe("click-id delivery is unaffected", () => {
  it.each([
    ["accepted", () => accepted()],
    ["rejected", () => answer(400, { error: { code: 100 } })],
    ["server error", () => answer(500, {})],
    ["timed out", () => vi.fn(async () => { throw new DOMException("synthetic", "TimeoutError"); })]
  ])("after the single event was %s", async (_name, make) => {
    seed("click", { paid: false, clid: "synthetic-click", at: hoursAgo(2) });
    arm();
    await run(make() as never);
    const normal = accepted();
    expect(await sendCapiEvents(db, { ...settings, maxPerRun: 1, maxPerHour: 1 }, later(1), normal)).toMatchObject({ sent: 1 });
    expect(get("capi.delivery")).toBe("ON");
    expect(get("capi.phone_match")).toBeUndefined();
  });

  it("while the single event is unfinished", async () => {
    seed("click", { paid: false, clid: "synthetic-click", at: hoursAgo(2) });
    arm();
    await expect(run(accepted(), now, {}, database((sql) => sql.startsWith("UPDATE capi_events SET send_status=?")))).rejects.toThrow();
    expect(await sendCapiEvents(db, { ...settings, maxPerRun: 1, maxPerHour: 1 }, later(1), accepted())).toMatchObject({ sent: 1 });
    expect(get("capi.delivery")).toBe("ON");
  });
});
