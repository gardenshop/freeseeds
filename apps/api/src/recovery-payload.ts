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
