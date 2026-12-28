import { describe, expect, it } from 'vitest';
import type { Annotation, ImageSummary } from '../lib/types';
import { translateAnnotation } from './geometry';
import { cellsOf } from './LivePicture';
import { movedBy } from './movedBy';
import { measureText } from './measure';
import { paintStack, shownBehind } from './paintStack';

const RED = { r: 230, g: 40, b: 40, a: 255 };
const lens: Annotation = { kind: 'rect', id: 'm', bounds: { x: 100.3, y: 50.7, width: 200, height: 120 }, stroke: { color: RED, width: 4 }, fill: null, cornerRadius: 8, magnify: 2, glass: true };
const pen: Extract<Annotation, { kind: 'pen' }> = { kind: 'pen', id: 'p', highlighter: false, points: [{ x: 1.1, y: 2.2 }, { x: 5.3, y: 9.9 }], stroke: { color: RED, width: 4 } };
const text: Annotation = { kind: 'text', id: 't', position: { x: 3, y: 4 }, content: 'a', color: RED, size: 10, background: null };
const arrow: Annotation = { kind: 'arrow', id: 'w', start: { x: 0, y: 0 }, end: { x: 40, y: 10 }, stroke: { color: RED, width: 4 } };

describe('movedBy: what is painted is kept while only the place changes', () => {
  for (const a of [lens, pen, text, arrow]) it(`tells how far it moved: ${a.kind}`, () => {
    const d = movedBy(a, translateAnnotation(a, 17.13, -4.9));
    expect(d?.x).toBeCloseTo(17.13); expect(d?.y).toBeCloseTo(-4.9);
    expect(movedBy(a, a)).toEqual({ x: 0, y: 0 });
  });
  it('allows another zoom of a magnifier: its outline and its glass stay', () => {
    expect(movedBy(lens, { ...lens, magnify: 4 })).toEqual({ x: 0, y: 0 });
  });
  it('is null when it looks otherwise', () => {
    const b = lens.bounds;
    expect(movedBy(lens, { ...lens, bounds: { ...b, x: b.x + 5, width: b.width + 1 } })).toBeNull();
    expect(movedBy(lens, { ...lens, rotation: 5 })).toBeNull();
    expect(movedBy(lens, { ...lens, glass: false })).toBeNull();
    expect(movedBy(text, { ...text, content: 'b' })).toBeNull();
    expect(movedBy(arrow, { ...arrow, end: { x: 41, y: 10 } })).toBeNull();
    expect(movedBy(pen, { ...pen, points: [...pen.points, { x: 0, y: 0 }] })).toBeNull();
  });
});

describe('cellsOf: the cells a magnifier shows', () => {
  const doc = { width: 16000, height: 12000, tileSize: 512, levels: [0, 1, 2, 3, 4, 5].map((l) => ({ width: 16000 / 2 ** l, height: 12000 / 2 ** l })) } as unknown as ImageSummary;
  const covers = (r: { x: number; y: number; width: number; height: number }, px: number) => {
    const c = cellsOf(doc, r, px);
    expect(c.x0 * c.side).toBeLessThan(r.x); expect(c.y0 * c.side).toBeLessThan(r.y);
    expect(c.x1 * c.side).toBeGreaterThan(r.x + r.width); expect(c.y1 * c.side).toBeGreaterThan(r.y + r.height);
    return c;
  };
  it('cover it, at the level that suits the size on screen', () => {
    expect(covers({ x: 512, y: 1024, width: 512, height: 512 }, 1).level).toBe(0);
    expect(covers({ x: 700, y: 900, width: 500, height: 400 }, 6).level).toBe(0);
    expect(covers({ x: 700, y: 900, width: 3000, height: 2000 }, 0.25).level).toBe(2);
    covers({ x: -300, y: -200, width: 900, height: 700 }, 1);
  });
  it('are never too many: a large area is read from a coarser level', () => {
    const c = covers({ x: 0, y: 0, width: 16000, height: 12000 }, 2);
    expect((c.x1 - c.x0) * (c.y1 - c.y0)).toBeLessThanOrEqual(48);
    expect(c.level).toBeGreaterThan(0);
  });
});

describe('shownBehind with room', () => {
  it('has what a magnifier is about to show', () => {
    const near: Annotation = { kind: 'rect', id: 'n', bounds: { x: 262, y: 100, width: 10, height: 10 }, stroke: { color: RED, width: 1 }, fill: null, cornerRadius: 0 };
    const far: Annotation = { ...near, id: 'f', bounds: { x: 900, y: 100, width: 10, height: 10 } }, stack = paintStack([near, far, lens], {});
    expect(shownBehind(stack, measureText)[2]).toEqual([]);
    expect(shownBehind(stack, measureText, 0.5)[2]).toEqual([0]);
  });
});
