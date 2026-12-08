import { d1Changes } from "./helpers/d1-changes.js";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";

const auth = { "cf-access-authenticated-user-email": "admin@example.test" };

/** D1 reports changes that include trigger writes, so one order update can report more than 1. */
function database(order: { state: string; held?: boolean }, reportedExtraChanges: number) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE cod_schema_migrations(version TEXT); INSERT INTO cod_schema_migrations VALUES('0053');
    CREATE TABLE orders(id TEXT PRIMARY KEY,order_number TEXT,state TEXT,payment_status TEXT,financial_fulfillment_hold INTEGER,cancelled_at TEXT,cancelled_by TEXT,cancellation_reason TEXT,archived_at TEXT,archived_by TEXT,archive_reason TEXT,updated_at TEXT);
    CREATE TABLE payment_receipts(order_id TEXT);
    CREATE TABLE payments(order_id TEXT,review_state TEXT,approved_at TEXT,approved_amount INTEGER);
    CREATE TABLE audit_log(id TEXT PRIMARY KEY,action TEXT,actor_type TEXT,actor_id TEXT,entity_type TEXT,entity_id TEXT,correlation_id TEXT,metadata_json TEXT,created_at TEXT);`);
  sqlite.prepare("INSERT INTO orders(id,order_number,state,payment_status,financial_fulfillment_hold) VALUES('o','FS-SYNTHETIC',?,'PENDING',?)").run(order.state, order.held ? 1 : 0);
  const prepare = (sql: string, args: unknown[] = []): unknown => ({
    bind: (...next: unknown[]) => prepare(sql, next),
    first: async () => sqlite.prepare(sql).get(...args as SQLInputValue[]) ?? null,
    run: async () => {
      const changes = d1Changes(sqlite, () => sqlite.prepare(sql).run(...args as SQLInputValue[]));
      return { meta: { changes: changes ? changes + reportedExtraChanges : 0 } };
    },
  });
  const db = {
    prepare,
    batch: async (statements: Array<{ run(): Promise<unknown> }>) => {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  };
  return { sqlite, env: { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never };
}

async function cancel(env: never) {
  const csrf = await app.fetch(new Request("https://admin.example.test/api/csrf", { headers: auth }), env);
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  return app.fetch(new Request("https://admin.example.test/api/orders/o/cancel", {
    method: "POST",
    headers: { ...auth, "content-type": "application/json", "x-csrf-token": csrfToken, cookie: csrf.headers.get("set-cookie")!.split(";", 1)[0], origin: "https://admin.example.test" },
    body: JSON.stringify({ confirmation: "FS-SYNTHETIC", reason: "Synthetic cancellation reason" }),
  }), env);
}

const audits = (sqlite: DatabaseSync) => Number((sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n);

describe("Admin cancellation reports what was committed", () => {
  it.each([["ordinary", false], ["held test", true]])("reports success for an %s order when cascaded writes inflate the change count", async (_name, held) => {
    const { sqlite, env } = database({ state: "PAYMENT_PENDING", held }, 2);
    expect((await cancel(env)).status).toBe(200);
    expect(sqlite.prepare("SELECT state FROM orders").get()).toEqual({ state: "CANCELLED" });
    expect(audits(sqlite)).toBe(1);
    expect((await cancel(env)).status).toBe(409);
    expect(audits(sqlite)).toBe(1);
  });

  it("still refuses an ineligible order and writes no audit", async () => {
    const { sqlite, env } = database({ state: "DISPATCHED" }, 2);
    expect((await cancel(env)).status).toBe(409);
    expect(audits(sqlite)).toBe(0);
  });
});
