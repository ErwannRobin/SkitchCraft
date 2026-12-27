import { describe, expect, it } from 'vitest';
import type { Annotation, Point } from '../lib/types';
import {
  annotationBounds, arrowCurve, arrowOutline, straightenArrow, bodyBox, arrowPoint, hitTopmost, paintOrder, pivotOf, rotatePoint, clampCornerRadius, defaultStrokeWidth, demoAnnotations, hitHandle, hitTest, markerLayout, rectCenter, triangleFrom, trianglePoints,
  resizeRect, snapRect, stampLabelLayout, stampSymbol, starPoints, textLayout, translateAnnotation,
} from './geometry';
import { mapAnnotation } from './transform';

describe('arrowOutline', () => {
  const O = { x: 0, y: 0 };
  it('draws nothing when shorter than 1 or not finite', () => {
    expect(arrowOutline(O, { x: 0.5, y: 0.5 }, null, null, 4)).toBeNull();
    expect(arrowOutline(O, { x: NaN, y: 5 }, null, null, 4)).toBeNull();
    expect(arrowOutline(O, { x: 50, y: 0 }, { x: Infinity, y: 0 }, null, 4)).toBeNull();
  });
  it('is one 102-point polygon with the tip on the end point', () => {
    const p = arrowOutline(O, { x: 100, y: 0 }, null, null, 10)!;
    expect(p).toHaveLength(102);
    expect(p[48].x).toBeCloseTo(100); expect(p[48].y).toBeCloseTo(0);
    // tail starts on the +normal side at half-width t0 = max(0.5, 0.15 w) = 1.5
    expect(p[0].x).toBeCloseTo(0); expect(p[0].y).toBeCloseTo(1.5);
  });
  it('head length and half-width follow 3.6 w (min 12, max 0.6 L) and 0.48 h', () => {
    const p = arrowOutline(O, { x: 100, y: 0 }, null, null, 10)!; // h = 36, hw = 17.28, barbs at s = 64
    const barb = p[32 + 8];
    expect(barb.x).toBeCloseTo(64); expect(Math.abs(barb.y)).toBeCloseTo(17.28);
    const short = arrowOutline(O, { x: 10, y: 0 }, null, null, 10)!; // h = 0.6 L = 6
    expect(short[40].x).toBeCloseTo(4);
  });
  it('a bend passes the centerline through via', () => {
    const via = { x: 50, y: -40 };
    const bent = arrowOutline(O, { x: 100, y: 0 }, via, null, 6)!;
    const straight = arrowOutline(O, { x: 100, y: 0 }, null, null, 6)!;
    expect(Math.min(...bent.map((q) => q.y))).toBeLessThan(-30);
    expect(Math.min(...straight.map((q) => q.y))).toBeGreaterThan(-20);
    const mid = arrowPoint(O, { x: 100, y: 0 }, via, 0.5);
    expect(mid.x).toBeCloseTo(via.x, 6); expect(mid.y).toBeCloseTo(via.y, 6);
  });
  it('two bends pass through both points, with a continuous direction and exact ends', () => {
    const e = { x: 300, y: 0 }, v = { x: 70, y: -60 }, v2 = { x: 220, y: 50 };
    const c = arrowCurve(O, e, v, v2, 2000);
    expect(c[0]).toEqual(O); expect(c[2000]).toEqual(e);
    for (const q of [v, v2]) expect(Math.min(...c.map((p) => Math.hypot(p.x - q.x, p.y - q.y)))).toBeLessThan(0.2);
    for (let i = 2; i < c.length; i++) {
      const a = Math.atan2(c[i - 1].y - c[i - 2].y, c[i - 1].x - c[i - 2].x), b = Math.atan2(c[i].y - c[i - 1].y, c[i].x - c[i - 1].x);
      expect(Math.abs(b - a)).toBeLessThan(0.02);
    }
    expect(arrowCurve(O, e, null, v2)).toEqual(arrowCurve(O, e, null)); // no second bend without a first
    expect(arrowOutline(O, e, v, { x: NaN, y: 0 }, 4)).toBeNull();
    expect(arrowOutline(O, e, O, O, 4)!.every((p) => Number.isFinite(p.x + p.y))).toBe(true);
  });
  it('straightening removes both bends', () => {
    const a = { kind: 'arrow' as const, id: 'a', start: O, end: { x: 9, y: 9 }, via: { x: 1, y: 5 }, via2: { x: 5, y: 1 }, stroke: { color: { r: 0, g: 0, b: 0, a: 255 }, width: 4 } };
    const s = straightenArrow(a);
    expect(s.via).toBeNull(); expect('via2' in s).toBe(false);
  });
  // Written by the Rust test (UPDATE_FIXTURES=1); absent until generated.
  const fixtures = import.meta.glob('../../../crates/sc-annotate/tests/fixtures/arrow_outline.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
  const fixture = Object.values(fixtures)[0];
  it.skipIf(!fixture)('matches the Rust fixture within 1e-6', () => {
    type Case = { name: string; start: Point; end: Point; via: Point | null; via2?: Point | null; width: number; outline: [number, number][] | null };
    const cases = JSON.parse(fixture) as Case[];
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      const got = arrowOutline(c.start, c.end, c.via, c.via2, c.width);
      if (!c.outline) { expect(got, c.name).toBeNull(); continue; }
      expect(got, c.name).toHaveLength(c.outline.length);
      c.outline.forEach(([x, y], i) => {
        expect(Math.abs(got![i].x - x), `${c.name}[${i}].x`).toBeLessThan(1e-6);
        expect(Math.abs(got![i].y - y), `${c.name}[${i}].y`).toBeLessThan(1e-6);
      });
    }
  });
});

describe('rotation', () => {
  const rect = { kind: 'rect' as const, id: 'r', bounds: { x: 0, y: 0, width: 100, height: 20 }, stroke: null, fill: { r: 1, g: 2, b: 3, a: 255 }, cornerRadius: 0, rotation: 90 };
  it('hit-testing and bounds follow the rotation around the pivot', () => {
    // center (50,10); rotated 90 deg clockwise it is 20 wide, 100 tall
    expect(hitTest(rect, { x: 50, y: 55 }, 0)).toBe(true);
    expect(hitTest(rect, { x: 90, y: 10 }, 0)).toBe(false);
    const b = annotationBounds(rect);
    expect(b.x).toBeCloseTo(40); expect(b.width).toBeCloseTo(20); expect(b.y).toBeCloseTo(-40); expect(b.height).toBeCloseTo(100);
  });
  it('rotatePoint is clockwise on screen', () => {
    const q = rotatePoint({ x: 1, y: 0 }, { x: 0, y: 0 }, 90);
    expect(q.x).toBeCloseTo(0); expect(q.y).toBeCloseTo(1);
  });
  it('text pivots on its position, emoji on its center', () => {
    const t = { kind: 'text' as const, id: 't', position: { x: 10, y: 10 }, content: 'x', color: rect.fill, size: 10, background: null, rotation: 180 };
    expect(pivotOf(t)).toEqual({ x: 10, y: 10 });
    const e = { kind: 'emoji' as const, id: 'e', center: { x: 50, y: 50 }, size: 20, glyph: '1f600', rotation: 90 };
    expect(pivotOf(e)).toEqual({ x: 50, y: 50 });
    expect(hitTest(e, { x: 55, y: 55 }, 0)).toBe(true);
    expect(translateAnnotation(e, 5, 5)).toMatchObject({ center: { x: 55, y: 55 } });
  });
  it('a bent arrow is hit along the curve, not the chord', () => {
    const a = { kind: 'arrow' as const, id: 'b', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, via: { x: 50, y: -40 }, stroke: { color: rect.fill, width: 4 } };
    expect(hitTest(a, { x: 50, y: -40 }, 1)).toBe(true);
    expect(hitTest(a, { x: 50, y: 0 }, 1)).toBe(false);
  });
  it('redactions are hit below everything else', () => {
    const red = { kind: 'redaction' as const, id: 'x', bounds: { x: 0, y: 0, width: 50, height: 50 }, method: 'solid' as const };
    const top = { kind: 'rect' as const, id: 'f', bounds: { x: 0, y: 0, width: 50, height: 50 }, stroke: null, fill: rect.fill, cornerRadius: 0 };
    expect(hitTopmost([top, red], { x: 25, y: 25 }, 0)?.id).toBe('f');
    expect(hitTopmost([red, top], { x: 25, y: 25 }, 0)?.id).toBe('f');
    expect(hitTopmost([red], { x: 25, y: 25 }, 0)?.id).toBe('x');
    const img = { kind: 'image' as const, id: 'im', bounds: { x: 0, y: 0, width: 50, height: 50 }, src: 'data:image/png;base64,AA' };
    expect(hitTopmost([red, img], { x: 25, y: 25 }, 0)?.id).toBe('x'); // image layers sit below redactions
  });
  it('paint order: pixelate, then solid, then the rest (stable)', () => {
    const mk = (id: string, method: 'solid' | 'pixelate') => ({ kind: 'redaction' as const, id, bounds: { x: 0, y: 0, width: 1, height: 1 }, method });
    const order = paintOrder([rect, mk('s1', 'solid'), mk('p1', 'pixelate'), { ...rect, id: 'r2' }, mk('p2', 'pixelate')]).map((a) => a.id);
    expect(order).toEqual(['p1', 'p2', 's1', 'r', 'r2']);
  });
  it('paint order: image layers first (array order), then redactions, then the rest', () => {
    const img = (id: string) => ({ kind: 'image' as const, id, bounds: { x: 0, y: 0, width: 1, height: 1 }, src: 'data:image/png;base64,AA' });
    const red = { kind: 'redaction' as const, id: 's1', bounds: { x: 0, y: 0, width: 1, height: 1 }, method: 'solid' as const };
    const order = paintOrder([rect, img('i1'), red, img('i2')]).map((a) => a.id);
    expect(order).toEqual(['i1', 'i2', 's1', 'r']);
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

describe('link notes', () => {
  const note: Annotation = { kind: 'highlight', id: 'n', bounds: { x: 0, y: 0, width: 100, height: 20 }, color: { r: 0, g: 0, b: 0, a: 0 }, link: { url: 'https://a.b/' } };
  const plain: Annotation = { ...note, id: 'h', link: undefined, color: { r: 255, g: 204, b: 0, a: 115 } };
  it('are never hit, so they cannot be picked, hovered or selected', () => {
    expect(hitTest(note, { x: 50, y: 10 }, 4)).toBe(false);
    expect(hitTest(plain, { x: 50, y: 10 }, 4)).toBe(true);
    expect(hitTopmost([plain, note], { x: 50, y: 10 }, 4)).toBe(plain);
    expect(hitTopmost([note], { x: 50, y: 10 }, 4)).toBeNull();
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

describe('line (arrow with head: false)', () => {
  const line: Annotation = { kind: 'arrow', id: 'l', start: { x: 10, y: 20 }, end: { x: 110, y: 20 }, stroke: { color: { r: 0, g: 0, b: 0, a: 255 }, width: 6 }, head: false };
  it('body box is the centerline padded by half the width', () => {
    expect(bodyBox(line)).toEqual({ x: 7, y: 17, width: 106, height: 6 });
  });
  it('hits within half the width plus tolerance, not an arrow\'s 0.75', () => {
    expect(hitTest(line, { x: 60, y: 22.5 }, 0)).toBe(true);
    expect(hitTest(line, { x: 60, y: 24 }, 0)).toBe(false);
    expect(hitTest(line, { x: 60, y: 26 }, 3)).toBe(true);
  });
  it('is not discarded as zero-height: bounds keep the width', () => {
    expect(annotationBounds(line).height).toBeGreaterThan(0);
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
    for (const k of ['arrow', 'text', 'rect', 'stamp', 'marker', 'pen', 'redaction', 'emoji']) expect(kinds.has(k as never)).toBe(true);
    expect(d.some((a) => a.kind === 'redaction' && a.method === 'pixelate')).toBe(true);
    expect(d.some((a) => a.kind === 'stamp' && a.label === 'Approved')).toBe(true);
    expect(d.some((a) => a.kind === 'arrow' && a.via)).toBe(true);
    expect(d.some((a) => a.kind === 'text' && a.rotation)).toBe(true);
    expect(d.some((a) => a.kind === 'rect' && a.outline?.a === 255 && a.outline.r === 0)).toBe(true);
  });
});

describe('image annotation', () => {
  const img: Annotation = { kind: 'image', id: 'i', bounds: { x: 100, y: 100, width: 80, height: 40 }, src: 'data:image/png;base64,AAAA' };
  it('its body is exactly its bounds and it pivots on the center', () => {
    expect(bodyBox(img)).toEqual({ x: 100, y: 100, width: 80, height: 40 });
    expect(pivotOf(img)).toEqual({ x: 140, y: 120 });
    expect(annotationBounds({ ...img, rotation: 90 } as Annotation)).toMatchObject({ x: 120, y: 80, width: 40, height: 80 });
  });
  it('anything inside the box hits, like a filled rectangle, and it honors rotation', () => {
    expect(hitTest(img, { x: 140, y: 120 }, 0)).toBe(true);
    expect(hitTest(img, { x: 99, y: 120 }, 0)).toBe(false);
    expect(hitTest(img, { x: 97, y: 120 }, 4)).toBe(true);
    const turned = { ...img, rotation: 90 } as Annotation; // now 40 wide, 80 tall around (140, 120)
    expect(hitTest(turned, { x: 140, y: 85 }, 0)).toBe(true);
    expect(hitTest(turned, { x: 105, y: 120 }, 0)).toBe(false);
  });
  it('translates by moving its bounds', () => {
    expect(translateAnnotation(img, 5, -10)).toMatchObject({ kind: 'image', bounds: { x: 105, y: 90, width: 80, height: 40 } });
  });
  it('sits below every other annotation (it is part of the picture), whatever the array order', () => {
    const under: Annotation = { kind: 'rect', id: 'r', bounds: { x: 100, y: 100, width: 80, height: 40 }, stroke: null, fill: { r: 1, g: 2, b: 3, a: 255 }, cornerRadius: 0 };
    expect(hitTopmost([under, img], { x: 120, y: 110 }, 0)?.id).toBe('r');
    expect(hitTopmost([img, under], { x: 120, y: 110 }, 0)?.id).toBe('r');
  });
});

describe('triangle', () => {
  const C = { r: 0, g: 0, b: 0, a: 255 };
  const corners = (t: { bounds: { x: number; y: number; width: number; height: number }; rotation: number; apex: number }) =>
    trianglePoints(t.bounds, t.apex).map((p) => rotatePoint(p, rectCenter(t.bounds), t.rotation));
  const near = (got: Point[], want: Point[]) => { for (const w of want) expect(Math.min(...got.map((g) => Math.hypot(g.x - w.x, g.y - w.y)))).toBeLessThan(1e-6); };
  it('box, rotation and top corner give back any three corners', () => {
    const cases = [[[50, 0], [100, 80], [0, 80]], [[50, 80], [100, 0], [0, 0]], [[0, 0], [30, 90], [-70, 40]], [[340, 0], [0, 100], [300, 100]], [[-40, 0], [0, 100], [300, 100]]];
    for (const c of cases) {
      const [a, b, d] = c.map(([x, y]) => ({ x, y }));
      for (const [t, p, q] of [[a, b, d], [a, d, b], [b, d, a], [d, a, b]]) {
        const fit = triangleFrom(t, p, q);
        expect(fit.apex).toBeGreaterThanOrEqual(0); expect(fit.apex).toBeLessThanOrEqual(1);
        near(corners(fit), [a, b, d]);
      }
    }
  });
  it('is hit on its sides, inside only when filled, never in the corners of its box', () => {
    const a = { kind: 'triangle' as const, id: 't', bounds: { x: 0, y: 0, width: 100, height: 100 }, stroke: { color: C, width: 4 }, fill: null };
    expect(hitTest(a, { x: 25, y: 50 }, 2)).toBe(true);
    expect(hitTest(a, { x: 50, y: 60 }, 2)).toBe(false);
    expect(hitTest({ ...a, fill: C }, { x: 50, y: 60 }, 2)).toBe(true);
    expect(hitTest({ ...a, fill: C }, { x: 5, y: 5 }, 2)).toBe(false);
    expect(hitTest({ ...a, fill: C, rotation: 180 }, { x: 5, y: 5 }, 2)).toBe(true);
  });
  it('follows an image edit corner by corner, also mirrored', () => {
    const a = { kind: 'triangle' as const, id: 't', bounds: { x: 10, y: 20, width: 100, height: 60 }, apex: 0.2, rotation: 25, stroke: { color: C, width: 4 }, fill: null };
    const maps: ((p: Point) => Point)[] = [(p) => ({ x: 300 - p.x, y: p.y }), (p) => ({ x: p.x, y: 200 - p.y }), (p) => ({ x: 200 - p.y, y: p.x }), (p) => ({ x: 2 * p.x, y: 3 * p.y })];
    for (const m of maps) {
      const b = mapAnnotation(a, m);
      if (b.kind !== 'triangle') throw new Error('kind');
      near(corners({ bounds: b.bounds, rotation: b.rotation ?? 0, apex: b.apex ?? 0.5 }), corners(a).map(m));
    }
  });
});
