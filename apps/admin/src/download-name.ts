// GFS-WEB-038: every file the Admin offers for download is named "GFS-<what>-YYYY-MM-DD_HH-mm-ss.<ext>" in Pakistan time,
// so each one is descriptive and unique, and Chrome never has to fall back to a generic or GUID name.
export function pakistanStamp(now = new Date()): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}-${parts.second}`;
}

/** Only letters, digits and hyphens survive, so a name can never carry a path or a header-breaking character. */
export function downloadName(what: string, extension: string, now = new Date()): string {
  const safe = what.replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "File";
  return `GFS-${safe}-${pakistanStamp(now)}.${extension}`;
}
