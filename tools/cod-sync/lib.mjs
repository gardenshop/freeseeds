// GFS-COD-SYNC-001: what counts as a payment record, and what counts as a change. Pure functions, no I/O.
import { createHash } from "node:crypto";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const filled = (value) => value !== null && value !== undefined && String(value).trim() !== "";

export function isoDay(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(String(value ?? ""));
  if (!m) return null;
  const day = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const parsed = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

const COLUMNS = {
  tracking: /bar\s*code|tracking/i,
  date: /^date$/i,
  name: /consignee|customer|^name$/i,
  address: /address/i,
  contact: /contact|mobile|phone/i,
  net: /^rcv$/i,
  returned: /^(rtn|return(ed)?)$/i,
  receiptDate: /(rcv|receipt|received).*date|date.*(rcv|receipt|received)/i,
};

/** Columns are found by their heading, so a sheet with a shifted layout is still read correctly. */
export function headerMap(cells) {
  const map = {};
  cells.forEach((cell, index) => {
    const title = text(cell, 60);
    for (const [key, pattern] of Object.entries(COLUMNS)) if (map[key] === undefined && title && pattern.test(title)) { map[key] = index; break; }
  });
  return map.tracking !== undefined && map.net !== undefined ? map : null;
}

/** sheets: [{ name, rows: [{ number, cells: [] }] }]. Sheets without a tracking and RCV heading carry no payments. */
export function extractRows(sheets) {
  const rows = [];
  let paymentSheets = 0;
  for (const sheet of sheets) {
    let columns = null;
    for (const { number, cells } of sheet.rows) {
      const header = headerMap(cells);
      if (header) { columns = header; paymentSheets += 1; continue; }
      if (!columns) continue;
      const tracking = String(cells[columns.tracking] ?? "").replace(/\s/g, "").toUpperCase();
      if (!/^[A-Z]{3}\d{8,9}$/.test(tracking)) continue;
      const get = (key) => (columns[key] === undefined ? null : cells[columns[key]]);
      const raw = get("net");
      const amount = typeof raw === "number" ? raw : /^\s*\d+(\.\d+)?\s*$/.test(String(raw ?? "")) ? Number(raw) : null;
      const fromSheet = isoDay(sheet.name);
      rows.push({
        tracking,
        sheet: text(sheet.name.replace(/[^A-Za-z0-9 ._-]/g, "-"), 40),
        row: number,
        dispatchDate: isoDay(get("date")) ?? fromSheet,
        receiptDate: isoDay(get("receiptDate")),
        name: text(get("name"), 200),
        address: text(get("address"), 500),
        contact: text(get("contact"), 40),
        net: amount !== null && amount > 0 ? amount : null,
        returned: filled(get("returned")),
      });
    }
  }
  return { rows, paymentSheets };
}

const mobile = (value) => { const digits = String(value ?? "").replace(/\D/g, "").slice(-10); return /^3\d{9}$/.test(digits) ? digits : ""; };

/** One tracking number is one parcel: returned once and sent again is normal, and its money counts once. */
export function toParcels(rows) {
  const groups = new Map();
  for (const row of rows) if (row.dispatchDate) (groups.get(row.tracking) ?? groups.set(row.tracking, []).get(row.tracking)).push(row);
  const parcels = new Map();
  let duplicates = 0;
  for (const [tracking, group] of groups) {
    group.sort((a, b) => a.dispatchDate.localeCompare(b.dispatchDate) || a.row - b.row);
    duplicates += group.length - 1;
    const last = group.at(-1), paid = group.filter((row) => row.net !== null);
    const amounts = new Set(paid.map((row) => row.net)), contacts = new Set(group.map((row) => mobile(row.contact)).filter(Boolean));
    const source = paid.at(-1) ?? last;
    const conflict = amounts.size > 1 ? "TWO_AMOUNTS" : contacts.size > 1 ? "TWO_CONSIGNEES"
      : paid.length && last.returned ? "RETURN_AFTER_RECEIPT" : source.net !== null && !Number.isInteger(source.net) ? "AMOUNT_NOT_WHOLE" : null;
    const parcel = { tracking, net: source.net === null ? null : Math.round(source.net), returned: last.returned, conflict, dispatchDate: source.dispatchDate, receiptDate: source.receiptDate, sheet: source.sheet, row: source.row, contact: source.contact, name: source.name, address: source.address };
    parcel.fingerprint = sha([tracking, parcel.net, parcel.returned, conflict, parcel.receiptDate, mobile(parcel.contact)].join("|"));
    parcels.set(tracking, parcel);
  }
  return { parcels, duplicates };
}

/** The durable memory of one parcel. No name, phone or address is kept on disk. */
export const remembered = (parcel, status) => ({ fingerprint: parcel.fingerprint, net: parcel.net, returned: parcel.returned, dispatchDate: parcel.dispatchDate, sheet: parcel.sheet, row: parcel.row, status });

export function diff(known, parcels, retry = []) {
  const send = [], quiet = [];
  let unchanged = 0;
  const wanted = new Set(retry);
  for (const [tracking, parcel] of parcels) {
    const before = known[tracking];
    if (wanted.has(tracking) || before?.status === "RETRY") { send.push(parcel); continue; }
    if (before && before.fingerprint === parcel.fingerprint) { unchanged += 1; continue; }
    // Money appearing, changing or disappearing is reported. Anything else only updates the local memory.
    if (parcel.net !== null || (before && before.net !== null)) send.push(parcel);
    else quiet.push(parcel);
  }
  for (const [tracking, before] of Object.entries(known)) {
    if (parcels.has(tracking) || before.net === null) continue;
    send.push({ tracking, fingerprint: sha(`${tracking}|REMOVED`), net: null, returned: false, conflict: null, dispatchDate: before.dispatchDate, receiptDate: null, sheet: before.sheet, row: before.row, contact: "", name: "", address: "" });
  }
  return { send, quiet, unchanged };
}
