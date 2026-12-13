// Ad-measurement opt-out. Separate from payment_reminder_v2_opt_outs on purpose: that list also blocks
// free messages to the customer, and opting out of ad measurement must not stop order communications.
export const AD_OPT_OUT_ENTITY = "AD_MEASUREMENT_OPT_OUT";

const AD_OPT_OUT_WORDS = new Set(["STOP", "STOP ADS", "UNSUBSCRIBE", "اسٹاپ", "سٹاپ", "اشتہار بند", "اشتہار بند کریں"]);

/** The whole message must be the request, so an address or name that contains a word is never read as one. */
export function isAdOptOutText(text: unknown): boolean {
  if (typeof text !== "string") return false;
  return AD_OPT_OUT_WORDS.has(text.trim().replace(/[.!۔]+$/, "").trim().replace(/\s+/g, " ").toUpperCase());
}

export type AdOptOutEvent = { id: string; from: string; payload?: unknown };

/** Records every opt-out request in a webhook batch. Safe to repeat. A write failure throws so Meta redelivers. */
export async function recordAdOptOuts(db: D1Database, events: AdOptOutEvent[], now = new Date()): Promise<number> {
  let recorded = 0;
  for (const event of events) {
    if (!isAdOptOutText((event.payload as { text?: { body?: unknown } } | undefined)?.text?.body)) continue;
    // Stored exactly as the customer and conversation rows store it, so the sender can match it.
    const waId = event.from;
    if (!waId) continue;
    await db.prepare(`INSERT INTO audit_log(id,action,actor_type,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?,'AD_MEASUREMENT_OPTED_OUT','CUSTOMER',?,?,?,'{"source":"WHATSAPP"}',?
      WHERE NOT EXISTS(SELECT 1 FROM audit_log WHERE entity_type=? AND entity_id=?)`)
      .bind(crypto.randomUUID(), AD_OPT_OUT_ENTITY, waId, event.id, now.toISOString(), AD_OPT_OUT_ENTITY, waId).run();
    recorded += 1;
  }
  return recorded;
}
