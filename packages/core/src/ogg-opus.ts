// WhatsApp voice notes are OGG/Opus. The length is read from the file itself, before any transcription is paid for in quota.
export type OggOpusInfo = { channels: number; durationMs: number };

export function oggOpusInfo(body: ArrayBuffer): OggOpusInfo | undefined {
  const bytes = new Uint8Array(body), view = new DataView(body);
  const at = (offset: number, text: string) => offset + text.length <= bytes.length && [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  let offset = 0, channels = 0, preSkip = 0, granule = 0n, pages = 0;
  while (offset + 27 <= bytes.length) {
    if (!at(offset, "OggS")) return undefined;
    const segments = bytes[offset + 26]!;
    if (offset + 27 + segments > bytes.length) return undefined;
    let size = 0;
    for (let i = 0; i < segments; i += 1) size += bytes[offset + 27 + i]!;
    const data = offset + 27 + segments;
    if (data + size > bytes.length) return undefined;
    if (pages === 0) {
      if (!at(data, "OpusHead") || size < 19) return undefined;
      channels = bytes[data + 9]!;
      preSkip = view.getUint16(data + 10, true);
    }
    const position = view.getBigInt64(offset + 6, true);
    if (position > granule) granule = position;
    offset = data + size;
    pages += 1;
  }
  if (offset !== bytes.length || pages < 3) return undefined;
  const samples = Number(granule) - preSkip;
  return samples > 0 ? { channels, durationMs: Math.round(samples / 48) } : undefined;
}
