import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_COLUMNS, DEFAULT_PREFS, EMPTY_SELECTION, cleanColumns, clickSelect, expiresSoon, folderPath, keySelect, loadPrefs, matches, moveColumn,
  moveIndex, nextSort, planChip, pruneSelection, rectSelect, rootFolders, savePrefs, scopeKey, scopePictures, scrollToRow, selectAll,
  sidebarTags, sortPictures, tilesPerRow, toggleColumn, viewOf, withView, type Selection,
} from './model';
import { layoutRows, visibleRows } from './filing';
import { fakeFolders, fakePictures, fakeTags } from './fake';
import { Items, LIST_ROW, type Item, type ItemsProps } from './Items';

const NOW = Date.UTC(2026, 11, 19, 12);
const pics = fakePictures(40, { free: true, now: NOW });
const ids = (s: Selection) => [...s.ids].sort();

// localStorage for the node environment
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); }, clear: () => store.clear(),
});

describe('scopes and search', () => {
  it('"All pictures" is flat; folders, tags and smart lists filter', () => {
    expect(scopePictures(pics, { type: 'all' })).toHaveLength(40);
    expect(scopePictures(pics, { type: 'folder', id: 'f2' }).every((p) => p.folderId === 'f2')).toBe(true);
    expect(scopePictures(pics, { type: 'folder', id: 'f2' })).toHaveLength(8);
    expect(scopePictures(pics, { type: 'tag', name: 'BUG' }).every((p) => p.tags!.includes('bug'))).toBe(true);
    expect(scopePictures(pics, { type: 'editable' }).every((p) => p.editable)).toBe(true);
    expect(scopePictures(pics, { type: 'expiring' }, NOW)).toHaveLength(pics.filter((p) => expiresSoon(p, NOW)).length);
    expect(scopePictures(pics, { type: 'expiring' }, NOW).length).toBeGreaterThan(0);
    expect(scopePictures(pics, { type: 'recent' }, NOW).every((p) => NOW - Date.parse(p.createdAt) <= 30 * 86_400_000)).toBe(true);
  });
  it('searches titles and tags, without case or accents', () => {
    const p = { ...pics[0], title: 'Écran de connexion', tags: ['Café'] };
    expect(matches(p, 'ecran')).toBe(true);
    expect(matches(p, 'CAFE')).toBe(true);
    expect(matches(p, 'login')).toBe(false);
    expect(matches(p, '  ')).toBe(true);
  });
  it('keys the remembered view by scope', () => {
    expect(scopeKey({ type: 'folder', id: 'f1' })).toBe('folder:f1');
    expect(scopeKey({ type: 'tag', name: ' Bug ' })).toBe(scopeKey({ type: 'tag', name: 'bug' }));
    expect(scopeKey({ type: 'recent' })).toBe('recent');
  });
  it('builds folder paths and shows orphans at the root', () => {
    const folders = fakeFolders(pics);
    expect(folderPath(folders, 'f4').map((f) => f.name)).toEqual(['Work', 'Design reviews', '2026 Q4']);
    expect(folderPath([{ id: 'a', name: 'A', parentId: 'b', count: 0, updatedAt: null }, { id: 'b', name: 'B', parentId: 'a', count: 0, updatedAt: null }], 'a')).toHaveLength(2);
    const orphan = [...folders, { id: 'x', name: 'Lost', parentId: 'gone', count: 0, updatedAt: null }];
    expect(rootFolders(orphan, 'en').map((f) => f.name)).toEqual(['Lost', 'Personal', 'Tutorials', 'Work']);
  });
  it('lists the service tags with counts, plus names only seen on pictures', () => {
    const tags = sidebarTags(fakeTags().slice(0, 2), [...pics, { ...pics[0], tags: ['zeta'] }], 'en');
    expect(tags.map((x) => x.name)).toContain('zeta');
    expect(tags.find((x) => x.name === 'bug')!.count).toBe(pics.filter((p) => p.tags!.includes('bug')).length);
    expect(tags.find((x) => x.name === 'bug')!.color).toBe('#e5484d');
  });
});

describe('sorting and columns', () => {
  it('sorts on every column, both ways, with a stable tie-break', () => {
    for (const key of ['title', 'shared', 'viewed', 'views', 'size', 'dims', 'expires', 'strip', 'editable', 'tags'] as const) {
      const up = sortPictures(pics, { key, dir: 1 }, 'en');
      const down = sortPictures(pics, { key, dir: -1 }, 'en');
      expect(down.map((p) => p.id)).toEqual(up.map((p) => p.id).reverse());
    }
    const bySize = sortPictures(pics, { key: 'size', dir: -1 }, 'en');
    expect(bySize[0].bytes).toBe(Math.max(...pics.map((p) => p.bytes)));
    const byTitle = sortPictures([{ ...pics[0], title: 'b10' }, { ...pics[1], title: 'b9' }], { key: 'title', dir: 1 }, 'en');
    expect(byTitle.map((p) => p.title)).toEqual(['b9', 'b10']);
  });
  it('a click on the sorted column reverses it; another starts in its natural order', () => {
    expect(nextSort({ key: 'shared', dir: -1 }, 'shared')).toEqual({ key: 'shared', dir: 1 });
    expect(nextSort({ key: 'shared', dir: -1 }, 'title')).toEqual({ key: 'title', dir: 1 });
    expect(nextSort({ key: 'title', dir: 1 }, 'size')).toEqual({ key: 'size', dir: -1 });
  });
  it('picks and orders columns; the title stays first', () => {
    expect(toggleColumn(DEFAULT_COLUMNS, 'title')).toEqual(DEFAULT_COLUMNS);
    expect(toggleColumn(DEFAULT_COLUMNS, 'size')).not.toContain('size');
    expect(toggleColumn(DEFAULT_COLUMNS, 'dims').at(-1)).toBe('dims');
    expect(moveColumn(['title', 'shared', 'views'], 'views', -1)).toEqual(['title', 'views', 'shared']);
    expect(moveColumn(['title', 'shared', 'views'], 'shared', -1)).toEqual(['title', 'shared', 'views']);
    expect(moveColumn(['title', 'shared', 'views'], 'views', 1)).toEqual(['title', 'shared', 'views']);
    expect(cleanColumns(['size', 'nope', 'size', 'title'])).toEqual(['title', 'size']);
  });
});

describe('what this device remembers', () => {
  beforeEach(() => store.clear());
  it('remembers the view of each folder', () => {
    let p = loadPrefs();
    expect(viewOf(p, { type: 'all' })).toBe('details');
    p = withView(p, { type: 'folder', id: 'f2' }, 'preview');
    p = withView(p, { type: 'all' }, 'list');
    savePrefs(p);
    const back = loadPrefs();
    expect(viewOf(back, { type: 'folder', id: 'f2' })).toBe('preview');
    expect(viewOf(back, { type: 'all' })).toBe('list');
    expect(viewOf(back, { type: 'folder', id: 'f3' })).toBe('details');
  });
  it('reads a damaged copy as the defaults', () => {
    store.set('sc-library-prefs', JSON.stringify({ views: { all: 'huge', f: 'list' }, columns: 'x', tile: 9999, sort: { key: 'bad', dir: 2 }, pane: false }));
    const p = loadPrefs();
    expect(p.views).toEqual({ f: 'list' });
    expect(p.columns).toEqual(DEFAULT_PREFS.columns);
    expect(p.tile).toBe(256);
    expect(p.sort).toEqual(DEFAULT_PREFS.sort);
    expect(p.pane).toBe(false);
    store.set('sc-library-prefs', '{oops');
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('keeps at most 200 scopes', () => {
    let p = DEFAULT_PREFS;
    for (let i = 0; i < 250; i++) p = withView(p, { type: 'folder', id: `f${i}` }, 'list');
    expect(Object.keys(p.views)).toHaveLength(200);
    expect(p.views['folder:f249']).toBe('list');
  });
});

describe('selection', () => {
  const order = ['a', 'b', 'c', 'd', 'e'];
  it('click, Cmd/Ctrl click and Shift click', () => {
    let s = clickSelect(EMPTY_SELECTION, order, 'b');
    expect(ids(s)).toEqual(['b']);
    s = clickSelect(s, order, 'd', { toggle: true });
    expect(ids(s)).toEqual(['b', 'd']);
    s = clickSelect(s, order, 'b', { toggle: true });
    expect(ids(s)).toEqual(['d']);
    s = clickSelect(s, order, 'a', { shift: true });
    expect(ids(s)).toEqual(['a', 'b']); // from the anchor: the last Cmd click (b)
    expect(s.anchor).toBe('b');
    s = clickSelect(clickSelect(EMPTY_SELECTION, order, 'a'), order, 'c', { shift: true });
    s = clickSelect(s, order, 'e', { shift: true, toggle: true });
    expect(ids(s)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('select all, prune and the rectangle', () => {
    const all = selectAll(order, EMPTY_SELECTION);
    expect(all.ids.size).toBe(5);
    expect(ids(pruneSelection(all, ['a', 'c']))).toEqual(['a', 'c']);
    const before = clickSelect(EMPTY_SELECTION, order, 'a');
    expect(ids(rectSelect(before, ['c', 'd'], false))).toEqual(['c', 'd']);
    expect(ids(rectSelect(before, ['c', 'd'], true))).toEqual(['a', 'c', 'd']);
  });
  it('keys: alone select, Shift extends, Cmd/Ctrl moves the focus only', () => {
    let s = keySelect(EMPTY_SELECTION, order, 'b', {});
    s = keySelect(s, order, 'c', { shift: true });
    s = keySelect(s, order, 'd', { shift: true });
    expect(ids(s)).toEqual(['b', 'c', 'd']);
    s = keySelect(s, order, 'a', { shift: true });
    expect(ids(s)).toEqual(['a', 'b']);
    s = keySelect(s, order, 'e', { toggle: true });
    expect(ids(s)).toEqual(['a', 'b']);
    expect(s.focus).toBe('e');
  });
  it('moves the focus in a list and in a grid of tiles (mirrored in right-to-left)', () => {
    expect(moveIndex(-1, 10, 'ArrowDown')).toBe(0);
    expect(moveIndex(3, 10, 'ArrowDown')).toBe(4);
    expect(moveIndex(9, 10, 'ArrowDown')).toBe(9);
    expect(moveIndex(3, 10, 'ArrowRight')).toBe(3);
    expect(moveIndex(3, 10, 'End')).toBe(9);
    expect(moveIndex(3, 10, 'PageDown', 1, 4)).toBe(7);
    expect(moveIndex(1, 10, 'PageUp', 1, 4)).toBe(0);
    expect(moveIndex(1, 10, 'ArrowDown', 4)).toBe(5);
    expect(moveIndex(5, 10, 'ArrowUp', 4)).toBe(1);
    expect(moveIndex(5, 10, 'ArrowRight', 4)).toBe(6);
    expect(moveIndex(5, 10, 'ArrowRight', 4, 10, true)).toBe(4);
    expect(moveIndex(0, 0, 'ArrowDown')).toBe(-1);
  });
});

describe('virtualization', () => {
  it('draws the rows in sight and a few around them', () => {
    const rows = layoutRows(1000, 1, 28, [], 30);
    expect(visibleRows(rows, 0, 600)).toEqual({ start: 0, end: 28 });
    expect(visibleRows(rows, 28 * 500, 600)).toEqual({ start: 494, end: 528 });
    expect(visibleRows(rows, 28 * 1000, 600).end).toBe(1000);
    expect(visibleRows([], 0, 600)).toEqual({ start: 0, end: 0 });
  });
  it('tiles per row and scrolling to a row', () => {
    expect(tilesPerRow(800, 150)).toBe(4);
    expect(tilesPerRow(100, 256)).toBe(1);
    expect(scrollToRow(0, 280, { top: 3 * 28, height: 28 })).toBe(0);
    expect(scrollToRow(0, 280, { top: 20 * 28, height: 28 })).toBe(21 * 28 - 280);
    expect(scrollToRow(300, 280, { top: 2 * 28, height: 28 })).toBe(56);
  });
  it('renders only a window of 1,000 pictures in each view', () => {
    const many = fakePictures(1000, { free: true, now: NOW });
    const items: Item[] = many.map((p) => ({ kind: 'pic', id: p.id, p }));
    const props = (view: ItemsProps['view'], focus: string | null = null): ItemsProps => ({
      view, items, sel: { ids: new Set(focus ? [focus] : []), anchor: focus, focus }, columns: DEFAULT_COLUMNS, sort: { key: 'shared', dir: -1 },
      tile: 150, tagColor: () => null, showExpiry: true, rtl: false, label: 'Pictures',
      onSort() {}, onPick() {}, onRect() {}, onOpen() {}, onKey() {},
    });
    for (const view of ['list', 'details', 'preview'] as const) {
      const html = renderToStaticMarkup(createElement(Items, props(view)));
      const drawn = (html.match(/data-id="/g) ?? []).length;
      expect(drawn, view).toBeGreaterThan(5);
      expect(drawn, view).toBeLessThan(120);
      if (view !== 'details') expect(html).toContain('aria-setsize="1000"');
      else expect(html).toContain('aria-rowcount="1001"');
    }
    // the focused item is drawn even far away, as the active descendant
    const html = renderToStaticMarkup(createElement(Items, props('list', 'p900')));
    expect(html).toContain('aria-activedescendant="lib-it-p900"');
    expect(html).toContain(`top:${(items.findIndex((x) => x.id === 'p900')) * LIST_ROW}px`);
  });
});

describe('header chip (decision 12)', () => {
  it('Free shows "Get Pro"; a paid plan shows its name; no purchase, no chip', () => {
    expect(planChip({ planRank: 0, planLabel: 'Free', purchases: true })).toEqual({ kind: 'get', label: 'Get Pro' });
    expect(planChip({ planRank: 1, planLabel: 'Pro', purchases: true })).toEqual({ kind: 'plan', label: 'Pro' });
    expect(planChip({ planRank: 0, planLabel: 'Free', purchases: false })).toBeNull();
    expect(planChip(null)).toBeNull();
  });
});
