// GFS-INTELLIGENT-RESPONSE-LOCK-001. Turns the starter drafts into one SQL file and a list of recordings.
//   node scripts/responses/build-seed.mjs <output folder outside the repository>
// Every version enters as DRAFT: the database refuses anything else, and nothing is sent until the Super Admin approves and
// activates it. Running the SQL twice changes nothing. Recordings belong in the private bucket under their hash.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../design/responses", import.meta.url)));
const out = process.argv[2];
if (!out) throw new Error("OUTPUT_FOLDER_REQUIRED");
mkdirSync(join(out, "responses"), { recursive: true });
const sha = (value) => createHash("sha256").update(value).digest("hex"), q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const duration = (bytes) => { const last = bytes.lastIndexOf("OggS"), head = bytes.indexOf("OpusHead"); return Math.round((Number(bytes.readBigInt64LE(last + 6)) - bytes.readUInt16LE(head + 10)) / 48); };
const by = "starter-045", at = "2027-01-02T00:00:00.000Z", sql = [], keys = [];
for (const item of JSON.parse(readFileSync(join(root, "starter-bank.json"), "utf8"))) {
  sql.push(`INSERT OR IGNORE INTO response_intents(id,name,category,kind,enabled,created_at,created_by,updated_at,updated_by) VALUES(${[item.id, item.name, item.category, "ANSWER"].map(q)},1,${[at, by, at, by].map(q)});`);
  const parts = { RULES: item.rules, UR_TEXT: { text: item.ur }, EN_TEXT: { text: item.en } };
  for (const [part, language, script] of [["UR_VOICE", "ur", item.urVoice], ["EN_VOICE", "en", item.enVoice]]) {
    const body = readFileSync(join(root, "audio", `${item.id}.${language}.ogg`)), hash = sha(body), key = `responses/${hash}.ogg`;
    copyFileSync(join(root, "audio", `${item.id}.${language}.ogg`), join(out, key));
    keys.push(key);
    parts[part] = { key, sha256: hash, durationMs: duration(body), script, ...(item.voicePrices ? { prices: item.voicePrices } : {}) };
  }
  for (const [part, content] of Object.entries(parts)) {
    const json = JSON.stringify(content);
    sql.push(`INSERT OR IGNORE INTO response_versions(id,intent_id,part,version,content_json,content_sha256,state,created_at,created_by,state_at,state_by) VALUES(${q(`${item.id}.${part}.1`)},${q(item.id)},${q(part)},1,${q(json)},${q(sha(json))},'DRAFT',${[at, by, at, by].map(q)});`);
  }
}
writeFileSync(join(out, "seed.sql"), sql.join("\n") + "\n");
writeFileSync(join(out, "keys.json"), JSON.stringify(keys));
console.log(`${sql.length} statements, ${keys.length} recordings`);
