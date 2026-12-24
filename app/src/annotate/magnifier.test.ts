import { createElement, type MutableRefObject } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Annotation, Color, Point, Rect } from '../lib/types';
import { buildSidecar, SIDECAR_KINDS } from '../lib/cloud';
import { DOCUMENT_VERSION, documentVersion, readsDocumentVersion } from '../lib/documentVersion';
import { decodeAnnotations, encodeAnnotations } from './annotationClipboard';
import { canvasExtent } from './extent';
import { AnnotationLayer } from './AnnotationLayer';
import { annotationBounds, hitTest, hitTopmost, isRotatable, translateAnnotation } from './geometry';
import { EMPTY_HISTORY, historyPush, historyRedo, historyUndo } from './history';
import { describeStep } from './historyLog';
import {
  bubbleRect, clampZoom, connectorLine, cornerRadius, detailWidth, drawableLens, isMagnifier, lensOf, MAGNIFIER_ZOOM, magnifierBounds,
  magnifierPartAt, MIN_SOURCE, moveMagnifierPart, placeBubble, resizeSource, restyleMagnifiers, sourcePoint, zoomLabel, zoomSlider, zoomsLabel, zoomToPoint,
  type Lens, type Magnifier,
} from './magnifier';
import { MagnifierItem } from './MagnifierItem';
import { measureText } from './measure';
import { bubbleContents, insideBubble, MAX_NESTING, paintStack, shownUnder, type StackEntry } from './paintStack';
import type { Annotator } from './useAnnotator';
import { restyleAnnotation, styleOfAnnotation, toolStyleFromAnnotation } from './restyle';
import { applyHandleDrag, selectionFrame, selectionHandles, type HandleDrag } from './selection';
import { DEFAULT_STYLE, PALETTE_TOOLS, TOOL_KEYS, TOOLS_WITH_VARIANTS } from './toolState';
import { editPointMap, mapAnnotation, rotateAnnotation, scaleAnnotation } from './transform';

const RED: Color = { r: 255, g: 0, b: 0, a: 255 };
const BLUE: Color = { r: 0, g: 0, b: 255, a: 255 };
/** A 20 × 10 source at (10, 20), shown twice as large around (100, 25): the bubble is 40 × 20 at (80, 15). */
const mag = (id: string, extra: Partial<Magnifier> = {}): Magnifier =>
  ({ kind: 'magnifier', id, source: { x: 10, y: 20, width: 20, height: 10 }, center: { x: 100, y: 25 }, zoom: 2, shape: 'rect', stroke: { color: RED, width: 2 }, ...extra });
const box = (id: string, x: number, y: number, w = 10, h = 10): Annotation =>
  ({ kind: 'rect', id, bounds: { x, y, width: w, height: h }, stroke: null, fill: RED, cornerRadius: 0 });
const redaction = (id: string, x: number, y: number): Annotation =>
  ({ kind: 'redaction', id, bounds: { x, y, width: 10, height: 10 }, method: 'solid' });
const spot = (id: string, x: number, y: number): Annotation =>
  ({ kind: 'spotlight', id, bounds: { x, y, width: 10, height: 10 }, shape: 'rect', dim: 0.5 });

// ---------------------------------------------------------------- the geometry shared with the exporter

interface Shared {
  lenses: { name: string; source: Rect; center: Point; zoom: number; shape: 'rect' | 'ellipse'; bubble: Rect; drawnZoom: number; bubbleRadius: number; sourceRadius: number; connector: [[number, number], [number, number]] | null; shows: { at: [number, number]; is: [number, number] }[] }[];
  undrawable: { name: string; source: Rect; center: Point; zoom: number; why: 'invalid' | 'empty' }[];
  zooms: [number, number][];
  detailWidths: [number, number][];
  handWritten: { name: string; magnifier: Record<string, unknown>; drawn: boolean; zoom?: number; shape?: 'rect' | 'ellipse' }[];
}
const fixtures = import.meta.glob('../../../crates/sc-annotate/tests/fixtures/magnifier_geometry.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const shared = JSON.parse(Object.values(fixtures)[0]) as Shared;

describe('the geometry, on the cases the exporter is tested on (crates/sc-annotate/tests/magnifier.rs)', () => {
  it('reads the shared cases', () => {
    expect(shared.lenses.length).toBeGreaterThanOrEqual(10);
    expect(shared.undrawable.length).toBeGreaterThanOrEqual(4);
  });
  for (const c of shared.lenses) {
    it(`gives the same bubble, radii, line and shown points: ${c.name}`, () => {
      const l = lensOf(c) as Lens;
      expect(typeof l).toBe('object');
      expect(l.zoom).toBeCloseTo(c.drawnZoom, 9);
      for (const k of ['x', 'y', 'width', 'height'] as const) expect(l.bubble[k]).toBeCloseTo(c.bubble[k], 6);
      expect(l.shape).toBe(c.shape);
      expect(cornerRadius(l, l.bubble)).toBeCloseTo(c.bubbleRadius, 6);
      expect(cornerRadius(l, l.source)).toBeCloseTo(c.sourceRadius, 6);
      const line = connectorLine(l);
      if (!c.connector) expect(line).toBeNull();
      else {
        expect(line).not.toBeNull();
        expect(line![0].x).toBeCloseTo(c.connector[0][0], 4); expect(line![0].y).toBeCloseTo(c.connector[0][1], 4);
        expect(line![1].x).toBeCloseTo(c.connector[1][0], 4); expect(line![1].y).toBeCloseTo(c.connector[1][1], 4);
      }
      for (const s of c.shows) {
        const p = sourcePoint(l, { x: s.at[0], y: s.at[1] });
        expect(p.x).toBeCloseTo(s.is[0], 6); expect(p.y).toBeCloseTo(s.is[1], 6);
      }
    });
  }
  it('draws nothing for the same sources as the exporter, for the same reason', () => {
    for (const c of shared.undrawable) expect(lensOf({ ...c, shape: 'rect' }), c.name).toBe(c.why);
  });
  it('clamps the zoom and sizes the mark like the exporter', () => {
    for (const [z, drawn] of shared.zooms) expect(clampZoom(z), `zoom ${z}`).toBeCloseTo(drawn, 9);
    for (const [w, d] of shared.detailWidths) expect(detailWidth(w), `width ${w}`).toBeCloseTo(d, 9);
  });
});

describe('a magnifier that cannot be drawn', () => {
  const bad: [string, Partial<Magnifier>][] = [
    ['a source that is not a number', { source: { x: NaN, y: 0, width: 5, height: 5 } }],
    ['an endless source', { source: { x: 0, y: 0, width: Infinity, height: 5 } }],
    ['a centre that is not a number', { center: { x: 0, y: NaN } }],
    ['a zoom that is not a number', { zoom: NaN }],
    ['an endless zoom', { zoom: Infinity }],
    ['a border that is not a number', { stroke: { color: RED, width: NaN } }],
    ['an inverted source', { source: { x: 30, y: 30, width: -20, height: 10 } }],
  ];
  it('has no lens, no bubble, no handle and is never hit', () => {
    for (const [name, extra] of bad) {
      const m = mag('m', extra);
      expect(lensOf(m), name).toBe('invalid');
      expect(drawableLens(m), name).toBeNull();
      expect(bubbleRect(m), name).toMatchObject({ width: 0, height: 0 });
      expect(magnifierBounds(m), name).toMatchObject({ width: 0, height: 0 });
      expect(magnifierPartAt(m, { x: 100, y: 25 }, 4), name).toBeNull();
      expect(selectionHandles([m], 1, measureText), name).toEqual([]);
      expect(renderToStaticMarkup(createElement(MagnifierItem, { a: m, filters: true, doc: null, fetchRef: { current: undefined } as MutableRefObject<undefined> })), name).toBe('');
    }
  });
  it('lacks a source or a centre altogether (a file written by hand): still no exception', () => {
    const m = { kind: 'magnifier', id: 'm', zoom: 2, shape: 'rect', stroke: { color: RED, width: 2 } } as unknown as Magnifier;
    expect(lensOf(m)).toBe('invalid');
    expect(magnifierBounds(m)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
  it('has nothing to show when its source has no area', () => {
    expect(lensOf(mag('m', { source: { x: 10, y: 10, width: 0, height: 5 } }))).toBe('empty');
    expect(lensOf(mag('m', { source: { x: 10, y: 10, width: 5, height: 0 } }))).toBe('empty');
  });
  it('reads an unknown shape as the default, round one', () => {
    expect((lensOf(mag('m', { shape: 'star' as never })) as Lens).shape).toBe('ellipse');
  });
});

describe('a magnifier written by hand, on the cases the exporter is tested on', () => {
  const fetchRef = { current: undefined } as MutableRefObject<undefined>;
  it('reads the shared cases', () => {
    expect(shared.handWritten.length).toBeGreaterThanOrEqual(12);
  });
  for (const c of shared.handWritten) {
    it(`is drawn, or not, as the exporter does: ${c.name}`, () => {
      const m = c.magnifier as unknown as Magnifier, l = drawableLens(m);
      // never an exception, wherever the layer looks at it
      const html = renderToStaticMarkup(createElement(MagnifierItem, { a: m, filters: true, doc: null, fetchRef }));
      const stack = paintStack([m, mag('over', { source: { x: 0, y: 0, width: 200, height: 200 } })], {});
      expect(() => bubbleContents(stack, measureText)).not.toThrow();
      expect(() => styleOfAnnotation(m, 1000)).not.toThrow();
      expect(() => [magnifierBounds(m), bubbleRect(m), magnifierPartAt(m, { x: 60, y: 60 }, 4), selectionHandles([m], 1, measureText)]).not.toThrow();
      if (!c.drawn) {
        expect(l).toBeNull();
        expect(html).toBe('');
        expect(magnifierBounds(m)).toMatchObject({ width: 0, height: 0 });
        return;
      }
      expect(l).not.toBeNull();
      expect(l!.zoom).toBe(c.zoom);
      expect(l!.shape).toBe(c.shape);
      expect(html).toContain('<clipPath');
    });
  }
});

describe('the zoom', () => {
  it('is drawn between 1 and the limit; the slider offers 1.5 to 6', () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(40)).toBe(MAGNIFIER_ZOOM.limit);
    expect(clampZoom(NaN)).toBe(MAGNIFIER_ZOOM.default);
    expect(MAGNIFIER_ZOOM.default).toBe(DEFAULT_STYLE.magnifierZoom);
    expect(zoomSlider(2)).toEqual({ min: 1.5, max: 6, step: 0.5 });
  });
  it('widens the slider to a zoom a corner drag or a file gave, with a finer step', () => {
    expect(zoomSlider(1.2)).toEqual({ min: 1.2, max: 6, step: 0.05 });
    expect(zoomSlider(9)).toEqual({ min: 1.5, max: 9, step: 0.5 });
    expect(zoomSlider(3.25)).toEqual({ min: 1.5, max: 6, step: 0.05 });
    // several magnifiers selected: the range holds every zoom, and the step is fine as soon as one is off the steps
    expect(zoomSlider(2, 9, 1.2)).toEqual({ min: 1.2, max: 9, step: 0.05 });
    expect(zoomSlider(2, 4)).toEqual({ min: 1.5, max: 6, step: 0.5 });
  });
  it('is written as a factor', () => {
    expect(zoomLabel(2)).toBe('2×');
    expect(zoomLabel(2.5)).toBe('2.5×');
    expect(zoomLabel(3.2499999)).toBe('3.25×');
    // a selection: the zoom its magnifiers share, or from the smallest to the largest when they differ
    expect(zoomsLabel([2, 2])).toBe('2×');
    expect(zoomsLabel([3, 2, 4.5])).toBe('2× – 4.5×');
  });
  it('follows a corner of the bubble: the bubble keeps its centre, the source does not change', () => {
    const m = mag('m');
    // the corner of the 3× bubble: 30 × 15 from the centre
    expect(zoomToPoint(m, { x: 130, y: 40 })).toBeCloseTo(3, 9);
    expect(zoomToPoint(m, { x: 70, y: 10 })).toBeCloseTo(3, 9); // any corner
    expect(zoomToPoint(m, { x: 100, y: 25 })).toBe(1); // on the centre: the smallest
    expect(zoomToPoint(m, { x: 9999, y: 9999 })).toBe(MAGNIFIER_ZOOM.limit);
    expect(zoomToPoint(mag('m', { source: { x: 0, y: 0, width: 0, height: 0 }, zoom: 3 }), { x: 5, y: 5 })).toBe(3);
  });
});

describe('bounds, picking and moving', () => {
  const m = mag('m');
  it('covers the bubble with its border and the source with its mark', () => {
    // bubble 80..120 × 15..35 with half a 2 px border; source 10..30 × 20..30 with half a 1 px mark
    expect(magnifierBounds(m)).toEqual({ x: 9.5, y: 14, width: 111.5, height: 22 });
    expect(annotationBounds(m, measureText)).toEqual(magnifierBounds(m));
    expect(magnifierBounds(mag('m', { stroke: { color: RED, width: 0 } }))).toEqual({ x: 10, y: 15, width: 110, height: 20 });
  });
  it('is picked by its bubble, by the mark around its source and by the line between them', () => {
    expect(magnifierPartAt(m, { x: 100, y: 25 }, 2)).toBe('bubble');
    expect(magnifierPartAt(m, { x: 10, y: 25 }, 2)).toBe('source'); // on the mark
    expect(magnifierPartAt(m, { x: 20, y: 25 }, 2)).toBeNull(); // inside the source: free to draw on and to pick
    expect(magnifierPartAt(m, { x: 55, y: 25 }, 2)).toBe('both'); // the line
    expect(magnifierPartAt(m, { x: 55, y: 40 }, 2)).toBeNull();
    expect(magnifierPartAt(mag('m', { connector: false }), { x: 55, y: 25 }, 2)).toBeNull();
    expect(hitTest(m, { x: 100, y: 25 }, 2, measureText)).toBe(true);
    expect(hitTest(m, { x: 20, y: 25 }, 2, measureText)).toBe(false);
  });
  it('leaves what is inside its source to the annotations there', () => {
    const under = box('under', 15, 22, 6, 6);
    expect(hitTopmost([under, m], { x: 18, y: 25 }, 2, measureText)?.id).toBe('under');
  });
  it('is round when its shape is: the corners of the box of the bubble are not part of it', () => {
    const round = mag('m', { shape: 'ellipse' });
    expect(magnifierPartAt(round, { x: 81, y: 16 }, 0)).toBeNull();
    expect(magnifierPartAt(m, { x: 80.3, y: 15.3 }, 0)).toBeNull(); // past the rounded corner of the rectangle
    expect(magnifierPartAt(m, { x: 83, y: 17 }, 0)).toBe('bubble');
  });
  it('moves one part at a time, or both', () => {
    expect(moveMagnifierPart(m, 'bubble', 5, -3)).toMatchObject({ source: m.source, center: { x: 105, y: 22 } });
    expect(moveMagnifierPart(m, 'source', 5, -3)).toMatchObject({ source: { x: 15, y: 17, width: 20, height: 10 }, center: m.center });
    expect(moveMagnifierPart(m, 'both', 5, -3)).toEqual(translateAnnotation(m, 5, -3));
    expect(translateAnnotation(m, 5, -3)).toMatchObject({ source: { x: 15, y: 17, width: 20, height: 10 }, center: { x: 105, y: 22 }, zoom: 2 });
  });
  it('grows the canvas like any annotation when its bubble passes the edge of the picture', () => {
    expect(canvasExtent(200, 100, [m], null)).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    const out = mag('m', { center: { x: 195, y: 95 } }); // bubble 175..215 × 85..105, plus half the border
    expect(canvasExtent(200, 100, [out], null)).toEqual({ x: 0, y: 0, width: 216, height: 106 });
  });
});

describe('the area shown', () => {
  const m = mag('m');
  it('is resized by its handles; the bubble follows at the same zoom, around the same centre', () => {
    const r = resizeSource(m, 'se', { x: 40, y: 40 });
    expect(r).toMatchObject({ source: { x: 10, y: 20, width: 30, height: 20 }, center: m.center, zoom: 2 });
    expect(bubbleRect(r)).toEqual({ x: 70, y: 5, width: 60, height: 40 });
    expect(resizeSource(m, 'w', { x: 0, y: 999 }).source).toEqual({ x: 0, y: 20, width: 30, height: 10 });
    expect(resizeSource(m, 'n', { x: 999, y: 15 }).source).toEqual({ x: 10, y: 15, width: 20, height: 15 });
  });
  it('never turns inside out: a side stops just before the opposite one', () => {
    expect(resizeSource(m, 'e', { x: -50, y: 0 }).source).toEqual({ x: 10, y: 20, width: MIN_SOURCE, height: 10 });
    expect(resizeSource(m, 'nw', { x: 500, y: 500 }).source).toEqual({ x: 30 - MIN_SOURCE, y: 30 - MIN_SOURCE, width: MIN_SOURCE, height: MIN_SOURCE });
  });
});

describe('a new bubble', () => {
  const source = { x: 40, y: 40, width: 20, height: 20 };
  it('goes beside its source: right, else left, else below, else above', () => {
    expect(placeBubble(source, 2, { width: 200, height: 100 }, 8)).toEqual({ x: 88, y: 50 });
    expect(placeBubble({ ...source, x: 170 }, 2, { width: 200, height: 100 }, 8)).toEqual({ x: 142, y: 50 });
    expect(placeBubble({ x: 20, y: 5, width: 20, height: 20 }, 2, { width: 60, height: 100 }, 8)).toEqual({ x: 30, y: 53 });
    expect(placeBubble({ x: 20, y: 75, width: 20, height: 20 }, 2, { width: 60, height: 100 }, 8)).toEqual({ x: 30, y: 47 });
  });
  it('stays inside the picture along the side it is on', () => {
    expect(placeBubble({ x: 40, y: 0, width: 20, height: 20 }, 2, { width: 200, height: 100 }, 8)).toEqual({ x: 88, y: 20 });
  });
  it('takes the side with the most room when it fits nowhere, kept inside as far as its size allows', () => {
    const p = placeBubble({ x: 10, y: 10, width: 30, height: 30 }, 2, { width: 80, height: 60 }, 8);
    expect(p).toEqual({ x: 50, y: 30 }); // right has the most room; the 60 × 60 bubble fills the height
  });
  it('goes to the right when the picture is not known', () => {
    expect(placeBubble(source, 3, null, 10)).toEqual({ x: 100, y: 50 });
  });
});

describe('the tool', () => {
  it('has a palette button before the crop tool, a key of its own and a variant flyout', () => {
    expect(PALETTE_TOOLS).toContain('magnifier');
    expect(PALETTE_TOOLS.indexOf('magnifier')).toBe(PALETTE_TOOLS.indexOf('spotlight') + 1);
    expect(TOOLS_WITH_VARIANTS).toContain('magnifier');
    expect(TOOL_KEYS.magnifier).toBe('g');
    const keys = Object.values(TOOL_KEYS).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
    expect(TOOL_KEYS.magnifier).not.toBe('m'); // kept for the measure tool
  });
  it('starts round, at 2×, with a line and smoothed pixels', () => {
    expect(DEFAULT_STYLE).toMatchObject({ magnifier: 'ellipse', magnifierZoom: 2, magnifierConnector: true, magnifierPixelated: false });
  });
});

describe('as an object', () => {
  const m = mag('m');
  it('is a magnifier and nothing that turns', () => {
    expect(isMagnifier(m)).toBe(true);
    expect(isMagnifier(box('b', 0, 0))).toBe(false);
    expect(isRotatable(m)).toBe(false);
    expect(rotateAnnotation(m, 30, { x: 0, y: 0 })).toBe(m);
    expect(scaleAnnotation(m, 2, { x: 0, y: 0 })).toBe(m);
  });
  it('has four zoom corners on the bubble and eight handles around the area shown, and no rotate handle', () => {
    const hs = selectionHandles([m], 1, measureText);
    expect(hs.filter((h) => h.kind.k === 'zoom')).toHaveLength(4);
    expect(hs.filter((h) => h.kind.k === 'source')).toHaveLength(8);
    expect(hs.some((h) => h.kind.k === 'rotate')).toBe(false);
    expect(hs.find((h) => h.kind.k === 'zoom' && h.kind.h === 'se')).toMatchObject({ at: { x: 120, y: 35 }, round: false });
    expect(hs.find((h) => h.kind.k === 'source' && h.kind.h === 'nw')).toMatchObject({ at: { x: 10, y: 20 }, round: true });
    expect(selectionFrame([m], measureText)?.box).toEqual(bubbleRect(m));
  });
  it('changes zoom with a corner and source with a source handle, leaving the others alone', () => {
    const other = box('o', 0, 0);
    const d: HandleDrag = { base: [other, m], ids: new Set(['m']), frame: selectionFrame([m], measureText), centre: m.center, start: { x: 120, y: 35 }, shift: false };
    const zoomed = applyHandleDrag({ k: 'zoom', h: 'se' }, d, { x: 130, y: 40 });
    expect(zoomed[0]).toBe(other);
    expect(zoomed[1]).toMatchObject({ zoom: 3, source: m.source, center: m.center });
    const resized = applyHandleDrag({ k: 'source', h: 'e' }, d, { x: 50, y: 0 });
    expect(resized[1]).toMatchObject({ zoom: 2, source: { x: 10, y: 20, width: 40, height: 10 }, center: m.center });
  });
  it('takes the tool colour for its border and the size for its width', () => {
    const r = restyleAnnotation(m, BLUE, 6) as Magnifier;
    expect(r.stroke).toEqual({ color: BLUE, width: 6 });
    expect(styleOfAnnotation(m, 4)).toMatchObject({ color: RED });
    expect(toolStyleFromAnnotation(mag('m', { zoom: 3, connector: false, pixelated: true }), 4))
      .toMatchObject({ magnifier: 'rect', magnifierZoom: 3, magnifierConnector: false, magnifierPixelated: true });
  });
  it('changes shape, zoom, line and pixels from the options, and only writes what differs from the default', () => {
    const list: Annotation[] = [box('b', 0, 0), m, mag('n')];
    const out = restyleMagnifiers(list, new Set(['m', 'b']), { shape: 'ellipse', zoom: 40, connector: false, pixelated: true });
    expect(out[0]).toBe(list[0]);
    expect(out[1]).toMatchObject({ shape: 'ellipse', zoom: MAGNIFIER_ZOOM.limit, connector: false, pixelated: true });
    expect(out[2]).toBe(list[2]);
    const back = restyleMagnifiers(out, new Set(['m']), { connector: true, pixelated: false });
    expect('connector' in back[1]).toBe(false);
    expect('pixelated' in back[1]).toBe(false);
    expect(restyleMagnifiers(list, new Set(['m']), { shape: 'rect', zoom: 2, connector: true })).toBe(list);
  });
  it('is undone and redone with the list', () => {
    let h = historyPush(EMPTY_HISTORY, [m]);
    h = historyPush(h, restyleMagnifiers(h.list, new Set(['m']), { zoom: 4 }));
    expect(h.list).toMatchObject([{ zoom: 4 }]);
    h = historyUndo(h);
    expect(h.list).toEqual([m]);
    h = historyUndo(h);
    expect(h.list).toEqual([]);
    h = historyRedo(historyRedo(h));
    expect(h.list).toMatchObject([{ id: 'm', zoom: 4 }]);
  });
  it('is named in the action history', () => {
    const before = { list: [], crop: null, image: null }, after = { list: [m], crop: null, image: null };
    expect(describeStep(before, after)).toMatchObject({ vars: { what: 'Magnifier' } });
  });
});

describe('edits of the picture', () => {
  const m = mag('m'), size = { width: 200, height: 100 };
  it('follows a crop and an extension: both parts move together', () => {
    const map = editPointMap({ op: 'crop', rect: { x: 5, y: 10, width: 150, height: 80 } }, size, { width: 150, height: 80 })!;
    expect(mapAnnotation(m, map)).toMatchObject({ source: { x: 5, y: 10, width: 20, height: 10 }, center: { x: 95, y: 15 }, zoom: 2, stroke: { width: 2 } });
  });
  it('follows a resize: the source and the border scale, the zoom stays', () => {
    const map = editPointMap({ op: 'resize', width: 400, height: 200 } as never, size, { width: 400, height: 200 })!;
    expect(mapAnnotation(m, map)).toMatchObject({ source: { x: 20, y: 40, width: 40, height: 20 }, center: { x: 200, y: 50 }, zoom: 2, stroke: { width: 4 } });
  });
  it('follows a quarter turn: the source stays an upright box, its sides swapped', () => {
    const map = editPointMap({ op: 'rotate', quarterTurns: 1 }, size, { width: 100, height: 200 })!;
    const r = mapAnnotation(m, map) as Magnifier;
    expect(r.source).toEqual({ x: 70, y: 10, width: 10, height: 20 });
    expect(r.center).toEqual({ x: 75, y: 100 });
    expect(bubbleRect(r)).toEqual({ x: 65, y: 80, width: 20, height: 40 });
  });
  it('follows a flip', () => {
    const map = editPointMap({ op: 'flip', axis: 'horizontal' }, size, size)!;
    expect(mapAnnotation(m, map)).toMatchObject({ source: { x: 170, y: 20, width: 20, height: 10 }, center: { x: 100, y: 25 } });
  });
});

describe('what the bubble shows', () => {
  const m = mag('m');
  const ids = (es: StackEntry[]) => es.map((e) => (e.t === 'dim' ? 'dim' : e.a.id));
  it('is what lies under the magnifier in the list and reaches its source: never what comes after, never itself', () => {
    const list: Annotation[] = [box('far', 150, 80), box('under', 12, 22), m, box('over', 14, 24)];
    const stack = paintStack(list, {});
    expect(ids(stack)).toEqual(['far', 'under', 'm', 'over']);
    expect(ids(shownUnder(stack, 2, m.source, measureText))).toEqual(['under']);
  });
  it('leaves the redactions and the image layers to its picture, where they are burned in: never elements of their own', () => {
    const layer: Annotation = { kind: 'image', id: 'i', bounds: { x: 12, y: 20, width: 10, height: 10 }, src: 'data:,' };
    const stack = paintStack([layer, redaction('r', 15, 20), box('under', 12, 22), m], { draft: redaction('d', 16, 22), draftAfter: 1 });
    expect(ids(stack)).toEqual(['i', 'r', 'd', 'under', 'm']);
    expect(ids(shownUnder(stack, 4, m.source, measureText))).toEqual(['under']);
  });
  it('is worked out once for the whole stack, with the same result', () => {
    const first = mag('first', { center: { x: 20, y: 60 } }), second = mag('second', { source: { x: 5, y: 50, width: 30, height: 20 }, center: { x: 150, y: 60 } });
    const stack = paintStack([redaction('r', 15, 20), box('far', 150, 80), spot('s', 190, 90), box('under', 12, 22), first, box('low', 10, 55), second, mag('bad', { zoom: NaN })], { dimAt: 's' });
    const contents = bubbleContents(stack, measureText);
    stack.forEach((e, i) => {
      const l = e.t === 'item' && isMagnifier(e.a) ? drawableLens(e.a) : null;
      expect(contents[i]?.map((j) => stack[j]) ?? null, `entry ${i}`).toEqual(l ? shownUnder(stack, i, l.source, measureText) : null);
    });
    expect(contents.map((c) => c?.map((j) => ids([stack[j]])[0]) ?? null)).toEqual([null, null, null, null, null, ['dim', 'under'], null, ['dim', 'first', 'low'], null]);
  });
  it('includes the dim layer of the spotlights only when that layer is under the magnifier', () => {
    const under = paintStack([spot('s', 150, 50), m], { dimAt: 's' });
    expect(ids(under)).toEqual(['dim', 's', 'm']);
    expect(ids(shownUnder(under, 2, m.source, measureText))).toEqual(['dim']);
    const over = paintStack([m, spot('s', 150, 50)], { dimAt: 's' });
    expect(ids(shownUnder(over, 0, m.source, measureText))).toEqual([]);
  });
  it('shows a magnifier under it, and is not shown by that one', () => {
    const first = mag('first', { center: { x: 20, y: 60 } }), second = mag('second', { source: { x: 5, y: 50, width: 30, height: 20 }, center: { x: 150, y: 60 } });
    const stack = paintStack([first, second], {});
    expect(ids(shownUnder(stack, 1, second.source, measureText))).toEqual(['first']);
    expect(ids(shownUnder(stack, 0, first.source, measureText))).toEqual([]);
  });
  it('never shows itself, even when its bubble lies over its own source', () => {
    const self = mag('self', { center: { x: 20, y: 25 } });
    const stack = paintStack([self], {});
    expect(shownUnder(stack, 0, self.source, measureText)).toEqual([]);
  });
  it('keeps a redaction being drawn with the redactions, under the magnifier, and any other draft on top', () => {
    const draftRedaction = redaction('d', 12, 22);
    expect(ids(paintStack([m], { draft: draftRedaction, draftAfter: -1 }))).toEqual(['d', 'm']);
    expect(ids(paintStack([redaction('r', 0, 0), m], { draft: draftRedaction, draftAfter: 0 }))).toEqual(['r', 'd', 'm']);
    expect(ids(paintStack([m], { draft: box('d', 0, 0) }))).toEqual(['m', 'd']);
    expect(ids(paintStack([box('t', 0, 0), m], { hidden: 't' }))).toEqual(['m']);
  });
});

describe('bubbles in bubbles', () => {
  // a redaction, and four magnifiers: the source of each holds the bubble of the one before it
  const chain: Annotation[] = [
    { kind: 'redaction', id: 'r', bounds: { x: 10, y: 10, width: 6, height: 6 }, method: 'solid' },
    mag('m1', { source: { x: 8, y: 8, width: 10, height: 10 }, center: { x: 50, y: 20 } }), // bubble 40..60 x 10..30
    mag('m2', { source: { x: 38, y: 8, width: 24, height: 24 }, center: { x: 120, y: 40 } }), // bubble 96..144 x 16..64
    mag('m3', { source: { x: 94, y: 14, width: 52, height: 52 }, center: { x: 250, y: 80 } }), // bubble 198..302 x 28..132
    mag('m4', { source: { x: 196, y: 26, width: 108, height: 108 }, center: { x: 500, y: 300 } }),
  ];
  it('stop at the nesting limit: a bubble that deep has nothing inside', () => {
    const stack = paintStack(chain, {}), contents = bubbleContents(stack, measureText);
    expect(contents).toEqual([null, [], [1], [2], [3]]);
    expect(MAX_NESTING).toBe(3);
    for (let depth = 0; depth < MAX_NESTING; depth++) expect(insideBubble(contents, 4, depth)).toEqual([3]);
    expect(insideBubble(contents, 1, 0)).toEqual([]); // nothing under it: a bubble with its picture only
    expect(insideBubble(contents, 1, MAX_NESTING)).toBeNull(); // past the limit: empty, without even its picture
    expect(insideBubble(contents, 4, MAX_NESTING + 2)).toBeNull();
  });
  it('are drawn by the layer down to the limit; the one past it is an outline without a picture or a copy of what is under it', () => {
    const doc = { docId: 1, width: 800, height: 600, tileSize: 256, levels: [{ width: 800, height: 600 }] };
    const annotator = { annotations: chain, draft: null, editor: null, cropDraft: null, marquee: null, annotationsHidden: false, selectedIds: [], snapGuides: [], pixelSelection: null } as unknown as Annotator;
    const html = renderToStaticMarkup(createElement(AnnotationLayer, {
      view: { cx: 400, cy: 300, scale: 1 }, vp: { width: 800, height: 600 }, annotator, chrome: false,
      ctx: { doc, fetchTile: undefined, interacting: false } as never,
    }));
    const count = (re: RegExp) => html.match(re)?.length ?? 0;
    // m1; m2 with m1; m3 with m2 with m1; m4 with m3 with m2 with m1: ten magnifiers drawn
    expect(count(/class="magnifier"/g)).toBe(10);
    // only the last of them (m1, three bubbles deep in m4) has no inside: nine have the clipped group that holds the picture
    expect(count(/<clipPath id="lens-/g)).toBe(9);
    expect(count(/clip-path="url\(#lens-/g)).toBe(9);
    // the redaction is drawn once, on the picture: no bubble holds it as an element (it is in the picture they enlarge)
    expect(count(/class="redaction-solid"/g)).toBe(1);
  });
});

describe('on screen', () => {
  const fetchRef = { current: undefined } as MutableRefObject<undefined>;
  const draw = (a: Magnifier) => renderToStaticMarkup(createElement(MagnifierItem, { a, filters: true, doc: null, fetchRef }));
  it('draws an empty bubble as its outline only: no clipped group, so no picture and nothing under it', () => {
    const html = renderToStaticMarkup(createElement(MagnifierItem, { a: mag('m'), filters: true, doc: null, fetchRef, empty: true }, createElement('rect', { id: 'under' })));
    expect(html).toContain('class="magnifier"');
    expect(html).not.toContain('<clipPath');
    expect(html).not.toContain('id="under"');
    expect(html).not.toContain('<image');
  });
  it('cuts the enlarged picture to the bubble and maps the centre of the source to the centre of the bubble', () => {
    const html = draw(mag('m'));
    expect(html).toContain('<clipPath');
    expect(html).toContain('translate(100 25) scale(2) translate(-20 -25)');
    expect(html).toMatch(/clip-path="url\(#lens-[A-Za-z0-9_-]+\)"/);
  });
  it('draws the bubble as an ellipse or a rounded rectangle, with the same radius as the exporter', () => {
    expect(draw(mag('m', { shape: 'ellipse' }))).toContain('<ellipse cx="100" cy="25" rx="20" ry="10"');
    expect(draw(mag('m'))).toContain('rx="2.4"'); // 0.12 × the shorter side of the 40 × 20 bubble
  });
  it('draws the line only when asked, and no border, mark or line for a border without width', () => {
    expect(draw(mag('m'))).toContain('<line');
    expect(draw(mag('m', { connector: false }))).not.toContain('<line');
    const bare = draw(mag('m', { stroke: { color: RED, width: 0 } }));
    expect(bare).not.toContain('<line');
    expect(bare).toContain('<clipPath');
  });
  it('does not put an id written by hand in a url(#…)', () => {
    const html = draw(mag('a b)"><script>', {}));
    expect(html).not.toContain('<script>');
    expect(html).toMatch(/clip-path="url\(#lens-[A-Za-z0-9_-]+\)"/);
  });
});

describe('serialization', () => {
  const list: Annotation[] = [mag('a', { shape: 'ellipse', zoom: 2.5, connector: false, pixelated: true, outline: BLUE }), mag('b')];
  it('round-trips through JSON as saved in a document', () => {
    expect(JSON.parse(JSON.stringify(list))).toEqual(list);
    expect(JSON.parse(JSON.stringify(list[1]))).toEqual({
      kind: 'magnifier', id: 'b', source: { x: 10, y: 20, width: 20, height: 10 }, center: { x: 100, y: 25 }, zoom: 2, shape: 'rect', stroke: { color: RED, width: 2 },
    });
  });
  it('round-trips through the annotation clipboard', () => {
    expect(decodeAnnotations(encodeAnnotations(list))).toEqual(list);
  });
  it('makes the document a version 3 one; each kind takes the lowest version that reads it', () => {
    expect(documentVersion([mag('m')])).toBe(3); // a magnifier only
    expect(documentVersion([spot('s', 0, 0)])).toBe(2); // a spotlight only
    expect(documentVersion([spot('s', 0, 0), mag('m'), box('r', 0, 0)])).toBe(3); // both
    expect(documentVersion([box('r', 0, 0)])).toBe(1); // neither
    expect(documentVersion([])).toBe(1);
    expect(DOCUMENT_VERSION).toBeGreaterThanOrEqual(3);
  });
  it('is refused by an app that reads version 2 at most, and read by this one', () => {
    const written = documentVersion([mag('m')]);
    expect(readsDocumentVersion(written, 2)).toBe(false);
    expect(readsDocumentVersion(written, 1)).toBe(false);
    expect(readsDocumentVersion(written)).toBe(true);
    expect(readsDocumentVersion(2, 2)).toBe(true); // a spotlight file stays readable by a version 2 app
    expect(readsDocumentVersion(undefined, 2)).toBe(true); // a file from before versions
    expect(readsDocumentVersion(DOCUMENT_VERSION + 1)).toBe(false);
  });
  it('is described in the sidecar of a share by its bubble, its shape and its colour', () => {
    expect(SIDECAR_KINDS).toContain('magnifier');
    const s = buildSidecar([mag('a', { shape: 'ellipse' }), mag('bad', { zoom: NaN })], { x: 5, y: 5, width: 200, height: 100 }, 200, 100);
    expect(s.annotations).toEqual([{ kind: 'magnifier', x: 75, y: 10, width: 40, height: 20, shape: 'ellipse', color: '#ff0000' }]);
  });
});
