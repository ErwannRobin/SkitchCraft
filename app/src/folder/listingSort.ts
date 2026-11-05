// Re-ordering of the ONE shared listing (filmstrip, grid and ←/→ all read the same array). Pure.
//
// The backend serves thumbnails by position in ITS listing, so every re-ordered listing carries `order`:
// order[i] = index in the backend's listing of the entry shown at position i (null = same order).
import type { FolderEntry, FolderListing } from '../lib/types';
import { sortEntries, type SortChoice } from './gridMeta';

export interface OrderedListing { listing: FolderListing; order: number[] | null }

/** The same listing in reverse order (descending). `order` is the mapping of `l` itself, composed with the reversal. */
export function reverseListing(l: FolderListing, order: readonly number[] | null): OrderedListing {
  const n = l.entries.length;
  const base = order ?? Array.from({ length: n }, (_, i) => i);
  return {
    listing: { ...l, entries: [...l.entries].reverse(), selectedIndex: l.selectedIndex == null ? null : n - 1 - l.selectedIndex },
    order: base.map((_, i) => base[n - 1 - i]),
  };
}

/** Client-side sort for listings built from explicit files (no folder to re-fetch). `base` is the listing's entries in backend order. */
export function sortVirtual(base: readonly FolderEntry[], l: FolderListing, sort: SortChoice): OrderedListing {
  const at = new Map<string, number>();
  base.forEach((e, i) => { if (!at.has(e.path)) at.set(e.path, i); });
  const entries = sortEntries(base, sort);
  const order = entries.map((e) => at.get(e.path)!);
  const sel = l.selectedIndex == null ? null : l.entries[l.selectedIndex]?.path ?? null;
  const selectedIndex = sel == null ? null : Math.max(0, entries.findIndex((e) => e.path === sel));
  return { listing: { ...l, entries, selectedIndex }, order };
}

/** True when `entries` holds the same paths as `base` (so `base` still describes the listing's backend order). */
export function sameEntries(base: readonly FolderEntry[] | null, entries: readonly FolderEntry[]): base is readonly FolderEntry[] {
  if (!base || base.length !== entries.length) return false;
  const s = new Set(base.map((e) => e.path));
  return entries.every((e) => s.has(e.path));
}
