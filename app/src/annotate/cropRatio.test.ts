import { describe, expect, it } from 'vitest';
import { drawWithRatio, ratioValue, refitToRatio, resizeWithRatio, snapCrop, cropCursor, cropPress, cropPressAt, nearestSnapRatio } from './cropRatio';

const doc = { width: 400, height: 200 };
const aspect = (r: { width: number; height: number }) => r.width / r.height;
const inside = (r: { x: number; y: number; width: number; height: number }) =>
  r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.width <= doc.width + 1e-9 && r.y + r.height <= doc.height + 1e-9;

describe('ratioValue', () => {
  it('maps ids, original and portrait', () => {
    expect(ratioValue({ id: 'free', portrait: false }, doc)).toBeNull();
    expect(ratioValue({ id: '1:1', portrait: true }, doc)).toBe(1);
    expect(ratioValue({ id: '4:3', portrait: false }, doc)).toBeCloseTo(4 / 3);
    expect(ratioValue({ id: '4:3', portrait: true }, doc)).toBeCloseTo(3 / 4);
    expect(ratioValue({ id: '16:9', portrait: false }, doc)).toBeCloseTo(16 / 9);
    expect(ratioValue({ id: 'original', portrait: false }, doc)).toBe(2);
    expect(ratioValue({ id: 'original', portrait: true }, doc)).toBe(0.5);
  });
});

describe('drawWithRatio', () => {
  it('is a plain normalized rect when free', () => {
    expect(drawWithRatio({ x: 50, y: 40 }, { x: 10, y: 90 }, null, doc)).toEqual({ x: 10, y: 40, width: 40, height: 50 });
  });
  it('keeps the ratio, anchored at the start, in every quadrant', () => {
    const start = { x: 200, y: 100 };
    for (const p of [{ x: 260, y: 130 }, { x: 140, y: 130 }, { x: 260, y: 70 }, { x: 140, y: 70 }]) {
      const r = drawWithRatio(start, p, 2, doc);
      expect(aspect(r)).toBeCloseTo(2);
      const corners = [r.x, r.x + r.width], ys = [r.y, r.y + r.height];
      expect(corners).toContain(start.x); expect(ys).toContain(start.y);
      expect(r.x < start.x).toBe(p.x < start.x); expect(r.y < start.y).toBe(p.y < start.y);
    }
  });
  it('covers the larger drag extent', () => {
    expect(drawWithRatio({ x: 0, y: 0 }, { x: 40, y: 10 }, 1, doc)).toEqual({ x: 0, y: 0, width: 40, height: 40 });
    expect(drawWithRatio({ x: 0, y: 0 }, { x: 10, y: 40 }, 1, doc)).toEqual({ x: 0, y: 0, width: 40, height: 40 });
  });
  it('clamps inside the image', () => {
    const r = drawWithRatio({ x: 300, y: 150 }, { x: 1000, y: 1000 }, 1, doc);
    expect(inside(r)).toBe(true);
    expect(aspect(r)).toBeCloseTo(1);
    expect(r).toEqual({ x: 300, y: 150, width: 50, height: 50 });
    const l = drawWithRatio({ x: 100, y: 50 }, { x: -500, y: -500 }, 2, doc);
    expect(inside(l)).toBe(true);
    expect(aspect(l)).toBeCloseTo(2);
    expect(l.x + l.width).toBeCloseTo(100); expect(l.y + l.height).toBeCloseTo(50);
  });
  it('handles a zero-size start', () => {
    expect(drawWithRatio({ x: 5, y: 5 }, { x: 5, y: 5 }, 2, doc)).toEqual({ x: 5, y: 5, width: 0, height: 0 });
  });
});

describe('resizeWithRatio', () => {
  const base = { x: 100, y: 50, width: 100, height: 50 };
  it('is resizeRect when free', () => {
    expect(resizeWithRatio(base, 'se', { x: 250, y: 120 }, null, doc)).toEqual({ x: 100, y: 50, width: 150, height: 70 });
  });
  it('corner keeps the ratio and anchors the opposite corner', () => {
    const r = resizeWithRatio(base, 'se', { x: 300, y: 110 }, 2, doc);
    expect(aspect(r)).toBeCloseTo(2);
    expect(r.x).toBe(100); expect(r.y).toBe(50); expect(r.width).toBe(200);
    const nw = resizeWithRatio(base, 'nw', { x: 150, y: 60 }, 2, doc);
    expect(nw.x + nw.width).toBeCloseTo(200); expect(nw.y + nw.height).toBeCloseTo(100);
    expect(aspect(nw)).toBeCloseTo(2);
  });
  it('corner clamps to the image', () => {
    const r = resizeWithRatio(base, 'se', { x: 9999, y: 9999 }, 2, doc);
    expect(inside(r)).toBe(true);
    expect(aspect(r)).toBeCloseTo(2);
    expect(r.x).toBe(100); expect(r.y).toBe(50);
    expect(r.height).toBe(150); // limited by the width available (300) and height (150): 300/2 = 150
  });
  it('east and west edges resize symmetrically about the vertical center', () => {
    const r = resizeWithRatio(base, 'e', { x: 260, y: 0 }, 2, doc);
    expect(r).toEqual({ x: 100, y: 35, width: 160, height: 80 });
    const w = resizeWithRatio(base, 'w', { x: 160, y: 0 }, 2, doc);
    expect(w.x).toBe(160); expect(w.x + w.width).toBe(200);
    expect(aspect(w)).toBeCloseTo(2);
    expect(w.y + w.height / 2).toBeCloseTo(75);
  });
  it('north and south edges resize symmetrically about the horizontal center', () => {
    const r = resizeWithRatio(base, 's', { x: 0, y: 110 }, 2, doc);
    expect(r.y).toBe(50); expect(r.height).toBe(60); expect(r.width).toBe(120);
    expect(r.x + r.width / 2).toBeCloseTo(150);
    const n = resizeWithRatio(base, 'n', { x: 0, y: 20 }, 2, doc);
    expect(n.y).toBe(20); expect(n.y + n.height).toBe(100);
    expect(aspect(n)).toBeCloseTo(2);
  });
  it('edges clamp inside the image', () => {
    const e = resizeWithRatio(base, 'e', { x: 9999, y: 0 }, 2, doc);
    expect(inside(e)).toBe(true);
    expect(aspect(e)).toBeCloseTo(2);
    expect(e.height).toBeLessThanOrEqual(2 * 75 + 1e-9);
    const s = resizeWithRatio({ x: 10, y: 10, width: 40, height: 40 }, 's', { x: 0, y: 9999 }, 1, doc);
    expect(inside(s)).toBe(true);
    expect(aspect(s)).toBeCloseTo(1);
    const w = resizeWithRatio(base, 'w', { x: -500, y: 0 }, 2, doc);
    expect(inside(w)).toBe(true);
    expect(aspect(w)).toBeCloseTo(2);
  });
});

describe('refitToRatio', () => {
  it('leaves the draft alone when free or empty', () => {
    const d = { x: 10, y: 10, width: 100, height: 60 };
    expect(refitToRatio(d, null)).toBe(d);
    const z = { x: 1, y: 1, width: 0, height: 0 };
    expect(refitToRatio(z, 2)).toBe(z);
  });
  it('fits the largest rect of that ratio, centered in the draft', () => {
    expect(refitToRatio({ x: 10, y: 10, width: 100, height: 100 }, 2)).toEqual({ x: 10, y: 35, width: 100, height: 50 });
    expect(refitToRatio({ x: 10, y: 10, width: 100, height: 40 }, 1)).toEqual({ x: 40, y: 10, width: 40, height: 40 });
    const r = refitToRatio({ x: 0, y: 0, width: 90, height: 30 }, 16 / 9);
    expect(r.width).toBeCloseTo(30 * 16 / 9);
    expect(r.x + r.width / 2).toBeCloseTo(45);
  });
});

describe('snapCrop', () => {
  it('keeps the size as shown, so a square stays square', () => {
    const r = snapCrop({ x: 10.6, y: 20.4, width: 99.6, height: 99.6 }, doc);
    expect(r).toEqual({ x: 11, y: 20, width: 100, height: 100 });
  });
  it('stays inside the image', () => {
    expect(snapCrop({ x: 350.7, y: -0.4, width: 49.6, height: 200.2 }, doc)).toEqual({ x: 350, y: 0, width: 50, height: 200 });
  });
});

describe('cropPress', () => {
  const whole = { x: 0, y: 0, width: doc.width, height: doc.height };
  const box = { x: 100, y: 50, width: 100, height: 50 };
  it('draws a new box from inside a box that fills the picture (the tool just opened)', () => {
    expect(cropPress(whole, { x: 200, y: 100 }, doc, 4)).toEqual({ t: 'new' });
  });
  it('still resizes a whole-picture box from its handles', () => {
    expect(cropPress(whole, { x: 0, y: 0 }, doc, 4)).toEqual({ t: 'resize', handle: 'nw' });
  });
  it('moves a smaller box from inside, and draws a new one outside', () => {
    expect(cropPress(box, { x: 150, y: 75 }, doc, 4)).toEqual({ t: 'move' });
    expect(cropPress(box, { x: 20, y: 20 }, doc, 4)).toEqual({ t: 'new' });
    expect(cropPress(null, { x: 150, y: 75 }, doc, 4)).toEqual({ t: 'new' });
  });
});

describe('cropPressAt', () => {
  const doc = { width: 400, height: 300 };
  const whole = { x: 0, y: 0, width: 400, height: 300 };
  it('starts a new box from outside the picture, even next to a handle of a box filling it', () => {
    expect(cropPressAt(whole, { x: -30, y: -20 }, doc, 4)).toEqual({ t: 'new' });
    expect(cropPressAt(whole, { x: -2, y: -2 }, doc, 4)).toEqual({ t: 'new' });
    expect(cropPressAt(whole, { x: 200, y: 320 }, doc, 4)).toEqual({ t: 'new' });
  });
  it('keeps the handles of a smaller box and acts as cropPress inside', () => {
    const box = { x: 0, y: 50, width: 200, height: 100 };
    expect(cropPressAt(box, { x: -2, y: 50 }, doc, 4)).toEqual({ t: 'resize', handle: 'nw' });
    expect(cropPressAt(box, { x: 100, y: 100 }, doc, 4)).toEqual({ t: 'move' });
    expect(cropPressAt(null, { x: -10, y: 10 }, doc, 4)).toEqual({ t: 'new' });
  });
});

describe('nearestSnapRatio', () => {
  it('picks the nearest of 1:1, 4:3, 3:2, 16:9, 2:1 either way round', () => {
    expect(nearestSnapRatio(100, 95)).toBe(1);
    expect(nearestSnapRatio(170, 100)).toBeCloseTo(16 / 9);
    expect(nearestSnapRatio(100, 140)).toBeCloseTo(3 / 4);
    expect(nearestSnapRatio(300, 100)).toBe(2);
    expect(nearestSnapRatio(0, 10)).toBe(1);
  });
});

describe('cropCursor', () => {
  const doc = { width: 400, height: 300 }, box = { x: 100, y: 50, width: 200, height: 100 };
  it('shows a resize arrow on each handle', () => {
    expect(cropCursor(cropPress(box, { x: 100, y: 50 }, doc, 4))).toBe('nwse-resize');
    expect(cropCursor(cropPress(box, { x: 300, y: 50 }, doc, 4))).toBe('nesw-resize');
    expect(cropCursor(cropPress(box, { x: 200, y: 151 }, doc, 4))).toBe('ns-resize');
    expect(cropCursor(cropPressAt(box, { x: 98, y: 100 }, doc, 4))).toBe('ew-resize');
  });
  it('moves inside a box smaller than the picture, else keeps the tool pointer', () => {
    expect(cropCursor(cropPress(box, { x: 200, y: 100 }, doc, 4))).toBe('move');
    expect(cropCursor(cropPress({ x: 0, y: 0, ...doc }, { x: 200, y: 100 }, doc, 4))).toBeNull();
    expect(cropCursor(cropPress(box, { x: 20, y: 20 }, doc, 4))).toBeNull();
  });
});
