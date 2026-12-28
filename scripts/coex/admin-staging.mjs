// GFS-WA-COEX-022. Staging acceptance Admin, local only: `node scripts/coex/admin-staging.mjs <key file>` then open
// http://127.0.0.1:8794. Runs the production Admin code against coexistence staging and adds the operator identity
// header that Cloudflare Access adds in production. <key file> holds the staging COD_REFERENCE_HMAC_KEY (outside Git).
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:http";

const CONFIG = "apps/admin/wrangler.coex-staging.jsonc", ACCOUNT = "cb5066a6d71ecdee0bd7ed8aacb4d3c2";
const config = readFileSync(CONFIG, "utf8");
const forbidden = ["getfreeseeds-staging", "17b7e9f6-e08b-4bff-a756-10de30b49ab1", "getfreeseeds-receipts-staging", "getfreeseeds-events-staging", "1323932417479627"];
if (forbidden.some((id) => config.includes(id))) throw new Error("ADMIN_STAGING_REFUSED: the config names a production resource");
const keyFile = process.argv[2];
if (!keyFile) throw new Error("usage: node scripts/coex/admin-staging.mjs <COD reference key file>");
const WORKER = 8793, PORT = 8794, HOSTS = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];

const worker = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "-c", CONFIG, "--ip", "127.0.0.1", "--port", String(WORKER),
  "--env-file", process.argv[3] ?? keyFile, "--var", `COD_REFERENCE_HMAC_KEY:${readFileSync(keyFile, "utf8").trim()}`],
  { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT } });
worker.on("exit", (code) => process.exit(code ?? 1));

createServer((incoming, outgoing) => {
  // Only this computer's own pages: a foreign Host (DNS rebinding) or Origin (cross-site request) is refused.
  const { host, origin } = incoming.headers;
  if (!HOSTS.includes(host ?? "") || (origin && !HOSTS.includes(origin.replace(/^http:\/\//, "")))) { outgoing.writeHead(403).end(); return; }
  const headers = { ...incoming.headers, "cf-access-authenticated-user-email": "coex-operator@example.test" };
  const upstream = request({ host: "127.0.0.1", port: WORKER, method: incoming.method, path: incoming.url, headers }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  upstream.on("error", () => { outgoing.writeHead(502).end("The staging Admin is still starting."); });
  incoming.pipe(upstream);
}).listen(PORT, "127.0.0.1", () => process.stdout.write(`Staging Admin: http://127.0.0.1:${PORT}\n`));
