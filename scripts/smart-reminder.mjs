// GFS-SMART-REMINDER-001 operator switch and report. Production D1 through Wrangler, pinned to the GFS account.
// Prints settings and counts only. `off` takes effect on the next minute's run, with no deploy.
//   node scripts/smart-reminder.mjs status | off | tester [minutes] | on | report
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");
function query(sql) {
  const out = execFileSync(process.execPath, [wrangler, "d1", "execute", "getfreeseeds-staging", "--remote", "-c", "apps/api/wrangler.production.jsonc", "--json", "--command", sql],
    { cwd: root, encoding: "utf8", env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: "cb5066a6d71ecdee0bd7ed8aacb4d3c2" }, maxBuffer: 10 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}

const read = () => { const row = query("SELECT value FROM configuration WHERE key='reminder.smart'")[0]; return row ? JSON.parse(row.value) : { mode: "OFF" }; };
const write = (value) => {
  const text = JSON.stringify(value).replace(/'/g, "''");
  query(`INSERT INTO configuration(key,value,environment,is_secret,updated_at) VALUES('reminder.smart','${text}','production',0,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`);
  console.log(JSON.stringify(read()));
};

const [command, argument] = process.argv.slice(2);
const now = Date.now();
const iso = (offset) => new Date(now + offset).toISOString();

if (command === "status") console.log(JSON.stringify(read()));
else if (command === "off") write({ ...read(), mode: "OFF" });
else if (command === "tester") {
  const minutes = Number(argument ?? 3);
  if (!(minutes >= 1 && minutes <= 120)) throw new Error("minutes must be 1 to 120");
  write({ mode: "TESTER", experiment: "SR-001-TESTER", from: iso(-12 * 3_600_000), until: iso(86_400_000), testerDelayMinutes: minutes });
} else if (command === "on") {
  // Three days from now; only drafts created from now on are considered.
  write({ mode: "ON", experiment: "SR-001", from: iso(0), until: iso(3 * 86_400_000) });
} else if (command === "report") {
  const settings = read();
  console.log(JSON.stringify(settings));
  const experiment = String(settings.experiment ?? "SR-001").replace(/[^A-Za-z0-9-]/g, "");
  console.table(query(`SELECT r.arm, COUNT(*) AS customers,
      SUM(r.status='SENT') AS sent, SUM(r.status='NOT_SENT') AS not_sent,
      SUM(EXISTS(SELECT 1 FROM outbound_messages m WHERE m.idempotency_key='smart_reminder:'||r.id AND m.status IN ('DELIVERED','READ'))) AS delivered,
      SUM(EXISTS(SELECT 1 FROM whatsapp_flow_drafts d JOIN orders o ON o.id=d.order_id WHERE d.wa_id=r.wa_id AND o.test_order=0 AND o.created_at>r.created_at)) AS ordered_after,
      SUM(EXISTS(SELECT 1 FROM whatsapp_flow_drafts d JOIN orders o ON o.id=d.order_id WHERE d.wa_id=r.wa_id AND o.test_order=0 AND o.created_at>r.created_at AND o.payment_status LIKE 'COD%')) AS cod_orders,
      SUM(EXISTS(SELECT 1 FROM orders o WHERE o.id=r.order_id AND o.payment_status='PAID')) AS reminded_payment_received,
      SUM(EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='AD_MEASUREMENT_OPT_OUT' AND a.entity_id=r.wa_id AND a.created_at>r.created_at)) AS opted_out,
      SUM(EXISTS(SELECT 1 FROM coex_conversation_control k WHERE k.wa_id=r.wa_id AND k.last_echo_at>r.created_at)) AS staff_replied_after
    FROM smart_reminders r WHERE r.experiment='${experiment}' GROUP BY r.arm`));
  console.log("messaging meter (second number):", query("SELECT value FROM configuration WHERE key='whatsapp.free_service.COEX'")[0]?.value ?? "none");
  console.log("Complaints are read from the chats by the operator; ad spend is read from Ads Manager. Cost per order = spend / confirmed orders.");
} else {
  console.log("usage: node scripts/smart-reminder.mjs status | off | tester [minutes] | on | report");
  process.exitCode = 1;
}
