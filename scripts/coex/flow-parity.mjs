// GFS-COEX-PRODUCTION-PARITY-001. Byte-level flow parity: the live production commit and the coexistence staging
// entry point run the same synthetic journeys, each with its own committed Worker settings, and every outbound call
// is compared. Local only. Usage (coexistence worktree):
//   node scripts/coex/flow-parity.mjs <live production commit> [--side coex|candidate|unified] [--live <API version id>] [--reference <sql> --r2 <dir>] [--out <dir>]
// --reference/--r2 load real published content; keep those files and the output outside Git.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [commit, ...rest] = process.argv.slice(2);
if (!commit) throw new Error("PRODUCTION_COMMIT_REQUIRED");
const option = (name) => { const index = rest.indexOf(`--${name}`); return index < 0 ? undefined : resolve(rest[index + 1]); };
const out = option("out") ?? resolve(".parity-baseline/out");
const baseline = resolve(".parity-baseline", commit);
rmSync(baseline, { recursive: true, force: true });
mkdirSync(baseline, { recursive: true });
mkdirSync(out, { recursive: true });
const archive = execFileSync("git", ["-c", "core.autocrlf=false", "archive", commit, "apps/api/src", "apps/admin/src", "packages", "scripts"], { maxBuffer: 256e6 });
execFileSync("tar", ["-x", "-C", `.parity-baseline/${commit}`], { input: archive });

// Plain-text settings of the live production Worker (names and values only; secrets are never readable).
let liveVars = "";
const version = rest.includes("--live") ? rest[rest.indexOf("--live") + 1] : "";
if (version) {
  const envFile = join(out, "empty.env");
  writeFileSync(envFile, "");
  const view = JSON.parse(execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "versions", "view", version, "-c", "apps/api/wrangler.production.jsonc", "--env-file", envFile, "--json"], { env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: "cb5066a6d71ecdee0bd7ed8aacb4d3c2" } }).toString());
  liveVars = join(out, "live-vars.json");
  writeFileSync(liveVars, JSON.stringify(Object.fromEntries(view.resources.bindings.filter((binding) => binding.type === "plain_text").map((binding) => [binding.name, binding.text]))));
}
const other = rest.includes("--side") ? rest[rest.indexOf("--side") + 1] : "coex";
if (!["coex", "candidate", "unified"].includes(other)) throw new Error("PARITY_SIDE_UNKNOWN");
const sides = { production: baseline, [other]: resolve(".") };
for (const [side, root] of Object.entries(sides)) {
  execFileSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--config", "scripts/coex/flow-parity/vitest.config.mjs"], {
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, PARITY_SIDE: side, PARITY_ROOT: root, PARITY_OUT: join(out, `${side}.json`), PARITY_LIVE_VARS: liveVars, PARITY_REFERENCE: option("reference") ?? "", PARITY_R2: option("r2") ?? "" }
  });
}

const read = (side) => JSON.parse(readFileSync(join(out, `${side}.json`), "utf8"));
const production = read("production"), coex = read(other);
// The only documented dynamic value: the sender's own phone number id in the request path.
const canonical = (value) => JSON.stringify(value).replaceAll("3765373443479152", "PHONE").replaceAll("1323932417479627", "PHONE");
const register = [];
let comparisons = 0, rawEqual = 0, canonicalEqual = 0, bytes = 0, calls = 0;
for (let i = 0; i < Math.max(production.length, coex.length); i += 1) {
  const p = production[i], c = coex[i];
  for (const field of ["status", "state", "calls", "orders", "audit"]) {
    comparisons += 1;
    if (JSON.stringify(p?.[field]) === JSON.stringify(c?.[field])) rawEqual += 1;
    if (canonical(p?.[field]) === canonical(c?.[field])) { canonicalEqual += 1; continue; }
    register.push({ journey: p?.journey ?? c?.journey, step: p?.step ?? c?.step, input: p?.input ?? c?.input, field, production: p?.[field], coex: c?.[field] });
  }
  for (const call of p?.calls ?? []) { calls += 1; bytes += Buffer.byteLength(call.body); }
}
writeFileSync(join(out, "differences.json"), JSON.stringify(register, null, 1));
const journeys = [...new Set(production.map((step) => step.journey))];
console.log(JSON.stringify({ commit, side: other, journeys: journeys.length, steps: production.length, productionCalls: calls, productionBytes: bytes, comparisons, rawEqual, canonicalEqual, differences: register.length }));
for (const journey of journeys) {
  const own = register.filter((item) => item.journey === journey);
  console.log(`${own.length ? "DIFF" : "PASS"} ${journey}${own.length ? ` (${own.length}; first at step ${own[0].step}, ${own[0].field})` : ""}`);
}
