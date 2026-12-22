import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";

type Statement = {
  sql: string;
  args: unknown[];
  bind: (...args: unknown[]) => Statement;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<{ results: T[] }>;
  run: () => Promise<{ meta: { changes: number } }>;
};

const syntheticOrder = {
  id: "synthetic-order-newest",
  order_number: "FS-261016-990001",
  state: "PAYMENT_REVIEW",
  payment_status: "PENDING",
  total_payable: 300,
  internal_sequence: 9,
  internal_sequence_date: "2026-10-16",
  province: "Synthetic Province",
  created_at: "2026-10-16T12:00:00.000Z",
  updated_at: "2026-10-16T12:30:00.000Z",
  cancelled_at: null,
  cancelled_by: null,
  cancellation_reason: null,
  archived_at: null,
  archived_by: null,
  archive_reason: null,
  full_name: "Synthetic Customer",
  delivery_address: "Synthetic delivery address",
  nearby_place: "Synthetic landmark",
  city: "Synthetic City",
  contact_number: "03001234567",
  normalized_phone: "+923001234567",
  normalized_contact_number: "+923001234567",
  whatsapp_number: "+923001234567",
  normalized_whatsapp_number: "+923001234567",
  wa_id: "923001234567",
  whatsapp_username: "synthetic-profile",
  last_inbound_at: "2026-10-16T12:01:00.000Z",
  payment_id: "synthetic-payment",
  method: "JAZZCASH",
  expected_amount: 300,
  approved_amount: null,
  review_state: "REVIEW",
  submitted_at: "2026-10-16T12:20:00.000Z",
  approved_by: null,
  approved_at: null,
  rejection_reason: null,
  customer_transaction_reference: "SYNTHETIC-REFERENCE",
  payment_created_at: "2026-10-16T12:10:00.000Z",
  payment_updated_at: "2026-10-16T12:20:00.000Z",
  receipt_count: 1,
  items_json: JSON.stringify([{ id: "synthetic-item", itemType: "PRODUCT", productCode: "SYNTHETIC_PRODUCT", description: "Synthetic seed packs", quantity: 5, unitPricePkr: 0, lineTotalPkr: 0, createdAt: "2026-10-16T12:00:00.000Z" }]),
  receipts_json: JSON.stringify([{ id: "synthetic-receipt", paymentId: "synthetic-payment", objectKey: "receipts/synthetic/private-object", mimeType: "image/png", sizeBytes: 1200, submittedAt: "2026-10-16T12:20:00.000Z", createdAt: "2026-10-16T12:20:00.000Z" }])
};

class OrdersDb {
  calls: Array<{ sql: string; args: unknown[] }> = [];
  batches = 0;
  exportRows: Record<string, unknown>[] = [];
  reserved: Array<{ id: string; number: string }> = [];
  booked: Array<{ id: string; number: string }> = [];
  approvalRow: Record<string, unknown> | null = null;
  failOrderReads = false;
  failOrderDetailReads = false;
  syncCursor = false;
  failIntentTable = false;
  changedRows: Array<{ id: string; updated_at: string }> = [];

  prepare(sql: string): D1PreparedStatement {
    return this.statement(sql, []) as unknown as D1PreparedStatement;
  }

  async batch<T = unknown>(_statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    this.batches += 1;
    return [];
  }

  private statement(sql: string, args: unknown[]): Statement {
    return {
      sql,
      args,
      bind: (...next: unknown[]) => this.statement(sql, next),
      first: async <T>() => this.first(sql, args) as T | null,
      all: async <T>() => ({ results: this.all(sql, args) as T[] }),
      run: async () => ({ meta: { changes: 0 } })
    };
  }

  private first(sql: string, args: unknown[]): Record<string, unknown> | null {
    this.calls.push({ sql, args });
    if (this.failOrderReads && sql.startsWith("SELECT COUNT(*) AS all_count")) throw new Error("D1 row read limit exceeded");
    if (this.failIntentTable && sql.startsWith("SELECT COUNT(*) AS active_intent_count")) throw new Error("no such table: order_confirmation_intents");
    if (this.failOrderDetailReads && sql.startsWith("SELECT o.id") && sql.includes("WHERE o.id=?")) throw new Error("D1 error 7500: daily row read limit exceeded");
    if (sql.startsWith("SELECT updated_at,id FROM (")) return this.syncCursor ? { updated_at: syntheticOrder.updated_at, id: syntheticOrder.id } : null;
    if (sql.startsWith("SELECT COUNT(*) AS all_count")) return { all_count: 58, verify_count: 7, confirmed_count: 19, fulfillment_count: 14, total_count: 58, reconciliation_paid_recorded_count: 12, reconciliation_confirmed_cod_count: 3, reconciliation_payment_review_count: 7, reconciliation_unresolved_count: 23, reconciliation_cod_confirmation_unknown_count: 2, reconciliation_expired_count: 4, reconciliation_cancelled_count: 5, reconciliation_unreachable_count: 6, reconciliation_fulfillment_conflict_count: 1, reconciliation_fulfillment_started_count: 14 };
    if (sql.startsWith("SELECT COUNT(*) AS active_intent_count")) return { active_intent_count: 2 };
    if (sql.startsWith("SELECT p.review_state")) return this.approvalRow;
    if (sql.startsWith("SELECT o.id") && sql.includes("WHERE o.id=?")) return syntheticOrder;
    return null;
  }

  private all(sql: string, args: unknown[]): Record<string, unknown>[] {
    this.calls.push({ sql, args });
    if (this.failIntentTable && sql.startsWith("SELECT order_id,state,presented_at,deadline_at FROM order_confirmation_intents")) throw new Error("no such table: order_confirmation_intents");
    if (sql.startsWith("SELECT order_id,state,presented_at,deadline_at FROM order_confirmation_intents")) return [];
    if (sql.startsWith("SELECT id,MAX(updated_at) AS updated_at")) return this.changedRows;
    if (sql.startsWith("SELECT o.id") && sql.includes("o.id IN (")) return this.changedRows.length ? [syntheticOrder] : [];
    if (sql.includes("o.pack_quantity") && sql.includes("ORDER BY o.created_at DESC,o.id DESC")) {
      const after = sql.includes("o.created_at < ?") ? this.exportRows.findIndex((row) => row.id === args[args.length - 2]) + 1 : 0;
      return this.exportRows.slice(after, after + 100);
    }
    if (sql.startsWith("SELECT t.order_id AS id")) return this.reserved;
    if (sql.startsWith("SELECT entity_id AS id,json_extract")) return this.booked;
    if (sql.startsWith("SELECT o.id") && sql.includes("ORDER BY o.created_at DESC,o.id DESC")) return [syntheticOrder];
    if (sql.startsWith("SELECT id,action")) return [{ id: "synthetic-audit", action: "RECEIPT_SUBMITTED", actor_type: "CUSTOMER", actor_id: null, metadata_json: "{}", created_at: "2026-10-16T12:20:00.000Z" }];
    return [];
  }
}

const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
const environment = (db?: OrdersDb) => ({ ...(db ? { DB: db as unknown as D1Database } : {}), ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" }) as never;

async function csrf(db: OrdersDb) {
  const response = await app.fetch(new Request("https://admin.example.test/api/csrf", { headers: auth }), environment(db));
  const body = await response.json() as { csrfToken: string };
  return { token: body.csrfToken, cookie: response.headers.get("set-cookie")!.split(";", 1)[0] };
}

describe("GFS-139 orders dashboard API", () => {
  it("exposes a read-only reconciliation tab without a sequence-start action", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/orders", { headers: auth }), environment(new OrdersDb()));
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('data-tab="reconcile"');
    expect(html).toContain("read-only overlapping counts");
    expect(html).toContain("no bank re-verification, writes, or messages");
    expect(html).toContain("tab==='reconcile'&&!new URLSearchParams(location.search).has('archived')");
    expect(html).toContain("Reconciliation: '+esc(r.paymentClass)+' · COD consent: '");
    expect(html).toContain("reconciliationExportButton.hidden=true");
    expect(html).not.toContain("Start confirmation sequence");
  });

  it("returns 503 when the order database binding is unavailable", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/api/orders", { headers: auth }), environment());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "ORDER_ADMIN_UNAVAILABLE" });
  });

  it("returns queue counts, total, server pagination, and stable newest ordering", async () => {
    const db = new OrdersDb();
    const response = await app.fetch(new Request("https://admin.example.test/api/orders?tab=verify&page=2&pageSize=25&q=03001234567&date=2026-10-16&paymentStatus=REVIEW&archived=all", { headers: auth }), environment(db));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("private, no-store");
    const body = await response.json() as { counts: Record<string, number>; reconciliationCounts: Record<string, unknown> | null; total: number; pagination: Record<string, number>; orders: Array<Record<string, unknown>> };
    expect(body.counts).toEqual({ all: 58, verify: 7, confirmed: 19, fulfillment: 14, reconcile: 58, noMethod: 0, paymentChoicePending: 0, paymentNotSent: 0, deliveryFailed: 0, unpaidAfterDelivery: 0 });
    expect(body.reconciliationCounts).toBeNull();
    expect(body.total).toBe(58);
    expect(body.pagination).toEqual({ page: 2, pageSize: 25, totalPages: 3 });
    expect(body.orders[0]).toMatchObject({ id: "synthetic-order-newest", itemSummary: "Synthetic seed packs x 5", receiptCount: 1, reconciliation: { paymentClass: "PAYMENT_REVIEW", codConsent: "NOT_COD", sequenceDisposition: "RESOLVED_NO_SEND", dispatchDisposition: "BLOCKED_PAYMENT_REVIEW" } });
    const listCall = db.calls.find((call) => call.sql.startsWith("SELECT o.id") && call.sql.includes("LIMIT ? OFFSET ?"));
    expect(listCall?.sql).toContain("ORDER BY o.created_at DESC,o.id DESC");
    expect(listCall?.args.slice(-2)).toEqual([25, 25]);
    expect(listCall?.args).toContain("%923001234567%");
    expect(listCall?.args).toContain("%+923001234567%");
    expect(listCall?.sql).not.toContain("substr(o.created_at");
    expect(listCall?.args).toContain("2026-10-16T00:00:00.000Z");
    expect(listCall?.args).toContain("2026-10-17T00:00:00.000Z");
  });

  it("shows an all-history read-only reconciliation snapshot with active intent counts", async () => {
    const db = new OrdersDb();
    const response = await app.fetch(new Request("https://admin.example.test/api/orders?tab=reconcile", { headers: auth }), environment(db));
    expect(response.status).toBe(200);
    const body = await response.json() as { reconciliationCounts: Record<string, unknown>; countsAsOf: string; orders: Array<Record<string, unknown>> };
    expect(body.reconciliationCounts).toMatchObject({ activeIntent: 2, intentSchemaAvailable: true });
    expect(Number.isFinite(Date.parse(body.countsAsOf))).toBe(true);
    expect(body.orders[0].reconciliation).toBeDefined();
    const listCall = db.calls.find((call) => call.sql.startsWith("SELECT o.id") && call.sql.includes("LIMIT ? OFFSET ?"));
    expect(listCall?.sql).not.toContain("o.archived_at IS NULL");
    expect(db.batches).toBe(0);
    expect(db.calls.every((call) => !/\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(call.sql))).toBe(true);
  });

  it("denies CSV export from the reconciliation worklist before reading order rows", async () => {
    const db = new OrdersDb();
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/export?tab=reconcile", { headers: auth }), environment(db));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "RECONCILIATION_EXPORT_DISABLED" });
    expect(db.calls).toHaveLength(0);
  });

  it("marks intent schema as unavailable without fabricating a zero count when migration 0050 is absent", async () => {
    const db = new OrdersDb();
    db.failIntentTable = true;
    const response = await app.fetch(new Request("https://admin.example.test/api/orders?tab=reconcile", { headers: auth }), environment(db));
    expect(response.status).toBe(200);
    const body = await response.json() as { reconciliationCounts: Record<string, unknown>; orders: Array<Record<string, unknown>> };
    expect(body.reconciliationCounts).toMatchObject({ activeIntent: null, intentSchemaAvailable: false });
    expect(body.orders[0].reconciliation).toMatchObject({ sequenceDisposition: "INTENT_SCHEMA_NOT_DEPLOYED" });
    expect(db.batches).toBe(0);
  });

  it("returns a bounded no-change response for an authenticated sync cursor", async () => {
    const db = new OrdersDb();
    db.syncCursor = true;
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/changes?sinceUpdatedAt=2026-10-16T12:30:00.000Z&sinceId=synthetic-order-newest", { headers: auth }), environment(db));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: [], removedIds: [], requiresFullReload: false, syncCursor: { updatedAt: syntheticOrder.updated_at, id: syntheticOrder.id } });
    const changeProbe = db.calls.find((call) => call.sql.startsWith("SELECT id,MAX(updated_at) AS updated_at"));
    expect(changeProbe?.sql).toContain("FROM payments");
    expect(changeProbe?.sql).toContain("FROM cod_order_details");
    expect(changeProbe?.sql).toContain("FROM outbound_messages");
    expect(changeProbe?.sql).toContain("FROM outbox_jobs");
  });

  it("returns changed rows when a payment or delivery-side record advances the cursor", async () => {
    const db = new OrdersDb();
    db.syncCursor = true;
    db.changedRows = [{ id: syntheticOrder.id, updated_at: "2026-10-16T12:31:00.000Z" }];
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/changes?sinceUpdatedAt=2026-10-16T12:30:00.000Z&sinceId=synthetic-order-newest", { headers: auth }), environment(db));
    expect(response.status).toBe(200);
    const body = await response.json() as { changed: Array<Record<string, unknown>>; removedIds: string[]; requiresFullReload: boolean; syncCursor: Record<string, string> };
    expect(body.changed).toHaveLength(1);
    expect(body.removedIds).toEqual([]);
    expect(body.requiresFullReload).toBe(true);
    expect(body.syncCursor).toEqual({ updatedAt: "2026-10-16T12:31:00.000Z", id: syntheticOrder.id });
  });

  it("rejects incomplete sync cursors before querying order rows", async () => {
    const db = new OrdersDb();
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/changes?sinceUpdatedAt=2026-10-16T12:30:00.000Z", { headers: auth }), environment(db));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "ORDER_SYNC_CURSOR_INVALID" });
    expect(db.calls).toHaveLength(0);
  });

  it("returns a JSON error instead of fake counts when D1 rejects the order read", async () => {
    const db = new OrdersDb();
    db.failOrderReads = true;
    const response = await app.fetch(new Request("https://admin.example.test/api/orders", { headers: auth }), environment(db));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "ORDER_ADMIN_QUERY_FAILED", message: "Orders are temporarily unavailable. No counts or records were returned; retry shortly." });
  });

  it("fails closed with JSON503 when D1 rejects authoritative order detail", async () => {
    const db = new OrdersDb();
    db.failOrderDetailReads = true;
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/synthetic-order-newest", { headers: auth }), environment(db));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "ORDER_DETAIL_UNAVAILABLE", message: "D1 is temporarily unavailable. No records or counts were returned; retry after the quota reset." });
  });

  it("accepts only the supported 25, 50, and 100 row page sizes", async () => {
    for (const pageSize of [25, 50, 100]) {
      const response = await app.fetch(new Request(`https://admin.example.test/api/orders?pageSize=${pageSize}`, { headers: auth }), environment(new OrdersDb()));
      expect(response.status).toBe(200);
      expect((await response.json() as { pagination: { pageSize: number } }).pagination.pageSize).toBe(pageSize);
    }
    const invalid = await app.fetch(new Request("https://admin.example.test/api/orders?pageSize=10", { headers: auth }), environment(new OrdersDb()));
    expect(invalid.status).toBe(400);
  });

  it("exports every filtered order once with protected CSV cells and leading-zero contacts", async () => {
    const db = new OrdersDb();
    db.exportRows = Array.from({ length: 101 }, (_, index) => ({
      ...syntheticOrder,
      id: `synthetic-export-${index}`,
      order_number: `FS-EXPORT-${String(index).padStart(3, "0")}`,
      created_at: `2026-10-16T12:${String(index % 60).padStart(2, "0")}:00.000Z`,
      full_name: index === 0 ? "=UNSAFE" : syntheticOrder.full_name,
      contact_number: "03001234567",
      delivery_fee: 250,
      fertilizer_fee: 250,
      pack_quantity: 5,
      items_json: JSON.stringify([{ itemType: "PRODUCT", description: "Free Seeds", quantity: 5, unitPricePkr: 0 }, { itemType: "FERTILIZER", description: "Micro Nutrients", quantity: 1, unitPricePkr: 250 }])
    }));
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/export?tab=verify&paymentStatus=REVIEW&archived=all&q=03001234567&pageSize=100", { headers: auth }), environment(db));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="GFS-Orders-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.csv"$/);
    const csv = await response.text();
    const lines = csv.split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(102);
    expect(lines[0]).toContain("Order Reference/ID");
    expect(lines.join("\n")).toContain("'=UNSAFE");
    expect(lines.join("\n")).toContain("03001234567");
    expect(new Set(lines.slice(1).map((line) => line.match(/FS-EXPORT-[0-9]{3}/)?.[0])).size).toBe(101);
    expect(db.calls.filter((call) => call.sql.includes("o.pack_quantity")).length).toBe(2);
    expect(db.calls.filter((call) => call.sql.includes("o.pack_quantity"))[1].sql).toContain("o.created_at < ?");
  });

  it("adds Tracking Number, Tracking Status and WhatsApp Number after the existing columns, from authoritative records, blank when unknown", async () => {
    const db = new OrdersDb();
    const base = { ...syntheticOrder, contact_number: "03001234567", delivery_fee: 250, fertilizer_fee: 0, pack_quantity: 5, items_json: "[]" };
    db.exportRows = [
      { ...base, id: "o-booked", order_number: "FS-A", state: "DISPATCHED", wa_id: "923009998888", normalized_whatsapp_number: null, whatsapp_number: null },
      { ...base, id: "o-reserved", order_number: "FS-B", state: "PAID", wa_id: null, normalized_whatsapp_number: "923001112222", whatsapp_number: null },
      { ...base, id: "o-none", order_number: "FS-C", state: "NEW", wa_id: null, normalized_whatsapp_number: null, whatsapp_number: "not a number" },
      { ...base, id: "o-injected", order_number: "FS-D", state: "NEW", wa_id: "=cmd|' /C calc'!A0", normalized_whatsapp_number: null, whatsapp_number: null },
    ];
    db.reserved = [{ id: "o-reserved", number: "VPL26122200" }, { id: "o-booked", number: "VPL26122111" }];
    db.booked = [{ id: "o-booked", number: "RGL26122222" }];
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/export?tab=all&archived=all&pageSize=100", { headers: auth }), environment(db));
    const [header, ...lines] = (await response.text()).replace(/^\uFEFF/, "").split("\r\n").filter(Boolean).map((line) => line.slice(1, -1).split('","'));
    expect(header!.slice(0, 7)).toEqual(["Order Reference/ID", "Order Date", "Customer Name", "Full Delivery Address", "Nearby Landmark", "City", "Contact Number"]);
    expect(header!.slice(-3)).toEqual(["Tracking Number", "Tracking Status", "WhatsApp Number"]);
    const byOrder = Object.fromEntries(lines.map((cells) => [cells[0], cells.slice(-3)]));
    expect(byOrder["FS-A"]).toEqual(["RGL26122222", "DISPATCHED", "+923009998888"]);
    expect(byOrder["FS-B"]).toEqual(["VPL26122200", "RESERVED", "+923001112222"]);
    expect(byOrder["FS-C"]).toEqual(["", "", ""]);
    expect(byOrder["FS-D"]![2]).toBe("");
    expect(lines.map((cells) => cells[6])).toEqual(["03001234567", "03001234567", "03001234567", "03001234567"]);
  });

  it("streams a complete export larger than 1 MB, in order, with Urdu text intact and every row once", async () => {
    const db = new OrdersDb();
    const address = "مکان نمبر ۱۲، گلی نمبر ۵، ".repeat(8);
    db.exportRows = Array.from({ length: 2500 }, (_, index) => ({
      ...syntheticOrder, id: `big-${index}`, order_number: `FS-BIG-${String(index).padStart(5, "0")}`,
      created_at: new Date(Date.UTC(2026, 11, 1) - index * 1000).toISOString(), full_name: "خریدار " + index, delivery_address: address,
      contact_number: "03001234567", delivery_fee: 250, fertilizer_fee: 0, pack_quantity: 5, items_json: "[]", wa_id: "923001234567",
    }));
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/export?tab=all&archived=all", { headers: auth }), environment(db));
    expect(response.status).toBe(200);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1_000_000);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    const lines = text.split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(2501);
    expect(new Set(lines.slice(1).map((line) => line.match(/FS-BIG-\d{5}/)?.[0])).size).toBe(2500);
    expect(text).toContain("مکان نمبر ۱۲");
    expect(text).toContain("خریدار 2499");
  });

  it("the Download button saves the server's descriptive filename as a real file download", async () => {
    const page = await (await app.fetch(new Request("https://admin.example.test/orders", { headers: auth }), environment(new OrdersDb()))).text();
    const source = /async function downloadExport\(\)\{[^\n]*\}/.exec(page)?.[0];
    expect(source).toBeTruthy();
    const scripts = [...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map((match) => match[1]!).filter((body) => body.includes("downloadExport"));
    expect(scripts).toHaveLength(1);
    expect(() => new Function(scripts[0]!)).not.toThrow();
    const saved: Array<{ download: string; href: string; clicked: boolean }> = [];
    const document = {
      querySelector: () => ({ disabled: false }),
      createElement: () => { const link = { download: "", href: "", clicked: false, click() { this.clicked = true; saved.push(this); }, remove() {} }; return link; },
      body: { append() {} },
    };
    const run = (disposition: string | null) => new Function("params", "fetch", "document", "URL", "listStatus", "setTimeout", `${source}; return downloadExport;`)(
      () => new URLSearchParams("tab=all"),
      async () => ({ ok: true, blob: async () => ({}), headers: { get: () => disposition } }),
      document, { createObjectURL: () => "blob:synthetic", revokeObjectURL() {} }, {}, () => 0,
    ) as () => Promise<void>;
    await run('attachment; filename="GFS-Orders-2026-12-22_14-05-09.csv"')();
    await run(null)();
    expect(saved.map((entry) => entry.download)).toEqual(["GFS-Orders-2026-12-22_14-05-09.csv", expect.stringMatching(/^GFS-Orders-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.csv$/)]);
    expect(saved.every((entry) => entry.clicked && entry.href === "blob:synthetic")).toBe(true);
  });

  it("does not expose the export to an unauthenticated request", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/export"), environment(new OrdersDb()));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "ADMIN_ACCESS_REQUIRED" });
  });

  it("returns complete delivery, payment, item, and private receipt detail", async () => {
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/synthetic-order-newest", { headers: auth }), environment(new OrdersDb()));
    expect(response.status).toBe(200);
    const body = await response.json() as { order: Record<string, unknown>; items: Array<Record<string, unknown>>; receipts: Array<Record<string, unknown>> };
    expect(body.order).toMatchObject({ deliveryAddress: "Synthetic delivery address", landmark: "Synthetic landmark", city: "Synthetic City", province: "Synthetic Province", contactNumber: "03001234567", waId: "923001234567", whatsappUsername: "synthetic-profile", lastInboundAt: "2026-10-16T12:01:00.000Z", expectedAmountPkr: 300, paymentSubmittedAt: "2026-10-16T12:20:00.000Z", fulfillmentStatus: "NOT_READY" });
    expect(body.items[0]).toMatchObject({ description: "Synthetic seed packs", quantity: 5, lineTotalPkr: 0 });
    expect(body.receipts[0]).toMatchObject({ mimeType: "image/png", previewUrl: "/api/orders/synthetic-order-newest/receipts/synthetic-receipt/preview" });
    expect(JSON.stringify(body)).not.toContain("r2_object_key");
  });

  it("blocks approval without a receipt or with a non-positive expected amount", async () => {
    const db = new OrdersDb();
    const session = await csrf(db);
    const approve = () => app.fetch(new Request("https://admin.example.test/api/payments/synthetic-payment/approve", { method: "POST", headers: { ...auth, origin: "https://admin.example.test", cookie: session.cookie, "x-csrf-token": session.token, "content-type": "application/json" }, body: JSON.stringify({ orderId: "synthetic-order-newest", confirmation: "FS-261016-990001" }) }), environment(db));
    db.approvalRow = { review_state: "REVIEW", method:"JAZZCASH", expected_amount: 300, approved_amount: null, customer_transaction_reference:"SYNTHETIC-REF-001", order_id: "synthetic-order-newest", order_number: "FS-261016-990001", state: "PAYMENT_REVIEW", archived_at: null, total_payable:300, customer_id: "synthetic-customer", receipt_count: 0,qr_sha256:"a".repeat(64),payment_method_verified:1 };
    const missingReceipt = await approve();
    expect(missingReceipt.status).toBe(409);
    expect(await missingReceipt.json()).toMatchObject({ error: "PAYMENT_RECEIPT_REQUIRED",message:"A receipt associated with this order and payment is required before settlement review." });
    db.approvalRow = { ...db.approvalRow, expected_amount: 0, receipt_count: 1 };
    const zeroAmount = await approve();
    expect(zeroAmount.status).toBe(409);
    expect(await zeroAmount.json()).toMatchObject({ error: "PAYMENT_AMOUNT_MISMATCH" });
    db.approvalRow = { ...db.approvalRow, expected_amount: 300, receipt_count: 1 };
    const missingSettlementEvidence = await approve();
    expect(missingSettlementEvidence.status).toBe(409);
    expect(await missingSettlementEvidence.json()).toMatchObject({ error: "SETTLEMENT_EVIDENCE_REQUIRED" });
    expect(db.batches).toBe(0);
  });
});
