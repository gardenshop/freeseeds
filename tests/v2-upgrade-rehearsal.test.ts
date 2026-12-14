// Rehearses upgrading the production schema (0053) to V2: existing objects must survive unchanged,
// so a V1 Worker rollback keeps working and no stored order or payment is rewritten.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain script without type declarations
import { sameDefinition } from "../scripts/gfs-recovery-rehearsal.mjs";

const migrations = readdirSync("migrations").filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort();
const production = migrations.filter((name) => name.slice(0, 4) <= "0053");
const additions = migrations.filter((name) => name.slice(0, 4) > "0053");
const sqlOf = (name: string) => readFileSync(`migrations/${name}`, "utf8");
const objects = (db: DatabaseSync) => db.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all() as Array<{ type: string; name: string; sql: string | null }>;

describe("V2 upgrade rehearsal from the production schema", () => {
  it("only adds objects, can be re-applied and keeps the database sound", () => {
    const db = new DatabaseSync(":memory:");
    for (const name of production) db.exec(sqlOf(name));
    const before = objects(db);
    for (const name of additions) db.exec(sqlOf(name));
    const after = objects(db);
    for (const object of before) expect(sameDefinition(object.name, object.sql, after.find((item) => item.type === object.type && item.name === object.name)?.sql), object.name).toBe(true);
    expect(after.length).toBeGreaterThan(before.length);
    for (const name of additions) db.exec(sqlOf(name));
    expect(objects(db)).toEqual(after);
    expect(db.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("never alters, updates, deletes or drops existing data", () => {
    for (const name of additions) {
      // 0060, 0071 and 0074 drop and recreate only the settlement guards; the first test proves what changed in them.
      const statements = sqlOf(name).replace(/--.*$/gm, "").replace(/^00(?:60|7[124])_/.test(name) ? /^DROP TRIGGER IF EXISTS (?:cod_\w+|historical_rcv_settlement)_guard;\r?$/gm : /(?!)/g, "");
      expect(statements, name).not.toMatch(/^\s*(ALTER|DROP|UPDATE|DELETE|REPLACE)\b(?![^;]*\bBEGIN\b)/im);
      for (const insert of statements.matchAll(/^\s*INSERT[^(]*?INTO\s+(\w+)/gim)) expect(insert[1], name).toBe("cod_schema_migrations");
    }
  });
});
