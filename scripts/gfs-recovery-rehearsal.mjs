// Isolated recovery rehearsal: decrypted D1 export -> in-memory SQLite -> V2 migrations.
// Prints counts and totals only. Writes no file, contacts nothing, restores over nothing.
//   node scripts/gfs-recovery-rehearsal.mjs <vault-dir> <name.gfsenc> <expected-sha256>
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const PRODUCTION_SCHEMA = "0053";
const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

const all = (db, sql) => db.prepare(sql).all();
const one = (db, sql) => db.prepare(sql).get();
const objects = (db) => all(db, "SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name");

function totals(db) {
  return {
    orders: one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(total_payable),0) AS pkr FROM orders"),
    ordersByPaymentStatus: all(db, "SELECT payment_status AS status, COUNT(*) AS n, SUM(total_payable) AS pkr FROM orders GROUP BY 1 ORDER BY 1"),
    payments: one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(expected_amount),0) AS expected, COALESCE(SUM(approved_amount),0) AS approved FROM payments"),
    receipts: one(db, "SELECT COUNT(*) AS n FROM payment_receipts"),
    customers: one(db, "SELECT COUNT(*) AS n FROM customers"),
    auditRows: one(db, "SELECT COUNT(*) AS n FROM audit_log")
  };
}

function soundness(db) {
  return {
    integrity: one(db, "PRAGMA integrity_check").integrity_check,
    foreignKeyViolations: all(db, "PRAGMA foreign_key_check").length
  };
}

function uniqueOrderNumberEnforced(db) {
  if (!one(db, "SELECT 1 AS x FROM orders LIMIT 1")) return null;
  db.exec("SAVEPOINT probe");
  try {
    db.exec("INSERT INTO orders SELECT * FROM orders LIMIT 1");
    return false;
  } catch {
    return true;
  } finally {
    db.exec("ROLLBACK TO probe; RELEASE probe");
  }
}

// 0060 has to replace these six settlement guards: an aborting trigger cannot be relaxed by adding another one.
const WIDENED_GUARDS = new Set(["cod_order_payment_status_guard", "cod_payment_approval_guard", "cod_status_transition_guard", "cod_paid_status_guard", "cod_order_transition_guard", "cod_order_paid_guard"]);
const flat = (sql) => String(sql).replace(/\s+/g, " ").trim();

/** True when an object is unchanged, or is a listed guard whose only change is an evidenced settlement case. */
export function sameDefinition(name, before, after) {
  if (before === after) return true;
  if (!WIDENED_GUARDS.has(name)) return false;
  // 0071 adds one branch, just before BEGIN, for a row in the historical RCV settlement ledger.
  const withoutLedgerCase = flat(after).replace(/ AND NOT (?:\(OLD\.(?:state|review_state|status) IN \((?:(?! AND NOT ).)*?historical_rcv_settlements(?:(?!BEGIN).)*?\)|EXISTS\(SELECT 1 FROM historical_rcv_settlements(?:(?!BEGIN).)*?\))(?= ?BEGIN)/i, "");
  const withoutNetCase = withoutLedgerCase.replace(/\((mo\.mo_amount_pkr=\w+\.quoted_total_pkr) OR EXISTS\(SELECT 1 FROM cod_mo_settlements s WHERE [^()]*\)\)/gi, "$1");
  return withoutNetCase !== flat(after) && withoutNetCase === flat(before);
}

/** Loads a SQL export, applies every migration after the production schema and reports aggregates only. */
export function rehearseRecovery(sql, migrationsDir = MIGRATIONS) {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  try {
    db.exec(sql);
    const before = { ...soundness(db), totals: totals(db), uniqueOrderNumberEnforced: uniqueOrderNumberEnforced(db) };
    const existing = objects(db);
    const additions = readdirSync(migrationsDir).filter((name) => /^\d{4}_.*\.sql$/.test(name) && name.slice(0, 4) > PRODUCTION_SCHEMA).sort();
    for (const name of additions) db.exec(readFileSync(join(migrationsDir, name), "utf8"));
    const upgraded = new Map(objects(db).map((object) => [`${object.type}:${object.name}`, object.sql]));
    const after = { ...soundness(db), totals: totals(db) };
    const result = {
      before,
      after,
      migrationsApplied: additions.map((name) => name.slice(0, 4)),
      existingObjectsUnchanged: existing.every((object) => sameDefinition(object.name, object.sql, upgraded.get(`${object.type}:${object.name}`))),
      totalsUnchanged: JSON.stringify(before.totals) === JSON.stringify(after.totals)
    };
    result.pass = before.integrity === "ok" && after.integrity === "ok"
      && after.foreignKeyViolations === before.foreignKeyViolations && before.foreignKeyViolations === 0
      && before.uniqueOrderNumberEnforced !== false && result.existingObjectsUnchanged && result.totalsUnchanged;
    return result;
  } finally {
    db.close();
  }
}

async function main([vaultDir, name, expectedSha256]) {
  if (!vaultDir || !name || basename(name) !== name || !/^[a-f0-9]{64}$/.test(expectedSha256 ?? "")) {
    throw new Error("USAGE: <absolute-vault-dir> <name.gfsenc> <expected-sha256>");
  }
  const { assertVault, assertVaultFile, decryptBuffer } = await import("./gfs-d1-encrypted-vault.mjs");
  const { path } = await assertVault(vaultDir);
  const file = join(path, name);
  await assertVaultFile(file);
  const container = readFileSync(file);
  if (createHash("sha256").update(container).digest("hex") !== expectedSha256) throw new Error("BACKUP_HASH_MISMATCH");
  const plaintext = decryptBuffer(container);
  try {
    const result = rehearseRecovery(plaintext.toString("utf8"));
    console.log(JSON.stringify(result, null, 1));
    console.log(`RECOVERY_REHEARSAL=${result.pass ? "PASS" : "FAIL"}; sha256=${expectedSha256}; plaintext_files=0`);
    if (!result.pass) process.exitCode = 1;
  } finally {
    plaintext.fill(0);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    // SQLite messages can quote row values, so only fixed codes are printed.
    const reason = /^(USAGE:[\w <>.-]+|[A-Z0-9_]{1,64})$/.test(error?.message ?? "") ? error.message : "UNCLASSIFIED";
    console.error(`RECOVERY_REHEARSAL=FAIL; reason=${reason}`);
    process.exitCode = 1;
  });
}
