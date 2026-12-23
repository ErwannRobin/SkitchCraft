// Fake library for the tests and the harness (e2e/library.tsx): the pictures of the mock-up docs/mockups/cloud/library.js,
// with thumbnails drawn as small SVG addresses (standing for thumb_url). Never used by the app itself.
import { tagKey, type CloudFolder, type CloudTag, type ListPage, type ListPageQuery, type Publication } from '../../lib/cloud';

const DAY = 86_400_000;
const SEED: [string, string | null, string[], string][] = [
  ['Login button misaligned', 'f2', ['bug', 'ui'], ''], ['Checkout error 500', 'f2', ['bug', 'customer'], 'x'],
  ['Onboarding step 2', 'f3', ['ui', 'draft'], 'e'], ['Dark mode contrast', 'f4', ['ui'], 'e'],
  ['Invoice PDF header', 'f5', ['customer'], ''], ['Release notes draft', null, ['draft', 'docs'], 'e'],
  ['Sprint 51 board', 'f1', ['todo'], ''], ['Map pin overlap', 'f2', ['bug'], 'x'],
  ['Settings page spacing', 'f4', ['ui', 'todo'], 'e'], ['Crash on export', 'f2', ['bug'], ''],
  ['Pricing table v3', 'f3', ['ui', 'draft'], 'e'], ['Holiday photo crop', 'f7', [], ''],
  ['Recipe card', 'f7', [], 'x'], ['Tax form, section B', 'f7', ['todo'], ''],
  ['API error toast', 'f2', ['bug', 'ui'], ''], ['Mobile nav overflow', 'f2', ['bug', 'ui'], 'e'],
  ['Empty search results', 'f4', ['ui'], ''], ['Chart legend clipped', 'f5', ['customer', 'bug'], ''],
  ['E-mail footer links', null, ['todo'], 'x'], ['Font fallback on Windows', 'f2', ['bug'], ''],
  ['Profile picture blur', 'f5', ['customer'], ''], ['Chat thread for Sam', null, [], ''],
  ['Date picker in Arabic', 'f2', ['bug', 'ui'], 'e'], ['Wireframe: library sidebar', 'f4', ['ui', 'draft'], 'e'],
  ['Design review: header', 'f3', ['ui'], ''], ['Calendar double booking', 'f5', ['customer', 'bug'], 'x'],
  ['Kitchen plan', 'f7', [], ''], ['Bike route to the lake', 'f7', [], ''],
  ['Tutorial 1: capture', 'f6', ['docs'], 'e'], ['Tutorial 2: annotate', 'f6', ['docs'], 'e'],
  ['Tutorial 3: share', 'f6', ['docs', 'draft'], 'e'], ['Customer report 4412', 'f5', ['customer'], ''],
  ['Customer report 4420', 'f5', ['customer', 'todo'], ''], ['Customer report 4431', 'f5', ['customer'], 'x'],
  ['Staging banner', 'f1', [], ''], ['404 page draft', 'f3', ['draft', 'ui'], ''],
  ['Old and new logo', 'f3', ['ui'], ''], ['Keyboard shortcuts', 'f6', ['docs'], ''],
  ['Install steps on Linux', 'f6', ['docs'], ''], ['Error log excerpt', null, ['bug'], ''],
];
const DIMS = [[1600, 960], [1280, 800], [2880, 1800], [1440, 900], [800, 600], [1920, 1080], [1170, 2532], [1200, 1200]];
const HUES = ['#d42a62', '#3b82f6', '#30a46c', '#f5a524', '#8e4ec6', '#12a594', '#e5484d', '#0ea5e9'];

function rng(seed: number) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}
const thumbs = new Map<string, string>();
/** A small window-like drawing in the picture's colour and shape, as an SVG address. */
function thumb(w: number, h: number, hue: string): string {
  const k = `${w}x${h}${hue}`;
  let u = thumbs.get(k);
  if (!u) {
    const H = Math.round(160 * h / w);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="${H}" viewBox="0 0 160 ${H}"><rect width="160" height="${H}" fill="#fff"/>`
      + `<rect width="160" height="12" fill="#eee"/><circle cx="8" cy="6" r="2.5" fill="#ff5f57"/><circle cx="16" cy="6" r="2.5" fill="#febc2e"/>`
      + `<rect x="12" y="24" width="90" height="8" rx="2" fill="#222"/><rect x="12" y="40" width="120" height="5" rx="2" fill="#ccc"/>`
      + `<rect x="12" y="52" width="70" height="5" rx="2" fill="#ccc"/><rect x="104" y="20" width="44" height="18" rx="3" fill="${hue}" opacity=".8"/></svg>`;
    u = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    thumbs.set(k, u);
  }
  return u;
}

/** `n` pictures; past the 40 of the seed, the titles get a number and no folder. */
export function fakePictures(n: number, o: { free: boolean; now: number }): Publication[] {
  const r = rng(287);
  const out: Publication[] = [];
  const iso = (days: number) => new Date(o.now + days * DAY).toISOString();
  for (let i = 0; i < n; i++) {
    const [title, folder, tags, flags] = SEED[i % SEED.length];
    const round = Math.floor(i / SEED.length);
    const soon = flags.includes('x') && round === 0;
    let shared = -Math.floor(Math.pow(r(), 1.7) * 420) - 1;
    if (i < 4) shared = -[0, 1, 3, 6][i];
    const viewed = soon ? -(365 - (4 + ((i * 7) % 25))) : Math.max(shared, -Math.floor(r() * 200));
    if (soon) shared = Math.min(shared, viewed - 20);
    const [w, h] = DIMS[Math.floor(r() * DIMS.length)];
    const pv = Math.floor(Math.pow(r(), 2.2) * 480) + (soon ? 3 : 0);
    const id = `p${i + 1}`;
    const url = `https://skitchcraft.com/s/${id}x${Math.floor(r() * 1e6).toString(36)}`;
    out.push({
      id, title: round ? `${title} (${round + 1})` : title, status: 'active',
      url, rawUrl: `${url}.png`, permanentUrl: url, permanentRawUrl: `${url}.png`,
      format: r() < 0.78 ? 'png' : 'jpeg', width: w, height: h, bytes: Math.round(60e3 + Math.pow(r(), 1.8) * 2.6e6),
      createdAt: iso(shared), lastViewedAt: pv === 0 && !soon ? null : iso(viewed), expiresAt: o.free ? iso((pv === 0 && !soon ? shared : viewed) + 365) : null,
      views: pv, pageViews: pv, rawHits: Math.floor(pv * r() * 0.3),
      watermarked: o.free && !(shared < -90 && shared > -220), editable: flags.includes('e') || (round > 0 && r() < 0.3),
      kind: 'image', thumbUrl: thumb(w, h, HUES[i % HUES.length]),
      folderId: round ? null : folder, tags: [...tags],
    });
  }
  return out;
}

export function fakeFolders(pictures: readonly Publication[]): CloudFolder[] {
  const f = (id: string, name: string, parentId: string | null): CloudFolder =>
    ({ id, name, parentId, count: pictures.filter((p) => p.folderId === id).length, updatedAt: null });
  return [f('f1', 'Work', null), f('f2', 'Bugs', 'f1'), f('f3', 'Design reviews', 'f1'), f('f4', '2026 Q4', 'f3'),
    f('f5', 'Customer reports', 'f1'), f('f6', 'Tutorials', null), f('f7', 'Personal', null)];
}

export const fakeTags = (): CloudTag[] => [
  { name: 'bug', color: '#e5484d', count: 0 }, { name: 'ui', color: '#3b82f6', count: 0 }, { name: 'customer', color: '#30a46c', count: 0 },
  { name: 'todo', color: '#f5a524', count: 0 }, { name: 'draft', color: '#8e4ec6', count: 0 }, { name: 'docs', color: '#12a594', count: 0 },
];

/**
 * One page of the fake library, as the service answers `GET /api/share/exports`: search over titles and tags, the
 * service's orders, a folder ("root": no folder), tags; the cursor is the index of the next picture.
 */
export function fakePage(all: readonly Publication[], q: ListPageQuery): ListPage {
  const needle = q.q.trim().toLowerCase();
  let items = all.filter((p) => !needle || p.title.toLowerCase().includes(needle) || (p.tags ?? []).some((x) => tagKey(x).includes(tagKey(needle))));
  if (q.folder) items = items.filter((p) => (q.folder === 'root' ? !p.folderId : p.folderId === q.folder));
  for (const name of q.tags) items = items.filter((p) => (p.tags ?? []).some((x) => tagKey(x) === tagKey(name)));
  const by: Record<ListPageQuery['sort'], (a: Publication, b: Publication) => number> = {
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt), oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
    title: (a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()), views: (a, b) => b.views - a.views,
    size: (a, b) => b.bytes - a.bytes, expiry: (a, b) => (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9'),
  };
  items = [...items].sort((a, b) => by[q.sort](a, b) || (a.id < b.id ? -1 : 1));
  const start = q.cursor ? Number(q.cursor) || 0 : 0;
  const end = start + Math.max(1, q.limit);
  return { items: items.slice(start, end), nextCursor: end < items.length ? String(end) : null, total: items.length };
}

/**
 * The service's folders and tags over the fake library (issue #287, 5.3 R): what the app sends changes the lists given.
 * `refuse`: ids of pictures the service does not change.
 */
export function fakeFiling(s: { pictures: Publication[]; folders: CloudFolder[]; tags: CloudTag[] }, o: { refuse?: readonly string[]; limits: { batchMax: number; tagsPerPicture: number; tagNameLength: number; folderNameLength: number } }) {
  const soon = <T>(v: T) => new Promise<T>((done) => setTimeout(() => done(v), 20));
  const known = (name: string) => s.tags.find((x) => tagKey(x.name) === tagKey(name));
  let made = 0;
  const change = (id: string, f: Partial<CloudFolder>) => { s.folders = s.folders.map((x) => (x.id === id ? { ...x, ...f } : x)); return soon(s.folders.find((x) => x.id === id)!); };
  const retagAll = (name: string, to: string | null) => {
    s.pictures = s.pictures.map((p) => ({ ...p, tags: [...new Set((p.tags ?? []).flatMap((x) => (tagKey(x) !== tagKey(name) ? [x] : to === null ? [] : [to])))] }));
  };
  return {
    limits: o.limits,
    change(ids: string[], c: { folderId?: string | null; tags?: string[] }) {
      const ok = (id: string) => !o.refuse?.includes(id);
      s.pictures = s.pictures.map((p) => (ids.includes(p.id) && ok(p.id) ? { ...p, ...c } : p));
      for (const name of c.tags ?? []) if (!known(name)) s.tags = [...s.tags, { name, color: '#0c8599', count: 0 }];
      return soon(ids.map((id) => ({ id, ok: ok(id), error: ok(id) ? null : 'unavailable' })));
    },
    createFolder(name: string, parentId: string | null) {
      const f: CloudFolder = { id: `new${++made}`, name, parentId, count: 0, updatedAt: null };
      s.folders = [...s.folders, f];
      return soon(f);
    },
    renameFolder: (id: string, name: string) => change(id, { name }),
    moveFolder: (id: string, parentId: string | null) => change(id, { parentId }),
    deleteFolder(id: string, withPictures: boolean) {
      const parent = s.folders.find((f) => f.id === id)?.parentId ?? null;
      const gone = new Set([id]);
      if (withPictures) for (let n = 0; n !== gone.size;) { n = gone.size; for (const f of s.folders) if (f.parentId && gone.has(f.parentId)) gone.add(f.id); }
      s.pictures = withPictures ? s.pictures.filter((p) => !p.folderId || !gone.has(p.folderId)) : s.pictures.map((p) => (p.folderId === id ? { ...p, folderId: parent } : p));
      s.folders = s.folders.filter((f) => !gone.has(f.id)).map((f) => (f.parentId === id ? { ...f, parentId: parent } : f));
      return soon(undefined);
    },
    updateTag(name: string, c: { name?: string; color?: string }) {
      const cur = known(name)!;
      const next: CloudTag = { ...cur, ...c };
      s.tags = [...s.tags.filter((x) => x !== cur && tagKey(x.name) !== tagKey(next.name)), next];
      retagAll(name, next.name);
      return soon(next);
    },
    deleteTag(name: string) { s.tags = s.tags.filter((x) => tagKey(x.name) !== tagKey(name)); retagAll(name, null); return soon(undefined); },
  };
}
