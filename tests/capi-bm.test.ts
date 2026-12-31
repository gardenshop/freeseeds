import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCapiPayload, capiReconciliation, pakistanE164Digits, planCapiEvents, provisionCoexDataset, runCapiDryRun, sendCapiEvents, type CapiDb, type CapiOrderRow, type CapiSettings } from "../packages/core/src/capi-bm";
import { isAdOptOutText, recordAdOptOuts } from "../packages/core/src/ad-optout";

const now = new Date("2026-12-12T10:00:00.000Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
let sqlite: DatabaseSync;
let seeded = 0;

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

function seed(id: string, options: { clid?: string | null; state?: string; paymentStatus?: string; review?: string; approved?: number; at?: string; testOrder?: number; confirmed?: boolean; source?: string; submittedAt?: string } = {}) {
  const at = options.at ?? hoursAgo(2);
  const wa = `9230000000${String(seeded++).padStart(2, "0")}`;
  sqlite.prepare("INSERT INTO customers (id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(`c-${id}`, wa, "Synthetic", "Synthetic Street", "Synthetic Park", "Synthetic City", "03001234567", "03001234567", `h-${id}`, at, at);
  sqlite.prepare("INSERT INTO orders (id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at,test_order,financial_fulfillment_hold,financial_fulfillment_hold_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(`o-${id}`, `SIM-${id}`, `c-${id}`, "SYNTHETIC", 1, 0, 250, 250, options.state ?? "DETAILS_COMPLETED", options.paymentStatus ?? ((options.confirmed ?? true) ? "COD_PENDING" : "PENDING"), at, at, options.testOrder ?? 0, options.testOrder ?? 0, options.testOrder ? "RECIPIENT_SCOPED_TEST_ORDER" : null);
  if (options.review) sqlite.prepare("INSERT INTO payments (id,order_id,expected_amount,approved_amount,review_state,submitted_at,approved_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(`p-${id}`, `o-${id}`, 250, options.approved ?? null, options.review, options.submittedAt ?? null, options.approved ? at : null, at, at);
  if (options.confirmed ?? true) sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',?,?,?,?)")
    .run(`cod-${id}`, `o-${id}`, `cod-${id}`, JSON.stringify(options.source ? { consentSource: options.source } : {}), at);
  if (options.clid !== null) sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) VALUES (?,'FIRST',?,'ad',?,?)")
    .run(wa, options.clid ?? `clid-${id}`, `e-${id}`, new Date(Date.parse(at) - 60_000).toISOString());
}

const settings: CapiSettings = { enabled: true, dryRun: false, token: "synthetic-capi-token", datasetId: "1618774386685895", wabaId: "synthetic-waba", startAt: hoursAgo(24) };
const accepted = () => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ events_received: 1, fbtrace_id: "synthetic-trace" }), { status: 200 }));
const delivery = (value: string, at = hoursAgo(48)) => sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES('capi.delivery',?,'production',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(value, at);
const switchState = () => (sqlite.prepare("SELECT value FROM configuration WHERE key='capi.delivery'").get() as { value: string } | undefined)?.value;
const stored = () => sqlite.prepare("SELECT event_id,send_status FROM capi_events ORDER BY event_id").all().map((row) => ({ ...row }));
const sentBodies = (transport: ReturnType<typeof accepted>) => transport.mock.calls.map((call) => JSON.parse(String(call[1]?.body)).data[0]);

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  seeded = 0;
  delivery("ON");
});

describe("business messaging CAPI send order", () => {
  it("sends the longest-waiting event first", async () => {
    seed("newer", { at: hoursAgo(1) });
    seed("older", { at: hoursAgo(20) });
    const transport = accepted();
    await sendCapiEvents(db, { ...settings, maxPerRun: 1 }, now, transport);
    expect(stored()).toEqual([{ event_id: "bm_leadsubmitted_SIM-older", send_status: "SENT" }]);
  });
});

describe("business messaging CAPI planning", () => {
  const row: CapiOrderRow = { order_id: "o", order_number: "SIM-1", customer_id: "c", state: "COD_PENDING", payment_status: "COD_PENDING", created_at: hoursAgo(3), sender_wa_id: "923001234567", cod_confirmed_at: hoursAgo(1), ad_referral: 1, submitted_at: null, ctwa_clid: "clid", review_state: "COD_PENDING", approved_amount: null, approved_at: null, historical_amount: null, historical_received_at: null };
  const stages = (patch: Partial<CapiOrderRow>) => planCapiEvents({ ...row, ...patch }).map((event) => event.stage);
  const paid = { state: "PAID", payment_status: "PAID", cod_confirmed_at: null, approved_amount: 250, approved_at: hoursAgo(1) };

  it("plans a lead only for an explicit COD confirmation, dated at the confirmation", () => {
    expect(planCapiEvents(row)).toMatchObject([{ stage: "LeadSubmitted", occurredAt: row.cod_confirmed_at }]);
    expect(stages({ cod_confirmed_at: null })).toEqual([]);
    expect(stages({ state: "CANCELLED" })).toEqual([]);
  });
  it("reports Purchase only for verified funds or a settled money order, without needing a lead", () => {
    expect(stages({ state: "PAYMENT_REVIEW", payment_status: "PENDING", cod_confirmed_at: null, review_state: "REVIEW", submitted_at: hoursAgo(1) })).toEqual([]);
    expect(stages({ state: "COLLECTION_PENDING" })).toEqual(["LeadSubmitted"]);
    expect(stages({ ...paid, review_state: "PENDING" })).toEqual([]);
    expect(stages({ ...paid, review_state: "APPROVED" })).toEqual(["Purchase"]);
    expect(stages({ ...paid, review_state: "COD_PAID", cod_confirmed_at: hoursAgo(2) })).toEqual(["LeadSubmitted", "Purchase"]);
    expect(stages({ state: "PAID", payment_status: "PAID", cod_confirmed_at: null, historical_amount: 250, historical_received_at: hoursAgo(1) })).toEqual(["Purchase"]);
  });
  it("dates an advance payment at its submission, not at a later approval", () => {
    expect(planCapiEvents({ ...row, ...paid, review_state: "APPROVED", submitted_at: hoursAgo(30) })[0]!.occurredAt).toBe(hoursAgo(30));
    expect(planCapiEvents({ ...row, ...paid, review_state: "COD_PAID", submitted_at: hoursAgo(30) })[0]!.occurredAt).toBe(paid.approved_at);
  });
  it("uses the hashed phone only for a known ad referral, and only when a Page is given", async () => {
    const options = { phoneMatchPageId: "synthetic-page" };
    const noClick = { ...row, ctwa_clid: null };
    expect(planCapiEvents(noClick)).toEqual([]);
    expect(planCapiEvents({ ...noClick, ad_referral: 0 }, options)).toEqual([]);
    expect(planCapiEvents({ ...noClick, sender_wa_id: null }, options)).toEqual([]);
    const payload = await buildCapiPayload(planCapiEvents(noClick, options)[0]!, "synthetic-waba");
    expect(payload.user_data).toMatchObject({ page_id: "synthetic-page", whatsapp_business_account_id: "synthetic-waba" });
    expect(payload.user_data).not.toHaveProperty("ctwa_clid");
    expect(payload.user_data.ph?.[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(payload)).not.toContain("923001234567");
    expect((await buildCapiPayload(planCapiEvents(row, options)[0]!, "synthetic-waba")).user_data).not.toHaveProperty("page_id");
  });
  it("sends no more than the hourly limit", async () => {
    seed("1"); seed("2");
    const transport = accepted();
    expect(await sendCapiEvents(db, { ...settings, maxPerRun: 5, maxPerHour: 1 }, now, transport)).toMatchObject({ sent: 1 });
    expect(await sendCapiEvents(db, { ...settings, maxPerRun: 5, maxPerHour: 1 }, now, transport)).toMatchObject({ sent: 0 });
    expect(await sendCapiEvents(db, { ...settings, maxPerRun: 5, maxPerHour: 1 }, new Date(now.getTime() + 3_700_000), transport)).toMatchObject({ sent: 1 });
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
  it.each([["flag off", { enabled: false }], ["no token", { token: undefined }], ["no dataset", { datasetId: undefined }], ["no start time", { startAt: undefined }], ["dry run on", { dryRun: true }]] as const)("sends nothing with %s", async (_name, patch) => {
    seed("1");
    const transport = accepted();
    await sendCapiEvents(db, { ...settings, ...patch }, now, transport);
    expect(transport).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it("sends nothing until the delivery switch is ON", async () => {
    seed("1");
    const transport = accepted();
    for (const value of ["OFF", "HALTED", "on"]) { delivery(value); await sendCapiEvents(db, settings, now, transport); }
    sqlite.exec("DELETE FROM configuration WHERE key='capi.delivery'");
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it("stops at once when the switch is turned off during a run", async () => {
    seed("1"); seed("2");
    const transport = vi.fn(async () => { delivery("OFF"); return new Response(JSON.stringify({ events_received: 1 }), { status: 200 }); });
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("sends a canary batch no larger than the limit, then the next one on a later run", async () => {
    seed("1"); seed("2"); seed("3");
    const transport = accepted();
    for (const run of [1, 2, 3, 4]) expect(await sendCapiEvents(db, { ...settings, maxPerRun: 1 }, now, transport)).toMatchObject({ sent: run < 4 ? 1 : 0 });
    expect(new Set(sentBodies(transport).map((body) => body.event_id)).size).toBe(3);
  });

  it("never turns a system fallback from an unpaid advance order into a lead", async () => {
    seed("1", { source: "COD_FALLBACK_AUTHORIZATION" });
    seed("2", { confirmed: false });
    const transport = accepted();
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it("does not send a payment submitted more than seven days ago, however late it was approved", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250, confirmed: false, submittedAt: hoursAgo(24 * 9) });
    const transport = accepted();
    await sendCapiEvents(db, { ...settings, startAt: hoursAgo(24 * 30) }, now, transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it("sends each order stage once, with its own token and pinned version", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "COD_PAID", approved: 250 });
    const transport = accepted();
    expect(await sendCapiEvents(db, settings, now, transport)).toEqual({ sent: 2, failed: 0, unknown: 0 });
    expect(await sendCapiEvents(db, settings, now, transport)).toEqual({ sent: 0, failed: 0, unknown: 0 });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(String(transport.mock.calls[0]![0])).toBe("https://graph.facebook.com/v27.0/1618774386685895/events");
    expect((transport.mock.calls[0]![1]!.headers as Record<string, string>).Authorization).toBe("Bearer synthetic-capi-token");
    expect(sentBodies(transport).find((body) => body.event_name === "Purchase").custom_data).toEqual({ currency: "PKR", value: 250 });
    expect(stored().map((row) => row.send_status)).toEqual(["SENT", "SENT"]);
    expect(sqlite.prepare("SELECT last_response FROM capi_events LIMIT 1").get()).toMatchObject({ last_response: JSON.stringify({ httpStatus: 200, eventsReceived: 1, traceId: "synthetic-trace" }) });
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
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for a customer on the opt-out list", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250 });
    sqlite.prepare("INSERT INTO payment_reminder_v2_opt_outs(customer_id,wa_id,opted_out_at,source) SELECT id,wa_id,?,'WHATSAPP' FROM customers WHERE id='c-1'").run(now.toISOString());
    const transport = accepted();
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it("sends nothing to any dataset except the approved one", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250 });
    const transport = accepted();
    for (const datasetId of ["5884814618202496", "1210750267244729", "synthetic-dataset", "", " 1618774386685895"]) await sendCapiEvents(db, { ...settings, datasetId }, now, transport);
    expect(transport).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it("records an opt-out once and then sends nothing for that customer", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250 });
    const { wa_id } = sqlite.prepare("SELECT wa_id FROM customers WHERE id='c-1'").get() as { wa_id: string };
    const request = { id: "synthetic-stop", from: wa_id, payload: { text: { body: "stop." } } };
    await recordAdOptOuts(db as unknown as D1Database, [request]);
    await recordAdOptOuts(db as unknown as D1Database, [{ ...request, id: "synthetic-stop-2" }]);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity_type='AD_MEASUREMENT_OPT_OUT'").get()).toMatchObject({ n: 1 });
    const transport = accepted();
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it("stops before the next event when the opt-out arrives during a run", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "COD_PAID", approved: 250 });
    const { wa_id } = sqlite.prepare("SELECT wa_id FROM customers WHERE id='c-1'").get() as { wa_id: string };
    const transport = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      await recordAdOptOuts(db as unknown as D1Database, [{ id: "mid-run", from: wa_id, payload: { text: { body: "STOP" } } }]);
      return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    });
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("reads only a whole-message request as an opt-out", () => {
    for (const text of ["STOP", " stop! ", "Unsubscribe", "stop ads", "اسٹاپ", "اشتہار بند کریں۔"]) expect(isAdOptOutText(text), text).toBe(true);
    for (const text of ["Bus Stop Road, Lahore", "please stop", "CANCEL", "", undefined]) expect(isAdOptOutText(text), String(text)).toBe(false);
  });

  it("never replays quarantined rows or a legacy Purchase", async () => {
    seed("1", { state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250 });
    const insert = sqlite.prepare("INSERT INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)");
    insert.run("q", "lead_SIM-1", "Lead", "o-1", "c-1", "QUARANTINED_CAPI_RELEASE_OFF", now.toISOString(), now.toISOString());
    insert.run("f", "purchase_SIM-1", "Purchase", "o-1", "c-1", "FAILED", now.toISOString(), now.toISOString());
    const transport = accepted();
    await sendCapiEvents(db, settings, now, transport);
    expect(sentBodies(transport).map((body) => body.event_name)).toEqual(["LeadSubmitted"]);
    expect(stored().filter((row) => !String(row.event_id).startsWith("bm_")).map((row) => row.send_status)).toEqual(["QUARANTINED_CAPI_RELEASE_OFF", "FAILED"]);
  });

  it.each([
    ["rejected", async () => new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 }), "FAILED"],
    ["not received", async () => new Response(JSON.stringify({ events_received: 0 }), { status: 200 }), "FAILED"],
    ["an authorization error", async () => new Response(JSON.stringify({ error: { code: 190 } }), { status: 401 }), "FAILED"]
  ])("halts delivery after %s and never retries", async (_name, respond, status) => {
    seed("1"); seed("2");
    const transport = vi.fn(respond);
    await sendCapiEvents(db, settings, now, transport);
    expect(switchState()).toBe("HALTED");
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(stored().map((row) => row.send_status)).toEqual([status]);
    // Switched on again on purpose: the other order goes, the failed one is never repeated.
    delivery("ON", new Date(now.getTime() + 1000).toISOString());
    const again = accepted();
    await sendCapiEvents(db, settings, new Date(now.getTime() + 2000), again);
    expect(again).toHaveBeenCalledTimes(1);
    expect(stored().map((row) => row.send_status).sort()).toEqual([status, "SENT"].sort());
  });

  it.each([
    ["a server error", async () => new Response(JSON.stringify({ error: { code: 2 } }), { status: 500 }), "UNKNOWN_ACCEPTANCE"],
    ["a network failure", async () => { throw new Error("offline"); }, "UNKNOWN_ACCEPTANCE"],
    ["rate limiting", async () => new Response(JSON.stringify({ error: { code: 4 } }), { status: 429 }), "FAILED"],
    ["a transient refusal", async () => new Response(JSON.stringify({ error: { code: 2, is_transient: true } }), { status: 400 }), "FAILED"]
  ])("pauses after %s, then resumes with the next event only", async (_name, respond, status) => {
    seed("1"); seed("2");
    await sendCapiEvents(db, settings, now, vi.fn(respond));
    expect(switchState()).toBe("ON");
    const again = accepted();
    await sendCapiEvents(db, settings, new Date(now.getTime() + 30 * 60_000), again);
    expect(again).not.toHaveBeenCalled();
    await sendCapiEvents(db, settings, new Date(now.getTime() + 61 * 60_000), again);
    expect(again).toHaveBeenCalledTimes(1);
    expect(stored().map((row) => row.send_status).sort()).toEqual([status, "SENT"].sort());
  });

  it("halts on the third temporary fault within a day", async () => {
    for (const id of ["1", "2", "3", "4"]) seed(id);
    const failing = vi.fn(async () => new Response("{}", { status: 503 }));
    for (const hours of [0, 2, 9, 17]) await sendCapiEvents(db, { ...settings, maxPerRun: 1 }, new Date(now.getTime() + hours * 3_600_000), failing);
    expect(failing).toHaveBeenCalledTimes(3);
    expect(switchState()).toBe("HALTED");
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='CAPI_DELIVERY_HALTED'").get()).toMatchObject({ n: 1 });
  });

  it("treats a send left unfinished as uncertain", async () => {
    seed("1");
    sqlite.prepare("INSERT INTO capi_events (id,event_id,event_name,order_id,customer_id,send_status,created_at,updated_at) VALUES ('s','bm_purchase_OTHER','Purchase','o-1','c-1','SENDING',?,?)").run(now.toISOString(), now.toISOString());
    const transport = accepted();
    await sendCapiEvents(db, settings, now, transport);
    expect(transport).not.toHaveBeenCalled();
    expect(switchState()).toBe("HALTED");
  });
});

describe("business messaging CAPI hashed-phone switch", () => {
  const phoneSwitch = (value: string) => sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES('capi.phone_match',?,'production',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(value, hoursAgo(48));
  const phoneState = () => (sqlite.prepare("SELECT value FROM configuration WHERE key='capi.phone_match'").get() as { value: string } | undefined)?.value;
  const withPage = { ...settings, phoneMatchPageId: "synthetic-page" };
  const noClick = (id: string, at = hoursAgo(3)) => {
    seed(id, { clid: null, at });
    sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) SELECT wa_id,'FIRST',NULL,'ad',?,? FROM customers WHERE id=?").run(`ref-${id}`, new Date(Date.parse(at) - 60_000).toISOString(), `c-${id}`);
  };

  it.each([undefined, "OFF", "HALTED", "on", "true"])("sends nothing without a click id while the switch is %s", async (value) => {
    if (value) phoneSwitch(value);
    noClick("p");
    const transport = accepted();
    await sendCapiEvents(db, withPage, now, transport);
    expect(transport).not.toHaveBeenCalled();
  });
  it("sends a referred order by hashed sender number once the switch is ON, with no click id and no raw number", async () => {
    phoneSwitch("ON");
    noClick("p");
    const transport = accepted();
    expect(await sendCapiEvents(db, withPage, now, transport)).toMatchObject({ sent: 1 });
    const [body] = sentBodies(transport);
    expect(Object.keys(body.user_data).sort()).toEqual(["page_id", "ph", "whatsapp_business_account_id"]);
    expect(body.user_data.ph).toEqual([Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("923000000000"))).toString("hex")]);
    expect(JSON.stringify(body)).not.toMatch(/923000000000|03001234567|Synthetic/);
  });
  it("prefers the genuine click id when there is one", async () => {
    phoneSwitch("ON");
    seed("c");
    const transport = accepted();
    await sendCapiEvents(db, withPage, now, transport);
    expect(sentBodies(transport)[0].user_data).toMatchObject({ ctwa_clid: "clid-c" });
    expect(sentBodies(transport)[0].user_data).not.toHaveProperty("page_id");
  });
  it("sends nothing for an order with no ad evidence, or for an opted-out sender", async () => {
    phoneSwitch("ON");
    seed("organic", { clid: null });
    noClick("stopped");
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT 'stop','AD_OPT_OUT','CUSTOMER','AD_MEASUREMENT_OPT_OUT',wa_id,'x','{}',? FROM customers WHERE id='c-stopped'").run(hoursAgo(1));
    const transport = accepted();
    await sendCapiEvents(db, withPage, now, transport);
    expect(transport).not.toHaveBeenCalled();
  });
  it("a rejected phone-matched send stops phone matching only; click-id delivery continues", async () => {
    phoneSwitch("ON");
    noClick("p", hoursAgo(5));
    noClick("p2", hoursAgo(4));
    seed("c", { at: hoursAgo(2) });
    const rejected = vi.fn(async () => new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 }));
    expect(await sendCapiEvents(db, withPage, now, rejected)).toMatchObject({ failed: 1 });
    expect(phoneState()).toBe("HALTED");
    expect(switchState()).toBe("ON");
    const transport = accepted();
    expect(await sendCapiEvents(db, withPage, now, transport)).toMatchObject({ sent: 1 });
    expect(stored()).toEqual([{ event_id: "bm_leadsubmitted_SIM-c", send_status: "SENT" }, { event_id: "bm_leadsubmitted_SIM-p", send_status: "FAILED" }]);
    expect(switchState()).toBe("ON");
  });
  it("stops phone-matched sends at once when the switch is turned off during a run", async () => {
    phoneSwitch("ON");
    noClick("p", hoursAgo(5));
    noClick("p2", hoursAgo(4));
    const transport = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => { phoneSwitch("OFF"); return new Response(JSON.stringify({ events_received: 1 }), { status: 200 }); });
    expect(await sendCapiEvents(db, withPage, now, transport)).toMatchObject({ sent: 1 });
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("sends the earliest event first even when its order changed last", async () => {
    seed("late-approval", { confirmed: false, state: "PAID", paymentStatus: "PAID", review: "APPROVED", approved: 250, submittedAt: hoursAgo(100), at: hoursAgo(120) });
    seed("lead", { at: hoursAgo(10) });
    sqlite.prepare("UPDATE orders SET updated_at=? WHERE id='o-late-approval'").run(hoursAgo(0.5));
    sqlite.prepare("UPDATE payments SET approved_at=?,updated_at=? WHERE id='p-late-approval'").run(hoursAgo(0.5), hoursAgo(0.5));
    const transport = accepted();
    await sendCapiEvents(db, { ...settings, startAt: hoursAgo(160), maxPerRun: 1 }, now, transport);
    expect(stored()).toEqual([{ event_id: "bm_purchase_SIM-late-approval", send_status: "SENT" }]);
  });
});

describe("business messaging CAPI reconciliation", () => {
  it("puts every conversion into exactly one outcome and writes nothing", async () => {
    const start = hoursAgo(300);
    seed("sent", { at: hoursAgo(30) });
    await sendCapiEvents(db, { ...settings, startAt: hoursAgo(31), maxPerRun: 1 }, now, accepted());
    seed("queued");
    seed("expired", { at: hoursAgo(200) });
    seed("organic", { clid: null });
    seed("referred", { clid: null });
    sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) SELECT wa_id,'FIRST',NULL,'ad','ref',? FROM customers WHERE id='c-referred'").run(hoursAgo(3));
    seed("stopped");
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT 'stop','AD_OPT_OUT','CUSTOMER','AD_MEASUREMENT_OPT_OUT',wa_id,'x','{}',? FROM customers WHERE id='c-stopped'").run(hoursAgo(1));
    const before = stored();
    const off = await capiReconciliation(db, start, now);
    expect(off.counts).toEqual({ LeadSubmitted: { ACCEPTED: 1, QUEUED: 1, EXPIRED: 1, MISSING_MATCHING_DATA: 1, AWAITING_PHONE_APPROVAL: 1, OPTED_OUT: 1 }, Purchase: {} });
    expect(off.phoneMatch).toBe("OFF");
    sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES('capi.phone_match','ON','production',?)").run(hoursAgo(1));
    expect((await capiReconciliation(db, start, now)).counts.LeadSubmitted).toMatchObject({ QUEUED: 2 });
    expect(stored()).toEqual(before);
    expect(JSON.stringify(off)).not.toMatch(/923000|SIM-/);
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
    expect(lines).toHaveLength(3);
    expect(lines.join()).not.toMatch(/synthetic-secret-clid|923001234567|03001234567|synthetic-waba|[0-9a-f]{64}/);
    const summary = JSON.parse(String((sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='CAPI_DRY_RUN'").get() as { metadata_json: string }).metadata_json));
    expect(summary).toEqual({ ordersWithClid: 2, withHashedPhone: 2, withinSevenDays: 3, LeadSubmitted: 2, Purchase: 1 });
  });
});

describe("conversion event destinations", () => {
  it("has only the two guarded places that can post to a Meta events endpoint", () => {
    const files = ["apps", "packages"].flatMap((root) => readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.ts$/.test(name) && !/node_modules/.test(name)).map((name) => `${root}/${name.replaceAll("\\", "/")}`));
    const senders = files.filter((file) => /graph\.facebook\.com[^\n]*\/events`/.test(readFileSync(file, "utf8"))).sort();
    expect(senders).toEqual(["packages/core/src/capi-bm.ts", "packages/core/src/capi-provider.ts", "packages/core/src/capi-test.ts"]);
    for (const file of senders) expect(readFileSync(file, "utf8")).toContain("!== CAPI_APPROVED_DATASET_ID");
  });
});

describe("second number: its own dataset and switch (GFS-META-COEX-CAPI-001)", () => {
  const coex: CapiSettings = { ...settings, coexWabaId: "synthetic-coex-waba", maxPerRun: 5 };
  const config = (key: string) => (sqlite.prepare("SELECT value FROM configuration WHERE key=?").get(key) as { value: string } | undefined)?.value;
  const onSecond = (id: string) => {
    sqlite.prepare("INSERT INTO order_channels(order_id,channel,phone_number_id,created_at) VALUES(?,'COEX','synthetic-number',?)").run(`o-${id}`, hoursAgo(1));
    sqlite.prepare("INSERT INTO ctwa_click_channels(ctwa_clid,channel,created_at) VALUES(?,'COEX',?)").run(`clid-${id}`, hoursAgo(1));
  };
  const datasetAnswer = (status: number, body: unknown) => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  const ready = async () => { await provisionCoexDataset(db, "synthetic-coex-waba", ["synthetic-coex-token"], new Date(now.getTime() - 3_600_000), datasetAnswer(200, { id: "999000111" })); };

  it("records the dataset Meta names, once, trying the next token after a refusal", async () => {
    const transport = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => String((init?.headers as Record<string, string>).Authorization).endsWith("first")
      ? new Response(JSON.stringify({ error: { code: 200 } }), { status: 403 }) : new Response(JSON.stringify({ id: "999000111" }), { status: 200 }));
    expect(await provisionCoexDataset(db, "synthetic-coex-waba", ["first", "second"], now, transport)).toBe("999000111");
    expect(String(transport.mock.calls[0]![0])).toBe("https://graph.facebook.com/v27.0/synthetic-coex-waba/dataset");
    expect([config("capi.coex_dataset"), config("capi.delivery.coex")]).toEqual(["999000111", "ON"]);
    expect(await provisionCoexDataset(db, "synthetic-coex-waba", ["second"], now, transport)).toBeUndefined();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='CAPI_COEX_DATASET'").all())).not.toMatch(/first|second/);
  });

  it("sends nothing for the second number until its dataset is known, and keeps the original number going", async () => {
    seed("a", { at: hoursAgo(2) }); onSecond("a");
    seed("b", { at: hoursAgo(1) });
    await provisionCoexDataset(db, "synthetic-coex-waba", ["t"], now, datasetAnswer(403, { error: { code: 200 } }));
    const transport = accepted();
    await sendCapiEvents(db, coex, now, transport);
    expect(stored()).toEqual([{ event_id: "bm_leadsubmitted_SIM-b", send_status: "SENT" }]);
  });

  it("routes each number to its own dataset and account", async () => {
    await ready();
    seed("a", { at: hoursAgo(2) }); onSecond("a");
    seed("b", { at: hoursAgo(1) });
    const transport = accepted();
    await sendCapiEvents(db, coex, now, transport);
    expect(transport.mock.calls.map((call) => String(call[0]).split("/")[4])).toEqual(["999000111", "1618774386685895"]);
    expect(sentBodies(transport).map((data) => data.user_data.whatsapp_business_account_id)).toEqual(["synthetic-coex-waba", "synthetic-waba"]);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM capi_events WHERE last_error IS NOT NULL").get()).toEqual({ n: 0 });
  });

  it("halts only the second number when Meta rejects its event, now and on later runs", async () => {
    await ready();
    seed("a", { at: hoursAgo(3) }); onSecond("a");
    seed("b", { at: hoursAgo(2) });
    const transport = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => String(url).includes("999000111")
      ? new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 }) : new Response(JSON.stringify({ events_received: 1 }), { status: 200 }));
    expect(await sendCapiEvents(db, coex, now, transport)).toEqual({ sent: 1, failed: 1, unknown: 0 });
    expect([config("capi.delivery"), config("capi.delivery.coex")]).toEqual(["ON", "HALTED"]);
    seed("c", { at: hoursAgo(1) });
    seed("d", { at: hoursAgo(1) }); onSecond("d");
    expect(await sendCapiEvents(db, coex, now, transport)).toMatchObject({ sent: 1, failed: 0 });
    expect(config("capi.delivery")).toBe("ON");
  });

  it("pauses only the second number after its temporary fault", async () => {
    await ready();
    seed("a", { at: hoursAgo(3) }); onSecond("a");
    seed("b", { at: hoursAgo(2) });
    const transport = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => String(url).includes("999000111")
      ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ events_received: 1 }), { status: 200 }));
    expect(await sendCapiEvents(db, coex, now, transport)).toEqual({ sent: 1, failed: 0, unknown: 1 });
    seed("c", { at: hoursAgo(1) });
    expect(await sendCapiEvents(db, coex, now, transport)).toMatchObject({ sent: 1 });
    expect([config("capi.delivery"), config("capi.delivery.coex")]).toEqual(["ON", "ON"]);
  });
});
