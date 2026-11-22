import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { decodeAnnotations, encodeAnnotations, pasteCopies } from './annotationClipboard';

const black = { r: 0, g: 0, b: 0, a: 255 };
type RectA = Extract<Annotation, { kind: 'rect' }>;
const rect: RectA = { kind: 'rect', id: 'r1', bounds: { x: 10, y: 10, width: 20, height: 10 }, stroke: { color: black, width: 2 }, fill: null, cornerRadius: 0 };

describe('annotation clipboard', () => {
  it('round-trips the annotations', () => {
    expect(decodeAnnotations(encodeAnnotations([rect]))).toEqual([rect]);
  });
  it('ignores any other text', () => {
    expect(decodeAnnotations('hello')).toBeNull();
    expect(decodeAnnotations(null)).toBeNull();
    expect(decodeAnnotations(encodeAnnotations([]))).toBeNull();
  });
  it('pastes copies with new ids, moved by the offset', () => {
    const [c] = pasteCopies([rect], 5, { width: 100, height: 100 }, null);
    expect(c.id).not.toBe(rect.id);
    expect(c).toMatchObject({ kind: 'rect', bounds: { x: 15, y: 15, width: 20, height: 10 } });
  });
  it('centres copies that would land off the picture', () => {
    const far: RectA = { ...rect, bounds: { x: 500, y: 500, width: 20, height: 10 } };
    const [c] = pasteCopies([far], 5, { width: 100, height: 100 }, { x: 40, y: 60 });
    expect(c).toMatchObject({ bounds: { x: 30, y: 55 } });
  });
});
