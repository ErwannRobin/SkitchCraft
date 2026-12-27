import { describe, expect, it } from 'vitest';
import { clipToDoc, marqueeToPixels, pixelRect, placePixelBar, pointInRect, sameRect, toScreen } from './pixelSelection';

const doc = { width: 200, height: 100 };

describe('pixelRect', () => {
  it('snaps outward to whole pixels', () => {
    expect(pixelRect({ x: 10.4, y: 20.6 }, { x: 50.2, y: 60.1 }, doc)).toEqual({ x: 10, y: 20, width: 41, height: 41 });
  });
  it('is the same whichever corner the drag starts from', () => {
    expect(pixelRect({ x: 50, y: 60 }, { x: 10, y: 20 }, doc)).toEqual(pixelRect({ x: 10, y: 20 }, { x: 50, y: 60 }, doc));
  });
  it('clips to the picture', () => {
    expect(pixelRect({ x: -30, y: 90 }, { x: 40, y: 150 }, doc)).toEqual({ x: 0, y: 90, width: 40, height: 10 });
  });
  it('ignores tiny selections and selections off the picture', () => {
    expect(pixelRect({ x: 10, y: 10 }, { x: 11.5, y: 40 }, doc)).toBeNull();
    expect(pixelRect({ x: 10, y: 10 }, { x: 40, y: 12 }, doc)).toBeNull();
    expect(pixelRect({ x: 300, y: 10 }, { x: 400, y: 50 }, doc)).toBeNull();
  });
  it('keeps a 3 px selection', () => {
    expect(pixelRect({ x: 10, y: 10 }, { x: 13, y: 13 }, doc)).toEqual({ x: 10, y: 10, width: 3, height: 3 });
  });
});

describe('clipToDoc', () => {
  it('returns null for an empty result', () => {
    expect(clipToDoc({ x: 210, y: 0, width: 10, height: 10 }, doc)).toBeNull();
    expect(clipToDoc({ x: 5, y: 5, width: 0, height: 0 }, doc)).toBeNull();
  });
});

describe('pointInRect', () => {
  const r = { x: 10, y: 10, width: 20, height: 20 };
  it('tests inside, edge and outside', () => {
    expect(pointInRect(r, { x: 20, y: 20 })).toBe(true);
    expect(pointInRect(r, { x: 30, y: 10 })).toBe(true);
    expect(pointInRect(r, { x: 31, y: 20 })).toBe(false);
    expect(pointInRect(r, { x: 31, y: 20 }, 2)).toBe(true);
    expect(pointInRect(null, { x: 0, y: 0 })).toBe(false);
  });
});

describe('sameRect / toScreen', () => {
  it('compares and maps', () => {
    expect(sameRect({ x: 1, y: 2, width: 3, height: 4 }, { x: 1, y: 2, width: 3, height: 4 })).toBe(true);
    expect(sameRect({ x: 1, y: 2, width: 3, height: 4 }, null)).toBe(false);
    expect(toScreen({ x: 10, y: 20, width: 30, height: 40 }, 2, 5, 6)).toEqual({ x: 25, y: 46, width: 60, height: 80 });
  });
});

describe('placePixelBar', () => {
  const sel = { x: 300, y: 200, width: 100, height: 80 };
  it('goes just below the selection, centered', () => {
    expect(placePixelBar(1000, 700, 200, 36, sel)).toEqual({ x: 250, y: 288 });
  });
  it('goes above when there is no room below', () => {
    const p = placePixelBar(1000, 300, 200, 36, sel);
    expect(p.y).toBe(200 - 36 - 8);
  });
  it('stays inside the area horizontally', () => {
    expect(placePixelBar(1000, 700, 200, 36, { x: 0, y: 100, width: 20, height: 20 }).x).toBe(8);
    expect(placePixelBar(1000, 700, 200, 36, { x: 980, y: 100, width: 20, height: 20 }).x).toBe(792);
  });
  it('falls back to the shared placement for a selection filling the area', () => {
    const p = placePixelBar(1000, 300, 200, 36, { x: 0, y: 0, width: 1000, height: 300 });
    expect(p.x).toBeGreaterThanOrEqual(8);
    expect(p.y).toBeGreaterThanOrEqual(8);
    expect(p.y + 36).toBeLessThanOrEqual(300);
  });
});

describe('marqueeToPixels', () => {
  const o = { doc, scale: 1, slop: 3, hits: 0, alt: false, additive: false };
  const a = { x: 10, y: 10 }, b = { x: 60, y: 50 };
  it('makes a pixel selection when the marquee hit nothing', () => {
    expect(marqueeToPixels(a, b, o)).toEqual({ x: 10, y: 10, width: 50, height: 40 });
  });
  it('leaves the annotations it hit to the usual selection', () => {
    expect(marqueeToPixels(a, b, { ...o, hits: 2 })).toBeNull();
  });
  it('always makes pixels with alt', () => {
    expect(marqueeToPixels(a, b, { ...o, hits: 2, alt: true })).not.toBeNull();
  });
  it('ignores clicks, shift marquees and tiny drags', () => {
    expect(marqueeToPixels(a, a, o)).toBeNull();
    expect(marqueeToPixels(a, b, { ...o, additive: true })).toBeNull();
    expect(marqueeToPixels(a, { x: 11, y: 11 }, o)).toBeNull();
  });
  it('counts the slop in screen pixels', () => {
    expect(marqueeToPixels(a, { x: 14, y: 40 }, { ...o, scale: 0.5, slop: 3 })).not.toBeNull();
    expect(marqueeToPixels({ x: 10, y: 10 }, { x: 13, y: 40 }, { ...o, scale: 0.05 })).toBeNull();
  });
});
