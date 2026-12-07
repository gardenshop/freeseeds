import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vault = resolve(process.env.LOCALAPPDATA ?? "", "GFS-Orderflow-D1Vault");
const helper = resolve(root, "scripts/gfs-d1-encrypted-vault.mjs");
const wrangler = resolve(root, "node_modules/wrangler/bin/wrangler.js");
const sourceConfig = resolve(root, "apps/api/wrangler.jsonc");
const accountId = "cb5066a6d71ecdee0bd7ed8aacb4d3c2";
const sourceId = "17b7e9f6-e08b-4bff-a756-10de30b49ab1";
const sourceName = "getfreeseeds-staging";
const TARGETS = {
  "getfreeseeds-v2-restore-fep-002": {
    id: "ad9523b1-4cd3-42ca-833a-2c8d462c366e",
    config: "apps/api/wrangler.whatsapp-test.jsonc",
    configName: "getfreeseeds-api-wa-test",
    workerConfig: true,
    artifactSuffix: "fep-002"
  },
  "getfreeseeds-v2-restore-fep-003": {
    id: "b91257f8-a43b-4a9a-9aca-678d4a372ead",
    config: "apps/api/wrangler.d1-restore-fep-003.jsonc",
    configName: "gfs-d1-restore-fep-003",
    artifactSuffix: "fep-003"
  },
  "getfreeseeds-v2-restore-fep-004": {
    id: "f4b7d1ef-58d4-4e26-a4fd-82786914c430",
    config: "apps/api/wrangler.d1-restore-fep-004.jsonc",
    configName: "gfs-d1-restore-fep-004",
    artifactSuffix: "fep-004"
  },
  "getfreeseeds-v2-restore-fep-005": {
    id: "0bebded0-ade3-4bc1-b575-94e6fabbfbba",
    config: "apps/api/wrangler.d1-restore-fep-005.jsonc",
    configName: "gfs-d1-restore-fep-005",
    artifactSuffix: "fep-005"
  }
};
const targetName = process.argv.includes("--target-fep-004")
  ? "getfreeseeds-v2-restore-fep-004"
  : process.argv.includes("--target-fep-005")
    ? "getfreeseeds-v2-restore-fep-005"
    : process.argv.includes("--target-fep-003")
    ? "getfreeseeds-v2-restore-fep-003"
    : "getfreeseeds-v2-restore-fep-002";
const approvedTarget = targetName;
const targetProfile = TARGETS[targetName];
const targetConfig = resolve(root, targetProfile.config);
const envNames = [
  "GFS_D1_VAULT_RECOVERY_PASSPHRASE",
  "GFS_D1_TIME_TRAVEL_REFERENCE",
  "GFS_D1_TIME_TRAVEL_REFERENCE_CREATED_AT",
  "GFS_D1_RESTORE_TARGET_NAME",
  "GFS_D1_RESTORE_TARGET_ID",
  "GFS_D1_APPROVED_VAULT_PATH",
  "GFS_D1_PRODUCTION_EXPORT_AUTHORIZED",
  "GFS_D1_DESTINATION_APPROVED",
  "GFS_D1_RESTORE_TARGET_APPROVED",
  "GFS_D1_RESTORE_ISOLATION_VERIFIED"
];
let stage = "startup";

function fail(code) {
  const error = new Error(code);
  error.safeCode = code;
  throw error;
}

function run(command, args, { cwd = root, env = process.env, stderr = "ignore", stdin = "ignore" } = {}) {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024, stdio: [stdin, "pipe", stderr] });
  if (result.error || result.status !== 0) {
    if (args[0] === helper) {
      const match = result.stderr?.match(/ENCRYPTED_VAULT_OPERATION_FAILED; reason=([A-Z0-9_]{1,64})/);
      fail(match?.[1] ?? "VAULT_HELPER_FAILED");
    }
    fail("LOCAL_OR_CLOUDFLARE_COMMAND_FAILED");
  }
  return result.stdout;
}

function runJson(args) {
  let output;
  try { output = run(process.execPath, [wrangler, ...args]); }
  catch { fail("CLOUDFLARE_READBACK_FAILED"); }
  try { return JSON.parse(output); }
  catch { fail("CLOUDFLARE_READBACK_INVALID"); }
}

function contains(value, expected) {
  if (value === expected) return true;
  if (Array.isArray(value)) return value.some((item) => contains(item, expected));
  if (value && typeof value === "object") return Object.values(value).some((item) => contains(item, expected));
  return false;
}

function findNumericField(value, key) {
  if (Array.isArray(value)) return value.map((item) => findNumericField(item, key)).find((item) => item !== undefined);
  if (!value || typeof value !== "object") return undefined;
  if (Object.hasOwn(value, key) && typeof value[key] === "number") return value[key];
  return Object.values(value).map((item) => findNumericField(item, key)).find((item) => item !== undefined);
}

function runVault(...args) {
  const output = run(process.execPath, [helper, ...args], { stderr: "pipe" });
  process.stdout.write(output);
}

function readSecurePassphrase() {
  const prompt = [
    "$ErrorActionPreference='Stop'",
    "[Console]::Error.WriteLine('Enter the vault recovery passphrase from the password manager (input is hidden):')",
    "$secure=Read-Host -AsSecureString",
    "$pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)",
    "try{$plain=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer);$bytes=[Text.Encoding]::UTF8.GetBytes($plain);[Console]::Out.Write([Convert]::ToBase64String($bytes));[Array]::Clear($bytes,0,$bytes.Length);$plain=$null}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer);$secure.Dispose()}"
  ].join(";");
  const result = spawnSync("powershell.exe", ["-NoLogo", "-NoProfile", "-Command", prompt], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    windowsHide: false,
    maxBuffer: 1024 * 1024,
    stdio: ["inherit", "pipe", "inherit"]
  });
  if (result.error || result.status !== 0) fail("PRIVATE_RECOVERY_PROMPT_FAILED");
  const encoded = result.stdout.trim().split(/\s+/).at(-1);
  if (!encoded || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) fail("PRIVATE_RECOVERY_INPUT_INVALID");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 24) { bytes.fill(0); fail("RECOVERY_PASSPHRASE_TOO_SHORT"); }
  return bytes;
}

function assertLocalPrerequisites() {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA || !vault.startsWith(resolve(process.env.LOCALAPPDATA))) fail("WINDOWS_VAULT_REQUIRED");
  for (const path of [helper, wrangler, sourceConfig, targetConfig, vault]) {
    try { readFileSync(path); }
    catch (error) {
      if (path === vault && error?.code === "EISDIR") continue;
      fail("REQUIRED_LOCAL_RESOURCE_MISSING");
    }
  }
}

function assertCloudflareIdentity() {
  const identity = runJson(["whoami", "--json", "--account", accountId]);
  if (!contains(identity, accountId)) fail("CLOUDFLARE_ACCOUNT_IDENTITY_MISMATCH");
  const source = runJson(["d1", "info", sourceName, "--json", "--config", sourceConfig]);
  if (!contains(source, sourceId)) fail("CANONICAL_D1_IDENTITY_MISMATCH");
  return source;
}

function assertEmptyApprovedTarget() {
  const config = JSON.parse(readFileSync(targetConfig, "utf8"));
  const hasWorkerBindings = ["main", "d1_databases", "queues", "r2_buckets", "triggers", "routes", "route", "services"].some((key) => Object.hasOwn(config, key));
  const boundTarget = config.d1_databases?.length === 1 ? config.d1_databases[0] : null;
  const targetConfigMismatch = config.account_id !== accountId || config.name !== targetProfile.configName || (targetProfile.workerConfig
    ? boundTarget?.database_name !== approvedTarget || boundTarget?.database_id !== targetProfile.id
    : hasWorkerBindings);
  if (targetConfigMismatch) fail("APPROVED_TARGET_CONFIG_MISMATCH");
  const targetInfo = runJson(["d1", "info", approvedTarget, "--json", "--config", targetConfig]);
  if (!contains(targetInfo, targetProfile.id)) fail("RESTORE_TARGET_IDENTITY_MISMATCH");
  const result = runJson(["d1", "execute", approvedTarget, "--remote", "--json", "--command", "SELECT COUNT(*) AS table_count FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*';", "--config", targetConfig]);
  if (findNumericField(result, "table_count") !== 0) fail("RESTORE_TARGET_NOT_EMPTY");
  return { name: approvedTarget, id: targetProfile.id };
}

function freshTimeTravelReference() {
  const createdAt = new Date();
  const result = runJson(["d1", "time-travel", "info", sourceName, `--timestamp=${createdAt.toISOString()}`, "--json", "--config", sourceConfig]);
  const bookmark = result?.bookmark;
  if (typeof bookmark !== "string" || bookmark.length < 1 || bookmark.length > 512 || /[\x00-\x1f\x7f]/.test(bookmark)) fail("TIME_TRAVEL_REFERENCE_INVALID");
  if (Date.now() - createdAt.getTime() >= 30 * 60 * 1000) fail("TIME_TRAVEL_REFERENCE_STALE");
  return { bookmark, createdAt };
}

async function main() {
  stage = "local_prerequisites";
  assertLocalPrerequisites();
  if (process.argv.includes("--self-test")) {
    stage = "synthetic_vault_test";
    runVault("self-test", vault);
    stage = "synthetic_pipe_test";
    runVault("pipe-self-test", vault);
    process.stdout.write("launcher_synthetic_tests=PASS; production_network_calls=0; plaintext_backup_files=0\n");
    return;
  }

  stage = "cloudflare_identity";
  assertCloudflareIdentity();
  stage = "isolated_target_check";
  const target = assertEmptyApprovedTarget();
  stage = "synthetic_vault_test";
  runVault("self-test", vault);
  stage = "synthetic_pipe_test";
  runVault("pipe-self-test", vault);
  if (process.argv.includes("--preflight-only")) {
    stage = "fresh_time_travel_reference";
    freshTimeTravelReference();
    process.stdout.write("backup_preflight=PASS; cloudflare_account=PASS; canonical_d1=PASS; target_isolation=PASS; vault_security=PASS; fresh_time_travel_reference=PASS; production_export=NOT_RUN\n");
    return;
  }

  stage = "private_recovery_prompt";
  const passphraseBytes = readSecurePassphrase();
  try {
    const passphrase = passphraseBytes.toString("utf8");
    if (Buffer.byteLength(passphrase, "utf8") !== passphraseBytes.length) fail("RECOVERY_PASSPHRASE_ENCODING_INVALID");
    stage = "fresh_time_travel_reference";
    const reference = freshTimeTravelReference();
    process.env.GFS_D1_VAULT_RECOVERY_PASSPHRASE = passphrase;
    process.env.GFS_D1_TIME_TRAVEL_REFERENCE = reference.bookmark;
    process.env.GFS_D1_TIME_TRAVEL_REFERENCE_CREATED_AT = reference.createdAt.toISOString();
    process.env.GFS_D1_RESTORE_TARGET_NAME = target.name;
    process.env.GFS_D1_RESTORE_TARGET_ID = target.id;
    process.env.GFS_D1_APPROVED_VAULT_PATH = vault;
    process.env.GFS_D1_PRODUCTION_EXPORT_AUTHORIZED = "YES";
    process.env.GFS_D1_DESTINATION_APPROVED = "YES";
    process.env.GFS_D1_RESTORE_TARGET_APPROVED = "YES";
    process.env.GFS_D1_RESTORE_ISOLATION_VERIFIED = "YES";

    const name = `gfs-orderflow-${new Date().toISOString().replace(/[-:T]/g, "").replace(/\.\d{3}Z$/, "Z")}-${targetProfile.artifactSuffix}.gfsenc`;
    stage = "encrypted_export";
    runVault("export-wrangler", vault, name);
    stage = "artifact_verification";
    runVault("verify", vault, name);
    process.stdout.write(`backup_launcher=PASS; cloudflare_account=PASS; canonical_d1=PASS; restore_target=${target.name}; target_isolation=PASS; vault_security=PASS; time_travel_fresh=PASS; recovery_key_verification=PASS; encrypted_artifact_verification=PASS; plaintext_backup_files=0\n`);
  } finally {
    passphraseBytes.fill(0);
    for (const key of envNames) delete process.env[key];
  }
}

main().catch((error) => {
  for (const key of envNames) delete process.env[key];
  const reason = /^[A-Z0-9_]{1,64}$/.test(error?.safeCode ?? "") ? error.safeCode : "UNEXPECTED_FAILURE";
  process.stderr.write(`BACKUP_LAUNCHER_FAILED_CLOSED; stage=${stage}; reason=${reason}\n`);
  process.exitCode = 1;
});
