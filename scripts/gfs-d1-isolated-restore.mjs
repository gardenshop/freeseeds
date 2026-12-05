import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { assertVault, assertVaultFile, decryptBuffer, verifyCiphertextHash, verifyRestoreTarget } from "./gfs-d1-encrypted-vault.mjs";

const ACCOUNT = "cb5066a6d71ecdee0bd7ed8aacb4d3c2";
const RESTORE_TARGETS = {
  "getfreeseeds-v2-restore-fep-002": {
    id: "ad9523b1-4cd3-42ca-833a-2c8d462c366e",
    config: "apps/api/wrangler.jsonc",
    artifact: "gfs-orderflow-20261129055926Z.gfsenc",
    sha256: "8f76e7beacc27404cf3154099290b075b0a1e87710c0859fa9577fd7d2a06f46"
  },
  "getfreeseeds-v2-restore-fep-003": {
    id: "b91257f8-a43b-4a9a-9aca-678d4a372ead",
    config: "apps/api/wrangler.d1-restore-fep-003.jsonc",
    artifactPattern: /^gfs-orderflow-\d{14}Z-fep-003\.gfsenc$/
  },
  "getfreeseeds-v2-restore-fep-004": {
    id: "f4b7d1ef-58d4-4e26-a4fd-82786914c430",
    config: "apps/api/wrangler.d1-restore-fep-004.jsonc",
    artifact: "gfs-orderflow-20261204211411Z-fep-004.gfsenc",
    sha256: "7fc84ba78299c949164c90d6ccdd48d222799928f8bbda1dc021f858f93294b7"
  }
};
const TARGET = process.env.GFS_D1_RESTORE_TARGET_NAME ?? "getfreeseeds-v2-restore-fep-004";
const TARGET_ID = process.env.GFS_D1_RESTORE_TARGET_ID ?? RESTORE_TARGETS[TARGET]?.id;
const targetProfile = RESTORE_TARGETS[TARGET];
const ARTIFACT = process.env.GFS_D1_RESTORE_ARTIFACT ?? targetProfile?.artifact;
const SHA256 = process.env.GFS_D1_RESTORE_SHA256 ?? targetProfile?.sha256;
const MIGRATIONS = [
  ["0049", "0049_cod_mo_global_reference_claims.sql", "01fd20cb7294c9401efa3773f5ecb05f4373972969c86de74493e546df34fec6"],
  ["0050", "0050_order_confirmation_intents.sql", "d3aad32271a7988fd44d34fc36e03486c68d4551237dc68c696bb3bafba4e5b4"],
  ["0051", "0051_order_confirmation_intent_state_guards.sql", "900c4410796cb0de20da568088a7563f670be758454f129d38fd28207606a47a"],
  ["0052", "0052_whatsapp_lead_accounting_and_billing_incidents.sql", "2e5f1460f5c65c64668ea9f1473cb0611c571db3cf23d62bc9756b0b2c7931d0"]
];
const SCHEMA_SQL = "SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND tbl_name NOT GLOB '_cf_*' ORDER BY type,name";
const FINANCIAL_SQL = "SELECT (SELECT COALESCE(SUM(total_payable),0) FROM orders) AS order_total,(SELECT COALESCE(SUM(expected_amount),0) FROM payments) AS expected_total,(SELECT COALESCE(SUM(approved_amount),0) FROM payments) AS approved_total,(SELECT COUNT(*) FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.expected_amount<>o.total_payable) AS amount_mismatches,(SELECT COUNT(*) FROM payment_receipts r LEFT JOIN payments p ON p.id=r.payment_id WHERE p.id IS NULL OR p.order_id<>r.order_id) AS receipt_mismatches,(SELECT COALESCE(SUM(quoted_total_pkr),0) FROM cod_order_details) AS cod_total,(SELECT COUNT(*) FROM cod_order_details WHERE quoted_total_pkr<>base_amount_pkr+cod_fee_pkr) AS cod_mismatches,(SELECT COUNT(*) FROM cod_order_details WHERE test_hold=1) AS held_cod";

const fingerprint = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const quote = (name) => `"${name.replaceAll('"', '""')}"`;

const RESTORE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RESTORE_CONFIG = resolve(RESTORE_ROOT, targetProfile?.config ?? "");
const WRANGLER_BIN = resolve(RESTORE_ROOT, "node_modules/wrangler/bin/wrangler.js");

function requireFep004Target() {
  if (TARGET !== "getfreeseeds-v2-restore-fep-004" || TARGET_ID !== "f4b7d1ef-58d4-4e26-a4fd-82786914c430" || !targetProfile) {
    throw new Error("TASK034_FEP004_TARGET_REQUIRED");
  }
  const config = JSON.parse(readFileSync(RESTORE_CONFIG, "utf8"));
  const bindings = ["main", "d1_databases", "queues", "r2_buckets", "triggers", "routes", "route", "services"];
  if (config.name !== "gfs-d1-restore-fep-004" || config.account_id !== ACCOUNT || bindings.some((key) => Object.hasOwn(config, key))) {
    throw new Error("RESTORE_TARGET_CONFIG_MISMATCH");
  }
}

function runWranglerJson(args, failureCode) {
  const result = spawnSync(process.execPath, [WRANGLER_BIN, ...args], {
    cwd: RESTORE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 120_000, maxBuffer: 2 * 1024 * 1024
  });
  if (result.error || result.status !== 0) throw new Error(failureCode);
  try { return JSON.parse(result.stdout); } catch { throw new Error(`${failureCode}_INVALID`); }
}

function assertCurrentAccountAndEmptyTarget() {
  requireFep004Target();
  const who = runWranglerJson(["whoami", "--json", "--account", ACCOUNT], "RESTORE_CLOUDFLARE_IDENTITY_READ_FAILED");
  const authorizedAccount = who.accounts?.find((account) => account.id === ACCOUNT && account.name === "Get Free Seeds");
  if (who.email !== "gisupp@gmail.com" || !authorizedAccount) throw new Error("RESTORE_CLOUDFLARE_IDENTITY_MISMATCH");

  const info = runWranglerJson(["d1", "info", TARGET, "--json", "--config", RESTORE_CONFIG], "RESTORE_TARGET_INFO_READ_FAILED");
  if (!JSON.stringify(info).includes(TARGET_ID) || !JSON.stringify(info).includes(TARGET)) throw new Error("RESTORE_TARGET_IDENTITY_MISMATCH");
  const empty = runWranglerJson([
    "d1", "execute", TARGET, "--remote", "--json", "--config", RESTORE_CONFIG,
    "--command", "SELECT COUNT(*) AS application_tables FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*';"
  ], "RESTORE_TARGET_EMPTY_CHECK_FAILED");
  if (empty.length !== 1 || empty[0].success !== true || empty[0].results?.[0]?.application_tables !== 0) {
    throw new Error("RESTORE_TARGET_NOT_EMPTY");
  }
}

const tokenDialogScript = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$validator = { param([string]$value) [regex]::IsMatch($value, '\A[A-Za-z0-9._-]{24,4096}\z', [System.Text.RegularExpressions.RegexOptions]::CultureInvariant) }
$box = New-Object System.Windows.Forms.TextBox
$box.UseSystemPasswordChar = $true
$box.ShortcutsEnabled = $false
$box.MaxLength = 4096
$errorLabel = New-Object System.Windows.Forms.Label
$insertToken = {
  param([string]$value)
  if ($null -eq $value -or ($box.TextLength - $box.SelectionLength + $value.Length) -gt $box.MaxLength) { return $false }
  $box.SelectedText = $value
  return $true
}
$pasteToken = {
  param([string]$syntheticText, [bool]$testMode = $false)
  $clipboardText = $null
  try {
    if ($testMode) { $clipboardText = $syntheticText }
    else {
      if (-not [System.Windows.Forms.Clipboard]::ContainsText()) { return 'CLIPBOARD_EMPTY' }
      $clipboardText = [System.Windows.Forms.Clipboard]::GetText([System.Windows.Forms.TextDataFormat]::UnicodeText)
    }
    if (-not (& $insertToken $clipboardText)) { return 'PASTE_TOO_LONG' }
    return 'PASS'
  } catch { return 'CLIPBOARD_FAILED' }
  finally { $clipboardText = $null }
}
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Get Free Seeds - Isolated D1 Restore'
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.ClientSize = New-Object System.Drawing.Size(600, 185)
$label = New-Object System.Windows.Forms.Label
$label.Text = 'Paste the authorized D1:Edit token. Input stays masked and in memory only.'
$label.Location = New-Object System.Drawing.Point(16, 14)
$label.Size = New-Object System.Drawing.Size(570, 24)
$box.Location = New-Object System.Drawing.Point(16, 44)
$box.Size = New-Object System.Drawing.Size(390, 24)
$pasteButton = New-Object System.Windows.Forms.Button
$pasteButton.Text = 'Paste Token'
$pasteButton.Location = New-Object System.Drawing.Point(420, 42)
$pasteButton.Size = New-Object System.Drawing.Size(120, 28)
$statusLabel = New-Object System.Windows.Forms.Label
$statusLabel.Location = New-Object System.Drawing.Point(16, 76)
$statusLabel.Size = New-Object System.Drawing.Size(570, 22)
$statusLabel.Text = 'Token length: 0 | Validation: empty'
$continue = New-Object System.Windows.Forms.Button
$continue.Text = 'Continue'
$continue.Location = New-Object System.Drawing.Point(404, 132)
$continue.Size = New-Object System.Drawing.Size(86, 30)
$cancel = New-Object System.Windows.Forms.Button
$cancel.Text = 'Cancel'
$cancel.Location = New-Object System.Drawing.Point(500, 132)
$cancel.Size = New-Object System.Drawing.Size(86, 30)
$cancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
$syntheticText = $null
$performPaste = {
  if ($env:GFS_D1_TOKEN_DIALOG_TEST -eq 'YES') { $pasteResult = & $pasteToken $syntheticText $true }
  else { $pasteResult = & $pasteToken }
  if ($pasteResult -eq 'PASS') { $statusLabel.Text = "Token length: $($box.TextLength) | Validation: valid" }
  elseif ($pasteResult -eq 'PASTE_TOO_LONG') { $statusLabel.Text = "Token length: $($box.TextLength) | Validation: paste rejected" }
  elseif ($pasteResult -eq 'CLIPBOARD_EMPTY') { $statusLabel.Text = "Token length: $($box.TextLength) | Validation: clipboard empty" }
  else { $statusLabel.Text = "Token length: $($box.TextLength) | Validation: paste failed" }
  $pasteResult = $null
}
$box.Add_TextChanged({
  if ($box.TextLength -eq 0) { $state = 'empty' }
  elseif (& $validator $box.Text) { $state = 'valid' }
  else { $state = 'invalid' }
  $statusLabel.Text = "Token length: $($box.TextLength) | Validation: $state"
  $state = $null
})
$pasteButton.Add_Click($performPaste)
$box.Add_KeyDown({
  if (($_.Control -and $_.KeyCode -eq [System.Windows.Forms.Keys]::V) -or ($_.Shift -and $_.KeyCode -eq [System.Windows.Forms.Keys]::Insert)) {
    $_.SuppressKeyPress = $true
    & $performPaste
  } elseif ($_.Control -and $_.KeyCode -eq [System.Windows.Forms.Keys]::A) {
    $_.SuppressKeyPress = $true
    $box.SelectAll()
  }
})
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$pasteItem = $menu.Items.Add('Paste Token')
$pasteItem.Add_Click($performPaste)
$box.ContextMenuStrip = $menu
$continue.Add_Click({
  if (& $validator $box.Text) { $form.DialogResult = [System.Windows.Forms.DialogResult]::OK; $form.Close() }
  else { $statusLabel.Text = "Token length: $($box.TextLength) | Validation: invalid" }
})
$form.AcceptButton = $continue
$form.CancelButton = $cancel
$form.Controls.AddRange(@($label, $box, $pasteButton, $statusLabel, $continue, $cancel))
$form.Add_Shown({ [void]$form.Activate(); [void]$box.Focus() })
if ($env:GFS_D1_TOKEN_DIALOG_TEST -eq 'YES') {
  $dummy = 'synthetic-only-' + ('a' * (4096 - 15))
  $syntheticText = $dummy
  & $performPaste
  $bytes = [Text.Encoding]::UTF8.GetBytes($box.Text)
  $roundTrip = [Text.Encoding]::UTF8.GetString($bytes)
  $passed = $statusLabel.Text -eq "Token length: $($dummy.Length) | Validation: valid" -and $pasteButton.Text -eq 'Paste Token' -and $box.UseSystemPasswordChar -and -not $box.ShortcutsEnabled -and $box.MaxLength -eq 4096 -and (& $validator $dummy) -and $roundTrip -ceq $dummy -and -not $statusLabel.Text.Contains($dummy)
  $shortRejected = -not (& $validator 'short')
  $longRejected = -not (& $validator ('a' * 4097))
  $invalidRejected = -not (& $validator ('a' * 30 + '!'))
  $box.Clear()
  $pasteTooLong = & $pasteToken ('a' * 4097) $true
  $tooLongRejected = $pasteTooLong -eq 'PASTE_TOO_LONG' -and $box.TextLength -eq 0
  [Array]::Clear($bytes, 0, $bytes.Length)
  $box.Clear(); $dummy = $null; $syntheticText = $null; $form.Dispose(); $menu.Dispose()
  if ($passed -and $shortRejected -and $longRejected -and $invalidRejected -and $tooLongRejected) { [Console]::Out.Write('SYNTHETIC_TOKEN_DIALOG_PASS') }
  else { [Console]::Error.Write('synthetic_token_dialog_failed'); exit 1 }
  exit 0
}
$dialogResult = $form.ShowDialog()
if ($dialogResult -ne [System.Windows.Forms.DialogResult]::OK) {
  $box.Clear(); $form.Dispose(); $menu.Dispose(); exit 1
}
$value = $box.Text
if (-not (& $validator $value)) { $box.Clear(); $value = $null; $form.Dispose(); $menu.Dispose(); exit 1 }
$bytes = [Text.Encoding]::UTF8.GetBytes($value)
try {
  $stdout = [Console]::OpenStandardOutput()
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
} finally {
  [Array]::Clear($bytes, 0, $bytes.Length)
  $box.Clear(); $value = $null; $stdout = $null
  $form.Dispose(); $menu.Dispose()
}
`;

export function testNativeTokenDialog(spawn = spawnSync) {
  const env = { ...process.env, GFS_D1_TOKEN_DIALOG_TEST: "YES" };
  const result = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-STA", "-Command", tokenDialogScript], {
    cwd: RESTORE_ROOT, env, encoding: null, windowsHide: false, maxBuffer: 8192, stdio: ["ignore", "pipe", "ignore"]
  });
  return !result.error && result.status === 0 && Buffer.isBuffer(result.stdout) && result.stdout.toString("ascii") === "SYNTHETIC_TOKEN_DIALOG_PASS";
}

function readApiTokenSecurely() {
  if (!testNativeTokenDialog()) throw new Error("RESTORE_API_TOKEN_DIALOG_SELF_TEST_FAILED");
  const env = { ...process.env };
  delete env.GFS_D1_TOKEN_DIALOG_TEST;
  const result = spawnSync("powershell.exe", ["-NoLogo", "-NoProfile", "-STA", "-Command", tokenDialogScript], {
    cwd: RESTORE_ROOT, env, encoding: null, windowsHide: false, maxBuffer: 8192, stdio: ["ignore", "pipe", "inherit"]
  });
  if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout)) throw new Error("RESTORE_API_TOKEN_PROMPT_FAILED");
  const token = result.stdout;
  result.stdout = Buffer.alloc(0);
  if (!validateApiTokenBuffer(token)) {
    token.fill(0);
    throw new Error("RESTORE_API_TOKEN_INVALID");
  }
  return token;
}

export function validateApiTokenBuffer(token) {
  if (!Buffer.isBuffer(token) || token.length < 24 || token.length > 4096) return false;
  for (const byte of token) {
    if (!((byte >= 48 && byte <= 57) || (byte >= 65 && byte <= 90) || (byte >= 97 && byte <= 122) || byte === 45 || byte === 46 || byte === 95)) return false;
  }
  return true;
}

export function snapshotSql(sql) {
  // D1 dump table order is not dependency order; validate all FKs after loading.
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  let stage = "EXECUTE";
  try {
    db.exec(sql);
    stage = "CHECK";
    const quick = db.prepare("PRAGMA quick_check").all();
    const foreignKeys = db.prepare("PRAGMA foreign_key_check").all();
    if (quick.length !== 1 || Object.values(quick[0])[0] !== "ok") throw new Error("SNAPSHOT_QUICK_CHECK_FAILED");
    if (foreignKeys.length) throw new Error("SNAPSHOT_FOREIGN_KEY_CHECK_FAILED");
    const schema = db.prepare(SCHEMA_SQL).all();
    const tables = schema.filter((row) => row.type === "table").map((row) => row.name);
    const countsSql = tables.map((name) => `SELECT '${name.replaceAll("'", "''")}' AS name,COUNT(*) AS count FROM ${quote(name)}`).join(" UNION ALL ");
    const counts = db.prepare(countsSql).all();
    const foreignKeyEdges = tables.flatMap((name) => db.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all().map((row) => ({ child: name, parent: row.table })));
    stage = "FINANCIAL";
    const financial = db.prepare(FINANCIAL_SQL).all();
    return { schema, counts, financial, foreignKeys: foreignKeyEdges, countsSql, schemaHash: fingerprint(schema), financialHash: fingerprint(financial), rows: counts.reduce((total, row) => total + row.count, 0), tables: tables.length };
  } catch (error) {
    if (/^SNAPSHOT_[A-Z_]+$/.test(error?.message ?? "")) throw error;
    const categories = [[/no such function/i, "FUNCTION_UNAVAILABLE"], [/no such table/i, "TABLE_MISSING"], [/already exists/i, "OBJECT_EXISTS"], [/FOREIGN KEY constraint/i, "FOREIGN_KEY"], [/UNIQUE constraint/i, "UNIQUE"], [/CHECK constraint/i, "CHECK"], [/syntax error/i, "SYNTAX"], [/not authorized/i, "AUTHORIZATION"], [/unsafe use/i, "UNSAFE_FUNCTION"]];
    const category = categories.find(([pattern]) => pattern.test(error?.message ?? ""))?.[1];
    if (category === "TABLE_MISSING") {
      const missing = error.message.match(/no such table: (?:main\.)?([A-Za-z_][A-Za-z0-9_]*)$/i)?.[1];
      const known = ["sqlite_sequence", "orders", "payments", "payment_methods", "payment_receipts", "cod_order_details", "cod_mo_receipts", "cod_historical_mo_receipts", "cod_mo_reference_claims", "audit_log", "customers", "outbox_jobs", "_cf_KV"];
      if (known.includes(missing)) throw new Error(`SNAPSHOT_SQL_${stage}_MISSING_${missing.toUpperCase()}`);
    }
    if (category) throw new Error(`SNAPSHOT_SQL_${stage}_${category}`);
    throw new Error("SNAPSHOT_SQL_MEMORY_RESTORE_FAILED");
  } finally { db.close(); }
}

export function verifyRestoreArtifact(targetName, artifact, sha256) {
  const profile = RESTORE_TARGETS[targetName];
  if (!profile || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,100}\.gfsenc$/.test(artifact ?? "") || !/^[a-f0-9]{64}$/.test(sha256 ?? "") || (profile.artifact && artifact !== profile.artifact) || (profile.sha256 && sha256 !== profile.sha256) || (profile.artifactPattern && !profile.artifactPattern.test(artifact))) throw new Error("RESTORE_ARTIFACT_METADATA_INVALID");
  return true;
}

function sqlStatements(buffer) {
  const statements = [];
  let start = 0;
  let quote = 0;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < buffer.length; i++) {
    const byte = buffer[i];
    const next = buffer[i + 1];
    if (lineComment) { if (byte === 10) lineComment = false; continue; }
    if (blockComment) { if (byte === 42 && next === 47) { blockComment = false; i++; } continue; }
    if (quote) {
      if (byte === quote) {
        if (next === quote) i++;
        else quote = 0;
      } else if (quote === 91 && byte === 93) {
        if (next === 93) i++;
        else quote = 0;
      }
      continue;
    }
    if (byte === 45 && next === 45) { lineComment = true; i++; continue; }
    if (byte === 47 && next === 42) { blockComment = true; i++; continue; }
    if (byte === 39 || byte === 34 || byte === 96 || byte === 91) { quote = byte; continue; }
    if (byte === 59) { statements.push([start, i + 1]); start = i + 1; }
  }
  if (quote || blockComment) throw new Error("RESTORE_DUMP_SQL_LEX_FAILED");
  if (start < buffer.length) statements.push([start, buffer.length]);
  return statements.filter(([from, to]) => buffer.subarray(from, to).some((byte) => byte > 32));
}

function firstSqlWord(buffer, from, to) {
  let i = from;
  if (i === 0 && buffer[i] === 239 && buffer[i + 1] === 187 && buffer[i + 2] === 191) i += 3;
  while (i < to) {
    while (i < to && buffer[i] <= 32) i++;
    if (buffer[i] === 45 && buffer[i + 1] === 45) { while (i < to && buffer[i] !== 10) i++; continue; }
    if (buffer[i] === 47 && buffer[i + 1] === 42) {
      i += 2;
      while (i + 1 < to && !(buffer[i] === 42 && buffer[i + 1] === 47)) i++;
      if (i + 1 >= to) throw new Error("RESTORE_DUMP_SQL_LEX_FAILED");
      i += 2;
      continue;
    }
    break;
  }
  const start = i;
  while (i < to && ((buffer[i] >= 65 && buffer[i] <= 90) || (buffer[i] >= 97 && buffer[i] <= 122) || buffer[i] === 95)) i++;
  return buffer.toString("ascii", start, i).toUpperCase();
}

function isCreateTable(buffer, range) {
  const [from, to] = range;
  if (firstSqlWord(buffer, from, to) !== "CREATE") return false;
  let i = from;
  const readWord = () => {
    while (i < to) {
      if (i === 0 && buffer[i] === 239 && buffer[i + 1] === 187 && buffer[i + 2] === 191) { i += 3; continue; }
      while (i < to && buffer[i] <= 32) i++;
      if (buffer[i] === 45 && buffer[i + 1] === 45) { while (i < to && buffer[i] !== 10) i++; continue; }
      if (buffer[i] === 47 && buffer[i + 1] === 42) { i += 2; while (i + 1 < to && !(buffer[i] === 42 && buffer[i + 1] === 47)) i++; i += 2; continue; }
      break;
    }
    const start = i;
    while (i < to && ((buffer[i] >= 65 && buffer[i] <= 90) || (buffer[i] >= 97 && buffer[i] <= 122) || buffer[i] === 95)) i++;
    return buffer.toString("ascii", start, i).toUpperCase();
  };
  if (readWord() !== "CREATE") return false;
  let word = readWord();
  if (word === "TEMP" || word === "TEMPORARY") word = readWord();
  return word === "TABLE";
}

function isCreateTrigger(buffer, range) {
  const [from, to] = range;
  return /^\s*(?:(?:--[^\n]*(?:\n|$))|(?:\/\*[\s\S]*?\*\/\s*))*CREATE\s+(?:(?:TEMP|TEMPORARY)\s+)?TRIGGER\b/i.test(buffer.toString("ascii", from, Math.min(to, from + 512)));
}

function readSqlToken(buffer, offset, limit) {
  let i = offset;
  while (i < limit) {
    while (i < limit && buffer[i] <= 32) i++;
    if (buffer[i] === 45 && buffer[i + 1] === 45) { while (i < limit && buffer[i] !== 10) i++; continue; }
    if (buffer[i] === 47 && buffer[i + 1] === 42) { i += 2; while (i + 1 < limit && !(buffer[i] === 42 && buffer[i + 1] === 47)) i++; i += 2; continue; }
    break;
  }
  const start = i;
  const quote = buffer[i] === 34 || buffer[i] === 96 ? buffer[i] : buffer[i] === 91 ? 93 : 0;
  if (quote) {
    i++;
    while (i < limit) {
      if (buffer[i] === quote) {
        if (buffer[i + 1] === quote) i += 2;
        else { i++; break; }
      } else i++;
    }
    const end = i - (buffer[i - 1] === quote ? 1 : 0);
    return { token: buffer.toString("utf8", start + 1, end).toLowerCase(), next: i };
  }
  while (i < limit && buffer[i] > 32 && ![40, 41, 44, 59].includes(buffer[i])) i++;
  return { token: buffer.toString("utf8", start, i).toLowerCase(), next: i };
}

function insertTarget(buffer, range) {
  let [from, to] = range;
  let token = readSqlToken(buffer, from, to);
  if (token.token !== "insert") return null;
  from = token.next;
  token = readSqlToken(buffer, from, to);
  if (token.token === "or") {
    from = readSqlToken(buffer, token.next, to).next;
    token = readSqlToken(buffer, from, to);
  }
  if (token.token !== "into") return null;
  token = readSqlToken(buffer, token.next, to);
  return token.token.split(".").at(-1) || null;
}

function deleteTarget(buffer, range) {
  let [from, to] = range;
  let token = readSqlToken(buffer, from, to);
  if (token.token !== "delete") return null;
  token = readSqlToken(buffer, token.next, to);
  if (token.token !== "from") return null;
  token = readSqlToken(buffer, token.next, to);
  return token.token.split(".").at(-1) || null;
}

function createTableTarget(buffer, range) {
  let [from, to] = range;
  let token = readSqlToken(buffer, from, to);
  if (token.token !== "create") return null;
  from = token.next;
  token = readSqlToken(buffer, from, to);
  if (token.token === "temp" || token.token === "temporary") { from = token.next; token = readSqlToken(buffer, from, to); }
  if (token.token !== "table") return null;
  from = token.next;
  token = readSqlToken(buffer, from, to);
  if (token.token === "if") {
    from = readSqlToken(buffer, token.next, to).next;
    from = readSqlToken(buffer, from, to).next;
    token = readSqlToken(buffer, from, to);
  }
  return token.token.split(".").at(-1) || null;
}

function foreignKeyTableOrder(tables, foreignKeyEdges) {
  const dependencies = new Map(tables.map((name) => [name.toLowerCase(), new Set()]));
  for (const edge of foreignKeyEdges) dependencies.get(edge.child.toLowerCase())?.add(edge.parent.toLowerCase());
  const state = new Map();
  const ordered = [];
  const visit = (name) => {
    if (state.get(name) === 2) return;
    if (state.get(name) === 1) throw new Error("RESTORE_SCHEMA_FK_CYCLE");
    state.set(name, 1);
    for (const parent of dependencies.get(name) ?? []) if (dependencies.has(parent)) visit(parent);
    state.set(name, 2);
    ordered.push(name);
  };
  for (const name of dependencies.keys()) visit(name);
  return ordered;
}

function acceptWithWrangler(expected) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const config = resolve(root, targetProfile.config);
  const wrangler = resolve(root, "node_modules/wrangler/bin/wrangler.js");
  const query = (stage, sql) => {
    const result = spawnSync(process.execPath, [wrangler, "d1", "execute", TARGET, "--remote", "--json", "--command", sql, "--config", config], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 600_000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error || result.status !== 0) throw new Error(`RESTORE_ACCEPT_${stage}_READ_FAILED`);
    let data;
    try { data = JSON.parse(result.stdout); } catch { throw new Error(`RESTORE_ACCEPT_${stage}_READ_INVALID`); }
    if (!Array.isArray(data) || data.length !== 1 || data[0].success !== true || !Array.isArray(data[0].results)) throw new Error(`RESTORE_ACCEPT_${stage}_READ_INVALID`);
    return data[0].results;
  };
  const schema = query("SCHEMA", SCHEMA_SQL);
  const quick = query("QUICK_CHECK", "PRAGMA quick_check");
  const foreignKeys = query("FOREIGN_KEY", "PRAGMA foreign_key_check");
  const countSql = `SELECT ${expected.counts.map(({ name }) => `(SELECT COUNT(*) FROM ${quote(name)}) AS ${quote(name)}`).join(",")}`;
  const countRows = query("COUNTS", countSql);
  if (countRows.length !== 1) throw new Error("RESTORE_ACCEPT_COUNTS_READ_INVALID");
  const counts = expected.counts.map(({ name }) => ({ name, count: countRows[0][name] }));
  const financial = query("FINANCIAL", FINANCIAL_SQL);
  if (Object.values(quick[0] ?? {})[0] !== "ok" || foreignKeys.length || fingerprint(schema) !== expected.schemaHash || fingerprint(counts) !== fingerprint(expected.counts) || fingerprint(financial) !== expected.financialHash) throw new Error("RESTORE_ACCEPTANCE_MISMATCH");
  return { tables: schema.filter((row) => row.type === "table").length, rows: counts.reduce((total, row) => total + row.count, 0), quickCheck: "ok", fkViolations: 0 };
}

export function prepareD1ImportSql(plaintext, foreignKeyEdges = []) {
  const statements = sqlStatements(plaintext);
  const schema = statements.filter((range) => isCreateTable(plaintext, range));
  if (schema.length === 0) throw new Error("RESTORE_DUMP_SCHEMA_MISSING");
  const inserts = new Map();
  const deletes = [];
  const other = [];
  let inTrigger = false;
  for (const range of statements) {
    if (isCreateTable(plaintext, range)) continue;
    if (isCreateTrigger(plaintext, range)) inTrigger = true;
    const first = firstSqlWord(plaintext, range[0], range[1]);
    if (inTrigger) {
      other.push(range);
      if (first === "END") inTrigger = false;
      continue;
    }
    const target = insertTarget(plaintext, range);
    if (target) {
      if (!inserts.has(target)) inserts.set(target, []);
      inserts.get(target).push(range);
    } else {
      if (first === "DELETE") {
        if (deleteTarget(plaintext, range) !== "sqlite_sequence") throw new Error("RESTORE_DUMP_UNSUPPORTED_DML_DELETE");
        deletes.push(range);
        continue;
      }
      if (["UPDATE", "REPLACE"].includes(first)) throw new Error(`RESTORE_DUMP_UNSUPPORTED_DML_${first}`);
      other.push(range);
    }
  }
  if (inTrigger) throw new Error("RESTORE_DUMP_TRIGGER_LEX_FAILED");
  const tableOrder = foreignKeyTableOrder(schema.map((range) => createTableTarget(plaintext, range)).filter(Boolean), foreignKeyEdges);
  const rows = [...tableOrder.flatMap((name) => inserts.get(name) ?? []), ...[...inserts].filter(([name]) => !tableOrder.includes(name)).flatMap(([, ranges]) => ranges)];
  const preamble = Buffer.from("PRAGMA defer_foreign_keys=ON;\n", "ascii");
  const prepared = Buffer.allocUnsafe(preamble.length + plaintext.length + 3);
  let offset = preamble.copy(prepared);
  for (const group of [schema, deletes, rows, other]) {
    for (const [from, to] of group) {
      plaintext.copy(prepared, offset, from, to);
      offset += to - from;
    }
    prepared[offset++] = 10;
  }
  return prepared.subarray(0, offset);
}

export function validateDeferredImport(sql, expected) {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  try {
    db.exec("PRAGMA foreign_keys=ON; BEGIN;");
    db.exec(sql);
    db.exec("COMMIT;");
    const quick = db.prepare("PRAGMA quick_check").all();
    const foreignKeys = db.prepare("PRAGMA foreign_key_check").all();
    const schema = db.prepare(SCHEMA_SQL).all();
    const tables = schema.filter((row) => row.type === "table").map((row) => row.name);
    const countsSql = tables.map((name) => `SELECT '${name.replaceAll("'", "''")}' AS name,COUNT(*) AS count FROM ${quote(name)}`).join(" UNION ALL ");
    const counts = db.prepare(countsSql).all();
    const financial = db.prepare(FINANCIAL_SQL).all();
    if (quick.length !== 1 || Object.values(quick[0])[0] !== "ok" || foreignKeys.length || fingerprint(schema) !== expected.schemaHash || fingerprint(counts) !== fingerprint(expected.counts) || fingerprint(financial) !== expected.financialHash) throw new Error("RESTORE_DEFERRED_IMPORT_VALIDATION_FAILED");
    return { tables: tables.length, rows: counts.reduce((total, row) => total + row.count, 0), schemaHash: fingerprint(schema), financialHash: fingerprint(financial) };
  } catch (error) {
    if (/^RESTORE_DEFERRED_IMPORT_[A-Z_]+$/.test(error?.message ?? "")) throw error;
    const categories = [[/no such table/i, "TABLE_MISSING"], [/FOREIGN KEY constraint/i, "FOREIGN_KEY"], [/UNIQUE constraint/i, "UNIQUE"], [/CHECK constraint/i, "CHECK"], [/syntax error/i, "SYNTAX"]];
    const category = categories.find(([pattern]) => pattern.test(error?.message ?? ""))?.[1];
    throw new Error(category ? `RESTORE_DEFERRED_IMPORT_${category}` : "RESTORE_DEFERRED_IMPORT_FAILED");
  } finally { db.close(); }
}

async function loadSnapshot() {
  verifyRestoreTarget(ACCOUNT, TARGET, TARGET_ID);
  verifyRestoreArtifact(TARGET, ARTIFACT, SHA256);
  const root = resolve(process.env.LOCALAPPDATA ?? "", "GFS-Orderflow-D1Vault");
  await assertVault(root);
  const path = resolve(root, ARTIFACT);
  await assertVaultFile(path);
  await verifyCiphertextHash(path, SHA256);
  const container = await readFile(path);
  let plaintext;
  try {
    if (createHash("sha256").update(container).digest("hex") !== SHA256) throw new Error("RESTORE_CIPHERTEXT_HASH_MISMATCH");
    plaintext = decryptBuffer(container);
    const snapshot = snapshotSql(plaintext.toString("utf8"));
    process.stdout.write(`snapshot=PASS; ciphertext_hash=PASS; decrypt=CurrentUser_DPAPI; tables=${snapshot.tables}; aggregate_rows=${snapshot.rows}; schema_sha256=${snapshot.schemaHash}; financial_sha256=${snapshot.financialHash}; quick_check=ok; fk_violations=0; plaintext_files=0\n`);
    return { plaintext, snapshot };
  } catch (error) { plaintext?.fill(0); throw error; }
  finally { container.fill(0); }
}

export function createRestoreApi(token, fetchImpl = fetch, timeoutMs = 120_000) {
  if (!validateApiTokenBuffer(token)) throw new Error("RESTORE_API_TOKEN_BUFFER_REQUIRED");
  return async (suffix, body) => {
    let response;
    let authorization;
    const headers = new Headers({ "Content-Type": "application/json" });
    try {
      authorization = `Bearer ${token.toString("utf8")}`;
      headers.set("Authorization", authorization);
      response = await fetchImpl(`https://api.cloudflare.com/client/v4${suffix}`, {
        method: body ? "POST" : "GET", redirect: "error", headers,
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(timeoutMs)
      });
    } catch { throw new Error("RESTORE_API_TRANSPORT_FAILED"); }
    finally { headers.delete("Authorization"); authorization = ""; }
    let json;
    try { json = await response.json(); } catch { throw new Error("RESTORE_API_INVALID_JSON"); }
    if (!response.ok || json.success !== true) throw new Error(`RESTORE_API_HTTP_${response.status}`);
    return json.result;
  };
}

export async function uploadSnapshot(api, plaintext, fetchImpl = fetch, knownTables = [], { pollIntervalMs = 1_000, pollLimit = 120 } = {}) {
  const endpoint = `/accounts/${ACCOUNT}/d1/database/${TARGET_ID}/import`;
  const etag = createHash("md5").update(plaintext).digest("hex");
  let result = await api(endpoint, { action: "init", etag });
  if (result.upload_url) {
    const url = new URL(result.upload_url);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".r2.cloudflarestorage.com") || url.username || url.password) throw new Error("RESTORE_UPLOAD_HOST_REJECTED");
    let response;
    try { response = await fetchImpl(url, { method: "PUT", redirect: "error", headers: { "Content-Length": String(plaintext.length) }, body: plaintext, signal: AbortSignal.timeout(600_000) }); }
    catch { throw new Error("RESTORE_UPLOAD_OUTCOME_UNKNOWN"); }
    if (response.status !== 200 || response.headers.get("etag")?.replaceAll('"', "") !== etag) throw new Error("RESTORE_UPLOAD_ETAG_MISMATCH");
    if (typeof result.filename !== "string" || !result.filename) throw new Error("RESTORE_UPLOAD_FILENAME_MISSING");
    try { result = await api(endpoint, { action: "ingest", filename: result.filename, etag }); }
    catch { throw new Error("RESTORE_IMPORT_OUTCOME_UNKNOWN"); }
  }
  for (let attempt = 0; attempt < pollLimit; attempt++) {
    if (result.success !== true || result.status === "error") {
      const text = typeof result.error === "string" ? result.error : "";
      const missing = text.match(/no such table:\s*(?:main\.)?([A-Za-z_][A-Za-z0-9_]*)/i)?.[1];
      if (missing) {
        const known = knownTables.find((name) => name.toLowerCase() === missing.toLowerCase());
        throw new Error(known ? `RESTORE_INGEST_SQL_TABLE_MISSING_${known.toUpperCase()}` : "RESTORE_INGEST_SQL_TABLE_MISSING_UNEXPECTED");
      }
      const categories = [[/no such table/i, "SQL_TABLE_MISSING"], [/foreign key/i, "SQL_FOREIGN_KEY"], [/syntax error/i, "SQL_SYNTAX"], [/limit|too large/i, "SIZE_OR_QUERY_LIMIT"]];
      const category = categories.find(([pattern]) => pattern.test(text))?.[1] ?? "UNCLASSIFIED";
      throw new Error(`RESTORE_INGEST_${category}`);
    }
    if (result.status === "complete") return;
    if (typeof result.at_bookmark !== "string") throw new Error("RESTORE_IMPORT_OUTCOME_UNKNOWN");
    if (attempt > 0 && pollIntervalMs > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, pollIntervalMs));
    try { result = await api(endpoint, { action: "poll", current_bookmark: result.at_bookmark }); }
    catch { throw new Error("RESTORE_IMPORT_OUTCOME_UNKNOWN"); }
  }
  throw new Error("RESTORE_IMPORT_OUTCOME_UNKNOWN");
}

async function restore(migrationVersion) {
  requireFep004Target();
  verifyRestoreTarget(ACCOUNT, TARGET, TARGET_ID);
  const verifiedAt = Date.parse(process.env.GFS_D1_BROWSER_IDENTITY_VERIFIED_AT ?? "");
  if (process.env.GFS_D1_ISOLATED_RESTORE_AUTHORIZED !== "YES" || process.env.GFS_D1_RESTORE_ISOLATION_VERIFIED !== "YES" || !Number.isFinite(verifiedAt) || verifiedAt > Date.now() || Date.now() - verifiedAt > 300_000) throw new Error("RESTORE_FRESH_BROWSER_APPROVAL_REQUIRED");
  const migrationIndex = MIGRATIONS.findIndex(([version]) => version === migrationVersion);
  if (migrationVersion && (migrationIndex < 0 || process.env.GFS_D1_ISOLATED_MIGRATION_AUTHORIZED !== migrationVersion)) throw new Error("EXACT_ISOLATED_MIGRATION_APPROVAL_REQUIRED");
  assertCurrentAccountAndEmptyTarget();
  const { plaintext, snapshot } = await loadSnapshot();
  let apiToken;
  try {
    apiToken = readApiTokenSecurely();
    const api = createRestoreApi(apiToken);
    const query = async (sql) => {
      const result = await api(`/accounts/${ACCOUNT}/d1/database/${TARGET_ID}/query`, { sql });
      if (!Array.isArray(result) || result.length !== 1 || result[0].success !== true || !Array.isArray(result[0].results)) throw new Error("RESTORE_QUERY_INVALID");
      return result[0].results;
    };
    const accept = async (expected) => acceptWithWrangler(expected);
    if (migrationVersion) {
      const texts = [];
      for (const [version, filename, expectedHash] of MIGRATIONS.slice(0, migrationIndex + 1)) {
        const bytes = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), "../migrations", filename));
        const hash = createHash("sha256").update(bytes).digest("hex");
        if (expectedHash && hash !== expectedHash) throw new Error("ISOLATED_MIGRATION_CHECKSUM_MISMATCH");
        texts.push(bytes.toString("utf8"));
        process.stdout.write(`migration_source=${version}; sha256=${hash}; checksum=${expectedHash ? "PASS" : "RECORDED"}\n`);
      }
      const baseSql = plaintext.toString("utf8");
      const before = migrationIndex === 0 ? snapshot : snapshotSql(baseSql + "\n" + texts.slice(0, -1).join("\n"));
      const expected = snapshotSql(baseSql + "\n" + texts.join("\n"));
      if (expected.financialHash !== snapshot.financialHash) throw new Error("ISOLATED_MIGRATION_FINANCIAL_CHANGE");
      await accept(before);
      const sql = Buffer.from(texts.at(-1), "utf8");
       try { await uploadSnapshot(api, sql, fetch, expected.schema.filter((row) => row.type === "table").map((row) => row.name)); } finally { sql.fill(0); }
      await accept(expected);
      process.stdout.write(`isolated_migration=${migrationVersion}; result=PASS; schema_counts_constraints_financial=PASS; tables=${expected.tables}; aggregate_rows=${expected.rows}; quick_check=ok; fk_violations=0; production_writes=0; plaintext_files=0\n`);
    } else {
      const empty = await query("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*'");
      if (empty[0]?.count !== 0) throw new Error("RESTORE_TARGET_NOT_EMPTY");
      process.stdout.write("restore_account_identity=PASS; exact_target=PASS; target_empty=PASS; production_writes=0\n");
      const importSql = prepareD1ImportSql(plaintext, snapshot.foreignKeys);
      try {
        validateDeferredImport(importSql.toString("utf8"), snapshot);
        process.stdout.write("deferred_foreign_key_import_preflight=PASS; schema_counts_financial=PASS; quick_check=ok; fk_violations=0\n");
        await uploadSnapshot(api, importSql, fetch, snapshot.schema.filter((row) => row.type === "table").map((row) => row.name));
      }
      finally { importSql.fill(0); }
      await accept(snapshot);
      process.stdout.write(`isolated_restore=PASS; tables=${snapshot.tables}; aggregate_rows=${snapshot.rows}; schema_counts_constraints_financial=PASS; quick_check=ok; fk_violations=0; production_writes=0; plaintext_files=0; migrations_applied=0\n`);
    }
  } finally { apiToken?.fill(0); plaintext.fill(0); }
}

async function verifyCandidateIsolation(only) {
  const token = readApiTokenSecurely();
  try {
    const api = createRestoreApi(token);
    const account = await api(`/accounts/${ACCOUNT}`);
    const user = await api("/user");
    if (account.id !== ACCOUNT || account.name !== "Get Free Seeds" || user.email !== "gisupp@gmail.com") throw new Error("WORKER_ISOLATION_ACCOUNT_MISMATCH");
    const candidates = [["API", "getfreeseeds-api-wa-test"], ["ADMIN", "getfreeseeds-admin-wa-test"]].filter(([label]) => !only || label === only);
    for (const [label, name] of candidates) {
      const worker = await api(`/accounts/${ACCOUNT}/workers/workers/${name}`);
      const subdomain = worker.subdomain && typeof worker.subdomain === "object" ? worker.subdomain : {};
      if (subdomain.enabled !== true || subdomain.previews_enabled !== false) throw new Error(`WORKER_${label}_PROTECTED_PREVIEW_SETTINGS_MISMATCH`);
    }
    process.stdout.write(`candidate_host_settings=PASS; cloudflare_account=PASS; ${candidates.map(([label]) => `${label.toLowerCase()}_workers_dev=true; ${label.toLowerCase()}_preview_urls=false`).join("; ")}; production_writes=0\n`);
  } finally { token.fill(0); }
}

async function verifyProductionApiHost() {
  const token = readApiTokenSecurely();
  try {
    const api = createRestoreApi(token);
    const account = await api(`/accounts/${ACCOUNT}`);
    const user = await api("/user");
    if (account.id !== ACCOUNT || account.name !== "Get Free Seeds" || user.email !== "gisupp@gmail.com") throw new Error("PRODUCTION_HOST_ACCOUNT_MISMATCH");
    const worker = await api(`/accounts/${ACCOUNT}/workers/workers/getfreeseeds-api-staging`);
    const subdomain = worker.subdomain && typeof worker.subdomain === "object" ? worker.subdomain : {};
    process.stdout.write(`production_api_host_readback=PASS; account=GetFreeSeeds; workers_dev=${subdomain.enabled === true}; preview_urls=${subdomain.previews_enabled === true}; production_write=0\n`);
  } finally { token.fill(0); }
}

export async function disableProductionApiPreviews(api) {
  const subdomainPath = `/accounts/${ACCOUNT}/workers/workers/getfreeseeds-api-staging`;
  const current = await api(subdomainPath);
  if (current.subdomain?.enabled !== true || current.subdomain?.previews_enabled !== true) throw new Error("PRODUCTION_API_PREVIEW_PRECONDITION_FAILED");
  await api(`/accounts/${ACCOUNT}/workers/scripts/getfreeseeds-api-staging/subdomain`, { enabled: true, previews_enabled: false });
  const verified = await api(subdomainPath);
  if (verified.subdomain?.enabled !== true || verified.subdomain?.previews_enabled !== false) throw new Error("PRODUCTION_API_PREVIEW_POSTCHECK_FAILED");
  return { workersDevEnabled: true, previewsEnabled: false };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === "verify-candidate-isolation") {
      await verifyCandidateIsolation();
    } else if (process.argv[2] === "test-token-dialog") {
      const passed = testNativeTokenDialog();
      process.stdout.write(`native_token_dialog_synthetic=${passed ? "PASS" : "FAIL"}; checks=5; actual_credential_read=0\n`);
      if (!passed) process.exitCode = 1;
    } else if (process.argv[2] === "verify-api-candidate") {
      await verifyCandidateIsolation("API");
    } else if (process.argv[2] === "verify-admin-candidate") {
      await verifyCandidateIsolation("ADMIN");
    } else if (process.argv[2] === "verify-production-api-host") {
      await verifyProductionApiHost();
    } else if (process.argv[2] === "disable-production-api-previews") {
      const token = readApiTokenSecurely();
      try {
        const api = createRestoreApi(token);
        const account = await api(`/accounts/${ACCOUNT}`);
        const user = await api("/user");
        if (account.id !== ACCOUNT || account.name !== "Get Free Seeds" || user.email !== "gisupp@gmail.com") throw new Error("PRODUCTION_HOST_ACCOUNT_MISMATCH");
        const changed = await disableProductionApiPreviews(api);
        process.stdout.write(`production_api_preview_hardening=PASS; workers_dev=${changed.workersDevEnabled}; preview_urls=${changed.previewsEnabled}; routes_callbacks_bindings_changed=0\n`);
      } finally { token.fill(0); }
    } else if (process.argv[2] === "accept-migrated") {
      const { plaintext } = await loadSnapshot();
      try {
        const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
        const texts = [];
        for (const [, file, expectedHash] of MIGRATIONS) {
          const bytes = await readFile(resolve(root, "migrations", file));
          if (createHash("sha256").update(bytes).digest("hex") !== expectedHash) { bytes.fill(0); throw new Error("MIGRATION_SOURCE_HASH_MISMATCH"); }
          texts.push(bytes.toString("utf8"));
          bytes.fill(0);
        }
        const expected = snapshotSql(`${plaintext.toString("utf8")}\n${texts.join("\n")}`);
        const accepted = acceptWithWrangler(expected);
        process.stdout.write(`isolated_migration_chain_acceptance=PASS; migrations=0049,unchanged0050,0051,0052; tables=${accepted.tables}; aggregate_rows=${accepted.rows}; schema_counts_financial=PASS; quick_check=ok; fk_violations=0; production_writes=0; plaintext_files=0\n`);
      } finally { plaintext.fill(0); }
    } else if (process.argv[2] === "accept-restored") {
      const { plaintext, snapshot } = await loadSnapshot();
      try {
        const accepted = acceptWithWrangler(snapshot);
        process.stdout.write(`isolated_restore_acceptance=PASS; tables=${accepted.tables}; aggregate_rows=${accepted.rows}; schema_counts_financial=PASS; quick_check=ok; fk_violations=0; plaintext_files=0\n`);
      } finally { plaintext.fill(0); }
    } else if (process.argv[2] === "status") {
      const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
      const result = spawnSync(process.execPath, [resolve(root, "node_modules/wrangler/bin/wrangler.js"), "d1", "execute", TARGET, "--remote", "--json", "--config", resolve(root, targetProfile.config), "--command", `${SCHEMA_SQL}; PRAGMA quick_check; PRAGMA foreign_key_check;`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 120_000, maxBuffer: 1024 * 1024 });
      if (result.status !== 0) throw new Error("RESTORE_STATUS_READ_FAILED");
      const data = JSON.parse(result.stdout);
      if (data.length !== 3 || data.some((row) => row.success !== true)) throw new Error("RESTORE_STATUS_READ_INVALID");
      const schema = data[0].results;
      process.stdout.write(`isolated_target_status=READ_ONLY; application_schema_objects=${schema.length}; application_tables=${schema.filter((row) => row.type === "table").length}; migration_tables_present=${schema.filter((row) => ["cod_schema_migrations", "d1_migrations"].includes(row.name)).length}; schema_sha256=${fingerprint(schema)}; quick_check_ok=${Object.values(data[1].results[0] ?? {})[0] === "ok"}; fk_violations=${data[2].results.length}; rows_written=${data.reduce((count, row) => count + (row.meta?.rows_written ?? 0), 0)}\n`);
    } else if (process.argv[2] === "inspect") {
      const { plaintext } = await loadSnapshot();
      plaintext.fill(0);
    } else if (process.argv[2] === "inspect-migrations") {
      const { plaintext, snapshot } = await loadSnapshot();
      try {
        const texts = [];
        for (const [version, filename, expectedHash] of MIGRATIONS) {
          const bytes = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), "../migrations", filename));
          const hash = createHash("sha256").update(bytes).digest("hex");
          if (expectedHash && hash !== expectedHash) throw new Error("ISOLATED_MIGRATION_CHECKSUM_MISMATCH");
          texts.push(bytes.toString("utf8"));
          const expected = snapshotSql(plaintext.toString("utf8") + "\n" + texts.join("\n"));
          if (expected.financialHash !== snapshot.financialHash) throw new Error("ISOLATED_MIGRATION_FINANCIAL_CHANGE");
          process.stdout.write(`snapshot_migration=${version}; sha256=${hash}; result=PASS; tables=${expected.tables}; aggregate_rows=${expected.rows}; financial_unchanged=PASS; quick_check=ok; fk_violations=0; cloud_writes=0\n`);
        }
      } finally { plaintext.fill(0); }
    } else if (process.argv[2] === "inspect-ordering") {
      const { plaintext, snapshot } = await loadSnapshot();
      try {
        const sql = plaintext.toString("utf8");
        const importSql = prepareD1ImportSql(plaintext, snapshot.foreignKeys);
        const deferred = validateDeferredImport(importSql.toString("utf8"), snapshot);
        const preparedSql = importSql.toString("utf8");
        const preparedOrdersDdl = preparedSql.search(/\bCREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:"orders"|`orders`|\[orders\]|orders\b)/i);
        const preparedFirstInsert = preparedSql.search(/\bINSERT(?:\s+OR\s+\w+)?\s+INTO\b/i);
        const create = sql.search(/\bCREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:"orders"|`orders`|\[orders\]|orders\b)/i);
        const insert = sql.search(/\bINSERT(?:\s+OR\s+\w+)?\s+INTO\s+(?:"orders"|`orders`|\[orders\]|orders\b)/i);
        const referencesOrders = snapshot.schema.filter((row) => row.type === "table" && /\bREFERENCES\s+(?:"orders"|`orders`|\[orders\]|orders\b)/i.test(row.sql ?? ""));
        const insertedBeforeOrdersTable = referencesOrders.filter((row) => {
          const name = row.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const firstInsert = sql.search(new RegExp(`\\bINSERT(?:\\s+OR\\s+\\w+)?\\s+INTO\\s+(?:"${name}"|\`${name}\`|\\[${name}\\]|${name}\\b)`, "i"));
          return firstInsert >= 0 && create >= 0 && firstInsert < create;
        });
        const createCount = [...sql.matchAll(/\bCREATE\s+TABLE\b/gi)].length;
        const insertCount = [...sql.matchAll(/\bINSERT(?:\s+OR\s+\w+)?\s+INTO\b/gi)].length;
        process.stdout.write(`dump_ordering=PASS; create_table_statements=${createCount}; insert_statements=${insertCount}; original_orders_ddl_precedes_own_insert=${create >= 0 && insert >= 0 && create < insert}; referencing_tables=${referencesOrders.length}; original_referencing_table_inserts_before_orders_ddl=${insertedBeforeOrdersTable.length}; prepared_orders_ddl_precedes_all_inserts=${preparedOrdersDdl >= 0 && preparedOrdersDdl < preparedFirstInsert}; prepared_schema_tables=${deferred.tables}; prepared_aggregate_rows=${deferred.rows}; prepared_schema_hash_match=${deferred.schemaHash === snapshot.schemaHash}; prepared_financial_hash_match=${deferred.financialHash === snapshot.financialHash}; deferred_foreign_key_validation=PASS; explicit_foreign_keys_off=${/PRAGMA\s+foreign_keys\s*=\s*OFF/i.test(sql)}; begin_transaction=${/\bBEGIN(?:\s+TRANSACTION)?\s*;/i.test(sql)}; commit=${/\bCOMMIT\s*;/i.test(sql)}; plaintext_files=0\n`);
        importSql.fill(0);
      } finally { plaintext.fill(0); }
    } else if (process.argv[2] === "inspect-fk-ordering") {
      const { plaintext, snapshot } = await loadSnapshot();
      try {
        const sql = plaintext.toString("utf8");
        const insertOrder = [];
        const firstInsert = new Map();
        const statementPattern = /\bINSERT(?:\s+OR\s+\w+)?\s+INTO\s+(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_]*))/gi;
        for (const match of sql.matchAll(statementPattern)) {
          const name = (match[1] ?? match[2] ?? match[3] ?? match[4]).toLowerCase();
          if (!firstInsert.has(name)) { firstInsert.set(name, insertOrder.length); insertOrder.push(name); }
        }
        const dependencies = new Map(snapshot.schema.filter((row) => row.type === "table").map((row) => [row.name.toLowerCase(), new Set()]));
        for (const edge of snapshot.foreignKeys) dependencies.get(edge.child.toLowerCase())?.add(edge.parent.toLowerCase());
        const state = new Map();
        const ordered = [];
        let cycles = 0;
        const visit = (name) => {
          if (state.get(name) === 2) return;
          if (state.get(name) === 1) { cycles++; return; }
          state.set(name, 1);
          for (const parent of dependencies.get(name) ?? []) if (dependencies.has(parent)) visit(parent);
          state.set(name, 2);
          ordered.push(name);
        };
        for (const name of dependencies.keys()) visit(name);
        const parentRowsLater = snapshot.foreignKeys.filter((edge) => {
          const child = firstInsert.get(edge.child.toLowerCase());
          const parent = firstInsert.get(edge.parent.toLowerCase());
          return child !== undefined && parent !== undefined && child < parent;
        }).length;
        process.stdout.write(`foreign_key_order=PASS; tables=${dependencies.size}; foreign_key_edges=${snapshot.foreignKeys.length}; insert_table_groups=${insertOrder.length}; parent_data_after_child_groups=${parentRowsLater}; cycle_edges_detected=${cycles}; topo_order_complete=${ordered.length === dependencies.size && cycles === 0}; cloud_writes=0; plaintext_files=0\n`);
      } finally { plaintext.fill(0); }
    } else if (process.argv[2] === "restore") await restore();
    else if (process.argv[2] === "migrate") await restore(process.argv[3] ?? "invalid");
    else throw new Error("RESTORE_COMMAND_REQUIRED");
  } catch (error) {
    const reason = /^[A-Z0-9_]{1,80}$/.test(error?.message ?? "") ? error.message : "RESTORE_OPERATION_FAILED";
    process.stderr.write(`isolated_restore=BLOCKED; reason=${reason}; plaintext_files=0\n`);
    process.exitCode = 1;
  }
}
