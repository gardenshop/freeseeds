// GFS-WA-UNIFIED-ORDER-FLOW-001. One order engine and database serve two WhatsApp numbers. Each number keeps its own
// chat (state, free-window evidence, service window) for the same customer; replies leave from the number the customer
// last wrote to; every order records the number it was placed on. Inert unless COEX_PHONE_NUMBER_ID is configured.
import { orderChatWaIdSql } from "@gfs/core";

export type Channel = "PRIMARY" | "COEX";

export async function activeChannel(db: D1Database, waId: string): Promise<Channel> {
  const row = await db.prepare("SELECT channel FROM conversation_channels WHERE wa_id=?").bind(waId).first<{ channel: Channel }>();
  return row?.channel ?? "PRIMARY";
}

/** Records which number each ad click arrived on. The first record wins. */
export async function recordClickChannels(db: D1Database, events: ReadonlyArray<{ payload: unknown }>, channel: Channel): Promise<void> {
  for (const event of events) {
    const clid = (event.payload as { referral?: { ctwa_clid?: unknown } } | null)?.referral?.ctwa_clid;
    if (typeof clid === "string" && clid) await db.prepare("INSERT OR IGNORE INTO ctwa_click_channels(ctwa_clid,channel,created_at) VALUES(?,?,?)").bind(clid, channel, new Date().toISOString()).run();
  }
}

/** Records the number of the order the chat is on. The first record wins. */
export async function tagOrderChannel(db: D1Database, waId: string, phoneNumberIds: Record<Channel, string>): Promise<void> {
  const channel = await activeChannel(db, waId);
  await db.prepare(`INSERT OR IGNORE INTO order_channels(order_id,channel,phone_number_id,created_at)
    SELECT o.id,?,?,? FROM whatsapp_conversations c JOIN orders o ON o.id=json_extract(c.state_data,'$.orderId') WHERE c.wa_id=?`)
    .bind(channel, phoneNumberIds[channel], new Date().toISOString(), waId).run();
}

/**
 * Loads the chat of the number an order was placed on before anything about that order is sent, so the message leaves
 * from that number and is judged by that number's free window. Takes an order or order-intent id. An order with no
 * record predates the second number, unless the current chat is still on it (recorded just after its first replies).
 */
export async function useOrderChat(db: D1Database, id: string, phoneNumberIds: Record<Channel, string>): Promise<void> {
  const order = await db.prepare(`SELECT o.id,${orderChatWaIdSql("c")} AS wa_id,(SELECT oc.channel FROM order_channels oc WHERE oc.order_id=o.id) AS channel
    FROM orders o JOIN customers c ON c.id=o.customer_id
    WHERE o.id=? OR o.id=(SELECT order_id FROM order_confirmation_intents WHERE intent_id=?) LIMIT 1`).bind(id, id).first<{ id: string; wa_id: string | null; channel: Channel | null }>();
  if (!order?.wa_id) return;
  if (!order.channel && await db.prepare("SELECT 1 AS yes FROM whatsapp_conversations WHERE wa_id=? AND json_extract(state_data,'$.orderId')=?").bind(order.wa_id, order.id).first()) return;
  await switchChannel(db, order.wa_id, order.channel ?? "PRIMARY", phoneNumberIds);
}

/**
 * Parks the chat of the other number and loads this number's chat into the customer's conversation row. The row keeps
 * its id, so everything that references it still does. A number not seen before starts as a new chat.
 */
export async function switchChannel(db: D1Database, waId: string, to: Channel, phoneNumberIds: Record<Channel, string>): Promise<void> {
  const from = await activeChannel(db, waId);
  if (from === to) return;
  await tagOrderChannel(db, waId, phoneNumberIds);
  const now = new Date().toISOString();
  const parked = (column: string, fallback: string) => `COALESCE((SELECT ${column} FROM conversation_channel_state WHERE wa_id=whatsapp_conversations.wa_id AND channel=?),${fallback})`;
  await db.batch([
    db.prepare(`INSERT OR REPLACE INTO conversation_channel_state(wa_id,channel,state,state_data,last_inbound_message_id,last_inbound_at,updated_at)
      SELECT wa_id,?,state,state_data,last_inbound_message_id,last_inbound_at,? FROM whatsapp_conversations WHERE wa_id=?`).bind(from, now, waId),
    db.prepare(`UPDATE whatsapp_conversations SET state=${parked("state", "'NEW'")},state_data=${parked("state_data", "'{}'")},
      last_inbound_message_id=${parked("last_inbound_message_id", "NULL")},last_inbound_at=${parked("last_inbound_at", "NULL")},updated_at=? WHERE wa_id=?`)
      .bind(to, to, to, to, now, waId),
    db.prepare("INSERT OR REPLACE INTO conversation_channels(wa_id,channel,updated_at) VALUES(?,?,?)").bind(waId, to, now)
  ]);
}

/** Every send goes through the provider of the number the recipient's chat is on; inbound media is read with whichever can. */
export function routeByChannel<T extends object>(primary: T, coex: T, channelOf: (to: string) => Promise<Channel>): T {
  return new Proxy(primary, {
    get(target, property) {
      const value = Reflect.get(target, property) as unknown;
      if (typeof value !== "function" || typeof property !== "string") return value;
      const call = (provider: T, args: unknown[]) => (Reflect.get(provider, property) as (...input: unknown[]) => unknown).apply(provider, args);
      if (property.startsWith("send")) return async (...args: unknown[]) => call((await channelOf(String(args[0]))) === "COEX" ? coex : primary, args);
      if (property === "downloadMedia") return async (...args: unknown[]) => { try { return await call(primary, args); } catch { return call(coex, args); } };
      return (...args: unknown[]) => call(primary, args);
    }
  });
}

export type Admission = { allowed: ReadonlySet<string>; publicLeads: boolean; keywords: readonly string[]; adSourceIds: readonly string[] };

type Change = { field?: string; value?: Record<string, unknown> };
const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

/**
 * The coexistence number is also used for ordinary chats. Only automation leads are passed on, so nothing about anyone
 * else is stored: a customer with a chat on this number, a start keyword, or an approved ad referral; before public
 * launch, additionally only allowlisted testers. History and contact sync are always dropped.
 */
export async function admitCoexistencePayload(db: D1Database, payload: unknown, admission: Admission): Promise<unknown> {
  const known = new Map<string, boolean>();
  const hasChat = async (waId: string): Promise<boolean> => {
    if (!known.has(waId)) {
      const row = await db.prepare(`SELECT 1 AS yes FROM conversation_channels a JOIN whatsapp_conversations c ON c.wa_id=a.wa_id WHERE a.wa_id=? AND a.channel='COEX' AND c.state<>'NEW'
        UNION ALL SELECT 1 FROM conversation_channel_state WHERE wa_id=? AND channel='COEX' LIMIT 1`).bind(waId, waId).first();
      known.set(waId, Boolean(row));
    }
    return known.get(waId)!;
  };
  const permitted = (waId: string) => waId !== "" && (admission.publicLeads || admission.allowed.has(waId));
  const entries = (payload as { entry?: Array<{ changes?: Change[] }> } | null)?.entry ?? [];
  const output: Array<{ changes: Change[] }> = [];
  for (const entry of entries) {
    const changes: Change[] = [];
    for (const change of entry.changes ?? []) {
      if (change.field === "history" || change.field === "smb_app_state_sync") continue;
      const value: Record<string, unknown> = { ...(change.value ?? {}) };
      const people = new Set<string>();
      const messages: unknown[] = [];
      for (const message of (value.messages ?? []) as Array<{ from?: unknown; text?: { body?: string }; referral?: { source_type?: string; source_id?: string } }>) {
        const waId = digits(message.from);
        if (!permitted(waId)) continue;
        const text = message.text?.body?.trim().toLowerCase() ?? "";
        const fromAd = message.referral?.source_type === "ad" && (admission.adSourceIds.includes("*") || admission.adSourceIds.includes(message.referral.source_id ?? ""));
        if (fromAd || admission.keywords.includes("*") || (text && admission.keywords.includes(text)) || await hasChat(waId)) { messages.push(message); people.add(waId); }
      }
      const statuses: unknown[] = [];
      for (const status of (value.statuses ?? []) as Array<{ recipient_id?: unknown }>) {
        const waId = digits(status.recipient_id);
        if (permitted(waId) && await hasChat(waId)) statuses.push(status);
      }
      const echoes: unknown[] = [];
      for (const echo of (value.message_echoes ?? []) as Array<{ to?: unknown }>) {
        const waId = digits(echo.to);
        if (permitted(waId) && await hasChat(waId)) echoes.push(echo);
      }
      if (value.messages) value.messages = messages;
      if (value.statuses) value.statuses = statuses;
      if (value.message_echoes) value.message_echoes = echoes;
      if (value.contacts) value.contacts = (value.contacts as Array<{ wa_id?: unknown }>).filter((contact) => people.has(digits(contact.wa_id)));
      if (messages.length || statuses.length || echoes.length || change.field === "account_update") changes.push({ ...change, value });
    }
    if (changes.length) output.push({ ...entry, changes });
  }
  return { ...(payload as object), entry: output };
}
