import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it , vi } from "vitest";
import { Hono } from "hono";
import { COD_SYNC_PATH, registerCodSyncRoute } from "../apps/api/src/cod-sync";
import { codSyncStatus, registerCodSyncAdminRoutes } from "../apps/admin/src/cod-sync";
import { loadCapiOrders, planCapiEvents, sendCapiEvents, type CapiDb } from "../packages/core/src/capi-bm";
// @ts-expect-error plain script without type declarations
import { EXIT, runSync, signedRequest, caughtUp, catchUp } from "../tools/cod-sync/sync.mjs";

const SECRET = "synthetic-cod-sync-secret-0123456789abcdef";
const URL_ = `https://synthetic.example${COD_SYNC_PATH}`;
let sqlite: DatabaseSync;
let root: string;
let workbook: string;
let sheets: Array<{ name: string; rows: Array<{ number: number; cells: unknown[] }> }>;

function d1(): D1Database {
  const statement = (sql: string, args: SQLInputValue[]) => ({
    bind: (...values: SQLInputValue[]) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
    exec: () => sqlite.prepare(sql).run(...args),
  });
  return {
    prepare: (sql: string) => statement(sql, []),
    batch: async (list: Array<{ exec: () => { changes: number | bigint } }>) => {
      sqlite.exec("BEGIN");
      try { const out = list.map((item) => ({ meta: { changes: Number(item.exec().changes) } })); sqlite.exec("COMMIT"); return out; }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  } as unknown as D1Database;
}

const app = new Hono<{ Bindings: { DB: D1Database; COD_SYNC_SECRET: string } }>();
registerCodSyncRoute(app);
const env = () => ({ DB: d1(), COD_SYNC_SECRET: SECRET });
const transport = async (url: string, init: RequestInit) => app.request(url, init, env());

const HEADER = ["S.No", "Date", "Consignee Name", "Address", "Contact #", "VPL/RL Bar Code", "Weight ", "Amount", "RCV", "MO", "RTN", "Product Details"];
type Line = { tracking?: string; phone?: string; rcv?: unknown; rtn?: unknown; date?: string; name?: string; address?: string };
const line = (n: number, patch: Line = {}) => ({ number: n + 4, cells: [n, patch.date ?? "11-11-2026", patch.name ?? "Synthetic Gardener", patch.address ?? "Orchard Lane Lakeview", patch.phone ?? "03001234501", patch.tracking ?? "VPL26110001", 1, 35, patch.rcv ?? null, null, patch.rtn ?? null, "Seeds"] });
const book = (...lines: ReturnType<typeof line>[]) => [{ name: "11-11-26", rows: [{ number: 4, cells: HEADER }, ...lines] }];

function seed(id: string, options: { phone?: string; state?: string; name?: string } = {}) {
  const at = "2026-11-10T10:00:00.000Z", phone = options.phone ?? "03001234501";
  sqlite.prepare("INSERT OR IGNORE INTO customers (id,wa_id,full_name,delivery_address,nearby_place,city,contact_number,normalized_phone,normalized_address_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(`c-${phone}`, `92${phone.slice(1)}`, options.name ?? "Synthetic Gardener", "Orchard Lane", "Park", "Lakeview", phone, phone, `h-${phone}`, at, at);
  const state = options.state ?? "COD_PENDING";
  sqlite.prepare("INSERT INTO orders (id,order_number,customer_id,offer_code,pack_quantity,seed_price,delivery_fee,total_payable,state,payment_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(`o-${id}`, `SIM-${id}`, `c-${phone}`, "SYNTHETIC", 1, 0, 250, 250, state, "COD_PENDING", at, at);
  sqlite.prepare("INSERT INTO payments (id,order_id,expected_amount,review_state,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(`p-${id}`, `o-${id}`, 250, "PENDING", at, at);
  sqlite.prepare("INSERT INTO cod_order_details(order_id,base_amount_pkr,cod_fee_pkr,quoted_total_pkr,test_hold,status,created_at,updated_at) VALUES(?,250,125,375,0,'COD_PENDING',?,?)").run(`o-${id}`, at, at);
}

/** The workbook file on disk only needs to change when the sheet content does. */
const save = (next: typeof sheets) => { sheets = next; writeFileSync(workbook, JSON.stringify(next)); };
const run = (extra: Record<string, unknown> = {}) => runSync({ root, secret: SECRET, read: async () => sheets, transport, ...extra });
const settledCount = () => (sqlite.prepare("SELECT COUNT(*) AS n FROM historical_rcv_settlements").get() as { n: number }).n;
const decision = (tracking = "VPL26110001") => (sqlite.prepare("SELECT decision FROM cod_sync_records WHERE tracking_number=?").get(tracking) as { decision: string } | undefined)?.decision;
async function baseline(...lines: ReturnType<typeof line>[]) { save(book(...lines)); expect((await run({ baseline: true })).code).toBe(EXIT.OK); }

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  root = mkdtempSync(join(tmpdir(), "gfs-cod-sync-"));
  workbook = join(root, "dispatch.json");
  mkdirSync(join(root, "config"));
  writeFileSync(join(root, "config", "config.json"), JSON.stringify({ workbook, endpoint: URL_ }));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("daily COD synchronisation", () => {
  it("writes nothing for an unchanged or merely reformatted workbook", async () => {
    seed("1");
    await baseline(line(1));
    expect((await run()).summary).toMatchObject({ uploaded: 0, settled: 0 });
    save([{ name: "11-11-26", rows: [...book(line(1))[0]!.rows, { number: 40, cells: [] }] }]);
    expect((await run()).summary).toMatchObject({ uploaded: 0 });
    expect(settledCount()).toBe(0);
    expect((await codSyncStatus(d1())).scheduler.health).toBe("OK");
  });

  it("settles one new received amount once, however often it runs", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1, { rcv: 300 })));
    expect((await run()).summary).toMatchObject({ uploaded: 1, settled: 1 });
    expect((await run()).summary).toMatchObject({ uploaded: 0, settled: 0 });
    expect(settledCount()).toBe(1);
    expect(sqlite.prepare("SELECT state,payment_status FROM orders WHERE id='o-1'").get()).toMatchObject({ state: "PAID", payment_status: "PAID" });
    expect(sqlite.prepare("SELECT payment_date,payment_date_basis FROM historical_rcv_settlements").get()).toMatchObject({ payment_date: "2026-11-14", payment_date_basis: "ESTIMATED" });
    expect(JSON.stringify(sqlite.prepare("SELECT * FROM cod_sync_records").all())).not.toContain("Synthetic Gardener");
    expect(readFileSync(join(root, "state", "state.json"), "utf8")).not.toMatch(/Gardener|03001234501/);
  });

  it("never sends what was already there at the baseline", async () => {
    seed("1");
    await baseline(line(1, { rcv: 300 }));
    save(book(line(1, { rcv: 300 }), line(2, { tracking: "VPL26110002" })));
    expect((await run()).summary).toMatchObject({ uploaded: 0 });
    expect(settledCount()).toBe(0);
  });

  it("reports a changed, removed or returned amount and never reverses", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1, { rcv: 300 }))); await run();
    save(book(line(1, { rcv: 350 }))); await run();
    expect(decision()).toBe("AMOUNT_CHANGED_AFTER_SETTLEMENT");
    save(book(line(1))); await run();
    expect(decision()).toBe("RCV_REMOVED_AFTER_SETTLEMENT");
    save(book(line(1, { rcv: 300, rtn: "R" }))); await run();
    expect(decision()).toBe("RETURNED_AFTER_SETTLEMENT");
    expect(settledCount()).toBe(1);
    expect(sqlite.prepare("SELECT state FROM orders WHERE id='o-1'").get()).toMatchObject({ state: "PAID" });
  });

  it("counts a re-sent parcel once and holds conflicting or returned ones", async () => {
    seed("1"); seed("2", { phone: "03001234502" });
    await baseline(line(1), line(2, { tracking: "VPL26110002", phone: "03001234502" }));
    save(book(line(1, { rtn: "R" }), line(2, { date: "13-11-2026", rcv: 300 }), line(3, { tracking: "VPL26110002", phone: "03001234502", rtn: "R" })));
    expect((await run()).summary).toMatchObject({ settled: 1, duplicates: 1 });
    expect((await run()).summary).toMatchObject({ uploaded: 0, duplicates: 1 });
    expect(settledCount()).toBe(1);
  });

  it("settles a repeat customer's open order, one per parcel", async () => {
    seed("1", { state: "COD_PENDING" });
    await baseline(line(1), line(2, { tracking: "VPL26110002" }));
    save(book(line(1, { rcv: 300 }), line(2, { tracking: "VPL26110002" })));
    await run();
    seed("2");
    save(book(line(1, { rcv: 300 }), line(2, { tracking: "VPL26110002", rcv: 300 })));
    expect((await run()).summary).toMatchObject({ settled: 1 });
    expect(settledCount()).toBe(2);
  });

  it("reads a new worksheet, including a shifted layout", async () => {
    seed("1");
    await baseline(line(9, { tracking: "VPL26110009" }));
    save([...sheets, { name: "02-12-26", rows: [{ number: 4, cells: ["S.No", "Date", "Consignee Name", "Address", "VPL/RL Bar Code", "Weight ", "Amount", "RCV", "MO", "RTN", "Product Details", "Contact #"] }, { number: 5, cells: [1, "02-12-2026", "Synthetic Gardener", "Orchard Lane Lakeview", "VPL26120001", 1, 35, 300, null, null, "Seeds", "03001234501"] }] }]);
    expect((await run()).summary).toMatchObject({ settled: 1 });
  });

  it("does not settle a parcel that belongs to another project", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1), line(2, { tracking: "VPL26110777", phone: "03009999999", rcv: 300, name: "Other Project Buyer" })));
    expect((await run()).summary).toMatchObject({ settled: 0, held: 1 });
    expect(decision("VPL26110777")).toBe("UNMATCHED");
    expect(settledCount()).toBe(0);
  });

  it("handles a missing workbook, a truncated one and a run already in progress", async () => {
    seed("1");
    await baseline(line(1), line(2, { tracking: "VPL26110002" }), line(3, { tracking: "VPL26110003" }));
    save(book(line(1, { rcv: 300 })));
    expect((await run()).code).toBe(EXIT.WORKBOOK_SUSPICIOUS);
    rmSync(workbook);
    expect((await run()).code).toBe(EXIT.WORKBOOK_MISSING);
    writeFileSync(join(root, "state", "sync.lock"), "");
    expect((await run()).code).toBe(EXIT.BUSY);
    expect(settledCount()).toBe(0);
    expect(existsSync(join(root, "state", "sync.lock"))).toBe(true);
  });

  it("keeps a payment for the next run after a network failure", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1, { rcv: 300 })));
    expect((await run({ transport: async () => { throw new Error("offline"); } })).code).toBe(EXIT.SERVER_UNREACHABLE);
    expect(settledCount()).toBe(0);
    expect((await run()).summary).toMatchObject({ settled: 1 });
  });

  it("does not settle twice when the answer is lost after a successful settlement", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1, { rcv: 300 })));
    const lost = async (url: string, init: RequestInit) => { await transport(url, init); throw new Error("connection reset"); };
    expect((await run({ transport: lost })).code).toBe(EXIT.SERVER_UNREACHABLE);
    expect((await run()).summary).toMatchObject({ uploaded: 1, settled: 0, held: 0 });
    expect(settledCount()).toBe(1);
  });

  it("sends a held parcel again only when Admin asks, or when its date has arrived", async () => {
    await baseline(line(1));
    save(book(line(1, { rcv: 300 })));
    await run();
    expect(decision()).toBe("UNMATCHED");
    seed("1");
    expect((await run()).summary).toMatchObject({ uploaded: 0 });
    sqlite.exec("UPDATE cod_sync_records SET retry_requested=1");
    expect((await run()).summary).toMatchObject({ uploaded: 1, settled: 1 });
    expect(settledCount()).toBe(1);
  });

  it("rejects unsigned, wrongly signed, stale and replayed requests", async () => {
    const body = JSON.stringify({ workbookSha256: "a".repeat(64), records: [] });
    expect((await app.request(URL_, { method: "POST", body }, env())).status).toBe(401);
    expect((await app.request(URL_, signedRequest("x".repeat(40), body), env())).status).toBe(401);
    expect((await app.request(URL_, signedRequest(SECRET, body, Date.now() - 3_600_000), env())).status).toBe(401);
    const request = signedRequest(SECRET, body);
    expect((await app.request(URL_, request, env())).status).toBe(200);
    expect((await app.request(URL_, request, env())).status).toBe(409);
    expect((await app.request(URL_, signedRequest(SECRET, "{}"), { DB: d1(), COD_SYNC_SECRET: "" })).status).toBe(503);
  });

  it("offers a conversion only for an actual recent receipt date, never an estimate, an expired one or an opted-out customer", async () => {
    seed("1"); seed("2", { phone: "03001234502" });
    for (const [phone, id] of [["03001234501", "1"], ["03001234502", "2"]]) sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) VALUES (?,'FIRST',?,'ad',?,?)").run(`92${phone!.slice(1)}`, `clid-${id}`, `e-${id}`, "2026-11-10T09:00:00.000Z");
    const header = [...HEADER, "RCV Date"];
    const dated = (n: number, patch: Line, receipt: string | null) => ({ number: n + 4, cells: [...line(n, patch).cells, receipt] });
    // Yesterday in Pakistan is never later than today in UTC, so the result does not depend on the time of day.
    const today = pkt(1);
    const written = `${today.slice(8)}-${today.slice(5, 7)}-${today.slice(0, 4)}`;
    save([{ name: "11-11-26", rows: [{ number: 4, cells: header }, dated(1, {}, null), dated(2, { tracking: "VPL26110002", phone: "03001234502" }, null)] }]);
    await run({ baseline: true });
    save([{ name: "11-11-26", rows: [{ number: 4, cells: header }, dated(1, { rcv: 300 }, written), dated(2, { tracking: "VPL26110002", phone: "03001234502", rcv: 300 }, null)] }]);
    expect((await run()).summary).toMatchObject({ settled: 2 });
    const db = d1() as unknown as CapiDb;
    const purchases = async () => (await loadCapiOrders(db, "2026-01-01")).flatMap((row) => planCapiEvents(row)).filter((event) => event.stage === "Purchase");
    expect(await purchases()).toEqual([expect.objectContaining({ orderId: "o-1", valuePkr: 375, occurredAt: `${today}T07:00:00.000Z` })]);
    sqlite.prepare("INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES('optout','AD_OPT_OUT','CUSTOMER','AD_MEASUREMENT_OPT_OUT','923001234501','optout','{}',?)").run(new Date().toISOString());
    expect(await purchases()).toEqual([]);
  });
});

const pkt = (daysAgo: number) => new Date(Date.now() + 5 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
const written = (day: string) => `${day.slice(8)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;
const read = async (buffer: Buffer) => JSON.parse(buffer.toString("utf8"));
const click = (phone: string, id: string) => sqlite.prepare("INSERT INTO ctwa_attribution_touches (wa_id,touch_kind,ctwa_clid,source_type,inbound_event_id,received_at) VALUES (?,'FIRST',?,'ad',?,?)").run(`92${phone.slice(1)}`, `clid-${id}`, `e-${id}`, "2026-11-10T09:00:00.000Z");
/** The RCV Date column sits between other columns, not at the end. */
const DATED = [...HEADER.slice(0, 2), "RCV Date", ...HEADER.slice(2)];
const datedBook = (receipt: string | null, patch: Line = {}) => [{ name: "11-11-26", rows: [{ number: 4, cells: DATED }, { number: 5, cells: [...line(1, patch).cells.slice(0, 2), receipt, ...line(1, patch).cells.slice(2)] }] }];

describe("a payment dated today just after midnight in Pakistan", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("waits for the next run instead of being held for good", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T20:30:00.000Z"));
    seed("1");
    const header = [...HEADER, "RCV Date"];
    const sheet = (rcv: number | undefined, receipt: string | null) => [{ name: "11-11-26", rows: [{ number: 4, cells: header }, { number: 5, cells: [...line(1, rcv === undefined ? {} : { rcv }).cells, receipt] }] }];
    save(sheet(undefined, null));
    await run({ baseline: true });
    save(sheet(300, "15-12-2026"));
    expect((await run()).summary).toMatchObject({ settled: 0 });
    vi.setSystemTime(new Date("2026-12-15T00:30:00.000Z"));
    expect((await run()).summary).toMatchObject({ settled: 1 });
  });
});

describe("unattended operation", () => {
  it.runIf(process.platform === "win32")("leaves a locked workbook alone, reports it, and works on the next run", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1, { rcv: 300 })));
    const holder = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$f=[IO.File]::Open($env:GFS_LOCK,'Open','ReadWrite','None'); 'locked'; [Console]::Out.Flush(); Start-Sleep -Seconds 60"], { env: { ...process.env, GFS_LOCK: workbook } });
    try {
      await new Promise<void>((done, fail) => { holder.stdout.on("data", (chunk) => { if (String(chunk).includes("locked")) done(); }); holder.on("exit", () => fail(new Error("lock not taken"))); });
      expect((await run({ read })).code).toBe(EXIT.WORKBOOK_LOCKED);
    } finally { holder.kill(); await new Promise((done) => holder.on("close", done)); }
    expect(settledCount()).toBe(0);
    expect((await codSyncStatus(d1())).scheduler).toMatchObject({ health: "FAILING", lastProblem: { code: "WORKBOOK_LOCKED_OR_UNREADABLE" } });
    expect((await run({ read })).summary).toMatchObject({ settled: 1 });
  }, 60_000);

  it("keeps its checkpoint when the workbook is half written", async () => {
    seed("1");
    await baseline(line(1));
    const before = readFileSync(join(root, "state", "state.json"), "utf8");
    writeFileSync(workbook, JSON.stringify(book(line(1, { rcv: 300 }))).slice(0, 120));
    expect((await run({ read })).code).toBe(EXIT.WORKBOOK_LOCKED);
    expect(readFileSync(join(root, "state", "state.json"), "utf8")).toBe(before);
    expect(settledCount()).toBe(0);
  });

  it("reports a disconnected drive, and carries an unsent report to the next successful run", async () => {
    seed("1");
    await baseline(line(1));
    writeFileSync(join(root, "config", "config.json"), JSON.stringify({ workbook: "Q:\\not-connected\\dispatch.xlsx", endpoint: URL_ }));
    expect((await run({ transport: async () => { throw new Error("offline"); } })).code).toBe(EXIT.WORKBOOK_MISSING);
    expect(existsSync(join(root, "state", "problem.json"))).toBe(true);
    writeFileSync(join(root, "config", "config.json"), JSON.stringify({ workbook, endpoint: URL_ }));
    expect((await run()).code).toBe(EXIT.OK);
    expect(existsSync(join(root, "state", "problem.json"))).toBe(false);
    expect((await codSyncStatus(d1())).scheduler).toMatchObject({ health: "OK", lastProblem: { code: "WORKBOOK_MISSING" } });
  });

  it("catches up several missed days in one run, in batches", async () => {
    const lines = Array.from({ length: 45 }, (_, index) => ({ n: index + 1, tracking: `VPL2611${String(index + 1).padStart(4, "0")}`, phone: `0300123${String(index + 1).padStart(4, "0")}` }));
    for (const item of lines) seed(String(item.n), { phone: item.phone });
    await baseline(...lines.map((item) => line(item.n, item)));
    let requests = 0;
    save(book(...lines.map((item) => line(item.n, { ...item, rcv: 300 }))));
    const counted = async (url: string, init: RequestInit) => { requests += 1; return transport(url, init); };
    expect((await run({ transport: counted })).summary).toMatchObject({ uploaded: 45, settled: 45 });
    expect(requests).toBe(3);
    expect(settledCount()).toBe(45);
  });

  it("lets only one of two simultaneous runs work", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1, { rcv: 300 })));
    const slow = async (url: string, init: RequestInit) => { await new Promise((done) => setTimeout(done, 50)); return transport(url, init); };
    const codes = (await Promise.all([run({ transport: slow }), run({ transport: slow })])).map((result: { code: number }) => result.code).sort();
    expect(codes).toEqual([EXIT.OK, EXIT.BUSY]);
    expect(settledCount()).toBe(1);
  });

  it("lets an actual receipt date, added later, replace the estimate", async () => {
    seed("1"); click("03001234501", "1");
    save(datedBook(null)); await run({ baseline: true });
    save(datedBook(null, { rcv: 300 })); expect((await run()).summary).toMatchObject({ settled: 1 });
    const db = d1() as unknown as CapiDb;
    const purchases = async () => (await loadCapiOrders(db, pkt(6))).flatMap((row) => planCapiEvents(row)).filter((event) => event.stage === "Purchase");
    expect(await purchases()).toEqual([]);
    save(datedBook(written(pkt(1)), { rcv: 300 }));
    expect((await run()).summary).toMatchObject({ uploaded: 1, held: 0 });
    expect(await purchases()).toEqual([expect.objectContaining({ valuePkr: 375, occurredAt: `${pkt(1)}T07:00:00.000Z` })]);
    expect((await codSyncStatus(d1())).settlements).toEqual([expect.objectContaining({ basis: "ACTUAL", orders: 1 })]);
    expect(sqlite.prepare("SELECT payment_date_basis FROM historical_rcv_settlements").get()).toMatchObject({ payment_date_basis: "ESTIMATED" });
    expect(() => sqlite.exec("DELETE FROM historical_rcv_receipt_dates")).toThrow(/IMMUTABLE/);
    // Control for the age test below: the same settings do send a recent receipt.
    sqlite.exec("INSERT INTO configuration(key,value,environment,updated_at) VALUES('capi.delivery','ON','production','2026-12-01T00:00:00.000Z')");
    const bodies: string[] = [];
    await sendCapiEvents(db, { enabled: true, dryRun: false, token: "synthetic", datasetId: "1618774386685895", wabaId: "synthetic", startAt: "2026-11-01T00:00:00.000Z" }, new Date(), async (_url: unknown, init?: RequestInit) => { bodies.push(String(init?.body)); return new Response(JSON.stringify({ events_received: 1 })); });
    expect(bodies.join()).toContain("Purchase");
  });

  it("never sends a purchase older than the age limit", async () => {
    seed("1"); click("03001234501", "1");
    save(datedBook(null)); await run({ baseline: true });
    save(datedBook(written(pkt(10)), { rcv: 300 })); expect((await run()).summary).toMatchObject({ settled: 1 });
    sqlite.exec("INSERT INTO configuration(key,value,environment,updated_at) VALUES('capi.delivery','ON','production','2026-12-01T00:00:00.000Z')");
    let calls = 0;
    const result = await sendCapiEvents(d1() as unknown as CapiDb, { enabled: true, dryRun: false, token: "synthetic", datasetId: "1618774386685895", wabaId: "synthetic", startAt: "2026-11-01T00:00:00.000Z" }, new Date(), async () => { calls += 1; return new Response("{}"); });
    expect(result.sent).toBe(0);
    expect(calls).toBe(0);
  });

  it("shows a missed run once the expected time has passed", async () => {
    await baseline(line(1));
    sqlite.exec("INSERT INTO cod_sync_runs VALUES('r','2026-12-10T18:00:05.000Z','x',1,1,0,0,0,0,0)");
    expect((await codSyncStatus(d1(), new Date("2026-12-10T19:00:00.000Z"))).scheduler.health).toBe("OK");
    expect((await codSyncStatus(d1(), new Date("2026-12-11T19:00:00.000Z"))).scheduler.health).toBe("OK");
    expect((await codSyncStatus(d1(), new Date("2026-12-11T20:30:00.000Z"))).scheduler).toMatchObject({ health: "MISSED", nextDue: "2026-12-12T18:00:00.000Z" });
  });
});

describe("more than one parcel", () => {
  const second = { tracking: "VPL26110099" };

  it("settles one order once when only one of its two parcels carries money", async () => {
    seed("1");
    await baseline(line(1), line(2, second));
    save(book(line(1, { rcv: 300 }), line(2, second)));
    expect((await run()).summary).toMatchObject({ settled: 1, held: 0 });
    expect(settledCount()).toBe(1);
  });

  it("keeps a later payment on a second parcel visible instead of calling it settled", async () => {
    seed("1");
    await baseline(line(1), line(2, second));
    save(book(line(1, { rcv: 300 }), line(2, second)));
    await run();
    save(book(line(1, { rcv: 300 }), line(2, { ...second, rcv: 300 })));
    expect((await run()).summary).toMatchObject({ uploaded: 1, settled: 0, held: 1 });
    expect(settledCount()).toBe(1);
    expect(decision(second.tracking)).toBe("SECOND_PAYMENT_SAME_ORDER");
    const status = await codSyncStatus(d1());
    expect(status.exceptions).toEqual([expect.objectContaining({ tracking: second.tracking, netPkr: 300, expectedPkr: 300 })]);
    expect(status.settlements).toEqual([expect.objectContaining({ netPkr: 300, commissionPkr: 75, grossPkr: 375 })]);
  });

  it("settles each of a repeat customer's orders from its own parcel", async () => {
    seed("1"); seed("2");
    sqlite.exec("INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at) VALUES('o-1','VPL26110001','VPL','2611',1,'synthetic','2026-11-11'),('o-2','VPL26110099','VPL','2611',99,'synthetic','2026-11-11')");
    await baseline(line(1), line(2, second));
    save(book(line(1, { rcv: 300 }), line(2, { ...second, rcv: 300 })));
    expect((await run()).summary).toMatchObject({ settled: 2, held: 0 });
  });

  it("holds money for an order that is in payment review", async () => {
    seed("1", { state: "PAYMENT_REVIEW" });
    await baseline(line(1));
    save(book(line(1, { rcv: 300 })));
    expect((await run()).summary).toMatchObject({ settled: 0, held: 1 });
    expect(decision()).toBe("STATE_NOT_OPEN");
  });
});

describe("sign-in catch-up", () => {
  const ran = (at: string) => { mkdirSync(join(root, "state"), { recursive: true }); writeFileSync(join(root, "state", "state.json"), JSON.stringify({ lastSuccess: at })); };

  it("runs only when the latest 23:00 has no successful run yet", () => {
    expect(caughtUp(root, new Date("2026-12-14T03:00:00.000Z"))).toBe(false);
    ran("2026-12-13T18:00:05.000Z"); // 23:00 on the 13th, Pakistan time
    expect(caughtUp(root, new Date("2026-12-14T03:00:00.000Z"))).toBe(true);
    expect(caughtUp(root, new Date("2026-12-14T17:59:00.000Z"))).toBe(true);
    expect(caughtUp(root, new Date("2026-12-14T18:01:00.000Z"))).toBe(false);
    ran("2026-12-12T18:00:05.000Z"); // the 13th was missed
    expect(caughtUp(root, new Date("2026-12-14T03:00:00.000Z"))).toBe(false);
  });

  const at = () => new Date("2026-12-14T03:00:00.000Z");
  const logged = () => readFileSync(join(root, "logs", `sync-${new Date().toISOString().slice(0, 7)}.log`), "utf8").trim().split("\n").map((entry) => JSON.parse(entry) as Record<string, unknown>);

  it("recovers several missed days in one run, then leaves a trace and does nothing", async () => {
    seed("1"); seed("2", { phone: "03001234502" });
    const two = { tracking: "VPL26110002", phone: "03001234502" };
    await baseline(line(1), line(2, two));
    const state = JSON.parse(readFileSync(join(root, "state", "state.json"), "utf8")) as Record<string, unknown>;
    writeFileSync(join(root, "state", "state.json"), JSON.stringify({ ...state, lastSuccess: "2026-12-10T18:00:05.000Z" }));
    save(book(line(1, { rcv: 300 }), line(2, { ...two, rcv: 300 })));
    const options = { root, secret: SECRET, read: async () => sheets, transport, now: () => new Date() }; // the server checks the request time
    expect((await catchUp(options)).summary).toMatchObject({ trigger: "CATCH_UP", settled: 2 });
    expect(JSON.parse(readFileSync(join(root, "state", "state.json"), "utf8"))).toMatchObject({ lastSuccess: expect.not.stringContaining("2026-12-10") });
    expect((await catchUp(options)).summary).toMatchObject({ result: "NOT_NEEDED" });
    expect(logged().at(-1)).toMatchObject({ trigger: "CATCH_UP", result: "NOT_NEEDED" });
    expect(settledCount()).toBe(2);
  });

  it("tries three times while the server cannot be reached, then waits for the next run", async () => {
    await baseline(line(1));
    const state = JSON.parse(readFileSync(join(root, "state", "state.json"), "utf8")) as Record<string, unknown>;
    writeFileSync(join(root, "state", "state.json"), JSON.stringify({ ...state, lastSuccess: "2026-12-10T18:00:05.000Z" }));
    let waits = 0;
    const offline = async (): Promise<Response> => { throw new Error("offline"); };
    const outcome = await catchUp({ root, secret: SECRET, read: async () => sheets, transport: offline, now: at }, async () => { waits += 1; });
    expect(outcome.code).toBe(EXIT.SERVER_UNREACHABLE);
    expect(waits).toBe(2);
    expect(caughtUp(root, at())).toBe(false);
  });

  it("ignores a lock left from before the computer started", async () => {
    await baseline(line(1));
    writeFileSync(join(root, "state", "sync.lock"), "");
    expect((await run()).code).toBe(EXIT.BUSY);
    const before = new Date(Date.now() - uptime() * 1000 - 60_000);
    utimesSync(join(root, "state", "sync.lock"), before, before);
    expect((await run()).code).toBe(EXIT.OK);
  });
});

describe("accepted collection difference", () => {
  const admin = new Hono<{ Bindings: { DB: D1Database; ADMIN_EMAIL: string } }>();
  registerCodSyncAdminRoutes(admin, { validCsrf: () => true });
  const accept = (tracking = "VPL26110001") => admin.request("/api/cod-sync/accept-difference", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tracking, reason: "Post office collected the other delivery rate" }) }, { DB: d1(), ADMIN_EMAIL: "owner@synthetic.example" });

  it("settles the accepted amount once, beside an unchanged order", async () => {
    seed("1");
    await baseline(line(1));
    save(book(line(1, { rcv: 250 }))); // 300 expected
    expect((await run()).summary).toMatchObject({ settled: 0, held: 1 });
    expect(decision()).toBe("AMOUNT_INCONSISTENT");
    expect((await accept()).status).toBe(200);
    expect((await accept()).status).toBe(409);
    expect((await run()).summary).toMatchObject({ settled: 1 });
    expect(settledCount()).toBe(1);
    expect(sqlite.prepare("SELECT total_payable,state FROM orders WHERE id='o-1'").get()).toMatchObject({ total_payable: 250, state: "PAID" });
    expect(sqlite.prepare("SELECT status,quoted_total_pkr FROM cod_order_details WHERE order_id='o-1'").get()).toMatchObject({ status: "PAID", quoted_total_pkr: 375 });
    expect(sqlite.prepare("SELECT gross_pkr,net_received_pkr FROM historical_rcv_settlements").get()).toMatchObject({ gross_pkr: 325, net_received_pkr: 250 });
    expect(sqlite.prepare("SELECT quoted_gross_pkr,collected_gross_pkr FROM cod_collection_adjustments").get()).toMatchObject({ quoted_gross_pkr: 375, collected_gross_pkr: 325 });
    expect(() => sqlite.exec("DELETE FROM cod_collection_adjustments")).toThrow(/IMMUTABLE/);
  });

  it("accepts only that exact amount and only a genuine difference", async () => {
    seed("1");
    await baseline(line(1));
    expect((await accept()).status).toBe(409);
    save(book(line(1, { rcv: 250 }))); await run();
    await accept();
    save(book(line(1, { rcv: 200 })));
    expect((await run()).summary).toMatchObject({ settled: 0, held: 1 });
    expect(settledCount()).toBe(0);
  });
});
