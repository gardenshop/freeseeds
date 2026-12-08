// Downloadable image of the same shipping label. SVG keeps Urdu text intact without bundling fonts.
import { code128Svg } from "./code128";

const escapeXml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

function wrap(value: string, width = 38): string[] {
  const lines: string[] = [];
  for (const word of value.split(/\s+/).filter(Boolean)) {
    for (let rest = word; rest; rest = rest.slice(width)) {
      const part = rest.slice(0, width), last = lines.at(-1);
      if (last !== undefined && `${last} ${part}`.length <= width) lines[lines.length - 1] = `${last} ${part}`;
      else lines.push(part);
    }
  }
  return lines;
}

export function renderShippingLabelSvg(order: Record<string, unknown>, extra: { sender?: string; tracking?: string; internalReference?: string; priorPrints?: number; moneyOrder?: string } = {}): string {
  let y = 20, body = "";
  const text = (value: string, size = 14, bold = false) => {
    for (const line of wrap(value, size > 14 ? 34 : 42)) {
      y += size + 6;
      body += `<text x="20" y="${y}" font-size="${size}"${bold ? ' font-weight="700"' : ""} direction="auto">${escapeXml(line)}</text>`;
    }
  };
  text("Get Free Seeds", 22, true);
  if (extra.sender) text(`From: ${extra.sender}`);
  if (extra.priorPrints) text(`REPRINT ${extra.priorPrints}: check no label is already on a parcel`, 14, true);
  text(`Order ${String(order.orderNumber ?? "")}`, 18, true);
  y += 8;
  text("Deliver to");
  text(String(order.customerName ?? ""), 18, true);
  for (const field of [order.deliveryAddress, order.landmark, [order.city, order.province].filter(Boolean).join(", "), order.contactNumber]) if (field) text(String(field));
  y += 8;
  text(order.paymentMethod === "COD" ? `Collect Rs.${String(order.codQuotedTotalPkr)} (includes COD fee)` : "Prepaid. Collect nothing.", 18, true);
  if (extra.moneyOrder) text(extra.moneyOrder, 18, true);
  if (extra.internalReference) text(`Internal shipment ref (not postal): ${extra.internalReference}`);
  if (extra.tracking) {
    text(`Tracking: ${extra.tracking}`, 16, true);
    const barcode = code128Svg(extra.tracking);
    if (barcode) { body += barcode.replace("<svg ", `<svg x="20" y="${y + 10}" width="360" height="60" `); y += 76; }
  }
  const height = Math.max(600, y + 30);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="4in" height="6in" viewBox="0 0 400 ${height}" font-family="Arial,sans-serif" fill="#111"><rect width="400" height="${height}" fill="#fff"/>${body}</svg>`;
}
