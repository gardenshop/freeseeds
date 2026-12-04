import { archiveEmergency0048Envelope } from "./emergency-0048-intake";

// Diagnostic only: even a candidate requires separate atomic admission and all send gates.
export async function classifyEmergency0048Freshness(input: {
  db: D1Database;
  bucket: R2Bucket;
  body: ArrayBuffer;
  signature: string | null;
  appSecret: string;
  phoneId: string;
  activationCutoffSeconds: number;
  nowSeconds: number;
}): Promise<Array<"CANDIDATE" | "HELD">> {
  const body = input.body.slice(0);
  await archiveEmergency0048Envelope({ ...input, body });
  const payload = JSON.parse(new TextDecoder().decode(body)) as {
    entry: Array<{ changes: Array<{ value: { messages?: Array<{ id?: unknown; timestamp?: unknown }> } }> }>;
  };
  const messages = payload.entry.flatMap((entry) => entry.changes.flatMap((change) => change.value.messages ?? []));
  const validClock = Number.isSafeInteger(input.activationCutoffSeconds) && input.activationCutoffSeconds > 0 &&
    Number.isSafeInteger(input.nowSeconds) && input.nowSeconds > input.activationCutoffSeconds;
  const counts = new Map<string, number>();
  for (const message of messages) {
    if (message && typeof message.id === "string") counts.set(message.id, (counts.get(message.id) ?? 0) + 1);
  }
  const results: Array<"CANDIDATE" | "HELD"> = [];
  for (const message of messages) {
    const id = message?.id;
    const timestamp = message?.timestamp;
    if (!validClock || typeof id !== "string" || !id || id !== id.trim() || id.length > 512 || counts.get(id) !== 1 ||
        typeof timestamp !== "string" || !/^[1-9][0-9]*$/.test(timestamp)) {
      results.push("HELD");
      continue;
    }
    const seconds = Number(timestamp);
    if (!Number.isSafeInteger(seconds) || seconds <= input.activationCutoffSeconds || seconds > input.nowSeconds) {
      results.push("HELD");
      continue;
    }
    // Any existing event, including Recovery, defeats a freshness candidate.
    const existing = await input.db.prepare("SELECT 1 AS present FROM whatsapp_events WHERE provider_event_id=? LIMIT 1")
      .bind(`message:${id}`).first<{ present: number }>();
    results.push(existing === null ? "CANDIDATE" : "HELD");
  }
  return results;
}

// Admission only: no status here authorizes processing, delivery, or backlog replay.
export async function admitEmergency0048Envelope(input: {
  db: D1Database;
  bucket: R2Bucket;
  body: ArrayBuffer;
  signature: string | null;
  appSecret: string;
  phoneId: string;
}): Promise<{ admitted: number; existing: number; statusesHeld: number }> {
  // Validate all message IDs before creating any database records.
  const body = input.body.slice(0);
  const archive = await archiveEmergency0048Envelope({ ...input, body });
  const payload = JSON.parse(new TextDecoder().decode(body)) as {
    entry: Array<{ changes: Array<{ value: { messages?: Array<{ id?: unknown }> } }> }>;
  };
  const ids: string[] = [];
  for (const entry of payload.entry) for (const change of entry.changes) for (const message of change.value.messages ?? []) {
    if (!message || typeof message.id !== "string" || !message.id.trim() || message.id !== message.id.trim() || message.id.length > 512) throw new Error("EMERGENCY_MESSAGE_ID_INVALID");
    ids.push(message.id);
  }
  let admitted = 0;
  for (const id of ids) {
    const result = await input.db.prepare(`INSERT INTO whatsapp_events
      (id,provider_event_id,event_type,payload_hash,status,correlation_id,created_at)
      VALUES(?,?,'MESSAGE',?,'EMERGENCY_0048_ADMITTED_HOLD',?,?)
      ON CONFLICT(provider_event_id) DO NOTHING`)
      .bind(crypto.randomUUID(), `message:${id}`, archive.hash, crypto.randomUUID(), new Date().toISOString()).run();
    if (!result.success) throw new Error("EMERGENCY_ADMISSION_UNAVAILABLE");
    admitted += Number(result.meta.changes ?? 0);
  }
  return { admitted, existing: ids.length - admitted, statusesHeld: archive.statuses };
}
