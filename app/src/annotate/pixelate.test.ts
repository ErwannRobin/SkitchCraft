import { describe, expect, it } from 'vitest';
import { blockAverages, blockSizeFor, pickLevel } from './pixelate';

describe('pixelate', () => {
  it('block size', () => {
    expect(blockSizeFor(50, 50)).toBe(16);
    expect(blockSizeFor(800, 100)).toBe(100);
    expect(blockSizeFor(-800, 100)).toBe(100);
    expect(blockSizeFor(10000, 10)).toBe(1250);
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
