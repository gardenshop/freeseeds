// Task116: the orders change-poll batch is capped at 50 ids so ids plus filter bindings stay within D1's 100 bound parameters.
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
    bind: (...next) => { if (next.length > 100) throw new Error("D1: too many bound parameters (limit 100)"); return statement(sql, next); },
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } })
  });
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: async (items: Statement[]) => Promise.all(items.map((item) => item.run())) } };
}
const auth = { "cf-access-authenticated-user-email": "admin@example.test" };

describe("orders change-poll batch", () => {
  it("returns at most 50 changed orders per poll, reports hasMore, and never exceeds 100 bound parameters", async () => {
    const { sqlite, db } = database();
    sqlite.exec("INSERT OR IGNORE INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES('c','Synthetic Customer','1 Synthetic Street','Synthetic Park','Synthetic City','03000000000','923000000000','h','2026-12-10','2026-12-10')");
    for (let n = 1; n <= 70; n++) {
      sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES(?,?,'c','SYNTHETIC',1,0,250,250,'PAYMENT_PENDING','PENDING','2026-12-10T10:00:00.000Z',?)")
        .run(`o-${String(n).padStart(3, "0")}`, `FS-TEST-SYNC-${n}`, `2026-12-10T11:00:${String(n % 60).padStart(2, "0")}.000Z`);
    }
    const response = await app.fetch(new Request("https://admin.example.test/api/orders/changes?sinceUpdatedAt=2026-12-01T00:00:00.000Z&sinceId=a&tab=all&pageSize=25&q=FS-TEST-SYNC", { headers: auth }), { DB: db, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);
    const body = (await response.json()) as { changed?: unknown[]; hasMore?: boolean; error?: string };
    expect(body.error).toBeUndefined();
    expect(response.status).toBe(200);
    expect(body.hasMore).toBe(true);
    expect((body.changed ?? []).length).toBeLessThanOrEqual(50);
    expect((body.changed ?? []).length).toBeGreaterThan(0);
  });
});
