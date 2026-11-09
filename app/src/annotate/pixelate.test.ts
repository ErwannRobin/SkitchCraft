import { describe, expect, it } from 'vitest';
import { blockAverages, blockSizeFor, eraseFill, pickLevel } from './pixelate';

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
