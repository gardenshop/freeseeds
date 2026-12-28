// GFS-COEX-PRODUCTION-PARITY-001. Read-only comparison of production and coexistence staging: reference data and flow
// settings. SELECT statements only; prints names and PASS/DIFF, never values that identify a person or a payment account.
// Usage (repo root, `wrangler whoami` = the GFS account): node scripts/coex/parity-check.mjs <live API version id>
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const liveVersion = process.argv[2];
if (!liveVersion) throw new Error("LIVE_API_VERSION_ID_REQUIRED");
const envFile = join(mkdtempSync(join(tmpdir(), "parity-")), "empty.env");
writeFileSync(envFile, "");
const PROD = "apps/api/wrangler.production.jsonc", COEX = "apps/api/wrangler.coex-staging.jsonc";
const wrangler = (args) => JSON.parse(execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args, "--env-file", envFile], {
  maxBuffer: 64e6, env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: "cb5066a6d71ecdee0bd7ed8aacb4d3c2" }
}).toString());
const select = (database, config, sql) => wrangler(["d1", "execute", database, "--remote", "-c", config, "--json", "--command", sql])[0].results;
const published = "EXISTS(SELECT 1 FROM whatsapp_content_templates t WHERE t.template_key=x.template_key AND t.published_version=x.version)";
const DATA = {
  products: "SELECT code,price_pkr,fertilizer_price_pkr,enabled,pack_quantity FROM products ORDER BY code",
  delivery_tariffs: "SELECT province,delivery_fee_pkr,enabled FROM province_delivery_rates ORDER BY province",
  cod: "SELECT enabled,fee_pkr FROM cod_configuration",
  // COD is offered only when the settings have their matching audit record (codAuditMatch in apps/api/src/index.ts).
  cod_audited: "SELECT COUNT(*) AS audited FROM cod_configuration c JOIN audit_log a ON a.id=c.revision AND a.action='COD_CONFIGURATION_UPDATED' AND a.actor_id=c.updated_by AND a.created_at=c.updated_at",
  published_text: `SELECT x.template_key,x.version,x.content_en_json,x.content_ur_json FROM whatsapp_content_template_versions x WHERE ${published} ORDER BY x.template_key`,
  button_labels: `SELECT x.template_key,x.action_id,x.label_en,x.label_ur FROM whatsapp_content_version_action_labels x WHERE ${published} ORDER BY x.template_key,x.action_id`,
  media: `SELECT m.template_key,m.sha256 FROM whatsapp_content_version_media x JOIN whatsapp_content_media m ON m.id=x.media_id WHERE ${published} ORDER BY m.template_key,m.sha256`,
  payment_methods: "SELECT method,enabled,qr_sha256,till_id,recipient_name FROM payment_methods WHERE enabled=1 ORDER BY method"
};
let differences = 0;
const report = (name, same) => { if (!same) differences += 1; console.log(`${same ? "PASS" : "DIFF"} ${name}`); };
const digest = (rows) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");
for (const [name, sql] of Object.entries(DATA)) report(name, digest(select("getfreeseeds-staging", PROD, sql)) === digest(select("getfreeseeds-coex-staging", COEX, sql)));

const live = Object.fromEntries(wrangler(["versions", "view", liveVersion, "-c", PROD, "--json"]).resources.bindings.filter((b) => b.type === "plain_text").map((b) => [b.name, b.text]));
const coex = JSON.parse(readFileSync(COEX, "utf8").split("\n").filter((line) => !line.trim().startsWith("//")).join("\n")).vars;
for (const name of ["WHATSAPP_CHECKOUT_MODE", "FLOW_V2", "COD_V1_ENABLED", "COD_ROLLOUT_MODE", "PROVINCE_BUTTONS_ENABLED", "VISUAL_CHECKOUT_ENABLED", "ORDER_INTENT_AUTOMATION_ENABLED", "ORDER_INTENT_ROLLOUT_MODE", "ORDER_INTENT_COD_FALLBACK_ENABLED", "PAYMENT_CHOICE_RECOVERY_ENABLED", "PAYMENT_AUTOMATION_V2_ENABLED", "PAYMENT_REMINDERS_V2_ENABLED", "ORDER_FULFILLMENT_AUTOMATION_ENABLED", "TRACKING_AUTO_ALLOCATION_ENABLED", "SHIPMENT_NOTIFICATIONS_ENABLED"]) report(`setting ${name}`, live[name] === coex[name]);
console.log(`differences: ${differences}`);
