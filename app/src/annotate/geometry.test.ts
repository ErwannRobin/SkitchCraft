import { describe, expect, it } from 'vitest';
import { arrowGeometry, defaultStrokeWidth, demoAnnotations, markerLayout, snapRect, textLayout } from './geometry';

describe('arrowGeometry', () => {
  it('draws nothing when shorter than 1', () => {
    expect(arrowGeometry({ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, 4)).toBeNull();
  });
  it('head length = min(max(4w,12), L), shaft ends at base', () => {
    const g = arrowGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, 5)!;
    expect(g.headLength).toBe(20);
    expect(g.shaftEnd).toEqual({ x: 80, y: 0 });
    expect(g.head[0]).toEqual({ x: 100, y: 0 });
    expect(g.head[1].x).toBeCloseTo(80); expect(Math.abs(g.head[1].y)).toBeCloseTo(10);
    expect(g.head[1].y).toBeCloseTo(-g.head[2].y);
  });
  it('uses min 12 and clamps to L', () => {
    expect(arrowGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, 2)!.headLength).toBe(12);
    expect(arrowGeometry({ x: 0, y: 0 }, { x: 0, y: 5 }, 2)!.headLength).toBe(5);
  });
  it('normal is (-u.y, u.x)', () => {
    const g = arrowGeometry({ x: 0, y: 0 }, { x: 0, y: 100 }, 3)!; // u=(0,1), n=(-1,0)
    expect(g.head[1].x).toBeCloseTo(-6); expect(g.head[2].x).toBeCloseTo(6);
  });
});

describe('text/marker layout', () => {
  it('baselines and background', () => {
    const l = textLayout({ x: 10, y: 20 }, 'ab\ncd', 10, true, (s) => s.length * 6);
    expect(l.baselines).toEqual([28, 40.5]);
    expect(l.background).toEqual({ x: 8, y: 18, width: 16, height: 29 });
  });
  it('marker baseline', () => {
    const m = markerLayout({ x: 0, y: 100 }, 10);
    expect(m.fontSize).toBeCloseTo(11); expect(m.baselineY).toBeCloseTo(100 + 0.38 * 11);
  });
});

describe('misc', () => {
  it('default stroke width', () => {
    expect(defaultStrokeWidth(100, 100)).toBe(2);
    expect(defaultStrokeWidth(20000, 15000)).toBe(50);
  });
  it('snapRect snaps outward and clips', () => {
    expect(snapRect({ x: -3.5, y: 1.2, width: 10.1, height: 4.9 }, 100, 100)).toEqual({ x: 0, y: 1, width: 7, height: 6 });
  });
  it('demo has all kinds', () => {
    const kinds = new Set(demoAnnotations(1000, 800).map((a) => a.kind));
    expect(kinds.size).toBe(8);
  });
});
