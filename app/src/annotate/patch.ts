// The pixels a magnifier's bubble enlarges, with the redactions burned into them: once that is done no pixel a redaction
// hides is left, so nothing of a bubble can show one, however it is enlarged, smoothed or nested, on screen or in the
// SVG the web build exports. The exporter does the same in its own order (crates/sc-annotate, `render`: the image
// layers, then every redaction, then the rest). Pure.
import type { Rect } from '../lib/types';

/** Straight RGBA pixels of a part of the picture: pixel (0, 0) is the pixel (lx0, ly0) of a copy of the picture `s`
 * times its size (1: the picture itself; less: a coarser level of it). */
export interface Pixels { px: Uint8ClampedArray; rw: number; rh: number; lx0: number; ly0: number; s: number }
/** What a pixelate or "remove" redaction shows: `data` (dw x dh, straight RGBA) stretched over the box x, y, w, h
 * (document px). */
export interface Fill { data: Uint8ClampedArray; dw: number; dh: number; x: number; y: number; w: number; h: number }
/** A redaction to burn in. `fill`: what it shows (not for a solid block, which is black); without one the area is
 * emptied, so it shows nothing rather than the picture. `round`: only the ellipse inscribed in `bounds`. */
export interface Burn { bounds: Rect; method: 'solid' | 'pixelate' | 'erase'; round?: boolean; fill?: Fill | null }

/** The whole pixels a redaction with `bounds` hides (document px, x1 and y1 excluded), as the exporter snaps them:
 * outward, a negative size turned round. Null when it hides nothing (or is not made of numbers). */
export function hiddenArea(b: Rect): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
  const x0 = Math.floor(Math.min(b.x, b.x + b.width)), x1 = Math.ceil(Math.max(b.x, b.x + b.width));
  const y0 = Math.floor(Math.min(b.y, b.y + b.height)), y1 = Math.ceil(Math.max(b.y, b.y + b.height));
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

/**
 * Burns `burns` into `p`, in the exporter's order: pixelate and "remove" first (in list order), then the solid blocks,
 * which always win. Every pixel of `p` that holds a part of a hidden area is replaced; in a coarser copy that is also
 * the pixels the edge of the area runs through, since they mix a hidden pixel with its neighbour.
 */
export function burnRedactions(p: Pixels, burns: readonly Burn[]): void {
  for (const solid of [false, true]) for (const b of burns) if ((b.method === 'solid') === solid) burn(p, b);
}

function burn(p: Pixels, b: Burn): void {
  const a = hiddenArea(b.bounds);
  if (!a) return;
  const { s, px, rw } = p, f = b.method === 'solid' ? null : b.fill ?? null;
  const x0 = Math.max(0, Math.floor(a.x0 * s) - p.lx0), x1 = Math.min(rw, Math.ceil(a.x1 * s) - p.lx0);
  const y0 = Math.max(0, Math.floor(a.y0 * s) - p.ly0), y1 = Math.min(p.rh, Math.ceil(a.y1 * s) - p.ly0);
  // round: the pixels whose centre is in the ellipse (as the exporter); a pixel of a coarser copy the ellipse only
  // touches holds hidden pixels too, so there the ellipse is taken one such pixel larger
  const round = !!b.round && b.method !== 'solid', grow = s < 1 ? 1 / s : 0;
  const cx = b.bounds.x + b.bounds.width / 2, cy = b.bounds.y + b.bounds.height / 2;
  const rx = Math.abs(b.bounds.width) / 2 + grow, ry = Math.abs(b.bounds.height) / 2 + grow;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const dx = (p.lx0 + x + 0.5) / s, dy = (p.ly0 + y + 0.5) / s, o = (y * rw + x) * 4;
    if (round && ((dx - cx) / rx) ** 2 + ((dy - cy) / ry) ** 2 > 1) continue;
    if (b.method === 'solid') { px[o] = px[o + 1] = px[o + 2] = 0; px[o + 3] = 255; continue; }
    let at = f ? sample(f, dx, dy) : -1;
    // the rim of a round fill: its own pixels end where their centre leaves the ellipse, so the one just inside is taken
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
  const none = p.rw < 1 || p.rh < 1;
  const bx0 = Math.floor(r.x * p.s), by0 = Math.floor(r.y * p.s), bx1 = Math.ceil((r.x + r.width) * p.s), by1 = Math.ceil((r.y + r.height) * p.s);
  const lx0 = none ? bx0 : Math.min(p.lx0, bx0), ly0 = none ? by0 : Math.min(p.ly0, by0);
  const rw = (none ? bx1 : Math.max(p.lx0 + p.rw, bx1)) - lx0, rh = (none ? by1 : Math.max(p.ly0 + p.rh, by1)) - ly0;
  if (!none && rw === p.rw && rh === p.rh) return p;
  const px = new Uint8ClampedArray(Math.max(0, rw) * Math.max(0, rh) * 4);
  if (!none) for (let y = 0; y < p.rh; y++) px.set(p.px.subarray(y * p.rw * 4, (y + 1) * p.rw * 4), ((p.ly0 - ly0 + y) * rw + (p.lx0 - lx0)) * 4);
  return { px, rw: Math.max(0, rw), rh: Math.max(0, rh), lx0, ly0, s: p.s };
}
