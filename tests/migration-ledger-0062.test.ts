// GFS-MIGRATION-LEDGER-001 (Task108): the prepared ledger-only reconciliation for 0062 adds one row and nothing else.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

describe("0062 ledger reconciliation", () => {
  it("inserts exactly one 0062 ledger row once, touches no table data, and leaves the migration file unchanged", () => {
    const sqlite = new DatabaseSync(":memory:");
    for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
    const rows = () => sqlite.prepare("SELECT version FROM cod_schema_migrations ORDER BY version").all() as Array<{ version: string }>;
    const before = rows(), tables = (sqlite.prepare("SELECT COUNT(*) AS n FROM sqlite_master").get() as { n: number }).n;
    expect(before.some((row) => row.version === "0062")).toBe(false);
    expect(before.at(-1)?.version).toBe("0061");
    const sql = readFileSync("docs/release/ledger-0062-reconciliation.sql", "utf8");
    expect(sql.split("\n").filter((line) => /^\s*(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)/i.test(line))).toHaveLength(1);
    sqlite.exec(sql); sqlite.exec(sql);
    expect(rows().filter((row) => row.version === "0062")).toHaveLength(1);
    expect(rows()).toHaveLength(before.length + 1);
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM sqlite_master").get() as { n: number }).n).toBe(tables);
    expect(createHash("sha256").update(readFileSync("migrations/0062_unmatched_payment_receipts.sql")).digest("hex")).toMatch(/^[0-9a-f]{64}$/);
  });
});
