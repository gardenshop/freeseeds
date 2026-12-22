// GFS-WA-QA-001. Restricted real-Meta transport for handset QA. Off unless QA_TRANSPORT is "meta_test"; with anything
// missing or wrong, nothing leaves the Worker and the mock stays in charge of refusing it.
import { productionIdentifiersIn, webhookParties } from "./isolation";

/** Phone Number IDs the business portfolio offers a new app that are not ours to test with. */
export const FORBIDDEN_TEST_SENDERS = ["856755960854355", "870701809469791", "1323932417479627"] as const;

type Env = Record<string, unknown>;
const text = (env: Env, name: string) => (typeof env[name] === "string" ? String(env[name]) : "");
const hashes = (env: Env) => text(env, "QA_RECIPIENT_SHA256").split(",").map((value) => value.trim()).filter(Boolean);

export const metaTestRequested = (env: Env) => text(env, "QA_TRANSPORT") === "meta_test";

export function metaTestProblems(env: Env, now = Date.now()): string[] {
  const problems: string[] = [], phone = text(env, "QA_TEST_PHONE_NUMBER_ID");
  if (!/^\d{10,20}$/.test(phone)) problems.push("TEST_PHONE_NUMBER_ID_MISSING");
  if ((FORBIDDEN_TEST_SENDERS as readonly string[]).includes(phone) || productionIdentifiersIn(phone).length) problems.push("TEST_SENDER_FORBIDDEN");
  if (text(env, "META_PHONE_NUMBER_ID") !== phone) problems.push("SENDER_MISMATCH");
  const allowed = hashes(env);
  if (!allowed.length || allowed.length > 5 || allowed.some((value) => !/^[0-9a-f]{64}$/.test(value))) problems.push("RECIPIENT_ALLOWLIST_INVALID");
  if (text(env, "QA_ZERO_CHARGE_CONFIRMED") !== "NO_PAYMENT_METHOD") problems.push("ZERO_CHARGE_NOT_CONFIRMED");
  const until = Date.parse(text(env, "QA_SEND_UNTIL"));
  if (!(until > now && until - now <= 4 * 3_600_000)) problems.push("SEND_WINDOW_CLOSED");
  if (!text(env, "META_ACCESS_TOKEN") || !text(env, "META_APP_SECRET")) problems.push("QA_APP_SECRETS_MISSING");
  return problems;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function isTestRecipient(env: Env, party: string): Promise<boolean> {
  return hashes(env).includes(await sha256Hex(party.replace(/^\+/, "")));
}

/** May this exact outbound request go to Meta? Templates and every unlisted path, host and recipient are refused. */
export async function mayReachMeta(env: Env, url: URL, method: string, body: unknown, now = Date.now()): Promise<boolean> {
  if (!metaTestRequested(env) || metaTestProblems(env, now).length || url.protocol !== "https:") return false;
  if (method === "GET") return (url.hostname === "graph.facebook.com" && /^\/v\d+\.\d+\/\d+$/.test(url.pathname)) || url.hostname === "lookaside.fbsbx.com";
  if (method !== "POST" || url.hostname !== "graph.facebook.com") return false;
  const match = /^\/v\d+\.\d+\/(\d+)\/(messages|media)$/.exec(url.pathname);
  if (!match || match[1] !== text(env, "QA_TEST_PHONE_NUMBER_ID")) return false;
  if (match[2] === "media") return true;
  if (typeof body !== "string") return false;
  let message: { to?: unknown; type?: unknown; status?: unknown };
  try { message = JSON.parse(body) as typeof message; } catch { return false; }
  if (message.status === "read" && message.to === undefined) return true;
  return ["text", "interactive", "image", "document"].includes(String(message.type ?? "text"))
    && typeof message.to === "string" && await isTestRecipient(env, message.to);
}

async function hmac(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return `sha256=${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

type Value = { messages?: Array<Record<string, unknown>>; statuses?: Array<Record<string, unknown>> };

export type Inbound = { kind: "refused"; reason: string } | { kind: "billable" } | { kind: "forward"; body: string; signature: string };

/**
 * Checks Meta's signature and the sender, then gives the unmodified production code what it needs to answer for free:
 * a synthetic ad referral on messages and a synthetic free-entry price on statuses. A status Meta marks billable is
 * never rewritten. These fixtures are not billing evidence.
 */
export async function prepareInbound(env: Env, raw: string, signature: string, now = Date.now()): Promise<Inbound> {
  if (signature !== await hmac(text(env, "META_APP_SECRET"), raw)) return { kind: "refused", reason: "SIGNATURE_INVALID" };
  let payload: { entry?: Array<{ changes?: Array<{ value?: Value }> }> };
  try { payload = JSON.parse(raw) as typeof payload; } catch { return { kind: "refused", reason: "JSON_INVALID" }; }
  for (const party of webhookParties(payload)) if (!await isTestRecipient(env, party)) return { kind: "refused", reason: "WA_QA_RECIPIENT_NOT_ALLOWLISTED" };
  for (const entry of payload.entry ?? []) for (const change of entry.changes ?? []) {
    for (const message of change.value?.messages ?? []) message.referral ??= { source_type: "ad", source_id: "qa-synthetic-ad", ctwa_clid: "qa-synthetic-click" };
    for (const status of change.value?.statuses ?? []) {
      if ((status.pricing as { billable?: unknown } | undefined)?.billable === true) return { kind: "billable" };
      if (status.status === "sent" || status.status === "delivered") {
        status.pricing = { billable: false, pricing_model: "PMP", type: "free_entry_point", category: "referral_conversion" };
        status.conversation = { id: "qa-handset-conversation", origin: { type: "referral_conversion" }, expiration_timestamp: String(Math.floor(now / 1000) + 3600) };
      }
    }
  }
  const body = JSON.stringify(payload);
  return { kind: "forward", body, signature: await hmac(text(env, "META_APP_SECRET"), body) };
}
