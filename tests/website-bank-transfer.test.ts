/** GFS-WEB-021: local, synthetic NON-PAYABLE evidence only. No provider, real QR or remote write. */
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configuredPaymentMethodNames } from "@gfs/core";
import admin from "../apps/admin/src/index";
import intake, { signRequest, type Env } from "../apps/web-intake/src/index";
import { d1Changes } from "./helpers/d1-changes";

const KEY = "synthetic-intake-key-not-a-real-secret";
const ACCESS = { "cf-access-authenticated-user-email": "admin@example.test" };
const HASH = "a".repeat(64);
let sqlite: DatabaseSync;
let env: Env;
let beforeBatch: (() => void) | undefined;

function db(): D1Database {
  const statement = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...args: SQLInputValue[]) => statement(sql, args),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) } }),
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: Array<{ run: () => Promise<unknown> }>) => {
      beforeBatch?.();
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const item of statements) results.push(await item.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  } as unknown as D1Database;
}

function draft(method = "BANK_TRANSFER") {
  sqlite.prepare("UPDATE payment_methods SET recipient_name='SYNTHETIC NON-PAYABLE BENEFICIARY',till_id='TEST-NONPAYABLE-001' WHERE method=?").run(method);
  sqlite.prepare(`INSERT INTO payment_qr_assets(id,method,source_r2_key,source_sha256,source_mime_type,source_size_bytes,
    derivative_r2_key,derivative_sha256,derivative_mime_type,derivative_size_bytes,derivative_width,derivative_height,
    payload_sha256,decoder_agreement,payload_match,scan_pass,decoder_versions,extractor_version,
    independent_ownership_verified,independent_evidence_ref,active,created_at,created_by)
    VALUES(?,?,?,?,'image/png',64,?,?,'image/png',64,10,10,?,1,1,1,'synthetic','synthetic',0,NULL,1,'2026-12-01','test')`)
    .run(`synthetic-${method}`, method, `synthetic/source-${method}`, HASH, `synthetic/${method}`, HASH, HASH);
  sqlite.prepare(`UPDATE payment_methods SET qr_r2_key=?,qr_sha256=?,qr_mime_type='image/png',qr_size_bytes=64,
    instructions='TEST {amount} to {recipientName} {tillId} for {orderNumber}',reference_instruction='TEST {orderNumber}',
    receipt_instructions='TEST receipt',heading='TEST payment',instructions_ur=?,reference_instruction_ur=?,heading_ur=?,receipt_instructions_ur=? WHERE method=?`)
    .run(`synthetic/${method}`, HASH, "\u0679\u06cc\u0633\u0679 {amount} {recipientName} {tillId} {orderNumber}", "\u062d\u0648\u0627\u0644\u06c1 {orderNumber}", "\u0679\u06cc\u0633\u0679", "\u0631\u0633\u06cc\u062f", method);
}

const adminEnv = () => ({ ...env, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as Parameters<typeof admin.fetch>[1]);
async function methods() {
  const response = await admin.fetch(new Request("https://admin.example.test/api/payment-methods", { headers: ACCESS }), adminEnv());
  expect(response.status).toBe(200);
  return (await response.json() as { paymentMethods: Array<{ method: string; reviewSnapshot: string; enabled: boolean; websiteEnabled: boolean }> }).paymentMethods;
}
async function approve(patch: Record<string, unknown> = {}, method = "BANK_TRANSFER") {
  const reviewSnapshot = (await methods()).find((row) => row.method === method)!.reviewSnapshot;
  const csrf = await admin.fetch(new Request("https://admin.example.test/api/csrf", { headers: ACCESS }), adminEnv());
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  return admin.fetch(new Request(`https://admin.example.test/api/payment-methods/${method}/beneficiary-approval`, {
    method: "POST", headers: { ...ACCESS, "content-type": "application/json", origin: "https://admin.example.test", cookie: `__Host-gfs_admin_csrf=${csrfToken}`, "x-csrf-token": csrfToken },
    body: JSON.stringify({ evidenceRef: "SYNTHETIC-INDEPENDENT-BANK-RECORD", confirmed: true, reviewSnapshot, scope: "website", ...patch }),
  }), adminEnv());
}
async function catalog() {
  const ts = Math.floor(Date.now() / 1000), path = "/v1/catalog";
  const signature = await signRequest(KEY, ts, "GET", path, new ArrayBuffer(0));
  const response = await intake.fetch(new Request(`https://intake.internal${path}`, { headers: { "x-gfs-intake": `${ts}.${signature}` } }), env);
  expect(response.status).toBe(200);
  return response.json() as Promise<{ advanceEnabled: boolean; methods: Array<{ id: string; displayName: string }> }>;
}
const flags = () => sqlite.prepare(`SELECT enabled,EXISTS(SELECT 1 FROM website_payment_approvals w WHERE w.method=pm.method AND w.destination=json_array(pm.recipient_name,pm.till_id,pm.qr_r2_key,pm.qr_sha256) AND pm.qr_owner_verified=1) AS website_enabled,qr_owner_verified FROM payment_methods pm WHERE method='BANK_TRANSFER'`).get();
/** An approval row written around the Admin route, for the destination currently configured. */
const forceApproval = () => sqlite.exec("INSERT OR REPLACE INTO website_payment_approvals SELECT method,json_array(recipient_name,till_id,qr_r2_key,qr_sha256),'2026-12-01','test' FROM payment_methods WHERE method='BANK_TRANSFER'");

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  sqlite.exec(`INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES
    ('test-seeds','FREE_5_PACK_VEGETABLE_SEEDS','TEST seeds',0,1,'2026-12-01','2026-12-01'),
    ('test-fertilizer','MICRO_NUTRIENTS_FERTILIZER','TEST fertilizer',250,1,'2026-12-01','2026-12-01');`);
  const put = sqlite.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_at) VALUES(?,?,'test',0,'2026-12-01')");
  put.run("seedexpress_content:v:1", readFileSync("tests/fixtures/seedexpress-content.json", "utf8"));
  put.run("seedexpress_content:published", "1");
  beforeBatch = undefined;
  env = { DB: db(), RECEIPTS: {} as R2Bucket, INTAKE_KEY: KEY, WEB_ADVANCE_ENABLED: "true", WEB_ADVANCE_METHODS: "JAZZCASH,EASYPAISA,BANK_TRANSFER" };
  draft();
});
afterEach(() => sqlite.close());

describe("website-only Bank Transfer", () => {
  it("migrates default-off without enabling any shared method, and accepts approvals for Bank Transfer only", () => {
    expect(flags()).toEqual({ enabled: 0, website_enabled: 0, qr_owner_verified: 0 });
    expect(() => sqlite.exec("INSERT INTO website_payment_approvals VALUES('JAZZCASH','x','x','x')")).toThrow();
    expect(sqlite.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
  });

  it("offers an independently approved Bank only on the website, leaving WhatsApp configured methods unchanged", async () => {
    draft("JAZZCASH");
    expect((await approve({ scope: undefined }, "JAZZCASH")).status).toBe(200);
    const whatsappBefore = await configuredPaymentMethodNames(env.DB, undefined, ["en", "ur"]);
    expect(whatsappBefore).toEqual(["JazzCash"]);
    const response = await approve();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ enabled: false, websiteEnabled: true, scope: "website" });
    expect(flags()).toEqual({ enabled: 0, website_enabled: 1, qr_owner_verified: 1 });
    expect((await catalog()).methods.map((row) => row.id)).toEqual(["JAZZCASH", "BANK_TRANSFER"]);
    expect(await configuredPaymentMethodNames(env.DB, undefined, ["en", "ur"])).toEqual(whatsappBefore);
    expect((await methods()).find((row) => row.method === "BANK_TRANSFER")).toMatchObject({ enabled: false, websiteEnabled: true });
    const audit = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='PAYMENT_BENEFICIARY_APPROVED_WEBSITE_ONLY'").get()!;
    expect(JSON.parse(String(audit.metadata_json))).toMatchObject({ scope: "website", enabledAfterApproval: false, websiteEnabledAfterApproval: true, qrSha256: HASH });
    expect((await approve()).status).toBe(409);
    env.WEB_ADVANCE_ENABLED = "false";
    expect(await catalog()).toMatchObject({ advanceEnabled: false, methods: [] });
  });

  it.each([{ evidenceRef: "" }, { confirmed: false }])("still requires independent evidence and exact-destination confirmation: %j", async (patch) => {
    expect((await approve(patch)).status).toBe(400);
    expect(flags()).toEqual({ enabled: 0, website_enabled: 0, qr_owner_verified: 0 });
    expect((await catalog()).methods).toEqual([]);
  });

  it("rejects website scope for wallets and rejects unknown scopes", async () => {
    expect((await approve({}, "JAZZCASH")).status).toBe(400);
    expect((await approve({ scope: "whatsapp" })).status).toBe(400);
  });

  it.each(["instructions_ur", "receipt_instructions_ur", "instructions", "receipt_instructions"])("refuses incomplete %s at approval and catalog time", async (column) => {
    sqlite.exec(`UPDATE payment_methods SET ${column}=NULL WHERE method='BANK_TRANSFER'`);
    expect((await approve()).status).toBe(409);
    expect(flags()).toMatchObject({ website_enabled: 0, enabled: 0 });
    // Even an out-of-band opt-in cannot bypass copy, ownership and provenance checks.
    forceApproval();
    expect((await catalog()).methods).toEqual([]);
  });

  it.each(["instructions_ur", "receipt_instructions_ur", "instructions", "receipt_instructions"])("removes an approved website method when %s becomes incomplete", async (column) => {
    expect((await approve()).status).toBe(200);
    sqlite.exec(`UPDATE payment_methods SET ${column}=NULL WHERE method='BANK_TRANSFER'`);
    expect((await catalog()).methods).toEqual([]);
  });

  it.each(["independent_ownership_verified=0", "independent_evidence_ref=NULL", "independent_evidence_ref=' '", "scan_pass=0", "payload_match=0", "decoder_agreement=0", "active=0", "derivative_size_bytes=65", `derivative_sha256='${"b".repeat(64)}'`])("blocks website delivery after evidence is invalidated: %s", async (change) => {
    expect((await approve()).status).toBe(200);
    sqlite.exec(`UPDATE payment_qr_assets SET ${change} WHERE method='BANK_TRANSFER'`);
    expect((await catalog()).methods).toEqual([]);
    expect(await configuredPaymentMethodNames(env.DB)).toEqual([]);
  });

  it.each(["recipient_name='SYNTHETIC CHANGED'", "till_id='TEST-CHANGED'", "qr_r2_key='changed',qr_owner_verified=0", "qr_sha256='changed',qr_owner_verified=0"])("revokes website enablement when the reviewed destination changes: %s", async (change) => {
    expect((await approve()).status).toBe(200);
    sqlite.exec(`UPDATE payment_methods SET ${change} WHERE method='BANK_TRANSFER'`);
    expect(flags()).toMatchObject({ enabled: 0, website_enabled: 0, qr_owner_verified: 0 });
    expect((await catalog()).methods).toEqual([]);
  });

  it("refuses an approval whose reviewed destination changed before or during the transaction", async () => {
    const stale = (await methods()).find((row) => row.method === "BANK_TRANSFER")!.reviewSnapshot;
    sqlite.exec("UPDATE payment_methods SET till_id='TEST-CHANGED' WHERE method='BANK_TRANSFER'");
    expect((await approve({ reviewSnapshot: stale })).status).toBe(409);
    beforeBatch = () => sqlite.exec("UPDATE payment_methods SET till_id='TEST-CHANGED-AGAIN' WHERE method='BANK_TRANSFER'");
    expect((await approve()).status).toBe(409);
    expect(sqlite.prepare("SELECT independent_ownership_verified,independent_evidence_ref FROM payment_qr_assets").get()).toEqual({ independent_ownership_verified: 0, independent_evidence_ref: null });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM website_payment_approvals").get()).toEqual({ n: 0 });
  });

  it("rolls back evidence and website enablement if the audit fails", async () => {
    sqlite.exec("CREATE TRIGGER synthetic_audit_failure BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'SYNTHETIC_FAILURE'); END");
    expect((await approve()).status).toBe(409);
    expect(flags()).toEqual({ enabled: 0, website_enabled: 0, qr_owner_verified: 0 });
    expect(sqlite.prepare("SELECT independent_ownership_verified FROM payment_qr_assets").get()).toEqual({ independent_ownership_verified: 0 });
  });

  it("exposes nothing when the release allowlist is missing or does not name the method", async () => {
    expect((await approve()).status).toBe(200);
    for (const list of [undefined, "", "JAZZCASH,EASYPAISA"]) {
      env.WEB_ADVANCE_METHODS = list;
      expect(await catalog()).toMatchObject({ advanceEnabled: false, methods: [] });
    }
  });

  it("submits explicit website scope only from the Bank website action, retaining evidence, confirmation and loaded snapshot", async () => {
    const response = await admin.fetch(new Request("https://admin.example.test/payment-beneficiary-review", { headers: ACCESS }), adminEnv());
    const script = (await response.text()).match(/<script>([\s\S]*?)<\/script>/)![1];
    const rows = await methods();
    const buttons = [{ dataset: { scope: "website" }, disabled: false, onclick: undefined as (() => Promise<void>) | undefined },
      { dataset: {}, disabled: false, onclick: undefined as (() => Promise<void>) | undefined }];
    const confirmed = { checked: false }, reference = { value: "SYNTHETIC-INDEPENDENT-BANK-RECORD" }, result = { textContent: "", className: "" };
    const card = { dataset: { method: "BANK_TRANSFER" }, querySelectorAll: () => buttons,
      querySelector: (selector: string) => selector === "[data-confirm]" ? confirmed : selector === "[data-evidence-ref]" ? reference : result };
    const root = { innerHTML: "", textContent: "", querySelectorAll: () => [card] };
    const writes: Array<{ headers: Record<string, string>; body: string }> = [];
    runInNewContext(script, { document: { querySelector: () => root }, fetch: async (_url: string, init?: { method?: string; headers: Record<string, string>; body: string }) => {
      if (init?.method === "POST") { writes.push(init); return { ok: false, json: async () => ({ error: "SYNTHETIC_TEST_ONLY" }) }; }
      return { ok: true, json: async () => ({ paymentMethods: rows }) };
    } });
    await new Promise(setImmediate);
    await buttons[0].onclick!();
    expect(writes).toHaveLength(0);
    confirmed.checked = true;
    await buttons[0].onclick!();
    expect(JSON.parse(writes[0].body)).toEqual({ evidenceRef: reference.value, confirmed: true, reviewSnapshot: rows.find((row) => row.method === "BANK_TRANSFER")!.reviewSnapshot, scope: "website" });
    expect(writes[0].headers["X-CSRF-Token"]).toBeTruthy();
    expect(confirmed.checked).toBe(false);
    confirmed.checked = true;
    await buttons[1].onclick!();
    expect(JSON.parse(writes[1].body)).not.toHaveProperty("scope");
  });
});
