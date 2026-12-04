import { describe, expect, it } from "vitest";
import { archiveEmergency0048Envelope } from "../apps/api/src/emergency-0048-intake";
import { signRecoveryWebhook, storeRecoveryWebhookPayload } from "../apps/api/src/recovery-payload";
import { createMemoryR2 } from "./helpers/memory-r2";

const secret = "synthetic-only-key";
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).buffer as ArrayBuffer;
const envelope = (phone = "synthetic-phone") => ({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, messages: [{ id: "synthetic-message" }], statuses: [{ id: "synthetic-status" }] } }] }] });

describe("unwired schema0048 emergency archive, synthetic only", () => {
  it("verifies and archives direct signed envelopes separately from the recovery backlog", async () => {
    const r2 = createMemoryR2();
    const body = encode(envelope());
    const old = await storeRecoveryWebhookPayload(r2.bucket, body);
    const signature = await signRecoveryWebhook(body, secret);
    const input = { bucket: r2.bucket, body, signature, appSecret: secret, phoneId: "synthetic-phone" };
    const result = await archiveEmergency0048Envelope(input);
    expect(result).toEqual({ hash: old.payloadHash, messages: 1, statuses: 1 });
    expect(r2.writes).toEqual([old.key, `emergency-0048-inbound/${result.hash}.json`]);
    expect(await archiveEmergency0048Envelope(input)).toEqual(result);
    expect(r2.writes).toHaveLength(2);
    expect(r2.objects.get(old.key)?.customMetadata.purpose).toBe("recovery-webhook");
  });

  it("rejects unsigned, tampered, wrong-phone and malformed envelopes before storage", async () => {
    const r2 = createMemoryR2();
    const body = encode(envelope());
    const signature = await signRecoveryWebhook(body, secret);
    const base = { bucket: r2.bucket, body, signature, appSecret: secret, phoneId: "synthetic-phone" };
    await expect(archiveEmergency0048Envelope({ ...base, signature: null })).rejects.toThrow("EMERGENCY_SIGNATURE_INVALID");
    await expect(archiveEmergency0048Envelope({ ...base, body: encode(envelope("other")) })).rejects.toThrow("EMERGENCY_SIGNATURE_INVALID");
    const wrong = encode(envelope("other"));
    await expect(archiveEmergency0048Envelope({ ...base, body: wrong, signature: await signRecoveryWebhook(wrong, secret) })).rejects.toThrow("EMERGENCY_PHONE_OR_FIELD_INVALID");
    const malformed = encode({ entry: [null] });
    await expect(archiveEmergency0048Envelope({ ...base, body: malformed, signature: await signRecoveryWebhook(malformed, secret) })).rejects.toThrow("EMERGENCY_ENVELOPE_INVALID");
    expect(r2.writes).toHaveLength(0);
  });

  it("fails closed on corrupt archive readback and never repairs existing evidence", async () => {
    const r2 = createMemoryR2();
    const body = encode(envelope());
    const input = { bucket: r2.bucket, body, signature: await signRecoveryWebhook(body, secret), appSecret: secret, phoneId: "synthetic-phone" };
    const result = await archiveEmergency0048Envelope(input);
    const object = r2.objects.get(`emergency-0048-inbound/${result.hash}.json`)!;
    new Uint8Array(object.body)[0] ^= 1;
    await expect(archiveEmergency0048Envelope(input)).rejects.toThrow("EMERGENCY_ARCHIVE_MISMATCH");
    expect(r2.writes).toHaveLength(1);
  });
});
