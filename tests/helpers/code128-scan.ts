// Reads a Code 128 set B barcode back from rendered pixels, the way a scanner would.
import { CODE128_PATTERNS } from "../../apps/admin/src/code128";

type Dark = (x: number, y: number) => boolean;

/** Reads one horizontal line: bar and space widths in groups of six, plus the stop. */
function scan(dark: Dark, width: number, y: number): string | null {
  let first = 0, last = width - 1;
  while (first < width && !dark(first, y)) first += 1;
  while (last > first && !dark(last, y)) last -= 1;
  const runs: number[] = [];
  for (let x = first, start = first; x <= last + 1; x += 1) {
    if (x > last || dark(x, y) !== dark(start, y)) { runs.push(x - start); start = x; }
  }
  if (runs.length < 13 || (runs.length - 7) % 6 !== 0) return null;
  const values: number[] = [];
  for (let i = 0; i < runs.length - 7; i += 6) {
    const group = runs.slice(i, i + 6);
    const module = group.reduce((a, b) => a + b, 0) / 11;
    values.push(CODE128_PATTERNS.indexOf(group.map((run) => Math.round(run / module)).join("")));
  }
  const [start, ...rest] = values;
  const checksum = rest.pop()!;
  if (start !== 104 || rest.some((v) => v < 0) || rest.reduce((sum, v, i) => sum + v * (i + 1), 104) % 103 !== checksum) return null;
  return String.fromCharCode(...rest.map((v) => v + 32));
}

export function readBarcode(dark: Dark, width: number, height: number): string | null {
  for (let y = height - 1; y > 0; y -= 4) {
    const text = scan(dark, width, y);
    if (text) return text;
  }
  return null;
}
