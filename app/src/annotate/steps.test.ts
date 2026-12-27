import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { nextStepNumber, normalizeSteps, setNextStep, setStepNumber } from './steps';

const C = { r: 255, g: 0, b: 0, a: 255 };
const m = (id: string, number: number): Annotation => ({ kind: 'marker', id, position: { x: 0, y: 0 }, number, color: C, radius: 5 });
const arrow: Annotation = { kind: 'arrow', id: 'x', start: { x: 0, y: 0 }, end: { x: 9, y: 9 }, stroke: { color: C, width: 2 } };
/** "id:number" of each marker, in list order. */
const nums = (l: Annotation[]) => l.flatMap((a) => (a.kind === 'marker' ? [`${a.id}:${a.number}`] : []));

describe('normalizeSteps', () => {
  const three = [m('a', 1), arrow, m('b', 2), m('c', 3)];

  it('closes the gap of a deleted step, keeping the start', () => {
    expect(nums(normalizeSteps(three, three.filter((a) => a.id !== 'b')))).toEqual(['a:1', 'c:2']);
    expect(nums(normalizeSteps(three, three.filter((a) => a.id !== 'a')))).toEqual(['b:1', 'c:2']);
    const from5 = [m('a', 5), m('b', 6), m('c', 7)];
    expect(nums(normalizeSteps(from5, [from5[0], from5[2]]))).toEqual(['a:5', 'c:6']);
  });

  it('puts copies after the last step', () => {
    const next = [...three, { ...(three[2] as object), id: 'b2' } as Annotation, { ...(three[0] as object), id: 'a2' } as Annotation];
    expect(nums(normalizeSteps(three, next))).toEqual(['a:1', 'b:2', 'c:3', 'b2:5', 'a2:4']);
  });

  it('keeps the start of the first steps placed', () => {
    expect(nums(normalizeSteps([arrow], [arrow, m('a', 4)]))).toEqual(['a:4']);
  });

  it('changes nothing when no step is added, removed or renumbered', () => {
    const moved = three.map((a) => (a.kind === 'marker' ? { ...a, position: { x: 3, y: 3 } } : a));
    expect(normalizeSteps(three, moved)).toBe(moved);
    const noMarkers = [arrow];
    expect(normalizeSteps(three, noMarkers)).toBe(noMarkers);
  });

  it('keeps an explicit renumbering', () => {
    const shifted = [m('a', 4), arrow, m('b', 5), m('c', 6)];
    expect(normalizeSteps(three, shifted)).toBe(shifted);
  });
});

describe('setStepNumber', () => {
  const three = [m('a', 1), m('b', 2), m('c', 3)];

  it('moves a step to another place, the others making room', () => {
    expect(nums(setStepNumber(three, 'c', 1))).toEqual(['a:2', 'b:3', 'c:1']);
    expect(nums(setStepNumber(three, 'a', 2))).toEqual(['a:2', 'b:1', 'c:3']);
    expect(nums(setStepNumber(three, 'b', 9))).toEqual(['a:1', 'b:3', 'c:2']);
  });

  it('raising the last step moves every step', () => {
    expect(nums(setStepNumber(three, 'c', 5))).toEqual(['a:3', 'b:4', 'c:5']);
  });

  it('lowering the first step moves every step, never below 1', () => {
    const from5 = [m('a', 5), m('b', 6)];
    expect(nums(setStepNumber(from5, 'a', 2))).toEqual(['a:2', 'b:3']);
    expect(nums(setStepNumber(from5, 'a', -3))).toEqual(['a:1', 'b:2']);
  });

  it('returns the list itself when nothing changes', () => {
    expect(setStepNumber(three, 'b', 2)).toBe(three);
    expect(setStepNumber(three, 'nope', 2)).toBe(three);
  });
});

describe('next step', () => {
  it('follows the last step, or the chosen start', () => {
    expect(nextStepNumber([m('a', 3), m('b', 4)], 1)).toBe(5);
    expect(nextStepNumber([arrow], 7)).toBe(7);
  });

  it('setNextStep moves every step', () => {
    expect(nums(setNextStep([m('a', 1), m('b', 2)], 10))).toEqual(['a:8', 'b:9']);
    expect(nums(setNextStep([m('a', 5), m('b', 6)], 2))).toEqual(['a:1', 'b:2']);
  });
});

describe('steps after one faded out', () => {
  it('new steps go on after it, and the others keep their numbers', () => {
    // 2 faded, 1 is held by the selection
    const list = [m('a', 1), m('c', 3)];
    expect(nextStepNumber(list, 1, 2)).toBe(4);
    expect(nums(normalizeSteps(list, [...list, m('d', 4)], 2))).toEqual(['a:1', 'c:3', 'd:4']);
  });

  it('goes on when all of them faded, or the last one did', () => {
    expect(nextStepNumber([], 1, 3)).toBe(4);
    expect(nums(normalizeSteps([], [m('d', 4)], 3))).toEqual(['d:4']);
    expect(nextStepNumber([m('a', 1)], 1, 3)).toBe(4);
    expect(nums(normalizeSteps([m('a', 1)], [m('a', 1), m('copy', 1)], 3))).toEqual(['a:1', 'copy:4']);
  });

  it('a deleted step still closes its gap, down to the faded one', () => {
    const list = [m('b', 2), m('c', 3), m('d', 4)];
    expect(nums(normalizeSteps(list, [list[1], list[2]], 1))).toEqual(['c:2', 'd:3']);
    expect(nums(normalizeSteps(list, [list[0], list[2]], 2))).toEqual(['b:2', 'd:3']);
  });
});
