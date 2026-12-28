// GFS-COEX-PRODUCTION-PARITY-001. Drives one side (production baseline or coexistence staging) through the same
// synthetic journeys and writes every outbound call. Run only through scripts/coex/flow-parity.mjs. No network:
// fetch is replaced before the Worker is imported, the database is in memory and the clock and ids are fixed.
import { createHash, createHmac } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { it, vi } from "vitest";
import { d1Changes } from "../../../tests/helpers/d1-changes";
import { JOURNEYS, type Step } from "./scenarios";

// "candidate": the current source on the original number. "unified": the same source through the coexistence webhook.
const SIDE = process.env.PARITY_SIDE as "production" | "coex" | "candidate" | "unified";
const OUT = process.env.PARITY_OUT!;
const REFERENCE = process.env.PARITY_REFERENCE;
const SENDER = "923000000099", BUSINESS = "920000000001";
const PRIMARY_PHONE = "1323932417479627", COEX_PHONE = "3765373443479152";
const PHONE = SIDE === "coex" || SIDE === "unified" ? COEX_PHONE : PRIMARY_PHONE;
const WEBHOOK = SIDE === "unified" ? "/webhooks/whatsapp-coex" : "/webhooks/whatsapp";
const SECRET = "synthetic-webhook-secret-0123456789";
const START = Date.parse("2027-01-04T05:00:00.000Z");

const config = SIDE === "coex" ? "apps/api/wrangler.coex-staging.jsonc" : "apps/api/wrangler.production.jsonc";
// The live production Worker carries settings that are not in the committed file (keep_vars), so they are passed in.
const live = SIDE !== "coex" && process.env.PARITY_LIVE_VARS ? JSON.parse(readFileSync(process.env.PARITY_LIVE_VARS, "utf8")) as Record<string, string> : {};
const committed = (JSON.parse(readFileSync(config, "utf8").split("\n").filter((line) => !line.trim().startsWith("//")).join("\n")) as { vars: Record<string, string> }).vars;
const vars = { ...committed, ...live };
const committedCoex = (JSON.parse(readFileSync("apps/api/wrangler.coex-staging.jsonc", "utf8").split("\n").filter((line) => !line.trim().startsWith("//")).join("\n")) as { vars: Record<string, string> }).vars;

let calls: Array<{ method: string; url: string; body: string }> = [];
let outbound = 0;
vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  let body = typeof init?.body === "string" ? init.body : "";
  if (init?.body instanceof FormData) {
    const parts: string[] = [];
    for (const [name, value] of init.body.entries()) parts.push(typeof value === "string" ? `${name}=${value}` : `${name}=sha256:${createHash("sha256").update(Buffer.from(await value.arrayBuffer())).digest("hex")}`);
    body = parts.sort().join("&");
  }
  if (method !== "GET") calls.push({ method, url, body });
  if (url.includes("/media") && method === "POST") return Response.json({ id: `synthetic-media-${calls.length}` });
  if (url.endsWith("/messages")) return Response.json({ messaging_product: "whatsapp", messages: [{ id: `wamid.synthetic-${++outbound}` }] });
  if (method === "GET" && url.includes("888888888888888")) return Response.json({ url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=999999999999999", mime_type: "image/png", file_size: 8 });
  if (method === "GET" && url.includes("999999999999999")) return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), { headers: { "content-type": "image/png" } });
  return Response.json({});
}));

function database(): { sqlite: DatabaseSync; db: D1Database } {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(readFileSync(join("migrations", file), "utf8"));
  if (SIDE === "coex") sqlite.exec(readFileSync("scripts/coex/staging-marker.sql", "utf8"));
  if (REFERENCE) sqlite.exec(readFileSync(REFERENCE, "utf8"));
  const statement = (sql: string) => {
    let values: SQLInputValue[] = [];
    const prepared = {
      bind: (...args: SQLInputValue[]) => { values = args; return prepared; },
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values), success: true }),
      run: async () => ({ meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...values)) }, success: true })
    };
    return prepared;
  };
  const db = { prepare: statement, batch: async (list: Array<{ run: () => Promise<unknown> }>) => {
    sqlite.exec("BEGIN");
    try { const out = []; for (const item of list) out.push(await item.run()); sqlite.exec("COMMIT"); return out; }
    catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  } } as unknown as D1Database;
  return { sqlite, db };
}

function bucket() {
  const dir = process.env.PARITY_R2;
  const index: Record<string, string> = dir && existsSync(join(dir, "index.json")) ? JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) : {};
  const stored = new Map<string, ArrayBuffer>();
  const read = (key: string) => stored.get(key) ?? (index[key] ? new Uint8Array(readFileSync(join(dir!, index[key]))).buffer : undefined);
  const object = (key: string) => {
    const bytes = read(key);
    if (!bytes) return null;
    const head = new Uint8Array(bytes)[0];
    return { key, size: bytes.byteLength, httpMetadata: { contentType: head === 0xff ? "image/jpeg" : "image/png" }, customMetadata: {}, arrayBuffer: async () => bytes.slice(0), body: bytes };
  };
  return { get: async (key: string) => object(key), head: async (key: string) => object(key), put: async (key: string, body: ArrayBuffer) => { stored.set(key, body); return {}; }, delete: async (key: string) => { stored.delete(key); } };
}

const sign = (payload: string) => `sha256=${createHmac("sha256", SECRET).update(payload).digest("hex")}`;

it(`records the ${SIDE} side`, async () => {
  const module = await import("@side/api");
  const api = module.default;
  const label = await import("@side/label");
  await label.prepareLabelRenderer(readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm"));
  const transcript: unknown[] = [];
  let uuid = 0, random = 0;
  vi.spyOn(crypto, "getRandomValues").mockImplementation(<T extends ArrayBufferView | null>(array: T) => { const view = new Uint8Array((array as ArrayBufferView).buffer); for (let i = 0; i < view.length; i += 1) view[i] = (random = (random * 75 + 74) % 65537) & 255; return array; });
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}`);
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const journey of JOURNEYS) {
    const { sqlite, db } = database();
    uuid = 0; random = 0; outbound = 0; calls = [];
    let now = START, inbound = 0;
    vi.setSystemTime(now);
    const queue: unknown[] = [];
    const env = {
      ...vars, DB: db, RECEIPTS: bucket(), CF_VERSION_METADATA: { id: "parity" },
      EVENTS: { send: async (body: unknown) => { queue.push(body); }, sendBatch: async (batch: Array<{ body: unknown }>) => { queue.push(...batch.map((item) => item.body)); } },
      META_ACCESS_TOKEN: "synthetic-token", META_APP_SECRET: SECRET, META_PHONE_NUMBER_ID: PHONE,
      COD_REFERENCE_HMAC_KEY: "synthetic-parity-cod-reference-key-0000000",
      ...(SIDE === "unified" ? { META_PHONE_NUMBER_ID: PRIMARY_PHONE, META_APP_SECRET: "synthetic-primary-secret-0123456789", COEX_PHONE_NUMBER_ID: COEX_PHONE, COEX_ACCESS_TOKEN: "synthetic-token", COEX_APP_SECRET: SECRET, COEX_VERIFY_TOKEN: "synthetic-verify", COEX_TEST_CONTACTS: SENDER, COEX_BUSINESS_NUMBER: BUSINESS, COEX_START_KEYWORDS: committedCoex.COEX_START_KEYWORDS ?? "start" } : {}),
      ...(SIDE === "coex" ? { COEX_CONTROL_KEY: "k".repeat(40), COEX_SECONDARY_PHONE_NUMBER_ID: PHONE, COEX_TEST_CONTACTS: SENDER, COEX_BUSINESS_NUMBER: BUSINESS } : {})
    } as never;
    const ctx = { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); }, passThroughOnException: () => undefined } as unknown as ExecutionContext;
    const pending: Promise<unknown>[] = [];
    const settle = async () => {
      for (let round = 0; round < 6 && (queue.length || pending.length); round += 1) {
        await Promise.allSettled(pending.splice(0));
        const jobs = queue.splice(0);
        if (jobs.length) await api.queue({ messages: jobs.map((body, index) => ({ id: `q${index}`, body, attempts: 1, ack: () => undefined, retry: () => undefined })) } as never, env);
      }
    };
    const post = async (value: Record<string, unknown>) => {
      const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "0", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: PHONE }, ...value } }] }] });
      const response = await api.fetch(new Request(`https://parity.example.test${WEBHOOK}`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sign(payload) }, body: payload }), env, ctx);
      await settle();
      return response.status;
    };
    // Meta confirms each accepted send as a free-entry-point delivery, the evidence both sides need to keep replying.
    const receipts = async (from: number) => {
      for (let id = from + 1; id <= outbound; id += 1) await post({ statuses: [{ id: `wamid.synthetic-${id}`, recipient_id: SENDER, status: "delivered", timestamp: String(Math.floor(now / 1000)), pricing: { billable: false, pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" } }] });
    };
    // The same verified free-entry-point evidence the existing flow tests use, so both sides may reply at every step.
    const freeEvidence = () => {
      const at = (offset: number) => new Date(now + offset).toISOString();
      const evidence = {
        fep: { sourceType: "CTWA_AD", platform: "ANDROID", clickIdHash: "d".repeat(64), referralAt: at(-120_000), firstBusinessResponseAt: at(-60_000), expiryVerified: true, verifiedAt: at(-30_000), verifiedExpiresAt: at(6 * 86_400_000), expiryEvidenceRef: "synthetic-expiry-evidence" },
        pricing: { verified: true, billable: false, basis: "FEP", type: "free_entry_point", category: "REFERRAL_CONVERSION", messageCategory: "SERVICE", pricingModel: "PMP", form: "FREEFORM", evidenceRef: "synthetic-pricing-evidence", observedAt: at(-30_000), verifiedAt: at(-30_000), validUntil: at(3_600_000) }
      };
      sqlite.prepare("UPDATE whatsapp_conversations SET state_data=json_set(state_data,'$.freeMessagingEvidence',json(?))").run(JSON.stringify(evidence));
    };
    const currentPrompt = () => {
      const row = sqlite.prepare("SELECT state_data FROM whatsapp_conversations WHERE wa_id=?").get(SENDER) as { state_data: string } | undefined;
      const expected = row ? (JSON.parse(row.state_data) as { currentPromptHash?: string }).currentPromptHash : undefined;
      for (let id = outbound; id > 0; id -= 1) if (createHash("sha256").update(`wamid.synthetic-${id}`).digest("hex") === expected) return `wamid.synthetic-${id}`;
      return undefined;
    };
    for (const [number, step] of journey.steps.entries()) {
      now += 20_000;
      const before = outbound;
      calls = [];
      let status: number | string = 200;
      try {
        if (!journey.noReferral) { vi.setSystemTime(now); freeEvidence(); }
        if ("wait" in step) {
          now += step.wait * 60_000; vi.setSystemTime(now);
          await api.scheduled({ cron: "* * * * *", scheduledTime: now, noRetry: () => undefined } as never, env, ctx); await settle();
        } else {
          vi.setSystemTime(now);
          status = await post({ contacts: [{ wa_id: SENDER, profile: { name: "Synthetic" } }], messages: [message(step, ++inbound, now, currentPrompt(), journey.noReferral)] });
        }
        await receipts(before);
      } catch (error) { status = `ERROR:${(error as Error).message}`; }
      const conversation = sqlite.prepare("SELECT state FROM whatsapp_conversations WHERE wa_id=?").get(SENDER) as { state: string } | undefined;
      transcript.push({
        journey: journey.name, step: number, input: step, status, state: conversation?.state ?? null,
        calls: calls.filter((call) => !call.body.includes('"status":"read"')),
        orders: sqlite.prepare("SELECT order_number,state,payment_status,total_payable,fertilizer_selected FROM orders ORDER BY created_at,id").all(),
        audit: (sqlite.prepare("SELECT action,COUNT(*) n FROM audit_log GROUP BY action ORDER BY action").all() as Array<{ action: string; n: number }>).filter((row) => !/^(WHATSAPP_WEBHOOK|COEX_)/.test(row.action))
      });
    }
    sqlite.close();
  }
  writeFileSync(OUT, JSON.stringify(transcript));
}, 900_000);

function message(step: Exclude<Step, { wait: number }>, sequence: number, now: number, context: string | undefined, noReferral?: boolean) {
  const base = { from: SENDER, id: `wamid.in-${sequence}`, timestamp: String(Math.floor(now / 1000)) };
  const referral = sequence === 1 && !noReferral ? { referral: { source_type: "ad", source_id: "synthetic-ad", ctwa_clid: "synthetic-click" } } : {};
  if ("text" in step) return { ...base, ...referral, type: "text", text: { body: step.text } };
  if ("image" in step) return { ...base, type: "image", image: { id: "888888888888888", mime_type: "image/png" } };
  const interactive = "button" in step ? { type: "button_reply", button_reply: { id: step.button, title: step.button } } : { type: "list_reply", list_reply: { id: step.list, title: step.list } };
  return { ...base, type: "interactive", interactive, ...(context ? { context: { id: context } } : {}) };
}
