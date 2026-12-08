// Owner-confirmed test order: audited classification, history kept, excluded from genuine queues.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";
import { d1Changes } from "./helpers/d1-changes";

type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[] }>; run: () => Promise<{ meta: { changes: number } }> };

function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...(args as never[]))) } })
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: Statement[]) => { const results = []; for (const item of statements) results.push(await item.run()); return results; }
  };
  const order = (id: string, number: string) => sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES(?,?,'c','SYNTHETIC',1,0,250,250,'PACKING','PAID','2026-10-19T00:00:00.000Z','2026-10-19T00:00:00.000Z')").run(id, number);
  sqlite.exec("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES('c','Synthetic Customer','1 Synthetic Street','Synthetic Park','Synthetic City','03000000000','+920000000000','synthetic','2026-10-19T00:00:00.000Z','2026-10-19T00:00:00.000Z')");
  order("test", "FS-261019-000001");
  order("genuine", "FS-261019-000002");
  return { sqlite, db };
}

const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
const origin = "https://admin.example.test";

async function classify(db: unknown, id: string, confirmation: string) {
  const env = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
  const csrf = await app.fetch(new Request(`${origin}/api/csrf`, { headers: auth }), env);
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  const cookie = csrf.headers.get("set-cookie")!.split(";", 1)[0];
  const response = await app.fetch(new Request(`${origin}/api/orders/${id}/classify-test`, { method: "POST", headers: { ...auth, origin, cookie, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ confirmation }) }), env);
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

describe("owner-confirmed test order classification", () => {
  it("holds the order once, with one audit and no financial change", async () => {
    const { sqlite, db } = database();
    expect((await classify(db, "test", "CLASSIFY FS-261019-000001 AS TEST")).body).toEqual({ ok: true });
    expect((await classify(db, "test", "CLASSIFY FS-261019-000001 AS TEST")).body).toEqual({ ok: true, alreadyClassified: true });
    expect(sqlite.prepare("SELECT test_order,financial_fulfillment_hold AS hold,state,payment_status,total_payable FROM orders WHERE id='test'").get())
      .toEqual({ test_order: 1, hold: 1, state: "PACKING", payment_status: "PAID", total_payable: 250 });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='ORDER_CLASSIFIED_TEST'").get()).toEqual({ n: 1 });
    expect(() => sqlite.prepare("UPDATE orders SET state='DISPATCHED' WHERE id='test'").run()).toThrow(/HOLD/);
    expect(() => sqlite.prepare("DELETE FROM orders WHERE id='test'").run()).toThrow(/HOLD/);
  });

  it("refuses other orders and a missing confirmation", async () => {
    const { sqlite, db } = database();
    expect((await classify(db, "genuine", "CLASSIFY FS-261019-000002 AS TEST")).status).toBe(409);
    expect((await classify(db, "test", "yes")).status).toBe(400);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM orders WHERE test_order=1").get()).toEqual({ n: 0 });
  });

  it("leaves it under All Orders only", async () => {
    const { db } = database();
    await classify(db, "test", "CLASSIFY FS-261019-000001 AS TEST");
    const response = await app.fetch(new Request(`${origin}/api/orders?tab=fulfillment`, { headers: auth }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
    const body = await response.json() as { orders: Array<{ orderNumber: string }>; counts: Record<string, number> };
    expect(response.status).toBe(200);
    expect(body.orders.map((item) => item.orderNumber)).toEqual(["FS-261019-000002"]);
    expect(body.counts).toMatchObject({ all: 2, fulfillment: 1, confirmed: 1 });
  });
});

describe("classification button", () => {
  it("is offered on the confirmed order until it is classified", async () => {
    const { db } = database();
    const env = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
    const get = async (path: string) => app.fetch(new Request(`${origin}${path}`, { headers: auth }), env);
    expect(await (await get("/orders")).text()).toContain("order.classifiedTest||order.orderNumber!=='FS-261019-000001'");
    const flag = async () => ((await (await get("/api/orders/test")).json()) as { order: { classifiedTest: boolean } }).order.classifiedTest;
    expect(await flag()).toBe(false);
    await classify(db, "test", "CLASSIFY FS-261019-000001 AS TEST");
    expect(await flag()).toBe(true);
  });
});
