import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchResult, Publication } from '../../lib/cloud';
import { fakePictures } from './fake';
import { DeleteQueue, TITLE_MAX, UNDO_MS, checkTitle, runDelete, runRename, type PendingDelete } from './actions';

const pic = fakePictures(1, { free: false, now: Date.UTC(2026, 11, 19) })[0];

describe('rename', () => {
  it('trims, refuses an empty title and does nothing for the same one', () => {
    expect(checkTitle('  New   title ', 'Old')).toEqual({ kind: 'ok', title: 'New title' });
    expect(checkTitle('   ', 'Old')).toEqual({ kind: 'empty' });
    expect(checkTitle(' Old ', 'Old')).toEqual({ kind: 'same' });
    const long = checkTitle('é'.repeat(300), 'Old');
    expect(long.kind === 'ok' && [...long.title].length).toBe(TITLE_MAX);
  });
  it('answers the renamed picture, with its new address', async () => {
    const rename = vi.fn(async (id: string, title: string): Promise<Publication> => ({ ...pic, id, title, url: 'https://skitchcraft.com/s/new-title-p1' }));
    const r = await runRename(rename, 'p1', 'New title');
    expect(rename).toHaveBeenCalledWith('p1', 'New title');
    expect(r.ok && r.picture.url).toBe('https://skitchcraft.com/s/new-title-p1');
  });
  it('turns a refusal into a sentence and its next step', async () => {
    const offline = await runRename(() => Promise.reject({ code: 'offline', message: 'timeout' }), 'p1', 'x');
    expect(offline).toMatchObject({ ok: false, fix: null });
    expect(!offline.ok && offline.message).toMatch(/offline/);
    const revoked = await runRename(() => Promise.reject({ code: 'rejected', message: 'key_revoked' }), 'p1', 'x');
    expect(!revoked.ok && revoked.fix).toEqual({ kind: 'reconnect' });
    const said = await runRename(() => Promise.reject({ code: 'rejected', message: 'odd', serviceMessage: 'Not now.' }), 'p1', 'x');
    expect(!said.ok && said.message).toBe('Not now.');
  });
});

describe('delete', () => {
  const ok = (ids: string[]): BatchResult[] => ids.map((id) => ({ id, ok: true, error: null }));
  it('one picture: one call, without the batch', async () => {
    const remove = vi.fn(async () => {});
    const batch = vi.fn(async (ids: string[]) => ok(ids));
    expect(await runDelete({ remove, batch }, ['a'], 500)).toEqual({ done: ['a'], failed: [], message: null });
    expect(batch).not.toHaveBeenCalled();
  });
  it('several: batches of batchMax; a picture already gone counts as deleted', async () => {
    const remove = vi.fn(async () => {});
    const batch = vi.fn(async (ids: string[]) => ids.map((id) => (id === 'c' ? { id, ok: false, error: 'not_found' } : id === 'd' ? { id, ok: false, error: 'busy' } : { id, ok: true, error: null })));
    const out = await runDelete({ remove, batch }, ['a', 'b', 'c', 'd', 'e'], 2);
    expect(batch.mock.calls.map((c) => c[0])).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    expect(out).toEqual({ done: ['a', 'b', 'c', 'e'], failed: ['d'], message: null });
    expect(remove).not.toHaveBeenCalled();
  });
  it('a batch that fails leaves its pictures, with the reason', async () => {
    let n = 0;
    const batch = async (ids: string[]) => { if (n++ === 1) throw { code: 'offline', message: 'no_connection' }; return ok(ids); };
    const out = await runDelete({ remove: async () => {}, batch }, ['a', 'b', 'c', 'd'], 2);
    expect(out.done).toEqual(['a', 'b']);
    expect(out.failed).toEqual(['c', 'd']);
    expect(out.message).toMatch(/offline/);
  });
  it('without the batch call, one by one', async () => {
    const remove = vi.fn(async (id: string) => { if (id === 'b') throw { code: 'unavailable' }; });
    const out = await runDelete({ remove }, ['a', 'b', 'c'], 500);
    expect(remove).toHaveBeenCalledTimes(3);
    expect(out).toMatchObject({ done: ['a', 'c'], failed: ['b'] });
  });
});

describe('the Undo timer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = () => {
    const run = vi.fn();
    const seen: (PendingDelete | null)[] = [];
    const q = new DeleteQueue(run, (p) => seen.push(p), UNDO_MS, () => Date.now());
    return { run, seen, q };
  };
  it('calls the service only after 5 s', () => {
    const { run, seen, q } = setup();
    q.start(['a', 'b']);
    expect(seen.at(-1)).toEqual({ ids: ['a', 'b'], until: Date.now() + 5000 });
    vi.advanceTimersByTime(4999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledWith(['a', 'b']);
    expect(seen.at(-1)).toBeNull();
    expect(q.current).toBeNull();
  });
  it('Undo cancels it', () => {
    const { run, q } = setup();
    q.start(['a']);
    expect(q.undo()).toEqual(['a']);
    vi.advanceTimersByTime(10_000);
    expect(run).not.toHaveBeenCalled();
    expect(q.undo()).toEqual([]);
  });
  it('closing the explorer sends it at once, and only once', () => {
    const { run, q } = setup();
    q.start(['a']);
    q.flush();
    expect(run).toHaveBeenCalledWith(['a']);
    vi.advanceTimersByTime(10_000);
    q.flush();
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('a second delete sends the first at once and waits for its own Undo', () => {
    const { run, q } = setup();
    q.start(['a']);
    vi.advanceTimersByTime(2000);
    q.start(['b']);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenLastCalledWith(['a']);
    vi.advanceTimersByTime(4999);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenLastCalledWith(['b']);
  });
});
