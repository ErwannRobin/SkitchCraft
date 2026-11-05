// Sort and format helpers for GridView. Pure.
import type { FolderEntry } from '../lib/types';

export type SortKey = 'name' | 'modified' | 'size' | 'dimensions';
export interface SortChoice { key: SortKey; descending: boolean }

export const SORT_KEYS: readonly { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'modified', label: 'Date modified' },
  { key: 'size', label: 'File size' },
  { key: 'dimensions', label: 'Dimensions' },
];

const nameCmp = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Pixel count of an entry; entries carry no dimensions, so the caller supplies them. */
export type DimsOf = (e: FolderEntry) => number | undefined;

/** Comparator for a sort choice; ties fall back to name ascending. */
export function entryComparator(sort: SortChoice, dimsOf?: DimsOf): (a: FolderEntry, b: FolderEntry) => number {
  const dir = sort.descending ? -1 : 1;
  const primary = (a: FolderEntry, b: FolderEntry): number => {
    switch (sort.key) {
      case 'name': return nameCmp.compare(a.name, b.name);
      case 'modified': return a.modifiedMs - b.modifiedMs;
      case 'size': return a.size - b.size;
      case 'dimensions': return (dimsOf?.(a) ?? 0) - (dimsOf?.(b) ?? 0);
    }
  };
  return (a, b) => dir * primary(a, b) || nameCmp.compare(a.name, b.name);
}

/** Sorted copy (stable). */
export function sortEntries(entries: readonly FolderEntry[], sort: SortChoice, dimsOf?: DimsOf): FolderEntry[] {
  return [...entries].sort(entryComparator(sort, dimsOf));
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[u]}`;
}

export function formatDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
