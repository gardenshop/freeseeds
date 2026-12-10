import { d1Changes } from "./helpers/d1-changes.js";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import apiWorker from "../apps/api/src/index.js";
import { recipientAttemptLimit, createMetaActivationService, createRecipientAttemptBudgetGuard, createWhatsAppProvider, createWhatsAppRelayRecipientBlocker, createWhatsAppTestOutboundGuard, WHATSAPP_TEST_MESSAGE_LIMIT, WHATSAPP_TEST_WINDOW_MS } from "../packages/core/src/index.js";

function fixture(start = "2026-11-27T13:00:00.000Z") {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE outbound_messages (
    id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, order_id TEXT, customer_id TEXT,
    kind TEXT NOT NULL, provider_message_id TEXT, status TEXT NOT NULL, attempt_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );`);
  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const statement = {
        bind(...values: unknown[]) { args = values; return statement; },
        async run() { return { meta: { changes: d1Changes(sqlite, () => sqlite.prepare(sql).run(...args as never[])) } }; },
        async first() { return sqlite.prepare(sql).get(...args as never[]); }
      };
      return statement;
    }
  } as unknown as D1Database;
  const now = new Date(Date.parse(start) + 1_000);
  const settings = { enabled: "true", deploymentState: "ISOLATED_WHATSAPP_TEST", recipient: "+15555550123", windowStart: start };
  const guard = createWhatsAppTestOutboundGuard(db, settings, () => new Date(now));
  if (!guard) throw new Error("test guard not created");
  const send = (body: string, to = settings.recipient) => guard.send(to, { messaging_product: "whatsapp", to, type: "text", text: { body } }, async () => ({ providerMessageId: `synthetic-${body}` }));
  return { sqlite, db, guard, settings, now, send };
}

describe("isolated WhatsApp test budget", () => {
  it("enforces an opt-in recipient-specific ten-attempt window without global test mode", async () => {
    const test = fixture();
    expect(createRecipientAttemptBudgetGuard(test.db, { recipient: test.settings.recipient, windowStart: test.settings.windowStart })).toBeUndefined();
    const guard = createRecipientAttemptBudgetGuard(test.db, { enabled: "true", recipient: test.settings.recipient, windowStart: test.settings.windowStart }, () => test.now)!;
    const send = (body: string, to = test.settings.recipient) => guard.send(to!, { type: "text", text: { body } }, async () => ({ providerMessageId: body }));
    await send("synthetic-one");
    await expect(send("synthetic-other", "+15555550124")).resolves.toEqual({ providerMessageId: "synthetic-other" });
    expect(test.sqlite.prepare("SELECT status,attempt_count FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ status: "SENT", attempt_count: 1 });
  });

  it("never blocks ordinary customers when the tester window is future, expired, malformed or exhausted", async () => {
    const test = fixture();
    const tester = test.settings.recipient;
    const other = "+15555550124";
    const guardFor = (windowStart: string) => createRecipientAttemptBudgetGuard(test.db, { enabled: "true", recipient: tester, windowStart }, () => test.now)!;
    const blocked: Array<[string, string]> = [
      [new Date(test.now.getTime() + 60_000).toISOString(), "WHATSAPP_TEST_WINDOW_NOT_STARTED"],
      [new Date(test.now.getTime() - WHATSAPP_TEST_WINDOW_MS).toISOString(), "WHATSAPP_TEST_WINDOW_EXPIRED"],
      ["not-a-timestamp", "WHATSAPP_TEST_WINDOW_INVALID"]
    ];
    for (const [windowStart, reason] of blocked) {
      const guard = guardFor(windowStart);
      expect(() => guard.assertRecipient(other)).not.toThrow();
      await expect(guard.send(other, {}, async () => "sent")).resolves.toBe("sent");
      expect(() => guard.assertRecipient(tester)).toThrow(reason);
      await expect(guard.send(tester, {}, async () => "never")).rejects.toThrow(reason);
    }
    const guard = guardFor(test.settings.windowStart);
    for (let index = 1; index <= WHATSAPP_TEST_MESSAGE_LIMIT; index += 1) await guard.send(tester, { index }, async () => "sent");
    await expect(guard.send(tester, { index: 11 }, async () => "never")).rejects.toThrow("WHATSAPP_TEST_BUDGET_EXHAUSTED");
    await expect(guard.send(other, {}, async () => "sent")).resolves.toBe("sent");
    expect(test.sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages").get()).toEqual({ n: WHATSAPP_TEST_MESSAGE_LIMIT });
  });

  it("Task092: a tester window may allow at most 15 attempts; the default and any other value stay 10", async () => {
    for (const [value, expected] of [[undefined, 10], ["10", 10], ["12", 12], ["15", 15], ["16", 10], ["9", 10], ["1e1", 10], ["15.0", 10], ["", 10], ["999", 10]] as const) expect(recipientAttemptLimit(value)).toBe(expected);
    const test = fixture();
    const guard = createRecipientAttemptBudgetGuard(test.db, { enabled: "true", recipient: test.settings.recipient, windowStart: test.settings.windowStart, limit: "15" }, () => test.now)!;
    const send = (body: string, to = test.settings.recipient) => guard.send(to!, { type: "text", text: { body } }, async () => ({ providerMessageId: body }));
    for (let index = 1; index <= 15; index += 1) await send(`synthetic-${index}`);
    await expect(send("synthetic-16")).rejects.toThrow("WHATSAPP_TEST_BUDGET_EXHAUSTED");
    // Ordinary customers are never counted or blocked.
    await expect(send("synthetic-customer", "+15555550124")).resolves.toEqual({ providerMessageId: "synthetic-customer" });
    expect(test.sqlite.prepare("SELECT SUM(attempt_count) AS total FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ total: 15 });
  });

  it("holds the recipient window on unknown provider acceptance", async () => {
    const test = fixture();
    const guard = createRecipientAttemptBudgetGuard(test.db, { enabled: "true", recipient: test.settings.recipient, windowStart: test.settings.windowStart }, () => test.now)!;
    await expect(guard.send(test.settings.recipient!, { type: "text", text: { body: "synthetic-ambiguous" } }, async () => { throw new Error("socket closed"); })).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNKNOWN");
    await expect(guard.send(test.settings.recipient!, { type: "text", text: { body: "synthetic-next" } }, async () => ({ providerMessageId: "never" }))).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED");
  });

  it("allows ten eligible message attempts and atomically blocks eleven", async () => {
    const test = fixture();
    for (let index = 1; index <= WHATSAPP_TEST_MESSAGE_LIMIT; index += 1) await test.send(`synthetic-${index}`);
    await expect(test.send("synthetic-11")).rejects.toThrow("WHATSAPP_TEST_BUDGET_EXHAUSTED");
    expect(test.sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ n: 10 });
  });

  it("enforces the same durable budget at the Meta provider boundary", async () => {
    const test = fixture();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ messages: [{ id: `synthetic-provider-${fetcher.mock.calls.length}` }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const provider = createWhatsAppProvider("meta", { enabled: true, graphVersion: "v26.0", phoneNumberId: "synthetic-phone-id", accessToken: "synthetic-access-token", outboundGuard: test.guard });
      for (let index = 1; index <= 10; index += 1) await provider.sendText(test.settings.recipient!, `provider-${index}`);
      await expect(provider.sendText(test.settings.recipient!, "provider-11")).rejects.toThrow("WHATSAPP_TEST_BUDGET_EXHAUSTED");
      expect(fetcher).toHaveBeenCalledTimes(10);
    } finally { vi.unstubAllGlobals(); }
  });

  it("blocks concurrent sends until the in-flight outcome is known", async () => {
    const test = fixture();
    let release!: () => void;
    let started!: () => void;
    const inFlight = new Promise<void>((resolve) => { release = resolve; });
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const first = test.guard.send(test.settings.recipient!, { body: "first" }, async () => { started(); await inFlight; throw new Error("socket closed"); });
    await entered;
    await expect(test.send("second")).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED");
    release();
    await expect(first).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNKNOWN");
    await expect(test.send("third")).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED");
    expect(test.sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ n: 1 });
  });

  it("shares the ten-message cap across API and Admin guard instances on the same D1", async () => {
    const test = fixture();
    const adminGuard = createWhatsAppTestOutboundGuard(test.db, test.settings, () => new Date(test.now));
    for (let index = 0; index < 6; index += 1) await test.send(`api-${index}`);
    for (let index = 0; index < 4; index += 1) await adminGuard!.send(test.settings.recipient!, { type: "text", text: { body: `admin-${index}` } }, async () => ({ providerMessageId: `synthetic-admin-${index}` }));
    await expect(adminGuard!.send(test.settings.recipient!, { type: "text", text: { body: "admin-11" } }, async () => ({ providerMessageId: "synthetic-admin-11" }))).rejects.toThrow("WHATSAPP_TEST_BUDGET_EXHAUSTED");
    expect(test.sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ n: 10 });
  });

  it("pins the single fixed window across separately configured Worker instances", async () => {
    const test = fixture();
    await test.send("anchor");
    const mismatchedWindow = createWhatsAppTestOutboundGuard(test.db, { ...test.settings, windowStart: "2026-11-27T12:59:00.000Z" }, () => new Date(test.now));
    await expect(mismatchedWindow!.send(test.settings.recipient!, { type: "text", text: { body: "second-window" } }, async () => ({ providerMessageId: "must-not-send" }))).rejects.toThrow("WHATSAPP_TEST_WINDOW_MISMATCH");
    expect(test.sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ n: 1 });
  });

  it("deduplicates identical payload retries", async () => {
    const test = fixture();
    await test.send("same");
    await expect(test.send("same")).rejects.toThrow("WHATSAPP_TEST_DUPLICATE_SUPPRESSED");
    expect(test.sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ n: 1 });
  });

  it("counts unknown acceptance and blocks subsequent sends", async () => {
    const test = fixture();
    await expect(test.guard.send(test.settings.recipient!, { type: "text", text: { body: "ambiguous" } }, async () => { throw new Error("socket closed"); })).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNKNOWN");
    await expect(test.send("different")).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED");
    expect(test.sqlite.prepare("SELECT status FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ status: "UNKNOWN" });
  });

  it.each([500, 200])("holds an Admin Graph response without confirmed acceptance (HTTP %i)", async (status) => {
    const test = fixture();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => init?.method === "POST"
      ? new Response(JSON.stringify(status === 500 ? { error: { code: 1 } } : {}), { status })
      : new Response(JSON.stringify({ id: "synthetic-phone" }), { status: 200 }));
    const service = createMetaActivationService({ accessToken: "synthetic-token", providerEnabled: true, phoneNumberId: "synthetic-phone", sendTestRecipient: test.settings.recipient, outboundGuard: test.guard, fetcher });
    const result = await service.action("send-test", { locale: "en", freeMessageEligibilityVerified: true });
    expect(result).toMatchObject({ executed: false, reason: "WHATSAPP_TEST_ACCEPTANCE_UNKNOWN" });
    expect(test.sqlite.prepare("SELECT status FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ status: "UNKNOWN" });
    await expect(test.send("later")).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNRESOLVED");
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("never retries a known provider 429 rejection", async () => {
    const test = fixture();
    const payload = { messaging_product: "whatsapp", to: test.settings.recipient, type: "text", text: { body: "known-retry" } };
    await expect(test.guard.send(test.settings.recipient!, payload, async () => { throw new Error("META_MESSAGE_SEND_429"); })).rejects.toThrow("WHATSAPP_TEST_PROVIDER_REJECTED");
    const retry = vi.fn(async () => ({ providerMessageId: "synthetic-retried-provider-id" }));
    await expect(test.guard.send(test.settings.recipient!, payload, retry)).rejects.toThrow("WHATSAPP_TEST_DUPLICATE_SUPPRESSED");
    expect(retry).not.toHaveBeenCalled();
    expect(test.sqlite.prepare("SELECT status,attempt_count FROM outbound_messages WHERE kind='WHATSAPP_TEST_BUDGET'").get()).toEqual({ status: "REJECTED", attempt_count: 1 });
  });

  it("does not retry legacy retryable reservations or ambiguous media failures", async () => {
    const test = fixture();
    const payload = { type: "image", image: "synthetic" };
    await expect(test.guard.send(test.settings.recipient!, payload, async () => { throw new Error("META_MEDIA_UPLOAD_RETRYABLE"); })).rejects.toThrow("WHATSAPP_TEST_ACCEPTANCE_UNKNOWN");
    test.sqlite.prepare("UPDATE outbound_messages SET status='RETRYABLE' WHERE kind='WHATSAPP_TEST_BUDGET'").run();
    const retry = vi.fn(async () => ({ providerMessageId: "synthetic" }));
    await expect(test.guard.send(test.settings.recipient!, payload, retry)).rejects.toThrow("WHATSAPP_TEST_DUPLICATE_SUPPRESSED");
    expect(retry).not.toHaveBeenCalled();
  });

  it("rejects other recipients before reservation or provider call", async () => {
    const test = fixture();
    const providerSend = vi.fn(async () => ({ providerMessageId: "synthetic" }));
    await expect(test.guard.send("+15555550124", { type: "text" }, providerSend)).rejects.toThrow("WHATSAPP_TEST_RECIPIENT_REJECTED");
    expect(providerSend).not.toHaveBeenCalled();
    expect(test.sqlite.prepare("SELECT COUNT(*) AS n FROM outbound_messages").get()).toEqual({ n: 0 });
  });

  it("blocks only the relay recipient on production outbound paths", async () => {
    const guard = createWhatsAppRelayRecipientBlocker("true", "+15555550123");
    const performSend = vi.fn(async () => ({ providerMessageId: "synthetic-ordinary-id" }));
    await expect(guard!.send("+15555550123", { type: "text" }, performSend)).rejects.toThrow("WHATSAPP_TEST_RECIPIENT_ROUTED_TO_CANDIDATE");
    await expect(guard!.send("+15555550124", { type: "text" }, performSend)).resolves.toEqual({ providerMessageId: "synthetic-ordinary-id" });
    expect(performSend).toHaveBeenCalledTimes(1);
  });

  it("blocks only the candidate recipient on the relay-enabled production path", async () => {
    const guard = createWhatsAppRelayRecipientBlocker("true", "+15555550123");
    const send = vi.fn(async () => ({ providerMessageId: "synthetic-ordinary-provider-id" }));
    expect(() => guard!.assertRecipient("+15555550123")).toThrow("WHATSAPP_TEST_RECIPIENT_ROUTED_TO_CANDIDATE");
    await expect(guard!.send("+15555550123", { type: "text" }, send)).rejects.toThrow("WHATSAPP_TEST_RECIPIENT_ROUTED_TO_CANDIDATE");
    await expect(guard!.send("+15555550124", { type: "text" }, send)).resolves.toEqual({ providerMessageId: "synthetic-ordinary-provider-id" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("enforces the fixed thirty-minute deadline and isolated deployment state", async () => {
    const test = fixture();
    test.now.setTime(Date.parse(test.settings.windowStart) + WHATSAPP_TEST_WINDOW_MS);
    await expect(test.send("late")).rejects.toThrow("WHATSAPP_TEST_WINDOW_EXPIRED");
    const invalid = createWhatsAppTestOutboundGuard(test.sqlite as unknown as D1Database, { ...test.settings, deploymentState: "PRODUCTION_INTEGRATION_READY" }, () => new Date(test.now));
    await expect(invalid!.send(test.settings.recipient!, { type: "text" }, async () => ({ providerMessageId: "no" }))).rejects.toThrow("WHATSAPP_TEST_ISOLATION_REQUIRED");
  });

  it("locks the isolated API to the signed WhatsApp webhook and disables Cron/Queue sends", async () => {
    const response = await apiWorker.fetch(new Request("https://api-test.example.workers.dev/orders", { method: "POST" }), { DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", WHATSAPP_TEST_MODE: "false" } as never);
    expect(response.status).toBe(404);
    for (const enabled of [undefined, "false", "invalid"]) {
      const webhook = await apiWorker.fetch(new Request("https://api-test.example.workers.dev/webhooks/whatsapp", { method: "POST", body: "{}" }), { DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", WHATSAPP_TEST_MODE: enabled, META_PROVIDER_ENABLED: "true" } as never);
      expect(webhook.status).toBe(503);
      expect(await webhook.json()).toEqual({ error: "WHATSAPP_TEST_MODE_DISABLED" });
    }
    const retry = vi.fn();
    const acknowledge = vi.fn();
    await apiWorker.queue({ messages: [{ body: { kind: "WHATSAPP_PAYMENT_CONFIRMED", idempotencyKey: "synthetic-job", entityId: "synthetic-order", schemaVersion: 1 }, retry, ack: acknowledge }] } as never, { DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", WHATSAPP_TEST_MODE: "false" } as never);
    expect(retry).toHaveBeenCalledWith({ delaySeconds: 60 });
    expect(acknowledge).not.toHaveBeenCalled();
    await apiWorker.scheduled({ cron: "* * * * *" } as never, { DEPLOYMENT_STATE: "ISOLATED_WHATSAPP_TEST", WHATSAPP_TEST_MODE: "false" } as never);
  });

  it("is disabled unless explicitly enabled", async () => {
    const test = fixture();
    expect(createWhatsAppTestOutboundGuard(test.sqlite as unknown as D1Database, { ...test.settings, enabled: undefined })).toBeUndefined();
  });
});
