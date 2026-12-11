// Internal GFS postal tracking. This is not an official Pakistan Post API.
// Pakistan Post's terms (read 2026-11-25) require manual access to the website, so automated requests need
// written permission. Without it, an operator views the page and pastes the result; the same parser reads it.

export type PostalStatus = "LABEL_PREPARED" | "BOOKED" | "DISPATCHED" | "IN_TRANSIT" | "AT_DESTINATION" | "OUT_FOR_DELIVERY"
  | "DELIVERY_ATTEMPTED" | "AVAILABLE_FOR_COLLECTION" | "RETURN_INITIATED" | "DELIVERED" | "RETURNED" | "EXCEPTION";

export type PostalEvent = { status: string; occurredAt: string; reference?: string };

export type PostalProvider = {
  /** Reference to the written permission or API agreement. */
  authorizationRef: string;
  source: string;
  /** Provider status text, upper case, to normalized status. Anything unmapped becomes EXCEPTION. */
  statusMap: Record<string, PostalStatus>;
  fetchEvents(trackingNumber: string): Promise<PostalEvent[]>;
};

export const POSTAL_RANK: Record<PostalStatus, number> = {
  EXCEPTION: -1, LABEL_PREPARED: 0, BOOKED: 1, DISPATCHED: 2, IN_TRANSIT: 3, AT_DESTINATION: 4, OUT_FOR_DELIVERY: 5,
  DELIVERY_ATTEMPTED: 5, AVAILABLE_FOR_COLLECTION: 6, RETURN_INITIATED: 7, DELIVERED: 8, RETURNED: 8
};
export const POSTAL_TERMINAL: PostalStatus[] = ["DELIVERED", "RETURNED"];
export const POSTAL_MANUAL_TRACKING_URL = "https://ep.gov.pk/track.asp";
export const pakistanPostViewUrl = (article: string) => `https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=${encodeURIComponent(article)}`;

/** Domestic (three letters, eight digits) and international (two letters, nine digits, two letters) forms. */
export function normalizeArticleId(value: unknown): string | null {
  const id = String(value ?? "").trim().toUpperCase().replace(/[\s-]/g, "");
  return /^([A-Z]{3}\d{8}|[A-Z]{2}\d{9}[A-Z]{2})$/.test(id) ? id : null;
}

// Wording seen on a real result page, except DELIVERED and RETURNED, which an operator must confirm.
export const PAKISTAN_POST_STATUS_MAP: Record<string, PostalStatus> = {
  RECEIVED_AT_MAIL_OFFICE: "IN_TRANSIT", DISPATCHED_BETWEEN_OFFICES: "IN_TRANSIT", OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  UNDELIVERED: "DELIVERY_ATTEMPTED", DELIVERED: "DELIVERED", RETURNED: "RETURNED"
};

function classify(description: string): string {
  if (/^received at .*(dmo|mail office)/i.test(description)) return "RECEIVED_AT_MAIL_OFFICE";
  if (/^dispatch(ed)? from /i.test(description)) return "DISPATCHED_BETWEEN_OFFICES";
  if (/^sent out for delivery/i.test(description)) return "OUT_FOR_DELIVERY";
  if (/^undelivered/i.test(description)) return "UNDELIVERED";
  if (/^return(ed)?\b.*sender/i.test(description)) return "RETURNED";
  if (/^delivered\b/i.test(description)) return "DELIVERED";
  return "UNRECOGNIZED";
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export type PostalPage =
  | { ok: false; reason: "ARTICLE_NOT_SHOWN" | "ARTICLE_MISMATCH" | "NO_EVENTS" | "ROUTE_NOT_FOUND" }
  | { ok: true; article: string; events: Array<PostalEvent & { office: string; normalized: PostalStatus }> };

/** Reads the visible text of a result page (pasted by an operator, or converted from its HTML). */
export function parsePakistanPostText(text: string, expectedArticle: string): PostalPage {
  const tokens = String(text).slice(0, 50_000).split(/[\t\r\n]+/).map((token) => token.replace(/ /g, " ").trim()).filter(Boolean);
  const label = tokens.findIndex((token) => /^article tracking no\s*:?/i.test(token));
  if (label < 0) return { ok: false, reason: "ARTICLE_NOT_SHOWN" };
  const article = normalizeArticleId(tokens[label]!.split(":")[1] || tokens[label + 1]);
  if (!article) return { ok: false, reason: "ARTICLE_NOT_SHOWN" };
  if (article !== normalizeArticleId(expectedArticle)) return { ok: false, reason: "ARTICLE_MISMATCH" };
  const events: Array<PostalEvent & { office: string; normalized: PostalStatus }> = [];
  let date = "";
  for (let index = label + 1; index < tokens.length; index += 1) {
    const day = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(tokens[index]!);
    if (day) {
      const month = MONTHS.indexOf(day[1]!.toLowerCase());
      date = month < 0 ? "" : `${day[3]}-${String(month + 1).padStart(2, "0")}-${day[2]!.padStart(2, "0")}`;
      continue;
    }
    const time = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(tokens[index]!);
    if (!time || !date) continue;
    const office = tokens[index + 1] ?? "", description = tokens[index + 2] ?? "";
    if (!office || !description) continue;
    const hour = (Number(time[1]) % 12) + (time[3]!.toUpperCase() === "P" ? 12 : 0);
    const at = new Date(`${date}T${String(hour).padStart(2, "0")}:${time[2]}:00+05:00`);
    if (Number.isNaN(at.getTime())) continue;
    const status = classify(description);
    events.push({ status, normalized: PAKISTAN_POST_STATUS_MAP[status] ?? "EXCEPTION", office: office.slice(0, 80), occurredAt: at.toISOString(), reference: `${at.toISOString()}|${office.slice(0, 80)}` });
    index += 2;
  }
  if (!events.length) return { ok: false, reason: tokens.some((token) => /^route not found$/i.test(token)) ? "ROUTE_NOT_FOUND" : "NO_EVENTS" };
  return { ok: true, article, events };
}

export const pakistanPostHtmlToText = (html: string) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
  .replace(/<\/(td|th)>/gi, "\t").replace(/<\/(tr|div|p|table)>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/ {2,}/g, " ");

/**
 * Fetching adapter. It refuses to be built without recorded written permission, is not scheduled anywhere,
 * makes one request per call and treats anything it cannot read as a failure (which backs off).
 */
export function pakistanPostProvider(authorizationRef: string, fetcher: typeof fetch): PostalProvider {
  if (!authorizationRef.trim()) throw new Error("POSTAL_PROVIDER_NOT_AUTHORIZED");
  return {
    authorizationRef, source: "PAKISTAN_POST_PAGE", statusMap: PAKISTAN_POST_STATUS_MAP,
    async fetchEvents(trackingNumber) {
      const article = normalizeArticleId(trackingNumber);
      if (!article) throw new Error("POSTAL_ARTICLE_INVALID");
      const response = await fetcher(pakistanPostViewUrl(article), { redirect: "error", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`POSTAL_HTTP_${response.status}`);
      const page = parsePakistanPostText(pakistanPostHtmlToText(await response.text()), article);
      if (!page.ok) throw new Error(`POSTAL_PAGE_${page.reason}`);
      return page.events.map(({ status, occurredAt, reference }) => ({ status, occurredAt, reference }));
    }
  };
}

/** Appends events once and moves the shipment status forward only. */
/** An event older than the article's GFS allocation (minus this tolerance) belongs to another parcel's history. */
export const POSTAL_CHRONOLOGY_TOLERANCE_MS = 3_600_000;

export async function recordPostalEvents(db: D1Database, shipment: { orderId: string; trackingNumber: string; status: PostalStatus; allocatedAt?: string | null; quarantined?: boolean },
  events: PostalEvent[], provider: Pick<PostalProvider, "source" | "statusMap">, now: Date) {
  let status = shipment.status, needsReview = 0, added = 0, rejected = 0;
  // GFS-POSTAL-SERIES-002: a quarantined (pre-series) article never binds postal history.
  if (shipment.quarantined) return { status, needsReview: 1, added: 0, rejected: events.length };
  const notBefore = Date.parse(shipment.allocatedAt ?? "");
  const valid = events.filter((event) => Number.isFinite(Date.parse(event.occurredAt)) && Date.parse(event.occurredAt) <= now.getTime() + 300_000);
  // Booking chronology: history that predates the allocation is another parcel's, so none of it is bound or announced.
  if (Number.isFinite(notBefore) && valid.some((event) => Date.parse(event.occurredAt) < notBefore - POSTAL_CHRONOLOGY_TOLERANCE_MS)) {
    await db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,'POSTAL_HISTORY_PREDATES_ALLOCATION','SYSTEM','postal-sync','ORDER',?,?,?,?)")
      .bind(crypto.randomUUID(), shipment.orderId, crypto.randomUUID(), JSON.stringify({ allocatedAt: shipment.allocatedAt, events: valid.length }), now.toISOString()).run();
    return { status, needsReview: 1, added: 0, rejected: valid.length };
  }
  const ordered = valid.sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
  for (const event of ordered) {
    const providerStatus = event.status.trim().toUpperCase();
    const normalized = provider.statusMap[providerStatus] ?? "EXCEPTION";
    const key = [shipment.trackingNumber, normalized, event.reference ?? new Date(event.occurredAt).toISOString()].join("|");
    const inserted = await db.prepare("INSERT OR IGNORE INTO postal_events(dedupe_key,order_id,status,provider_status,occurred_at,observed_at,source) VALUES(?,?,?,?,?,?,?)")
      .bind(key, shipment.orderId, normalized, providerStatus.slice(0, 80), new Date(event.occurredAt).toISOString(), now.toISOString(), provider.source).run();
    if (Number(inserted.meta?.changes ?? 0) < 1) continue;
    added += 1;
    if (normalized === "EXCEPTION" || (POSTAL_TERMINAL.includes(status) && POSTAL_TERMINAL.includes(normalized) && status !== normalized)) needsReview = 1;
    // Late, older movements enrich history but never move the status backwards.
    else if (!POSTAL_TERMINAL.includes(status) && POSTAL_RANK[normalized] >= POSTAL_RANK[status]) status = normalized;
  }
  // Verified booking is recorded once, separately from the owner's assumption made at enrollment.
  if (added > 0) {
    await db.prepare(`INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at)
      SELECT ?,'POSTAL_BOOKING_VERIFIED','SYSTEM','postal-sync','ORDER',?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=? AND a.action='POSTAL_BOOKING_VERIFIED')`)
      .bind(crypto.randomUUID(), shipment.orderId, crypto.randomUUID(), JSON.stringify({ article: shipment.trackingNumber, source: provider.source, firstEventAt: ordered[0] ? new Date(ordered[0].occurredAt).toISOString() : null }), now.toISOString(), shipment.orderId).run();
  }
  return { status, needsReview, added, rejected };
}

/**
 * Operator follow-up flag (Admin only; sends nothing). A shipment that has not moved for these whole days
 * needs someone to check the official page. The limits are working defaults for the operator, not postal rules.
 */
export const POSTAL_FOLLOW_UP_DAYS = { atDestination: 3, other: 5 } as const;
export function postalFollowUp(status: string, lastActivityAt: string | null | undefined, now: Date): { needed: boolean; idleDays: number } {
  const last = Date.parse(lastActivityAt ?? "");
  if (!Number.isFinite(last) || (POSTAL_TERMINAL as string[]).includes(status)) return { needed: false, idleDays: 0 };
  const idleDays = Math.max(0, Math.floor((now.getTime() - last) / 86_400_000));
  const limit = ["OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED", "AVAILABLE_FOR_COLLECTION", "RETURN_INITIATED"].includes(status) ? POSTAL_FOLLOW_UP_DAYS.atDestination : POSTAL_FOLLOW_UP_DAYS.other;
  return { needed: idleDays >= limit, idleDays };
}
