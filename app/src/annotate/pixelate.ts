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

/** The four blocks (of `count`) a blur mixes at `u` (in blocks, from the start of the area) and their weights: a cubic
 *  B-spline over the centers of the blocks (mirrors `spline_weights` in sc-annotate). */
function splineWeights(u: number, count: number): [number, number][] {
  const v = u - 0.5, first = Math.floor(v), t = v - first;
  return [(1 - t) ** 3, 3 * t ** 3 - 6 * t * t + 4, -3 * t ** 3 + 3 * t * t + 3 * t + 1, t ** 3]
    .map((w, k) => [Math.min(Math.max(first - 1 + k, 0), count - 1), w / 6]);
}

/** Blur: the block averages blended smoothly into each other, `sub` x `sub` pixels for each block. It holds nothing more than the blocks do. */
export function blurBlocks({ bw, bh, data }: { bw: number; bh: number; data: Uint8ClampedArray }, sub: number): { w: number; h: number; data: Uint8ClampedArray } {
  const w = bw * sub, h = bh * sub, out = new Uint8ClampedArray(w * h * 4);
  const across = Array.from({ length: w }, (_, x) => splineWeights((x + 0.5) / sub, bw)), down = Array.from({ length: h }, (_, y) => splineWeights((y + 0.5) / sub, bh));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    for (let k = 0; k < 4; k++) {
      let v = 0;
      for (const [j, wy] of down[y]) for (const [i, wx] of across[x]) v += data[(j * bw + i) * 4 + k] * wx * wy;
      out[o + k] = v;
    }
  }
  return { w, h, data: out };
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

/** Depth (px) over which a removed area goes from the exact pixels around it to its smooth blend. */
export const featherOf = (w: number, h: number) => Math.max(1.5, 0.15 * Math.min(w, h));
const mix = (a: Px, b: Px, t: number) => a.map((v, k) => v + (b[k] - v) * t) as Px;

/**
 * "Remove": fills a w x h area with a Coons patch of the colors just outside it (mirrors `erase_fill` in sc-annotate).
 * The sides are smoothed for the inside, but near each side the fill uses the exact pixels next to it, so the area has no
 * visible edge. `at(x, y)` reads a pixel around the area (x in -1..w, y in -1..h); a side is passed as false when it lies
 * outside the image, and is then interpolated from its corners so the hidden pixels are never used. Returns RGBA w x h.
 */
export function eraseFill(w: number, h: number, at: (x: number, y: number) => Px, sides: { top: boolean; bottom: boolean; left: boolean; right: boolean }): Uint8ClampedArray {
  const rawRow = (y: number) => Array.from({ length: w }, (_, i) => at(i, y));
  const rawCol = (x: number) => Array.from({ length: h }, (_, j) => at(x, j));
  const raw = { top: sides.top ? rawRow(-1) : null, bottom: sides.bottom ? rawRow(h) : null, left: sides.left ? rawCol(-1) : null, right: sides.right ? rawCol(w) : null };
  const smooth = { top: raw.top && smoothSide(raw.top), bottom: raw.bottom && smoothSide(raw.bottom), left: raw.left && smoothSide(raw.left), right: raw.right && smoothSide(raw.right) };
  const sharp = coonsPatch(w, h, raw), soft = coonsPatch(w, h, smooth), feather = featherOf(w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = Math.min(i + 0.5, w - i - 0.5, j + 0.5, h - j - 0.5), f = Math.max(0, 1 - d / feather), o = (j * w + i) * 4;
    for (let k = 0; k < 4; k++) out[o + k] = soft[o + k] + (sharp[o + k] - soft[o + k]) * f;
  }
  return out;
}

/** Coons patch of four sides (a missing side is interpolated from its corners), as floats. */
function coonsPatch(w: number, h: number, sides: { top: Px[] | null; bottom: Px[] | null; left: Px[] | null; right: Px[] | null }): Float32Array {
  let { top, bottom, left, right } = sides;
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
  const fill = (a: Px, b: Px, n: number) => Array.from({ length: n }, (_, i) => mix(a, b, (i + 0.5) / n));
  top ??= fill(tl, tr, w); bottom ??= fill(bl, br, w); left ??= fill(tl, bl, h); right ??= fill(tr, br, h);
  const out = new Float32Array(w * h * 4);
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

/**
 * "Remove", round: fills the ellipse (center cx, cy, radii rx, ry, in the pixels of the w x h box; a pixel belongs to it
 * when its center does) with a gradient from the pixels just outside its edge to their mean at the center (mirrors
 * `erase_fill_round` in sc-annotate). As for the rectangle, the edge itself takes the exact pixels around it.
 * `at(x, y)` reads a pixel (any x, y of the box grown by one), or null where it lies outside the image. Pixels outside the
 * ellipse stay transparent. Returns RGBA w x h.
 */
export function eraseFillRound(w: number, h: number, cx: number, cy: number, rx: number, ry: number, at: (x: number, y: number) => Px | null): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  if (!(rx > 0 && ry > 0)) return out;
  const n = Math.min(4096, Math.max(16, Math.ceil(2 * Math.PI * Math.max(rx, ry))));
  const got = Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n;
    return at(Math.floor(cx + (rx + 1) * Math.cos(a)), Math.floor(cy + (ry + 1) * Math.sin(a)));
  });
  const raw = ringFill(got);
  const r = Math.max(1, Math.floor(n / 24));
  const smooth = raw.map((_, i) => {
    const acc: Px = [0, 0, 0, 0];
    for (let d = -r; d <= r; d++) { const p = raw[(i + d + n) % n]; for (let k = 0; k < 4; k++) acc[k] += p[k]; }
    return acc.map((v) => v / (2 * r + 1)) as Px;
  });
  const center = raw.reduce((a, p) => a.map((v, k) => v + p[k] / n) as Px, [0, 0, 0, 0] as Px);
  const feather = featherOf(2 * rx, 2 * ry), rmin = Math.min(rx, ry);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (i + 0.5 - cx) / rx, dy = (j + 0.5 - cy) / ry, rho = Math.hypot(dx, dy);
    if (rho > 1) continue;
    let t = (Math.atan2(dy, dx) / (2 * Math.PI)) * n; if (t < 0) t += n;
    const k0 = Math.floor(t) % n, k1 = (k0 + 1) % n, fr = t - Math.floor(t);
    const f = Math.max(0, 1 - ((1 - rho) * rmin) / feather);
    const edge = mix(mix(smooth[k0], smooth[k1], fr), mix(raw[k0], raw[k1], fr), f);
    const v = mix(center, edge, rho), o = (j * w + i) * 4;
    for (let k = 0; k < 4; k++) out[o + k] = v[k];
  }
  return out;
}

/** Samples around a ring: those outside the image (null) take the colors of the nearest ones each side. */
function ringFill(got: (Px | null)[]): Px[] {
  const n = got.length, known = got.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  if (!known.length) return got.map(() => [128, 128, 128, 255] as Px);
  return got.map((p, i) => {
    if (p) return p;
    let a = i, b = i;
    while (!got[(a + n) % n]) a--;
    while (!got[b % n]) b++;
    return mix(got[(a + n) % n]!, got[b % n]!, (i - a) / (b - a));
  });
}
