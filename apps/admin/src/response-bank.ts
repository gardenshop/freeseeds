// GFS-INTELLIGENT-RESPONSE-LOCK-001. Intelligent Responses: the Super Admin creates, records, approves, activates, disables
// and restores every automatic answer. Every permission is checked here, and the database refuses an unapproved activation
// as well. Staff can read the activity and close a review; they cannot change or release content.
import { RESPONSE_PARTS, RESPONSE_PLACEHOLDERS, RESPONSE_STAGES, RESPONSE_OFFERS, FREE_SERVICE_MAX_CAP, freeServiceUsage, matchResponse, oggOpusInfo, parseResponseRules, responseTextProblem, type MatchableIntent, type ResponsePart, type ResponsePrices, type ResponseRules, type VoiceContent } from "@gfs/core";
import type { Context, Hono } from "hono";
import { WELCOME_LOCK, welcomeTapMessage, type WelcomeButtonId } from "../../api/src/native-flow";
import { VOICE_CONTROL, VOICE_FORM } from "../../api/src/voice-pilot";
import { AI_DAILY_CAP, AI_FREE_DAILY_NEURONS, responsePrices } from "../../api/src/response-bank";

export type ResponseAdminEnv = { Bindings: { DB: D1Database; RECEIPTS: R2Bucket; ADMIN_EMAIL: string; SUPER_ADMIN_EMAIL?: string } };
type Deps<E extends ResponseAdminEnv> = { validCsrf(c: Context<E>): boolean };

export const MAX_RECORDING_BYTES = 512 * 1024;
export const MAX_RECORDING_MS = 60_000;
const DAY_MS = 86_400_000;

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sha256 = async (value: string | ArrayBuffer) => hex(await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : value));
const actorOf = (c: { req: { header(name: string): string | undefined } }) => c.req.header("cf-access-authenticated-user-email") ?? "";

/** The Super Admin is SUPER_ADMIN_EMAIL, or the single Admin account while that is not set. Anyone else is staff. */
export function isSuperAdmin(env: ResponseAdminEnv["Bindings"], email: string): boolean {
  const configured = (env.SUPER_ADMIN_EMAIL?.trim() || env.ADMIN_EMAIL?.trim()) ?? "";
  return Boolean(configured) && email === configured;
}

type VersionRow = { id: string; intent_id: string; part: ResponsePart; version: number; content_json: string; content_sha256: string; state: string; created_at: string; created_by: string; approved_at: string | null; approved_by: string | null; state_at: string; state_by: string };
type IntentRow = { id: string; name: string; category: string; kind: string; enabled: number };

/** Checks a part's content exactly as it will be used. */
export function partContent(part: ResponsePart, value: unknown): { content: unknown } | { error: string } {
  if (part === "RULES") { const parsed = parseResponseRules(value); return "rules" in parsed ? { content: parsed.rules } : parsed; }
  if (part === "UR_TEXT" || part === "EN_TEXT") {
    const text = (value as { text?: unknown } | null)?.text, problem = responseTextProblem(text, part === "UR_TEXT" ? "ur" : "en");
    return problem ? { error: problem } : { content: { text: (text as string).trim() } };
  }
  return { error: "RECORDING_REQUIRED" };
}

export function spokenPrices(value: unknown): { prices?: ResponsePrices } | { error: string } {
  if (value === undefined || value === null || value === "") return {};
  let input: unknown;
  try { input = typeof value === "string" ? JSON.parse(value) : value; } catch { return { error: "PRICES_INVALID" }; }
  const entries = Object.entries(input && typeof input === "object" ? input : {});
  if (entries.some(([name, amount]) => !(RESPONSE_PLACEHOLDERS as readonly string[]).includes(name) || !Number.isSafeInteger(amount) || Number(amount) < 0)) return { error: "PRICES_INVALID" };
  return entries.length ? { prices: Object.fromEntries(entries) as ResponsePrices } : {};
}

export function registerResponseBankRoutes<E extends ResponseAdminEnv>(app: Hono<E>, deps: Deps<E>): void {
  const audit = (db: D1Database, actor: string, action: string, entity: string, detail: Record<string, unknown>, now: string) =>
    db.prepare("INSERT INTO audit_log(id,action,actor_type,actor_id,entity_type,entity_id,correlation_id,metadata_json,created_at) VALUES(?,?,'ADMIN',?,'RESPONSE_BANK',?,?,?,?)").bind(crypto.randomUUID(), action, actor, entity, crypto.randomUUID(), JSON.stringify(detail), now);

  app.use("/api/responses/*", async (c, next) => { c.header("Cache-Control", "private, no-store, max-age=0"); c.header("X-Content-Type-Options", "nosniff"); await next(); });
  app.use("/api/responses", async (c, next) => { c.header("Cache-Control", "private, no-store, max-age=0"); c.header("X-Content-Type-Options", "nosniff"); await next(); });
  // One gate for every change. Closing a review is the only thing staff may do.
  const guard = async (c: Context<E>, next: () => Promise<void>) => {
    if (c.req.method === "GET" || c.req.method === "HEAD") return next();
    if (!deps.validCsrf(c)) return c.json({ error: "CSRF_VALIDATION_FAILED" }, 403);
    if (!/^\/api\/responses\/turns\/[^/]+\/resolve$/.test(c.req.path) && !isSuperAdmin(c.env, actorOf(c))) return c.json({ error: "SUPER_ADMIN_REQUIRED" }, 403);
    return next();
  };
  app.use("/api/responses/*", guard);
  app.use("/api/responses", guard);

  const intentRow = (db: D1Database, id: string) => db.prepare("SELECT id,name,category,kind,enabled FROM response_intents WHERE id=?").bind(id).first<IntentRow>();
  const saveDraft = async (db: D1Database, actor: string, intentId: string, part: ResponsePart, content: unknown) => {
    const json = JSON.stringify(content);
    if (json.length > 12_000) return { error: "CONTENT_TOO_LONG" } as const;
    const now = new Date().toISOString(), id = crypto.randomUUID(), hash = await sha256(json);
    await db.batch([
      db.prepare("INSERT INTO response_versions(id,intent_id,part,version,content_json,content_sha256,state,created_at,created_by,state_at,state_by) SELECT ?1,?2,?3,COALESCE(MAX(version),0)+1,?4,?5,'DRAFT',?6,?7,?6,?7 FROM response_versions WHERE intent_id=?2 AND part=?3").bind(id, intentId, part, json, hash, now, actor),
      audit(db, actor, "RESPONSE_DRAFT_SAVED", `${intentId}:${part}`, { versionId: id, sha256: hash }, now)
    ]);
    return { id, sha256: hash } as const;
  };

  app.get("/api/responses", async (c) => {
    const db = c.env.DB, [intents, versions, off, history, live] = await Promise.all([
      db.prepare("SELECT id,name,category,kind,enabled FROM response_intents ORDER BY kind,category,name").all<IntentRow>(),
      db.prepare("SELECT * FROM response_versions ORDER BY intent_id,part,version DESC").all<VersionRow>(),
      db.prepare("SELECT value FROM configuration WHERE key='response.bank'").first<{ value: string }>(),
      db.prepare("SELECT action,actor_id,entity_id,created_at FROM audit_log WHERE entity_type='RESPONSE_BANK' ORDER BY created_at DESC LIMIT 100").all(),
      responsePrices(db, "")
    ]);
    const byIntent = (id: string) => (versions.results ?? []).filter((row) => row.intent_id === id).map(({ content_json, ...row }) => ({ ...row, content: JSON.parse(content_json) as unknown }));
    return c.json({ superAdmin: isSuperAdmin(c.env, actorOf(c)), stopped: off?.value === "OFF", prices: live.prices, intents: (intents.results ?? []).map((row) => ({ ...row, versions: byIntent(row.id) })), history: history.results ?? [] });
  });

  app.post("/api/responses/intents", async (c) => {
    const body = await c.req.json().catch(() => ({})) as { id?: unknown; name?: unknown; category?: unknown };
    const id = String(body.id ?? "").trim(), name = String(body.name ?? "").trim(), category = String(body.category ?? "").trim();
    if (!/^[a-z0-9]+([._][a-z0-9]+)+$/.test(id) || id.length > 60 || id.startsWith("reminder.") || !name || name.length > 80 || !category || category.length > 40) return c.json({ error: "INTENT_INVALID" }, 400);
    if (await intentRow(c.env.DB, id)) return c.json({ error: "INTENT_EXISTS" }, 409);
    const now = new Date().toISOString(), actor = actorOf(c);
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO response_intents(id,name,category,kind,enabled,created_at,created_by,updated_at,updated_by) VALUES(?1,?2,?3,'ANSWER',1,?4,?5,?4,?5)").bind(id, name, category, now, actor),
      audit(c.env.DB, actor, "RESPONSE_INTENT_CREATED", id, { name, category }, now)
    ]);
    return c.json({ ok: true, id });
  });

  app.post("/api/responses/intents/:id/enabled", async (c) => {
    const id = c.req.param("id"), enabled = (await c.req.json().catch(() => ({})) as { enabled?: unknown }).enabled;
    if (typeof enabled !== "boolean") return c.json({ error: "ENABLED_REQUIRED" }, 400);
    if (!await intentRow(c.env.DB, id)) return c.json({ error: "NOT_FOUND" }, 404);
    const now = new Date().toISOString(), actor = actorOf(c);
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE response_intents SET enabled=?,updated_at=?,updated_by=? WHERE id=?").bind(enabled ? 1 : 0, now, actor, id),
      audit(c.env.DB, actor, enabled ? "RESPONSE_INTENT_ENABLED" : "RESPONSE_INTENT_DISABLED", id, {}, now)
    ]);
    return c.json({ ok: true });
  });

  app.post("/api/responses/switch", async (c) => {
    const stopped = (await c.req.json().catch(() => ({})) as { stopped?: unknown }).stopped;
    if (typeof stopped !== "boolean") return c.json({ error: "STOPPED_REQUIRED" }, 400);
    const now = new Date().toISOString(), actor = actorOf(c);
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO configuration(key,value,environment,is_secret,updated_by,updated_at) VALUES('response.bank',?1,'ALL',0,?2,?3) ON CONFLICT(key) DO UPDATE SET value=?1,updated_by=?2,updated_at=?3").bind(stopped ? "OFF" : "ON", actor, now),
      audit(c.env.DB, actor, stopped ? "RESPONSE_BANK_STOPPED" : "RESPONSE_BANK_RESUMED", "response.bank", {}, now)
    ]);
    return c.json({ ok: true });
  });

  app.post("/api/responses/intents/:id/parts/:part", async (c) => {
    const intent = await intentRow(c.env.DB, c.req.param("id")), part = c.req.param("part") as ResponsePart;
    if (!intent) return c.json({ error: "NOT_FOUND" }, 404);
    if (!RESPONSE_PARTS.includes(part) || intent.kind === "REMINDER") return c.json({ error: "PART_INVALID" }, 400);
    const checked = partContent(part, await c.req.json().catch(() => null));
    if ("error" in checked) return c.json({ error: checked.error }, 400);
    const saved = await saveDraft(c.env.DB, actorOf(c), intent.id, part, checked.content);
    return "error" in saved ? c.json({ error: saved.error }, 400) : c.json({ ok: true, ...saved });
  });

  app.post("/api/responses/intents/:id/recordings/:part", async (c) => {
    const intent = await intentRow(c.env.DB, c.req.param("id")), part = c.req.param("part") as ResponsePart;
    if (!intent) return c.json({ error: "NOT_FOUND" }, 404);
    if (part !== "UR_VOICE" && (part !== "EN_VOICE" || intent.kind === "REMINDER")) return c.json({ error: "PART_INVALID" }, 400);
    if (Number(c.req.header("content-length") ?? 0) > MAX_RECORDING_BYTES + 20_000) return c.json({ error: "RECORDING_TOO_LARGE" }, 413);
    const form = await c.req.formData().catch(() => undefined), file = form?.get("audio") as unknown as File | string | null | undefined;
    if (!file || typeof file === "string") return c.json({ error: "RECORDING_REQUIRED" }, 400);
    if (file.size > MAX_RECORDING_BYTES) return c.json({ error: "RECORDING_TOO_LARGE" }, 413);
    const script = String(form!.get("script") ?? "").trim(), problem = responseTextProblem(script, part === "UR_VOICE" ? "ur" : "en"), spoken = spokenPrices(form!.get("prices"));
    if (problem || /[{}]/.test(script)) return c.json({ error: `SCRIPT_${problem ?? "PLACEHOLDER_NOT_ALLOWED"}` }, 400);
    if ("error" in spoken) return c.json({ error: spoken.error }, 400);
    const body = await file.arrayBuffer(), info = oggOpusInfo(body);
    // WhatsApp shows only mono OGG/Opus as a voice note.
    if (!info || info.channels !== 1) return c.json({ error: "RECORDING_MUST_BE_MONO_OGG_OPUS" }, 400);
    if (info.durationMs < 500 || info.durationMs > MAX_RECORDING_MS) return c.json({ error: "RECORDING_LENGTH_INVALID" }, 400);
    const hash = await sha256(body), key = `responses/${hash}.ogg`;
    await c.env.RECEIPTS.put(key, body, { httpMetadata: { contentType: "audio/ogg" } });
    const content: VoiceContent = { key, sha256: hash, durationMs: info.durationMs, script, ...(spoken.prices ? { prices: spoken.prices } : {}) };
    const saved = await saveDraft(c.env.DB, actorOf(c), intent.id, part, content);
    return "error" in saved ? c.json({ error: saved.error }, 400) : c.json({ ok: true, ...saved, durationMs: info.durationMs });
  });

  app.get("/api/responses/versions/:id/audio", async (c) => {
    const row = await c.env.DB.prepare("SELECT content_json FROM response_versions WHERE id=? AND part IN ('UR_VOICE','EN_VOICE')").bind(c.req.param("id")).first<{ content_json: string }>();
    const content = row ? JSON.parse(row.content_json) as VoiceContent : undefined, stored = content ? await (await c.env.RECEIPTS.get(content.key))?.arrayBuffer() : undefined;
    if (!stored || await sha256(stored) !== content!.sha256) return c.json({ error: "RECORDING_UNAVAILABLE" }, 404);
    return new Response(stored, { headers: { "Content-Type": "audio/ogg", "Content-Length": String(stored.byteLength), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
  });

  // approve, activate (also restores an older approved version) and disable. Each names the exact content that was reviewed.
  const STEPS: Record<string, readonly string[]> = { approve: ["APPROVED"], activate: ["ACTIVE"], disable: ["DISABLED"], release: ["APPROVED", "ACTIVE"] };
  app.post("/api/responses/versions/:action", async (c) => {
    const db = c.env.DB, action = c.req.param("action"), steps = STEPS[action];
    const input = (await c.req.json().catch(() => ({})) as { versions?: unknown }).versions;
    const wanted = Array.isArray(input) ? input as Array<{ id?: unknown; sha256?: unknown }> : [];
    if (!steps || !wanted.length || wanted.length > RESPONSE_PARTS.length || new Set(wanted.map((item) => item.id)).size !== wanted.length) return c.json({ error: "VERSIONS_REQUIRED" }, 400);
    const now = new Date().toISOString(), actor = actorOf(c), statements: D1PreparedStatement[] = [];
    for (const item of wanted) {
      const row = await db.prepare("SELECT * FROM response_versions WHERE id=?").bind(String(item.id ?? "")).first<VersionRow>();
      if (!row) return c.json({ error: "NOT_FOUND" }, 404);
      if (row.content_sha256 !== item.sha256 || await sha256(row.content_json) !== row.content_sha256) return c.json({ error: "CONTENT_CHANGED_REVIEW_AGAIN" }, 409);
      let state = row.state;
      for (const step of steps) {
        if (action === "release" && state === step) continue;
        const allowed = step === "APPROVED" ? state === "DRAFT" : step === "ACTIVE" ? state === "APPROVED" || state === "DISABLED" : state === "APPROVED" || state === "ACTIVE";
        if (!allowed) { if (action === "release" && step === "APPROVED" && state === "DISABLED") continue; return c.json({ error: `NOT_ALLOWED_FROM_${state}` }, 409); }
        if (step !== "DISABLED") {
          const content = JSON.parse(row.content_json) as unknown, voice = row.part === "UR_VOICE" || row.part === "EN_VOICE";
          if (voice) {
            const stored = await (await c.env.RECEIPTS.get((content as VoiceContent).key))?.arrayBuffer();
            if (!stored || await sha256(stored) !== (content as VoiceContent).sha256) return c.json({ error: "RECORDING_UNAVAILABLE" }, 409);
          } else { const checked = partContent(row.part, content); if ("error" in checked) return c.json({ error: checked.error }, 409); }
        }
        if (step === "ACTIVE") statements.push(db.prepare("UPDATE response_versions SET state='DISABLED',state_at=?,state_by=? WHERE intent_id=? AND part=? AND state='ACTIVE' AND id<>?").bind(now, actor, row.intent_id, row.part, row.id));
        statements.push(step === "APPROVED"
          ? db.prepare("UPDATE response_versions SET state='APPROVED',approved_at=?1,approved_by=?2,state_at=?1,state_by=?2 WHERE id=?3 AND state='DRAFT'").bind(now, actor, row.id)
          : db.prepare("UPDATE response_versions SET state=?,state_at=?,state_by=? WHERE id=? AND state=?").bind(step, now, actor, row.id, state));
        statements.push(audit(db, actor, step === "APPROVED" ? "RESPONSE_APPROVED" : step === "DISABLED" ? "RESPONSE_DISABLED" : row.state === "DISABLED" ? "RESPONSE_RESTORED" : "RESPONSE_ACTIVATED", `${row.intent_id}:${row.part}`, { version: row.version, sha256: row.content_sha256 }, now));
        state = step;
      }
    }
    if (statements.length) await db.batch(statements);
    return c.json({ ok: true });
  });

  // Shows what a message would match. Nothing is sent or recorded.
  app.post("/api/responses/try", async (c) => {
    const body = await c.req.json().catch(() => ({})) as { text?: unknown; stage?: unknown; offer?: unknown; drafts?: unknown };
    const text = String(body.text ?? "").slice(0, 2000), stage = RESPONSE_STAGES.find((item) => item === body.stage), offer = RESPONSE_OFFERS.find((item) => item === body.offer);
    if (!text.trim() || !stage || !offer) return c.json({ error: "MESSAGE_REQUIRED" }, 400);
    const rows = (await c.env.DB.prepare(`SELECT v.intent_id,v.content_json FROM response_versions v JOIN response_intents i ON i.id=v.intent_id WHERE v.part='RULES' AND i.enabled=1 AND ${body.drafts === true
      ? "v.version=(SELECT MAX(version) FROM response_versions l WHERE l.intent_id=v.intent_id AND l.part='RULES')" : "v.state='ACTIVE'"}`).all<{ intent_id: string; content_json: string }>()).results ?? [];
    const bank: MatchableIntent[] = rows.map((row) => ({ id: row.intent_id, rules: JSON.parse(row.content_json) as ResponseRules }));
    return c.json(matchResponse(text, bank, { stage, offer }));
  });

  app.get("/api/responses/activity", async (c) => {
    const db = c.env.DB, now = new Date(), since = new Date(now.getTime() - 7 * DAY_MS).toISOString(), day = now.toISOString().slice(0, 10);
    const [turns, totals, conversion, ai, transcribed, allowance] = await Promise.all([
      db.prepare(`SELECT t.id,t.wa_id,t.input_kind,t.stage,t.language,t.input_text,t.intent_id,t.rules_version,t.response_part,t.response_version,t.status,t.reason,t.review_state,t.created_at,o.status AS delivery
        FROM response_turns t LEFT JOIN outbound_messages o ON o.idempotency_key=t.outbound_key WHERE t.created_at>=? OR t.review_state='OPEN' ORDER BY (t.review_state='OPEN') DESC,t.created_at DESC LIMIT 200`).bind(since).all(),
      db.prepare("SELECT status,COUNT(*) AS n FROM response_turns WHERE created_at>=? GROUP BY status").bind(since).all<{ status: string; n: number }>(),
      // An order counts only when it was created after the customer's first answer. It shows sequence, not cause.
      db.prepare(`SELECT a.intent_id,COUNT(*) AS chats,SUM(EXISTS(SELECT 1 FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=a.wa_id AND o.created_at>=a.first_at)) AS orders
        FROM (SELECT intent_id,wa_id,MIN(created_at) AS first_at FROM response_turns WHERE status IN ('SENT','PARTIAL') AND created_at>=? GROUP BY intent_id,wa_id) a GROUP BY a.intent_id ORDER BY chats DESC`).bind(since).all(),
      db.prepare("SELECT COALESCE(SUM(neurons),0) AS neurons,COUNT(*) AS notes,COALESCE(SUM(audio_seconds),0) AS seconds FROM ai_usage_reservations WHERE day=?").bind(day).first<{ neurons: number; notes: number; seconds: number }>(),
      db.prepare("SELECT status,COUNT(*) AS n FROM ai_usage_reservations WHERE created_at>=? GROUP BY status").bind(since).all(),
      Promise.all((["PRIMARY", "COEX"] as const).map((sender) => freeServiceUsage(db, sender, FREE_SERVICE_MAX_CAP, now))).catch(() => [])
    ]);
    return c.json({ turns: turns.results ?? [], totals: totals.results ?? [], conversion: conversion.results ?? [], transcribed: transcribed.results ?? [], allowance,
      ai: { used: Number(ai?.neurons ?? 0), notes: Number(ai?.notes ?? 0), seconds: Number(ai?.seconds ?? 0), cap: AI_DAILY_CAP, freeDaily: AI_FREE_DAILY_NEURONS } });
  });

  app.post("/api/responses/turns/:id/resolve", async (c) => {
    const now = new Date().toISOString(), actor = actorOf(c), id = c.req.param("id");
    const result = await c.env.DB.prepare("UPDATE response_turns SET review_state='RESOLVED',resolved_at=?1,resolved_by=?2,updated_at=?1 WHERE id=?3 AND review_state='OPEN'").bind(now, actor, id).run();
    if (!Number(result.meta.changes)) return c.json({ error: "NOT_FOUND" }, 404);
    await audit(c.env.DB, actor, "RESPONSE_REVIEW_RESOLVED", id, {}, now).run();
    return c.json({ ok: true });
  });

  // Existing messages are listed, not managed: they stay where they are and keep their own approval.
  app.get("/api/responses/protected", async (c) => {
    const rows = (await c.env.DB.prepare("SELECT t.template_key,t.section,t.published_version,p.content_en_json AS en,p.content_ur_json AS ur FROM whatsapp_content_templates t JOIN whatsapp_content_template_versions p ON p.template_key=t.template_key AND p.version=t.published_version ORDER BY t.flow_order").all<{ template_key: string; section: string; published_version: number; en: string; ur: string }>()).results ?? [];
    return c.json({ templates: [...lockedMessages(), ...rows.map((row) => ({ id: row.template_key, group: row.section, version: `v${row.published_version}`, held: "WhatsApp Content", en: bodyOf(row.en), ur: bodyOf(row.ur) }))] });
  });
}

const bodyOf = (json: string): string => {
  try { const value = JSON.parse(json) as unknown; return typeof value === "string" ? value : Object.values(value as Record<string, unknown>).filter((item) => typeof item === "string").join("\n"); } catch { return ""; }
};

/** Messages locked in code, read from the code that sends them. */
export function lockedMessages(): Array<{ id: string; group: string; version: string; held: string; en: string; ur: string }> {
  const tap = (id: WelcomeButtonId) => { const message = welcomeTapMessage(id, false); return `${message.body}\n[${message.cta}]`; };
  const locked = (id: string, group: string, en: string, ur: string, held = "Locked in code") => ({ id, group, version: "locked", held, en, ur });
  return [
    locked("WELCOME_LOCK", "Welcome", "", `${WELCOME_LOCK.body}\n${WELCOME_LOCK.buttons.map((button) => `[${button.title}]`).join(" ")}`),
    locked("WELCOME_ORDER", "Welcome", tap("WELCOME_ORDER_EN"), tap("WELCOME_ORDER_UR")),
    locked("WELCOME_GUIDE", "Welcome", tap("VOICE_HOWTO_EN"), tap("WELCOME_GUIDE")),
    locked("VOICE_REMINDER_BUTTONS", "Voice reminders", "", `${VOICE_FORM.body}\n[${VOICE_FORM.cta}]\n${VOICE_CONTROL.body}\n${VOICE_CONTROL.buttons.map((button) => `[${button.title}]`).join(" ")}`),
    ...["gfs_shipment_* (dispatch, delivery and tracking notices)", "Payment reminders", "Order confirmation, receipt and cancellation notices"].map((id) => locked(id, "Order messages", "Sent by the order system only.", "", "Order system"))
  ];
}
