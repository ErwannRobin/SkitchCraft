import { describe, expect, it, vi } from 'vitest';
import { Lru, createThumbLoader, pdfThumbKey } from './pdfThumbs';
import type { FolderEntry } from '../lib/types';

const entry = (name: string): FolderEntry => ({ path: `/d/${name}`, name, size: 10, modifiedMs: 1 });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('Lru', () => {
  it('evicts the least recently used and reports it', () => {
    const out: number[] = []; const l = new Lru<number>(2, (v) => out.push(v));
    l.set('a', 1); l.set('b', 2); l.get('a'); l.set('c', 3);
    expect(out).toEqual([2]); expect(l.get('b')).toBeUndefined(); expect(l.get('a')).toBe(1); expect(l.size).toBe(2);
  });
});

describe('createThumbLoader', () => {
  it('renders once for several askers and caches', async () => {
    const render = vi.fn(async (_e: FolderEntry) => ({ url: 'u', pages: 3 }));
    const loader = createThumbLoader(render, { cache: new Lru(10) });
    const a = vi.fn(), b = vi.fn();
    loader.request(entry('x.pdf'), a); loader.request(entry('x.pdf'), b);
    await tick();
    expect(render).toHaveBeenCalledTimes(1); expect(a).toHaveBeenCalledWith({ url: 'u', pages: 3 }); expect(b).toHaveBeenCalled();
    const c = vi.fn(); loader.request(entry('x.pdf'), c); // cache hit: answered at once
    expect(c).toHaveBeenCalledTimes(1); expect(render).toHaveBeenCalledTimes(1);
  });
  it('limits concurrency and skips renders nobody waits for', async () => {
    const gates: Array<() => void> = []; let running = 0, peak = 0;
    const render = vi.fn((e: FolderEntry) => new Promise<{ url: string; pages: number }>((res) => { running++; peak = Math.max(peak, running); gates.push(() => { running--; res({ url: e.name, pages: 1 }); }); }));
    const loader = createThumbLoader(render, { concurrency: 1, cache: new Lru(10) });
    loader.request(entry('1.pdf'), () => {});
    const off = loader.request(entry('2.pdf'), () => {});
    const three = vi.fn(); loader.request(entry('3.pdf'), three);
    off(); // 2.pdf scrolled away while queued
    await tick(); gates.shift()!(); await tick(); gates.shift()!(); await tick();
    expect(render.mock.calls.map((c) => c[0].name)).toEqual(['1.pdf', '3.pdf']);
    expect(peak).toBe(1); expect(three).toHaveBeenCalledWith({ url: '3.pdf', pages: 1 });
  });
  it('turns a failed render into a placeholder', async () => {
    const loader = createThumbLoader(async () => { throw new Error('encrypted'); }, { cache: new Lru(10) });
    const cb = vi.fn(); loader.request(entry('p.pdf'), cb); await tick();
    expect(cb).toHaveBeenCalledWith({ url: null, pages: 0 });
  });
  it('keys on path, mtime and size', () => { expect(pdfThumbKey({ path: '/a', modifiedMs: 1, size: 2 })).not.toBe(pdfThumbKey({ path: '/a', modifiedMs: 2, size: 2 })); });
});
