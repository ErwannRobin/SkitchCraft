import { describe, expect, it } from 'vitest';
import { TileCache } from './tileCache';

describe('TileCache', () => {
  it('evicts least recently used over budget and calls deleter', () => {
    const del: string[] = [];
    const c = new TileCache<number>(300, (k) => del.push(k));
    c.set('a', 1, 100); c.set('b', 2, 100); c.set('c', 3, 100);
    c.beginFrame(); c.use('a'); // refresh a (visible this frame)
    c.beginFrame();             // new frame: nothing visible
    c.set('d', 4, 100);
    expect(del).toEqual(['b']);
    expect(c.has('a')).toBe(true); expect(c.totalBytes).toBe(300);
  });
  it('never evicts tiles used this frame, even over budget', () => {
    const del: string[] = [];
    const c = new TileCache<number>(200, (k) => del.push(k));
    c.beginFrame();
    c.set('a', 1, 100); c.set('b', 2, 100); c.use('a'); c.use('b');
    c.set('c', 3, 100); // same frame: all marked current
    expect(del).toEqual([]);
    expect(c.totalBytes).toBe(300);
    c.beginFrame(); c.evict();
    expect(del.length).toBe(1);
  });
  it('replace and clear call deleter', () => {
    const del: string[] = [];
    const c = new TileCache<number>(1000, (k) => del.push(k));
    c.set('a', 1, 10); c.set('a', 2, 20);
    expect(del).toEqual(['a']); expect(c.totalBytes).toBe(20);
    c.clear(); expect(del).toEqual(['a', 'a']); expect(c.size).toBe(0);
  });
});
