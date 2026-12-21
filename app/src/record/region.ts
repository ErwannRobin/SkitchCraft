// Geometry of the area on a region overlay.
import type { PickedRect } from '../lib/types';

/** `r` moved by (`dx`, `dy`), kept on an overlay of `w` x `h`; its size does not change. */
export function moveInside(r: PickedRect, dx: number, dy: number, w: number, h: number): PickedRect {
  return { ...r, x: Math.max(0, Math.min(r.x + dx, w - r.w)), y: Math.max(0, Math.min(r.y + dy, h - r.h)) };
}
