// The shared chip (issue #287 §3.3, docs/ui/cloud.md §4.3, mock-up docs/mockups/cloud/shared-chip.html): the rules
// behind the chip of the top bar. A document is paired with the link it was shared as in the app's own database
// (SQLite, `shared_links`, D15): local only, no service contract. Pure functions and a small cache; SharedChip.tsx
// draws them, App.tsx keeps the pairing.
import { isLanguagesNote, languagesOf, mainForm } from '../languages/languages';
import { currentLang, t } from '../i18n';
import type { Annotation, Backdrop, Rect } from '../lib/types';
import type { Publication, Published } from '../lib/cloud';

/** A document paired with its link (the Rust `sc_db::SharedLink`, camelCase). */
export interface SharedLink {
  /** The document's key: the path of the open picture (the key of its history and dirty state). */
  docKey: string;
  publicationId: string;
  url: string;
  rawUrl: string;
  title: string;
  /** What was shared (`fingerprintOf`): differs once the picture is changed. */
  fingerprint: string;
  /** When it was shared (ms since the epoch). */
  sharedAt: number;
  /** Last known views and when they were read (shown offline); null until read once. */
  pageViews: number | null;
  rawHits: number | null;
  viewsAt: number | null;
}

/** A pairing as the Rust side sends it, or null when it cannot be read. */
export function sharedLinkFromWire(v: unknown): SharedLink | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const s = (x: unknown) => (typeof x === 'string' ? x : null);
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
  const docKey = s(o.docKey), publicationId = s(o.publicationId), url = s(o.url), fingerprint = s(o.fingerprint), sharedAt = n(o.sharedAt);
  if (!docKey || !publicationId || !url || fingerprint === null || sharedAt === null) return null;
  return { docKey, publicationId, url, rawUrl: s(o.rawUrl) ?? '', title: s(o.title) ?? '', fingerprint, sharedAt, pageViews: n(o.pageViews), rawHits: n(o.rawHits), viewsAt: n(o.viewsAt) };
}

/** The pairing to record once a share succeeded. */
export function linkOf(docKey: string, pub: Published, fingerprint: string, now = Date.now()): SharedLink {
  const known = typeof pub.pageViews === 'number' && typeof pub.rawHits === 'number';
  return {
    docKey, publicationId: pub.id, url: pub.url, rawUrl: pub.rawUrl, title: pub.title, fingerprint, sharedAt: now,
    pageViews: known ? pub.pageViews! : null, rawHits: known ? pub.rawHits! : null, viewsAt: known ? now : null,
  };
}

// ---- the fingerprint of what is shared ----

/** JSON with the keys of every object sorted, so the same state always gives the same text. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

/** A 53-bit hash of a text (cyrb53), as 14 hex digits. Not cryptographic: it only tells two states apart. */
export function hashText(s: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** The hashes of the languages' pictures: megabytes of text each, asked for at every change. */
const pictureHashes = new Map<string, string>();
const hashPicture = (src: string): string => {
  let h = pictureHashes.get(src);
  if (h === undefined) pictureHashes.set(src, h = hashText(src));
  if (pictureHashes.size > 40) pictureHashes.delete(pictureHashes.keys().next().value!);
  return h;
};
/** The annotations as they count for the fingerprint: in the main language, whatever is on screen, with short pictures. */
const shared = (list: readonly Annotation[]): readonly Annotation[] => (languagesOf(list) ? mainForm([...list]).map((a) => {
  if (!isLanguagesNote(a) || !a.languages.pictures) return a;
  const pictures = Object.fromEntries(Object.entries(a.languages.pictures).map(([l, p]) => [l, { ...p, src: hashPicture(p.src) }]));
  return { ...a, languages: { ...a.languages, pictures } };
}) : list);

/**
 * What is shared, as a short text: the annotations, the crop and whether the picture's pixels were edited (an image
 * command gives the picture a new engine document). The same picture in the same state gives the same fingerprint;
 * any change that would change the shared picture gives another one.
 */
export function fingerprintOf(h: { list: readonly Annotation[]; crop: Rect | null; image?: { docId: number } | null; backdrop?: Backdrop | null }): string {
  // the backdrop only counts when there is one: a picture shared without it keeps the fingerprint it had
  return `v1:${hashText(canonicalJson({ a: shared(h.list), c: h.crop, i: h.image ? h.image.docId : null, ...(h.backdrop ? { b: h.backdrop } : {}) }))}`;
}

// ---- the chip's state ----

export type ChipKind = 'shared' | 'changed';
/** "Changed since shared" when the picture is no longer what was shared. */
export const chipKind = (link: SharedLink, fingerprint: string | null): ChipKind =>
  (fingerprint !== null && fingerprint !== link.fingerprint ? 'changed' : 'shared');

/** The views shown in the menu: being read, read (or last known), or not known. */
export type ViewsState = { kind: 'loading' } | { kind: 'known'; page: number; raw: number; at: number } | { kind: 'unknown' };

/** The last known views of a pairing (from the database). */
export const storedViews = (l: SharedLink): ViewsState =>
  (l.pageViews !== null && l.rawHits !== null ? { kind: 'known', page: l.pageViews, raw: l.rawHits, at: l.viewsAt ?? l.sharedAt } : { kind: 'unknown' });

const numberText = (n: number) => { try { return new Intl.NumberFormat(currentLang()).format(n); } catch { return String(n); } };
/** "24 views" (both counts together, on the chip). */
export const viewsText = (n: number) => t(n === 1 ? '{n} view' : '{n} views', { n: numberText(n) });
export const pageViewsText = (n: number) => t(n === 1 ? '{n} page view' : '{n} page views', { n: numberText(n) });
export const fileViewsText = (n: number) => t(n === 1 ? '{n} file view' : '{n} file views', { n: numberText(n) });
/** A date in the reader's language ("19 Dec 2026"). */
export const dateText = (ms: number) => { try { return new Intl.DateTimeFormat(currentLang(), { dateStyle: 'medium' }).format(new Date(ms)); } catch { return new Date(ms).toDateString(); } };

/** The chip's accessible name: what it says, with the views when known. */
export function chipLabel(kind: ChipKind, views: ViewsState): string {
  if (kind === 'changed') return t('Changed since shared');
  return views.kind === 'known' ? t('Shared, {views}', { views: viewsText(views.page + views.raw) }) : t('Shared');
}

// ---- views, read lazily from the service's list ----

/** What the service says of a publication: its views, or that it is gone (deleted, expired). */
export type Lookup = { kind: 'found'; page: number; raw: number } | { kind: 'gone' };

/** A publication of the list as the chip needs it; gone when missing from a list that was read, or no longer active. */
export function lookupIn(list: readonly Publication[], id: string): Lookup {
  const p = list.find((x) => x.id === id);
  if (!p || (p.status && p.status !== 'active')) return { kind: 'gone' };
  return { kind: 'found', page: p.pageViews ?? p.views ?? 0, raw: p.rawHits ?? 0 };
}

/** How long a list read from the service is used again. */
export const VIEWS_TTL_MS = 60_000;

/**
 * The service's list, read at most once per `ttl` and shared by every lookup in the meantime. A failed read is not
 * kept (the next lookup tries again) and is thrown to the caller, which keeps the pairing.
 */
export function viewsCache(read: () => Promise<Publication[]>, ttl = VIEWS_TTL_MS, now: () => number = Date.now) {
  let at = 0;
  let list: Promise<Publication[]> | null = null;
  return {
    async lookup(id: string): Promise<Lookup> {
      if (!list || now() - at > ttl) {
        at = now();
        const p = read();
        list = p;
        p.catch(() => { if (list === p) list = null; });
      }
      return lookupIn(await list, id);
    },
    /** Forget the list (after a share or a delete, so the next lookup sees it). */
    clear() { list = null; },
  };
}

/**
 * What to do with a pairing once the service was asked: forget it (the link is gone: deleted from elsewhere, expired),
 * keep it with the views just read, or keep it as it is (offline, or the service could not answer).
 */
export type CheckResult = { kind: 'drop' } | { kind: 'views'; link: SharedLink; views: ViewsState } | { kind: 'keep'; views: ViewsState };
export async function checkLink(lookup: (id: string) => Promise<Lookup>, l: SharedLink, now = Date.now()): Promise<CheckResult> {
  try {
    const r = await lookup(l.publicationId);
    if (r.kind === 'gone') return { kind: 'drop' };
    return { kind: 'views', link: { ...l, pageViews: r.page, rawHits: r.raw, viewsAt: now }, views: { kind: 'known', page: r.page, raw: r.raw, at: now } };
  } catch {
    return { kind: 'keep', views: storedViews(l) };
  }
}
