import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { probeWranglerImportPipe, verifyCiphertextHash, verifyRestoreTarget } from "./gfs-d1-encrypted-vault.mjs";
import { createRestoreApi, disableProductionApiPreviews, prepareD1ImportSql, snapshotSql, testNativeTokenDialog, uploadSnapshot, validateApiTokenBuffer, verifyRestoreArtifact } from "./gfs-d1-isolated-restore.mjs";

const account = "cb5066a6d71ecdee0bd7ed8aacb4d3c2";
const name = "getfreeseeds-v2-restore-fep-002";
const id = "ad9523b1-4cd3-42ca-833a-2c8d462c366e";
const fep004Id = "f4b7d1ef-58d4-4e26-a4fd-82786914c430";
const fep004Artifact = "gfs-orderflow-20261204211411Z-fep-004.gfsenc";
const fep004Hash = "7fc84ba78299c949164c90d6ccdd48d222799928f8bbda1dc021f858f93294b7";

test("restore permits only the exact authorized isolated identity", () => {
  assert.doesNotThrow(() => verifyRestoreTarget(account, name, id));
  assert.doesNotThrow(() => verifyRestoreTarget(account, "getfreeseeds-v2-restore-fep-003", "b91257f8-a43b-4a9a-9aca-678d4a372ead"));
  assert.doesNotThrow(() => verifyRestoreTarget(account, "getfreeseeds-v2-restore-fep-004", "f4b7d1ef-58d4-4e26-a4fd-82786914c430"));
  for (const target of [["wrong", name, id], [account, "getfreeseeds-staging", id], [account, "getfreeseeds-v2-restore-check", id], [account, name, "wrong"], [account, "getfreeseeds-v2-restore-fep-003", id], [undefined, name, id]]) {
    assert.throws(() => verifyRestoreTarget(...target), /EXACT_ISOLATED_RESTORE_TARGET_REQUIRED/);
  }
  assert.throws(() => verifyRestoreTarget(account, "getfreeseeds-v2-restore-fep-004", "b91257f8-a43b-4a9a-9aca-678d4a372ead"), /EXACT_ISOLATED_RESTORE_TARGET_REQUIRED/);
});

test("restore artifact metadata is pinned to the selected isolated target", () => {
  assert.doesNotThrow(() => verifyRestoreArtifact("getfreeseeds-v2-restore-fep-002", "gfs-orderflow-20261129055926Z.gfsenc", "8f76e7beacc27404cf3154099290b075b0a1e87710c0859fa9577fd7d2a06f46"));
  assert.doesNotThrow(() => verifyRestoreArtifact("getfreeseeds-v2-restore-fep-003", "gfs-orderflow-20261202033523Z-fep-003.gfsenc", "a".repeat(64)));
  assert.doesNotThrow(() => verifyRestoreArtifact("getfreeseeds-v2-restore-fep-004", fep004Artifact, fep004Hash));
  for (const args of [["getfreeseeds-v2-restore-fep-002", "gfs-orderflow-20261202033523Z-fep-003.gfsenc", "a".repeat(64)], ["getfreeseeds-v2-restore-fep-003", "gfs-orderflow-20261202033523Z-fep-002.gfsenc", "a".repeat(64)], ["getfreeseeds-v2-restore-fep-003", "gfs-orderflow-20261202033523Z-fep-003.gfsenc", "invalid"], ["getfreeseeds-v2-restore-fep-004", "gfs-orderflow-20261203082303Z-fep-004.gfsenc", "a".repeat(64)], ["getfreeseeds-v2-restore-fep-004", fep004Artifact, "0".repeat(64)]]) {
    assert.throws(() => verifyRestoreArtifact(...args), /RESTORE_ARTIFACT_METADATA_INVALID/);
  }
});

test("ciphertext hash rejects missing, malformed and changed artifacts before decryption", async () => {
  const root = await mkdtemp(join(tmpdir(), "gfs-restore-hash-test-"));
  const path = join(root, "synthetic-ciphertext.gfsenc");
  const payload = Buffer.from("SYNTHETIC ENCRYPTED ARTIFACT HASH FIXTURE");
  const hash = createHash("sha256").update(payload).digest("hex");
  try {
    await writeFile(path, payload, { flag: "wx" });
    assert.equal(await verifyCiphertextHash(path, hash), hash);
    await assert.rejects(verifyCiphertextHash(path, undefined), /RESTORE_CIPHERTEXT_HASH_REQUIRED/);
    await assert.rejects(verifyCiphertextHash(path, "invalid"), /RESTORE_CIPHERTEXT_HASH_REQUIRED/);
    await assert.rejects(verifyCiphertextHash(path, "0".repeat(64)), /RESTORE_CIPHERTEXT_HASH_MISMATCH/);
    await writeFile(path, "SYNTHETIC TAMPERED FIXTURE");
    await assert.rejects(verifyCiphertextHash(path, hash), /RESTORE_CIPHERTEXT_HASH_MISMATCH/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Windows named pipes cannot furnish Wrangler remote import Content-Length", { skip: process.platform !== "win32", timeout: 15_000 }, async () => {
  const probe = await probeWranglerImportPipe();
  assert.equal(probe.payloadBytes, 9);
  assert.equal(probe.reportedBytes, 0);
  assert.equal(probe.supported, false);
});

const syntheticSql = `CREATE TABLE orders(id TEXT PRIMARY KEY,total_payable INTEGER CHECK(total_payable>=0));
CREATE TABLE payments(id TEXT PRIMARY KEY,order_id TEXT REFERENCES orders(id),expected_amount INTEGER,approved_amount INTEGER);
CREATE TABLE payment_receipts(payment_id TEXT REFERENCES payments(id),order_id TEXT REFERENCES orders(id));
CREATE TABLE cod_order_details(order_id TEXT REFERENCES orders(id),base_amount_pkr INTEGER,cod_fee_pkr INTEGER,quoted_total_pkr INTEGER CHECK(quoted_total_pkr=base_amount_pkr+cod_fee_pkr),test_hold INTEGER);
INSERT INTO orders VALUES('synthetic',375);INSERT INTO payments VALUES('synthetic-payment','synthetic',375,NULL);
INSERT INTO cod_order_details VALUES('synthetic',250,125,375,1);`;

test("synthetic SQL memory restore records schema/count/financial acceptance", () => {
  const snapshot = snapshotSql(syntheticSql);
  assert.equal(snapshot.tables, 4);
  assert.equal(snapshot.rows, 3);
  assert.equal(snapshot.financial[0].order_total, 375);
  assert.equal(snapshot.financial[0].held_cod, 1);
  assert.equal(snapshot.financial[0].amount_mismatches, 0);
  assert.throws(() => snapshotSql(syntheticSql + "INSERT INTO orders VALUES('invalid',-1);"), /SNAPSHOT_SQL_EXECUTE_CHECK/);
  assert.throws(() => snapshotSql(syntheticSql + "INSERT INTO payment_receipts VALUES('missing','synthetic');"), /SNAPSHOT_FOREIGN_KEY_CHECK_FAILED|SNAPSHOT_SQL_MEMORY_RESTORE_FAILED/);
});

test("D1 import defers foreign keys when dump inserts precede parent table DDL", () => {
  const dump = Buffer.from("CREATE TABLE child(parent_id TEXT REFERENCES orders(id));INSERT INTO child VALUES('synthetic');CREATE TABLE orders(id TEXT PRIMARY KEY);INSERT INTO orders VALUES('synthetic');");
  const importSql = prepareD1ImportSql(dump, [{ child: "child", parent: "orders" }]);
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  try {
    db.exec("PRAGMA foreign_keys=ON; BEGIN;");
    db.exec(importSql.toString("utf8"));
    db.exec("COMMIT;");
    const prepared = importSql.toString("utf8");
    assert.ok(prepared.indexOf("CREATE TABLE orders") < prepared.indexOf("INSERT INTO child"));
    assert.ok(prepared.indexOf("INSERT INTO orders") < prepared.indexOf("INSERT INTO child"));
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  } finally { db.close(); dump.fill(0); importSql.fill(0); }
});

test("production preview hardening changes only preview_urls and fails closed on state drift", async () => {
  const calls = [];
  let previewsEnabled = true;
  const api = async (path, body) => {
    calls.push({ path, body });
    if (body) { previewsEnabled = body.previews_enabled; return {}; }
    return { subdomain: { enabled: true, previews_enabled: previewsEnabled } };
  };
  assert.deepEqual(await disableProductionApiPreviews(api), { workersDevEnabled: true, previewsEnabled: false });
  assert.deepEqual(calls, [
    { path: `/accounts/${account}/workers/workers/getfreeseeds-api-staging`, body: undefined },
    { path: `/accounts/${account}/workers/scripts/getfreeseeds-api-staging/subdomain`, body: { enabled: true, previews_enabled: false } },
    { path: `/accounts/${account}/workers/workers/getfreeseeds-api-staging`, body: undefined }
  ]);

  let writes = 0;
  await assert.rejects(disableProductionApiPreviews(async () => { writes++; return { subdomain: { enabled: false, previews_enabled: true } }; }), /PRODUCTION_API_PREVIEW_PRECONDITION_FAILED/);
  assert.equal(writes, 1);
});

test("memory upload uses exact authorized import endpoint, actual length, MD5 and poll flow", async () => {
  const plaintext = Buffer.from("SELECT 1;", "ascii");
  const md5 = createHash("md5").update(plaintext).digest("hex");
  const actions = [];
  const api = async (path, body) => {
    assert.equal(path, `/accounts/${account}/d1/database/${fep004Id}/import`);
    actions.push(body.action);
    if (body.action === "init") return { upload_url: "https://synthetic.r2.cloudflarestorage.com/test", filename: "synthetic" };
    if (body.action === "ingest") return { success: true, status: "active", at_bookmark: "synthetic-bookmark" };
    return { success: true, status: "complete" };
  };
  await uploadSnapshot(api, plaintext, async (url, options) => {
    assert.equal(url.hostname, "synthetic.r2.cloudflarestorage.com");
    assert.equal(options.headers["Content-Length"], "9");
    assert.equal(options.body, plaintext);
    assert.equal(options.headers.Authorization, undefined);
    return { status: 200, headers: new Headers({ etag: `"${md5}"` }) };
  });
  assert.deepEqual(actions, ["init", "ingest", "poll"]);
});

test("D1 API client pins the official account/database import route and sends the token only in Authorization", async () => {
  const token = Buffer.from("synthetic-only-d1-token-0123456789abcdef");
  let seenUrl;
  const api = createRestoreApi(token, async (url, options) => {
    seenUrl = url;
    assert.equal(options.headers.get("Authorization"), `Bearer ${token.toString("utf8")}`);
    return { ok: true, status: 200, json: async () => ({ success: true, result: { status: "complete" } }) };
  });
  await api(`/accounts/${account}/d1/database/${id}/import`, { action: "poll", current_bookmark: "synthetic-bookmark" });
  assert.equal(seenUrl, `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/import`);
  token.fill(0);
});

test("an interrupted presigned upload stops before ingest and is never retried", async () => {
  const actions = [];
  const api = async (_path, body) => { actions.push(body.action); return { upload_url: "https://synthetic.r2.cloudflarestorage.com/test", filename: "synthetic" }; };
  await assert.rejects(uploadSnapshot(api, Buffer.from("synthetic SQL"), async () => { throw new Error("SYNTHETIC INTERRUPT"); }, [], { pollIntervalMs: 0 }), /RESTORE_UPLOAD_OUTCOME_UNKNOWN/);
  assert.deepEqual(actions, ["init"]);
});

test("a D1 API timeout is sanitized and never exposes the token or provider body", async () => {
  const token = Buffer.from("synthetic-only-d1-token-0123456789abcdef");
  const api = createRestoreApi(token, async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new Error("SYNTHETIC TOKEN TIMEOUT")), { once: true });
  }), 5);
  await assert.rejects(api(`/accounts/${account}/d1/database/${id}/import`, { action: "init", etag: "synthetic" }), (error) => error.message === "RESTORE_API_TRANSPORT_FAILED" && !error.message.includes("SYNTHETIC"));
  token.fill(0);
});

test("unknown ingest outcome is not retried or reinitialized", async () => {
  const actions = [];
  const plaintext = Buffer.from("synthetic SQL");
  const etag = createHash("md5").update(plaintext).digest("hex");
  const api = async (_path, body) => {
    actions.push(body.action);
    if (body.action === "init") return { upload_url: "https://synthetic.r2.cloudflarestorage.com/test", filename: "synthetic" };
    throw new Error("RESTORE_API_TRANSPORT_FAILED");
  };
  await assert.rejects(uploadSnapshot(api, plaintext, async () => ({ status: 200, headers: new Headers({ etag: `\"${etag}\"` }) }), [], { pollIntervalMs: 0 }), /RESTORE_IMPORT_OUTCOME_UNKNOWN/);
  assert.deepEqual(actions, ["init", "ingest"]);
});

test("upload rejects untrusted host and mismatched uploaded hash without ingestion", async () => {
  let fetched = false;
  await assert.rejects(uploadSnapshot(async () => ({ upload_url: "https://example.com/not-authorized", filename: "synthetic" }), Buffer.from("synthetic"), async () => { fetched = true; }), /RESTORE_UPLOAD_HOST_REJECTED/);
  assert.equal(fetched, false);
  let calls = 0;
  await assert.rejects(uploadSnapshot(async () => { calls++; return { upload_url: "https://synthetic.r2.cloudflarestorage.com/test", filename: "synthetic" }; }, Buffer.from("synthetic"), async () => ({ status: 200, headers: new Headers({ etag: "wrong" }) })), /RESTORE_UPLOAD_ETAG_MISMATCH/);
  assert.equal(calls, 1);
});

test("REST failure diagnostics do not disclose provider body or credentials", async () => {
  const token = Buffer.from("synthetic-only-d1-token-0123456789abcdef", "utf8");
  const api = createRestoreApi(token, async () => ({ ok: false, status: 403, json: async () => ({ success: false, errors: [{ message: "SYNTHETIC PRIVATE ROW" }] }) }));
  await assert.rejects(api("/user"), (error) => error.message === "RESTORE_API_HTTP_403");
  token.fill(0);
});

test("D1 API token is accepted only as a bounded in-memory byte buffer", () => {
  assert.equal(validateApiTokenBuffer(Buffer.from("synthetic-only-d1-token-0123456789abcdef")), true);
  assert.equal(validateApiTokenBuffer("synthetic-only-d1-token-0123456789abcdef"), false);
  assert.equal(validateApiTokenBuffer(Buffer.from("short")), false);
  assert.equal(validateApiTokenBuffer(Buffer.from(`synthetic${"a".repeat(5000)}`)), false);
});

test("restore authentication uses a masked paste-capable native dialog without extracting Wrangler OAuth", async () => {
  const source = await readFile(new URL("./gfs-d1-isolated-restore.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /oauth_token|default\.toml|homedir\(\)/i);
  assert.doesNotMatch(source, /Read-Host -AsSecureString/);
  assert.match(source, /UseSystemPasswordChar = \$true/);
  assert.match(source, /ShortcutsEnabled = \$false/);
  assert.match(source, /\$pasteButton\.Text = 'Paste Token'/);
  assert.match(source, /\$statusLabel\.Text = "Token length:/);
  assert.match(source, /Clipboard\]::GetText/);
  assert.match(source, /Keys\]::V/);
  assert.match(source, /Keys\]::Insert/);
  assert.match(source, /MaxLength = 4096/);
  assert.match(source, /"-STA"/);
  assert.match(source, /\$stdout\.Write\(\$bytes/);
  assert.match(source, /token\.fill\(0\)/);
});

test("native token dialog transfers and validates synthetic pasted input without credentials", () => {
  if (process.platform !== "win32") return;
  assert.equal(testNativeTokenDialog(), true);
});

test("ingestion failures retain only safe reason classes and never retry init", async () => {
  let calls = 0;
  await assert.rejects(uploadSnapshot(async () => { calls++; return { success: false, status: "error", error: "no such table: SYNTHETIC PRIVATE DETAILS" }; }, Buffer.from("synthetic")), (error) => error.message === "RESTORE_INGEST_SQL_TABLE_MISSING_UNEXPECTED");
  assert.equal(calls, 1);
  await assert.rejects(uploadSnapshot(async () => ({ success: false, status: "error", error: "no such table: orders" }), Buffer.from("synthetic"), fetch, ["orders"]), (error) => error.message === "RESTORE_INGEST_SQL_TABLE_MISSING_ORDERS");
  await assert.rejects(uploadSnapshot(async () => ({ success: false, status: "error", error: "no such table: unexpected" }), Buffer.from("synthetic"), fetch, ["orders"]), (error) => error.message === "RESTORE_INGEST_SQL_TABLE_MISSING_UNEXPECTED");
  await assert.rejects(uploadSnapshot(async () => ({ success: true, status: "running" }), Buffer.from("synthetic")), /RESTORE_IMPORT_OUTCOME_UNKNOWN/);
});
