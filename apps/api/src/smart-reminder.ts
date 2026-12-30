// GFS-SMART-REMINDER-001. At most one follow-up per customer in a bounded A/B experiment on the second number.
// Off unless the D1 configuration row `reminder.smart` turns it on; setting mode OFF stops it at once, with no deploy.
// It decides who is due. Sending goes through the shared reply sender as a proactive message, so only a customer with
// Meta's recorded free ad-window proof and an open 24-hour window can ever be messaged. The monthly quota is never used.

export const SMART_REMINDER_KEY = "reminder.smart";
export type Segment = "NOT_STARTED" | "INCOMPLETE" | "ADVANCE_PENDING";
export type SmartReminderSwitch = { mode: "TESTER" | "ON"; experiment: string; from: number; until: number; testerDelayMinutes?: number };

const DELAY_MS: Record<Segment, number> = { NOT_STARTED: 30 * 60_000, INCOMPLETE: 30 * 60_000, ADVANCE_PENDING: 2 * 3_600_000 };
const WINDOW_MS = 24 * 3_600_000;
const RECENT_ORDER_MS = 7 * 24 * 3_600_000;
const MAX_PER_RUN = 20;

/** Anything missing, unreadable or outside the experiment dates is off. */
export async function smartReminderSwitch(db: D1Database, now: Date): Promise<SmartReminderSwitch | undefined> {
  const row = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(SMART_REMINDER_KEY).first<{ value: string }>();
  if (!row) return undefined;
  let value: Record<string, unknown>;
  try { value = JSON.parse(row.value) as Record<string, unknown>; } catch { return undefined; }
  const from = Date.parse(String(value?.from ?? "")), until = Date.parse(String(value?.until ?? ""));
  const experiment = typeof value?.experiment === "string" ? value.experiment : "";
  if ((value?.mode !== "TESTER" && value?.mode !== "ON") || !experiment || !Number.isFinite(from) || !Number.isFinite(until) || now.getTime() < from || now.getTime() >= until) return undefined;
  const testerDelayMinutes = Number(value.testerDelayMinutes);
  return { mode: value.mode, experiment, from, until, ...(Number.isFinite(testerDelayMinutes) && testerDelayMinutes >= 1 ? { testerDelayMinutes } : {}) };
}

const rtl = (text: string) => `\u200F${text}`, ltr = (text: string) => `\u200E${text}`;

/** The owner's wording. No prices, offers or urgency. */
export function smartReminderContent(segment: Segment): { body: string; cta?: string } {
  if (segment === "NOT_STARTED") return { body: [rtl("🌱 اپنے گھر کو سرسبز اور خوبصورت بنائیں!"), rtl("اپنے پسندیدہ بیج منتخب کرنے کے لیے نیچے بٹن دبائیں۔"), "", ltr("Start your home garden today. Select your seeds below.")].join("\n"), cta: "Order Now | آرڈر کریں" };
  if (segment === "INCOMPLETE") return { body: [rtl("کیا آپ اپنا آرڈر مکمل کرنا چاہیں گے؟"), ltr("Would you like to complete your seed order?")].join("\n"), cta: "Complete Order|آرڈر مکمل کریں" };
  return { body: [rtl("آپ کے آرڈر کی ادائیگی ابھی باقی ہے۔ اگر ادائیگی کر چکے ہیں تو رسید ارسال کریں۔"), ltr("Your order is awaiting payment. If already paid, please share your receipt.")].join("\n") };
}

export type SmartReminder = { waId: string; segment: Segment; locale: "en" | "ur"; inboundId: string; key: string; orderId?: string };
export type SmartReminderPorts = {
  tester?: string;
  /** Checked at the moment of sending, the same way for both groups: free proof, window and no staff handling. */
  eligible(waId: string, locale: "en" | "ur"): Promise<boolean>;
  send(reminder: SmartReminder): Promise<{ sent: boolean }>;
  /** The random draw: true = remind, false = hold out. */
  remind(): boolean;
};

type Draft = { wa_id: string; locale: "en" | "ur"; created_at: string; updated_at: string; form_at: string | null; order_id: string | null; chat_state: string; last_inbound_at: string | null; last_inbound_message_id: string | null };

export async function runSmartReminders(db: D1Database, ports: SmartReminderPorts, now: Date): Promise<{ sent: number; heldOut: number; notSent: number }> {
  const counts = { sent: 0, heldOut: 0, notSent: 0 };
  const settings = await smartReminderSwitch(db, now);
  if (!settings) return counts;
  const at = now.getTime();
  // Drafts of chats on the second number whose stored pricing proof is a free entry point. Direct customers never match.
  const rows = (await db.prepare(`SELECT d.wa_id,d.locale,d.created_at,d.updated_at,d.order_id,c.state AS chat_state,c.last_inbound_at,c.last_inbound_message_id,
      (SELECT MAX(e.last_at) FROM whatsapp_flow_events e WHERE e.token_hash=d.token_hash AND e.event IN ('OPENED','SHOWN')) AS form_at
    FROM whatsapp_flow_drafts d JOIN whatsapp_conversations c ON c.wa_id=d.wa_id JOIN conversation_channels ch ON ch.wa_id=d.wa_id AND ch.channel='COEX'
    WHERE d.created_at>=? AND CASE WHEN json_valid(c.state_data) THEN json_extract(c.state_data,'$.freeMessagingEvidence.pricing.basis') END='FEP'
    ORDER BY d.created_at DESC LIMIT 300`).bind(new Date(Math.max(settings.from, at - WINDOW_MS - DELAY_MS.ADVANCE_PENDING)).toISOString()).all<Draft>()).results ?? [];
  const chats = new Map<string, Draft[]>();
  for (const row of rows) chats.set(row.wa_id, [...(chats.get(row.wa_id) ?? []), row]);

  for (const [waId, drafts] of chats) {
    if (counts.sent + counts.notSent >= MAX_PER_RUN) break;
    const tester = Boolean(ports.tester) && waId === ports.tester;
    if (settings.mode === "TESTER" && !tester) continue;
    const latest = drafts[0]!;
    if (!latest.last_inbound_message_id) continue;
    // A customer who already has an order in this window is only ever reminded about its payment.
    const ordered = drafts.find((draft) => draft.order_id);
    let segment: Segment, anchor: number, orderId: string | undefined, sessionStart = latest.created_at;
    if (ordered && (!tester || ordered === latest)) {
      const order = await db.prepare(`SELECT o.created_at FROM orders o JOIN payments p ON p.order_id=o.id
        WHERE o.id=? AND o.state='PAYMENT_PENDING' AND o.payment_status='PENDING' AND o.test_order=0 AND o.archived_at IS NULL AND o.cancelled_at IS NULL
          AND p.method IN ('JAZZCASH','EASYPAISA','BANK_TRANSFER') AND p.review_state='PENDING'
          AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id)
          AND NOT EXISTS(SELECT 1 FROM cod_order_details x WHERE x.order_id=o.id)
          AND NOT EXISTS(SELECT 1 FROM order_intent_reviews v WHERE v.order_id=o.id AND v.resolved_at IS NULL AND v.reason='LATE_PAYMENT_EVIDENCE')
          AND NOT EXISTS(SELECT 1 FROM unmatched_payment_receipts u WHERE u.wa_id=? AND u.created_at>=o.created_at)`).bind(ordered.order_id, waId).first<{ created_at: string }>();
      if (!order) continue;
      segment = "ADVANCE_PENDING"; anchor = Date.parse(order.created_at); orderId = ordered.order_id!; sessionStart = ordered.created_at;
    } else {
      if (latest.chat_state !== "LANGUAGE") continue;
      // Started = the form asked our endpoint for a screen or saved a choice.
      const activeAt = drafts.reduce((latestAt, draft) => Math.max(latestAt, Date.parse(draft.form_at ?? "") || 0, draft.updated_at > draft.created_at ? Date.parse(draft.updated_at) : 0), 0);
      segment = activeAt ? "INCOMPLETE" : "NOT_STARTED";
      anchor = Math.max(activeAt, Date.parse(latest.updated_at), Date.parse(latest.last_inbound_at ?? "") || 0);
      if (!tester && await db.prepare("SELECT 1 AS yes FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=? AND o.created_at>=? LIMIT 1").bind(waId, new Date(at - RECENT_ORDER_MS).toISOString()).first()) continue;
    }
    const delay = tester && settings.testerDelayMinutes ? settings.testerDelayMinutes * 60_000 : DELAY_MS[segment];
    if (!Number.isFinite(anchor) || anchor < settings.from || at - anchor < delay || at - anchor >= WINDOW_MS) continue;

    // One per customer per experiment. The tester may see each of the three once.
    const dedupeKey = tester ? `${settings.experiment}:${waId}:${segment}` : `${settings.experiment}:${waId}`;
    if (await db.prepare("SELECT 1 AS yes FROM smart_reminders WHERE dedupe_key=?").bind(dedupeKey).first()) continue;
    const excluded = await db.prepare(`SELECT
        EXISTS(SELECT 1 FROM payment_reminder_v2_opt_outs x WHERE x.wa_id=?1 OR x.customer_id IN (SELECT id FROM customers WHERE wa_id=?1)) AS opted_out,
        EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='AD_MEASUREMENT_OPT_OUT' AND a.entity_id=?1) AS stopped,
        EXISTS(SELECT 1 FROM coex_conversation_control k WHERE k.wa_id=?1 AND k.last_echo_at>=?2) AS staffed`)
      .bind(waId, sessionStart).first<{ opted_out: number; stopped: number; staffed: number }>();
    if (!excluded || Number(excluded.opted_out) || Number(excluded.stopped) || Number(excluded.staffed)) continue;
    const locale = latest.locale;
    if (!await ports.eligible(waId, locale)) continue;

    const arm = tester ? "TESTER" : ports.remind() ? "REMIND" : "HOLDOUT";
    const id = crypto.randomUUID(), stamp = now.toISOString();
    const claim = await db.prepare("INSERT OR IGNORE INTO smart_reminders(id,dedupe_key,experiment,wa_id,segment,arm,status,order_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .bind(id, dedupeKey, settings.experiment, waId, segment, arm, arm === "HOLDOUT" ? "HOLDOUT" : "CLAIMED", orderId ?? null, stamp, stamp).run();
    if (!claim.meta.changes) continue;
    if (arm === "HOLDOUT") { counts.heldOut += 1; continue; }
    // The switch is read again so that turning it off stops a run already under way. A claimed row is never retried.
    let sent = false;
    if (await smartReminderSwitch(db, now)) {
      try { sent = (await ports.send({ waId, segment, locale, inboundId: latest.last_inbound_message_id, key: `smart_reminder:${id}`, ...(orderId ? { orderId } : {}) })).sent; }
      // eslint-disable-next-line no-console -- a failed send must be visible; no customer data
      catch { console.error("SMART_REMINDER_SEND_FAILED"); }
    }
    await db.prepare("UPDATE smart_reminders SET status=?,updated_at=? WHERE id=?").bind(sent ? "SENT" : "NOT_SENT", new Date().toISOString(), id).run();
    counts[sent ? "sent" : "notSent"] += 1;
  }
  return counts;
}
