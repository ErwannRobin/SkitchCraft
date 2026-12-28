import { describe, expect, it } from 'vitest';
import type { Annotation, Point } from '../lib/types';
import { ARROW_WIDTH, rectCenter, rotatePoint, roundedCornerRadius, trianglePoints } from './geometry';
import { recognizeShape, smartAnnotation, type SmartShape } from './recognize';

/** A repeatable random number in -1..1. */
const noise = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s / 2147483647) * 2 - 1; }; };
const along = (corners: [number, number][], per = 24): Point[] => corners.slice(1).flatMap(([x, y], i) =>
  Array.from({ length: per }, (_, k) => ({ x: corners[i][0] + ((x - corners[i][0]) * k) / per, y: corners[i][1] + ((y - corners[i][1]) * k) / per })))
  .concat([{ x: corners[corners.length - 1][0], y: corners[corners.length - 1][1] }]);
/** An arc of an ellipse, in degrees. */
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n = 60): Point[] =>
  Array.from({ length: n + 1 }, (_, k) => { const a = ((from + ((to - from) * k) / n) * Math.PI) / 180; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });
/** An unsteady hand: a slow drift of `amount` px and a small jitter. */
const shaky = (p: Point[], amount: number, seed: number): Point[] => {
  const r = noise(seed), f = [r(), r(), r(), r()].map((v) => v * Math.PI);
  return p.map((q, i) => {
    const t = (i / p.length) * 2 * Math.PI;
    return { x: q.x + amount * (0.6 * Math.sin(2 * t + f[0]) + 0.4 * Math.sin(5 * t + f[1]) + 0.25 * r()), y: q.y + amount * (0.6 * Math.sin(3 * t + f[2]) + 0.4 * Math.sin(4 * t + f[3]) + 0.25 * r()) };
  });
};
/** A closed outline of a rounded rectangle, from the middle of its top side. */
const roundRect = (w: number, h: number, r: number): Point[] => [
  { x: w / 2, y: 0 }, ...arc(w - r, r, r, r, -90, 0, 10), ...arc(w - r, h - r, r, r, 0, 90, 10), ...arc(r, h - r, r, r, 90, 180, 10), ...arc(r, r, r, r, 180, 270, 10), { x: w / 2, y: 0 },
];
/** The closed path `p` started `part` of the way along. */
const startedAt = (p: Point[], part: number): Point[] => { const i = Math.floor(p.length * part); return [...p.slice(i, -1), ...p.slice(0, i + 1)]; };
const best = (p: Point[]): SmartShape | null => recognizeShape(p).best?.shape ?? null;
const SEEDS = [1, 7, 42, 99, 1234, 5555, 31337, 271828];

const RECT = along([[0, 0], [300, 0], [300, 160], [0, 160], [0, 0]]);
const SQUARE = along([[0, 0], [200, 0], [200, 190], [0, 190], [0, 0]]);
const OVAL = arc(150, 80, 150, 80, 0, 360);
const CIRCLE = arc(100, 100, 100, 95, 0, 360);

describe('recognizeShape', () => {
  it('knows the clean shapes', () => {
    expect(best(RECT)).toBe('rect');
    expect(best(SQUARE)).toBe('square');
    expect(best(OVAL)).toBe('ellipse');
    expect(best(CIRCLE)).toBe('circle');
    expect(best(along([[0, 0], [200, 60]]))).toBe('arrow');
  });

  it('knows shaky drawings, whatever the direction and the starting point', () => {
    for (const [name, path] of [['rect', RECT], ['ellipse', OVAL], ['circle', arc(100, 100, 100, 100, 0, 360)]] as const) {
      for (const seed of SEEDS) for (const part of [0, 0.2, 0.45, 0.8]) {
        const p = shaky(startedAt(path, part), 5, seed);
        expect(best(p), `${name} ${seed} ${part}`).toBe(name);
        expect(best([...p].reverse()), `${name} ${seed} ${part} reversed`).toBe(name);
      }
    }
  });

  it('knows a fast drawing with few points', () => {
    expect(best([[0, 0], [290, 6], [300, 158], [4, 164], [2, 5]].map(([x, y]) => ({ x, y })))).toBe('rect');
    expect(best(arc(100, 100, 100, 100, 10, 365, 14))).toBe('circle');
    expect(best([{ x: 0, y: 0 }, { x: 90, y: 40 }])).toBe('arrow');
  });

  it('takes a small gap or a small overlap for closed', () => {
    for (const to of [340, 350, 375, 400, 430]) expect(best(arc(100, 100, 100, 100, 0, to)), `circle to ${to}`).toBe('circle');
    expect(best(along([[0, 0], [300, 0], [300, 160], [0, 160], [0, 25]]))).toBe('rect'); // stops short
    expect(best(along([[0, 0], [300, 0], [300, 160], [0, 160], [0, 0], [40, 2]]))).toBe('rect'); // goes on
    expect(best(along([[0, 0], [300, 0], [300, 160], [0, 160], [0, -25]]))).toBe('rect'); // runs past the corner
  });

  it('gives the same result at any size', () => {
    for (const p of [RECT, OVAL, arc(100, 100, 100, 100, 0, 200), arc(100, 100, 100, 100, 0, 325), shaky(CIRCLE, 6, 3)]) {
      const a = recognizeShape(p), b = recognizeShape(p.map((q) => ({ x: 500 + q.x * 40, y: q.y * 40 - 90 })));
      expect(b.best?.shape).toBe(a.best?.shape);
      b.matches.forEach((m, i) => expect(m.score).toBeCloseTo(a.matches[i].score, 6));
    }
  });

  it('tells a "C" arrow from an oval, and keeps the drawing in between', () => {
    for (const to of [90, 180, 240, 290]) expect(best(arc(100, 100, 100, 100, 0, to)), `C of ${to}°`).toBe('arrow');
    for (const seed of SEEDS) expect(best(shaky(arc(100, 100, 120, 100, 20, 280), 4, seed))).toBe('arrow');
    expect(best(arc(100, 100, 100, 100, 0, 322))).toBeNull();
  });

  it('tells a rectangle with round corners from an oval', () => {
    for (const [w, h] of [[300, 160], [200, 200], [400, 60]]) for (const k of [0.1, 0.25]) {
      const s = best(roundRect(w, h, k * Math.min(w, h)));
      expect(s, `${w} x ${h}, ${k}`).toBe(w === h ? 'square' : 'rect');
    }
    // halfway between a square and a circle: neither
    expect(best(roundRect(200, 200, 65))).toBeNull();
    for (const seed of SEEDS) expect(best(shaky(arc(200, 30, 200, 30, 0, 360), 2, seed))).toBe('ellipse');
  });

  it('bends an arrow only when the path is clearly curved, and keeps its ends', () => {
    const arrowOf = (p: Point[]) => { const m = recognizeShape(p).best; if (m?.shape !== 'arrow') throw new Error('no arrow'); return m; };
    for (const seed of SEEDS) expect(arrowOf(shaky(along([[0, 0], [300, 40]]), 5, seed)).via, `${seed}`).toBeNull();
    // a first move in a slightly wrong direction, then the aim corrected
    expect(arrowOf(along([[0, 0], [60, 12], [300, 0]])).via).toBeNull();
    const p = arc(0, 0, 100, 100, 0, 120), m = arrowOf(p);
    expect(m.start).toEqual(p[0]); expect(m.end).toEqual(p[p.length - 1]);
    expect(Math.hypot(m.via!.x, m.via!.y)).toBeCloseTo(100, 0); // on the circle drawn
    expect(m.via!.y).toBeGreaterThan(0);
  });

  it('gives an arrow two bends when the path is clearly an S', () => {
    const wave = (height: number) => Array.from({ length: 121 }, (_, i) => ({ x: i * 3, y: height * Math.sin((i / 60) * Math.PI) }));
    for (const height of [40, 70, 120]) for (const seed of SEEDS) for (const back of [false, true]) {
      const q = shaky(wave(height), 5, seed), p = back ? q.reverse() : q, m = recognizeShape(p).best;
      if (m?.shape !== 'arrow') throw new Error(`no arrow: ${height} ${seed}`);
      expect(m.start).toEqual(p[0]); expect(m.end).toEqual(p[p.length - 1]);
      const [first, second] = back ? [m.via2!, m.via!] : [m.via!, m.via2!];
      expect(first.y).toBeGreaterThan(0.6 * height); expect(second.y).toBeLessThan(-0.6 * height);
    }
    // a slight S is an unsteady hand
    const flat = recognizeShape(wave(15)).best;
    expect(flat).toMatchObject({ shape: 'arrow', via: null }); expect(flat).not.toHaveProperty('via2');
  });

  it('knows a triangle, whatever its form, the direction and the starting point', () => {
    const forms: Record<string, [number, number][]> = {
      up: [[100, 0], [200, 170], [0, 170]], down: [[0, 0], [200, 0], [100, 150]], right: [[0, 0], [200, 170], [0, 170]],
      play: [[0, 0], [150, 90], [0, 180]], tilted: [[0, 0], [200, 80], [60, 200]], low: [[0, 90], [300, 90], [150, 0]],
    };
    for (const [name, c] of Object.entries(forms)) for (const seed of SEEDS) for (const part of [0, 0.2, 0.45, 0.8]) {
      const p = shaky(startedAt(along([...c, c[0]]), part), 5, seed);
      expect(best(p), `${name} ${seed} ${part}`).toBe('triangle');
      expect(best([...p].reverse()), `${name} ${seed} ${part} reversed`).toBe('triangle');
    }
  });

  it('makes an almost level or upright side so, and keeps the angle of the others', () => {
    const made = (c: [number, number][]) => { const m = recognizeShape(along([...c, c[0]])).best; if (m?.shape !== 'triangle') throw new Error('no triangle'); return m; };
    expect(made([[105, 0], [200, 178], [0, 166]])).toMatchObject({ rotation: 0, apex: 0.5 });
    expect(made([[0, 0], [200, 8], [100, 150]])).toMatchObject({ rotation: 180, apex: 0.5 });
    expect(made([[0, 0], [150, 92], [6, 180]])).toMatchObject({ rotation: 90, apex: 0.5 });
    expect(made([[6, 0], [200, 170], [0, 172]])).toMatchObject({ rotation: 0, apex: 0 });
    const c: [number, number][] = [[0, 0], [200, 80], [60, 200]], m = made(c), mid = rectCenter(m.bounds);
    const got = trianglePoints(m.bounds, m.apex).map((p) => rotatePoint(p, mid, m.rotation));
    for (const [x, y] of c) expect(Math.min(...got.map((q) => Math.hypot(q.x - x, q.y - y)))).toBeLessThan(6);
  });

  it('keeps the free drawing when in doubt', () => {
    const wave = Array.from({ length: 121 }, (_, i) => ({ x: i * 3, y: 25 * Math.sin(i / 6) }));
    const eight = Array.from({ length: 121 }, (_, i) => { const a = (i / 120) * 2 * Math.PI; return { x: 100 * Math.sin(a), y: 60 * Math.sin(2 * a) }; });
    const zigzag = along([[0, 0], [40, 80], [80, 0], [120, 80], [160, 0]]);
    const humps = [...arc(0, 0, 60, 60, 180, 0), ...arc(120, 0, 60, 60, 180, 360)].map((q, i) => (i > 60 ? { x: q.x, y: -q.y } : { x: q.x, y: q.y }));
    const cases: Record<string, Point[]> = {
      wave, eight, zigzag, humps,
      z: along([[0, 0], [100, 0], [0, 100], [100, 100]]),
      n: along([[0, 0], [60, 60], [120, -60], [180, 0]]),
      trapezoid: along([[60, 0], [140, 0], [200, 150], [0, 150], [60, 0]]),
      halfDisc: [...arc(0, 0, 100, 100, 180, 360), { x: -100, y: 0 }],
      check: along([[0, 60], [40, 100], [140, 0]]),
      diamond: along([[100, 0], [200, 100], [100, 200], [0, 100], [100, 0]]),
      twoTurns: arc(100, 100, 100, 100, 0, 720, 120),
      thereAndBack: along([[0, 0], [200, 0], [0, 1]]),
      dot: [{ x: 5, y: 5 }, { x: 5, y: 5 }],
    };
    for (const [name, p] of Object.entries(cases)) expect(best(p), name).toBeNull();
  });

  it('gives every shape a score from 0 to 1, best first', () => {
    const { matches } = recognizeShape(OVAL), scores = matches.map((m) => m.score);
    expect(matches.map((m) => m.shape)).toEqual(['ellipse', 'rect', 'triangle', 'arrow']);
    expect(scores.every((s) => s >= 0 && s <= 1)).toBe(true);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(scores[0]).toBeGreaterThan(0.95);
  });

  it('puts the shape where the drawing is, level, with its size', () => {
    for (const [path, want] of [[RECT, [0, 0, 300, 160]], [OVAL, [0, 0, 300, 160]]] as const) {
      const m = recognizeShape(shaky(path, 3, 11)).best;
      if (!m || m.shape === 'arrow') throw new Error('no box');
      [m.bounds.x, m.bounds.y, m.bounds.width, m.bounds.height].forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(6));
    }
    const sq = recognizeShape(SQUARE).best;
    expect(sq && 'bounds' in sq && sq.bounds.width === sq.bounds.height).toBe(true);
  });
});

describe('smartAnnotation', () => {
  const color = { r: 1, g: 2, b: 3, a: 255 }, outline = { r: 255, g: 255, b: 255, a: 255 };
  const pen = (points: Point[]): Extract<Annotation, { kind: 'pen' }> => ({ kind: 'pen', id: 'p', points, stroke: { color, width: 4 }, highlighter: false, outline });
  const made = (points: Point[]) => smartAnnotation(pen(points), recognizeShape(points).best!);
  it('makes the annotation the shape\'s own tool makes, with its stroke width', () => {
    expect(made(along([[0, 0], [100, 0]]))).toEqual({ kind: 'arrow', id: 'p', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, stroke: { color, width: 4 * ARROW_WIDTH }, outline });
    expect(made(OVAL)).toMatchObject({ kind: 'ellipse', id: 'p', stroke: { color, width: 4 }, fill: null, outline });
    expect(made(along([[100, 0], [200, 170], [0, 170], [100, 0]]))).toEqual({ kind: 'triangle', id: 'p', bounds: expect.anything(), stroke: { color, width: 4 }, fill: null, outline });
    const s = made(Array.from({ length: 61 }, (_, i) => ({ x: i * 5, y: 70 * Math.sin((i / 30) * Math.PI) })));
    expect(s).toMatchObject({ kind: 'arrow', id: 'p', via: { y: expect.any(Number) }, via2: { y: expect.any(Number) }, stroke: { color, width: 4 * ARROW_WIDTH } });
    const r = made(RECT);
    expect(r).toMatchObject({ kind: 'rect', id: 'p', stroke: { color, width: 4 }, fill: null, outline });
    if (r.kind === 'rect') expect(r.cornerRadius).toBe(roundedCornerRadius(r.bounds.width, r.bounds.height, 4));
  });
  it('keeps the Draft style of the drawing', () => {
    const draft = (points: Point[]) => smartAnnotation({ ...pen(points), draft: 7 }, recognizeShape(points).best!);
    for (const p of [along([[0, 0], [100, 0]]), OVAL, RECT, along([[100, 0], [200, 170], [0, 170], [100, 0]])]) expect(draft(p)).toEqual({ ...made(p), draft: 7 });
  });
});
