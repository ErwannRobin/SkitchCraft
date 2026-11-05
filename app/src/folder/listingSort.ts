// Re-ordering of the ONE shared listing (filmstrip, grid and ←/→ all read the same array). Pure.
//
// The backend serves thumbnails by position in ITS listing, so every re-ordered listing carries `order`:
// order[i] = index in the backend's listing of the entry shown at position i (null = same order).
import type { FolderListing } from '../lib/types';
import type { SortChoice } from './gridMeta';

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

/** The sort a listing was built with: reversing is enough only when the key is unchanged. */
export type SortAction = 'none' | 'reverse' | 'refetch';
export function sortAction(built: SortChoice | undefined, next: SortChoice): SortAction {
  if (!built || built.key !== next.key) return 'refetch';
  return built.descending === next.descending ? 'none' : 'reverse';
}
