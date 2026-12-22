// Task113: authenticated preview/download of the stored server-rendered customer label (private R2 PNG).
// It reads only what fulfillment generated and audited. It never renders, never changes eligibility or booking, and never makes the object public.
import { PUBLIC_ARTICLE_SQL } from "../../../packages/core/src/tracking-allocation";
import { downloadName } from "./download-name";

export type LabelPreviewResult =
  | { ok: true; body: Uint8Array; sha256: string; article: string }
  | { ok: false; status: 404 | 409 | 410 | 503; error: string };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readStoredLabel(db: D1Database | undefined, bucket: R2Bucket | undefined, orderId: string): Promise<LabelPreviewResult> {
  if (!db || !bucket) return { ok: false, status: 503, error: "LABEL_PREVIEW_UNAVAILABLE" };
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(orderId)) return { ok: false, status: 404, error: "ORDER_NOT_FOUND" };
  const order = await db.prepare("SELECT id FROM orders WHERE id=?").bind(orderId).first<{ id: string }>();
  if (!order) return { ok: false, status: 404, error: "ORDER_NOT_FOUND" };
  const audit = await db.prepare("SELECT json_extract(metadata_json,'$.article') AS article,json_extract(metadata_json,'$.sha256') AS sha256,json_extract(metadata_json,'$.mime') AS mime FROM audit_log WHERE entity_type='ORDER' AND entity_id=? AND action='ORDER_LABEL_GENERATED' ORDER BY created_at DESC,rowid DESC LIMIT 1")
    .bind(orderId).first<{ article: string | null; sha256: string | null; mime: string | null }>();
  if (!audit?.article || !audit.sha256 || audit.mime !== "image/png" || !/^[0-9a-f]{64}$/.test(audit.sha256)) return { ok: false, status: 404, error: "LABEL_NOT_GENERATED" };
  const current = await db.prepare(`SELECT ${PUBLIC_ARTICLE_SQL("t")} AS article FROM tracking_references t WHERE t.order_id=?`).bind(orderId).first<{ article: string }>();
  if (!current || current.article !== audit.article) return { ok: false, status: 409, error: "LABEL_ARTICLE_MISMATCH" };
  // GFS-LABEL-RETENTION-001: after verified delivery the temporary image is deleted; the audit keeps the hash and message evidence.
  const removed = await db.prepare("SELECT 1 AS yes FROM audit_log WHERE entity_type='ORDER' AND entity_id=? AND action='ORDER_LABEL_DELETED' LIMIT 1").bind(orderId).first();
  if (removed) return { ok: false, status: 410, error: "LABEL_DELETED_AFTER_DELIVERY" };
  const object = await bucket.get(`labels/${orderId}/${audit.article}-${audit.sha256}.png`);
  if (!object) return { ok: false, status: 404, error: "LABEL_IMAGE_MISSING" };
  const body = new Uint8Array(await object.arrayBuffer());
  if (body.length < 8 || PNG_SIGNATURE.some((value, index) => body[index] !== value)) return { ok: false, status: 409, error: "LABEL_NOT_PNG" };
  if ((await sha256Hex(body)) !== audit.sha256) return { ok: false, status: 409, error: "LABEL_DIGEST_MISMATCH" };
  return { ok: true, body, sha256: audit.sha256, article: audit.article };
}

export function labelPreviewResponse(result: LabelPreviewResult, download: boolean): Response {
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  return new Response(result.body, { headers: {
    "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${downloadName(`Label-${result.article}`, "png")}"`,
    "X-Label-SHA256": result.sha256, "X-Label-Article": result.article
  } });
}
