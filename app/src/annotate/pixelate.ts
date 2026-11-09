import type { LevelInfo, Rect } from '../lib/types';

/**
 * Block size from the normalized, UNCLIPPED bounds (matches the Rust exporter): it follows the SMALLER side, so a thin
 * strip over a line of text still gets several rows of squares.
 */
export const blockSizeFor = (w: number, h: number) => Math.max(4, Math.ceil(Math.min(Math.abs(w), Math.abs(h)) / 6));

/** Pyramid level whose pixels are about 1/3 of a block or smaller, with a cap on the tile count. */
export function pickLevel(levels: LevelInfo[], docW: number, tile: number, region: Rect, block: number, maxTiles = 12): number {
  let L = 0;
  while (L < levels.length - 1 && docW / levels[L + 1].width <= block / 3) L++;
  const tiles = (l: number) => {
    const s = levels[l].width / docW;
    return (Math.floor((region.x + region.width) * s / tile) - Math.floor(region.x * s / tile) + 1) *
      (Math.floor((region.y + region.height) * s / tile) - Math.floor(region.y * s / tile) + 1);
  };
  while (L < levels.length - 1 && tiles(L) > maxTiles) L++;
  return L;
}

/**
 * Average RGBA blocks. `src` is a w x h straight-alpha raster whose pixel (0,0) is at level coordinate
 * (ox, oy); `scale` converts document px to level px. Block (i,j) covers document rect
 * (origin + (i*block, j*block)) sized `block`, clipped to `region`.
 */
export function blockAverages(src: Uint8ClampedArray, w: number, h: number, ox: number, oy: number, scale: number,
  region: Rect, block: number): { bw: number; bh: number; data: Uint8ClampedArray } {
  const bw = Math.max(1, Math.ceil(region.width / block)), bh = Math.max(1, Math.ceil(region.height / block));
  const out = new Uint8ClampedArray(bw * bh * 4);
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
    const x0 = Math.floor((region.x + i * block) * scale) - ox, x1 = Math.ceil((region.x + Math.min(region.width, (i + 1) * block)) * scale) - ox;
    const y0 = Math.floor((region.y + j * block) * scale) - oy, y1 = Math.ceil((region.y + Math.min(region.height, (j + 1) * block)) * scale) - oy;
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = Math.max(0, y0); y < Math.min(h, Math.max(y1, y0 + 1)); y++) for (let x = Math.max(0, x0); x < Math.min(w, Math.max(x1, x0 + 1)); x++) {
      const k = (y * w + x) * 4; r += src[k]; g += src[k + 1]; b += src[k + 2]; a += src[k + 3]; n++;
    }
    const o = (j * bw + i) * 4;
    if (n) { out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n; }
  }
  return { bw, bh, data: out };
}

type Px = [number, number, number, number];
/** One side of the frame around an erased area, lightly smoothed (mirrors `erase_side`). */
function smoothSide(raw: Px[]): Px[] {
  const n = raw.length, r = Math.max(1, Math.floor(n / 12));
  return raw.map((_, i) => {
    const a = Math.max(0, i - r), b = Math.min(n, i + r + 1), acc: Px = [0, 0, 0, 0];
    for (let j = a; j < b; j++) for (let k = 0; k < 4; k++) acc[k] += raw[j][k];
    return acc.map((v) => v / (b - a)) as Px;
  });
}

/**
 * "Remove": fills a w x h area with a Coons patch of the colours just outside it (mirrors `erase_fill` in vw-annotate).
 * `at(x, y)` reads a pixel around the area (x in -1..w, y in -1..h); a side is passed as false when it lies outside the
 * image, and is then interpolated from its corners so the hidden pixels are never used. Returns RGBA w x h.
 */
export function eraseFill(w: number, h: number, at: (x: number, y: number) => Px, sides: { top: boolean; bottom: boolean; left: boolean; right: boolean }): Uint8ClampedArray {
  const row = (y: number) => smoothSide(Array.from({ length: w }, (_, i) => at(i, y)));
  const col = (x: number) => smoothSide(Array.from({ length: h }, (_, j) => at(x, j)));
  let top = sides.top ? row(-1) : null, bottom = sides.bottom ? row(h) : null;
  let left = sides.left ? col(-1) : null, right = sides.right ? col(w) : null;
  const avg = (vs: (Px | undefined)[]): Px | null => {
    const got = vs.filter((v): v is Px => !!v);
    if (!got.length) return null;
    const a: Px = [0, 0, 0, 0];
    for (const g of got) for (let k = 0; k < 4; k++) a[k] += g[k];
    return a.map((v) => v / got.length) as Px;
  };
  const first = (s: Px[] | null) => s?.[0], last = (s: Px[] | null) => s?.[s.length - 1];
  const mean = avg([first(top), last(top), first(bottom), last(bottom), first(left), last(left), first(right), last(right)]) ?? [128, 128, 128, 255];
  const tl = avg([first(top), first(left)]) ?? mean, tr = avg([last(top), first(right)]) ?? mean;
  const bl = avg([first(bottom), last(left)]) ?? mean, br = avg([last(bottom), last(right)]) ?? mean;
  const lerp = (a: Px, b: Px, t: number) => a.map((v, k) => v + (b[k] - v) * t) as Px;
  const fill = (a: Px, b: Px, n: number) => Array.from({ length: n }, (_, i) => lerp(a, b, (i + 0.5) / n));
  top ??= fill(tl, tr, w); bottom ??= fill(bl, br, w); left ??= fill(tl, bl, h); right ??= fill(tr, br, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) {
    const v = (j + 0.5) / h;
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w, o = (j * w + i) * 4;
      for (let k = 0; k < 4; k++) {
        out[o + k] = (1 - v) * top[i][k] + v * bottom[i][k] + (1 - u) * left[j][k] + u * right[j][k]
          - ((1 - u) * (1 - v) * tl[k] + u * (1 - v) * tr[k] + (1 - u) * v * bl[k] + u * v * br[k]);
      }
    }
  }
  return out;
}
