// Pixel selection of the picture (pointer tool, docs/layers-selection.md §5): pure helpers.
import type { Point, Rect } from '../lib/types';
import { placeBar } from '../ui/ContextBar';

export interface DocSize { width: number; height: number }

/** A selection smaller than this (document px) on either side is a stray click, not a selection. */
export const MIN_PIXEL_SELECTION = 3;

/** `r` snapped outward to whole px and clipped to the picture; null when nothing is left. */
export function clipToDoc(r: Rect, doc: DocSize): Rect | null {
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(doc.width, Math.ceil(r.x + r.width)), y1 = Math.min(doc.height, Math.ceil(r.y + r.height));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** The selection a drag from `a` to `b` makes: whole px, clipped to the picture, null when under 3 px on a side. */
export function pixelRect(a: Point, b: Point, doc: DocSize): Rect | null {
  const r = clipToDoc({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }, doc);
  return r && r.width >= MIN_PIXEL_SELECTION && r.height >= MIN_PIXEL_SELECTION ? r : null;
}

/** What a released marquee selects: a pixel selection when it was dragged (more than `slop` screen px at `scale`), is not an
 * additive (⇧) one, and either held ⌥ at the start or hit no annotation; null otherwise (annotations or nothing selected). */
export function marqueeToPixels(start: Point, end: Point, o: { doc: DocSize; scale: number; slop: number; hits: number; alt: boolean; additive: boolean }): Rect | null {
  const dragged = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y)) * o.scale >= o.slop;
  if (!dragged || o.additive || (o.hits > 0 && !o.alt)) return null;
  return pixelRect(start, end, o.doc);
}

/** True when `p` is inside `r` (`tol` widens it). */
export function pointInRect(r: Rect | null, p: Point, tol = 0): boolean {
  return !!r && p.x >= r.x - tol && p.x <= r.x + r.width + tol && p.y >= r.y - tol && p.y <= r.y + r.height + tol;
}

export const sameRect = (a: Rect | null, b: Rect | null): boolean =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

/** The selection's rectangle on screen (`scale`: screen px per document px; `tx`, `ty`: where document 0,0 is). */
export const toScreen = (r: Rect, scale: number, tx: number, ty: number): Rect =>
  ({ x: tx + r.x * scale, y: ty + r.y * scale, width: r.width * scale, height: r.height * scale });

const GAP = 8, EDGE = 8;

/** Where a `w` x `h` action bar goes for a selection (`sel`, screen px) in a `W` x `H` area: just below it, else just above,
 * else wherever the shared options-bar placement finds. Always inside the area. */
export function placePixelBar(W: number, H: number, w: number, h: number, sel: Rect): { x: number; y: number } {
  const x = Math.max(EDGE, Math.min(W - w - EDGE, sel.x + sel.width / 2 - w / 2));
  const below = sel.y + sel.height + GAP, above = sel.y - h - GAP;
  if (below + h <= H - EDGE) return { x, y: Math.max(EDGE, below) };
  if (above >= EDGE) return { x, y: above };
  return placeBar(W, H, w, h, sel);
}
