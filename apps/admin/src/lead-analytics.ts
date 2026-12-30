// GFS-LEAD-FUNNEL-001. The "Lead Analytics" page: server-rendered, read-only, no script and no customer details.
// Leads and sessions are shown as short codes that cannot be turned back into a number.
import type { LeadAnalytics } from "../../../packages/core/src/flow-analytics";

export const LEAD_WINDOWS = [1, 7, 30] as const;

/** Only the three windows; anything else is the last 24 hours. */
export function leadQuery(days: string | undefined, spend: string | undefined): { days: number; spendPkr?: number } {
  const chosen = Number(days), money = Number(spend);
  return { days: (LEAD_WINDOWS as readonly number[]).includes(chosen) ? chosen : 1, ...(Number.isFinite(money) && money > 0 && money < 100_000_000 ? { spendPkr: money } : {}) };
}

const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
const pkt = (iso: string) => new Date(Date.parse(iso) + 5 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
const share = (part: number, whole: number) => whole ? `${part} (${Math.round(100 * part / whole)}%)` : `${part} (—)`;
const seconds = (value: number | null) => value === null ? "—" : `${value.toFixed(1)} s`;
const table = (head: string[], body: string[][]) => `<table><thead><tr>${head.map((cell) => `<th>${escape(cell)}</th>`).join("")}</tr></thead><tbody>${body.length ? body.map((line) => `<tr>${line.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${head.length}">Nothing recorded in this period.</td></tr>`}</tbody></table>`;

export function leadAnalyticsPageHtml(data: LeadAnalytics | undefined, query: { days: number; spendPkr?: number }): string {
  const label = (days: number) => days === 1 ? "Last 24 hours" : `Last ${days} days`;
  const controls = `<p class="windows">${LEAD_WINDOWS.map((days) => days === query.days ? `<strong>${label(days)}</strong>` : `<a href="/lead-analytics?days=${days}">${label(days)}</a>`).join(" · ")}</p>
<form method="get" action="/lead-analytics"><input type="hidden" name="days" value="${query.days}"><label>Ad spend for this period, Rs. (from Ads Manager) <input name="spend" type="number" min="1" value="${escape(query.spendPkr ?? "")}"></label> <button>Show cost per order</button></form>`;
  let body: string;
  if (!data) body = `<p class="error">LEAD_ANALYTICS_UNAVAILABLE — the figures could not be read. Nothing is shown rather than zeros.</p>`;
  else body = `<p>${data.recordingSince ? `Form opens and screens are recorded from ${escape(pkt(data.recordingSince))} PKT. Earlier sessions are not in these figures.` : "No form invitation has been recorded yet."}${data.truncated ? " Only the newest 500 sessions are counted." : ""}</p>
<h2>Summary</h2>
${table(["Measure", "Value"], [
    ["Leads (unique customers invited)", String(data.leads)], ["Form sessions", String(data.sessions)], ["Leads from an ad", String(data.adLeads)],
    ["Invitation delivered", share(data.delivered, data.leads)], ["Read receipt received", share(data.readReceipts, data.leads)], ["Send failed", share(data.failed, data.leads)],
    ["Opened the form", share(data.opened, data.leads)], ["Confirmed an order", share(data.completed, data.leads)], ["Completion after opening", share(data.completed, data.opened)],
    ["Cash on Delivery orders", String(data.cod)], ["Advance orders", String(data.advance)], ["Payment verified", String(data.paid)],
    ["Reply time, median / 95th / slowest", `${seconds(data.latency.median)} / ${seconds(data.latency.p95)} / ${seconds(data.latency.max)} (${data.latency.count} replies)`],
    ["Ad cost per confirmed order", data.costPerAdOrderPkr === null ? (query.spendPkr ? "No confirmed ad order yet" : "Enter the ad spend above") : `Rs.${data.costPerAdOrderPkr} (${data.adOrders} orders)`]
  ])}
<p class="note">A missing read receipt does not mean the message was not read. Opening the form is counted when it asks our server for its first screen; a tap that sends nothing cannot be seen.</p>
<h2>Funnel</h2>${table(["Step reached", "Leads"], data.funnel.map((item) => [item.step, share(item.leads, data.leads)]))}
<h2>Where leads stopped (no order)</h2>${table(["Stopped at", "Leads"], data.abandonment.map((item) => [item.screen, String(item.leads)]))}
<h2>Errors</h2>${table(["Screen and reason", "Times"], data.errors.map((item) => [item.code, String(item.count)]))}
<h2>Reminder experiment</h2>${table(["Group", "Customers", "Reminders sent", "Ordered afterwards", "Opted out"], data.reminders.filter((item) => item.customers).map((item) => [item.group, String(item.customers), String(item.sent), share(item.ordersAfter, item.customers), String(item.optOuts)]))}
<h2>Newest sessions</h2>${table(["Lead", "Session", "Invited (PKT)", "Source", "Ad", "Delivery", "Reply time", "Stopped at / reached", "Payment", "Order", "Last activity"], data.recent.map((item) => [
    item.lead, item.session, pkt(item.invitedAt), item.source, item.adId ?? "—", item.delivery, seconds(item.latencySeconds), data.funnel[item.stage]?.step ?? "—",
    item.payment ?? "—", item.orderState ? `${item.orderState}${item.paid ? " · paid" : ""}` : "—", pkt(item.lastActivityAt)]))}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lead Analytics | Get Free Seeds</title><style>body{font:14px/1.45 system-ui,sans-serif;max-width:1200px;margin:2rem auto;padding:0 1rem;color:#17231c}a{color:#174d31}table{border-collapse:collapse;width:100%;margin-bottom:1.2rem;display:block;overflow-x:auto}th,td{border-bottom:1px solid #dbe3dc;padding:.45rem .6rem;text-align:left;white-space:nowrap}h2{font-size:18px;margin:1.4rem 0 .5rem}.note{color:#657269}.error{color:#a32929;font-weight:700}input{font:inherit;padding:.3rem;width:10rem}button{font:inherit;padding:.3rem .7rem}</style></head><body><nav><a href="/">Admin home</a> · <a href="/orders">Orders</a></nav><h1>Lead Analytics</h1>${controls}${body}</body></html>`;
}
