/**
 * GFS-WEB-003: the SeedExpress intake Worker, run against every deployed migration in real SQLite.
 * All names, numbers and addresses are synthetic.
 */
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { signRequest, type Env } from "../apps/web-intake/src/index";
import { orderChatWaIdSql } from "@gfs/core";
import { allocatePendingTrackingReferences, allocateTrackingReference, ARTICLE_NUMBER_PATTERN } from "../packages/core/src/tracking-allocation";
import admin from "../apps/admin/src/index";
import { activeLink, tokenHash } from "../apps/web-intake/src/eligibility";
import { d1Changes } from "./helpers/d1-changes";
import type { Content } from "../apps/web-intake/src/content";

const CONTENT = JSON.parse(readFileSync("tests/fixtures/seedexpress-content.json", "utf8")) as Content;
function publishContent(content: unknown, version: number) {
  const put = sqlite.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_by,updated_at) VALUES(?,?,'test',0,'test','2026-12-01T00:00:00.000Z') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  put.run(`seedexpress_content:v:${version}`, JSON.stringify(content));
  put.run("seedexpress_content:published", String(version));
}

const KEY = "k".repeat(40);
let sqlite: DatabaseSync;
let objects: Map<string, ArrayBuffer>;
let afterCommit: (() => void) | null;

function d1(): D1Database {
  const statement = (sql: string, args: SQLInputValue[]) => ({
    bind: (...values: SQLInputValue[]) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...args)) } }),
    exec: () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...args)) } }),
  });
  return {
    prepare: (sql: string) => statement(sql, []),
    batch: async (list: Array<{ exec: () => unknown }>) => {
      sqlite.exec("BEGIN");
      let out: unknown[];
      try { out = list.map((item) => item.exec()); sqlite.exec("COMMIT"); }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
      if (afterCommit) { const hook = afterCommit; afterCommit = null; hook(); }
      return out;
    },
  } as unknown as D1Database;
}

const bucket = {
  put: async (key: string, value: ArrayBuffer) => { objects.set(key, value); },
  get: async (key: string) => { const value = objects.get(key); return value ? { arrayBuffer: async () => value } : null; },
  delete: async (key: string) => { objects.delete(key); },
} as unknown as R2Bucket;

let env: Env;

async function call(method: string, path: string, body?: unknown, options: { key?: string; ts?: number; raw?: Uint8Array } = {}) {
  const bytes = options.raw ?? new TextEncoder().encode(body === undefined ? "" : JSON.stringify(body));
  const ts = options.ts ?? Math.floor(Date.now() / 1000);
  const signature = await signRequest(options.key ?? KEY, ts, method, path, bytes.slice().buffer);
  const response = await worker.fetch(new Request(`https://web-intake.internal${path}`, {
    method, headers: { "x-gfs-intake": `${ts}.${signature}` }, ...(method === "GET" ? {} : { body: bytes.slice().buffer }),
  }), env);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const ref = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const offerVersion = async () => (await call("GET", "/v1/catalog")).body.offerVersion as string;
async function order(n: number, patch: Record<string, unknown> = {}) {
  return {
    ref: ref(n), payment: "cod", province: "punjab", fertilizer: false,
    shipping: { name: "Synthetic Gardener", phone: "+923001234567", city: "Lakeview", address: `House ${n} Orchard Lane`, landmark: "Near the park" },
    offerVersion: await offerVersion(), expectedTotal: 375, locale: "en", offerAccepted: true, termsAccepted: true, ...patch,
  };
}
const create = async (n: number, patch: Record<string, unknown> = {}) => call("POST", "/v1/orders", await order(n, patch));
const advance = (n: number) => create(n, { payment: "advance", expectedTotal: 250 });
const count = (table: string, where = "1") => Number((sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n);
const png = (fill = 1) => { const bytes = new Uint8Array(64).fill(fill); bytes.set([137, 80, 78, 71, 13, 10, 26, 10]); return bytes; };
const receipt = (n: number, patch: { method?: string; tid?: string; amount?: number; bytes?: Uint8Array } = {}) =>
  call("POST", `/v1/orders/${ref(n)}/receipt?method=${patch.method ?? "JAZZCASH"}&tid=${encodeURIComponent(patch.tid ?? "TID900001")}&amount=${patch.amount ?? 250}`, undefined, { raw: patch.bytes ?? png() });
const toCod = (n: number, expectedTotal = 375) => call("POST", `/v1/orders/${ref(n)}/cod`, { expectedTotal, termsAccepted: true });

const QR = new TextEncoder().encode("synthetic qr bytes");
let qrSha = "";
function verifyMethod(method: string) {
  const at = "2026-12-01T00:00:00.000Z", key = `qr/${method}.png`;
  objects.set(key, QR.slice().buffer);
  sqlite.prepare(`INSERT INTO payment_qr_assets(id,method,source_r2_key,source_sha256,source_mime_type,source_size_bytes,derivative_r2_key,derivative_sha256,derivative_mime_type,derivative_size_bytes,derivative_width,derivative_height,payload_sha256,decoder_agreement,payload_match,scan_pass,decoder_versions,extractor_version,independent_ownership_verified,independent_evidence_ref,active,created_at,created_by)
    VALUES(?,?,?,?,'image/png',18,?,?,'image/png',18,10,10,?,1,1,1,'synthetic','synthetic',1,'synthetic-evidence',1,?,'test')`)
    .run(`qa-${method}`, method, `src/${method}`, "a".repeat(64), key, qrSha, "b".repeat(64), at);
  sqlite.prepare("UPDATE payment_methods SET recipient_name='Synthetic Recipient',till_id='000000' WHERE method=?").run(method);
  sqlite.prepare("UPDATE payment_qr_assets SET independent_ownership_verified=1,independent_evidence_ref='synthetic-evidence' WHERE method=?").run(method);
  sqlite.prepare("UPDATE payment_methods SET instructions='Synthetic payment {amount} to {recipientName} {tillId} for {orderNumber}',qr_r2_key=?,qr_sha256=?,qr_mime_type='image/png',qr_size_bytes=18,qr_owner_verified=1,enabled=1 WHERE method=?").run(key, qrSha, method);
  sqlite.prepare("UPDATE payment_methods SET instructions_ur=?,reference_instruction='Synthetic reference {orderNumber}',reference_instruction_ur=?,heading_ur=?,receipt_instructions='Synthetic receipt',receipt_instructions_ur=? WHERE method=?")
    .run("\u0679\u06cc\u0633\u0679 {amount} {recipientName} {tillId} {orderNumber}", "\u062d\u0648\u0627\u0644\u06c1 {orderNumber}", "\u0679\u06cc\u0633\u0679", "\u0631\u0633\u06cc\u062f", method);
}

/** A number a test order received before migration 0076 refused it. Such rows are immutable and stay. */
function historicalAllocation(insert: () => unknown) {
  const { sql } = sqlite.prepare("SELECT sql FROM sqlite_schema WHERE name='tracking_references_refuse_web_test'").get() as { sql: string };
  sqlite.exec("DROP TRIGGER tracking_references_refuse_web_test");
  insert();
  sqlite.exec(sql);
}

beforeEach(async () => {
  qrSha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", QR))].map((b) => b.toString(16).padStart(2, "0")).join("");
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  const at = "2026-12-01T00:00:00.000Z";
  const product = sqlite.prepare("INSERT INTO products(id,code,name,price_pkr,enabled,created_at,updated_at) VALUES(?,?,?,?,1,?,?)");
  product.run("p-seeds", "FREE_5_PACK_VEGETABLE_SEEDS", "Five seed packets", 0, at, at);
  product.run("p-fert", "MICRO_NUTRIENTS_FERTILIZER", "Fertilizer", 250, at, at);
  for (const [name, fee] of Object.entries({ Punjab: 250, Sindh: 300, KPK: 300, Islamabad: 300, AJK: 300, "Gilgit Baltistan": 300, Balochistan: 350 })) {
    sqlite.prepare("INSERT INTO province_delivery_rates(id,province,delivery_fee_pkr,enabled,created_at,updated_at) VALUES(?,?,?,1,?,?)").run(`rate-${name}`, name, fee, at, at);
  }
  sqlite.prepare("UPDATE cod_configuration SET enabled=1,revision='synthetic-1' WHERE id='default'").run();
  publishContent(CONTENT, 1);
  objects = new Map();
  afterCommit = null;
  env = { DB: d1(), RECEIPTS: bucket, INTAKE_KEY: KEY, WEB_INTAKE_ENABLED: "true", WEB_ADVANCE_ENABLED: "true", WEB_ADVANCE_METHODS: "JAZZCASH,EASYPAISA,BANK_TRANSFER" };
});

describe("authentication", () => {
  it("refuses unsigned, wrongly signed and stale requests", async () => {
    expect((await worker.fetch(new Request("https://web-intake.internal/v1/catalog"), env)).status).toBe(401);
    expect((await call("GET", "/v1/catalog", undefined, { key: "another-synthetic-key-0123456789abcd" })).status).toBe(401);
    expect((await call("GET", "/v1/catalog", undefined, { ts: Math.floor(Date.now() / 1000) - 301 })).status).toBe(401);
  });

  it("refuses a body or query string changed after signing", async () => {
    const ts = Math.floor(Date.now() / 1000);
    const signed = await signRequest(KEY, ts, "POST", "/v1/orders", new TextEncoder().encode("{}").buffer as ArrayBuffer);
    const send = (path: string, body: string) => worker.fetch(new Request(`https://web-intake.internal${path}`, { method: "POST", headers: { "x-gfs-intake": `${ts}.${signed}` }, body }), env);
    expect((await send("/v1/orders", '{"x":1}')).status).toBe(401);
    expect((await send("/v1/orders?amount=1", "{}")).status).toBe(401);
  });

  it("is closed when no key is configured", async () => {
    env.INTAKE_KEY = undefined;
    expect((await call("GET", "/v1/catalog")).body.error.code).toBe("INTAKE_NOT_CONFIGURED");
  });
});

describe("catalog", () => {
  it("serves the canonical prices and no payment method until one is verified", async () => {
    const { body } = await call("GET", "/v1/catalog");
    expect(body.tariff).toEqual({ delivery: { punjab: 250, sindh: 300, kpk: 300, islamabad: 300, ajk: 300, gb: 300, balochistan: 350 }, seeds: 0, fertilizer: 250, cod: 125 });
    expect(body).toMatchObject({ codEnabled: true, advanceEnabled: false, methods: [] });
  });

  it("lists only verified, enabled methods, and none while advance is switched off", async () => {
    verifyMethod("JAZZCASH");
    expect((await call("GET", "/v1/catalog")).body.methods).toEqual([{ id: "JAZZCASH", displayName: "JazzCash" }]);
    env.WEB_ADVANCE_ENABLED = "false";
    expect((await call("GET", "/v1/catalog")).body).toMatchObject({ advanceEnabled: false, methods: [] });
  });

  it("opens one wallet to the public without opening the other", async () => {
    verifyMethod("JAZZCASH"); verifyMethod("EASYPAISA");
    env.WEB_ADVANCE_METHODS = "EASYPAISA";
    expect((await call("GET", "/v1/catalog")).body.methods).toEqual([{ id: "EASYPAISA", displayName: expect.any(String) }]);
    expect((await call("GET", "/v1/methods/JAZZCASH")).body.error.code).toBe("METHOD_UNAVAILABLE");
    await advance(1);
    expect((await receipt(1)).body.error.code).toBe("METHOD_UNAVAILABLE");
    env.WEB_ADVANCE_METHODS = "";
    expect((await call("GET", "/v1/catalog")).body).toMatchObject({ advanceEnabled: false, methods: [] });
  });

  it("changes the offer version when a price changes", async () => {
    const before = await offerVersion();
    sqlite.prepare("UPDATE province_delivery_rates SET delivery_fee_pkr=260 WHERE province='Punjab'").run();
    expect(await offerVersion()).not.toBe(before);
  });
});

describe("published content", () => {
  it("serves the published version and nothing from the draft", async () => {
    sqlite.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_at) VALUES('seedexpress_content:draft',?,'test',0,'x')").run(JSON.stringify({ ...CONTENT, title: { en: "Unpublished", ur: "Unpublished" } }));
    const { body } = await call("GET", "/v1/catalog");
    expect(body.contentVersion).toBe(1);
    expect(body.content).toEqual(CONTENT);
  });

  it("gives no offer when nothing is published", async () => {
    sqlite.prepare("DELETE FROM configuration WHERE key='seedexpress_content:published'").run();
    expect(await call("GET", "/v1/catalog")).toMatchObject({ status: 503, body: { error: { code: "CONTENT_UNAVAILABLE" } } });
  });

  for (const [label, sql] of [
    ["the pointer names a missing version", "UPDATE configuration SET value='9' WHERE key='seedexpress_content:published'"],
    ["the pointer is not a number", "UPDATE configuration SET value='latest' WHERE key='seedexpress_content:published'"],
  ]) {
    it(`gives no offer when ${label}`, async () => {
      sqlite.prepare(sql).run();
      expect((await call("GET", "/v1/catalog")).body.error.code).toBe("CONTENT_UNAVAILABLE");
    });
  }

  it("gives no offer when the published row does not validate", async () => {
    publishContent({ ...CONTENT, stockNotice: { en: "English only" } }, 2);
    expect((await call("GET", "/v1/catalog")).body.error.code).toBe("CONTENT_UNAVAILABLE");
  });

  it("never returns fields outside the content schema", async () => {
    publishContent({ ...CONTENT, internalNote: "synthetic-private" }, 2);
    expect(JSON.stringify((await call("GET", "/v1/catalog")).body)).not.toContain("synthetic-private");
  });

  it("changes the offer version on publish, and refuses an order accepted under the old one", async () => {
    const stale = await order(1);
    publishContent({ ...CONTENT, season: { en: "Spring", ur: "بہار" } }, 2);
    expect(await offerVersion()).not.toBe(stale.offerVersion);
    expect(await call("POST", "/v1/orders", stale)).toMatchObject({ status: 409, body: { error: { code: "OFFER_CHANGED" } } });
    expect(count("orders")).toBe(0);
  });

  it("gives a rollback a new offer version even though the text is the same", async () => {
    const first = await offerVersion();
    publishContent(CONTENT, 2);
    expect(await offerVersion()).not.toBe(first);
  });

  it("refuses new orders while the offer is inactive, but still returns an order placed before", async () => {
    const placed = await create(1);
    expect(placed.status).toBe(201);
    publishContent({ ...CONTENT, active: false }, 2);
    expect(await create(2)).toMatchObject({ status: 409, body: { error: { code: "OFFER_INACTIVE" } } });
    expect(count("orders")).toBe(1);
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body.orderNumber).toBe(placed.body.orderNumber);
  });

  it("records the content version and the prices the customer accepted, and keeps them after later changes", async () => {
    await create(1);
    publishContent(CONTENT, 2);
    sqlite.prepare("UPDATE cod_configuration SET fee_pkr=200 WHERE id='default'").run();
    const row = sqlite.prepare("SELECT metadata_json FROM audit_log WHERE action='WEB_SEEDEXPRESS_ORDER'").get() as { metadata_json: string };
    expect(JSON.parse(row.metadata_json)).toMatchObject({ contentVersion: 1, tariff: { cod: 125, seeds: 0 } });
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body.total).toBe(375);
  });

  it("serves an image only while the published version references it and its bytes match", async () => {
    const bytes = png(7);
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
    objects.set(`seedexpress-content/${hash}`, bytes.slice().buffer);
    const get = async () => {
      const ts = Math.floor(Date.now() / 1000), path = `/v1/media/${hash}`;
      return (await worker.fetch(new Request(`https://web-intake.internal${path}`, { headers: { "x-gfs-intake": `${ts}.${await signRequest(KEY, ts, "GET", path, new ArrayBuffer(0))}` } }), env)).status;
    };
    expect(await get()).toBe(404);
    publishContent({ ...CONTENT, images: [{ sha256: hash, alt: { en: "Synthetic", ur: "نمونہ" } }] }, 2);
    expect(await get()).toBe(200);
    objects.set(`seedexpress-content/${hash}`, png(8).slice().buffer);
    expect(await get()).toBe(404);
  });
});

describe("COD intake", () => {
  it("creates one confirmed COD order in the shape the existing checkout produces", async () => {
    const { status, body } = await create(1);
    expect(status).toBe(201);
    expect(body).toMatchObject({ orderNumber: expect.stringMatching(/^FS-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/), state: "COD_CONFIRMED", total: 375, contact: "03••••••567", tracking: expect.stringMatching(/^VPL\d{8}$/) });
    expect(sqlite.prepare("SELECT state,payment_status,seed_price,delivery_fee,fertilizer_fee,total_payable,province,offer_code FROM orders").get())
      .toEqual({ state: "COD_PENDING", payment_status: "COD_PENDING", seed_price: 0, delivery_fee: 250, fertilizer_fee: 0, total_payable: 250, province: "Punjab", offer_code: "FREE_5_PACK_VEGETABLE_SEEDS" });
    expect(sqlite.prepare("SELECT expected_amount,review_state,method,approved_amount FROM payments").get()).toEqual({ expected_amount: 250, review_state: "COD_PENDING", method: null, approved_amount: null });
    expect(sqlite.prepare("SELECT base_amount_pkr,cod_fee_pkr,quoted_total_pkr,test_hold,status,policy_revision FROM cod_order_details").get())
      .toEqual({ base_amount_pkr: 250, cod_fee_pkr: 125, quoted_total_pkr: 375, test_hold: 0, status: "COD_PENDING", policy_revision: "synthetic-1" });
    expect(count("audit_log", "action='COD_ORDER_CONFIRMED' AND actor_type='CUSTOMER' AND json_extract(metadata_json,'$.totalPkr')=375")).toBe(1);
    expect(count("audit_log", "id='web-order:'||(SELECT id FROM orders) AND json_extract(metadata_json,'$.source')='WEB_SEEDEXPRESS'")).toBe(1);
  });

  const provinces = { punjab: 250, sindh: 300, kpk: 300, islamabad: 300, ajk: 300, gb: 300, balochistan: 350 };
  let n = 100;
  for (const [province, delivery] of Object.entries(provinces)) for (const fertilizer of [false, true]) for (const payment of ["cod", "advance"] as const) {
    const id = ++n, total = delivery + (fertilizer ? 250 : 0) + (payment === "cod" ? 125 : 0);
    it(`prices ${province} ${payment} ${fertilizer ? "with" : "without"} fertilizer at ${total}`, async () => {
      verifyMethod("JAZZCASH");
      expect(await create(id, { province, fertilizer, payment, expectedTotal: total })).toMatchObject({ status: 201, body: { total } });
    });
  }

  it("refuses a client-chosen amount", async () => {
    expect((await create(1, { expectedTotal: 1 })).body.error.code).toBe("OFFER_CHANGED");
    expect(count("orders")).toBe(0);
  });

  it("refuses a stale offer version", async () => {
    const stale = await order(1);
    sqlite.prepare("UPDATE province_delivery_rates SET delivery_fee_pkr=260 WHERE province='Punjab'").run();
    expect((await call("POST", "/v1/orders", stale)).body.error.code).toBe("OFFER_CHANGED");
  });

  for (const field of ["offerAccepted", "termsAccepted"]) for (const value of [false, "true", 1, null]) {
    it(`requires ${field}, not ${JSON.stringify(value)}`, async () => {
      expect((await create(1, { [field]: value })).body.error.code).toBe("ACCEPTANCE_REQUIRED");
      expect(count("orders")).toBe(0);
    });
  }

  for (const field of ["wa_id", "waId", "whatsapp_number", "whatsappNumber", "normalized_whatsapp_number", "bsuid"]) {
    it(`rejects ${field} at the top level and inside shipping`, async () => {
      expect((await create(1, { [field]: "923001234567" })).body.error.code).toBe("WHATSAPP_FIELD_FORBIDDEN");
      const nested = await order(1);
      expect((await call("POST", "/v1/orders", { ...nested, shipping: { ...nested.shipping, [field]: "923001234567" } })).body.error.code).toBe("WHATSAPP_FIELD_FORBIDDEN");
      expect(count("customers")).toBe(0);
    });
  }

  it("rejects unknown fields, bad phone numbers and control characters", async () => {
    expect((await create(1, { price: 0 })).status).toBe(422);
    const base = await order(1);
    for (const patch of [{ phone: "03001234567" }, { phone: "+92300123" }, { name: "A\u0000B" }, { address: "x" }, { city: "Lake‮view" }]) {
      expect((await call("POST", "/v1/orders", { ...base, shipping: { ...base.shipping, ...patch } })).body.error.code).toBe("INVALID_SHIPPING");
    }
  });

  it("creates canary COD orders under Admin's do-not-ship hold, including a switch from advance", async () => {
    env.WEB_COD_TEST_HOLD = "true";
    expect((await create(1)).status).toBe(201);
    expect(sqlite.prepare("SELECT test_hold,status FROM cod_order_details").get()).toEqual({ test_hold: 1, status: "COD_PENDING" });
    expect(count("audit_log", "action='COD_ORDER_CONFIRMED' AND json_extract(metadata_json,'$.testHold')=1")).toBe(1);
  });

  it("holds nothing unless the flag is exactly true", async () => {
    env.WEB_COD_TEST_HOLD = "1";
    expect((await create(1)).status).toBe(201);
    expect(count("cod_order_details", "test_hold=0")).toBe(1);
  });

  it("is refused while intake is switched off or COD is disabled", async () => {
    const body = await order(1);
    env.WEB_INTAKE_ENABLED = "false";
    expect((await call("POST", "/v1/orders", body)).body.error.code).toBe("INTAKE_DISABLED");
    env.WEB_INTAKE_ENABLED = "true";
    sqlite.prepare("UPDATE cod_configuration SET enabled=0").run();
    expect((await call("POST", "/v1/orders", body)).body.error.code).toBe("COD_UNAVAILABLE");
    expect(count("orders")).toBe(0);
  });
});

describe("WhatsApp isolation", () => {
  const allowed = new Set(["customers", "orders", "order_items", "payments", "payment_receipts", "audit_log", "cod_order_details", "order_eligibility_locks", "order_counters", "order_number_sequences", "tracking_references", "tracking_reference_sequences"]);
  const tables = () => (sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map((t) => t.name);
  const snapshot = () => Object.fromEntries(tables().filter((t) => !allowed.has(t)).map((t) => [t, JSON.stringify(sqlite.prepare(`SELECT * FROM "${t}"`).all())]));

  it("changes no table outside the order tables, on COD, advance, receipt and switching", async () => {
    verifyMethod("JAZZCASH");
    const before = snapshot();
    expect((await create(1)).status).toBe(201);
    expect((await advance(2)).status).toBe(201);
    expect((await receipt(2)).status).toBe(201);
    expect((await advance(3)).status).toBe(201);
    expect((await toCod(3)).status).toBe(200);
    expect(snapshot()).toEqual(before);
    for (const table of ["outbox_jobs", "outbound_messages", "whatsapp_events", "whatsapp_conversations", "leads", "lead_sources", "capi_events", "meta_attribution", "order_requests"]) expect(count(table), table).toBe(0);
  });

  it("stores no WhatsApp identity and resolves to no chat recipient", async () => {
    await create(1);
    expect(sqlite.prepare("SELECT wa_id,bsuid,bsuid_business_id,whatsapp_username,whatsapp_number,normalized_whatsapp_number,contact_number FROM customers").get())
      .toEqual({ wa_id: null, bsuid: null, bsuid_business_id: null, whatsapp_username: null, whatsapp_number: null, normalized_whatsapp_number: null, contact_number: "03001234567" });
    expect(sqlite.prepare(`SELECT ${orderChatWaIdSql("c")} AS recipient FROM orders o JOIN customers c ON c.id=o.customer_id`).get()).toEqual({ recipient: null });
  });

  it("does not attach to, change or resolve to an existing WhatsApp customer with the same phone number", async () => {
    const at = "2026-12-10T10:00:00.000Z";
    sqlite.prepare("INSERT INTO customers(id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at,normalized_contact_number,whatsapp_number,normalized_whatsapp_number) VALUES('wa-customer','923001234567','Existing Synthetic','Other Road','Mosque','Elsewhere','03001234567','+923001234567','other',?,?,'+923001234567','+923001234567','+923001234567')").run(at, at);
    const existing = sqlite.prepare("SELECT * FROM customers WHERE id='wa-customer'").get();
    const before = snapshot();
    expect((await create(1)).status).toBe(201);
    expect(sqlite.prepare("SELECT * FROM customers WHERE id='wa-customer'").get()).toEqual(existing);
    expect(count("customers")).toBe(2);
    expect(count("orders", "customer_id='wa-customer'")).toBe(0);
    expect(sqlite.prepare(`SELECT ${orderChatWaIdSql("c")} AS recipient FROM orders o JOIN customers c ON c.id=o.customer_id`).get()).toEqual({ recipient: null });
    expect(snapshot()).toEqual(before);
  });
});

describe("idempotency and recovery", () => {
  it("returns the same order for a repeated request", async () => {
    const body = await order(1);
    const first = await call("POST", "/v1/orders", body);
    expect(await call("POST", "/v1/orders", body)).toEqual({ status: 200, body: first.body });
    expect(count("orders")).toBe(1);
  });

  it("refuses the same reference with different content", async () => {
    await create(1);
    expect((await create(1, { fertilizer: true, expectedTotal: 625 })).body.error.code).toBe("CONFLICT");
    expect(count("orders")).toBe(1);
  });

  it("creates one order from simultaneous identical requests", async () => {
    const body = await order(1);
    const results = await Promise.all(Array.from({ length: 6 }, () => call("POST", "/v1/orders", body)));
    expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.orderNumber)).size).toBe(1);
    expect(count("orders")).toBe(1);
    expect(count("order_eligibility_locks")).toBe(1);
  });

  it("recovers the order when the commit succeeded but its response was lost", async () => {
    const body = await order(1);
    afterCommit = () => { throw new Error("connection reset after commit"); };
    const result = await call("POST", "/v1/orders", body);
    expect(result).toMatchObject({ status: 200, body: { state: "COD_CONFIRMED" } });
    expect(count("orders")).toBe(1);
  });

  it("returns a committed order even after intake is switched off and prices change", async () => {
    const body = await order(1);
    const first = await call("POST", "/v1/orders", body);
    env.WEB_INTAKE_ENABLED = "false";
    sqlite.prepare("UPDATE province_delivery_rates SET delivery_fee_pkr=999").run();
    expect(await call("POST", "/v1/orders", body)).toEqual({ status: 200, body: first.body });
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body).toEqual(first.body);
  });

  it("leaves nothing behind, including the household claim, when the batch fails", async () => {
    sqlite.exec("CREATE TRIGGER synthetic_failure BEFORE INSERT ON payments BEGIN SELECT RAISE(ABORT,'synthetic'); END");
    expect((await create(1)).status).toBe(503);
    for (const table of ["customers", "orders", "order_items", "payments", "audit_log", "order_eligibility_locks"]) expect(count(table), table).toBe(0);
    sqlite.exec("DROP TRIGGER synthetic_failure");
    expect((await create(1)).status).toBe(201);
  });

  it("rolls the whole order back if the COD confirmation cannot be written", async () => {
    sqlite.exec("CREATE TRIGGER synthetic_failure BEFORE INSERT ON cod_order_details BEGIN SELECT RAISE(IGNORE); END");
    expect((await create(1)).status).toBe(503);
    expect(count("orders")).toBe(0);
  });

  it("answers 404 for an unknown reference", async () => {
    expect((await call("GET", `/v1/orders/${ref(9)}`)).status).toBe(404);
  });
});

describe("household limit", () => {
  const other = () => ({ ...shipping, phone: "+923007654321" });
  const age = (hours: number) => {
    const at = new Date(Date.now() - hours * 3_600_000).toISOString();
    sqlite.prepare("UPDATE orders SET created_at=?").run(at);
    sqlite.prepare("UPDATE order_eligibility_locks SET last_order_at=?").run(at);
  };

  it("releases the address of an unpaid advance order once its reservation ends", async () => {
    verifyMethod("JAZZCASH");
    expect((await advance(1)).status).toBe(201);
    const early = await create(2, { shipping: other() });
    expect(early.body.error.code).toBe("HOUSEHOLD_LIMIT");
    expect(Date.parse(early.body.error.nextEligibleAt) - Date.now()).toBeLessThanOrEqual(120 * 60_000);
    age(3);
    expect((await create(3, { shipping: other() })).status).toBe(201);
  });

  it("keeps the address of a confirmed order for the full window", async () => {
    expect((await create(1)).status).toBe(201);
    age(3);
    expect((await create(2, { shipping: other() })).body.error.code).toBe("HOUSEHOLD_LIMIT");
  });

  const shipping = { name: "Synthetic Gardener", phone: "+923001234567", city: "Lakeview", address: "House 1 Orchard Lane", landmark: "Near the park" };

  it("allows one order per household in 14 days, whatever the phone number", async () => {
    expect((await create(1, { shipping })).status).toBe(201);
    expect((await create(2, { shipping: { ...shipping, phone: "+923007654321", address: "  house 1 orchard LANE " } })).body.error.code).toBe("HOUSEHOLD_LIMIT");
    expect(count("orders")).toBe(1);
  });

  it("allows the household again after the window", async () => {
    expect((await create(1, { shipping })).status).toBe(201);
    sqlite.prepare("UPDATE order_eligibility_locks SET last_order_at=?").run(new Date(Date.now() - 15 * 86400_000).toISOString());
    expect((await create(2, { shipping })).status).toBe(201);
  });
});

describe("eligibility asked before ordering", () => {
  const ask = (patch: Record<string, unknown> = {}) => call("POST", "/v1/eligibility", { phone: "+923001234567", address: "House 1 Orchard Lane", city: "Lakeview", testToken: "", ...patch });
  const days = (value: string) => (Date.parse(value) - Date.now()) / 86_400_000;

  it("allows a number and address with no order", async () => {
    expect(await ask()).toEqual({ status: 200, body: {} });
  });

  it("answers an accepted order with a date and nothing else", async () => {
    expect((await create(1)).status).toBe(201);
    const byAddress = await ask({ phone: "+923007654321" });
    expect(Object.keys(byAddress.body)).toEqual(["blockedUntil"]);
    expect(days(byAddress.body.blockedUntil)).toBeGreaterThan(13.9);
    expect(days(byAddress.body.blockedUntil)).toBeLessThanOrEqual(14);
    expect((await create(2, { shipping: { name: "Synthetic Neighbour", phone: "+923007654321", city: "Lakeview", address: "House 1 Orchard Lane", landmark: "Near the park" } })).body.error)
      .toMatchObject({ code: "HOUSEHOLD_LIMIT", nextEligibleAt: byAddress.body.blockedUntil });
  });

  it("refuses an incomplete question", async () => {
    expect((await ask({ phone: "03001234567" })).status).toBe(422);
  });
});

describe("advance payment", () => {
  beforeEach(() => verifyMethod("JAZZCASH"));

  it("is refused while advance is switched off", async () => {
    env.WEB_ADVANCE_ENABLED = "false";
    expect((await advance(1)).body.error.code).toBe("ADVANCE_UNAVAILABLE");
  });

  it("creates an unpaid order awaiting a receipt", async () => {
    expect(await advance(1)).toMatchObject({ status: 201, body: { state: "AWAITING_PAYMENT", total: 250 } });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "DETAILS_COMPLETED", payment_status: "PENDING" });
    expect(count("cod_order_details")).toBe(0);
  });

  it("serves recipient details and the verified QR for an enabled method only", async () => {
    expect((await call("GET", "/v1/methods/JAZZCASH")).body).toEqual({ id: "JAZZCASH", displayName: "JazzCash", recipientName: "Synthetic Recipient", tillId: "000000", hasQr: true });
    expect((await call("GET", "/v1/methods/BANK_TRANSFER")).body.error.code).toBe("METHOD_UNAVAILABLE");
    objects.set("qr/JAZZCASH.png", new TextEncoder().encode("substituted").buffer as ArrayBuffer);
    expect((await call("GET", "/v1/methods/JAZZCASH/qr")).body.error.code).toBe("METHOD_UNAVAILABLE");
  });

  it("puts a receipt into payment review and never marks it paid", async () => {
    await advance(1);
    expect(await receipt(1)).toMatchObject({ status: 201, body: { state: "RECEIPT_REVIEW", total: 250, method: "JAZZCASH" } });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "PAYMENT_REVIEW", payment_status: "PENDING" });
    expect(sqlite.prepare("SELECT review_state,method,customer_transaction_reference,approved_amount,approved_at FROM payments").get()).toEqual({ review_state: "REVIEW", method: "JAZZCASH", customer_transaction_reference: "TID900001", approved_amount: null, approved_at: null });
    const [key] = [...objects.keys()].filter((k) => k.startsWith("receipts/"));
    expect(key).toMatch(/^receipts\/web-seedexpress\/web-[0-9a-f]{32}\/[0-9a-f]{64}$/);
    expect(JSON.stringify(sqlite.prepare("SELECT * FROM audit_log").all())).not.toContain("TID900001");
  });

  it("treats an identical resubmission as the same submission", async () => {
    await advance(1);
    const first = await receipt(1);
    expect(await receipt(1)).toEqual({ status: 200, body: first.body });
    expect(count("payment_receipts")).toBe(1);
  });

  it("refuses a second, different receipt while the first is unresolved", async () => {
    await advance(1);
    await receipt(1);
    expect((await receipt(1, { tid: "TID900002", bytes: png(2) })).body.error.code).toBe("RECEIPT_ALREADY_SUBMITTED");
    expect(count("payment_receipts")).toBe(1);
  });

  it("refuses a transaction ID already used by another order", async () => {
    await advance(1); await advance(2);
    await receipt(1);
    expect((await receipt(2, { tid: "tid900001", bytes: png(3) })).body.error.code).toBe("DUPLICATE_TID");
    expect([...objects.keys()].filter((k) => k.startsWith("receipts/"))).toHaveLength(1);
  });

  it("lets only one of two orders racing with the same transaction ID through, and keeps no orphan file", async () => {
    await advance(1); await advance(2);
    const results = await Promise.all([receipt(1), receipt(2, { bytes: png(4) })]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(count("payment_receipts")).toBe(1);
    expect([...objects.keys()].filter((k) => k.startsWith("receipts/"))).toHaveLength(1);
  });

  it("refuses a wrong amount, a non-image and a malformed transaction ID", async () => {
    await advance(1);
    expect((await receipt(1, { amount: 249 })).body.error.code).toBe("AMOUNT_MISMATCH");
    expect((await receipt(1, { bytes: new TextEncoder().encode("<svg onload=alert(1)>") })).body.error.code).toBe("INVALID_RECEIPT");
    expect((await receipt(1, { tid: "a b;" })).body.error.code).toBe("INVALID_TID");
    expect(count("payment_receipts")).toBe(0);
  });

  it("refuses a file over 5 MiB", async () => {
    await advance(1);
    const big = new Uint8Array(5 * 1024 * 1024 + 1); big.set(png());
    expect((await receipt(1, { bytes: big })).status).toBe(413);
  });

  it("refuses a receipt for a method that was disabled after the order was placed", async () => {
    await advance(1);
    sqlite.prepare("UPDATE payment_methods SET enabled=0 WHERE method='JAZZCASH'").run();
    expect((await receipt(1)).body.error.code).toBe("METHOD_UNAVAILABLE");
    expect((await toCod(1)).status).toBe(200);
  });
});

describe("switching from advance to COD", () => {
  beforeEach(() => verifyMethod("JAZZCASH"));

  it("converts an unpaid order in place, keeping its number, and is idempotent", async () => {
    const created = await advance(1);
    const switched = await toCod(1);
    expect(switched).toMatchObject({ status: 200, body: { orderNumber: created.body.orderNumber, state: "COD_CONFIRMED", total: 375, contact: "03••••••567", tracking: expect.stringMatching(/^VPL\d{8}$/) } });
    expect(await toCod(1)).toEqual(switched);
    expect(count("orders")).toBe(1);
    expect(count("audit_log", "action='COD_ORDER_CONFIRMED'")).toBe(1);
  });

  it("works more than 24 hours after the order was placed", async () => {
    await advance(1);
    sqlite.prepare("UPDATE orders SET created_at=?,updated_at=?").run("2026-12-10T00:00:00.000Z", "2026-12-10T00:00:00.000Z");
    expect((await toCod(1)).body.state).toBe("COD_CONFIRMED");
  });

  it("requires the customer to have seen the COD total", async () => {
    await advance(1);
    expect((await toCod(1, 250)).body.error.code).toBe("OFFER_CHANGED");
  });

  it("is refused once a receipt is awaiting review", async () => {
    await advance(1);
    await receipt(1);
    expect((await toCod(1)).body.error.code).toBe("SWITCH_NOT_ALLOWED");
    expect(count("cod_order_details")).toBe(0);
  });

  it("is refused once payment is verified", async () => {
    await advance(1);
    await receipt(1);
    sqlite.prepare("UPDATE payments SET review_state='APPROVED'").run();
    expect((await toCod(1)).body.error.code).toBe("SWITCH_NOT_ALLOWED");
  });

  for (const [label, sql] of [
    ["a transaction ID is on file", "UPDATE payments SET customer_transaction_reference='TID1'"],
    ["a method was recorded", "UPDATE payments SET method='JAZZCASH'"],
    ["a tracking number was allocated", "INSERT INTO tracking_references SELECT id,'VPL26120001','VPL','2612',1,'test','2026-12-17' FROM orders"],
  ] as const) {
    it(`is refused when ${label}`, async () => {
      await advance(1);
      sqlite.exec(sql);
      expect((await toCod(1)).body.error.code).toBe("SWITCH_NOT_ALLOWED");
      expect(count("cod_order_details")).toBe(0);
    });
  }

  it("is refused for a cancelled order", async () => {
    await advance(1);
    sqlite.prepare("UPDATE orders SET cancelled_at=?").run(new Date().toISOString());
    expect((await toCod(1)).body.error.code).toBe("SWITCH_NOT_ALLOWED");
  });

  it("closes the receipt path once the order is COD", async () => {
    await advance(1);
    await toCod(1);
    expect((await receipt(1)).body.error.code).toBe("ORDER_IS_COD");
    expect(count("payment_receipts")).toBe(0);
  });

  it("lets exactly one of a simultaneous switch and receipt win", async () => {
    await advance(1);
    const [a, b] = await Promise.all([toCod(1), receipt(1)]);
    expect(count("cod_order_details") + count("payment_receipts")).toBe(1);
    expect([a.status, b.status].filter((s) => s < 300)).toHaveLength(1);
  });
});

describe("tracking allocation", () => {
  const refs = () => sqlite.prepare("SELECT prefix,month,sequence FROM tracking_references ORDER BY prefix,month,sequence").all();
  const orderIds = () => (sqlite.prepare("SELECT id FROM orders ORDER BY created_at,id").all() as Array<{ id: string }>).map((o) => o.id);
  const confirmed = async (n: number) => {
    // Created with allocation unavailable, so each test decides when and how the number is taken.
    sqlite.exec("CREATE TABLE parked_migration AS SELECT * FROM cod_schema_migrations WHERE version='0054'; DELETE FROM cod_schema_migrations WHERE version='0054';");
    const created = await create(n);
    sqlite.exec("INSERT INTO cod_schema_migrations SELECT * FROM parked_migration; DROP TABLE parked_migration;");
    expect(created.status).toBe(201);
    expect(created.body.tracking).toBeUndefined();
    return (sqlite.prepare("SELECT id FROM orders WHERE order_number=?").get(created.body.orderNumber) as { id: string }).id;
  };
  const VPL = (orderId: string, now: string) => allocateTrackingReference(env.DB, { orderId, prefix: "VPL", actor: "synthetic", eligibilitySql: "1=1", now: new Date(now) });

  it("answers a confirmed COD order with its VPL number straight away", async () => {
    const created = await create(1);
    expect(created.status).toBe(201);
    expect(created.body.tracking).toMatch(ARTICLE_NUMBER_PATTERN);
    expect(created.body.tracking).toMatch(/^VPL\d{4}1000$/);
    expect(created.body.tracking).toHaveLength(11);
    expect(count("audit_log", "action='TRACKING_REFERENCE_ALLOCATED'")).toBe(1);
  });

  it("keeps the same number on retry, on refresh and when the minute job runs", async () => {
    const first = await create(1);
    expect((await create(1)).body.tracking).toBe(first.body.tracking);
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body.tracking).toBe(first.body.tracking);
    expect((await allocatePendingTrackingReferences(env.DB, { fromIso: "2026-12-10T00:00:00.000Z", actor: "synthetic" })).allocated).toBe(0);
    expect(refs()).toHaveLength(1);
  });

  it("allocates nothing while an advance order is unpaid or its receipt is only submitted", async () => {
    verifyMethod("JAZZCASH");
    expect((await advance(1)).body.tracking).toBeUndefined();
    expect((await receipt(1)).body.tracking).toBeUndefined();
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body.tracking).toBeUndefined();
    expect((await allocatePendingTrackingReferences(env.DB, { fromIso: "2026-12-10T00:00:00.000Z", actor: "synthetic" })).allocated).toBe(0);
    expect(refs()).toEqual([]);
  });

  it("still accepts the order when the allocator is unavailable, and numbers it on a later status read", async () => {
    await confirmed(1);
    expect(refs()).toEqual([]);
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body.tracking).toMatch(/^VPL\d{4}1000$/);
  });

  it("never numbers a held release canary, including retries and status reads with the canary switch on or off", async () => {
    env.WEB_COD_TEST_HOLD = "true";
    const canary = await create(1);
    expect(canary.body).toMatchObject({ test: true });
    expect(canary.body.tracking).toBeUndefined();
    expect((await create(1)).body.tracking).toBeUndefined();
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body.tracking).toBeUndefined();
    await confirmed(2);
    env.WEB_COD_TEST_HOLD = "false";
    expect((await call("GET", `/v1/orders/${ref(2)}`)).body.tracking).toBeUndefined();
    expect(refs()).toEqual([]);
    expect(count("tracking_reference_sequences")).toBe(0);
    expect(count("audit_log", "action='TRACKING_REFERENCE_ALLOCATED'")).toBe(0);
  });

  it("gives concurrent website and other-channel allocations different numbers from one sequence", async () => {
    const web = [await confirmed(1), await confirmed(2), await confirmed(3)];
    const other = [await confirmed(4), await confirmed(5)];
    const results = await Promise.all([
      call("GET", `/v1/orders/${ref(1)}`), call("GET", `/v1/orders/${ref(2)}`), call("GET", `/v1/orders/${ref(3)}`),
      allocatePendingTrackingReferences(env.DB, { fromIso: "2026-12-10T00:00:00.000Z", actor: "synthetic" }),
    ]);
    expect(results).toHaveLength(4);
    for (const id of [...web, ...other]) expect(count("tracking_references", `order_id='${id}'`)).toBe(1);
    expect((refs() as Array<{ sequence: number }>).map((r) => r.sequence)).toEqual([1000, 1001, 1002, 1003, 1004]);
  });

  it("uses the Asia/Karachi month across month and year boundaries", async () => {
    const [a, b, c, d] = [await confirmed(1), await confirmed(2), await confirmed(3), await confirmed(4)];
    expect(await VPL(a, "2026-12-31T18:59:59.000Z")).toEqual({ status: "ALLOCATED", reference: "VPL26121000" });
    expect(await VPL(b, "2026-12-31T19:00:00.000Z")).toEqual({ status: "ALLOCATED", reference: "VPL27011000" });
    expect(await VPL(c, "2027-01-31T19:00:00.000Z")).toEqual({ status: "ALLOCATED", reference: "VPL27021000" });
    expect(await VPL(d, "2027-01-15T06:00:00.000Z")).toEqual({ status: "ALLOCATED", reference: "VPL27011001" });
  });

  it("keeps RGL in the owner's pinned 2611 series", async () => {
    const id = await confirmed(1);
    expect(await allocateTrackingReference(env.DB, { orderId: id, prefix: "RGL", actor: "synthetic", eligibilitySql: "1=1", now: new Date("2027-03-10T06:00:00.000Z") })).toEqual({ status: "ALLOCATED", reference: "RGL26111000" });
  });

  it("pads the month with a leading zero and never changes the 11-character form", async () => {
    const id = await confirmed(1);
    const result = await VPL(id, "2027-03-10T06:00:00.000Z");
    expect(result).toEqual({ status: "ALLOCATED", reference: "VPL27031000" });
  });

  it("fails safely at 9999 without wrapping, widening or losing the order", async () => {
    const [a, b] = [await confirmed(1), await confirmed(2)];
    sqlite.exec("INSERT INTO tracking_reference_sequences(prefix,month,next_sequence) VALUES('VPL','2612',9999)");
    expect(await VPL(a, "2026-12-17T06:00:00.000Z")).toEqual({ status: "ALLOCATED", reference: "VPL26129999" });
    expect(await VPL(b, "2026-12-17T06:00:00.000Z")).toEqual({ status: "SEQUENCE_EXHAUSTED" });
    expect(count("tracking_references", `order_id='${b}'`)).toBe(0);
    expect(count("orders")).toBe(2);
  });

  it("hides the number of a cancelled order and never gives it to another order", async () => {
    const first = await create(1);
    sqlite.prepare("UPDATE orders SET cancelled_at=?").run("2026-12-17T06:00:00.000Z");
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body).toMatchObject({ orderNumber: first.body.orderNumber, state: "CLOSED", total: 375, contact: "03••••••567" });
    const second = await create(2);
    expect(second.body.tracking).toMatch(/^VPL\d{4}1001$/);
    expect(() => sqlite.exec("DELETE FROM tracking_references")).toThrow();
    expect(orderIds()).toHaveLength(2);
  });

  it("refuses a change of payment method once a number exists", async () => {
    verifyMethod("JAZZCASH");
    await advance(1);
    const [id] = orderIds();
    sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,'RGL26111000','RGL','2611',1000,'synthetic','2026-12-17T06:00:00.000Z')").run(id!);
    expect((await toCod(1)).body.error.code).toBe("SWITCH_NOT_ALLOWED");
    expect(count("cod_order_details")).toBe(0);
  });

  it("records the order language once and does not change it on a retry in the other language", async () => {
    expect((await create(1, { locale: "ur" })).status).toBe(201);
    expect((await create(1, { locale: "en" })).body.error.code).toBe("CONFLICT");
    expect(sqlite.prepare("SELECT json_extract(metadata_json,'$.locale') AS locale FROM audit_log WHERE action='WEB_SEEDEXPRESS_ORDER'").all()).toEqual([{ locale: "ur" }]);
  });
});

describe("existing Admin, unmodified workflows", () => {
  const origin = "https://admin.example.test";
  const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
  let session: Record<string, string>;
  const adminEnv = () => ({ DB: env.DB, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", COD_REFERENCE_HMAC_KEY: "synthetic-cod-reference-key-0123456789" }) as never;
  const get = async (path: string) => {
    const response = await admin.fetch(new Request(`${origin}${path}`, { headers: auth }), adminEnv());
    const text = await response.text();
    return { status: response.status, text, body: text.startsWith("{") ? JSON.parse(text) : null };
  };
  const post = async (path: string, body: unknown) => {
    const response = await admin.fetch(new Request(`${origin}${path}`, { method: "POST", headers: { ...auth, ...session, origin, "content-type": "application/json" }, body: JSON.stringify(body) }), adminEnv());
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const orderId = () => (sqlite.prepare("SELECT id FROM orders").get() as { id: string }).id;
  const whatsappRows = () => count("outbox_jobs") + count("outbound_messages") + count("whatsapp_events") + count("whatsapp_conversations");

  beforeEach(async () => {
    const response = await admin.fetch(new Request(`${origin}/api/csrf`, { headers: auth }), adminEnv());
    session = { "x-csrf-token": (await response.json() as { csrfToken: string }).csrfToken, cookie: response.headers.get("set-cookie")!.split(";", 1)[0]! };
  });

  it("lists a web order as Website and filters by source", async () => {
    const created = await create(1);
    const web = await get("/api/orders?source=web");
    expect(web.status).toBe(200);
    expect(web.body.orders).toEqual([expect.objectContaining({ orderNumber: created.body.orderNumber, source: "WEB_SEEDEXPRESS" })]);
    expect((await get("/api/orders?source=other")).body.orders).toEqual([]);
    expect((await get("/api/orders?source=bogus")).status).toBe(400);
    expect((await get(`/api/orders/${orderId()}`)).body.order.source).toBe("WEB_SEEDEXPRESS");
  });

  it("does not label an order without the intake marker", async () => {
    await create(1);
    sqlite.prepare("DELETE FROM audit_log WHERE action='WEB_SEEDEXPRESS_ORDER'").run();
    const { body } = await get("/api/orders");
    expect(body.orders).toHaveLength(1);
    expect(body.orders[0].source).toBeUndefined();
  });

  it("shows, filters and exports the language each website order was placed in", async () => {
    const english = await create(1), urdu = await create(2, { locale: "ur" });
    expect((await get("/api/orders?source=web_ur")).body.orders).toEqual([expect.objectContaining({ orderNumber: urdu.body.orderNumber, language: "ur" })]);
    expect((await get("/api/orders?source=web_en")).body.orders).toEqual([expect.objectContaining({ orderNumber: english.body.orderNumber, language: "en" })]);
    const id = (sqlite.prepare("SELECT id FROM orders WHERE order_number=?").get(urdu.body.orderNumber) as { id: string }).id;
    expect((await get(`/api/orders/${id}`)).body.order.language).toBe("ur");
    const csv = (await get("/api/orders/export?source=web")).text;
    expect(csv).toContain('"Website Order Language","Tracking Number","Tracking Status","WhatsApp Number"');
    expect(csv.split("\r\n").find((line) => line.includes(urdu.body.orderNumber))).toMatch(/"Urdu","[^"]*","[^"]*","[^"]*"$/);
    expect(csv.split("\r\n").find((line) => line.includes(english.body.orderNumber))).toMatch(/"English","[^"]*","[^"]*","[^"]*"$/);
  });

  it("offers the source filter on the orders page", async () => {
    const { status, text } = await get("/orders");
    expect(status).toBe(200);
    expect(text).toContain('<select name="source">');
    expect(text).toContain("'source',");
    expect(text).toContain("Website - no WhatsApp chat");
  });

  it("packs, books, dispatches, delivers and settles a web COD order with no WhatsApp rows", async () => {
    const created = await create(1);
    const number = created.body.orderNumber as string, id = orderId();
    await allocatePendingTrackingReferences(env.DB, { fromIso: "2026-12-10T00:00:00.000Z", actor: "synthetic" });
    const article = (sqlite.prepare("SELECT reference FROM tracking_references").get() as { reference: string }).reference;
    const move = (from: string, to: string) => post(`/api/orders/${id}/transition`, { from, to, confirmation: number });
    expect(await move("COD_PENDING", "PACKING")).toMatchObject({ status: 200 });
    expect(await move("PACKING", "DISPATCHED")).toMatchObject({ status: 409, body: { error: "COD_TRACKING_REQUIRED_BEFORE_DISPATCH" } });
    expect(await post(`/api/orders/${id}/tracking`, { trackingNumber: article, confirmation: number, bookingEvidence: "SYNTHETIC-BOOKING-001" })).toMatchObject({ status: 200 });
    expect(await move("PACKING", "DISPATCHED")).toMatchObject({ status: 200 });
    expect(await move("DISPATCHED", "DELIVERED")).toMatchObject({ status: 200 });
    expect(await move("DELIVERED", "COLLECTION_PENDING")).toMatchObject({ status: 200 });
    expect(await post(`/api/orders/${id}/mark-payment-received`, { confirmation: number, amountPkr: 375, moNumber: "SYNTHETIC-MO-0001", confirmed: true })).toMatchObject({ status: 200, body: { paymentStatus: "PAID" } });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "PAID", payment_status: "PAID" });
    // Settlement leaves the VPL number the customer was shown unchanged.
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body).toMatchObject({ orderNumber: number, state: "COD_CONFIRMED", total: 375, contact: "03••••••567", tracking: created.body.tracking });
    expect(article).toMatch(/^(GFS-)?VPL/);
    expect(count("tracking_references")).toBe(1);
    expect(whatsappRows()).toBe(0);
    expect(count("capi_events")).toBe(0);
  });

  it("shows the customer's reserved number in detail, list and search, then books and dispatches that same number", async () => {
    const created = await create(1);
    const number = created.body.orderNumber as string, article = created.body.tracking as string, id = orderId();
    expect(article).toMatch(ARTICLE_NUMBER_PATTERN);
    const url = `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=${article}`;
    const shown = async () => (await get(`/api/orders/${id}`)).body.order.tracking;
    expect(await shown()).toEqual({ number: article, status: "RESERVED", url });
    expect((await get("/api/orders")).body.orders[0].tracking).toEqual({ number: article, status: "RESERVED", url });
    for (const q of [article, article.toLowerCase(), article.slice(0, 7)]) expect((await get(`/api/orders?q=${q}`)).body.orders.map((o: { orderNumber: string }) => o.orderNumber), q).toEqual([number]);
    expect((await get("/api/orders?q=VPL99999999")).body.orders).toEqual([]);
    const move = (from: string, to: string) => post(`/api/orders/${id}/transition`, { from, to, confirmation: number });
    expect(await move("COD_PENDING", "PACKING")).toMatchObject({ status: 200 });
    expect((await shown()).status).toBe("RESERVED");
    expect(await post(`/api/orders/${id}/tracking`, { trackingNumber: article, confirmation: number })).toMatchObject({ status: 400, body: { error: "ASSIGNED_ARTICLE_NOT_POSTAL_BOOKING" } });
    expect(await post(`/api/orders/${id}/tracking`, { trackingNumber: article, confirmation: number, bookingEvidence: "SYNTHETIC-BOOKING-002" })).toMatchObject({ status: 200 });
    expect(await shown()).toEqual({ number: article, status: "BOOKED", url });
    expect(await move("PACKING", "DISPATCHED")).toMatchObject({ status: 200 });
    expect(await shown()).toEqual({ number: article, status: "DISPATCHED", url });
    expect(count("tracking_references")).toBe(1);
  });

  it("shows no postal number for a test order, even with a historical reservation", async () => {
    await create(1);
    const id = orderId();
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'WEB_TEST_ORDER','SYSTEM','ORDER',?,'synthetic','{}','2026-12-17T00:00:00.000Z')").run(`web-test:${id}`, id);
    expect((await get(`/api/orders/${id}`)).body.order.tracking).toBeNull();
    expect((await get("/api/orders")).body.orders[0].tracking).toBeNull();
  });

  it("puts the number, Post tracking and booking on the orders page, with no generic tracking link", async () => {
    const { text } = await get("/orders");
    for (const part of ["Copy tracking number", "Track on Pakistan Post", "Record Post booking", "esc(order.tracking.number)"]) expect(text).toContain(part);
    expect(text).not.toContain("track.asp");
    for (const script of text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) expect(() => new Function(script[1]!)).not.toThrow();
  });

  it("approves a website-only Bank payment while the shared WhatsApp switch stays off", async () => {
    verifyMethod("BANK_TRANSFER");
    sqlite.exec("UPDATE payment_methods SET enabled=0 WHERE method='BANK_TRANSFER'");
    sqlite.exec("INSERT INTO website_payment_approvals SELECT method,json_array(recipient_name,till_id,qr_r2_key,qr_sha256),'2026-12-01','test' FROM payment_methods WHERE method='BANK_TRANSFER'");
    const created = await advance(1);
    expect((await receipt(1, { method: "BANK_TRANSFER" })).status).toBeLessThan(300);
    const number = created.body.orderNumber as string, id = orderId(), payment = `${id}-payment`;
    expect(await post(`/api/payments/${payment}/approve`, { orderId: id, confirmation: number, settlementConfirmed: true, settlementEvidenceRef: "SYNTHETIC-STATEMENT-0002" }))
      .toMatchObject({ status: 200, body: { paymentStatus: "PAID" } });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "PAID", payment_status: "PAID" });
    expect(count("tracking_references")).toBe(1);
    expect(sqlite.prepare("SELECT enabled FROM payment_methods WHERE method='BANK_TRANSFER'").get()).toEqual({ enabled: 0 });
  });

  it("refuses to approve a Bank payment that has neither the shared switch nor a website approval", async () => {
    verifyMethod("BANK_TRANSFER");
    const created = await advance(1);
    await receipt(1, { method: "BANK_TRANSFER" });
    sqlite.exec("UPDATE payment_methods SET enabled=0 WHERE method='BANK_TRANSFER'");
    const number = created.body.orderNumber as string, id = orderId();
    expect((await post(`/api/payments/${id}-payment/approve`, { orderId: id, confirmation: number, settlementConfirmed: true, settlementEvidenceRef: "SYNTHETIC-STATEMENT-0003" })).status).toBe(409);
    expect(sqlite.prepare("SELECT payment_status FROM orders").get()).not.toEqual({ payment_status: "PAID" });
    expect(count("tracking_references")).toBe(0);
  });

  it("approves a web receipt only with settlement evidence, and queues no WhatsApp confirmation", async () => {
    verifyMethod("JAZZCASH");
    const created = await advance(1);
    await receipt(1);
    const number = created.body.orderNumber as string, id = orderId(), payment = `${id}-payment`;
    expect(await post(`/api/payments/${payment}/approve`, { orderId: id, confirmation: number })).toMatchObject({ status: 409, body: { error: "SETTLEMENT_EVIDENCE_REQUIRED" } });
    expect(await post(`/api/payments/${payment}/approve`, { orderId: id, confirmation: number, settlementConfirmed: true, settlementEvidenceRef: "SYNTHETIC-STATEMENT-0001" }))
      .toMatchObject({ status: 200, body: { paymentStatus: "PAID", paymentConfirmationQueue: "SUPPRESSED_WEB_ORDER" } });
    expect(sqlite.prepare("SELECT state,payment_status FROM orders").get()).toEqual({ state: "PAID", payment_status: "PAID" });
    // RGL exists as soon as the approval returns, before any status read or minute job.
    expect(sqlite.prepare("SELECT prefix,month,sequence FROM tracking_references").all()).toEqual([{ prefix: "RGL", month: "2611", sequence: 1000 }]);
    expect((await call("GET", `/v1/orders/${ref(1)}`)).body).toMatchObject({ state: "RECEIPT_REVIEW", verified: true, tracking: "RGL26111000" });
    expect(await post(`/api/payments/${payment}/approve`, { orderId: id, confirmation: number })).toMatchObject({ status: 200, body: { alreadyApproved: true, paymentConfirmationQueue: "SUPPRESSED_WEB_ORDER" } });
    expect(count("tracking_references")).toBe(1);
    expect((await toCod(1)).body.error.code).toBe("SWITCH_NOT_ALLOWED");
    expect(whatsappRows()).toBe(0);
    expect(count("capi_events")).toBe(0);
  });
});

describe("GFS-WEB-007 repeat-order rule", () => {
  const rule = {
    enabled: true, days: 15, holdMinutes: 120,
    notice: { en: "Each customer can receive five free seed packets once every 15 days.", ur: "ہر صارف پندرہ دن میں ایک مرتبہ بیجوں کے پانچ مفت پیکٹ حاصل کر سکتا ہے۔" },
    blocked: { en: "You can order again on {date}.", ur: "آپ {date} کو دوبارہ آرڈر کر سکتے ہیں۔" },
  };
  const T0 = Date.parse("2026-12-20T07:00:00.000Z");
  const DAY = 86_400_000, MIN = 60_000;
  const at = (ms: number) => vi.setSystemTime(ms);
  const iso = (ms: number) => new Date(ms).toISOString();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(T0);
    publishContent({ ...CONTENT, repeat: rule }, 2);
    verifyMethod("JAZZCASH");
    verifyMethod("EASYPAISA");
  });
  afterEach(() => { vi.useRealTimers(); });

  it("serves the EN and UR notice with the catalog", async () => {
    expect((await call("GET", "/v1/catalog")).body.content.repeat).toEqual(rule);
  });

  it("accepts the first order and blocks the second for the same number, at another address", async () => {
    expect((await create(1)).status).toBe(201);
    expect(await create(2)).toEqual({ status: 409, body: { error: { code: "REPEAT_LIMIT", nextEligibleAt: iso(T0 + 15 * DAY) } } });
    expect(count("orders")).toBe(1);
  });

  it("says nothing about the earlier order beyond the next eligible time", async () => {
    const first = await create(1);
    const refused = JSON.stringify((await create(2)).body);
    expect(refused).not.toContain(first.body.orderNumber);
    expect(refused).not.toMatch(/Orchard|Synthetic|923001234567/);
  });

  it("lets a different number order", async () => {
    expect((await create(1)).status).toBe(201);
    expect((await create(2, { shipping: { name: "Other Gardener", phone: "+923009876543", city: "Lakeview", address: "House 2 Orchard Lane", landmark: "Near the park" } })).status).toBe(201);
  });

  it("opens at exactly 15 complete days and not one millisecond earlier", async () => {
    expect((await create(1)).status).toBe(201);
    at(T0 + 15 * DAY - 1);
    expect((await create(2)).body.error.code).toBe("REPEAT_LIMIT");
    at(T0 + 15 * DAY);
    expect((await create(3)).status).toBe(201);
  });

  it("takes the interval from the published content", async () => {
    expect((await create(1)).status).toBe(201);
    publishContent({ ...CONTENT, repeat: { ...rule, days: 30 } }, 3);
    at(T0 + 20 * DAY);
    expect((await create(2)).body.error).toEqual({ code: "REPEAT_LIMIT", nextEligibleAt: iso(T0 + 30 * DAY) });
  });

  it("enforces nothing while the published rule is off or absent", async () => {
    expect((await create(1)).status).toBe(201);
    publishContent({ ...CONTENT, repeat: { ...rule, enabled: false } }, 3);
    expect((await create(2)).status).toBe(201);
    publishContent(CONTENT, 4);
    expect((await create(3)).status).toBe(201);
  });

  it.each([
    ["interval of zero", { days: 0 }], ["fractional interval", { days: 1.5 }], ["no hold", { holdMinutes: 0 }],
    ["message without a date", { blocked: { en: "Come back later.", ur: "بعد میں آئیں۔" } }], ["missing Urdu notice", { notice: { en: "x", ur: "" } }],
  ])("gives no offer at all when the published rule is invalid: %s", async (_name, patch) => {
    publishContent({ ...CONTENT, repeat: { ...rule, ...patch } }, 3);
    expect((await call("GET", "/v1/catalog")).body.error.code).toBe("CONTENT_UNAVAILABLE");
  });

  it("matches the number across stored formats", async () => {
    expect((await create(1)).status).toBe(201);
    // The same number as an older row or an Admin correction would hold it.
    expect(sqlite.prepare("SELECT contact_number,normalized_contact_number FROM customers").get()).toEqual({ contact_number: "03001234567", normalized_contact_number: "+923001234567" });
    expect((await create(2)).body.error.code).toBe("REPEAT_LIMIT");
  });

  it("is not reset by the other language or the other payment method", async () => {
    expect((await create(1)).status).toBe(201);
    expect((await create(2, { locale: "ur" })).body.error.code).toBe("REPEAT_LIMIT");
    expect((await advance(3)).body.error.code).toBe("REPEAT_LIMIT");
  });

  it("returns the original order to an identical retry", async () => {
    const first = await create(1);
    expect(await create(1)).toEqual({ status: 200, body: first.body });
  });

  it("lets one of several simultaneous checkouts for a number through", async () => {
    const bodies = await Promise.all([1, 2, 3, 4].map((n) => order(n)));
    const results = await Promise.all(bodies.map((body) => call("POST", "/v1/orders", body)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.body.error?.code === "REPEAT_LIMIT")).toHaveLength(3);
    expect(count("orders")).toBe(1);
    expect(count("order_eligibility_locks")).toBe(1);
  });

  it("refuses inside the transaction even if the earlier check saw nothing", async () => {
    const real = env.DB;
    let hide = false;
    expect((await create(1)).status).toBe(201);
    env.DB = new Proxy(real, { get(target, key) {
      if (key !== "prepare") return Reflect.get(target, key);
      return (sql: string) => {
        if (hide && sql.startsWith("SELECT accepted_at")) { hide = false; return { bind: () => ({ all: async () => ({ results: [] }) }) }; }
        return target.prepare(sql);
      };
    } });
    hide = true;
    expect((await create(2)).body.error.code).toBe("REPEAT_LIMIT");
    env.DB = real;
    expect(hide).toBe(false);
    expect(count("orders")).toBe(1);
    expect(count("order_eligibility_locks")).toBe(1);
  });

  describe("how each outcome counts", () => {
    it("cancelled after acceptance still counts", async () => {
      expect((await create(1)).status).toBe(201);
      sqlite.exec("DROP TRIGGER IF EXISTS cod_order_state_guard");
      sqlite.prepare("UPDATE orders SET cancelled_at=?,cancelled_by='synthetic',cancellation_reason='synthetic'").run(iso(T0));
      expect((await create(2)).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("archived after acceptance still counts", async () => {
      expect((await create(1)).status).toBe(201);
      sqlite.prepare("UPDATE orders SET archived_at=?,archived_by='synthetic',archive_reason='synthetic'").run(iso(T0));
      expect((await create(2)).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("a submitted receipt counts from the time it was submitted", async () => {
      expect((await advance(1)).status).toBe(201);
      at(T0 + 30 * MIN);
      expect((await receipt(1)).status).toBe(201);
      at(T0 + 5 * DAY);
      expect((await create(2)).body.error).toEqual({ code: "REPEAT_LIMIT", nextEligibleAt: iso(T0 + 30 * MIN + 15 * DAY) });
    });
    it("a receipt Admin rejected does not count", async () => {
      expect((await advance(1)).status).toBe(201);
      expect((await receipt(1)).status).toBe(201);
      sqlite.prepare("UPDATE payments SET review_state='REJECTED'").run();
      sqlite.prepare("UPDATE orders SET state='PAYMENT_REJECTED',payment_status='REJECTED'").run();
      expect((await create(2)).status).toBe(201);
    });
    it("an orders row that did not come from SeedExpress does not count", async () => {
      expect((await create(1)).status).toBe(201);
      sqlite.prepare("DELETE FROM audit_log WHERE action='WEB_SEEDEXPRESS_ORDER'").run();
      expect((await create(2)).status).toBe(201);
    });
  });

  describe("unpaid advance checkouts", () => {
    it("hold the number for the published minutes and do not consume the 15 days", async () => {
      expect((await advance(1)).status).toBe(201);
      expect((await create(2)).body.error).toEqual({ code: "REPEAT_LIMIT", nextEligibleAt: iso(T0 + 120 * MIN) });
      at(T0 + 120 * MIN);
      expect((await create(3)).status).toBe(201);
    });
    it("can still switch to COD themselves", async () => {
      expect((await advance(1)).status).toBe(201);
      expect((await toCod(1)).body.state).toBe("COD_CONFIRMED");
    });
    it("are not shown payee details once the number has another accepted order", async () => {
      expect((await advance(1)).status).toBe(201);
      at(T0 + 121 * MIN);
      expect((await create(2)).status).toBe(201);
      expect((await call("GET", `/v1/methods/JAZZCASH?ref=${ref(1)}`)).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("are not shown payee details while a newer checkout holds the number", async () => {
      expect((await advance(1)).status).toBe(201);
      at(T0 + 121 * MIN);
      expect((await advance(2)).status).toBe(201);
      expect((await call("GET", `/v1/methods/JAZZCASH?ref=${ref(1)}`)).body.error.code).toBe("REPEAT_LIMIT");
      expect((await call("GET", `/v1/methods/JAZZCASH?ref=${ref(2)}`)).status).toBe(200);
    });
    it("renew their hold each time payee details are shown", async () => {
      expect((await advance(1)).status).toBe(201);
      at(T0 + 110 * MIN);
      expect((await call("GET", `/v1/methods/JAZZCASH?ref=${ref(1)}`)).status).toBe(200);
      at(T0 + 200 * MIN);
      expect((await create(2)).body.error).toEqual({ code: "REPEAT_LIMIT", nextEligibleAt: iso(T0 + 230 * MIN) });
    });
    it("cannot submit a receipt after the number took another order, and leave no file behind", async () => {
      expect((await advance(1)).status).toBe(201);
      at(T0 + 121 * MIN);
      expect((await create(2)).status).toBe(201);
      expect((await receipt(1)).body.error.code).toBe("REPEAT_LIMIT");
      expect(count("payment_receipts")).toBe(0);
      expect([...objects.keys()].filter((key) => key.startsWith("receipts/"))).toEqual([]);
    });
    it("cannot switch to COD after the number took another order", async () => {
      expect((await advance(1)).status).toBe(201);
      at(T0 + 121 * MIN);
      expect((await create(2)).status).toBe(201);
      expect((await toCod(1)).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("accept only one of two receipts for the same number", async () => {
      expect((await advance(1)).status).toBe(201);
      at(T0 + 121 * MIN);
      expect((await advance(2)).status).toBe(201);
      const results = await Promise.all([receipt(1, { tid: "TID900001", bytes: png(1) }), receipt(2, { tid: "TID900002", bytes: png(2) })]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(count("payment_receipts")).toBe(1);
    });
  });
});

describe("GFS-WEB-007 test customers and Admin Test Controls", () => {
  const PHONE = "+923111111111", LOCAL = "03111111111";
  const rule = {
    enabled: true, days: 15, holdMinutes: 120,
    notice: { en: "Once every 15 days.", ur: "پندرہ دن میں ایک مرتبہ۔" },
    blocked: { en: "Order again on {date}.", ur: "{date} کو دوبارہ آرڈر کریں۔" },
  };
  const origin = "https://admin.example.test";
  const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
  let session: Record<string, string>;
  const adminEnv = () => ({ DB: env.DB, RECEIPTS: bucket, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL", COD_REFERENCE_HMAC_KEY: "synthetic-cod-reference-key-0123456789" }) as never;
  const get = async (path: string) => {
    const response = await admin.fetch(new Request(`${origin}${path}`, { headers: auth }), adminEnv());
    const text = await response.text();
    return { status: response.status, text, body: text.startsWith("{") ? JSON.parse(text) : null };
  };
  const post = async (path: string, body: unknown, headers: Record<string, string> = { ...auth, ...session }) => {
    const response = await admin.fetch(new Request(`${origin}${path}`, { method: "POST", headers: { ...headers, origin, "content-type": "application/json" }, body: JSON.stringify(body) }), adminEnv());
    const text = await response.text();
    return { status: response.status, body: (text.startsWith("{") ? JSON.parse(text) : {}) as Record<string, unknown> };
  };
  const controls = (path: string, patch: Record<string, unknown> = {}) => post(`/api/seedexpress-test-controls/${path}`, { phone: LOCAL, confirmation: LOCAL, reason: "synthetic test run", ...patch });
  const link = async (advance = false) => {
    const created = await controls("links", { hours: 2, advance });
    expect(created.status).toBe(200);
    return String(created.body.url).split("#test=")[1]!;
  };
  let n = 0;
  const testOrder = (token: string, patch: Record<string, unknown> = {}, phone = PHONE) => {
    n += 1;
    return create(n, { testToken: token, shipping: { name: "Owner Test", phone, city: "Lakeview", address: "House 9 Orchard Lane", landmark: "Near the park" }, ...patch });
  };
  const idOf = (orderNumber: string) => (sqlite.prepare("SELECT id FROM orders WHERE order_number=?").get(orderNumber) as { id: string }).id;

  beforeEach(async () => {
    n = 0;
    publishContent({ ...CONTENT, repeat: rule }, 2);
    const response = await admin.fetch(new Request(`${origin}/api/csrf`, { headers: auth }), adminEnv());
    session = { "x-csrf-token": (await response.json() as { csrfToken: string }).csrfToken, cookie: response.headers.get("set-cookie")!.split(";", 1)[0]! };
    expect((await controls("numbers")).status).toBe(200);
  });

  describe("authorization", () => {
    const actions = ["numbers", "numbers/remove", "links", "links/revoke", "reset", "orders/cancel", "orders/archive"];
    it.each(actions)("%s is refused without an Admin session", async (action) => {
      const refused = await post(`/api/seedexpress-test-controls/${action}`, { phone: LOCAL, confirmation: LOCAL, reason: "synthetic", hours: 2, advance: true }, {});
      expect([401, 403]).toContain(refused.status);
    });
    it.each(actions)("%s is refused without a CSRF token", async (action) => {
      expect(await post(`/api/seedexpress-test-controls/${action}`, { phone: LOCAL, confirmation: LOCAL, reason: "synthetic" }, auth)).toMatchObject({ status: 403 });
    });
    it.each(["numbers", "numbers/remove", "links", "links/revoke", "reset"])("%s needs the number typed back and a reason", async (action) => {
      expect(await controls(action, { confirmation: "03000000001", hours: 2, advance: false })).toMatchObject({ status: 400, body: { error: "CONFIRMATION_REQUIRED" } });
      expect(await controls(action, { reason: "", hours: 2, advance: false })).toMatchObject({ status: 400, body: { error: "REASON_REQUIRED" } });
    });
  });

  describe("designation", () => {
    it("refuses a number that has an ordinary customer order", async () => {
      expect((await create(90)).status).toBe(201);
      expect(await controls("numbers", { phone: "03001234567", confirmation: "03001234567" })).toMatchObject({ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } });
    });
    it("refuses a link or a reset for a number that is not designated", async () => {
      const other = { phone: "03222222222", confirmation: "03222222222" };
      expect(await controls("links", { ...other, hours: 2, advance: false })).toMatchObject({ status: 409, body: { error: "NOT_A_TEST_NUMBER" } });
      expect(await controls("reset", other)).toMatchObject({ status: 409, body: { error: "NOT_A_TEST_NUMBER" } });
    });
    it("does not classify any existing order as a test", async () => {
      expect((await create(90)).status).toBe(201);
      expect(count("audit_log", "action='WEB_SEEDEXPRESS_TEST_ORDER'")).toBe(0);
    });
  });

  describe("links", () => {
    it("stores only a hash of the token", async () => {
      const token = await link();
      expect(JSON.stringify(sqlite.prepare("SELECT * FROM configuration").all())).not.toContain(token);
      expect(JSON.stringify(sqlite.prepare("SELECT * FROM audit_log").all())).not.toContain(token);
    });
    it("an invented token is refused", async () => {
      expect(await testOrder("A".repeat(43))).toEqual({ status: 403, body: { error: { code: "TEST_LINK_INVALID" } } });
      expect(count("orders")).toBe(0);
    });
    it("a valid token cannot be used for another number", async () => {
      expect((await testOrder(await link(), {}, "+923009999999")).body.error.code).toBe("TEST_LINK_INVALID");
    });
    it("a revoked token is refused", async () => {
      const token = await link();
      expect((await controls("links/revoke")).status).toBe(200);
      expect((await testOrder(token)).body.error.code).toBe("TEST_LINK_INVALID");
    });
    it("an expired token is refused", async () => {
      const token = await link();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 3 * 3_600_000);
      try { expect((await testOrder(token)).body.error.code).toBe("TEST_LINK_INVALID"); } finally { vi.useRealTimers(); }
    });
    it("removing the number kills its links, also after it is added again", async () => {
      const token = await link();
      expect((await controls("numbers/remove")).status).toBe(200);
      expect((await controls("numbers")).status).toBe(200);
      expect((await testOrder(token)).body.error.code).toBe("TEST_LINK_INVALID");
    });
    it("no public field can classify an order as a test", async () => {
      for (const patch of [{ test: true }, { testOrder: true }, { test_hold: 1 }]) expect((await create(50, patch)).body.error.code).toBe("INVALID_INPUT");
    });
  });

  describe("test orders", () => {
    it("are COD under the do-not-ship hold, unnumbered, and take no household claim", async () => {
      const created = await testOrder(await link());
      expect(created.status).toBe(201);
      expect(created.body.tracking).toBeUndefined();
      expect(sqlite.prepare("SELECT test_hold FROM cod_order_details").get()).toEqual({ test_hold: 1 });
      expect(count("tracking_references")).toBe(0);
      expect(count("order_eligibility_locks")).toBe(0);
    });
    it("stay unnumbered when the minute job runs", async () => {
      expect((await testOrder(await link())).status).toBe(201);
      await allocatePendingTrackingReferences(env.DB, { fromIso: "2026-01-01T00:00:00.000Z", actor: "synthetic" });
      expect(count("tracking_references")).toBe(0);
    });
    it("are labelled in Admin and cannot be packed, confirmed, numbered or released", async () => {
      const created = await testOrder(await link());
      const number = created.body.orderNumber as string, id = idOf(number);
      expect((await get("/api/orders?source=web")).body.orders).toEqual([expect.objectContaining({ orderNumber: number, testOrder: true })]);
      expect((await get(`/api/orders/${id}`)).body.order).toMatchObject({ testOrder: true, canPrintShippingLabel: false, canConfirmOrder: false });
      expect((await get("/api/orders/export?source=web")).text).toContain("TEST - DO NOT SHIP");
      expect(await post(`/api/orders/${id}/transition`, { from: "COD_PENDING", to: "PACKING", confirmation: number })).toMatchObject({ status: 409, body: { error: "WEB_TEST_ORDER_DO_NOT_SHIP" } });
      expect(await post(`/api/orders/${id}/cod-hold-release`, { confirmation: number, provenanceVerified: true, provenanceReference: "SYNTHETIC-REF-0001", reason: "synthetic" })).toMatchObject({ status: 409, body: { error: "COD_PROVENANCE_NOT_ELIGIBLE" } });
      expect((await post(`/api/orders/${id}/tracking`, { trackingNumber: "VPL26121999", confirmation: number, bookingEvidence: "SYNTHETIC-BOOKING-001" })).status).toBe(409);
      expect((await get(`/api/orders/${id}/shipping-label`)).status).toBe(409);
    });
    it("count against the number like any order until Admin resets it, any number of times", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        let t = Date.parse("2026-12-20T07:00:00.000Z");
        vi.setSystemTime(t);
        expect((await controls("links", { hours: 2, advance: false })).status).toBe(200);
        const token = await link();
        for (let round = 0; round < 3; round += 1) {
          expect((await testOrder(token)).status).toBe(201);
          vi.setSystemTime(t += 1000);
          expect((await testOrder(token)).body.error.code).toBe("REPEAT_LIMIT");
          expect((await controls("reset")).status).toBe(200);
          vi.setSystemTime(t += 1000);
        }
        expect(count("orders")).toBe(3);
        expect(count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET' AND actor_id='admin@example.test' AND json_extract(metadata_json,'$.reason')='synthetic test run'")).toBe(3);
      } finally { vi.useRealTimers(); }
    });
    it("a reset does not touch an order that was not placed through a test link", async () => {
      expect((await create(90, { shipping: { name: "Real Gardener", phone: PHONE, city: "Lakeview", address: "House 90 Orchard Lane", landmark: "Near the park" } })).status).toBe(201);
      expect((await controls("reset")).status).toBe(200);
      expect((await create(91, { shipping: { name: "Real Gardener", phone: PHONE, city: "Lakeview", address: "House 91 Orchard Lane", landmark: "Near the park" } })).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("can be archived from Test Controls with history kept, and archiving does not reset eligibility", async () => {
      const token = await link();
      const created = await testOrder(token);
      const orderNumber = created.body.orderNumber as string;
      expect(await controls("orders/archive", { orderNumber, confirmation: orderNumber })).toMatchObject({ status: 200 });
      expect(count("orders")).toBe(1);
      expect(count("audit_log", "action='ORDER_ARCHIVED'")).toBe(1);
      expect((await testOrder(token)).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("Test Controls cannot cancel or archive an ordinary order", async () => {
      const real = await create(90);
      for (const action of ["orders/cancel", "orders/archive"]) expect(await controls(action, { orderNumber: real.body.orderNumber, confirmation: real.body.orderNumber })).toMatchObject({ status: 409, body: { error: "NOT_A_TEST_ORDER" } });
    });
    it("appear with their history on the Test Controls API", async () => {
      const created = await testOrder(await link());
      const { body } = await get("/api/seedexpress-test-controls");
      expect(body.rule).toEqual({ enabled: true, days: 15, holdMinutes: 120 });
      expect(body.numbers).toEqual([expect.objectContaining({ phone: PHONE, orders: [expect.objectContaining({ orderNumber: created.body.orderNumber })] })]);
      expect(body.numbers[0].history.map((h: { action: string }) => h.action)).toEqual(expect.arrayContaining(["WEB_TEST_NUMBER_ADDED", "WEB_TEST_LINK_CREATED"]));
    });
  });

  describe("GFS-WEB-008 one-field reset and order identification", () => {
    const reset = (query: string, headers?: Record<string, string>) => post("/api/seedexpress-test-controls/reset-order", { query }, headers);
    const release = (orderNumber: string, confirmation = orderNumber) => post("/api/seedexpress-test-controls/review/release", { orderNumber, confirmation });
    const tokenOf = (body: Record<string, unknown>) => String(body.url).split("#test=")[1]!;
    const later = async () => { await new Promise((resolve) => setTimeout(resolve, 5)); };
    const realOrder = (nth: number, phone = "+923001234567") => create(nth, { shipping: { name: "Real Gardener", phone, city: "Lakeview", address: `House ${nth} Orchard Lane`, landmark: "Near the park" } });
    const placed = async () => { const created = await testOrder(await link()); expect(created.status).toBe(201); await later(); return created.body.orderNumber as string; };

    it.each(["03111111111", "0311-1111111", "0311 111 1111", "+923111111111", "923111111111", "00923111111111", " +92 (311) 1111111 ", "۰۳۱۱۱۱۱۱۱۱۱"])("resets by mobile number typed as %s, with no reason or confirmation", async (typed) => {
      const orderNumber = await placed();
      expect(await reset(typed)).toMatchObject({ status: 200, body: { ok: true, phone: PHONE, matchedOrder: orderNumber } });
    });
    it.each([(v: string) => v, (v: string) => v.toLowerCase(), (v: string) => v.replace(/^FS-/, "TEST-"), (v: string) => v.replace(/-/g, " ")])("resets by internal or test reference (%#)", async (form) => {
      const orderNumber = await placed();
      expect(await reset(form(orderNumber))).toMatchObject({ status: 200, body: { phone: PHONE, matchedOrder: orderNumber } });
    });
    it("resets by an RGL number that belongs to a test order", async () => {
      const orderNumber = await placed();
      historicalAllocation(() => sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,'RGL26111000','RGL','2611',1000,'synthetic','2026-12-17T06:00:00.000Z')").run(idOf(orderNumber)));
      expect(await reset("RGL26111000")).toMatchObject({ status: 200, body: { matchedOrder: orderNumber } });
      expect(count("tracking_references")).toBe(1);
    });
    it("records ADMIN_TEST_RESET, the administrator, the time, the matched order and the previous eligibility", async () => {
      const orderNumber = await placed();
      const { body } = await reset(LOCAL);
      expect(body.previousNextEligibleAt).toMatch(/^\d{4}-/);
      const row = sqlite.prepare("SELECT actor_type,actor_id,entity_id,metadata_json,created_at FROM audit_log WHERE action='WEB_TEST_ELIGIBILITY_RESET'").get() as Record<string, string>;
      expect(row).toMatchObject({ actor_type: "ADMIN", actor_id: "admin@example.test", entity_id: PHONE, created_at: expect.stringMatching(/Z$/) });
      expect(JSON.parse(row.metadata_json!)).toEqual({ reason: "ADMIN_TEST_RESET", matchedBy: "phone", matchedOrder: orderNumber, previousNextEligibleAt: body.previousNextEligibleAt });
    });
    it("never answers REASON_REQUIRED or CONFIRMATION_REQUIRED", async () => {
      for (const query of [LOCAL, "nonsense", "", "03222222222", "FS-0000-0000-0000"]) expect(["REASON_REQUIRED", "CONFIRMATION_REQUIRED"]).not.toContain((await reset(query)).body.error);
    });
    it("returns a link that places the next test order with the same number, repeatedly", async () => {
      await placed();
      for (let round = 0; round < 3; round += 1) {
        const done = await reset(LOCAL);
        expect(done.status).toBe(200);
        await later();
        const again = await testOrder(tokenOf(done.body));
        expect(again).toMatchObject({ status: 201, body: { state: "COD_CONFIRMED", test: true } });
        expect((await testOrder(tokenOf(done.body))).body.error.code).toBe("REPEAT_LIMIT");
        await later();
      }
      expect(count("orders")).toBe(4);
      expect(count("tracking_references")).toBe(0);
    });
    it("issues a COD-only link, stores only its hash, and replaces the link of the previous reset", async () => {
      const first = tokenOf((await reset(LOCAL)).body), second = tokenOf((await reset(LOCAL)).body);
      expect((await call("GET", `/v1/catalog?test=${first}`)).body.test).toBeUndefined();
      expect((await call("GET", `/v1/catalog?test=${second}`)).body.test).toEqual({ advance: false, contact: PHONE });
      const stored = JSON.stringify([sqlite.prepare("SELECT * FROM configuration").all(), sqlite.prepare("SELECT * FROM audit_log").all()]);
      expect(stored).not.toContain(first);
      expect(stored).not.toContain(second);
    });
    it("leaves a link created under Advanced alone", async () => {
      const manual = await link(true);
      expect((await reset(LOCAL)).status).toBe(200);
      expect((await call("GET", `/v1/catalog?test=${manual}`)).body.test).toEqual({ advance: true, contact: PHONE });
    });
    it("releases the unpaid checkout hold of the test number", async () => {
      verifyMethod("JAZZCASH");
      expect((await testOrder(await link(true), { payment: "advance", expectedTotal: 250 })).status).toBe(201);
      await later();
      expect((await testOrder(await link())).body.error.code).toBe("REPEAT_LIMIT");
      const done = await reset(LOCAL);
      await later();
      expect((await testOrder(tokenOf(done.body))).status).toBe(201);
    });
    it("does not release any other number", async () => {
      expect((await realOrder(90)).status).toBe(201);
      expect((await reset(LOCAL)).status).toBe(200);
      expect((await realOrder(91)).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("of two simultaneous orders after one reset, only one is accepted", async () => {
      await placed();
      const token = tokenOf((await reset(LOCAL)).body);
      await later();
      const both = await Promise.all([testOrder(token), testOrder(token)]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    });
    it("is refused without an Admin session and without the CSRF token", async () => {
      expect([401, 403]).toContain((await reset(LOCAL, {})).status);
      expect((await reset(LOCAL, auth)).status).toBe(403);
      expect(count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET'")).toBe(0);
    });
    it("is refused for a number that was never designated, and writes nothing", async () => {
      const before = count("audit_log");
      expect(await reset("03222222222")).toEqual({ status: 409, body: { error: "NOT_A_TEST_NUMBER" } });
      expect(count("audit_log")).toBe(before);
    });
    it("is refused for a genuine order by its FS number and by its VPL, and offers the order for review", async () => {
      const real = await realOrder(90);
      for (const query of [real.body.orderNumber as string, real.body.tracking as string]) {
        expect(await reset(query)).toEqual({ status: 409, body: { error: "ORDER_IS_NOT_A_TEST", orders: [expect.objectContaining({ orderNumber: real.body.orderNumber, tracking: real.body.tracking, releasable: true })] } });
      }
      expect(count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET'")).toBe(0);
    });
    it("is refused for a number with a genuine order, even if it was designated earlier", async () => {
      expect((await realOrder(90, PHONE)).status).toBe(201);
      expect(await reset(LOCAL)).toMatchObject({ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } });
    });
    it.each(["", "abc", "12345", "FS-12", "VPL123", "'; DROP TABLE orders; --"])("refuses unreadable input %j", async (typed) => {
      expect(await reset(typed)).toEqual({ status: 422, body: { error: "QUERY_INVALID" } });
    });
    it("says so when no order has the reference", async () => {
      expect(await reset("FS-0000-0000-0000")).toEqual({ status: 404, body: { error: "ORDER_NOT_FOUND" } });
    });
    it("serves one primary start action with manual reset and other controls folded away", async () => {
      const page = (await get("/seedexpress-test-controls")).text;
      expect(page).toContain("Contact number or order number");
      expect(page).toContain(">Reset Order</button>");
      expect(page).toContain('data-testid="start">Start Test Checkout</button>');
      expect(page.indexOf("Start Test Checkout</button>")).toBeLessThan(page.indexOf('<details id="advanced">'));
      expect(page.indexOf('id="reset-form"')).toBeGreaterThan(page.indexOf('<details id="advanced">'));
      expect(page.split("<script>")[0]!.match(/class="primary"/g)).toHaveLength(1);
      expect(page.indexOf("Type the same number again")).toBeGreaterThan(page.indexOf("<details"));
      const script = /<script>([\s\S]*?)<\/script>/.exec(page)![1]!;
      expect(() => new Function(script)).not.toThrow();
    });

    describe("controlled review of an order accidentally created while testing", () => {
      it("archives the one order as a test, keeps its tracking number, and lets the number be designated", async () => {
        const real = await realOrder(90);
        const orderNumber = real.body.orderNumber as string;
        expect(await release(orderNumber)).toEqual({ status: 200, body: { ok: true, orderNumber } });
        expect(sqlite.prepare("SELECT archive_reason FROM orders WHERE order_number=?").get(orderNumber)).toEqual({ archive_reason: "ADMIN_TEST_REVIEW" });
        expect(count("audit_log", "action='WEB_TEST_ORDER_REVIEW_RELEASED' AND actor_id='admin@example.test'")).toBe(1);
        expect(count("orders")).toBe(1);
        expect(count("tracking_references")).toBe(1);
        expect((await controls("numbers", { phone: "03001234567", confirmation: "03001234567" })).status).toBe(200);
        expect((await reset("03001234567")).status).toBe(200);
      });
      it("needs the order number typed back and the CSRF token", async () => {
        const orderNumber = (await realOrder(90)).body.orderNumber as string;
        expect(await release(orderNumber, "FS-0000-0000-0000")).toMatchObject({ status: 400 });
        expect((await post("/api/seedexpress-test-controls/review/release", { orderNumber, confirmation: orderNumber }, auth)).status).toBe(403);
        expect(count("audit_log", "action='WEB_TEST_ORDER_REVIEW_RELEASED'")).toBe(0);
      });
      it("cancelling or archiving alone still releases nothing", async () => {
        expect((await realOrder(90)).status).toBe(201);
        sqlite.exec("UPDATE orders SET archived_at='2026-12-17T10:00:00.000Z'");
        expect((await realOrder(91)).body.error.code).toBe("REPEAT_LIMIT");
      });
      it.each([
        ["already being packed", "UPDATE orders SET state='PACKING'"],
        ["under a financial hold", "UPDATE orders SET financial_fulfillment_hold=1"],
      ])("refuses an order that is %s", async (_name, sql) => {
        const orderNumber = (await realOrder(90)).body.orderNumber as string;
        sqlite.exec(sql);
        expect(await release(orderNumber)).toEqual({ status: 409, body: { error: "ORDER_NOT_RELEASABLE" } });
        expect(count("orders", "archived_at IS NOT NULL")).toBe(0);
      });
      it("refuses an advance order whose receipt is under review", async () => {
        env.WEB_ADVANCE_ENABLED = "true"; verifyMethod("JAZZCASH");
        const created = await advance(1);
        expect((await receipt(1)).status).toBe(201);
        expect(await release(created.body.orderNumber as string)).toEqual({ status: 409, body: { error: "ORDER_NOT_RELEASABLE" } });
      });
      it("refuses an order that did not come from the website", async () => {
        const orderNumber = (await realOrder(90)).body.orderNumber as string;
        sqlite.exec("DELETE FROM audit_log WHERE id LIKE 'web-order:%'");
        expect(await release(orderNumber)).toEqual({ status: 409, body: { error: "ORDER_NOT_RELEASABLE" } });
      });
    });

    describe("what the website is told about an order", () => {
      it("a genuine COD order has its VPL in the confirmation answer and is not a test", async () => {
        const real = await realOrder(90);
        expect(real.body).toMatchObject({ orderNumber: expect.any(String), state: "COD_CONFIRMED", total: 375, contact: "03••••••567", tracking: expect.stringMatching(/^VPL\d{8}$/) });
      });
      it("a test order is marked as a test and takes no postal number", async () => {
        const created = await testOrder(await link());
        expect(created.body).toMatchObject({ orderNumber: expect.any(String), state: "COD_CONFIRMED", total: 375, contact: "03••••••111", test: true });
        expect(count("tracking_references") + count("tracking_reference_sequences")).toBe(0);
      });
      it("the database refuses a test order a number from any writer, and no number is used up", async () => {
        await testOrder(await link());
        const { id } = sqlite.prepare("SELECT id FROM orders").get() as { id: string };
        // A Worker deployed before NOT_WEB_TEST_SQL asks with eligibility that still admits the order.
        await expect(allocateTrackingReference(env.DB, { orderId: id, prefix: "VPL", actor: "stale-worker", eligibilitySql: "1=1" })).rejects.toThrow("WEB_TEST_NO_TRACKING");
        expect(count("tracking_references") + count("tracking_reference_sequences")).toBe(0);
        expect((await realOrder(90)).body.tracking).toMatch(/^VPL\d{4}1000$/);
      });
      it("never contains the full contact number", async () => {
        expect(JSON.stringify((await realOrder(90)).body)).not.toContain("3001234567");
      });
      it("an allocation that failed is completed by the same retry, once", async () => {
        sqlite.exec("CREATE TRIGGER synthetic_outage BEFORE INSERT ON tracking_references BEGIN SELECT RAISE(ABORT,'synthetic'); END");
        const first = await realOrder(90);
        expect(first.status).toBe(201);
        expect(first.body.tracking).toBeUndefined();
        expect(first.body.test).toBeUndefined();
        sqlite.exec("DROP TRIGGER synthetic_outage");
        const retried = await call("GET", `/v1/orders/${ref(90)}`);
        expect(retried.body.tracking).toMatch(/^VPL\d{4}1000$/);
        expect((await call("GET", `/v1/orders/${ref(90)}`)).body.tracking).toBe(retried.body.tracking);
        expect(count("tracking_references")).toBe(1);
      });
    });
  });

  describe("GFS-WEB-032 owner test contact, mismatched links, search and cancel", () => {
    const OWNER = "+923111111111", OWNER_LOCAL = "03111111111";
    const tokenOf = (body: Record<string, unknown>) => String(body.url).split("#test=")[1]!;
    const owner = (path: string, patch: Record<string, unknown> = {}) => controls(path, { phone: OWNER_LOCAL, confirmation: OWNER_LOCAL, ...patch });
    const start = () => post("/api/seedexpress-test-controls/reset-order", { startTest: true, query: OWNER });
    const search = async (query: string) => (await post("/api/seedexpress-test-controls/search", { query })).body as { contact: Record<string, unknown> | null; orders: Record<string, unknown>[] };
    const cancel = (orderNumber: unknown) => post("/api/seedexpress-test-controls/orders/cancel", { orderNumber, confirmation: orderNumber, reason: "Test order cancelled by owner" });
    const shipping = (phone: string, house: number) => ({ name: "Owner", phone, city: "Lakeview", address: `House ${house} Orchard Lane`, landmark: "Near the park" });
    const stateOf = (orderNumber: unknown) => sqlite.prepare("SELECT state,payment_status,cancelled_at,archived_at FROM orders WHERE order_number=?").get(String(orderNumber)) as Record<string, unknown>;

    it("the search view's Start Test Checkout reaches the start function with a usable button", async () => {
      const page = (await get("/seedexpress-test-controls")).text;
      const helper = page.split("\n").find((line) => line.startsWith("function action("))!;
      const handler = /action\('Start Test Checkout',(.+?),true\),/.exec(page)![1]!;
      const run = new Function("document", "startCheckout", "k", helper + ";return action('Start Test Checkout'," + handler + ",true)");
      const started: boolean[] = [];
      const button = run({ createElement: () => ({}) }, async (target: { disabled: boolean }) => { if (!target.disabled) started.push(true); }, { phone: OWNER }) as { onclick: () => Promise<void> };
      await button.onclick();
      expect(started).toEqual([true]);
    });
    const eligibility = (testToken: string, phone: string) => call("POST", "/v1/eligibility", { phone, address: "House 9 Orchard Lane", city: "Lakeview", testToken });
    let genuine: string;

    beforeEach(async () => {
      genuine = String((await create(70, { shipping: shipping(OWNER, 70) })).body.orderNumber);
      expect(await owner("numbers")).toMatchObject({ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } });
      expect((await owner("numbers", { owner: true })).status).toBe(200);
    });

    it("places test orders through the link while the genuine order and public restriction stay", async () => {
      const token = tokenOf((await start()).body);
      expect((await call("GET", `/v1/catalog?test=${token}`)).body.test).toMatchObject({ contact: OWNER });
      expect((await eligibility(token, OWNER)).body).toEqual({});
      const before = JSON.stringify(stateOf(genuine));
      const placed = await create(71, { testToken: token, shipping: shipping(OWNER, 71) });
      expect(placed).toMatchObject({ status: 201, body: { test: true } });
      expect(placed.body.tracking).toBeUndefined();
      expect(JSON.stringify(stateOf(genuine))).toBe(before);
      expect(await create(72, { shipping: shipping(OWNER, 72) })).toMatchObject({ status: 409, body: { error: { code: "REPEAT_LIMIT" } } });
      // The test order itself restricts the test checkout until an explicit reset.
      expect(await create(73, { testToken: token, shipping: shipping(OWNER, 73) })).toMatchObject({ status: 409, body: { error: { code: "REPEAT_LIMIT" } } });
      const next = tokenOf((await start()).body);
      expect(await create(74, { testToken: token, shipping: shipping(OWNER, 74) })).toMatchObject({ status: 403, body: { error: { code: "TEST_LINK_INVALID" } } });
      expect((await create(75, { testToken: next, shipping: shipping(OWNER, 75) })).status).toBe(201);
      expect(await create(76, { shipping: shipping(OWNER, 76) })).toMatchObject({ status: 409 });
    });

    it("refuses a mismatched, malformed, revoked or expired link at eligibility, not only at confirmation", async () => {
      const token = tokenOf((await start()).body);
      const refused = { status: 403, body: { error: { code: "TEST_LINK_INVALID" } } };
      expect(await eligibility(token, "+923001234567")).toMatchObject(refused);
      expect(await eligibility("x".repeat(43), OWNER)).toMatchObject(refused);
      expect(await eligibility("short", OWNER)).toMatchObject(refused);
      expect((await eligibility("", "+923001234567")).status).toBe(200);
      expect((await owner("links/revoke")).status).toBe(200);
      expect(await eligibility(token, OWNER)).toMatchObject(refused);
      const fresh = tokenOf((await start()).body);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(Date.now() + 25 * 3_600_000);
        expect(await activeLink(env.DB, await tokenHash(fresh))).toBeNull();
      } finally { vi.useRealTimers(); }
    });

    it("finds orders by mobile and reference, labels them, and cancels only verified unfinished test orders", async () => {
      const token = tokenOf((await start()).body);
      const placed = await create(71, { testToken: token, shipping: shipping(OWNER, 71) });
      const number = String(placed.body.orderNumber);
      const listed = await search("+92 311 1111111");
      expect(listed.contact).toMatchObject({ phone: OWNER, designated: true, owner: true, hasGenuineOrders: true, canTest: true });
      expect(listed.orders.map((o) => [o.classification, o.canCancel])).toEqual(expect.arrayContaining([["TEST", true], ["Genuine", false]]));
      expect((await search(number.replace("FS-", "TEST-"))).orders).toMatchObject([{ orderNumber: number }]);
      const tracking = (await search(genuine)).orders[0]!.tracking;
      expect((await search(String(tracking))).orders).toMatchObject([{ orderNumber: genuine, classification: "Genuine" }]);

      expect(await cancel(genuine)).toMatchObject({ status: 409, body: { error: "NOT_A_TEST_ORDER" } });
      const locked = count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET'");
      expect(await cancel(number)).toMatchObject({ status: 200 });
      expect(stateOf(number).cancelled_at).not.toBeNull();
      expect(count("audit_log", "action='ORDER_CANCELLED'")).toBe(1);
      // Cancelling is not resetting: the number is still restricted for test checkout.
      expect(count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET'")).toBe(locked);
      expect((await search(OWNER)).contact!.testNextEligibleAt).not.toBeNull();
      expect(await cancel(number)).toMatchObject({ status: 409 });
      expect((await post("/api/seedexpress-test-controls/reset-order", { query: OWNER })).status).toBe(200);
      expect((await search(OWNER)).contact!.testNextEligibleAt).toBeNull();
      expect(stateOf(genuine).cancelled_at).toBeNull();
    });

    it("needs the Admin session and CSRF token to search", async () => {
      expect([401, 403]).toContain((await post("/api/seedexpress-test-controls/search", { query: OWNER }, {})).status);
      expect((await post("/api/seedexpress-test-controls/search", { query: OWNER }, auth)).status).toBe(403);
      expect(await post("/api/seedexpress-test-controls/search", { query: "abc" })).toMatchObject({ status: 422 });
    });
  });

  describe("GFS-WEB-021 one-click start and authorized contact autofill", () => {
    const start = (headers?: Record<string, string>) => post("/api/seedexpress-test-controls/reset-order", { startTest: true }, headers);
    const tokenOf = (body: Record<string, unknown>) => String(body.url).split("#test=")[1]!;
    const snapshot = () => JSON.stringify(["orders", "payments", "payment_receipts", "cod_order_details", "tracking_references", "customers"].map((table) => sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));
    const configAndAudit = () => JSON.stringify([sqlite.prepare("SELECT * FROM configuration ORDER BY key").all(), sqlite.prepare("SELECT * FROM audit_log ORDER BY rowid").all()]);

    it("uses the existing sole designation, without an input, to issue a fresh hashed 24-hour link", async () => {
      const before = snapshot();
      const response = await start();
      expect(response).toMatchObject({ status: 200, body: { ok: true, phone: PHONE, matchedOrder: null, previousNextEligibleAt: null } });
      const token = tokenOf(response.body);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Date.parse(String(response.body.expiresAt)) - Date.now()).toBeGreaterThan(23 * 3_600_000);
      expect(response.body.url).not.toContain(PHONE);
      expect(configAndAudit()).not.toContain(token);
      expect(snapshot()).toBe(before);
      expect(count("audit_log", "action='WEB_TEST_NUMBER_ADDED'")).toBe(1);
    });

    it("automatically resets eligibility, rotates the auto link, preserves history and keeps test restrictions", async () => {
      const first = tokenOf((await start()).body);
      expect((await testOrder(first)).status).toBe(201);
      expect((await testOrder(first)).body.error.code).toBe("REPEAT_LIMIT");
      const before = snapshot();
      const second = await start();
      expect(second.status).toBe(200);
      expect(snapshot()).toBe(before);
      expect((await call("GET", `/v1/catalog?test=${first}`)).body.test).toBeUndefined();
      const again = await testOrder(tokenOf(second.body));
      expect(again).toMatchObject({ status: 201, body: { test: true } });
      expect(again.body.tracking).toBeUndefined();
      expect(count("tracking_references") + count("outbox_jobs") + count("outbound_messages") + count("capi_events")).toBe(0);
      expect(count("cod_order_details", "test_hold=1")).toBe(2);
      expect(count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET' AND json_extract(metadata_json,'$.reason')='ADMIN_TEST_RESET' AND actor_id='admin@example.test'")).toBe(2);
    });

    it.each([{}, auth, { ...auth, "x-csrf-token": "0".repeat(64) }])("preserves Access and CSRF checks (%#)", async (headers) => {
      const before = configAndAudit();
      expect([401, 403]).toContain((await start(headers)).status);
      expect(configAndAudit()).toBe(before);
    });

    it("does not accept an order reference in one-click mode", async () => {
      const before = configAndAudit();
      expect(await post("/api/seedexpress-test-controls/reset-order", { startTest: true, query: "TEST-0000-0000-0000" })).toMatchObject({ status: 422, body: { error: "QUERY_INVALID" } });
      expect(configAndAudit()).toBe(before);
    });

    it("starts the selected designated contact without typed input when several are registered", async () => {
      expect((await controls("numbers", { phone: "03222222222", confirmation: "03222222222" })).status).toBe(200);
      const response = await post("/api/seedexpress-test-controls/reset-order", { startTest: true, query: PHONE });
      expect(response).toMatchObject({ status: 200, body: { phone: PHONE } });
      expect((await call("GET", `/v1/catalog?test=${tokenOf(response.body)}`)).body.test).toEqual({ advance: true, contact: PHONE });
      expect(count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET' AND entity_id='+923222222222'")).toBe(0);
    });

    it("refuses a browser-selected contact that is not designated", async () => {
      const before = configAndAudit();
      expect(await post("/api/seedexpress-test-controls/reset-order", { startTest: true, query: "+923222222222" })).toEqual({ status: 409, body: { error: "NOT_A_TEST_NUMBER" } });
      expect(configAndAudit()).toBe(before);
    });

    it("offers all verified enabled advance methods on the fresh link without enabling public advance", async () => {
      env.WEB_ADVANCE_ENABLED = "false";
      verifyMethod("JAZZCASH"); verifyMethod("EASYPAISA");
      const token = tokenOf((await start()).body);
      expect((await call("GET", "/v1/catalog")).body).toMatchObject({ methods: [], advanceEnabled: false });
      expect((await call("GET", `/v1/catalog?test=${token}`)).body).toMatchObject({ test: { advance: true, contact: PHONE }, methods: [{ id: "JAZZCASH" }, { id: "EASYPAISA" }] });
      expect(env.WEB_ADVANCE_ENABLED).toBe("false");
    });

    it("refuses an absent designation rather than registering a contact", async () => {
      expect((await controls("numbers/remove")).status).toBe(200);
      const before = configAndAudit();
      expect(await start()).toEqual({ status: 409, body: { error: "NOT_A_TEST_NUMBER" } });
      expect(configAndAudit()).toBe(before);
    });

    it("refuses multiple designations instead of choosing a contact arbitrarily", async () => {
      expect((await controls("numbers", { phone: "03222222222", confirmation: "03222222222" })).status).toBe(200);
      const before = configAndAudit();
      expect(await start()).toEqual({ status: 409, body: { error: "TEST_NUMBER_AMBIGUOUS" } });
      expect(configAndAudit()).toBe(before);
    });

    it.each([true, false])("refuses genuine orders even when the repeat rule is enabled=%s", async (enabled) => {
      publishContent({ ...CONTENT, repeat: { ...rule, enabled } }, 3);
      expect((await create(90, { shipping: { name: "Synthetic Ordinary Gardener", phone: PHONE, city: "Lakeview", address: "House 90 Orchard Lane", landmark: "Near the park" } })).status).toBe(201);
      const before = snapshot(), records = configAndAudit();
      expect(await start()).toEqual({ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } });
      expect(snapshot()).toBe(before);
      expect(configAndAudit()).toBe(records);
    });

    it("does not treat a hold without the audited test classification as proof", async () => {
      env.WEB_COD_TEST_HOLD = "true";
      expect((await create(90, { shipping: { name: "Synthetic Held Gardener", phone: PHONE, city: "Lakeview", address: "House 90 Orchard Lane", landmark: "Near the park" } })).status).toBe(201);
      const before = snapshot(), records = configAndAudit();
      expect(await start()).toMatchObject({ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } });
      expect(snapshot()).toBe(before);
      expect(configAndAudit()).toBe(records);
    });

    it("rechecks safety inside the atomic reset even when the repeat rule is off", async () => {
      publishContent({ ...CONTENT, repeat: { ...rule, enabled: false } }, 3);
      const created = await testOrder(await link());
      const before = snapshot();
      const batch = env.DB.batch.bind(env.DB);
      env.DB.batch = (async (statements: D1PreparedStatement[]) => {
        // Simulate classification no longer being valid between preflight and transaction.
        sqlite.prepare("DELETE FROM audit_log WHERE id=?").run(`web-test:${idOf(created.body.orderNumber as string)}`);
        return batch(statements);
      }) as D1Database["batch"];
      expect(await start()).toEqual({ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } });
      expect(snapshot()).toBe(before);
      expect(count("audit_log", "action='WEB_TEST_ELIGIBILITY_RESET'")).toBe(0);
    });

    it("exposes only the normalized authorized contact through valid server-validated test context", async () => {
      const token = tokenOf((await start()).body);
      expect((await call("GET", `/v1/catalog?test=${token}`)).body.test).toEqual({ advance: true, contact: PHONE });
      for (const path of ["/v1/catalog", "/v1/catalog?test=invalid", `/v1/catalog?test=${"X".repeat(43)}`]) {
        expect((await call("GET", path)).body.test).toBeUndefined();
      }
      expect((await controls("links/revoke")).status).toBe(200);
      expect((await call("GET", `/v1/catalog?test=${token}`)).body.test).toBeUndefined();
    });

    it("never exposes the contact when the link is expired or the designation is removed", async () => {
      const token = await link();
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(Date.now() + 3 * 3_600_000);
        expect((await call("GET", `/v1/catalog?test=${token}`)).body.test).toBeUndefined();
      } finally { vi.useRealTimers(); }
      expect((await controls("numbers/remove")).status).toBe(200);
      expect((await call("GET", `/v1/catalog?test=${token}`)).body.test).toBeUndefined();
    });

    it("withholds contact autofill if a genuine order appears after link creation", async () => {
      const token = await link();
      expect((await create(90, { shipping: { name: "Synthetic Ordinary Gardener", phone: PHONE, city: "Lakeview", address: "House 90 Orchard Lane", landmark: "Near the park" } })).status).toBe(201);
      const before = snapshot(), records = configAndAudit();
      expect((await call("GET", `/v1/catalog?test=${token}`)).body.test).toEqual({ advance: false });
      expect(snapshot()).toBe(before);
      expect(configAndAudit()).toBe(records);
    });
  });

  describe("GFS-WEB-009 production reset failure", () => {
    const OWNER_FS = "FS-7K3M-20QX-B519", OWNER_TEST = "TEST-7K3M-20QX-B519";
    const PLACEHOLDER = "+923000000000", PLACEHOLDER_LOCAL = "03000000000";
    const reset = (query: string, headers?: Record<string, string>) => post("/api/seedexpress-test-controls/reset-order", { query }, headers);
    const tokenOf = (body: Record<string, unknown>) => String(body.url).split("#test=")[1]!;
    const later = async () => { await new Promise((resolve) => setTimeout(resolve, 5)); };
    const order9 = (nth: number, phone = PLACEHOLDER, patch: Record<string, unknown> = {}) => create(nth, { shipping: { name: "Synthetic Gardener", phone, city: "Lakeview", address: `House ${nth} Orchard Lane`, landmark: "Near the park" }, ...patch });
    const designatedKey = (phone: string) => count("configuration", `key='seedexpress_test:number:${phone}'`);
    const snapshot = () => JSON.stringify(["orders", "cod_order_details", "payments", "tracking_references", "order_eligibility_locks", "configuration", "audit_log", "customers"].map((t) => sqlite.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()));
    /** A release canary exactly as production holds it: public checkout during a canary window, born under the hold, no test marker, no registration. */
    const canary = async (nth = 70, orderNumber = OWNER_FS) => {
      env.WEB_COD_TEST_HOLD = "true";
      const created = await order9(nth);
      delete (env as { WEB_COD_TEST_HOLD?: string }).WEB_COD_TEST_HOLD;
      expect(created.status).toBe(201);
      sqlite.prepare("UPDATE orders SET order_number=? WHERE order_number=?").run(orderNumber, created.body.orderNumber as string);
      await later();
      return idOf(orderNumber);
    };

    it("starts from the production shape: held, unmarked, unregistered, and blocking its number", async () => {
      const id = await canary();
      expect(sqlite.prepare("SELECT test_hold FROM cod_order_details WHERE order_id=?").get(id)).toEqual({ test_hold: 1 });
      expect(count("audit_log", `id='web-test:${id}'`)).toBe(0);
      expect(designatedKey(PLACEHOLDER)).toBe(0);
      expect((await order9(71)).body.error.code).toBe("REPEAT_LIMIT");
    });
    it("resets the owner's exact TEST reference, which production refused with ORDER_IS_NOT_A_TEST", async () => {
      await canary();
      expect(await reset(OWNER_TEST)).toMatchObject({ status: 200, body: { ok: true, phone: PLACEHOLDER, matchedOrder: OWNER_FS, url: expect.stringContaining("#test=") } });
    });
    it.each([OWNER_FS, "test-7k3m-20qx-b519", " TEST 7K3M 20QX B519 ", PLACEHOLDER_LOCAL, "+92 300 0000000"])("resolves %j to the same order and number", async (typed) => {
      await canary();
      expect(await reset(typed)).toMatchObject({ status: 200, body: { phone: PLACEHOLDER } });
    });
    it("hides but preserves a historical canary VPL and still resolves it through the legacy Admin reset", async () => {
      const id = await canary();
      // Historical fixture only: new canaries must never allocate this row.
      const article = "VPL26121000";
      sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,?,'VPL','2612',1000,'synthetic-history','2026-12-17T06:00:00.000Z')").run(id, article);
      const before = JSON.stringify(sqlite.prepare("SELECT * FROM tracking_references").all());
      const status = await call("GET", `/v1/orders/${ref(70)}`);
      expect(status.body).toMatchObject({ test: true });
      expect(status.body.tracking).toBeUndefined();
      expect(await reset(article)).toMatchObject({ status: 200, body: { phone: PLACEHOLDER, matchedOrder: OWNER_FS } });
      expect(sqlite.prepare("SELECT COUNT(*) AS n FROM tracking_references WHERE order_id=?").get(id)).toEqual({ n: 1 });
      expect((await call("GET", `/v1/orders/${ref(70)}`)).body.tracking).toBeUndefined();
      expect(JSON.stringify(sqlite.prepare("SELECT * FROM tracking_references").all())).toBe(before);
    });
    it("works when the canary is archived", async () => {
      await canary();
      sqlite.prepare("UPDATE orders SET archived_at='2026-12-17T10:00:00.000Z' WHERE order_number=?").run(OWNER_FS);
      expect((await reset(OWNER_TEST)).status).toBe(200);
    });
    it("classifies through the existing test marker, with administrator, evidence and previous eligibility recorded", async () => {
      const id = await canary();
      const { body } = await reset(OWNER_TEST);
      const marker = sqlite.prepare("SELECT action,actor_type,actor_id,entity_id,metadata_json FROM audit_log WHERE id=?").get(`web-test:${id}`) as Record<string, string>;
      expect(marker).toMatchObject({ action: "WEB_SEEDEXPRESS_TEST_ORDER", actor_type: "ADMIN", actor_id: "admin@example.test", entity_id: id });
      expect(JSON.parse(marker.metadata_json!)).toMatchObject({ reason: "ADMIN_TEST_RESET", classification: "HISTORICAL_RELEASE_CANARY" });
      const row = sqlite.prepare("SELECT actor_id,created_at,metadata_json FROM audit_log WHERE action='WEB_TEST_ELIGIBILITY_RESET'").get() as Record<string, string>;
      expect(row).toMatchObject({ actor_id: "admin@example.test", created_at: expect.stringMatching(/Z$/) });
      expect(JSON.parse(row.metadata_json!)).toEqual({ reason: "ADMIN_TEST_RESET", matchedBy: "order", matchedOrder: OWNER_FS, previousNextEligibleAt: body.previousNextEligibleAt });
      expect(body.previousNextEligibleAt).toMatch(/^\d{4}-/);
    });
    it("preserves the order, its hold, payment and history, and releases only its own household claim", async () => {
      const id = await canary();
      sqlite.prepare("INSERT INTO order_eligibility_locks(household_key,order_id,order_number,last_order_at) VALUES('synthetic-other','another-order',NULL,'2026-12-17T06:00:00.000Z')").run();
      expect(count("order_eligibility_locks", `order_id='${id}'`)).toBe(1);
      const kept = () => JSON.stringify([sqlite.prepare("SELECT * FROM orders").all(), sqlite.prepare("SELECT * FROM cod_order_details").all(), sqlite.prepare("SELECT * FROM payments").all(), sqlite.prepare("SELECT * FROM audit_log WHERE entity_id=? AND id NOT LIKE 'web-test:%' ORDER BY rowid").all(id)]);
      const before = kept();
      expect((await reset(OWNER_TEST)).status).toBe(200);
      expect(kept()).toBe(before);
      expect(count("order_eligibility_locks", `order_id='${id}'`)).toBe(0);
      expect(count("order_eligibility_locks", "order_id='another-order'")).toBe(1);
    });
    it("the generated link places a new test order at once, and a reset by contact number places another", async () => {
      await canary();
      const first = await reset(OWNER_TEST);
      await later();
      expect(await order9(72, PLACEHOLDER, { testToken: tokenOf(first.body) })).toMatchObject({ status: 201, body: { state: "COD_CONFIRMED", test: true } });
      await later();
      expect((await order9(73)).body.error.code).toBe("REPEAT_LIMIT");
      const second = await reset(PLACEHOLDER_LOCAL);
      expect(second.status).toBe(200);
      await later();
      expect(await order9(74, PLACEHOLDER, { testToken: tokenOf(second.body) })).toMatchObject({ status: 201, body: { test: true } });
      expect(count("orders")).toBe(3);
      expect(count("tracking_references") + count("tracking_reference_sequences")).toBe(0);
    });
    it("classifies every verified canary on the number, so a second one does not keep blocking", async () => {
      const first = await canary();
      publishContent({ ...CONTENT, repeat: { ...rule, enabled: false } }, 3);
      const second = await canary(76, "FS-9D1V-55RT-N042");
      publishContent({ ...CONTENT, repeat: rule }, 4);
      expect((await reset(OWNER_TEST)).status).toBe(200);
      for (const id of [first, second]) expect(count("audit_log", `id='web-test:${id}'`)).toBe(1);
    });
    it("can be repeated any number of times, leaving one active link", async () => {
      await canary();
      const tokens = [];
      for (let round = 0; round < 4; round += 1) tokens.push(tokenOf((await reset(OWNER_TEST)).body));
      const active = [];
      for (const token of tokens) active.push((await call("GET", `/v1/catalog?test=${token}`)).body.test !== undefined);
      expect(active).toEqual([false, false, false, true]);
      expect(count("audit_log", "action='WEB_SEEDEXPRESS_TEST_ORDER' AND actor_type='ADMIN'")).toBe(1);
    });
    it("two simultaneous resets leave one classification and one active link", async () => {
      await canary();
      const both = await Promise.all([reset(OWNER_TEST), reset(OWNER_TEST)]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      const active = [];
      for (const result of both) active.push((await call("GET", `/v1/catalog?test=${tokenOf(result.body)}`)).body.test !== undefined);
      expect(active.filter(Boolean)).toHaveLength(1);
      expect(count("audit_log", "action='WEB_SEEDEXPRESS_TEST_ORDER' AND actor_type='ADMIN'")).toBe(1);
    });

    describe("removed registration", () => {
      it("is restored for a number whose orders were all placed through a test link", async () => {
        const created = await testOrder(await link());
        await later();
        expect((await controls("numbers/remove")).status).toBe(200);
        expect(designatedKey(PHONE)).toBe(0);
        const done = await reset((created.body.orderNumber as string).replace(/^FS-/, "TEST-"));
        expect(done.status).toBe(200);
        expect(designatedKey(PHONE)).toBe(1);
        expect(count("audit_log", "action='WEB_TEST_NUMBER_ADDED' AND json_extract(metadata_json,'$.reason')='ADMIN_TEST_RESET'")).toBe(1);
        await later();
        expect((await testOrder(tokenOf(done.body))).status).toBe(201);
      });
      it("is restored by the contact number too", async () => {
        await testOrder(await link());
        await later();
        expect((await controls("numbers/remove")).status).toBe(200);
        expect((await reset(LOCAL)).status).toBe(200);
      });
      it("does not bring back the links that were revoked with it", async () => {
        const old = await link();
        await testOrder(old);
        await later();
        expect((await controls("numbers/remove")).status).toBe(200);
        expect((await reset(LOCAL)).status).toBe(200);
        expect((await call("GET", `/v1/catalog?test=${old}`)).body.test).toBeUndefined();
      });
      it("is not restored if a customer has ordered with the number since", async () => {
        await testOrder(await link());
        await later();
        expect((await controls("numbers/remove")).status).toBe(200);
        sqlite.exec(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT 'web-test-reset-setup','WEB_TEST_ELIGIBILITY_RESET','ADMIN','admin@example.test','SEEDEXPRESS_TEST_PHONE','${PHONE}','x','{}','${new Date().toISOString()}'`);
        await later();
        expect((await order9(75, PHONE)).status).toBe(201);
        const before = snapshot();
        expect(await reset(LOCAL)).toMatchObject({ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } });
        expect(snapshot()).toBe(before);
      });
    });

    describe("genuine customers stay protected", () => {
      const refusedUntouched = async (query: string, error: string) => {
        const before = snapshot();
        expect(await reset(query)).toMatchObject({ status: 409, body: { error } });
        expect(snapshot()).toBe(before);
      };
      it("an ordinary order on the placeholder number is refused by its own reference, and nothing changes", async () => {
        const real = await order9(80);
        expect(real.status).toBe(201);
        await refusedUntouched(real.body.orderNumber as string, "ORDER_IS_NOT_A_TEST");
      });
      it("the placeholder number alone is refused when it has no verified canary", async () => {
        expect((await order9(80)).status).toBe(201);
        await refusedUntouched(PLACEHOLDER_LOCAL, "NUMBER_HAS_CUSTOMER_ORDERS");
      });
      it("a held order on a real mobile number is not a canary", async () => {
        env.WEB_COD_TEST_HOLD = "true";
        const held = await order9(81, "+923009876543");
        delete (env as { WEB_COD_TEST_HOLD?: string }).WEB_COD_TEST_HOLD;
        await refusedUntouched(held.body.orderNumber as string, "ORDER_IS_NOT_A_TEST");
        await refusedUntouched("03009876543", "NOT_A_TEST_NUMBER");
      });
      it("an order held by staff after it was placed is not a canary", async () => {
        const real = await order9(82);
        // The schema forbids this; the classification must not depend on that.
        for (const { name } of sqlite.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='cod_order_details'").all() as { name: string }[]) sqlite.exec(`DROP TRIGGER "${name}"`);
        sqlite.prepare("UPDATE cod_order_details SET test_hold=1").run();
        sqlite.prepare("UPDATE customers SET contact_number=?, normalized_contact_number=?").run(PLACEHOLDER_LOCAL, PLACEHOLDER);
        await refusedUntouched(real.body.orderNumber as string, "ORDER_IS_NOT_A_TEST");
      });
      it.each([
        ["TEST in the customer name", "UPDATE customers SET full_name='TEST DO NOT SHIP CANARY'"],
        ["nothing but a TEST- prefix", "SELECT 1"],
      ])("%s is not evidence", async (_name, sql) => {
        const real = await order9(83, "+923009876543");
        sqlite.exec(sql);
        await refusedUntouched((real.body.orderNumber as string).replace(/^FS-/, "TEST-"), "ORDER_IS_NOT_A_TEST");
      });
      it.each([
        ["whose hold has been released", "INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT 'synthetic-release','COD_TEST_HOLD_RELEASED','ADMIN','x','ORDER',id,'x','{}','2026-12-17T10:00:00.000Z' FROM orders"],
        ["that is being packed", "UPDATE orders SET state='PACKING'"],
        ["whose customer has a WhatsApp identity", "UPDATE customers SET wa_id='923000000001'"],
      ])("a held placeholder order %s is not a canary", async (_name, sql) => {
        await canary();
        for (const { name } of sqlite.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='orders'").all() as { name: string }[]) sqlite.exec(`DROP TRIGGER "${name}"`);
        sqlite.exec(sql);
        await refusedUntouched(OWNER_TEST, "ORDER_IS_NOT_A_TEST");
      });
      it("aborts the whole reset when a customer's website order still blocks the placeholder number", async () => {
        await canary();
        sqlite.exec(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT 'synthetic-old-reset','WEB_TEST_ORDER_REVIEW_RELEASED','ADMIN','x','ORDER',id,'x','{}','2026-12-17T10:00:00.000Z' FROM orders`);
        sqlite.exec("UPDATE audit_log SET id='web-test-release:'||entity_id WHERE id='synthetic-old-reset'");
        const real = await order9(84);
        expect(real.status).toBe(201);
        sqlite.exec("DELETE FROM audit_log WHERE id LIKE 'web-test-release:%'");
        await refusedUntouched(OWNER_TEST, "NUMBER_HAS_CUSTOMER_ORDERS");
        expect(count("audit_log", "action='WEB_SEEDEXPRESS_TEST_ORDER'")).toBe(0);
        expect(designatedKey(PLACEHOLDER)).toBe(0);
      });
      it("leaves a WhatsApp customer's order on the same placeholder number completely untouched", async () => {
        const realId = idOf((await order9(85, "+923005554443")).body.orderNumber as string);
        sqlite.prepare("DELETE FROM audit_log WHERE id=?").run(`web-order:${realId}`);
        sqlite.prepare("UPDATE customers SET contact_number=?, normalized_contact_number=?, wa_id='923005554443' WHERE id=(SELECT customer_id FROM orders WHERE id=?)").run(PLACEHOLDER_LOCAL, PLACEHOLDER, realId);
        await canary();
        const theirs = () => JSON.stringify([sqlite.prepare("SELECT * FROM orders WHERE id=?").get(realId), sqlite.prepare("SELECT * FROM cod_order_details WHERE order_id=?").get(realId), sqlite.prepare("SELECT * FROM order_eligibility_locks WHERE order_id=?").all(realId), sqlite.prepare("SELECT * FROM audit_log WHERE entity_id=? ORDER BY rowid").all(realId)]);
        const before = theirs();
        expect((await reset(OWNER_TEST)).status).toBe(200);
        expect(theirs()).toBe(before);
      });
    });

    describe("authorization", () => {
      it("is refused without an Admin session, without CSRF and with a stale token, and classifies nothing", async () => {
        await canary();
        const before = snapshot();
        expect([401, 403]).toContain((await reset(OWNER_TEST, {})).status);
        expect(await reset(OWNER_TEST, auth)).toMatchObject({ status: 403, body: { error: "CSRF_VALIDATION_FAILED" } });
        expect(await reset(OWNER_TEST, { ...auth, ...session, "x-csrf-token": "0".repeat(64) })).toMatchObject({ status: 403, body: { error: "CSRF_VALIDATION_FAILED" } });
        expect(snapshot()).toBe(before);
      });
    });

    describe("server failures", () => {
      it("answer with a diagnostic reference, change nothing, and log no customer data", async () => {
        await canary();
        sqlite.exec("CREATE TRIGGER synthetic_failure BEFORE INSERT ON configuration WHEN NEW.key LIKE 'seedexpress_test:link:%' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
          const before = snapshot();
          const failed = await reset(OWNER_TEST);
          expect(failed).toEqual({ status: 500, body: { error: "SERVER_ERROR", reference: expect.stringMatching(/^R-[0-9A-F]{8}$/) } });
          expect(snapshot()).toBe(before);
          const line = logged.mock.calls.map((args) => args.join(" ")).join("\n");
          expect(line).toContain(String(failed.body.reference));
          expect(line).not.toContain("3000000000");
        } finally { logged.mockRestore(); }
      });
    });

    describe("what the page tells the operator", () => {
      type Answer = { status: number; body?: unknown; ray?: string } | "drop" | "login";
      const run = async (answers: Answer[], action = "reset") => {
        const page = (await get("/seedexpress-test-controls")).text;
        const script = /<script>([\s\S]*?)<\/script>/.exec(page)![1]!;
        const pageCsrf = JSON.parse(/const csrf=([^;]+);/.exec(script)![1]!);
        const nodes = new Map<string, Record<string, unknown>>();
        const node = (id: string) => {
          if (!nodes.has(id)) nodes.set(id, { id, value: "", textContent: "", innerHTML: "", hidden: false, className: "", removeAttribute() {}, querySelectorAll: () => [] });
          return nodes.get(id)!;
        };
        const posts: string[] = [];
        const payloads: unknown[] = [];
        let navigation: string | undefined;
        const fetchStub = async (input: string, init?: { method?: string; redirect?: string; body?: string; headers?: Record<string, string> }) => {
          if (init?.redirect === "manual") return { type: answers.includes("login") ? "opaqueredirect" : "basic", status: 200 };
          if (init?.method !== "POST") return { ok: true, status: 200, json: async () => ({ rule: null, numbers: [{ phone: PLACEHOLDER, canStart: true, orders: [], history: [], activeLinks: [] }] }) };
          posts.push(input);
          expect(init.headers?.["X-CSRF-Token"]).toEqual(pageCsrf);
          payloads.push(JSON.parse(init.body!));
          const answer = answers[Math.min(posts.length - 1, answers.length - 1)]!;
          if (answer === "drop" || answer === "login") throw new TypeError("Failed to fetch");
          return { ok: answer.status < 400, status: answer.status, headers: new Headers(answer.ray ? { "cf-ray": answer.ray } : {}), json: async () => { if (answer.body === undefined) throw new SyntaxError("not json"); return answer.body; } };
        };
        new Function("document", "fetch", "setTimeout", "clearTimeout", "window", script)(
          { getElementById: node, querySelectorAll: () => [] }, fetchStub,
          (fn: () => void, ms: number) => (ms < 10_000 ? (queueMicrotask(fn), 0) : 0), () => {},
          { location: { assign: (url: string) => { navigation = url; } } },
        );
        const button = { disabled: false };
        if (action === "start") await (node("start").onclick as () => Promise<void>)();
        else {
          node("query").value = OWNER_TEST;
          await (node("reset-form").onsubmit as (e: unknown) => Promise<void>)({ preventDefault() {}, target: { querySelector: () => button } });
        }
        return { message: String(node("outcome").textContent), posts: posts.length, link: node("open").href, disabled: action === "start" ? node("start").disabled : button.disabled, payloads, navigation };
      };
      const success = { status: 200, body: { ok: true, phone: PLACEHOLDER, matchedOrder: OWNER_FS, url: "https://site.example/#test=synthetic" } };

      it("success names the contact number to use", async () => {
        const shown = await run([success]);
        expect(shown).toMatchObject({ posts: 1, link: success.body.url, disabled: false });
        expect(shown.message).toContain("Test eligibility reset successfully.");
        expect(shown.message).toContain(PLACEHOLDER_LOCAL);
      });
      it("starts and opens checkout with one click, no contact input and the existing CSRF token", async () => {
        const url = `https://site.example/#test=${"A".repeat(43)}`;
        const shown = await run([{ status: 200, body: { ...success.body, url } }], "start");
        expect(shown).toMatchObject({ posts: 1, disabled: false, payloads: [{ startTest: true }], navigation: url, link: url });
        expect(shown.message).toContain("authorized test contact will be filled automatically");
      });
      it("never opens checkout or offers customer-order release when one-click start is refused", async () => {
        const shown = await run([{ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } }], "start");
        expect(shown).toMatchObject({ posts: 1, disabled: false, payloads: [{ startTest: true }], navigation: undefined, link: undefined });
        expect(shown.message).toMatch(/^Genuine customer order protected\./);
      });
      it("one dropped connection, as at 23:25 on 17 December, is retried and succeeds", async () => {
        const shown = await run(["drop", success]);
        expect(shown).toMatchObject({ posts: 2, link: success.body.url });
        expect(shown.message).toContain("Test eligibility reset successfully.");
      });
      it("a connection that stays down says so after three tries, without claiming a result", async () => {
        const shown = await run(["drop"]);
        expect(shown.posts).toBe(3);
        expect(shown.link).toBeUndefined();
        expect(shown.message).toMatch(/^No response from Admin after 3 tries/);
        expect(shown.disabled).toBe(false);
      });
      it("an expired sign-in is named and not retried", async () => {
        expect(await run(["login"])).toMatchObject({ posts: 1, message: expect.stringMatching(/^Authorization expired\./) });
      });
      it.each([
        [{ status: 403, body: { error: "CSRF_VALIDATION_FAILED" } }, /^Authorization expired\./],
        [{ status: 403, body: { error: "ADMIN_ACCESS_REQUIRED" } }, /^Authorization expired\./],
        [{ status: 401 }, /^Authorization expired\./],
        [{ status: 404, body: { error: "ORDER_NOT_FOUND" } }, /^Order not found\./],
        [{ status: 409, body: { error: "ORDER_IS_NOT_A_TEST" } }, /^Genuine customer order protected\./],
        [{ status: 409, body: { error: "NUMBER_HAS_CUSTOMER_ORDERS" } }, /^Genuine customer order protected\./],
        [{ status: 500, body: { error: "SERVER_ERROR", reference: "R-1A2B3C4D" } }, /^Server error\. Diagnostic reference: R-1A2B3C4D/],
        [{ status: 500, body: { error: "ADMIN_REQUEST_FAILED" }, ray: "abc123-KHI" }, /^Server error\. Diagnostic reference: ADMIN_REQUEST_FAILED, abc123-KHI/],
        [{ status: 502, ray: "def456-KHI" }, /^Server error\. Diagnostic reference: HTTP 502, def456-KHI/],
      ] as [Answer, RegExp][])("%j", async (answer, message) => {
        expect(await run([answer])).toMatchObject({ posts: 1, message: expect.stringMatching(message) });
      });
      it("never shows the old catch-all message", async () => {
        expect((await get("/seedexpress-test-controls")).text).not.toContain("The reset did not go through");
      });
    });
  });

  describe("advance canary while public advance is closed", () => {
    beforeEach(() => { env.WEB_ADVANCE_ENABLED = "false"; verifyMethod("JAZZCASH"); verifyMethod("EASYPAISA"); });
    const advanceOrder = (token: string) => testOrder(token, { payment: "advance", expectedTotal: 250 });

    it("shows methods only to a link that allows advance", async () => {
      expect((await call("GET", "/v1/catalog")).body).toMatchObject({ advanceEnabled: false, methods: [] });
      expect((await call("GET", `/v1/catalog?test=${await link(false)}`)).body).toMatchObject({ advanceEnabled: false, methods: [], test: { advance: false } });
      expect((await call("GET", `/v1/catalog?test=${await link(true)}`)).body).toMatchObject({ advanceEnabled: true, test: { advance: true } });
    });
    it("refuses an advance order without such a link", async () => {
      expect((await advance(80)).body.error.code).toBe("ADVANCE_UNAVAILABLE");
      expect((await advanceOrder(await link(false))).body.error.code).toBe("ADVANCE_UNAVAILABLE");
    });
    it("serves payee details for that order only, never without a reference", async () => {
      expect((await advanceOrder(await link(true))).status).toBe(201);
      expect((await call("GET", `/v1/methods/JAZZCASH?ref=${ref(1)}`)).status).toBe(200);
      expect((await call("GET", "/v1/methods/JAZZCASH")).body.error.code).toBe("METHOD_UNAVAILABLE");
      expect((await call("GET", "/v1/methods/JAZZCASH/qr")).body.error.code).toBe("METHOD_UNAVAILABLE");
    });
    it("stops the moment the link is revoked", async () => {
      expect((await advanceOrder(await link(true))).status).toBe(201);
      expect((await controls("links/revoke")).status).toBe(200);
      expect((await call("GET", `/v1/methods/JAZZCASH?ref=${ref(1)}`)).body.error.code).toBe("METHOD_UNAVAILABLE");
      expect((await receipt(1)).body.error.code).toBe("INTAKE_DISABLED");
    });
    it("keeps Bank Transfer unavailable", async () => {
      expect((await advanceOrder(await link(true))).status).toBe(201);
      expect((await call("GET", `/v1/methods/BANK_TRANSFER?ref=${ref(1)}`)).body.error.code).toBe("METHOD_UNAVAILABLE");
    });
    it("needs normal Admin verification but never allocates or exposes RGL for a synthetic order", async () => {
      const created = await advanceOrder(await link(true));
      const number = created.body.orderNumber as string, id = idOf(number), payment = `${id}-payment`;
      expect((await receipt(1)).status).toBe(201);
      expect(count("tracking_references")).toBe(0);
      expect(await post(`/api/payments/${payment}/approve`, { orderId: id, confirmation: number })).toMatchObject({ status: 409, body: { error: "SETTLEMENT_EVIDENCE_REQUIRED" } });
      expect(await post(`/api/payments/${payment}/approve`, { orderId: id, confirmation: number, settlementConfirmed: true, settlementEvidenceRef: "SYNTHETIC-STATEMENT-0001" })).toMatchObject({ status: 200, body: { paymentStatus: "PAID", paymentConfirmationQueue: "SUPPRESSED_WEB_ORDER" } });
      const status = await call("GET", `/v1/orders/${ref(1)}`);
      expect(status.body).toMatchObject({ verified: true, test: true });
      expect(status.body.tracking).toBeUndefined();
      expect((await call("GET", `/v1/orders/${ref(1)}`)).body.tracking).toBeUndefined();
      expect(count("tracking_references") + count("tracking_reference_sequences")).toBe(0);
      expect(await post(`/api/orders/${id}/transition`, { from: "PAID", to: "PACKING", confirmation: number })).toMatchObject({ status: 409, body: { error: "WEB_TEST_ORDER_DO_NOT_SHIP" } });
      expect((await get(`/api/orders/${id}`)).body.order).toMatchObject({ canPrintShippingLabel: false, canConfirmOrder: false });
      expect((await get(`/api/orders/${id}/shipping-label`)).status).toBe(409);
      expect(await controls("orders/archive", { orderNumber: number, confirmation: number })).toMatchObject({ status: 409, body: { error: "ORDER_NOT_ELIGIBLE_FOR_ARCHIVE" } });
      // Existing historical allocations stay immutable, but never reach synthetic checkout/status responses.
      historicalAllocation(() => sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,'RGL26111000','RGL','2611',1000,'synthetic-history','2026-12-17T06:00:00.000Z')").run(id));
      const before = JSON.stringify(sqlite.prepare("SELECT * FROM tracking_references").all());
      expect((await call("GET", `/v1/orders/${ref(1)}`)).body.tracking).toBeUndefined();
      expect(JSON.stringify(sqlite.prepare("SELECT * FROM tracking_references").all())).toBe(before);
    });
    it("writes nothing to any WhatsApp table or queue", async () => {
      expect((await advanceOrder(await link(true))).status).toBe(201);
      expect((await receipt(1)).status).toBe(201);
      expect(count("outbox_jobs") + count("outbound_messages") + count("whatsapp_events") + count("whatsapp_conversations") + count("capi_events")).toBe(0);
    });
  });
});
