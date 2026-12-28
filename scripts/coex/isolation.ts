// GFS-WA-COEX-005. Fail-closed checks for the independent coexistence staging Worker.
// Reuses the production-identifier list of the QA harness so one list guards both environments.
import { PRODUCTION_IDENTIFIERS, productionIdentifiersIn } from "../qa/isolation";

export { PRODUCTION_IDENTIFIERS, productionIdentifiersIn };

/** Phone number ids of the production sender. A coexistence deployment refuses any payload or config that names them. */
export const PRODUCTION_PHONE_NUMBER_IDS = ["1323932417479627"] as const;

const digitsOnly = (value: string) => value.replace(/\D/g, "");

export function coexEnvironmentProblems(env: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const strings = Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  for (const [name, value] of strings) if (productionIdentifiersIn(value).length) problems.push(`PRODUCTION_IDENTIFIER_IN:${name}`);
  if (env.GFS_ENVIRONMENT !== "COEX_STAGING") problems.push("ENVIRONMENT_IS_NOT_COEX_STAGING");
  if (env.META_CAPI_ENABLED !== "false") problems.push("CAPI_MUST_BE_DISABLED");
  if (env.META_DATASET_ID) problems.push("DATASET_MUST_BE_ABSENT");
  if (typeof env.COEX_CONTROL_KEY !== "string" || env.COEX_CONTROL_KEY.length < 32) problems.push("CONTROL_KEY_MISSING");
  const secondary = typeof env.COEX_SECONDARY_PHONE_NUMBER_ID === "string" ? env.COEX_SECONDARY_PHONE_NUMBER_ID : "";
  if (!/^\d{10,20}$/.test(secondary)) problems.push("SECONDARY_PHONE_NUMBER_ID_MISSING");
  else if ((PRODUCTION_PHONE_NUMBER_IDS as readonly string[]).includes(secondary)) problems.push("SECONDARY_IS_THE_PRODUCTION_NUMBER");
  if (env.META_PHONE_NUMBER_ID !== secondary) problems.push("META_PHONE_NUMBER_ID_IS_NOT_THE_SECONDARY");
  if (typeof env.META_APP_SECRET !== "string" || env.META_APP_SECRET.length < 16) problems.push("WEBHOOK_SIGNATURE_SECRET_MISSING");
  const contacts = typeof env.COEX_TEST_CONTACTS === "string" ? env.COEX_TEST_CONTACTS.split(",").map((c) => digitsOnly(c.trim())).filter(Boolean) : [];
  if (!contacts.length) problems.push("TEST_CONTACT_ALLOWLIST_MISSING");
  if (contacts.some((c) => c.length < 7 || c.length > 15)) problems.push("TEST_CONTACT_MALFORMED");
  if (env.WHATSAPP_REACTIVE_RESPONSE_ENABLED !== "false") problems.push("PAID_REPLIES_MUST_BE_OFF");
  if (env.TESTER_PAID_ALLOWANCE_ENABLED === "true") problems.push("PAID_TESTER_ALLOWANCE_MUST_BE_OFF");
  // The human-ownership outbound guard is active only with coexistence on (GFS-WA-COEX-006), so order-intent automation needs it.
  if (env.ORDER_INTENT_AUTOMATION_ENABLED === "true" && env.COEX_ENABLED !== "true") problems.push("REMINDERS_OFF_UNTIL_HUMAN_OWNERSHIP_GUARD_EXISTS");
  if (env.WHATSAPP_TEST_MODE === "true") problems.push("GLOBAL_TEST_MODE_MUST_BE_OFF");
  if (env.COEX_TESTER_FREE_TIER_ENABLED === "true") {
    // GFS-WA-COEX-011: the free allowance needs its own meter target and a bounded cap; anything else refuses to serve.
    if (typeof env.COEX_WABA_ID !== "string" || !/^\d{10,20}$/.test(env.COEX_WABA_ID)) problems.push("TESTER_FREE_TIER_WABA_MISSING");
    const cap = Number(env.COEX_TESTER_FREE_TIER_MONTHLY_CAP ?? "50");
    if (!Number.isInteger(cap) || cap < 1 || cap > 200) problems.push("TESTER_FREE_TIER_CAP_INVALID");
    if (typeof env.COEX_BUSINESS_NUMBER !== "string" || !digitsOnly(env.COEX_BUSINESS_NUMBER)) problems.push("TESTER_FREE_TIER_BUSINESS_NUMBER_MISSING");
  }
  return problems;
}

/** Phone number ids named in any webhook change (messages, echoes, history, state sync, account updates). */
export function webhookPhoneNumberIds(payload: unknown): string[] {
  const ids: string[] = [];
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: { metadata?: { phone_number_id?: unknown } } }> }> } | null)?.entry ?? [];
  for (const entry of entries) for (const change of entry.changes ?? []) {
    const id = change.value?.metadata?.phone_number_id;
    if (id !== undefined) ids.push(String(id));
  }
  return ids;
}

/** Returns a refusal code when the payload belongs to the production number or to no known number. */
export function coexWebhookRefusal(payload: unknown, secondaryPhoneNumberId: string): string | null {
  const ids = webhookPhoneNumberIds(payload);
  if (ids.some((id) => (PRODUCTION_PHONE_NUMBER_IDS as readonly string[]).includes(id))) return "COEX_PRODUCTION_NUMBER_REJECTED";
  if (ids.some((id) => id !== secondaryPhoneNumberId)) return "COEX_PHONE_NUMBER_ID_MISMATCH";
  return null;
}

type PartyValue = {
  messages?: Array<{ from?: unknown }>;
  contacts?: Array<{ wa_id?: unknown }>;
  statuses?: Array<{ recipient_id?: unknown }>;
  message_echoes?: Array<{ from?: unknown; to?: unknown }>;
  state_sync?: Array<{ contact?: { phone_number?: unknown } }>;
};

/** Every person a webhook names: message senders, contacts, status recipients, echo parties, synced contacts. */
export function webhookParties(payload: unknown): string[] {
  const parties: string[] = [];
  const add = (value: unknown) => { if (value !== undefined && value !== null && String(value) !== "") parties.push(digitsOnly(String(value))); };
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: PartyValue }> }> } | null)?.entry ?? [];
  for (const entry of entries) for (const change of entry.changes ?? []) {
    const value = change.value ?? {};
    for (const m of value.messages ?? []) add(m.from);
    for (const c of value.contacts ?? []) add(c.wa_id);
    for (const s of value.statuses ?? []) add(s.recipient_id);
    for (const e of value.message_echoes ?? []) { add(e.from); add(e.to); }
    for (const s of value.state_sync ?? []) add(s.contact?.phone_number);
  }
  return parties;
}

/**
 * GFS-WA-COEX-010: staging stores nothing about people outside the test allowlist. A payload that names any
 * other person is acknowledged and dropped before the production handler sees it. The business number itself is allowed.
 */
export function coexPartyRefusal(payload: unknown, allowedContacts: readonly string[], businessNumber: string): string | null {
  const allowed = new Set(allowedContacts.map(digitsOnly).filter(Boolean));
  const business = digitsOnly(businessNumber);
  if (business) allowed.add(business);
  return webhookParties(payload).some((party) => !allowed.has(party)) ? "COEX_PARTY_NOT_ALLOWLISTED" : null;
}

export type OutboundCall = { url: string; method: string; body: string };

/**
 * Every outbound request from the staging Worker. Returns a refusal code, or null when the call is allowed.
 * Only the Graph API, only the secondary number, only allowlisted recipients, never a template (paid, proactive).
 */
export function coexOutboundRefusal(call: OutboundCall, secondaryPhoneNumberId: string, allowedRecipients: readonly string[]): string | null {
  let url: URL;
  try { url = new URL(call.url); } catch { return "COEX_OUTBOUND_URL_INVALID"; }
  // Inbound media (payment receipts) is downloaded from Meta's media host, named by the Graph media lookup: read-only.
  if (url.protocol === "https:" && url.hostname === "lookaside.fbsbx.com" && call.method === "GET") return null;
  if (url.protocol !== "https:" || url.hostname !== "graph.facebook.com") return "COEX_OUTBOUND_HOST_FORBIDDEN";
  if (productionIdentifiersIn(call.url).length || productionIdentifiersIn(call.body).length) return "COEX_OUTBOUND_PRODUCTION_IDENTIFIER";
  const sendPath = new RegExp(`^/v\\d+\\.\\d+/${secondaryPhoneNumberId}/messages$`);
  const mediaUpload = new RegExp(`^/v\\d+\\.\\d+/${secondaryPhoneNumberId}/media$`);
  if (call.method === "GET" && /^\/v\d+\.\d+\/\d+$/.test(url.pathname)) return null; // read-only media metadata lookup
  if (mediaUpload.test(url.pathname) && call.method === "POST") return null;
  if (!sendPath.test(url.pathname) || call.method !== "POST") return "COEX_OUTBOUND_PATH_FORBIDDEN";
  let message: { to?: unknown; type?: unknown; status?: unknown };
  try { message = JSON.parse(call.body) as typeof message; } catch { return "COEX_OUTBOUND_BODY_INVALID"; }
  if (message.status === "read") return null; // read receipt for an inbound message
  if (message.type === "template") return "COEX_OUTBOUND_TEMPLATE_FORBIDDEN";
  const to = digitsOnly(String(message.to ?? ""));
  if (!to || !allowedRecipients.map(digitsOnly).includes(to)) return "COEX_OUTBOUND_RECIPIENT_NOT_ALLOWLISTED";
  return null;
}
