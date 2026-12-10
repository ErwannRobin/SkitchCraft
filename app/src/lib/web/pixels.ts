// Pixel work for the browser (the online demo), on plain RGBA buffers so it runs (and is tested) without a canvas.
// It follows the desktop engine (crates/sc-edit, sc-engine) where the browser has no equivalent.
import type { ColourScope, Point, Quad, Rect, RedEye } from '../types';
import { homographyMatrix } from '../../annotate/transform';

/** Straight-alpha RGBA pixels, row by row (the layout of ImageData). */
export interface Raster { data: Uint8ClampedArray; width: number; height: number }

export const raster = (width: number, height: number): Raster => ({ data: new Uint8ClampedArray(width * height * 4), width, height });

const distance = (d: Uint8ClampedArray, i: number, c: readonly number[]) =>
  Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);

/** Pixels whose colour `matches`, connected (4 neighbours) to one of `seeds`: 1 in the mask. */
function floodFill(r: Raster, seeds: [number, number][], matches: (i: number) => boolean): { mask: Uint8Array; filled: number } {
  const { width: w, height: h } = r;
  const mask = new Uint8Array(w * h);
  const stack = [...seeds];
  let filled = 0;
  while (stack.length) {
    const [x, y] = stack.pop()!;
    const row = y * w;
    if (mask[row + x] || !matches(row + x)) continue;
    let left = x, right = x;
    while (left > 0 && !mask[row + left - 1] && matches(row + left - 1)) left--;
    while (right + 1 < w && !mask[row + right + 1] && matches(row + right + 1)) right++;
    for (let xx = left; xx <= right; xx++) {
      mask[row + xx] = 1; filled++;
      if (y > 0 && !mask[row - w + xx]) stack.push([xx, y - 1]);
      if (y + 1 < h && !mask[row + w + xx]) stack.push([xx, y + 1]);
    }
  }
  return { mask, filled };
}

// ---------------------------------------------------------------- make a colour transparent (sc-edit transparent.rs)

const FULL_TOLERANCE = 255, SOFT_SHARE = 0.5, MAX_SOFT = 24;

/** The colour under `point` becomes transparent (everywhere, or in the area it fills); pixels just past the tolerance fade. */
export function makeTransparent(r: Raster, point: Point, tolerance: number, scope: ColourScope): string[] {
  const { width: w, height: h, data: d } = r;
  const x = Math.floor(point.x), y = Math.floor(point.y);
  if (!(x >= 0 && y >= 0 && x < w && y < h)) throw { code: 'invalid', message: 'the point is outside the picture' };
  const s = (y * w + x) * 4;
  if (d[s + 3] === 0) return ['That spot is already transparent.'];
  const colour = [d[s], d[s + 1], d[s + 2]];
  const limit = Math.min(100, Math.max(0, tolerance)) / 100 * FULL_TOLERANCE;
  const soft = Math.min(limit * SOFT_SHARE, MAX_SOFT);
  const keep = (dist: number) => (dist <= limit ? 0 : soft <= 0 || dist >= limit + soft ? 1 : (dist - limit) / soft);
  if (scope === 'all') {
    for (let i = 0; i < d.length; i += 4) {
      const k = keep(distance(d, i, colour));
      if (k < 1) d[i + 3] = Math.round(d[i + 3] * k);
    }
    return [];
  }
  const { mask } = floodFill(r, [[x, y]], (i) => d[i * 4 + 3] > 0 && distance(d, i * 4, colour) <= limit);
  const touches = (px: number, py: number) => {
    for (let yy = Math.max(0, py - 1); yy <= Math.min(h - 1, py + 1); yy++) {
      for (let xx = Math.max(0, px - 1); xx <= Math.min(w - 1, px + 1); xx++) if (mask[yy * w + xx]) return true;
    }
    return false;
  };
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      if (mask[i]) d[i * 4 + 3] = 0;
      else if (soft > 0 && touches(px, py)) d[i * 4 + 3] = Math.round(d[i * 4 + 3] * keep(distance(d, i * 4, colour)));
    }
  }
  return [];
}

// ---------------------------------------------------------------- remove a plain background (sc-edit background.rs, flat)

const MIN_TOLERANCE = 16, MAX_TOLERANCE = 64, UNIFORM_SPREAD = 24;

/** Clears the plain background reached from the border (its median colour), with a soft edge. */
export function removeFlatBackground(r: Raster): string[] {
  const { width: w, height: h, data: d } = r;
  const border: [number, number][] = [];
  for (let x = 0; x < w; x++) { border.push([x, 0]); if (h > 1) border.push([x, h - 1]); }
  for (let y = 1; y < h - 1; y++) { border.push([0, y]); if (w > 1) border.push([w - 1, y]); }
  const colours = border.map(([x, y]) => (y * w + x) * 4);
  const median = (c: number) => { const v = colours.map((i) => d[i + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const bgc = [median(0), median(1), median(2)];
  const dev = colours.map((i) => distance(d, i, bgc)).sort((a, b) => a - b);
  const spread = dev[Math.floor(dev.length * 9 / 10)] ?? 0;
  const tolerance = Math.min(MAX_TOLERANCE, Math.max(MIN_TOLERANCE, spread * 1.5 + 12));
  const { mask, filled } = floodFill(r, border, (i) => distance(d, i * 4, bgc) <= tolerance);
  if (filled > 0) feather(mask, r);
  const notes = [`Background removed by border flood fill (flat), colour rgb(${bgc[0]}, ${bgc[1]}, ${bgc[2]}), tolerance ${Math.round(tolerance)}.`];
  if (spread > UNIFORM_SPREAD) notes.push('Caveat: the border is not uniform; the result may be rough.');
  const removed = filled / (w * h);
  if (removed < 0.01) notes.push('Caveat: almost nothing was removed; the background may not be plain.');
  else if (removed > 0.98) notes.push('Caveat: almost everything was removed; the subject may match the background.');
  return notes;
}

/** Alpha from the background mask, blurred (binomial 1 4 6 4 1) so the edge is about 1.5 px soft. */
function feather(mask: Uint8Array, r: Raster) {
  const { width: w, height: h, data: d } = r;
  const k = [1, 4, 6, 4, 1];
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let j = -2; j <= 2; j++) { const xx = x + j; if (xx >= 0 && xx < w) { s += k[j + 2] * mask[y * w + xx]; n += k[j + 2]; } }
      tmp[y * w + x] = s / n;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let j = -2; j <= 2; j++) { const yy = y + j; if (yy >= 0 && yy < h) { s += k[j + 2] * tmp[yy * w + x]; n += k[j + 2]; } }
      const bg = mask[y * w + x] ? 1 : s / n;
      if (bg > 0) d[(y * w + x) * 4 + 3] = Math.round(d[(y * w + x) * 4 + 3] * (1 - bg));
    }
  }
}

// ---------------------------------------------------------------- red eye

/** Takes the red out of strongly red pixels inside each circle; resolves to the number of eyes that had some. */
export function fixRedEyes(r: Raster, eyes: RedEye[]): number {
  const { width: w, height: h, data: d } = r;
  let fixed = 0;
  for (const e of eyes) {
    let changed = false;
    for (let y = Math.max(0, Math.floor(e.y - e.radius)); y <= Math.min(h - 1, Math.ceil(e.y + e.radius)); y++) {
      for (let x = Math.max(0, Math.floor(e.x - e.radius)); x <= Math.min(w - 1, Math.ceil(e.x + e.radius)); x++) {
        if ((x + 0.5 - e.x) ** 2 + (y + 0.5 - e.y) ** 2 > e.radius ** 2) continue;
        const i = (y * w + x) * 4, red = d[i], gb = (d[i + 1] + d[i + 2]) / 2;
        if (red > 60 && red > gb * 1.5) { d[i] = Math.round(gb); changed = true; }
      }
    }
    if (changed) fixed++;
  }
  return fixed;
}

// ---------------------------------------------------------------- perspective

/** The `quad` of `src` straightened into a `width` x `height` picture (bilinear). */
export function warpPerspective(src: Raster, quad: Quad, width: number, height: number): Raster {
  const out = raster(width, height);
  const m = homographyMatrix([{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }], quad);
  if (!m) throw { code: 'invalid', message: 'The corners must form a convex quadrilateral' };
  const { width: sw, height: sh, data: s } = src;
  const o = out.data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u0 = x + 0.5, v0 = y + 0.5, q = m[6] * u0 + m[7] * v0 + 1;
      const sx = (m[0] * u0 + m[1] * v0 + m[2]) / q - 0.5, sy = (m[3] * u0 + m[4] * v0 + m[5]) / q - 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      const at = (xx: number, yy: number) => (Math.min(sh - 1, Math.max(0, yy)) * sw + Math.min(sw - 1, Math.max(0, xx))) * 4;
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), e = at(x0 + 1, y0 + 1), t = (y * width + x) * 4;
      for (let k = 0; k < 4; k++) {
        o[t + k] = (s[a + k] * (1 - fx) + s[b + k] * fx) * (1 - fy) + (s[c + k] * (1 - fx) + s[e + k] * fx) * fy;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- crop to content

/** The box around what differs from the plain background (transparency, or the colour the corners share); null when
 *  there is no such background, or nothing else. */
export function contentBounds(r: Raster): Rect | null {
  const { width: w, height: h, data: d } = r;
  const corners = [0, w - 1, (h - 1) * w, (h - 1) * w + w - 1].map((i) => i * 4);
  const transparent = corners.some((i) => d[i + 3] === 0);
  const ref = [d[corners[0]], d[corners[0] + 1], d[corners[0] + 2], d[corners[0] + 3]];
  if (!transparent && corners.some((i) => distance(d, i, ref) > 24 || Math.abs(d[i + 3] - ref[3]) > 24)) return null;
  const differs = transparent
    ? (i: number) => d[i + 3] > 8
    : (i: number) => distance(d, i, ref) > 24 || Math.abs(d[i + 3] - ref[3]) > 24;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!differs((y * w + x) * 4)) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0 || (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1)) return null;
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

// ---------------------------------------------------------------- file formats the browser cannot write itself

/** Alpha flattened onto white (JPEG and BMP have no transparency, as in the desktop app). */
const onWhite = (c: number, a: number) => Math.round(c * a / 255 + 255 * (1 - a / 255));

/** A 24-bit BMP, bottom-up, alpha flattened onto white. */
export function encodeBmp(r: Raster): Uint8Array {
  const { width: w, height: h, data: d } = r;
  const row = Math.ceil(w * 3 / 4) * 4;
  const out = new Uint8Array(54 + row * h);
  const v = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d;
  v.setUint32(2, out.length, true); v.setUint32(10, 54, true);
  v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true);
  v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true);
  v.setInt32(38, 2835, true); v.setInt32(42, 2835, true); // 72 dpi
  for (let y = 0; y < h; y++) {
    const o = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, a = d[i + 3];
      out[o + x * 3] = onWhite(d[i + 2], a); out[o + x * 3 + 1] = onWhite(d[i + 1], a); out[o + x * 3 + 2] = onWhite(d[i], a);
    }
  }
  return out;
}

/** An uncompressed RGBA TIFF (little-endian, one strip, unassociated alpha). */
export function encodeTiff(r: Raster): Uint8Array {
  const { width: w, height: h, data: d } = r;
  const tags: [number, number, number, number][] = [ // tag, type (3 short, 4 long), count, value
    [256, 4, 1, w], [257, 4, 1, h], [258, 3, 4, 0], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, 0], [277, 3, 1, 4],
    [278, 4, 1, h], [279, 4, 1, w * h * 4], [284, 3, 1, 1], [338, 3, 1, 2],
  ];
  const ifd = 8, ifdSize = 2 + tags.length * 12 + 4, bits = ifd + ifdSize, pixels = bits + 8;
  const out = new Uint8Array(pixels + w * h * 4);
  const v = new DataView(out.buffer);
  out[0] = 0x49; out[1] = 0x49; v.setUint16(2, 42, true); v.setUint32(4, ifd, true);
  v.setUint16(ifd, tags.length, true);
  tags.forEach(([tag, type, count, value], k) => {
    const at = ifd + 2 + k * 12;
    if (tag === 258) value = bits;
    if (tag === 273) value = pixels;
    v.setUint16(at, tag, true); v.setUint16(at + 2, type, true); v.setUint32(at + 4, count, true);
    if (type === 3 && count === 1) v.setUint16(at + 8, value, true); else v.setUint32(at + 8, value, true);
  });
  for (let k = 0; k < 4; k++) v.setUint16(bits + k * 2, 8, true);
  out.set(d, pixels);
  return out;
}
