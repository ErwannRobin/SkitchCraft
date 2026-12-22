import { describe, expect, it } from 'vitest';
import { hintPlace, inRect, windowAt } from './RegionPicker';
import { moveInside, shapedRect } from './region';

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

describe('a drag with Shift', () => {
  const from = { x: 100, y: 100 };
  it('takes the nearest common shape, each way round', () => {
    const shape = (x: number, y: number) => shapedRect(from, { x: 100 + x, y: 100 + y }, 1440, 900, 1).shape;
    expect(shape(200, 190)).toBe('1:1');
    expect(shape(400, 300)).toBe('4:3');
    expect(shape(300, 205)).toBe('3:2');
    expect(shape(640, 350)).toBe('16:9');
    expect(shape(600, 100)).toBe('2:1');
    expect(shape(350, 640)).toBe('9:16');
    expect(shape(300, 0)).toBe('2:1');
  });
  it('has exactly that shape, from the corner where the drag started', () => {
    expect(shapedRect(from, { x: 743, y: 450 }, 1440, 900, 1).rect).toEqual({ x: 100, y: 100, w: 640, h: 360 });
    expect(shapedRect({ x: 800, y: 600 }, { x: 160, y: 250 }, 1440, 900, 1).rect).toEqual({ x: 160, y: 240, w: 640, h: 360 });
  });
  it('stays on the screen', () => {
    const { rect, shape } = shapedRect({ x: 1000, y: 800 }, { x: 1440, y: 900 }, 1440, 900, 1);
    expect(shape).toBe('2:1');
    expect(rect).toEqual({ x: 1000, y: 800, w: 200, h: 100 });
  });
  it('is on whole screen pixels at any scale', () => {
    for (const scale of [1.25, 1.5, 2]) {
      const { rect, shape } = shapedRect({ x: 101.3, y: 77.7 }, { x: 743, y: 440 }, 1440, 900, 1 / scale);
      const px = [rect.x, rect.y, rect.w, rect.h].map((v) => v * scale);
      px.forEach((v) => expect(v).toBeCloseTo(Math.round(v), 6));
      expect(shape).toBe('16:9');
      expect(Math.round(px[2]) * 9).toBe(Math.round(px[3]) * 16);
    }
  });
});

it('a picked window keeps its id when it is cut to the screen', () => {
  const list = [{ id: 7, title: 'Notes', rect: { x: -50, y: 20, w: 300, h: 200 } }];
  expect(windowAt(list, { x: 10, y: 30 }, 1440, 900)).toEqual({ id: 7, title: 'Notes', rect: { x: 0, y: 20, w: 250, h: 200 } });
});
