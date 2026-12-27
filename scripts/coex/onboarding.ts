// GFS-WA-COEX-009. Server-side completion of coexistence Embedded Signup for the secondary number only.
// The authorization code is exchanged here (never shown, logged or stored); the business token is validated with
// debug_token and stored only AES-GCM encrypted. Every Graph call goes through a fixed allowlist; production
// identifiers are refused. Graph error bodies are never stored: only numeric codes.
import { PRODUCTION_IDENTIFIERS, productionIdentifiersIn } from "./isolation";

export const SIGNUP_COMPLETE_PATH = "/coex/signup/complete";
export const STATE_TTL_MS = 15 * 60 * 1000;
const REQUIRED_SCOPES = ["whatsapp_business_management", "whatsapp_business_messaging"] as const;
const ID = /^\d{5,25}$/;

export type OnboardingEnv = {
  DB: D1Database;
  META_APP_SECRET?: string;
  COEX_META_APP_ID?: string;
  COEX_GRAPH_VERSION?: string;
  COEX_SECONDARY_PHONE_NUMBER_ID?: string;
  COEX_TOKEN_KEY?: string;
};
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
export type SignupInput = { state?: unknown; code?: unknown; waba_id?: unknown; phone_number_id?: unknown; business_id?: unknown };
export type OnboardingRow = {
  id: number; status: string; waba_id: string | null; phone_number_id: string | null; business_id: string | null;
  token_ciphertext: string | null; token_iv: string | null; token_expires_at: string | null; scopes_ok: number;
  is_on_biz_app: number | null; platform_type: string | null; subscribed_at: string | null;
  contacts_sync_request_id: string | null; history_sync_request_id: string | null; error_code: string | null;
};

const enc = new TextEncoder();
const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256Hex(text: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Configuration problems that keep onboarding from running (fail closed). */
export function onboardingConfigProblems(env: OnboardingEnv): string[] {
  const problems: string[] = [];
  if (!ID.test(env.COEX_META_APP_ID ?? "")) problems.push("APP_ID_MISSING");
  else if ((PRODUCTION_IDENTIFIERS as readonly string[]).includes(env.COEX_META_APP_ID!)) problems.push("APP_IS_THE_PRODUCTION_APP");
  if (!/^v\d{2}\.\d$/.test(env.COEX_GRAPH_VERSION ?? "")) problems.push("GRAPH_VERSION_MISSING");
  if (!/^[0-9a-f]{64}$/.test(env.COEX_TOKEN_KEY ?? "")) problems.push("TOKEN_KEY_MISSING");
  if (typeof env.META_APP_SECRET !== "string" || env.META_APP_SECRET.length < 16) problems.push("APP_SECRET_MISSING");
  if (!ID.test(env.COEX_SECONDARY_PHONE_NUMBER_ID ?? "")) problems.push("SECONDARY_PHONE_NUMBER_ID_MISSING");
  return problems;
}

/** Only these Graph calls may be made during onboarding. Returns a refusal code or null. */
export function onboardingCallRefusal(url: string, method: string, ids: { waba?: string; phone?: string }): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return "ONBOARDING_URL_INVALID"; }
  if (u.protocol !== "https:" || u.hostname !== "graph.facebook.com") return "ONBOARDING_HOST_FORBIDDEN";
  const path = u.pathname.replace(/^\/v\d{2}\.\d/, "");
  const ownIdentifiers = [...u.searchParams.entries()].filter(([k]) => !["client_secret", "access_token", "input_token", "code"].includes(k)).map(([, v]) => v).join(" ");
  if (productionIdentifiersIn(path + " " + ownIdentifiers).length) return "ONBOARDING_PRODUCTION_IDENTIFIER";
  const allowed: Array<[string, string]> = [["GET", "/oauth/access_token"], ["GET", "/debug_token"]];
  if (ids.phone) allowed.push(["GET", `/${ids.phone}`], ["POST", `/${ids.phone}/smb_app_data`]);
  if (ids.waba) allowed.push(["POST", `/${ids.waba}/subscribed_apps`]);
  return allowed.some(([m, p]) => m === method.toUpperCase() && p === path) ? null : "ONBOARDING_CALL_FORBIDDEN";
}

async function tokenKey(hex: string): Promise<CryptoKey> {
  const raw = Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encryptToken(token: string, hexKey: string): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokenKey(hexKey), enc.encode(token));
  return { ciphertext: b64(ct), iv: b64(iv) };
}
export async function decryptToken(ciphertext: string, iv: string, hexKey: string): Promise<string> {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await tokenKey(hexKey), unb64(ciphertext));
  return new TextDecoder().decode(pt);
}

/** One-time state for the signup page; only its SHA-256 is stored. */
export async function issueState(db: D1Database, now: Date): Promise<string> {
  const state = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await db.prepare("INSERT INTO coex_signup_state(state_hash, created_at) VALUES (?, ?)").bind(await sha256Hex(state), now.toISOString()).run();
  return state;
}
export async function consumeState(db: D1Database, state: string, now: Date): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(state)) return false;
  const since = new Date(now.getTime() - STATE_TTL_MS).toISOString();
  const r = await db.prepare("UPDATE coex_signup_state SET used_at = ? WHERE state_hash = ? AND used_at IS NULL AND created_at >= ?")
    .bind(now.toISOString(), await sha256Hex(state), since).run();
  return (r.meta?.changes ?? 0) > 0;
}

type GraphResult = { ok: boolean; status: number; json: Record<string, unknown>; errorCode?: string };
async function graph(fetchFn: FetchLike, url: string, init: RequestInit, ids: { waba?: string; phone?: string }): Promise<GraphResult> {
  const refused = onboardingCallRefusal(url, init.method ?? "GET", ids);
  if (refused) return { ok: false, status: 0, json: {}, errorCode: refused };
  let res: Response;
  try { res = await fetchFn(url, init); } catch { return { ok: false, status: 0, json: {}, errorCode: "NETWORK" }; }
  const json = await res.json().catch(() => ({})) as Record<string, unknown>;
  const err = json.error as { code?: unknown; error_subcode?: unknown } | undefined;
  return { ok: res.ok && !err, status: res.status, json, errorCode: err ? `GRAPH_${String(err.code ?? "")}${err.error_subcode ? "_" + String(err.error_subcode) : ""}` : res.ok ? undefined : `HTTP_${res.status}` };
}

async function update(db: D1Database, id: number, fields: Record<string, unknown>, now: Date): Promise<void> {
  const keys = Object.keys(fields);
  await db.prepare(`UPDATE coex_onboarding SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => fields[k] as never), now.toISOString(), id).run();
}

export async function loadOnboarding(db: D1Database): Promise<OnboardingRow | null> {
  return db.prepare("SELECT * FROM coex_onboarding ORDER BY id DESC LIMIT 1").first<OnboardingRow>();
}

/** Public, credential-free view of the latest onboarding record. */
export function onboardingSummary(row: OnboardingRow | null) {
  if (!row) return { status: "NONE" };
  return {
    status: row.status, waba_id: row.waba_id, phone_number_id: row.phone_number_id, token_stored: Boolean(row.token_ciphertext),
    token_expires_at: row.token_expires_at, scopes_ok: row.scopes_ok === 1, is_on_biz_app: row.is_on_biz_app === null ? null : row.is_on_biz_app === 1,
    platform_type: row.platform_type, subscribed: Boolean(row.subscribed_at), contacts_sync_requested: Boolean(row.contacts_sync_request_id),
    history_sync_requested: Boolean(row.history_sync_request_id), error_code: row.error_code
  };
}

/** Exchange the code, validate the token and assets, store the token encrypted, then run the post-onboarding steps. */
export async function completeOnboarding(env: OnboardingEnv, input: SignupInput, fetchFn: FetchLike, now: Date): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const problems = onboardingConfigProblems(env);
  if (problems.length) return { httpStatus: 503, body: { error: "COEX_ONBOARDING_NOT_CONFIGURED", problems } };
  const code = typeof input.code === "string" ? input.code : "";
  const waba = typeof input.waba_id === "string" ? input.waba_id : "";
  const phone = typeof input.phone_number_id === "string" ? input.phone_number_id : "";
  const business = typeof input.business_id === "string" && ID.test(input.business_id) ? input.business_id : null;
  if (typeof input.state !== "string" || !(await consumeState(env.DB, input.state, now))) return { httpStatus: 403, body: { error: "COEX_SIGNUP_STATE_INVALID" } };
  if (!code || code.length > 2048 || !/^[A-Za-z0-9_\-.#=]+$/.test(code)) return { httpStatus: 400, body: { error: "COEX_SIGNUP_CODE_INVALID" } };
  if (!ID.test(waba) || !ID.test(phone)) return { httpStatus: 400, body: { error: "COEX_SIGNUP_ASSET_IDS_MISSING" } };
  if (productionIdentifiersIn(`${waba} ${phone} ${business ?? ""}`).length) return { httpStatus: 403, body: { error: "COEX_PRODUCTION_ASSET_REJECTED" } };

  const v = env.COEX_GRAPH_VERSION!, base = `https://graph.facebook.com/${v}`;
  const ids = { waba, phone };
  const exchange = await graph(fetchFn, `${base}/oauth/access_token?${new URLSearchParams({ client_id: env.COEX_META_APP_ID!, client_secret: env.META_APP_SECRET!, code })}`, { method: "GET" }, ids);
  const token = typeof exchange.json.access_token === "string" ? exchange.json.access_token : "";
  if (!exchange.ok || !token) return { httpStatus: 502, body: { error: "COEX_CODE_EXCHANGE_FAILED", code: exchange.errorCode ?? "NO_TOKEN" } };

  const debug = await graph(fetchFn, `${base}/debug_token?${new URLSearchParams({ input_token: token, access_token: `${env.COEX_META_APP_ID}|${env.META_APP_SECRET}` })}`, { method: "GET" }, ids);
  const d = (debug.json.data ?? {}) as { app_id?: unknown; is_valid?: unknown; scopes?: unknown; granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>; expires_at?: unknown };
  const scopes = Array.isArray(d.scopes) ? d.scopes.map(String) : [];
  const wabaGranted = (d.granular_scopes ?? []).some((g) => g.scope === "whatsapp_business_management" && (g.target_ids ?? []).map(String).includes(waba));
  const tokenProblems: string[] = [];
  if (!debug.ok) tokenProblems.push(debug.errorCode ?? "DEBUG_FAILED");
  if (String(d.app_id ?? "") !== env.COEX_META_APP_ID) tokenProblems.push("TOKEN_APP_MISMATCH");
  if (d.is_valid !== true) tokenProblems.push("TOKEN_INVALID");
  for (const s of REQUIRED_SCOPES) if (!scopes.includes(s)) tokenProblems.push(`SCOPE_MISSING_${s}`);
  if (!wabaGranted) tokenProblems.push("WABA_NOT_GRANTED");
  if (tokenProblems.length) return { httpStatus: 403, body: { error: "COEX_TOKEN_REJECTED", problems: tokenProblems } };

  const sealed = await encryptToken(token, env.COEX_TOKEN_KEY!);
  const expiresAt = typeof d.expires_at === "number" && d.expires_at > 0 ? new Date(d.expires_at * 1000).toISOString() : null;
  const iso = now.toISOString();
  const inserted = await env.DB.prepare(`INSERT INTO coex_onboarding(created_at, updated_at, status, waba_id, phone_number_id, business_id, token_ciphertext, token_iv, token_expires_at, scopes_ok)
    VALUES (?, ?, 'TOKEN_VALIDATED', ?, ?, ?, ?, ?, ?, 1) RETURNING id`).bind(iso, iso, waba, phone, business, sealed.ciphertext, sealed.iv, expiresAt).first<{ id: number }>();
  const row = await env.DB.prepare("SELECT * FROM coex_onboarding WHERE id = ?").bind(inserted!.id).first<OnboardingRow>();
  return runPostOnboarding(env, row!, fetchFn, now);
}

/** Post-onboarding steps; each runs once and is skipped when already recorded. Re-runnable by the control surface. */
export async function runPostOnboarding(env: OnboardingEnv, row: OnboardingRow, fetchFn: FetchLike, now: Date): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  if (row.phone_number_id !== env.COEX_SECONDARY_PHONE_NUMBER_ID) {
    await update(env.DB, row.id, { status: "PHONE_ID_MISMATCH", error_code: "PHONE_ID_MISMATCH" }, now);
    return { httpStatus: 409, body: { ...onboardingSummary({ ...row, status: "PHONE_ID_MISMATCH", error_code: "PHONE_ID_MISMATCH" }), error: "COEX_PHONE_ID_MISMATCH" } };
  }
  if (!row.token_ciphertext || !row.token_iv) return { httpStatus: 409, body: { error: "COEX_NO_STORED_TOKEN" } };
  const token = await decryptToken(row.token_ciphertext, row.token_iv, env.COEX_TOKEN_KEY!);
  const v = env.COEX_GRAPH_VERSION!, base = `https://graph.facebook.com/${v}`;
  const ids = { waba: row.waba_id ?? undefined, phone: row.phone_number_id ?? undefined };
  const auth = { authorization: `Bearer ${token}` };
  const fail = async (status: string, errorCode: string) => {
    await update(env.DB, row.id, { status, error_code: errorCode }, now);
    const fresh = await env.DB.prepare("SELECT * FROM coex_onboarding WHERE id = ?").bind(row.id).first<OnboardingRow>();
    return { httpStatus: 502, body: { ...onboardingSummary(fresh), error: `COEX_${status}` } };
  };

  const health = await graph(fetchFn, `${base}/${row.phone_number_id}?fields=is_on_biz_app,platform_type`, { method: "GET", headers: auth }, ids);
  if (!health.ok) return fail("HEALTH_CHECK_FAILED", health.errorCode ?? "UNKNOWN");
  await update(env.DB, row.id, { is_on_biz_app: health.json.is_on_biz_app === true ? 1 : 0, platform_type: String(health.json.platform_type ?? "") }, now);

  if (!row.subscribed_at) {
    const sub = await graph(fetchFn, `${base}/${row.waba_id}/subscribed_apps`, { method: "POST", headers: auth }, ids);
    if (!sub.ok || sub.json.success !== true) return fail("SUBSCRIBE_FAILED", sub.errorCode ?? "NOT_SUCCESS");
    await update(env.DB, row.id, { subscribed_at: now.toISOString() }, now);
  }
  // Meta: each sync request can run only once per onboarding; never retried automatically once a request id exists.
  for (const [syncType, column] of [["smb_app_state_sync", "contacts_sync_request_id"], ["history", "history_sync_request_id"]] as const) {
    if (row[column]) continue;
    const r = await graph(fetchFn, `${base}/${row.phone_number_id}/smb_app_data`, {
      method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", sync_type: syncType })
    }, ids);
    const requestId = typeof r.json.request_id === "string" ? r.json.request_id : "";
    if (!r.ok || !requestId) return fail(syncType === "history" ? "HISTORY_SYNC_REQUEST_FAILED" : "CONTACTS_SYNC_REQUEST_FAILED", r.errorCode ?? "NO_REQUEST_ID");
    await update(env.DB, row.id, { [column]: requestId }, now);
  }
  await update(env.DB, row.id, { status: "COMPLETE", error_code: null }, now);
  const done = await env.DB.prepare("SELECT * FROM coex_onboarding WHERE id = ?").bind(row.id).first<OnboardingRow>();
  return { httpStatus: 200, body: onboardingSummary(done) };
}

/** The stored business token, for the staging Worker's own sends when no token secret is set. */
export async function storedAccessToken(env: OnboardingEnv, now: Date): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/.test(env.COEX_TOKEN_KEY ?? "")) return null;
  const row = await env.DB.prepare("SELECT * FROM coex_onboarding WHERE status = 'COMPLETE' AND phone_number_id = ? ORDER BY id DESC LIMIT 1")
    .bind(env.COEX_SECONDARY_PHONE_NUMBER_ID ?? "").first<OnboardingRow>().catch(() => null);
  if (!row?.token_ciphertext || !row.token_iv) return null;
  if (row.token_expires_at && row.token_expires_at <= now.toISOString()) return null;
  return decryptToken(row.token_ciphertext, row.token_iv, env.COEX_TOKEN_KEY!).catch(() => null);
}

/** Meta Support's first onboarding check (case 1193626810269452). Read-only; returns the two fields and nothing else. */
export async function numberStatus(phoneNumberId: string, token: string, version: string | undefined, fetcher: (url: string, init?: RequestInit) => Promise<Response>) {
  const response = await fetcher(`https://graph.facebook.com/${version ?? "v27.0"}/${phoneNumberId}?fields=is_on_biz_app,platform_type`, { headers: { authorization: `Bearer ${token}` } });
  const body = await response.json().catch(() => ({})) as { is_on_biz_app?: unknown; platform_type?: unknown; error?: { code?: unknown } };
  return { httpStatus: response.status, isOnBizApp: body.is_on_biz_app ?? null, platformType: body.platform_type ?? null, errorCode: body.error?.code ?? null };
}
