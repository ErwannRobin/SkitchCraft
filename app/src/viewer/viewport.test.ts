import { describe, expect, it } from 'vitest';
import { actualSizeScale, chooseLevel, clampView, fitView, imageToScreen, maxScale, pan, screenToImage, visibleTiles, zoomAt } from './viewport';
import type { LevelInfo } from '../lib/types';

const img = { width: 20000, height: 15000 };
const vp = { width: 1200, height: 800 };
function levels(): LevelInfo[] {
  const out: LevelInfo[] = []; let w = img.width, h = img.height;
  for (;;) { out.push({ width: w, height: h, cols: Math.ceil(w / 512), rows: Math.ceil(h / 512) }); if (w <= 512 && h <= 512) break; w = Math.ceil(w / 2); h = Math.ceil(h / 2); }
  return out;
}

describe('fit / actual size', () => {
  it('fit shrinks only', () => {
    const v = fitView(img, vp);
    expect(v.scale).toBeCloseTo(800 / 15000);
    expect(fitView({ width: 100, height: 50 }, vp).scale).toBe(1);
  });
  it('100% = 1 image px per device px', () => { expect(actualSizeScale(2)).toBe(0.5); });
});

describe('zoomAt', () => {
  it('keeps anchor image point fixed', () => {
    const v = { scale: 0.2, cx: 7000, cy: 5000 };
    const a = { x: 333, y: 217 };
    const before = screenToImage(v, vp, a);
    const z = zoomAt(v, vp, a, 1.7);
    const after = screenToImage(z, vp, a);
    expect(after.x).toBeCloseTo(before.x, 6); expect(after.y).toBeCloseTo(before.y, 6);
  });
  it('round trip transforms', () => {
    const v = { scale: 0.37, cx: 100, cy: 200 };
    const p = imageToScreen(v, vp, { x: 55, y: 77 });
    const q = screenToImage(v, vp, p);
    expect(q.x).toBeCloseTo(55); expect(q.y).toBeCloseTo(77);
  });
  it('pan moves content with pointer', () => {
    const v = pan({ scale: 0.5, cx: 100, cy: 100 }, 10, -20);
    expect(v.cx).toBe(80); expect(v.cy).toBe(140);
  });
});

describe('clamp', () => {
  it('limits scale to [fit/2, 32 device px]', () => {
    const f = fitView(img, vp).scale;
    expect(clampView({ scale: 0.0001, cx: 0, cy: 0 }, img, vp, 2).scale).toBeCloseTo(f / 2);
    expect(clampView({ scale: 999, cx: 0, cy: 0 }, img, vp, 2).scale).toBeCloseTo(maxScale(2));
  });
  it('keeps view inside image, centres when smaller', () => {
    const c = clampView({ scale: 1, cx: -500, cy: 99999 }, img, vp, 1);
    expect(c.cx).toBe(600); expect(c.cy).toBe(15000 - 400);
    const small = clampView({ scale: 1, cx: 0, cy: 0 }, { width: 100, height: 100 }, vp, 1);
    expect(small).toMatchObject({ cx: 50, cy: 50 });
  });
});

describe('chooseLevel', () => {
  it('follows floor(log2(1/(scale*dpr))) clamped', () => {
    expect(chooseLevel(1, 1, 10)).toBe(0);
    expect(chooseLevel(0.5, 1, 10)).toBe(1);
    expect(chooseLevel(0.3, 1, 10)).toBe(1);
    expect(chooseLevel(0.25, 2, 10)).toBe(1);
    expect(chooseLevel(0.001, 1, 6)).toBe(5);
    expect(chooseLevel(8, 1, 6)).toBe(0);
  });
});

describe('visibleTiles', () => {
  const L = levels();
  it('whole image at fit on coarse level', () => {
    const v = fitView(img, vp);
    const lvl = chooseLevel(v.scale, 1, L.length);
    const t = visibleTiles(v, vp, img, L, lvl, 512);
    expect(t.length).toBe(L[lvl].cols * L[lvl].rows);
  });
  it('includes edge tiles at bottom right', () => {
    const v = { scale: 1, cx: 20000 - 600, cy: 15000 - 400 };
    const t = visibleTiles(v, vp, img, L, 0, 512);
    const last = L[0];
    expect(t.some((x) => x.col === last.cols - 1 && x.row === last.rows - 1)).toBe(true);
    expect(t.every((x) => x.col < last.cols && x.row < last.rows)).toBe(true);
  });
  it('tiny window at origin yields a single tile', () => {
    const v = { scale: 1, cx: 100, cy: 100 };
    expect(visibleTiles(v, { width: 200, height: 200 }, img, L, 0, 512)).toEqual([{ level: 0, col: 0, row: 0 }]);
  });
  it('exact tile boundary does not pull in the next tile', () => {
    const v = { scale: 1, cx: 256, cy: 256 };
    expect(visibleTiles(v, { width: 512, height: 512 }, img, L, 0, 512).length).toBe(1);
  });
});
