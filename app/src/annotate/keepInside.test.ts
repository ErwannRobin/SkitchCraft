import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { clipRectToDoc, keepRedactionsInside, shiftRectIntoDoc } from './keepInside';
import { canvasExtent } from './extent';

const doc = { width: 100, height: 80 };
const red = (x: number, y: number, w: number, h: number, id = 'r'): Annotation => ({ kind: 'redaction', id, bounds: { x, y, width: w, height: h }, method: 'pixelate' });

describe('clipRectToDoc', () => {
  it('cuts what is outside the picture', () => {
    expect(clipRectToDoc({ x: -10, y: 70, width: 30, height: 30 }, doc)).toEqual({ x: 0, y: 70, width: 20, height: 10 });
  });
  it('is empty when the rect is all outside', () => {
    expect(clipRectToDoc({ x: 120, y: 10, width: 5, height: 5 }, doc).width).toBe(0);
  });
});

describe('shiftRectIntoDoc', () => {
  it('slides the rect back in, keeping its size', () => {
    expect(shiftRectIntoDoc({ x: 90, y: -5, width: 20, height: 10 }, doc)).toEqual({ x: 80, y: 0, width: 20, height: 10 });
  });
  it('clips a side longer than the picture', () => {
    expect(shiftRectIntoDoc({ x: -10, y: 0, width: 300, height: 10 }, doc)).toEqual({ x: 0, y: 0, width: 100, height: 10 });
  });
});

describe('keepRedactionsInside', () => {
  it('only touches redactions, and returns the same list when nothing changes', () => {
    const arrow: Annotation = { kind: 'arrow', id: 'a', start: { x: -50, y: 0 }, end: { x: 10, y: 10 }, stroke: { color: { r: 0, g: 0, b: 0, a: 255 }, width: 2 } };
    const inside = [arrow, red(10, 10, 20, 20)];
    expect(keepRedactionsInside(inside, doc, 'clip')).toBe(inside);
    const out = keepRedactionsInside([arrow, red(-10, 10, 20, 20)], doc, 'clip');
    expect(out[0]).toBe(arrow);
    expect(out[1]).toMatchObject({ bounds: { x: 0, y: 10, width: 10, height: 20 } });
  });
  it('limits itself to the given ids', () => {
    const out = keepRedactionsInside([red(-10, 0, 20, 20, 'x'), red(-10, 0, 20, 20, 'y')], doc, 'move', new Set(['y']));
    expect(out[0]).toMatchObject({ bounds: { x: -10 } });
    expect(out[1]).toMatchObject({ bounds: { x: 0, width: 20 } });
  });
});

describe('canvasExtent', () => {
  it('is never grown by a redaction', () => {
    expect(canvasExtent(100, 80, [red(-40, -40, 300, 300)], null)).toEqual({ x: 0, y: 0, width: 100, height: 80 });
  });
});
