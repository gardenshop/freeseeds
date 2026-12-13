export type SafeCapiGraphError = { kind: "GRAPH_HTTP_ERROR" | "NETWORK_ERROR" | "INVALID_RESPONSE"; code?: string; subcode?: string; httpStatus?: number };

export type CapiDiagnosticCapability = {
  diagnostic: "META_CAPI_TOKEN_CAPABILITIES";
  graphVersion: string;
  credentialValid: boolean | null;
  credentialValidity: "VALID" | "INVALID" | "UNKNOWN";
  tokenSubjectId?: string;
  configuredAppId?: string;
  permissions: Array<{ permission: string; status: string }>;
  requiredPermissions: Record<string, boolean>;
  datasetId: string;
  datasetAccessible: boolean;
  wabaId: string;
  wabaAccessible: boolean;
  wabaIdentityMatches: boolean;
  wabaAppSubscribed: boolean | null;
  expiration: "UNAVAILABLE_WITHOUT_APP_DEBUG_TOKEN";
  graphErrors: SafeCapiGraphError[];
  readOnly: true;
  sendsEvents: false;
  writesDatabase: false;
};

function safeDigits(value: unknown): string | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) ? String(value) : typeof value === "string" && /^\d{1,32}$/.test(value) ? value : undefined;
}

export function safeCapiGraphError(value: unknown, httpStatus?: number, kind: SafeCapiGraphError["kind"] = "GRAPH_HTTP_ERROR"): SafeCapiGraphError {
  const object = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const error = object.error && typeof object.error === "object" ? object.error as Record<string, unknown> : object;
  const code = safeDigits(error.code);
  const subcode = safeDigits(error.error_subcode);
  return { kind, ...(code ? { code } : {}), ...(subcode ? { subcode } : {}), ...(httpStatus !== undefined ? { httpStatus } : {}) };
}

export async function matchesCapiDiagnosticToken(expected: string | undefined, supplied: string | undefined, capiToken: string | undefined, expiresAt: string | undefined, now = Date.now()): Promise<boolean> {
  const expiry = Date.parse(expiresAt ?? "");
  if (!expected || expected.length < 32 || expected.length > 512 || !supplied || supplied.length > 512 || !capiToken || !Number.isFinite(expiry) || expiry <= now || expiry > now + 15 * 60 * 1000) return false;
  const encoder = new TextEncoder();
  const [expectedDigest, suppliedDigest, capiDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
    crypto.subtle.digest("SHA-256", encoder.encode(capiToken))
  ]);
  const expectedBytes = new Uint8Array(expectedDigest);
  const suppliedBytes = new Uint8Array(suppliedDigest);
  const capiBytes = new Uint8Array(capiDigest);
  let difference = 0;
  let reuseDifference = 0;
  for (let index = 0; index < expectedBytes.length; index++) {
    difference |= expectedBytes[index]! ^ suppliedBytes[index]!;
    reuseDifference |= expectedBytes[index]! ^ capiBytes[index]!;
  }
  return difference === 0 && reuseDifference !== 0;
}

export function buildCapiDiagnosticCapability(input: Omit<CapiDiagnosticCapability, "diagnostic" | "expiration" | "readOnly" | "sendsEvents" | "writesDatabase">): CapiDiagnosticCapability {
  return { diagnostic: "META_CAPI_TOKEN_CAPABILITIES", expiration: "UNAVAILABLE_WITHOUT_APP_DEBUG_TOKEN", readOnly: true, sendsEvents: false, writesDatabase: false, ...input };
}
