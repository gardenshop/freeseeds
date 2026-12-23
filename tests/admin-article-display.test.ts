// Task131: the allocated VPL/RGL article is shown in the Admin Orders list and detail and is searchable (synthetic data only).
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";

type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[] }>; run: () => Promise<{ meta: { changes: number } }> };

function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } })
  });
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: async (items: Statement[]) => Promise.all(items.map((item) => item.run())) } };
}

const now = "2026-12-23T14:00:00.000Z";
function seedOrder(sqlite: DatabaseSync, id: string, state: string, payment: string, article?: { prefix: string; month: string; sequence: number }) {
  sqlite.prepare("INSERT INTO customers(id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(`c-${id}`, `92000000${id.slice(-4).padStart(4, "0")}`, "Synthetic Customer", "1 Synthetic Street", "Synthetic Landmark", "Synthetic City", "03000000000", `92000000${id.slice(-4).padStart(4, "0")}`, `hash-${id}`, now, now);
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES(?,?,?,'SYNTHETIC',1,0,250,250,?,?,?,?)")
    .run(id, `FS-TEST-${id.toUpperCase()}`, `c-${id}`, state, payment, now, now);
  if (article) sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,?,?,?,?,'SYSTEM:TEST',?)")
    .run(id, `${article.prefix}${article.month}${String(article.sequence).padStart(4, "0")}`, article.prefix, article.month, article.sequence, now);
}

const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
const call = (db: unknown, path: string) => app.fetch(new Request(`https://admin.example.test${path}`, { headers: auth }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
type Listed = { total: number; orders: Array<{ id: string; orderNumber: string; assignedArticle: string | null; articleQuarantined: boolean | null; trackingNumber: string | null }> };

describe("Task131 Admin article display and search", () => {
  function fixture() {
    const { sqlite, db } = database();
    seedOrder(sqlite, "o1001", "COD_PENDING", "COD_PENDING", { prefix: "VPL", month: "2612", sequence: 1101 });
    seedOrder(sqlite, "o1002", "PAID", "PAID", { prefix: "RGL", month: "2611", sequence: 1005 });
    seedOrder(sqlite, "o1003", "COD_PENDING", "COD_PENDING", { prefix: "VPL", month: "2612", sequence: 16 });
    seedOrder(sqlite, "o1004", "DETAILS_COMPLETED", "PENDING");
    return { sqlite, db };
  }

  it("lists each order's own allocated article without presenting it as postal tracking", async () => {
    const { db } = fixture();
    const response = await call(db, "/api/orders?archived=active&pageSize=25&tab=all&page=1");
    expect(response.status).toBe(200);
    const body = await response.json() as Listed;
    const byId = new Map(body.orders.map((order) => [order.id, order]));
    expect(byId.get("o1001")).toMatchObject({ assignedArticle: "VPL26121101", articleQuarantined: false, trackingNumber: null });
    expect(byId.get("o1002")).toMatchObject({ assignedArticle: "RGL26111005", articleQuarantined: false, trackingNumber: null });
    expect(byId.get("o1003")).toMatchObject({ assignedArticle: "VPL26120016", articleQuarantined: true, trackingNumber: null });
    expect(byId.get("o1004")).toMatchObject({ assignedArticle: null, articleQuarantined: null });
    for (const order of body.orders) if (order.assignedArticle) expect(order.assignedArticle).toMatch(/^(VPL|RGL)[0-9]{8}$/);
  });

  it("shows the article in the order detail", async () => {
    const { db } = fixture();
    const response = await call(db, "/api/orders/o1001");
    expect(response.status).toBe(200);
    expect(((await response.json()) as { order: unknown }).order).toMatchObject({ assignedArticle: "VPL26121101", articleQuarantined: false, trackingNumber: null });
  });

  it.each([["VPL26121101", "o1001"], ["rgl26111005", "o1002"], ["VPL 2612 0016", "o1003"]])("finds %s by exact article search", async (query, id) => {
    const { db } = fixture();
    const body = await (await call(db, `/api/orders?archived=active&pageSize=25&tab=all&page=1&q=${encodeURIComponent(query)}`)).json() as Listed;
    expect(body.total).toBe(1);
    expect(body.orders.map((order) => order.id)).toEqual([id]);
  });

  it("returns nothing for an unallocated article and keeps order-number search", async () => {
    const { db } = fixture();
    const missing = await (await call(db, "/api/orders?archived=active&pageSize=25&tab=all&page=1&q=VPL26129999")).json() as Listed;
    expect(missing.total).toBe(0);
    const byNumber = await (await call(db, "/api/orders?archived=active&pageSize=25&tab=all&page=1&q=FS-TEST-O1002")).json() as Listed;
    expect(byNumber.orders.map((order) => order.id)).toEqual(["o1002"]);
  });

  it("auto-refresh delivers a newly allocated article through the change feed", async () => {
    const { sqlite, db } = fixture();
    const later = "2026-12-23T14:05:00.000Z";
    sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES('o1004','VPL26121102','VPL','2612',1102,'SYSTEM:TEST',?)").run(later);
    sqlite.prepare("INSERT INTO outbox_jobs(id,idempotency_key,kind,entity_id,payload_json,status,attempts,available_at,created_at,updated_at) VALUES('j1','order_fulfillment:o1004','ORDER_FULFILLMENT_NOTICE','o1004','{}','PENDING',0,?,?,?)").run(later, later, later);
    const response = await call(db, `/api/orders/changes?archived=active&pageSize=25&tab=all&page=1&sinceUpdatedAt=${encodeURIComponent(now)}&sinceId=o9999`);
    expect(response.status).toBe(200);
    const body = await response.json() as { changed: Listed["orders"] };
    expect(body.changed.map((order) => [order.id, order.assignedArticle])).toEqual([["o1004", "VPL26121102"]]);
  });

  it("uses the unique index for article search and primary-key lookups for display", () => {
    const { sqlite } = fixture();
    const search = sqlite.prepare("EXPLAIN QUERY PLAN SELECT tr.order_id FROM tracking_references tr WHERE tr.prefix=? AND tr.month=? AND tr.sequence=?").all("VPL", "2612", 1101) as Array<{ detail: string }>;
    expect(search.map((row) => row.detail).join(" ")).toMatch(/USING (COVERING )?INDEX/);
    const display = sqlite.prepare("EXPLAIN QUERY PLAN SELECT tr.prefix FROM tracking_references tr WHERE tr.order_id=?").all("o1001") as Array<{ detail: string }>;
    expect(display.map((row) => row.detail).join(" ")).toMatch(/USING (COVERING )?INDEX|PRIMARY KEY/);
  });

  it("renders the article in the list row and as a separate, non-postal detail field", async () => {
    const html = await (await call(database().db, "/orders")).text();
    expect(html).toContain("(order.assignedArticle?' · '+esc(order.assignedArticle):'')");
    expect(html).toContain("Article number");
    expect(html).toContain("(assigned, not a postal booking)");
    expect(html).toContain("(legacy, quarantined)");
    expect(html).toContain("['Province',text(order.province)],['Article number'");
  });
});
