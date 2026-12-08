// Read-only drift check for the frozen GFS-STABLE-V1 release. Issues SELECT and
// `deployments status` calls only. Run from the repository root:
//   node scripts/verify-gfs-stable-v1.mjs [--private <baseline.json>] [--record]
// --record writes fingerprints (used once, at freeze). Payment fingerprints go
// only to the private baseline, which must stay outside Git.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const wranglerPackage = require.resolve("wrangler/package.json", { paths: [process.cwd()] });
const wrangler = join(dirname(wranglerPackage), "bin", "wrangler.js");
const apiConfig = "apps/api/wrangler.production.jsonc";
const adminConfig = "apps/admin/wrangler.jsonc";

const args = process.argv.slice(2);
const record = args.includes("--record");
const manifestPath = args.includes("--manifest") ? args[args.indexOf("--manifest") + 1] : "docs/release/GFS-STABLE-V1.manifest.json";
const privatePath = args.includes("--private") ? args[args.indexOf("--private") + 1] : undefined;

function run(params) {
  return execFileSync(process.execPath, [wrangler, ...params], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_OPTIONS: "--dns-result-order=ipv4first" },
  });
}

function query(sql) {
  if (!/^select /i.test(sql)) throw new Error("READ_ONLY");
  const output = run(["d1", "execute", "getfreeseeds-staging", "--remote", "--config", apiConfig, "--json", "--command", sql]);
  return JSON.parse(output.slice(output.indexOf("[")))[0].results;
}

function activeVersion(config) {
  const match = /\(100%\)\s+([0-9a-f-]{36})/.exec(run(["deployments", "status", "--config", config]));
  return match ? match[1] : "NOT_AT_100_PERCENT";
}

const fingerprint = (rows) =>
  createHash("sha256").update(rows.map((row) => JSON.stringify(row)).sort().join("\n")).digest("hex");
const table = (name) => {
  const rows = query(`select * from ${name}`);
  return { rows: rows.length, sha256: fingerprint(rows) };
};

const objects = query("select type,name,sql from sqlite_master where name not like 'sqlite_%' and name not like '_cf_%'");
const secretNames = (config) => JSON.parse(run(["secret", "list", "--config", config])).map((s) => s.name).sort();
const current = {
  apiVersion: activeVersion(apiConfig),
  adminVersion: activeVersion(adminConfig),
  apiSecretNames: secretNames(apiConfig),
  adminSecretNames: secretNames(adminConfig),
  schema: {
    latest: query("select max(version) as version from cod_schema_migrations")[0].version,
    tables: objects.filter((o) => o.type === "table").length,
    indexes: objects.filter((o) => o.type === "index").length,
    triggers: objects.filter((o) => o.type === "trigger").length,
    testOrderSafeguards: objects.filter((o) => o.type === "trigger" && o.sql.includes("TEST_ORDER")).length,
    sha256: fingerprint(objects),
  },
  configuration: Object.fromEntries(
    [
      "products",
      "province_delivery_rates",
      "cod_configuration",
      "configuration",
      "whatsapp_content_templates",
      "whatsapp_content_template_versions",
      "whatsapp_content_version_action_labels",
      "payment_choice_recovery_template_versions",
      "payment_v2_template_versions",
    ].map((name) => [name, table(name)]),
  ),
  paymentMethods: query("select method,enabled,qr_owner_verified from payment_methods order by sort_order"),
};
const privateCurrent = {
  payment_methods: table("payment_methods"),
  payment_configuration: table("payment_configuration"),
  payment_qr_assets: table("payment_qr_assets"),
};

if (record) {
  if (!privatePath) throw new Error("--record needs --private");
  if (existsSync(privatePath)) throw new Error("PRIVATE_BASELINE_EXISTS");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.live) throw new Error("MANIFEST_ALREADY_RECORDED");
  manifest.live = current;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(privatePath, `${JSON.stringify(privateCurrent, null, 2)}\n`);
  console.log("RECORDED");
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const drift = Object.keys(current).filter((key) => JSON.stringify(current[key]) !== JSON.stringify(manifest.live?.[key]));
  if (privatePath) {
    const baseline = JSON.parse(readFileSync(privatePath, "utf8"));
    drift.push(...Object.keys(privateCurrent).filter((key) => JSON.stringify(privateCurrent[key]) !== JSON.stringify(baseline[key])));
  }
  console.log(drift.length ? `DRIFT: ${drift.join(", ")}` : `NO_DRIFT${privatePath ? "" : " (payment fingerprints not checked)"}`);
  process.exitCode = drift.length ? 1 : 0;
}
