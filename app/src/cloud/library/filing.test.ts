import { describe, expect, it } from 'vitest';
import {
  canDrop, canMoveFolder, dropKey, folderOutline, folderTree, groupPictures, layoutRows, moveByRow, refusal, retag, rowOfItem, rowsHeight, sendPatches, tagPatch,
  tagState, visibleRows, withoutFolder, type GroupHead, type Patch,
} from './filing';
import { fakeFolders, fakePictures, fakeTags } from './fake';
import { planList, shownPictures, withPatches } from './paging';
import { DEFAULT_SORT, loadPrefs } from './model';

const now = Date.UTC(2026, 11, 19, 12);
const pics = fakePictures(40, { free: true, now });
const folders = fakeFolders(pics);
const find = (id: string) => pics.find((p) => p.id === id);
const inFolder = (id: string | null) => pics.filter((p) => (p.folderId ?? null) === id);

describe('arrange by', () => {
  it('by folder: named with the parents, sorted, no folder last; no picture lost or doubled', () => {
    const g = groupPictures(pics, 'folder', folders, [], 'en');
    expect(g.map((x) => x.label)).toEqual(['Personal', 'Tutorials', 'Work', 'Work › Bugs', 'Work › Customer reports', 'Work › Design reviews', 'Work › Design reviews › 2026 Q4', 'No folder']);
    expect(g.flatMap((x) => x.pictures.map((p) => p.id)).sort()).toEqual(pics.map((p) => p.id).sort());
    expect(g[g.length - 1].pictures).toEqual(inFolder(null));
  });
  it('by tag: under the first tag, with its colour', () => {
    const g = groupPictures(pics, 'tag', folders, fakeTags(), 'en');
    expect(g.find((x) => x.key === 'bug')!.color).toBe('#e5484d');
    expect(g[g.length - 1].label).toBe('No tag');
    expect(g.find((x) => x.key === 'bug')!.pictures.every((p) => p.tags![0] === 'bug')).toBe(true);
  });
  it('by month: the latest first; by kind: the format', () => {
    const m = groupPictures(pics, 'month', folders, [], 'en');
    expect(m[0].label).toBe('December 2026');
    expect(m.map((x) => x.key)).toEqual(m.map((x) => x.key).sort().reverse());
    expect(groupPictures([{ ...pics[0], createdAt: 'odd' }], 'month', folders, [], 'en')).toMatchObject([{ key: '' }]);
    expect(groupPictures(pics, 'kind', folders, [], 'en').map((x) => x.label)).toEqual(['JPEG', 'PNG']);
  });
  it('reads every page, so the counts of the groups are exact; an unknown value is none', () => {
    expect(planList({ type: 'all' }, DEFAULT_SORT, '').all).toBe(false);
    expect(planList({ type: 'all' }, DEFAULT_SORT, '', true).all).toBe(true);
    expect(loadPrefs().arrange).toBe('none');
  });
});

describe('rows with group headers', () => {
  const head = (start: number, count: number): GroupHead => ({ key: `g${start}`, label: '', color: null, start, count });
  // 2 folders, then groups of 5 and 2, 3 per row: [0 1] | H [2 3 4] [5 6] | H [7 8]
  const rows = layoutRows(9, 3, 100, [head(2, 5), head(7, 2)], 30);
  it('starts each group on a new row under its header', () => {
    expect(rows.map((r) => (r.head ? 'H' : [r.start, r.end]))).toEqual([[0, 2], 'H', [2, 5], [5, 7], 'H', [7, 9]]);
    expect(rows.map((r) => r.top)).toEqual([0, 100, 130, 230, 330, 360]);
    expect(rowsHeight(rows)).toBe(460);
    expect([0, 1, 2, 4, 5, 7, 8].map((i) => rowOfItem(rows, i))).toEqual([0, 0, 2, 2, 3, 5, 5]);
    expect(visibleRows(rows, 120, 50, 0)).toEqual({ start: 1, end: 3 });
  });
  it('moves up and down over the headers, in the same column', () => {
    expect(moveByRow(rows, 1, 'ArrowDown', 3)).toBe(3);
    expect(moveByRow(rows, 4, 'ArrowDown', 3)).toBe(6);
    expect(moveByRow(rows, 6, 'ArrowDown', 3)).toBe(8);
    expect(moveByRow(rows, 8, 'ArrowDown', 3)).toBe(8);
    expect(moveByRow(rows, 7, 'ArrowUp', 3)).toBe(5);
    expect(moveByRow(rows, 0, 'PageDown', 9)).toBe(7);
  });
});

describe('folders', () => {
  it('never moves a folder into itself, inside itself or where it is', () => {
    expect([...folderTree(folders, 'f1')].sort()).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
    expect(canMoveFolder(folders, 'f1', 'f4')).toBe(false);
    expect(canMoveFolder(folders, 'f1', 'f1')).toBe(false);
    expect(canMoveFolder(folders, 'f2', 'f1')).toBe(false);
    expect(canMoveFolder(folders, 'f1', null)).toBe(false);
    expect(canMoveFolder(folders, 'f2', null)).toBe(true);
    expect(canMoveFolder(folders, 'f2', 'f6')).toBe(true);
  });
  it('outlines the tree, and moves what a deleted folder held to its parent', () => {
    expect(folderOutline(folders, 'en').map((x) => `${x.level}${x.folder.id}`)).toEqual(['0f7', '0f6', '0f1', '1f2', '1f5', '1f3', '2f4']);
    expect(withoutFolder(folders, 'f3').find((f) => f.id === 'f4')!.parentId).toBe('f1');
  });
  it('knows what can be dropped where', () => {
    const [bug] = inFolder('f2');
    expect(canDrop([bug.id], { type: 'folder', id: 'f2' }, find, folders)).toBe(false);
    expect(canDrop([bug.id], { type: 'folder', id: null }, find, folders)).toBe(true);
    expect(canDrop(['F:f1', bug.id], { type: 'folder', id: 'f4' }, find, folders)).toBe(true);
    expect(canDrop(['F:f1'], { type: 'tag', name: 'ui' }, find, folders)).toBe(false);
    expect([dropKey({ type: 'folder', id: null }), dropKey({ type: 'tag', name: 'UI' })]).toEqual(['root', 'tag:ui']);
  });
});

describe('tags', () => {
  it('compares names without case; a tag renamed onto another becomes one', () => {
    expect(retag(['Bug', 'ui', 'todo'], 'bug', 'UI')).toEqual(['UI', 'todo']);
    expect(retag(['Bug', 'ui'], 'bug', null)).toEqual(['ui']);
    const p = { ...pics[0], tags: ['Bug'] };
    expect(tagPatch(p, 'bug', true, 20)).toBeNull();
    expect(tagPatch(p, 'bug', false, 20)).toEqual({ tags: [] });
    expect(tagPatch(p, 'new', true, 1)).toBe('full');
    expect(tagState([p, { ...p, tags: [] }], 'BUG')).toBe('mixed');
  });
});

describe('sending changes', () => {
  it('sends the same change together, in batches, and says what failed', async () => {
    const calls: [string[], unknown][] = [];
    const patches = new Map<string, Patch>([['a', { folderId: 'x' }], ['b', { tags: ['t'] }], ['c', { folderId: 'x' }], ['d', { folderId: 'x' }]]);
    const out = await sendPatches((ids, c) => {
      calls.push([ids, c]);
      if (ids.includes('d')) return Promise.reject({ code: 'rejected', message: 'folder_depth' });
      return Promise.resolve(ids.filter((id) => id !== 'b').map((id) => ({ id, ok: id !== 'c', error: null })));
    }, patches, 2);
    expect(calls.map((x) => x[0])).toEqual([['a', 'c'], ['d'], ['b']]);
    expect(out.done).toEqual(['a']);
    expect(out.failed.sort()).toEqual(['b', 'c', 'd']);
    expect(out.message).toBe('Folders cannot be nested that deep.');
  });
  it('gives no reason when the service gave none', () => {
    expect(refusal({ code: 'unavailable', message: 'http_500' })).toBeNull();
    expect(refusal({ code: 'rejected', message: 'too_many_folders' })).toBe('You have as many folders as you can.');
  });
  it('a picture moved out of the folder shown leaves the list', () => {
    const scope = { type: 'folder', id: 'f2' } as const;
    const served = inFolder('f2');
    const after = withPatches(served, new Map([[served[0].id, { folderId: null }]]));
    expect(shownPictures(after, planList(scope, DEFAULT_SORT, ''), scope, DEFAULT_SORT, '', false).map((p) => p.id)).toEqual(served.slice(1).map((p) => p.id));
  });
});
