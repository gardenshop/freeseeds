// GFS-COD-SYNC-001. The daily synchronisation of received COD money from the owner's dispatch workbook.
// Signed requests only. Matching and settlement happen here, on the server; settlement uses the same immutable
// ledger and guards as GFS-HISTORICAL-RCV-SETTLEMENT-001. No name, phone or address is stored by this module.
import type { Context, Hono } from "hono";
import { PUBLIC_ARTICLE_SQL } from "../../../packages/core/src/tracking-allocation";
import { commissionFor, planSettlement, settlementSql, snapshotSql, grossCodPkr } from "../../../scripts/historical-rcv-settlement.mjs";

export const COD_SYNC_PATH = "/api/cod-sync/v1";
export const COD_SYNC_MAX_RECORDS = 50;
const SIGNATURE_WINDOW_MS = 5 * 60 * 1000;

export type CodSyncRecord = {
  tracking: string; fingerprint: string; net: number | null; returned: boolean; conflict: string | null;
  dispatchDate: string; receiptDate: string | null; sheet: string; row: number;
  contact: string; name: string; address: string;
};

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
export const sha256Hex = async (value: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

export async function signCodSync(secret: string, timestamp: string, nonce: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}\n${nonce}\n${await sha256Hex(body)}`)));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let index = 0; index < a.length; index += 1) different |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return different === 0;
}

const DAY = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function parseRecord(value: unknown): CodSyncRecord | undefined {
  const r = value as Partial<CodSyncRecord> | null;
  const text = (item: unknown, max: number) => typeof item === "string" && item.length <= max;
  if (!r || !/^[A-Z]{3}\d{8,9}$/.test(String(r.tracking)) || !/^[a-f0-9]{64}$/.test(String(r.fingerprint))) return undefined;
  if (!(r.net === null || (Number.isSafeInteger(r.net) && Number(r.net) > 0 && Number(r.net) <= 100000))) return undefined;
  if (typeof r.returned !== "boolean" || !(r.conflict === null || /^[A-Z_]{3,40}$/.test(String(r.conflict)))) return undefined;
  if (!DAY.test(String(r.dispatchDate)) || !(r.receiptDate === null || DAY.test(String(r.receiptDate)))) return undefined;
  if (!/^[A-Za-z0-9 ._-]{1,40}$/.test(String(r.sheet)) || !Number.isSafeInteger(r.row) || Number(r.row) < 2) return undefined;
  if (!text(r.contact, 40) || !text(r.name, 200) || !text(r.address, 500)) return undefined;
  return r as CodSyncRecord;
}

const COMMON = new Set(["the", "street", "near", "house", "road", "muhammad", "mohammad", "pakistan", "district", "tehsil"]);
const words = (value: unknown) => new Set(String(value ?? "").toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2 && !COMMON.has(word)));
function overlap(a: unknown, b: unknown): number {
  const x = words(a), y = words(b);
  let shared = 0;
  for (const word of x) if (y.has(word)) shared += 1;
  return x.size && y.size ? shared / Math.min(x.size, y.size) : 0;
}

type Candidate = { id: string; order_number: string; state: string; created_at: string; total_payable: number; cod_total: number | null; full_name: string | null; delivery_address: string | null; city: string | null };
const CANDIDATE_SELECT = `SELECT o.id,o.order_number,o.state,o.created_at,o.total_payable,d.quoted_total_pkr AS cod_total,c.full_name,c.delivery_address,c.city
  FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN cod_order_details d ON d.order_id=o.id WHERE o.test_order=0`;
const CLOSED = ["CANCELLED", "EXPIRED", "PAYMENT_REJECTED"];

/** One Free Seeds order for one parcel, or the reason there is none. A phone number alone is never enough. */
export async function matchOrder(db: D1Database, record: CodSyncRecord): Promise<{ orderNumber: string; matchClass: string } | { reason: string; orderId?: string; orderNumber?: string }> {
  const bound = await db.prepare(`${CANDIDATE_SELECT} AND o.id IN (SELECT t.order_id FROM tracking_references t WHERE ${PUBLIC_ARTICLE_SQL("t")}=?1 OR t.reference=?1
    UNION SELECT s.order_id FROM postal_shipments s WHERE s.tracking_number=?1)`).bind(record.tracking).all<Candidate>();
  if (bound.results?.length === 1) return { orderNumber: bound.results[0]!.order_number, matchClass: "EXACT_UNIQUE" };
  if ((bound.results?.length ?? 0) > 1) return { reason: "MULTIPLE_ORDERS" };
  const digits = record.contact.replace(/\D/g, "").slice(-10);
  if (!/^3\d{9}$/.test(digits)) return { reason: "NO_USABLE_CONTACT" };
  const forms = [`0${digits}`, `92${digits}`, `+92${digits}`, digits];
  const list = forms.map((_, index) => `?${index + 1}`).join(",");
  const found = await db.prepare(`${CANDIDATE_SELECT} AND (c.normalized_phone IN (${list}) OR c.contact_number IN (${list}) OR c.wa_id IN (${list})) LIMIT 50`).bind(...forms).all<Candidate>();
  const dated = (found.results ?? []).filter((o) => new Date(Date.parse(o.created_at) + 5 * 3_600_000).toISOString().slice(0, 10) <= record.dispatchDate);
  if (!dated.length) return { reason: "UNMATCHED" };
  let pool = dated.filter((o) => !CLOSED.includes(o.state));
  if (pool.some((o) => o.state !== "PAID")) pool = pool.filter((o) => o.state !== "PAID");
  const scored = pool.map((o) => ({ o, name: overlap(o.full_name, record.name), address: overlap(`${o.delivery_address} ${o.city}`, record.address) }));
  const known = scored.filter((item) => item.name >= 0.5 || item.address >= 0.5);
  if (!known.length) return { reason: "PHONE_ONLY" };
  const gross = Number(record.net) + Number(commissionFor(Number(record.net)) ?? 0);
  const fitting = known.filter(({ o }) => gross === grossCodPkr(o));
  // One corroborated order with another amount: named, so the owner can accept or refuse the difference.
  if (!fitting.length) return { reason: "AMOUNT_INCONSISTENT", ...(known.length === 1 ? { orderId: known[0]!.o.id, orderNumber: known[0]!.o.order_number } : {}) };
  if (fitting.length > 1) return { reason: "MULTIPLE_ORDERS" };
  const best = fitting[0]!;
  return { orderNumber: best.o.order_number, matchClass: best.name >= 0.5 && best.address >= 0.5 ? "EXACT_UNIQUE" : "CORROBORATED_UNIQUE" };
}

type Outcome = { tracking: string; decision: string; final: boolean; orderId?: string; net: number; gross: number };
/** Decisions that may change by themselves or once the owner fixes data, so the client sends the record again. */
const RETRY_LATER = new Set(["PAYMENT_DATE_IN_FUTURE"]);

async function settleRecord(db: D1Database, record: CodSyncRecord, workbookSha256: string, now: Date): Promise<Outcome> {
  const stop = (decision: string, orderId?: string): Outcome => ({ tracking: record.tracking, decision, final: !RETRY_LATER.has(decision), net: record.net ?? 0, gross: 0, ...(orderId ? { orderId } : {}) });
  const ledger = await db.prepare("SELECT order_id,net_received_pkr,gross_pkr,payment_date_basis,dispatch_date FROM historical_rcv_settlements WHERE tracking_number=?").bind(record.tracking).first<{ order_id: string; net_received_pkr: number; gross_pkr: number; payment_date_basis: string; dispatch_date: string }>();
  if (ledger) {
    // A settlement is never reversed automatically; a later change is for the owner to review.
    if (record.returned) return stop("RETURNED_AFTER_SETTLEMENT", ledger.order_id);
    if (record.net === null) return stop("RCV_REMOVED_AFTER_SETTLEMENT", ledger.order_id);
    if (record.net !== Number(ledger.net_received_pkr) || record.conflict) return stop("AMOUNT_CHANGED_AFTER_SETTLEMENT", ledger.order_id);
    // The owner's actual receipt date replaces an estimate. The order is touched so the conversion sender looks at it again.
    let decision = "ALREADY_SETTLED";
    const today = new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
    if (ledger.payment_date_basis === "ESTIMATED" && record.receiptDate && record.receiptDate >= ledger.dispatch_date && record.receiptDate <= today) {
      const written = await db.batch([
        db.prepare("INSERT OR IGNORE INTO historical_rcv_receipt_dates(order_id,receipt_date,source_sheet,source_row,workbook_sha256,recorded_at) VALUES(?,?,?,?,?,?)")
          .bind(ledger.order_id, record.receiptDate, record.sheet, record.row, workbookSha256, now.toISOString()),
        db.prepare("UPDATE orders SET updated_at=? WHERE id=? AND changes()=1").bind(now.toISOString(), ledger.order_id),
      ]);
      if (Number(written[0]?.meta?.changes ?? 0) > 0) decision = "RECEIPT_DATE_RECORDED";
    }
    return { tracking: record.tracking, decision, final: true, orderId: ledger.order_id, net: record.net, gross: Number(ledger.gross_pkr) };
  }
  if (record.conflict) return stop(`CONFLICT_${record.conflict}`);
  if (record.returned) return stop("RETURNED");
  if (record.net === null) return stop("RCV_REMOVED");
  if (record.receiptDate && record.receiptDate < record.dispatchDate) return stop("RECEIPT_BEFORE_DISPATCH");
  let match = await matchOrder(db, record);
  // The owner's acceptance counts only for this parcel, this order and this exact net amount.
  const accepted = await db.prepare("SELECT a.collected_gross_pkr AS gross,o.order_number,o.id FROM cod_collection_adjustments a JOIN orders o ON o.id=a.order_id WHERE a.tracking_number=? AND a.net_received_pkr=?").bind(record.tracking, record.net).first<{ gross: number; order_number: string; id: string }>();
  if ("reason" in match && accepted && match.reason === "AMOUNT_INCONSISTENT" && match.orderId === accepted.id) match = { orderNumber: accepted.order_number, matchClass: "CORROBORATED_UNIQUE" };
  if ("reason" in match) return stop(match.reason, match.orderId);
  const order = await db.prepare(snapshotSql([match.orderNumber])).first<Record<string, unknown>>() ?? undefined;
  const item = { orderNumber: match.orderNumber, tracking: record.tracking, net: record.net, dispatchDate: record.dispatchDate, receiptDate: record.receiptDate ?? undefined,
    // The workbook version is part of the source position, so inserted rows cannot collide with earlier ones.
    sheet: `${record.sheet} @${workbookSha256.slice(0, 12)}`, row: record.row, matchClass: match.matchClass, acceptedGross: accepted && accepted.order_number === match.orderNumber ? Number(accepted.gross) : undefined };
  const today = new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
  const plan = planSettlement(item, order, today);
  // This parcel has no settlement of its own, so money for a settled order is a second payment. It stays visible.
  if (plan.decision === "ALREADY_SETTLED") return stop("SECOND_PAYMENT_SAME_ORDER", order?.order_id as string | undefined);
  if (plan.decision !== "SETTLE" || !order) return stop(plan.decision, order?.order_id as string | undefined);
  // The ledger guard compares against the UTC date, a day behind Pakistan until 05:00. Such a parcel waits for the next run.
  if (plan.paymentDate! > now.toISOString().slice(0, 10)) return stop("PAYMENT_DATE_IN_FUTURE", order.order_id as string);
  const batchId = `sync-${record.fingerprint.slice(0, 24)}`;
  const statements = settlementSql(item, order, plan, { batchId, operator: "cod-sync", now: now.toISOString(), sourceSha256: workbookSha256, reason: "Owner-confirmed COD received, from the daily workbook synchronisation (GFS-COD-SYNC-001)" });
  try {
    await db.batch(statements.map((sql) => db.prepare(sql)));
  } catch {
    return stop("SETTLEMENT_REFUSED_BY_GUARD", order.order_id as string);
  }
  return { tracking: record.tracking, decision: "SETTLED", final: true, orderId: order.order_id as string, net: record.net, gross: plan.gross! };
}

async function remember(db: D1Database, record: CodSyncRecord, outcome: Outcome, workbookSha256: string, at: string) {
  await db.prepare(`INSERT INTO cod_sync_records(tracking_number,fingerprint,decision,order_id,net_pkr,gross_pkr,source_sheet,source_row,dispatch_date,receipt_date,workbook_sha256,first_detected_at,synced_at,attempts,retry_requested)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,0)
    ON CONFLICT(tracking_number) DO UPDATE SET fingerprint=excluded.fingerprint,order_id=COALESCE(excluded.order_id,order_id),net_pkr=excluded.net_pkr,
      decision=CASE WHEN decision IN ('SETTLED','RECEIPT_DATE_RECORDED') AND excluded.decision='ALREADY_SETTLED' THEN decision ELSE excluded.decision END,
      gross_pkr=CASE WHEN excluded.gross_pkr>0 THEN excluded.gross_pkr ELSE gross_pkr END,source_sheet=excluded.source_sheet,source_row=excluded.source_row,
      dispatch_date=excluded.dispatch_date,receipt_date=excluded.receipt_date,workbook_sha256=excluded.workbook_sha256,synced_at=excluded.synced_at,attempts=attempts+1,retry_requested=0`)
    .bind(record.tracking, record.fingerprint, outcome.decision, outcome.orderId ?? null, outcome.net, outcome.gross, record.sheet, record.row, record.dispatchDate, record.receiptDate, workbookSha256, at, at).run();
}

type SyncEnv = { Bindings: { DB?: D1Database; COD_SYNC_SECRET?: string } };

export function registerCodSyncRoute<E extends SyncEnv>(app: Hono<E>): void {
  app.post(COD_SYNC_PATH, async (c: Context<E>) => {
    const { DB: db, COD_SYNC_SECRET: secret } = c.env;
    if (!db || !secret || secret.length < 32) return c.json({ error: "COD_SYNC_NOT_CONFIGURED" }, 503);
    const timestamp = c.req.header("x-gfs-timestamp") ?? "", nonce = c.req.header("x-gfs-nonce") ?? "", signature = c.req.header("x-gfs-signature") ?? "";
    const raw = await c.req.text();
    const now = new Date();
    if (raw.length > 200_000 || !/^[a-f0-9]{32}$/.test(nonce) || !(Math.abs(now.getTime() - Number(timestamp)) <= SIGNATURE_WINDOW_MS)
      || !sameText(await signCodSync(secret, timestamp, nonce, raw), signature)) return c.json({ error: "UNAUTHORIZED" }, 401);
    if (!await db.prepare("SELECT 1 AS yes FROM cod_schema_migrations WHERE version='0074'").first()) return c.json({ error: "COD_SYNC_NOT_CONFIGURED" }, 503);
    const used = await db.prepare("INSERT OR IGNORE INTO cod_sync_nonces(nonce,used_at) VALUES(?,?)").bind(nonce, now.toISOString()).run();
    if (!used.meta.changes) return c.json({ error: "REPLAY_REJECTED" }, 409);
    let body: { workbookSha256?: unknown; records?: unknown; failed?: unknown; problem?: { code?: unknown; at?: unknown }; summary?: { parcels?: unknown; unchanged?: unknown; duplicates?: unknown } };
    try { body = JSON.parse(raw); } catch { return c.json({ error: "BODY_INVALID" }, 400); }
    const workbook = String(body.workbookSha256 ?? "");
    const records = Array.isArray(body.records) && body.records.length <= COD_SYNC_MAX_RECORDS ? body.records.map(parseRecord) : undefined;
    if (!/^[a-f0-9]{64}$/.test(workbook) || !records || records.some((record) => !record)) return c.json({ error: "BODY_INVALID" }, 400);
    // A run that could not do its work reports why. It is not counted as a successful check.
    const problem = body.problem;
    if (problem && /^[A-Z0-9_]{3,60}$/.test(String(problem.code)) && !Number.isNaN(Date.parse(String(problem.at)))) {
      await db.prepare("INSERT INTO configuration(key,value,environment,updated_at) VALUES('cod_sync.problem',?,'production',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
        .bind(JSON.stringify({ code: String(problem.code), at: new Date(String(problem.at)).toISOString() }), now.toISOString()).run();
    }
    if (body.failed === true) return c.json({ ok: true, results: [], settled: 0, retry: [] });
    const results: Outcome[] = [];
    for (const record of records as CodSyncRecord[]) {
      const outcome = await settleRecord(db, record, workbook, now);
      await remember(db, record, outcome, workbook, now.toISOString());
      results.push(outcome);
    }
    const settled = results.filter((item) => item.decision === "SETTLED");
    const count = (value: unknown) => (Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0);
    await db.batch([
      db.prepare("INSERT INTO cod_sync_runs(id,ran_at,workbook_sha256,parcels,unchanged,duplicates,records,settled,settled_net_pkr,exceptions) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .bind(nonce, now.toISOString(), workbook, count(body.summary?.parcels), count(body.summary?.unchanged), count(body.summary?.duplicates), results.length, settled.length,
          settled.reduce((sum, item) => sum + item.net, 0), results.filter((item) => !["SETTLED", "ALREADY_SETTLED", "RECEIPT_DATE_RECORDED"].includes(item.decision)).length),
      db.prepare("DELETE FROM cod_sync_nonces WHERE used_at<?").bind(new Date(now.getTime() - 24 * 3_600_000).toISOString()),
    ]);
    const retry = await db.prepare("SELECT tracking_number FROM cod_sync_records WHERE retry_requested=1 LIMIT ?").bind(COD_SYNC_MAX_RECORDS).all<{ tracking_number: string }>();
    return c.json({
      ok: true,
      results: results.map(({ tracking, decision, final }) => ({ tracking, decision, final })),
      settled: settled.length,
      retry: (retry.results ?? []).map((row) => row.tracking_number),
    });
  });
}
