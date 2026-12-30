import { describe, expect, it } from 'vitest';
import { blockAverages, blockSizeFor, blurBlocks, eraseFill, eraseFillRound, pickLevel } from './pixelate';

describe('pixelate', () => {
  it('block size', () => {
    expect(blockSizeFor(50, 50)).toBe(9);
    expect(blockSizeFor(800, 100)).toBe(17);
    expect(blockSizeFor(-800, 100)).toBe(17);
    expect(blockSizeFor(10000, 10)).toBe(4);
  });
  it('averages blocks', () => {
    // 4x2 raster, block 2 at scale 1: left block 0, right block 200
    const src = new Uint8ClampedArray(4 * 2 * 4);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) { const k = (y * 4 + x) * 4; const v = x < 2 ? 0 : 200; src.set([v, v, v, 255], k); }
    const r = blockAverages(src, 4, 2, 0, 0, 1, { x: 0, y: 0, width: 4, height: 2 }, 2);
    expect([r.bw, r.bh]).toEqual([2, 1]);
    expect(Array.from(r.data)).toEqual([0, 0, 0, 255, 200, 200, 200, 255]);
  });
  it('picks a coarser level for big blocks', () => {
    const levels = [0, 1, 2, 3, 4].map((i) => ({ width: 8000 >> i, height: 6000 >> i, cols: 1, rows: 1 }));
    expect(pickLevel(levels, 8000, 512, { x: 0, y: 0, width: 800, height: 800 }, 100)).toBeGreaterThanOrEqual(3);
    expect(pickLevel(levels, 8000, 512, { x: 0, y: 0, width: 80, height: 80 }, 16)).toBe(2);
  });
});

describe('blurBlocks', () => {
  it('blends the blocks as the exporter does, and keeps an even color as it is', () => {
    const data = new Uint8ClampedArray(12 * 6 * 4).map((_, o) => (o % 4 === 3 ? 255 : Math.floor(o / 4) % 12 < 6 ? 0 : 240));
    const out = blurBlocks({ bw: 12, bh: 6, data }, 8), row = (x: number) => out.data[(20 * out.w + x) * 4];
    expect([out.w, out.h]).toEqual([96, 48]);
    expect([row(0), row(95)]).toEqual([0, 240]);
    expect([36, 44, 47, 48, 51, 59].map(row)).toEqual([0, 48, 109, 131, 192, 240]); // crates/sc-annotate/tests/v4.rs
    expect(out.data.every((v, o) => o % 4 !== 3 || v === 255)).toBe(true);
  });
});

describe('eraseFill', () => {
  it('blends the sides and never needs the hidden pixels', () => {
    const red: [number, number, number, number] = [200, 0, 0, 255], blue: [number, number, number, number] = [0, 0, 200, 255];
    const at = (x: number) => (x < 5 ? red : blue);
    const out = eraseFill(10, 4, (x) => at(x), { top: true, bottom: true, left: true, right: true });
    expect(out[0]).toBeGreaterThan(out[2]); // left pixel reddish
    const o = (1 * 10 + 9) * 4; expect(out[o + 2]).toBeGreaterThan(out[o]); // right pixel bluish
    const edge = eraseFill(4, 4, () => [0, 120, 0, 255], { top: false, bottom: true, left: false, right: true });
    expect(edge[1]).toBeGreaterThan(100);
  });
});

describe('eraseFill edges', () => {
  it('matches the pixels just outside the area (no visible edge)', () => {
    type P = [number, number, number, number];
    const ramp = (x: number): P => [x * 6, 100, 255 - x * 6, 255];
    const w = 30, h = 20, out = eraseFill(w, h, (x) => ramp(x), { top: true, bottom: true, left: true, right: true });
    const at = (x: number, y: number) => Array.from(out.slice((y * w + x) * 4, (y * w + x) * 4 + 4));
    const close = (a: number[], b: number[]) => a.every((v, k) => Math.abs(v - b[k]) <= 6);
    for (let y = 0; y < h; y++) { expect(close(at(0, y), ramp(-1))).toBe(true); expect(close(at(w - 1, y), ramp(w))).toBe(true); }
    for (let x = 0; x < w; x++) { expect(close(at(x, 0), ramp(x))).toBe(true); expect(close(at(x, h - 1), ramp(x))).toBe(true); }
  });
});

describe('eraseFillRound', () => {
  it('goes from the colors around its edge to their mean at the center', () => {
    const red: [number, number, number, number] = [200, 0, 0, 255], blue: [number, number, number, number] = [0, 0, 200, 255];
    const out = eraseFillRound(40, 40, 20, 20, 20, 20, (_x, y) => (y < 20 ? red : blue));
    const at = (x: number, y: number) => Array.from(out.slice((y * 40 + x) * 4, (y * 40 + x) * 4 + 4));
    expect(at(20, 1)[0]).toBeGreaterThan(180);
    expect(at(20, 38)[2]).toBeGreaterThan(180);
    const mid = at(20, 20); expect(Math.abs(mid[0] - mid[2])).toBeLessThan(30);
    expect(at(0, 0)[3]).toBe(0); // outside the ellipse: untouched (transparent)
  });

  it('fills from the samples inside the image only', () => {
    const green: [number, number, number, number] = [0, 120, 0, 255];
    // the pixels above and left of the box lie outside the image (null): they must not count
    const out = eraseFillRound(10, 10, 5, 5, 5, 5, (x, y) => (x < 0 || y < 0 ? null : green));
    expect(out[(5 * 10 + 5) * 4 + 1]).toBe(120);
    expect(out[(5 * 10 + 5) * 4]).toBe(0);
  });
});
