import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { describeStep } from './historyLog';

const C = { r: 1, g: 2, b: 3, a: 255 };
const arrow = (id: string, x = 0): Annotation => ({ kind: 'arrow', id, start: { x, y: 0 }, end: { x: x + 10, y: 10 }, stroke: { color: C, width: 4 } });
const st = (list: Annotation[], crop: { x: number; y: number; width: number; height: number } | null = null) => ({ list, crop, image: null });

const note = (id: string, link: NonNullable<Extract<Annotation, { kind: 'highlight' }>['link']>): Annotation =>
  ({ kind: 'highlight', id, bounds: { x: 0, y: 0, width: 10, height: 5 }, color: { r: 0, g: 0, b: 0, a: 0 }, link });

describe('describeStep', () => {
  it('names the steps that change links', () => {
    expect(describeStep(st([]), st([note('n', { url: 'https://a.b/' })]))).toMatchObject({ text: 'Link added' });
    expect(describeStep(st([]), st([note('n', { url: 'https://a.b/', replaces: '1R' })]))).toMatchObject({ text: 'Link changed' });
    expect(describeStep(st([note('n', { url: 'https://a.b/' })]), st([note('n', { page: 1 })]))).toMatchObject({ text: 'Link changed' });
    expect(describeStep(st([]), st([note('n', { replaces: '1R', removed: true })]))).toMatchObject({ text: 'Link removed' });
    expect(describeStep(st([note('n', { url: 'https://a.b/' })]), st([]))).toMatchObject({ text: 'Link removed' });
  });
  it('names additions, deletions, moves and changes', () => {
    expect(describeStep(st([]), st([arrow('a')]))).toMatchObject({ text: 'Added {what}', vars: { what: 'Arrow' } });
    expect(describeStep(st([arrow('a')]), st([]))).toMatchObject({ text: 'Deleted {what}' });
    expect(describeStep(st([arrow('a')]), st([arrow('a', 50)]))).toMatchObject({ text: 'Moved {what}' });
    expect(describeStep(st([arrow('a')]), st([{ ...arrow('a'), stroke: { color: C, width: 9 } } as Annotation]))).toMatchObject({ text: 'Changed {what}' });
    expect(describeStep(st([]), st([], { x: 0, y: 0, width: 5, height: 5 }))).toMatchObject({ text: 'Cropped' });
  });
});
