import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin, { productionAdminWhatsAppProvider } from "../apps/admin/src/index";

const authorized = { "cf-access-authenticated-user-email": "gisupp@gmail.com" };
const expectedDatabaseId = "a9d031fc-72b1-40b2-9f66-b67faff18762";

class SyntheticD1 {
  readonly statements: string[] = [];

  constructor(private readonly sqlite: DatabaseSync) {}

  prepare(sql: string): D1PreparedStatement {
    const bind = (args: unknown[] = []) => ({
      bind: (...next: unknown[]) => bind(next) as unknown as D1PreparedStatement,
      first: async <T>() => {
        this.statements.push(sql);
        return (this.sqlite.prepare(sql).get(...args as never[]) as T | undefined) ?? null;
      },
      all: async <T>() => {
        this.statements.push(sql);
        return { results: this.sqlite.prepare(sql).all(...args as never[]) as T[] };
      },
      run: async () => {
        this.statements.push(sql);
        const result = this.sqlite.prepare(sql).run(...args as never[]);
        return { meta: { changes: Number(result.changes) } };
      }
    });
    return bind() as unknown as D1PreparedStatement;
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    this.sqlite.exec("BEGIN");
    try {
      const results: D1Result<T>[] = [];
      for (const statement of statements) results.push(await statement.run() as D1Result<T>);
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

function candidateRuntime() {
  const sqlite = new DatabaseSync(":memory:");
  const migrations = readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const migration of migrations) sqlite.exec(readFileSync(`migrations/${migration}`, "utf8"));
  expect(migrations.at(-1)).toBe("0047_cod_pakistan_post_mo.sql");
  sqlite.exec(readFileSync("tests/fixtures/admin-safe-candidate-identity.sql", "utf8"));
  const db = new SyntheticD1(sqlite);
  const env = {
    DEPLOYMENT_STATE: "ISOLATED_ADMIN_SAFE_CANDIDATE",
    RECOVERY_MODE: "true",
    ADMIN_EMAIL: "gisupp@gmail.com",
    ADMIN_CANDIDATE_DB_ID: expectedDatabaseId,
    META_PROVIDER_ENABLED: "false",
    META_CAPI_ENABLED: "false",
    WHATSAPP_TEST_RELAY_ENABLED: "false",
    REFERENCE_REQUESTS_ENABLED: "false",
    DB: db
  } as unknown as Parameters<typeof admin.fetch>[1];
  return { sqlite, db, env };
}

afterEach(() => vi.unstubAllGlobals());

describe("GFS-ADMIN-SAFE-016 recovery isolation", () => {
  it("uses only the isolated D1 with no public preview, Queue, R2, provider, or recovery bypass", () => {
    const config = JSON.parse(readFileSync("apps/admin/wrangler.safe-candidate.jsonc", "utf8")) as {
      name: string;
      workers_dev: boolean;
      preview_urls: boolean;
      d1_databases: Array<{ binding: string; database_name: string; database_id: string; migrations_dir: string }>;
      queues?: unknown;
      r2_buckets?: unknown;
      routes?: unknown;
      vars: Record<string, string>;
    };
    expect(config.name).toBe("getfreeseeds-admin-safe-016");
    expect(config.workers_dev).toBe(true);
    expect(config.preview_urls).toBe(false);
    expect(config.d1_databases).toEqual([{ binding: "DB", database_name: "getfreeseeds-admin-safe-016-synthetic", database_id: expectedDatabaseId, migrations_dir: "../../migrations" }]);
    expect(config.queues).toBeUndefined();
    expect(config.r2_buckets).toBeUndefined();
    expect(config.routes).toBeUndefined();
    expect(config.vars).toMatchObject({ DEPLOYMENT_STATE: "ISOLATED_ADMIN_SAFE_CANDIDATE", RECOVERY_MODE: "true", ADMIN_CANDIDATE_DB_ID: expectedDatabaseId, META_PROVIDER_ENABLED: "false", META_CAPI_ENABLED: "false", WHATSAPP_TEST_RELAY_ENABLED: "false" });
    expect(config.vars.PAYMENT_CHOICE_RECOVERY_ENABLED).toBeUndefined();
    expect(config.vars.META_ACCESS_TOKEN).toBeUndefined();
  });

  it("serves authenticated health and order reads on synthetic schema0048 without R2 or Queue", async () => {
    const { sqlite, db, env } = candidateRuntime();
    try {
      const health = await admin.fetch(new Request("https://admin.test/health", { headers: authorized }), env);
      expect(health.status).toBe(200);
      expect(await health.json()).toMatchObject({ ok: true, state: "ISOLATED_ADMIN_SAFE_CANDIDATE" });
      const orders = await admin.fetch(new Request("https://admin.test/api/orders?tab=all", { headers: authorized }), env);
      expect(orders.status).toBe(200);
      expect(await orders.json()).toMatchObject({ total: 2, orders: expect.arrayContaining([expect.objectContaining({ id: "synthetic-order" })]) });
      expect(db.statements.some((sql) => /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql))).toBe(false);
      expect(db.statements.some((sql) => sql.includes("admin_safe_candidate_identity"))).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("rejects non-owner identities before database access", async () => {
    const { sqlite, db, env } = candidateRuntime();
    try {
      const response = await admin.fetch(new Request("https://admin.test/health", { headers: { "cf-access-authenticated-user-email": "other@example.test" } }), env);
      expect(response.status).toBe(403);
      expect(db.statements).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("rejects a candidate configuration that changes the locked owner identity", async () => {
    const { sqlite, db, env } = candidateRuntime();
    try {
      const response = await admin.fetch(new Request("https://admin.test/health", { headers: authorized }), { ...env, ADMIN_EMAIL: "someone@invalid.test" } as never);
      expect(response.status).toBe(403);
      expect(db.statements).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it.each([
    ["missing DB", { DB: undefined }],
    ["wrong database identity", { ADMIN_CANDIDATE_DB_ID: "production-database" }],
    ["provider enabled", { META_PROVIDER_ENABLED: "true" }],
    ["CAPI enabled", { META_CAPI_ENABLED: "true" }],
    ["relay enabled", { WHATSAPP_TEST_RELAY_ENABLED: "true" }],
    ["R2 present", { RECEIPTS: { get: vi.fn() } }],
    ["Queue present", { EVENTS: { send: vi.fn() } }],
    ["Meta secret present", { META_ACCESS_TOKEN: "synthetic-token" }],
    ["COD secret present", { COD_REFERENCE_HMAC_KEY: "synthetic-cod-key" }],
    ["payment-choice flag present", { PAYMENT_CHOICE_RECOVERY_ENABLED: "false" }],
    ["unknown isolated state", { DEPLOYMENT_STATE: "ISOLATED_UNKNOWN" }],
    ["unknown non-isolated state", { DEPLOYMENT_STATE: "UNKNOWN" }],
    ["invalid Recovery Mode value", { RECOVERY_MODE: "sometimes" }],
    ["Recovery Mode disabled", { RECOVERY_MODE: "false" }]
  ])("fails closed for unsafe candidate configuration: %s", async (_case, overrides) => {
    const { sqlite, env } = candidateRuntime();
    try {
      const response = await admin.fetch(new Request("https://admin.test/health", { headers: authorized }), { ...env, ...overrides } as never);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_CANDIDATE_CONFIGURATION_UNSAFE" });
    } finally {
      sqlite.close();
    }
  });

  it("fails closed when the bound D1 lacks the candidate/schema identity sentinel", async () => {
    const { sqlite, env } = candidateRuntime();
    try {
      sqlite.exec("DELETE FROM admin_safe_candidate_identity");
      const response = await admin.fetch(new Request("https://admin.test/health", { headers: authorized }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_CANDIDATE_DATABASE_UNVERIFIED" });
    } finally {
      sqlite.close();
    }
  });

  it("fails closed if any non-fixture customer or operational record exists", async () => {
    const { sqlite, env } = candidateRuntime();
    try {
      sqlite.prepare("INSERT INTO customers(id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run("unexpected-customer", "15555550102", "Unexpected Synthetic Customer", "Synthetic Road", "Synthetic Landmark", "Synthetic City", "5550102", "+15555550102", "unexpected-hash", "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z");
      const response = await admin.fetch(new Request("https://admin.test/api/orders", { headers: authorized }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_CANDIDATE_DATABASE_UNVERIFIED" });
    } finally {
      sqlite.close();
    }
  });

  it("fails closed if a payment or other operational evidence is present in candidate D1", async () => {
    const { sqlite, env } = candidateRuntime();
    try {
      sqlite.prepare("INSERT INTO payments(id,order_id,method,expected_amount,review_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
        .run("synthetic-unexpected-payment", "synthetic-order", "JAZZCASH", 125, "REVIEW", "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z");
      const response = await admin.fetch(new Request("https://admin.test/api/orders", { headers: authorized }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_CANDIDATE_DATABASE_UNVERIFIED" });
    } finally {
      sqlite.close();
    }
  });

  it("fails closed if a payment method contains configured recipient or account data", async () => {
    const { sqlite, env } = candidateRuntime();
    try {
      sqlite.prepare("UPDATE payment_methods SET recipient_name='Synthetic Beneficiary' WHERE method='JAZZCASH'").run();
      const response = await admin.fetch(new Request("https://admin.test/api/payment-methods", { headers: authorized }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_CANDIDATE_DATABASE_UNVERIFIED" });
    } finally {
      sqlite.close();
    }
  });

  it.each([
    ["POST", "/api/payments/synthetic-payment/approve"],
    ["POST", "/api/orders/synthetic-order/cod-remittance"],
    ["POST", "/api/orders/synthetic-order/mark-payment-received"],
    ["POST", "/api/orders/synthetic-order/tracking"],
    ["POST", "/api/orders/synthetic-order/transition"],
    ["POST", "/api/orders/synthetic-order/cancel"],
    ["POST", "/api/orders/synthetic-order/confirm"],
    ["POST", "/api/payment-configuration"],
    ["POST", "/api/meta-activation/actions/send-test"],
    ["PUT", "/api/catalog/products/synthetic-product"],
    ["PATCH", "/api/catalog/products/synthetic-product"],
    ["DELETE", "/api/test-controls/cooldown-exemptions/synthetic-wa-id"]
  ])("blocks %s %s before handler/service side effects", async (method, path) => {
    const { sqlite, db, env } = candidateRuntime();
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    try {
      const response = await admin.fetch(new Request(`https://admin.test${path}`, { method, headers: { ...authorized, "content-type": "application/json" }, body: isSafeTestMethod(method) ? undefined : "{}" }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_RECOVERY_READ_ONLY" });
      expect(fetcher).not.toHaveBeenCalled();
      expect(db.statements.some((sql) => /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql))).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("blocks every registered mutation route, including new routes, in Recovery Mode", async () => {
    const { sqlite, env } = candidateRuntime();
    const writeRoutes = admin.routes.filter((route) => ["POST", "PUT", "PATCH", "DELETE"].includes(route.method));
    try {
      expect(writeRoutes.length).toBeGreaterThan(20);
      for (const route of writeRoutes) {
        const path = route.path.replace(/:[^/]+/g, "synthetic-param");
        const response = await admin.fetch(new Request(`https://admin.test${path}`, { method: route.method, headers: { ...authorized, "content-type": "application/json" }, body: "{}" }), env);
        expect(response.status, `${route.method} ${route.path}`).toBe(503);
        expect(await response.json()).toEqual({ error: "ADMIN_RECOVERY_READ_ONLY" });
      }
    } finally {
      sqlite.close();
    }
  });

  it("blocks Meta status Graph reads as well as direct mutation routes in the candidate", async () => {
    const { sqlite, env } = candidateRuntime();
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    try {
      const response = await admin.fetch(new Request("https://admin.test/api/meta-activation/status", { headers: authorized }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_CANDIDATE_EXTERNAL_META_DISABLED" });
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      sqlite.close();
    }
  });

  it("blocks GET routes outside the explicit candidate read allowlist", async () => {
    const { sqlite, env } = candidateRuntime();
    try {
      const response = await admin.fetch(new Request("https://admin.test/api/test-controls/conversations/15555550101", { headers: authorized }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "ADMIN_CANDIDATE_READ_PATH_NOT_ALLOWED" });
    } finally {
      sqlite.close();
    }
  });

  it("disables every provider send method at the provider boundary", async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    const provider = productionAdminWhatsAppProvider({
      DEPLOYMENT_STATE: "ISOLATED_ADMIN_SAFE_CANDIDATE",
      RECOVERY_MODE: "true",
      ADMIN_EMAIL: "gisupp@gmail.com",
      META_PROVIDER_ENABLED: "true",
      META_PHONE_NUMBER_ID: "synthetic-phone",
      META_ACCESS_TOKEN: "synthetic-token"
    } as never);
    const sends = [
      () => provider.sendText("15555550101", "synthetic"),
      () => provider.sendImage("15555550101", "synthetic", { body: new ArrayBuffer(1), mimeType: "image/jpeg" }),
      () => provider.sendInteractive("15555550101", "synthetic", []),
      () => provider.sendList("15555550101", "synthetic", "open", []),
      () => provider.sendTemplate("15555550101", "synthetic", []),
      () => provider.sendFlow("15555550101", "synthetic-flow", "synthetic-token"),
      () => provider.sendPaymentInstructions("15555550101", "synthetic", { body: new ArrayBuffer(1), mimeType: "image/png" }),
      () => provider.sendPaymentQr("15555550101", { body: new ArrayBuffer(1), mimeType: "image/png" }),
      () => provider.sendConfirmation("15555550101", "synthetic")
    ];
    for (const send of sends) await expect(send()).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps provider behavior unchanged when normal mode explicitly sets Recovery Mode false", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ messages: [{ id: "synthetic-provider-message" }] }));
    vi.stubGlobal("fetch", fetcher);
    const provider = productionAdminWhatsAppProvider({
      DEPLOYMENT_STATE: "PRODUCTION_INTEGRATION_READY",
      RECOVERY_MODE: "false",
      ADMIN_EMAIL: "gisupp@gmail.com",
      META_PROVIDER_ENABLED: "true",
      META_PHONE_NUMBER_ID: "synthetic-phone",
      META_ACCESS_TOKEN: "synthetic-token"
    } as never);
    await expect(provider.sendText("15555550101", "synthetic normal-mode test")).resolves.toMatchObject({ providerMessageId: "synthetic-provider-message" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retains normal-mode Admin mutations when Recovery Mode is explicitly false", async () => {
    const { sqlite, db, env } = candidateRuntime();
    const normalEnv = { ...env, DEPLOYMENT_STATE: "PRODUCTION_INTEGRATION_READY", RECOVERY_MODE: "false" } as never;
    try {
      const csrfResponse = await admin.fetch(new Request("https://admin.test/api/csrf", { headers: authorized }), normalEnv);
      const { csrfToken } = await csrfResponse.json() as { csrfToken: string };
      const cookie = csrfResponse.headers.get("set-cookie")!.split(";", 1)[0];
      const response = await admin.fetch(new Request("https://admin.test/api/orders/synthetic-cancellable-order/cancel", {
        method: "POST",
        headers: { ...authorized, origin: "https://admin.test", "content-type": "application/json", "x-csrf-token": csrfToken, cookie },
        body: JSON.stringify({ reason: "Synthetic production-mode regression", confirmation: "GFS-SYNTH-016-0002" })
      }), normalEnv);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true, action: "cancel", historyPreserved: true });
      expect(sqlite.prepare("SELECT state FROM orders WHERE id='synthetic-cancellable-order'").get()).toEqual({ state: "CANCELLED" });
      expect(db.statements.some((sql) => /\bUPDATE orders\b/i.test(sql))).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});

function isSafeTestMethod(method: string): boolean {
  return method === "GET" || method === "HEAD" || method === "OPTIONS";
}
