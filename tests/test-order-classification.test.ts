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

  it("classifies the owner-confirmed Task101 test order once, with one audit and a required confirmation", async () => {
    const { sqlite, db } = database();
    sqlite.prepare("UPDATE orders SET order_number='FS-K140-XEXQ-CDBD' WHERE id='genuine'").run();
    expect((await classify(db, "genuine", "CLASSIFY FS-K140-XEXQ-CDBD AS TEST")).body).toEqual({ ok: true });
    expect(sqlite.prepare("SELECT test_order,financial_fulfillment_hold AS hold FROM orders WHERE id='genuine'").get()).toEqual({ test_order: 1, hold: 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='ORDER_CLASSIFIED_TEST'").get()).toEqual({ n: 1 });
    expect((await classify(db, "test", "yes")).status).toBe(400);
  });

  it("classifies a cancelled acceptance checkout without changing its state or money", async () => {
    const { sqlite, db } = database();
    sqlite.prepare("UPDATE orders SET order_number='FS-48JS-C4EH-2Y6W',state='CANCELLED',payment_status='CANCELLED' WHERE id='genuine'").run();
    expect((await classify(db, "genuine", "CLASSIFY FS-48JS-C4EH-2Y6W AS TEST")).body).toEqual({ ok: true });
    expect(sqlite.prepare("SELECT test_order,state,payment_status,total_payable FROM orders WHERE id='genuine'").get())
      .toEqual({ test_order: 1, state: "CANCELLED", payment_status: "CANCELLED", total_payable: 250 });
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
    expect(await (await get("/orders")).text()).toContain('order.classifiedTest||!["FS-261019-000001","FS-K140-XEXQ-CDBD","FS-48JS-C4EH-2Y6W","FS-1A8E-ZHCD-TF17","FS-WA28-WADD-RRQK","FS-QGBN-GZS0-HK89","FS-PKT2-9XZK-QDEF","FS-FQFJ-EJ1W-WVTH","FS-NA5M-GG10-8V1R","FS-ASEW-39BJ-P38F","FS-4YT1-0GG4-BM1R","FS-MK7J-3PWP-BPXN","FS-JS9J-HGEY-9WNM","FS-C5GY-4QT1-Z5TP","FS-D130-MZG5-AW7D","FS-58G3-XP4B-CWZ2","FS-9BHB-1JP9-PRRA","FS-YR3Z-CTJK-7JYW","FS-V6K9-KV6P-G4SS"].includes(order.orderNumber)');
    const flag = async () => ((await (await get("/api/orders/test")).json()) as { order: { classifiedTest: boolean } }).order.classifiedTest;
    expect(await flag()).toBe(false);
    await classify(db, "test", "CLASSIFY FS-261019-000001 AS TEST");
    expect(await flag()).toBe(true);
  });
});

describe("postal article number entry and import", () => {
  const post = async (db: unknown, path: string, body: unknown) => {
    const env = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
    const csrf = await app.fetch(new Request(`${origin}/api/csrf`, { headers: auth }), env);
    const { csrfToken } = await csrf.json() as { csrfToken: string };
    const response = await app.fetch(new Request(`${origin}${path}`, { method: "POST", headers: { ...auth, origin, cookie: csrf.headers.get("set-cookie")!.split(";", 1)[0]!, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify(body) }), env);
    return { status: response.status, body: await response.json() as { error?: string; results?: Array<{ result: string }> } };
  };

  it("refuses GFS references as tracking", async () => {
    const { db } = database();
    for (const trackingNumber of ["GFS-VPL-2612-0001", "FS-261019-000002"]) {
      expect((await post(db, "/api/orders/genuine/tracking", { trackingNumber, confirmation: "FS-261019-000002" })).body.error).toBe("INTERNAL_REFERENCE_NOT_TRACKING");
    }
  });

  it("previews without writing and reports unusable lines", async () => {
    const { sqlite, db } = database();
    const text = ["FS-261019-000002,VPL00000009", "FS-UNKNOWN,VPL00000008", "FS-261019-000001,VPL00000007", "no-article", "FS-X,VPL00000006", "FS-Y,VPL00000006"].join("\n");
    const preview = await post(db, "/api/tracking-import", { text, mode: "preview" });
    expect(preview.body.results!.map((row) => row.result)).toEqual(["FULFILLMENT_EVIDENCE_REQUIRED", "ORDER_NOT_FOUND", "FULFILLMENT_HOLD_INCIDENT_REVIEW_REQUIRED", "LINE_FORMAT", "REPEATED_IN_LIST", "REPEATED_IN_LIST"]);
    expect((await post(db, "/api/tracking-import", { text, mode: "record" })).body.error).toBe("CONFIRMATION_REQUIRED");
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='ORDER_TRACKING_ASSIGNED'").get()).toEqual({ n: 0 });
  });
});

describe("classification button on the held incident order", () => {
  it("is not built by actionButton, which disables every button on that order", async () => {
    const { db } = database();
    const env = { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never;
    const html = await (await app.fetch(new Request(`${origin}/orders`, { headers: auth }), env)).text();
    expect(html).toContain("button.textContent='Classify as test order'");
    expect(html).not.toContain("actionButton('Classify as test order'");
  });
});
