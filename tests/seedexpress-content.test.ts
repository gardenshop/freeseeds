/** GFS-WEB-004: the Admin "SeedExpress Content" page, run against every migration in real SQLite. */
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import admin from "../apps/admin/src/index";
import sandbox from "../apps/admin/sandbox/index";
import { d1Changes } from "./helpers/d1-changes";

const CONTENT = JSON.parse(readFileSync("tests/fixtures/seedexpress-content.json", "utf8")) as Record<string, unknown> & { seeds: unknown[] };
const EMAIL = "owner@example.invalid", CSRF = "c".repeat(64);
let sqlite: DatabaseSync;
let objects: Map<string, ArrayBuffer>;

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
      try { const out = list.map((item) => item.exec()); sqlite.exec("COMMIT"); return out; }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  } as unknown as D1Database;
}
const env = () => ({
  DB: d1(), ADMIN_EMAIL: EMAIL, DEPLOYMENT_STATE: "TEST",
  RECEIPTS: {
    put: async (key: string, value: ArrayBuffer) => { objects.set(key, value); },
    get: async (key: string) => { const value = objects.get(key); return value ? { arrayBuffer: async () => value } : null; },
  } as unknown as R2Bucket,
});
const headers = (csrf = true) => ({ "cf-access-authenticated-user-email": EMAIL, origin: "https://admin.test", "content-type": "application/json", ...(csrf ? { cookie: `__Host-gfs_admin_csrf=${CSRF}`, "x-csrf-token": CSRF } : {}) });
const post = async (path: string, body: unknown, csrf = true) => {
  const response = await admin.request(`https://admin.test/api/seedexpress-content/${path}`, { method: "POST", headers: headers(csrf), body: JSON.stringify(body) }, env());
  return { status: response.status, body: await response.json() as Record<string, unknown> };
};
const read = async () => await (await admin.request("https://admin.test/api/seedexpress-content", { headers: headers() }, env())).json() as { published: { version: number; content: Record<string, unknown> } | null; draft: { revision: string } | null; versions: { version: number }[] };
const draft = async (content: unknown) => String((await post("draft", { content })).body.revision);
const publishNow = async (content: unknown, expectedVersion: number) => post("publish", { draftRevision: await draft(content), expectedVersion, confirmed: true });

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  objects = new Map();
});

describe("access", () => {
  for (const path of ["/seedexpress-content", "/api/seedexpress-content"]) {
    it(`refuses ${path} without the Admin identity`, async () => {
      expect((await admin.request(`https://admin.test${path}`, {}, env())).status).toBe(403);
    });
  }
  for (const path of ["draft", "publish", "rollback", "media"]) {
    it(`refuses ${path} without a CSRF token`, async () => {
      expect(await post(path, {}, false)).toMatchObject({ status: 403, body: { error: "CSRF_VALIDATION_FAILED" } });
    });
  }
  it("renders the page for the Admin and links it from the home page", async () => {
    const page = await admin.request("https://admin.test/seedexpress-content", { headers: headers() }, env());
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("SeedExpress Content");
    expect(await (await admin.request("https://admin.test/", { headers: headers() }, env())).text()).toContain('href="/seedexpress-content"');
  });
});

describe("draft and publish", () => {
  it("keeps a draft invisible until it is published", async () => {
    await draft(CONTENT);
    expect((await read()).published).toBeNull();
  });

  it("publishes the saved draft as version 1, then 2", async () => {
    expect((await publishNow(CONTENT, 0)).body).toEqual({ version: 1 });
    expect((await publishNow({ ...CONTENT, packetQuantity: 6 }, 1)).body).toEqual({ version: 2 });
    const state = await read();
    expect(state.published).toMatchObject({ version: 2, content: { packetQuantity: 6 } });
    expect(state.versions.map((v) => v.version)).toEqual([2, 1]);
  });

  it("refuses to publish over a version the editor has not seen", async () => {
    await publishNow(CONTENT, 0);
    expect(await publishNow(CONTENT, 0)).toMatchObject({ status: 409, body: { error: "VERSION_CHANGED", current: 1 } });
    expect((await read()).versions).toHaveLength(1);
  });

  it("refuses to publish a draft that changed after it was reviewed", async () => {
    await draft(CONTENT);
    expect(await post("publish", { draftRevision: "older", expectedVersion: 0, confirmed: true })).toMatchObject({ status: 409, body: { error: "DRAFT_CHANGED" } });
  });

  it("requires explicit confirmation", async () => {
    expect(await post("publish", { draftRevision: await draft(CONTENT), expectedVersion: 0 })).toMatchObject({ status: 422 });
  });

  for (const [label, patch, field] of [
    ["a missing Urdu title", { title: { en: "Only English" } }, "title.ur"],
    ["an empty stock notice", { stockNotice: { en: " ", ur: "x" } }, "stockNotice.en"],
    ["no seeds", { seeds: [] }, "seeds"],
    ["a repeated seed", { seeds: [{ icon: "a", en: "Lettuce", ur: "x" }, { icon: "a", en: "lettuce", ur: "x" }] }, "seeds.1.duplicate"],
    ["markup in an icon", { seeds: [{ icon: "<b>", en: "Lettuce", ur: "x" }] }, "seeds.0.icon"],
    ["a zero packet quantity", { packetQuantity: 0 }, "packetQuantity"],
    ["an image that is not a stored hash", { images: [{ sha256: "https://example.invalid/x.png", alt: { en: "x", ur: "x" } }] }, "images.0"],
    ["a non-boolean active flag", { active: "yes" }, "active"],
  ] as const) {
    it(`rejects ${label}`, async () => {
      expect(await post("draft", { content: { ...CONTENT, ...patch } })).toEqual({ status: 422, body: { error: "CONTENT_INVALID", field } });
    });
  }

  it("drops unknown fields, including anything that looks like a price or a credential", async () => {
    await publishNow({ ...CONTENT, codFee: 1, deliveryPunjab: 1, token: "synthetic" }, 0);
    const content = (await read()).published!.content;
    expect(Object.keys(content)).not.toContain("codFee");
    expect(Object.keys(content)).not.toContain("deliveryPunjab");
    expect(Object.keys(content)).not.toContain("token");
  });

  it("writes only its own configuration keys and an audit row", async () => {
    const tables = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('configuration','audit_log') AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    const snapshot = () => JSON.stringify(tables.map((t) => [t, sqlite.prepare(`SELECT * FROM "${t}"`).all()]));
    const before = snapshot();
    await publishNow(CONTENT, 0);
    expect(snapshot()).toBe(before);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM configuration WHERE key NOT LIKE 'seedexpress_content:%'").get()).toEqual({ n: 0 });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='SEEDEXPRESS_CONTENT_PUBLISHED'").get()).toEqual({ n: 1 });
  });
});

describe("rollback", () => {
  it("republishes an earlier version as a new version and leaves history intact", async () => {
    await publishNow(CONTENT, 0);
    await publishNow({ ...CONTENT, packetQuantity: 6 }, 1);
    expect((await post("rollback", { version: 1, expectedVersion: 2, confirmed: true })).body).toEqual({ version: 3 });
    const state = await read();
    expect(state.published).toMatchObject({ version: 3, content: { packetQuantity: 5 } });
    expect(state.versions.map((v) => v.version)).toEqual([3, 2, 1]);
  });

  it("refuses a version that does not exist, and a stale view", async () => {
    await publishNow(CONTENT, 0);
    expect((await post("rollback", { version: 7, expectedVersion: 1, confirmed: true })).status).toBe(404);
    expect((await post("rollback", { version: 1, expectedVersion: 0, confirmed: true })).status).toBe(409);
  });
});

describe("images", () => {
  const upload = (bytes: Uint8Array) => admin.request("https://admin.test/api/seedexpress-content/media", { method: "POST", headers: { ...headers(), "content-type": "image/png" }, body: bytes.slice().buffer }, env());
  it("stores a PNG under its own prefix, addressed by hash", async () => {
    const bytes = new Uint8Array(64).fill(3); bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    const response = await upload(bytes);
    const { sha256 } = await response.json() as { sha256: string };
    expect(response.status).toBe(200);
    expect([...objects.keys()]).toEqual([`seedexpress-content/${sha256}`]);
  });
  it("refuses a file that is not an image, whatever its declared type", async () => {
    expect((await upload(new TextEncoder().encode("<script>alert(1)</script>"))).status).toBe(422);
    expect(objects.size).toBe(0);
  });
  it("refuses an image over 1 MB", async () => {
    const bytes = new Uint8Array(1024 * 1024 + 1); bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    expect((await upload(bytes)).status).toBe(413);
  });
});

describe("sandbox Admin gate", () => {
  const password = "p".repeat(24);
  const call = (init: RequestInit & { url?: string }, patch: Record<string, string> = {}) =>
    sandbox.fetch(new Request(init.url ?? "https://sandbox.test/seedexpress-content", init), { ...env(), ADMIN_EMAIL: "sandbox-admin@seedexpress.invalid", DEPLOYMENT_STATE: "SEEDEXPRESS_SANDBOX", SANDBOX_PASSWORD: password, ...patch }, { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext);
  const good = { authorization: `Basic ${btoa(`staging:${password}`)}` };

  it("requires the password", async () => {
    expect((await call({})).status).toBe(401);
    expect((await call({ headers: { authorization: `Basic ${btoa("staging:wrong")}` } })).status).toBe(401);
  });
  it("does not trust a client-supplied Access identity", async () => {
    expect((await call({ headers: { "cf-access-authenticated-user-email": "sandbox-admin@seedexpress.invalid" } })).status).toBe(401);
  });
  it("serves the Admin once the password matches", async () => {
    expect((await call({ headers: good })).status).toBe(200);
  });
  it("refuses plain HTTP, a production state and a real Admin identity", async () => {
    expect((await call({ url: "http://sandbox.test/", headers: good })).status).toBe(403);
    expect((await call({ headers: good }, { DEPLOYMENT_STATE: "PRODUCTION_INTEGRATION_READY" })).status).toBe(503);
    expect((await call({ headers: good }, { ADMIN_EMAIL: EMAIL.replace(".invalid", ".com") })).status).toBe(503);
  });
});

describe("GFS-WEB-010B checkout wording and product instructions", () => {
  const usage = {
    en: "Start when plants reach 3–4 inches in height.\n\nFoliar spray: Mix 2–3 grams in 1–2 litres of water and spray every 15 days.",
    ur: "جب پودوں کی اونچائی 3 سے 4 انچ ہو جائے تو استعمال شروع کریں۔\n\nپتوں پر اسپرے: 2 سے 3 گرام کو 1 سے 2 لیٹر پانی میں حل کریں۔",
  };
  const selectLabel = { en: "Send me the 5 free seed packets", ur: "مجھے بیجوں کے 5 مفت پیکٹ بھیجیں" };

  it("publishes the dosage in both languages with its line breaks", async () => {
    expect((await publishNow({ ...CONTENT, usage, selectLabel }, 0)).body).toEqual({ version: 1 });
    expect((await read()).published!.content).toMatchObject({ usage, selectLabel });
  });

  it("leaves out a field that is empty in both languages, so the website hides it", async () => {
    await publishNow({ ...CONTENT, benefits: { en: " ", ur: "" }, usage }, 0);
    expect((await read()).published!.content).not.toHaveProperty("benefits");
  });

  it("refuses a field given in one language only", async () => {
    expect(await post("draft", { content: { ...CONTENT, usage: { en: usage.en, ur: "" } } })).toMatchObject({ status: 422, body: { field: "usage.ur" } });
  });

  it("keeps the dosage when rolling back to wording that predates it", async () => {
    await publishNow(CONTENT, 0);
    await publishNow({ ...CONTENT, usage }, 1);
    expect((await post("rollback", { version: 1, expectedVersion: 2, confirmed: true })).body).toEqual({ version: 3 });
    expect((await read()).published!.content).toMatchObject({ usage });
  });

  it("offers the new fields on the Admin page", async () => {
    const page = await (await admin.request("https://admin.test/seedexpress-content", { headers: headers() }, env())).text();
    expect(page).toContain("Optional product: how to use");
    expect(page).toContain("First screen: free seeds checkbox");
  });
});
