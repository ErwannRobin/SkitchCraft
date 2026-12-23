// The web library's explorer (issue #287 §3.6; mock-up docs/mockups/cloud/web-library.html and library.js). The page
// (src/library.js) is complete without this script: links and forms. With it, the page becomes the same explorer as
// the app: a sidebar (All pictures, Expiring soon, the folder tree, the tags), three views (List, Details, Preview), a
// path bar, search as you type, "Arrange by", a preview pane, selection (click, Shift, Cmd/Ctrl, the keyboard, a
// rectangle in Preview), a bulk bar, rename in place, drag and drop onto folders and tags, loading by page, delete with
// Undo, and "Open in SkitchCraft" with its way out when nothing answers. It reads and changes the library through
// /library/api/* (the session cookie). Its texts come translated in the page (the `lib-data` JSON, listed in
// library-texts.js): no locale file is loaded. The page's policy allows no style attribute: styles that carry a value
// are set from `data-css` after each drawing.
const DATA = (() => {
  try {
    return JSON.parse(document.getElementById('lib-data')?.textContent ?? 'null');
  } catch {
    return null;
  }
})();

// Without script: confirm before a form deletes something (the account page and the forms of the page).
for (const button of document.querySelectorAll('[data-confirm]')) {
  button.form?.addEventListener('submit', (event) => {
    if (!window.confirm(button.dataset.confirm)) event.preventDefault();
  });
}

if (DATA && document.getElementById('libwin')) start(DATA);

function start(D) {
  const STRINGS = D.strings ?? {};
  const LANG = D.lang || document.documentElement.lang || 'en';
  const root = document.documentElement;
  const rtl = () => root.dir === 'rtl';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** A text of the page in its language; numbers in `vars` are formatted with Intl. */
  function t(s, vars) {
    let out = STRINGS[s] ?? s;
    if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(typeof v === 'number' ? num(v) : String(v));
    return out;
  }
  const num = (n, o) => new Intl.NumberFormat(LANG, o).format(n);
  const pct = (r) => new Intl.NumberFormat(LANG, { style: 'percent', maximumFractionDigits: 0 }).format(r);
  function bytes(n) {
    const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];
    let v = n, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return new Intl.NumberFormat(LANG, { style: 'unit', unit: units[i], unitDisplay: 'short', maximumFractionDigits: i < 2 ? 0 : 1 }).format(v);
  }
  const DAY = 864e5;
  const thisYear = new Date().getFullYear();
  const fmtDate = (s) => (s ? new Date(s).toLocaleDateString(LANG, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const shortDate = (s) => (s ? new Date(s).toLocaleDateString(LANG, new Date(s).getFullYear() === thisYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const daysUntil = (s) => Math.round((new Date(s) - Date.now()) / DAY);
  const relDays = (n) => new Intl.RelativeTimeFormat(LANG, { numeric: 'auto' }).format(n, 'day');
  const coll = new Intl.Collator(LANG, { numeric: true, sensitivity: 'base' });

  // ---------- Icons (docs/mockups/cloud/mockup.js) ----------
  const P = {
    link: '<path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.9.9"/><path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.9-.9"/>',
    globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 1.8 2.5 3.8 2.5 6S9.8 12.2 8 14M8 2C6.2 3.8 5.5 5.8 5.5 8s.7 4.2 2.5 6"/>',
    redact: '<rect x="2" y="4" width="12" height="8" rx="1.5"/><path d="M5 4v8M8 4v8M11 4v8M2 8h12"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
    check: '<path d="M3.5 8.5l3 3 6-7"/>',
    checkc: '<circle cx="8" cy="8" r="6.2"/><path d="M5.3 8.2l1.9 1.9 3.6-4"/>',
    x: '<path d="M4 4l8 8M12 4l-8 8"/>',
    copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/>',
    open: '<path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/>',
    image: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1.2"/><path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3"/>',
    folder: '<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>',
    tag: '<path d="M2.5 3.5v4l6 6 5-5-6-6h-4a1 1 0 0 0-1 1z"/><circle cx="5.5" cy="5.5" r="1"/>',
    alert: '<path d="M8 2l6.5 11.5h-13z"/><path d="M8 6.5v3M8 11.5v.5"/>',
    erroc: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.8v4M8 10.8v.4"/>',
    info: '<circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4M8 4.8v.4"/>',
    offline: '<path d="M2 6a9 9 0 0 1 3-1.8M14 6a9 9 0 0 0-6.4-2.4M4.2 8.4a5.5 5.5 0 0 1 2-1.1M11.8 8.4a5.5 5.5 0 0 0-1.6-1M6.5 10.8a2.2 2.2 0 0 1 3 0M8 13h0M2.5 2.5l11 11"/>',
    clock: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.5V8l2.5 1.5"/>',
    retry: '<path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M13 2.5v3h-3"/>',
    chev: '<path d="M4.5 6l3.5 3.5L11.5 6"/>',
    chevs: '<path d="M6 4l4 4-4 4"/>',
    upd: '<path d="M8 2.5v8M4.8 7.5L8 10.7l3.2-3.2"/><path d="M3 13.5h10"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    cloud: '<path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6-.8 3.4 3.4 0 0 1 .2 6.8z"/>',
    pro: '<path d="M2.5 11.5L3.5 5l3 3L8 3.5 9.5 8l3-3 1 6.5z"/>',
    list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8"/><path d="M2.5 4h.5M2.5 8h.5M2.5 12h.5"/>',
    table: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6.5h12M2 9.8h12M6.5 6.5V13"/>',
    grid: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
    search: '<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L13.5 13.5"/>',
    pencil: '<path d="M10.5 3l2.5 2.5L6 12.5 3 13l.5-3z"/>',
    pane: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M10 3v10"/>',
    arrange: '<path d="M2.5 4h11M2.5 8h7M2.5 12h4"/>',
    move: '<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M6.5 9h4M9 7.2L10.8 9 9 10.8"/>',
    stripi: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M2 10.5h12"/>',
    folderplus: '<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M8 7.3v3.4M6.3 9h3.4"/>',
    columns: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6 3v10M10 3v10"/>',
    sortup: '<path d="M8 12.5V4M4.8 7L8 3.8 11.2 7"/>',
    sortdown: '<path d="M8 3.5V12M4.8 9L8 12.2 11.2 9"/>',
    back: '<path d="M10 4L6 8l4 4"/>',
  };
  const MIRROR = new Set(['chevs', 'open', 'retry', 'move', 'back']);
  const I = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${MIRROR.has(name) ? ' data-mirror' : ''}>${P[name] || ''}</svg>`;
  /** A style that carries a value, set after drawing (the page's policy allows no style attribute). */
  const css = (s) => ` data-css="${esc(s)}"`;
  function paint(scope) {
    for (const el of $$('[data-css]', scope)) {
      for (const part of el.dataset.css.split(';')) {
        const i = part.indexOf(':');
        if (i > 0) el.style.setProperty(part.slice(0, i).trim(), part.slice(i + 1).trim());
      }
      el.removeAttribute('data-css');
    }
  }
  const color = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#868e96');

  // ---------- Remembered on this device ----------
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(`sc-lib-${k}`)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`sc-lib-${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
  };

  // ---------- State ----------
  const L = D.limits ?? {};
  const BATCH = Math.max(1, Number(L.batch_max) || 500);
  const PAGE = Math.max(1, Number(D.page_size) || 100);
  const COL_KEYS = ['title', 'shared', 'viewed', 'views', 'size', 'dims', 'expires', 'strip', 'editable', 'tags'];
  const q0 = D.query ?? {};
  const S = {
    status: D.first ? 'ready' : 'loading', // loading | ready | error
    offline: !navigator.onLine,
    account: D.account,
    folders: D.folders ?? [],
    tags: D.tags ?? [],
    pics: new Map(), order: [], total: 0, cursor: null, loadingMore: false, seq: 0,
    scope: q0.folder ? { type: 'folder', id: q0.folder } : q0.tag ? { type: 'tag', name: q0.tag } : q0.scope === 'expiring' ? { type: 'expiring' } : { type: 'all' },
    q: q0.q || '', sort: q0.sort || 'newest',
    views: store.get('views', {}), defView: 'details',
    arrange: store.get('arrange', 'none'),
    cols: store.get('cols', ['title', 'shared', 'views', 'size', 'expires', 'tags']).filter((k) => COL_KEYS.includes(k)),
    tile: store.get('tile', 160), pane: store.get('pane', true),
    sel: new Set(), anchor: null, focus: null,
    expanded: new Set(store.get('expanded', [])),
    renaming: null, renamingFolder: null,
    banner: null, expiryNoteClosed: sessionStorage.getItem('sc-lib-expiry-note') === '1',
    dialog: null, drawer: false, pagePane: false, hidden: new Set(), hiddenFolders: new Set(),
    flash: D.flash || '',
  };
  if (!S.cols.includes('title')) S.cols.unshift('title');
  let undo = null;
  let menuActs = [];
  let menuReturn = null;

  const phoneQuery = window.matchMedia('(max-width: 760px)');
  const phone = () => phoneQuery.matches;
  const plan = () => (S.account?.paid ? 'paid' : 'free');
  const offline = () => S.offline;

  function setList(answer, append) {
    if (!append) { S.pics.clear(); S.order = []; }
    for (const p of answer.pictures) {
      if (!S.pics.has(p.id)) S.order.push(p.id);
      S.pics.set(p.id, p);
    }
    S.total = answer.total;
    S.cursor = answer.next_cursor;
  }
  if (D.first) setList(D.first, false);

  // ---------- The service ----------
  class ServiceError extends Error {
    constructor(status, code) { super(code); this.status = status; this.code = code; }
  }
  async function call(method, path, body) {
    let res;
    try {
      res = await fetch(path, {
        method, credentials: 'same-origin',
        headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      if (!navigator.onLine) setOffline(true);
      throw new ServiceError(0, 'network');
    }
    if (res.status === 401) { location.reload(); throw new ServiceError(401, 'unauthorized'); }
    if (res.status === 204) return null;
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) throw new ServiceError(res.status, data?.error || 'unavailable');
    return data;
  }
  function listPath(cursor) {
    const p = new URLSearchParams({ limit: String(PAGE), sort: S.sort });
    if (S.q.trim()) p.set('q', S.q.trim());
    if (S.scope.type === 'folder') p.set('folder', S.scope.id);
    if (S.scope.type === 'tag') p.set('tag', S.scope.name);
    if (S.scope.type === 'expiring') p.set('scope', 'expiring');
    if (cursor) p.set('cursor', cursor);
    return `/library/api/pictures?${p}`;
  }
  /** Loads the first page of the current scope, search and order (a newer request wins). */
  async function load({ quiet = false } = {}) {
    const seq = ++S.seq;
    if (!quiet) { S.status = 'loading'; renderItems(); renderPane(); renderStatus(); }
    try {
      const answer = await call('GET', listPath(null));
      if (seq !== S.seq) return;
      setList(answer, false);
      S.status = 'ready';
      syncUrl();
    } catch (error) {
      if (seq !== S.seq) return;
      if (!S.order.length || !quiet) S.status = offline() ? 'ready' : 'error';
      S.error = error;
    }
    refresh();
  }
  async function loadMore() {
    if (!S.cursor || S.loadingMore || S.status !== 'ready' || offline()) return;
    S.loadingMore = true;
    const seq = S.seq;
    try {
      const answer = await call('GET', listPath(S.cursor));
      if (seq === S.seq) setList(answer, true);
    } catch {
      if (seq === S.seq) say(t('More pictures could not be loaded.'));
    }
    S.loadingMore = false;
    if (seq === S.seq) { renderItems(); renderStatus(); }
  }
  /** Folders, tags and storage, read again after a change (their counts move). */
  async function reloadMeta() {
    try {
      const [f, g, a] = await Promise.all([call('GET', '/library/api/folders'), call('GET', '/library/api/tags'), call('GET', '/library/api/account')]);
      S.folders = f.folders; S.tags = g.tags; S.account = a;
    } catch { /* the last ones stay */ }
    renderSide(); renderChips(); renderBanner(); renderStatus(); renderPane();
  }
  /** The address follows the scope, search and order, so that a reload or a shared link shows the same list. */
  function syncUrl() {
    const p = new URLSearchParams();
    if (S.q.trim()) p.set('q', S.q.trim());
    if (S.sort !== 'newest') p.set('sort', S.sort);
    if (S.scope.type === 'folder') p.set('folder', S.scope.id);
    if (S.scope.type === 'tag') p.set('tag', S.scope.name);
    if (S.scope.type === 'expiring') p.set('scope', 'expiring');
    const next = `/library${p.toString() ? `?${p}` : ''}`;
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }
  function setOffline(on) {
    if (S.offline === on) return;
    S.offline = on;
    renderAll();
    if (!on) { load({ quiet: true }); reloadMeta(); }
  }
  window.addEventListener('offline', () => setOffline(true));
  window.addEventListener('online', () => setOffline(false));

  // ---------- Queries ----------
  const folder = (id) => S.folders.find((f) => f.id === id && !S.hiddenFolders.has(f.id));
  const kids = (id) => S.folders.filter((f) => (f.parent_id ?? null) === id && !S.hiddenFolders.has(f.id)).sort((a, b) => coll.compare(a.name, b.name));
  const ancestors = (id) => { const out = []; let f = folder(id); while (f && out.length < 20) { out.unshift(f); f = folder(f.parent_id); } return out; };
  const descendantIds = (id) => { const out = [id]; for (const k of kids(id)) out.push(...descendantIds(k.id)); return out; };
  const tag = (name) => S.tags.find((x) => x.name === name);
  const pic = (id) => S.pics.get(id);
  const live = (p) => p && p.status === 'active';
  const expSoon = (p) => live(p) && p.expires_at && daysUntil(p.expires_at) <= (D.expiring_days || 30);
  const viewKey = () => `${S.scope.type}:${S.scope.id || S.scope.name || ''}`;
  const view = () => { const v = S.views[viewKey()] || S.defView; return phone() && v === 'details' ? 'list' : v; };
  const usage = () => { const s = S.account?.storage ?? { used: 0, limit: 1 }; return { used: s.used, lim: s.limit, ratio: s.used / Math.max(1, s.limit) }; };
  const shown = () => S.order.map(pic).filter((p) => p && !S.hidden.has(p.id));

  function scopeName(sc = S.scope) {
    if (sc.type === 'all') return t('All pictures');
    if (sc.type === 'expiring') return t('Expiring soon');
    if (sc.type === 'tag') return sc.name;
    return folder(sc.id)?.name ?? '';
  }

  /** Rows to draw: folders first (in a folder), then pictures, grouped by "Arrange by" (in the service's order). */
  function rows() {
    const pics = shown();
    const out = [];
    if (S.scope.type === 'folder' && !S.q.trim()) for (const f of kids(S.scope.id)) out.push({ kind: 'folder', id: `F:${f.id}`, f });
    if (S.arrange === 'none') for (const p of pics) out.push({ kind: 'pic', id: p.id, p });
    else {
      const groups = new Map();
      const NONE = '\uffff';
      const keyOf = (p) => {
        if (S.arrange === 'folder') return p.folder_id && folder(p.folder_id) ? ancestors(p.folder_id).map((f) => f.name).join(' › ') : NONE + t('No folder');
        if (S.arrange === 'tag') return p.tags.length ? p.tags[0] : NONE + t('No tag');
        if (S.arrange === 'month') return (p.created_at || '').slice(0, 7);
        return String(p.format || '').toUpperCase();
      };
      for (const p of pics) { const g = keyOf(p); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); }
      let keys = [...groups.keys()].sort((a, b) => coll.compare(a, b));
      if (S.arrange === 'month') keys = keys.sort().reverse();
      for (const g of keys) {
        let label = g.replace(NONE, '');
        if (S.arrange === 'month') label = new Date(`${g}-15T12:00:00`).toLocaleDateString(LANG, { month: 'long', year: 'numeric' });
        out.push({ kind: 'group', id: `G:${g}`, label, count: groups.get(g).length, tagColor: S.arrange === 'tag' && tag(label) ? tag(label).color : null });
        for (const p of groups.get(g)) out.push({ kind: 'pic', id: p.id, p });
      }
    }
    return { rows: out, total: Math.max(0, S.total - S.hidden.size), more: Boolean(S.cursor) };
  }
  const itemRows = () => rows().rows.filter((r) => r.kind !== 'group');
  const domId = (id) => `it-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;

  // ---------- Small builders ----------
  const thumb = (p) => (live(p) && p.thumb_url ? `<img src="${esc(p.thumb_url)}" alt="" loading="lazy" decoding="async" draggable="false">` : `<span class="nothumb">${I('image', 14)}</span>`);
  const chipTag = (name, removable) => `<span class="sc-chip tag"${css(`--c:${color(tag(name)?.color)}`)}><span class="dot"></span><span>${esc(name)}</span>${removable ? `<button type="button" class="x" data-act="untag" data-tag="${esc(name)}" aria-label="${esc(t('Remove tag {name}', { name }))}"${offline() ? ' aria-disabled="true"' : ''}>${I('x', 10)}</button>` : ''}</span>`;
  const tagDots = (p) => `<span class="tdots">${p.tags.map((n) => `<i title="${esc(n)}"${css(`--c:${color(tag(n)?.color)}`)}></i>`).join('')}</span>`;
  const ltr = (s) => `<bdi dir="ltr">${s}</bdi>`;
  const dims = (p) => ltr(`${num(p.width, { useGrouping: false })} × ${num(p.height, { useGrouping: false })}`);
  const statusChip = (p) => (live(p) ? '' : `<span class="sc-chip">${esc({ expired: t('Expired'), removed: t('Removed') }[p.status] ?? p.status)}</span>`);
  function expiryBadge(p, short) {
    if (!expSoon(p)) return '';
    const label = t('Expires {date}', { date: shortDate(p.expires_at) });
    return `<span class="sc-chip warning xbadge" title="${esc(t('Expires {date}', { date: fmtDate(p.expires_at) }))}">${I('clock', 12)}${short ? `<span class="vh">${esc(label)}</span>` : `<span>${esc(label)}</span>`}</span>`;
  }
  function titleCell(it) {
    const v = it.kind === 'folder' ? it.f.name : (it.p.title || t('Untitled'));
    if (S.renaming === it.id) return `<input class="sc-input rename" data-rename="${esc(it.id)}" value="${esc(it.kind === 'folder' ? it.f.name : it.p.title)}" maxlength="${it.kind === 'folder' ? L.folder_name_length || 120 : L.title_length || 120}" aria-label="${esc(t('Rename'))}">`;
    return `<span class="ttl" title="${esc(v)}">${esc(v)}</span>`;
  }
  function oapp(p, iconOnly) {
    if (!live(p) || S.hidden.has(p.id)) return '';
    const l = esc(t('Open in SkitchCraft'));
    // For the pointer only: a control inside an option cannot be reached with a screen reader. The pane has the button.
    return `<span class="sc-btn quiet small oapp" data-act="openapp" aria-hidden="true" title="${l}">${I('open', 14)}${iconOnly ? '' : `<span>${l}</span>`}</span>`;
  }
  function attrs(it, role, extra = '') {
    const sel = S.sel.has(it.id);
    const cls = [extra, sel ? 'sel' : '', S.focus === it.id ? 'focus' : '', it.kind === 'folder' ? 'isfolder' : '', it.p && !live(it.p) ? 'ended' : ''].join(' ').trim();
    return `id="${domId(it.id)}" role="${role}" data-id="${esc(it.id)}" aria-selected="${sel}" class="${cls}"${offline() ? '' : ' draggable="true"'}`;
  }
  function groupHead(it, tag = 'div') {
    return `<${tag} class="grp" id="g-${esc(domId(it.id))}" role="presentation">${it.tagColor ? `<i class="gdot"${css(`--c:${color(it.tagColor)}`)}></i>` : ''}<span>${esc(it.label)}</span><span class="gcount">${esc(num(it.count))}</span></${tag}>`;
  }

  // ---------- Views ----------
  function listView(R) {
    let h = '', open = false;
    for (const it of R.rows) {
      if (it.kind === 'group') {
        if (open) h += '</div>';
        h += `<div role="group" aria-labelledby="g-${esc(domId(it.id))}">${groupHead(it)}`;
        open = true; continue;
      }
      if (it.kind === 'folder') {
        h += `<div ${attrs(it, 'option')}><span class="lic fold">${I('folder', 16)}</span>${titleCell(it)}<span class="lbad"></span><span class="ldate">${esc(t('Pictures: {n}', { n: it.f.count ?? 0 }))}</span></div>`;
        continue;
      }
      const p = it.p;
      h += `<div ${attrs(it, 'option')}><span class="lic">${thumb(p)}</span>${titleCell(it)}<span class="lbad">${statusChip(p)}${p.editable ? `<span class="ibad" title="${esc(t('Editable copy'))}">${I('pencil', 12)}<span class="vh">${esc(t('Editable copy'))}</span></span>` : ''}${expiryBadge(p, true)}</span>${oapp(p, phone())}<span class="ldate">${esc(shortDate(p.created_at))}</span></div>`;
    }
    if (open) h += '</div>';
    if (R.more) h += skelRows(3, 'list', true);
    return h;
  }

  // Columns: the service sorts by these (a cursor needs its order): the others are not sortable.
  const COLS = {
    title: { label: 'Title', w: 'minmax(220px, 2.6fr)', sort: ['title', 1] },
    shared: { label: 'Shared on', w: 'minmax(110px, 1fr)', sort: ['newest', -1] },
    viewed: { label: 'Last viewed', w: 'minmax(110px, 1fr)' },
    views: { label: 'Views', w: 'minmax(70px, .6fr)', num: true, sort: ['views', -1] },
    size: { label: 'Size', w: 'minmax(92px, .7fr)', num: true, sort: ['size', -1] },
    dims: { label: 'Dimensions', w: 'minmax(104px, .8fr)', num: true },
    expires: { label: 'Expiry', w: 'minmax(124px, 1fr)', sort: ['expiry', 1] },
    strip: { label: 'Strip', w: 'minmax(64px, .5fr)' },
    editable: { label: 'Editable copy', w: 'minmax(104px, .7fr)' },
    tags: { label: 'Tags', w: 'minmax(120px, 1.2fr)' },
  };
  /** The column and direction of the service's order. */
  const sortState = () => ({ newest: ['shared', -1], oldest: ['shared', 1], title: ['title', 1], views: ['views', -1], size: ['size', -1], expiry: ['expires', 1] })[S.sort] ?? ['shared', -1];
  function cell(k, it) {
    if (it.kind === 'folder') {
      if (k === 'title') return `<span class="lic fold">${I('folder', 16)}</span>${titleCell(it)}`;
      if (k === 'shared') return esc(t('Folder'));
      return '';
    }
    const p = it.p;
    switch (k) {
      case 'title': return `<span class="lic">${thumb(p)}</span>${titleCell(it)}${statusChip(p)}${oapp(p, false)}`;
      case 'shared': return esc(fmtDate(p.created_at));
      case 'viewed': return p.last_viewed_at ? esc(fmtDate(p.last_viewed_at)) : `<span class="muted">${esc(t('Not viewed yet'))}</span>`;
      case 'views': return `<span title="${esc(`${t('Page views: {n}', { n: p.page_views })} · ${t('File views: {n}', { n: p.raw_hits })}`)}">${esc(num(p.page_views))}</span>`;
      case 'size': return esc(bytes(p.bytes + (p.document_bytes || 0)));
      case 'dims': return dims(p);
      case 'expires':
        if (!p.expires_at) return `<span class="muted">${esc(t('No expiry'))}</span>`;
        return expSoon(p) ? `<span class="xsoon">${I('clock', 12)}${esc(fmtDate(p.expires_at))}</span>` : esc(fmtDate(p.expires_at));
      case 'strip': return p.watermarked ? `<span title="${esc(t('The SkitchCraft strip'))}">${I('stripi', 14)}<span class="vh">${esc(t('Yes'))}</span></span>` : `<span class="muted"><span aria-hidden="true">–</span><span class="vh">${esc(t('No'))}</span></span>`;
      case 'editable': return p.editable ? `<span class="okc">${I('check', 14)}<span class="vh">${esc(t('Yes'))}</span></span>` : `<span class="muted"><span aria-hidden="true">–</span><span class="vh">${esc(t('No'))}</span></span>`;
      case 'tags': return tagDots(p) + `<span class="tnames">${esc(p.tags.join(', '))}</span>`;
    }
    return '';
  }
  function detailsView(R) {
    const tpl = S.cols.map((k) => COLS[k].w).join(' ');
    const [sk, sd] = sortState();
    let h = `<div class="dt-head" role="row"${css(`--cols:${tpl}`)}>` + S.cols.map((k, i) => {
      const on = sk === k;
      const label = esc(t(COLS[k].label));
      const inner = COLS[k].sort ? `<button type="button" data-sort="${k}" tabindex="-1">${label}${on ? I(sd > 0 ? 'sortup' : 'sortdown', 12) : ''}</button>` : `<span class="dt-plain">${label}</span>`;
      return `<div role="columnheader" class="${COLS[k].num ? 'num' : ''}" aria-sort="${on ? (sd > 0 ? 'ascending' : 'descending') : 'none'}" aria-colindex="${i + 1}">${inner}</div>`;
    }).join('') + '</div><div role="rowgroup">';
    for (const it of R.rows) {
      if (it.kind === 'group') {
        h += `<div role="row" class="grp drow-g"><div role="rowheader" aria-colspan="${S.cols.length}">${it.tagColor ? `<i class="gdot"${css(`--c:${color(it.tagColor)}`)}></i>` : ''}<span>${esc(it.label)}</span><span class="gcount">${esc(num(it.count))}</span></div></div>`;
        continue;
      }
      h += `<div ${attrs(it, 'row')}${css(`--cols:${tpl}`)}>` + S.cols.map((k, i) => `<div role="gridcell" aria-colindex="${i + 1}" class="c-${k}${COLS[k].num ? ' num' : ''}">${cell(k, it)}</div>`).join('') + '</div>';
    }
    h += '</div>';
    if (R.more) h += skelRows(3, 'details', true);
    return h;
  }
  function previewView(R) {
    let h = '<div class="tiles">', open = false;
    for (const it of R.rows) {
      if (it.kind === 'group') {
        h += `${open ? '</div>' : ''}</div><div role="group" aria-labelledby="g-${esc(domId(it.id))}">${groupHead(it)}<div class="tiles">`;
        open = true; continue;
      }
      const check = `<span class="tcheck">${I('check', 12)}</span>`;
      if (it.kind === 'folder') {
        h += `<div ${attrs(it, 'option', 'tile')}><span class="tthumb fold">${I('folder', 48)}${check}</span><span class="tcap">${titleCell(it)}</span></div>`;
        continue;
      }
      const p = it.p;
      const wide = p.width / Math.max(1, p.height) > 4 / 3;
      h += `<div ${attrs(it, 'option', 'tile')}><span class="tthumb"><span class="tpic ${wide ? 'wide' : 'tall'}"${css(`aspect-ratio:${p.width}/${p.height}`)}>${thumb(p)}</span>${check}<span class="tbad">${statusChip(p)}${p.watermarked ? `<span class="ibad" title="${esc(t('The SkitchCraft strip'))}">${I('stripi', 12)}</span>` : ''}${p.editable ? `<span class="ibad" title="${esc(t('Editable copy'))}">${I('pencil', 12)}<span class="vh">${esc(t('Editable copy'))}</span></span>` : ''}${expiryBadge(p, S.tile < 200)}</span></span>${live(p) ? `<span class="toapp">${oapp(p, true)}</span>` : ''}<span class="tcap">${titleCell(it)}</span></div>`;
    }
    h += open ? '</div></div>' : '</div>';
    if (R.more) h += skelRows(6, 'preview', true);
    return h;
  }
  function skelRows(n, v, more) {
    let h = `<div class="skelwrap ${v}${more ? ' more' : ''}" aria-hidden="true">`;
    for (let i = 0; i < n; i++) {
      if (v === 'preview') h += `<div class="tile skt"><span class="skel sk-tile"></span><span class="skel sk-line"${css(`width:${60 + ((i * 13) % 30)}%`)}></span></div>`;
      else h += `<div class="skrow"><span class="skel sk-ic"></span><span class="skel sk-line"${css(`width:${30 + ((i * 17) % 35)}%`)}></span><span class="skel sk-date"></span></div>`;
    }
    return `${h}</div>`;
  }

  // ---------- Regions ----------
  function renderChips() {
    const box = $('#lw-chips');
    if (!box) return;
    const u = usage();
    const meter = t('{used} of {limit} used', { used: bytes(u.used), limit: bytes(u.lim) });
    let h = '';
    if (plan() === 'free' && u.ratio >= 1) h += `<a class="sc-chip danger" href="/library/account" title="${esc(meter)}">${I('alert', 12)}<span>${esc(t('Storage full'))}</span></a>`;
    else if (plan() === 'free' && u.ratio >= 0.8) h += `<a class="sc-chip warning" href="/library/account" title="${esc(meter)}">${I('alert', 12)}<span>${esc(t('Storage almost full'))}</span><span aria-hidden="true">·</span><span>${esc(pct(u.ratio))}</span></a>`;
    if (plan() === 'paid') h += `<span class="sc-chip success">${I('pro', 12)}<span>${esc(S.account.plan_label)}</span></span>`;
    else if (S.account?.purchases) h += `<a class="sc-chip accent" href="/library/account#plan">${I('pro', 12)}<span>${esc(t('Get Pro'))}</span></a>`;
    const who = S.account?.signed_in ? t('Signed in as {email}', { email: S.account.email ?? '' }) : t('Pictures shared from one device (not signed in)');
    h += `<a class="sc-btn quiet lib-acct" href="/library/account" title="${esc(who)}">${I('cloud')}<span>${esc(t('Storage and account'))}</span><span class="vh">${esc(who)}</span></a>`;
    box.innerHTML = h;
  }

  function renderPath() {
    const nav = $('#lw-path');
    let parts;
    if (S.scope.type === 'folder') parts = [{ label: t('All pictures'), sc: { type: 'all' }, drop: 'root' }].concat(ancestors(S.scope.id).map((f) => ({ label: f.name, sc: { type: 'folder', id: f.id }, drop: f.id })));
    else parts = [{ label: scopeName(), sc: S.scope }];
    let list = parts;
    if (parts.length > 3) list = [parts[0], { more: parts.slice(1, -1) }, parts[parts.length - 1]];
    nav.innerHTML = '<ol>' + list.map((x, i) => {
      const sep = i ? `<span class="psep" aria-hidden="true">${I('chevs', 12)}</span>` : '';
      if (x.more) return `<li>${sep}<button type="button" class="pbtn" data-act="pathmore" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(t('More'))}">…</button></li>`;
      if (i === list.length - 1) return `<li>${sep}<span class="pcur" aria-current="page">${S.scope.type === 'tag' ? `<i class="gdot"${css(`--c:${color(tag(S.scope.name)?.color)}`)}></i>` : ''}${esc(x.label)}</span></li>`;
      return `<li>${sep}<button type="button" class="pbtn" data-go="${esc(JSON.stringify(x.sc))}"${x.drop ? ` data-drop-folder="${esc(x.drop)}"` : ''}>${esc(x.label)}</button></li>`;
    }).join('') + '</ol>';
    nav._more = parts.slice(1, -1);
    paint(nav);
  }

  function renderTools() {
    const v = view();
    $('#lw-view').innerHTML = [['list', 'List', 'list'], ['details', 'Details', 'table'], ['preview', 'Preview', 'grid']].filter(([k]) => !(phone() && k === 'details')).map(([k, label, ic]) =>
      `<button type="button" role="radio" aria-checked="${v === k}" tabindex="${v === k ? 0 : -1}" data-view="${k}" aria-label="${esc(t(label))}" title="${esc(t(label))}">${I(ic)}</button>`).join('');
    $('#lw-arrange').innerHTML = `<button type="button" class="sc-btn quiet small" data-act="arrange" aria-label="${esc(t('Arrange by'))}" aria-haspopup="menu" aria-expanded="false">${I('arrange')}<span>${esc(t('Arrange by'))}</span>${I('chev', 12)}</button>`;
    let extra = '';
    if (v === 'details') extra = `<button type="button" class="sc-btn quiet small icon" data-act="columns" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(t('Columns'))}" title="${esc(t('Columns'))}">${I('columns')}</button>`;
    if (v === 'preview') extra = `<label class="slider" title="${esc(t('Thumbnail size'))}"><span class="vh">${esc(t('Thumbnail size'))}</span>${I('image', 12)}<input type="range" min="96" max="256" step="8" value="${S.tile}" data-act="tile">${I('image', 16)}</label>`;
    $('#lw-extra').innerHTML = extra;
    const pb = $('#lw-panebtn');
    pb.setAttribute('aria-pressed', String(S.pane));
    pb.setAttribute('aria-label', t('Preview pane'));
    pb.title = t('Preview pane');
    const db = $('#lw-drawerbtn');
    db.setAttribute('aria-label', t('Folders and tags'));
    db.title = t('Folders and tags');
    db.setAttribute('aria-expanded', String(S.drawer));
  }

  function treeHtml(parent, level) {
    return kids(parent).map((f) => {
      const ch = kids(f.id);
      const exp = S.expanded.has(f.id);
      const cur = S.scope.type === 'folder' && S.scope.id === f.id;
      const name = S.renamingFolder === f.id ? `<input class="sc-input rename" data-rename-folder="${esc(f.id)}" value="${esc(f.name)}" maxlength="${L.folder_name_length || 120}" aria-label="${esc(t('Rename'))}">` : `<span class="sname">${esc(f.name)}</span>`;
      return `<li role="treeitem" id="tf-${esc(f.id)}" data-fid="${esc(f.id)}" aria-level="${level}" aria-selected="${cur}"${ch.length ? ` aria-expanded="${exp}"` : ''} tabindex="-1"${offline() ? '' : ' draggable="true"'}>
        <div class="srow${cur ? ' cur' : ''}" data-drop-folder="${esc(f.id)}"${css(`--lvl:${level - 1}`)}>${ch.length ? `<span class="disc" data-act="toggle" aria-hidden="true">${I('chevs', 12)}</span>` : '<span class="disc"></span>'}${I('folder')}${name}<span class="scount">${f.count ? esc(num(f.count)) : ''}</span></div>
        ${ch.length && exp ? `<ul role="group">${treeHtml(f.id, level + 1)}</ul>` : ''}</li>`;
    }).join('');
  }
  function renderSide() {
    const side = $('#lw-side');
    const smart = [['all', 'All pictures', 'image']];
    if (plan() === 'free') smart.push(['expiring', 'Expiring soon', 'clock']);
    let h = '<ul class="smart">' + smart.map(([k, label, ic]) => {
      const cur = S.scope.type === k;
      return `<li><button type="button" class="srow${cur ? ' cur' : ''}" data-go="${esc(JSON.stringify({ type: k }))}"${k === 'all' ? ' data-drop-folder="root"' : ''}${cur ? ' aria-current="page"' : ''}>${I(ic)}<span class="sname">${esc(t(label))}</span><span class="scount">${k === 'all' && S.account?.storage?.count ? esc(num(S.account.storage.count)) : ''}</span></button></li>`;
    }).join('') + '</ul>';
    h += `<div class="shead"><h2 id="h-folders">${esc(t('Folders'))}</h2><button type="button" class="sc-close sm" data-act="newfolder" aria-label="${esc(t('New folder'))}" title="${esc(t('New folder'))}"${offline() ? ' aria-disabled="true"' : ''}>${I('plus', 14)}</button></div>`;
    h += kids(null).length ? `<ul role="tree" class="tree" aria-labelledby="h-folders">${treeHtml(null, 1)}</ul>` : `<p class="sempty">${esc(t('No folders yet'))}</p>`;
    h += `<div class="shead"><h2 id="h-tags">${esc(t('Tags'))}</h2></div>`;
    h += S.tags.length ? '<ul class="tags" aria-labelledby="h-tags">' + S.tags.map((x) => {
      const cur = S.scope.type === 'tag' && S.scope.name === x.name;
      return `<li><button type="button" class="srow${cur ? ' cur' : ''}" data-go="${esc(JSON.stringify({ type: 'tag', name: x.name }))}" data-drop-tag="${esc(x.name)}"${cur ? ' aria-current="page"' : ''}><i class="gdot"${css(`--c:${color(x.color)}`)}></i><span class="sname">${esc(x.name)}</span><span class="scount">${x.count ? esc(num(x.count)) : ''}</span></button></li>`;
    }).join('') + '</ul>' : `<p class="sempty">${esc(t('No tags yet'))}</p>`;
    h += `<div class="sacct"><a class="srow" href="/library/account">${I('cloud')}<span class="sname">${esc(t('Storage and account'))}</span></a></div>`;
    side.innerHTML = h;
    side.setAttribute('aria-label', t('Library'));
    paint(side);
    const items = $$('[role="treeitem"]', side);
    const cur = items.find((x) => x.getAttribute('aria-selected') === 'true') || items[0];
    if (cur) cur.tabIndex = 0;
  }

  function renderBanner() {
    const b = $('#lw-banner');
    let h = '';
    const u = usage();
    const close = (act = 'closebanner') => `<button type="button" class="sc-close" data-act="${act}" aria-label="${esc(t('Close'))}">${I('x', 14)}</button>`;
    const B = S.banner;
    if (B?.type === 'noapp') {
      const p = B.p;
      const file = p.editable ? `/library/document/${encodeURIComponent(p.id)}` : p.raw_url;
      h = `<div class="sc-banner" role="status">${I('info')}<div class="grow"><p><b>${esc(t('SkitchCraft did not open?'))}</b></p><p>${esc(t('It may not be installed on this computer, or it is an older version.'))}</p></div><span class="bacts"><a class="sc-btn secondary small" href="${esc(file)}"${p.editable ? '' : ' download'}>${I('upd', 14)}<span>${esc(p.editable ? t('Download the editable file') : t('Download the picture'))}</span></a><a class="sc-btn quiet small" href="${esc(D.links?.get_app || '/#download')}">${esc(t('Get SkitchCraft'))}</a>${close()}</span></div>`;
    } else if (offline()) {
      h = `<div class="sc-banner" role="status">${I('offline')}<div class="grow"><p>${esc(t('You are offline. This is what we knew last time.'))}</p><p>${esc(t('Changes need a connection.'))}</p></div><button type="button" class="sc-btn quiet small" data-act="retry">${I('retry', 14)}<span>${esc(t('Try again'))}</span></button></div>`;
    } else if (B?.type === 'partial') {
      h = `<div class="sc-banner warning" role="alert">${I('alert')}<div class="grow"><p><b>${esc(B.title)}</b></p><p>${esc(t('Not done: {n}. The service did not answer.', { n: B.failed.length }))}</p></div><span class="bacts"><button type="button" class="sc-btn quiet small" data-act="showfailed">${esc(t('Show them'))}</button><button type="button" class="sc-btn secondary small" data-act="retrypartial">${I('retry', 14)}<span>${esc(t('Try again'))}</span></button>${close()}</span></div>`;
    } else if (B?.type === 'failed') {
      h = `<div class="sc-banner danger" role="alert">${I('erroc')}<div class="grow"><p><b>${esc(B.title)}</b></p><p>${esc(t('Nothing was changed. Try again in a moment.'))}</p></div>${close()}</div>`;
    } else if (B?.type === 'done') {
      h = `<div class="sc-banner success" role="status">${I('checkc')}<div class="grow"><p>${esc(B.title)}</p></div>${close()}</div>`;
    } else if (S.flash) {
      h = `<div class="sc-banner success" role="status">${I('checkc')}<div class="grow"><p>${esc(S.flash)}</p></div>${close('closeflash')}</div>`;
    } else if (plan() === 'free' && u.ratio >= 1) {
      h = `<div class="sc-banner danger">${I('erroc')}<div class="grow"><p><b>${esc(t('Your storage is full'))}</b></p><p>${esc(t('{used} of {limit} used.', { used: bytes(u.used), limit: bytes(u.lim) }))} ${esc(t('New links are refused until you free up space or move to Pro.'))}</p></div><span class="bacts"><button type="button" class="sc-btn secondary small" data-act="freeup">${esc(t('Free up space'))}</button><a class="sc-btn secondary small" href="/library/account#plan">${esc(t('See plans'))}</a></span></div>`;
    } else if (plan() === 'free' && u.ratio >= 0.8) {
      h = `<div class="sc-banner warning">${I('alert')}<div class="grow"><p><b>${esc(t('Your storage is almost full'))}</b></p><p>${esc(t('{used} of {limit} used.', { used: bytes(u.used), limit: bytes(u.lim) }))}</p></div><span class="bacts"><button type="button" class="sc-btn secondary small" data-act="freeup">${esc(t('Free up space'))}</button></span></div>`;
    } else if (S.scope.type === 'expiring' && plan() === 'free' && !S.expiryNoteClosed && S.account?.retention_days) {
      h = `<div class="sc-banner warning">${I('clock')}<div class="grow"><p>${esc(t('A picture not viewed for {days} days is deleted.', { days: S.account.retention_days }))}</p><p>${esc(t('Pro keeps links for as long as you subscribe.'))}</p></div><span class="bacts"><a class="sc-btn quiet small" href="/library/account#plan">${esc(t('See plans'))}</a>${close('closeexp')}</span></div>`;
    }
    b.innerHTML = h;
    b.hidden = !h;
  }

  function renderItems() {
    const box = $('#lw-items');
    const v = view();
    box.className = `v-${v}`;
    box.style.setProperty('--tile', `${S.tile}px`);
    box.removeAttribute('aria-busy');
    box.setAttribute('aria-label', t('Pictures'));
    box.setAttribute('aria-multiselectable', 'true');
    box.setAttribute('role', v === 'details' ? 'grid' : 'listbox');
    box.removeAttribute('aria-activedescendant');
    if (S.status === 'loading') {
      box.setAttribute('aria-busy', 'true');
      box.innerHTML = (v === 'details' ? '<div class="dt-head skh"><span class="skel sk-line"></span></div>' : '') + skelRows(v === 'preview' ? 12 : 14, v);
      paint(box);
      return;
    }
    const plain = () => { box.removeAttribute('role'); box.removeAttribute('aria-multiselectable'); box.removeAttribute('aria-label'); };
    if (S.status === 'error') {
      plain();
      box.innerHTML = `<div class="empty"><span class="eic danger">${I('erroc', 40)}</span><h2>${esc(t('Your library could not be loaded.'))}</h2><p>${esc(t('Your links still work. Nothing was changed.'))}</p><div class="actions"><button type="button" class="sc-btn primary" data-act="retry">${I('retry', 14)}<span>${esc(t('Try again'))}</span></button><a class="sc-btn secondary" href="/library/account">${esc(t('Storage and account'))}</a></div></div>`;
      return;
    }
    const R = rows();
    const nothing = !R.rows.length;
    if (nothing && !S.q.trim() && S.scope.type === 'all') {
      plain();
      box.innerHTML = `<div class="empty first"><span class="eic">${I('cloud', 48)}</span><h2>${esc(t('Share your first picture'))}</h2><p>${esc(t('Choose Share link in the editor. Your links show up here, on every device you sign in to.'))}</p>
        <ul class="facts"><li>${I('globe')}<span>${esc(t('Anyone with the link can see this picture.'))}</span></li><li>${I('redact')}<span>${esc(t('Hidden parts are burned in. Nobody can recover them.'))}</span></li><li>${I('trash')}<span>${esc(t('You can delete the link at any time.'))}</span></li></ul>
        <div class="actions"><a class="sc-btn primary" href="${esc(D.links?.get_app || '/#download')}">${esc(t('Get SkitchCraft'))}</a><a class="sc-btn quiet" href="${esc(D.links?.cloud || '/cloud')}">${esc(t('How it works'))}</a></div></div>`;
      return;
    }
    if (nothing) {
      plain();
      box.innerHTML = `<div class="empty"><span class="eic">${I('search', 40)}</span><h2>${esc(S.q.trim() ? t('Nothing matches') : t('Nothing here yet'))}</h2>${S.q.trim() ? `<p>${esc(t('No title or tag contains “{q}”.', { q: S.q.trim() }))}</p>` : ''}<div class="actions"><button type="button" class="sc-btn secondary" data-act="clearfilters">${esc(t('Clear filters'))}</button></div></div>`;
      return;
    }
    box.innerHTML = v === 'list' ? listView(R) : v === 'details' ? detailsView(R) : previewView(R);
    paint(box);
    if (S.focus && document.getElementById(domId(S.focus))) box.setAttribute('aria-activedescendant', domId(S.focus));
    const ri = $('input[data-rename]', box);
    if (ri) { ri.focus(); ri.select(); }
    // A short page leaves no room to scroll: load the next one at once.
    const sc = $('#lw-scroll');
    if (R.more && sc.scrollHeight <= sc.clientHeight + 160) loadMore();
  }

  function renderPane() {
    const pane = $('#lw-pane');
    const body = $('#lw-body');
    const none = S.status === 'error' || (S.status === 'ready' && !S.order.length && S.scope.type === 'all' && !S.q.trim());
    const showPane = S.pane || (phone() && S.pagePane);
    body.classList.toggle('nopane', !S.pane || none);
    pane.hidden = !showPane || none;
    pane.setAttribute('aria-label', t('Preview pane'));
    if (pane.hidden) return;
    const back = `<button type="button" class="sc-btn quiet pback" data-act="paneback">${I('back', 14)}<span>${esc(t('Back'))}</span></button>`;
    if (S.status === 'loading') { pane.innerHTML = '<div class="pbody" aria-hidden="true"><span class="skel sk-pic"></span><span class="skel sk-line"></span><span class="skel sk-box"></span><span class="skel sk-line"></span><span class="skel sk-line"></span></div>'; return; }
    const selPics = [...S.sel].map(pic).filter(Boolean);
    const selFolders = [...S.sel].filter((id) => id.startsWith('F:'));
    if (!selPics.length && !selFolders.length) {
      pane.innerHTML = `<div class="pbody pnone"><span class="eic">${S.scope.type === 'folder' ? I('folder', 40) : I('image', 40)}</span><h2>${esc(scopeName())}</h2><p class="muted">${esc(t('Pictures: {n}', { n: rows().total }))}</p><p class="muted cap">${esc(t('Select a picture to see its details.'))}</p></div>`;
      return;
    }
    if (selPics.length + selFolders.length > 1 || !selPics.length) {
      if (selFolders.length === 1 && !selPics.length) {
        const f = folder(selFolders[0].slice(2));
        if (!f) { pane.innerHTML = ''; return; }
        pane.innerHTML = `<div class="pbody pnone">${back}<span class="eic">${I('folder', 48)}</span><h2>${esc(f.name)}</h2><p class="muted">${esc(t('Pictures: {n}', { n: f.count ?? 0 }))} · ${esc(t('Folders: {n}', { n: kids(f.id).length }))}</p><div class="actions"><button type="button" class="sc-btn secondary" data-act="openfolder" data-id="${esc(f.id)}">${esc(t('Open'))}</button></div></div>`;
        return;
      }
      const n = selPics.length + selFolders.length;
      const stack = selPics.slice(0, 3).map((p, i) => `<span class="stk"${css(`--i:${i}`)}>${thumb(p)}</span>`).join('');
      pane.innerHTML = `<div class="pbody pnone">${back}<div class="stack">${stack}</div><h2>${esc(t('Selected: {n}', { n }))}</h2><p class="muted">${esc(bytes(selPics.reduce((a, p) => a + p.bytes + (p.document_bytes || 0), 0)))} · ${esc(t('Page views: {n}', { n: selPics.reduce((a, p) => a + p.page_views, 0) }))}</p><div class="actions col">${bulkButtons(true)}</div></div>`;
      paint(pane);
      return;
    }
    const p = selPics[0];
    const f = p.folder_id ? folder(p.folder_id) : null;
    const ro = offline() ? ` aria-disabled="true" title="${esc(t('Needs a connection'))}"` : '';
    const isLive = live(p);
    const file = p.editable ? `/library/document/${encodeURIComponent(p.id)}` : p.raw_url;
    pane.innerHTML = `<div class="pbody">${back}
      <div class="bigpic"><span class="picwrap">${isLive ? `<img src="${esc(p.thumb_url)}" alt="" decoding="async">` : `<span class="nothumb">${I('image', 32)}</span>`}</span></div>
      <h2 class="ptitle" title="${esc(p.title)}">${esc(p.title || t('Untitled'))} ${statusChip(p)}</h2>
      ${expSoon(p) ? `<div class="xnote"><span class="sc-chip warning">${I('clock', 12)}<span>${esc(t('Expires {date}', { date: shortDate(p.expires_at) }))}</span></span><p>${esc(t('Pro keeps links for as long as you subscribe.'))} <a href="/library/account#plan">${esc(t('See plans'))}</a></p></div>` : ''}
      ${isLive ? `<div class="linkbox"><span>${esc(p.url.replace(/^https?:\/\//, ''))}</span><button type="button" class="sc-btn quiet small" data-act="copy">${I('copy', 14)}<span>${esc(t('Copy link'))}</span></button></div>
      <div class="actions"><button type="button" class="sc-btn primary" data-act="openapp">${I('open', 14)}<span>${esc(t('Open in SkitchCraft'))}</span></button><a class="sc-btn secondary" href="${esc(p.url)}" target="_blank" rel="noopener">${I('globe', 14)}<span>${esc(t('Open the page'))}</span></a><a class="sc-btn quiet" href="${esc(file)}"${p.editable ? '' : ' download'}>${I('upd', 14)}<span>${esc(p.editable ? t('Download the editable file') : t('Download the picture'))}</span></a></div>` : ''}
      <dl class="facts-dl">
        <dt>${esc(t('Views'))}</dt><dd>${esc(t('Page views: {n}', { n: p.page_views }))}<br><span class="muted">${esc(t('File views: {n}', { n: p.raw_hits }))}</span></dd>
        <dt>${esc(t('Shared on'))}</dt><dd>${esc(fmtDate(p.created_at))}</dd>
        <dt>${esc(t('Last viewed'))}</dt><dd>${p.last_viewed_at ? esc(fmtDate(p.last_viewed_at)) : esc(t('Not viewed yet'))}</dd>
        <dt>${esc(t('Expiry'))}</dt><dd>${p.expires_at ? `<span class="${expSoon(p) ? 'xsoon' : ''}">${esc(fmtDate(p.expires_at))}</span><br><span class="muted">${esc(relDays(daysUntil(p.expires_at)))}</span>` : esc(t('No expiry'))}</dd>
        <dt>${esc(t('The SkitchCraft strip'))}</dt><dd>${esc(p.watermarked ? t('Under the picture') : t('No strip'))}</dd>
        <dt>${esc(t('Size'))}</dt><dd>${esc(bytes(p.bytes))} · ${dims(p)} · ${esc(String(p.format || '').toUpperCase())}</dd>
        <dt>${esc(t('Editable copy'))}</dt><dd>${p.editable ? `${esc(t('Kept, private to you'))} · ${esc(bytes(p.document_bytes))}${isLive ? `<br><button type="button" class="sc-btn quiet danger small fbtn" data-act="deletecopy"${ro}>${I('trash', 14)}<span>${esc(t('Delete the copy'))}</span></button>` : ''}` : esc(t('Not kept'))}</dd>
        <dt>${esc(t('Folder'))}</dt><dd><button type="button" class="sc-btn quiet small fbtn" data-act="movemenu" aria-haspopup="menu" aria-expanded="false"${ro}>${I('folder', 14)}<span>${esc(f ? ancestors(f.id).map((x) => x.name).join(' › ') : t('No folder'))}</span>${I('chev', 12)}</button></dd>
        <dt>${esc(t('Tags'))}</dt><dd class="tagsdd">${p.tags.map((n) => chipTag(n, true)).join('')}<button type="button" class="sc-chip addtag" data-act="tagmenu" aria-haspopup="menu" aria-expanded="false"${ro}>${I('plus', 12)}<span>${esc(t('Add tag'))}</span></button></dd>
        <dt>${esc(t('Permanent link'))}</dt><dd><a class="ltr" href="${esc(p.permanent_url)}">${esc(p.permanent_url.replace(/^https?:\/\//, ''))}</a></dd>
      </dl></div>`;
    paint(pane);
  }

  function bulkButtons(col) {
    const dis = offline() ? ` aria-disabled="true" title="${esc(t('Needs a connection'))}"` : '';
    const lvl = col ? 'secondary' : 'quiet';
    return `<button type="button" class="sc-btn ${lvl} small" data-act="movemenu" aria-haspopup="menu" aria-expanded="false"${dis}>${I('move', 14)}<span>${esc(t('Move to…'))}</span></button>
      <button type="button" class="sc-btn ${lvl} small" data-act="tagmenu" aria-haspopup="menu" aria-expanded="false"${dis}>${I('tag', 14)}<span>${esc(t('Tag…'))}</span></button>
      <button type="button" class="sc-btn ${lvl} small" data-act="copylinks">${I('copy', 14)}<span>${esc(t('Copy links'))}</span></button>
      <button type="button" class="sc-btn ${col ? 'danger' : 'quiet danger'} small" data-act="delete"${dis}>${I('trash', 14)}<span>${esc(t('Delete'))}</span></button>`;
  }
  function renderBulk() {
    const b = $('#lw-bulk');
    const n = S.sel.size;
    if (n < 2 || S.status !== 'ready') { b.hidden = true; b.innerHTML = ''; return; }
    b.hidden = false;
    b.innerHTML = `<span class="bcount">${esc(t('Selected: {n}', { n }))}</span><span class="bsep"></span>${bulkButtons(false)}<button type="button" class="sc-close" data-act="clearsel" aria-label="${esc(t('Clear selection'))}" title="${esc(t('Clear selection'))}">${I('x', 14)}</button>`;
    b.setAttribute('aria-label', t('Selection'));
  }
  function renderUndo() {
    const u = $('#lw-undo');
    if (!undo) { u.innerHTML = ''; u.classList.remove('on'); return; }
    u.classList.add('on');
    u.innerHTML = `<div class="undobar"><span>${esc(undo.msg)}</span><button type="button" class="sc-btn quiet small" data-act="undo">${esc(t('Undo'))}</button><i class="utime"${css(`animation-duration:${Math.max(0, undo.until - Date.now())}ms`)}></i></div>`;
    paint(u);
  }
  function renderStatus() {
    const st = $('#lw-status');
    if (S.status === 'loading') { st.innerHTML = `<span>${esc(t('Loading…'))}</span>`; return; }
    const R = rows();
    const u = usage();
    let left = esc(t('Pictures: {n}', { n: R.total }));
    if (R.more) left += ` · ${esc(t('Loaded: {n}, more as you scroll', { n: S.order.length - S.hidden.size }))}`;
    if (S.sel.size) left += ` · ${esc(t('Selected: {n}', { n: S.sel.size }))}`;
    const lvl = plan() === 'free' ? (u.ratio >= 1 ? 'full' : u.ratio >= 0.8 ? 'warn' : '') : '';
    const meter = t('{used} of {limit} used', { used: bytes(u.used), limit: bytes(u.lim) });
    st.innerHTML = `<span>${left}</span><span class="stmsg" id="lw-msg" aria-hidden="true"></span><a class="minimeter ${lvl}" href="/library/account"><span class="mbar" role="meter" aria-valuemin="0" aria-valuemax="${u.lim}" aria-valuenow="${Math.min(u.used, u.lim)}" aria-valuetext="${esc(meter)}" aria-label="${esc(t('Storage'))}"><i${css(`--v:${Math.min(100, u.ratio * 100)}%`)}></i></span><span>${esc(meter)}</span></a>`;
    paint(st);
  }
  function renderDialog() {
    const layer = $('#lw-dialog');
    if (!S.dialog) {
      layer.innerHTML = ''; layer.hidden = true;
      for (const el of $$('.lw-tools, #lw-body, .lw-status', $('#libwin'))) el.inert = false;
      return;
    }
    layer.hidden = false;
    layer.innerHTML = `<div class="scrim">${S.dialog.kind === 'tag' ? tagDialog() : folderDialog(S.dialog)}</div>`;
    for (const el of $$('.lw-tools, #lw-body, .lw-status', $('#libwin'))) el.inert = true;
    const first = $('input[type=text]', layer) || $('[data-act="dlgback"]', layer) || $('input[type=radio]:checked', layer) || $('button', layer);
    if (first) first.focus();
  }
  function drawer() {
    const w = $('#libwin');
    w.classList.toggle('drawer-open', S.drawer);
    $('#lw-drawerbtn').setAttribute('aria-expanded', String(S.drawer));
    $('#lw-side').inert = phone() && !S.drawer;
    if (S.drawer) { const f = $('#lw-side .srow'); if (f) f.focus(); }
  }
  function pagePane() {
    const w = $('#libwin');
    const on = S.pagePane && phone();
    w.classList.toggle('pagepane', on);
    renderPane();
    if (on) { const b = $('#lw-pane .pback'); if (b) b.focus(); }
  }
  function renderAll() {
    $('#libwin').classList.toggle('phone', phone());
    if (!phone()) { S.drawer = false; S.pagePane = false; }
    drawer(); $('#libwin').classList.toggle('pagepane', S.pagePane && phone());
    renderChips(); renderPath(); renderTools(); renderSide(); renderBanner(); renderItems(); renderPane(); renderBulk(); renderUndo(); renderStatus(); renderDialog();
  }
  const refresh = () => { renderSide(); renderPath(); renderTools(); renderBanner(); renderItems(); renderPane(); renderBulk(); renderStatus(); };

  // ---------- Dialogs ----------
  function folderDialog(d) {
    const f = folder(d.id);
    if (!f) return '';
    const parent = f.parent_id && folder(f.parent_id) ? folder(f.parent_id).name : t('All pictures');
    const all = descendantIds(f.id);
    const nPics = all.reduce((n, id) => n + (S.folders.find((x) => x.id === id)?.count ?? 0), 0);
    if (d.step === 'confirm') {
      return `<div class="sheet w-440" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" aria-describedby="dlg-d">
        <div class="sheet-head"><h2 id="dlg-t">${esc(t('Delete the pictures of “{name}” for good?', { name: f.name }))}</h2></div>
        <div class="sheet-body" id="dlg-d"><div class="sc-banner danger">${I('alert')}<div class="grow"><p>${esc(t('Their links stop working at once. People who open them see that the picture is gone.'))}</p><p>${esc(t('Editable copies are deleted too. This cannot be undone.'))}</p></div></div>
          <p class="muted">${esc(t('Pictures: {n}', { n: nPics }))} · ${esc(t('The folder “{name}” and the folders inside it are deleted as well.', { name: f.name }))}</p></div>
        <div class="sheet-foot"><span class="grow"></span><button type="button" class="sc-btn quiet" data-act="dlgback">${esc(t('Go back'))}</button><button type="button" class="sc-btn danger-fill" data-act="dlgdeleteall">${I('trash', 14)}<span>${esc(t('Delete folder and pictures'))}</span></button></div></div>`;
    }
    const withPics = d.choice === 'all';
    return `<div class="sheet w-440" role="dialog" aria-modal="true" aria-labelledby="dlg-t">
      <div class="sheet-head"><h2 id="dlg-t">${esc(t('Delete the folder “{name}”?', { name: f.name }))}</h2><button type="button" class="sc-close" data-act="dlgcancel" aria-label="${esc(t('Close'))}">${I('x')}</button></div>
      <div class="sheet-body"><p class="muted cap">${esc(t('Pictures: {n}', { n: f.count ?? 0 }))} · ${esc(t('Folders: {n}', { n: kids(f.id).length }))}</p>
        <div class="choices" role="radiogroup" aria-labelledby="dlg-t">
          <label class="choice${withPics ? '' : ' on'}"><input type="radio" name="dlgc" value="move"${withPics ? '' : ' checked'} data-act="dlgchoice"><span><b>${esc(t('Move what it holds to “{folder}”', { folder: parent }))}</b><span>${esc(t('No picture is deleted and no link changes. This is the usual choice.'))}</span></span></label>
          <label class="choice danger${withPics ? ' on' : ''}"><input type="radio" name="dlgc" value="all"${withPics ? ' checked' : ''} data-act="dlgchoice"><span><b>${esc(t('Delete the folder and its pictures'))}</b><span>${esc(t('Its pictures and their links are deleted for good.'))}</span></span></label>
        </div></div>
      <div class="sheet-foot"><span class="grow"></span><button type="button" class="sc-btn quiet" data-act="dlgcancel">${esc(t('Cancel'))}</button>${withPics ? `<button type="button" class="sc-btn danger" data-act="dlgnext">${esc(t('Delete folder and pictures…'))}</button>` : `<button type="button" class="sc-btn primary" data-act="dlgmove">${esc(t('Delete folder'))}</button>`}</div></div>`;
  }
  function tagDialog() {
    return `<form class="sheet w-440" role="dialog" aria-modal="true" aria-labelledby="dlg-t" data-form="newtag">
      <div class="sheet-head"><h2 id="dlg-t">${esc(t('New tag'))}</h2><button type="button" class="sc-close" data-act="dlgcancel" aria-label="${esc(t('Close'))}">${I('x')}</button></div>
      <div class="sheet-body"><label class="sc-field"><span>${esc(t('Tag name'))}</span><input class="sc-input" type="text" name="tag" required maxlength="${L.tag_name_length || 40}" autocomplete="off"></label></div>
      <div class="sheet-foot"><span class="grow"></span><button type="button" class="sc-btn quiet" data-act="dlgcancel">${esc(t('Cancel'))}</button><button type="submit" class="sc-btn primary">${esc(t('Add tag'))}</button></div></form>`;
  }

  // ---------- Menus ----------
  function menuHtml(items, sub) {
    return `<div class="menu${sub ? ' sub' : ''}" role="menu">` + items.map((it) => {
      if (it === '-') return '<div class="menu-sep" role="separator"></div>';
      if (it.head) return `<div class="menu-title" role="presentation">${esc(it.head)}</div>`;
      const i = menuActs.push(it) - 1;
      const role = it.check != null ? (it.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem';
      const checked = it.check != null ? ` aria-checked="${it.check}"` : '';
      const dis = it.disabled ? ' aria-disabled="true"' : '';
      const ic = it.check != null ? `<span class="mcheck">${it.check === true ? I('check', 14) : it.check === 'mixed' ? '<b>–</b>' : ''}</span>` : it.icon ? I(it.icon) : it.dot ? `<i class="gdot"${css(`--c:${color(it.dot)}`)}></i>` : '<span class="mcheck"></span>';
      const right = it.sub ? `<span class="msub">${I('chevs', 12)}</span>` : it.kbd ? `<kbd>${esc(it.kbd)}</kbd>` : it.why ? `<span class="why">${esc(it.why)}</span>` : '';
      const inner = `<button type="button" class="menu-item${it.danger ? ' danger' : ''}" role="${role}" data-mi="${i}"${checked}${dis}${it.sub ? ' aria-haspopup="menu" aria-expanded="false"' : ''} tabindex="-1"${it.indent ? css(`padding-inline-start:${10 + it.indent * 14}px`) : ''}>${ic}<span class="mlabel">${esc(it.label)}</span>${right}</button>`;
      return it.sub ? `<div class="has-sub" role="none">${inner}${menuHtml(it.sub, true)}</div>` : inner;
    }).join('') + '</div>';
  }
  function openMenu(items, at, opts = {}) {
    closeMenu();
    menuActs = [];
    menuReturn = document.activeElement;
    const layer = $('#lw-menus');
    layer.innerHTML = menuHtml(items);
    paint(layer);
    const m = layer.firstElementChild;
    if (opts.label) m.setAttribute('aria-label', opts.label);
    const wr = $('#libwin').getBoundingClientRect();
    let x, y;
    if (at.getBoundingClientRect) {
      const r = at.getBoundingClientRect();
      y = r.bottom - wr.top + 4;
      x = rtl() ? r.right - wr.left - m.offsetWidth : r.left - wr.left;
      if (at.hasAttribute('aria-expanded')) { at.setAttribute('aria-expanded', 'true'); m._btn = at; }
    } else { x = at.x - wr.left - (rtl() ? m.offsetWidth : 0); y = at.y - wr.top; }
    x = Math.max(6, Math.min(x, wr.width - m.offsetWidth - 6));
    y = Math.max(6, Math.min(y, wr.height - m.offsetHeight - 6));
    m.style.left = `${x}px`; m.style.top = `${y}px`;
    for (const sm of $$('.menu.sub', m)) if ((rtl() && x < sm.offsetWidth + 20) || (!rtl() && x + m.offsetWidth + 220 > wr.width)) sm.classList.add('flip');
    const first = $('.menu-item:not([aria-disabled="true"])', m);
    if (first) first.focus();
  }
  function closeMenu() {
    const layer = $('#lw-menus');
    if (!layer.firstElementChild) return;
    const m = layer.firstElementChild;
    if (m._btn) m._btn.setAttribute('aria-expanded', 'false');
    layer.innerHTML = '';
    if (menuReturn && document.contains(menuReturn)) menuReturn.focus({ preventScroll: true });
    menuReturn = null;
  }
  function folderTreeItems(onPick, opts) {
    const out = [{ label: t('No folder'), icon: 'image', check: opts.current === null, radio: true, act: () => onPick(null) }];
    const walk = (parent, lvl) => {
      for (const f of kids(parent)) {
        out.push({ label: f.name, icon: 'folder', indent: lvl, check: opts.current === f.id, radio: true, disabled: Boolean(opts.exclude?.includes(f.id)), act: () => onPick(f.id) });
        walk(f.id, lvl + 1);
      }
    };
    walk(null, 0);
    return out;
  }
  const selectedPics = () => [...S.sel].map(pic).filter((p) => p && !S.hidden.has(p.id));
  function tagItems(ps) {
    const items = S.tags.map((x) => {
      const n = ps.filter((p) => p.tags.includes(x.name)).length;
      return { label: x.name, dot: x.color, check: n === 0 ? false : n === ps.length ? true : 'mixed', act: () => toggleTag(ps, x.name) };
    });
    if (items.length) items.push('-');
    items.push({ label: t('New tag…'), icon: 'plus', act: () => { S.dialog = { kind: 'tag', ps }; renderDialog(); } });
    return items;
  }
  const ro = (it) => (offline() ? Object.assign(it, { disabled: true, why: t('Needs a connection') }) : it);
  function picMenu(p) {
    const ps = S.sel.has(p.id) ? selectedPics() : [p];
    const one = ps.length === 1;
    const items = [];
    if (one && live(p)) {
      items.push({ label: t('Open in SkitchCraft'), icon: 'open', kbd: '↩', act: () => openApp(p) });
      items.push({ label: t('Open the page'), icon: 'globe', act: () => window.open(p.url, '_blank', 'noopener') });
      items.push('-');
      items.push({ label: t('Copy link'), icon: 'link', act: () => copyLinks(ps) });
      items.push({ label: t('Copy image link'), icon: 'image', act: () => copyText(p.raw_url, t('Link copied')) });
      items.push('-');
      items.push(ro({ label: t('Rename'), icon: 'pencil', kbd: 'F2', act: () => startRename(p.id) }));
    } else if (!one) {
      items.push({ head: t('Selected: {n}', { n: ps.length }) });
      items.push({ label: t('Copy links'), icon: 'copy', act: () => copyLinks(ps) });
      items.push('-');
    }
    items.push(ro({ label: t('Move to'), icon: 'move', sub: folderTreeItems((fid) => movePics(ps, fid), { current: one ? p.folder_id ?? null : undefined }) }));
    items.push(ro({ label: t('Tags'), icon: 'tag', sub: tagItems(ps) }));
    items.push('-');
    items.push(ro({ label: one ? t('Delete') : t('Delete the selected pictures'), icon: 'trash', kbd: '⌫', danger: true, act: () => deletePics(ps) }));
    return items;
  }
  function folderMenu(fid) {
    const f = folder(fid);
    return [
      { label: t('Open'), icon: 'folder', kbd: '↩', act: () => go({ type: 'folder', id: fid }) },
      ro({ label: t('New folder inside'), icon: 'folderplus', act: () => newFolder(fid) }),
      '-',
      ro({ label: t('Rename'), icon: 'pencil', kbd: 'F2', act: () => startFolderRename(fid) }),
      ro({ label: t('Move to'), icon: 'move', sub: folderTreeItems((to) => moveFolder(fid, to), { current: f.parent_id ?? null, exclude: descendantIds(fid) }) }),
      '-',
      ro({ label: t('Delete folder…'), icon: 'trash', danger: true, act: () => { S.dialog = { id: fid, choice: 'move' }; renderDialog(); } }),
    ];
  }
  function arrangeMenu() {
    const a = [['none', 'None'], ['folder', 'Folder'], ['tag', 'Tag'], ['month', 'Month'], ['kind', 'Kind']];
    const s = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['title', 'By title'], ['views', 'Most viewed'], ['size', 'Largest'], ['expiry', 'Expires soonest']];
    return [{ head: t('Arrange by') }, ...a.map(([k, l]) => ({ label: t(l), check: S.arrange === k, radio: true, act: () => { S.arrange = k; store.set('arrange', k); refresh(); } })),
      '-', { head: t('Sort by') }, ...s.map(([k, l]) => ({ label: t(l), check: S.sort === k, radio: true, act: () => setSort(k) }))];
  }
  function columnsMenu() {
    return [{ head: t('Columns') }, ...COL_KEYS.map((k) => ({
      label: t(COLS[k].label), check: S.cols.includes(k), disabled: k === 'title', keep: true,
      act: () => {
        if (S.cols.includes(k)) S.cols = S.cols.filter((c) => c !== k);
        else { S.cols.push(k); S.cols.sort((a, b) => COL_KEYS.indexOf(a) - COL_KEYS.indexOf(b)); }
        store.set('cols', S.cols);
        renderItems();
      },
    }))];
  }

  // ---------- Actions ----------
  function say(msg) {
    const live = $('#lw-live');
    live.textContent = '';
    setTimeout(() => { live.textContent = msg; }, 30);
    const m = $('#lw-msg');
    if (m) { m.textContent = msg; m.classList.add('on'); clearTimeout(say.timer); say.timer = setTimeout(() => m.classList.remove('on'), 2600); }
  }
  function go(sc) {
    if (S.renaming) commitRename();
    S.scope = sc; S.sel.clear(); S.focus = null; S.anchor = null; S.banner = S.banner?.type === 'noapp' ? null : S.banner; S.flash = '';
    if (S.drawer) { S.drawer = false; drawer(); }
    S.pagePane = false; $('#libwin').classList.remove('pagepane');
    if (sc.type === 'folder') for (const f of ancestors(sc.id).slice(0, -1)) S.expanded.add(f.id);
    store.set('expanded', [...S.expanded]);
    load();
  }
  function setSort(k) { S.sort = k; load(); }
  function openItem(id) {
    if (id.startsWith('F:')) { go({ type: 'folder', id: id.slice(2) }); return; }
    const p = pic(id);
    if (live(p)) openApp(p);
  }
  /**
   * Follows the picture's skitchcraft:// link (from the service: open_url). The app comes to the front, so the page
   * loses its focus or is hidden; when nothing of that happens within a moment, the way out shows (§3.6).
   */
  function openApp(p) {
    if (!live(p) || !p.open_url) return;
    say(t('Opening “{title}” in SkitchCraft…', { title: p.title || t('Untitled') }));
    clearTimeout(openApp.timer);
    let answered = false;
    const seen = () => { answered = true; };
    window.addEventListener('blur', seen, { once: true });
    document.addEventListener('visibilitychange', seen, { once: true });
    if (S.banner?.type === 'noapp') { S.banner = null; renderBanner(); }
    const a = document.createElement('a');
    a.href = p.open_url;
    a.rel = 'noopener';
    a.click();
    openApp.timer = setTimeout(() => {
      window.removeEventListener('blur', seen);
      document.removeEventListener('visibilitychange', seen);
      if (answered || document.hidden) return;
      S.banner = { type: 'noapp', p };
      renderBanner();
      if (S.pagePane && phone()) { S.pagePane = false; pagePane(); }
    }, 2000);
  }
  async function copyText(text, msg) {
    try {
      await navigator.clipboard.writeText(text);
      say(msg);
    } catch {
      say(t('The link could not be copied.'));
    }
  }
  function copyLinks(ps) {
    const urls = ps.filter(live).map((p) => p.url);
    if (!urls.length) return;
    copyText(urls.join('\n'), urls.length > 1 ? t('Links copied: {n}', { n: urls.length }) : t('Link copied'));
  }

  /** One change for many pictures, split by the configuration's batch size: the ids done and the ids not done. */
  async function batch(ids, change) {
    const ok = [], failed = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const chunk = ids.slice(i, i + BATCH);
      try {
        const answer = await call('POST', '/library/api/pictures/batch', { ids: chunk, change });
        for (const r of answer.results) (r.ok ? ok : failed).push(r.id);
      } catch {
        failed.push(...chunk);
      }
    }
    return { ok, failed };
  }
  function partial(title, failed, retry) {
    S.banner = failed.length ? { type: 'partial', title, failed, retry } : { type: 'done', title };
    renderBanner();
    say(title);
  }
  async function movePics(ps, fid) {
    if (offline()) { say(t('Needs a connection')); return; }
    const ids = ps.map((p) => p.id);
    const name = fid ? folder(fid)?.name ?? '' : t('No folder');
    const { ok, failed } = await batch(ids, { folder_id: fid });
    for (const id of ok) { const p = pic(id); if (p) p.folder_id = fid; }
    // In a folder, what moved out leaves the list.
    if (S.scope.type === 'folder') for (const id of ok) if (fid !== S.scope.id) { S.order = S.order.filter((x) => x !== id); S.sel.delete(id); S.total--; }
    if (!ok.length && failed.length) S.banner = { type: 'failed', title: t('Nothing could be moved to {folder}.', { folder: name }) };
    else partial(t('Moved to {folder}: {n}', { folder: name, n: ok.length }), failed, () => movePics(failed.map(pic).filter(Boolean), fid));
    refresh();
    reloadMeta();
  }
  async function moveFolder(fid, to) {
    if (offline()) { say(t('Needs a connection')); return; }
    try {
      await call('PATCH', `/library/api/folders/${encodeURIComponent(fid)}`, { parent_id: to });
      if (to) S.expanded.add(to);
      say(t('Folder moved'));
    } catch (error) {
      S.banner = { type: 'failed', title: error.code === 'folder_depth' ? t('Folders cannot be nested that deep.') : t('The folder could not be moved.') };
    }
    await reloadMeta();
    refresh();
  }
  /** Adds a tag to the pictures, or removes it when they all have it (`mode`: 'add' only adds). */
  async function toggleTag(ps, name, mode) {
    if (offline()) { say(t('Needs a connection')); return; }
    const all = mode !== 'add' && ps.every((p) => p.tags.includes(name));
    // A picture's tags are sent whole: the pictures that end with the same tags go in one batch.
    const groups = new Map();
    for (const p of ps) {
      const next = all ? p.tags.filter((x) => x !== name) : p.tags.includes(name) ? p.tags : [...p.tags, name];
      if (next.length > (L.tags_per_picture || 20)) continue;
      const k = JSON.stringify(next);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(p.id);
    }
    const failed = [];
    for (const [k, ids] of groups) {
      const r = await batch(ids, { tags: JSON.parse(k) });
      for (const id of r.ok) { const p = pic(id); if (p) p.tags = JSON.parse(k); }
      failed.push(...r.failed);
    }
    if (failed.length) partial(all ? t('Tag {name} removed', { name }) : t('Tag {name} added', { name }), failed, () => toggleTag(failed.map(pic).filter(Boolean), name, all ? undefined : 'add'));
    else say(all ? t('Tag {name} removed', { name }) : t('Tag {name} added', { name }));
    refresh();
    reloadMeta();
  }
  async function untag(p, name) {
    if (offline()) { say(t('Needs a connection')); return; }
    const r = await batch([p.id], { tags: p.tags.filter((x) => x !== name) });
    if (r.ok.length) { p.tags = p.tags.filter((x) => x !== name); say(t('Tag {name} removed', { name })); } else S.banner = { type: 'failed', title: t('The tag could not be removed.') };
    refresh();
    reloadMeta();
  }
  /** A change that waits five seconds with Undo before it goes to the service (cloud.md §4.11). */
  function startUndo(msg, commit, restore) {
    if (undo) { clearTimeout(undo.timer); undo.commit(); }
    undo = { msg, commit, restore, until: Date.now() + 5000 };
    undo.timer = setTimeout(() => { const u = undo; undo = null; renderUndo(); u.commit(); }, 5000);
    renderUndo();
  }
  // Leaving the page does the waiting change at once.
  window.addEventListener('pagehide', () => { if (undo) { clearTimeout(undo.timer); undo.commit(true); undo = null; } });

  function deletePics(ps) {
    if (offline()) { say(t('Needs a connection')); return; }
    const folders = [...S.sel].filter((id) => id.startsWith('F:'));
    if (!ps.length && folders.length) { S.dialog = { id: folders[0].slice(2), choice: 'move' }; renderDialog(); return; }
    if (!ps.length) return;
    const list = itemRows().map((r) => r.id);
    const gone = new Set(ps.map((p) => p.id));
    const last = list.indexOf(ps[ps.length - 1].id);
    const next = list.slice(last + 1).find((id) => !gone.has(id)) || list.slice(0, last).reverse().find((id) => !gone.has(id));
    for (const id of gone) S.hidden.add(id);
    S.sel.clear(); S.focus = next || null; S.anchor = S.focus; if (S.focus) S.sel.add(S.focus);
    const ids = [...gone];
    const msg = ids.length > 1 ? t('Pictures deleted: {n}', { n: ids.length }) : t('“{title}” deleted.', { title: ps[0].title || t('Untitled') });
    startUndo(msg, async (leaving) => {
      if (leaving) {
        // The page is closing: one request per batch that outlives the page.
        for (let i = 0; i < ids.length; i += BATCH) fetch('/library/api/pictures/batch', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i, i + BATCH), change: { delete: true } }) });
        return;
      }
      const { ok, failed } = await batch(ids, { delete: true });
      for (const id of ok) { S.pics.delete(id); S.order = S.order.filter((x) => x !== id); S.hidden.delete(id); S.total--; }
      for (const id of failed) S.hidden.delete(id);
      if (failed.length) partial(t('Deleted: {n}', { n: ok.length }), failed, () => deletePics(failed.map(pic).filter(Boolean)));
      refresh();
      reloadMeta();
    }, () => { for (const id of ids) S.hidden.delete(id); });
    say(msg);
    refresh();
    $('#lw-items').focus({ preventScroll: true });
  }
  async function deleteCopy(p) {
    if (offline() || !p?.editable) return;
    if (!window.confirm(t('Delete the editable copy of “{title}”? The picture and its link stay.', { title: p.title || t('Untitled') }))) return;
    try {
      await call('DELETE', `/library/api/pictures/${encodeURIComponent(p.id)}/document`);
      p.editable = false; p.document_bytes = 0;
      say(t('Editable copy deleted.'));
    } catch {
      S.banner = { type: 'failed', title: t('The editable copy could not be deleted.') };
    }
    refresh();
    reloadMeta();
  }
  function startRename(id) {
    if (offline()) { say(t('Needs a connection')); return; }
    if (id.startsWith('F:')) { startFolderRename(id.slice(2)); return; }
    if (!live(pic(id))) return;
    S.renaming = id; renderItems();
  }
  async function commitRename(cancel) {
    const inp = $('input[data-rename]');
    const id = S.renaming;
    S.renaming = null;
    const value = inp && !cancel ? inp.value.trim() : '';
    if (id && value) {
      if (id.startsWith('F:')) await renameFolder(id.slice(2), value);
      else {
        const p = pic(id);
        if (p && value !== p.title) {
          const before = p.title;
          p.title = value;
          renderItems();
          try {
            Object.assign(p, await call('PATCH', `/library/api/pictures/${encodeURIComponent(id)}`, { title: value }));
            say(t('Title saved.'));
          } catch {
            p.title = before;
            S.banner = { type: 'failed', title: t('The title could not be saved.') };
          }
        }
      }
    }
    refresh();
    $('#lw-items').focus({ preventScroll: true });
  }
  async function renameFolder(fid, name) {
    const f = folder(fid);
    if (!f || name === f.name) return;
    const before = f.name;
    f.name = name;
    try {
      await call('PATCH', `/library/api/folders/${encodeURIComponent(fid)}`, { name });
    } catch {
      f.name = before;
      S.banner = { type: 'failed', title: t('The folder could not be renamed.') };
    }
  }
  function startFolderRename(fid) {
    if (offline()) { say(t('Needs a connection')); return; }
    S.renamingFolder = fid;
    for (const f of ancestors(fid).slice(0, -1)) S.expanded.add(f.id);
    if (phone() && !S.drawer) { S.drawer = true; drawer(); }
    renderSide();
    const i = $('input[data-rename-folder]');
    if (i) { i.focus(); i.select(); }
  }
  async function commitFolderRename(cancel) {
    const inp = $('input[data-rename-folder]');
    const fid = S.renamingFolder;
    S.renamingFolder = null;
    if (inp && !cancel && inp.value.trim()) await renameFolder(fid, inp.value.trim());
    refresh();
    const ti = document.getElementById(`tf-${fid}`);
    if (ti) ti.focus();
  }
  async function newFolder(parent) {
    if (offline()) { say(t('Needs a connection')); return; }
    try {
      const f = await call('POST', '/library/api/folders', { name: t('New folder'), parent_id: parent || null });
      S.folders.push(f);
      if (parent) S.expanded.add(parent);
      refresh();
      startFolderRename(f.id);
    } catch (error) {
      S.banner = { type: 'failed', title: error.code === 'too_many_folders' ? t('You have as many folders as you can.') : error.code === 'folder_depth' ? t('Folders cannot be nested that deep.') : t('The folder could not be made.') };
      renderBanner();
    }
  }
  async function folderDelete(withPics) {
    const fid = S.dialog.id;
    const f = folder(fid);
    S.dialog = null; renderDialog();
    if (!f) return;
    const sub = descendantIds(fid);
    const leave = () => { if (S.scope.type === 'folder' && sub.includes(S.scope.id)) go(f.parent_id ? { type: 'folder', id: f.parent_id } : { type: 'all' }); };
    if (withPics) {
      try {
        await call('DELETE', `/library/api/folders/${encodeURIComponent(fid)}?with_pictures=1`);
        say(t('Folder and pictures deleted'));
      } catch {
        S.banner = { type: 'failed', title: t('The folder could not be deleted.') };
      }
      await reloadMeta();
      leave();
      load({ quiet: true });
      return;
    }
    for (const id of [fid]) S.hiddenFolders.add(id);
    S.sel.clear();
    leave();
    startUndo(t('Folder “{name}” deleted. What it held moved up.', { name: f.name }), async (leaving) => {
      if (leaving) { fetch(`/library/api/folders/${encodeURIComponent(fid)}`, { method: 'DELETE', keepalive: true, credentials: 'same-origin' }); return; }
      try {
        await call('DELETE', `/library/api/folders/${encodeURIComponent(fid)}`);
      } catch {
        S.banner = { type: 'failed', title: t('The folder could not be deleted.') };
      }
      S.hiddenFolders.delete(fid);
      await reloadMeta();
      load({ quiet: true });
    }, () => { S.hiddenFolders.delete(fid); refresh(); });
    refresh();
  }
  function selectOnly(id) { S.sel.clear(); S.sel.add(id); S.anchor = id; S.focus = id; }
  function selectRange(id) {
    const ids = itemRows().map((r) => r.id);
    const a = ids.indexOf(S.anchor), b = ids.indexOf(id);
    if (a < 0) { selectOnly(id); return; }
    S.sel.clear();
    for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) S.sel.add(x);
    S.focus = id;
  }
  function afterSelect() {
    renderItems(); renderPane(); renderBulk(); renderStatus();
    scrollToFocus(false);
  }
  function scrollToFocus(center) {
    const el = S.focus && document.getElementById(domId(S.focus));
    const sc = $('#lw-scroll');
    if (!el || !sc) return;
    const head = view() === 'details' ? 34 : 0;
    const r = el.getBoundingClientRect(), b = sc.getBoundingClientRect();
    if (center) sc.scrollTop += r.top - b.top - b.height / 2 + r.height / 2;
    else if (r.top < b.top + head) sc.scrollTop -= b.top + head - r.top;
    else if (r.bottom > b.bottom) sc.scrollTop += r.bottom - b.bottom;
  }

  // ---------- Building the explorer ----------
  const win = $('#libwin');
  win.innerHTML = `<div class="lw-tools" id="lw-tools" role="toolbar" aria-label="${esc(t('Library'))}">
      <button type="button" class="sc-btn quiet small icon drawerbtn" id="lw-drawerbtn" data-act="drawer" aria-controls="lw-side" aria-expanded="false">${I('folder')}</button>
      <nav id="lw-path" aria-label="${esc(t('Path'))}"></nav>
      <div class="lw-tgrp">
        <div id="lw-view" role="radiogroup" aria-label="${esc(t('View'))}"></div>
        <span id="lw-arrange"></span>
        <span id="lw-extra"></span>
        <label class="lw-search">${I('search', 14)}<input id="lw-q" type="search" autocomplete="off" placeholder="${esc(t('Search titles and tags'))}" aria-label="${esc(t('Search'))}"></label>
        <button type="button" id="lw-panebtn">${I('pane')}</button>
      </div>
    </div>
    <div id="lw-body">
      <nav class="lw-side" id="lw-side"></nav>
      <section class="lw-main" aria-label="${esc(t('Pictures'))}" id="lib-main" tabindex="-1">
        <div id="lw-banner" hidden></div>
        <div id="lw-scroll"><div id="lw-items" tabindex="0"></div></div>
        <div id="lw-undo" role="status" aria-live="polite"></div>
        <div id="lw-bulk" role="toolbar" hidden></div>
      </section>
      <aside class="lw-pane" id="lw-pane"></aside>
    </div>
    <div class="lw-status" id="lw-status"></div>
    <div id="lw-live" class="vh" aria-live="polite"></div>
    <div id="lw-menus"></div>
    <div id="lw-dialog" hidden></div>`;
  $('#lib-static').remove();
  win.hidden = false;
  root.classList.add('lib-js');
  $('#lw-q').value = S.q;
  const items = $('#lw-items');

  // ---------- Events ----------
  win.addEventListener('click', (e) => {
    const mi = e.target.closest('.menu-item');
    if (mi) {
      const it = menuActs[+mi.dataset.mi];
      if (!it || it.disabled) return;
      if (it.sub) { const h = mi.parentElement; h.classList.toggle('open'); mi.setAttribute('aria-expanded', String(h.classList.contains('open'))); return; }
      if (it.keep) { it.act(); it.check = !it.check; mi.setAttribute('aria-checked', String(it.check)); $('.mcheck', mi).innerHTML = it.check ? I('check', 14) : ''; return; }
      closeMenu(); it.act(); return;
    }
    if (!e.target.closest('.menu')) closeMenu();
    if (e.target.closest('#lw-items [data-id]') && !e.target.closest('[data-act]')) return;
    const g = e.target.closest('[data-go]');
    if (g && !e.target.closest('[data-act="toggle"]')) { go(JSON.parse(g.dataset.go)); return; }
    const ti = e.target.closest('[role="treeitem"]');
    if (ti && !e.target.closest('input')) {
      e.stopPropagation();
      const fid = ti.dataset.fid;
      if (e.target.closest('[data-act="toggle"]')) {
        if (S.expanded.has(fid)) S.expanded.delete(fid); else S.expanded.add(fid);
        store.set('expanded', [...S.expanded]);
        renderSide(); document.getElementById(`tf-${fid}`)?.focus(); return;
      }
      go({ type: 'folder', id: fid }); return;
    }
    const v = e.target.closest('[data-view]');
    if (v) { S.views[viewKey()] = v.dataset.view; store.set('views', S.views); refresh(); $(`[data-view="${v.dataset.view}"]`)?.focus(); return; }
    const so = e.target.closest('[data-sort]');
    if (so) {
      const k = so.dataset.sort;
      setSort(k === 'shared' ? (S.sort === 'newest' ? 'oldest' : 'newest') : COLS[k].sort[0]);
      return;
    }
    const a = e.target.closest('[data-act]');
    if (a) {
      if (a.getAttribute('aria-disabled') === 'true') { say(t('Needs a connection')); return; }
      act(a.dataset.act, a, e);
    }
  });

  function act(k, a, e) {
    const ps = selectedPics();
    switch (k) {
      case 'arrange': openMenu(arrangeMenu(), a, { label: t('Arrange by') }); break;
      case 'columns': openMenu(columnsMenu(), a, { label: t('Columns') }); break;
      case 'pathmore': openMenu($('#lw-path')._more.map((x) => ({ label: x.label, icon: 'folder', act: () => go(x.sc) })), a); break;
      case 'movemenu': openMenu(folderTreeItems((fid) => movePics(ps, fid), { current: ps.length === 1 ? ps[0].folder_id ?? null : undefined }), a, { label: t('Move to') }); break;
      case 'tagmenu': openMenu(tagItems(ps), a, { label: t('Tags') }); break;
      case 'untag': if (ps[0]) untag(ps[0], a.dataset.tag); break;
      case 'copy': case 'copylinks': copyLinks(ps); break;
      case 'delete': deletePics(ps); break;
      case 'deletecopy': deleteCopy(ps[0]); break;
      case 'clearsel': S.sel.clear(); afterSelect(); break;
      case 'undo': if (undo) { clearTimeout(undo.timer); undo.restore(); undo = null; renderUndo(); refresh(); say(t('Restored')); items.focus(); } break;
      case 'openapp': {
        const row = a.closest('[data-id]');
        if (row && pic(row.dataset.id)) { selectOnly(row.dataset.id); afterSelect(); openApp(pic(row.dataset.id)); } else openApp(ps[0]);
        break;
      }
      case 'paneback': S.pagePane = false; pagePane(); document.getElementById(domId(S.focus || ''))?.scrollIntoView({ block: 'nearest' }); items.focus(); break;
      case 'drawer': S.drawer = !S.drawer; drawer(); break;
      case 'openfolder': go({ type: 'folder', id: a.dataset.id }); break;
      case 'newfolder': newFolder(S.scope.type === 'folder' ? S.scope.id : null); break;
      case 'freeup': S.views['all:'] = 'details'; S.sort = 'size'; go({ type: 'all' }); say(t('Largest pictures first')); break;
      case 'retry': S.banner = null; if (!navigator.onLine) { say(t('Needs a connection')); break; } S.offline = false; load(); reloadMeta(); break;
      case 'retrypartial': { const r = S.banner?.retry; S.banner = null; renderBanner(); r?.(); break; }
      case 'showfailed': {
        const ids = (S.banner?.failed ?? []).filter((id) => pic(id));
        if (!ids.length) break;
        S.sel = new Set(ids); S.focus = ids[0]; S.anchor = ids[0]; afterSelect(); scrollToFocus(true); break;
      }
      case 'closebanner': S.banner = null; renderBanner(); break;
      case 'closeflash': S.flash = ''; renderBanner(); break;
      case 'closeexp': S.expiryNoteClosed = true; sessionStorage.setItem('sc-lib-expiry-note', '1'); renderBanner(); break;
      case 'clearfilters': S.q = ''; $('#lw-q').value = ''; go({ type: 'all' }); break;
      case 'dlgcancel': S.dialog = null; renderDialog(); items.focus(); break;
      case 'dlgnext': S.dialog.step = 'confirm'; renderDialog(); break;
      case 'dlgback': S.dialog.step = null; renderDialog(); break;
      case 'dlgmove': folderDelete(false); break;
      case 'dlgdeleteall': folderDelete(true); break;
      default: break;
    }
    void e;
  }

  // Selection with the mouse (and touch, through the same events).
  items.addEventListener('mousedown', (e) => {
    if (e.target.closest('input')) return;
    const el = e.target.closest('[data-id]');
    if (el && e.target.closest('[data-act]')) return;
    if (!el) { if (e.button === 0 && !e.target.closest('.dt-head')) startMarquee(e); return; }
    const id = el.dataset.id;
    if (e.button === 2) { if (!S.sel.has(id)) selectOnly(id); afterSelect(); return; }
    if (e.shiftKey) selectRange(id);
    else if (e.metaKey || e.ctrlKey) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); S.anchor = id; S.focus = id; }
    else if (!S.sel.has(id) || S.sel.size === 1) selectOnly(id);
    else { S.focus = id; S.clickOnly = id; }
    afterSelect();
    setTimeout(() => items.focus({ preventScroll: true }), 0);
  });
  items.addEventListener('mouseup', (e) => {
    const el = e.target.closest('[data-id]');
    if (el && !e.target.closest('[data-act]') && phone() && pic(el.dataset.id) && !e.shiftKey && !e.metaKey && !e.ctrlKey) { S.pagePane = true; setTimeout(pagePane, 0); }
    if (S.clickOnly && el && el.dataset.id === S.clickOnly && !S.dragging) { selectOnly(S.clickOnly); afterSelect(); }
    S.clickOnly = null;
  });
  items.addEventListener('dblclick', (e) => { const el = e.target.closest('[data-id]'); if (el && !e.target.closest('input, [data-act]')) openItem(el.dataset.id); });
  win.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('#lw-items [data-id]');
    const ti = e.target.closest('[role="treeitem"]');
    if (!el && !ti) return;
    e.preventDefault();
    if (ti && !el) { const f = folder(ti.dataset.fid); if (f) openMenu(folderMenu(f.id), { x: e.clientX, y: e.clientY }, { label: f.name }); return; }
    const id = el.dataset.id;
    if (id.startsWith('F:')) openMenu(folderMenu(id.slice(2)), { x: e.clientX, y: e.clientY });
    else if (pic(id)) openMenu(picMenu(pic(id)), { x: e.clientX, y: e.clientY });
  });

  // The keyboard in the content (listbox or grid; aria-activedescendant follows the focus).
  items.addEventListener('keydown', (e) => {
    if (e.target.matches('input[data-rename]')) {
      if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
      if (e.key === 'Escape') { e.preventDefault(); commitRename(true); }
      e.stopPropagation(); return;
    }
    const ids = itemRows().map((r) => r.id);
    if (!ids.length) return;
    const i = ids.indexOf(S.focus);
    const mod = e.metaKey || e.ctrlKey;
    const v = view();
    let step = 0, cols = 1;
    if (v === 'preview') {
      const tiles = $$('.tile[data-id]', items);
      const top = tiles[0] ? tiles[0].offsetTop : 0;
      cols = Math.max(1, tiles.filter((x) => x.offsetTop === top).length);
    }
    const back = rtl() ? 'ArrowRight' : 'ArrowLeft', fwd = rtl() ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === 'ArrowDown') step = cols;
    else if (e.key === 'ArrowUp') step = -cols;
    else if (v === 'preview' && e.key === fwd) step = 1;
    else if (v === 'preview' && e.key === back) step = -1;
    else if (e.key === 'Home') step = -1e6;
    else if (e.key === 'End') step = 1e6;
    else if (e.key === 'PageDown') step = 10 * cols;
    else if (e.key === 'PageUp') step = -10 * cols;
    if (step) {
      e.preventDefault();
      const id = ids[i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + step))];
      if (e.shiftKey) selectRange(id); else if (mod) S.focus = id; else selectOnly(id);
      afterSelect();
      if (ids.indexOf(id) > ids.length - 8) loadMore();
      return;
    }
    const cur = S.focus;
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); S.sel = new Set(ids); if (!S.focus) S.focus = ids[0]; afterSelect(); say(t('Selected: {n}', { n: ids.length })); return; }
    if (mod && e.key.toLowerCase() === 'c') { const sel = selectedPics(); if (sel.length) { e.preventDefault(); copyLinks(sel); } return; }
    if (e.key === ' ' && cur) {
      e.preventDefault();
      if (mod) { if (S.sel.has(cur)) S.sel.delete(cur); else S.sel.add(cur); afterSelect(); return; }
      if (phone()) { S.pagePane = true; pagePane(); return; }
      S.pane = !S.pane; store.set('pane', S.pane); renderPane(); renderTools(); return;
    }
    if (e.key === 'Enter' && cur) { e.preventDefault(); openItem(cur); return; }
    if (e.key === 'F2' && cur) { e.preventDefault(); startRename(cur); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel.size) { e.preventDefault(); deletePics(selectedPics()); return; }
    if (e.key === 'Escape') { S.sel.clear(); afterSelect(); return; }
    if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && cur) {
      e.preventDefault();
      const el = document.getElementById(domId(cur));
      const r = el.getBoundingClientRect();
      if (cur.startsWith('F:')) openMenu(folderMenu(cur.slice(2)), { x: rtl() ? r.right - 40 : r.left + 40, y: r.bottom });
      else openMenu(picMenu(pic(cur)), { x: rtl() ? r.right - 40 : r.left + 40, y: r.bottom });
    }
  });
  items.addEventListener('focus', () => { if (!S.focus) { const r = itemRows()[0]; if (r) { S.focus = r.id; renderItems(); } } });
  items.addEventListener('focusout', (e) => { if (e.target.matches('input[data-rename]') && S.renaming) commitRename(); });

  // The keyboard in the folder tree.
  $('#lw-side').addEventListener('keydown', (e) => {
    if (e.target.matches('input[data-rename-folder]')) {
      if (e.key === 'Enter') { e.preventDefault(); commitFolderRename(); }
      if (e.key === 'Escape') { e.preventDefault(); commitFolderRename(true); }
      e.stopPropagation(); return;
    }
    if (e.key === 'Escape' && S.drawer) { S.drawer = false; drawer(); $('#lw-drawerbtn').focus(); return; }
    const ti = e.target.closest('[role="treeitem"]');
    if (!ti) return;
    const all = $$('[role="treeitem"]', $('#lw-side')).filter((x) => x.offsetParent);
    const i = all.indexOf(ti);
    const fid = ti.dataset.fid;
    const inK = rtl() ? 'ArrowLeft' : 'ArrowRight', outK = rtl() ? 'ArrowRight' : 'ArrowLeft';
    const move = (el) => { if (!el) return; for (const x of all) x.tabIndex = -1; el.tabIndex = 0; el.focus(); };
    if (e.key === 'ArrowDown') { e.preventDefault(); move(all[i + 1]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(all[i - 1]); }
    else if (e.key === inK) { e.preventDefault(); if (kids(fid).length && !S.expanded.has(fid)) { S.expanded.add(fid); renderSide(); document.getElementById(`tf-${fid}`).focus(); } else if (kids(fid).length) move(document.getElementById(`tf-${kids(fid)[0].id}`)); }
    else if (e.key === outK) { e.preventDefault(); if (S.expanded.has(fid) && kids(fid).length) { S.expanded.delete(fid); renderSide(); document.getElementById(`tf-${fid}`).focus(); } else if (folder(fid)?.parent_id) move(document.getElementById(`tf-${folder(fid).parent_id}`)); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go({ type: 'folder', id: fid }); }
    else if (e.key === 'F2') { e.preventDefault(); startFolderRename(fid); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (!offline()) { S.dialog = { id: fid, choice: 'move' }; renderDialog(); } }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = ti.getBoundingClientRect(); openMenu(folderMenu(fid), { x: r.left + 30, y: r.top + 28 }); }
  });
  $('#lw-side').addEventListener('focusout', (e) => { if (e.target.matches('input[data-rename-folder]') && S.renamingFolder) commitFolderRename(); });

  // The view switch: arrows move the choice (a radio group).
  $('#lw-view').addEventListener('keydown', (e) => {
    const ks = phone() ? ['list', 'preview'] : ['list', 'details', 'preview'];
    const i = ks.indexOf(view());
    let n = null;
    if (e.key === (rtl() ? 'ArrowLeft' : 'ArrowRight') || e.key === 'ArrowDown') n = ks[(i + 1) % ks.length];
    if (e.key === (rtl() ? 'ArrowRight' : 'ArrowLeft') || e.key === 'ArrowUp') n = ks[(i + ks.length - 1) % ks.length];
    if (n) { e.preventDefault(); S.views[viewKey()] = n; store.set('views', S.views); refresh(); $(`[data-view="${n}"]`).focus(); }
  });

  // Menus: the keyboard.
  $('#lw-menus').addEventListener('keydown', (e) => {
    const mi = e.target.closest('.menu-item');
    if (!mi) return;
    const menu = mi.closest('.menu');
    const list = $$(':scope > .menu-item, :scope > .has-sub > .menu-item', menu).filter((x) => x.getAttribute('aria-disabled') !== 'true');
    const i = list.indexOf(mi);
    const inK = rtl() ? 'ArrowLeft' : 'ArrowRight', outK = rtl() ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
    else if (e.key === inK && mi.parentElement.classList.contains('has-sub')) { e.preventDefault(); mi.parentElement.classList.add('open'); mi.setAttribute('aria-expanded', 'true'); $('.menu.sub .menu-item:not([aria-disabled="true"])', mi.parentElement)?.focus(); }
    else if (e.key === outK && menu.classList.contains('sub')) { e.preventDefault(); const h = menu.parentElement; h.classList.remove('open'); h.firstElementChild.setAttribute('aria-expanded', 'false'); h.firstElementChild.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === 'Tab') closeMenu();
  });
  $('#lw-menus').addEventListener('mouseover', (e) => {
    const mi = e.target.closest('.menu-item');
    if (mi && mi.getAttribute('aria-disabled') !== 'true') mi.focus({ preventScroll: true });
  });

  // Dialogs.
  const dlg = $('#lw-dialog');
  dlg.addEventListener('change', (e) => { if (e.target.matches('[data-act="dlgchoice"]')) { S.dialog.choice = e.target.value; renderDialog(); } });
  dlg.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = new FormData(e.target).get('tag')?.toString().replace(/\s+/g, ' ').trim();
    const ps = S.dialog?.ps ?? [];
    S.dialog = null; renderDialog();
    if (name) toggleTag(ps, name, 'add');
    items.focus();
  });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { S.dialog = null; renderDialog(); items.focus(); }
    if (e.key === 'Tab') {
      const f = $$('button, input:not([type=radio]), input[type=radio]:checked', dlg);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#lw-menus') && $('#lw-menus').firstElementChild && !e.target.closest('[aria-haspopup]')) closeMenu(); });
  win.addEventListener('click', (e) => {
    // The drawer's scrim (phone): a click outside the sidebar closes it.
    if (S.drawer && !e.target.closest('#lw-side, #lw-drawerbtn')) { S.drawer = false; drawer(); }
  });

  // Search as you type (the service searches titles and tags).
  let searchTimer = null;
  $('#lw-q').addEventListener('input', (e) => {
    S.q = e.target.value;
    S.sel.clear(); S.focus = null;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => load(), 250);
  });
  $('#lw-q').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); e.target.value = ''; S.q = ''; load(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); items.focus(); }
  });
  $('#lw-panebtn').addEventListener('click', () => { S.pane = !S.pane; store.set('pane', S.pane); renderPane(); renderTools(); });
  $('#lw-extra').addEventListener('input', (e) => { if (e.target.dataset.act === 'tile') { S.tile = +e.target.value; items.style.setProperty('--tile', `${S.tile}px`); } });
  $('#lw-extra').addEventListener('change', (e) => { if (e.target.dataset.act === 'tile') { store.set('tile', S.tile); renderItems(); } });

  // Loading by page as the list scrolls.
  $('#lw-scroll').addEventListener('scroll', (e) => {
    const el = e.target;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 320) loadMore();
  }, { passive: true });

  // Drag and drop: pictures onto folders, tags, path parts and "All pictures"; folders onto folders.
  let dragIds = [];
  win.addEventListener('dragstart', (e) => {
    const el = e.target.closest?.('#lw-items [data-id], [role="treeitem"]');
    if (!el || offline()) { e.preventDefault(); return; }
    S.dragging = true;
    if (el.matches('[role="treeitem"]')) dragIds = [`F:${el.dataset.fid}`];
    else { const id = el.dataset.id; if (!S.sel.has(id)) { selectOnly(id); afterSelect(); } dragIds = [...S.sel]; }
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragIds.map((id) => pic(id)?.url ?? '').filter(Boolean).join('\n') || ' ');
    const gh = document.createElement('div');
    gh.className = 'dragghost';
    gh.textContent = dragIds.length > 1 ? t('Selected: {n}', { n: dragIds.length }) : (pic(dragIds[0])?.title ?? folder(dragIds[0].slice(2))?.name ?? '');
    document.body.append(gh);
    e.dataTransfer.setDragImage(gh, 10, 10);
    setTimeout(() => gh.remove(), 0);
    win.classList.add('dragging');
  });
  const endDrag = () => { S.dragging = false; win.classList.remove('dragging'); for (const x of $$('.drop', win)) x.classList.remove('drop'); };
  win.addEventListener('dragend', endDrag);
  const target = (e) => e.target.closest?.('[data-drop-folder], [data-drop-tag], #lw-items .isfolder');
  win.addEventListener('dragover', (e) => {
    const el = target(e);
    for (const x of $$('.drop', win)) if (x !== el) x.classList.remove('drop');
    if (!el || !dragIds.length) return;
    if (el.dataset.dropTag && dragIds.some((x) => x.startsWith('F:'))) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('drop');
  });
  win.addEventListener('drop', (e) => {
    const el = target(e);
    if (!el || !dragIds.length) return;
    e.preventDefault();
    endDrag();
    const ps = dragIds.map(pic).filter(Boolean);
    const fs = dragIds.filter((x) => x.startsWith('F:')).map((x) => x.slice(2));
    dragIds = [];
    if (el.dataset.dropTag) { const name = el.dataset.dropTag; toggleTag(ps, name, 'add'); return; }
    const raw = el.dataset.dropFolder || (el.dataset.id || '').slice(2);
    const to = raw === 'root' ? null : raw;
    for (const fid of fs) if (fid !== to && !descendantIds(fid).includes(to)) moveFolder(fid, to);
    if (ps.length) movePics(ps, to);
  });

  // The selection rectangle (Preview).
  function startMarquee(e) {
    if (view() !== 'preview') { if (!e.shiftKey && !e.metaKey && !e.ctrlKey) { S.sel.clear(); afterSelect(); } return; }
    const sc = $('#lw-scroll');
    const r0 = sc.getBoundingClientRect();
    const x0 = e.clientX - r0.left + sc.scrollLeft, y0 = e.clientY - r0.top + sc.scrollTop;
    const box = document.createElement('div');
    box.className = 'marquee';
    sc.append(box);
    const base = e.metaKey || e.ctrlKey || e.shiftKey ? new Set(S.sel) : new Set();
    if (!base.size) S.sel.clear();
    const tiles = $$('.tile[data-id]', items).map((el) => ({ el, id: el.dataset.id, r: el.getBoundingClientRect() }));
    const mv = (ev) => {
      const x1 = ev.clientX - r0.left + sc.scrollLeft, y1 = ev.clientY - r0.top + sc.scrollTop;
      const Lx = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
      Object.assign(box.style, { left: `${Lx}px`, top: `${T}px`, width: `${W}px`, height: `${H}px` });
      const sel = new Set(base);
      for (const tl of tiles) {
        const tx = tl.r.left - r0.left + sc.scrollLeft, ty = tl.r.top - r0.top + sc.scrollTop;
        if (tx < Lx + W && tx + tl.r.width > Lx && ty < T + H && ty + tl.r.height > T) sel.add(tl.id);
        tl.el.classList.toggle('sel', sel.has(tl.id));
      }
      S.sel = sel;
    };
    const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); box.remove(); S.focus = [...S.sel][0] || null; S.anchor = S.focus; afterSelect(); items.focus({ preventScroll: true }); };
    document.addEventListener('mousemove', mv);
    document.addEventListener('mouseup', up);
  }

  phoneQuery.addEventListener('change', () => renderAll());

  // ---------- Start ----------
  renderAll();
  if (!D.first) load();
  if (S.flash) say(S.flash);
}
