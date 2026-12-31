// GFS-SERVER-LABEL-001 (Task108): renders the approved customer label SVG to a PNG on the Worker, with no browser.
// Shaping and right-to-left Urdu come from resvg (rustybuzz) with the bundled Noto fonts. The layout is the approved
// GFS-CUSTOMER-LABEL-001 SVG, unchanged apart from the article caption. resvg has no per-glyph font fallback, so an Urdu
// line that also holds Latin words (order number, "Get Free Seeds") is laid out as measured runs, each in one font.
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { NOTO_NASKH_ARABIC_B64, NOTO_NASKH_ARABIC_BOLD_B64, NOTO_SANS_BOLD_B64, NOTO_SANS_REGULAR_B64, renderCustomerLabelSvg, type CustomerLabel } from "@gfs/core";

let ready: Promise<void> | undefined;
let fonts: Uint8Array[] | undefined;

function decode(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** `wasm` is the compiled module (Worker import) or the bytes (tests). Safe to call repeatedly. */
export function prepareLabelRenderer(wasm: WebAssembly.Module | ArrayBuffer | Uint8Array): Promise<void> {
  ready ??= initWasm(wasm as never).catch((error) => { ready = undefined; throw error; });
  return ready;
}

export const labelRendererPrepared = () => ready !== undefined;

export type RenderedLabel = { png: Uint8Array; width: number; height: number; svgBytes: number; rgba?: Uint8Array };

const FONT_OPTIONS = () => ({ fontBuffers: fonts!, loadSystemFonts: false, defaultFontFamily: "Noto Sans", sansSerifFamily: "Noto Sans", serifFamily: "Noto Naskh Arabic" });
const ARABIC_CHARS = /[؀-ۿ]/;
// A number that follows a Latin word belongs to that left-to-right run ("COD 625"), as in the browser.
const LATIN_RUN = /([A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z0-9][A-Za-z0-9-]*)*)/;

function width(text: string, size: number, bold: boolean, family: string): number {
  const probe = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="200"><text x="10" y="100" font-size="${size}" font-family="${family}"${bold ? ' font-weight="700"' : ""}>${text}</text></svg>`, { font: FONT_OPTIONS() });
  try { return probe.getBBox()?.width ?? 0; } finally { probe.free(); }
}

/** Splits one right-to-left line that mixes Urdu and Latin into runs placed by measured width. */
function layoutMixedLine(element: string): string {
  const match = /^<text x="([\d.]+)" y="([\d.]+)" font-size="(\d+)" text-anchor="(\w+)" direction="rtl"( font-weight="700")?( fill="[^"]+")?>([^<]*)<\/text>$/.exec(element);
  if (!match) return element;
  const [, xs, ys, sizeText, anchor, boldAttr, fillAttr, content] = match;
  const x = Number(xs), size = Number(sizeText), bold = Boolean(boldAttr);
  const segments = content!.split(LATIN_RUN).filter((part) => part.length > 0);
  if (segments.length < 2) return element;
  const family = (segment: string) => (LATIN_RUN.test(segment) && !ARABIC_CHARS.test(segment) ? "Noto Sans" : "Noto Naskh Arabic");
  const measured = segments.map((segment) => {
    const trimmed = segment.replace(/^\s+|\s+$/g, "");
    return { text: trimmed, lead: /^\s/.test(segment), tail: /\s$/.test(segment), w: width(trimmed, size, bold, family(trimmed)), family: family(trimmed) };
  }).filter((part) => part.text);
  const gap = size * 0.28;
  const total = measured.reduce((sum, part, index) => sum + part.w + (index ? gap : 0), 0);
  let right = anchor === "middle" ? x + total / 2 : x;
  return measured.map((part) => {
    const out = `<text x="${right.toFixed(1)}" y="${ys}" font-size="${size}" text-anchor="end" font-family="${part.family}" direction="${part.family === "Noto Sans" ? "ltr" : "rtl"}"${boldAttr ?? ""}${fillAttr ?? ""}>${part.text}</text>`;
    right -= part.w + gap;
    return out;
  }).join("");
}

export async function renderCustomerLabelPng(label: CustomerLabel, options: { pixels?: boolean } = {}): Promise<RenderedLabel> {
  if (!ready) throw new Error("LABEL_RENDERER_NOT_PREPARED");
  await ready;
  fonts ??= [decode(NOTO_SANS_REGULAR_B64), decode(NOTO_SANS_BOLD_B64), decode(NOTO_NASKH_ARABIC_B64), decode(NOTO_NASKH_ARABIC_BOLD_B64)];
  // resvg anchors right-to-left runs by their physical edge, a browser by their start: adapt the approved SVG for resvg only,
  // and drop the bidi isolation marks it has no glyphs for (resvg runs its own bidi).
  const svg = renderCustomerLabelSvg(label)
    .replace(/text-anchor="start" direction="rtl"/g, 'text-anchor="end" direction="rtl"')
    .replace(/[⁦⁧⁨⁩]/g, "")
    .replace(/<text\b[^>]*>[^<]*<\/text>/g, (element) => (ARABIC_CHARS.test(element) && /[A-Za-z]/.test(element.replace(/<[^>]*>/g, "")) ? layoutMixedLine(element) : element));
  const resvg = new Resvg(svg, { background: "#ffffff", fitTo: { mode: "width", value: 800 }, font: FONT_OPTIONS() });
  try {
    const image = resvg.render();
    try { return { png: image.asPng(), width: image.width, height: image.height, svgBytes: svg.length, ...(options.pixels ? { rgba: image.pixels.slice() } : {}) }; } finally { image.free(); }
  } finally { resvg.free(); }
}

/** Shared by the visual checkout cards (Task118): measures one single-script run exactly as the label renderer does. */
export function measureRun(text: string, size: number, bold: boolean, family: "Noto Sans" | "Noto Naskh Arabic"): number {
  if (!ready) throw new Error("LABEL_RENDERER_NOT_PREPARED");
  fonts ??= [decode(NOTO_SANS_REGULAR_B64), decode(NOTO_SANS_BOLD_B64), decode(NOTO_NASKH_ARABIC_B64), decode(NOTO_NASKH_ARABIC_BOLD_B64)];
  return width(text, size, bold, family);
}

/** Renders a prepared SVG (single-script text runs only) to PNG at the given pixel width. */
export async function renderSvgPng(svg: string, pixelWidth: number): Promise<{ png: Uint8Array; width: number; height: number }> {
  if (!ready) throw new Error("LABEL_RENDERER_NOT_PREPARED");
  await ready;
  fonts ??= [decode(NOTO_SANS_REGULAR_B64), decode(NOTO_SANS_BOLD_B64), decode(NOTO_NASKH_ARABIC_B64), decode(NOTO_NASKH_ARABIC_BOLD_B64)];
  const resvg = new Resvg(svg, { background: "#ffffff", fitTo: { mode: "width", value: pixelWidth }, font: FONT_OPTIONS() });
  try {
    const image = resvg.render();
    try { return { png: image.asPng(), width: image.width, height: image.height }; } finally { image.free(); }
  } finally { resvg.free(); }
}
