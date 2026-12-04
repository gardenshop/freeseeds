import { MetaWhatsAppProvider, webhookPayloadHash } from "@gfs/core";

// Unwired local candidate: this archive is not an authorization to process or send.
const PREFIX = "emergency-0048-inbound/";
const MAX_BYTES = 1024 * 1024;

export async function archiveEmergency0048Envelope(input: {
  bucket: R2Bucket;
  body: ArrayBuffer;
  signature: string | null;
  appSecret: string;
  phoneId: string;
}): Promise<{ hash: string; messages: number; statuses: number }> {
  const body = input.body.slice(0);
  const phoneId = input.phoneId.trim();
  if (!input.appSecret || !phoneId || body.byteLength === 0 || body.byteLength > MAX_BYTES) throw new Error("EMERGENCY_INTAKE_INVALID");
  const provider = new MetaWhatsAppProvider({ enabled: false, graphVersion: "" });
  if (!await provider.validateSignature(body, input.signature, input.appSecret)) throw new Error("EMERGENCY_SIGNATURE_INVALID");

  let payload: { entry?: unknown };
  try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(body)); }
  catch { throw new Error("EMERGENCY_ENVELOPE_INVALID"); }
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.entry) || !payload.entry.length) throw new Error("EMERGENCY_ENVELOPE_INVALID");
  let messages = 0;
  let statuses = 0;
  for (const entry of payload.entry) {
    if (!entry || !Array.isArray(entry.changes) || !entry.changes.length) throw new Error("EMERGENCY_ENVELOPE_INVALID");
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== "messages" || !value || value.metadata?.phone_number_id !== phoneId) throw new Error("EMERGENCY_PHONE_OR_FIELD_INVALID");
      if ((value.messages !== undefined && !Array.isArray(value.messages)) || (value.statuses !== undefined && !Array.isArray(value.statuses))) throw new Error("EMERGENCY_ENVELOPE_INVALID");
      messages += value.messages?.length ?? 0;
      statuses += value.statuses?.length ?? 0;
    }
  }
  if (!messages && !statuses) throw new Error("EMERGENCY_ENVELOPE_INVALID");

  const hash = await webhookPayloadHash(body);
  const key = `${PREFIX}${hash}.json`;
  const matches = (object: R2Object) => object.size === body.byteLength && object.customMetadata?.purpose === "emergency-0048-webhook" && object.customMetadata?.sha256 === hash && object.httpMetadata?.contentType === "application/json";
  const existing = await input.bucket.head(key);
  if (existing && !matches(existing)) throw new Error("EMERGENCY_ARCHIVE_MISMATCH");
  if (!existing) await input.bucket.put(key, body, { httpMetadata: { contentType: "application/json", cacheControl: "private, no-store", contentDisposition: "attachment" }, customMetadata: { purpose: "emergency-0048-webhook", sha256: hash } });
  const stored = await input.bucket.get(key);
  if (!stored || !matches(stored)) throw new Error("EMERGENCY_ARCHIVE_UNAVAILABLE");
  const readback = await stored.arrayBuffer();
  if (readback.byteLength !== body.byteLength || await webhookPayloadHash(readback) !== hash) throw new Error("EMERGENCY_ARCHIVE_MISMATCH");
  return { hash, messages, statuses };
}
