import { describe, expect, it } from 'vitest';
import type { Adjustments } from '../lib/types';
import { ADJUSTMENT_KEYS, adjustPixel, isIdentityAdjust, ZERO_ADJUSTMENTS } from './adjust';

const only = (k: keyof Adjustments, v: number): Adjustments => ({ ...ZERO_ADJUSTMENTS, [k]: v });
const lum = (p: number[]) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];

describe('adjustPixel', () => {
  it('all zeros returns the exact input', () => {
    for (const px of [[0, 0, 0, 255], [255, 255, 255, 0], [12, 200, 77, 128], [1, 2, 3, 4]] as [number, number, number, number][]) {
      expect(adjustPixel(px, ZERO_ADJUSTMENTS)).toEqual(px);
    }
    expect(isIdentityAdjust(ZERO_ADJUSTMENTS)).toBe(true);
    expect(isIdentityAdjust(only('contrast', 1))).toBe(false);
  });

  it('keeps alpha', () => {
    for (const k of ADJUSTMENT_KEYS) expect(adjustPixel([90, 120, 150, 77], only(k, 60))[3]).toBe(77);
  });

  it('exposure, brightness and temperature(red) are monotonic', () => {
    const px: [number, number, number, number] = [90, 110, 130, 255];
    for (const [k, ch] of [['exposure', 1], ['brightness', 1], ['temperature', 0]] as const) {
      let prev = -1;
      for (let v = -100; v <= 100; v += 20) {
        const out = adjustPixel(px, only(k, v))[ch];
        expect(out).toBeGreaterThanOrEqual(prev);
        prev = out;
      }
    }
  });

  it('warm raises red and lowers blue', () => {
    const [r, , b] = adjustPixel([128, 128, 128, 255], only('temperature', 100));
    expect(r).toBeGreaterThan(128);
    expect(b).toBeLessThan(128);
  });

  it('contrast pushes values away from the midpoint and pivots near it', () => {
    expect(adjustPixel([200, 200, 200, 255], only('contrast', 50))[0]).toBeGreaterThan(200);
    expect(adjustPixel([50, 50, 50, 255], only('contrast', 50))[0]).toBeLessThan(50);
    expect(adjustPixel([200, 200, 200, 255], only('contrast', -50))[0]).toBeLessThan(200);
    expect(Math.abs(adjustPixel([128, 128, 128, 255], only('contrast', 100))[0] - 128)).toBeLessThanOrEqual(2);
  });

  it('brightness fixes black and white', () => {
    for (const v of [-100, 100]) {
      expect(adjustPixel([0, 0, 0, 255], only('brightness', v)).slice(0, 3)).toEqual([0, 0, 0]);
      expect(adjustPixel([255, 255, 255, 255], only('brightness', v)).slice(0, 3)).toEqual([255, 255, 255]);
    }
  });

  it('saturation -100 gives grey at the luma', () => {
    const px: [number, number, number, number] = [200, 40, 90, 255];
    const g = adjustPixel(px, only('saturation', -100));
    expect(g[0]).toBe(g[1]); expect(g[1]).toBe(g[2]);
    expect(Math.abs(g[0] - lum(px))).toBeLessThanOrEqual(1);
  });

  it('saturation is monotonic in colourfulness', () => {
    const px: [number, number, number, number] = [200, 40, 90, 255];
    let prev = -1;
    for (let v = -100; v <= 100; v += 25) {
      const o = adjustPixel(px, only('saturation', v));
      const spread = Math.max(o[0], o[1], o[2]) - Math.min(o[0], o[1], o[2]);
      expect(spread).toBeGreaterThanOrEqual(prev);
      prev = spread;
    }
  });
});
