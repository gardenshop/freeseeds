// GFS-FLOW-002: the one audited switch between price schedules. It changes the fertilizer price and the COD fee together,
// in one batch, and records when, so every later order (and only later orders) is priced on the new schedule.
import type { Context, Hono } from "hono";
import { PRICE_SCHEDULES, type PriceScheduleVersion } from "@gfs/core";

type Bindings = { DB?: D1Database; ADMIN_EMAIL?: string };
type CodRow = { enabled: number; fee_pkr: number; revision: string; collection_policy_hash: string | null; remittance_policy_hash: string | null };

async function current(db: D1Database) {
  const cod = await db.prepare("SELECT enabled,fee_pkr,revision,collection_policy_hash,remittance_policy_hash FROM cod_configuration WHERE id='default'").first<CodRow>();
  const fertilizer = await db.prepare("SELECT price_pkr FROM products WHERE code='MICRO_NUTRIENTS_FERTILIZER'").first<{ price_pkr: number }>();
  const last = await db.prepare("SELECT version,activated_at,activated_by FROM price_schedules ORDER BY activated_at DESC,rowid DESC LIMIT 1").first<{ version: PriceScheduleVersion; activated_at: string; activated_by: string }>();
  return { cod, fertilizerPricePkr: fertilizer ? Number(fertilizer.price_pkr) : null, last };
}

export function registerPriceScheduleRoutes<E extends { Bindings: Bindings }>(app: Hono<E>, deps: { validCsrf: (c: Context<E>) => boolean }): void {
  app.get("/api/price-schedule", async (c) => {
    if (!c.env.DB) return c.json({ error: "PRICE_SCHEDULE_UNAVAILABLE" }, 503);
    try {
      const state = await current(c.env.DB);
      return c.json({ version: state.last?.version ?? "V1", activatedAt: state.last?.activated_at ?? null, codFeePkr: state.cod ? Number(state.cod.fee_pkr) : null, fertilizerPricePkr: state.fertilizerPricePkr, schedules: PRICE_SCHEDULES, revision: state.cod?.revision ?? null });
    } catch {
      return c.json({ error: "PRICE_SCHEDULE_MIGRATION_REQUIRED" }, 503);
    }
  });

  app.post("/api/price-schedule", async (c) => {
    if (!deps.validCsrf(c as Context<E>)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!c.env.DB || !c.env.ADMIN_EMAIL) return c.json({ error: "PRICE_SCHEDULE_UNAVAILABLE" }, 503);
    const body = await c.req.json().catch(() => ({})) as { version?: unknown; confirmation?: unknown; expectedRevision?: unknown };
    if (body.version !== "V1" && body.version !== "V2") return c.json({ error: "PRICE_SCHEDULE_INVALID" }, 400);
    const schedule = PRICE_SCHEDULES[body.version];
    if (body.confirmation !== `ACTIVATE ${body.version}`) return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
    const db = c.env.DB;
    let state: Awaited<ReturnType<typeof current>>;
    try { state = await current(db); } catch { return c.json({ error: "PRICE_SCHEDULE_MIGRATION_REQUIRED" }, 503); }
    if (!state.cod || state.fertilizerPricePkr === null) return c.json({ error: "PRICE_SCHEDULE_CONFIGURATION_MISSING" }, 503);
    if (body.expectedRevision !== state.cod.revision) return c.json({ error: "PRICE_SCHEDULE_CONFLICT" }, 409);
    if (Number(state.cod.fee_pkr) === schedule.codFeePkr && state.fertilizerPricePkr === schedule.fertilizerPricePkr) return c.json({ ok: true, version: body.version, unchanged: true });
    const now = new Date().toISOString(), revision = crypto.randomUUID(), actor = c.env.ADMIN_EMAIL;
    const enabled = Number(state.cod.enabled) === 1;
    // Every later write is gated on the compare-and-swap of the COD revision, so the two prices move together or not at all.
    const won = "EXISTS(SELECT 1 FROM cod_configuration WHERE id='default' AND revision=?)";
    // The Flow's two extra offers exist from the first V2 activation; nothing else refers to them.
    const offer = (id: string, code: string, name: string, price: number, packs: number) => db.prepare(`INSERT OR IGNORE INTO products(id,code,name,price_pkr,enabled,pack_quantity,created_at,updated_at) SELECT ?,?,?,?,1,?,?,? WHERE ${won}`).bind(id, code, name, price, packs, now, now, revision);
    const results = await db.batch([
      db.prepare("UPDATE cod_configuration SET fee_pkr=?,updated_by=?,updated_at=?,revision=? WHERE id='default' AND revision=?").bind(schedule.codFeePkr, actor, now, revision, state.cod.revision),
      db.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'COD_CONFIGURATION_UPDATED','ADMIN',?,'COD_CONFIGURATION','default',?,?,? WHERE ${won}`)
        .bind(revision, actor, crypto.randomUUID(), JSON.stringify({ enabled, feePkr: schedule.codFeePkr, collectionPolicyHash: state.cod.collection_policy_hash, remittancePolicyHash: state.cod.remittance_policy_hash }), now, revision),
      db.prepare(`UPDATE products SET price_pkr=?,updated_at=? WHERE code='MICRO_NUTRIENTS_FERTILIZER' AND ${won}`).bind(schedule.fertilizerPricePkr, now, revision),
      db.prepare(`UPDATE products SET fertilizer_price_pkr=?,updated_at=? WHERE fertilizer_price_pkr IS NOT NULL AND ${won}`).bind(schedule.fertilizerPricePkr, now, revision),
      db.prepare(`INSERT INTO price_schedules(id,version,cod_fee_pkr,fertilizer_price_pkr,activated_at,activated_by) SELECT ?,?,?,?,?,? WHERE ${won}`).bind(revision, body.version, schedule.codFeePkr, schedule.fertilizerPricePkr, now, actor, revision),
      db.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) SELECT ?,'PRICE_SCHEDULE_ACTIVATED','ADMIN',?,'PRICE_SCHEDULE',?,?,?,? WHERE ${won}`)
        .bind(crypto.randomUUID(), actor, revision, crypto.randomUUID(), JSON.stringify({ version: body.version, codFeePkr: schedule.codFeePkr, fertilizerPricePkr: schedule.fertilizerPricePkr, previousCodFeePkr: Number(state.cod.fee_pkr), previousFertilizerPricePkr: state.fertilizerPricePkr }), now, revision),
      offer("product-flower-5", "FREE_5_PACK_FLOWER_SEEDS", "5 Flower Seed Packs", 0, 5),
      offer("product-mixed-10", "MIXED_10_PACK_SEEDS", "10 Mixed Seed Packs (5 Vegetable + 5 Flower)", 250, 10)
    ]);
    if (Number(results[0]?.meta?.changes ?? 0) < 1) return c.json({ error: "PRICE_SCHEDULE_CONFLICT" }, 409);
    return c.json({ ok: true, version: body.version, activatedAt: now, codFeePkr: schedule.codFeePkr, fertilizerPricePkr: schedule.fertilizerPricePkr });
  });
}
