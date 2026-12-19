// The Cloud library explorer's model (issue #287 §3.5, docs/ui/cloud.md §4.11, mock-up docs/mockups/cloud/library.html):
// what the sidebar shows, which pictures a scope and a search keep, how they sort, the Details columns, what this device
// remembers (view per folder, columns, preview pane, thumbnail size), the selection of a file manager and the window
// of rows a virtualized view draws. Pure functions, no React, so they are tested alone.
import { t } from '../../i18n';
import { tagKey, type CloudFolder, type CloudTag, type Publication } from '../../lib/cloud';
import { loadJson, saveJson } from '../../ui/storage';

const DAY = 86_400_000;
/** "Recent" and "Expiring soon" look 30 days back and ahead. */
export const RECENT_DAYS = 30;
export const EXPIRING_DAYS = 30;

// ---------- Scopes (the sidebar) ----------

export type Scope =
  | { type: 'all' } | { type: 'recent' } | { type: 'editable' } | { type: 'expiring' }
  | { type: 'folder'; id: string } | { type: 'tag'; name: string };
export type SmartScope = 'all' | 'recent' | 'editable' | 'expiring';

/** The key under which this device remembers the view of a scope. */
export const scopeKey = (s: Scope): string => s.type === 'folder' ? `folder:${s.id}` : s.type === 'tag' ? `tag:${tagKey(s.name)}` : s.type;
export const sameScope = (a: Scope, b: Scope) => scopeKey(a) === scopeKey(b);

const time = (iso: string | null | undefined) => {
  const n = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(n) ? null : n;
};
/** Days from now to `iso` (negative: in the past), rounded up; null without a date. */
export const daysUntil = (iso: string | null | undefined, now = Date.now()) => {
  const n = time(iso);
  return n === null ? null : Math.ceil((n - now) / DAY);
};
export const expiresSoon = (p: Publication, now = Date.now()) => {
  const d = daysUntil(p.expiresAt, now);
  return d !== null && d <= EXPIRING_DAYS;
};
export const isRecent = (p: Publication, now = Date.now()) => {
  const n = time(p.createdAt);
  return n !== null && now - n <= RECENT_DAYS * DAY;
};
const hasTag = (p: Publication, name: string) => (p.tags ?? []).some((x) => tagKey(x) === tagKey(name));

/** The pictures of a scope. "All pictures" is flat: every picture, whatever its folder (decision 13). */
export function scopePictures(items: readonly Publication[], s: Scope, now = Date.now()): Publication[] {
  switch (s.type) {
    case 'all': return [...items];
    case 'recent': return items.filter((p) => isRecent(p, now));
    case 'editable': return items.filter((p) => p.editable);
    case 'expiring': return items.filter((p) => expiresSoon(p, now));
    case 'folder': return items.filter((p) => p.folderId === s.id);
    case 'tag': return items.filter((p) => hasTag(p, s.name));
  }
}

/** Titles and tags that contain the search (case and accents ignored, as the service compares). */
export function matches(p: Publication, q: string, lang?: string): boolean {
  const needle = fold(q, lang);
  if (!needle) return true;
  return fold(p.title, lang).includes(needle) || (p.tags ?? []).some((x) => fold(x, lang).includes(needle));
}
const fold = (s: string, lang?: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase(lang).trim().replace(/\s+/g, ' ');

// ---------- Folders ----------

export const childFolders = (folders: readonly CloudFolder[], parent: string | null, lang?: string) =>
  folders.filter((f) => (f.parentId ?? null) === parent && f.id !== parent).sort((a, b) => collator(lang).compare(a.name, b.name));
/** The folder and its ancestors, root first (stops on a loop). */
export function folderPath(folders: readonly CloudFolder[], id: string): CloudFolder[] {
  const out: CloudFolder[] = [];
  const seen = new Set<string>();
  let f = folders.find((x) => x.id === id);
  while (f && !seen.has(f.id)) { seen.add(f.id); out.unshift(f); f = f.parentId ? folders.find((x) => x.id === f!.parentId) : undefined; }
  return out;
}
/** Folders whose parent is gone show at the root, so none is lost. */
export function rootFolders(folders: readonly CloudFolder[], lang?: string) {
  const ids = new Set(folders.map((f) => f.id));
  return folders.filter((f) => !f.parentId || !ids.has(f.parentId)).sort((a, b) => collator(lang).compare(a.name, b.name));
}

// ---------- Sorting ----------

export type SortKey = 'title' | 'shared' | 'viewed' | 'views' | 'size' | 'dims' | 'expires' | 'strip' | 'editable' | 'tags';
export interface Sort { key: SortKey; dir: 1 | -1 }
export const DEFAULT_SORT: Sort = { key: 'shared', dir: -1 };
const collators = new Map<string, Intl.Collator>();
export function collator(lang?: string): Intl.Collator {
  const k = lang ?? '';
  let c = collators.get(k);
  if (!c) { c = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' }); collators.set(k, c); }
  return c;
}
const num = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity) || 0;
export const pageViews = (p: Publication) => p.pageViews ?? p.views;
export const fileViews = (p: Publication) => p.rawHits ?? 0;
function comparer(key: SortKey, lang?: string): (a: Publication, b: Publication) => number {
  const c = collator(lang);
  switch (key) {
    case 'title': return (a, b) => c.compare(a.title, b.title);
    case 'shared': return (a, b) => num(time(a.createdAt), time(b.createdAt));
    case 'viewed': return (a, b) => num(time(a.lastViewedAt), time(b.lastViewedAt));
    case 'views': return (a, b) => pageViews(a) - pageViews(b);
    case 'size': return (a, b) => a.bytes - b.bytes;
    case 'dims': return (a, b) => a.width * a.height - b.width * b.height;
    case 'expires': return (a, b) => num(time(a.expiresAt), time(b.expiresAt));
    case 'strip': return (a, b) => Number(!!a.watermarked) - Number(!!b.watermarked);
    case 'editable': return (a, b) => Number(!!a.editable) - Number(!!b.editable);
    case 'tags': return (a, b) => c.compare((a.tags ?? []).join(', '), (b.tags ?? []).join(', '));
  }
}
/** Sorted copy; ties fall back on the title, then the id, so the order never jumps. */
export function sortPictures(items: readonly Publication[], s: Sort, lang?: string): Publication[] {
  const by = comparer(s.key, lang);
  const title = comparer('title', lang);
  return [...items].sort((a, b) => (by(a, b) || title(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) * s.dir);
}
/** A click on a column: the same column reverses, another starts in its natural order (dates and figures: biggest first). */
export function nextSort(cur: Sort, key: SortKey): Sort {
  if (cur.key === key) return { key, dir: cur.dir === 1 ? -1 : 1 };
  return { key, dir: key === 'title' || key === 'tags' || key === 'expires' ? 1 : -1 };
}

// ---------- Details columns ----------

export const COLUMNS: readonly SortKey[] = ['title', 'shared', 'viewed', 'views', 'size', 'dims', 'expires', 'strip', 'editable', 'tags'];
export const DEFAULT_COLUMNS: SortKey[] = ['title', 'shared', 'views', 'size', 'expires', 'tags'];
export const NUMERIC_COLUMNS: ReadonlySet<SortKey> = new Set(['views', 'size', 'dims']);
/** Column widths (CSS grid tracks), from the mock-up. */
export const COLUMN_WIDTH: Record<SortKey, string> = {
  title: 'minmax(200px, 2.6fr)', shared: 'minmax(104px, 1fr)', viewed: 'minmax(104px, 1fr)', views: 'minmax(64px, .6fr)',
  size: 'minmax(84px, .7fr)', dims: 'minmax(96px, .8fr)', expires: 'minmax(112px, 1fr)', strip: 'minmax(64px, .5fr)',
  editable: 'minmax(96px, .7fr)', tags: 'minmax(110px, 1.2fr)',
};
export const columnLabel = (k: SortKey): string => ({
  title: t('Title'), shared: t('Shared on'), viewed: t('Last viewed'), views: t('Views'), size: t('Size'), dims: t('Dimensions'),
  expires: t('Expiry'), strip: t('Strip'), editable: t('Editable copy'), tags: t('Tags'),
})[k];
/** The title is always shown, first. Unknown or repeated names are dropped. */
export function cleanColumns(v: readonly string[]): SortKey[] {
  const out: SortKey[] = ['title'];
  for (const k of v) if ((COLUMNS as readonly string[]).includes(k) && !out.includes(k as SortKey)) out.push(k as SortKey);
  return out;
}
export function toggleColumn(cols: readonly SortKey[], k: SortKey): SortKey[] {
  if (k === 'title') return [...cols];
  return cols.includes(k) ? cols.filter((x) => x !== k) : [...cols, k];
}
/** Moves a column one place towards the start (-1) or the end (1); the title stays first. */
export function moveColumn(cols: readonly SortKey[], k: SortKey, by: -1 | 1): SortKey[] {
  const i = cols.indexOf(k);
  const j = i + by;
  if (k === 'title' || i < 0 || j < 1 || j >= cols.length) return [...cols];
  const out = [...cols];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// ---------- What this device remembers ----------

export type View = 'list' | 'details' | 'preview';
export const VIEWS: readonly View[] = ['list', 'details', 'preview'];
export const DEFAULT_VIEW: View = 'details';
export const TILE_MIN = 96, TILE_MAX = 256, TILE_DEFAULT = 150;
const PREFS = 'sc-library-prefs';
export interface LibraryPrefs { views: Record<string, View>; columns: SortKey[]; pane: boolean; tile: number; sort: Sort }
export const DEFAULT_PREFS: LibraryPrefs = { views: {}, columns: DEFAULT_COLUMNS, pane: true, tile: TILE_DEFAULT, sort: DEFAULT_SORT };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Read tolerantly: anything unknown falls back to the default, so an old or damaged copy never breaks the library. */
export function loadPrefs(): LibraryPrefs {
  const raw = loadJson<Record<string, unknown>>(PREFS, {}, isObj);
  const views: Record<string, View> = {};
  if (isObj(raw.views)) for (const [k, v] of Object.entries(raw.views)) if ((VIEWS as readonly unknown[]).includes(v)) views[k] = v as View;
  const columns = Array.isArray(raw.columns) ? cleanColumns(raw.columns.filter((x): x is string => typeof x === 'string')) : DEFAULT_COLUMNS;
  const tile = typeof raw.tile === 'number' && Number.isFinite(raw.tile) ? Math.min(TILE_MAX, Math.max(TILE_MIN, Math.round(raw.tile))) : TILE_DEFAULT;
  const s = isObj(raw.sort) ? raw.sort : {};
  const sort: Sort = (COLUMNS as readonly unknown[]).includes(s.key) && (s.dir === 1 || s.dir === -1) ? { key: s.key as SortKey, dir: s.dir } : DEFAULT_SORT;
  return { views, columns, pane: raw.pane !== false, tile, sort };
}
export const savePrefs = (p: LibraryPrefs) => saveJson(PREFS, p);
export const viewOf = (p: LibraryPrefs, s: Scope): View => p.views[scopeKey(s)] ?? DEFAULT_VIEW;
/** Remembers the view of one scope (at most 200 scopes are kept, the latest). */
export function withView(p: LibraryPrefs, s: Scope, v: View): LibraryPrefs {
  const k = scopeKey(s);
  const rest = Object.entries(p.views).filter(([x]) => x !== k).slice(-199);
  return { ...p, views: Object.fromEntries([...rest, [k, v]]) };
}

// ---------- Selection (as in a file manager) ----------

export interface Selection { ids: ReadonlySet<string>; anchor: string | null; focus: string | null }
export const EMPTY_SELECTION: Selection = { ids: new Set(), anchor: null, focus: null };
export interface ClickMods { shift?: boolean; toggle?: boolean }

const range = (order: readonly string[], a: string | null, b: string) => {
  const i = a === null ? -1 : order.indexOf(a);
  const j = order.indexOf(b);
  if (j < 0) return [];
  if (i < 0) return [b];
  return order.slice(Math.min(i, j), Math.max(i, j) + 1);
};

/** A click: alone selects one; Cmd/Ctrl adds or removes one; Shift selects from the anchor (with Cmd/Ctrl: adds the range). */
export function clickSelect(sel: Selection, order: readonly string[], id: string, m: ClickMods = {}): Selection {
  if (m.shift) {
    const anchor = sel.anchor !== null && order.includes(sel.anchor) ? sel.anchor : id;
    const ids = new Set(m.toggle ? sel.ids : []);
    for (const x of range(order, anchor, id)) ids.add(x);
    return { ids, anchor, focus: id };
  }
  if (m.toggle) {
    const ids = new Set(sel.ids);
    if (ids.has(id)) ids.delete(id); else ids.add(id);
    return { ids, anchor: id, focus: id };
  }
  return { ids: new Set([id]), anchor: id, focus: id };
}
export const selectAll = (order: readonly string[], sel: Selection): Selection =>
  ({ ids: new Set(order), anchor: sel.anchor ?? order[0] ?? null, focus: sel.focus ?? order[0] ?? null });
/** Keeps only what is still shown. */
export function pruneSelection(sel: Selection, order: readonly string[]): Selection {
  const shown = new Set(order);
  const ids = new Set([...sel.ids].filter((x) => shown.has(x)));
  if (ids.size === sel.ids.size && (sel.focus === null || shown.has(sel.focus))) return sel;
  return { ids, anchor: sel.anchor !== null && shown.has(sel.anchor) ? sel.anchor : null, focus: sel.focus !== null && shown.has(sel.focus) ? sel.focus : null };
}
/** Selects the items inside a rectangle (Preview); with Cmd/Ctrl or Shift, adds them to what was selected before. */
export function rectSelect(before: Selection, inside: readonly string[], add: boolean): Selection {
  const ids = new Set(add ? before.ids : []);
  for (const x of inside) ids.add(x);
  const last = inside[inside.length - 1] ?? before.focus;
  return { ids, anchor: inside[0] ?? before.anchor, focus: last ?? null };
}

export type NavKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'PageUp' | 'PageDown';
export const NAV_KEYS: readonly string[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];
/**
 * Where a key moves the focus: `cols` items per row (1 in List and Details), `page` rows per screen. Left and right
 * move within a row only in a grid of tiles, and are swapped in right-to-left languages.
 */
export function moveIndex(i: number, count: number, key: NavKey, cols = 1, page = 10, rtl = false): number {
  if (count === 0) return -1;
  if (i < 0) return key === 'End' ? count - 1 : 0;
  const c = Math.max(1, cols);
  const back = rtl ? 'ArrowRight' : 'ArrowLeft';
  let j = i;
  switch (key) {
    case 'ArrowDown': j = i + c; break;
    case 'ArrowUp': j = i - c; break;
    case 'ArrowLeft': case 'ArrowRight': if (c === 1) return i; j = key === back ? i - 1 : i + 1; break;
    case 'Home': j = 0; break;
    case 'End': j = count - 1; break;
    case 'PageDown': j = i + c * Math.max(1, page); break;
    case 'PageUp': j = i - c * Math.max(1, page); break;
  }
  return Math.max(0, Math.min(count - 1, j));
}
/** A key with Shift extends from the anchor; with Cmd/Ctrl only the focus moves; alone it selects the item. */
export function keySelect(sel: Selection, order: readonly string[], to: string, m: { shift?: boolean; toggle?: boolean }): Selection {
  if (m.shift) {
    const anchor = sel.anchor !== null && order.includes(sel.anchor) ? sel.anchor : sel.focus ?? to;
    return { ids: new Set(range(order, anchor, to)), anchor, focus: to };
  }
  if (m.toggle) return { ...sel, focus: to };
  return { ids: new Set([to]), anchor: to, focus: to };
}

// ---------- Virtualization ----------

/**
 * The rows to draw for a scroll position: those in view plus `overscan` on each side. `rowHeight` in pixels; returns
 * the first row and the row after the last (end excluded).
 */
export function visibleRange(scrollTop: number, viewport: number, rowHeight: number, rows: number, overscan = 6): { start: number; end: number } {
  if (rows <= 0 || rowHeight <= 0) return { start: 0, end: 0 };
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const last = Math.ceil((Math.max(0, scrollTop) + Math.max(0, viewport)) / rowHeight);
  return { start: Math.max(0, first - overscan), end: Math.min(rows, last + overscan) };
}
/** Tiles per row in Preview: each tile is `tile + 16` wide, with `gap` between them. */
export const tilesPerRow = (width: number, tile: number, gap = 6) => Math.max(1, Math.floor((width + gap) / (tile + 16 + gap)));
/** The scroll position that shows row `row` whole (unchanged when it already is). */
export function scrollToRow(scrollTop: number, viewport: number, rowHeight: number, row: number, header = 0): number {
  const top = row * rowHeight;
  const bottom = top + rowHeight;
  if (top < scrollTop) return top;
  if (bottom > scrollTop + viewport - header) return Math.max(0, bottom - viewport + header);
  return scrollTop;
}

// ---------- Presentation helpers ----------

/** "Untitled" for a picture without a title. */
export const titleOf = (p: Publication) => p.title.trim() || t('Untitled');
/** The address without the scheme, for the link box. */
export const shortLink = (url: string) => url.replace(/^https?:\/\//, '');
/** The header chip (decision 12): Free shows "Get Pro" (a button to the plans), a paid plan shows its name. */
export function planChip(a: { planRank: number; planLabel: string; purchases: boolean } | null): { kind: 'get'; label: string } | { kind: 'plan'; label: string } | null {
  if (!a) return null;
  if (a.planRank > 0) return { kind: 'plan', label: a.planLabel };
  return a.purchases ? { kind: 'get', label: t('Get Pro') } : null;
}
/** Tags of the sidebar: the service's list, then any name only seen on a picture (so a filter is always reachable). */
export function sidebarTags(tags: readonly CloudTag[], items: readonly Publication[], lang?: string): CloudTag[] {
  const out = new Map<string, CloudTag>();
  for (const x of tags) out.set(tagKey(x.name), { ...x, count: 0 });
  for (const p of items) for (const n of p.tags ?? []) {
    const k = tagKey(n);
    const cur = out.get(k) ?? { name: n, color: null, count: 0 };
    out.set(k, { ...cur, count: cur.count + 1 });
  }
  return [...out.values()].sort((a, b) => collator(lang).compare(a.name, b.name));
}
