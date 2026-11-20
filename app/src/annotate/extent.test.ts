import { describe, expect, it } from 'vitest';
import type { Annotation, Color } from '../lib/types';
import { canvasExtent, isGrown, padFor, shiftForExport } from './extent';

const C: Color = { r: 255, g: 0, b: 0, a: 255 };
const box = (id: string, x: number, y: number, width: number, height: number): Annotation =>
  ({ kind: 'rect', id, bounds: { x, y, width, height }, stroke: null, fill: C, cornerRadius: 0 });
const arrow = (): Annotation => ({ kind: 'arrow', id: 'ar', start: { x: 10, y: 10 }, end: { x: 150, y: 10 }, stroke: { color: C, width: 4 } as never, head: false });

describe('canvasExtent', () => {
  it('is the picture without annotations or when they are inside', () => {
    expect(canvasExtent(100, 50, [], null)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
    expect(canvasExtent(100, 50, [box('a', 10, 10, 20, 20)], null)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
  it('grows to every side and may start negative', () => {
    expect(canvasExtent(100, 50, [box('a', -20.5, -3, 10, 10), box('b', 90, 40, 30.2, 30)], null)).toEqual({ x: -21, y: -3, width: 142, height: 73 });
  });
  it('counts the stroke of the shapes', () => {
    expect(canvasExtent(100, 50, [arrow()], null).width).toBe(152);
  });
  it('is the crop when one is set', () => {
    const crop = { x: 5, y: 6, width: 20, height: 10 };
    expect(canvasExtent(100, 50, [box('a', -50, -50, 10, 10)], crop)).toEqual(crop);
  });
  it('ignores PDF link notes', () => {
    const note = { kind: 'highlight', id: 'n', bounds: { x: -90, y: 0, width: 10, height: 10 }, color: C, link: { url: 'https://a.b' } } as unknown as Annotation;
    expect(canvasExtent(100, 50, [note], null)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
  it('does not grow for float noise at the edge', () => {
    expect(canvasExtent(100, 50, [box('a', 0, 0, 100.0000001, 50)], null)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
});

describe('padFor', () => {
  it('is null for the picture', () => {
    expect(padFor({ x: 0, y: 0, width: 100, height: 50 }, 100, 50)).toBeNull();
    expect(isGrown({ x: 0, y: 0, width: 100, height: 50 }, 100, 50)).toBe(false);
  });
  it('is how far the extent reaches past each edge', () => {
    expect(padFor({ x: -21, y: -3, width: 145, height: 73 }, 100, 50)).toEqual({ left: 21, top: 3, right: 24, bottom: 20 });
    expect(padFor({ x: 0, y: 0, width: 130, height: 50 }, 100, 50)).toEqual({ left: 0, top: 0, right: 30, bottom: 0 });
  });
  it('is null for a crop inside the picture', () => {
    expect(padFor({ x: 5, y: 5, width: 20, height: 10 }, 100, 50)).toBeNull();
  });
});

describe('shiftForExport', () => {
  it('moves annotations and crop by the left and top padding', () => {
    const r = shiftForExport([box('a', 1, 2, 3, 4)], { x: 10, y: 10, width: 5, height: 5 }, { left: 21, top: 3, right: 0, bottom: 0 });
    expect(r.annotations[0]).toMatchObject({ bounds: { x: 22, y: 5, width: 3, height: 4 } });
    expect(r.crop).toEqual({ x: 31, y: 13, width: 5, height: 5 });
    expect(shiftForExport([], null, { left: 1, top: 1, right: 0, bottom: 0 }).crop).toBeNull();
  });
});
