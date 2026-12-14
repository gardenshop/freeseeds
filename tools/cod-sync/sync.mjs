// GFS-COD-SYNC-001: one run of the daily synchronisation. Reads the workbook (never writes it), sends only new or
// materially changed received amounts, and remembers a parcel only after the server has answered for it.
//   node sync.mjs              a normal run
//   node sync.mjs --baseline   remember the current workbook without sending anything (first install only)
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { diff, extractRows, remembered, toParcels } from "./lib.mjs";

export const EXIT = { OK: 0, BUSY: 1, WORKBOOK_MISSING: 2, WORKBOOK_LOCKED: 3, SERVER_UNREACHABLE: 4, SERVER_REFUSED: 5, WORKBOOK_SUSPICIOUS: 6, CONFIGURATION: 7 };
const BATCH = 20;
const LOCK_STALE_MS = 30 * 60 * 1000;
const hex = (value) => createHash("sha256").update(value).digest("hex");

class Stop extends Error { constructor(code, note) { super(note); this.code = code; } }

export async function readWorkbook(buffer) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer);
  const value = (cell) => {
    let v = cell.value;
    if (v && typeof v === "object" && !(v instanceof Date)) v = v.formula || v.sharedFormula ? null : v.text ?? v.richText?.map((part) => part.text).join("") ?? null;
    return v;
  };
  return book.worksheets.map((sheet) => {
    const rows = [];
    sheet.eachRow((row, number) => {
      const cells = [];
      for (let column = 1; column <= Math.min(row.cellCount, 20); column += 1) cells.push(value(row.getCell(column)));
      rows.push({ number, cells });
    });
    return { name: sheet.name, rows };
  });
}

export function signedRequest(secret, body, now = Date.now()) {
  const timestamp = String(now), nonce = randomBytes(16).toString("hex");
  const signature = createHmac("sha256", secret).update(`${timestamp}\n${nonce}\n${hex(body)}`).digest("hex");
  return { method: "POST", headers: { "content-type": "application/json", "x-gfs-timestamp": timestamp, "x-gfs-nonce": nonce, "x-gfs-signature": signature }, body };
}

function writeAtomic(path, data) {
  writeFileSync(`${path}.tmp`, data);
  renameSync(`${path}.tmp`, path);
}

function lock(path) {
  try { closeSync(openSync(path, "wx")); return true; } catch { /* held, or left by a run that died */ }
  // A lock written before the computer last started belongs to a run that no longer exists.
  const written = statSync(path).mtimeMs;
  if (Date.now() - written < LOCK_STALE_MS && written > Date.now() - uptime() * 1000) return false;
  rmSync(path, { force: true });
  closeSync(openSync(path, "wx"));
  return true;
}

/** True once a run has succeeded since the latest 23:00 Pakistan time (18:00 UTC), so a sign-in has nothing to catch up. */
export function caughtUp(root, now = new Date()) {
  const due = new Date(now);
  due.setUTCHours(18, 0, 0, 0);
  if (due > now) due.setUTCDate(due.getUTCDate() - 1);
  try { return Date.parse(JSON.parse(readFileSync(join(root, "state", "state.json"), "utf8")).lastSuccess) >= due.getTime(); } catch { return false; }
}

const appendLog = (root, entry) => {
  mkdirSync(join(root, "logs"), { recursive: true });
  appendFileSync(join(root, "logs", `sync-${entry.at.slice(0, 7)}.log`), `${JSON.stringify(entry)}\n`);
};

/** The sign-in run: only when the latest 23:00 is not yet covered. The network may not be up yet, so it tries a few times. */
export async function catchUp(options, wait = () => new Promise((done) => setTimeout(done, 5 * 60_000))) {
  const { root, now = () => new Date() } = options;
  if (caughtUp(root, now())) {
    const summary = { at: now().toISOString(), trigger: "CATCH_UP", result: "NOT_NEEDED" };
    appendLog(root, summary);
    return { code: EXIT.OK, summary };
  }
  for (let attempt = 1; ; attempt += 1) {
    const outcome = await runSync({ ...options, trigger: "CATCH_UP" });
    if (outcome.code !== EXIT.SERVER_UNREACHABLE || attempt === 3) return outcome;
    await wait();
  }
}

export async function runSync({ root, secret, baseline = false, read = readWorkbook, transport = fetch, now = () => new Date(), trigger }) {
  for (const folder of ["config", "state", "logs", "reports"]) mkdirSync(join(root, folder), { recursive: true });
  const statePath = join(root, "state", "state.json"), lockPath = join(root, "state", "sync.lock");
  const summary = { at: now().toISOString(), trigger, result: "OK", uploaded: 0, settled: 0, held: 0, unchanged: 0, duplicates: 0, parcels: 0 };
  const log = () => appendLog(root, summary);
  if (!lock(lockPath)) { summary.result = "ALREADY_RUNNING"; log(); return { code: EXIT.BUSY, summary }; }
  const problemPath = join(root, "state", "problem.json");
  let config;
  try {
    config = JSON.parse(readFileSync(join(root, "config", "config.json"), "utf8"));
    if (!existsSync(config.workbook)) throw new Stop(EXIT.WORKBOOK_MISSING, "WORKBOOK_MISSING");
    const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : null;
    if (!state && !baseline) throw new Stop(EXIT.CONFIGURATION, "BASELINE_REQUIRED");
    if (state && baseline) throw new Stop(EXIT.CONFIGURATION, "BASELINE_ALREADY_EXISTS");
    let buffer, modified;
    try {
      modified = statSync(config.workbook).mtime.toISOString();
      buffer = readFileSync(config.workbook);
    } catch { throw new Stop(EXIT.WORKBOOK_LOCKED, "WORKBOOK_LOCKED_OR_UNREADABLE"); }
    const workbookSha256 = hex(buffer);

    let parsed;
    const parse = async () => {
      if (parsed) return parsed;
      let sheets;
      try { sheets = await read(buffer); } catch { throw new Stop(EXIT.WORKBOOK_LOCKED, "WORKBOOK_UNREADABLE"); }
      const { rows, paymentSheets } = extractRows(sheets);
      const result = toParcels(rows);
      const before = Object.keys(state?.parcels ?? {}).length;
      // A different or truncated file must not look like thousands of removed payments.
      if (!paymentSheets || !result.parcels.size || result.parcels.size < before * 0.8) throw new Stop(EXIT.WORKBOOK_SUSPICIOUS, "WORKBOOK_SUSPICIOUS");
      return (parsed = result);
    };
    const save = (next) => writeAtomic(statePath, JSON.stringify(next));

    if (baseline) {
      const { parcels, duplicates } = await parse();
      save({ version: 1, workbookSha256, modified, lastSuccess: summary.at, duplicates, parcels: Object.fromEntries([...parcels].map(([tracking, parcel]) => [tracking, remembered(parcel, "BASELINE")])) });
      Object.assign(summary, { result: "BASELINE", parcels: parcels.size, duplicates, unchanged: parcels.size });
      log();
      return { code: EXIT.OK, summary };
    }

    const post = async (records) => {
      // An earlier failure the server has not heard about travels with the next successful request.
      const problem = existsSync(problemPath) ? JSON.parse(readFileSync(problemPath, "utf8")) : undefined;
      const body = JSON.stringify({ workbookSha256, records, problem, summary: { parcels: summary.parcels, unchanged: summary.unchanged, duplicates: summary.duplicates } });
      let response;
      try { response = await transport(config.endpoint, { ...signedRequest(secret, body, now().getTime()), signal: AbortSignal.timeout(90_000) }); } catch { throw new Stop(EXIT.SERVER_UNREACHABLE, "SERVER_UNREACHABLE"); }
      if (!response.ok) throw new Stop(EXIT.SERVER_REFUSED, `SERVER_REFUSED_${response.status}`);
      let answer;
      try { answer = await response.json(); } catch { throw new Stop(EXIT.SERVER_UNREACHABLE, "SERVER_ANSWER_LOST"); }
      rmSync(problemPath, { force: true });
      return answer;
    };

    const known = state.parcels;
    let pending = Object.values(known).some((entry) => entry.status === "RETRY");
    let changes = { send: [], quiet: [], unchanged: Object.keys(known).length };
    const look = async (retry) => {
      const { parcels, duplicates } = await parse();
      changes = diff(known, parcels, retry);
      Object.assign(summary, { parcels: parcels.size, duplicates, unchanged: changes.unchanged });
      return changes;
    };
    if (workbookSha256 !== state.workbookSha256 || pending) await look([]);
    else Object.assign(summary, { parcels: Object.keys(known).length, unchanged: changes.unchanged, duplicates: state.duplicates ?? 0 });

    const exceptions = [];
    const send = async (list) => {
      let retry = [];
      for (let index = 0; index < list.length; index += BATCH) {
        const slice = list.slice(index, index + BATCH);
        const answer = await post(slice);
        for (const result of answer.results ?? []) {
          const parcel = slice.find((item) => item.tracking === result.tracking);
          if (!parcel) continue;
          if (result.decision === "SETTLED") summary.settled += 1;
          else if (!["ALREADY_SETTLED", "RECEIPT_DATE_RECORDED"].includes(result.decision)) { summary.held += 1; exceptions.push(`${result.tracking},${result.decision}`); }
          known[parcel.tracking] = remembered(parcel, result.final ? result.decision : "RETRY");
          summary.uploaded += 1;
        }
        retry = answer.retry ?? [];
        // Checkpoint only what the server has answered for.
        save({ ...state, parcels: known });
      }
      return retry;
    };

    // Nothing changed: an empty, signed heartbeat keeps the Admin health view current and fetches retry requests.
    let asked = changes.send.length ? await send(changes.send) : (await post([])).retry ?? [];
    if (asked.length) {
      await look(asked);
      const again = changes.send.filter((parcel) => asked.includes(parcel.tracking));
      if (again.length) await send(again);
    }
    for (const parcel of changes.quiet) known[parcel.tracking] = remembered(parcel, "SEEN");
    save({ version: 1, workbookSha256, modified, lastSuccess: summary.at, duplicates: summary.duplicates, parcels: known });
    if (exceptions.length) writeFileSync(join(root, "reports", `held-${summary.at.slice(0, 10)}.csv`), `tracking,reason\n${exceptions.join("\n")}\n`);
    log();
    return { code: EXIT.OK, summary };
  } catch (error) {
    summary.result = error instanceof Stop ? error.message : "UNEXPECTED_ERROR";
    log();
    // Told once, without a retry loop. If the server cannot be told now, the next successful run carries it.
    if (!baseline && config?.endpoint && secret) {
      const problem = { code: summary.result, at: summary.at };
      try {
        writeAtomic(problemPath, JSON.stringify(problem));
        const response = await transport(config.endpoint, { ...signedRequest(secret, JSON.stringify({ workbookSha256: "0".repeat(64), records: [], failed: true, problem }), now().getTime()), signal: AbortSignal.timeout(30_000) });
        if (response.ok) rmSync(problemPath, { force: true });
      } catch { /* kept in state/problem.json */ }
    }
    return { code: error instanceof Stop ? error.code : EXIT.CONFIGURATION, summary };
  } finally {
    rmSync(lockPath, { force: true });
  }
}

/** The secret is kept encrypted for this Windows account only. */
function storedSecret(root) {
  const script = "Add-Type -AssemblyName System.Security; $b=[IO.File]::ReadAllBytes($env:GFS_SECRET_FILE); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))";
  return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { env: { ...process.env, GFS_SECRET_FILE: join(root, "config", "secret.dpapi") }, windowsHide: true }).toString().trim();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = process.env.COD_SYNC_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const baseline = process.argv.includes("--baseline");
  let secret = "";
  try { secret = baseline ? "" : storedSecret(root); } catch { console.error("SECRET_UNAVAILABLE"); process.exit(EXIT.CONFIGURATION); }
  // The sign-in entry only makes up a missed daily run; it never adds a second one.
  const { code, summary } = process.argv.includes("--catch-up") ? await catchUp({ root, secret }) : await runSync({ root, secret, baseline });
  console.log(JSON.stringify(summary));
  process.exitCode = code;
}
