import { normalizeWhatsAppWaId } from "./domain";

export type ProductionRelayRecipientGuard = { assertRecipient(to: string): void };

const RELAY_HOST = "getfreeseeds-api-wa-test.get-free-seeds.workers.dev";
const RELAY_PATH = "/webhooks/whatsapp";
const RELAY_SIGNATURE_TTL_SECONDS = 300;

type MetaEntry = Record<string, unknown> & { changes?: unknown[] };
type MetaChange = Record<string, unknown> & { field?: unknown; value?: unknown };
type MetaValue = Record<string, unknown> & { messages?: unknown[]; statuses?: unknown[]; contacts?: unknown[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function recipientId(value: unknown): string | undefined {
  return typeof value === "string" ? normalizeWhatsAppWaId(value) : undefined;
}

function signatureHex(secret: string, message: string): Promise<string> {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    .then((key) => crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)))
    .then((signature) => [...new Uint8Array(signature)].map((value) => value.toString(16).padStart(2, "0")).join(""));
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export function createProductionRelayRecipientBlocker(enabled: string | undefined, recipient: string | undefined): ProductionRelayRecipientGuard | undefined {
  if (enabled !== "true") return undefined;
  const blockedRecipient = recipientId(recipient);
  return {
    assertRecipient(to) {
      if (!blockedRecipient) throw new Error("WHATSAPP_TEST_RELAY_CONFIGURATION_INVALID");
      if (recipientId(to) === blockedRecipient) throw new Error("WHATSAPP_TEST_RECIPIENT_ROUTED_TO_CANDIDATE");
    }
  };
}

export type SplitTestWebhookResult = { production?: unknown; test?: unknown; error?: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };

export async function isolatedTestConversationKey(recipient: string | undefined, relaySecret: string | undefined): Promise<string | undefined> {
  const target = recipientId(recipient);
  if (!target || !relaySecret || relaySecret.trim().length < 32) return undefined;
  return `ISOLATED_TEST:${await signatureHex(relaySecret, `conversation\n${target}`)}`;
}

export function splitTestWebhookPayload(payload: unknown, recipient: string): SplitTestWebhookResult {
  const target = recipientId(recipient);
  if (!target || !isRecord(payload) || !Array.isArray(payload.entry)) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
  if (!hasOnlyKeys(payload, ["object", "entry"])) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };

  const productionEntries: MetaEntry[] = [];
  const testEntries: MetaEntry[] = [];
  let foundTestEvent = false;

  for (const rawEntry of payload.entry) {
    if (!isRecord(rawEntry) || !Array.isArray(rawEntry.changes)) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
    if (!hasOnlyKeys(rawEntry, ["id", "time", "changes"])) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
    const productionChanges: MetaChange[] = [];
    const testChanges: MetaChange[] = [];

    for (const rawChange of rawEntry.changes) {
      if (!isRecord(rawChange) || !hasOnlyKeys(rawChange, ["field", "value"])) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
      if (rawChange.field !== "messages") {
        productionChanges.push(rawChange as MetaChange);
        continue;
      }
      if (!isRecord(rawChange.value)) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };

      const value = rawChange.value as MetaValue;
      if (!hasOnlyKeys(value, ["messaging_product", "metadata", "contacts", "messages", "statuses", "errors"])) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
      if (value.messages !== undefined && !Array.isArray(value.messages)) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
      if (value.statuses !== undefined && !Array.isArray(value.statuses)) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
      if (value.contacts !== undefined && !Array.isArray(value.contacts)) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      if ([...messages, ...statuses].some((item) => !isRecord(item))) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
      if (messages.some((item) => !recipientId((item as Record<string, unknown>).from)) || statuses.some((item) => !recipientId((item as Record<string, unknown>).recipient_id))) return { error: "WHATSAPP_TEST_RELAY_PAYLOAD_UNCLASSIFIABLE" };
      const testMessages = messages.filter((item) => isRecord(item) && recipientId(item.from) === target);
      const productionMessages = messages.filter((item) => !isRecord(item) || recipientId(item.from) !== target);
      const testStatuses = statuses.filter((item) => isRecord(item) && recipientId(item.recipient_id) === target);
      const productionStatuses = statuses.filter((item) => !isRecord(item) || recipientId(item.recipient_id) !== target);
      if (testMessages.length === 0 && testStatuses.length === 0) {
        productionChanges.push(rawChange as MetaChange);
        continue;
      }

      foundTestEvent = true;
      const productionContacts = Array.isArray(value.contacts)
        ? value.contacts.filter((item) => isRecord(item) && recipientId(item.wa_id) !== undefined && recipientId(item.wa_id) !== target)
        : undefined;
      const productionValue: MetaValue = { ...value };
      if (Array.isArray(value.messages)) productionValue.messages = productionMessages;
      if (Array.isArray(value.statuses)) productionValue.statuses = productionStatuses;
      delete productionValue.errors;
      delete productionValue.contacts;
      if (productionContacts) productionValue.contacts = productionContacts;

      const testValue: MetaValue = { ...value };
      if (Array.isArray(value.messages)) testValue.messages = testMessages;
      if (Array.isArray(value.statuses)) testValue.statuses = testStatuses;
      delete testValue.contacts;
      delete testValue.errors;
      if (productionMessages.length > 0 || productionStatuses.length > 0) productionChanges.push({ ...rawChange, value: productionValue });
      testChanges.push({ ...rawChange, value: testValue });
    }

    if (productionChanges.length > 0) productionEntries.push({ ...rawEntry, changes: productionChanges });
    if (testChanges.length > 0) testEntries.push({ ...rawEntry, changes: testChanges });
  }

  if (!foundTestEvent) return { production: payload };
  const root = { ...(typeof payload.object === "string" ? { object: payload.object } : {}) };
  return {
    ...(productionEntries.length ? { production: { ...root, entry: productionEntries } } : {}),
    ...(testEntries.length ? { test: { ...root, entry: testEntries } } : {})
  };
}

export function isolatedTestRelayUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== RELAY_HOST || url.pathname !== RELAY_PATH || url.search || url.hash || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

export function anonymizeTestWebhookPayload(payload: unknown, recipient: string | undefined, conversationKey: string | undefined): unknown | undefined {
  const target = recipientId(recipient);
  if (!target || !conversationKey || !conversationKey.startsWith("ISOLATED_TEST:") || !isRecord(payload) || !Array.isArray(payload.entry) || !hasOnlyKeys(payload, ["object", "entry"])) return undefined;
  const entries: MetaEntry[] = [];
  let eventCount = 0;
  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes) || !hasOnlyKeys(entry, ["id", "time", "changes"])) return undefined;
    const changes: MetaChange[] = [];
    for (const change of entry.changes) {
      if (!isRecord(change) || change.field !== "messages" || !isRecord(change.value) || !hasOnlyKeys(change, ["field", "value"])) return undefined;
      const value = change.value;
      if (!hasOnlyKeys(value, ["messaging_product", "metadata", "contacts", "messages", "statuses", "errors"]) || value.errors !== undefined || value.contacts !== undefined) return undefined;
      if (value.messages !== undefined && !Array.isArray(value.messages)) return undefined;
      if (value.statuses !== undefined && !Array.isArray(value.statuses)) return undefined;
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      if ([...messages, ...statuses].some((item) => !isRecord(item))) return undefined;
      if (messages.some((message) => recipientId(message.from) !== target) || statuses.some((status) => recipientId(status.recipient_id) !== target)) return undefined;
      eventCount += messages.length + statuses.length;
      changes.push({ ...change, value: {
        ...value,
        ...(Array.isArray(value.messages) ? { messages: messages.map((message) => ({ ...message, from: conversationKey })) } : {}),
        ...(Array.isArray(value.statuses) ? { statuses: statuses.map((status) => ({ ...status, recipient_id: conversationKey })) } : {})
      } });
    }
    entries.push({ ...entry, changes });
  }
  if (!eventCount) return undefined;
  return { ...(typeof payload.object === "string" ? { object: payload.object } : {}), entry: entries };
}

export function validateAnonymizedTestWebhookPayload(payload: unknown, conversationKey: string | undefined): boolean {
  if (!conversationKey || !conversationKey.startsWith("ISOLATED_TEST:") || !isRecord(payload) || !Array.isArray(payload.entry) || !hasOnlyKeys(payload, ["object", "entry"])) return false;
  let eventCount = 0;
  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes) || !hasOnlyKeys(entry, ["id", "time", "changes"])) return false;
    for (const change of entry.changes) {
      if (!isRecord(change) || change.field !== "messages" || !isRecord(change.value) || !hasOnlyKeys(change, ["field", "value"])) return false;
      const value = change.value;
      if (!hasOnlyKeys(value, ["messaging_product", "metadata", "messages", "statuses"]) || value.contacts !== undefined || value.errors !== undefined) return false;
      if (value.messages !== undefined && !Array.isArray(value.messages)) return false;
      if (value.statuses !== undefined && !Array.isArray(value.statuses)) return false;
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      if ([...messages, ...statuses].some((item) => !isRecord(item))) return false;
      if (messages.some((message) => message.from !== conversationKey) || statuses.some((status) => status.recipient_id !== conversationKey)) return false;
      eventCount += messages.length + statuses.length;
    }
  }
  return eventCount > 0;
}

export type SignedTestRelayRequest = { url: string; init: RequestInit };

export async function createSignedTestRelayRequest(input: {
  url?: string;
  payload: unknown;
  relaySecret?: string;
  accessClientId?: string;
  accessClientSecret?: string;
  nowMs?: number;
}): Promise<SignedTestRelayRequest | undefined> {
  const url = isolatedTestRelayUrl(input.url);
  if (!url || !input.relaySecret?.trim() || input.relaySecret.trim().length < 32 || !input.accessClientId?.trim() || !input.accessClientSecret?.trim()) return undefined;
  const body = JSON.stringify(input.payload);
  const timestamp = String(Math.floor((input.nowMs ?? Date.now()) / 1000));
  const signature = await signatureHex(input.relaySecret, `${timestamp}\n${body}`);
  return {
    url,
    init: {
      method: "POST",
      redirect: "manual",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "CF-Access-Client-Id": input.accessClientId,
        "CF-Access-Client-Secret": input.accessClientSecret,
        "x-gfs-test-relay-timestamp": timestamp,
        "x-gfs-test-relay-signature": `sha256=${signature}`
      },
      body
    }
  };
}

export async function validateSignedTestRelayRequest(input: {
  rawBody: ArrayBuffer;
  timestamp?: string | null;
  signature?: string | null;
  relaySecret?: string;
  nowSeconds?: number;
}): Promise<boolean> {
  if (!input.relaySecret || input.relaySecret.trim().length < 32 || !input.timestamp || !input.signature || !/^\d{10}$/.test(input.timestamp)) return false;
  const timestamp = Number(input.timestamp);
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (timestamp > now + 30 || now - timestamp > RELAY_SIGNATURE_TTL_SECONDS) return false;
  const supplied = input.signature.startsWith("sha256=") ? input.signature.slice(7) : "";
  if (!/^[a-f0-9]{64}$/.test(supplied)) return false;
  const raw = new TextDecoder().decode(input.rawBody);
  const expected = await signatureHex(input.relaySecret, `${input.timestamp}\n${raw}`);
  return constantTimeEqual(expected, supplied);
}
