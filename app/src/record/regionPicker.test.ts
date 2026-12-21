import { describe, expect, it } from 'vitest';
import { hintPlace, inRect } from './RegionPicker';
import { moveInside } from './region';

const area = { x: 400, y: 300, w: 200, h: 100 };

describe('the last area of a region capture', () => {
  it('is clicked inside its edges only', () => {
    expect(inRect({ x: 400, y: 300 }, area)).toBe(true);
    expect(inRect({ x: 599, y: 399 }, area)).toBe(true);
    expect(inRect({ x: 600, y: 350 }, area)).toBe(false);
    expect(inRect({ x: 500, y: 299 }, area)).toBe(false);
  });
  it('moves with its size, and stays on the screen', () => {
    expect(moveInside(area, 30, -20, 1440, 900)).toEqual({ x: 430, y: 280, w: 200, h: 100 });
    expect(moveInside(area, -900, -900, 1440, 900)).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(moveInside(area, 5000, 5000, 1440, 900)).toEqual({ x: 1240, y: 800, w: 200, h: 100 });
  });
  it('has its hint below it, above it at the bottom of the screen, inside it when it fills the screen', () => {
    expect(hintPlace(area, 1440, 900)).toEqual({ x: 500, y: 416 });
    const low = hintPlace({ ...area, y: 780 }, 1440, 900);
    expect(low.y).toBeLessThan(780 - 80);
    const full = hintPlace({ x: 0, y: 0, w: 1440, h: 900 }, 1440, 900);
    expect(full).toEqual({ x: 720, y: 410 });
  });
  it('leaves room for the size label below an area at the top', () => {
    expect(hintPlace({ ...area, y: 0 }, 1440, 900).y).toBe(100 + 16 + 34);
  });
  it('keeps the hint on the screen at the sides', () => {
    expect(hintPlace({ ...area, x: 0, w: 40 }, 1440, 900).x).toBe(220);
    expect(hintPlace({ ...area, x: 1400, w: 40 }, 1440, 900).x).toBe(1220);
    expect(hintPlace({ ...area, x: 0, w: 40 }, 300, 900).x).toBe(150);
  });
});
