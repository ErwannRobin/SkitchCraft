import { describe, expect, it } from 'vitest';
import { EMPTY_HISTORY, historyPush, type History } from '../annotate/history';
import type { Annotation, ImageSummary, RecoveredItem } from '../lib/types';
import { baselineFrom, type Baseline } from './dirty';
import { buildRecoveryItems, originPrefix, planRestore, restoredHistory } from './recoveryItems';

const rect = (id: string): Annotation => ({ kind: 'rect', id, bounds: { x: 0, y: 0, width: 5, height: 5 }, stroke: null, fill: null, cornerRadius: 0 });
const img = (docId: number) => ({ docId, path: `/tmp/d${docId}.png`, fileName: `d${docId}.png` } as ImageSummary);
const annotated = (...ids: string[]): History => historyPush(EMPTY_HISTORY, ids.map(rect));
const none = new Map<string, Baseline>();

describe('buildRecoveryItems', () => {
  it('lists only dirty entries; no dirty entries means an empty list', () => {
    expect(buildRecoveryItems([{ navKey: '/a.png', history: EMPTY_HISTORY, origin: null, stat: null }], none)).toEqual([]);
    const saved = annotated('x');
    expect(buildRecoveryItems([{ navKey: '/a.png', history: saved, origin: null, stat: null }], new Map([['/a.png', baselineFrom(saved)]]))).toEqual([]);
  });
  it('annotation-only items keep the source file as is', () => {
    const [i] = buildRecoveryItems([{ navKey: '/p/a.png', history: annotated('x'), origin: null, stat: { modifiedMs: 9, size: 42 } }], none);
    expect(i).toMatchObject({ key: '/p/a.png', sourcePath: '/p/a.png', fileName: 'a.png', imageDocId: null, sourceModifiedMs: 9, sourceSize: 42 });
    expect(i.annotations).toHaveLength(1);
  });
  it('an edited image keeps its pixels', () => {
    const h = { ...annotated('x'), image: img(7) };
    const [i] = buildRecoveryItems([{ navKey: '/p/a.png', history: h, origin: null, stat: null }], none);
    expect(i.imageDocId).toBe(7);
    expect(i.sourceModifiedMs).toBeNull();
  });
  it('a capture has no source and its own docId, even without annotations', () => {
    const origin = { key: 'capture:2', docId: 11, fileName: 'Screenshot 2026-01-01 at 10.00.00' };
    const [i] = buildRecoveryItems([{ navKey: '/tmp/d11.png', history: EMPTY_HISTORY, origin, stat: { modifiedMs: 1, size: 2 } }], new Map([['/tmp/d11.png', 'unsaved']]));
    expect(i).toMatchObject({ key: 'capture:2', sourcePath: null, fileName: origin.fileName, imageDocId: 11, sourceModifiedMs: null, sourceSize: null, annotations: [] });
  });
  it('an edited capture uses the edited docId', () => {
    const origin = { key: 'clipboard:1', docId: 11, fileName: 'Pasted' };
    const [i] = buildRecoveryItems([{ navKey: '/tmp/d11.png', history: { ...annotated('x'), image: img(12) }, origin, stat: null }], new Map([['/tmp/d11.png', 'unsaved']]));
    expect(i.imageDocId).toBe(12);
  });
});

describe('restore', () => {
  const item = (over: Partial<RecoveredItem>): RecoveredItem => ({ key: '/a.png', sourcePath: '/a.png', fileName: 'a.png', annotations: [rect('x')], crop: null, image: null, sourceChanged: false, ...over });
  it('builds a history from list, crop and image only', () => {
    const h = restoredHistory(item({ crop: { x: 1, y: 2, width: 3, height: 4 }, image: img(3) }));
    expect(h).toEqual({ ...EMPTY_HISTORY, list: [rect('x')], crop: { x: 1, y: 2, width: 3, height: 4 }, image: img(3) });
  });
  it('reopens existing sources, falls back to the recovered pixels, skips what is gone', () => {
    const steps = planRestore([
      item({}), item({ key: '/gone.png', sourcePath: '/gone.png', image: img(5) }), item({ key: '/gone2.png', sourcePath: '/gone2.png' }),
      item({ key: 'capture:3', sourcePath: null, image: img(6) }), item({ key: 'capture:4', sourcePath: null }),
    ], (p) => p === '/a.png');
    expect(steps.map((s) => s.kind)).toEqual(['file', 'origin', 'skip', 'origin', 'skip']);
    expect(steps[1]).toMatchObject({ prefix: 'recovered' });
    expect(steps[3]).toMatchObject({ prefix: 'capture' });
    expect((steps[1] as { history: History }).history.image?.docId).toBe(5);
  });
  it('origin prefixes', () => {
    expect(originPrefix('clipboard:9')).toBe('clipboard');
    expect(originPrefix('/x/y.png')).toBe('recovered');
  });
});
