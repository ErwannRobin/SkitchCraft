import { describe, expect, it } from 'vitest';
import type { Publication } from '../../lib/cloud';
import { fakePage, fakePictures, fakeFolders, fakeTags } from './fake';
import {
  COPY_KEY, COPY_MAX_CHARS, MAX_PAGES, clearCopy, isOffline, mergePage, patchCopy, planList, readCopy, serviceSort, shownPictures,
  startList, wantsMore, withPage, writeCopy, type LibraryCopy,
} from './paging';

const now = Date.UTC(2026, 11, 19, 12);
const pics = fakePictures(40, { free: true, now });
const ids = (xs: readonly Publication[]) => xs.map((x) => x.id);

class MemoryStore {
  map = new Map<string, string>();
  quota = Infinity;
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { if (v.length > this.quota) throw new Error('QuotaExceededError'); this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

describe('what the service is asked', () => {
  it('maps the orders it knows, and only those', () => {
    expect(serviceSort({ key: 'shared', dir: -1 })).toBe('newest');
    expect(serviceSort({ key: 'shared', dir: 1 })).toBe('oldest');
    expect(serviceSort({ key: 'title', dir: 1 })).toBe('title');
    expect(serviceSort({ key: 'title', dir: -1 })).toBeNull();
    expect(serviceSort({ key: 'views', dir: -1 })).toBe('views');
    expect(serviceSort({ key: 'size', dir: -1 })).toBe('size');
    expect(serviceSort({ key: 'expires', dir: 1 })).toBe('expiry');
    expect(serviceSort({ key: 'dims', dir: -1 })).toBeNull();
  });
  it('sends search, folder and tag; does the smart lists and unknown orders here, on every page', () => {
    const all = planList({ type: 'all' }, { key: 'shared', dir: -1 }, '  ');
    expect(all).toMatchObject({ query: { q: '', sort: 'newest', folder: null, tags: [] }, all: false, whole: true, clientScope: false, clientSort: false });
    expect(planList({ type: 'folder', id: 'f2' }, { key: 'title', dir: 1 }, 'login ').query).toEqual({ q: 'login', sort: 'title', folder: 'f2', tags: [] });
    expect(planList({ type: 'tag', name: 'bug' }, { key: 'shared', dir: -1 }, '')).toMatchObject({ query: { tags: ['bug'] }, whole: false });
    expect(planList({ type: 'editable' }, { key: 'shared', dir: -1 }, '')).toMatchObject({ clientScope: true, all: true, whole: true });
    expect(planList({ type: 'all' }, { key: 'dims', dir: -1 }, '')).toMatchObject({ clientSort: true, all: true, query: { sort: 'newest' } });
    expect(planList({ type: 'all' }, { key: 'shared', dir: -1 }, 'a').key).not.toBe(all.key);
  });
});

describe('paging', () => {
  it('adds pages without doubles; a picture seen again is replaced where it is', () => {
    const a = pics.slice(0, 3), b = [{ ...pics[1], title: 'Renamed' }, pics[3]];
    const merged = mergePage(a, b);
    expect(ids(merged)).toEqual(ids(pics.slice(0, 4)));
    expect(merged[1].title).toBe('Renamed');
  });
  it('follows the cursor to the end and keeps the total', () => {
    let s = startList('k');
    expect(wantsMore(s, planList({ type: 'all' }, { key: 'shared', dir: -1 }, ''), 0, 0)).toBe(true);
    for (let guard = 0; !s.done && guard < 10; guard++) s = withPage(s, fakePage(pics, { limit: 15, cursor: s.cursor, q: '', sort: 'newest', folder: null, tags: [] }));
    expect(s.pages).toBe(3);
    expect(s.total).toBe(40);
    expect(new Set(ids(s.items)).size).toBe(40);
    // newest first, as the service answers
    expect(s.items[0].createdAt >= s.items[39].createdAt).toBe(true);
  });
  it('ends on a missing or repeated cursor, and after MAX_PAGES', () => {
    const page = { items: pics.slice(0, 2), nextCursor: 'c', total: null };
    const one = withPage(startList('k'), page);
    expect(one.done).toBe(false);
    expect(withPage(one, page).done).toBe(true); // the same cursor again
    expect(withPage(startList('k'), { ...page, nextCursor: null }).done).toBe(true);
    expect(withPage({ ...startList('k'), pages: MAX_PAGES - 1, cursor: 'x' }, page).done).toBe(true);
    expect(one.total).toBeNull();
  });
  it('asks for the next page near the end of what is shown, or always when every page is needed', () => {
    const s = { ...startList('k'), items: pics, pages: 1, cursor: 'c' };
    const plain = planList({ type: 'all' }, { key: 'shared', dir: -1 }, '');
    expect(wantsMore(s, plain, 5, 40)).toBe(false);
    expect(wantsMore(s, plain, 20, 40)).toBe(true);
    expect(wantsMore(s, planList({ type: 'recent' }, { key: 'shared', dir: -1 }, ''), 5, 40)).toBe(true);
    expect(wantsMore({ ...s, done: true }, plain, 40, 40)).toBe(false);
  });
  it('keeps the order and the matches of the service, less what left the scope; the copy is filtered, searched and sorted here', () => {
    const plan = planList({ type: 'folder', id: 'f2' }, { key: 'title', dir: 1 }, 'crash');
    const inside = pics.filter((x) => x.folderId === 'f2').slice(0, 2).reverse();
    const outside = pics.find((x) => x.folderId !== 'f2')!;
    const served = [inside[0], outside, inside[1]];
    expect(shownPictures(served, plan, { type: 'folder', id: 'f2' }, { key: 'title', dir: 1 }, 'crash', false)).toEqual(inside);
    const fromCopy = shownPictures(pics, plan, { type: 'folder', id: 'f2' }, { key: 'title', dir: 1 }, 'crash', true, 'en');
    expect(fromCopy.map((x) => x.title)).toEqual(['Crash on export']);
    const editable = shownPictures(pics, planList({ type: 'editable' }, { key: 'dims', dir: -1 }, ''), { type: 'editable' }, { key: 'dims', dir: -1 }, '', false);
    expect(editable.every((x) => x.editable)).toBe(true);
    expect(editable[0].width * editable[0].height >= editable[editable.length - 1].width * editable[editable.length - 1].height).toBe(true);
  });
  it('knows an offline failure', () => {
    expect(isOffline({ code: 'offline', message: 'timeout' })).toBe(true);
    expect(isOffline({ code: 'unavailable' })).toBe(false);
    expect(isOffline(null)).toBe(false);
  });
});

describe('the copy kept on this device', () => {
  const copy = (items = pics): LibraryCopy => ({ savedAt: now, owner: 'ana@example.com', items, total: items.length, folders: fakeFolders(pics), tags: fakeTags() });
  it('is written and read back', () => {
    const store = new MemoryStore();
    writeCopy(copy(), store);
    const back = readCopy(store)!;
    expect(back.savedAt).toBe(now);
    expect(back.owner).toBe('ana@example.com');
    expect(back.items.map((x) => [x.id, x.title, x.url, x.thumbUrl, x.tags])).toEqual(pics.map((x) => [x.id, x.title, x.url, x.thumbUrl, x.tags]));
    expect(back.folders.map((f) => f.id)).toEqual(fakeFolders(pics).map((f) => f.id));
    expect(back.tags[0]).toEqual(fakeTags()[0]);
    clearCopy(store);
    expect(readCopy(store)).toBeNull();
  });
  it('a damaged or older copy is none', () => {
    const store = new MemoryStore();
    store.setItem(COPY_KEY, '{nope');
    expect(readCopy(store)).toBeNull();
    store.setItem(COPY_KEY, JSON.stringify({ v: 2, savedAt: 1, items: [] }));
    expect(readCopy(store)).toBeNull();
    expect(readCopy(null)).toBeNull();
  });
  it('keeps its size under the cap, newest pictures first', () => {
    const store = new MemoryStore();
    const many = fakePictures(3000, { free: true, now });
    writeCopy(copy(many), store);
    const raw = store.getItem(COPY_KEY)!;
    expect(raw.length).toBeLessThanOrEqual(COPY_MAX_CHARS);
    const back = readCopy(store)!;
    expect(back.items.length).toBeGreaterThan(500);
    expect(back.items.length).toBeLessThan(3000);
    expect(back.items[0].id).toBe(many[0].id);
    expect(back.total).toBe(3000);
  });
  it('a full storage keeps no copy and throws nothing', () => {
    const store = new MemoryStore();
    store.quota = 10;
    expect(() => writeCopy(copy(), store)).not.toThrow();
    expect(readCopy(store)).toBeNull();
  });
  it('reads 2,000 pictures well within the 0.5 s the library has to draw', () => {
    const store = new MemoryStore();
    writeCopy(copy(fakePictures(2000, { free: true, now })), store);
    const t0 = performance.now();
    const back = readCopy(store)!;
    expect(back.items.length).toBeGreaterThan(500);
    expect(performance.now() - t0).toBeLessThan(150);
  });
  it('follows renames and deletes', () => {
    const c = copy();
    const renamed = patchCopy(c, { replace: { ...pics[0], title: 'New', url: 'https://skitchcraft.com/s/new' } });
    expect(renamed.items[0].url).toBe('https://skitchcraft.com/s/new');
    const gone = patchCopy(c, { remove: [pics[0].id, pics[1].id, 'unknown'] });
    expect(gone.items.length).toBe(38);
    expect(gone.total).toBe(38);
  });
});
