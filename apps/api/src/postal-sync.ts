// Postal tracking core (docs/GFS_ORDER_001_TRACKING_CONTRACT.md). Not wired to any schedule: it runs only
// when a provider with recorded authorization is passed in. Website scraping is prohibited.

export type PostalStatus = "LABEL_PREPARED" | "BOOKED" | "DISPATCHED" | "IN_TRANSIT" | "AT_DESTINATION" | "OUT_FOR_DELIVERY"
  | "DELIVERY_ATTEMPTED" | "AVAILABLE_FOR_COLLECTION" | "RETURN_INITIATED" | "DELIVERED" | "RETURNED" | "EXCEPTION";

export type PostalProvider = {
  /** Reference to the written permission or API agreement. */
  authorizationRef: string;
  source: string;
  /** Provider status text, upper case, to normalized status. Anything unmapped becomes EXCEPTION. */
  statusMap: Record<string, PostalStatus>;
  fetchEvents(trackingNumber: string): Promise<Array<{ status: string; occurredAt: string; reference?: string }>>;
};

const RANK: Record<PostalStatus, number> = {
  EXCEPTION: -1, LABEL_PREPARED: 0, BOOKED: 1, DISPATCHED: 2, IN_TRANSIT: 3, AT_DESTINATION: 4, OUT_FOR_DELIVERY: 5,
  DELIVERY_ATTEMPTED: 5, AVAILABLE_FOR_COLLECTION: 6, RETURN_INITIATED: 7, DELIVERED: 8, RETURNED: 8
};
const TERMINAL: PostalStatus[] = ["DELIVERED", "RETURNED"];
export const POSTAL_MANUAL_TRACKING_URL = "https://ep.gov.pk/track.asp";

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
    if (Number(lease.meta?.changes ?? 0) !== 1) continue;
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
    let status = shipment.status, needsReview = 0;
    const ordered = events.filter((event) => Number.isFinite(Date.parse(event.occurredAt)) && Date.parse(event.occurredAt) <= now.getTime() + 300_000)
      .sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
    for (const event of ordered) {
      const providerStatus = event.status.trim().toUpperCase();
      const normalized = provider.statusMap[providerStatus] ?? "EXCEPTION";
      const key = [shipment.tracking_number, normalized, event.reference ?? new Date(event.occurredAt).toISOString()].join("|");
      const inserted = await db.prepare("INSERT OR IGNORE INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES(?,?,?,?,?,?,?)")
        .bind(key, shipment.order_id, normalized, providerStatus.slice(0, 80), new Date(event.occurredAt).toISOString(), nowIso, provider.source).run();
      if (Number(inserted.meta?.changes ?? 0) !== 1) continue;
      summary.newEvents += 1;
      if (normalized === "EXCEPTION" || (TERMINAL.includes(status) && TERMINAL.includes(normalized) && status !== normalized)) needsReview = 1;
      // Late, older movements enrich history but never move the status backwards.
      else if (!TERMINAL.includes(status) && RANK[normalized] >= RANK[status]) status = normalized;
    }
    await db.prepare("UPDATE postal_shipments SET status=?,failures=0,lease_until=NULL,next_check_at=?,needs_review=MAX(needs_review,?),stopped=? WHERE order_id=?")
      .bind(status, new Date(now.getTime() + nextCheckDelayMs(0, interval)).toISOString(), needsReview, TERMINAL.includes(status) ? 1 : 0, shipment.order_id).run();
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

/**
 * One message for all unsent events of a shipment, or the reason none may be sent. Every covered event key
 * is returned so the caller can reserve them together.
 */
export function planShipmentNotification(input: {
  orderNumber: string; locale: Locale; currentStatus: PostalStatus; codTotalPkr?: number;
  events: Array<{ dedupeKey: string; status: PostalStatus; notified: boolean }>;
  freeSendEligible: boolean; optedOut: boolean;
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
  const track = input.currentStatus === "LABEL_PREPARED" ? "" : `\n${input.locale === "ur" ? "ٹریکنگ" : "Track"}: ${POSTAL_MANUAL_TRACKING_URL}`;
  return { send: true, templateId: copy.id, text: `${copy[input.locale](input.orderNumber)}${cod}${track}`, coveredKeys: unsent.map((event) => event.dedupeKey) };
}

type ShipmentRecipient = { orderNumber: string; locale: Locale; codTotalPkr?: number; freeSendEligible: boolean; optedOut: boolean };

/**
 * Sends at most one notice per shipment for its unsent events. Events are reserved before sending, so a
 * second run cannot repeat the notice and a send with an unknown result is never retried. Not scheduled:
 * the caller supplies the sender and the recipient's current eligibility.
 */
export async function dispatchShipmentNotifications(db: D1Database, deps: {
  recipient(orderId: string): Promise<ShipmentRecipient | null>;
  send(orderId: string, text: string): Promise<void>;
}, options: { now?: Date; limit?: number } = {}) {
  const now = (options.now ?? new Date()).toISOString();
  const pending = await db.prepare("SELECT s.order_id,s.status FROM postal_shipments s WHERE s.needs_review=0 AND EXISTS(SELECT 1 FROM postal_events e WHERE e.order_id=s.order_id AND e.notified_at IS NULL) ORDER BY s.order_id LIMIT ?")
    .bind(Math.min(Math.max(options.limit ?? 20, 1), 50)).all<{ order_id: string; status: PostalStatus }>();
  const summary = { sent: 0, unknown: 0, suppressed: {} as Record<string, number> };
  const suppress = (reason: string) => { summary.suppressed[reason] = (summary.suppressed[reason] ?? 0) + 1; };
  for (const shipment of pending.results ?? []) {
    const recipient = await deps.recipient(shipment.order_id);
    if (!recipient) { suppress("RECIPIENT_UNKNOWN"); continue; }
    const events = await db.prepare("SELECT dedupe_key,status FROM postal_events WHERE order_id=? AND notified_at IS NULL").bind(shipment.order_id).all<{ dedupe_key: string; status: PostalStatus }>();
    const plan = planShipmentNotification({ ...recipient, currentStatus: shipment.status, events: (events.results ?? []).map((event) => ({ dedupeKey: event.dedupe_key, status: event.status, notified: false })) });
    if (!plan.send) { suppress(plan.reason); continue; }
    const claimed = await db.prepare("UPDATE postal_events SET notified_at=? WHERE order_id=? AND notified_at IS NULL AND dedupe_key IN (SELECT value FROM json_each(?))")
      .bind(now, shipment.order_id, JSON.stringify(plan.coveredKeys)).run();
    if (!Number(claimed.meta?.changes ?? 0)) continue;
    try { await deps.send(shipment.order_id, plan.text); summary.sent += 1; }
    catch { summary.unknown += 1; }
  }
  return summary;
}
