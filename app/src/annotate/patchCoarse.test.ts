// Brute force: in a coarser copy of the picture, the burn covers every pixel that holds a part of a hidden pixel. The
// copies are modeled as the engine makes them, pixel by pixel, not by the scale the burn is given:
//   - a level of the pyramid (crates/sc-engine/src/pyramid.rs, `downsample`): each level is the one below halved to
//     ceil(w / 2), a pixel being the mean of the 2 x 2 (or what is left of them at an odd edge) below it;
//   - a reduced frame of an animation (crates/sc-engine/src/media.rs, `image::imageops::resize` with the triangle
//     filter): width and height rounded apart, a pixel reading the source pixels the filter gives a weight to
//     (image 0.25, imageops/sample.rs, `horizontal_sample` and `vertical_sample`).
// Every pixel of the copy starts as a mark; after the burn, a pixel that still is the mark and whose source pixels
// include a hidden one is a leak. There must be none. A pixel replaced without need is allowed, within a bound.
import { describe, expect, it } from 'vitest';
import type { Rect } from '../lib/types';
import { burnRedactions, hiddenArea, type Burn, type Pixels } from './patch';

/** For each pixel of a copy along one axis, the source pixels it is made of (x1 excluded). */
type Spans = [number, number][];
const MARK = 77;

/** The spans of the level `level` of a side of `n` px, built level by level as the pyramid is. */
function levelSpans(n: number, level: number): Spans {
  let spans: Spans = Array.from({ length: n }, (_, i) => [i, i + 1]);
  for (let l = 0; l < level; l++) {
    const next: Spans = [];
    for (let o = 0; o < Math.ceil(spans.length / 2); o++) next.push([spans[2 * o][0], spans[Math.min(2 * o + 2, spans.length) - 1][1]]);
    spans = next;
  }
  return spans;
}

/** The spans of a side of `n` px resized to `fn` with the triangle filter: the slice of source pixels the resize reads
 *  for each pixel (those at its two ends may weigh nothing: it is the larger set). */
function frameSpans(n: number, fn: number): Spans {
  const f = Math.fround, ratio = f(n / fn), sratio = ratio < 1 ? 1 : ratio, support = f(1 * sratio), spans: Spans = [];
  for (let o = 0; o < fn; o++) {
    const input = f(f(o + 0.5) * ratio);
    const left = Math.min(Math.max(Math.floor(f(input - support)), 0), n - 1);
    const right = Math.min(Math.max(Math.ceil(f(input + support)), left + 1), n);
    spans.push([left, right]);
  }
  return spans;
}

interface Copy { kind: 'level' | 'frame'; name: string; w: number; h: number; s: number; sy: number; xs: Spans; ys: Spans }
/** A level with the scale a magnifier's patch reads it with (annotate/PixelatePreview.tsx, `gather` of an `exact` job): its
 *  power of two, not its width over the picture's (129 / 1025 for the level 3 of a picture 1025 px wide). */
const levelOf = (w: number, h: number, level: number): Copy => {
  const xs = levelSpans(w, level), ys = levelSpans(h, level);
  return { kind: 'level', name: `${w} x ${h}, level ${level}`, w, h, s: 1 / 2 ** level, sy: 1 / 2 ** level, xs, ys };
};
/** A reduced frame with the scales a patch reads it with (`gatherFrame` of an `exact` job): each axis its own. */
const frameOf = (w: number, h: number, scale: number): Copy => {
  const fw = Math.max(1, Math.round(w * scale)), fh = Math.max(1, Math.round(h * scale));
  return { kind: 'frame', name: `${w} x ${h}, frames of ${fw} x ${fh}`, w, h, s: fw / w, sy: fh / h, xs: frameSpans(w, fw), ys: frameSpans(h, fh) };
};

const stats = { cases: 0, needed: 0, leaks: 0, extra: 0 };
/** Per kind of copy: how far from a pixel that had to be replaced the farthest one replaced without need is. */
const far: Record<string, number> = {};
let firstLeak = '';

/** The part of the copy around the pixels `need` (a set of `x + y * 4096`) is burned with `b`; counts the leaks. */
function check(c: Copy, b: Burn, need: Set<number>, what: string) {
  if (!need.size) return;
  let nx0 = Infinity, ny0 = Infinity, nx1 = -1, ny1 = -1;
  for (const k of need) { const x = k % 4096, y = (k - x) / 4096; nx0 = Math.min(nx0, x); nx1 = Math.max(nx1, x); ny0 = Math.min(ny0, y); ny1 = Math.max(ny1, y); }
  // a patch is a part of the copy: here the needed pixels and six more on every side
  const lx0 = Math.max(0, nx0 - 6), ly0 = Math.max(0, ny0 - 6), rw = Math.min(c.xs.length, nx1 + 7) - lx0, rh = Math.min(c.ys.length, ny1 + 7) - ly0;
  const p: Pixels = { px: new Uint8ClampedArray(rw * rh * 4).fill(MARK), rw, rh, lx0, ly0, s: c.s, sy: c.sy };
  burnRedactions(p, [b]);
  stats.cases++; stats.needed += need.size;
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const o = (y * rw + x) * 4, burned = !(p.px[o] === MARK && p.px[o + 1] === MARK && p.px[o + 2] === MARK && p.px[o + 3] === MARK);
    const needed = need.has(lx0 + x + (ly0 + y) * 4096);
    if (needed && !burned) { stats.leaks++; firstLeak ||= `${c.name}, ${what}: pixel (${lx0 + x}, ${ly0 + y}) of the copy`; }
    if (burned && !needed) {
      stats.extra++;
      // how far from a needed pixel (in pixels of the copy, the larger of the two axes)
      let d = 1;
      const near = (r: number) => { for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) if (need.has(lx0 + x + u + (ly0 + y + v) * 4096)) return true; return false; };
      while (d < 8 && !near(d)) d++;
      const k = `${c.kind}, ${what.split(' ')[0]}`; far[k] = Math.max(far[k] ?? 0, d);
    }
  }
}

const touching = (spans: Spans, a0: number, a1: number) => spans.flatMap(([x0, x1], i) => (x0 < a1 && x1 > a0 ? [i] : []));
/** A box: the pixels of the copy whose source pixels include one of the hidden ones. */
function box(c: Copy, bounds: Rect) {
  const a = hiddenArea(bounds)!, need = new Set<number>();
  for (const y of touching(c.ys, a.y0, a.y1)) for (const x of touching(c.xs, a.x0, a.x1)) need.add(x + y * 4096);
  check(c, { bounds, method: 'solid' }, need, `box ${JSON.stringify(bounds)}`);
}
/** An ellipse: hidden are the pixels whose center is in it (as the exporter decides). */
function ellipse(c: Copy, bounds: Rect) {
  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2, rx = bounds.width / 2, ry = bounds.height / 2;
  const a = hiddenArea(bounds)!, need = new Set<number>();
  const cols = new Map<number, number[]>(), rows = new Map<number, number[]>();
  for (let x = Math.max(0, a.x0); x < Math.min(c.w, a.x1); x++) cols.set(x, touching(c.xs, x, x + 1));
  for (let y = Math.max(0, a.y0); y < Math.min(c.h, a.y1); y++) rows.set(y, touching(c.ys, y, y + 1));
  for (const [y, js] of rows) for (const [x, is] of cols) {
    if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 > 1) continue;
    for (const j of js) for (const i of is) need.add(i + j * 4096);
  }
  check(c, { bounds, method: 'erase', round: true, fill: null }, need, `ellipse ${JSON.stringify(bounds)}`);
}

describe('a coarser copy of the picture, burned', () => {
  it('holds no part of a hidden box: levels 1 to 3 of pictures of odd sizes, every place of the box along both axes', () => {
    const before = { ...stats };
    for (const [w, h] of [[1025, 37], [1023, 41], [999, 35], [257, 33], [37, 1025], [41, 1023]]) for (const level of [1, 2, 3]) {
      const c = levelOf(w, h, level), along = w > h;
      for (let at = 0; at < (along ? w : h); at++) for (const size of [1, 2, 5, 33]) for (const off of [0, 0.4]) {
        const run = { at: at + off, size: size - 2 * off }, across = { at: 9.3, size: 11 };
        if (run.size <= 0) continue;
        box(c, along ? { x: run.at, y: across.at, width: run.size, height: across.size } : { x: across.at, y: run.at, width: across.size, height: run.size });
      }
    }
    // 1025 px wide, level 3 (129 px), a box whose first hidden column is 1015: it is in the pixel 126 of the level, which
    // the level's width over the picture's would place in the pixel 127
    const c = levelOf(1025, 37, 3);
    expect(c.xs.length).toBe(129);
    expect(c.xs[126]).toEqual([1008, 1016]);
    expect(Math.floor(1015 * (129 / 1025))).toBe(127);
    box(c, { x: 1015, y: 4, width: 8, height: 8 });
    expect(stats.cases - before.cases).toBeGreaterThan(20_000);
    expect(firstLeak).toBe('');
    expect(stats.leaks).toBe(0);
  }, 30_000); // brute force: over the default 5 s on a slow machine

  it('holds no part of a hidden box in a reduced frame, whose pixels read half a pixel past their own box', () => {
    const before = { ...stats };
    // tall, wide and nearly square pictures: the height is not rounded as the width is
    for (const [w, h] of [[1025, 211], [640, 333], [333, 640], [211, 1025]]) for (const scale of [0.9, 0.75, 0.5, 0.37, 0.25, 0.1]) {
      const c = frameOf(w, h, scale);
      for (const along of [true, false]) for (let at = 0; at < (along ? w : h); at++) for (const size of [1, 3, 21]) for (const off of [0, 0.4]) {
        const run = { at: at + off, size: size - 2 * off }, across = { at: 17.3, size: 9 };
        if (run.size <= 0) continue;
        box(c, along ? { x: run.at, y: across.at, width: run.size, height: across.size } : { x: across.at, y: run.at, width: across.size, height: run.size });
      }
    }
    // the pixel beside a box holds an eighth of its first hidden column: weight (1 - 0.75) / 2 of 1 for a half-size frame
    const half = frameOf(64, 64, 0.5);
    expect(half.xs[4]).toEqual([7, 11]); // the pixel 4 (source 8..10) also reads 7 and 10
    expect(stats.cases - before.cases).toBeGreaterThan(40_000);
    expect(firstLeak).toBe('');
    expect(stats.leaks).toBe(0);
  }, 30_000); // brute force: over the default 5 s on a slow machine

  it('holds no part of a hidden ellipse, however thin: levels and reduced frames', () => {
    const before = { ...stats };
    const copies = [...[1, 2, 3].flatMap((l) => [levelOf(1025, 301, l), levelOf(301, 1025, l)]), frameOf(1025, 301, 0.25), frameOf(301, 1025, 0.37), frameOf(640, 333, 0.6)];
    for (const c of copies) for (const [ew, eh] of [[158, 2], [40, 1], [9, 3], [3, 1.2], [61, 23], [2, 158], [1.2, 40]]) {
      for (let x = 60; x < 60 + 16; x += 1.75) for (let y = 70; y < 70 + 16; y += 1.25) ellipse(c, { x, y, width: ew, height: eh });
    }
    // the case of the review: 158 x 2 at a quarter of the size
    ellipse(levelOf(1025, 301, 2), { x: 101, y: 51, width: 158, height: 2 });
    expect(stats.cases - before.cases).toBeGreaterThan(5_000);
    expect(firstLeak).toBe('');
    expect(stats.leaks).toBe(0);
  });

  it('replaces little more than it must', () => {
    console.info(`coarser copies burned: ${stats.cases} cases, ${stats.needed} pixels that hold a hidden pixel, ${stats.leaks} of them left unburned; ${stats.extra} burned without need, the farthest from a needed one: ${JSON.stringify(far)}`);
    expect(stats.cases).toBeGreaterThan(60_000);
    // never farther than the pixel beside one that holds a hidden pixel (what a browser's smoothing may have read into)
    expect(far).toEqual({ 'level, box': 1, 'level, ellipse': 1, 'frame, box': 1, 'frame, ellipse': 1 });
  });
});
