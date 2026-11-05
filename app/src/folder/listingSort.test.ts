import { describe, expect, it } from 'vitest';
import type { FolderEntry, FolderListing } from '../lib/types';
import { reverseListing, sameEntries, sortVirtual } from './listingSort';

const entry = (name: string, size: number): FolderEntry => ({ path: `/d/${name}`, name, size, modifiedMs: 0 });
const listing = (entries: FolderEntry[], selectedIndex: number | null = null): FolderListing => ({ listingId: 7, folder: '/d', entries, selectedIndex });

describe('reverseListing', () => {
  it('reverses entries, maps the selection and records the order', () => {
    const l = listing([entry('a', 1), entry('b', 2), entry('c', 3)], 0);
    const r = reverseListing(l, null);
    expect(r.listing.entries.map((e) => e.name)).toEqual(['c', 'b', 'a']);
    expect(r.listing.selectedIndex).toBe(2);
    expect(r.listing.listingId).toBe(7);
    expect(r.order).toEqual([2, 1, 0]);
    expect(l.entries.map((e) => e.name)).toEqual(['a', 'b', 'c']);
  });
  it('composes with an earlier order, and reversing twice restores it', () => {
    const l = listing([entry('a', 1), entry('b', 2), entry('c', 3)]);
    const once = reverseListing(l, null);
    const twice = reverseListing(once.listing, once.order);
    expect(twice.listing.entries.map((e) => e.name)).toEqual(['a', 'b', 'c']);
    expect(twice.order).toEqual([0, 1, 2]);
  });
  it('keeps a missing selection missing', () => { expect(reverseListing(listing([entry('a', 1)]), null).listing.selectedIndex).toBeNull(); });
});

describe('sortVirtual', () => {
  const base = [entry('b', 30), entry('a', 10), entry('c', 20)];
  it('sorts and maps back to the backend order', () => {
    const r = sortVirtual(base, listing(base, 0), { key: 'size', descending: false });
    expect(r.listing.entries.map((e) => e.name)).toEqual(['a', 'c', 'b']);
    expect(r.order).toEqual([1, 2, 0]);
    expect(r.listing.selectedIndex).toBe(2);
  });
  it('sorts descending', () => {
    expect(sortVirtual(base, listing(base), { key: 'name', descending: true }).listing.entries.map((e) => e.name)).toEqual(['c', 'b', 'a']);
  });
});

describe('sameEntries', () => {
  it('compares by path set', () => {
    const a = [entry('a', 1), entry('b', 2)];
    expect(sameEntries(a, [a[1], a[0]])).toBe(true);
    expect(sameEntries(a, [a[0]])).toBe(false);
    expect(sameEntries(null, a)).toBe(false);
    expect(sameEntries(a, [a[0], entry('z', 1)])).toBe(false);
  });
});
