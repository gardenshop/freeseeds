// Task136 (GFS-TASK126): the unfiltered Conversations page and the 24-hour activity count read through indexes and
// return exactly what the previous full-sort / full-scan statements returned. Synthetic data only.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { ACTIVE_SINCE_COUNT_SQL, ACTIVITY_THRESHOLD_SQL, ACTIVITY_WINDOW_PREDICATE, STORED_CONVERSATION_COUNT_SQL, parseConversationFilters, readConversations, readConversationSummary } from "../apps/admin/src/conversations";

type Statement = { bind: (...args: unknown[]) => Statement; all: <T>() => Promise<{ results: T[]; meta: { rows_read: number } }>; first: <T>() => Promise<T | null> };
class SqliteD1 {
  readonly statements: string[] = [];
  constructor(readonly sqlite: DatabaseSync) {}
  prepare(sql: string): Statement {
    this.statements.push(sql);
    let args: SQLInputValue[] = [];
    const statement: Statement = { bind: (...next: unknown[]) => { args = next as SQLInputValue[]; return statement; }, all: async <T>() => ({ results: this.sqlite.prepare(sql).all(...args) as T[], meta: { rows_read: 0 } }), first: async <T>() => (this.sqlite.prepare(sql).get(...args) as T | undefined) ?? null };
    return statement;
  }
}

const migrated = () => {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort()) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  return sqlite;
};

const OLD_ACTIVE_SQL = "SELECT COUNT(*) AS total FROM whatsapp_conversations WHERE CASE WHEN last_inbound_at IS NOT NULL AND (updated_at IS NULL OR last_inbound_at>updated_at) THEN last_inbound_at ELSE updated_at END>=?";
const OLD_ORDER_SQL = "SELECT wc.id FROM whatsapp_conversations wc LEFT JOIN customers c ON c.wa_id=wc.wa_id ORDER BY CASE WHEN wc.last_inbound_at IS NOT NULL AND (wc.updated_at IS NULL OR wc.last_inbound_at > wc.updated_at) THEN wc.last_inbound_at ELSE wc.updated_at END DESC,wc.id LIMIT ? OFFSET ?";

// Deterministic pseudo-random synthetic conversations with deliberate ties and NULLs.
function seed(sqlite: DatabaseSync, rows: number, salt: number) {
  sqlite.exec("CREATE TABLE IF NOT EXISTS t_noop(x)");
  let state = salt;
  const rand = (n: number) => { state = (state * 1103515245 + 12345) % 2147483648; return state % n; };
  const stamp = (minute: number) => new Date(Date.UTC(2026, 11, 1) + minute * 60_000).toISOString();
  const insert = sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at,last_inbound_at) VALUES(?,?,?,?,?,?,?)");
  for (let index = 0; index < rows; index++) {
    const inbound = rand(10) === 0 ? null : stamp(rand(400));
    const updated = stamp(rand(400)); // NOT NULL in the schema
    insert.run(`conv-${salt}-${String(index).padStart(4, "0")}`, `920000${salt}${String(index).padStart(5, "0")}`, "WELCOME", "{}", stamp(0), updated, inbound);
  }
}

describe("Task136 Admin conversations D1 reads", () => {
  it.each([1, 2, 3])("the unfiltered page is identical to the full sort on every page (data set %i)", async (salt) => {
    const sqlite = migrated();
    seed(sqlite, 600, salt);
    const db = new SqliteD1(sqlite);
    for (const pageSize of [7, 25, 50]) {
      for (const page of [1, 2, 5, 12, 40, 100]) {
        const result = await readConversations(db as unknown as D1Database, parseConversationFilters({ page: String(page), pageSize: String(pageSize) }));
        const expected = (sqlite.prepare(OLD_ORDER_SQL).all(pageSize, (page - 1) * pageSize) as Array<{ id: string }>).map((row) => row.id);
        expect(result.conversations.map((row) => row.conversationId)).toEqual(expected);
        expect(result.pagination.total).toBe(600);
      }
    }
  });

  it("falls back to the full statement when the window is deep or candidates are too few", async () => {
    const sqlite = migrated();
    seed(sqlite, 30, 4);
    const db = new SqliteD1(sqlite);
    const result = await readConversations(db as unknown as D1Database, parseConversationFilters({ page: "2", pageSize: "25" }));
    expect(result.conversations.map((row) => row.conversationId)).toEqual((sqlite.prepare(OLD_ORDER_SQL).all(25, 25) as Array<{ id: string }>).map((row) => row.id));
  });

  it("filtered searches keep their original statement", async () => {
    const sqlite = migrated();
    seed(sqlite, 50, 5);
    const db = new SqliteD1(sqlite);
    await readConversations(db as unknown as D1Database, parseConversationFilters({ state: "WELCOME" }));
    expect(db.statements.some((sql) => sql === ACTIVITY_THRESHOLD_SQL)).toBe(false);
  });

  it.each([1, 2, 3])("the 24-hour activity count equals the previous CASE count (data set %i)", async (salt) => {
    const sqlite = migrated();
    seed(sqlite, 500, salt);
    for (const minute of [0, 50, 199, 200, 350, 399, 500]) {
      const since = new Date(Date.UTC(2026, 11, 1) + minute * 60_000).toISOString();
      expect(sqlite.prepare(ACTIVE_SINCE_COUNT_SQL).get(since, since, since)).toEqual(sqlite.prepare(OLD_ACTIVE_SQL).get(since));
    }
    const now = new Date(Date.UTC(2026, 11, 1) + (200 + 24 * 60) * 60_000);
    const summary = await readConversationSummary(new SqliteD1(sqlite) as unknown as D1Database, now);
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    expect(summary.summary.activeLast24Hours).toBe((sqlite.prepare(OLD_ACTIVE_SQL).get(since) as { total: number }).total);
  });

  it("reads through the conversation indexes, never a full scan", () => {
    const sqlite = migrated();
    const plan = (sql: string, count: number) => (sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...Array.from({ length: count }, () => "x")) as Array<{ detail: string }>).map((row) => row.detail);
    const threshold = plan(ACTIVITY_THRESHOLD_SQL, 3);
    expect(threshold.some((d) => d.includes("whatsapp_conversations_last_inbound_created_idx"))).toBe(true);
    expect(threshold.some((d) => d.includes("whatsapp_conversations_updated_idx"))).toBe(true);
    // A table scan fails; an ordered walk of the updated_at index under ORDER BY ... LIMIT reads at most LIMIT rows.
    const scans = (details: string[]) => details.filter((d) => /^SCAN (whatsapp_conversations|wc)\b/.test(d) && !/USING INDEX whatsapp_conversations_updated_idx$/.test(d));
    expect(scans(threshold)).toEqual([]);
    const active = plan(ACTIVE_SINCE_COUNT_SQL, 3);
    expect(scans(active)).toEqual([]);
    expect(active.filter((d) => /SEARCH whatsapp_conversations USING (COVERING )?INDEX whatsapp_conversations_(last_inbound_created|updated)_idx/.test(d))).toHaveLength(2);
    const activity = "CASE WHEN wc.last_inbound_at IS NOT NULL AND (wc.updated_at IS NULL OR wc.last_inbound_at > wc.updated_at) THEN wc.last_inbound_at ELSE wc.updated_at END";
    const page = plan(`SELECT wc.id FROM whatsapp_conversations wc LEFT JOIN customers c ON c.wa_id=wc.wa_id WHERE 1=1 AND ${ACTIVITY_WINDOW_PREDICATE} ORDER BY ${activity} DESC,wc.id LIMIT ? OFFSET ?`, 4);
    expect(scans(page)).toEqual([]);
    expect(page.some((d) => d.includes("SEARCH wc USING INDEX sqlite_autoindex_whatsapp_conversations_1 (id=?)"))).toBe(true);
  });

  it("0076 seeds the exact count from existing rows and keeps it exact through inserts, upsert conflicts and deletes", () => {
    const sqlite = new DatabaseSync(":memory:");
    const files = readdirSync("migrations").filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort();
    for (const name of files.filter((file) => file < "0076")) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
    seed(sqlite, 120, 6);
    for (const name of files.filter((file) => file >= "0076")) sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
    const stored = () => (sqlite.prepare(STORED_CONVERSATION_COUNT_SQL).get() as { row_count: number }).row_count;
    const actual = () => (sqlite.prepare("SELECT COUNT(*) AS n FROM whatsapp_conversations").get() as { n: number }).n;
    expect(stored()).toBe(120);
    seed(sqlite, 30, 7);
    expect(stored()).toBe(actual());
    const upsert = sqlite.prepare("INSERT INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(wa_id) DO UPDATE SET state=excluded.state,updated_at=excluded.updated_at");
    upsert.run("conv-dup", "920000600000", "OFFER", "{}", "2026-12-24T00:00:00Z", "2026-12-24T00:00:00Z");
    upsert.run("conv-new", "920000699999", "OFFER", "{}", "2026-12-24T00:00:00Z", "2026-12-24T00:00:00Z");
    sqlite.prepare("INSERT OR IGNORE INTO whatsapp_conversations(id,wa_id,state,state_data,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("conv-ignored", "920000699999", "OFFER", "{}", "x", "x");
    expect(stored()).toBe(actual());
    sqlite.exec("DELETE FROM whatsapp_conversations WHERE rowid IN (SELECT rowid FROM whatsapp_conversations LIMIT 7)");
    expect(stored()).toBe(actual());
  });

  it("the page and summary totals read the stored count; without 0076 they count as before", async () => {
    const sqlite = migrated();
    seed(sqlite, 80, 8);
    const db = new SqliteD1(sqlite);
    const page = await readConversations(db as unknown as D1Database, parseConversationFilters({}));
    const summary = await readConversationSummary(db as unknown as D1Database, new Date(Date.UTC(2026, 11, 2)));
    expect(page.pagination.total).toBe(80);
    expect(summary.summary.total).toBe(80);
    expect(db.statements.filter((sql) => /SELECT COUNT\(\*\) AS total FROM whatsapp_conversations( wc LEFT JOIN customers c ON c.wa_id=wc.wa_id WHERE 1=1)?$/.test(sql))).toEqual([]);
    sqlite.exec("DROP TABLE admin_row_counts");
    const fallback = new SqliteD1(sqlite);
    expect((await readConversations(fallback as unknown as D1Database, parseConversationFilters({}))).pagination.total).toBe(80);
    expect((await readConversationSummary(fallback as unknown as D1Database, new Date(Date.UTC(2026, 11, 2)))).summary.total).toBe(80);
  });

  it("the legacy per-customer history reads through the customer index", () => {
    const sqlite = migrated();
    const source = readFileSync("apps/admin/src/conversations.ts", "utf8");
    const sql = source.match(/`(SELECT kind,status,created_at,provider_message_id FROM outbound_messages WHERE customer_id=\? ORDER BY created_at LIMIT 200)`/)![1];
    const details = (sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all("x") as Array<{ detail: string }>).map((row) => row.detail);
    expect(details.some((d) => d.includes("SEARCH outbound_messages USING INDEX outbound_messages_customer_created_idx (customer_id=?)"))).toBe(true);
    expect(details.some((d) => /TEMP B-TREE/.test(d))).toBe(false);
  });
});
