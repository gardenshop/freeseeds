// GFS-COEX-VOICE-PILOT-001. Admin view of the recorded voice reminders, from stored records only. Playback and button
// views are not recorded, so none are shown. Reads are bounded.
export type VoiceRow = { waId: string; startedAt: string; reminders: number; delivery: string[]; progress: string; review: boolean; blocked: string | null; ordered: boolean };
export type VoiceView = { rows: VoiceRow[]; reminded: number; byEpisode: number[]; assisted: number; confirmed: number } | { unavailable: true };

type Journey = { id: string; wa_id: string; started_at: string; stop_reason: string | null; review_at: string | null; blocked_reason: string | null; order_state: string | null };
type Reminder = { journey_id: string; episode: number; status: string; reason: string | null; audio: string | null; control: string | null };

const PROGRESS: Record<string, string> = { ORDER_BUTTON_TAPPED: "Tapped the order button", FORM_OPENED: "Opened the order form", ORDER_STEP_ENTERED: "Answering order steps", ORDERED: "Placed an order", STAFF_TAKEOVER: "Staff took over", OPTED_OUT: "Opted out", NO_FREE_SEND: "Stopped: no free message" };

export async function voiceView(db: D1Database, now = new Date()): Promise<VoiceView> {
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  try {
    // An order counts as assisted only when it was created after the first reminder.
    const journeys = (await db.prepare(`SELECT j.id,j.wa_id,j.started_at,j.stop_reason,j.review_at,j.blocked_reason,
        (SELECT o.state FROM orders o JOIN customers c ON c.id=o.customer_id WHERE c.wa_id=j.wa_id AND o.created_at>=(SELECT MIN(r.claimed_at) FROM voice_reminders r WHERE r.journey_id=j.id AND r.status IN ('SENT','CONTROL_ONLY','PARTIAL')) ORDER BY o.created_at DESC LIMIT 1) AS order_state
      FROM voice_journeys j WHERE j.started_at>=? ORDER BY j.started_at DESC LIMIT 100`).bind(since).all<Journey>()).results ?? [];
    const reminders = journeys.length ? (await db.prepare(`SELECT r.journey_id,r.episode,r.status,r.reason,a.status AS audio,b.status AS control FROM voice_reminders r
        LEFT JOIN outbound_messages a ON a.idempotency_key='voice_reminder:'||r.journey_id||':'||r.episode||':audio'
        LEFT JOIN outbound_messages b ON b.idempotency_key='voice_reminder:'||r.journey_id||':'||r.episode||':control'
      WHERE r.journey_id IN (SELECT id FROM voice_journeys WHERE started_at>=? ORDER BY started_at DESC LIMIT 100) ORDER BY r.journey_id,r.episode`).bind(since).all<Reminder>()).results ?? [] : [];
    const rows = journeys.map((journey) => {
      const own = reminders.filter((item) => item.journey_id === journey.id);
      return { waId: journey.wa_id, startedAt: journey.started_at, reminders: own.length,
        delivery: own.map((item) => `V0${item.episode}: voice ${item.audio ?? "not sent"}, buttons ${item.control ?? "not sent"}${item.reason ? ` (${item.reason})` : ""}`),
        progress: journey.order_state ? `Ordered (${journey.order_state})` : journey.stop_reason ? PROGRESS[journey.stop_reason] ?? journey.stop_reason : "No progress yet",
        review: Boolean(journey.review_at) && !journey.order_state, blocked: journey.blocked_reason, ordered: Boolean(journey.order_state) };
    });
    const sent = reminders.filter((item) => ["SENT", "CONTROL_ONLY", "PARTIAL"].includes(item.status));
    return { rows, reminded: new Set(sent.map((item) => item.journey_id)).size, byEpisode: [1, 2, 3].map((episode) => sent.filter((item) => item.episode === episode).length),
      assisted: rows.filter((row) => row.ordered).length, confirmed: journeys.filter((journey) => journey.order_state === "COD_PENDING" || journey.order_state === "PAID").length };
  } catch { return { unavailable: true }; }
}

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const pkt = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function voiceSectionHtml(view: VoiceView): string {
  if ("unavailable" in view) return "<h2>Voice reminders</h2><p>Voice reminder records are unavailable.</p>";
  if (!view.rows.length) return "";
  const rows = view.rows.map((row) => `<tr><td>${esc(pkt(row.startedAt))}</td><td>${esc(row.waId)}</td><td>${row.reminders} of 3</td><td>${row.delivery.map(esc).join("<br>")}</td><td>${esc(row.progress)}</td><td>${row.review ? "<strong>STAFF REVIEW</strong>" : ""}</td><td>${esc(row.blocked ?? "")}</td></tr>`).join("");
  return `<h2>Voice reminders (pilot, last 7 days)</h2><p>Reminded chats: ${view.reminded}. Reminders sent V01/V02/V03: ${view.byEpisode.join("/")}. Orders after a reminder: ${view.assisted} (confirmed: ${view.confirmed}). WhatsApp message cost: Rs.0 (free messages only). Advertising spend is not stored here, so cost per order is not calculated. Listening and button views are not recorded.</p><table><thead><tr><th>Welcome (PKT)</th><th>Customer</th><th>Reminders</th><th>Delivery</th><th>Progress</th><th>Review</th><th>Blocked</th></tr></thead><tbody>${rows}</tbody></table>`;
}
