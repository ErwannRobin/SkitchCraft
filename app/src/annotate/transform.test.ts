import { describe, expect, it } from 'vitest';
import type { Annotation, Color, EditOp } from '../lib/types';
import { editPointMap, homography, isAffineOn, mapAnnotation, rotateAnnotation, scaleAnnotation } from './transform';

const C: Color = { r: 240, g: 50, b: 110, a: 255 };
const stroke = { color: C, width: 4 };
const sample = (): Annotation[] => [
  { kind: 'arrow', id: 'a', start: { x: 10, y: 20 }, end: { x: 90, y: 60 }, via: { x: 40, y: 20 }, stroke },
  { kind: 'rect', id: 'r', bounds: { x: 20, y: 30, width: 50, height: 20 }, stroke, fill: null, cornerRadius: 6 },
  { kind: 'ellipse', id: 'e', bounds: { x: 5, y: 5, width: 30, height: 10 }, stroke: null, fill: C, rotation: 20 },
  { kind: 'text', id: 't', position: { x: 12, y: 44 }, content: 'hi', color: C, size: 12, background: null, rotation: -10 },
  { kind: 'marker', id: 'm', position: { x: 70, y: 70 }, number: 2, color: C, radius: 8 },
  { kind: 'stamp', id: 's', position: { x: 30, y: 80 }, symbol: 'star', color: C, radius: 9, label: null },
  { kind: 'emoji', id: 'j', center: { x: 55, y: 15 }, size: 24, glyph: '1f600', rotation: 35 },
  { kind: 'highlight', id: 'h', bounds: { x: 60, y: 10, width: 30, height: 12 }, color: { ...C, a: 115 } },
  { kind: 'redaction', id: 'x', bounds: { x: 1, y: 2, width: 20, height: 10 }, method: 'solid' },
  { kind: 'pen', id: 'p', points: [{ x: 3, y: 4 }, { x: 30, y: 40 }, { x: 60, y: 8 }], stroke, highlighter: false },
];
const SIZE = { width: 120, height: 100 };

/** Compare two annotation lists numerically (floating point tolerance), ignoring rotation 0 vs absent. */
function expectClose(got: unknown, want: unknown, path = '') {
  if (typeof want === 'number' && typeof got === 'number') { expect(got, path).toBeCloseTo(want, 6); return; }
  if (Array.isArray(want)) { (want as unknown[]).forEach((w, i) => expectClose((got as unknown[])[i], w, `${path}[${i}]`)); return; }
  if (want && typeof want === 'object') {
    const g = got as Record<string, unknown>;
    for (const [k, v] of Object.entries(want)) expectClose(k === 'rotation' ? g[k] ?? 0 : g[k], v, `${path}.${k}`);
    return;
  }
  expect(got, path).toEqual(want);
}

function turn(list: Annotation[], q: 1 | 2 | 3, before: { width: number; height: number }) {
  const after = q === 2 ? before : { width: before.height, height: before.width };
  const map = editPointMap({ op: 'rotate', quarterTurns: q }, before, after)!;
  return { list: list.map((a) => mapAnnotation(a, map)), after };
}

describe('editPointMap and mapAnnotation', () => {
  it('four quarter turns are the identity', () => {
    let list = sample(), size = SIZE;
    for (let i = 0; i < 4; i++) { const r = turn(list, 1, size); list = r.list; size = r.after; }
    expectClose(list, sample());
  });
  it('a half turn equals two quarter turns', () => {
    const two = turn(turn(sample(), 1, SIZE).list, 1, { width: SIZE.height, height: SIZE.width });
    expectClose(turn(sample(), 2, SIZE).list, two.list);
  });
  it('quarter turns send the top-left corner to the top-right and fold rotation into the box', () => {
    const map = editPointMap({ op: 'rotate', quarterTurns: 1 }, SIZE, { width: 100, height: 120 })!;
    expect(map({ x: 0, y: 0 })).toEqual({ x: 100, y: 0 });
    const r = mapAnnotation(sample()[1], map);
    expect(r).toMatchObject({ kind: 'rect', bounds: { width: 20, height: 50 }, cornerRadius: 6 });
    expect((r as { rotation?: number }).rotation ?? 0).toBeCloseTo(0);
    // a rotated text turns with the image
    expect((mapAnnotation(sample()[3], map) as { rotation: number }).rotation).toBeCloseTo(80);
  });
  it('flipping twice is the identity', () => {
    for (const axis of ['horizontal', 'vertical'] as const) {
      const map = editPointMap({ op: 'flip', axis }, SIZE, SIZE)!;
      expectClose(sample().map((a) => mapAnnotation(mapAnnotation(a, map), map)), sample());
    }
  });
  it('a flip keeps a rotated text readable and its box over the same pixels', () => {
    for (const axis of ['horizontal', 'vertical'] as const) {
      const map = editPointMap({ op: 'flip', axis }, SIZE, SIZE)!;
      const src = sample()[3] as Extract<Annotation, { kind: 'text' }>;
      const t = mapAnnotation(src, map) as Extract<Annotation, { kind: 'text' }>;
      expect(t.rotation).toBeCloseTo(10);
      const w = src.content.length * src.size * 0.58, h = 1.25 * src.size; // approximate measure outside the browser
      const r0 = (-10 * Math.PI) / 180, u = { x: Math.cos(r0), y: Math.sin(r0) }, v = { x: -u.y, y: u.x };
      const r1 = (10 * Math.PI) / 180, u2 = { x: Math.cos(r1), y: Math.sin(r1) }, v2 = { x: -u2.y, y: u2.x };
      for (const [i, k] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const c = map({ x: src.position.x + i * w * u.x + k * h * v.x, y: src.position.y + i * w * u.y + k * h * v.y });
        const d = { x: c.x - t.position.x, y: c.y - t.position.y };
        const along = d.x * u2.x + d.y * u2.y, down = d.x * v2.x + d.y * v2.y;
        expect(along).toBeGreaterThan(-1e-6); expect(along).toBeLessThan(w + 1e-6);
        expect(down).toBeGreaterThan(-1e-6); expect(down).toBeLessThan(h + 1e-6);
      }
    }
  });
  it('upscale doubles positions and sizes', () => {
    const map = editPointMap({ op: 'upscale', factor: 2 }, SIZE, { width: 240, height: 200 })!;
    const [arrow, rect, , text, marker, , emoji, , , pen] = sample().map((a) => mapAnnotation(a, map));
    expect(arrow).toMatchObject({ start: { x: 20, y: 40 }, via: { x: 80, y: 40 }, stroke: { width: 8 } });
    expect(rect).toMatchObject({ bounds: { x: 40, y: 60, width: 100, height: 40 }, cornerRadius: 12, stroke: { width: 8 } });
    expect(text).toMatchObject({ size: 24, position: { x: 24, y: 88 } });
    expect(marker).toMatchObject({ radius: 16 });
    expect(emoji).toMatchObject({ size: 48, center: { x: 110, y: 30 } });
    expect(pen).toMatchObject({ stroke: { width: 8 } });
  });
  it('crop and extend translate; crop snaps outward', () => {
    const crop = editPointMap({ op: 'crop', rect: { x: 10.4, y: 20.6, width: 50, height: 50 } }, SIZE, { width: 51, height: 51 })!;
    expect(crop({ x: 30, y: 40 })).toEqual({ x: 20, y: 20 });
    const ext = editPointMap({ op: 'extend', left: 5, top: 7, right: 0, bottom: 0 }, SIZE, { width: 125, height: 107 })!;
    expect(ext({ x: 1, y: 1 })).toEqual({ x: 6, y: 8 });
  });
  it('perspective maps the quad corners to the output rectangle', () => {
    const quad: EditOp = { op: 'perspective', quad: [{ x: 10, y: 5 }, { x: 110, y: 15 }, { x: 100, y: 95 }, { x: 0, y: 80 }] };
    const map = editPointMap(quad, SIZE, { width: 100, height: 80 })!;
    const out = quad.op === 'perspective' ? quad.quad.map(map) : [];
    [[0, 0], [100, 0], [100, 80], [0, 80]].forEach(([x, y], i) => { expect(out[i].x).toBeCloseTo(x, 6); expect(out[i].y).toBeCloseTo(y, 6); });
    expect(isAffineOn(map, { x: 0, y: 0, width: 120, height: 100 })).toBe(false);
    const arrow = mapAnnotation(sample()[0], map);
    expect(arrow.kind).toBe('arrow');
    expect((arrow as { stroke: { width: number } }).stroke.width).toBeGreaterThan(0);
  });
  it('red-eye and remove-background have no point map', () => {
    expect(editPointMap({ op: 'redEye', eyes: [] }, SIZE, SIZE)).toBeNull();
    expect(editPointMap({ op: 'removeBackground', method: 'auto' }, SIZE, SIZE)).toBeNull();
  });
  it('affine maps are recognised', () => {
    const r = { x: 0, y: 0, width: 120, height: 100 };
    expect(isAffineOn(editPointMap({ op: 'upscale', factor: 4 }, SIZE, SIZE)!, r)).toBe(true);
    expect(isAffineOn(editPointMap({ op: 'rotate', quarterTurns: 3 }, SIZE, SIZE)!, r)).toBe(true);
  });
  it('homography is null when degenerate', () => {
    const p = { x: 1, y: 1 };
    expect(homography([p, p, p, p], [p, p, p, p])).toBeNull();
  });
});

describe('rotate and scale about a pivot', () => {
  const o = { x: 0, y: 0 };
  it('rotates points and adds to rotation', () => {
    const [arrow, rect, , text] = sample();
    const a = rotateAnnotation(arrow, 90, o) as Extract<Annotation, { kind: 'arrow' }>;
    expect(a.start.x).toBeCloseTo(-20); expect(a.start.y).toBeCloseTo(10);
    const r = rotateAnnotation(rect, 90, { x: 45, y: 40 }) as Extract<Annotation, { kind: 'rect' }>;
    expect(r.rotation).toBe(90);
    expect(r.bounds.x + r.bounds.width / 2).toBeCloseTo(45); expect(r.bounds.y + r.bounds.height / 2).toBeCloseTo(40);
    expect((rotateAnnotation(text, 10, o) as { rotation?: number }).rotation ?? 0).toBeCloseTo(0);
    expect(rotateAnnotation(rotateAnnotation(rect, 30, o), -30, o)).toMatchObject({ bounds: rect.kind === 'rect' ? rect.bounds : null });
  });
  it('redactions never move, rotate or scale with the selection', () => {
    const red = sample()[8];
    expect(rotateAnnotation(red, 37, { x: 5, y: 5 })).toBe(red);
    expect(scaleAnnotation(red, 3, { x: 5, y: 5 })).toBe(red);
  });
  it('scales sizes but not stroke widths', () => {
    const [arrow, rect, , text, marker, , emoji] = sample();
    expect(scaleAnnotation(arrow, 2, o)).toMatchObject({ end: { x: 180, y: 120 }, stroke: { width: 4 } });
    expect(scaleAnnotation(rect, 2, o)).toMatchObject({ bounds: { x: 40, y: 60, width: 100, height: 40 }, cornerRadius: 12, stroke: { width: 4 } });
    expect(scaleAnnotation(text, 2, o)).toMatchObject({ size: 24, position: { x: 24, y: 88 } });
    expect(scaleAnnotation(marker, 0.5, o)).toMatchObject({ radius: 4 });
    expect(scaleAnnotation(emoji, 2, o)).toMatchObject({ size: 48 });
  });
});
