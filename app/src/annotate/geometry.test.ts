import { describe, expect, it } from 'vitest';
import {
  annotationBounds, arrowPolygon, clampCornerRadius, defaultStrokeWidth, demoAnnotations, hitHandle, hitTest, markerLayout,
  resizeRect, snapRect, stampLabelLayout, stampSymbol, starPoints, textLayout, translateAnnotation,
} from './geometry';

describe('arrowPolygon', () => {
  it('draws nothing when shorter than 1', () => {
    expect(arrowPolygon({ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, 4)).toBeNull();
  });
  it('tapered polygon with 7 points', () => {
    const p = arrowPolygon({ x: 0, y: 0 }, { x: 100, y: 0 }, 10)!;
    expect(p).toHaveLength(7);
    // h = min(max(30,10), 60) = 30; B = (70,0); t0 = 1.5; t1 = 5; hw = 13.5
    expect(p[0]).toEqual({ x: 0, y: 0 + 1.5 * 1 }); // n = (0,1)
    expect(p[1].x).toBeCloseTo(70); expect(p[1].y).toBeCloseTo(5);
    expect(p[2].y).toBeCloseTo(13.5);
    expect(p[3]).toEqual({ x: 100, y: 0 });
    expect(p[4].y).toBeCloseTo(-13.5); expect(p[6].y).toBeCloseTo(-1.5);
  });
  it('head clamps to 0.6 L and min 10', () => {
    const p = arrowPolygon({ x: 0, y: 0 }, { x: 10, y: 0 }, 10)!;
    expect(p[1].x).toBeCloseTo(4);
    const q = arrowPolygon({ x: 0, y: 0 }, { x: 100, y: 0 }, 1)!;
    expect(q[1].x).toBeCloseTo(90);
  });
});

describe('shapes', () => {
  it('corner radius clamp', () => {
    expect(clampCornerRadius(50, 40, 100)).toBe(20);
    expect(clampCornerRadius(5, 40, 100)).toBe(5);
    expect(clampCornerRadius(-1, 40, 100)).toBe(0);
  });
  it('check and cross symbols', () => {
    const c = stampSymbol('check', { x: 10, y: 10 }, 10);
    expect(c.type).toBe('polyline');
    if (c.type === 'polyline') { expect(c.width).toBeCloseTo(2); expect(c.points[1].x).toBeCloseTo(8.8); expect(c.points[1].y).toBeCloseTo(13.2); }
    const x = stampSymbol('cross', { x: 0, y: 0 }, 10);
    expect(x.type === 'lines' && x.segments.length).toBe(2);
  });
  it('heart path and glyph', () => {
    const h = stampSymbol('heart', { x: 0, y: 0 }, 10);
    expect(h.type === 'path' && h.d.startsWith('M 0 4.2 C')).toBe(true);
    const q = stampSymbol('question', { x: 0, y: 0 }, 10);
    expect(q.type === 'glyph' && q.baselineY).toBeCloseTo(0.43 * 12.5);
  });
  it('star starts straight up', () => {
    const s = starPoints({ x: 0, y: 0 }, 10);
    expect(s).toHaveLength(10);
    expect(s[0].x).toBeCloseTo(0); expect(s[0].y).toBeCloseTo(-5); expect(Math.hypot(s[1].x, s[1].y)).toBeCloseTo(2.1);
  });
  it('label pill layout', () => {
    const l = stampLabelLayout({ x: 100, y: 50 }, 20, 60);
    // pad 9, left = 100-20-9-60-9 = 2
    expect(l.pill.x).toBeCloseTo(2); expect(l.pill.width).toBeCloseTo(98);
    expect(l.pill.height).toBeCloseTo(23); expect(l.pill.y).toBeCloseTo(50 - 11.5); expect(l.rx).toBeCloseTo(11.5);
    expect(l.textX).toBeCloseTo(11); expect(l.baselineY).toBeCloseTo(50 + 0.36 * 12.4);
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

describe('hit testing and editing', () => {
  const arrow = { kind: 'arrow' as const, id: 'a', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, stroke: { color: { r: 0, g: 0, b: 0, a: 255 }, width: 4 } };
  const rect = { kind: 'rect' as const, id: 'r', bounds: { x: 10, y: 10, width: 100, height: 60 }, stroke: { color: arrow.stroke.color, width: 4 }, fill: null, cornerRadius: 0 };
  it('arrow tolerance', () => {
    expect(hitTest(arrow, { x: 50, y: 5 }, 1)).toBe(false);
    expect(hitTest(arrow, { x: 50, y: 5 }, 6)).toBe(true);
  });
  it('unfilled rect hits only the outline', () => {
    expect(hitTest(rect, { x: 60, y: 40 }, 2)).toBe(false);
    expect(hitTest(rect, { x: 10, y: 40 }, 2)).toBe(true);
  });
  it('translate and bounds', () => {
    const t = translateAnnotation(rect, 5, -5);
    expect(annotationBounds(t).x).toBeCloseTo(13);
  });
  it('handles and resize', () => {
    const b = { x: 0, y: 0, width: 10, height: 10 };
    expect(hitHandle(b, { x: 10.5, y: 10 }, 1)).toBe('se');
    expect(resizeRect(b, 'se', { x: 20, y: 5 })).toEqual({ x: 0, y: 0, width: 20, height: 5 });
    expect(resizeRect(b, 'w', { x: 15, y: 99 })).toEqual({ x: 10, y: 0, width: 5, height: 10 });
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
  it('demo covers the Skitch composition', () => {
    const d = demoAnnotations(1000, 800);
    const kinds = new Set(d.map((a) => a.kind));
    for (const k of ['arrow', 'text', 'rect', 'stamp', 'marker', 'pen', 'redaction']) expect(kinds.has(k as never)).toBe(true);
    expect(d.some((a) => a.kind === 'redaction' && a.method === 'pixelate')).toBe(true);
    expect(d.some((a) => a.kind === 'stamp' && a.label === 'Approved')).toBe(true);
  });
});
