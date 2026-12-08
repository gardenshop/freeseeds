import { karachiOrderDate } from "@gfs/core";

export type TrackingPrefix = "VPL" | "RGL";
export type TrackingAllocation =
  | { status: "ALLOCATED" | "EXISTING"; reference: string }
  | { status: "NOT_ELIGIBLE" | "SEQUENCE_EXHAUSTED" };

/**
 * Allocates one internal shipment reference per order, atomically and idempotently. The `GFS-` form is
 * deliberately unlike a Pakistan Post article number so it cannot be mistaken for, or collide with, one.
 * `eligibilitySql` is a predicate over `orders o` for this prefix; it is checked in the
 * same transaction that takes the number, so an ineligible order consumes nothing.
 */
export async function allocateTrackingReference(
  db: D1Database,
  input: { orderId: string; prefix: TrackingPrefix; actor: string; eligibilitySql: string; now?: Date },
): Promise<TrackingAllocation> {
  const now = input.now ?? new Date();
  const month = karachiOrderDate(now).slice(2, 6);
  const eligible = `EXISTS(SELECT 1 FROM orders o WHERE o.id=? AND ${input.eligibilitySql}) AND NOT EXISTS(SELECT 1 FROM tracking_references t WHERE t.order_id=?)`;
  const read = () => db.prepare("SELECT reference,prefix FROM tracking_references WHERE order_id=?").bind(input.orderId).first<{ reference: string; prefix: TrackingPrefix }>();
  const existing = await read();
  if (existing) return existing.prefix === input.prefix ? { status: "EXISTING", reference: existing.reference } : { status: "NOT_ELIGIBLE" };
  await db.batch([
    db.prepare(`INSERT INTO tracking_reference_sequences(prefix,month,next_sequence) SELECT ?,?,2 WHERE ${eligible}
      ON CONFLICT(prefix,month) DO UPDATE SET next_sequence=next_sequence+1 WHERE next_sequence<=9999`)
      .bind(input.prefix, month, input.orderId, input.orderId),
    db.prepare(`INSERT INTO tracking_references(order_id,reference,prefix,month,sequence,allocated_by,allocated_at)
      SELECT ?,'GFS-'||prefix||'-'||month||'-'||printf('%04d',next_sequence-1),prefix,month,next_sequence-1,?,?
      FROM tracking_reference_sequences WHERE changes()=1 AND prefix=? AND month=?`)
      .bind(input.orderId, input.actor, now.toISOString(), input.prefix, month),
  ]);
  const allocated = await read();
  if (allocated) return { status: "ALLOCATED", reference: allocated.reference };
  const stillEligible = await db.prepare(`SELECT 1 AS yes WHERE ${eligible}`).bind(input.orderId, input.orderId).first();
  return { status: stillEligible ? "SEQUENCE_EXHAUSTED" : "NOT_ELIGIBLE" };
}
