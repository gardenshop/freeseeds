// FLOW_V2: the first message carries the offer and a one-tap "continue" button, replacing the separate
// language and offer steps. The setting is "true", a percentage such as "10", or anything else for off.
let rolloutPercent = 0;

export function configureFlowV2(value: unknown): void {
  const text = String(value ?? "").trim();
  if (text === "true") rolloutPercent = 100;
  else rolloutPercent = /^\d{1,3}$/.test(text) ? Math.min(100, Number(text)) : 0;
}

/** Stable per customer, so one person always sees the same flow. */
export function isFlowV2User(waId: string): boolean {
  if (rolloutPercent <= 0) return false;
  if (rolloutPercent >= 100) return true;
  let hash = 0x811c9dc5;
  for (const char of waId.replace(/\D/g, "")) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return hash % 100 < rolloutPercent;
}
