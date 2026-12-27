import type { Point, Rect } from '../lib/types';
import { hitHandle, resizeRect, type HandleId } from './geometry';
import type { CropRatio } from './toolState';

interface Size { width: number; height: number }

/** Target width / height for a crop ratio; null = free. `original` is the document aspect; `portrait` swaps. */
export function ratioValue(r: CropRatio, doc: Size): number | null {
  let v: number;
  switch (r.id) {
    case 'free': return null;
    case '1:1': return 1;
    case 'original': v = doc.width / doc.height; break;
    default: { const [w, h] = r.id.split(':').map(Number); v = w / h; }
  }
  if (!Number.isFinite(v) || v <= 0) return null;
  return r.portrait ? 1 / v : v;
}

const rectOf = (x0: number, y0: number, w: number, h: number): Rect => ({ x: x0, y: y0, width: w, height: h });

/**
 * Rect of ratio `ratio` with one corner at `anchor` and extending towards `p` (quadrant by sign). It covers the larger of
 * the two drag extents, then shrinks to stay inside the image.
 */
export function ratioFromCorner(anchor: Point, p: Point, ratio: number, doc: Size): Rect {
  const sx = p.x >= anchor.x ? 1 : -1, sy = p.y >= anchor.y ? 1 : -1;
  const availW = sx > 0 ? doc.width - anchor.x : anchor.x;
  const availH = sy > 0 ? doc.height - anchor.y : anchor.y;
  let w = Math.max(Math.abs(p.x - anchor.x), Math.abs(p.y - anchor.y) * ratio);
  w = Math.max(0, Math.min(w, availW, availH * ratio));
  const h = w / ratio;
  return rectOf(sx > 0 ? anchor.x : anchor.x - w, sy > 0 ? anchor.y : anchor.y - h, w, h);
}

const OPPOSITE: Record<'nw' | 'ne' | 'se' | 'sw', (r: Rect) => Point> = {
  nw: (r) => ({ x: r.x + r.width, y: r.y + r.height }),
  ne: (r) => ({ x: r.x, y: r.y + r.height }),
  se: (r) => ({ x: r.x, y: r.y }),
  sw: (r) => ({ x: r.x + r.width, y: r.y }),
};

/**
 * Drag a handle of `base` to `p`. With a ratio the aspect is kept: corners anchor the opposite corner, edges resize the
 * other side symmetrically about the rect's center. The result always lies inside the image.
 */
export function resizeWithRatio(base: Rect, handle: HandleId, p: Point, ratio: number | null, doc: Size): Rect {
  if (ratio === null) return resizeRect(base, handle, p);
  if (handle.length === 2) return ratioFromCorner(OPPOSITE[handle as keyof typeof OPPOSITE](base), p, ratio, doc);
  const cx = base.x + base.width / 2, cy = base.y + base.height / 2;
  if (handle === 'e' || handle === 'w') {
    const fixed = handle === 'e' ? base.x : base.x + base.width;
    const avail = p.x >= fixed ? doc.width - fixed : fixed;
    const w = Math.max(0, Math.min(Math.abs(p.x - fixed), avail, 2 * Math.min(cy, doc.height - cy) * ratio));
    const h = w / ratio;
    return rectOf(p.x >= fixed ? fixed : fixed - w, cy - h / 2, w, h);
  }
  const fixed = handle === 's' ? base.y : base.y + base.height;
  const avail = p.y >= fixed ? doc.height - fixed : fixed;
  const h = Math.max(0, Math.min(Math.abs(p.y - fixed), avail, (2 * Math.min(cx, doc.width - cx)) / ratio));
  const w = h * ratio;
  return rectOf(cx - w / 2, p.y >= fixed ? fixed : fixed - h, w, h);
}

/** Drawing a new crop: anchored at `start`, ratio kept when set, clamped to the image. */
export function drawWithRatio(start: Point, p: Point, ratio: number | null, doc: Size): Rect {
  if (ratio === null) return rectOf(Math.min(start.x, p.x), Math.min(start.y, p.y), Math.abs(p.x - start.x), Math.abs(p.y - start.y));
  return ratioFromCorner(start, p, ratio, doc);
}

/** Largest rect of `ratio` that fits in `draft`, centered in it (changing the ratio of an open draft). */
export function refitToRatio(draft: Rect, ratio: number | null): Rect {
  if (ratio === null || draft.width <= 0 || draft.height <= 0) return draft;
  const w = Math.min(draft.width, draft.height * ratio), h = w / ratio;
  return rectOf(draft.x + (draft.width - w) / 2, draft.y + (draft.height - h) / 2, w, h);
}

/**
 * The crop in whole pixels: the size is rounded as the options bar shows it (a square stays square), then the box
 * moves to whole pixels inside the image.
 */
export function snapCrop(r: Rect, doc: Size): Rect {
  const width = Math.max(0, Math.min(doc.width, Math.round(r.width))), height = Math.max(0, Math.min(doc.height, Math.round(r.height)));
  const x = Math.max(0, Math.min(doc.width - width, Math.round(r.x))), y = Math.max(0, Math.min(doc.height - height, Math.round(r.y)));
  return { x, y, width, height };
}

/**
 * What a press of the crop tool at `p` does with the box `box` (null: none yet): a handle resizes it, inside moves it,
 * anywhere else draws a new box. A box that fills the picture (as the tool opens) cannot move, so a press inside it
 * draws a new box too.
 */
export function cropPress(box: Rect | null, p: Point, doc: Size, handleTol: number): { t: 'resize'; handle: HandleId } | { t: 'move' } | { t: 'new' } {
  if (!box) return { t: 'new' };
  const handle = hitHandle(box, p, handleTol);
  if (handle) return { t: 'resize', handle };
  const fills = box.width >= doc.width && box.height >= doc.height;
  const inside = p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;
  return inside && !fills ? { t: 'move' } : { t: 'new' };
}

const RESIZE_CURSORS: Record<HandleId, string> = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
};
/** The pointer over the crop box: a resize arrow on a handle, the move cross inside a box that can move; null elsewhere. */
export function cropCursor(press: ReturnType<typeof cropPress>): string | null {
  return press.t === 'resize' ? RESIZE_CURSORS[press.handle] : press.t === 'move' ? 'move' : null;
}

/** The shapes ⇧ snaps to (a free crop, the area of a capture), each way round. */
export const SNAP_SHAPES: readonly (readonly [number, number])[] = [[1, 1], [4, 3], [3, 2], [16, 9], [2, 1]];
const SNAP_RATIOS = SNAP_SHAPES.flatMap(([w, h]) => (w === h ? [1] : [w / h, h / w]));

/** The snap ratio nearest to a `width` x `height` box (compared on a log scale, so 2:1 and 1:2 are as far from 1:1). */
export function nearestSnapRatio(width: number, height: number): number {
  if (!(width > 0 && height > 0)) return 1;
  const cur = Math.log(width / height);
  let best = 1, gap = Infinity;
  for (const r of SNAP_RATIOS) { const g = Math.abs(Math.log(r) - cur); if (g < gap) { gap = g; best = r; } }
  return best;
}

/**
 * Like `cropPress`, for a press at `p` that may lie outside the picture: there it starts a new box from the nearest
 * edge or corner, unless it is on a handle of a box that does not fill the picture.
 */
export function cropPressAt(box: Rect | null, p: Point, doc: Size, handleTol: number): ReturnType<typeof cropPress> {
  const clamped = { x: Math.min(Math.max(p.x, 0), doc.width), y: Math.min(Math.max(p.y, 0), doc.height) };
  const outside = clamped.x !== p.x || clamped.y !== p.y;
  if (!outside || !box) return cropPress(box, clamped, doc, handleTol);
  const fills = box.width >= doc.width && box.height >= doc.height;
  const handle = fills ? null : hitHandle(box, p, handleTol);
  return handle ? { t: 'resize', handle } : { t: 'new' };
}
