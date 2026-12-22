// Geometry of the area on a region overlay.
import { SNAP_SHAPES } from '../annotate/cropRatio';
import type { PickedRect } from '../lib/types';

interface Pt { x: number; y: number }

/** A dragged area with a common shape (⇧), and that shape's name ("16:9"). */
export interface ShapedRect { rect: PickedRect; shape: string }

/**
 * The area dragged from `start` to `p` on an overlay of `w` x `h`, made the common shape nearest to it. It covers the
 * larger of the two drag extents, then shrinks to stay on the overlay. `unit`: the CSS size of what a capture counts in
 * (a point on macOS, a screen pixel elsewhere); the edges are on whole units, so the picture has exactly that shape.
 */
export function shapedRect(start: Pt, p: Pt, w: number, h: number, unit: number): ShapedRect {
  const maxW = Math.floor(w / unit + 1e-6), maxH = Math.floor(h / unit + 1e-6);
  const at = { x: Math.min(maxW, Math.max(0, Math.round(start.x / unit))), y: Math.min(maxH, Math.max(0, Math.round(start.y / unit))) };
  const dx = p.x / unit - at.x, dy = p.y / unit - at.y;
  const drag = Math.log(Math.max(1, Math.abs(dx)) / Math.max(1, Math.abs(dy)));
  const gap = ([a, b]: readonly [number, number]) => Math.abs(Math.log(a / b) - drag);
  const [rw, rh] = SNAP_SHAPES.flatMap(([a, b]): [number, number][] => (a === b ? [[a, b]] : [[a, b], [b, a]]))
    .reduce((best, s) => (gap(s) < gap(best) ? s : best));
  const roomW = dx < 0 ? at.x : maxW - at.x, roomH = dy < 0 ? at.y : maxH - at.y;
  const n = Math.min(Math.round(Math.max(Math.abs(dx) / rw, Math.abs(dy) / rh)), Math.floor(roomW / rw), Math.floor(roomH / rh));
  const size = { w: n * rw, h: n * rh };
  return {
    rect: { x: (dx < 0 ? at.x - size.w : at.x) * unit, y: (dy < 0 ? at.y - size.h : at.y) * unit, w: size.w * unit, h: size.h * unit },
    shape: `${rw}:${rh}`,
  };
}

/** `r` moved by (`dx`, `dy`), kept on an overlay of `w` x `h`; its size does not change. */
export function moveInside(r: PickedRect, dx: number, dy: number, w: number, h: number): PickedRect {
  return { ...r, x: Math.max(0, Math.min(r.x + dx, w - r.w)), y: Math.max(0, Math.min(r.y + dy, h - r.h)) };
}
