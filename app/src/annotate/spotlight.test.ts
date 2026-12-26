import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Annotation, Color } from '../lib/types';
import { decodeAnnotations, encodeAnnotations } from './annotationClipboard';
import { hitTopmost, paintOrder, translateAnnotation } from './geometry';
import { EMPTY_HISTORY, historyPush, historyRedo, historyUndo } from './history';
import { convertBoxShape, fillAnnotation, spotlightAnnotation, toolStyleFromAnnotation } from './restyle';
import { SpotlightLayer } from './SpotlightLayer';
import { clampDim, dimForNew, dimLayer, dimSlider, isDrawable, isSpotlight, joinDimLayer, pageTextUnderDim, setSpotlightDim, type Spotlight } from './spotlight';
import { DEFAULT_STYLE, SPOTLIGHT_DIM, shapeFillOf, shapeFillPatch } from './toolState';
import { mapAnnotation, rotateAnnotation, scaleAnnotation } from './transform';

const RED: Color = { r: 255, g: 0, b: 0, a: 255 };
const STROKE = { color: RED, width: 2 };
type Extra = { bounds?: Spotlight['bounds']; rotation?: number; dim?: number; cornerRadius?: number };
/** A rectangle that is a spotlight of strength `dim` (0.5). */
const spot = (id: string, x: number, y: number, { dim = 0.5, ...extra }: Extra = {}): Spotlight =>
  ({ kind: 'rect', id, bounds: { x, y, width: 40, height: 20 }, stroke: STROKE, fill: null, cornerRadius: 0, spotlight: dim, ...extra });
const oval = (id: string, x: number, y: number, dim = 0.5): Spotlight =>
  ({ kind: 'ellipse', id, bounds: { x, y, width: 40, height: 20 }, stroke: STROKE, fill: null, spotlight: dim });
const box = (id: string, x: number, y: number): Annotation =>
  ({ kind: 'rect', id, bounds: { x, y, width: 10, height: 10 }, stroke: null, fill: RED, cornerRadius: 0 });

describe('the option of the shape tool', () => {
  it('is a third choice beside outline and filled, off by default', () => {
    expect(shapeFillOf(DEFAULT_STYLE)).toBe('outline');
    expect(DEFAULT_STYLE.spotlightDim).toBe(SPOTLIGHT_DIM.default);
    for (const f of ['outline', 'filled', 'spotlight'] as const) expect(shapeFillOf(shapeFillPatch(f))).toBe(f);
  });
  it('turns a rectangle or an ellipse into a spotlight and back, keeping everything else', () => {
    const { spotlight: _, ...plain } = spot('a', 0, 0, { rotation: 15, cornerRadius: 6 });
    const on = spotlightAnnotation(plain, true, 0.7);
    expect(on).toEqual({ ...plain, spotlight: 0.7 });
    expect(spotlightAnnotation(on, true, 0.2)).toBe(on);
    expect(spotlightAnnotation(on, false, 0.2)).toEqual(plain);
    expect(spotlightAnnotation(on, false, 0.2)).not.toHaveProperty('spotlight');
  });
  it('replaces the fill, which would cover the area to show', () => {
    const { spotlight: _, ...plain } = oval('a', 0, 0);
    expect(spotlightAnnotation(fillAnnotation(plain, true), true, 0.7)).toEqual({ ...plain, spotlight: 0.7 });
  });
  it('leaves other kinds and shapes without an outline as they are', () => {
    const r = box('r', 0, 0), hl: Annotation = { kind: 'highlight', id: 'h', bounds: r.kind === 'rect' ? r.bounds : { x: 0, y: 0, width: 1, height: 1 }, color: RED };
    expect(spotlightAnnotation(r, true, 0.7)).toBe(r);
    expect(spotlightAnnotation(hl, true, 0.7)).toBe(hl);
  });
  it('stays on when the shape changes, except for a highlight box', () => {
    const a = spot('a', 0, 0, { dim: 0.7 });
    expect(convertBoxShape(a, 'ellipse', 2)).toMatchObject({ kind: 'ellipse', spotlight: 0.7 });
    expect(convertBoxShape(a, 'roundRect', 2)).toMatchObject({ kind: 'rect', spotlight: 0.7 });
    expect(convertBoxShape(a, 'highlightBox', 2)).not.toHaveProperty('spotlight');
  });
  it('is taken over by the next shape drawn', () => {
    expect(toolStyleFromAnnotation(oval('a', 0, 0, 0.7), 2)).toMatchObject({ shape: 'ellipse', shapeFill: false, shapeSpotlight: true, spotlightDim: 0.7 });
    expect(toolStyleFromAnnotation(box('r', 0, 0), 2)).toMatchObject({ shapeSpotlight: false });
  });
});

describe('dimLayer', () => {
  it('is null without a spotlight', () => {
    expect(dimLayer([])).toBeNull();
    expect(dimLayer([box('r', 0, 0)])).toBeNull();
  });
  it('is one layer for every spotlight: at the first one, with its strength, a hole each', () => {
    const list = [box('r', 0, 0), spot('a', 10, 10, { dim: 0.3 }), box('q', 5, 5), oval('b', 80, 10, 0.9)];
    const layer = dimLayer(list)!;
    expect(layer.at).toBe('a');
    expect(layer.dim).toBe(0.3);
    expect(layer.holes.map((h) => h.id)).toEqual(['a', 'b']);
  });
  it('counts the spotlight being drawn: a hole more, and the layer itself when it is the first', () => {
    const draft = spot('d', 0, 0, { dim: 0.7 });
    expect(dimLayer([box('r', 0, 0)], draft)).toMatchObject({ at: 'd', dim: 0.7 });
    const layer = dimLayer([spot('a', 10, 10)], draft)!;
    expect(layer.at).toBe('a');
    expect(layer.dim).toBe(0.5);
    expect(layer.holes.map((h) => h.id)).toEqual(['a', 'd']);
    // any other draft is not a hole
    expect(dimLayer([spot('a', 10, 10)], box('r', 0, 0))!.holes).toHaveLength(1);
  });
  it('keeps the strength within 0..1', () => {
    expect(clampDim(-1)).toBe(0);
    expect(clampDim(3)).toBe(1);
    expect(clampDim(Number.NaN)).toBe(SPOTLIGHT_DIM.default);
    expect(dimLayer([spot('a', 0, 0, { dim: 7 })])!.dim).toBe(1);
  });
  it('gives a new spotlight the strength of the layer already there', () => {
    expect(dimForNew([], 0.4)).toBe(0.4);
    expect(dimForNew([box('r', 0, 0)], 0.4)).toBe(0.4);
    expect(dimForNew([spot('a', 0, 0, { dim: 0.8 })], 0.4)).toBe(0.8);
  });
});

// the same cases as crates/sc-annotate/tests/spotlight.rs (`a_spotlight_that_cannot_be_drawn_is_neither_the_place_nor_the_strength`)
describe('a spotlight that cannot be drawn', () => {
  const bad = spot('bad', 0, 0, { bounds: { x: 0, y: 0, width: -5, height: 20 }, dim: 0.2 });
  it('is one with bounds, a rotation or a strength that are not numbers, or a negative size', () => {
    expect(isDrawable(spot('a', 0, 0))).toBe(true);
    expect(isDrawable(spot('a', 0, 0, { bounds: { x: 0, y: 0, width: 0, height: 0 } }))).toBe(true); // empty: no hole, still the layer
    expect(isDrawable(bad)).toBe(false);
    expect(isDrawable(spot('a', 0, 0, { bounds: { x: 0, y: 0, width: 5, height: -1 } }))).toBe(false);
    expect(isDrawable(spot('a', Number.NaN, 0))).toBe(false);
    expect(isDrawable(spot('a', 0, 0, { bounds: { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 5 } }))).toBe(false);
    expect(isDrawable(spot('a', 0, 0, { dim: Number.NaN }))).toBe(false);
    expect(isDrawable(spot('a', 0, 0, { rotation: Number.NaN }))).toBe(false);
    // a file with only a strength and bounds
    expect(isDrawable(JSON.parse('{"kind":"rect","id":"a","bounds":{"x":0,"y":0,"width":4,"height":4},"spotlight":0.5}') as Spotlight)).toBe(true);
    expect(isDrawable(JSON.parse('{"kind":"rect","id":"a","spotlight":0.5}') as Spotlight)).toBe(false);
  });
  it('is neither the place nor the strength of the layer, and no hole', () => {
    const layer = dimLayer([bad, box('r', 0, 0), spot('b', 10, 10, { dim: 0.8 })])!;
    expect(layer.at).toBe('b'); // over the rectangle, as exported
    expect(layer.dim).toBe(0.8);
    expect(layer.holes.map((h) => h.id)).toEqual(['b']);
    expect(dimLayer([bad])).toBeNull();
    expect(dimLayer([], bad)).toBeNull();
    expect(dimForNew([bad], 0.4)).toBe(0.4);
  });
});

describe('joinDimLayer (pasted and duplicated spotlights)', () => {
  it('gives them the strength of the layer already there', () => {
    const list = [spot('a', 0, 0, { dim: 0.7 })];
    const added = [box('r', 0, 0), oval('p', 50, 0, 0.3)];
    const out = joinDimLayer(list, added);
    expect(out).toMatchObject([{ id: 'r' }, { kind: 'ellipse', id: 'p', spotlight: 0.7 }]);
    expect(out[0]).toBe(added[0]);
    expect(added[1]).toMatchObject({ spotlight: 0.3 }); // not mutated
    // deleting the original no longer changes the strength of the picture
    expect(dimLayer(out)!.dim).toBe(0.7);
  });
  it('gives them one strength when the picture has no spotlight yet: the first one pasted', () => {
    const out = joinDimLayer([box('r', 0, 0)], [spot('p', 0, 0, { dim: 0.3 }), spot('q', 50, 0, { dim: 0.8 })]);
    expect(out).toMatchObject([{ id: 'p', spotlight: 0.3 }, { id: 'q', spotlight: 0.3 }]);
  });
  it('returns the same array when nothing changes', () => {
    const same = [spot('p', 0, 0, { dim: 0.7 })], none = [box('r', 0, 0)];
    expect(joinDimLayer([spot('a', 0, 0, { dim: 0.7 })], same)).toBe(same);
    expect(joinDimLayer([spot('a', 0, 0, { dim: 0.7 })], none)).toBe(none);
    expect(joinDimLayer([], none)).toBe(none);
  });
});

describe('pageTextUnderDim (edited lines of a PDF page)', () => {
  const line = (id: string): Annotation => ({
    kind: 'text', id, position: { x: 0, y: 0 }, content: 'new', color: RED, size: 10, background: null,
    line: { box: { x: 0, y: 0, width: 30, height: 12 }, baseline: 8, text: 'old', family: 'serif', bold: false, italic: false, paper: { r: 255, g: 255, b: 255, a: 255 } },
  });
  const label: Annotation = { kind: 'text', id: 't', position: { x: 0, y: 0 }, content: 'label', color: RED, size: 10, background: null };
  it('puts a line edited after the spotlight under the dim layer: it is the page, not something drawn on it', () => {
    const list = [box('r', 0, 0), spot('a', 0, 0), box('q', 0, 0), line('l1'), label, line('l2')];
    const at = dimLayer(list)!.at;
    expect(pageTextUnderDim(paintOrder(list), at).map((a) => a.id)).toEqual(['r', 'l1', 'l2', 'a', 'q', 't']);
  });
  it('leaves everything else where it is', () => {
    const before = paintOrder([line('l1'), box('r', 0, 0), spot('a', 0, 0), label]);
    expect(pageTextUnderDim(before, 'a')).toBe(before); // the line is under the layer already; a label stays over it
    const none = paintOrder([box('r', 0, 0), line('l1')]);
    expect(pageTextUnderDim(none, undefined)).toBe(none);
    // the layer of a spotlight being drawn is over the whole list
    expect(pageTextUnderDim(none, 'draft')).toBe(none);
  });
});

describe('the strength slider', () => {
  it('goes from 10 to 90 % in steps of 5', () => {
    expect(dimSlider(55)).toEqual({ min: 10, max: 90, step: 5 });
    expect(dimSlider(10)).toEqual({ min: 10, max: 90, step: 5 });
    expect(dimSlider(90)).toEqual({ min: 10, max: 90, step: 5 });
  });
  it('shows the real value of a file outside that range or off those steps', () => {
    expect(dimSlider(97)).toEqual({ min: 10, max: 97, step: 1 });
    expect(dimSlider(100)).toEqual({ min: 10, max: 100, step: 5 });
    expect(dimSlider(3)).toEqual({ min: 3, max: 90, step: 1 });
    expect(dimSlider(0)).toEqual({ min: 0, max: 90, step: 5 });
    expect(dimSlider(42)).toEqual({ min: 10, max: 90, step: 1 });
    // every value the layer can have (0..1, as the exporter clamps it) is one the slider can show
    for (let pct = 0; pct <= 100; pct++) {
      const { min, max, step } = dimSlider(pct);
      expect(pct >= min && pct <= max && (pct - min) % step === 0).toBe(true);
    }
  });
});

describe('the mask of the layer', () => {
  it('has an id that `url(#…)` can always name, whatever the id of the spotlight', () => {
    const layer = dimLayer([spot('a) b"<', 0, 0)])!;
    const svg = renderToStaticMarkup(createElement('svg', null, createElement(SpotlightLayer, { layer, area: { x: 0, y: 0, width: 100, height: 50 } })));
    const id = /<mask id="([^"]*)"/.exec(svg)?.[1];
    expect(id).toMatch(/^spot-[A-Za-z0-9_-]+$/);
    expect(svg).toContain(`mask="url(#${id})"`);
  });
});

describe('setSpotlightDim', () => {
  const list = [spot('a', 0, 0), box('r', 0, 0), oval('b', 50, 0)];
  it('sets the strength on every spotlight', () => {
    const next = setSpotlightDim(list, 0.8);
    expect(next.filter(isSpotlight).map((a) => a.spotlight)).toEqual([0.8, 0.8]);
    expect(next[1]).toBe(list[1]);
  });
  it('returns the same list when nothing changes', () => {
    expect(setSpotlightDim(list, 0.5)).toBe(list);
  });
  it('is one step to undo', () => {
    let h = historyPush(historyPush(EMPTY_HISTORY, list), setSpotlightDim(list, 0.8));
    h = historyUndo(h);
    expect(h.list).toEqual(list);
    expect(historyRedo(h).list).toMatchObject([{ spotlight: 0.8 }, { id: 'r' }, { spotlight: 0.8 }]);
  });
});

describe('a spotlight is a shape like the others', () => {
  const a = spot('a', 10, 10);
  it('is drawn in list order', () => {
    expect(paintOrder([box('r', 0, 0), a, box('q', 0, 0)]).map((x) => x.id)).toEqual(['r', 'a', 'q']);
  });
  it('leaves what is inside it free to pick', () => {
    expect(hitTopmost([box('r', 25, 15), a], { x: 30, y: 20 }, 2)?.id).toBe('r');
    expect(hitTopmost([a], { x: 30, y: 20 }, 2)).toBeNull();
    expect(hitTopmost([a], { x: 10, y: 20 }, 2)?.id).toBe('a');
  });
  it('stays a spotlight when it is moved, scaled, turned, or follows an image edit', () => {
    for (const b of [translateAnnotation(a, 5, -5), scaleAnnotation(a, 2, { x: 30, y: 20 }), rotateAnnotation(a, 30, { x: 30, y: 20 }),
      mapAnnotation(a, (p) => ({ x: p.x + 100, y: p.y * 2 })), mapAnnotation(oval('e', 10, 10), (p) => ({ x: -p.y, y: p.x }))]) {
      expect(b).toMatchObject({ spotlight: 0.5 });
    }
  });
  it('round-trips through JSON and the annotation clipboard', () => {
    const list: Annotation[] = [oval('a', 1.5, 2, 0.65), spot('b', 3, 4, { rotation: 12 })];
    expect(JSON.parse(JSON.stringify(list))).toEqual(list);
    expect(decodeAnnotations(encodeAnnotations(list))).toEqual(list);
  });
});
