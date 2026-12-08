// Postal tracking core (docs/GFS_ORDER_001_TRACKING_CONTRACT.md). Not wired to any schedule: it runs only
// when a provider with recorded authorization is passed in. Unauthorized website automation is prohibited.
import { normalizeArticleId, pakistanPostViewUrl, POSTAL_MANUAL_TRACKING_URL, POSTAL_TERMINAL, recordPostalEvents, type PostalProvider, type PostalStatus } from "../../../packages/core/src/postal";

export { POSTAL_MANUAL_TRACKING_URL, type PostalProvider, type PostalStatus };

export function nextCheckDelayMs(failures: number, intervalHours: number, jitter = Math.random()): number {
  const base = Math.min(Math.max(intervalHours, 4), 6) * 3_600_000;
  // Failures back off up to four days; jitter spreads parcels by up to ten percent.
  return Math.round(base * 2 ** Math.min(failures, 4) * (1 + jitter * 0.1));
}

export async function syncDuePostalShipments(db: D1Database, provider: PostalProvider, options: { now?: Date; limit?: number; intervalHours?: number } = {}) {
  if (!provider.authorizationRef.trim()) throw new Error("POSTAL_PROVIDER_NOT_AUTHORIZED");
  const now = options.now ?? new Date(), nowIso = now.toISOString(), interval = options.intervalHours ?? 5;
  const due = await db.prepare("SELECT order_id,tracking_number,status,failures FROM postal_shipments WHERE stopped=0 AND next_check_at<=? AND (lease_until IS NULL OR lease_until<=?) ORDER BY next_check_at LIMIT ?")
    .bind(nowIso, nowIso, Math.min(Math.max(options.limit ?? 20, 1), 50)).all<{ order_id: string; tracking_number: string; status: PostalStatus; failures: number }>();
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
    const { status, needsReview, added } = await recordPostalEvents(db, { orderId: shipment.order_id, trackingNumber: shipment.tracking_number, status: shipment.status }, events, provider, now);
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
  events: Array<{ dedupeKey: string; status: PostalStatus; notified: boolean }>;
  freeSendEligible: boolean; optedOut: boolean; trackingNumber?: string;
}): { send: false; reason: string } | { send: true; templateId: string; text: string; coveredKeys: string[] } {
  const unsent = input.events.filter((event) => !event.notified);
  if (!unsent.length) return { send: false, reason: "NO_NEW_EVENT" };
  if (input.optedOut) return { send: false, reason: "RECIPIENT_OPTED_OUT" };
  if (!input.freeSendEligible) return { send: false, reason: "FREE_ELIGIBILITY_NOT_VERIFIED" };
  const copy = SHIPMENT_COPY[input.currentStatus];
  // A stale event must not announce a state the parcel has already left.
  if (!copy || !unsent.some((event) => event.status === input.currentStatus)) return { send: false, reason: "NO_SENDABLE_CURRENT_STATE" };
  const cod = input.currentStatus === "OUT_FOR_DELIVERY" && input.codTotalPkr
    ? (input.locale === "ur" ? ` وصولی پر Rs.${input.codTotalPkr} ادا کریں۔` : ` Pay Rs.${input.codTotalPkr} on receipt.`) : "";
  const reference = input.trackingNumber ? `\n${input.locale === "ur" ? "ٹریکنگ نمبر" : "Tracking number"}: ${input.trackingNumber}` : "";
  const track = input.currentStatus === "LABEL_PREPARED" ? reference : `${reference}\n${input.locale === "ur" ? "ٹریکنگ" : "Track"}: ${trackingLink(input.trackingNumber)}`;
  return { send: true, templateId: copy.id, text: `${copy[input.locale](input.orderNumber)}${cod}${track}`, coveredKeys: unsent.map((event) => event.dedupeKey) };
}

export type LabelMedia = { bytes: Uint8Array; mimeType: "image/jpeg"; sha256: string };

/** The order's own stored label image, only if the private object still matches its recorded digest. */
export async function readLabelMedia(db: D1Database, bucket: R2Bucket, orderId: string): Promise<LabelMedia | null> {
  const row = await db.prepare("SELECT json_extract(metadata_json,'$.sha256') AS sha256 FROM audit_log WHERE entity_type='ORDER' AND entity_id=? AND action='ORDER_LABEL_MEDIA_STORED' ORDER BY created_at DESC,id DESC LIMIT 1").bind(orderId).first<{ sha256: string }>();
  if (!row?.sha256) return null;
  const object = await bucket.get(`labels/${orderId}/${row.sha256}.jpg`);
  if (!object) return null;
  const bytes = new Uint8Array(await object.arrayBuffer());
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return digest === row.sha256 ? { bytes, mimeType: "image/jpeg", sha256: digest } : null;
}

type ShipmentRecipient = { orderNumber: string; locale: Locale; codTotalPkr?: number; freeSendEligible: boolean; optedOut: boolean };

/**
 * Sends at most one notice per shipment for its unsent events. Events are reserved before sending, so a
 * second run cannot repeat the notice and a send with an unknown result is never retried. Not scheduled:
 * the caller supplies the sender and the recipient's current eligibility.
 */
export async function dispatchShipmentNotifications(db: D1Database, deps: {
  recipient(orderId: string): Promise<ShipmentRecipient | null>;
  send(orderId: string, text: string, media?: LabelMedia): Promise<void>;
  labelMedia?(orderId: string): Promise<LabelMedia | null>;
}, options: { now?: Date; limit?: number } = {}) {
  const now = (options.now ?? new Date()).toISOString();
  const pending = await db.prepare("SELECT s.order_id,s.status,s.tracking_number FROM postal_shipments s WHERE s.needs_review=0 AND EXISTS(SELECT 1 FROM postal_events e WHERE e.order_id=s.order_id AND e.notified_at IS NULL) ORDER BY s.order_id LIMIT ?")
    .bind(Math.min(Math.max(options.limit ?? 20, 1), 50)).all<{ order_id: string; status: PostalStatus; tracking_number: string }>();
  const summary = { sent: 0, unknown: 0, suppressed: {} as Record<string, number> };
  const suppress = (reason: string) => { summary.suppressed[reason] = (summary.suppressed[reason] ?? 0) + 1; };
  for (const shipment of pending.results ?? []) {
    const recipient = await deps.recipient(shipment.order_id);
    if (!recipient) { suppress("RECIPIENT_UNKNOWN"); continue; }
    const events = await db.prepare("SELECT dedupe_key,status FROM postal_events WHERE order_id=? AND notified_at IS NULL").bind(shipment.order_id).all<{ dedupe_key: string; status: PostalStatus }>();
    const plan = planShipmentNotification({ ...recipient, trackingNumber: shipment.tracking_number, currentStatus: shipment.status, events: (events.results ?? []).map((event) => ({ dedupeKey: event.dedupe_key, status: event.status, notified: false })) });
    if (!plan.send) { suppress(plan.reason); continue; }
    // The label notice is the image of this order's own label; without it nothing is reserved or sent.
    const media = plan.templateId === "U03" ? await deps.labelMedia?.(shipment.order_id) : undefined;
    if (plan.templateId === "U03" && !media) { suppress("LABEL_MEDIA_UNAVAILABLE"); continue; }
    const claimed = await db.prepare("UPDATE postal_events SET notified_at=? WHERE order_id=? AND notified_at IS NULL AND dedupe_key IN (SELECT value FROM json_each(?))")
      .bind(now, shipment.order_id, JSON.stringify(plan.coveredKeys)).run();
    if (!Number(claimed.meta?.changes ?? 0)) continue;
    try { await deps.send(shipment.order_id, plan.text, ...(media ? [media] as const : [])); summary.sent += 1; }
    catch { summary.unknown += 1; }
  }
  return summary;
}
