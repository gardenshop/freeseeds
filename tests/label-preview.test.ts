// Task113: authenticated Admin preview/download of the stored private label PNG (synthetic data only).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import app from "../apps/admin/src/index";
import { prepareLabelRenderer, renderCustomerLabelPng } from "../apps/api/src/label-render";
import type { CustomerLabel } from "../packages/core/src/customer-label";
import { readBarcode } from "./helpers/code128-scan";

type Statement = { bind: (...args: unknown[]) => Statement; first: () => Promise<unknown>; all: () => Promise<{ results: unknown[] }>; run: () => Promise<{ meta: { changes: number } }> };
const wasm = readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm");
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const base: CustomerLabel = { locale: "en", orderNumber: "FS-TEST-PREVIEW-1", receiverName: "Synthetic Customer", address: "1 Synthetic Street", city: "Synthetic City", province: "Synthetic Province", contact: "0300 0000000", collectPkr: 675, tracking: "VPL26120001", sender: "Garden Shop, C/o City Post Office, Sahiwal" };

function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } })
  });
  return { sqlite, db: { prepare: (sql: string) => statement(sql), batch: async (items: Statement[]) => Promise.all(items.map((item) => item.run())) } };
}
function bucket() {
  const store = new Map<string, Uint8Array>();
  return { store, bucket: { get: async (key: string) => (store.has(key) ? { arrayBuffer: async () => store.get(key)!.slice().buffer } : null) } };
}
function seed(sqlite: DatabaseSync, id: string, article: string, digest: string, mime = "image/png") {
  const now = "2026-12-11T13:00:00.000Z";
  sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES(?,?,'c','SYNTHETIC',1,0,250,250,'COD_PENDING','COD_PENDING',?,?)").run(id, `FS-${id}`, now, now);
  sqlite.prepare("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES(?,?,?,?,?,'SYSTEM:TEST',?)").run(id, `GFS-${article.slice(0, 3)}-2612-${article.slice(-4)}`, article.slice(0, 3), article.slice(3, 7), Number(article.slice(-4)), now);
  sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'ORDER_LABEL_GENERATED','SYSTEM','order-fulfillment','ORDER',?,?,?,?)")
    .run(`a-${id}`, id, `c-${id}`, JSON.stringify({ article, sha256: digest, mime, locale: "en" }), now);
}
const auth = { "cf-access-authenticated-user-email": "admin@example.test" };
const call = (db: unknown, r2: unknown, path: string, headers: Record<string, string> = auth) =>
  app.fetch(new Request(`https://admin.example.test${path}`, { headers }), { DB: db, RECEIPTS: r2, ADMIN_EMAIL: "admin@example.test", DEPLOYMENT_STATE: "LOCAL" } as never);

describe("Task113 Admin label preview", () => {
  it.each(["en", "ur"] as const)("%s: serves the stored PNG for an allocated, unbooked order, privately, with the right barcode", async (locale) => {
    await prepareLabelRenderer(wasm);
    const rendered = await renderCustomerLabelPng({ ...base, locale, collectPkr: locale === "en" ? 675 : null }, { pixels: true });
    const digest = sha(rendered.png), { sqlite, db } = database(), { store, bucket: r2 } = bucket();
    seed(sqlite, "o-1", "VPL26120001", digest);
    store.set(`labels/o-1/VPL26120001-${digest}.png`, rendered.png);
    const view = await call(db, r2, "/api/orders/o-1/label-png");
    expect(view.status).toBe(200);
    expect(view.headers.get("content-type")).toBe("image/png");
    expect(view.headers.get("cache-control")).toBe("private, no-store");
    expect(view.headers.get("x-content-type-options")).toBe("nosniff");
    expect(view.headers.get("content-disposition")).toContain("inline");
    expect(view.headers.get("x-label-article")).toBe("VPL26120001");
    const bytes = new Uint8Array(await view.arrayBuffer());
    expect(sha(bytes)).toBe(digest);
    expect(Buffer.from(bytes).equals(Buffer.from(rendered.png))).toBe(true);
    const raw = await sharp(Buffer.from(bytes)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const dark = (x: number, y: number) => raw.data[(y * raw.info.width + x) * 4]! < 128;
    expect(readBarcode(dark, raw.info.width, raw.info.height)).toBe("VPL26120001");
    const download = await call(db, r2, "/api/orders/o-1/label-png?download=1");
    expect(download.headers.get("content-disposition")).toMatch(/^attachment; filename="GFS-Label-VPL26120001-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png"$/);
    // Booking and shipment eligibility are unchanged: the unbooked order is still not shippable.
    const shipment = await call(db, r2, "/api/orders/o-1/customer-label");
    expect(shipment.status).toBeGreaterThanOrEqual(400);
    expect(await shipment.text()).not.toContain("<svg");
  });

  it("is bound to the order: another order's label is never returned", async () => {
    await prepareLabelRenderer(wasm);
    const rendered = await renderCustomerLabelPng(base), digest = sha(rendered.png), { sqlite, db } = database(), { store, bucket: r2 } = bucket();
    seed(sqlite, "o-a", "VPL26120001", digest);
    sqlite.prepare("INSERT INTO orders(id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES('o-b','FS-o-b','c','SYNTHETIC',1,0,250,250,'COD_PENDING','COD_PENDING','2026-12-11T13:00:00.000Z','2026-12-11T13:00:00.000Z')").run();
    store.set(`labels/o-a/VPL26120001-${digest}.png`, rendered.png);
    expect((await call(db, r2, "/api/orders/o-b/label-png")).status).toBe(404);
    expect(((await (await call(db, r2, "/api/orders/o-b/label-png")).json()) as { error: string }).error).toBe("LABEL_NOT_GENERATED");
    expect((await call(db, r2, "/api/orders/o-missing/label-png")).status).toBe(404);
    expect((await call(db, r2, "/api/orders/..%2Fo-a/label-png")).status).toBeGreaterThanOrEqual(400);
  });

  it("fails closed: no auth, missing image, wrong digest, non-PNG, article changed, wrong mime", async () => {
    await prepareLabelRenderer(wasm);
    const rendered = await renderCustomerLabelPng(base), digest = sha(rendered.png);
    const { sqlite, db } = database(), { store, bucket: r2 } = bucket();
    seed(sqlite, "o-1", "VPL26120001", digest);
    expect((await call(db, r2, "/api/orders/o-1/label-png", {})).status).toBeGreaterThanOrEqual(400);
    expect(((await (await call(db, r2, "/api/orders/o-1/label-png")).json()) as { error: string }).error).toBe("LABEL_IMAGE_MISSING");
    store.set(`labels/o-1/VPL26120001-${digest}.png`, new Uint8Array([...rendered.png.slice(0, 40), 1, 2, 3]));
    expect(((await (await call(db, r2, "/api/orders/o-1/label-png")).json()) as { error: string }).error).toBe("LABEL_DIGEST_MISMATCH");
    store.set(`labels/o-1/VPL26120001-${digest}.png`, new Uint8Array(64));
    expect(((await (await call(db, r2, "/api/orders/o-1/label-png")).json()) as { error: string }).error).toBe("LABEL_NOT_PNG");
    store.set(`labels/o-1/VPL26120001-${digest}.png`, rendered.png);
    sqlite.exec("DROP TRIGGER IF EXISTS tracking_references_immutable_update");
    sqlite.prepare("UPDATE tracking_references SET sequence=2,reference='GFS-VPL-2612-0002' WHERE order_id='o-1'").run();
    expect(((await (await call(db, r2, "/api/orders/o-1/label-png")).json()) as { error: string }).error).toBe("LABEL_ARTICLE_MISMATCH");
    const noMime = database(); seed(noMime.sqlite, "o-2", "VPL26120002", digest, "image/jpeg");
    expect(((await (await call(noMime.db, r2, "/api/orders/o-2/label-png")).json()) as { error: string }).error).toBe("LABEL_NOT_GENERATED");
  });
});
