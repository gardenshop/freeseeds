import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCapiOrders, sendCapiEvents, type CapiDb } from "../packages/core/src/capi-bm";
import { runCapiControlledTest } from "../packages/core/src/capi-test";
import { configureCtwaAttribution, recordCtwaTouches } from "../packages/core/src/ctwa-attribution";
import { persistFlowSubmission } from "../packages/core/src/flow";

// Synthetic fixtures only. SQLite executes the real migrations and order persistence.
let sqlite: DatabaseSync;
function statement(sql: string) {
  let values: SQLInputValue[] = [];
  const prepared = {
    bind: (...args: SQLInputValue[]) => { values = args; return prepared; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values), success: true }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) }, success: true })
  };
  return prepared;
}
const db = {
  prepare: statement,
  batch: async (statements: Array<ReturnType<typeof statement>>) => {
    sqlite.exec("BEGIN");
    try {
      const results = [];
      for (const item of statements) results.push(await item.run());
      sqlite.exec("COMMIT");
      return results;
    } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  }
} as unknown as D1Database;
const capiDb = db as unknown as CapiDb;

const buyer = "923000000001";
const other = "923000000002";
const day = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function click(waId: string, clid: string, options: { at?: string; type?: string } = {}) {
  sqlite.prepare(`INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) VALUES (?,'LAST',?,?,?,?)
    ON CONFLICT(wa_id,touch_kind) DO UPDATE SET ctwa_clid=excluded.ctwa_clid,source_type=excluded.source_type,received_at=excluded.received_at`)
    .run(waId, clid, options.type ?? "ad", `event-${clid}`, options.at ?? ago(60_000));
}
let address = 0;
const place = async (waId: string | undefined, key?: string, typed?: string) => {
  const order = await persistFlowSubmission(db, {
  fullName: "Synthetic Buyer", deliveryAddress: `Synthetic Street ${++address}`, nearbyPlace: "Synthetic Park", city: "Synthetic City",
  contactNumber: "03001234567", ...(typed ? { whatsappNumber: typed } : {})
} as Parameters<typeof persistFlowSubmission>[1], undefined, key, waId);
  confirmCod(order.orderId);
  return order;
};
// What the customer's explicit COD confirmation records.
const confirmCod = (orderId: string) => {
  sqlite.prepare("UPDATE orders SET state='COD_PENDING',payment_status='COD_PENDING' WHERE id=? AND payment_status<>'COD_PENDING'").run(orderId);
  sqlite.prepare("INSERT OR IGNORE INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'COD_ORDER_CONFIRMED','CUSTOMER','ORDER',?,?,'{}',?)").run(`cod-${orderId}`, orderId, `cod-${orderId}`, ago(0));
};
// An order placed well before any click that follows; without this both can fall in the same millisecond.
const earlier = async () => {
  const order = await place(buyer);
  sqlite.prepare("UPDATE orders SET created_at=? WHERE id=?").run(ago(60 * 60_000), order.orderId);
  return order;
};
const attributed = async () => Object.fromEntries((await loadCapiOrders(capiDb, ago(day))).map((row) => [row.order_number, row.ctwa_clid]));
const rowWaId = (orderId: string) => (sqlite.prepare("SELECT c.wa_id AS wa FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?").get(orderId) as { wa: string | null }).wa;
const identities = () => sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='ORDER_AD_IDENTITY'").get()!.n;
const send = async () => {
  const transport = vi.fn(async () => new Response(JSON.stringify({ events_received: 1 }), { status: 200 }));
  await sendCapiEvents(capiDb, { enabled: true, dryRun: false, token: "synthetic-token", datasetId: "1618774386685895", wabaId: "synthetic-waba", startAt: ago(day) }, new Date(Date.now() + 1000), transport);
  return transport.mock.calls.length;
};

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  sqlite.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES('capi.delivery','ON','production',?)").run(ago(day));
  configureCtwaAttribution(true);
});

describe("ad attribution for new and repeat customers", () => {
  it("attributes a new customer's order", async () => {
    click(buyer, "clid-new");
    const order = await place(buyer);
    expect(rowWaId(order.orderId)).toBe(buyer);
    expect(await attributed()).toEqual({ [order.orderNumber]: "clid-new" });
  });

  it("attributes a repeat customer's order to its own click and never moves a click between orders", async () => {
    click(buyer, "clid-first", { at: ago(2 * 60_000) });
    const first = await place(buyer);
    click(buyer, "clid-second", { at: ago(1) });
    const second = await place(buyer);
    expect(rowWaId(second.orderId)).toBeNull();
    expect(await attributed()).toEqual({ [first.orderNumber]: "clid-first", [second.orderNumber]: "clid-second" });
    click(buyer, "clid-later", { at: new Date(Date.now() + 1000).toISOString() });
    expect(await attributed()).toEqual({ [first.orderNumber]: "clid-first", [second.orderNumber]: "clid-second" });
  });

  it.each<[string, () => void]>([
    ["no referral", () => {}],
    ["a click older than seven days", () => click(buyer, "clid-stale", { at: ago(8 * day) })],
    ["a post referral", () => click(buyer, "clid-post", { type: "post" })],
    ["another sender's click", () => click(other, "clid-other")]
  ])("reports nothing with %s", async (_name, arrange) => {
    arrange();
    await place(buyer);
    await place(buyer);
    expect(await attributed()).toEqual({});
    expect(identities()).toBe(0);
  });

  it("does not trust a typed WhatsApp number", async () => {
    click(buyer, "clid-buyer");
    await place(undefined, undefined, buyer);
    expect(await attributed()).toEqual({});
  });

  it("records one identity and sends once for a repeated submission", async () => {
    await earlier();
    click(buyer, "clid-repeat", { at: ago(1) });
    const a = await place(buyer, "synthetic-key");
    const b = await place(buyer, "synthetic-key");
    expect(b).toMatchObject({ duplicate: true, orderId: a.orderId });
    expect(identities()).toBe(1);
    const sent = await send();
    expect(sent).toBeGreaterThan(0);
    expect(await send()).toBe(0);
  });

  it.each<[string, (orderId: string) => void]>([
    ["an ad measurement opt-out", () => sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('optout','AD_MEASUREMENT_OPTED_OUT','CUSTOMER','AD_MEASUREMENT_OPT_OUT',?,'optout','{}',?)").run(buyer, ago(0))],
    ["an opt-out held on their first customer row", () => sqlite.prepare("INSERT INTO payment_reminder_v2_opt_outs(customer_id,wa_id,opted_out_at) SELECT id,wa_id,? FROM customers WHERE wa_id=?").run(ago(0), buyer)],
    ["a customer row naming another sender", (orderId) => sqlite.prepare("UPDATE customers SET wa_id=? WHERE id=(SELECT customer_id FROM orders WHERE id=?)").run(other, orderId)]
  ])("excludes a repeat order with %s", async (_name, arrange) => {
    await earlier();
    click(buyer, "clid-repeat", { at: ago(1) });
    const order = await place(buyer);
    expect(Object.keys(await attributed())).toEqual([order.orderNumber]);
    arrange(order.orderId);
    expect(await attributed()).toEqual({});
    expect(await send()).toBe(0);
  });

  it("lets the controlled test find a repeat customer's order", async () => {
    await earlier();
    click(buyer, "clid-repeat", { at: ago(1) });
    const order = await place(buyer);
    const now = new Date(Date.now() + 1000);
    const transport = vi.fn(async () => new Response(JSON.stringify({ events_received: 1 }), { status: 200 }));
    const key = "synthetic-test-key-0123456789abcdef0123";
    const result = await runCapiControlledTest(capiDb, { key, testerWaId: buyer, expiresAt: new Date(now.getTime() + 60_000).toISOString(), globalEnabled: false, datasetId: "1618774386685895", wabaId: "synthetic-waba", token: "synthetic-token" },
      { authorization: `Bearer ${key}`, testEventCode: "TEST12345" }, now, transport);
    expect(result).toMatchObject({ outcome: "ACCEPTED_BY_API", eventId: `bm_leadsubmitted_${order.orderNumber}` });
  });

  it("still takes orders when attribution cannot be read or is switched off", async () => {
    click(buyer, "clid-off");
    configureCtwaAttribution(false);
    expect((await place(buyer)).orderNumber).toBeTruthy();
    configureCtwaAttribution(true);
    sqlite.exec("DROP TABLE ctwa_attribution_touches");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await place(buyer)).orderNumber).toBeTruthy();
    expect(identities()).toBe(0);
    vi.restoreAllMocks();
  });
});

describe("hashed-phone fallback for referrals without a click id", () => {
  const page = { phoneMatchPageId: "synthetic-page" };
  const found = async () => (await loadCapiOrders(capiDb, ago(day), 500, page)).map((row) => [row.order_number, row.ctwa_clid, row.ad_referral]);

  it("covers a new and a repeat customer who arrived from an ad, only when switched on", async () => {
    click(buyer, "unused", { at: ago(2 * 60_000) });
    sqlite.exec("UPDATE ctwa_attribution_touches SET ctwa_clid=NULL");
    const first = await place(buyer);
    const repeat = await place(buyer);
    expect(await found()).toEqual(expect.arrayContaining([[first.orderNumber, null, 1], [repeat.orderNumber, null, 1]]));
    expect(await attributed()).toEqual({});
  });

  it("covers nobody who did not arrive from an ad", async () => {
    await place(buyer);
    click(other, "clid-post", { type: "post" });
    await place(other);
    expect(await found()).toEqual([]);
  });
});

describe("referrals without a click id (WhatsApp Status placements)", () => {
  const referral = (id: string, at: number, ctwaClid?: string) => recordCtwaTouches(db, [{ id, from: buyer, providerTimestamp: ago(at), referral: { sourceId: "120000000000000000", sourceType: "ad", ...(ctwaClid ? { ctwaClid } : {}) } }]);
  const last = () => sqlite.prepare("SELECT ctwa_clid FROM ctwa_attribution_touches WHERE wa_id=? AND touch_kind='LAST'").get(buyer)!.ctwa_clid;

  it("keeps the last real click when a later referral has none", async () => {
    await referral("first-without", 9 * day);
    await referral("real-click", 2 * 60_000, "clid-real");
    await referral("status-click", 60_000);
    expect(last()).toBe("clid-real");
    const order = await place(buyer);
    expect(await attributed()).toEqual({ [order.orderNumber]: "clid-real" });
  });

  it("still moves to a newer real click and invents none", async () => {
    await referral("status-only", 3 * 60_000);
    expect(last()).toBeNull();
    await place(buyer);
    expect(await attributed()).toEqual({});
    await referral("older", 2 * 60_000, "clid-older");
    await referral("newer", 60_000, "clid-newer");
    expect(last()).toBe("clid-newer");
  });
});
