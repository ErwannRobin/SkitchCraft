import { describe, expect, it } from 'vitest';
import type { Annotation, Point } from '../lib/types';
import { EMPTY_HISTORY, historyPush, historyRedo, historyUndo } from './history';
import { smartAnnotation } from './recognize';
import { pushSmartDrawing, suggestionAt, type SmartScores } from './smartDraw';

const color = { r: 240, g: 50, b: 110, a: 255 };
const drawing = (id: string, points: Point[]): Extract<Annotation, { kind: 'pen' }> => ({ kind: 'pen', id, points, stroke: { color, width: 4 }, highlighter: false });
const oval = drawing('o', Array.from({ length: 61 }, (_, k) => ({ x: 150 * Math.cos((k * Math.PI) / 30), y: 80 * Math.sin((k * Math.PI) / 30) })));
const scribble = drawing('s', [[0, 0], [40, 80], [80, 0], [120, 80], [160, 0]].map(([x, y]) => ({ x, y })));
const kinds = (l: Annotation[]) => l.map((a) => a.kind);

describe('smart draw in the history', () => {
  it('undo brings the free drawing back with its shapes, then removes it; redo goes the other way', () => {
    const scores: SmartScores = new WeakMap(), done = pushSmartDrawing(EMPTY_HISTORY, oval, scores);
    expect(kinds(done.list)).toEqual(['ellipse']);
    expect(suggestionAt(done, scores)).toBeNull();
    const free = historyUndo(done);
    expect(free.list).toEqual([oval]);
    expect(suggestionAt(free, scores)).toMatchObject({ id: 'o', matches: [{ shape: 'ellipse' }, { shape: 'rect' }, { shape: 'triangle' }] });
    const none = historyUndo(free);
    expect(none.list).toEqual([]);
    expect(suggestionAt(none, scores)).toBeNull();
    const again = historyRedo(none);
    expect(again.list).toEqual([oval]);
    expect(suggestionAt(again, scores)?.id).toBe('o');
    expect(kinds(historyRedo(again).list)).toEqual(['ellipse']);
  });
  it('a picked shape is one step, and its undo offers the shapes again', () => {
    const scores: SmartScores = new WeakMap(), free = historyUndo(pushSmartDrawing(EMPTY_HISTORY, oval, scores));
    const rect = suggestionAt(free, scores)!.matches.find((m) => m.shape === 'rect')!;
    const picked = historyPush(free, [smartAnnotation(oval, rect)]);
    expect(kinds(picked.list)).toEqual(['rect']);
    expect(picked.past).toHaveLength(2);
    expect(suggestionAt(historyUndo(picked), scores)?.id).toBe('o');
  });
  it('a drawing that is no clear shape stays, in one step, with nothing to suggest', () => {
    const scores: SmartScores = new WeakMap(), h = pushSmartDrawing(EMPTY_HISTORY, scribble, scores);
    expect(h.list).toEqual([scribble]);
    expect(h.past).toHaveLength(1);
    expect(suggestionAt(historyUndo(h), scores)).toBeNull();
  });
  it('undoing a later change suggests nothing', () => {
    const scores: SmartScores = new WeakMap(), done = pushSmartDrawing(EMPTY_HISTORY, oval, scores);
    expect(suggestionAt(historyUndo(historyPush(done, [...done.list, scribble])), scores)).toBeNull();
    // the free drawing kept, then something else drawn and undone
    const kept = historyPush(historyUndo(done), [oval, scribble]);
    expect(suggestionAt(historyUndo(kept), scores)).toBeNull();
  });
});
