import type { Point, Quad, Rect, RedEye } from '../lib/types';

export interface Margins { left: number; top: number; right: number; bottom: number }
export interface Dims { width: number; height: number }
export type ExtendPreset = 'pct10' | 'pct25' | 'square' | 'wide';

const ZERO: Margins = { left: 0, top: 0, right: 0, bottom: 0 };

/** Margins of an extend preset for a w×h image. Square and 16:9 grow the smaller side only, split evenly. */
export function extendPreset(kind: ExtendPreset, { width: w, height: h }: Dims): Margins {
  switch (kind) {
    case 'pct10':
    case 'pct25': {
      const k = kind === 'pct10' ? 0.1 : 0.25;
      const x = Math.round(w * k), y = Math.round(h * k);
      return { left: x, right: x, top: y, bottom: y };
    }
    case 'square': return toAspect(w, h, 1);
    case 'wide': return toAspect(w, h, 16 / 9);
  }
}

function toAspect(w: number, h: number, ratio: number): Margins {
  const targetW = Math.max(w, Math.ceil(h * ratio));
  const targetH = Math.max(h, Math.ceil(w / ratio));
  const dx = targetW - w, dy = targetH - h;
  if (dx === 0 && dy === 0) return { ...ZERO };
  return { left: Math.floor(dx / 2), right: dx - Math.floor(dx / 2), top: Math.floor(dy / 2), bottom: dy - Math.floor(dy / 2) };
}

/** Whole, non-negative margins, each at most twice the image side on its axis (engine limit). */
export function clampMargins(m: Margins, { width: w, height: h }: Dims): Margins {
  const c = (v: number, max: number) => Math.min(max, Math.max(0, Number.isFinite(v) ? Math.round(v) : 0));
  return { left: c(m.left, 2 * w), right: c(m.right, 2 * w), top: c(m.top, 2 * h), bottom: c(m.bottom, 2 * h) };
}

export const extendedSize = (m: Margins, d: Dims): Dims => ({ width: d.width + m.left + m.right, height: d.height + m.top + m.bottom });

/** The new canvas in document coordinates of the current image. */
export const extendedRect = (m: Margins, d: Dims): Rect => ({ x: -m.left, y: -m.top, ...extendedSize(m, d) });

/** Why the extend cannot be applied, or null. */
export function extendProblem(m: Margins, d: Dims, maxPixels: number | null): string | null {
  if (m.left + m.right + m.top + m.bottom === 0) return 'Enter a margin to add';
  const s = extendedSize(m, d);
  if (maxPixels !== null && s.width * s.height > maxPixels) return 'The new canvas would exceed the size limit';
  return null;
}

// ---------------------------------------------------------------- straighten

/** The image corners moved towards the center by `fraction` of each side. */
export function insetQuad({ width: w, height: h }: Dims, fraction = 0.05): Quad {
  const x = w * fraction, y = h * fraction;
  return [{ x, y }, { x: w - x, y }, { x: w - x, y: h - y }, { x, y: h - y }];
}

/** Orders four points as top-left, top-right, bottom-right, bottom-left. */
export function orderQuad(pts: [Point, Point, Point, Point]): Quad {
  const by = (key: (p: Point) => number, dir: 1 | -1) => pts.reduce((a, b) => (key(b) * dir > key(a) * dir ? b : a));
  const tl = by((p) => p.x + p.y, -1), br = by((p) => p.x + p.y, 1);
  const tr = by((p) => p.x - p.y, 1), bl = by((p) => p.x - p.y, -1);
  return [tl, tr, br, bl];
}

/** True when the quad is strictly convex (all turns the same way). */
export function isConvexQuad(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross === 0) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
}

export const clampPoint = (p: Point, { width, height }: Dims): Point => ({
  x: Math.min(width, Math.max(0, p.x)), y: Math.min(height, Math.max(0, p.y)),
});

/** Output size of a perspective correction (contract: sc-edit). */
export function perspectiveSize(q: Quad): Dims {
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  return { width: Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2]))), height: Math.round(Math.max(d(q[3], q[0]), d(q[2], q[1]))) };
}

// ---------------------------------------------------------------- red-eye

export const defaultEyeRadius = ({ width, height }: Dims) => Math.max(6, 0.015 * Math.min(width, height));

/** Index of the topmost circle containing p (with a screen-space tolerance), or -1. */
export function hitEye(eyes: RedEye[], p: Point, scale: number, tolerancePx = 4): number {
  for (let i = eyes.length - 1; i >= 0; i--) {
    if (Math.hypot(p.x - eyes[i].x, p.y - eyes[i].y) <= eyes[i].radius + tolerancePx / scale) return i;
  }
  return -1;
}

/** Circle from a drag: centered on the press point, radius = drag distance (at least 1 px). */
export const eyeFromDrag = (a: Point, b: Point): RedEye => ({ x: a.x, y: a.y, radius: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)) });
