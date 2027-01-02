// Blocks a production build unless the committed configuration matches what is live.
// Used as the build command of both production configs:  node scripts/config-parity.mjs <api|admin>
// To release: GFS_RELEASE_APPROVED=<HEAD commit>, and GFS_APPROVED_CHANGES=KEY,KEY for each intended difference.
// Reads names and plain-text variables only; secret values are never read.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Variables kept out of the repository. keep_vars retains them on release. */
export const LIVE_ONLY_VARS = { api: [], admin: ["ADMIN_EMAIL"] };
export const REQUIRED_SECRETS = {
  api: ["COD_TESTER_WA_ID", "FLOW_PRIVATE_KEY", "META_ACCESS_TOKEN", "META_APP_SECRET", "META_CAPI_TOKEN", "COD_SYNC_SECRET", "REPLY_WATCHDOG_ALERT_WA_ID", "WEBHOOK_VERIFY_TOKEN",
    "COEX_PHONE_NUMBER_ID", "COEX_ACCESS_TOKEN", "COEX_APP_SECRET", "COEX_VERIFY_TOKEN", "COEX_TEST_CONTACTS", "WHATSAPP_FREE_SERVICE_TESTERS"],
  admin: ["COD_REFERENCE_HMAC_KEY", "FLOW_PUBLIC_KEY", "META_ACCESS_TOKEN"]
};

function resourcesOfConfig(config) {
  return [
    ...(config.d1_databases ?? []).map((item) => `d1:${item.binding}=${item.database_id}`),
    ...(config.r2_buckets ?? []).map((item) => `r2:${item.binding}=${item.bucket_name}`),
    ...(config.queues?.producers ?? []).map((item) => `queue:${item.binding}=${item.queue}`),
    ...(config.ai ? [`ai:${config.ai.binding}`] : []),
    ...(config.version_metadata ? [`version_metadata:${config.version_metadata.binding}`] : [])
  ].sort();
}

function resourcesOfVersion(bindings) {
  return bindings.flatMap((item) => {
    if (item.type === "d1") return [`d1:${item.name}=${item.database_id ?? item.id}`];
    if (item.type === "r2_bucket") return [`r2:${item.name}=${item.bucket_name}`];
    if (item.type === "queue") return [`queue:${item.name}=${item.queue_name}`];
    if (item.type === "version_metadata") return [`version_metadata:${item.name}`];
    if (item.type === "plain_text" || item.type === "secret_text") return [];
    return [`${item.type}:${item.name}`];
  }).sort();
}

/** Returns one line per unapproved difference. An empty list means the release changes nothing it was not asked to. */
export function compareParity({ app, config, live, latestVersionId, deployedVersionId, approved = [] }) {
  const problems = [];
  const allowed = new Set(approved);
  const bindings = live.resources.bindings;
  const liveVars = new Map(bindings.filter((item) => item.type === "plain_text").map((item) => [item.name, item.text]));
  const vars = config.vars ?? {};
  if (config.keep_vars !== true) problems.push("keep_vars must be true");
  for (const key of new Set([...liveVars.keys(), ...Object.keys(vars)])) {
    if (allowed.has(key) || LIVE_ONLY_VARS[app].includes(key)) continue;
    if (!(key in vars)) problems.push(`variable ${key} is live but missing from the config`);
    else if (!liveVars.has(key)) problems.push(`variable ${key} would be added`);
    else if (liveVars.get(key) !== vars[key]) problems.push(`variable ${key} would change`);
  }
  const wanted = resourcesOfConfig(config);
  const bound = resourcesOfVersion(bindings);
  if (JSON.stringify(wanted) !== JSON.stringify(bound) && !allowed.has("RESOURCES")) problems.push("resource bindings differ");
  if (config.compatibility_date !== live.resources.script_runtime.compatibility_date && !allowed.has("COMPATIBILITY_DATE")) problems.push("compatibility_date would change");
  const secrets = new Set(bindings.filter((item) => item.type === "secret_text").map((item) => item.name));
  for (const name of REQUIRED_SECRETS[app]) if (!secrets.has(name)) problems.push(`secret ${name} is missing`);
  for (const name of secrets) if (!REQUIRED_SECRETS[app].includes(name) && !allowed.has(name)) problems.push(`unexpected secret ${name}`);
  // A new version inherits secrets from the newest upload, which is not always the deployed one.
  if (latestVersionId !== deployedVersionId && !allowed.has("LATEST_VERSION")) problems.push("the newest uploaded version is not the deployed one");
  return problems;
}

function main(app) {
  if (app !== "api" && app !== "admin") throw new Error("usage: config-parity.mjs <api|admin>");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  if (process.env.GFS_RELEASE_APPROVED !== head) throw new Error("RELEASE_NOT_APPROVED: set GFS_RELEASE_APPROVED to the HEAD commit the owner approved");
  const config = JSON.parse(readFileSync(join(root, "apps", app, "wrangler.production.jsonc"), "utf8"));
  const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");
  const read = (...args) => JSON.parse(execFileSync(process.execPath, [wrangler, ...args, "--name", config.name, "--json"], { cwd: root, encoding: "utf8", env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: config.account_id } }));
  const deployment = read("deployments", "status");
  if (deployment.versions.length !== 1) throw new Error("PARITY_BLOCKED: a split deployment is live");
  const deployedVersionId = deployment.versions[0].version_id;
  const newest = [...read("versions", "list")].sort((a, b) => Number(b.number) - Number(a.number))[0];
  const problems = compareParity({
    app, config, live: read("versions", "view", deployedVersionId), deployedVersionId, latestVersionId: newest.id,
    approved: (process.env.GFS_APPROVED_CHANGES ?? "").split(",").map((item) => item.trim()).filter(Boolean)
  });
  if (problems.length) throw new Error(`PARITY_BLOCKED:\n- ${problems.join("\n- ")}`);
  console.log(`PARITY_OK ${app} against ${deployedVersionId}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv[2]); } catch (error) { console.error(error.message); process.exit(1); }
}
