/**
 * GFS-WEB-004: Admin-managed content for the SeedExpress website.
 *
 * Stored in the existing `configuration` table, so no migration is needed:
 *   seedexpress_content:v:<n>     one published version, never updated
 *   seedexpress_content:published the number of the version customers see
 *   seedexpress_content:draft     the single working draft
 * Prices, fees, payment methods and payee details are not content. They stay in their canonical tables.
 */
export type Text = { en: string; ur: string };
export type Seed = { icon: string; en: string; ur: string };
export type Content = {
  active: boolean;
  season: Text; title: Text; badge: Text; intro: Text;
  packetQuantity: number; packetLabel: Text;
  coverage: Text; coverageNote: Text;
  seeds: Seed[]; seedListTitle: Text; illustrationNote: Text; stockNotice: Text;
  acceptance: Text;
  fertilizerTitle: Text; fertilizerDescription: Text;
  deliveryTerms: Text; codDisclosure: Text;
  terms: Text; privacy: Text; refund: Text; otherPolicies: Text;
  support: Text;
  images: { sha256: string; alt: Text }[];
  /** Set by the owner. A production site takes no orders while this is false. */
  policiesApproved: boolean;
  /** One order per contact number per interval (GFS-WEB-007). Absent: not enforced and nothing is shown. */
  repeat?: RepeatRule;
  /** GFS-WEB-010B. Optional, but never in one language only. The website hides a block that is absent. */
  selectLabel?: Text; benefits?: Text; usage?: Text;
  /** GFS-WEB-032: the regular price shown struck through beside the current seed price. Absent: not shown. */
  referencePricePkr?: number;
};
export type RepeatRule = { enabled: boolean; days: number; holdMinutes: number; notice: Text; blocked: Text };
export type Published = { version: number; content: Content };

export const TEXT_FIELDS = {
  season: 120, title: 160, badge: 40, intro: 600, packetLabel: 120, coverage: 200, coverageNote: 400,
  seedListTitle: 160, illustrationNote: 240, stockNotice: 500, acceptance: 700,
  fertilizerTitle: 120, fertilizerDescription: 400, deliveryTerms: 4000, codDisclosure: 500,
  terms: 6000, privacy: 6000, refund: 6000, otherPolicies: 6000, support: 600,
} as const;

export const OPTIONAL_TEXT_FIELDS = { selectLabel: 160, benefits: 600, usage: 1500 } as const;

export const PUBLISHED_KEY = "seedexpress_content:published";
export const DRAFT_KEY = "seedexpress_content:draft";
export const versionKey = (version: number) => `seedexpress_content:v:${version}`;
export const MAX_CONTENT_BYTES = 96 * 1024;

export class ContentInvalid extends Error {
  constructor(readonly field: string) { super(`CONTENT_INVALID:${field}`); }
}

function text(value: unknown, field: string, max: number): Text {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ContentInvalid(field);
  const out = {} as Text;
  for (const locale of ["en", "ur"] as const) {
    const raw = (value as Record<string, unknown>)[locale];
    if (typeof raw !== "string") throw new ContentInvalid(`${field}.${locale}`);
    const clean = raw.normalize("NFC").replace(/\r\n?/g, "\n").trim();
    // Both languages are always required: a page must never fall back to the other language field by field.
    if (!clean || clean.length > max || /[\u0000-\u0008\u000b-\u001f\u007f‪-‮]/.test(clean)) throw new ContentInvalid(`${field}.${locale}`);
    out[locale] = clean;
  }
  return out;
}

/** Returns a new object holding only known fields, so nothing unexpected can reach the public response. */
export function parseContent(value: unknown): Content {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ContentInvalid("content");
  const data = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [field, max] of Object.entries(TEXT_FIELDS)) out[field] = text(data[field], field, max);
  for (const [field, max] of Object.entries(OPTIONAL_TEXT_FIELDS)) {
    const raw = data[field] as { en?: unknown; ur?: unknown } | undefined;
    if (raw === undefined || (raw && typeof raw === "object" && !String(raw.en ?? "").trim() && !String(raw.ur ?? "").trim())) continue;
    out[field] = text(raw, field, max);
  }
  for (const flag of ["active", "policiesApproved"]) {
    if (typeof data[flag] !== "boolean") throw new ContentInvalid(flag);
    out[flag] = data[flag];
  }
  const quantity = data.packetQuantity;
  if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) throw new ContentInvalid("packetQuantity");
  out.packetQuantity = quantity;
  const reference = data.referencePricePkr;
  if (reference !== undefined) {
    if (typeof reference !== "number" || !Number.isSafeInteger(reference) || reference < 1 || reference > 100_000) throw new ContentInvalid("referencePricePkr");
    out.referencePricePkr = reference;
  }
  if (!Array.isArray(data.seeds) || data.seeds.length < 1 || data.seeds.length > 60) throw new ContentInvalid("seeds");
  const names = new Set<string>();
  out.seeds = data.seeds.map((raw: unknown, index) => {
    const names2 = text(raw, `seeds.${index}`, 80);
    const icon = (raw as Record<string, unknown>).icon;
    if (typeof icon !== "string" || [...icon].length > 4 || /[<>&"'\p{Cc}]/u.test(icon)) throw new ContentInvalid(`seeds.${index}.icon`);
    if (names.has(names2.en.toLowerCase())) throw new ContentInvalid(`seeds.${index}.duplicate`);
    names.add(names2.en.toLowerCase());
    return { icon, ...names2 };
  });
  if (!Array.isArray(data.images) || data.images.length > 6) throw new ContentInvalid("images");
  out.images = data.images.map((raw: unknown, index) => {
    const image = raw as { sha256?: unknown; alt?: unknown };
    if (!image || typeof image.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(image.sha256)) throw new ContentInvalid(`images.${index}`);
    return { sha256: image.sha256, alt: text(image.alt, `images.${index}.alt`, 200) };
  });
  if (data.repeat !== undefined) {
    const raw = data.repeat as Record<string, unknown>;
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || typeof raw.enabled !== "boolean") throw new ContentInvalid("repeat");
    const whole = (field: string, min: number, max: number) => {
      const n = raw[field];
      if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max) throw new ContentInvalid(`repeat.${field}`);
      return n;
    };
    const blocked = text(raw.blocked, "repeat.blocked", 500);
    for (const locale of ["en", "ur"] as const) if (!blocked[locale].includes("{date}")) throw new ContentInvalid(`repeat.blocked.${locale}`);
    out.repeat = { enabled: raw.enabled, days: whole("days", 1, 365), holdMinutes: whole("holdMinutes", 5, 1440), notice: text(raw.notice, "repeat.notice", 400), blocked };
  }
  if (JSON.stringify(out).length > MAX_CONTENT_BYTES) throw new ContentInvalid("size");
  return out as Content;
}

const cache = new WeakMap<D1Database, Published>();

/**
 * The published content, or null if none can be verified. The pointer is read every time; the version row it names is
 * immutable, so it is safe to keep in memory until the pointer moves.
 */
export async function readPublished(db: D1Database): Promise<Published | null> {
  const pointer = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(PUBLISHED_KEY).first<{ value: string }>();
  const version = Number(pointer?.value);
  if (!Number.isSafeInteger(version) || version < 1) return null;
  const hit = cache.get(db);
  if (hit?.version === version) return hit;
  const row = await db.prepare("SELECT value FROM configuration WHERE key=?").bind(versionKey(version)).first<{ value: string }>();
  if (!row) return null;
  try {
    const published = { version, content: parseContent(JSON.parse(row.value)) };
    cache.set(db, published);
    return published;
  } catch { return null; }
}

export const imageKey = (sha256: string) => `seedexpress-content/${sha256}`;

export function imageMime(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.length < 16) return null;
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  const tag = String.fromCharCode(...bytes.subarray(0, 4), ...bytes.subarray(8, 12));
  return tag === "RIFFWEBP" ? "image/webp" : null;
}
