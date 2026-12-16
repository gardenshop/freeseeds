// GFS-WA-QA-001. Fail-closed checks for the isolated WhatsApp QA Worker.
export const PRODUCTION_IDENTIFIERS = [
  "1323932417479627", // production Phone Number ID
  "2616648355452496", // production WABA
  "1618774386685895", // production conversion dataset
  "2354726831735899", // production Meta app
  "923044429933", // production sender
  "03044429933",
  "101192938541236", // production Page
  "28410343535328014", // production Flow
  "870701809469791", // Hoja number: never connected
  "1932075647340454", // historical test WABA, not ours to use
  "17b7e9f6-e08b-4bff-a756-10de30b49ab1", // production D1
  "getfreeseeds-staging",
  "getfreeseeds-receipts-staging",
  "getfreeseeds-events-staging"
] as const;

/** Synthetic recipients only: 92 followed by 000 is not an assignable Pakistani mobile number. */
export const QA_RECIPIENT = /^\+?92000\d{7}$/;

export function productionIdentifiersIn(text: string): string[] {
  return PRODUCTION_IDENTIFIERS.filter((id) => text.includes(id));
}

export function qaEnvironmentProblems(env: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const strings = Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  for (const [name, value] of strings) if (productionIdentifiersIn(value).length) problems.push(`PRODUCTION_IDENTIFIER_IN:${name}`);
  if (env.GFS_ENVIRONMENT !== "WA_QA") problems.push("ENVIRONMENT_IS_NOT_WA_QA");
  if (env.META_CAPI_ENABLED !== "false") problems.push("CAPI_MUST_BE_DISABLED");
  if (env.META_DATASET_ID) problems.push("DATASET_MUST_BE_ABSENT");
  if (typeof env.QA_CONTROL_KEY !== "string" || env.QA_CONTROL_KEY.length < 32) problems.push("CONTROL_KEY_MISSING");
  return problems;
}

/** Every customer number named in a webhook body, inbound or status. */
export function webhookParties(payload: unknown): string[] {
  const parties: string[] = [];
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: { messages?: Array<{ from?: unknown }>; statuses?: Array<{ recipient_id?: unknown }> } }> }> } | null)?.entry ?? [];
  for (const entry of entries) for (const change of entry.changes ?? []) {
    for (const message of change.value?.messages ?? []) parties.push(String(message.from ?? ""));
    for (const status of change.value?.statuses ?? []) parties.push(String(status.recipient_id ?? ""));
  }
  return parties;
}
