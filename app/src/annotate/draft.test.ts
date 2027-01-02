import { describe, expect, it } from 'vitest';
import type { Annotation, Point, Rect } from '../lib/types';
import { decodeAnnotations, encodeAnnotations, pasteCopies } from './annotationClipboard';
import { canBeDraft, draftAnnotation, draftArrow, draftDisc, draftEllipse, draftGrain, draftPill, draftRect, draftSeed, draftShapeOf, draftStroke, draftTriangle, drawnBounds, grainOf, newDraftSeed } from './draft';
import { canvasExtent } from './extent';
import { annotationBounds, demoAnnotations, frameBox, translateAnnotation } from './geometry';
import { describeStep } from './historyLog';
import { convertBoxShape, restyleAnnotation, styleOfAnnotation } from './restyle';
import type { HistoryState } from './useAnnotator';

const RED = { r: 255, g: 0, b: 0, a: 255 };
const rect = (bounds: Rect, more: object = {}): Annotation => ({ kind: 'rect', id: 'r', bounds, stroke: { color: RED, width: 6 }, fill: null, cornerRadius: 0, draft: 7, ...more });
const maxGap = (a: Point[], b: Point[]) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

describe('draft geometry', () => {
  it('draws the same points as the exporter', () => {
    // written by crates/sc-annotate/tests/draft.rs with UPDATE_FIXTURES=1
    const [raw] = Object.values(import.meta.glob('../../../crates/sc-annotate/tests/fixtures/draft_shapes.json', { eager: true, query: '?raw', import: 'default' })) as string[];
    const cases = JSON.parse(raw) as { kind: string; name: string; seed: number; lines: [number, number][][]; [k: string]: never | unknown }[];
    expect(new Set(cases.map((c) => c.kind))).toEqual(new Set(['rect', 'ellipse', 'triangle', 'arrow', 'disc', 'pill', 'pen', 'grain']));
    for (const c of cases) {
      const v = c as unknown as { points: Point[]; bounds: Rect; apex: number; radius: number; width: number; tight: boolean; start: Point; end: Point; via: Point | null; via2: Point | null; head: boolean; center: Point; corner: number; at: Point; text: boolean; scale: number; shift: [number, number]; least: number };
      if (c.kind === 'grain') { expect(draftGrain(v.at, v.width, v.text, c.seed)).toEqual({ anchor: v.at, scale: v.scale, shift: v.shift, least: v.least }); continue; }
      const shape = c.kind === 'rect' ? draftRect(v.bounds, v.radius, v.width, v.tight, c.seed) : c.kind === 'ellipse' ? draftEllipse(v.bounds, v.width, v.tight, c.seed) : c.kind === 'triangle' ? draftTriangle(v.bounds, v.apex, v.width, v.tight, c.seed) : null;
      const got = shape ? [shape.area, ...shape.strokes] : c.kind === 'pen' ? draftStroke(v.points, v.width, c.seed)
        : [c.kind === 'arrow' ? draftArrow(v.start, v.end, v.via, v.via2, v.width, v.head, c.seed)! : c.kind === 'disc' ? draftDisc(v.center, v.radius, c.seed) : draftPill(v.bounds, v.corner, v.radius, c.seed)];
      const label = `${c.kind} ${c.name} ${c.seed}`;
      expect(got.map((l) => l.length), label).toEqual(c.lines.map((l) => l.length));
      got.forEach((l, i) => expect(maxGap(l, c.lines[i].map(([x, y]) => ({ x, y }))), label).toBeLessThan(2e-6));
    }
  });

  it('does not depend on the place', () => {
    const at = (x: number) => draftRect({ x, y: 2 * x, width: 200, height: 90 }, 12, 6, false, 5).strokes[0];
    expect(maxGap(at(0).map((p) => ({ x: p.x + 500, y: p.y + 1000 })), at(500))).toBeLessThan(1e-9);
  });

  it('changes smoothly while a shape is resized or an arrow is bent (no flicker)', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (let w = 2; w < 400; w += 7) {
        const b = (width: number): Rect => ({ x: 0, y: 0, width, height: 80 });
        for (const f of [(x: number) => draftRect(b(x), 0, 6, false, seed), (x: number) => draftRect(b(x), 12, 6, false, seed), (x: number) => draftEllipse(b(x), 6, false, seed), (x: number) => draftTriangle(b(x), 0.3, 6, false, seed)]) {
          expect(maxGap(f(w).strokes.flat(), f(w + 0.01).strokes.flat())).toBeLessThan(0.03);
        }
        for (const head of [true, false]) {
          const bent = (y: number) => draftArrow({ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 150, y }, null, 12, head, seed)!;
          expect(maxGap(bent(w), bent(w + 0.01))).toBeLessThan(0.1);
        }
      }
    }
  });

  it('keeps the tip and the tail of an arrow where its handles are', () => {
    const tip = { x: 300, y: 40 }, o = draftArrow({ x: 0, y: 0 }, tip, { x: 100, y: 90 }, null, 12, true, 3)!;
    expect(Math.min(...o.map((p) => Math.hypot(p.x - tip.x, p.y - tip.y)))).toBeLessThan(1e-9);
  });

  it('leaves the outline of an ellipse or a rounded rectangle open: the start outside, the end inside, a gap between them', () => {
    const b = { x: -100, y: -80, width: 200, height: 160 }, w = 8;
    const inside = (p: Point, line: Point[]) => line.reduce((odd, q, i) => {
      const r = line[(i + 1) % line.length];
      return (q.y > p.y) !== (r.y > p.y) && p.x < q.x + ((p.y - q.y) * (r.x - q.x)) / (r.y - q.y) ? !odd : odd;
    }, false);
    for (let seed = 0; seed < 100; seed++) {
      for (const f of [(tight: boolean) => draftEllipse(b, w, tight, seed), (tight: boolean) => draftRect(b, 24, w, tight, seed)]) {
        const line = f(false).strokes[0], n = (line.length - 14) / 2;
        // the middle of the line at its first and at its last point
        const mid = (i: number): Point => { const p = line[i], q = line[2 * n + 6 - i]; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; };
        const start = mid(0), end = mid(n - 1);
        expect(Math.hypot(start.x, start.y)).toBeGreaterThan(Math.hypot(end.x, end.y));
        // walking from the middle of the shape to the start, the end's side of the line is left before the start is reached
        const steps = Array.from({ length: 400 }, (_, i) => inside({ x: (start.x * i) / 400, y: (start.y * i) / 400 }, line));
        const first = steps.indexOf(true);
        expect(first, `seed ${seed}`).toBeGreaterThan(0);
        expect(steps.slice(first).filter((on, i, rest) => i > 0 && on !== rest[i - 1]).length, `seed ${seed}`).toBe(2);
      }
    }
  });

  it('does not change the start of a pen stroke while the stroke goes on', () => {
    const points = Array.from({ length: 300 }, (_, i) => ({ x: 2.3 * i, y: 50 * Math.sin(i / 9) }));
    const full = draftStroke(points, 6, 4);
    for (let n = 20; n < 300; n += 7) {
      const part = draftStroke(points.slice(0, n), 6, 4), settled = part.length - 8;
      expect(part.slice(0, settled)).toEqual(full.slice(0, settled));
    }
  });

  it('draws a pen stroke that has no length as a dot, and nothing without points', () => {
    const p = { x: 5, y: 6 };
    expect(draftStroke([p, p], 10, 3)).toEqual([draftDisc(p, 5, 3)]);
    expect(draftStroke([], 10, 3)).toEqual([]);
  });

  it('stays near a small shape', () => {
    for (let seed = 0; seed < 200; seed++) {
      const { area, strokes } = draftRect({ x: 0, y: 0, width: 16, height: 12 }, 0, 8, false, seed);
      for (const p of [...area, ...strokes.flat()]) { expect(p.x).toBeGreaterThan(-7.5); expect(p.x).toBeLessThan(23.5); expect(p.y).toBeGreaterThan(-7.5); expect(p.y).toBeLessThan(19.5); }
    }
    expect(draftShapeOf(rect({ x: 0, y: 0, width: 0, height: 5 }) as Extract<Annotation, { kind: 'rect' }>)).toBeNull();
    expect(draftArrow({ x: 0, y: 0 }, { x: 0.5, y: 0 }, null, null, 4, true, 1)).toBeNull();
  });
});

describe('draft annotations', () => {
  it('reads only a whole 32-bit number as a seed', () => {
    const seed = (draft: unknown) => draftSeed(rect({ x: 0, y: 0, width: 9, height: 9 }, { draft }));
    expect([0, 7, 0xffffffff].map(seed)).toEqual([0, 7, 0xffffffff]);
    expect([undefined, null, true, -1, 1.5, 2 ** 32, '7', NaN].map(seed)).toEqual(Array(8).fill(null));
    for (let i = 0; i < 50; i++) expect(seed(newDraftSeed())).not.toBeNull();
  });

  it('goes on the kinds that have a draft look, and off again without a trace', () => {
    for (const a of demoAnnotations(1000, 800)) {
      const on = draftAnnotation(a, true);
      expect(draftSeed(on) !== null, a.kind).toBe(['arrow', 'rect', 'ellipse', 'marker', 'stamp', 'text'].includes(a.kind));
      if (!canBeDraft(a)) { expect(on).toBe(a); expect(styleOfAnnotation(a, 3).draft).toBeUndefined(); continue; }
      expect(styleOfAnnotation(a, 3).draft).toBe(false);
      expect(styleOfAnnotation(on, 3).draft).toBe(true);
      expect(draftAnnotation(on, true)).toBe(on); // the wobble it has is kept
      expect(draftAnnotation(on, false)).toEqual(a);
      expect(draftAnnotation(a, false)).toBe(a);
    }
  });

  it('goes on pen strokes, not on the highlighter, inside the bounds given for them', () => {
    const points = Array.from({ length: 90 }, (_, i) => ({ x: 4 * i, y: 60 * Math.sin(i / 7) }));
    const pen: Annotation = { kind: 'pen', id: 'p', points, stroke: { color: RED, width: 14 }, highlighter: false };
    const on = draftAnnotation(pen, true), marker: Annotation = { ...pen, highlighter: true };
    expect(draftSeed(on)).not.toBeNull();
    expect(draftAnnotation(on, false)).toEqual(pen);
    expect(draftAnnotation(marker, true)).toBe(marker);
    expect(draftSeed({ ...marker, draft: 7 } as Annotation)).toBeNull();
    expect(grainOf(on)!.anchor).toEqual(points[0]);
    for (let seed = 0; seed < 50; seed++) {
      const b = drawnBounds({ ...pen, draft: seed } as Annotation);
      for (const p of draftStroke(points, 14, seed).flat()) {
        expect(p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height).toBe(true);
      }
    }
  });

  it('measures what is written in the handwriting, and leaves the lines of a PDF page alone', () => {
    const measure = (s: string, size: number, hand?: boolean) => s.length * size * (hand ? 2 : 1);
    const text: Annotation = { kind: 'text', id: 't', position: { x: 0, y: 0 }, content: 'abc', color: RED, size: 10, background: null };
    const stamp: Annotation = { kind: 'stamp', id: 's', position: { x: 0, y: 0 }, symbol: 'check', color: RED, radius: 10, label: 'abc' };
    expect([text, draftAnnotation(text, true)].map((a) => annotationBounds(a, measure).width)).toEqual([30, 60]);
    const [clean, hand] = [stamp, draftAnnotation(stamp, true)].map((a) => annotationBounds(a, measure).width);
    expect(hand - clean).toBeCloseTo(3 * 6.2, 9);
    const line = { ...text, line: { text: 'abc' } } as unknown as Annotation;
    expect(draftAnnotation(line, true)).toBe(line);
  });

  it('is drawn in chalk, which follows the element and leaves a clean one alone', () => {
    for (const a of demoAnnotations(1000, 800)) {
      expect(grainOf(a), a.kind).toBeNull();
      const on = draftAnnotation(a, true);
      if (!canBeDraft(a)) continue;
      if (a.kind === 'text') { expect(grainOf(on)).toBeNull(); continue; } // only its font changes
      const g = grainOf(on)!, moved = grainOf(translateAnnotation(on, 30, -7))!;
      expect(moved.anchor.x).toBeCloseTo(g.anchor.x + 30, 9);
      expect(moved.anchor.y).toBeCloseTo(g.anchor.y - 7, 9);
      expect({ ...moved, anchor: g.anchor }).toEqual(g);
    }
  });

  it('copies, restyled elements and boxes made another shape keep their wobble', () => {
    const a = rect({ x: 0, y: 0, width: 90, height: 60 });
    const [copy] = pasteCopies(decodeAnnotations(encodeAnnotations([a]))!, 10, { width: 500, height: 500 }, null);
    expect(copy.id).not.toBe(a.id);
    expect(draftSeed(copy)).toBe(7);
    expect(draftSeed(restyleAnnotation(a, { ...RED, g: 9 }, 12, RED, true))).toBe(7);
    expect(draftSeed(convertBoxShape(a, 'ellipse', 3))).toBe(7);
    expect(draftSeed(convertBoxShape(a, 'roundRect', 3))).toBe(7);
    expect(draftSeed(convertBoxShape(a, 'triangle', 3))).toBe(7);
  });

  it('grows the canvas for lines past the box, while the handles keep the clean box', () => {
    const a = rect({ x: 0, y: 0, width: 300, height: 200 });
    const clean = annotationBounds(a), drawn = drawnBounds(a), ext = canvasExtent(300, 200, [a], null);
    expect(frameBox(a)).toEqual({ x: 0, y: 0, width: 300, height: 200 });
    expect(drawn.x).toBeLessThan(clean.x);
    expect(ext.x).toBeLessThanOrEqual(drawn.x);
    expect(ext.x + ext.width).toBeGreaterThanOrEqual(drawn.x + drawn.width);
    expect(drawnBounds(draftAnnotation(a, false))).toEqual(clean);
    // turned a quarter turn around its center, the drawn box turns too
    const turned = drawnBounds({ ...a, rotation: 90 } as Annotation);
    expect(turned.width).toBeCloseTo(drawn.height, 6);
  });

  it('goes on a triangle too, with its chalk and its bounds', () => {
    const clean: Annotation = { kind: 'triangle', id: 't', bounds: { x: 0, y: 0, width: 200, height: 120 }, apex: 0.3, stroke: { color: RED, width: 6 }, fill: null };
    const on = draftAnnotation(clean, true);
    expect(draftSeed(on)).not.toBeNull();
    expect(draftShapeOf(on as Extract<Annotation, { kind: 'triangle' }>)!.strokes).toHaveLength(3);
    expect(grainOf(on)).not.toBeNull();
    expect(drawnBounds(on)).not.toEqual(drawnBounds(clean));
    expect(draftAnnotation(on, false)).toEqual(clean);
  });

  it('has a name of its own in the history', () => {
    const a = rect({ x: 0, y: 0, width: 90, height: 60 }), state = (list: Annotation[]) => ({ list, crop: null, image: null }) as unknown as HistoryState;
    const clean = draftAnnotation(a, false);
    expect(describeStep(state([clean]), state([a])).text).toBe('Style changed');
    expect(describeStep(state([a]), state([clean])).text).toBe('Style changed');
    expect(describeStep(state([a]), state([translateAnnotation(a, 5, 5)])).text).toBe('Moved {what}');
  });
});
