// Folders and tags in the Cloud library (issue #287 §3.5, mission 4b): "Arrange by" and the rows of a grouped view, what
// may be dropped where, and the changes of a picture's folder and tags in batches. Pure functions, no React.
import {
  cloudErrorFix, cloudErrorMessage, tagKey, withTag, type BatchResult, type CloudFix, type CloudFolder, type CloudTag, type FactsChange, type Publication,
} from '../../lib/cloud';
import { t } from '../../i18n';
import { childFolders, collator, folderPath, rootFolders, type Arrange, type NavKey } from './model';

// ---------- Arrange by ----------

export const arrangeLabel = (a: Arrange): string => ({ none: t('None'), folder: t('Folder'), tag: t('Tag'), month: t('Month'), kind: t('Kind') })[a];

export interface PictureGroup { key: string; label: string; color: string | null; pictures: Publication[] }

/** A picture's group: its folder with its parents, its first tag, the month it was shared, or its format. */
function groupOf(p: Publication, by: Exclude<Arrange, 'none'>, folders: readonly CloudFolder[]): { key: string; label: string } | null {
  switch (by) {
    case 'folder': {
      const path = p.folderId ? folderPath(folders, p.folderId) : [];
      return path.length ? { key: p.folderId!, label: path.map((f) => f.name).join(' › ') } : null;
    }
    case 'tag': {
      const name = p.tags?.[0];
      return name ? { key: tagKey(name), label: name } : null;
    }
    case 'month': {
      const d = new Date(p.createdAt);
      if (Number.isNaN(d.getTime())) return null;
      return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: '' };
    }
    case 'kind': return p.format ? { key: p.format.toLowerCase(), label: p.format.toUpperCase() } : null;
  }
}

/**
 * The pictures in groups, each keeping the order given. Groups go by name (months: the latest first); the pictures with
 * no folder, tag, date or format come last.
 */
export function groupPictures(items: readonly Publication[], by: Exclude<Arrange, 'none'>, folders: readonly CloudFolder[], tags: readonly CloudTag[], lang?: string): PictureGroup[] {
  const groups = new Map<string, PictureGroup>();
  const rest: Publication[] = [];
  for (const p of items) {
    const g = groupOf(p, by, folders);
    if (!g) { rest.push(p); continue; }
    const cur = groups.get(g.key);
    if (cur) cur.pictures.push(p);
    else groups.set(g.key, { ...g, color: by === 'tag' ? tags.find((x) => tagKey(x.name) === g.key)?.color ?? null : null, pictures: [p] });
  }
  const out = [...groups.values()];
  if (by === 'month') {
    const f = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' });
    for (const g of out) { const [y, m] = g.key.split('-').map(Number); g.label = f.format(new Date(y, m - 1, 15)); }
    out.sort((a, b) => (a.key < b.key ? 1 : -1));
  } else out.sort((a, b) => collator(lang).compare(a.label, b.label) || (a.key < b.key ? -1 : 1));
  if (rest.length) out.push({ key: '', label: by === 'folder' ? t('No folder') : by === 'tag' ? t('No tag') : '–', color: null, pictures: rest });
  return out;
}

// ---------- Rows of a view, with group headers ----------

/** A header over the items from `start` (to the next header, or the end). */
export interface GroupHead { key: string; label: string; color: string | null; start: number; count: number }
export interface Row { top: number; height: number; /** The header drawn on this row, or null for a row of items. */ head: GroupHead | null; start: number; end: number }

/** The rows of a view: `cols` items per row; each group starts on a new row, under its header. */
export function layoutRows(count: number, cols: number, rowHeight: number, heads: readonly GroupHead[], headHeight: number): Row[] {
  const rows: Row[] = [];
  let top = 0;
  const fill = (from: number, to: number) => {
    for (let i = from; i < to; i += cols) { rows.push({ top, height: rowHeight, head: null, start: i, end: Math.min(to, i + cols) }); top += rowHeight; }
  };
  fill(0, heads.length ? heads[0].start : count);
  heads.forEach((h, g) => {
    rows.push({ top, height: headHeight, head: h, start: h.start, end: h.start });
    top += headHeight;
    fill(h.start, heads[g + 1]?.start ?? count);
  });
  return rows;
}
export const rowsHeight = (rows: readonly Row[]) => { const last = rows[rows.length - 1]; return last ? last.top + last.height : 0; };

/** The first row whose bottom is after `y`. */
function rowAt(rows: readonly Row[], y: number): number {
  let lo = 0, hi = rows.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid].top + rows[mid].height > y) hi = mid; else lo = mid + 1; }
  return lo;
}
/** The rows to draw for a scroll position: those in view plus `overscan` on each side (the end is excluded). */
export function visibleRows(rows: readonly Row[], scrollTop: number, viewport: number, overscan = 6): { start: number; end: number } {
  if (!rows.length) return { start: 0, end: 0 };
  const y = Math.max(0, scrollTop);
  return { start: Math.max(0, rowAt(rows, y) - overscan), end: Math.min(rows.length, rowAt(rows, y + Math.max(0, viewport) - 1) + 1 + overscan) };
}
export const rowOfItem = (rows: readonly Row[], index: number) => {
  let lo = 0, hi = rows.length;
  // Rows are in the order of their items; a header has no item, and starts where its first row does.
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid].end > index) hi = mid; else lo = mid + 1; }
  return lo;
};
/** Up, Down and Page keys in a grid of tiles cut by group headers: the same column, in the row above or below. */
export function moveByRow(rows: readonly Row[], index: number, key: Extract<NavKey, 'ArrowUp' | 'ArrowDown' | 'PageUp' | 'PageDown'>, page: number): number {
  const at = rowOfItem(rows, index);
  if (!rows[at]) return index;
  const col = index - rows[at].start;
  const by = key === 'ArrowUp' || key === 'PageUp' ? -1 : 1;
  let left = key === 'PageUp' || key === 'PageDown' ? Math.max(1, page) : 1;
  let to = at;
  for (let r = at + by; r >= 0 && r < rows.length && left > 0; r += by) if (!rows[r].head) { to = r; left--; }
  return to === at ? index : Math.min(rows[to].end - 1, rows[to].start + col);
}

// ---------- Folders ----------

/** A folder and every folder inside it. */
export function folderTree(folders: readonly CloudFolder[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of folders) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true; }
  }
  return out;
}
/** Every folder with its depth (0 at the root), as a tree is read. */
export function folderOutline(folders: readonly CloudFolder[], lang?: string): { folder: CloudFolder; level: number }[] {
  const out: { folder: CloudFolder; level: number }[] = [];
  const walk = (list: CloudFolder[], level: number) => { for (const f of list) { out.push({ folder: f, level }); walk(childFolders(folders, f.id, lang), level + 1); } };
  walk(rootFolders(folders, lang), 0);
  return out;
}
/** Whether a folder can move into `to` (null: the root): not into itself, nor inside itself, nor where it already is. */
export function canMoveFolder(folders: readonly CloudFolder[], id: string, to: string | null): boolean {
  const f = folders.find((x) => x.id === id);
  return !!f && (f.parentId ?? null) !== to && (to === null || !folderTree(folders, id).has(to));
}
/** The folders after one is deleted: what it held is in its parent. */
export function withoutFolder(folders: readonly CloudFolder[], id: string): CloudFolder[] {
  const gone = folders.find((f) => f.id === id);
  if (!gone) return [...folders];
  return folders.filter((f) => f.id !== id).map((f) => (f.parentId === id ? { ...f, parentId: gone.parentId } : f));
}

// ---------- Items (folders of a list have the id "F:<folder id>") ----------

export const folderItemId = (id: string) => `F:${id}`;
export const itemFolder = (item: string): string | null => (item.startsWith('F:') ? item.slice(2) : null);

// ---------- Drop targets ----------

/** Where a drag can end: a folder, no folder ("All pictures"), or a tag. */
export type Drop = { type: 'folder'; id: string | null } | { type: 'tag'; name: string };
export const dropKey = (d: Drop) => (d.type === 'tag' ? `tag:${tagKey(d.name)}` : d.id === null ? 'root' : `folder:${d.id}`);
/** Whether something of what is dragged can go there. Tags take pictures only. */
export function canDrop(items: readonly string[], d: Drop, pictureById: (id: string) => Publication | undefined, folders: readonly CloudFolder[]): boolean {
  return items.some((x) => {
    const f = itemFolder(x);
    if (d.type === 'tag') return f === null && !!pictureById(x);
    if (f !== null) return canMoveFolder(folders, f, d.id);
    const p = pictureById(x);
    return !!p && (p.folderId ?? null) !== d.id;
  });
}

// ---------- Tags ----------

export const hasTag = (p: Publication, name: string) => (p.tags ?? []).some((x) => tagKey(x) === tagKey(name));
/** The colours a tag can have: the service's own eight (site/src/share-folders.js). */
export const tagColors = (): { color: string; label: string }[] => [
  { color: '#d42a62', label: t('Pink') }, { color: '#e8590c', label: t('Orange') }, { color: '#e0a100', label: t('Yellow') }, { color: '#2f9e44', label: t('Green') },
  { color: '#0c8599', label: t('Teal') }, { color: '#1c7ed6', label: t('Blue') }, { color: '#7048e8', label: t('Purple') }, { color: '#868e96', label: t('Grey') },
];
/** On every picture (true), on some ("mixed") or on none (false). */
export function tagState(ps: readonly Publication[], name: string): boolean | 'mixed' {
  const n = ps.filter((p) => hasTag(p, name)).length;
  return n === 0 ? false : n === ps.length ? true : 'mixed';
}
/** A picture's tags once `from` is renamed to `to` (two that become the same are one), or removed (`to` null). */
export function retag(tags: readonly string[], from: string, to: string | null): string[] {
  const out: string[] = [];
  for (const x of tags) {
    const name = tagKey(x) === tagKey(from) ? to : x;
    if (name !== null && !out.some((y) => tagKey(y) === tagKey(name))) out.push(name);
  }
  return out;
}

// ---------- Changing pictures ----------

export interface ChangeOutcome { done: string[]; failed: string[]; message: string | null; fix: CloudFix | null }
export type Patch = Pick<FactsChange, 'folderId' | 'tags'>;
/** The tags a picture gets, or null when nothing changes. "full": it already has as many tags as it can. */
export function tagPatch(p: Publication, name: string, add: boolean, max: number): Patch | null | 'full' {
  const tags = p.tags ?? [];
  if (add === hasTag(p, name)) return null;
  if (!add) return { tags: retag(tags, name, null) };
  return tags.length >= max ? 'full' : { tags: withTag(tags, name) };
}

/** Sends each picture's change: pictures with the same change go together, `batchMax` per call. */
export async function sendPatches(send: (ids: string[], change: FactsChange) => Promise<BatchResult[]>, patches: ReadonlyMap<string, Patch>, batchMax: number): Promise<ChangeOutcome> {
  const groups = new Map<string, { change: Patch; ids: string[] }>();
  for (const [id, change] of patches) {
    const k = JSON.stringify(change);
    const g = groups.get(k);
    if (g) g.ids.push(id); else groups.set(k, { change, ids: [id] });
  }
  const out: ChangeOutcome = { done: [], failed: [], message: null, fix: null };
  const size = Math.max(1, batchMax);
  for (const { change, ids } of groups.values()) {
    for (let i = 0; i < ids.length; i += size) {
      const chunk = ids.slice(i, i + size);
      try {
        const ok = new Set((await send(chunk, change)).filter((r) => r.ok).map((r) => r.id));
        for (const id of chunk) (ok.has(id) ? out.done : out.failed).push(id);
      } catch (e) {
        out.failed.push(...chunk);
        out.message ??= refusal(e);
        out.fix ??= cloudErrorFix(e);
      }
    }
  }
  return out;
}

/** Why a change of folders or tags was refused, in words; null when the service gave no reason worth a sentence. */
export function refusal(e: unknown): string | null {
  const reason = (e as { message?: unknown } | null)?.message;
  if (reason === 'folder_depth') return t('Folders cannot be nested that deep.');
  if (reason === 'too_many_folders') return t('You have as many folders as you can.');
  const text = cloudErrorMessage(e);
  // The last resort of cloudErrorMessage speaks of sharing: here the title of the notice already says what failed.
  return text === t('Sharing failed. Try again later.') ? null : text;
}
