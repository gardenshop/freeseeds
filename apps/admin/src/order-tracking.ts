// GFS-WEB-023: the one tracking number Admin shows for an order. The reservation (tracking_references) is what the customer
// was given; ORDER_TRACKING_ASSIGNED records the Pakistan Post booking. A reservation is never shown as dispatched.
import { normalizeArticleId, pakistanPostViewUrl } from "../../../packages/core/src/postal";
import { isQuarantinedArticle, PUBLIC_ARTICLE_SQL } from "../../../packages/core/src/tracking-allocation";

export type OrderTracking = { number: string; status: "RESERVED" | "BOOKED" | "DISPATCHED"; url: string | null };
const DISPATCHED = ["DISPATCHED", "DELIVERED", "COLLECTION_PENDING"];

/** Adds `tracking` to each order view. Test orders never show a postal number; D1 allows 100 bindings, the largest page. */
export async function attachTracking<T extends { id: unknown; state: unknown }>(db: D1Database, rows: Record<string, unknown>[], views: T[]): Promise<Array<T & { tracking: OrderTracking | null }>> {
  const ids = views.map((view) => String(view.id));
  const reserved = new Map<string, string>(), booked = new Map<string, string>();
  if (ids.length) {
    const marks = ids.map(() => "?").join(",");
    // A database without the allocator tables simply has no reservations.
    try {
      const found = await db.prepare(`SELECT t.order_id AS id,${PUBLIC_ARTICLE_SQL("t")} AS number FROM tracking_references t WHERE t.order_id IN (${marks})`).bind(...ids).all<{ id: string; number: string }>();
      for (const row of found.results ?? []) if (!isQuarantinedArticle(row.number)) reserved.set(row.id, row.number);
    } catch (error) {
      if (!/no such table/i.test(error instanceof Error ? error.message : String(error))) throw error;
    }
    const assigned = await db.prepare(`SELECT entity_id AS id,json_extract(metadata_json,'$.trackingNumber') AS number FROM audit_log WHERE entity_type='ORDER' AND action='ORDER_TRACKING_ASSIGNED' AND entity_id IN (${marks}) ORDER BY created_at`).bind(...ids).all<{ id: string; number: string | null }>();
    for (const row of assigned.results ?? []) if (row.number) booked.set(row.id, row.number);
  }
  const test = new Set(rows.filter((row) => Number(row.web_test ?? 0) === 1).map((row) => String(row.id)));
  return views.map((view) => {
    const id = String(view.id);
    const number = test.has(id) ? undefined : booked.get(id) ?? reserved.get(id);
    if (!number) return { ...view, tracking: null };
    const article = normalizeArticleId(number);
    const status = DISPATCHED.includes(String(view.state)) ? "DISPATCHED" : booked.has(id) ? "BOOKED" : "RESERVED";
    return { ...view, tracking: { number, status, url: article ? pakistanPostViewUrl(article) : null } };
  });
}

/** A search that looks like a tracking number also matches reserved and booked numbers. */
export function trackingSearch(search: string): { sql: string; bindings: string[] } | null {
  const value = search.trim().toUpperCase();
  if (!/^(VPL|RGL)\d{0,8}$/.test(value)) return null;
  return {
    sql: `(o.id IN (SELECT t.order_id FROM tracking_references t WHERE ${PUBLIC_ARTICLE_SQL("t")} LIKE ?) OR o.id IN (SELECT a.entity_id FROM audit_log a WHERE a.action='ORDER_TRACKING_ASSIGNED' AND upper(json_extract(a.metadata_json,'$.trackingNumber')) LIKE ?))`,
    bindings: [`%${value}%`, `%${value}%`]
  };
}

/** Appended to the Orders page: number beside the order reference, Copy, Track, and the Post booking for a reserved number. */
export const ORDER_TRACKING_SCRIPT = `const trackingActions=addActions;addActions=(order)=>{trackingActions(order);const tracking=order.tracking,title=detail.querySelector('.detail-header h2');if(!tracking||!title)return;const bar=document.createElement('div');bar.dataset.orderTracking='';bar.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0';const number=document.createElement('strong');number.style.fontSize='1.25rem';number.textContent=tracking.number;const state=document.createElement('span');state.className='badge';state.textContent=tracking.status==='RESERVED'?'Reserved, not dispatched':tracking.status==='BOOKED'?'Booked, not dispatched':'Dispatched';const copy=actionButton('Copy tracking number',async()=>{await navigator.clipboard.writeText(tracking.number);copy.textContent='Copied'});bar.append(number,state,copy);if(tracking.url){const link=document.createElement('a');link.href=tracking.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Track on Pakistan Post';bar.append(link)}title.after(bar);const root=detail.querySelector('.actions');if(!root)return;for(const button of [...root.querySelectorAll('button')]){if(button.textContent==='Allocate internal VPL/RGL reference'||(tracking.status==='RESERVED'&&button.textContent==='Assign Tracking'))button.remove()}if(tracking.status!=='RESERVED'||order.archivedAt||order.fulfillmentHold||!['COD_PENDING','PAID','PACKING'].includes(order.state))return;root.append(actionButton('Record Post booking',async()=>{const bookingEvidence=prompt('Pakistan Post booking receipt or reference for '+tracking.number);if(bookingEvidence&&confirmAction(order,'Record Post booking of '+tracking.number))await run('/api/orders/'+encodeURIComponent(order.id)+'/tracking',{trackingNumber:tracking.number,bookingEvidence:bookingEvidence,confirmation:order.orderNumber})}))};`;
