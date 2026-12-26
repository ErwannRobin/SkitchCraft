import { describe, expect, it } from 'vitest';
import type { Annotation, Rect } from '../lib/types';
import { movingBox, pictureCentre, pointTargets, scaleBox, snapGuides, snapMove, snapPoint, snapResize, snapScale, snapTargets } from './snap';

const BLACK = { r: 0, g: 0, b: 0, a: 255 };
const rect = (id: string, x: number, y: number, width = 100, height = 50, rotation?: number): Annotation =>
  ({ kind: 'rect', id, bounds: { x, y, width, height }, stroke: { color: BLACK, width: 4 }, fill: null, cornerRadius: 0, rotation });
const text = (id: string, x: number, y: number): Annotation =>
  ({ kind: 'text', id, position: { x, y }, content: 'Hello', color: BLACK, size: 20, background: null });
const arrow = (id: string): Annotation => ({ kind: 'arrow', id, start: { x: 0, y: 0 }, end: { x: 50, y: 50 }, stroke: { color: BLACK, width: 3 } });
const marker = (id: string, x: number, y: number): Annotation => ({ kind: 'marker', id, position: { x, y }, number: 1, color: BLACK, radius: 10 });
const stamp = (id: string, x: number, y: number): Annotation => ({ kind: 'stamp', id, position: { x, y }, symbol: 'check', color: BLACK, radius: 20, label: null });
const emoji = (id: string, x: number, y: number): Annotation => ({ kind: 'emoji', id, center: { x, y }, size: 30, glyph: '🙂' });
const T = (...rs: Rect[]) => rs.map((box) => ({ box }));
const measure = (s: string, size: number) => s.length * size * 0.5;

describe('snapTargets', () => {
  it('snaps to every other unrotated text, shape, step number, stamp and emoji, whatever its kind', () => {
    const list = [rect('a', 0, 0), rect('b', 200, 0), { ...rect('c', 0, 200), kind: 'ellipse' } as Annotation, rect('d', 400, 0, 10, 10, 30),
      text('t', 0, 400), marker('m', 500, 500), stamp('s', 600, 600), emoji('e', 700, 700), arrow('x')];
    expect(snapTargets(list, new Set(['a']), measure, null)).toEqual(T(
      { x: 200, y: 0, width: 100, height: 50 }, { x: 0, y: 200, width: 100, height: 50 },
      { x: 0, y: 400, width: 50, height: expect.any(Number) },
      { x: 490, y: 490, width: 20, height: 20 }, { x: 580, y: 580, width: 40, height: 40 }, { x: 685, y: 685, width: 30, height: 30 },
    ));
  });
  it('a step number, stamp or emoji snaps too', () => {
    const list = [marker('m', 0, 0), rect('a', 100, 100)];
    expect(snapTargets(list, new Set(['m']), measure, null)).toEqual(T({ x: 100, y: 100, width: 100, height: 50 }));
    expect(snapTargets([emoji('e', 0, 0), text('t', 50, 50)], new Set(['e']), measure, null)).toHaveLength(1);
  });
  it('nothing to snap to when something else moves, or a moving element is rotated', () => {
    expect(snapTargets([rect('a', 0, 0), arrow('b'), rect('c', 200, 0)], new Set(['a', 'b']), measure, null)).toEqual([]);
    expect(snapTargets([rect('a', 0, 0, 100, 50, 15), rect('c', 200, 0)], new Set(['a']), measure, null)).toEqual([]);
  });
  it('anything moving snaps to the centre of the picture; texts and shapes snap to the others as well', () => {
    const pic = { x: 0, y: 0, width: 1000, height: 600 };
    expect(snapTargets([arrow('x'), rect('a', 0, 0)], new Set(['x']), measure, pic)).toEqual(pictureCentre(pic));
    expect(snapTargets([rect('a', 0, 0, 100, 50, 15), rect('c', 200, 0)], new Set(['a']), measure, pic)).toEqual(pictureCentre(pic));
    expect(snapTargets([rect('a', 0, 0), rect('c', 200, 0)], new Set(['a']), measure, pic)).toHaveLength(3);
  });
  it('the moving box spans the moving elements', () => {
    expect(movingBox([rect('a', 0, 0), rect('b', 200, 100), rect('c', 500, 500)], new Set(['a', 'b']), measure)).toEqual({ x: 0, y: 0, width: 300, height: 150 });
    expect(movingBox([rect('a', 0, 0)], new Set(), measure)).toBeNull();
  });
});

describe('snapMove', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 };
  it('lines up a left edge with a nearby left edge, and shows a guide', () => {
    const t = { x: 204, y: 300, width: 80, height: 40 };
    const r = snapMove(box, 200, 100, T(t), 6);
    expect(r.dx).toBe(204);
    expect(r.dy).toBe(100);
    expect(r.guides).toEqual([{ axis: 'x', at: 204, from: 100, to: 340 }]);
  });
  it('lines up centres and tops at once', () => {
    const t = { x: 300, y: 10, width: 60, height: 30 }; // centre x 330, top 10
    const r = snapMove(box, 283, 12, T(t), 6); // own centre at 333
    expect(r.dx).toBe(280);
    expect(r.dy).toBe(10);
    expect(r.guides.map((g) => [g.axis, g.at])).toEqual([['x', 330], ['y', 10]]);
  });
  it('does not snap beyond the tolerance', () => {
    const r = snapMove(box, 190, 100, T({ x: 300, y: 300, width: 10, height: 10 }), 6);
    expect(r).toEqual({ dx: 190, dy: 100, guides: [] });
  });
});

describe('snapping to the centre of the picture', () => {
  const pic = { x: 100, y: 50, width: 1000, height: 600 }; // centre (600, 350): a crop starts at (100, 50)
  const box = { x: 0, y: 0, width: 100, height: 50 };
  it('centres a box on the picture, with guides across it', () => {
    const r = snapMove(box, 553, 322, pictureCentre(pic), 6); // own centre at (603, 347)
    expect([r.dx, r.dy]).toEqual([550, 325]);
    expect(r.guides).toEqual([{ axis: 'x', at: 600, from: 50, to: 650 }, { axis: 'y', at: 350, from: 100, to: 1100 }]);
  });
  it('lines an edge up with a centre line, on that axis only', () => {
    const r = snapMove(box, 497, 52, pictureCentre(pic), 6); // right edge at 597 snaps to 600; top 52 is near the crop's top, which does not count
    expect([r.dx, r.dy]).toEqual([500, 52]);
    expect(r.guides.map((g) => g.axis)).toEqual(['x']);
  });
});

describe('snapResize', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 };
  it('snaps the dragged right edge to a nearby edge', () => {
    const r = snapResize(box, 'e', { x: 197, y: 20 }, T({ x: 200, y: 100, width: 50, height: 50 }), 6);
    expect(r.p).toEqual({ x: 200, y: 20 });
    expect(r.guides).toEqual([{ axis: 'x', at: 200, from: 0, to: 150 }]);
  });
  it('a side handle leaves the other axis alone, and fixed edges get no guide', () => {
    const r = snapResize(box, 'e', { x: 150, y: 3 }, T({ x: 0, y: 100, width: 260, height: 50 }), 6);
    expect(r.p).toEqual({ x: 150, y: 3 });
    expect(r.guides).toEqual([]);
  });
  it('a corner snaps both of its edges', () => {
    const r = snapResize(box, 'se', { x: 152, y: 98 }, T({ x: 150, y: 100, width: 20, height: 20 }), 6);
    expect(r.p).toEqual({ x: 150, y: 100 });
    expect(r.guides.map((g) => g.axis)).toEqual(['x', 'y']);
  });
});

describe('snapScale', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 }, c = { x: 50, y: 25 };
  it('scales so an edge lands on a nearby edge', () => {
    // at k = 2 the right edge is at 150; a target at 152 pulls it there
    const r = snapScale(box, c, 2, T({ x: 152, y: 200, width: 10, height: 10 }), 6);
    expect(scaleBox(box, c, r.k).x + scaleBox(box, c, r.k).width).toBeCloseTo(152);
    expect(r.guides.some((g) => g.axis === 'x' && Math.abs(g.at - 152) < 1e-6)).toBe(true);
  });
  it('keeps the scale when nothing is close', () => {
    expect(snapScale(box, c, 2, T({ x: 400, y: 400, width: 10, height: 10 }), 6)).toEqual({ k: 2, guides: [] });
  });
});

describe('snapGuides', () => {
  it('a guide spans every box that lines up', () => {
    const g = snapGuides({ x: 0, y: 100, width: 10, height: 10 }, T({ x: 0, y: 0, width: 5, height: 5 }, { x: -5, y: 300, width: 10, height: 10 }));
    expect(g).toEqual([{ axis: 'x', at: 0, from: 0, to: 310 }, { axis: 'x', at: 5, from: 0, to: 310 }]);
  });
});

describe('the points of the Measure tool', () => {
  it('snap to unrotated elements of every kind, and to the centre lines of the picture', () => {
    const redaction = { kind: 'redaction', id: 'r', bounds: { x: 5, y: 6, width: 7, height: 8 } } as unknown as Annotation;
    const picture = { x: 0, y: 0, width: 800, height: 600 };
    expect(pointTargets([rect('a', 200, 0), arrow('x'), redaction, rect('d', 400, 0, 10, 10, 30)], measure, picture)).toEqual([
      ...T({ x: 200, y: 0, width: 100, height: 50 }, { x: 0, y: 0, width: 50, height: 50 }, { x: 5, y: 6, width: 7, height: 8 }),
      ...pictureCentre(picture),
    ]);
  });
  const targets = T({ x: 100, y: 100, width: 100, height: 50 });
  it('go to the nearest edge or centre within the tolerance, one guide per axis', () => {
    expect(snapPoint({ x: 204, y: 121 }, targets, 6)).toEqual({ p: { x: 200, y: 125 }, guides: [{ axis: 'x', at: 200, from: 100, to: 150 }, { axis: 'y', at: 125, from: 100, to: 200 }] });
    expect(snapPoint({ x: 207, y: 300 }, targets, 6)).toEqual({ p: { x: 207, y: 300 }, guides: [] });
  });
  it('move along one axis only when the line is kept level', () => {
    const r = snapPoint({ x: 204, y: 121 }, targets, 6, 'x');
    expect(r.p).toEqual({ x: 200, y: 121 });
    expect(r.guides.map((g) => g.axis)).toEqual(['x']);
  });
});
