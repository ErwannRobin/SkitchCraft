import { describe, expect, it } from 'vitest';
import { actualSizeScale, chooseLevel, clampView, clipInset, fitScale, fitView, isFitNorm, normToView, viewToNorm, imageToScreen, maxScale, pan, percentScale, screenToImage, tileImageRect, visibleTiles, zoomAt } from './viewport';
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
  it('percentScale: 100% matches actual size, other percents scale linearly', () => {
    expect(percentScale(100, 2)).toBe(actualSizeScale(2));
    expect(percentScale(50, 2)).toBe(0.25);
    expect(percentScale(200, 1)).toBe(2);
  });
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
  it('keeps view inside image, centers when smaller', () => {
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

describe('extreme aspect ratios', () => {
  const pyramid = (w0: number, h0: number): LevelInfo[] => {
    const out: LevelInfo[] = []; let w = w0, h = h0;
    for (;;) { out.push({ width: w, height: h, cols: Math.ceil(w / 512), rows: Math.ceil(h / 512) }); if (w <= 512 && h <= 512) break; w = Math.ceil(w / 2); h = Math.ceil(h / 2); }
    return out;
  };
  for (const [w, h] of [[100, 40000], [40000, 100]] as const) {
    it(`${w}x${h}: tile rects tile the image and visible tiles cover the viewport`, () => {
      const im = { width: w, height: h }; const lvs = pyramid(w, h);
      for (const level of [lvs.length - 1, Math.floor(lvs.length / 2)]) {
        const lv = lvs[level];
        let area = 0;
        for (let r = 0; r < lv.rows; r++) for (let c = 0; c < lv.cols; c++) {
          const t = tileImageRect(im, lv, 512, c, r); area += t.width * t.height;
          if (c === lv.cols - 1) expect(t.x + t.width).toBeCloseTo(w, 6);
          if (r === lv.rows - 1) expect(t.y + t.height).toBeCloseTo(h, 6);
        }
        expect(area).toBeCloseTo(w * h, 3);
        const view = { scale: 1 / (1 << level), cx: w / 2, cy: h / 2 };
        const tiles = visibleTiles(view, { width: 800, height: 600 }, im, lvs, level, 512);
        expect(tiles.length).toBeGreaterThan(0);
        const covered = tiles.map((t) => tileImageRect(im, lv, 512, t.col, t.row));
        const x0 = view.cx - 400 / view.scale, x1 = view.cx + 400 / view.scale, y0 = view.cy - 300 / view.scale, y1 = view.cy + 300 / view.scale;
        expect(Math.min(...covered.map((t) => t.x))).toBeLessThanOrEqual(Math.max(0, x0) + 1e-6);
        expect(Math.max(...covered.map((t) => t.x + t.width))).toBeGreaterThanOrEqual(Math.min(w, x1) - 1e-6);
        expect(Math.min(...covered.map((t) => t.y))).toBeLessThanOrEqual(Math.max(0, y0) + 1e-6);
        expect(Math.max(...covered.map((t) => t.y + t.height))).toBeGreaterThanOrEqual(Math.min(h, y1) - 1e-6);
      }
    });
  }
});

describe('NormView conversions', () => {
  const dpr = 2;
  it('round trips for several image sizes', () => {
    for (const im of [{ width: 20000, height: 15000 }, { width: 8000, height: 6000 }, { width: 2400, height: 1600 }]) {
      const n = { zoom: 3, fx: 0.4, fy: 0.55 };
      const v = normToView(n, im, vp, dpr);
      const back = viewToNorm(v, im, vp);
      expect(back.zoom).toBeCloseTo(n.zoom, 6);
      expect(back.fx).toBeCloseTo(n.fx, 6);
      expect(back.fy).toBeCloseTo(n.fy, 6);
    }
  });
  it('fit view is zoom 1, centered', () => {
    for (const im of [img, { width: 400, height: 300 }]) {
      const n = viewToNorm(fitView(im, vp), im, vp);
      expect(n).toEqual({ zoom: 1, fx: 0.5, fy: 0.5 });
      expect(isFitNorm(n)).toBe(true);
    }
  });
  it('aligns proportionally across image sizes', () => {
    const big = { width: 4000, height: 3000 }, small = { width: 2000, height: 1500 };
    const n = viewToNorm({ scale: 2 * fitScale(big, vp), cx: 1500, cy: 1800 }, big, vp);
    const v = normToView(n, small, vp, dpr);
    expect(v.scale).toBeCloseTo(2 * fitScale(small, vp));
    expect(v.cx).toBeCloseTo(750);
    expect(v.cy).toBeCloseTo(900);
  });
  it('clamps fractions, zoom and invalid input', () => {
    const v = normToView({ zoom: 4, fx: -1, fy: 9 }, img, vp, dpr);
    expect(v.cx).toBeCloseTo(vp.width / v.scale / 2);
    expect(v.cy).toBeCloseTo(img.height - vp.height / v.scale / 2);
    const lo = normToView({ zoom: 0.01, fx: 0.5, fy: 0.5 }, img, vp, dpr);
    expect(lo.scale).toBeCloseTo(fitScale(img, vp) / 2);
    const hi = normToView({ zoom: 1e9, fx: 0.5, fy: 0.5 }, img, vp, dpr);
    expect(hi.scale).toBeCloseTo(maxScale(dpr));
    const bad = normToView({ zoom: NaN, fx: NaN, fy: NaN }, img, vp, dpr);
    expect(bad.scale).toBeCloseTo(fitScale(img, vp));
    expect(bad.cx).toBeCloseTo(img.width / 2);
  });
});

describe('grown canvas bounds (negative origin)', () => {
  const ext = { x: -500, y: -100, width: 21000, height: 15100 };
  it('fits and centers on the extent', () => {
    const v = fitView(ext, vp);
    expect(v.scale).toBeCloseTo(Math.min(1, vp.width / ext.width, vp.height / ext.height));
    expect(v.cx).toBeCloseTo(-500 + 10500); expect(v.cy).toBeCloseTo(-100 + 7550);
  });
  it('clamps the center inside the extent, not the picture', () => {
    const v = clampView({ scale: 1, cx: -1e6, cy: -1e6 }, ext, vp, 1);
    expect(v.cx).toBeCloseTo(-500 + vp.width / 2); expect(v.cy).toBeCloseTo(-100 + vp.height / 2);
    const w = clampView({ scale: 1, cx: 300, cy: 0 }, ext, vp, 1);
    expect(w.cx).toBeCloseTo(300);
  });
  it('centers an axis the extent does not fill', () => {
    const small = { x: -20, y: 0, width: 100, height: 50 };
    const v = clampView({ scale: 1, cx: 5, cy: 5 }, small, vp, 1);
    expect(v.cx).toBeCloseTo(30); expect(v.cy).toBeCloseTo(25);
  });
  it('normalizes relative to the extent and back', () => {
    const v = { scale: 0.5, cx: 1000, cy: 2000 };
    const n = viewToNorm(v, ext, vp);
    expect(n.fx).toBeCloseTo(1500 / 21000);
    const back = normToView(n, ext, vp, 1);
    expect(back.cx).toBeCloseTo(1000); expect(back.cy).toBeCloseTo(2000);
  });
  it('keeps the picture behavior without an origin', () => {
    expect(fitView(img, vp).cx).toBe(img.width / 2);
  });
});

describe('clipInset', () => {
  it('cuts the view to a rect at the current scale and center', () => {
    // 200 x 100 view centered on image (100, 50) at scale 0.5: image x 60..140, y 20..80 is screen x 80..120, y 35..65
    expect(clipInset({ x: 60, y: 20, width: 80, height: 60 }, { scale: 0.5, cx: 100, cy: 50 }, { width: 200, height: 100 }))
      .toBe('inset(35px 80px 35px 80px)');
  });
  it('is undefined with no rect', () => {
    expect(clipInset(null, { scale: 1, cx: 0, cy: 0 }, { width: 10, height: 10 })).toBeUndefined();
  });
});
