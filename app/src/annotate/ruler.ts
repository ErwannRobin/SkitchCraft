// The Measure tool, pure: what is measured, edge detection on the picture's pixels, the values shown and the
// annotations a measurement is stamped as. A measurement is an overlay of the tool: it is not part of the document and
// is never saved or exported; only "stamp" adds annotations (two arrows and a text per dimension arrow).
//
// Coordinates: every value is in document px, the pixels of the picture as it is exported. Zoom and the view's rotation
// only change how the picture is shown. A crop, a rotation or a resize of the picture make a new picture whose pixels
// are the document px, so nothing is converted: 1 document px is 1 exported px. The end points stay inside the exported
// area (the crop, else the picture grown by the annotations past its edges), edges are searched in the picture's own
// pixels inside the crop.
import type { Annotation, Color, Point, Rect } from '../lib/types';
import { newId, type Measure } from './geometry';

/** A distance between two points, or the item found around `at` (its box, whole px). */
export type Measurement =
  | { kind: 'distance'; a: Point; b: Point }
  | { kind: 'item'; rect: Rect; at: Point };

/** Tolerance of the edge search: the largest difference of a colour channel (0–255) that still counts as the same colour. */
export const TOLERANCE = { default: 16, min: 0, max: 96, step: 4 } as const;
export const clampTolerance = (v: number): number =>
  (Number.isFinite(v) ? Math.min(TOLERANCE.max, Math.max(TOLERANCE.min, Math.round(v))) : TOLERANCE.default);

// ---------- pixels ----------

/** Writes the RGBA of pixel (x, y) to `out` and returns true; false when that pixel is not loaded yet. */
export type PixelReader = (x: number, y: number, out: number[]) => boolean;

/** A reader over a whole RGBA buffer of `width` x `height` px. */
export function bufferReader(data: ArrayLike<number>, width: number, height: number): PixelReader {
  return (x, y, out) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const o = (y * width + x) * 4;
    out[0] = data[o]; out[1] = data[o + 1]; out[2] = data[o + 2]; out[3] = data[o + 3];
    return true;
  };
}

/** How many of the last pixels of a run a new pixel is compared with (see `itemEdges`). */
const LOOK_BACK = 3;

/** The colour as compared: weighted by its opacity, so two fully transparent pixels are equal whatever their hidden colour. */
const weigh = (c: number[]): number[] => { const a = c[3] / 255; return [c[0] * a, c[1] * a, c[2] * a, c[3]]; };
const differ = (a: number[], b: number[], tol: number): boolean =>
  Math.abs(a[0] - b[0]) > tol || Math.abs(a[1] - b[1]) > tol || Math.abs(a[2] - b[2]) > tol || Math.abs(a[3] - b[3]) > tol;

/** The box found, or a pixel the search needs that is not loaded yet (load it and search again). */
export type EdgeScan = { rect: Rect } | { missing: Point };

/**
 * The item under `p`: from the pixel of `p`, the row is followed to the left and to the right and the column up and
 * down until the colour changes by more than `tolerance`. The box is that run of the row (x, width) and of the column
 * (y, height), in whole px; it never leaves `bounds` (the picture, or its crop).
 *
 * A pixel ends the run when it differs from one of the last 3 pixels of the run: a hard or an anti-aliased edge is a
 * jump within those, while a gradient drifts slowly and is followed. null when `p` is outside `bounds`.
 */
export function itemEdges(read: PixelReader, p: Point, tolerance: number, bounds: Rect): EdgeScan | null {
  const x0 = Math.ceil(bounds.x), y0 = Math.ceil(bounds.y), x1 = Math.floor(bounds.x + bounds.width), y1 = Math.floor(bounds.y + bounds.height);
  const px = Math.floor(p.x), py = Math.floor(p.y);
  if (!(px >= x0 && px < x1 && py >= y0 && py < y1)) return null;
  const raw = [0, 0, 0, 0];
  if (!read(px, py, raw)) return { missing: { x: px, y: py } };
  const origin = weigh(raw);
  /** Steps taken from the pixel of `p` in direction (dx, dy) before the colour changes; a missing pixel when one is needed. */
  const run = (dx: number, dy: number): number | Point => {
    const last: number[][] = [origin];
    for (let n = 1; ; n++) {
      const x = px + n * dx, y = py + n * dy;
      if (x < x0 || x >= x1 || y < y0 || y >= y1) return n - 1;
      if (!read(x, y, raw)) return { x, y };
      const c = weigh(raw);
      if (last.some((l) => differ(l, c, tolerance))) return n - 1;
      last.push(c);
      if (last.length > LOOK_BACK) last.shift();
    }
  };
  const left = run(-1, 0); if (typeof left !== 'number') return { missing: left };
  const right = run(1, 0); if (typeof right !== 'number') return { missing: right };
  const up = run(0, -1); if (typeof up !== 'number') return { missing: up };
  const down = run(0, 1); if (typeof down !== 'number') return { missing: down };
  return { rect: { x: px - left, y: py - up, width: left + right + 1, height: up + down + 1 } };
}

// ---------- points ----------

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** `p` on the pixel grid (the corner between pixels nearest to it), kept inside `area`. */
export const gridPoint = (p: Point, area: Rect): Point => ({
  x: clamp(Math.round(p.x), Math.ceil(area.x), Math.floor(area.x + area.width)),
  y: clamp(Math.round(p.y), Math.ceil(area.y), Math.floor(area.y + area.height)),
});

/** ⇧: `b` moved onto the horizontal or the vertical through `a`, whichever is nearer. */
export const constrainAxis = (a: Point, b: Point): Point =>
  (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y });

/** The part of the picture (`docW` x `docH`) edges are searched in: the crop when there is one, in whole px. */
export function searchBounds(docW: number, docH: number, crop: Rect | null): Rect {
  if (!crop) return { x: 0, y: 0, width: docW, height: docH };
  const x0 = Math.max(0, Math.round(crop.x)), y0 = Math.max(0, Math.round(crop.y));
  const x1 = Math.min(docW, Math.round(crop.x + crop.width)), y1 = Math.min(docH, Math.round(crop.y + crop.height));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/**
 * A measurement after an arrow key: (dx, dy) document px. A distance moves its end point (`start`: its start point);
 * an item moves the point its edges are searched from (the caller searches again). Points stay inside `area`.
 */
export function nudgeMeasurement(m: Measurement, dx: number, dy: number, start: boolean, area: Rect): Measurement {
  if (m.kind === 'item') {
    // the point is a pixel: it stays on one (the last pixel of the area, not the corner past it)
    const at = { x: clamp(Math.floor(m.at.x) + dx, Math.ceil(area.x), Math.floor(area.x + area.width) - 1), y: clamp(Math.floor(m.at.y) + dy, Math.ceil(area.y), Math.floor(area.y + area.height) - 1) };
    return { ...m, at };
  }
  const mv = (p: Point) => gridPoint({ x: p.x + dx, y: p.y + dy }, area);
  return start ? { ...m, a: mv(m.a) } : { ...m, b: mv(m.b) };
}

// ---------- values ----------

/** Sizes in document px. `distance`: the straight distance of a distance measurement, null for an item. */
export interface RulerValues { width: number; height: number; distance: number | null }

export function rulerValues(m: Measurement): RulerValues {
  if (m.kind === 'item') return { width: m.rect.width, height: m.rect.height, distance: null };
  const width = Math.abs(m.b.x - m.a.x), height = Math.abs(m.b.y - m.a.y);
  return { width, height, distance: Math.hypot(width, height) };
}

/** A length as shown: at most 2 decimals, none when it is whole. */
export const formatLength = (v: number): string => String(Math.round(v * 100) / 100);

/** The values in logical px (points) for a picture captured at `scale` physical px per point. */
export const toLogical = (v: RulerValues, scale: number): RulerValues =>
  ({ width: v.width / scale, height: v.height / scale, distance: v.distance == null ? null : v.distance / scale });

/** The values copied and stamped: logical px when the picture's scale is not 1, else the picture's own px. */
export function primaryValues(m: Measurement, scale: number): { values: RulerValues; logical: boolean } {
  const v = rulerValues(m), logical = scale > 0 && Math.abs(scale - 1) > 1e-6;
  return { values: logical ? toLogical(v, scale) : v, logical };
}

/**
 * The sizes as text, without a unit: "W × H" for an item or a slanted distance, the length alone for a horizontal or a
 * vertical distance. `diagonal`: the straight distance of a slanted one, else null.
 */
export function sizeText(v: RulerValues): { size: string; diagonal: string | null } {
  if (v.distance == null) return { size: `${formatLength(v.width)} × ${formatLength(v.height)}`, diagonal: null };
  if (v.width === 0 || v.height === 0) return { size: formatLength(Math.round(v.distance * 10) / 10), diagonal: null };
  return { size: `${formatLength(v.width)} × ${formatLength(v.height)}`, diagonal: formatLength(Math.round(v.distance * 10) / 10) };
}

/** The scale choices of the tool: 0 = from the picture (`pictureScale`), else physical px per logical px. */
export const SCALE_CHOICES = [0, 1, 2, 3] as const;

/** Resolutions that tell a capture's scale: Retina captures (72 dpi per point) and Windows ones (96 dpi per px). Others (print, cameras) say nothing. */
const SCALE_OF_DPI: Record<number, number> = { 144: 2, 216: 3, 288: 4, 120: 1.25, 168: 1.75, 192: 2 };

/**
 * Physical px per logical px of a picture, from what the file says: an "@2x" / "@3x" file name, else its resolution
 * when it is one a screen capture writes (144 dpi: 2x, 216 dpi: 3x...). 1 when nothing says otherwise.
 */
export function pictureScale(fileName: string | null | undefined, dpi?: readonly [number, number] | null): number {
  const m = /@([1-4])x(\.[^./\\]+)?$/i.exec(fileName ?? '');
  if (m) return Number(m[1]);
  if (!dpi || Math.abs(dpi[0] - dpi[1]) > 0.5) return 1;
  return SCALE_OF_DPI[Math.round(dpi[0])] ?? 1;
}

/** The scale in use: the tool's choice, or the picture's own when the choice is 0 (automatic). */
export const scaleInUse = (choice: number, picture: number): number => (choice > 0 ? choice : picture > 0 ? picture : 1);

// ---------- the readout's place ----------

export interface Size { width: number; height: number }

/**
 * Top-left corner (screen px) of a readout of `size` shown next to `anchor` in a view of `vp`: below and to the right
 * of the anchor, `gap` px away, or on the other side when it would not fit there. It always lies inside the view,
 * `margin` px from its edges (when the view is smaller than the readout, it starts at the margin).
 */
export function placeReadout(anchor: Point, size: Size, vp: Size, gap = 14, margin = 6): Point {
  const along = (at: number, len: number, room: number): number => {
    const max = room - margin - len;
    let v = at + gap;
    if (v > max) v = at - gap - len; // no room after the anchor: before it
    return Math.max(margin, Math.min(v, max));
  };
  return { x: along(anchor.x, size.width, vp.width), y: along(anchor.y, size.height, vp.height) };
}

// ---------- stamping ----------

export interface StampStyle {
  color: Color; outline: Color;
  /** Width of a pointing arrow at the tool's size (document px); a dimension arrow is thinner, and thinner still when short. */
  arrowWidth: number;
  /** Height of the label's text (document px). */
  textSize: number;
  /** The exported area: the labels stay inside it, so a stamp never grows the canvas. */
  area: Rect;
  measure: Measure;
}

const inside = (r: Rect, area: Rect) => r.x >= area.x - 1e-6 && r.y >= area.y - 1e-6 && r.x + r.width <= area.x + area.width + 1e-6 && r.y + r.height <= area.y + area.height + 1e-6;

/** Width of the arrows of a dimension arrow `length` long. */
const dimensionWidth = (length: number, s: StampStyle) => Math.max(1, Math.min(0.6 * s.arrowWidth, length / 20));
/** Half the width of an arrow head, as `arrowOutline` draws it for an arrow `length` long and `w` wide. */
const headHalf = (length: number, w: number) => 0.48 * Math.min(Math.max(3.6 * w, 12), 0.6 * length);

/**
 * A dimension arrow from `a` to `b` with `label`, made of the kinds every version of the document format knows: two
 * arrows from the middle (a head at each end) and a text beside the middle, on the side `n` (a unit normal) when the
 * label fits in the area there, else on the other side, else moved into the area. `strict`: null instead of a label
 * that does not fit on the side `n`. Nothing for a distance under 2 px (too short for two arrows).
 */
export function dimensionArrow(a: Point, b: Point, label: string, n: Point, s: StampStyle, strict = false): Annotation[] | null {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(L >= 2)) return strict ? null : [];
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, w = dimensionWidth(L, s);
  const tw = s.measure(label, s.textSize), th = 1.25 * s.textSize;
  const gap = headHalf(L / 2, w) + 0.25 * s.textSize;
  const box = (k: number): Rect => {
    const d = gap + (Math.abs(n.x) * tw + Math.abs(n.y) * th) / 2;
    return { x: mid.x + k * n.x * d - tw / 2, y: mid.y + k * n.y * d - th / 2, width: tw, height: th };
  };
  let at = box(1);
  if (!inside(at, s.area)) {
    if (strict) return null;
    const other = box(-1);
    if (inside(other, s.area)) at = other;
    else at = { ...at, x: clamp(at.x, s.area.x, s.area.x + s.area.width - tw), y: clamp(at.y, s.area.y, s.area.y + s.area.height - th) };
  }
  const arrow = (end: Point): Annotation => ({ kind: 'arrow', id: newId(), start: mid, end, stroke: { color: s.color, width: w }, outline: s.outline });
  return [arrow(a), arrow(b), { kind: 'text', id: newId(), position: { x: at.x, y: at.y }, content: label, color: s.color, size: s.textSize, background: null, outline: s.outline }];
}

/** The side a distance's label goes: above the line, or to the right of a vertical one. */
function labelSide(a: Point, b: Point): Point {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
  const flip = Math.abs(n.y) > 1e-6 ? n.y > 0 : n.x < 0;
  return flip ? { x: -n.x, y: -n.y } : n;
}

/**
 * The annotations a measurement is stamped as. A distance: one dimension arrow with `labels.distance`. An item: its
 * width above it and its height on its left (below / on the right when there is no room in the area, across the item
 * when there is none on either side), with `labels.width` and `labels.height`.
 */
export function stampMeasurement(m: Measurement, labels: { width: string; height: string; distance: string }, s: StampStyle): Annotation[] {
  if (m.kind === 'distance') return dimensionArrow(m.a, m.b, labels.distance, labelSide(m.a, m.b), s) ?? [];
  const r = m.rect, cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  const off = (len: number) => headHalf(len / 2, dimensionWidth(len, s)) + 0.4 * s.textSize;
  const dw = off(r.width), dh = off(r.height);
  const line = (a: Point, b: Point) => inside({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }, s.area);
  const first = (tries: [Point, Point, Point][], label: string): Annotation[] => {
    for (const [a, b, n] of tries) { const d = line(a, b) ? dimensionArrow(a, b, label, n, s, true) : null; if (d) return d; }
    const [a, b, n] = tries[tries.length - 1];
    return dimensionArrow(a, b, label, n, s) ?? [];
  };
  const h = (y: number, n: number): [Point, Point, Point] => [{ x: r.x, y }, { x: r.x + r.width, y }, { x: 0, y: n }];
  const v = (x: number, n: number): [Point, Point, Point] => [{ x, y: r.y }, { x, y: r.y + r.height }, { x: n, y: 0 }];
  return [
    ...first([h(r.y - dw, -1), h(r.y + r.height + dw, 1), h(cy, -1)], labels.width),
    ...first([v(r.x - dh, -1), v(r.x + r.width + dh, 1), v(cx, 1)], labels.height),
  ];
}
