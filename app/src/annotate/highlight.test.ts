import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { AnnotationItem } from './AnnotationItem';
import { canBeDraft, draftSeed, drawnBounds } from './draft';
import { hitTest } from './geometry';
import { highlightColor, isHighlight } from './highlight';
import { boxShapeOf, convertBoxShape, highlightAnnotation, restyleAnnotation, stepAnnotationSize, toolStyleFromAnnotation } from './restyle';
import { DEFAULT_STYLE, drawsHighlight, shapeFillOf, sizeVariant, type ToolStyle } from './toolState';

const C = { r: 10, g: 20, b: 30, a: 255 }, BLUE = { r: 10, g: 132, b: 255, a: 255 }, bounds = { x: 0, y: 0, width: 100, height: 60 };
const shape = { id: 's', bounds, stroke: { color: C, width: 10 }, fill: null, outline: BLUE, rotation: 15, draft: 7 };
const SHAPES: Annotation[] = [
  { kind: 'rect', cornerRadius: 0, ...shape }, { kind: 'rect', cornerRadius: 12, ...shape }, { kind: 'ellipse', ...shape }, { kind: 'triangle', apex: 0.2, ...shape },
];
const old: Annotation = { kind: 'highlight', id: 'h', bounds, color: { ...C, a: 115 }, rotation: 15 };
const on = (a: Annotation) => highlightAnnotation(a, true, 4);

describe('highlight, a choice of every shape', () => {
  it('goes on and off again without a trace', () => {
    for (const a of SHAPES) {
      const h = on(a);
      expect(isHighlight(h) && highlightColor(h)).toEqual({ ...C, a: 115 });
      expect(on(h)).toBe(h);
      expect(highlightAnnotation(h, false, 4)).toEqual(a);
      expect(highlightAnnotation(a, false, 4)).toBe(a);
      expect(on({ ...a, fill: C } as Annotation)).toEqual(h); // never filled
    }
  });
  it('is only its area: no line, border, Draft style or size', () => {
    for (const a of SHAPES) {
      const h = { ...on(a), rotation: 0 } as Annotation;
      expect(drawnBounds(h)).toEqual(bounds);
      expect(canBeDraft(h)).toBe(false);
      expect(draftSeed(h)).toBeNull();
      expect(hitTest(h, { x: 40, y: 40 }, 0)).toBe(true);
      expect(hitTest(h, { x: 50, y: 63 }, 0)).toBe(false);
      expect(restyleAnnotation(h, undefined, 30, C)).toEqual(h);
      expect(stepAnnotationSize(h, 1, 4)).toBe(h);
      const html = renderToStaticMarkup(createElement(AnnotationItem, { a: h, scale: 1, filters: true, doc: null, fetchRef: { current: null } as never }));
      expect(html).toMatch(/^<(rect|ellipse|polygon) [^>]*fill="rgba\(10,\s?20,\s?30[^>]*><\/\1>$/);
    }
  });
  it('is recolored, and kept when the shape becomes another one', () => {
    for (const a of SHAPES) {
      expect(restyleAnnotation(on(a), BLUE, undefined)).toMatchObject({ highlight: true, stroke: { color: BLUE } });
      for (const to of ['roundRect', 'rect', 'ellipse', 'triangle'] as const) {
        const b = convertBoxShape(on(a), to, 4);
        expect(boxShapeOf(b)).toBe(to);
        expect(b).toMatchObject({ highlight: true, draft: 7, outline: BLUE, rotation: 15 });
      }
    }
  });
  it('is taken up by the tool from a picked one', () => {
    const style = (a: Annotation): ToolStyle => ({ ...DEFAULT_STYLE, shapeMagnifier: true, ...toolStyleFromAnnotation(a, 4) });
    expect(shapeFillOf(style(on(SHAPES[3])))).toBe('highlight');
    expect(shapeFillOf(style(old))).toBe('highlight');
    expect(style(old).shape).toBe('rect');
    expect(shapeFillOf(style(SHAPES[0]))).toBe('outline');
    expect(sizeVariant('shape', style(old))).toBe('highlight');
    expect(drawsHighlight({ ...style(old), shape: 'line' })).toBe(false);
  });
  it('turns the highlight of an older version into any shape or outline, never a link note', () => {
    expect(boxShapeOf(old)).toBe('rect');
    expect(on(old)).toBe(old);
    expect(convertBoxShape(old, 'triangle', 6)).toEqual({ kind: 'triangle', id: 'h', bounds, stroke: { color: C, width: 6 }, fill: null, highlight: true, rotation: 15 });
    expect(highlightAnnotation(old, false, 6)).toEqual({ kind: 'rect', id: 'h', bounds, stroke: { color: C, width: 6 }, fill: null, cornerRadius: 0, rotation: 15 });
    const note = { ...old, link: { url: 'https://a.b' } } as Annotation;
    expect(highlightAnnotation(note, false, 6)).toBe(note);
    expect(toolStyleFromAnnotation(note, 4).shape).toBeUndefined();
  });
});
