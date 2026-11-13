import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { describeStep } from './historyLog';

const C = { r: 1, g: 2, b: 3, a: 255 };
const arrow = (id: string, x = 0): Annotation => ({ kind: 'arrow', id, start: { x, y: 0 }, end: { x: x + 10, y: 10 }, stroke: { color: C, width: 4 } });
const st = (list: Annotation[], crop: { x: number; y: number; width: number; height: number } | null = null) => ({ list, crop, image: null });

describe('describeStep', () => {
  it('names additions, deletions, moves and changes', () => {
    expect(describeStep(st([]), st([arrow('a')]))).toMatchObject({ text: 'Added {what}', vars: { what: 'Arrow' } });
    expect(describeStep(st([arrow('a')]), st([]))).toMatchObject({ text: 'Deleted {what}' });
    expect(describeStep(st([arrow('a')]), st([arrow('a', 50)]))).toMatchObject({ text: 'Moved {what}' });
    expect(describeStep(st([arrow('a')]), st([{ ...arrow('a'), stroke: { color: C, width: 9 } } as Annotation]))).toMatchObject({ text: 'Changed {what}' });
    expect(describeStep(st([]), st([], { x: 0, y: 0, width: 5, height: 5 }))).toMatchObject({ text: 'Cropped' });
  });
});
