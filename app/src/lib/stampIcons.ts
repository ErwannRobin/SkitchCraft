// The icons a stamp can show instead of a built-in symbol: every Fluent UI System Icon, Filled, 24 px
// (assets/icons/fluent-filled-24.json, MIT, Microsoft). The file is large (2.5 MB): it is its own chunk, fetched the
// first time a stamp with an icon is drawn or the icon picker opens, never at start. The Rust renderer has its own
// copy of the same paths (crates/sc-annotate/src/icons.rs), so a desktop export never waits for this one.
import { useEffect, useSyncExternalStore } from 'react';
import type { Annotation } from './types';

export interface StampIcon {
  /** What a stamp's `icon` holds (`arrow_circle_down`). */
  id: string;
  /** Upstream's readable name, in English (`Arrow Circle Down`). */
  name: string;
  /** Upstream's keywords, space separated, in English. */
  keywords: string;
  /** SVG path data on a 24 x 24 grid; each part is filled on its own with the non-zero rule. */
  parts: string[];
}

export interface StampIconSet { list: StampIcon[]; byId: Map<string, StampIcon> }

type Row = [id: string, name: string, keywords: string, path: string];
type State = 'idle' | 'loading' | 'ready' | 'failed';

let state: State = 'idle';
let icons: StampIconSet | null = null;
let pending: Promise<StampIconSet | null> | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const emit = () => { for (const l of listeners) l(); };

/** The set from the rows of the asset file (rows that are not `[id, name, keywords, path]` strings are left out). */
export function stampIconSet(rows: unknown): StampIconSet {
  const list: StampIcon[] = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(r) || r.length < 4 || !r.slice(0, 4).every((v) => typeof v === 'string') || !r[0] || !r[3]) continue;
    const [id, name, keywords, path] = r as Row;
    list.push({ id, name: name || iconLabel(id), keywords, parts: path.split('|') });
  }
  return { list, byId: new Map(list.map((i) => [i.id, i])) };
}

/** Loads the icons (once); null when the file could not be loaded (a later call tries again). */
export function loadStampIcons(): Promise<StampIconSet | null> {
  if (icons) return Promise.resolve(icons);
  if (pending) return pending;
  state = 'loading';
  emit();
  pending = import('../../../assets/icons/fluent-filled-24.json')
    .then((m): StampIconSet | null => { icons = stampIconSet((m.default as { icons?: unknown }).icons); state = 'ready'; return icons; })
    .catch((): StampIconSet | null => { state = 'failed'; return null; })
    .finally(() => { pending = null; emit(); });
  return pending;
}

/** `ready`, or why the icons are not there yet. */
export function stampIconsState(): State { return state; }

/** Resolves once no load is running (at once when none is): what is drawn then is final. */
export function stampIconsSettled(): Promise<void> { return pending ? pending.then(() => undefined) : Promise.resolve(); }

/** The icon set once loaded; `want` starts the load. Re-renders when the load ends. */
export function useStampIcons(want: boolean): { state: State; icons: StampIconSet | null } {
  const s = useSyncExternalStore(subscribe, stampIconsState, stampIconsState);
  // a failed load is not retried here (the stamp shows its symbol); the picker retries when it opens, the web export
  // before it copies the stamps (lib/web/canvas.ts)
  useEffect(() => { if (want && s === 'idle') void loadStampIcons(); }, [want, s]);
  return { state: s, icons };
}

/** A stamp's icon name when it has one (documents are not trusted: anything but a non-empty string is no icon). */
export function iconOf(a: Extract<Annotation, { kind: 'stamp' }>): string | null {
  return typeof a.icon === 'string' && a.icon ? a.icon : null;
}

/**
 * What to draw in a stamp's disc: the icon's parts, `'symbol'` (no icon, or one this build does not have: the built-in
 * symbol, as the Rust renderer does), or `'wait'` while the icons load (nothing, rather than a symbol that would flash).
 */
export function stampIconDrawing(name: string | null, s: State, set: StampIconSet | null): string[] | 'symbol' | 'wait' {
  if (!name) return 'symbol';
  if (set) return set.byId.get(name)?.parts ?? 'symbol';
  return s === 'failed' ? 'symbol' : 'wait';
}

/** A readable name from an icon id, for when the set is not loaded (`arrow_circle_down` -> "arrow circle down"). */
export function iconLabel(id: string): string { return id.replace(/_+/g, ' ').trim(); }

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * The icons matching every word of `query` (in the name, the id or the keywords; upstream's English words), best
 * first: names starting with the query, then names with a word starting with it, then the rest. All icons for an
 * empty query, in upstream order (by id).
 */
export function searchStampIcons(set: StampIconSet, query: string): StampIcon[] {
  const terms = words(query);
  if (!terms.length) return set.list;
  const whole = terms.join(' ');
  const ranked: [number, StampIcon][] = [];
  for (const icon of set.list) {
    const name = icon.name.toLowerCase(), nameWords = words(`${icon.name} ${icon.id}`), keys = words(icon.keywords);
    let rank = 0;
    for (const term of terms) {
      const r = nameWords.includes(term) ? 0 : nameWords.some((w) => w.startsWith(term)) ? 1 : keys.includes(term) ? 2
        : keys.some((w) => w.startsWith(term)) ? 3 : nameWords.some((w) => w.includes(term)) ? 4 : -1;
      if (r < 0) { rank = -1; break; }
      rank = Math.max(rank, r);
    }
    if (rank < 0) continue;
    ranked.push([name === whole ? -2 : name.startsWith(whole) ? -1 : rank, icon]);
  }
  // Array.sort is stable: equal ranks stay in upstream order
  return ranked.sort((a, b) => a[0] - b[0]).map(([, icon]) => icon);
}
