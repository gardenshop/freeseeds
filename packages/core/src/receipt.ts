const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

export function validateReceipt(mimeType: string, size: number): void {
  if (!allowedMimeTypes.has(mimeType)) throw new Error("RECEIPT_MIME_NOT_ALLOWED");
  if (!Number.isInteger(size) || size <= 0 || size > MAX_RECEIPT_BYTES) throw new Error("RECEIPT_SIZE_NOT_ALLOWED");
}

/** True when the bytes begin with the signature of the declared receipt type (GFS-RECEIPT-INGESTION-001). */
export function receiptSignatureMatches(mime: string, body: ArrayBuffer): boolean {
  const b = new Uint8Array(body.slice(0, 12));
  if (mime === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (mime === "image/webp") return String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  if (mime === "application/pdf") return String.fromCharCode(...b.slice(0, 5)) === "%PDF-";
  return false;
}

export async function sha256Hex(body: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", body);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export async function storeReceipt(bucket: R2Bucket, orderNumber: string, media: { body: ArrayBuffer; mimeType: string; size: number; mediaId: string }, now = new Date()): Promise<{ objectKey: string; sha256: string }> {
  validateReceipt(media.mimeType, media.size);
  if (media.size !== media.body.byteLength) throw new Error("RECEIPT_SIZE_MISMATCH");
  const sha256 = await sha256Hex(media.body);
  const objectKey = `receipts/${orderNumber}/${now.toISOString().slice(0, 10)}/${crypto.randomUUID()}-${sha256.slice(0, 12)}`;
  await bucket.put(objectKey, media.body, { httpMetadata: { contentType: media.mimeType, cacheControl: "private, no-store", contentDisposition: "attachment" }, customMetadata: { mediaId: media.mediaId, sha256, orderNumber } });
  return { objectKey, sha256 };
}
