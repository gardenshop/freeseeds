import { webhookPayloadHash } from "@gfs/core";

const PREFIX = "recovery-inbound/";

function recoveryPayloadKey(payloadHash: string): string {
  if (!/^[a-f0-9]{64}$/.test(payloadHash)) throw new Error("RECOVERY_PAYLOAD_HASH_INVALID");
  return `${PREFIX}${payloadHash}.json`;
}

function metadataMatches(object: R2Object | R2ObjectBody, payloadHash: string, size: number): boolean {
  return object.size === size
    && object.customMetadata?.purpose === "recovery-webhook"
    && object.customMetadata?.sha256 === payloadHash
    && object.httpMetadata?.contentType === "application/json";
}

async function readVerifiedRecoveryPayload(bucket: R2Bucket, payloadHash: string, expectedBytes?: number): Promise<ArrayBuffer> {
  const key = recoveryPayloadKey(payloadHash);
  const object = await bucket.get(key);
  if (!object || !metadataMatches(object, payloadHash, expectedBytes ?? object.size)) throw new Error("RECOVERY_PAYLOAD_UNAVAILABLE");
  const body = await object.arrayBuffer();
  if (body.byteLength !== object.size || await webhookPayloadHash(body) !== payloadHash) throw new Error("RECOVERY_PAYLOAD_HASH_MISMATCH");
  return body;
}

export async function storeRecoveryWebhookPayload(bucket: R2Bucket, rawBody: ArrayBuffer): Promise<{ payloadHash: string; key: string; bytes: number }> {
  const payloadHash = await webhookPayloadHash(rawBody);
  const key = recoveryPayloadKey(payloadHash);
  let object = await bucket.head(key);
  if (object && !metadataMatches(object, payloadHash, rawBody.byteLength)) throw new Error("RECOVERY_PAYLOAD_METADATA_MISMATCH");
  if (!object) {
    await bucket.put(key, rawBody, {
      httpMetadata: { contentType: "application/json", cacheControl: "private, no-store", contentDisposition: "attachment" },
      customMetadata: { purpose: "recovery-webhook", sha256: payloadHash }
    });
    object = await bucket.head(key);
  }
  if (!object || !metadataMatches(object, payloadHash, rawBody.byteLength)) throw new Error("RECOVERY_PAYLOAD_READBACK_UNAVAILABLE");
  const storedBody = await readVerifiedRecoveryPayload(bucket, payloadHash, rawBody.byteLength);
  if (storedBody.byteLength !== rawBody.byteLength) throw new Error("RECOVERY_PAYLOAD_SIZE_MISMATCH");
  return { payloadHash, key, bytes: storedBody.byteLength };
}

export async function readRecoveryWebhookPayload(bucket: R2Bucket, payloadHash: string): Promise<ArrayBuffer> {
  return readVerifiedRecoveryPayload(bucket, payloadHash);
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function constantTimeHexEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

async function recoveryHmac(secret: string, value: string | ArrayBuffer): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes)));
}

export async function signRecoveryWebhook(rawBody: ArrayBuffer, secret: string): Promise<string> {
  return `sha256=${await recoveryHmac(secret, rawBody)}`;
}

export async function createRecoveryResumeProof(secret: string, payloadHash: string, messageId: string): Promise<string> {
  return recoveryHmac(secret, `GFS-RECOVERY-RESUME-001\n${payloadHash}\n${messageId}`);
}

export async function verifyRecoveryResumeProof(secret: string, payloadHash: string, messageId: string, proof: string): Promise<boolean> {
  return constantTimeHexEqual(await createRecoveryResumeProof(secret, payloadHash, messageId), proof);
}

export function recoveryMessagePayload(payload: unknown, messageId: string): string | null {
  if (!payload || typeof payload !== "object") return null;
  const root = structuredClone(payload) as { entry?: Array<{ changes?: Array<{ value?: { messages?: Array<{ id?: string }>; statuses?: unknown[] } }> }> };
  let matches = 0;
  const entries = (root.entry ?? []).flatMap((entry) => {
    const changes = (entry.changes ?? []).flatMap((change) => {
      const messages = change.value?.messages ?? [];
      const selected = messages.filter((message) => message.id === messageId);
      matches += selected.length;
      if (!selected.length || !change.value) return [];
      return [{ ...change, value: { ...change.value, messages: selected, statuses: [] } }];
    });
    return changes.length ? [{ ...entry, changes }] : [];
  });
  if (matches !== 1) return null;
  return JSON.stringify({ ...root, entry: entries });
}
