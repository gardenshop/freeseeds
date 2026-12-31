// GFS-WA-ZERO-PAID-MESSAGING-001. Admin view of the free allowance, chat labels and sends stopped to avoid a charge.
// Labels are computed when the page is read, so they are never out of date. All reads are bounded.
import { FREE_SERVICE_MAX_CAP, freeServiceUsage, type FreeServiceUsage } from "@gfs/core";

import { voiceSectionHtml, voiceView, type VoiceView } from "./voice-reminders";

const DAY_MS = 24 * 60 * 60 * 1000;

export type ChatRow = { waId: string; sender: "PRIMARY" | "COEX"; step: string; lastInboundAt: string | null; labels: string[] };
export type BlockRow = { id: string; waId: string; sender: string; orderNumber: string | null; kind: string; reason: string; createdAt: string };
export type WaitingRow = { waId: string; sender: "PRIMARY" | "COEX"; step: string; at: string; kind: string; reason: string; staffReplied: boolean };
export type MessagingView = { usage: FreeServiceUsage[]; blocked: BlockRow[]; blockedCount: number; chats: ChatRow[]; waiting: WaitingRow[]; voice: VoiceView };

// GFS-WA-NO-SILENT-FAILURE-001: every customer message without a reply is listed with its reason in plain words.
const REASONS: Record<string, string> = {
  COEX_HUMAN_OWNED_NO_BOT_REPLY: "Staff had just replied, so the bot stayed quiet. Please answer from the Business app",
  COEX_HUMAN_OWNED_NO_AUTOMATED_SEND: "Staff had just replied, so the bot stayed quiet. Please answer from the Business app",
  FREE_QUOTA_PAID_USAGE_SEEN: "Free monthly allowance used up on this number. Reply from the Business app",
  FREE_QUOTA_EXHAUSTED: "Free monthly allowance used up. Reply from the Business app",
  WHATSAPP_SERVICE_WINDOW_CLOSED: "24-hour window expired",
  WHATSAPP_INBOUND_MESSAGE_STALE: "Message arrived too late for a free reply",
  NATIVE_FLOW_INVITE_OUTSTANDING: "Order button already sent minutes ago (greeting limit)",
  UNSUPPORTED_GUIDANCE_RECENTLY_SENT: "Voice note or sticker after guidance was just sent",
  UNRESOLVED_UNSUPPORTED_MESSAGE: "Voice note or unsupported message",
  RECOVERY_REPLY_RECENTLY_SENT: "Repeated message inside five minutes",
  ORDER_PLACED_NO_BOT_REPLY: "Wrote after ordering; the bot stays quiet. Reply from the Business app if needed",
  SUPERSEDED_BY_CONCURRENT_MESSAGE: "Another message from the customer was handled instead",
  OUTDATED_BUTTON_WITHOUT_ORDER: "Old button tapped",
  DURABLE_SENDER_ADMISSION_LIMIT: "Too many messages in a short time",
  VOICE_STAFF_REVIEW: "Three voice reminders did not help. Please answer from the Business app",
  VOICE_COOLDOWN: "A welcome or voice reminder had just been sent"
};
export const waitingReason = (code: string): string => REASONS[code] ?? (code.startsWith("FREE_") ? "Free reply not proven (" + code + ")" : "Other: " + code);
// The group an operator sorts by.
export function waitingKind(code: string): string {
  if (code.startsWith("FREE_")) return "PAID BLOCKED";
  if (code === "VOICE_STAFF_REVIEW") return "STAFF REVIEW";
  if (code.startsWith("COEX_HUMAN_OWNED")) return "HUMAN TAKEOVER";
  if (code.includes("UNSUPPORTED")) return "VOICE OR UNREADABLE MESSAGE";
  if (code === "NATIVE_FLOW_INVITE_OUTSTANDING") return "AWAITING CUSTOMER SELECTION";
  if (code === "ORDER_PLACED_NO_BOT_REPLY") return "AFTER ORDER";
  if (/PROVIDER|UNKNOWN_ACCEPTANCE|SEND_RESULT|DEAD_LETTER|DELIVERY_FAIL|ERROR|FAILURE/.test(code)) return "SYSTEM ERROR";
  return "OTHER";
}
const answered = (outcome: string) => /^(RESPONSE_|PROCESSED_)/.test(outcome) || ["RECEIVED", "ELIGIBLE_RESPONSE_ATTEMPTED"].includes(outcome);
const identity = async (waId: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(waId.replace(/^\+/, ""))))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const pkt = (value: string | number) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const left = (until: number, now: number) => `${Math.floor((until - now) / 3_600_000)}h ${Math.floor(((until - now) % 3_600_000) / 60_000)}m`;

export function chatLabels(input: { lastInboundAt: string | null; stateData: string | null; blocked: boolean; human: boolean; exhausted: boolean; now: number }): string[] {
  const labels: string[] = [];
  let data: { voiceAt?: string; freeMessagingEvidence?: { fep?: { verifiedExpiresAt?: string } } } = {};
  try { data = JSON.parse(input.stateData ?? "{}") as typeof data; } catch { data = {}; }
  const serviceEnds = Date.parse(input.lastInboundAt ?? "") + DAY_MS;
  const open = Number.isFinite(serviceEnds) && serviceEnds > input.now;
  const adEnds = Date.parse(data.freeMessagingEvidence?.fep?.verifiedExpiresAt ?? "");
  // An ad window is shown only with the verified expiry Meta reported; it is never assumed.
  if (Number.isFinite(adEnds) && adEnds > input.now) labels.push(`FREE AD WINDOW until ${pkt(adEnds)}`);
  if (open) labels.push(`FREE 24 HOURS (${left(serviceEnds, input.now)} left)`);
  else labels.push("WINDOW EXPIRED");
  if (input.exhausted && !(Number.isFinite(adEnds) && adEnds > input.now)) labels.push("FREE QUOTA EXHAUSTED");
  if (input.blocked) labels.push("PAID BLOCKED");
  if (input.human) labels.push("MANUAL REPLY");
  if (Date.parse(data.voiceAt ?? "") > input.now - DAY_MS) labels.push("VOICE MESSAGE");
  return labels;
}

export async function messagingView(db: D1Database, now = new Date()): Promise<MessagingView> {
  const at = now.getTime();
  const usage = [await freeServiceUsage(db, "PRIMARY", FREE_SERVICE_MAX_CAP, now), await freeServiceUsage(db, "COEX", FREE_SERVICE_MAX_CAP, now)];
  const since = new Date(at - 7 * DAY_MS).toISOString();
  const read = async <T>(statement: () => Promise<{ results?: T[] }>): Promise<T[]> => { try { return (await statement()).results ?? []; } catch { return []; } };
  const blocked = await read<{ id: string; wa_id: string; sender: string; order_number: string | null; kind: string; reason: string; created_at: string }>(() =>
    db.prepare(`SELECT b.id,b.wa_id,b.sender,o.order_number,b.kind,b.reason,b.created_at FROM messaging_blocks b LEFT JOIN orders o ON o.id=b.order_id
      WHERE b.handled_at IS NULL AND b.created_at>=? ORDER BY b.created_at DESC LIMIT 100`).bind(since).all());
  const total = await read<{ n: number }>(() => db.prepare("SELECT COUNT(*) AS n FROM messaging_blocks WHERE handled_at IS NULL AND created_at>=?").bind(since).all());
  const rows = await read<{ wa_id: string; state: string; state_data: string | null; last_inbound_at: string | null }>(() =>
    db.prepare("SELECT wa_id,state,state_data,last_inbound_at FROM whatsapp_conversations ORDER BY updated_at DESC LIMIT 100").all());
  const marks = rows.map(() => "?").join(",") || "''";
  const ids = rows.map((row) => row.wa_id);
  const channels = new Map((await read<{ wa_id: string; channel: "PRIMARY" | "COEX" }>(() => db.prepare(`SELECT wa_id,channel FROM conversation_channels WHERE wa_id IN (${marks})`).bind(...ids).all())).map((row) => [row.wa_id, row.channel]));
  const human = new Set((await read<{ wa_id: string }>(() => db.prepare(`SELECT wa_id FROM coex_conversation_control WHERE state IN ('HUMAN_ACTIVE','BOT_PAUSED','CONVERSATION_CLOSED') AND (human_until IS NULL OR human_until>?) AND wa_id IN (${marks})`).bind(now.toISOString(), ...ids.map((id) => id.replace(/\D/g, ""))).all())).map((row) => row.wa_id));
  const blockedChats = new Set(blocked.map((row) => row.wa_id));
  const chats = rows.map((row) => {
    const sender = channels.get(row.wa_id) ?? "PRIMARY";
    const meter = usage.find((item) => item.sender === sender)!;
    return { waId: row.wa_id, sender, step: row.state, lastInboundAt: row.last_inbound_at,
      labels: chatLabels({ lastInboundAt: row.last_inbound_at, stateData: row.state_data, blocked: blockedChats.has(row.wa_id), human: human.has(row.wa_id.replace(/\D/g, "")), exhausted: meter.used >= meter.cap || meter.paidSeen, now: at }) };
  });
  // The newest accounting rows only, read in insertion order: no scan and no per-chat query. A repeated button tap is
  // silent by design and is not listed.
  const accounted = await read<{ recipient_hash: string | null; outcome: string; reason_code: string; received_at: string }>(() =>
    db.prepare("SELECT recipient_hash,outcome,reason_code,received_at FROM whatsapp_lead_accounting ORDER BY rowid DESC LIMIT 500").all());
  const latest = new Map<string, { outcome: string; reason_code: string; received_at: string }>();
  for (const row of accounted) {
    if (!row.recipient_hash) continue;
    const held = latest.get(row.recipient_hash);
    if (!held || row.received_at > held.received_at) latest.set(row.recipient_hash, row);
  }
  const echoes = new Map((await read<{ wa_id: string; last_echo_at: string | null }>(() => db.prepare(`SELECT wa_id,last_echo_at FROM coex_conversation_control WHERE wa_id IN (${marks})`).bind(...ids.map((id) => id.replace(/\D/g, ""))).all())).map((row) => [row.wa_id, row.last_echo_at]));
  const waiting: WaitingRow[] = [];
  for (const [index, row] of rows.entries()) {
    if (!["NEW", "LANGUAGE"].includes(row.state)) continue;
    const outcome = latest.get(await identity(row.wa_id))?.outcome;
    if (outcome === "RESPONSE_DELIVERED" || outcome === "RESPONSE_READ") chats[index]!.labels.push("ORDER INVITATION DELIVERED, AWAITING SELECTION");
    else if (outcome === "RESPONSE_ACCEPTED" || outcome === "RESPONSE_SENT") chats[index]!.labels.push("ORDER INVITATION SENT, NOT YET DELIVERED");
  }
  for (const row of rows) {
    const last = latest.get(await identity(row.wa_id));
    if (!last || answered(last.outcome) || ["DUPLICATE_BUTTON_TAP", "NATIVE_FLOW_ALREADY_CONFIRMED"].includes(last.reason_code) || Date.parse(last.received_at) < at - DAY_MS) continue;
    const echo = echoes.get(row.wa_id.replace(/\D/g, ""));
    waiting.push({ waId: row.wa_id, sender: channels.get(row.wa_id) ?? "PRIMARY", step: row.state, at: last.received_at, kind: waitingKind(last.reason_code), reason: waitingReason(last.reason_code), staffReplied: Boolean(echo && echo >= last.received_at) });
  }
  waiting.sort((a, b) => Number(a.staffReplied) - Number(b.staffReplied) || b.at.localeCompare(a.at));
  return { voice: await voiceView(db, now), waiting, usage, blocked: blocked.map((row) => ({ id: row.id, waId: row.wa_id, sender: row.sender, orderNumber: row.order_number, kind: row.kind, reason: row.reason.replace("FREE_MESSAGE_BLOCKED:", ""), createdAt: row.created_at })), blockedCount: Number(total[0]?.n ?? 0), chats };
}

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const number = (sender: string) => sender === "COEX" ? "Coexistence" : "Original";

export function messagingPageHtml(view: MessagingView, csrfToken: string): string {
  const usage = view.usage.map((u) => `<li><strong>${number(u.sender)}</strong>: ${u.used} of ${u.cap} free replies used this month${u.paidSeen ? " — <strong>paid messages seen this month: allowance blocked</strong>" : ""}${u.error ? " — <strong>meter unavailable: allowance blocked</strong>" : ""}${u.observedAt ? ` <small>(Meta figures ${esc(pkt(u.observedAt))})</small>` : ""}</li>`).join("");
  const blocked = view.blocked.map((b) => `<tr><td>${esc(pkt(b.createdAt))}</td><td>${esc(b.waId)}</td><td>${number(b.sender)}</td><td>${esc(b.orderNumber ?? "")}</td><td>${esc(b.kind)}</td><td>${esc(b.reason)}</td><td><button data-id="${esc(b.id)}">Handled</button></td></tr>`).join("");
  const chats = view.chats.map((c) => `<tr><td>${esc(c.waId)}</td><td>${number(c.sender)}</td><td>${esc(c.step)}</td><td>${c.lastInboundAt ? esc(pkt(c.lastInboundAt)) : ""}</td><td>${c.labels.map((label) => `<span class="label">${esc(label)}</span>`).join(" ")}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Messaging | Get Free Seeds</title><style>body{font-family:system-ui,sans-serif;margin:1.5rem;color:#17271c}table{border-collapse:collapse;width:100%;margin-bottom:2rem}th,td{border:1px solid #d5ddd7;padding:.4rem;text-align:left;font-size:.9rem}.label{display:inline-block;border:1px solid #7a8f80;border-radius:1rem;padding:0 .5rem;margin:.1rem;font-size:.8rem}.count{color:#a40019}</style></head><body>
<nav><a href="/">Admin home</a> | <a href="/orders">Orders</a></nav><h1>Messaging</h1><p>Paid messaging is off. A message that could be charged is not sent; reply to it from the WhatsApp Business app.</p>
<ul>${usage}</ul>
<h2>PAID BLOCKED <span class="count">(${view.blockedCount})</span></h2><table><thead><tr><th>Time (PKT)</th><th>Customer</th><th>Number</th><th>Order</th><th>Message</th><th>Reason</th><th></th></tr></thead><tbody>${blocked || '<tr><td colspan="7">Nothing waiting.</td></tr>'}</tbody></table>
<h2>Waiting for a reply <span class="count">(${view.waiting.filter((w) => !w.staffReplied).length})</span></h2><p>Last 24 hours, among the 100 most recent chats.</p><table><thead><tr><th>Time (PKT)</th><th>Customer</th><th>Number</th><th>Step</th><th>Status</th><th>Why no reply</th><th>Staff replied since</th></tr></thead><tbody>${view.waiting.map((w) => `<tr><td>${esc(pkt(w.at))}</td><td>${esc(w.waId)}</td><td>${number(w.sender)}</td><td>${esc(w.step)}</td><td>${esc(w.kind)}</td><td>${esc(w.reason)}</td><td>${w.staffReplied ? "Yes" : "No"}</td></tr>`).join("") || '<tr><td colspan="6">Nobody is waiting.</td></tr>'}</tbody></table>
${voiceSectionHtml(view.voice)}
<h2>Recent chats</h2><table><thead><tr><th>Customer</th><th>Number</th><th>Step</th><th>Last message (PKT)</th><th>Labels</th></tr></thead><tbody>${chats}</tbody></table>
<script>const csrf=${JSON.stringify(csrfToken)};for(const button of document.querySelectorAll('button[data-id]'))button.onclick=async()=>{button.disabled=true;const r=await fetch('/api/messaging/blocks/'+encodeURIComponent(button.dataset.id)+'/handled',{method:'POST',headers:{'X-CSRF-Token':csrf}});if(r.ok)button.closest('tr').remove();else button.disabled=false}</script></body></html>`;
}
