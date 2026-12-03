import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

test("isolated bootstrap has no data bindings, routes, or public endpoints and always refuses requests", async () => {
  const config = JSON.parse(readFileSync(new URL("./gfs-isolated-bootstrap.jsonc", import.meta.url), "utf8"));
  assert.equal(config.account_id, "cb5066a6d71ecdee0bd7ed8aacb4d3c2");
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.env, { api: { name: "getfreeseeds-api-wa-test" }, admin: { name: "getfreeseeds-admin-wa-test" } });
  for (const key of ["d1_databases", "queues", "r2_buckets", "triggers", "routes", "route", "services", "vars"]) assert.equal(config[key], undefined);
  const { default: worker } = await import("./gfs-isolated-bootstrap.mjs");
  assert.equal(worker.fetch().status, 503);
});

test("isolated candidates use Access-gated workers.dev with previews/routes and send automation off", () => {
  for (const app of ["api", "admin"]) {
    const config = JSON.parse(readFileSync(new URL(`../apps/${app}/wrangler.whatsapp-test.jsonc`, import.meta.url), "utf8"));
    assert.equal(config.account_id, "cb5066a6d71ecdee0bd7ed8aacb4d3c2");
    assert.equal(config.workers_dev, true);
    assert.equal(config.preview_urls, false);
    assert.equal(config.vars.RECOVERY_MODE, "true");
    assert.equal(config.d1_databases.length, 1);
    assert.equal(config.d1_databases[0].database_name, "getfreeseeds-v2-restore-fep-002");
    assert.equal(config.d1_databases[0].database_id, "ad9523b1-4cd3-42ca-833a-2c8d462c366e");
    assert.equal(config.vars.ADMIN_EMAIL, app === "admin" ? "gisupp@gmail.com" : undefined);
    for (const binding of ["routes", "route", "queues", "r2_buckets", "triggers"]) assert.equal(config[binding], undefined);
    for (const flag of ["WHATSAPP_TEST_MODE", "META_PROVIDER_ENABLED", "META_CAPI_ENABLED", "PAYMENT_AUTOMATION_V2_ENABLED", "PAYMENT_REMINDERS_V2_ENABLED", "PAYMENT_CHOICE_RECOVERY_ENABLED", "ORDER_INTENT_AUTOMATION_ENABLED"]) assert.equal(config.vars[flag], "false");
  }
});

test("fep-003 backup config selects only the account and has no Worker bindings", () => {
  const config = JSON.parse(readFileSync(new URL("../apps/api/wrangler.d1-restore-fep-003.jsonc", import.meta.url), "utf8"));
  assert.equal(config.account_id, "cb5066a6d71ecdee0bd7ed8aacb4d3c2");
  assert.equal(config.name, "gfs-d1-restore-fep-003");
  for (const key of ["main", "d1_databases", "queues", "r2_buckets", "triggers", "routes", "route", "services"]) assert.equal(config[key], undefined);
});

test("fep-004 restore config pins only the authorized account and has no Worker bindings", () => {
  const config = JSON.parse(readFileSync(new URL("../apps/api/wrangler.d1-restore-fep-004.jsonc", import.meta.url), "utf8"));
  assert.equal(config.account_id, "cb5066a6d71ecdee0bd7ed8aacb4d3c2");
  assert.equal(config.name, "gfs-d1-restore-fep-004");
  for (const key of ["main", "d1_databases", "queues", "r2_buckets", "triggers", "routes", "route", "services"]) assert.equal(config[key], undefined);
});

test("backup prompt parses and clears a synthetic SecureString without exposing input", { skip: process.platform !== "win32" }, () => {
  const source = readFileSync(new URL("./run-gfs-d1-encrypted-backup.mjs", import.meta.url), "utf8");
  const match = source.match(/const prompt = \[([\s\S]*?)\]\.join\(";"\)/);
  assert.ok(match, "prompt definition exists");
  const prompt = JSON.parse(`[${match[1]}]`).join(";");
  const parser = "$tokens=$null;$errors=$null;[System.Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(),[ref]$tokens,[ref]$errors)|Out-Null;if($errors.Count){exit 1}";
  const parsed = spawnSync("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", parser], { input: prompt, encoding: "utf8" });
  assert.equal(parsed.status, 0, "actual prompt command parses");
  const synthetic = "synthetic-only-passphrase-32-characters";
  const command = prompt.replace("Read-Host -AsSecureString", `ConvertTo-SecureString -String '${synthetic}' -AsPlainText -Force`);
  const result = spawnSync("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8" });
  assert.equal(result.status, 0, "synthetic SecureString round trip and cleanup succeed");
  assert.ok(result.stdout.trim() === Buffer.from(synthetic).toString("base64"), "only the expected private-pipe payload is returned");
  assert.ok(!result.stderr.includes(synthetic), "synthetic input is not emitted to stderr");
});
