// Straighten and perspective corrections of the crop tool (like a phone's photo editor): three sliders, previewed
// live as one projective transform of the picture, applied as a perspective edit, then a rotation, then the crop.
import { homographyMatrix } from '../annotate/transform';
import type { Point, Quad, Rect } from '../lib/types';

export type CorrectionKind = 'tilt' | 'vertical' | 'horizontal';
export interface Corrections { tilt: number; vertical: number; horizontal: number }
export const NO_CORRECTIONS: Corrections = { tilt: 0, vertical: 0, horizontal: 0 };
export const CORRECTION_LIMIT = 45;
/** At ±45 the narrow side of the picture is this share shorter (each end moves half of it). */
const KEYSTONE_MAX = 0.4;

export const hasPerspective = (c: Corrections) => c.vertical !== 0 || c.horizontal !== 0;
export const isIdentity = (c: Corrections) => c.tilt === 0 && !hasPerspective(c);

/**
 * The part of a `w` x `h` picture that becomes the whole picture: positive `vertical` widens the top (buildings
 * leaning back stand up), positive `horizontal` widens the right side. Corners: top-left, top-right, bottom-right,
 * bottom-left. Null without perspective.
 */
export function keystoneQuad(w: number, h: number, c: Corrections): Quad | null {
  if (!hasPerspective(c)) return null;
  const kv = (Math.abs(c.vertical) / CORRECTION_LIMIT) * KEYSTONE_MAX, kh = (Math.abs(c.horizontal) / CORRECTION_LIMIT) * KEYSTONE_MAX;
  const q: Quad = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const dx = (kv * w) / 2, dy = (kh * h) / 2;
  if (c.vertical > 0) { q[0].x += dx; q[1].x -= dx; } else if (c.vertical < 0) { q[3].x += dx; q[2].x -= dx; }
  if (c.horizontal > 0) { q[1].y += dy; q[2].y -= dy; } else if (c.horizontal < 0) { q[0].y += dy; q[3].y -= dy; }
  return q;
}

type M3 = number[]; // row-major 3 x 3
const mul = (a: M3, b: M3): M3 => {
  const o: M3 = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return o;
};

/** How the preview moves each point of the picture (document px): perspective, then the tilt about the centre. */
export function correctionMatrix(w: number, h: number, c: Corrections): M3 {
  let m: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const q = keystoneQuad(w, h, c);
  if (q) {
    const k = homographyMatrix(q, [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]);
    if (k) m = [k[0], k[1], k[2], k[3], k[4], k[5], k[6], k[7], 1];
  }
  if (c.tilt) {
    const t = (c.tilt * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t), cx = w / 2, cy = h / 2;
    m = mul([cs, -sn, cx - cs * cx + sn * cy, sn, cs, cy - sn * cx - cs * cy, 0, 0, 1], m);
  }
  return m;
}

/** `m` seen through a scale-and-shift (document px to CSS px: `s`, then `tx`, `ty`). */
export function throughView(m: M3, s: number, tx: number, ty: number): M3 {
  return mul(mul([s, 0, tx, 0, s, ty, 0, 0, 1], m), [1 / s, 0, -tx / s, 0, 1 / s, -ty / s, 0, 0, 1]);
}

/** A 3 x 3 projective matrix as a CSS transform (with `transform-origin: 0 0`). */
export const cssMatrix = (m: M3) => `matrix3d(${m[0]},${m[3]},0,${m[6]},${m[1]},${m[4]},0,${m[7]},0,0,1,0,${m[2]},${m[5]},0,${m[8]})`;

export const applyMatrix = (m: M3, p: Point): Point => {
  const z = m[6] * p.x + m[7] * p.y + m[8];
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / z, y: (m[3] * p.x + m[4] * p.y + m[5]) / z };
};

/** `r` as shares of `of` (to carry a crop across edits that resize the picture). */
export const shareOf = (r: Rect, of: Rect) => ({ x: (r.x - of.x) / of.width, y: (r.y - of.y) / of.height, w: r.width / of.width, h: r.height / of.height });
