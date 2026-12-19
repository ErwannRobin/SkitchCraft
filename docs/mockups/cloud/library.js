/* Cloud library mock-up (issue #287 §3.5, docs/ui/cloud.md §4.11): the explorer of the app, with fake data and
   working interactions. Plain JS, no build, no network. Uses window.mock from mockup.js (texts, Intl, icons).

   Data shape follows #287 §5.3 F/G/H/R: thumb_url (drawn here as a small SVG), page_views, raw_hits, folder_id,
   tags, expiry, editable copy, the strip. Every figure is formatted with Intl in the page language. */
(function () {
  'use strict';
  const M = window.mock;
  const I = M.icon;
  const root = document.documentElement;
  const cfg = window.mockConfig;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rtl = () => root.dir === 'rtl';
  /** The web library (web-library.html, mission 0.4c): same explorer, plus "Open in SkitchCraft", a drawer and a
      full-page preview at phone width. */
  const WEB = document.body.dataset.web != null;
  const phone = () => WEB && M.width && M.width() === 'phone';

  /** Text with figures: numbers are formatted with Intl and drive the plural form. */
  function t(key, a) {
    const args = {};
    Object.keys(a || {}).forEach((k) => {
      const v = a[k];
      args[k] = typeof v === 'number' ? { text: M.num(v), raw: v } : { text: String(v) };
    });
    return M.tr(key, args);
  }

  // ---------- Fake data ----------
  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }
  const TODAY = '2026-12-19';
  const DAY = 864e5;
  const D0 = new Date(TODAY + 'T12:00:00');
  const iso = (n) => new Date(D0.getTime() + n * DAY).toISOString().slice(0, 10);
  const daysUntil = (s) => Math.round((new Date(s + 'T12:00:00') - D0) / DAY);
  const fmtDate = (s, o) => M.date(s, o || { day: 'numeric', month: 'short', year: 'numeric' });
  const shortDate = (s) => M.date(s, s.slice(0, 4) === TODAY.slice(0, 4) ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  const relDays = (n) => new Intl.RelativeTimeFormat(M.lang(), { numeric: 'auto' }).format(n, 'day');

  const FOLDERS0 = [
    { id: 'f1', name: 'Work', parent: null },
    { id: 'f2', name: 'Bugs', parent: 'f1' },
    { id: 'f3', name: 'Design reviews', parent: 'f1' },
    { id: 'f4', name: '2026 Q4', parent: 'f3' },
    { id: 'f5', name: 'Customer reports', parent: 'f1' },
    { id: 'f6', name: 'Tutorials', parent: null },
    { id: 'f7', name: 'Personal', parent: null },
  ];
  const TAGS0 = [
    { name: 'bug', color: '#e5484d' }, { name: 'ui', color: '#3b82f6' }, { name: 'customer', color: '#30a46c' },
    { name: 'todo', color: '#f5a524' }, { name: 'draft', color: '#8e4ec6' }, { name: 'docs', color: '#12a594' },
  ];
  // title, folder, tags, flags (e: editable copy, x: expires within 30 days)
  const SEED = [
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
  const B62 = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function makePics(n, plan) {
    const r = rng(287);
    const out = [];
    for (let i = 0; i < n; i++) {
      const [title, folder, tags, flags] = SEED[i % SEED.length];
      const round = Math.floor(i / SEED.length);
      const x = flags.includes('x') && round === 0;
      let shared = -Math.floor(Math.pow(r(), 1.7) * 420) - (i % 7 === 3 ? 0 : 1);
      if (i < 4) shared = -[0, 1, 3, 6][i];
      let viewed;
      if (x) { viewed = -(365 - (4 + ((i * 7) % 25))); shared = Math.min(shared, viewed - 20); } else viewed = Math.max(shared, -Math.floor(r() * 200));
      const dims = DIMS[Math.floor(r() * DIMS.length)];
      const pv = Math.floor(Math.pow(r(), 2.2) * 480) + (x ? 3 : 0);
      let slug = ''; for (let k = 0; k < 8; k++) slug += B62[Math.floor(r() * B62.length)];
      const p = {
        id: 'p' + (i + 1), title: round ? `${title} (${round + 1})` : title, slug,
        folder: n > SEED.length ? null : folder, tags: tags.slice(),
        shared: iso(shared), viewed: pv === 0 && !x ? null : iso(viewed),
        page: pv, raw: Math.floor(pv * r() * 0.3), size: Math.round((60e3 + Math.pow(r(), 1.8) * 2.6e6) / (n > SEED.length ? 5 : 1)),
        w: dims[0], h: dims[1], fmt: r() < 0.78 ? 'PNG' : r() < 0.6 ? 'JPEG' : 'WebP',
        editable: flags.includes('e') || (round > 0 && r() < 0.3),
        strip: plan === 'free' && !(shared < -90 && shared > -220), // shared while on Pro: no strip
        hue: HUES[i % HUES.length], seed: i + 1, marks: r(),
      };
      p.expires = plan === 'free' ? iso((p.viewed ? daysUntil(p.viewed) : shared) + 365) : null;
      out.push(p);
    }
    return out;
  }

  // ---------- Thumbnail (stands for thumb_url; never mirrored) ----------
  function thumb(p) {
    if (p._svg) return p._svg;
    const r = rng(p.seed * 97);
    const W = 160, H = Math.max(60, Math.min(320, Math.round(160 * p.h / p.w)));
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet"><rect width="${W}" height="${H}" fill="#fff"/>`;
    s += `<rect width="${W}" height="11" fill="#eef0f3"/><circle cx="6" cy="5.5" r="2" fill="#ff5f57"/><circle cx="12" cy="5.5" r="2" fill="#febc2e"/><circle cx="18" cy="5.5" r="2" fill="#28c840"/>`;
    s += `<rect x="10" y="20" width="${50 + r() * 50}" height="6" rx="2" fill="#1d1d1f"/>`;
    let y = 34;
    const lines = 2 + Math.floor(r() * 4);
    for (let k = 0; k < lines && y < H - 10; k++, y += 9) s += `<rect x="10" y="${y}" width="${40 + r() * 90}" height="4" rx="2" fill="#c7c9cf"/>`;
    if (y < H - 30) {
      const bw = 60 + r() * 70, bh = Math.min(H - y - 10, 24 + r() * 40);
      s += `<rect x="10" y="${y + 2}" width="${bw}" height="${bh}" rx="3" fill="${p.hue}" opacity=".18" stroke="${p.hue}" stroke-opacity=".5"/>`;
      s += `<rect x="16" y="${y + 8}" width="${bw * 0.5}" height="4" rx="2" fill="${p.hue}"/>`;
    }
    if (p.marks > 0.35) s += `<path d="M${W - 18} ${H - 10} C ${W - 26} ${H - 24}, ${W - 40} ${H - 30}, ${W - 52} ${H - 32}" fill="none" stroke="#e02424" stroke-width="3" stroke-linecap="round"/><path d="M${W - 56} ${H - 37} l-5 6 l9 2 z" fill="#e02424"/>`;
    if (p.marks > 0.6) s += `<rect x="${W - 58}" y="18" width="46" height="16" rx="3" fill="#ffd23f" stroke="#d1a300"/>`;
    if (p.marks < 0.3) for (let k = 0; k < 6; k++) s += `<rect x="${70 + k * 7}" y="34" width="7" height="7" fill="${['#3a3a3c', '#4b4b4e', '#2e2e30'][k % 3]}"/>`;
    s += '</svg>';
    p._svg = s;
    return s;
  }

  // ---------- State ----------
  const q = new URLSearchParams(location.search);
  const S = {
    mode: q.get('state') || 'free',
    scope: { type: 'all' },
    q: '',
    views: {}, defView: q.get('view') || 'details',
    sort: { key: 'shared', dir: -1 },
    arrange: q.get('arrange') || 'none',
    cols: ['title', 'shared', 'views', 'size', 'expires', 'tags'],
    tile: 150, pane: true,
    sel: new Set(), anchor: null, focus: null,
    expanded: new Set(['f1', 'f3']),
    renaming: null, renamingFolder: null,
    banner: null, expiryNoteClosed: false,
    loaded: 100, loadingMore: false,
    dialog: null,
  };
  let PICS = [], FOLDERS = [], TAGS = [];
  let undo = null;

  const plan = () => (S.mode === 'pro' ? 'pro' : 'free');
  const offline = () => S.mode === 'offline';
  const many = () => S.mode === 'many';

  function reset() {
    PICS = S.mode === 'empty' ? [] : makePics(many() ? 1000 : 40, plan());
    FOLDERS = S.mode === 'empty' ? [] : FOLDERS0.map((f) => ({ ...f }));
    TAGS = S.mode === 'empty' ? [] : TAGS0.map((x) => ({ ...x }));
    S.sel.clear(); S.anchor = null; S.focus = null; S.renaming = null; S.renamingFolder = null;
    S.scope = { type: 'all' }; S.q = ''; S.loaded = 100; S.banner = null; S.dialog = null;
    if (undo) { clearTimeout(undo.timer); undo = null; }
    if (S.mode === 'partial') { // 40 pictures were selected and moved to "Customer reports"; 2 failed
      PICS.forEach((p, i) => { if (i < 38) p.folder = 'f5'; });
      S.failed = PICS.slice(38).map((p) => p.id);
      S.scope = { type: 'folder', id: 'f5' };
      S.banner = 'partial';
    }
    if (S.mode === 'free' || S.mode === 'storage80' || S.mode === 'noapp') {
      const p = PICS.find((x) => x.id === 'p2');
      if (p) { S.sel.add(p.id); S.focus = p.id; S.anchor = p.id; }
      if (p && S.mode === 'noapp') { S.banner = 'noapp'; S.noapp = p; }
    }
    if (S.mode === 'pro') { const p = PICS.find((x) => x.id === 'p3'); if (p) { S.sel.add(p.id); S.focus = p.id; S.anchor = p.id; } }
    const qi = $('#lw-q'); if (qi) qi.value = '';
  }

  // ---------- Queries ----------
  const folder = (id) => FOLDERS.find((f) => f.id === id);
  const kids = (id) => FOLDERS.filter((f) => f.parent === id).sort((a, b) => coll().compare(a.name, b.name));
  const ancestors = (id) => { const out = []; let f = folder(id); while (f) { out.unshift(f); f = folder(f.parent); } return out; };
  const descendantIds = (id) => { const out = [id]; kids(id).forEach((k) => out.push(...descendantIds(k.id))); return out; };
  const tag = (name) => TAGS.find((x) => x.name === name);
  const coll = () => new Intl.Collator(M.lang(), { numeric: true, sensitivity: 'base' });
  const live = () => PICS.filter((p) => !p.gone);
  const expSoon = (p) => p.expires && daysUntil(p.expires) <= 30;
  const pic = (id) => PICS.find((p) => p.id === id);
  const viewKey = () => S.scope.type + ':' + (S.scope.id || S.scope.name || '');
  const view = () => { const v = S.views[viewKey()] || S.defView; return phone() && v === 'details' ? 'list' : v; };
  const usage = () => {
    const u = cfg.account.usage;
    const lim = cfg.plans.find((p) => p.id === plan()).storage;
    const used = S.mode === 'empty' ? 0 : S.mode === 'pro' ? u.pro : S.mode === 'storage80' ? u.warn : S.mode === 'full' ? u.full : u.normal;
    return { used, lim, ratio: used / lim };
  };

  function scopeName(sc) {
    sc = sc || S.scope;
    if (sc.type === 'all') return t('All pictures');
    if (sc.type === 'recent') return t('Recent');
    if (sc.type === 'editable') return t('Editable copies');
    if (sc.type === 'expiring') return t('Expiring soon');
    if (sc.type === 'tag') return sc.name;
    const f = folder(sc.id); return f ? f.name : '';
  }

  function scopePics() {
    const sc = S.scope;
    let list = live();
    if (sc.type === 'recent') list = list.filter((p) => daysUntil(p.shared) >= -30);
    if (sc.type === 'editable') list = list.filter((p) => p.editable);
    if (sc.type === 'expiring') list = list.filter(expSoon);
    if (sc.type === 'folder') list = list.filter((p) => p.folder === sc.id);
    if (sc.type === 'tag') list = list.filter((p) => p.tags.includes(sc.name));
    return list;
  }

  const SORTERS = {
    title: (a, b) => coll().compare(a.title, b.title),
    shared: (a, b) => a.shared.localeCompare(b.shared),
    viewed: (a, b) => (a.viewed || '').localeCompare(b.viewed || ''),
    views: (a, b) => a.page - b.page,
    size: (a, b) => a.size - b.size,
    dims: (a, b) => a.w * a.h - b.w * b.h,
    expires: (a, b) => (a.expires || '9999').localeCompare(b.expires || '9999'),
    strip: (a, b) => Number(a.strip) - Number(b.strip),
    editable: (a, b) => Number(a.editable) - Number(b.editable),
    tags: (a, b) => coll().compare(a.tags.join(','), b.tags.join(',')),
  };

  /** Rows to draw: folders first (in a folder), then pictures, grouped by "Arrange by". */
  function rows() {
    const needle = S.q.trim().toLowerCase();
    let pics = scopePics();
    if (needle) pics = pics.filter((p) => p.title.toLowerCase().includes(needle) || p.tags.some((x) => x.toLowerCase().includes(needle)));
    const k = S.scope.type === 'recent' && !S.sortTouched ? 'shared' : S.sort.key;
    const dir = S.scope.type === 'recent' && !S.sortTouched ? -1 : S.sort.dir;
    pics.sort((a, b) => (SORTERS[k](a, b) || SORTERS.title(a, b)) * dir);
    const total = pics.length;
    if (many()) pics = pics.slice(0, S.loaded);
    const out = [];
    if (S.scope.type === 'folder' && !needle) kids(S.scope.id).forEach((f) => out.push({ kind: 'folder', id: 'F:' + f.id, f }));
    if (S.arrange === 'none') pics.forEach((p) => out.push({ kind: 'pic', id: p.id, p }));
    else {
      const groups = new Map();
      const keyOf = (p) => {
        if (S.arrange === 'folder') return p.folder ? ancestors(p.folder).map((f) => f.name).join(' › ') : '\uffff' + t('No folder');
        if (S.arrange === 'tag') return p.tags.length ? String(TAGS.findIndex((x) => x.name === p.tags[0])).padStart(3, '0') + p.tags[0] : '\uffff' + t('No tag');
        if (S.arrange === 'month') return p.shared.slice(0, 7);
        return p.fmt;
      };
      pics.forEach((p) => { const g = keyOf(p); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); });
      let keys = Array.from(groups.keys()).sort((a, b) => coll().compare(a, b));
      if (S.arrange === 'month') keys = keys.sort().reverse();
      keys.forEach((g) => {
        let label = g.replace('\uffff', '');
        if (S.arrange === 'tag' && !g.startsWith('\uffff')) label = g.slice(3);
        if (S.arrange === 'month') label = M.date(g + '-15', { month: 'long', year: 'numeric' });
        out.push({ kind: 'group', id: 'G:' + g, label, count: groups.get(g).length, tagColor: S.arrange === 'tag' && tag(label) ? tag(label).color : null });
        groups.get(g).forEach((p) => out.push({ kind: 'pic', id: p.id, p }));
      });
    }
    return { rows: out, total, more: many() && total > S.loaded };
  }
  const itemRows = () => rows().rows.filter((r) => r.kind !== 'group');

  // ---------- Small builders ----------
  const chipTag = (name, removable) => {
    const c = tag(name) ? tag(name).color : '#888';
    return `<span class="sc-chip tag" style="--c:${c}"><span class="dot"></span><span>${esc(name)}</span>${removable ? `<button type="button" class="x" data-act="untag" data-tag="${esc(name)}" aria-label="${esc(t('Remove tag {name}', { name }))}"${offline() ? ' aria-disabled="true"' : ''}>${I('x', 10)}</button>` : ''}</span>`;
  };
  const tagDots = (p) => `<span class="tdots">${p.tags.map((n) => `<i style="--c:${tag(n) ? tag(n).color : '#888'}" title="${esc(n)}"></i>`).join('')}</span>`;
  const ltr = (s) => `<bdi dir="ltr">${s}</bdi>`;
  const dims = (p) => ltr(`${M.num(p.w, { useGrouping: false })} × ${M.num(p.h, { useGrouping: false })}`);
  const link = (p) => `skitchcraft.com/s/${p.slug}`;
  function expiryBadge(p, short) {
    if (!expSoon(p)) return '';
    return `<span class="sc-chip warning xbadge" title="${esc(t('Expires {date}', { date: fmtDate(p.expires) }))}">${I('clock', 12)}${short ? '' : `<span>${esc(t('Expires {date}', { date: shortDate(p.expires) }))}</span>`}</span>`;
  }
  function titleCell(it) {
    const id = it.id;
    if (S.renaming === id) {
      const v = it.kind === 'folder' ? it.f.name : it.p.title;
      return `<input class="sc-input rename" data-rename="${id}" value="${esc(v)}" aria-label="${esc(t('Rename'))}">`;
    }
    const v = it.kind === 'folder' ? it.f.name : it.p.title;
    return `<span class="ttl" title="${esc(v)}">${esc(v)}</span>`;
  }
  function oapp(p, iconOnly) {
    if (!WEB || p.pending) return '';
    const l = esc(t('Open in SkitchCraft'));
    return `<button type="button" class="sc-btn quiet small oapp" data-act="openapp" tabindex="-1" title="${l}"${iconOnly ? ` aria-label="${l}"` : ''}>${I('open', 14)}${iconOnly ? '' : `<span>${l}</span>`}</button>`;
  }
  function attrs(it, role, extra) {
    const sel = S.sel.has(it.id);
    const cls = [extra || '', sel ? 'sel' : '', S.focus === it.id ? 'focus' : '', it.p && it.p.pending ? 'pending' : '', it.kind === 'folder' ? 'isfolder' : ''].join(' ');
    return `id="it-${it.id.replace(':', '_')}" role="${role}" data-id="${it.id}" aria-selected="${sel}" class="${cls}" ${offline() || (it.p && it.p.pending) ? '' : 'draggable="true"'}${it.p && it.p.pending ? ' aria-disabled="true"' : ''}`;
  }

  // ---------- Views ----------
  function listView(R) {
    let h = '', open = false;
    R.rows.forEach((it) => {
      if (it.kind === 'group') {
        if (open) h += '</div>';
        h += `<div role="group" aria-labelledby="g-${esc(it.id)}"><div class="grp" id="g-${esc(it.id)}" role="presentation">${it.tagColor ? `<i class="gdot" style="--c:${it.tagColor}"></i>` : ''}<span>${esc(it.label)}</span><span class="gcount">${M.num(it.count)}</span></div>`;
        open = true; return;
      }
      if (it.kind === 'folder') {
        h += `<div ${attrs(it, 'option')}><span class="lic fold">${I('folder', 16)}</span>${titleCell(it)}<span class="lbad"></span><span class="ldate">${esc(t('Pictures: {n}', { n: live().filter((p) => p.folder === it.f.id).length }))}</span></div>`;
        return;
      }
      const p = it.p;
      h += `<div ${attrs(it, 'option')}><span class="lic">${thumb(p)}</span>${titleCell(it)}<span class="lbad">${p.editable ? `<span class="ibad" title="${esc(t('Editable copy'))}">${I('pencil', 12)}</span>` : ''}${expiryBadge(p, true)}</span>${oapp(p, phone())}<span class="ldate">${esc(shortDate(p.shared))}</span></div>`;
    });
    if (open) h += '</div>';
    if (R.more) h += skelRows(3, 'list', true);
    return h;
  }

  const COLS = {
    title: { label: 'Title', w: 'minmax(200px, 2.6fr)' },
    shared: { label: 'Shared on', w: 'minmax(104px, 1fr)' },
    viewed: { label: 'Last viewed', w: 'minmax(104px, 1fr)' },
    views: { label: 'Views', w: 'minmax(64px, .6fr)', num: true },
    size: { label: 'Size', w: 'minmax(92px, .7fr)', num: true },
    dims: { label: 'Dimensions', w: 'minmax(96px, .8fr)', num: true },
    expires: { label: 'Expiry', w: 'minmax(120px, 1fr)' },
    strip: { label: 'Strip', w: 'minmax(64px, .5fr)' },
    editable: { label: 'Editable copy', w: 'minmax(96px, .7fr)' },
    tags: { label: 'Tags', w: 'minmax(110px, 1.2fr)' },
  };
  function cell(k, it) {
    if (it.kind === 'folder') {
      if (k === 'title') return `<span class="lic fold">${I('folder', 16)}</span>${titleCell(it)}`;
      if (k === 'views') return '';
      if (k === 'shared') return esc(t('Folder'));
      return '';
    }
    const p = it.p;
    switch (k) {
      case 'title': return `<span class="lic">${thumb(p)}</span>${titleCell(it)}${oapp(p, false)}`;
      case 'shared': return esc(fmtDate(p.shared));
      case 'viewed': return p.viewed ? esc(fmtDate(p.viewed)) : `<span class="muted">${esc(t('Not viewed yet'))}</span>`;
      case 'views': return `<span title="${esc(t('{n} page views', { n: p.page }) + ' · ' + t('{n} file views', { n: p.raw }))}">${M.num(p.page)}</span>`;
      case 'size': return esc(M.bytes(p.size));
      case 'dims': return dims(p);
      case 'expires':
        if (!p.expires) return `<span class="muted">${esc(t('No expiry'))}</span>`;
        return expSoon(p) ? `<span class="xsoon">${I('clock', 12)}${esc(fmtDate(p.expires))}</span>` : esc(fmtDate(p.expires));
      case 'strip': return p.strip ? `<span title="${esc(t('The SkitchCraft strip'))}">${I('stripi', 14)}<span class="vh">${esc(t('Yes'))}</span></span>` : `<span class="muted" aria-label="${esc(t('No'))}">–</span>`;
      case 'editable': return p.editable ? `<span class="okc">${I('check', 14)}<span class="vh">${esc(t('Yes'))}</span></span>` : `<span class="muted" aria-label="${esc(t('No'))}">–</span>`;
      case 'tags': return tagDots(p) + `<span class="tnames">${esc(p.tags.join(', '))}</span>`;
    }
    return '';
  }
  function detailsView(R) {
    const tpl = S.cols.map((k) => COLS[k].w).join(' ');
    const sortKey = S.scope.type === 'recent' && !S.sortTouched ? 'shared' : S.sort.key;
    const sortDir = S.scope.type === 'recent' && !S.sortTouched ? -1 : S.sort.dir;
    let h = `<div class="dt-head" role="row" style="--cols:${tpl}">` + S.cols.map((k, i) => {
      const on = sortKey === k;
      return `<div role="columnheader" class="${COLS[k].num ? 'num' : ''}" aria-sort="${on ? (sortDir > 0 ? 'ascending' : 'descending') : 'none'}" aria-colindex="${i + 1}"><button type="button" data-sort="${k}" tabindex="-1">${esc(t(COLS[k].label))}${on ? I(sortDir > 0 ? 'sortup' : 'sortdown', 12) : ''}</button></div>`;
    }).join('') + '</div><div role="rowgroup">';
    R.rows.forEach((it) => {
      if (it.kind === 'group') {
        h += `<div role="row" class="grp drow-g"><div role="rowheader" aria-colspan="${S.cols.length}">${it.tagColor ? `<i class="gdot" style="--c:${it.tagColor}"></i>` : ''}<span>${esc(it.label)}</span><span class="gcount">${M.num(it.count)}</span></div></div>`;
        return;
      }
      h += `<div ${attrs(it, 'row')} style="--cols:${tpl}">` + S.cols.map((k) => `<div role="gridcell" class="c-${k}${COLS[k].num ? ' num' : ''}">${cell(k, it)}</div>`).join('') + '</div>';
    });
    h += '</div>';
    if (R.more) h += skelRows(3, 'details', true);
    return h;
  }

  function previewView(R) {
    let h = '<div class="tiles">', open = false;
    R.rows.forEach((it) => {
      if (it.kind === 'group') {
        h += `${open ? '</div>' : ''}</div><div role="group" aria-labelledby="g-${esc(it.id)}"><div class="grp" id="g-${esc(it.id)}" role="presentation">${it.tagColor ? `<i class="gdot" style="--c:${it.tagColor}"></i>` : ''}<span>${esc(it.label)}</span><span class="gcount">${M.num(it.count)}</span></div><div class="tiles">`;
        open = true; return;
      }
      const check = `<span class="tcheck">${I('check', 12)}</span>`;
      if (it.kind === 'folder') {
        h += `<div ${attrs(it, 'option', 'tile')}><span class="tthumb fold">${I('folder', 48)}${check}</span><span class="tcap">${titleCell(it)}</span></div>`;
        return;
      }
      const p = it.p;
      h += `<div ${attrs(it, 'option', 'tile')}><span class="tthumb"><span class="tpic ${p.w / p.h > 4 / 3 ? 'wide' : 'tall'}" style="aspect-ratio:${p.w}/${p.h}">${thumb(p)}</span>${check}<span class="tbad">${p.strip ? `<span class="ibad" title="${esc(t('The SkitchCraft strip'))}">${I('stripi', 12)}</span>` : ''}${p.editable ? `<span class="ibad" title="${esc(t('Editable copy'))}">${I('pencil', 12)}</span>` : ''}${expiryBadge(p, S.tile < 200)}</span></span>${WEB && !p.pending ? `<span class="toapp">${oapp(p, true)}</span>` : ''}<span class="tcap">${titleCell(it)}</span></div>`;
    });
    h += (open ? '</div></div>' : '</div>');
    if (R.more) h += skelRows(6, 'preview', true);
    return h;
  }

  function skelRows(n, v, more) {
    let h = `<div class="skelwrap ${v}${more ? ' more' : ''}" aria-hidden="true">`;
    for (let i = 0; i < n; i++) {
      if (v === 'preview') h += `<div class="tile skt"><span class="skel" style="width:var(--tile);aspect-ratio:4/3"></span><span class="skel" style="height:10px;width:${60 + (i * 13) % 30}%"></span></div>`;
      else h += `<div class="skrow"><span class="skel" style="width:16px;height:16px"></span><span class="skel" style="height:10px;width:${30 + (i * 17) % 35}%"></span><span class="skel" style="height:10px;width:60px;margin-inline-start:auto"></span></div>`;
    }
    return h + '</div>';
  }

  // ---------- Regions ----------
  function renderChips() {
    const u = usage();
    let h = '';
    if (S.mode === 'loading') h += '<span class="skel" style="width:70px;height:20px;border-radius:999px"></span>';
    else {
      if (plan() === 'free' && u.ratio >= 1) h += `<button type="button" class="sc-chip danger" data-act="freeup" title="${esc(t('{used} of {limit} used', { used: M.bytes(u.used), limit: M.bytes(u.lim) }))}">${I('alert', 12)}<span>${esc(t('Storage full'))}</span></button>`;
      else if (plan() === 'free' && u.ratio >= 0.8) h += `<button type="button" class="sc-chip warning" data-act="freeup" title="${esc(t('{used} of {limit} used', { used: M.bytes(u.used), limit: M.bytes(u.lim) }))}">${I('alert', 12)}<span>${esc(t('Storage almost full'))}</span><span aria-hidden="true">·</span><span>${M.pct(u.ratio)}</span></button>`;
      h += plan() === 'pro'
        ? `<span class="sc-chip success" title="${esc(t('Your plan'))}">${I('pro', 12)}<span>Pro</span></span>`
        : `<button type="button" class="sc-chip accent" data-act="plans" title="${esc(t('See plans'))}" aria-label="${esc(t('See plans') + ': Pro')}">${I('pro', 12)}<span>Pro</span></button>`;
    }
    h += `<button type="button" class="avatar" aria-label="${esc(t('Account'))}" title="${esc(cfg.account.email)}">A</button>`;
    $('#lw-chips').innerHTML = h;
  }

  function renderPath() {
    const nav = $('#lw-path');
    let parts;
    if (S.scope.type === 'folder') parts = [{ label: t('All pictures'), sc: { type: 'all' }, drop: 'root' }].concat(ancestors(S.scope.id).map((f) => ({ label: f.name, sc: { type: 'folder', id: f.id }, drop: f.id })));
    else parts = [{ label: scopeName(), sc: S.scope }];
    if (S.mode === 'loading' || S.mode === 'error') parts = [{ label: t('All pictures'), sc: { type: 'all' } }];
    let shown = parts;
    if (parts.length > 3) shown = [parts[0], { more: parts.slice(1, -1) }, parts[parts.length - 1]];
    nav.innerHTML = '<ol>' + shown.map((x, i) => {
      const sep = i ? `<span class="psep" aria-hidden="true">${I('chevs', 12)}</span>` : '';
      if (x.more) return `<li>${sep}<button type="button" class="pbtn" data-act="pathmore" aria-haspopup="menu" aria-label="${esc(t('More'))}">…</button></li>`;
      if (i === shown.length - 1) return `<li>${sep}<span class="pcur" aria-current="page">${S.scope.type === 'tag' ? `<i class="gdot" style="--c:${tag(S.scope.name) ? tag(S.scope.name).color : '#888'}"></i>` : ''}${esc(x.label)}</span></li>`;
      return `<li>${sep}<button type="button" class="pbtn" data-go='${JSON.stringify(x.sc)}' ${x.drop ? `data-drop-folder="${x.drop}"` : ''}>${esc(x.label)}</button></li>`;
    }).join('') + '</ol>';
    nav._more = parts.slice(1, -1);
  }

  function renderTools() {
    const v = view();
    $('#lw-view').innerHTML = [['list', 'List', 'list'], ['details', 'Details', 'table'], ['preview', 'Preview', 'grid']].filter(([k]) => !(phone() && k === 'details')).map(([k, label, ic]) =>
      `<button type="button" role="radio" aria-checked="${v === k}" tabindex="${v === k ? 0 : -1}" data-view="${k}" aria-label="${esc(t(label))}" title="${esc(t(label))}">${I(ic)}</button>`).join('');
    $('#lw-arrange').innerHTML = `<button type="button" class="sc-btn quiet small" data-act="arrange" aria-haspopup="menu" aria-expanded="false">${I('arrange')}<span>${esc(t('Arrange by'))}</span>${I('chev', 12)}</button>`;
    let extra = '';
    if (v === 'details') extra = `<button type="button" class="sc-btn quiet small icon" data-act="columns" aria-haspopup="menu" aria-label="${esc(t('Columns'))}" title="${esc(t('Columns'))}">${I('columns')}</button>`;
    if (v === 'preview') extra = `<label class="slider" title="${esc(t('Thumbnail size'))}"><span class="vh">${esc(t('Thumbnail size'))}</span>${I('image', 12)}<input type="range" min="96" max="256" step="8" value="${S.tile}" data-act="tile">${I('image', 16)}</label>`;
    $('#lw-extra').innerHTML = extra;
    const pb = $('#lw-panebtn');
    pb.setAttribute('aria-pressed', String(S.pane));
    pb.setAttribute('aria-label', t('Preview pane'));
    pb.title = t('Preview pane');
    $('#lw-q').placeholder = t('Search titles and tags');
    $('#lw-q').setAttribute('aria-label', t('Search'));
    $('#lw-tools').setAttribute('aria-label', t(WEB ? 'Library' : 'Cloud library'));
    const db = $('#lw-drawerbtn');
    if (db) { db.setAttribute('aria-label', t('Folders and tags')); db.title = t('Folders and tags'); db.setAttribute('aria-expanded', String(!!S.drawer)); }
  }

  function treeHtml(parent, level) {
    return kids(parent).map((f) => {
      const ch = kids(f.id);
      const exp = S.expanded.has(f.id);
      const cur = S.scope.type === 'folder' && S.scope.id === f.id;
      const n = live().filter((p) => p.folder === f.id).length;
      const name = S.renamingFolder === f.id ? `<input class="sc-input rename" data-rename-folder="${f.id}" value="${esc(f.name)}" aria-label="${esc(t('Rename'))}">` : `<span class="sname">${esc(f.name)}</span>`;
      return `<li role="treeitem" id="tf-${f.id}" data-fid="${f.id}" aria-level="${level}" aria-selected="${cur}" ${ch.length ? `aria-expanded="${exp}"` : ''} tabindex="-1">
        <div class="srow${cur ? ' cur' : ''}" style="--lvl:${level - 1}" data-drop-folder="${f.id}">${ch.length ? `<span class="disc" data-act="toggle" aria-hidden="true">${I('chevs', 12)}</span>` : '<span class="disc"></span>'}${I('folder')}${name}<span class="scount">${n ? M.num(n) : ''}</span></div>
        ${ch.length && exp ? `<ul role="group">${treeHtml(f.id, level + 1)}</ul>` : ''}</li>`;
    }).join('');
  }

  function renderSide() {
    const side = $('#lw-side');
    const loading = S.mode === 'loading';
    const smart = [['all', 'All pictures', 'image', live().length], ['recent', 'Recent', 'recent', null], ['editable', 'Editable copies', 'pencil', live().filter((p) => p.editable).length]];
    if (plan() === 'free') smart.push(['expiring', 'Expiring soon', 'clock', live().filter(expSoon).length]);
    let h = `<ul class="smart">` + smart.map(([k, label, ic, n]) => {
      const cur = S.scope.type === k;
      return `<li><button type="button" class="srow${cur ? ' cur' : ''}" data-go='{"type":"${k}"}' ${cur ? 'aria-current="page"' : ''}>${I(ic)}<span class="sname">${esc(t(label))}</span><span class="scount${k === 'expiring' && n ? ' warn' : ''}">${loading || S.mode === 'error' || !n ? '' : M.num(n)}</span></button></li>`;
    }).join('') + '</ul>';
    h += `<div class="shead"><h3 id="h-folders">${esc(t('Folders'))}</h3><button type="button" class="sc-close sm" data-act="newfolder" aria-label="${esc(t('New folder'))}" title="${esc(t('New folder'))}"${offline() ? ' aria-disabled="true"' : ''}>${I('plus', 14)}</button></div>`;
    if (loading) h += '<div class="sskel">' + [70, 55, 62, 48].map((w) => `<span class="skel" style="width:${w}%;height:10px"></span>`).join('') + '</div>';
    else if (S.mode === 'error') h += `<p class="sempty">–</p>`;
    else if (!FOLDERS.length) h += `<p class="sempty">${esc(t('No folders yet'))}</p>`;
    else h += `<ul role="tree" class="tree" aria-labelledby="h-folders">${treeHtml(null, 1)}</ul>`;
    h += `<div class="shead"><h3 id="h-tags">${esc(t('Tags'))}</h3></div>`;
    if (loading) h += '<div class="sskel">' + [40, 52, 36].map((w) => `<span class="skel" style="width:${w}%;height:10px"></span>`).join('') + '</div>';
    else if (S.mode === 'error') h += `<p class="sempty">–</p>`;
    else if (!TAGS.length) h += `<p class="sempty">${esc(t('No tags yet'))}</p>`;
    else h += `<ul class="tags" aria-labelledby="h-tags">` + TAGS.map((x) => {
      const cur = S.scope.type === 'tag' && S.scope.name === x.name;
      const n = live().filter((p) => p.tags.includes(x.name)).length;
      return `<li><button type="button" class="srow${cur ? ' cur' : ''}" data-go='${JSON.stringify({ type: 'tag', name: x.name })}' data-drop-tag="${esc(x.name)}" ${cur ? 'aria-current="page"' : ''}><i class="gdot" style="--c:${x.color}"></i><span class="sname">${esc(x.name)}</span><span class="scount">${n ? M.num(n) : ''}</span></button></li>`;
    }).join('') + '</ul>';
    if (WEB) h += `<div class="sacct"><a class="srow" href="#f-acct">${I('cloud')}<span class="sname">${esc(t('Storage and account'))}</span></a></div>`;
    side.innerHTML = h;
    side.setAttribute('aria-label', t(WEB ? 'Library' : 'Cloud library'));
    // roving tabindex in the tree
    const items = $$('[role="treeitem"]', side);
    const cur = items.find((x) => x.getAttribute('aria-selected') === 'true') || items[0];
    if (cur) cur.tabIndex = 0;
  }

  function renderBanner() {
    const b = $('#lw-banner');
    let h = '';
    const u = usage();
    if (S.banner === 'noapp' && S.noapp) h = `<div class="sc-banner" role="status"><span>${I('info')}</span><div class="grow"><p><b>${esc(t('SkitchCraft did not open?'))}</b></p><p>${esc(t('It may not be installed on this computer, or it is an older version.'))}</p></div><span class="bacts"><button type="button" class="sc-btn secondary small" data-act="dlfile">${I('upd', 14)}<span>${esc(S.noapp.editable ? t('Download the editable file') : t('Download the picture'))}</span></button><button type="button" class="sc-btn quiet small" data-act="getapp">${esc(t('Get SkitchCraft'))}</button><button type="button" class="sc-close" data-act="closebanner" aria-label="${esc(t('Close'))}">${I('x', 14)}</button></span></div>`;
    else if (offline()) h = `<div class="sc-banner"><span>${I('offline')}</span><div class="grow"><p>${esc(t('You are offline. This is what we knew last time.'))}</p><p>${esc(t('Changes need a connection. Updated {time}.', { time: new Intl.DateTimeFormat(M.lang(), { hour: 'numeric', minute: '2-digit' }).format(new Date(TODAY + 'T09:42:00')) }))}</p></div><button type="button" class="sc-btn quiet small" data-act="retry">${I('retry', 14)}<span>${esc(t('Try again'))}</span></button></div>`;
    else if (S.banner === 'partial') h = `<div class="sc-banner warning" role="alert"><span>${I('alert')}</span><div class="grow"><p><b>${esc(t('{done} of {total} moved to {folder}.', { done: 38, total: 40, folder: folder('f5').name }))}</b></p><p>${esc(t('{n} could not be moved: the service did not answer.', { n: 2 }))}</p></div><span class="bacts"><button type="button" class="sc-btn quiet small" data-act="showfailed">${esc(t('Show them'))}</button><button type="button" class="sc-btn secondary small" data-act="retrymove">${I('retry', 14)}<span>${esc(t('Try again'))}</span></button></span></div>`;
    else if (S.banner === 'moved') h = `<div class="sc-banner success" role="status"><span>${I('checkc')}</span><div class="grow"><p>${esc(t('All {n} moved to {folder}.', { n: 40, folder: folder('f5').name }))}</p></div><button type="button" class="sc-close" data-act="closebanner" aria-label="${esc(t('Close'))}">${I('x', 14)}</button></div>`;
    else if (plan() === 'free' && u.ratio >= 1 && S.mode === 'full') h = `<div class="sc-banner danger stackable"><span>${I('erroc')}</span><div class="grow"><p><b>${esc(t('Your storage is full'))}</b></p><p>${esc(t('{used} of {limit} used.', { used: M.bytes(u.used), limit: M.bytes(u.lim) }))} ${esc(t('New links are refused until you free up space or move to Pro.'))}</p></div><span class="bacts"><button type="button" class="sc-btn secondary small" data-act="freeup">${esc(t('Free up space'))}</button><button type="button" class="sc-btn secondary small" data-act="plans">${esc(t('See plans'))}</button></span></div>`;
    else if (S.scope.type === 'expiring' && plan() === 'free' && !S.expiryNoteClosed) h = `<div class="sc-banner warning"><span>${I('clock')}</span><div class="grow"><p>${esc(t('A picture not viewed for {months} months is deleted', { months: cfg.plans[0].inactiveMonths }))}</p><p>${esc(t('Pro keeps links for as long as you subscribe.'))}</p></div><span class="bacts"><button type="button" class="sc-btn quiet small" data-act="plans">${esc(t('See plans'))}</button><button type="button" class="sc-close" data-act="closeexp" aria-label="${esc(t('Close'))}">${I('x', 14)}</button></span></div>`;
    b.innerHTML = h;
    b.hidden = !h;
  }

  function renderItems() {
    const box = $('#lw-items');
    const v = view();
    box.className = 'v-' + v;
    box.style.setProperty('--tile', S.tile + 'px');
    box.removeAttribute('aria-busy');
    box.setAttribute('aria-label', t('Pictures'));
    box.setAttribute('aria-multiselectable', 'true');
    box.setAttribute('role', v === 'details' ? 'grid' : 'listbox');
    if (S.mode === 'loading') {
      box.setAttribute('aria-busy', 'true');
      box.innerHTML = (v === 'details' ? `<div class="dt-head skh"><span class="skel" style="height:10px;width:30%"></span></div>` : '') + skelRows(v === 'preview' ? 12 : 14, v);
      return;
    }
    if (S.mode === 'error') {
      box.removeAttribute('role');
      box.innerHTML = `<div class="empty"><span class="eic danger">${I('erroc', 40)}</span><h3>${esc(t('The Cloud library could not be loaded.'))}</h3><p class="svcmsg">${esc(t('The service did not answer in time.'))}</p><p>${esc(t('Your links still work. Nothing was changed.'))}</p><div class="actions"><button type="button" class="sc-btn primary" data-act="retry">${I('retry', 14)}<span>${esc(t('Try again'))}</span></button><button type="button" class="sc-btn secondary" data-act="noop">${esc(t('Account'))}</button></div></div>`;
      return;
    }
    if (!PICS.length) {
      box.removeAttribute('role');
      box.innerHTML = `<div class="empty first"><span class="eic">${I('cloud', 48)}</span><h3>${esc(t('Share your first picture'))}</h3><p>${esc(t('Choose Share link in the editor. Your links show up here, on every device you sign in to.'))}</p>
        <ul class="facts"><li>${I('globe')}<span>${esc(t('Anyone with the link can see this picture.'))}</span></li><li>${I('redact')}<span>${esc(t('Hidden parts are burned in. Nobody can recover them.'))}</span></li><li>${I('trash')}<span>${esc(t('You can delete the link at any time.'))}</span></li></ul>
        <div class="actions"><button type="button" class="sc-btn primary" data-act="noop">${I('image', 14)}<span>${esc(t('Open a picture…'))}</span></button><a class="sc-btn quiet link" href="#" data-act="noop">${esc(t('How it works'))}</a></div></div>`;
      return;
    }
    const R = rows();
    if (!R.rows.length) {
      box.removeAttribute('role');
      const filtered = S.q || S.scope.type !== 'all';
      box.innerHTML = `<div class="empty"><span class="eic">${I('search', 40)}</span><h3>${esc(filtered && S.q ? t('Nothing matches') : t('Nothing here yet'))}</h3>${S.q ? `<p>${esc(t('No title or tag contains “{q}”.', { q: S.q }))}</p>` : ''}<div class="actions"><button type="button" class="sc-btn secondary" data-act="clearfilters">${esc(t('Clear filters'))}</button></div></div>`;
      return;
    }
    box.innerHTML = v === 'list' ? listView(R) : v === 'details' ? detailsView(R) : previewView(R);
    if (S.focus && $('#it-' + S.focus.replace(':', '_'))) box.setAttribute('aria-activedescendant', 'it-' + S.focus.replace(':', '_'));
    else box.removeAttribute('aria-activedescendant');
    const ri = $('input[data-rename]', box);
    if (ri) { ri.focus(); ri.select(); }
  }

  function renderPane() {
    const pane = $('#lw-pane');
    const body = $('#lw-body');
    const none = S.mode === 'error' || !PICS.length;
    body.classList.toggle('nopane', !S.pane || none);
    pane.hidden = !S.pane || none;
    pane.setAttribute('aria-label', t('Preview pane'));
    if (!S.pane) return;
    if (S.mode === 'loading') { pane.innerHTML = `<div class="pbody" aria-hidden="true"><span class="skel" style="aspect-ratio:4/3"></span><span class="skel" style="height:14px;width:70%"></span><span class="skel" style="height:30px"></span>${'<span class="skel" style="height:10px;width:50%"></span>'.repeat(5)}</div>`; return; }
    const selPics = Array.from(S.sel).map(pic).filter(Boolean);
    const selFolders = Array.from(S.sel).filter((id) => id.startsWith('F:'));
    if (S.mode === 'error' || !PICS.length) { pane.innerHTML = ''; return; }
    if (selPics.length + selFolders.length === 0) {
      const sp = scopePics();
      pane.innerHTML = `<div class="pbody pnone"><span class="eic">${S.scope.type === 'folder' ? I('folder', 40) : I('image', 40)}</span><h3>${esc(scopeName())}</h3><p class="muted">${esc(t('{n} pictures', { n: sp.length }))} · ${esc(M.bytes(sp.reduce((a, p) => a + p.size, 0)))}</p><p class="muted cap">${esc(t('Select a picture to see its details.'))}</p></div>`;
      return;
    }
    if (selPics.length + selFolders.length > 1 || (selFolders.length && !selPics.length)) {
      if (selFolders.length === 1 && !selPics.length) {
        const f = folder(selFolders[0].slice(2));
        pane.innerHTML = `<div class="pbody pnone"><span class="eic">${I('folder', 48)}</span><h3>${esc(f.name)}</h3><p class="muted">${esc(t('Pictures: {n}', { n: live().filter((p) => p.folder === f.id).length }))} · ${esc(t('Folders: {n}', { n: kids(f.id).length }))}</p><div class="actions"><button type="button" class="sc-btn secondary" data-act="openfolder" data-id="${f.id}">${esc(t('Open'))}</button></div></div>`;
        return;
      }
      const n = selPics.length + selFolders.length;
      const stack = selPics.slice(0, 3).map((p, i) => `<span class="stk" style="--i:${i}">${thumb(p)}</span>`).join('');
      pane.innerHTML = `<div class="pbody pnone"><div class="stack">${stack}</div><h3>${esc(t('{n} selected', { n }))}</h3><p class="muted">${esc(M.bytes(selPics.reduce((a, p) => a + p.size, 0)))} · ${esc(t('{n} page views', { n: selPics.reduce((a, p) => a + p.page, 0) }))}</p><div class="actions col">${bulkButtons(true)}</div></div>`;
      return;
    }
    const p = selPics[0];
    const f = p.folder ? folder(p.folder) : null;
    const left = p.expires ? daysUntil(p.expires) : null;
    const ro = offline() ? ' aria-disabled="true" title="' + esc(t('Needs a connection')) + '"' : '';
    pane.innerHTML = `<div class="pbody">
      ${WEB ? `<button type="button" class="sc-btn quiet pback" data-act="paneback">${I('chevs', 14).replace('<svg', '<svg style="transform:scaleX(-1)"')}<span>${esc(t('Back'))}</span></button>` : ''}
      <div class="bigpic"><span class="picwrap"><span class="pic tpic">${thumb(p)}</span>${p.strip ? '<span class="strip"><span class="strip-dot"></span><span>Made with <b>SkitchCraft</b></span></span>' : ''}</span></div>
      <h3 class="ptitle" title="${esc(p.title)}">${esc(p.title)}</h3>
      ${expSoon(p) ? `<div class="xnote"><span class="sc-chip warning">${I('clock', 12)}<span>${esc(t('Expires {date}', { date: shortDate(p.expires) }))}</span></span><p>${esc(t('Pro keeps links for as long as you subscribe.'))} <a href="#" class="sc-btn quiet link" data-act="plans">${esc(t('See plans'))}</a></p></div>` : ''}
      <div class="linkbox"><span>${link(p)}</span><button type="button" class="sc-btn quiet small" data-act="copy">${I('copy', 14)}<span>${esc(t('Copy link'))}</span></button></div>
      <div class="actions">${WEB ? `<button type="button" class="sc-btn primary" data-act="openapp">${I('open', 14)}<span>${esc(t('Open in SkitchCraft'))}</span></button><a class="sc-btn secondary" href="share-page.html" data-act="openpage">${I('globe', 14)}<span>${esc(t('Open the page'))}</span></a>` : `${p.editable ? `<button type="button" class="sc-btn primary" data-act="open">${I('pencil', 14)}<span>${esc(t('Open to edit'))}</span></button>` : ''}<button type="button" class="sc-btn secondary" data-act="openpage">${I('open', 14)}<span>${esc(t('Open the page'))}</span></button>`}</div>
      <dl class="facts-dl">
        <dt>${esc(t('Views'))}</dt><dd>${esc(t('{n} page views', { n: p.page }))}<br><span class="muted">${esc(t('{n} file views', { n: p.raw }))}</span></dd>
        <dt>${esc(t('Shared on'))}</dt><dd>${esc(fmtDate(p.shared))}</dd>
        <dt>${esc(t('Last viewed'))}</dt><dd>${p.viewed ? esc(fmtDate(p.viewed)) : esc(t('Not viewed yet'))}</dd>
        <dt>${esc(t('Expiry'))}</dt><dd>${p.expires ? `<span class="${expSoon(p) ? 'xsoon' : ''}">${esc(fmtDate(p.expires))}</span><br><span class="muted">${esc(relDays(left))}</span>` : esc(t('No expiry'))}</dd>
        <dt>${esc(t('The SkitchCraft strip'))}</dt><dd>${esc(p.strip ? t('Under the picture') : plan() === 'pro' ? t('Removed with Pro') : t('No strip'))}</dd>
        <dt>${esc(t('Size'))}</dt><dd>${esc(M.bytes(p.size))} · ${dims(p)} · ${p.fmt}</dd>
        <dt>${esc(t('Editable copy'))}</dt><dd>${esc(p.editable ? t('Kept, private to you') : t('Not kept'))}</dd>
        <dt>${esc(t('Folder'))}</dt><dd><button type="button" class="sc-btn quiet small fbtn" data-act="movemenu"${ro}>${I('folder', 14)}<span>${esc(f ? ancestors(f.id).map((x) => x.name).join(' › ') : t('No folder'))}</span>${I('chev', 12)}</button></dd>
        <dt>${esc(t('Tags'))}</dt><dd class="tagsdd">${p.tags.map((n) => chipTag(n, true)).join('')}<button type="button" class="sc-chip addtag" data-act="tagmenu"${ro}>${I('plus', 12)}<span>${esc(t('Add tag'))}</span></button></dd>
      </dl></div>`;
  }

  function bulkButtons(col) {
    const dis = offline() ? ` aria-disabled="true" title="${esc(t('Needs a connection'))}"` : '';
    return `<button type="button" class="sc-btn ${col ? 'secondary' : 'quiet'} small" data-act="movemenu"${dis}>${I('move', 14)}<span>${esc(t('Move to…'))}</span></button>
      <button type="button" class="sc-btn ${col ? 'secondary' : 'quiet'} small" data-act="tagmenu"${dis}>${I('tag', 14)}<span>${esc(t('Tag…'))}</span></button>
      <button type="button" class="sc-btn ${col ? 'secondary' : 'quiet'} small" data-act="copylinks">${I('copy', 14)}<span>${esc(t('Copy links'))}</span></button>
      <button type="button" class="sc-btn ${col ? 'danger' : 'quiet danger'} small" data-act="delete"${dis}>${I('trash', 14)}<span>${esc(t('Delete'))}</span></button>`;
  }

  function renderBulk() {
    const b = $('#lw-bulk');
    const n = S.sel.size;
    if (n < 2 || S.mode === 'loading') { b.hidden = true; b.innerHTML = ''; return; }
    b.hidden = false;
    b.innerHTML = `<span class="bcount">${esc(t('{n} selected', { n }))}</span><span class="bsep"></span>${bulkButtons(false)}<button type="button" class="sc-close" data-act="clearsel" aria-label="${esc(t('Clear selection'))}" title="${esc(t('Clear selection'))}">${I('x', 14)}</button>`;
    b.setAttribute('aria-label', t('Selection'));
  }

  function renderUndo() {
    const u = $('#lw-undo');
    if (!undo) { u.innerHTML = ''; u.classList.remove('on'); return; }
    u.classList.add('on');
    u.innerHTML = `<div class="undobar"><span>${esc(undo.msg())}</span><button type="button" class="sc-btn quiet small" data-act="undo">${esc(t('Undo'))}</button><i class="utime" style="animation-duration:${Math.max(0, undo.until - Date.now())}ms"></i></div>`;
  }

  function renderStatus() {
    const st = $('#lw-status');
    if (S.mode === 'loading') { st.innerHTML = `<span>${esc(t('Loading…'))}</span>`; return; }
    if (S.mode === 'error') { st.innerHTML = '<span></span>'; return; }
    const R = rows();
    const u = usage();
    let left = esc(t('{n} pictures', { n: R.total }));
    if (many() && R.more) left += ' · ' + esc(t('{n} loaded, more as you scroll', { n: S.loaded }));
    if (S.sel.size) left += ' · ' + esc(t('{n} selected', { n: S.sel.size }));
    const lvl = u.ratio >= 1 ? 'full' : u.ratio >= 0.8 ? 'warn' : '';
    st.innerHTML = `<span>${left}</span><span class="stmsg" id="lw-msg"></span><span class="minimeter ${lvl}" role="meter" aria-valuemin="0" aria-valuemax="${u.lim}" aria-valuenow="${u.used}" aria-valuetext="${esc(t('{used} of {limit} used', { used: M.bytes(u.used), limit: M.bytes(u.lim) }))}" aria-label="${esc(t('Storage'))}"><span class="mbar"><i style="--v:${Math.min(100, u.ratio * 100)}%"></i></span><span>${esc(t('{used} of {limit} used', { used: M.bytes(u.used), limit: M.bytes(u.lim) }))}</span></span>`;
  }

  function renderDialog() {
    const layer = $('#lw-dialog');
    if (!S.dialog) { layer.innerHTML = ''; layer.hidden = true; return; }
    layer.hidden = false;
    layer.innerHTML = `<div class="scrim">${folderDialog(S.dialog)}</div>`;
    const first = $('[data-act="dlgback"]', layer) || $('input[type=radio]:checked', layer) || $('button', layer);
    if (first) first.focus();
  }

  function drawer() {
    const w = $('#libwin');
    w.classList.toggle('drawer-open', !!S.drawer);
    const db = $('#lw-drawerbtn'); if (db) db.setAttribute('aria-expanded', String(!!S.drawer));
    if (S.drawer) { const f = $('#lw-side .srow'); if (f) f.focus(); }
  }
  function pagePane() {
    const w = $('#libwin');
    w.classList.toggle('pagepane', !!S.pagePane && phone());
    if (S.pagePane && phone()) { const b = $('#lw-pane .pback'); if (b) b.focus(); }
  }
  function renderAll() {
    $('#lw-title').textContent = t(WEB ? 'Library' : 'Cloud library');
    if (WEB) { $('#libwin').classList.toggle('phone', phone()); if (!phone()) { S.drawer = false; S.pagePane = false; } drawer(); pagePane(); }
    renderChips(); renderPath(); renderTools(); renderSide(); renderBanner(); renderItems(); renderPane(); renderBulk(); renderUndo(); renderStatus(); renderDialog();
  }
  const refresh = () => { renderSide(); renderPath(); renderTools(); renderBanner(); renderItems(); renderPane(); renderBulk(); renderStatus(); };

  // ---------- Delete-folder dialog (also used by the static frame) ----------
  function folderDialog(d) {
    const f = folder(d.id) || FOLDERS0.find((x) => x.id === d.id);
    const parent = f.parent ? (folder(f.parent) || FOLDERS0.find((x) => x.id === f.parent)).name : t('All pictures');
    const all = descendantIds(f.id);
    const nPics = (PICS.length ? PICS : makePics(40, 'free')).filter((p) => !p.gone && all.includes(p.folder)).length;
    const nDirect = (PICS.length ? PICS : makePics(40, 'free')).filter((p) => !p.gone && p.folder === f.id).length;
    const nFolders = kids(f.id).length || FOLDERS0.filter((x) => x.parent === f.id).length;
    if (d.step === 'confirm') {
      return `<div class="sheet w-440" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" aria-describedby="dlg-d">
        <div class="sheet-head"><h2 id="dlg-t">${esc(t('Delete {n} pictures for good?', { n: nPics }))}</h2></div>
        <div class="sheet-body" id="dlg-d"><div class="sc-banner danger"><span>${I('alert')}</span><div class="grow"><p>${esc(t('Their links stop working at once. People who open them see that the picture is gone.'))}</p><p>${esc(t('Editable copies are deleted too. This cannot be undone.'))}</p></div></div>
          <p class="muted">${esc(t('The folder “{name}” and the folders inside it are deleted as well.', { name: f.name }))}</p></div>
        <div class="sheet-foot"><span class="grow"></span><button type="button" class="sc-btn quiet" data-act="dlgback">${esc(t('Go back'))}</button><button type="button" class="sc-btn danger-fill" data-act="dlgdeleteall">${I('trash', 14)}<span>${esc(t('Delete {n} pictures', { n: nPics }))}</span></button></div></div>`;
    }
    const withPics = d.choice === 'all';
    return `<div class="sheet w-440" role="dialog" aria-modal="true" aria-labelledby="dlg-t">
      <div class="sheet-head"><h2 id="dlg-t">${esc(t('Delete the folder “{name}”?', { name: f.name }))}</h2><button type="button" class="sc-close" data-act="dlgcancel" aria-label="${esc(t('Close'))}">${I('x')}</button></div>
      <div class="sheet-body"><p class="muted cap">${esc(t('Pictures: {n}', { n: nDirect }))} · ${esc(t('Folders: {n}', { n: nFolders }))}</p>
        <div class="choices" role="radiogroup" aria-labelledby="dlg-t">
          <label class="choice${withPics ? '' : ' on'}"><input type="radio" name="dlgc-${d.static || 'x'}" value="move" ${withPics ? '' : 'checked'} data-act="dlgchoice"><span><b>${esc(t('Move what it holds to “{folder}”', { folder: parent }))}</b><span>${esc(t('No picture is deleted and no link changes. This is the usual choice.'))}</span></span></label>
          <label class="choice danger${withPics ? ' on' : ''}"><input type="radio" name="dlgc-${d.static || 'x'}" value="all" ${withPics ? 'checked' : ''} data-act="dlgchoice"><span><b>${esc(t('Delete the folder and its pictures'))}</b><span>${esc(t('{n} pictures and their links are deleted for good.', { n: nPics }))}</span></span></label>
        </div></div>
      <div class="sheet-foot"><span class="grow"></span><button type="button" class="sc-btn quiet" data-act="dlgcancel">${esc(t('Cancel'))}</button>${withPics ? `<button type="button" class="sc-btn danger" data-act="dlgnext">${esc(t('Delete folder and pictures…'))}</button>` : `<button type="button" class="sc-btn primary" data-act="dlgmove">${esc(t('Delete folder'))}</button>`}</div></div>`;
  }

  // ---------- Menus ----------
  let menuActs = [];
  let menuReturn = null;
  function menuHtml(items, sub) {
    return `<div class="menu${sub ? ' sub' : ''}" role="menu">` + items.map((it) => {
      if (it === '-') return '<div class="menu-sep" role="separator"></div>';
      if (it.head) return `<div class="menu-title" role="presentation">${esc(it.head)}</div>`;
      const i = menuActs.push(it) - 1;
      const role = it.check != null ? (it.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem';
      const checked = it.check != null ? ` aria-checked="${it.check}"` : '';
      const dis = it.disabled ? ' aria-disabled="true"' : '';
      const ic = it.check != null ? `<span class="mcheck">${it.check === true ? I('check', 14) : it.check === 'mixed' ? '<b>–</b>' : ''}</span>` : it.icon ? I(it.icon) : it.dot ? `<i class="gdot" style="--c:${it.dot}"></i>` : '<span class="mcheck"></span>';
      const right = it.sub ? `<span class="msub">${I('chevs', 12)}</span>` : it.kbd ? `<kbd>${it.kbd}</kbd>` : it.why ? `<span class="why">${esc(it.why)}</span>` : '';
      const inner = `<button type="button" class="menu-item${it.danger ? ' danger' : ''}" role="${role}" data-mi="${i}"${checked}${dis}${it.sub ? ' aria-haspopup="menu" aria-expanded="false"' : ''} tabindex="-1" style="${it.indent ? `padding-inline-start:${10 + it.indent * 14}px` : ''}">${ic}<span class="mlabel">${esc(it.label)}</span>${right}</button>`;
      return it.sub ? `<div class="has-sub" role="none">${inner}${menuHtml(it.sub, true)}</div>` : inner;
    }).join('') + '</div>';
  }
  function openMenu(items, at, opts) {
    closeMenu();
    menuActs = [];
    menuReturn = document.activeElement;
    const layer = $('#lw-menus');
    layer.innerHTML = menuHtml(items);
    const m = layer.firstElementChild;
    if (opts && opts.label) m.setAttribute('aria-label', opts.label);
    const wr = $('#libwin').getBoundingClientRect();
    let x, y;
    if (at.getBoundingClientRect) {
      const r = at.getBoundingClientRect();
      y = r.bottom - wr.top + 4;
      x = rtl() ? r.right - wr.left - m.offsetWidth : r.left - wr.left;
      if (at.setAttribute && at.hasAttribute('aria-expanded')) { at.setAttribute('aria-expanded', 'true'); m._btn = at; }
    } else { x = at.x - wr.left - (rtl() ? m.offsetWidth : 0); y = at.y - wr.top; }
    x = Math.max(6, Math.min(x, wr.width - m.offsetWidth - 6));
    y = Math.max(6, Math.min(y, wr.height - m.offsetHeight - 6));
    m.style.left = x + 'px'; m.style.top = y + 'px';
    // open submenus towards the side with room
    $$('.menu.sub', m).forEach((sm) => { if ((rtl() && x < sm.offsetWidth + 20) || (!rtl() && x + m.offsetWidth + 220 > wr.width)) sm.classList.add('flip'); });
    const first = $('.menu-item:not([aria-disabled="true"])', m);
    if (first) first.focus();
  }
  function closeMenu() {
    const layer = $('#lw-menus');
    if (!layer || !layer.firstElementChild) return;
    const m = layer.firstElementChild;
    if (m._btn) m._btn.setAttribute('aria-expanded', 'false');
    layer.innerHTML = '';
    if (menuReturn && document.contains(menuReturn)) menuReturn.focus({ preventScroll: true });
    menuReturn = null;
  }

  function folderTreeItems(onPick, opts) {
    const out = [{ label: t('No folder'), icon: 'image', check: opts.current === null ? true : false, radio: true, act: () => onPick(null) }];
    const walk = (parent, lvl) => kids(parent).forEach((f) => {
      const bad = opts.exclude && opts.exclude.includes(f.id);
      out.push({ label: f.name, icon: 'folder', indent: lvl, check: opts.current === f.id, radio: true, disabled: bad, act: () => onPick(f.id) });
      walk(f.id, lvl + 1);
    });
    walk(null, 0);
    return out;
  }
  function selectedPics() { return Array.from(S.sel).map(pic).filter((p) => p && !p.pending); }
  function tagItems(ps) {
    return TAGS.map((x) => {
      const n = ps.filter((p) => p.tags.includes(x.name)).length;
      return { label: x.name, dot: x.color, check: n === 0 ? false : n === ps.length ? true : 'mixed', keep: true, act: () => toggleTag(ps, x.name) };
    });
  }
  const ro = (it) => (offline() ? Object.assign(it, { disabled: true, why: t('Needs a connection') }) : it);
  function picMenu(p) {
    const ps = S.sel.has(p.id) ? selectedPics() : [p];
    const one = ps.length === 1;
    const items = [];
    if (one) {
      if (WEB) items.push({ label: t('Open in SkitchCraft'), icon: 'open', kbd: '↩', act: () => openApp(p) });
      else if (p.editable) items.push({ label: t('Open to edit'), icon: 'pencil', kbd: '↩', act: () => openItem(p.id) });
      items.push({ label: t('Open the page'), icon: WEB ? 'globe' : 'open', kbd: p.editable || WEB ? '' : '↩', act: () => say(t('Opening the page in your browser…')) });
      items.push('-');
      items.push({ label: t('Copy link'), icon: 'link', kbd: '⌘C', act: () => copyLinks(ps) });
      items.push({ label: t('Copy image link'), icon: 'image', act: () => say(t('Link copied')) });
      items.push('-');
      items.push(ro({ label: t('Rename'), icon: 'pencil', kbd: 'F2', act: () => startRename(p.id) }));
    } else {
      items.push({ head: t('{n} selected', { n: ps.length }) });
      items.push({ label: t('Copy links'), icon: 'copy', act: () => copyLinks(ps) });
      items.push('-');
    }
    items.push(ro({ label: t('Move to'), icon: 'move', sub: folderTreeItems((fid) => movePics(ps, fid), { current: one ? p.folder : undefined }) }));
    items.push(ro({ label: t('Tags'), icon: 'tag', sub: tagItems(ps) }));
    items.push('-');
    items.push(ro({ label: one ? t('Delete') : t('Delete {n} pictures', { n: ps.length }), icon: 'trash', kbd: '⌫', danger: true, act: () => deletePics(ps) }));
    return items;
  }
  function folderMenu(fid) {
    const f = folder(fid);
    return [
      { label: t('Open'), icon: 'folder', kbd: '↩', act: () => go({ type: 'folder', id: fid }) },
      ro({ label: t('New folder inside'), icon: 'folderplus', act: () => newFolder(fid) }),
      '-',
      ro({ label: t('Rename'), icon: 'pencil', kbd: 'F2', act: () => startFolderRename(fid) }),
      ro({ label: t('Move to'), icon: 'move', sub: folderTreeItems((to) => moveFolder(fid, to), { current: f.parent, exclude: descendantIds(fid) }) }),
      '-',
      ro({ label: t('Delete folder…'), icon: 'trash', danger: true, act: () => { S.dialog = { id: fid, choice: 'move' }; renderDialog(); } }),
    ];
  }
  function arrangeMenu() {
    const a = [['none', 'None'], ['folder', 'Folder'], ['tag', 'Tag'], ['month', 'Month'], ['kind', 'Kind']];
    const s = [['title', 'Title'], ['shared', 'Shared on'], ['viewed', 'Last viewed'], ['views', 'Views'], ['size', 'Size'], ['expires', 'Expiry']];
    return [{ head: t('Arrange by') }].concat(a.map(([k, l]) => ({ label: t(l), check: S.arrange === k, radio: true, act: () => { S.arrange = k; refresh(); } })),
      ['-', { head: t('Sort by') }], s.map(([k, l]) => ({ label: t(l), check: S.sort.key === k, radio: true, act: () => setSort(k, S.sort.key === k ? S.sort.dir : (k === 'title' ? 1 : -1)) })),
      ['-', { label: t('Ascending'), check: S.sort.dir > 0, radio: true, act: () => setSort(S.sort.key, 1) }, { label: t('Descending'), check: S.sort.dir < 0, radio: true, act: () => setSort(S.sort.key, -1) }]);
  }
  function columnsMenu() {
    return [{ head: t('Columns') }].concat(Object.keys(COLS).map((k) => ({
      label: t(COLS[k].label), check: S.cols.includes(k), disabled: k === 'title', keep: true,
      act: () => { if (S.cols.includes(k)) S.cols = S.cols.filter((c) => c !== k); else { const order = Object.keys(COLS); S.cols.push(k); S.cols.sort((a, b) => order.indexOf(a) - order.indexOf(b)); } refresh(); },
    })), ['-', { label: t('Drag a column header to move it'), icon: 'columns', disabled: true }]);
  }

  // ---------- Actions ----------
  function say(msg) {
    $('#lw-live').textContent = '';
    setTimeout(() => { $('#lw-live').textContent = msg; }, 30);
    const m = $('#lw-msg');
    if (m) { m.textContent = msg; m.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => m.classList.remove('on'), 2600); }
  }
  function go(sc) {
    if (S.renaming) commitRename();
    S.scope = sc; S.loaded = 100; S.sel.clear(); S.focus = null; S.anchor = null;
    if (S.drawer) { S.drawer = false; drawer(); }
    S.pagePane = false; pagePane();
    if (sc.type === 'folder') ancestors(sc.id).slice(0, -1).forEach((f) => S.expanded.add(f.id));
    refresh();
  }
  function setSort(k, dir) { S.sort = { key: k, dir }; S.sortTouched = true; refresh(); }
  function openItem(id) {
    if (id.startsWith('F:')) { go({ type: 'folder', id: id.slice(2) }); return; }
    const p = pic(id);
    if (!p || p.pending) return;
    if (WEB) { openApp(p); return; }
    say(p.editable ? t('Opening the editable copy of “{title}”…', { title: p.title }) : t('Opening the page in your browser…'));
  }
  /** Follows skitchcraft://cloud/open?id=…; when nothing answers, the fallback banner shows after a moment (§3.6). */
  function openApp(p) {
    if (!p) return;
    say(t('Opening “{title}” in SkitchCraft…', { title: p.title }));
    clearTimeout(openApp.t);
    openApp.t = setTimeout(() => { S.banner = 'noapp'; S.noapp = p; renderBanner(); }, 1600);
  }
  function copyLinks(ps) { say(ps.length > 1 ? t('{n} links copied', { n: ps.length }) : t('Link copied')); }
  function movePics(ps, fid) {
    if (offline()) { say(t('Needs a connection')); return; }
    ps.forEach((p) => { p.folder = fid; });
    say(t('{n} pictures moved to {folder}', { n: ps.length, folder: fid ? folder(fid).name : t('No folder') }));
    refresh();
  }
  function moveFolder(fid, to) { folder(fid).parent = to; if (to) S.expanded.add(to); say(t('Folder moved')); refresh(); }
  function toggleTag(ps, name) {
    const all = ps.every((p) => p.tags.includes(name));
    ps.forEach((p) => { if (all) p.tags = p.tags.filter((x) => x !== name); else if (!p.tags.includes(name)) p.tags.push(name); });
    say(all ? t('Tag {name} removed', { name }) : t('Tag {name} added', { name }));
    refresh();
  }
  function startUndo(msg, commit, restore) {
    if (undo) { clearTimeout(undo.timer); undo.commit(); }
    undo = { msg, commit, restore, until: Date.now() + 5000 };
    undo.timer = setTimeout(() => { undo.commit(); undo = null; renderUndo(); refresh(); }, 5000);
    renderUndo();
  }
  function deletePics(ps) {
    if (offline()) { say(t('Needs a connection')); return; }
    const folders = Array.from(S.sel).filter((id) => id.startsWith('F:'));
    if (!ps.length && folders.length) { S.dialog = { id: folders[0].slice(2), choice: 'move' }; renderDialog(); return; }
    if (!ps.length) return;
    const list = itemRows().map((r) => r.id);
    const last = list.indexOf(ps[ps.length - 1].id);
    const next = list.slice(last + 1).find((id) => !ps.some((p) => p.id === id)) || list.slice(0, last).reverse().find((id) => !ps.some((p) => p.id === id));
    ps.forEach((p) => { p.pending = true; });
    S.sel.clear(); S.focus = next || null; S.anchor = S.focus; if (S.focus) S.sel.add(S.focus);
    startUndo(() => (ps.length > 1 ? t('{n} pictures deleted.', { n: ps.length }) : t('“{title}” deleted.', { title: ps[0].title })),
      () => ps.forEach((p) => { p.gone = true; p.pending = false; }),
      () => ps.forEach((p) => { p.pending = false; }));
    refresh();
    $('#lw-items').focus({ preventScroll: true });
  }
  function startRename(id) {
    if (offline()) { say(t('Needs a connection')); return; }
    if (id.startsWith('F:')) { startFolderRename(id.slice(2)); return; }
    S.renaming = id; renderItems();
  }
  function commitRename(cancel) {
    const inp = $('input[data-rename]');
    const id = S.renaming;
    S.renaming = null;
    if (inp && !cancel) {
      const v = inp.value.trim();
      if (v) { if (id.startsWith('F:')) folder(id.slice(2)).name = v; else pic(id).title = v; }
    }
    refresh();
    $('#lw-items').focus({ preventScroll: true });
  }
  function startFolderRename(fid) { S.renamingFolder = fid; ancestors(fid).slice(0, -1).forEach((f) => S.expanded.add(f.id)); renderSide(); const i = $('input[data-rename-folder]'); if (i) { i.focus(); i.select(); } }
  function commitFolderRename(cancel) {
    const inp = $('input[data-rename-folder]');
    const fid = S.renamingFolder;
    S.renamingFolder = null;
    if (inp && !cancel && inp.value.trim()) folder(fid).name = inp.value.trim();
    refresh();
    const ti = $('#tf-' + fid); if (ti) ti.focus();
  }
  function newFolder(parent) {
    if (offline()) { say(t('Needs a connection')); return; }
    const id = 'n' + Date.now();
    FOLDERS.push({ id, name: t('New folder'), parent: parent || null });
    if (parent) S.expanded.add(parent);
    refresh();
    startFolderRename(id);
  }
  function selectOnly(id) { S.sel.clear(); S.sel.add(id); S.anchor = id; S.focus = id; }
  function selectRange(id) {
    const ids = itemRows().map((r) => r.id);
    const a = ids.indexOf(S.anchor), b = ids.indexOf(id);
    if (a < 0) { selectOnly(id); return; }
    S.sel.clear();
    ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => { if (!(pic(x) && pic(x).pending)) S.sel.add(x); });
    S.focus = id;
  }
  function afterSelect() {
    renderItems(); renderPane(); renderBulk(); renderStatus();
    scrollToFocus(false);
  }
  /** Keeps the focused item in view, inside the content only (never scrolls the page). */
  function scrollToFocus(center) {
    const el = S.focus && $('#it-' + S.focus.replace(':', '_'));
    const sc = $('#lw-scroll');
    if (!el || !sc) return;
    const head = view() === 'details' ? 30 : 0;
    const r = el.getBoundingClientRect(), b = sc.getBoundingClientRect();
    if (center) sc.scrollTop += r.top - b.top - b.height / 2 + r.height / 2;
    else if (r.top < b.top + head) sc.scrollTop -= b.top + head - r.top;
    else if (r.bottom > b.bottom) sc.scrollTop += r.bottom - b.bottom;
  }

  // ---------- Events ----------
  function bind() {
    const win = $('#libwin');
    const items = $('#lw-items');

    win.addEventListener('click', (e) => {
      const mi = e.target.closest('.menu-item');
      if (mi) {
        const it = menuActs[+mi.dataset.mi];
        if (!it || it.disabled) return;
        if (it.sub) { mi.parentElement.classList.toggle('open'); return; }
        if (it.keep) { it.act(); const ps = selectedPics(); if (mi.getAttribute('role') === 'menuitemcheckbox') { const nx = it.check === true ? false : true; it.check = nx; mi.setAttribute('aria-checked', String(nx)); mi.querySelector('.mcheck').innerHTML = nx ? I('check', 14) : ''; } void ps; return; }
        closeMenu(); it.act(); return;
      }
      if (!e.target.closest('.menu')) closeMenu();
      const g = e.target.closest('[data-go]');
      if (g && !e.target.closest('[data-act="toggle"]')) { go(JSON.parse(g.dataset.go)); return; }
      const ti = e.target.closest('[role="treeitem"]');
      if (ti && !e.target.closest('input')) {
        e.stopPropagation();
        const fid = ti.dataset.fid;
        if (e.target.closest('[data-act="toggle"]')) { S.expanded.has(fid) ? S.expanded.delete(fid) : S.expanded.add(fid); renderSide(); $('#tf-' + fid).focus(); return; }
        go({ type: 'folder', id: fid }); const n = $('#tf-' + fid); if (n) n.focus(); return;
      }
      const v = e.target.closest('[data-view]');
      if (v) { S.views[viewKey()] = v.dataset.view; refresh(); $(`[data-view="${v.dataset.view}"]`).focus(); return; }
      const so = e.target.closest('[data-sort]');
      if (so) { const k = so.dataset.sort; setSort(k, S.sort.key === k ? -S.sort.dir : (k === 'title' ? 1 : -1)); return; }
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
        case 'movemenu': openMenu(folderTreeItems((fid) => movePics(ps, fid), { current: ps.length === 1 ? ps[0].folder : undefined }), a, { label: t('Move to') }); break;
        case 'tagmenu': openMenu(tagItems(ps), a, { label: t('Tags') }); break;
        case 'untag': { const p = ps[0]; if (p) { p.tags = p.tags.filter((x) => x !== a.dataset.tag); say(t('Tag {name} removed', { name: a.dataset.tag })); refresh(); } break; }
        case 'copy': copyLinks(ps); break;
        case 'copylinks': copyLinks(ps); break;
        case 'delete': deletePics(ps); break;
        case 'clearsel': S.sel.clear(); afterSelect(); break;
        case 'undo': if (undo) { clearTimeout(undo.timer); undo.restore(); undo = null; renderUndo(); refresh(); say(t('Restored')); items.focus(); } break;
        case 'open': if (ps[0]) openItem(ps[0].id); break;
        case 'openapp': openApp(ps[0]); break;
        case 'paneback': S.pagePane = false; pagePane(); break;
        case 'drawer': S.drawer = !S.drawer; drawer(); break;
        case 'dlfile': say(t('Downloading…')); break;
        case 'getapp': e.preventDefault(); say(t('Opening the download page…')); break;
        case 'openpage': if (WEB) { e.preventDefault(); } say(t('Opening the page in your browser…')); break;
        case 'openfolder': go({ type: 'folder', id: a.dataset.id }); break;
        case 'newfolder': newFolder(S.scope.type === 'folder' ? S.scope.id : null); break;
        case 'plans': e.preventDefault(); say(t('Opening the plans…')); break;
        case 'freeup': S.scope = { type: 'all' }; S.q = ''; S.views['all:'] = 'details'; S.sort = { key: 'size', dir: -1 }; S.sortTouched = true; S.sel.clear(); refresh(); say(t('Largest pictures first')); break;
        case 'retry': setMode('loading', true); setTimeout(() => setMode('free', true), 1200); break;
        case 'retrymove': (S.failed || []).forEach((id) => { pic(id).folder = 'f5'; }); S.banner = 'moved'; refresh(); say(t('All {n} moved to {folder}.', { n: 40, folder: folder('f5').name })); break;
        case 'showfailed': { const ids = S.failed || []; S.scope = { type: 'all' }; refresh(); S.sel = new Set(ids); S.focus = ids[0]; S.anchor = ids[0]; afterSelect(); scrollToFocus(true); break; }
        case 'closebanner': S.banner = null; renderBanner(); break;
        case 'closeexp': S.expiryNoteClosed = true; renderBanner(); break;
        case 'clearfilters': S.q = ''; $('#lw-q').value = ''; go({ type: 'all' }); break;
        case 'dlgcancel': S.dialog = null; renderDialog(); break;
        case 'dlgnext': S.dialog.step = 'confirm'; renderDialog(); break;
        case 'dlgback': S.dialog.step = null; renderDialog(); break;
        case 'dlgmove': folderDelete(false); break;
        case 'dlgdeleteall': folderDelete(true); break;
        case 'noop': e.preventDefault(); break;
      }
    }

    function folderDelete(withPics) {
      const fid = S.dialog.id;
      const f = folder(fid);
      const all = descendantIds(fid);
      S.dialog = null; renderDialog();
      if (withPics) {
        live().filter((p) => all.includes(p.folder)).forEach((p) => { p.gone = true; });
        FOLDERS = FOLDERS.filter((x) => !all.includes(x.id));
        if (S.scope.type === 'folder' && all.includes(S.scope.id)) S.scope = { type: 'all' };
        S.sel.clear(); refresh(); say(t('Folder and pictures deleted'));
        return;
      }
      const moved = live().filter((p) => p.folder === fid);
      const sub = kids(fid);
      moved.forEach((p) => { p.folder = f.parent; });
      sub.forEach((x) => { x.parent = f.parent; });
      FOLDERS = FOLDERS.filter((x) => x.id !== fid);
      if (S.scope.type === 'folder' && S.scope.id === fid) S.scope = f.parent ? { type: 'folder', id: f.parent } : { type: 'all' };
      S.sel.clear();
      startUndo(() => t('Folder “{name}” deleted. What it held moved up.', { name: f.name }), () => {}, () => {
        FOLDERS.push(f); moved.forEach((p) => { p.folder = fid; }); sub.forEach((x) => { x.parent = fid; });
      });
      refresh();
    }

    // selection with the mouse
    items.addEventListener('mousedown', (e) => {
      if (e.target.closest('input')) return;
      const el = e.target.closest('[data-id]');
      if (el && e.target.closest('[data-act="openapp"]')) { e.preventDefault(); selectOnly(el.dataset.id); afterSelect(); openApp(pic(el.dataset.id)); S._oapp = true; return; }
      if (!el) { if (e.button === 0 && !e.target.closest('.dt-head')) startMarquee(e); return; }
      const id = el.dataset.id;
      if (pic(id) && pic(id).pending) return;
      if (e.button === 2) { if (!S.sel.has(id)) selectOnly(id); afterSelect(); return; }
      if (e.shiftKey) selectRange(id);
      else if (e.metaKey || e.ctrlKey) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); S.anchor = id; S.focus = id; } else if (!S.sel.has(id) || S.sel.size === 1) selectOnly(id);
      else { S.focus = id; S._clickOnly = id; }
      afterSelect();
      setTimeout(() => items.focus({ preventScroll: true }), 0);
    });
    items.addEventListener('mouseup', (e) => {
      const el = e.target.closest('[data-id]');
      if (S._oapp) { S._oapp = false; return; }
      if (phone() && el && pic(el.dataset.id) && !e.shiftKey && !e.metaKey && !e.ctrlKey) { S.pagePane = true; setTimeout(pagePane, 0); }
      if (S._clickOnly && el && el.dataset.id === S._clickOnly && !S._dragging) { selectOnly(S._clickOnly); afterSelect(); }
      S._clickOnly = null;
    });
    items.addEventListener('dblclick', (e) => { const el = e.target.closest('[data-id]'); if (el && !e.target.closest('input')) openItem(el.dataset.id); });
    win.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('#lw-items [data-id]');
      const ti = e.target.closest('[role="treeitem"]');
      if (!el && !ti) return;
      e.preventDefault();
      if (ti && !el) { openMenu(folderMenu(ti.dataset.fid), { x: e.clientX, y: e.clientY }, { label: folder(ti.dataset.fid).name }); return; }
      const id = el.dataset.id;
      if (id.startsWith('F:')) openMenu(folderMenu(id.slice(2)), { x: e.clientX, y: e.clientY });
      else if (!pic(id).pending) openMenu(picMenu(pic(id)), { x: e.clientX, y: e.clientY });
    });

    // keyboard in the content
    items.addEventListener('keydown', (e) => {
      if (e.target.matches('input[data-rename]')) {
        if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
        if (e.key === 'Escape') { e.preventDefault(); commitRename(true); }
        e.stopPropagation(); return;
      }
      const ids = itemRows().filter((r) => !(r.p && r.p.pending)).map((r) => r.id);
      if (!ids.length) return;
      let i = ids.indexOf(S.focus);
      const mod = e.metaKey || e.ctrlKey;
      const v = view();
      let step = 0;
      let cols = 1;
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
      if (step) {
        e.preventDefault();
        const ni = i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + step));
        const id = ids[ni];
        if (e.shiftKey) selectRange(id); else if (mod) S.focus = id; else selectOnly(id);
        afterSelect(); return;
      }
      const cur = S.focus;
      if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); S.sel = new Set(ids); if (!S.focus) S.focus = ids[0]; afterSelect(); say(t('{n} selected', { n: ids.length })); return; }
      if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); const ps = selectedPics(); if (ps.length) copyLinks(ps); return; }
      if (e.key === ' ' && cur) { e.preventDefault(); if (mod) { S.sel.has(cur) ? S.sel.delete(cur) : S.sel.add(cur); afterSelect(); return; } S.pane = !S.pane; renderPane(); renderTools(); return; }
      if (e.key === 'Enter' && cur) { e.preventDefault(); openItem(cur); return; }
      if (e.key === 'F2' && cur) { e.preventDefault(); startRename(cur); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel.size) { e.preventDefault(); deletePics(selectedPics()); return; }
      if (e.key === 'Escape') { S.sel.clear(); afterSelect(); return; }
      if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && cur) {
        e.preventDefault();
        const el = $('#it-' + cur.replace(':', '_'));
        const r = el.getBoundingClientRect();
        openMenu(cur.startsWith('F:') ? folderMenu(cur.slice(2)) : picMenu(pic(cur)), { x: rtl() ? r.right - 40 : r.left + 40, y: r.bottom });
      }
    });
    items.addEventListener('focus', () => { if (!S.focus) { const r = itemRows()[0]; if (r) { S.focus = r.id; renderItems(); } } });
    items.addEventListener('focusout', (e) => { if (e.target.matches('input[data-rename]') && S.renaming) commitRename(); });

    // keyboard in the sidebar tree
    $('#lw-side').addEventListener('keydown', (e) => {
      if (e.target.matches('input[data-rename-folder]')) {
        if (e.key === 'Enter') { e.preventDefault(); commitFolderRename(); }
        if (e.key === 'Escape') { e.preventDefault(); commitFolderRename(true); }
        e.stopPropagation(); return;
      }
      const ti = e.target.closest('[role="treeitem"]');
      if (!ti) return;
      const all = $$('[role="treeitem"]', $('#lw-side')).filter((x) => x.offsetParent);
      const i = all.indexOf(ti);
      const fid = ti.dataset.fid;
      const inK = rtl() ? 'ArrowLeft' : 'ArrowRight', outK = rtl() ? 'ArrowRight' : 'ArrowLeft';
      const move = (el) => { if (!el) return; all.forEach((x) => { x.tabIndex = -1; }); el.tabIndex = 0; el.focus(); };
      if (e.key === 'ArrowDown') { e.preventDefault(); move(all[i + 1]); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(all[i - 1]); }
      else if (e.key === inK) { e.preventDefault(); if (kids(fid).length && !S.expanded.has(fid)) { S.expanded.add(fid); renderSide(); $('#tf-' + fid).focus(); } else if (kids(fid).length) move($('#tf-' + kids(fid)[0].id)); }
      else if (e.key === outK) { e.preventDefault(); if (S.expanded.has(fid) && kids(fid).length) { S.expanded.delete(fid); renderSide(); $('#tf-' + fid).focus(); } else if (folder(fid).parent) move($('#tf-' + folder(fid).parent)); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go({ type: 'folder', id: fid }); const n = $('#tf-' + fid); if (n) { n.tabIndex = 0; n.focus(); } }
      else if (e.key === 'F2') { e.preventDefault(); startFolderRename(fid); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (!offline()) { S.dialog = { id: fid, choice: 'move' }; renderDialog(); } }
    });
    $('#lw-side').addEventListener('focusout', (e) => { if (e.target.matches('input[data-rename-folder]') && S.renamingFolder) commitFolderRename(); });

    // view switch arrows
    $('#lw-view').addEventListener('keydown', (e) => {
      const ks = ['list', 'details', 'preview'];
      const i = ks.indexOf(view());
      let n = null;
      if (e.key === (rtl() ? 'ArrowLeft' : 'ArrowRight') || e.key === 'ArrowDown') n = ks[(i + 1) % 3];
      if (e.key === (rtl() ? 'ArrowRight' : 'ArrowLeft') || e.key === 'ArrowUp') n = ks[(i + 2) % 3];
      if (n) { e.preventDefault(); S.views[viewKey()] = n; refresh(); $(`[data-view="${n}"]`).focus(); }
    });

    // menus: keyboard
    $('#lw-menus').addEventListener('keydown', (e) => {
      const mi = e.target.closest('.menu-item');
      if (!mi) return;
      const menu = mi.closest('.menu');
      const list = $$(':scope > .menu-item, :scope > .has-sub > .menu-item', menu).filter((x) => x.getAttribute('aria-disabled') !== 'true');
      const i = list.indexOf(mi);
      const inK = rtl() ? 'ArrowLeft' : 'ArrowRight', outK = rtl() ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
      else if (e.key === inK && mi.parentElement.classList.contains('has-sub')) { e.preventDefault(); mi.parentElement.classList.add('open'); mi.setAttribute('aria-expanded', 'true'); const f = $('.menu.sub .menu-item:not([aria-disabled="true"])', mi.parentElement); if (f) f.focus(); }
      else if (e.key === outK && menu.classList.contains('sub')) { e.preventDefault(); const h = menu.parentElement; h.classList.remove('open'); h.firstElementChild.setAttribute('aria-expanded', 'false'); h.firstElementChild.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
      else if (e.key === 'Tab') closeMenu();
    });
    $('#lw-menus').addEventListener('mouseover', (e) => {
      const mi = e.target.closest('.menu-item');
      if (mi && mi.getAttribute('aria-disabled') !== 'true') mi.focus({ preventScroll: true });
    });
    $('#lw-dialog').addEventListener('change', (e) => {
      if (e.target.matches('[data-act="dlgchoice"]')) { S.dialog.choice = e.target.value; renderDialog(); }
    });
    $('#lw-dialog').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { S.dialog = null; renderDialog(); $('#lw-items').focus(); }
      if (e.key === 'Tab') { // trap focus
        const f = $$('button, input:checked', $('#lw-dialog'));
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('#lw-menus')) { if ($('#lw-menus').firstElementChild && !e.target.closest('[aria-haspopup]')) closeMenu(); } });

    // search as you type
    $('#lw-q').addEventListener('input', (e) => { S.q = e.target.value; S.sel.clear(); S.focus = null; renderItems(); renderPane(); renderBulk(); renderStatus(); });
    $('#lw-q').addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); e.target.value = ''; S.q = ''; refresh(); } if (e.key === 'ArrowDown') { e.preventDefault(); items.focus(); } });
    $('#lw-panebtn').addEventListener('click', () => { S.pane = !S.pane; renderPane(); renderTools(); });
    $('#lw-extra').addEventListener('input', (e) => { if (e.target.dataset.act === 'tile') { S.tile = +e.target.value; items.style.setProperty('--tile', S.tile + 'px'); } });
    $('#lw-extra').addEventListener('change', (e) => { if (e.target.dataset.act === 'tile') renderItems(); });

    // paging (1,000 items)
    $('#lw-scroll').addEventListener('scroll', (e) => {
      const el = e.target;
      if (!many() || S.loadingMore || !rows().more) return;
      if (el.scrollTop + el.clientHeight > el.scrollHeight - 160) {
        S.loadingMore = true;
        setTimeout(() => { S.loaded += 100; S.loadingMore = false; renderItems(); renderStatus(); }, 500);
      }
    });

    // drag and drop: pictures onto folders, tags, path parts; folders onto folders
    let dragIds = [];
    win.addEventListener('dragstart', (e) => {
      const el = e.target.closest && e.target.closest('#lw-items [data-id], [role="treeitem"]');
      if (!el || offline()) { e.preventDefault(); return; }
      S._dragging = true;
      if (el.matches('[role="treeitem"]')) dragIds = ['F:' + el.dataset.fid];
      else { const id = el.dataset.id; if (!S.sel.has(id)) { selectOnly(id); afterSelect(); } dragIds = Array.from(S.sel); }
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragIds.join(','));
      const gh = document.createElement('div');
      gh.className = 'dragghost';
      gh.textContent = dragIds.length > 1 ? t('{n} pictures', { n: dragIds.length }) : (pic(dragIds[0]) ? pic(dragIds[0]).title : folder(dragIds[0].slice(2)).name);
      document.body.append(gh);
      e.dataTransfer.setDragImage(gh, 10, 10);
      setTimeout(() => gh.remove(), 0);
      win.classList.add('dragging');
    });
    win.addEventListener('dragend', () => { S._dragging = false; win.classList.remove('dragging'); $$('.drop', win).forEach((x) => x.classList.remove('drop')); });
    const target = (e) => e.target.closest && e.target.closest('[data-drop-folder], [data-drop-tag], #lw-items .isfolder');
    win.addEventListener('dragover', (e) => {
      const el = target(e);
      $$('.drop', win).forEach((x) => { if (x !== el) x.classList.remove('drop'); });
      if (!el) return;
      if (el.dataset.dropTag && dragIds.some((x) => x.startsWith('F:'))) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('drop');
    });
    win.addEventListener('drop', (e) => {
      const el = target(e);
      if (!el) return;
      e.preventDefault();
      el.classList.remove('drop');
      win.classList.remove('dragging'); S._dragging = false;
      const ps = dragIds.map(pic).filter(Boolean);
      const fs = dragIds.filter((x) => x.startsWith('F:')).map((x) => x.slice(2));
      if (el.dataset.dropTag) { const name = el.dataset.dropTag; ps.forEach((p) => { if (!p.tags.includes(name)) p.tags.push(name); }); say(t('Tag {name} added', { name })); refresh(); return; }
      const raw = el.dataset.dropFolder || (el.dataset.id || '').slice(2);
      const to = raw === 'root' ? null : raw;
      fs.forEach((fid) => { if (fid !== to && !descendantIds(fid).includes(to)) folder(fid).parent = to; });
      if (ps.length) movePics(ps, to); else refresh();
    });

    // selection rectangle (Preview)
    function startMarquee(e) {
      if (view() !== 'preview') { if (!e.shiftKey && !e.metaKey && !e.ctrlKey) { S.sel.clear(); afterSelect(); } return; }
      const sc = $('#lw-scroll');
      const r0 = sc.getBoundingClientRect();
      const x0 = e.clientX - r0.left + sc.scrollLeft, y0 = e.clientY - r0.top + sc.scrollTop;
      const box = document.createElement('div');
      box.className = 'marquee';
      sc.append(box);
      const base = e.metaKey || e.ctrlKey || e.shiftKey ? new Set(S.sel) : new Set();
      if (!base.size) { S.sel.clear(); }
      const tiles = $$('.tile[data-id]', items).map((el) => ({ el, id: el.dataset.id, r: el.getBoundingClientRect() }));
      const mv = (ev) => {
        const x1 = ev.clientX - r0.left + sc.scrollLeft, y1 = ev.clientY - r0.top + sc.scrollTop;
        const L = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
        Object.assign(box.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px' });
        const sel = new Set(base);
        tiles.forEach((tl) => {
          const tx = tl.r.left - r0.left + sc.scrollLeft, ty = tl.r.top - r0.top + sc.scrollTop;
          if (tx < L + W && tx + tl.r.width > L && ty < T + H && ty + tl.r.height > T) sel.add(tl.id);
          tl.el.classList.toggle('sel', sel.has(tl.id));
        });
        S.sel = sel;
      };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); box.remove(); S.focus = Array.from(S.sel)[0] || null; S.anchor = S.focus; afterSelect(); items.focus({ preventScroll: true }); };
      document.addEventListener('mousemove', mv);
      document.addEventListener('mouseup', up);
    }
  }

  // ---------- Page state selector ----------
  function setMode(m, keepSelect) {
    S.mode = m;
    if (!keepSelect) { const s = $('#mk-state'); if (s) s.value = m; } else { const s = $('#mk-state'); if (s && m !== 'loading') s.value = m; }
    reset();
    renderAll();
    scrollToFocus(true);
  }

  // ---------- Static frame: delete-folder dialog and context menus ----------
  function renderStatic() {
    const host = $('#static-frames');
    if (!host) return;
    const savedActs = menuActs;
    const saved = [PICS, FOLDERS, TAGS, S.mode, S.sel];
    menuActs = [];
    S.mode = 'free'; PICS = makePics(40, 'free'); FOLDERS = FOLDERS0.map((f) => ({ ...f })); TAGS = TAGS0.map((x) => ({ ...x })); S.sel = new Set();
    const p = PICS[2];
    const pm = picMenu(p);
    const fm = folderMenu('f3');
    $('#sf-d1').innerHTML = folderDialog({ id: 'f3', choice: 'move', static: 1 });
    $('#sf-d2').innerHTML = folderDialog({ id: 'f3', choice: 'all', static: 2 });
    $('#sf-d3').innerHTML = folderDialog({ id: 'f3', step: 'confirm', static: 3 });
    $('#sf-m1').innerHTML = menuHtml(pm);
    $('#sf-m2').innerHTML = menuHtml(fm);
    const moveSub = $('#sf-m1 .has-sub');
    if (moveSub) moveSub.classList.add('open');
    $$('#static-frames button, #static-frames input').forEach((b) => { b.tabIndex = -1; b.removeAttribute('data-act'); });
    $$('#static-frames .sheet').forEach((s) => s.removeAttribute('aria-modal'));
    menuActs = savedActs;
    [PICS, FOLDERS, TAGS, S.mode, S.sel] = saved;
  }

  // ---------- Init ----------
  function init() {
    const sel = $('#mk-state');
    if (sel) {
      sel.value = S.mode;
      sel.addEventListener('change', () => setMode(sel.value));
    }
    reset();
    bind();
    renderAll();
    scrollToFocus(true);
    renderStatic();
    M.onApply(() => { renderAll(); renderStatic(); });
  }
  init();
})();
