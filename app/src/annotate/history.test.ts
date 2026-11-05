import { describe, expect, it } from 'vitest';
import type { Annotation, ImageSummary } from '../lib/types';
import { EMPTY_HISTORY, historyCommit, historyPush, historyRedo, historyUndo, MAX_UNDO_STEPS, type History } from './history';

const ann = (n: number): Annotation => ({ kind: 'redaction', id: `a${n}`, bounds: { x: 0, y: 0, width: 1, height: 1 }, method: 'solid' });
const img = (docId: number) => ({ docId } as ImageSummary);

describe('undo memory limit', () => {
  it('keeps at most 100 undo steps, dropping the oldest with their crop and image entries', () => {
    let s: History = EMPTY_HISTORY;
    for (let i = 1; i <= MAX_UNDO_STEPS + 20; i++) s = historyPush(s, [ann(i)], { x: i, y: 0, width: 1, height: 1 }, img(i));
    expect(MAX_UNDO_STEPS).toBe(100);
    expect(s.past).toHaveLength(100);
    expect(s.pastCrop).toHaveLength(100);
    expect(s.pastImage).toHaveLength(100);
    // oldest kept entry is the state before step 21 (= step 20); the first 20 are gone
    expect(s.past[0][0].id).toBe('a20');
    expect(s.pastCrop[0]?.x).toBe(20);
    expect(s.pastImage[0]?.docId).toBe(20);
    expect(s.list[0].id).toBe(`a${MAX_UNDO_STEPS + 20}`);
  });
  it('undo stops at the cap and redo restores', () => {
    let s: History = EMPTY_HISTORY;
    for (let i = 1; i <= 105; i++) s = historyPush(s, [ann(i)]);
    let u = s, n = 0;
    while (u.past.length) { u = historyUndo(u); n++; }
    expect(n).toBe(100);
    expect(u.list[0].id).toBe('a5');
    expect(historyRedo(u).list[0].id).toBe('a6');
  });
  it('applies to historyCommit too and does nothing below the cap', () => {
    let s: History = EMPTY_HISTORY;
    for (let i = 0; i < 100; i++) s = historyPush(s, [ann(i)]);
    expect(s.past).toHaveLength(100);
    s = historyCommit({ ...s, list: [ann(999)] }, [ann(500)]);
    expect(s.past).toHaveLength(100);
    expect(s.past.at(-1)![0].id).toBe('a500');
    expect(s.past[0][0].id).toBe('a0');
    const small = historyPush(EMPTY_HISTORY, [ann(1)]);
    expect(small.past).toHaveLength(1);
  });
});
