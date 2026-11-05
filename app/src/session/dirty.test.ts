import { describe, expect, it } from 'vitest';
import { EMPTY_HISTORY, historyPush, historyUndo, type History } from '../annotate/history';
import type { ImageSummary } from '../lib/types';
import { baselineFrom, dirtyKeys, isDirty, shouldKeepHistory, type Baseline } from './dirty';

const rect = (id: string) => ({ kind: 'rect' as const, id, bounds: { x: 0, y: 0, width: 5, height: 5 }, stroke: null, fill: null, cornerRadius: 0 });
const img = (docId: number) => ({ docId } as ImageSummary);
const withList = (...ids: string[]): History => historyPush(EMPTY_HISTORY, ids.map(rect));

describe('isDirty', () => {
  it('a fresh item is clean', () => expect(isDirty(EMPTY_HISTORY, undefined)).toBe(false));
  it('adding an annotation makes it dirty, undo makes it clean again', () => {
    const h = withList('a');
    expect(isDirty(h, undefined)).toBe(true);
    expect(isDirty(historyUndo(h), undefined)).toBe(false);
  });
  it('saving moves the baseline; undoing past it is dirty again', () => {
    const h = withList('a');
    const b = baselineFrom(h);
    expect(isDirty(h, b)).toBe(false);
    expect(isDirty(historyUndo(h), b)).toBe(true);
    const h2 = historyPush(h, [...h.list, rect('b')]);
    expect(isDirty(h2, b)).toBe(true);
    expect(isDirty(historyUndo(h2), b)).toBe(false);
  });
  it('compares by value as well as by reference', () => {
    const h = withList('a');
    const b = baselineFrom(h);
    expect(isDirty({ ...h, list: [rect('a')] }, b)).toBe(false);
    expect(isDirty({ ...h, list: [{ ...rect('a'), cornerRadius: 3 }] }, b)).toBe(true);
  });
  it('a crop change is dirty', () => {
    const h = { ...EMPTY_HISTORY, crop: { x: 1, y: 1, width: 4, height: 4 } };
    expect(isDirty(h, undefined)).toBe(true);
    expect(isDirty(h, baselineFrom(h))).toBe(false);
    expect(isDirty({ ...h, crop: { x: 1, y: 1, width: 5, height: 4 } }, baselineFrom(h))).toBe(true);
  });
  it('an edited image is dirty by docId', () => {
    const h = { ...EMPTY_HISTORY, image: img(7) };
    expect(isDirty(h, undefined)).toBe(true);
    expect(isDirty(h, baselineFrom(h))).toBe(false);
    expect(isDirty({ ...h, image: img(8) }, baselineFrom(h))).toBe(true);
    expect(isDirty(EMPTY_HISTORY, baselineFrom(h))).toBe(true);
  });
  it('an unsaved document (capture, paste) is always dirty until saved', () => {
    expect(isDirty(EMPTY_HISTORY, 'unsaved')).toBe(true);
    expect(isDirty(EMPTY_HISTORY, baselineFrom(EMPTY_HISTORY))).toBe(false);
  });
});

describe('dirtyKeys', () => {
  it('counts the current annotator plus the store, once per key', () => {
    const baselines = new Map<string, Baseline>([['/c', 'unsaved']]);
    const stored: [string, History][] = [['/a', withList('x')], ['/b', EMPTY_HISTORY], ['/c', EMPTY_HISTORY], ['/cur', withList('stale')]];
    expect(dirtyKeys({ key: '/cur', history: withList('y') }, stored, baselines)).toEqual(['/cur', '/a', '/c']);
  });
  it('a clean current item hides its stale stored copy', () => {
    expect(dirtyKeys({ key: '/cur', history: EMPTY_HISTORY }, [['/cur', withList('stale')]], new Map())).toEqual([]);
  });
  it('works without a current item', () => expect(dirtyKeys(null, [['/a', withList('x')]], new Map())).toEqual(['/a']));
});

describe('shouldKeepHistory', () => {
  it('drops an untouched history', () => expect(shouldKeepHistory(EMPTY_HISTORY, undefined)).toBe(false));
  it('keeps annotations, undo state, a crop and an edited image', () => {
    expect(shouldKeepHistory(withList('a'), undefined)).toBe(true);
    expect(shouldKeepHistory({ ...EMPTY_HISTORY, crop: { x: 0, y: 0, width: 1, height: 1 } }, undefined)).toBe(true);
    // a restored item that only has an image edit: no list, no undo steps
    expect(shouldKeepHistory({ ...EMPTY_HISTORY, image: img(4) }, undefined)).toBe(true);
  });
  it('keeps an unsaved document even when its history is empty', () => expect(shouldKeepHistory(EMPTY_HISTORY, 'unsaved')).toBe(true));
});
