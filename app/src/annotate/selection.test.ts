import { describe, expect, it } from 'vitest';
import type { Annotation, Color } from '../lib/types';
import { arrangeList } from './arrange';
import { rectCenter, rotatePoint, trianglePoints } from './geometry';
import { measureText } from './measure';
import {
  applyHandleDrag, hitSelectionHandle, marqueeIds, moveArrowEnd, selectionCenter, selectionFrame, selectionHandles, type HandleDrag,
} from './selection';

const C: Color = { r: 1, g: 2, b: 3, a: 255 };
const rect = (id: string, x: number, rotation?: number): Annotation =>
  ({ kind: 'rect', id, bounds: { x, y: 0, width: 40, height: 20 }, stroke: null, fill: C, cornerRadius: 0, ...(rotation ? { rotation } : {}) });
const arrow: Extract<Annotation, { kind: 'arrow' }> = { kind: 'arrow', id: 'ar', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, via: { x: 50, y: 30 }, stroke: { color: C, width: 4 } };
const text: Annotation = { kind: 'text', id: 't', position: { x: 10, y: 10 }, content: 'abc', color: C, size: 10, background: null };
const drag = (base: Annotation[], ids: string[], shift = false): HandleDrag => {
  const sel = base.filter((a) => ids.includes(a.id));
  return { base, ids: new Set(ids), frame: selectionFrame(sel, measureText), center: selectionCenter(sel, measureText), start: { x: 0, y: 0 }, shift };
};

describe('arrangeList', () => {
  const l = ['a', 'b', 'c', 'd'].map((id) => rect(id, 0));
  const ids = (xs: Annotation[]) => xs.map((a) => a.id).join('');
  it('front, back, forward, backward keep the relative order', () => {
    expect(ids(arrangeList(l, new Set(['a', 'c']), 'front'))).toBe('bdac');
    expect(ids(arrangeList(l, new Set(['b', 'd']), 'back'))).toBe('bdac');
    expect(ids(arrangeList(l, new Set(['a', 'b']), 'forward'))).toBe('cabd');
    expect(ids(arrangeList(l, new Set(['c', 'd']), 'backward'))).toBe('acdb');
    expect(ids(arrangeList(l, new Set(['d']), 'forward'))).toBe('abcd');
  });
});

describe('selection handles', () => {
  it('a box gets 8 resize handles and a rotate handle 24 screen px above', () => {
    const h = selectionHandles([rect('r', 0)], 2, measureText);
    expect(h.filter((x) => x.kind.k === 'resize')).toHaveLength(8);
    const rot = h.find((x) => x.kind.k === 'rotate')!;
    expect(rot.at.x).toBeCloseTo(20); expect(rot.at.y).toBeCloseTo(-12);
  });
  it('text, multi-selection and pen get 4 uniform-scale corners plus rotate', () => {
    expect(selectionHandles([text], 1, measureText).filter((x) => x.kind.k === 'scale')).toHaveLength(4);
    const m = selectionHandles([rect('a', 0), rect('b', 100)], 1, measureText);
    expect(m.filter((x) => x.kind.k === 'scale')).toHaveLength(4);
    expect(m.some((x) => x.kind.k === 'rotate')).toBe(true);
  });
  it('a redaction has no rotate handle; an arrow has ends and a bend at the curve midpoint', () => {
    const red: Annotation = { kind: 'redaction', id: 'x', bounds: { x: 0, y: 0, width: 10, height: 10 }, method: 'solid' };
    expect(selectionHandles([red], 1, measureText).some((x) => x.kind.k === 'rotate')).toBe(false);
    const h = selectionHandles([arrow], 1, measureText);
    expect(h.map((x) => x.kind.k)).toEqual(['end', 'end', 'bend']);
    expect(h[2].at).toEqual({ x: 50, y: 30 });
  });
  it('handles of a rotated box sit on the rotated corners and hit tolerance is in screen px', () => {
    const r = rect('r', 0, 90); // center (20,10): corner nw (0,0) -> (30,-10)
    const h = selectionHandles([r], 1, measureText);
    const nw = h.find((x) => x.kind.k === 'resize' && x.kind.h === 'nw')!;
    expect(nw.at.x).toBeCloseTo(30); expect(nw.at.y).toBeCloseTo(-10);
    expect(hitSelectionHandle(h, { x: 30 + 9, y: -10 }, 1)).toBe(nw);
    expect(hitSelectionHandle(h, { x: 30 + 9, y: -10 }, 4)).toBeNull();
  });
});

describe('handle drags', () => {
  it('resizing a rotated box keeps the opposite corner fixed in the document', () => {
    const r = rect('r', 0, 90);
    const before = selectionHandles([r], 1, measureText).find((x) => x.kind.k === 'resize' && x.kind.h === 'nw')!.at;
    const sw = selectionHandles([r], 1, measureText).find((x) => x.kind.k === 'resize' && x.kind.h === 'se')!.at;
    const out = applyHandleDrag({ k: 'resize', h: 'se' }, drag([r], ['r']), { x: sw.x, y: sw.y + 10 });
    const h = selectionHandles(out, 1, measureText);
    const nw = h.find((x) => x.kind.k === 'resize' && x.kind.h === 'nw')!.at;
    expect(nw.x).toBeCloseTo(before.x); expect(nw.y).toBeCloseTo(before.y);
    expect(out[0]).toMatchObject({ rotation: 90 });
  });
  it('scale handle with ⌥ scales sizes about the center', () => {
    const d = { ...drag([text], ['t']), alt: true }; d.start = { x: d.center.x + 10, y: d.center.y };
    const out = applyHandleDrag({ k: 'scale', h: 'se' }, d, { x: d.center.x + 20, y: d.center.y })[0];
    expect(out).toMatchObject({ kind: 'text' });
    expect((out as { size: number }).size).toBeCloseTo(20);
  });
  it('a corner scale keeps the opposite corner fixed', () => {
    const e: Annotation = { kind: 'emoji', id: 'e', center: { x: 50, y: 50 }, size: 20, glyph: '1f600' };
    const corner = (list: Annotation[], h: string) => selectionHandles(list, 1, measureText).find((x) => x.kind.k === 'scale' && x.kind.h === h)!.at;
    const d = drag([e], ['e']); d.start = corner([e], 'se');
    expect(d.start).toEqual({ x: 60, y: 60 });
    const out = applyHandleDrag({ k: 'scale', h: 'se' }, d, { x: 80, y: 80 });
    expect(out[0]).toMatchObject({ size: 40, center: { x: 60, y: 60 } });
    expect(corner(out, 'nw')).toEqual({ x: 40, y: 40 });
  });
  it('a corner scale of a rotated emoji keeps the opposite corner fixed in the document', () => {
    const e: Annotation = { kind: 'emoji', id: 'e', center: { x: 50, y: 50 }, size: 20, glyph: '1f600', rotation: 30 };
    const corner = (list: Annotation[], h: string) => selectionHandles(list, 1, measureText).find((x) => x.kind.k === 'scale' && x.kind.h === h)!.at;
    const nw = corner([e], 'nw'), se = corner([e], 'se');
    const d = drag([e], ['e']); d.start = se;
    const out = applyHandleDrag({ k: 'scale', h: 'se' }, d, { x: nw.x + (se.x - nw.x) * 1.5, y: nw.y + (se.y - nw.y) * 1.5 });
    expect((out[0] as { size: number }).size).toBeCloseTo(30);
    const after = corner(out, 'nw');
    expect(after.x).toBeCloseTo(nw.x); expect(after.y).toBeCloseTo(nw.y);
  });
  it('rotate handle rotates around the center; shift snaps to 15 degrees', () => {
    const r = rect('r', 0);
    const d = drag([r], ['r']); d.start = { x: 20, y: -14 };
    const free = applyHandleDrag({ k: 'rotate' }, d, { x: 34, y: 10 })[0] as { rotation: number };
    expect(free.rotation).toBeCloseTo(90);
    const snapped = applyHandleDrag({ k: 'rotate' }, { ...d, shift: true }, { x: 20 + 24 * Math.sin(0.5), y: 10 - 24 * Math.cos(0.5) })[0] as { rotation: number };
    expect(snapped.rotation % 15).toBe(0);
  });
  it('dragging an arrow end keeps the bend at the same place relative to the chord', () => {
    const moved = moveArrowEnd(arrow, 'end', { x: 200, y: 0 }) as typeof arrow;
    expect(moved.via!.x).toBeCloseTo(100); expect(moved.via!.y).toBeCloseTo(30 * 2 * 0 + 60);
    const turned = moveArrowEnd(arrow, 'end', { x: 0, y: 100 }) as typeof arrow;
    // chord rotated 90 deg clockwise: via (50, 30) -> (-30, 50)
    expect(turned.via!.x).toBeCloseTo(-30); expect(turned.via!.y).toBeCloseTo(50);
    expect(moveArrowEnd({ ...arrow, via: null }, 'start', { x: 5, y: 5 })).toMatchObject({ start: { x: 5, y: 5 }, via: null });
  });
  it('a second bend has its own handle, follows a dragged end, and is moved alone', () => {
    const two = { ...arrow, via: { x: 25, y: 30 }, via2: { x: 75, y: -30 } };
    const h = selectionHandles([two], 1, measureText).filter((x) => x.kind.k === 'bend');
    expect(h.map((x) => x.at)).toEqual([two.via, two.via2]);
    expect(applyHandleDrag(h[1].kind, drag([two], ['ar']), { x: 80, y: -50 })[0]).toMatchObject({ via: two.via, via2: { x: 80, y: -50 } });
    expect(applyHandleDrag(h[0].kind, drag([two], ['ar']), { x: 20, y: 50 })[0]).toMatchObject({ via: { x: 20, y: 50 }, via2: two.via2 });
    const moved = moveArrowEnd(two, 'end', { x: 200, y: 0 }) as typeof two;
    expect(moved.via2.x).toBeCloseTo(150); expect(moved.via2.y).toBeCloseTo(-60);
    expect('via2' in moveArrowEnd(arrow, 'end', { x: 200, y: 0 })).toBe(false);
  });
  it('the bend handle sets via', () => {
    const out = applyHandleDrag({ k: 'bend' }, drag([arrow], ['ar']), { x: 40, y: -20 })[0] as typeof arrow;
    expect(out.via).toEqual({ x: 40, y: -20 });
  });
});

describe('top corner of a triangle', () => {
  type Triangle = Extract<Annotation, { kind: 'triangle' }>;
  const tri = (extra: Partial<Triangle> = {}): Triangle => ({ kind: 'triangle', id: 't', bounds: { x: 0, y: 0, width: 100, height: 60 }, stroke: { color: C, width: 4 }, fill: null, ...extra });
  const corners = (a: Triangle) => trianglePoints(a.bounds, a.apex).map((p) => rotatePoint(p, rectCenter(a.bounds), a.rotation ?? 0));
  const to = (a: Triangle, p: { x: number; y: number }, shift = false) => applyHandleDrag({ k: 'top' }, drag([a], ['t'], shift), p)[0] as Triangle;
  const has = (a: Triangle, p: { x: number; y: number }) => expect(Math.min(...corners(a).map((c) => Math.hypot(c.x - p.x, c.y - p.y)))).toBeLessThan(1e-6);

  it('has a handle on it, in place of the resize handle it covers', () => {
    const kinds = (a: Triangle) => selectionHandles([a], 1, measureText).flatMap((x) => (x.kind.k === 'resize' ? [x.kind.h] : []));
    const top = (a: Triangle) => selectionHandles([a], 1, measureText).find((x) => x.kind.k === 'top')!.at;
    expect(top(tri())).toEqual({ x: 50, y: 0 }); expect(kinds(tri())).not.toContain('n'); expect(kinds(tri())).toHaveLength(7);
    expect(top(tri({ apex: 0.25 }))).toEqual({ x: 25, y: 0 }); expect(kinds(tri({ apex: 0.25 }))).toHaveLength(8);
    expect(kinds(tri({ apex: 0 }))).not.toContain('nw');
    expect(selectionHandles([rect('r', 0)], 1, measureText).some((x) => x.kind.k === 'top')).toBe(false);
  });
  it('slides left and right over the base, which stays in place', () => {
    expect(to(tri(), { x: 20, y: 0 })).toEqual(tri({ apex: 0.2 }));
    expect(to(tri({ apex: 0.2 }), { x: 50, y: 0 })).toEqual(tri());
    expect(to(tri(), { x: 80, y: -40 })).toEqual(tri({ apex: 0.8, bounds: { x: 0, y: -40, width: 100, height: 100 } }));
  });
  it('keeps the height with Shift', () => {
    expect(to(tri(), { x: 20, y: -35 }, true)).toEqual(tri({ apex: 0.2 }));
  });
  it('follows the pointer anywhere, turned or not, the two other corners fixed', () => {
    for (const a of [tri(), tri({ rotation: 30, apex: 0.3 })]) {
      const [, r, l] = corners(a);
      for (const p of [{ x: 160, y: 5 }, { x: -70, y: 20 }, { x: 40, y: 130 }]) {
        const b = to(a, p);
        for (const q of [p, r, l]) has(b, q);
        expect(b.stroke).toEqual(a.stroke);
      }
    }
  });
});

describe('marquee', () => {
  it('selects annotations whose bounds intersect it', () => {
    const l = [rect('a', 0), rect('b', 100), rect('c', 300, 45)];
    expect(marqueeIds(l, { x: 30, y: 5, width: 80, height: 5 }, measureText)).toEqual(['a', 'b']);
    expect(marqueeIds(l, { x: 297, y: 0, width: 2, height: 5 }, measureText)).toEqual(['c']);
    expect(marqueeIds(l, { x: 500, y: 0, width: 5, height: 5 }, measureText)).toEqual([]);
  });
  it('skips link notes, which are not annotations for the user', () => {
    const l: Annotation[] = [rect('a', 0), { kind: 'highlight', id: 'n', bounds: { x: 0, y: 0, width: 40, height: 20 }, color: { r: 0, g: 0, b: 0, a: 0 }, link: { url: 'https://a.b/' } }];
    expect(marqueeIds(l, { x: 5, y: 5, width: 5, height: 5 }, measureText)).toEqual(['a']);
  });
});

describe('image handles', () => {
  const img: Annotation = { kind: 'image', id: 'i', bounds: { x: 0, y: 0, width: 80, height: 40 }, src: 'data:image/png;base64,AAAA' };
  const handle = (kind: string, h?: string) => selectionHandles([img], 1, measureText).find((x) => x.kind.k === kind && (!h || (x.kind as { h?: string }).h === h))!;
  const bounds = (out: Annotation[]) => (out[0] as Extract<Annotation, { kind: 'image' }>).bounds;
  it('has resize handles all round and a rotate handle', () => {
    expect(selectionHandles([img], 1, measureText).filter((x) => x.kind.k === 'resize')).toHaveLength(8);
    expect(handle('rotate')).toBeTruthy();
  });
  it('a corner handle keeps the aspect ratio, the opposite corner fixed', () => {
    const out = applyHandleDrag({ k: 'resize', h: 'se' }, drag([img], ['i']), { x: 160, y: 50 });
    expect(bounds(out)).toMatchObject({ x: 0, y: 0, width: 160, height: 80 });
  });
  it('Shift on a corner handle frees the ratio', () => {
    const out = applyHandleDrag({ k: 'resize', h: 'se' }, drag([img], ['i'], true), { x: 160, y: 50 });
    expect(bounds(out)).toMatchObject({ x: 0, y: 0, width: 160, height: 50 });
  });
  it('an edge handle stretches one side only', () => {
    const out = applyHandleDrag({ k: 'resize', h: 'e' }, drag([img], ['i']), { x: 120, y: 33 });
    expect(bounds(out)).toMatchObject({ x: 0, y: 0, width: 120, height: 40 });
  });
  it('a rotated image keeps its ratio in its own axes', () => {
    const turned = { ...img, rotation: 90 } as Annotation; // center (40, 20): 40 wide, 80 tall on screen
    const se = selectionHandles([turned], 1, measureText).find((x) => x.kind.k === 'resize' && (x.kind as { h?: string }).h === 'se')!.at;
    const out = applyHandleDrag({ k: 'resize', h: 'se' }, drag([turned], ['i']), { x: se.x - 40, y: se.y + 10 });
    const b = bounds(out);
    expect(b.width / b.height).toBeCloseTo(2);
    expect(out[0]).toMatchObject({ rotation: 90 });
  });
  it('the rotate handle turns it', () => {
    const d = drag([img], ['i']); d.start = { x: 40, y: -24 };
    const out = applyHandleDrag({ k: 'rotate' }, d, { x: 64, y: 20 })[0] as { rotation: number };
    expect(out.rotation).toBeCloseTo(90);
  });
});
