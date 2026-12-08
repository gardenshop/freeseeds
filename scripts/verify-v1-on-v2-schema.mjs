// Code rollback check: the live V1.1 source, with its own tests, on a database upgraded by every V2 migration.
// Exports the commit to a temporary folder; changes no worktree and contacts nothing.
//   node scripts/verify-v1-on-v2-schema.mjs [commit]
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LIVE_V1_1 = "365003c";
const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ref = process.argv[2] ?? LIVE_V1_1;
const work = mkdtempSync(join(tmpdir(), "gfs-v1-schema-"));
const source = join(work, "source");
const modules = join(source, "node_modules");

// Only these two assumptions of the V1.1 tests are adjusted; each must match exactly once.
const ADJUSTMENTS = [
  // The test counts the V1 release migrations; later files are not part of that release.
  ["tests/release-migration-compat.test.ts",
    "expect(releaseFiles).toHaveLength(5);\n    releaseFiles.forEach(",
    "expect(releaseFiles.filter((name) => name < \"0054\")).toHaveLength(5);\n    releaseFiles.filter((name) => name < \"0054\").forEach("],
  // The test fakes a pre-0055 row by editing it. Such rows predate the append-only guard, so it is lifted
  // for the fixture only and restored before the code under test runs.
  ["tests/guided-lead-only.test.ts",
    "    sqlite.prepare(\"UPDATE audit_log SET metadata_json=json_remove(metadata_json,'$.admission','$.testHold')",
    "    const guard = String(sqlite.prepare(\"SELECT sql FROM sqlite_master WHERE name='financial_audit_append_only_update'\").get()?.sql);\n    sqlite.exec(\"DROP TRIGGER financial_audit_append_only_update\");\n    sqlite.prepare(\"UPDATE audit_log SET metadata_json=json_remove(metadata_json,'$.admission','$.testHold')"],
  ["tests/guided-lead-only.test.ts",
    ".run(held.id);\n    const released = ",
    ".run(held.id);\n    sqlite.exec(guard);\n    const released = "]
];

try {
  execFileSync("git", ["archive", "--prefix=source/", "-o", join(work, "source.tar"), ref], { cwd: repository });
  execFileSync("tar", ["-xf", "source.tar"], { cwd: work });
  // The folder holding the installed dependencies: the parent of the "hono" package.
  symlinkSync(require.resolve("hono").replace(/([\\/]node_modules)[\\/]hono[\\/].*$/, "$1"), modules, "junction");
  const added = readdirSync(join(repository, "migrations")).filter((name) => /^\d{4}_.*\.sql$/.test(name) && name.slice(0, 4) > "0053").sort();
  for (const name of added) copyFileSync(join(repository, "migrations", name), join(source, "migrations", name));
  for (const [file, from, to] of ADJUSTMENTS) {
    const text = readFileSync(join(source, file), "utf8").replaceAll("\r\n", "\n");
    if (text.split(from).length !== 2) throw new Error(`ADJUSTMENT_DOES_NOT_MATCH ${file}`);
    writeFileSync(join(source, file), text.replace(from, () => to));
  }
  const files = (folder) => readdirSync(join(source, folder), { recursive: true }).filter((name) => String(name).endsWith(".ts")).map((name) => join(source, folder, String(name)));
  const rewrites = [...files("apps"), ...files("packages")].filter((file) => /(UPDATE|DELETE\s+FROM)\s+audit_log\b/i.test(readFileSync(file, "utf8")));
  if (rewrites.length) throw new Error(`V1_CODE_REWRITES_AUDIT_ROWS ${rewrites.length}`);
  execFileSync(process.execPath, [join(modules, "vitest", "vitest.mjs"), "run"], { cwd: source, stdio: "inherit" });
  console.log(`V1_ON_V2_SCHEMA=PASS; commit=${ref}; migrations=${added[0].slice(0, 4)}-${added.at(-1).slice(0, 4)}; code_audit_rewrites=0`);
} catch (error) {
  console.error(`V1_ON_V2_SCHEMA=FAIL; ${error?.status !== undefined ? "TESTS_OR_COMMAND_FAILED" : error?.message}`);
  process.exitCode = 1;
} finally {
  try { unlinkSync(modules); } catch { /* the link was not created */ }
  rmSync(work, { recursive: true, force: true });
}
