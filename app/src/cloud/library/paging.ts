// Paging and the offline copy of the Cloud library (issue #287 §3.5, mission 4a.2). The explorer reads the service's list
// page by page as the person scrolls (`limit`, `cursor`), with the service's search (`q`), order (`sort`), folder and
// tag. What the service cannot do (the smart lists "Recent", "Editable copies", "Expiring soon", and orders it does not
// know) is done here, on every page read to the end. The last list of the whole library is kept on this device and
// drawn first, so the library shows at once and while offline. Pure functions, no React.
import {
  foldersFromWire, publicationsFromWire, tagsFromWire,
  type CloudFolder, type CloudTag, type ListPage, type ListPageQuery, type ListSort, type Publication,
} from '../../lib/cloud';
import { matches, scopePictures, sortPictures, type Scope, type Sort } from './model';

/** Pictures asked for per page. */
export const PAGE_SIZE = 100;
/** Pages read at most for one list that needs them all (a guard against a cursor that never ends). */
export const MAX_PAGES = 100;
/** Rows from the end of what is loaded at which the next page is asked for. */
export const LOAD_AHEAD = 30;

// ---------- What the service is asked ----------

/** The service's order for a sort of the explorer, or null when it has none (that order is then done here). */
export function serviceSort(s: Sort): ListSort | null {
  if (s.key === 'shared') return s.dir < 0 ? 'newest' : 'oldest';
  if (s.key === 'title' && s.dir > 0) return 'title';
  if (s.key === 'views' && s.dir < 0) return 'views';
  if (s.key === 'size' && s.dir < 0) return 'size';
  if (s.key === 'expires' && s.dir > 0) return 'expiry';
  return null;
}

export interface ListPlan {
  /** Names the service query: a new key starts a new list. */
  key: string;
  query: Omit<ListPageQuery, 'limit' | 'cursor'>;
  /** The scope is filtered here (a smart list). */
  clientScope: boolean;
  /** The order is made here (the service has none like it). */
  clientSort: boolean;
  /** Every page is read, one after the other: the filter or the order needs the whole list. */
  all: boolean;
  /** The whole library (no folder, tag or search): what the offline copy keeps. */
  whole: boolean;
}

/** What to ask the service for a scope, an order and a search. In groups ("Arrange by"), every page is read. */
export function planList(scope: Scope, sort: Sort, q: string, grouped = false): ListPlan {
  const ss = serviceSort(sort);
  const clientScope = scope.type === 'recent' || scope.type === 'editable' || scope.type === 'expiring';
  const query = {
    q: q.trim(), sort: ss ?? 'newest',
    folder: scope.type === 'folder' ? scope.id : null,
    tags: scope.type === 'tag' ? [scope.name] : [],
  };
  const whole = !query.q && query.folder === null && query.tags.length === 0;
  return { key: JSON.stringify(query), query, clientScope, clientSort: ss === null, all: clientScope || ss === null || grouped, whole };
}

/**
 * Adds a page to what is loaded: new pictures at the end, in the service's order; a picture already there is replaced
 * where it is (its facts may have changed), so a picture that moved between two pages never shows twice.
 */
export function mergePage(cur: readonly Publication[], page: readonly Publication[]): Publication[] {
  const at = new Map(cur.map((p, i) => [p.id, i]));
  const out = [...cur];
  for (const p of page) {
    const i = at.get(p.id);
    if (i === undefined) { at.set(p.id, out.length); out.push(p); } else out[i] = p;
  }
  return out;
}

/** The pictures loaded for a query so far. `total`: the service's count for the whole query. */
export interface ListState {
  key: string;
  items: Publication[];
  cursor: string | null;
  total: number | null;
  /** Every page is read. */
  done: boolean;
  pages: number;
}
export const startList = (key: string): ListState => ({ key, items: [], cursor: null, total: null, done: false, pages: 0 });
/** The state after a page arrived. The list ends without a cursor, on a cursor already used, or after MAX_PAGES. */
export function withPage(s: ListState, page: ListPage): ListState {
  const pages = s.pages + 1;
  const cursor = page.nextCursor && page.nextCursor !== s.cursor ? page.nextCursor : null;
  return { ...s, items: mergePage(s.items, page.items), cursor, total: page.total ?? s.total, done: cursor === null || pages >= MAX_PAGES, pages };
}
/** Whether the next page is wanted: the list needs all its pages, or the view is within LOAD_AHEAD rows of its end. */
export const wantsMore = (s: ListState, plan: ListPlan, shownEnd: number, shown: number) =>
  !s.done && (plan.all || shownEnd >= shown - LOAD_AHEAD);

/**
 * The pictures to show from what is loaded. From the service's own answer, only what it could not do is done here; from
 * the offline copy (drawn before the answer, or offline) everything is: scope, search and order.
 */
export function shownPictures(items: readonly Publication[], plan: ListPlan, scope: Scope, sort: Sort, q: string, fromCopy: boolean, lang?: string): Publication[] {
  if (fromCopy) return sortPictures(scopePictures(items, scope).filter((p) => matches(p, q, lang)), sort, lang);
  // The service filtered the folder or tag already; a picture moved or untagged here since then leaves the list at once.
  const inScope = scopePictures(items, scope);
  return plan.clientSort ? sortPictures(inScope, sort, lang) : inScope;
}

/** A failure that means the service cannot be reached (the app is offline). */
export const isOffline = (e: unknown) => (e as { code?: string } | null)?.code === 'offline';

// ---------- The offline copy ----------

export const COPY_KEY = 'sc-library-copy';
/** At most this many pictures and characters are kept (localStorage holds about 5 MB). */
export const COPY_MAX_ITEMS = 2000;
export const COPY_MAX_CHARS = 1_500_000;

export interface LibraryCopy {
  savedAt: number;
  /** The account's e-mail when it was saved: another account never sees it. */
  owner: string | null;
  items: Publication[];
  total: number | null;
  folders: CloudFolder[];
  tags: CloudTag[];
}
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const local = (): Store | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** The copy kept on this device, read tolerantly (a damaged copy is none). */
export function readCopy(store: Store | null = local()): LibraryCopy | null {
  try {
    const raw = store?.getItem(COPY_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (!v || typeof v !== 'object' || v.v !== 1 || typeof v.savedAt !== 'number') return null;
    // Folders and tags are kept as the app reads them; the wire readers take both forms.
    return {
      savedAt: v.savedAt, owner: typeof v.owner === 'string' ? v.owner : null, items: publicationsFromWire(v.items),
      total: typeof v.total === 'number' ? v.total : null, folders: foldersFromWire(v.folders), tags: tagsFromWire(v.tags),
    };
  } catch { return null; }
}

/** Keeps the copy: the first COPY_MAX_ITEMS pictures, fewer when it would pass COPY_MAX_CHARS. */
export function writeCopy(c: LibraryCopy, store: Store | null = local()): void {
  if (!store) return;
  let items = c.items.slice(0, COPY_MAX_ITEMS);
  for (;;) {
    const text = JSON.stringify({ v: 1, ...c, items });
    if (text.length <= COPY_MAX_CHARS || items.length === 0) {
      try { store.setItem(COPY_KEY, text); } catch { /* full or blocked: no copy */ }
      return;
    }
    items = items.slice(0, Math.floor(items.length * 0.75));
  }
}
export function clearCopy(store: Store | null = local()): void {
  try { store?.removeItem(COPY_KEY); } catch { /* blocked */ }
}
/** Pictures with a new folder or new tags (by id); the others are the same objects. */
export const withPatches = (items: readonly Publication[], patches: ReadonlyMap<string, { folderId?: string | null; tags?: string[] }>): Publication[] =>
  items.map((p) => { const x = patches.get(p.id); return x ? { ...p, ...x } : p; });
/** The copy with one picture changed (renamed) or several gone (deleted). */
export function patchCopy(c: LibraryCopy, change: { replace?: Publication; remove?: readonly string[] }): LibraryCopy {
  const gone = new Set(change.remove ?? []);
  const items = c.items.filter((p) => !gone.has(p.id)).map((p) => (change.replace && p.id === change.replace.id ? change.replace : p));
  const removed = c.items.length - items.length;
  return { ...c, items, total: c.total === null ? null : Math.max(0, c.total - removed) };
}
