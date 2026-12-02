import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMemoryR2 } from "./helpers/memory-r2";
import { readRecoveryWebhookPayload, storeRecoveryWebhookPayload } from "../apps/api/src/recovery-payload";

describe("Recovery webhook payload durability", () => {
  it("stores the exact signed body privately under a content-addressed key and is idempotent", async () => {
    const r2 = createMemoryR2();
    const text = JSON.stringify({ object: "synthetic", event: { message: "SYNTHETIC_ONLY" } });
    const body = new TextEncoder().encode(text).buffer as ArrayBuffer;
    const hash = createHash("sha256").update(new Uint8Array(body)).digest("hex");
    const first = await storeRecoveryWebhookPayload(r2.bucket, body);
    const second = await storeRecoveryWebhookPayload(r2.bucket, body);
    expect(first).toEqual({ payloadHash: hash, key: `recovery-inbound/${hash}.json`, bytes: body.byteLength });
    expect(second).toEqual(first);
    expect(r2.writes).toEqual([`recovery-inbound/${hash}.json`]);
    expect(Buffer.from(await readRecoveryWebhookPayload(r2.bucket, hash)).toString("utf8")).toBe(text);
    const stored = r2.objects.get(first.key);
    expect(stored?.httpMetadata).toMatchObject({ contentType: "application/json", cacheControl: "private, no-store", contentDisposition: "attachment" });
    expect(stored?.customMetadata).toEqual({ purpose: "recovery-webhook", sha256: hash });
    expect(first.key).not.toContain("SYNTHETIC_ONLY");
  });

  it("fails closed for missing, tampered, or wrong-hash payloads", async () => {
    const r2 = createMemoryR2();
    const body = new TextEncoder().encode(JSON.stringify({ event: "SYNTHETIC" })).buffer as ArrayBuffer;
    const saved = await storeRecoveryWebhookPayload(r2.bucket, body);
    const stored = r2.objects.get(saved.key);
    if (!stored) throw new Error("SYNTHETIC_R2_OBJECT_MISSING");
    stored.body = new TextEncoder().encode(JSON.stringify({ event: "ALTERED" })).buffer as ArrayBuffer;
    await expect(readRecoveryWebhookPayload(r2.bucket, saved.payloadHash)).rejects.toThrow("RECOVERY_PAYLOAD_HASH_MISMATCH");
    await r2.bucket.delete(saved.key);
    await expect(readRecoveryWebhookPayload(r2.bucket, saved.payloadHash)).rejects.toThrow("RECOVERY_PAYLOAD_UNAVAILABLE");
  });
});
