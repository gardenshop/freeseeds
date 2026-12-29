// Task135: hot-path statements must use indexes (GFS-TASK126 / GFS-DATABASE-PERFORMANCE-001). Plans are checked
// against the full migrated schema; the SQL is taken from the source so a regression in the code fails here.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

const sqlite = new DatabaseSync(":memory:");
for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));

const plan = (sql: string) => (sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...Array.from({ length: (sql.match(/\?/g) ?? []).length }, () => "x")) as Array<{ detail: string }>).map((row) => row.detail);
const source = (file: string) => readFileSync(file, "utf8");

describe("Task135 D1 hot query plans", () => {
  it("automatic COD conversion checks payment history through the audit index, never a scan", () => {
    const text = source("apps/api/src/order-intent-fallback.ts");
    const start = text.indexOf("INSERT INTO ${tables.conversions}");
    const sql = text.slice(text.indexOf("SELECT", start), text.indexOf("`)", start)).replace("${tables.authorizations}", "order_intent_cod_fallback_authorizations");
    const details = plan(sql);
    expect(details.some((d) => /SCAN (h|audit_log)\b/.test(d))).toBe(false);
    expect(details.some((d) => d.includes("SEARCH h USING INDEX audit_log_entity_created_idx"))).toBe(true);
  });

  it("COD confirmation guards (intent and legacy) use the audit index", () => {
    const text = source("apps/api/src/index.ts");
    const guards = [...text.matchAll(/"(AND NOT EXISTS\(SELECT 1 FROM audit_log h WHERE [^"]+)"/g)].map((match) => match[1]);
    expect(guards).toHaveLength(2);
    for (const guard of guards) {
      expect(guard).toContain("h.entity_type IN ('ORDER','PAYMENT')");
      const details = plan(`SELECT 1 FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? ${guard}`);
      expect(details.some((d) => /SCAN h\b/.test(d))).toBe(false);
      expect(details.some((d) => d.includes("SEARCH h USING INDEX audit_log_entity_created_idx"))).toBe(true);
    }
  });

  it("every audit action these guards read is written as ORDER or PAYMENT", () => {
    const api = source("apps/api/src/index.ts"), intent = source("apps/api/src/order-intent.ts"), admin = source("apps/admin/src/index.ts"), flow = source("packages/core/src/payment-flow.ts");
    expect(api).toMatch(/"RECEIPT_SUBMITTED","CUSTOMER","PAYMENT"/);
    expect(admin).toMatch(/"PAYMENT_APPROVED","ADMIN",c\.env\.ADMIN_EMAIL,"PAYMENT"/);
    expect(intent).toMatch(/"ORDER_INTENT_CANCELLED"/);
    expect(intent).toMatch(/'CUSTOMER','ORDER',orders\.id/);
    expect(flow).toMatch(/entity_type='ORDER'[^`]*PAYMENT_METHOD_SELECTED/);
  });

  it("fulfillment enqueue is driven by the small tracking table, not by every order", () => {
    const text = source("apps/api/src/order-fulfillment.ts");
    const start = text.indexOf("SELECT t.order_id,t.allocated_at");
    const sql = text.slice(start, text.indexOf("`)", start))
      .replace(/\$\{PUBLIC_ARTICLE_SQL\("t"\)\}/, "t.prefix||t.month||printf('%04d',t.sequence)")
      .replace(/NOT \$\{historicallyConfirmedSql\("o\.id"\)\}/, "NOT EXISTS(SELECT 1 FROM audit_log hist WHERE hist.entity_type='ORDER' AND hist.entity_id=o.id AND hist.action IN ('PAYMENT_HISTORICAL_OWNER_CONFIRMED','ORDER_HISTORICAL_OWNER_CONFIRMED'))");
    expect(sql).not.toContain("${");
    const details = plan(sql);
    expect(details[0]).toMatch(/^(SCAN|SEARCH) t\b/);
    expect(details.some((d) => d.includes("SEARCH o USING INDEX sqlite_autoindex_orders_1"))).toBe(true);
    expect(details.some((d) => /SCAN (o|hist)\b/.test(d))).toBe(false);
  });
});
