/** GFS-WEB-006: the website's Lead and Purchase sender, against the deployed Admin migrations in real SQLite. Synthetic data only. */
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { orderIdOfAttempt, processMetaEvents, SEEDEXPRESS_DATASET, type MetaEnv } from "../apps/web-intake/src/meta";

const d1 = (sqlite: DatabaseSync) => {
  const statement = (sql: string, args: SQLInputValue[]) => ({
    bind: (...values: SQLInputValue[]) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql: string) => statement(sql, []) } as unknown as D1Database;
};

let admin: DatabaseSync, web: DatabaseSync, env: MetaEnv;
let calls: Array<{ url: string; auth: string; body: { data: Array<Record<string, unknown>>; test_event_code?: string } }>;
let status: number;
/** Set to make Meta answer 200 with something other than a full receipt. */
let reply: string | undefined;
const fetcher = (async (input: unknown, init?: RequestInit) => {
  calls.push({ url: String(input), auth: (init!.headers as Record<string, string>).authorization!, body: JSON.parse(String(init!.body)) });
  return new Response(reply ?? JSON.stringify({ events_received: (JSON.parse(String(init!.body)) as { data: unknown[] }).data.length }), { status });
}) as typeof fetch;
const NOW = 1_797_500_000;
const run = (now = NOW) => processMetaEvents(env, now, fetcher);
const attempt = (n: number) => String(n).padStart(32, "0");
const row = (n: number) => web.prepare("SELECT * FROM meta_events WHERE attempt_id=?").get(attempt(n)) as Record<string, unknown>;

async function order(n: number, patch: { kind?: "cod" | "advance"; hold?: number; contact?: string; name?: string } = {}) {
  const id = await orderIdOfAttempt(attempt(n)), now = "2026-12-17T06:00:00.000Z";
  admin.prepare("INSERT INTO customers(id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES(?,?,'Synthetic address','Synthetic landmark','Synthetic city',?,'synthetic','synthetic',?,?)").run(`${id}-c`, patch.name ?? "Synthetic Gardener", patch.contact ?? "03001234567", now, now);
  admin.prepare("INSERT INTO orders(id,order_number,customer_id,internal_sequence,internal_sequence_date,offer_code,pack_quantity,seed_price,delivery_fee,fertilizer_fee,total_payable,province,fertilizer_selected,state,payment_status,created_at,updated_at) VALUES(?,?,?,abs(random() % 1000000000),'2026-12-17','SYNTHETIC',1,0,250,0,250,'Punjab',0,'DETAILS_COMPLETED','PENDING',?,?)").run(id, `FS-SYNTH-${n}`, `${id}-c`, now, now);
  admin.prepare("INSERT INTO payments(id,order_id,expected_amount,review_state,created_at,updated_at) VALUES(?,?,250,'PENDING',?,?)").run(`${id}-p`, id, now, now);
  admin.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'WEB_SEEDEXPRESS_ORDER','CUSTOMER','ORDER',?,'synthetic','{}',?)").run(`web-order:${id}`, id, now);
  if ((patch.kind ?? "cod") === "cod") admin.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,policy_revision,collection_policy_hash,remittance_policy_hash,test_hold,status,created_at,updated_at) VALUES(?,250,125,375,1,'h','h',?,'COD_PENDING',?,?)").run(id, patch.hold ?? 0, now, now);
  web.prepare("INSERT INTO meta_events(attempt_id,lead_event_id,purchase_event_id,ip,user_agent,fbp,fbc,created_at) VALUES(?,?,?,'203.0.113.7','SyntheticBrowser/1.0','fb.1.1797499000000.123',NULL,?)").run(attempt(n), `lead.${n}`, `purchase.${n}`, NOW - 600);
  return id;
}
const iso = (time: number) => new Date(time * 1000).toISOString();
const paid = (id: string, review = "APPROVED", at = NOW - 300) => {
  admin.exec("PRAGMA ignore_check_constraints=ON");
  admin.prepare("UPDATE orders SET payment_status='PAID' WHERE id=?").run(id);
  admin.prepare("UPDATE payments SET review_state=?,approved_amount=?,approved_at=? WHERE order_id=?").run(review, review === "COD_PAID" ? 375 : 250, iso(at), id);
};

beforeEach(() => {
  admin = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) admin.exec(readFileSync(`migrations/${file}`, "utf8"));
  // Only what the sender reads is under test; Admin's write guards have their own suites.
  for (const { name } of admin.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all() as Array<{ name: string }>) admin.exec(`DROP TRIGGER "${name}"`);
  admin.exec("PRAGMA foreign_keys=OFF");
  web = new DatabaseSync(":memory:");
  // The website repository's migration 0002, without its foreign key to a table this suite does not need.
  web.exec(`CREATE TABLE meta_events (attempt_id TEXT PRIMARY KEY, lead_event_id TEXT NOT NULL UNIQUE, purchase_event_id TEXT NOT NULL UNIQUE, ip TEXT, user_agent TEXT, fbp TEXT, fbc TEXT,
    lead_state TEXT NOT NULL DEFAULT 'PENDING', purchase_state TEXT NOT NULL DEFAULT 'PENDING', tries INTEGER NOT NULL DEFAULT 0, checked_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, ga_cid TEXT, ga_sid TEXT,
    had_fbp INTEGER, had_fbc INTEGER, had_ga INTEGER, ga_status TEXT, ga_tries INTEGER NOT NULL DEFAULT 0, meta_status INTEGER);
    CREATE TABLE meta_test_sends (code TEXT PRIMARY KEY, sent_at INTEGER NOT NULL, status INTEGER NOT NULL);`);
  env = { DB: d1(admin), WEB_DB: d1(web), META_CAPI_ENABLED: "true", META_CAPI_TOKEN: "synthetic-token-0123456789", META_EVENT_SOURCE_URL: "https://shop.example.test/" };
  calls = []; status = 200; reply = undefined;
});

describe("SeedExpress Conversions API sender", () => {
  it("sends nothing unless it is switched on and fully configured", async () => {
    await order(1);
    for (const patch of [{ META_CAPI_ENABLED: "false" }, { META_CAPI_TOKEN: "" }, { WEB_DB: undefined }, { META_EVENT_SOURCE_URL: "http://insecure.test/" }]) {
      expect(await processMetaEvents({ ...env, ...patch }, NOW, fetcher)).toEqual({ sent: 0, skipped: 0, failed: 0 });
    }
    expect(calls).toEqual([]);
  });

  it("sends Lead once for an accepted COD order, to the SeedExpress dataset, in PKR, and no Purchase", async () => {
    await order(1);
    await run();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://graph.facebook.com/v27.0/${SEEDEXPRESS_DATASET}/events`);
    expect(calls[0]!.body.data).toEqual([{ event_name: "Lead", event_time: NOW - 600, event_id: "lead.1", action_source: "website", event_source_url: "https://shop.example.test/", user_data: { client_ip_address: "203.0.113.7", client_user_agent: "SyntheticBrowser/1.0", fbp: "fb.1.1797499000000.123" }, custom_data: { currency: "PKR", value: 375 } }]);
    expect(row(1)).toMatchObject({ lead_state: "SENT", purchase_state: "PENDING" });
    await run(NOW + 3600);
    expect(calls).toHaveLength(1);
  });

  it("keeps the token out of the URL and sends no name, phone, address or order number", async () => {
    await order(1);
    await run();
    expect(calls[0]!.url).not.toContain("synthetic-token");
    expect(calls[0]!.auth).toBe("Bearer synthetic-token-0123456789");
    const body = JSON.stringify(calls[0]!.body);
    for (const secret of ["Synthetic Gardener", "03001234567", "Synthetic address", "Synthetic city", "FS-SYNTH", "web-"]) expect(body).not.toContain(secret);
  });

  it("sends Purchase only after COD money is recorded, once", async () => {
    const id = await order(1);
    await run();
    await run(NOW + 3600);
    expect(calls.flatMap((c) => c.body.data.map((e) => e.event_name))).toEqual(["Lead"]);
    paid(id, "COD_PAID", NOW + 5000);
    await run(NOW + 7200);
    await run(NOW + 10800);
    expect(calls.flatMap((c) => c.body.data.map((e) => e.event_name))).toEqual(["Lead", "Purchase"]);
    expect(calls[1]!.body.data[0]).toMatchObject({ event_id: "purchase.1", event_time: NOW + 5000, custom_data: { currency: "PKR", value: 375 } });
  });

  it("does not send Purchase for a receipt that is only under review, and does once the payment is approved", async () => {
    const id = await order(1, { kind: "advance" });
    admin.prepare("UPDATE payments SET review_state='REVIEW' WHERE order_id=?").run(id);
    admin.prepare("UPDATE orders SET state='PAYMENT_REVIEW' WHERE id=?").run(id);
    await run();
    expect(calls.flatMap((c) => c.body.data.map((e) => e.event_name))).toEqual(["Lead"]);
    paid(id);
    await run(NOW + 3600);
    expect(calls.at(-1)!.body.data).toEqual([expect.objectContaining({ event_name: "Purchase", custom_data: { currency: "PKR", value: 250 } })]);
  });

  it("tells Google Analytics of verified money once, only when configured and only for a measured visit", async () => {
    const sent: Array<{ url: string; body: { client_id: string; events: Array<{ name: string; params: Record<string, unknown> }> } }> = [];
    const both = (async (input: unknown, init?: RequestInit) => {
      if (!String(input).startsWith("https://www.google-analytics.com/")) return fetcher(input as string, init);
      sent.push({ url: String(input), body: JSON.parse(String(init!.body)) });
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const configured = { ...env, GA_MEASUREMENT_ID: "G-SYNTHETIC1", GA_API_SECRET: "synthetic-secret" };
    const advance = await order(1, { kind: "advance" }), unmeasured = await order(2);
    web.prepare("UPDATE meta_events SET ga_cid='123.1797499000',ga_sid='1797499000' WHERE attempt_id=?").run(attempt(1));
    await processMetaEvents(configured, NOW, both);
    expect(sent).toEqual([]);
    paid(advance);
    paid(unmeasured, "COD_PAID");
    await processMetaEvents(configured, NOW + 3600, both);
    await processMetaEvents(configured, NOW + 7200, both);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.client_id).toBe("123.1797499000");
    expect(sent[0]!.body.events.map((e) => e.name)).toEqual(["purchase", "payment_approved"]);
    expect(sent[0]!.body.events[0]!.params).toMatchObject({ transaction_id: "purchase.1", value: 250, currency: "PKR", session_id: "1797499000" });
    expect(row(1)).toMatchObject({ purchase_state: "SENT", ga_cid: null, ga_sid: null });
  });

  describe("GFS-WEB-036 attribution diagnostics", () => {
    const googleOnly = (replies: number[]) => {
      const seen: string[] = [];
      const impl = (async (input: unknown, init?: RequestInit) => {
        if (!String(input).startsWith("https://www.google-analytics.com/")) return fetcher(input as string, init);
        seen.push(String(init!.body));
        const next = replies.shift() ?? 204;
        if (next === 0) throw new Error("network");
        return new Response(null, { status: next });
      }) as typeof fetch;
      return { seen, impl };
    };
    const configured = () => ({ ...env, GA_MEASUREMENT_ID: "G-SYNTHETIC1", GA_API_SECRET: "synthetic-secret" });

    it("keeps whether each identifier existed after the identifiers are cleared", async () => {
      const id = await order(1, { kind: "advance" });
      web.prepare("UPDATE meta_events SET had_fbp=1,had_fbc=0,had_ga=1,ga_cid='123.1797499000' WHERE attempt_id=?").run(attempt(1));
      paid(id);
      const { impl } = googleOnly([]);
      await processMetaEvents(configured(), NOW, impl);
      await processMetaEvents(configured(), NOW + 3600, impl);
      expect(row(1)).toMatchObject({ fbp: null, fbc: null, ga_cid: null, ip: null, user_agent: null, had_fbp: 1, had_fbc: 0, had_ga: 1, ga_status: "SENT", meta_status: 200 });
      const text = JSON.stringify(row(1));
      expect(text).not.toContain("123.1797499000");
    });

    it("records why Google Analytics was not told", async () => {
      const a = await order(1, { kind: "advance" }), b = await order(2, { kind: "advance" });
      web.prepare("UPDATE meta_events SET ga_cid='123.1797499000' WHERE attempt_id=?").run(attempt(2));
      paid(a); paid(b);
      await processMetaEvents(env, NOW, fetcher);
      await processMetaEvents(env, NOW + 3600, fetcher);
      expect(row(1)).toMatchObject({ ga_status: "NOT_CONFIGURED" });
      expect(row(2)).toMatchObject({ ga_status: "NOT_CONFIGURED" });
      const c = await order(3, { kind: "advance" });
      paid(c);
      await processMetaEvents(configured(), NOW + 7200, googleOnly([]).impl);
      await processMetaEvents(configured(), NOW + 10800, googleOnly([]).impl);
      expect(row(3)).toMatchObject({ ga_status: "NO_CLIENT", purchase_state: "SENT" });
    });

    it("retries a failed Google Analytics copy without resending the Purchase to Meta, then gives up after three tries", async () => {
      const id = await order(1, { kind: "advance" });
      web.prepare("UPDATE meta_events SET ga_cid='123.1797499000' WHERE attempt_id=?").run(attempt(1));
      paid(id);
      const { seen, impl } = googleOnly([500, 0, 503, 204]);
      await processMetaEvents(configured(), NOW, impl);
      expect(row(1)).toMatchObject({ purchase_state: "SENT", ga_status: "RETRY", ga_tries: 1, ga_cid: "123.1797499000" });
      await processMetaEvents(configured(), NOW + 3600, impl);
      expect(row(1)).toMatchObject({ ga_status: "RETRY", ga_tries: 2 });
      await processMetaEvents(configured(), NOW + 7200, impl);
      expect(row(1)).toMatchObject({ ga_status: "FAILED", ga_tries: 3, ga_cid: null });
      await processMetaEvents(configured(), NOW + 10800, impl);
      await processMetaEvents(configured(), NOW + 14400, impl);
      expect(seen).toHaveLength(3);
      expect(calls.flatMap((c) => c.body.data.map((e) => e.event_name)).filter((n) => n === "Purchase")).toHaveLength(1);
    });

    it("sends the Google Analytics copy once when a retry succeeds", async () => {
      const id = await order(1, { kind: "advance" });
      web.prepare("UPDATE meta_events SET ga_cid='123.1797499000' WHERE attempt_id=?").run(attempt(1));
      paid(id);
      const { seen, impl } = googleOnly([500, 204]);
      await processMetaEvents(configured(), NOW, impl);
      await processMetaEvents(configured(), NOW + 3600, impl);
      await processMetaEvents(configured(), NOW + 7200, impl);
      await processMetaEvents(configured(), NOW + 10800, impl);
      expect(seen).toHaveLength(2);
      expect(row(1)).toMatchObject({ ga_status: "SENT", ga_tries: 1, ga_cid: null, fbp: null });
    });

    it("still works before the website's migration 0004 is applied", async () => {
      web.exec("ALTER TABLE meta_events DROP COLUMN had_fbp; ALTER TABLE meta_events DROP COLUMN had_fbc; ALTER TABLE meta_events DROP COLUMN had_ga; ALTER TABLE meta_events DROP COLUMN ga_status; ALTER TABLE meta_events DROP COLUMN ga_tries; ALTER TABLE meta_events DROP COLUMN meta_status;");
      const id = await order(1, { kind: "advance" });
      paid(id);
      await processMetaEvents(env, NOW, fetcher);
      await processMetaEvents(env, NOW + 3600, fetcher);
      expect(row(1)).toMatchObject({ lead_state: "SENT", purchase_state: "SENT", fbp: null });
    });
  });

  it("does not treat a PAID flag without an approval as a purchase", async () => {
    const id = await order(1, { kind: "advance" });
    admin.prepare("UPDATE orders SET payment_status='PAID' WHERE id=?").run(id);
    await run();
    expect(calls.flatMap((c) => c.body.data.map((e) => e.event_name))).toEqual(["Lead"]);
  });

  it("never sends a held, canary or classified test order, and clears the stored IP and browser", async () => {
    await order(1, { hold: 1 });
    await order(2, { contact: "03000000000" });
    await order(3, { name: "CANARY DO NOT SHIP" });
    const id = await order(4);
    admin.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('t','ORDER_CLASSIFIED_TEST','ADMIN','ORDER',?,'synthetic','{}','2026-12-17')").run(id);
    await run();
    expect(calls).toEqual([]);
    for (const n of [1, 2, 3, 4]) expect(row(n)).toMatchObject({ lead_state: "SKIPPED", purchase_state: "SKIPPED", ip: null, user_agent: null, fbp: null });
  });

  it("never sends an order placed through an Admin test link, including a paid advance one", async () => {
    const id = await order(1, { kind: "advance" });
    paid(id);
    admin.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'WEB_SEEDEXPRESS_TEST_ORDER','CUSTOMER','ORDER',?,'synthetic','{}','2026-12-17')").run(`web-test:${id}`, id);
    await run();
    expect(calls).toEqual([]);
    expect(row(1)).toMatchObject({ lead_state: "SKIPPED", purchase_state: "SKIPPED" });
  });

  it("drops the Purchase of a cancelled order and clears the stored IP and browser", async () => {
    const id = await order(1);
    await run();
    admin.prepare("UPDATE orders SET cancelled_at='2026-12-17' WHERE id=?").run(id);
    await run(NOW + 3600);
    expect(row(1)).toMatchObject({ lead_state: "SENT", purchase_state: "SKIPPED", ip: null, user_agent: null });
    expect(calls).toHaveLength(1);
  });

  it("retries a failed send with the same event ID and gives up after twelve tries", async () => {
    await order(1);
    status = 500;
    for (let i = 0; i < 12; i += 1) await run(NOW + i * 600);
    expect(calls).toHaveLength(12);
    expect(new Set(calls.map((c) => c.body.data[0]!.event_id))).toEqual(new Set(["lead.1"]));
    expect(row(1)).toMatchObject({ lead_state: "FAILED", tries: 12 });
  });

  it("sends one labelled verification pair per test event code, and nothing with that code afterwards", async () => {
    env.META_TEST_EVENT_CODE = "TEST12345";
    await run();
    await run(NOW + 600);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.test_event_code).toBe("TEST12345");
    expect(calls[0]!.body.data.map((e) => e.event_name)).toEqual(["Lead", "Purchase"]);
    await order(1);
    await run(NOW + 1200);
    expect(calls[1]!.body.test_event_code).toBeUndefined();
  });

  it("keeps an event pending when Meta answers 200 without receiving it", async () => {
    await order(1);
    for (const answer of ["{}", "not json", JSON.stringify({ events_received: 0 })]) {
      reply = answer;
      await run(NOW + calls.length * 600);
      expect(row(1)).toMatchObject({ lead_state: "PENDING" });
    }
    reply = undefined;
    await run(NOW + 3600);
    expect(row(1)).toMatchObject({ lead_state: "SENT" });
  });

  it("sends each event on its own, so a refused Purchase does not hold back the Lead", async () => {
    const id = await order(1);
    paid(id, "COD_PAID");
    const picky = (async (input: unknown, init?: RequestInit) => String(init!.body).includes('"Purchase"') ? new Response("{}", { status: 400 }) : fetcher(input as string, init)) as typeof fetch;
    await processMetaEvents(env, NOW, picky);
    expect(row(1)).toMatchObject({ lead_state: "SENT", purchase_state: "PENDING", tries: 1 });
  });

  it("sends once when two runs overlap", async () => {
    await order(1);
    await Promise.all([run(), run()]);
    expect(calls).toHaveLength(1);
  });

  it("never stamps a Purchase older than Meta accepts with a newer time", async () => {
    const id = await order(1);
    paid(id, "COD_PAID", NOW - 8 * 86400);
    await run();
    expect(calls.flatMap((c) => c.body.data.map((e) => e.event_name))).toEqual(["Lead"]);
    expect(row(1)).toMatchObject({ purchase_state: "SKIPPED" });
  });

  it("sends a workbook settlement only with its actual receipt date, at noon Pakistan time", async () => {
    const id = await order(1);
    admin.exec("PRAGMA ignore_check_constraints=ON");
    admin.prepare("UPDATE orders SET payment_status='PAID' WHERE id=?").run(id);
    const day = iso(NOW - 2 * 86400).slice(0, 10);
    admin.prepare("INSERT INTO historical_rcv_settlements(order_id,tracking_number,net_received_pkr,commission_pkr,gross_pkr,gross_basis,tariff_version,dispatch_date,payment_date,payment_date_basis,source_sha256,source_sheet,source_row,match_class,prior_state,prior_payment_status,batch_id,settled_by,settled_at) VALUES(?,'VPL26121000',300,75,375,'COD_QUOTE','t',?,?,'ESTIMATED','h','s',2,'EXACT_UNIQUE','COD_PENDING','COD_PENDING','b','t',?)").run(id, day, day, iso(NOW));
    await run();
    expect(row(1)).toMatchObject({ purchase_state: "PENDING" });
    admin.prepare("INSERT INTO historical_rcv_receipt_dates VALUES(?,?,'s',2,'h',?)").run(id, day, iso(NOW));
    await run(NOW + 600);
    expect(calls.at(-1)!.body.data).toEqual([expect.objectContaining({ event_name: "Purchase", event_time: Date.parse(day + "T07:00:00Z") / 1000, custom_data: { currency: "PKR", value: 375 } })]);
  });

  it("does not write the Admin database", async () => {
    const id = await order(1);
    paid(id, "COD_PAID");
    const snapshot = () => JSON.stringify(["orders", "payments", "audit_log", "customers", "outbox_jobs", "capi_events"].map((t) => admin.prepare(`SELECT * FROM ${t}`).all()));
    const before = snapshot();
    await run();
    expect(snapshot()).toBe(before);
  });
});
