import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import fixture from '../../../crates/sc-annotate/tests/fixtures/magnifier_geometry.json';
import glassFixture from '../../../crates/sc-annotate/tests/fixtures/magnifier_glass.json';
import type { Annotation, Color, Point, Rect } from '../lib/types';
import { decodeAnnotations, encodeAnnotations } from './annotationClipboard';
import { AnnotationLayer } from './AnnotationLayer';
import { hitTopmost, paintOrder } from './geometry';
import { castShadowOf, glassLayers, outlinePath } from './glass';
import { clampZoom, isMagnifier, lensOf, MAGNIFIER_ZOOM, setMagnifierZoom, sourcePoint, withLook, zoomSlider, zoomsLabel, type Lens, type Magnifier } from './magnifier';
import { measureText } from './measure';
import { MAX_NESTING, pageTextFirst, paintStack, shownBehind, type StackEntry } from './paintStack';
import { convertBoxShape, fillAnnotation, highlightAnnotation, magnifyAnnotation, restyleAnnotation, toolStyleFromAnnotation } from './restyle';
import { DEFAULT_STYLE, shapeFillOf, shapeFillPatch, shapeFills, takesFill } from './toolState';
import { editPointMap, mapAnnotation } from './transform';
import type { Annotator } from './useAnnotator';

const RED: Color = { r: 255, g: 0, b: 0, a: 255 };
const box = (id: string, x: number, y: number, more: object = {}): Extract<Annotation, { kind: 'rect' }> =>
  ({ kind: 'rect', id, bounds: { x, y, width: 10, height: 10 }, stroke: { color: RED, width: 2 }, fill: null, cornerRadius: 0, ...more });
const spot = (id: string, x: number, y: number) => box(id, x, y, { spotlight: 0.5 });
/** 40 x 20 at (10, 10), twice as large: it shows 20 x 10 at (20, 15). */
const mag = (id: string, more: object = {}): Magnifier => box(id, 0, 0, { bounds: { x: 10, y: 10, width: 40, height: 20 }, magnify: 2, ...more }) as Magnifier;
const redaction = (id: string, x: number, y: number): Annotation => ({ kind: 'redaction', id, bounds: { x, y, width: 6, height: 6 }, method: 'solid' });

describe('the geometry, on the cases the exporter is tested on (crates/sc-annotate/tests/magnifier.rs)', () => {
  const near = (a: Rect | Point, b: object) => { for (const [k, v] of Object.entries(b)) expect(a[k as keyof typeof a]).toBeCloseTo(v as number, 6); };
  for (const c of fixture.cases) it(c.name, () => {
    const l = lensOf(c);
    if (!c.lens) { expect(l).toBeNull(); return; }
    const lens = l as Lens;
    expect(lens.zoom).toBe(c.lens.zoom);
    near(lens.area, c.lens.area); near(lens.source, c.lens.source);
    for (const p of c.lens.points) near(sourcePoint(lens, p.at), p.shows);
  });
  it('draws nothing for values that are not numbers', () => {
    expect(lensOf(mag('m', { magnify: NaN }))).toBeNull();
    expect(lensOf(mag('m', { rotation: Infinity }))).toBeNull();
    expect(lensOf({ magnify: 2 } as never)).toBeNull();
    expect(lensOf(box('b', 0, 0))).toBeNull();
  });
});

describe('the option of the shape tool', () => {
  it('is one of the fill choices, never together with another', () => {
    for (const f of ['outline', 'filled', 'spotlight', 'magnifier'] as const) {
      expect(shapeFillOf(shapeFillPatch(f))).toBe(f);
      expect(Object.values(shapeFillPatch(f)).filter(Boolean)).toHaveLength(f === 'outline' ? 0 : 1);
    }
    expect(shapeFillOf(DEFAULT_STYLE)).toBe('outline');
    expect(DEFAULT_STYLE.magnifierZoom).toBe(2);
  });
  it('is offered in advanced mode only; in simple mode it shows while it is on, to turn it off', () => {
    expect(shapeFills(true, 'outline')).toEqual(['outline', 'filled', 'highlight', 'spotlight', 'magnifier']);
    expect(shapeFills(false, 'outline')).toEqual(['outline', 'filled', 'highlight']);
    expect(shapeFills(false, 'magnifier')).toEqual(['outline', 'filled', 'highlight', 'magnifier']);
    expect(shapeFills(false, null)).toEqual(['outline', 'filled', 'highlight']);
  });
  it('is grayed out for a triangle, which takes every other choice; a line takes none', () => {
    const fills = shapeFills(true, 'outline');
    expect(fills.filter((f) => !takesFill('triangle', f))).toEqual(['magnifier']);
    expect(fills.filter((f) => !takesFill('ellipse', f) || !takesFill(null, f))).toEqual([]);
    expect(fills.filter((f) => takesFill('line', f))).toEqual([]);
  });
  it('turns a rectangle or an ellipse into a magnifier and back, and nothing else', () => {
    const filled = box('b', 0, 0, { fill: RED });
    const on = magnifyAnnotation(filled, true, 3);
    expect(on).toEqual({ ...filled, fill: null, magnify: 3 });
    expect(magnifyAnnotation(on, true, 5)).toBe(on);
    expect(magnifyAnnotation(on, false, 3)).toEqual({ ...filled, fill: null });
    expect('magnify' in magnifyAnnotation(on, false, 3)).toBe(false);
    const hidden = redaction('r', 0, 0), bare = box('n', 0, 0, { stroke: null, fill: RED });
    expect(magnifyAnnotation(hidden, true, 3)).toBe(hidden);
    expect(magnifyAnnotation(bare, true, 3)).toBe(bare);
  });
  it('is kept when the shape becomes another one, but not by a highlight', () => {
    const oval = convertBoxShape(mag('m', { magnify: 3 }), 'ellipse', 2);
    expect(oval).toMatchObject({ kind: 'ellipse', magnify: 3 });
    expect(convertBoxShape(oval, 'roundRect', 2)).toMatchObject({ kind: 'rect', magnify: 3 });
    expect(highlightAnnotation(oval, true, 2)).not.toHaveProperty('magnify');
  });
  it('is taken up by the tool from a picked shape, with its zoom', () => {
    expect(toolStyleFromAnnotation(mag('m', { magnify: 4 }), 2)).toMatchObject({ shape: 'rect', shapeFill: false, shapeSpotlight: false, shapeMagnifier: true, magnifierZoom: 4 });
    expect(toolStyleFromAnnotation(box('b', 0, 0), 2)).toMatchObject({ shapeMagnifier: false });
  });
  it('stays when the shape is recolored or resized', () => {
    expect(restyleAnnotation(mag('m'), { r: 0, g: 0, b: 255, a: 255 }, 6)).toMatchObject({ magnify: 2, stroke: { width: 6, color: { b: 255 } } });
    expect(fillAnnotation(mag('m'), false)).toMatchObject({ magnify: 2 });
  });
});

describe('the zoom', () => {
  it('is drawn between 1 and the limit; the slider offers 1.5 to 6', () => {
    expect([0, 1, 2.5, 99, NaN].map(clampZoom)).toEqual([1, 1, 2.5, MAGNIFIER_ZOOM.limit, MAGNIFIER_ZOOM.default]);
    expect(zoomSlider([2])).toEqual({ min: 1.5, max: 6, step: 0.5 });
    expect(zoomSlider([2, 8.25])).toEqual({ min: 1.5, max: 8.25, step: 0.05 });
  });
  it('is written as a factor, or as a range for shapes that differ', () => {
    expect(zoomsLabel([2.5, 2.5])).toBe('2.5×');
    expect(zoomsLabel([4, 2])).toBe('2× – 4×');
  });
  it('changes on the selected magnifiers only', () => {
    const list = [mag('a'), mag('b'), box('c', 0, 0)], out = setMagnifierZoom(list, new Set(['a', 'c']), 3);
    expect(out).toEqual([mag('a', { magnify: 3 }), list[1], list[2]]);
    expect(out[1]).toBe(list[1]);
    expect(setMagnifierZoom(list, new Set(['a']), 2)).toBe(list);
  });
});

describe('its look: the light on the glass and the shadow it casts', () => {
  const near = (a: unknown, b: unknown, at: string): void => {
    if (typeof b === 'number') expect(Math.abs((a as number) - b), at).toBeLessThan(1e-3);
    else if (b && typeof b === 'object') {
      expect(Object.keys(a as object).sort(), at).toEqual(Object.keys(b).sort());
      for (const [k, v] of Object.entries(b)) near((a as Record<string, unknown>)[k], v, `${at}.${k}`);
    } else expect(a, at).toEqual(b);
  };
  for (const c of glassFixture.cases) it(`is the exporter's: ${c.name}`, () => {
    near(glassLayers(c.bounds, c.radius, c.rotation, c.stroke), c.layers, 'layers');
    near(castShadowOf(c.bounds), c.shadow, 'shadow');
  });
  it('is written only when on, goes to a new magnifier and away with it', () => {
    const both = withLook(mag('m'), { glass: true, shadow: true });
    expect(both).toEqual({ ...mag('m'), glass: true, castShadow: true });
    expect(withLook(both, { glass: false })).toEqual({ ...mag('m'), castShadow: true });
    expect(withLook(both, { glass: false, shadow: false })).toEqual(mag('m'));
    expect(magnifyAnnotation(box('b', 0, 0), true, 2, { glass: true, shadow: false })).toEqual({ ...box('b', 0, 0), magnify: 2, glass: true });
    expect(magnifyAnnotation(both, false, 2)).toEqual({ ...mag('m'), magnify: undefined });
    expect('glass' in magnifyAnnotation(both, false, 2)).toBe(false);
    expect(DEFAULT_STYLE).toMatchObject({ magnifierGlass: true, magnifierShadow: true });
  });
  it('is kept by another shape, a copy, and picked up by the tool', () => {
    const both = withLook(mag('m'), { glass: true, shadow: true });
    expect(convertBoxShape(both, 'ellipse', 2)).toMatchObject({ kind: 'ellipse', glass: true, castShadow: true });
    expect(decodeAnnotations(encodeAnnotations([both]))).toMatchObject([{ glass: true, castShadow: true }]);
    expect(toolStyleFromAnnotation(both, 2)).toMatchObject({ magnifierGlass: true, magnifierShadow: true });
    expect(toolStyleFromAnnotation(mag('m'), 2)).toMatchObject({ magnifierGlass: false, magnifierShadow: false });
  });
  it('has no path for an outline without an area', () => {
    expect(outlinePath({ kind: 'ellipse', x: 0, y: 0, width: 0, height: 4 })).toBe('');
    expect(outlinePath({ kind: 'poly', points: [{ x: 0, y: 1 }, { x: 2, y: 3 }] })).toBe('M0 1L2 3Z');
  });
});

describe('as an object', () => {
  it('is picked anywhere inside: it covers what is behind it', () => {
    const under = box('under', 25, 15);
    expect(hitTopmost([under, mag('m')], { x: 30, y: 16 }, 1)?.id).toBe('m');
    expect(hitTopmost([under, box('plain', 0, 0, { bounds: mag('m').bounds })], { x: 30, y: 16 }, 1)?.id).toBe('under');
    const oval = convertBoxShape(mag('o'), 'ellipse', 2);
    expect(hitTopmost([oval], { x: 30, y: 20 }, 1)?.id).toBe('o');
    expect(hitTopmost([oval], { x: 11, y: 11 }, 1)).toBeNull(); // the corner of its box
  });
  it('keeps its zoom when the picture is resized, turned or flipped', () => {
    const size = { width: 200, height: 100 };
    const map = editPointMap({ op: 'resize', width: 400, height: 200 } as never, size, { width: 400, height: 200 })!;
    expect(mapAnnotation(mag('m'), map)).toMatchObject({ bounds: { x: 20, y: 20, width: 80, height: 40 }, magnify: 2 });
    expect(mapAnnotation(mag('m'), editPointMap({ op: 'flip', axis: 'horizontal' }, size, size)!)).toMatchObject({ magnify: 2 });
  });
  it('round-trips through the annotation clipboard', () => {
    expect(decodeAnnotations(encodeAnnotations([mag('m')]))).toMatchObject([{ kind: 'rect', magnify: 2 }]);
  });
});

describe('what it shows', () => {
  const ids = (es: StackEntry[]) => es.map((e) => (e.t === 'dim' ? 'dim' : e.a.id));
  /** By magnifier: the ids of what it shows. */
  const shown = (stack: StackEntry[]) => Object.fromEntries(shownBehind(stack, measureText).flatMap((c, i) => (c ? [[ids([stack[i]])[0], ids(c.map((j) => stack[j]))]] : [])));
  it('is what comes before it in the list and reaches its source: never what comes after, never itself', () => {
    expect(shown(paintStack([box('far', 150, 80), box('under', 25, 15), mag('m'), box('over', 25, 15)], {}))).toEqual({ m: ['under'] });
  });
  it('leaves the redactions and the image layers to its picture, where they are burned in: never elements of their own', () => {
    const layer: Annotation = { kind: 'image', id: 'i', bounds: { x: 22, y: 15, width: 10, height: 10 }, src: 'data:,' };
    const stack = paintStack([layer, redaction('r', 25, 15), box('under', 25, 15), mag('m')], { draft: redaction('d', 26, 16), draftAfter: 1 });
    expect(ids(stack)).toEqual(['i', 'r', 'd', 'under', 'm']);
    expect(shown(stack)).toEqual({ m: ['under'] });
  });
  it('includes the dim layer of the spotlights only when that layer is behind it', () => {
    expect(shown(paintStack([spot('s', 150, 80), mag('m')], { dimAt: 's' }))).toEqual({ m: ['dim'] });
    expect(shown(paintStack([mag('m'), spot('s', 150, 80)], { dimAt: 's' }))).toEqual({ m: [] });
  });
  it('includes a magnifier behind it, and one that cannot be drawn shows nothing', () => {
    expect(shown(paintStack([mag('a'), mag('b'), mag('bad', { magnify: NaN })], {}))).toEqual({ a: [], b: ['a'] });
  });
  it('is shown while it is being drawn, over everything else', () => {
    expect(shown(paintStack([box('under', 25, 15)], { draft: mag('d') }))).toEqual({ d: ['under'] });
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
  });
  it('keeps them over the image layers and the redactions, which are the picture itself', () => {
    const picture: Annotation = { kind: 'image', id: 'i', bounds: { x: 0, y: 0, width: 5, height: 5 }, src: 'data:,' };
    const hidden: Annotation = { kind: 'redaction', id: 'x', bounds: { x: 0, y: 0, width: 5, height: 5 }, method: 'solid' };
    const list = [box('r', 0, 0), line('l1'), hidden, picture];
    expect(pageTextFirst(paintOrder(list)).map((a) => a.id)).toEqual(['i', 'x', 'l1', 'r']);
  });
  it('leaves everything else where it is', () => {
    const before = paintOrder([line('l1'), box('r', 0, 0), label]);
    expect(pageTextFirst(before)).toBe(before); // the line is under everything already; a label stays where it is
    const only = paintOrder([line('l1'), line('l2')]);
    expect(pageTextFirst(only)).toBe(only);
    const none = paintOrder([box('r', 0, 0), label]);
    expect(pageTextFirst(none)).toBe(none);
  });
});

describe('on screen', () => {
  const doc = { docId: 1, width: 800, height: 600, tileSize: 256, levels: [{ width: 800, height: 600 }] };
  const render = (annotations: Annotation[]) => renderToStaticMarkup(createElement(AnnotationLayer, {
    view: { cx: 400, cy: 300, scale: 1 }, vp: { width: 800, height: 600 }, chrome: false,
    annotator: { annotations, draft: null, editor: null, cropDraft: null, marquee: null, annotationsHidden: false, selectedIds: [], snapGuides: [], pixelSelection: null } as unknown as Annotator,
    ctx: { doc, fetchTile: undefined, interacting: false } as never,
  }));
  const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0;
  it('cuts what it shows to the turned shape, upright, and draws the shape over it', () => {
    const html = render([mag('m', { rotation: 30, cornerRadius: 4 })]);
    expect(html).toContain('<rect x="10" y="10" width="40" height="20" rx="4" transform="rotate(30 30 20)"></rect></clipPath>');
    expect(html).toContain('transform="translate(30 20) scale(2) translate(-30 -20)"');
    expect(html.lastIndexOf('stroke-width="2"')).toBeGreaterThan(html.indexOf('class="magnifier"'));
    expect(render([convertBoxShape(mag('m'), 'ellipse', 2)])).toContain('<ellipse cx="30" cy="20" rx="20" ry="10"></ellipse></clipPath>');
  });
  it('draws magnifiers behind magnifiers down to the nesting limit, and a redaction once: on the picture', () => {
    const html = render([redaction('r', 27, 17), mag('m1'), mag('m2'), mag('m3'), mag('m4')]);
    // m1: 1, m2 with m1: 2, m3 with both: 4, m4 with all three: 8, less m1 three deep in m4
    expect(MAX_NESTING).toBe(3);
    expect(count(html, /class="magnifier"/g)).toBe(14);
    expect(count(html, /class="redaction-solid"/g)).toBe(1);
    const all = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(all).size).toBe(all.length);
  });
  it('does not put an id written by hand in a url(#…)', () => {
    expect(render([mag('a b)')])).toMatch(/clip-path="url\(#lens-[\w-]+\)"/);
    expect(isMagnifier(mag('a b)'))).toBe(true);
  });
});
