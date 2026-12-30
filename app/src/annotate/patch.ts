// The pixels a magnifier enlarges, with the redactions burned into them: once that is done no pixel a redaction
// hides is left, so nothing of a magnifier can show one, however it is enlarged, smoothed or nested, on screen or in the
// SVG the web build exports. The exporter does the same in its own order (crates/sc-annotate, `render`: the image
// layers, then every redaction, then the rest). Pure.
import type { Rect } from '../lib/types';

/** Straight RGBA pixels of a part of the picture: pixel (0, 0) is the pixel (lx0, ly0) of a copy of the picture `s`
 * times its size (1: the picture itself; less: a coarser copy of it). `sy`: the same down the picture, where it is not
 * `s` (a reduced frame of an animation rounds its width and its height apart). The scale has to be the one the copy
 * was made with: pixel i of it is made of the picture px i / s to (i + 1) / s. */
export interface Pixels { px: Uint8ClampedArray; rw: number; rh: number; lx0: number; ly0: number; s: number; sy?: number }
/** What a pixelate, blur or "remove" redaction shows: `data` (dw x dh, straight RGBA) stretched over the box x, y, w, h
 * (document px). */
export interface Fill { data: Uint8ClampedArray; dw: number; dh: number; x: number; y: number; w: number; h: number }
/** A redaction to burn in. `fill`: what it shows (not for a solid block, which is black); without one the area is
 * emptied, so it shows nothing rather than the picture. `round`: only the ellipse inscribed in `bounds`. */
export interface Burn { bounds: Rect; method: 'solid' | 'pixelate' | 'blur' | 'erase'; round?: boolean; fill?: Fill | null }

/** The whole pixels a redaction with `bounds` hides (document px, x1 and y1 excluded), as the exporter snaps them:
 * outward, a negative size turned round. Null when it hides nothing (or is not made of numbers). */
export function hiddenArea(b: Rect): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
  const x0 = Math.floor(Math.min(b.x, b.x + b.width)), x1 = Math.ceil(Math.max(b.x, b.x + b.width));
  const y0 = Math.floor(Math.min(b.y, b.y + b.height)), y1 = Math.ceil(Math.max(b.y, b.y + b.height));
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

/**
 * Burns `burns` into `p`, in the exporter's order: pixelate, blur and "remove" first (in list order), then the solid blocks,
 * which always win. Every pixel of `p` that holds a part of a hidden area is replaced. In a coarser copy that is every
 * pixel that can hold one (`reach`): rather one too many than one too few.
 */
export function burnRedactions(p: Pixels, burns: readonly Burn[]): void {
  for (const solid of [false, true]) for (const b of burns) if ((b.method === 'solid') === solid) burn(p, b);
}

/**
 * The picture px (the last excluded) that the pixel `i` of a coarser copy can hold, along one axis: its own, and those
 * of the pixel before and after it, since what made the copy reads past a pixel's own box (the triangle filter of a
 * reduced frame by half a pixel, a browser's smoothing of an image layer by up to one).
 */
const reach = (i: number, s: number): [number, number] => [(i - 1) / s, (i + 2) / s];
/** The pixels of a coarser copy (the last excluded) that can hold a part of the picture px a0..a1: those `reach` gives. */
const reached = (a0: number, a1: number, s: number): [number, number] => [Math.floor(a0 * s) - 1, Math.ceil(a1 * s) + 1];
/** Of the picture px that touch lo..hi, the center of the one whose center is nearest to `c`. */
const nearest = (c: number, lo: number, hi: number) => Math.min(Math.max(Math.round(c - 0.5), Math.floor(lo)), Math.ceil(hi) - 1) + 0.5;

function burn(p: Pixels, b: Burn): void {
  const a = hiddenArea(b.bounds);
  if (!a) return;
  const { s: sx, px, rw } = p, sy = p.sy ?? sx, f = b.method === 'solid' ? null : b.fill ?? null, coarse = sx < 1 || sy < 1;
  const [cx0, cx1] = coarse ? reached(a.x0, a.x1, sx) : [a.x0, a.x1], [cy0, cy1] = coarse ? reached(a.y0, a.y1, sy) : [a.y0, a.y1];
  const x0 = Math.max(0, cx0 - p.lx0), x1 = Math.min(rw, cx1 - p.lx0);
  const y0 = Math.max(0, cy0 - p.ly0), y1 = Math.min(p.rh, cy1 - p.ly0);
  // round: the pixels whose center is in the ellipse (as the exporter). A pixel of a coarser copy can hold many: it is
  // replaced when one of them is hidden, that is when the one whose center is nearest to the ellipse's is
  const round = !!b.round && b.method !== 'solid';
  const cx = b.bounds.x + b.bounds.width / 2, cy = b.bounds.y + b.bounds.height / 2;
  const rx = Math.abs(b.bounds.width) / 2, ry = Math.abs(b.bounds.height) / 2;
  const off = (x: number, y: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const o = (y * rw + x) * 4;
    let dx = (p.lx0 + x + 0.5) / sx, dy = (p.ly0 + y + 0.5) / sy;
    if (round && !coarse && off(dx, dy) > 1) continue;
    if (round && coarse) {
      const [hx0, hx1] = reach(p.lx0 + x, sx), [hy0, hy1] = reach(p.ly0 + y, sy);
      if (off(nearest(cx, hx0, hx1), nearest(cy, hy0, hy1)) > 1) continue;
    }
    if (b.method === 'solid') { px[o] = px[o + 1] = px[o + 2] = 0; px[o + 3] = 255; continue; }
    // what the area shows there; a pixel of a coarser copy that only reaches into the area shows what its edge does
    if (coarse && !round) { dx = Math.min(Math.max(dx, a.x0 + 0.5), a.x1 - 0.5); dy = Math.min(Math.max(dy, a.y0 + 0.5), a.y1 - 0.5); }
    if (coarse && round) { const q = off(dx, dy); if (q > 1) { const t = 1 / Math.sqrt(q); dx = cx + (dx - cx) * t; dy = cy + (dy - cy) * t; } }
    let at = f ? sample(f, dx, dy) : -1;
    // the rim of a round fill: its own pixels end where their center leaves the ellipse, so the one just inside is taken
    if (f && round) {
      const step = Math.max(f.w / f.dw, f.h / f.dh), far = Math.hypot(dx - cx, dy - cy);
      for (let k = 1; k <= 2 && far > 0 && (at < 0 || f.data[at + 3] === 0); k++) {
        const t = Math.max(0, 1 - (k * step) / far);
        at = sample(f, cx + (dx - cx) * t, cy + (dy - cy) * t);
      }
    }
    if (at < 0 || !f) px[o] = px[o + 1] = px[o + 2] = px[o + 3] = 0;
    else { px[o] = f.data[at]; px[o + 1] = f.data[at + 1]; px[o + 2] = f.data[at + 2]; px[o + 3] = f.data[at + 3]; }
  }
}

/** Where the pixel of `f` that covers the document point (x, y) starts in its data; -1 outside it. */
function sample(f: Fill, x: number, y: number): number {
  if (!(f.w > 0 && f.h > 0)) return -1;
  const u = Math.floor(((x - f.x) / f.w) * f.dw), v = Math.floor(((y - f.y) / f.h) * f.dh);
  return u < 0 || v < 0 || u >= f.dw || v >= f.dh ? -1 : (v * f.dw + u) * 4;
}

/**
 * `p` on a larger, empty copy that also covers the document box `r`: room for what lies past the picture (an image
 * layer that reaches over its edge). The same pixels when `p` covers `r` already.
 */
export function spread(p: Pixels, r: Rect): Pixels {
  const none = p.rw < 1 || p.rh < 1, sy = p.sy ?? p.s;
  const bx0 = Math.floor(r.x * p.s), by0 = Math.floor(r.y * sy), bx1 = Math.ceil((r.x + r.width) * p.s), by1 = Math.ceil((r.y + r.height) * sy);
  const lx0 = none ? bx0 : Math.min(p.lx0, bx0), ly0 = none ? by0 : Math.min(p.ly0, by0);
  const rw = (none ? bx1 : Math.max(p.lx0 + p.rw, bx1)) - lx0, rh = (none ? by1 : Math.max(p.ly0 + p.rh, by1)) - ly0;
  if (!none && rw === p.rw && rh === p.rh) return p;
  const px = new Uint8ClampedArray(Math.max(0, rw) * Math.max(0, rh) * 4);
  if (!none) for (let y = 0; y < p.rh; y++) px.set(p.px.subarray(y * p.rw * 4, (y + 1) * p.rw * 4), ((p.ly0 - ly0 + y) * rw + (p.lx0 - lx0)) * 4);
  return { px, rw: Math.max(0, rw), rh: Math.max(0, rh), lx0, ly0, s: p.s, sy };
}
