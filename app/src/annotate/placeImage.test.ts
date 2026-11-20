import { describe, expect, it } from 'vitest';
import { placeImageBounds } from './placeImage';

const DOC = { width: 1000, height: 500 };
describe('placeImageBounds', () => {
  it('centres a small picture on the picture without scaling it', () => {
    expect(placeImageBounds({ width: 100, height: 50 }, DOC, null)).toEqual({ x: 450, y: 225, width: 100, height: 50 });
  });
  it('scales a large picture down to 80 % of the limiting side', () => {
    const b = placeImageBounds({ width: 2000, height: 2000 }, DOC, null);
    expect(b.width).toBeCloseTo(400); expect(b.height).toBeCloseTo(400);
    expect(b.x).toBeCloseTo(300); expect(b.y).toBeCloseTo(50);
  });
  it('keeps the aspect ratio when fitting the width', () => {
    const b = placeImageBounds({ width: 4000, height: 1000 }, DOC, null);
    expect(b.width).toBeCloseTo(800); expect(b.height).toBeCloseTo(200);
  });
  it('centres on the visible part and stays inside the picture', () => {
    expect(placeImageBounds({ width: 100, height: 100 }, DOC, { x: 800, y: 100 })).toEqual({ x: 750, y: 50, width: 100, height: 100 });
    expect(placeImageBounds({ width: 100, height: 100 }, DOC, { x: 990, y: 495 })).toEqual({ x: 900, y: 400, width: 100, height: 100 });
    expect(placeImageBounds({ width: 100, height: 100 }, DOC, { x: -50, y: -50 })).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });
  it('falls back to the picture centre for a non-finite view point', () => {
    expect(placeImageBounds({ width: 100, height: 100 }, DOC, { x: NaN, y: 3 })).toEqual({ x: 450, y: 200, width: 100, height: 100 });
  });
});
