import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Annotation, Color } from '../lib/types';
import { buildSidecar } from '../lib/cloud';
import { DOCUMENT_VERSION, documentVersion } from '../lib/documentVersion';
import { decodeAnnotations, encodeAnnotations } from './annotationClipboard';
import { arrangeList } from './arrange';
import { canvasExtent } from './extent';
import { annotationBounds, frameBox, hitTest, hitTopmost, isRotatable, paintOrder, pivotOf, translateAnnotation } from './geometry';
import { EMPTY_HISTORY, historyPush, historyRedo, historyUndo } from './history';
import { describeStep } from './historyLog';
import { measureText } from './measure';
import { restyleAnnotation, styleOfAnnotation, toolStyleFromAnnotation } from './restyle';
import { selectionHandles } from './selection';
import { SpotlightLayer } from './SpotlightLayer';
import { clampDim, dimForNew, dimLayer, dimSlider, isDrawable, isSpotlight, joinDimLayer, pageTextFirst, restyleSpotlights, withLayerMates, type Spotlight } from './spotlight';
import { DEFAULT_STYLE, PALETTE_TOOLS, SPOTLIGHT_DIM, TOOL_KEYS, TOOLS_WITH_VARIANTS } from './toolState';
import { mapAnnotation, rotateAnnotation, scaleAnnotation } from './transform';

const RED: Color = { r: 255, g: 0, b: 0, a: 255 };
const spot = (id: string, x: number, y: number, extra: Partial<Spotlight> = {}): Spotlight =>
  ({ kind: 'spotlight', id, bounds: { x, y, width: 40, height: 20 }, shape: 'rect', dim: 0.5, ...extra });
const box = (id: string, x: number, y: number): Annotation =>
  ({ kind: 'rect', id, bounds: { x, y, width: 10, height: 10 }, stroke: null, fill: RED, cornerRadius: 0 });

describe('the tool', () => {
  it('has a palette button, a key of its own and a variant flyout', () => {
    expect(PALETTE_TOOLS).toContain('spotlight');
    expect(TOOLS_WITH_VARIANTS).toContain('spotlight');
    expect(TOOL_KEYS.spotlight).toBe('l');
    const keys = Object.values(TOOL_KEYS).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('starts as a rectangle with a medium dim', () => {
    expect(DEFAULT_STYLE.spotlight).toBe('rect');
    expect(DEFAULT_STYLE.spotlightDim).toBe(SPOTLIGHT_DIM.default);
    expect(SPOTLIGHT_DIM.default).toBeGreaterThanOrEqual(0.5);
    expect(SPOTLIGHT_DIM.default).toBeLessThanOrEqual(0.6);
  });
});

describe('dimLayer', () => {
  it('is null without a spotlight', () => {
    expect(dimLayer([])).toBeNull();
    expect(dimLayer([box('r', 0, 0)])).toBeNull();
  });
  it('is one layer for every spotlight: at the first one, with its strength, a hole each', () => {
    const list = [box('r', 0, 0), spot('a', 10, 10, { dim: 0.3 }), box('q', 5, 5), spot('b', 80, 10, { dim: 0.9, shape: 'ellipse' })];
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
    // a file without a strength or a rotation has the defaults, as the exporter reads it
    expect(isDrawable(JSON.parse('{"kind":"spotlight","id":"a","bounds":{"x":0,"y":0,"width":4,"height":4}}') as Spotlight)).toBe(true);
    expect(isDrawable(JSON.parse('{"kind":"spotlight","id":"a"}') as Spotlight)).toBe(false);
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
    const added = [box('r', 0, 0), spot('p', 50, 0, { dim: 0.3, shape: 'ellipse' })];
    const out = joinDimLayer(list, added);
    expect(out).toMatchObject([{ id: 'r' }, { id: 'p', dim: 0.7, shape: 'ellipse' }]);
    expect(out[0]).toBe(added[0]);
    expect(added[1]).toMatchObject({ dim: 0.3 }); // not mutated
    // deleting the original no longer changes the strength of the picture
    expect(dimLayer(out)!.dim).toBe(0.7);
  });
  it('gives them one strength when the picture has no spotlight yet: the first one pasted', () => {
    const out = joinDimLayer([box('r', 0, 0)], [spot('p', 0, 0, { dim: 0.3 }), spot('q', 50, 0, { dim: 0.8 })]);
    expect(out).toMatchObject([{ id: 'p', dim: 0.3 }, { id: 'q', dim: 0.3 }]);
  });
  it('returns the same array when nothing changes', () => {
    const same = [spot('p', 0, 0, { dim: 0.7 })], none = [box('r', 0, 0)];
    expect(joinDimLayer([spot('a', 0, 0, { dim: 0.7 })], same)).toBe(same);
    expect(joinDimLayer([spot('a', 0, 0, { dim: 0.7 })], none)).toBe(none);
    expect(joinDimLayer([], none)).toBe(none);
  });
});

describe('pageTextFirst (edited lines of a PDF page)', () => {
  const line = (id: string): Annotation => ({
    kind: 'text', id, position: { x: 0, y: 0 }, content: 'new', color: RED, size: 10, background: null,
    line: { box: { x: 0, y: 0, width: 30, height: 12 }, baseline: 8, text: 'old', family: 'serif', bold: false, italic: false, paper: { r: 255, g: 255, b: 255, a: 255 } },
  });
  const label: Annotation = { kind: 'text', id: 't', position: { x: 0, y: 0 }, content: 'label', color: RED, size: 10, background: null };
  it('puts the edited lines under everything drawn on the page: they are the page, not something drawn on it', () => {
    const list = [box('r', 0, 0), spot('a', 0, 0), box('q', 0, 0), line('l1'), label, line('l2')];
    expect(pageTextFirst(paintOrder(list)).map((a) => a.id)).toEqual(['l1', 'l2', 'r', 'a', 'q', 't']);
    // so the dim layer (drawn at the spotlight) darkens them like the rest of the page
    expect(dimLayer(list)!.at).toBe('a');
  });
  it('keeps them over the image layers and the redactions, which are the picture itself', () => {
    const picture: Annotation = { kind: 'image', id: 'i', bounds: { x: 0, y: 0, width: 5, height: 5 }, src: 'data:,' };
    const hidden: Annotation = { kind: 'redaction', id: 'x', bounds: { x: 0, y: 0, width: 5, height: 5 }, method: 'solid' };
    const list = [box('r', 0, 0), line('l1'), hidden, picture];
    expect(pageTextFirst(paintOrder(list)).map((a) => a.id)).toEqual(['i', 'x', 'l1', 'r']);
  });
  it('leaves everything else where it is', () => {
    const before = paintOrder([line('l1'), box('r', 0, 0), spot('a', 0, 0), label]);
    expect(pageTextFirst(before)).toBe(before); // the line is under everything already; a label stays where it is
    const only = paintOrder([line('l1'), line('l2')]);
    expect(pageTextFirst(only)).toBe(only);
    const none = paintOrder([box('r', 0, 0), label]);
    expect(pageTextFirst(none)).toBe(none);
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

describe('restyleSpotlights', () => {
  const list = [spot('a', 0, 0), box('r', 0, 0), spot('b', 50, 0)];
  it('sets the strength on every spotlight, selected or not', () => {
    const next = restyleSpotlights(list, new Set(['a']), { dim: 0.8 });
    expect(next.filter(isSpotlight).map((a) => a.dim)).toEqual([0.8, 0.8]);
    expect(next[1]).toBe(list[1]);
  });
  it('sets the shape on the selected spotlights only', () => {
    const next = restyleSpotlights(list, new Set(['b', 'r']), { shape: 'ellipse' });
    expect(next.filter(isSpotlight).map((a) => a.shape)).toEqual(['rect', 'ellipse']);
    expect(next[0]).toBe(list[0]);
  });
  it('returns the same list when nothing changes', () => {
    expect(restyleSpotlights(list, new Set(['a']), { dim: 0.5, shape: 'rect' })).toBe(list);
    expect(restyleSpotlights(list, new Set(), {})).toBe(list);
    expect(restyleSpotlights([box('r', 0, 0)], new Set(['r']), { dim: 0.9, shape: 'ellipse' })).toHaveLength(1);
  });
});

describe('stack order', () => {
  it('is drawn with the other annotations, in list order (not under them like a redaction)', () => {
    const list = [box('r', 0, 0), spot('a', 0, 0), box('q', 0, 0)];
    expect(paintOrder(list).map((a) => a.id)).toEqual(['r', 'a', 'q']);
  });
  it('moves every spotlight together: they are one layer', () => {
    const list = [spot('a', 0, 0), box('r', 0, 0), spot('b', 50, 0), box('q', 0, 0)];
    const ids = withLayerMates(list, new Set(['b']));
    expect([...ids].sort()).toEqual(['a', 'b']);
    expect(arrangeList(list, ids, 'front').map((a) => a.id)).toEqual(['r', 'q', 'a', 'b']);
    // a selection without a spotlight is left as it is
    const only = new Set(['r']);
    expect(withLayerMates(list, only)).toBe(only);
  });
});

describe('hit testing', () => {
  const a = spot('a', 10, 10);
  it('picks a rectangle by its edge, not by its inside', () => {
    expect(hitTest(a, { x: 10, y: 20 }, 2)).toBe(true);
    expect(hitTest(a, { x: 30, y: 31 }, 2)).toBe(true);
    expect(hitTest(a, { x: 52, y: 20 }, 2)).toBe(true);
    expect(hitTest(a, { x: 30, y: 20 }, 2)).toBe(false);
    expect(hitTest(a, { x: 56, y: 20 }, 2)).toBe(false);
  });
  it('picks an ellipse by its outline', () => {
    const e = spot('e', 10, 10, { shape: 'ellipse' });
    expect(hitTest(e, { x: 10, y: 20 }, 2)).toBe(true);
    expect(hitTest(e, { x: 30, y: 10 }, 2)).toBe(true);
    expect(hitTest(e, { x: 30, y: 20 }, 2)).toBe(false);
    // the corner of the box is far from the ellipse
    expect(hitTest(e, { x: 10, y: 10 }, 2)).toBe(false);
  });
  it('honours the rotation', () => {
    const r = spot('r', 10, 10, { rotation: 90 }); // centre (30, 20): now 20 wide, 40 high
    expect(hitTest(r, { x: 20, y: 20 }, 2)).toBe(true);
    expect(hitTest(r, { x: 10, y: 20 }, 2)).toBe(false);
    expect(hitTest(r, { x: 30, y: 0 }, 2)).toBe(true);
  });
  it('leaves what is inside it free to pick, wherever the spotlight is in the stack', () => {
    const inside = box('r', 25, 15);
    expect(hitTopmost([inside, a], { x: 30, y: 20 }, 2)?.id).toBe('r');
    expect(hitTopmost([a, inside], { x: 30, y: 20 }, 2)?.id).toBe('r');
    expect(hitTopmost([inside, a], { x: 10, y: 12 }, 2)?.id).toBe('a');
    expect(hitTopmost([a], { x: 30, y: 20 }, 2)).toBeNull();
  });
});

describe('selection, move, resize', () => {
  const a = spot('a', 10, 10);
  it('has the box of its bright area as bounds and frame', () => {
    expect(annotationBounds(a)).toEqual(a.bounds);
    expect(frameBox(a)).toEqual(a.bounds);
    expect(pivotOf(a)).toEqual({ x: 30, y: 20 });
    expect(isRotatable(a)).toBe(true);
  });
  it('gets the eight resize handles of a box and the rotate handle', () => {
    const kinds = selectionHandles([a], 1, measureText).map((h) => h.kind.k);
    expect(kinds.filter((k) => k === 'resize')).toHaveLength(8);
    expect(kinds).toContain('rotate');
  });
  it('moves, scales and rotates like a box', () => {
    expect(translateAnnotation(a, 5, -5)).toMatchObject({ bounds: { x: 15, y: 5, width: 40, height: 20 } });
    expect(scaleAnnotation(a, 2, { x: 30, y: 20 })).toMatchObject({ bounds: { x: -10, y: 0, width: 80, height: 40 } });
    expect(rotateAnnotation(a, 30, { x: 30, y: 20 })).toMatchObject({ bounds: a.bounds, rotation: 30 });
  });
  it('follows an image edit', () => {
    expect(mapAnnotation(a, (p) => ({ x: p.x + 100, y: p.y * 2 }))).toMatchObject({ kind: 'spotlight', bounds: { x: 110, y: 20, width: 40, height: 40 }, dim: 0.5 });
  });
  it('never grows the canvas: it only says where the picture stays bright', () => {
    expect(canvasExtent(100, 50, [spot('out', 90, 40)], null)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
});

describe('style', () => {
  const a = spot('a', 0, 0, { shape: 'ellipse', dim: 0.7 });
  it('has no colour, border or size to restyle', () => {
    expect(restyleAnnotation(a, RED, 9, RED, true)).toBe(a);
    expect(styleOfAnnotation(a, 2)).toEqual({});
  });
  it('gives its shape and strength to the next spotlight drawn', () => {
    expect(toolStyleFromAnnotation(a, 2)).toEqual({ spotlight: 'ellipse', spotlightDim: 0.7 });
  });
});

describe('undo, redo and the action history', () => {
  it('is one step to add and one to change', () => {
    const a = spot('a', 0, 0);
    let h = historyPush(EMPTY_HISTORY, [a]);
    h = historyPush(h, restyleSpotlights(h.list, new Set(), { dim: 0.8 }));
    expect(h.list).toMatchObject([{ dim: 0.8 }]);
    h = historyUndo(h);
    expect(h.list).toEqual([a]);
    h = historyUndo(h);
    expect(h.list).toEqual([]);
    h = historyRedo(historyRedo(h));
    expect(h.list).toMatchObject([{ id: 'a', dim: 0.8 }]);
  });
  it('is named in the action history', () => {
    const before = { list: [], crop: null, image: null }, after = { list: [spot('a', 0, 0)], crop: null, image: null };
    expect(describeStep(before, after)).toMatchObject({ vars: { what: 'Spotlight' } });
  });
});

describe('serialization', () => {
  const list: Annotation[] = [spot('a', 1.5, 2, { shape: 'ellipse', dim: 0.65, rotation: 12 }), spot('b', 3, 4)];
  it('round-trips through JSON as saved in a document', () => {
    const back = JSON.parse(JSON.stringify(list)) as Annotation[];
    expect(back).toEqual(list);
    expect(dimLayer(back)).toEqual(dimLayer(list));
    expect(JSON.parse(JSON.stringify(list[1]))).toEqual({ kind: 'spotlight', id: 'b', bounds: { x: 3, y: 4, width: 40, height: 20 }, shape: 'rect', dim: 0.5 });
  });
  it('round-trips through the annotation clipboard', () => {
    expect(decodeAnnotations(encodeAnnotations(list))).toEqual(list);
  });
  it('makes the document a version 2 one, which an older app refuses instead of misreading', () => {
    expect(documentVersion(list)).toBe(2);
    expect(documentVersion([box('r', 0, 0)])).toBe(1);
    expect(documentVersion([])).toBe(1);
    expect(DOCUMENT_VERSION).toBeGreaterThanOrEqual(2); // this app reads them (later kinds raise it: magnifier.test.ts)
  });
  it('is described in the sidecar of a share: its place, shape and strength', () => {
    const s = buildSidecar([spot('a', 10, 10, { shape: 'ellipse', dim: 0.6 })], { x: 5, y: 5, width: 100, height: 60 }, 100, 60);
    expect(s.annotations).toEqual([{ kind: 'spotlight', x: 5, y: 5, width: 40, height: 20, shape: 'ellipse', opacity: 0.6 }]);
  });
});
