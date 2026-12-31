// Postal tracking core (docs/GFS_ORDER_001_TRACKING_CONTRACT.md). Not wired to any schedule: it runs only
// when a provider with recorded authorization is passed in. Unauthorized website automation is prohibited.
import { deliveryEstimateLine, orderChatWaIdSql, type HolidayCalendar } from "@gfs/core";
import { ARTICLE_SERIES_START } from "../../../packages/core/src/tracking-allocation";
import { normalizeArticleId, pakistanPostViewUrl, POSTAL_MANUAL_TRACKING_URL, POSTAL_RANK, POSTAL_TERMINAL, recordPostalEvents, type PostalProvider, type PostalStatus } from "../../../packages/core/src/postal";

export { POSTAL_MANUAL_TRACKING_URL, type PostalProvider, type PostalStatus };

export function nextCheckDelayMs(failures: number, intervalHours: number, jitter = Math.random()): number {
  const base = Math.min(Math.max(intervalHours, 4), 6) * 3_600_000;
  // Failures back off up to four days; jitter spreads parcels by up to ten percent.
  return Math.round(base * 2 ** Math.min(failures, 4) * (1 + jitter * 0.1));
}

export async function syncDuePostalShipments(db: D1Database, provider: PostalProvider, options: { now?: Date; limit?: number; intervalHours?: number } = {}) {
  if (!provider.authorizationRef.trim()) throw new Error("POSTAL_PROVIDER_NOT_AUTHORIZED");
  const now = options.now ?? new Date(), nowIso = now.toISOString(), interval = options.intervalHours ?? 5;
  // Indexed next-due read (postal_shipments_due); a quarantined article (sequence below 1000) is never polled.
  const due = await db.prepare(`SELECT s.order_id,s.tracking_number,s.status,s.failures,t.allocated_at FROM postal_shipments s LEFT JOIN tracking_references t ON t.order_id=s.order_id AND t.prefix||t.month||printf('%04d',t.sequence)=s.tracking_number
    WHERE s.stopped=0 AND s.next_check_at<=? AND (s.lease_until IS NULL OR s.lease_until<=?) AND COALESCE(t.sequence,${ARTICLE_SERIES_START})>=${ARTICLE_SERIES_START} ORDER BY s.next_check_at LIMIT ?`)
    .bind(nowIso, nowIso, Math.min(Math.max(options.limit ?? 20, 1), 50)).all<{ order_id: string; tracking_number: string; status: PostalStatus; failures: number; allocated_at: string | null }>();
  const summary = { checked: 0, newEvents: 0, failed: 0 };
  for (const shipment of due.results ?? []) {
    const lease = await db.prepare("UPDATE postal_shipments SET lease_until=? WHERE order_id=? AND stopped=0 AND (lease_until IS NULL OR lease_until<=?)")
      .bind(new Date(now.getTime() + 5 * 60_000).toISOString(), shipment.order_id, nowIso).run();
    if (Number(lease.meta?.changes ?? 0) < 1) continue;
    let events: Awaited<ReturnType<PostalProvider["fetchEvents"]>>;
    try { events = await provider.fetchEvents(shipment.tracking_number); }
    catch {
      const failures = Number(shipment.failures) + 1;
      await db.prepare("UPDATE postal_shipments SET failures=?,lease_until=NULL,next_check_at=? WHERE order_id=?")
        .bind(failures, new Date(now.getTime() + nextCheckDelayMs(failures, interval)).toISOString(), shipment.order_id).run();
      summary.failed += 1;
      continue;
    }
    summary.checked += 1;
    const { status, needsReview, added } = await recordPostalEvents(db, { orderId: shipment.order_id, trackingNumber: shipment.tracking_number, status: shipment.status, allocatedAt: shipment.allocated_at }, events, provider, now);
    summary.newEvents += added;
    await db.prepare("UPDATE postal_shipments SET status=?,failures=0,lease_until=NULL,next_check_at=?,needs_review=MAX(needs_review,?),stopped=? WHERE order_id=?")
      .bind(status, new Date(now.getTime() + nextCheckDelayMs(0, interval)).toISOString(), needsReview, POSTAL_TERMINAL.includes(status) ? 1 : 0, shipment.order_id).run();
  }
  return summary;
}

type Locale = "en" | "ur";
type Copy = Record<Locale, (order: string) => string>;

// U03-U11 from docs/GFS_ORDER_001_MESSAGE_SEQUENCE.md. RETURN_INITIATED and EXCEPTION are never sent.
const SHIPMENT_COPY: Partial<Record<PostalStatus, { id: string } & Copy>> = {
  LABEL_PREPARED: { id: "U03", en: (o) => `The shipping label for order ${o} is prepared. This is not confirmation of postal booking or dispatch.`, ur: (o) => `آرڈر ${o} کا شپنگ لیبل تیار ہے۔ یہ پوسٹل بکنگ یا روانگی کی تصدیق نہیں ہے۔` },
  BOOKED: { id: "U04", en: (o) => `Order ${o} is booked with the postal provider.`, ur: (o) => `آرڈر ${o} کی پوسٹل بکنگ کی تصدیق ہو گئی ہے۔` },
  DISPATCHED: { id: "U04", en: (o) => `Order ${o} is dispatched.`, ur: (o) => `آرڈر ${o} کی روانگی کی تصدیق ہو گئی ہے۔` },
  IN_TRANSIT: { id: "U05", en: (o) => `Order ${o} has a new verified in-transit update.`, ur: (o) => `آرڈر ${o} کے سفر کی نئی تصدیق شدہ اطلاع ہے۔` },
  AT_DESTINATION: { id: "U06", en: (o) => `Order ${o} has reached the destination post office.`, ur: (o) => `آرڈر ${o} منزل کے ڈاک خانے پہنچ گیا ہے۔` },
  OUT_FOR_DELIVERY: { id: "U07", en: (o) => `Order ${o} is out for delivery.`, ur: (o) => `آرڈر ${o} کی ترسیل کے لیے ڈاکیا یا رائیڈر روانہ ہو چکا ہے۔` },
  DELIVERY_ATTEMPTED: { id: "U08", en: (o) => `Delivery of order ${o} was unsuccessful.`, ur: (o) => `آرڈر ${o} کی ترسیل کامیاب نہیں ہوئی۔` },
  AVAILABLE_FOR_COLLECTION: { id: "U09", en: (o) => `Order ${o} is available for collection.`, ur: (o) => `آرڈر ${o} وصولی کے لیے دستیاب ہے۔` },
  DELIVERED: { id: "U10", en: (o) => `Order ${o} is marked delivered by the postal provider.`, ur: (o) => `پوسٹل ادارے کے مطابق آرڈر ${o} پہنچا دیا گیا ہے۔` },
  RETURNED: { id: "U11", en: (o) => `Order ${o} is marked returned by the postal provider.`, ur: (o) => `پوسٹل ادارے کے مطابق آرڈر ${o} واپس آ گیا ہے۔` }
};

// The 12 Meta-approved Utility templates (docs/release/meta-shipment-templates.json). The review date fails closed:
// after it, no template is sent until their status has been checked again and this record updated.
export const SHIPMENT_TEMPLATE_APPROVAL = { id: "gfs_shipment_utility_set", verifiedAt: "2026-12-08T00:00:00.000Z", validUntil: "2027-03-08T00:00:00.000Z" } as const;
const SHIPMENT_TEMPLATES: Partial<Record<PostalStatus, string>> = {
  LABEL_PREPARED: "gfs_shipment_label", DISPATCHED: "gfs_shipment_dispatched", OUT_FOR_DELIVERY: "gfs_shipment_out_for_delivery_paid",
  DELIVERED: "gfs_shipment_delivered", RETURNED: "gfs_shipment_returned"
};
export type ShipmentTemplate = { name: string; language: Locale; parameters: string[] };

// A direct link only for a postal article number. An internal GFS- reference never becomes one.
function trackingLink(trackingNumber: string | undefined): string {
  const article = /^\s*GFS-/i.test(trackingNumber ?? "") ? null : normalizeArticleId(trackingNumber);
  return article ? pakistanPostViewUrl(article) : POSTAL_MANUAL_TRACKING_URL;
}

/**
 * One message for all unsent events of a shipment, or the reason none may be sent. Every covered event key
 * is returned so the caller can reserve them together.
 */
export function planShipmentNotification(input: {
  orderNumber: string; locale: Locale; currentStatus: PostalStatus; codTotalPkr?: number;
  events: Array<{ dedupeKey: string; status: PostalStatus; notified: boolean; occurredAt?: string }>;
  province?: string | null; calendar?: HolidayCalendar;
  freeSendEligible: boolean; optedOut: boolean; trackingNumber?: string;
  /** The 24-hour window is closed, but an approved template is verified free. */
  templateEligible?: boolean;
}): { send: false; reason: string } | { send: true; templateId: string; text: string; coveredKeys: string[]; template?: ShipmentTemplate } {
  // An event ahead of the shipment status is still being written; leave it for the next run.
  const unsent = input.events.filter((event) => !event.notified && (event.status === input.currentStatus || POSTAL_RANK[event.status] < POSTAL_RANK[input.currentStatus]));
  if (!unsent.length) return { send: false, reason: "NO_NEW_EVENT" };
  if (input.optedOut) return { send: false, reason: "RECIPIENT_OPTED_OUT" };
  if (!input.freeSendEligible && !input.templateEligible) return { send: false, reason: "FREE_ELIGIBILITY_NOT_VERIFIED" };
  const copy = SHIPMENT_COPY[input.currentStatus];
  // A stale event must not announce a state the parcel has already left.
  if (!copy || !unsent.some((event) => event.status === input.currentStatus)) return { send: false, reason: "NO_SENDABLE_CURRENT_STATE" };
  const cod = input.currentStatus === "OUT_FOR_DELIVERY" && input.codTotalPkr
    ? (input.locale === "ur" ? ` وصولی پر ${input.codTotalPkr} روپے ادا کریں۔` : ` Pay Rs.${input.codTotalPkr} on receipt.`) : "";
  const reference = input.trackingNumber ? `\n${input.locale === "ur" ? "ٹریکنگ نمبر" : "Tracking number"}: ${input.trackingNumber}` : "";
  const track = input.currentStatus === "LABEL_PREPARED" ? reference : `${reference}\n${input.locale === "ur" ? "ٹریکنگ" : "Track"}: ${trackingLink(input.trackingNumber)}`;
  // The estimate travels only with the notice that reports the confirmed dispatch; approved templates stay unchanged.
  const dispatched = input.currentStatus === "DISPATCHED" || input.currentStatus === "IN_TRANSIT" ? unsent.find((event) => event.status === "DISPATCHED") : undefined;
  const estimate = dispatched && input.calendar ? deliveryEstimateLine(input.locale, input.province, { at: dispatched.occurredAt ?? "", calendar: input.calendar }) : null;
  const result = { send: true as const, templateId: copy.id, text: `${copy[input.locale](input.orderNumber)}${cod}${track}${estimate ? `\n${estimate}` : ""}`, coveredKeys: unsent.map((event) => event.dedupeKey) };
  if (input.freeSendEligible) return result;
  const codDue = input.currentStatus === "OUT_FOR_DELIVERY" && Boolean(input.codTotalPkr);
  const name = codDue ? "gfs_shipment_out_for_delivery_cod" : SHIPMENT_TEMPLATES[input.currentStatus];
  if (!name) return { send: false, reason: "NO_APPROVED_TEMPLATE" };
  // Every template states a tracking number, so it needs the postal article number and never an internal reference.
  const tracking = input.trackingNumber?.trim();
  if (!tracking || /^GFS-/i.test(tracking)) return { send: false, reason: "TRACKING_NUMBER_UNAVAILABLE" };
  return { ...result, template: { name, language: input.locale, parameters: [input.orderNumber, tracking, ...(codDue ? [String(input.codTotalPkr)] : [])] } };
}

export type LabelMedia = { bytes: Uint8Array; mimeType: "image/jpeg"; sha256: string };

/** The order's own stored label image, only if the private object still matches its recorded digest. */
export async function readLabelMedia(db: D1Database, bucket: R2Bucket, orderId: string): Promise<LabelMedia | null> {
  const row = await db.prepare(`SELECT json_extract(a.metadata_json,'$.sha256') AS sha256,json_extract(a.metadata_json,'$.design') AS design,json_extract(a.metadata_json,'$.trackingNumber') AS tracking,
    (SELECT json_extract(t.metadata_json,'$.trackingNumber') FROM audit_log t WHERE t.entity_type='ORDER' AND t.entity_id=a.entity_id AND t.action='ORDER_TRACKING_ASSIGNED' ORDER BY t.created_at DESC,t.id DESC LIMIT 1) AS assigned
    FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=? AND a.action='ORDER_LABEL_MEDIA_STORED' ORDER BY a.created_at DESC,a.id DESC LIMIT 1`).bind(orderId).first<{ sha256: string | null; design: string | null; tracking: string | null; assigned: string | null }>();
  // Only a customer picture made for the current tracking number is ever sent; an internal label never is.
  if (!row?.sha256 || row.design !== "GFS-CUSTOMER-LABEL-001" || !row.tracking || row.tracking !== row.assigned) return null;
  const object = await bucket.get(`labels/${orderId}/${row.sha256}.jpg`);
  if (!object) return null;
  const bytes = new Uint8Array(await object.arrayBuffer());
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return digest === row.sha256 ? { bytes, mimeType: "image/jpeg", sha256: digest } : null;
}

type ShipmentRecipient = { orderNumber: string; locale: Locale; codTotalPkr?: number; province?: string | null; calendar?: HolidayCalendar; freeSendEligible: boolean; optedOut: boolean; templateEligible?: boolean };

/** Thrown by a sender that failed before contacting the provider, so the notice may safely be tried again. */
export class NoticeNotSent extends Error {}

// A skipped shipment is looked at again only after something changed: its status, an event, its label or the chat.
const PENDING_NOTICES = `SELECT s.order_id,s.status,s.tracking_number FROM postal_shipments s
  WHERE s.needs_review=0 AND NOT EXISTS(SELECT 1 FROM tracking_references q WHERE q.order_id=s.order_id AND q.sequence<${ARTICLE_SERIES_START} AND q.prefix||q.month||printf('%04d',q.sequence)=s.tracking_number) AND EXISTS(SELECT 1 FROM postal_events e WHERE e.order_id=s.order_id AND e.notified_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=s.order_id AND a.action='SHIPMENT_NOTICE_SKIPPED'
    AND json_extract(a.metadata_json,'$.status')=s.status
    AND a.created_at>=(SELECT MAX(e.observed_at) FROM postal_events e WHERE e.order_id=s.order_id)
    AND a.created_at>=COALESCE((SELECT MAX(m.created_at) FROM audit_log m WHERE m.entity_type='ORDER' AND m.entity_id=s.order_id AND m.action='ORDER_LABEL_MEDIA_STORED'),'')
    AND a.created_at>=COALESCE((SELECT w.updated_at FROM orders o JOIN customers c ON c.id=o.customer_id JOIN whatsapp_conversations w ON w.wa_id=${orderChatWaIdSql("c")} WHERE o.id=s.order_id),''))
  ORDER BY (SELECT MAX(e.observed_at) FROM postal_events e WHERE e.order_id=s.order_id) DESC,s.order_id LIMIT ?`;

/**
 * Sends at most one notice per shipment for its unsent events. Events are reserved before sending, so a
 * second run cannot repeat the notice and a send with an unknown result is never retried. A skipped notice
 * is recorded with its reason. The caller supplies the sender and the recipient's current eligibility.
 */
export async function dispatchShipmentNotifications(db: D1Database, deps: {
  recipient(orderId: string): Promise<ShipmentRecipient | null>;
  send(orderId: string, text: string, media?: LabelMedia, template?: ShipmentTemplate): Promise<void>;
  labelMedia?(orderId: string): Promise<LabelMedia | null>;
}, options: { now?: Date; limit?: number } = {}) {
  const now = (options.now ?? new Date()).toISOString();
  const pending = await db.prepare(PENDING_NOTICES)
    .bind(Math.min(Math.max(options.limit ?? 20, 1), 50)).all<{ order_id: string; status: PostalStatus; tracking_number: string }>();
  const summary = { sent: 0, unknown: 0, failedBeforeSend: 0, suppressed: {} as Record<string, number> };
  const suppress = async (shipment: { order_id: string; status: PostalStatus }, reason: string) => {
    summary.suppressed[reason] = (summary.suppressed[reason] ?? 0) + 1;
    await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'SHIPMENT_NOTICE_SKIPPED','SYSTEM','shipment-notices','ORDER',?,?,?,?)")
      .bind(crypto.randomUUID(), shipment.order_id, crypto.randomUUID(), JSON.stringify({ reason, status: shipment.status }), now).run();
  };
  for (const shipment of pending.results ?? []) {
    const recipient = await deps.recipient(shipment.order_id);
    if (!recipient) { await suppress(shipment, "RECIPIENT_UNKNOWN"); continue; }
    const events = await db.prepare("SELECT dedupe_key,status,occurred_at FROM postal_events WHERE order_id=? AND notified_at IS NULL").bind(shipment.order_id).all<{ dedupe_key: string; status: PostalStatus; occurred_at: string }>();
    const plan = planShipmentNotification({ ...recipient, trackingNumber: shipment.tracking_number, currentStatus: shipment.status, events: (events.results ?? []).map((event) => ({ dedupeKey: event.dedupe_key, status: event.status, notified: false, occurredAt: event.occurred_at })) });
    if (!plan.send) { await suppress(shipment, plan.reason); continue; }
    // The label notice is the image of this order's own label; without it nothing is reserved or sent.
    const media = plan.templateId === "U03" ? await deps.labelMedia?.(shipment.order_id) : undefined;
    if (plan.templateId === "U03" && !media) { await suppress(shipment, "LABEL_MEDIA_UNAVAILABLE"); continue; }
    const claimed = await db.prepare("UPDATE postal_events SET notified_at=? WHERE order_id=? AND notified_at IS NULL AND dedupe_key IN (SELECT value FROM json_each(?))")
      .bind(now, shipment.order_id, JSON.stringify(plan.coveredKeys)).run();
    if (!Number(claimed.meta?.changes ?? 0)) continue;
    const extra: [LabelMedia?, ShipmentTemplate?] = plan.template ? [media ?? undefined, plan.template] : media ? [media] : [];
    try { await deps.send(shipment.order_id, plan.text, ...extra); summary.sent += 1; }
    catch (error) {
      if (!(error instanceof NoticeNotSent)) { summary.unknown += 1; continue; }
      summary.failedBeforeSend += 1;
      await db.prepare("UPDATE postal_events SET notified_at=NULL WHERE order_id=? AND notified_at=? AND dedupe_key IN (SELECT value FROM json_each(?))")
        .bind(shipment.order_id, now, JSON.stringify(plan.coveredKeys)).run();
    }
  }
  return summary;
}

/**
 * GFS-TRACKING-SCHEDULER-001: every assigned article of the live series (sequence 1000 or higher) of an order that is still
 * dispatchable is enrolled for tracking without any receipt upload. Enrollment records only the owner's assumed booking
 * (never a verified one), creates no event and sends nothing. Quarantined (pre-series) articles are never enrolled.
 */
export async function enrollPostalShipments(db: D1Database, options: { now?: Date; limit?: number } = {}): Promise<{ enrolled: number }> {
  const now = (options.now ?? new Date()).toISOString();
  const rows = await db.prepare(`SELECT t.order_id,t.prefix||t.month||printf('%04d',t.sequence) AS article FROM tracking_references t JOIN orders o ON o.id=t.order_id
    WHERE t.sequence>=? AND o.cancelled_at IS NULL AND o.archived_at IS NULL AND o.test_order=0 AND o.financial_fulfillment_hold=0
    AND NOT EXISTS(SELECT 1 FROM postal_shipments s WHERE s.order_id=t.order_id) ORDER BY t.allocated_at,t.order_id LIMIT ?`)
    .bind(ARTICLE_SERIES_START, Math.min(Math.max(options.limit ?? 50, 1), 50)).all<{ order_id: string; article: string }>();
  let enrolled = 0;
  for (const row of rows.results ?? []) {
    const result = await db.prepare("INSERT OR IGNORE INTO postal_shipments(order_id,tracking_number,next_check_at) VALUES(?,?,?)").bind(row.order_id, row.article, now).run();
    if (Number(result.meta?.changes ?? 0) < 1) continue;
    enrolled += 1;
    await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'POSTAL_ENROLLED','SYSTEM','postal-scheduler','ORDER',?,?,?,?)")
      .bind(crypto.randomUUID(), row.order_id, crypto.randomUUID(), JSON.stringify({ article: row.article, bookingAssumedByOwner: true, bookingVerified: false }), now).run();
  }
  return { enrolled };
}
