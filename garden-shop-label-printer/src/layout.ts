import {
  LABEL_HEIGHT_MM,
  LABEL_WIDTH_MM,
  PAPER_PRESETS,
  type PaperPreset,
  fitText,
} from "./engine";

const PX_PER_MM = 96 / 25.4;
const ARABIC_SCRIPT = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/u;
const NON_LATIN = /[^\u0000-\u00ff]/u;
const ARABIC_FONT = '"Noto Naskh Arabic", Arial, sans-serif';

export const CODE128_LAYOUT = {
  moduleWidthPx: 2,
  heightPx: 82,
  horizontalQuietZonePx: 10,
  verticalQuietZonePx: 1,
  minimumModuleMm: 0.19,
} as const;

/** Printed tracking value: larger than the pre-LP-086 9 px / 2 mm box (≈5.6 pt effective). */
export const TRACKING_TEXT_FONT_PX = { max: 13, min: 6.5 } as const;
/** Em-box line height: keeps the large tracking glyph box inside its field (and the printer safe edge) on screen, in print and in PDF. */
export const TRACKING_TEXT_LINE_HEIGHT = 1.16;
export const CONTACT_TEXT_PADDING_MM = 0.9;

export { A4_LABEL_COLUMNS_MM, A4_LABEL_ROWS_MM } from "./engine";

export function usesArabicScript(text: string): boolean {
  return ARABIC_SCRIPT.test(text);
}

export function usesComplexScript(text: string): boolean {
  return NON_LATIN.test(text);
}

export function labelFontFamily(text: string): string {
  return usesArabicScript(text) ? ARABIC_FONT : "Arial, sans-serif";
}

export function formatVpl(value: string): string {
  const amount = value.trim()
    .replace(/^(?:(?:VPL|COD|Rs\.?)\s*)+/i, "")
    .replace(/\s*\/\-\s*$/, "");
  return amount ? `VPL ${amount}/-` : "VPL AMOUNT NEEDED";
}

export const LABEL_LAYOUT = {
  widthMm: LABEL_WIDTH_MM,
  heightMm: LABEL_HEIGHT_MM,
  outline: { x: 0.4, y: 0.4, width: 64.2, height: 43.2, radius: 1, stroke: 0.2 },
  trackingText: { x: 1.0, y: 0.6, width: 32.8, height: 3.6 },
  barcode: { x: 1.0, y: 4.2, width: 32.8, height: 10.0 },
  trackingDivider: { x: 34.0, y: 0.5, width: 0.25, height: 14.0 },
  vpl: { x: 44.4, y: 0.5, width: 19.4, height: 7.0 },
  destination: { x: 34.7, y: 7.7, width: 29, height: 6.8 },
  city: { x: 35.1, y: 7.9, width: 28.2, height: 4.0 },
  province: { x: 35.1, y: 12.1, width: 28.2, height: 2.4 },
  orderProduct: { x: 1.3, y: 14.8, width: 62.4, height: 4.7 },
  orderId: { x: 1.3, y: 14.8, width: 30.8, height: 4.7 },
  contactDivider: { x: 32.5, y: 15.0, width: 0.25, height: 4.3 },
  contact: { x: 33.1, y: 14.8, width: 30.6, height: 4.7 },
  to: { x: 1.3, y: 19.8, width: 62.4, height: 15.8, radius: 1 },
  toTag: { x: 1.8, y: 20.1, width: 7.1, height: 2.8 },
  name: { x: 9.5, y: 20.1, width: 53.5, height: 2.8 },
  address: { x: 9.5, y: 23.2, width: 53.5, height: 7.7 },
  nearbyLabel: { x: 2, y: 31.2, width: 10.5, height: 3.5 },
  landmark: { x: 12.8, y: 31.2, width: 49.5, height: 3.5 },
  product: { x: 1.3, y: 35.9, width: 62.4, height: 3.1 },
  productLabel: { x: 2, y: 36.05, width: 8.5, height: 2.7 },
  productValue: { x: 11, y: 36.05, width: 52, height: 2.7 },
  footer: { x: 1.3, y: 39.2, width: 62.4, height: 4.2 },
  footerFrom: { x: 1.6, y: 39.65, width: 9.0, height: 3.3 },
  footerSender: { x: 11.1, y: 39.6, width: 18.8, height: 3.4 },
  footerDivider: { x: 30.4, y: 39.6, width: 0.25, height: 3.3 },
  footerAddress: { x: 31.2, y: 39.65, width: 31.8, height: 3.3 },
} as const;

export const LABEL_FOOTER = "From: Garden Shop | C/o City Post Office, Sahiwal";
export const LABEL_FOOTER_ADDRESS = "C/o City Post Office, Sahiwal";

export type BoxMm = { x: number; y: number; width: number; height: number };
export type LabelBoxes = {
  [Key in Exclude<keyof typeof LABEL_LAYOUT, "widthMm" | "heightMm">]: BoxMm;
};

export function labelBoxes(preset: PaperPreset = PAPER_PRESETS.A4): LabelBoxes {
  const { widthMm: _width, heightMm: _height, ...boxes } = LABEL_LAYOUT;
  const scaleX = preset.labelWidthMm / LABEL_WIDTH_MM;
  const scaleY = preset.labelHeightMm / LABEL_HEIGHT_MM;
  return Object.fromEntries(Object.entries(boxes).map(([key, box]) => [key, {
    x: box.x * scaleX, y: box.y * scaleY, width: box.width * scaleX, height: box.height * scaleY,
  }])) as LabelBoxes;
}

export const HP_P2055_IMAGEABLE_EDGE_MM = 4.233;
export const HP_P2055_PRINT_ALLOWANCE_MM = 1;
export const HP_P2055_SAFE_EDGE_MM = HP_P2055_IMAGEABLE_EDGE_MM + HP_P2055_PRINT_ALLOWANCE_MM;

export type LabelContentTransform = { offsetX: number; offsetY: number; scaleX: number; scaleY: number };

const IDENTITY_LABEL_CONTENT_TRANSFORM: LabelContentTransform = { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 };

/** Content stays this far inside the label's own border so inner boxes never touch or cross it. */
export const LABEL_BORDER_CLEARANCE_MM = 0.4;
export const TEXT_EM_ALLOWANCE_MM = 0.35;

/**
 * LP-086 shared geometry model. Every slot receives the SAME scale on each axis, so all three columns and all six
 * rows carry identical content dimensions; only the translation depends on the slot. The scale is the largest value
 * that lets the narrowest slot (an outer column/row bounded by the printer's non-imageable edge AND by its own border)
 * keep every content box inside both. Interior slots simply centre the same-size content. Paper, cell positions, gaps
 * and the MediaBox are never touched.
 */
export function labelContentTransform(
  preset: PaperPreset,
  slot: number,
  hpP2055SafeArea = true,
): LabelContentTransform {
  if (!hpP2055SafeArea || preset.id !== "CUSTOM") return IDENTITY_LABEL_CONTENT_TRANSFORM;
  if (!Number.isInteger(slot) || slot < 0 || slot >= preset.rows * preset.columns) throw new Error("LABEL_SLOT_INVALID");

  const all = labelBoxes(preset);
  const content = Object.entries(all).filter(([name]) => name !== "outline").map(([, box]) => box);
  const minX = Math.min(...content.map((box) => box.x));
  const maxX = Math.max(...content.map((box) => box.x + box.width));
  // Glyph em-boxes of the topmost text may rise slightly above their field; reserve that so text, not just boxes, stays in the safe area.
  const minY = Math.min(...content.map((box) => box.y)) - TEXT_EM_ALLOWANCE_MM * preset.labelHeightMm / LABEL_HEIGHT_MM;
  const maxY = Math.max(...content.map((box) => box.y + box.height));
  const inner = {
    left: all.outline.x + LABEL_BORDER_CLEARANCE_MM, right: all.outline.x + all.outline.width - LABEL_BORDER_CLEARANCE_MM,
    top: all.outline.y + LABEL_BORDER_CLEARANCE_MM, bottom: all.outline.y + all.outline.height - LABEL_BORDER_CLEARANCE_MM,
  };
  const interval = (index: number, count: number, starts: readonly number[], pageSize: number, low: number, high: number): [number, number] => {
    const start = starts[index];
    if (start === undefined) throw new Error("LABEL_SLOT_INVALID");
    const lo = index === 0 ? Math.max(low, HP_P2055_SAFE_EDGE_MM - start) : low;
    const hi = index === count - 1 ? Math.min(high, pageSize - HP_P2055_SAFE_EDGE_MM - start) : high;
    return [lo, hi];
  };
  const columns = Array.from({ length: preset.columns }, (_, index) => interval(index, preset.columns, preset.columnStartsMm, preset.widthMm, inner.left, inner.right));
  const rows = Array.from({ length: preset.rows }, (_, index) => interval(index, preset.rows, preset.rowStartsMm, preset.heightMm, inner.top, inner.bottom));
  const sharedWidth = Math.min(...columns.map(([lo, hi]) => hi - lo));
  const sharedHeight = Math.min(...rows.map(([lo, hi]) => hi - lo));
  const scaleX = Math.min(1, sharedWidth / (maxX - minX));
  const scaleY = Math.min(1, sharedHeight / (maxY - minY));
  if (scaleX <= 0 || scaleY <= 0 || !Number.isFinite(scaleX + scaleY)) throw new Error("PRINT_SAFE_AREA_UNAVAILABLE");

  const [colLo, colHi] = columns[slot % preset.columns]!;
  const [rowLo, rowHi] = rows[Math.floor(slot / preset.columns)]!;
  return {
    offsetX: (colLo + colHi) / 2 - scaleX * (minX + maxX) / 2,
    offsetY: (rowLo + rowHi) / 2 - scaleY * (minY + maxY) / 2,
    scaleX,
    scaleY,
  };
}

export function transformLabelContentBox(box: BoxMm, transform: LabelContentTransform): BoxMm {
  return {
    x: transform.offsetX + box.x * transform.scaleX,
    y: transform.offsetY + box.y * transform.scaleY,
    width: box.width * transform.scaleX,
    height: box.height * transform.scaleY,
  };
}

export function transformLabelContentPoint(point: { x: number; y: number }, transform: LabelContentTransform) {
  return {
    x: transform.offsetX + point.x * transform.scaleX,
    y: transform.offsetY + point.y * transform.scaleY,
  };
}

export function recipientBoxes(ctx: CanvasRenderingContext2D, name: string, preset: PaperPreset = PAPER_PRESETS.A4) {
  const boxes = labelBoxes(preset);
  const initial = boxes.name;
  const initialFit = fitTextMm(ctx, name, initial.width, initial.height, 12, 9, true, 1);
  const nameBox: BoxMm = { ...initial, height: initialFit.fits ? initial.height : 4.25 * preset.labelHeightMm / LABEL_HEIGHT_MM };
  const addressY = nameBox.y + nameBox.height + 0.2;
  return {
    name: nameBox,
    address: {
      ...boxes.address,
      y: addressY,
      height: boxes.nearbyLabel.y - 0.2 * preset.labelHeightMm / LABEL_HEIGHT_MM - addressY,
    },
  };
}

export function destinationBoxes(
  ctx: CanvasRenderingContext2D,
  city: string,
  province: string,
  preset: PaperPreset = PAPER_PRESETS.A4,
  expanded = false,
) {
  const boxes = labelBoxes(preset);
  const scaleX = preset.labelWidthMm / LABEL_WIDTH_MM;
  const scaleY = preset.labelHeightMm / LABEL_HEIGHT_MM;
  const container: BoxMm = expanded
    ? { ...boxes.destination, y: boxes.vpl.y, height: 14 * scaleY }
    : boxes.destination;
  const cityBase: BoxMm = expanded
    ? { x: container.x + 0.4 * scaleX, y: container.y + 0.4 * scaleY, width: container.width - 0.8 * scaleX, height: 7.4 * scaleY }
    : boxes.city;
  const provinceBase: BoxMm = expanded
    ? { x: container.x + 0.4 * scaleX, y: 0, width: container.width - 0.8 * scaleX, height: 0 }
    : boxes.province;
  const cityFits = fitTextMm(ctx, city, cityBase.width, cityBase.height, 18, 7, true, 0.95).fits;
  const initialProvinceY = expanded ? cityBase.y + cityBase.height + 0.2 * scaleY : provinceBase.y;
  const initialProvinceHeight = expanded ? 14.5 * scaleY - initialProvinceY : provinceBase.height;
  const provinceFits = fitTextMm(ctx, province, provinceBase.width, initialProvinceHeight, 11, 6, true, 1).fits;
  const longProvince = province.trim().length > 15 || !provinceFits;
  const cityHeight = longProvince ? cityBase.height - 0.4 * scaleY : !cityFits ? (expanded ? 5.6 : 4.4) * scaleY : cityBase.height;
  const provinceY = cityBase.y + cityHeight + 0.2 * scaleY;
  return {
    container,
    city: { ...cityBase, height: cityHeight },
    province: { ...provinceBase, y: provinceY, height: 14.5 * scaleY - provinceY },
  };
}

export type CommissionExpressionFit = { fontSize: number; commissionFontSize: number; fits: boolean };

/** Fits the declared amount plus the smaller, lighter commission as one unbroken line. */
export function fitCommissionExpression(
  ctx: CanvasRenderingContext2D,
  declaredAmount: string,
  commission: number,
  widthPx: number,
  heightPx: number,
  maxFontPx = 20,
  minFontPx = 9,
): CommissionExpressionFit {
  const extra = `+${commission}`;
  for (let size = maxFontPx; size >= minFontPx; size -= 0.25) {
    const commissionSize = size * 0.3;
    ctx.font = `900 ${size}px Arial, sans-serif`;
    const amountWidth = ctx.measureText(declaredAmount).width;
    ctx.font = `500 ${commissionSize}px Arial, sans-serif`;
    const commissionWidth = ctx.measureText(extra).width;
    if (amountWidth + commissionWidth + 1 <= widthPx && size * 1.05 <= heightPx) {
      return { fontSize: size, commissionFontSize: commissionSize, fits: true };
    }
  }
  return { fontSize: minFontPx, commissionFontSize: minFontPx * 0.3, fits: false };
}

export function fitTextMm(
  ctx: CanvasRenderingContext2D,
  text: string,
  widthMm: number,
  heightMm: number,
  maxFontPx: number,
  minFontPx: number,
  bold = false,
  lineHeight = 1.15,
  wrap = true,
) {
  return fitText(
    ctx,
    text,
    widthMm * PX_PER_MM,
    heightMm * PX_PER_MM,
    { maxFont: maxFontPx, minFont: minFontPx, bold, lineHeight, fontFamily: labelFontFamily(text), noWrap: !wrap },
  );
}

export function fitTextPx(
  ctx: CanvasRenderingContext2D,
  text: string,
  widthPx: number,
  heightPx: number,
  maxFontPx: number,
  minFontPx: number,
  bold = false,
  lineHeight = 1.15,
  wrap = true,
) {
  return fitText(ctx, text, widthPx, heightPx, {
    maxFont: maxFontPx,
    minFont: minFontPx,
    bold,
    lineHeight,
    fontFamily: labelFontFamily(text),
    noWrap: !wrap,
  });
}
