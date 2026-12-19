/* Shared script of the cloud mock-ups: toolbar (theme, direction, language, motion), language samples, figures,
   fake app window and icons. Plain JS, no build step, no network.

   Principle 6 of #287: no figure is written in a text. Every price, size, count and date below comes from the fake
   `config` (what the service will send in GET /config and GET /account), formatted with Intl in the page language.
   Texts carry placeholders: <span data-i18n data-args="price:pro.year">{price} a year</span>. */
(function () {
  'use strict';

  // ---------- The fake service answer ----------
  const config = {
    currency: 'EUR',
    plans: [
      { id: 'free', name: 'Free', prices: null, storage: 250e6, strip: true, inactiveMonths: 12 },
      { id: 'pro', name: 'Pro', prices: { month: 3.99, year: 39 }, storage: 50e9, strip: false },
    ],
    extraPlan: { id: 'studio', name: 'Studio', fake: true, prices: { month: 9.99, year: 99 }, storage: 500e9, strip: false },
    graceDays: 14,
    resendAfterSec: 30,
    codeMinutes: 10,
    account: {
      email: 'ana@example.com',
      merged: 12, mergedHere: 3, pictures: 52, stripPending: 40, triesLeft: 3,
      usage: { normal: 120e6, warn: 205e6, full: 250e6, grace: 280e6, pro: 3.1e9 },
      dates: { shared: '2026-12-18', proEnd: '2027-03-03', renew: '2027-12-19', erase: '2027-01-18', seenPc: '2026-12-16' },
    },
    upload: { done: 1.2e6, total: 1.9e6, editableDone: 1.6e6, editableTotal: 4.1e6 },
    views: { page: 24, file: 3 },
    retryAfterSec: 42,
    countdown: 581, resendIn: 24,
    // web pages (mission 0.4c)
    limits: { bytes: 25e6, megapixels: 100, perHour: 30, perDay: 200 },
    page: { slug: 'k7Qm2x', bytes: 412e3, w: 1600, h: 960, sharedDaysAgo: 3, expires: '2027-12-16', lastViewed: '2026-12-16' },
    request: { device: 'MacBook Air (Ana)', system: 'macOS', at: '2026-12-19T09:42:00', ip: null },
    storage: { pictures: 86e6, editable: 34e6 },
    // mails (mission 0.4d): what the service knows when it sends each mail
    mail: {
      from: 'account@skitchcraft.com', sentAt: '2026-12-19T09:42:00',
      code: '482913',
      expiryNotice: [30, 7], // days before the expiry date
      expiring30: [{ title: 'bug-report.png', expires: '2027-01-18' }, { title: 'Onboarding step 3', expires: '2027-01-18' }, { title: 'Invoice layout v2', expires: '2027-01-18' }],
      expiring7: [{ title: 'Sprint review notes', expires: '2026-12-26' }],
      paymentRetry: '2026-12-22',
      graceLeftDays: 3,
    },
  };
  window.mockConfig = config;

  // ---------- State: theme, dir, lang, motion ----------
  const root = document.documentElement;
  const q = new URLSearchParams(location.search);
  const saved = JSON.parse(localStorage.getItem('sc-mockup') || '{}');
  const state = {
    theme: q.get('theme') || saved.theme || 'light',
    lang: q.get('lang') || saved.lang || 'en',
    dir: q.get('dir') || saved.dir || null,
    motion: q.get('motion') || saved.motion || 'normal',
    width: q.get('width') || saved.width || 'desktop',
  };
  if (!state.dir) state.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  function save() { localStorage.setItem('sc-mockup', JSON.stringify(state)); }

  // ---------- Formatting (Intl, page language) ----------
  const L = () => state.lang;
  const num = (n, o) => new Intl.NumberFormat(L(), o).format(n);
  const money = (n) => num(n, { style: 'currency', currency: config.currency, minimumFractionDigits: n % 1 ? 2 : 0 });
  function bytes(b) {
    if (b < 1e6) return num(Math.max(1, Math.round(b / 1e3)), { style: 'unit', unit: 'kilobyte' });
    if (b >= 1e9) return num(b / 1e9, { style: 'unit', unit: 'gigabyte', maximumFractionDigits: 1 });
    return num(b / 1e6, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });
  }
  const date = (iso, o) => new Intl.DateTimeFormat(L(), o || { day: 'numeric', month: 'long' }).format(new Date(iso + 'T12:00:00'));
  const secs = (s) => num(s, { style: 'unit', unit: 'second', unitDisplay: 'long' });
  const clock = (s) => num(Math.floor(s / 60)) + ':' + num(s % 60, { minimumIntegerDigits: 2 });
  const pct = (p) => num(p, { style: 'percent', maximumFractionDigits: 0 });
  function addDays(iso, d) { const t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10); }
  const plan = (id) => config.plans.find((p) => p.id === id) || config.extraPlan;

  /** Every figure a text may show. Keys are used in data-args. */
  function fig(key) {
    const a = config.account;
    const pro = plan('pro'), free = plan('free');
    const map = {
      'pro.month': () => money(pro.prices.month),
      'pro.year': () => money(pro.prices.year),
      'pro.yearPerMonth': () => money(Math.round(pro.prices.year / 12 * 100) / 100),
      'pro.saving': () => pct(1 - pro.prices.year / (pro.prices.month * 12)),
      'pro.storage': () => bytes(pro.storage),
      'free.storage': () => bytes(free.storage),
      'free.months': () => num(free.inactiveMonths),
      'graceDays': () => num(config.graceDays),
      'codeMinutes': () => num(config.codeMinutes),
      'resendAfter': () => secs(config.resendAfterSec),
      'email': () => a.email,
      'merged': () => a.merged, 'mergedHere': () => a.mergedHere, 'pictures': () => a.pictures,
      'stripPending': () => a.stripPending, 'stripLeft': () => 23, 'triesLeft': () => a.triesLeft,
      'use.normal': () => bytes(a.usage.normal), 'use.warn': () => bytes(a.usage.warn), 'use.full': () => bytes(a.usage.full),
      'use.grace': () => bytes(a.usage.grace), 'use.over': () => bytes(a.usage.grace - free.storage), 'use.pro': () => bytes(a.usage.pro),
      'date.shared': () => date(a.dates.shared), 'date.proEnd': () => date(a.dates.proEnd), 'date.renew': () => date(a.dates.renew),
      'date.graceEnd': () => date(addDays(a.dates.proEnd, config.graceDays)), 'date.erase': () => date(a.dates.erase),
      'date.seenPc': () => date(a.dates.seenPc, { day: 'numeric', month: 'short' }),
      'up.done': () => bytes(config.upload.done), 'up.total': () => bytes(config.upload.total),
      'ed.done': () => bytes(config.upload.editableDone), 'ed.total': () => bytes(config.upload.editableTotal),
      'views.page': () => config.views.page, 'views.file': () => config.views.file,
      'pic.size': () => bytes(config.page.bytes),
      'pic.dims': () => num(config.page.w, { useGrouping: false }) + ' × ' + num(config.page.h, { useGrouping: false }),
      'pic.ago': () => new Intl.RelativeTimeFormat(L(), { numeric: 'auto' }).format(-config.page.sharedDaysAgo, 'day'),
      'pic.expires': () => date(config.page.expires, { day: 'numeric', month: 'long', year: 'numeric' }),
      'pic.lastViewed': () => date(config.page.lastViewed, { day: 'numeric', month: 'long', year: 'numeric' }),
      'limit.bytes': () => bytes(config.limits.bytes), 'limit.mp': () => num(config.limits.megapixels),
      'limit.hour': () => num(config.limits.perHour), 'limit.day': () => num(config.limits.perDay),
      'req.device': () => config.request.device, 'req.system': () => config.request.system,
      'req.time': () => new Intl.DateTimeFormat(L(), { hour: 'numeric', minute: '2-digit' }).format(new Date(config.request.at)),
      'req.date': () => new Intl.DateTimeFormat(L(), { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(config.request.at)),
      'st.pictures': () => bytes(config.storage.pictures), 'st.editable': () => bytes(config.storage.editable),
      'studio.month': () => money(config.extraPlan.prices.month), 'studio.year': () => money(config.extraPlan.prices.year),
      'studio.storage': () => bytes(config.extraPlan.storage),
      'wait': () => secs(config.retryAfterSec), 'countdown': () => clock(config.countdown), 'resendIn': () => secs(config.resendIn),
    };
    const v = map[key] ? map[key]() : key;
    return typeof v === 'number' ? num(v) : v;
  }
  function rawNum(key) {
    const a = config.account;
    return ({ merged: a.merged, mergedHere: a.mergedHere, pictures: a.pictures, stripPending: a.stripPending, stripLeft: 23, triesLeft: a.triesLeft,
      'views.page': config.views.page, 'views.file': config.views.file })[key];
  }

  // ---------- Language samples ----------
  const S = () => (window.MOCK_STRINGS || {});
  function tr(key, args) {
    const table = S()[L()] || {};
    let s = table[key] ?? (S().en || {})[key] ?? key;
    if (typeof s === 'object') {
      const n = args && args.n != null ? args.n.raw : 1;
      s = s[new Intl.PluralRules(L()).select(n)] ?? s.other;
    }
    return s.replace(/\{(\w+)\}/g, (m, k) => (args && args[k] ? '\u2068' + args[k].text + '\u2069' : m));
  }
  function parseArgs(el) {
    const out = {};
    (el.dataset.args || '').split(';').filter(Boolean).forEach((pair) => {
      const [k, f] = pair.split(':');
      out[k] = { text: fig(f), raw: rawNum(f) };
    });
    return out;
  }
  function applyText(scope) {
    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      if (el.dataset.key == null) el.dataset.key = el.textContent.replace(/\s+/g, ' ').trim();
      el.textContent = tr(el.dataset.key, parseArgs(el));
    });
    scope.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = tr(el.dataset.i18nPh); });
    scope.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', tr(el.dataset.i18nAria, parseArgs(el))); });
    scope.querySelectorAll('[data-fig]').forEach((el) => { el.textContent = fig(el.dataset.fig); });
  }

  // ---------- Icons (drawn for this project, 16 px, currentColor) ----------
  const P = {
    link: '<path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.9.9"/><path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.9-.9"/>',
    share: '<path d="M8 10V2.5M5 5.5l3-3 3 3"/><path d="M3.5 8.5v4a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-4"/>',
    globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 1.8 2.5 3.8 2.5 6S9.8 12.2 8 14M8 2C6.2 3.8 5.5 5.8 5.5 8s.7 4.2 2.5 6"/>',
    redact: '<rect x="2" y="4" width="12" height="8" rx="1.5"/><path d="M5 4v8M8 4v8M11 4v8M2 8h12"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
    check: '<path d="M3.5 8.5l3 3 6-7"/>',
    checkc: '<circle cx="8" cy="8" r="6.2"/><path d="M5.3 8.2l1.9 1.9 3.6-4"/>',
    x: '<path d="M4 4l8 8M12 4l-8 8"/>',
    copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/>',
    open: '<path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/>',
    md: '<rect x="1.5" y="3.5" width="13" height="9" rx="1.5"/><path d="M4 10V6l1.5 2L7 6v4M10.5 6v4M9 8.5l1.5 1.5L12 8.5"/>',
    image: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1.2"/><path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3"/>',
    folder: '<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>',
    tag: '<path d="M2.5 3.5v4l6 6 5-5-6-6h-4a1 1 0 0 0-1 1z"/><circle cx="5.5" cy="5.5" r="1"/>',
    alert: '<path d="M8 2l6.5 11.5h-13z"/><path d="M8 6.5v3M8 11.5v.5"/>',
    erroc: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.8v4M8 10.8v.4"/>',
    info: '<circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4M8 4.8v.4"/>',
    offline: '<path d="M2 6a9 9 0 0 1 3-1.8M14 6a9 9 0 0 0-6.4-2.4M4.2 8.4a5.5 5.5 0 0 1 2-1.1M11.8 8.4a5.5 5.5 0 0 0-1.6-1M6.5 10.8a2.2 2.2 0 0 1 3 0M8 13h0M2.5 2.5l11 11"/>',
    clock: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.5V8l2.5 1.5"/>',
    retry: '<path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M13 2.5v3h-3"/>',
    mail: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M2.5 4.5L8 9l5.5-4.5"/>',
    laptop: '<rect x="3" y="3.5" width="10" height="7" rx="1"/><path d="M1.5 12.5h13"/>',
    pc: '<rect x="2" y="2.5" width="12" height="8" rx="1"/><path d="M6 13.5h4M8 10.5v3"/>',
    spin: '<path d="M8 2a6 6 0 1 1-6 6" />',
    chev: '<path d="M4.5 6l3.5 3.5L11.5 6"/>',
    chevs: '<path d="M6 4l4 4-4 4"/>',
    card: '<rect x="1.5" y="3.5" width="13" height="9" rx="1.5"/><path d="M1.5 6.5h13M4 10h3"/>',
    star: '<path d="M8 2l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4 4.3 13.5l.8-4.2L2 6.4l4.2-.5z"/>',
    upd: '<path d="M8 2.5v8M4.8 7.5L8 10.7l3.2-3.2"/><path d="M3 13.5h10"/>',
    key: '<circle cx="5.5" cy="10.5" r="3"/><path d="M7.7 8.3L13.5 2.5M11 5l1.8 1.8"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    eye: '<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
    dots: '<circle cx="4" cy="8" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="12" cy="8" r=".9"/>',
    smile: '<circle cx="8" cy="8" r="6.2"/><path d="M5.5 9.5a3 3 0 0 0 5 0M6 6.3v.2M10 6.3v.2"/>',
    bug: '<ellipse cx="8" cy="9" rx="3.5" ry="4.5"/><path d="M8 4.5V13.5M4.5 9H2M14 9h-2.5M5 5.5L3.5 4M11 5.5L12.5 4"/>',
    cloud: '<path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6-.8 3.4 3.4 0 0 1 .2 6.8z"/>',
    pro: '<path d="M2.5 11.5L3.5 5l3 3L8 3.5 9.5 8l3-3 1 6.5z"/>',
    // library (explorer)
    list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8"/><path d="M2.5 4h.5M2.5 8h.5M2.5 12h.5"/>',
    table: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6.5h12M2 9.8h12M6.5 6.5V13"/>',
    grid: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
    search: '<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L13.5 13.5"/>',
    pencil: '<path d="M10.5 3l2.5 2.5L6 12.5 3 13l.5-3z"/>',
    recent: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.8V8h2.8"/>',
    stack: '<rect x="2.5" y="5" width="9" height="8.5" rx="1.2"/><path d="M5 2.5h7.5a1 1 0 0 1 1 1V11"/>',
    pane: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M10 3v10"/>',
    arrange: '<path d="M2.5 4h11M2.5 8h7M2.5 12h4"/>',
    move: '<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M6.5 9h4M9 7.2L10.8 9 9 10.8"/>',
    stripi: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M2 10.5h12"/>',
    folderplus: '<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M8 7.3v3.4M6.3 9h3.4"/>',
    columns: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6 3v10M10 3v10"/>',
    sortup: '<path d="M8 12.5V4M4.8 7L8 3.8 11.2 7"/>',
    sortdown: '<path d="M8 3.5V12M4.8 9L8 12.2 11.2 9"/>',
  };
  const MIRROR = new Set(['chevs', 'open', 'retry', 'move']);
  function icon(name, size) {
    const s = size || 16;
    return `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${name === 'spin' ? ' class="spin"' : ''}${MIRROR.has(name) ? ' data-mirror' : ''}>${P[name] || ''}</svg>`;
  }
  window.mockIcon = icon;

  // ---------- The fake picture: an annotated screenshot with a burned-in redaction ----------
  function picture(opts) {
    const o = opts || {};
    let blocks = '';
    if (o.redact !== false) {
      const greys = ['#3a3a3c', '#4b4b4e', '#2e2e30', '#58585b', '#424245', '#353537'];
      for (let y = 0; y < 2; y++) for (let x = 0; x < 9; x++) blocks += `<rect x="${152 + x * 12}" y="${86 + y * 12}" width="12" height="12" fill="${greys[(x * 3 + y * 5) % 6]}"/>`;
    }
    const svg = `<svg viewBox="0 0 400 240" role="img" aria-label="${o.alt || 'Picture'}" xmlns="http://www.w3.org/2000/svg">
      <rect width="400" height="240" fill="#ffffff"/>
      <rect width="400" height="26" fill="#eef0f3"/><circle cx="14" cy="13" r="4" fill="#ff5f57"/><circle cx="27" cy="13" r="4" fill="#febc2e"/><circle cx="40" cy="13" r="4" fill="#28c840"/>
      <rect x="60" y="7" width="220" height="12" rx="6" fill="#ffffff"/>
      <rect x="24" y="44" width="150" height="12" rx="3" fill="#1d1d1f"/>
      <rect x="24" y="66" width="250" height="7" rx="3" fill="#c7c9cf"/><rect x="24" y="90" width="120" height="7" rx="3" fill="#c7c9cf"/>
      ${o.redact === false ? '<rect x="152" y="86" width="108" height="9" rx="3" fill="#7b8aa3"/><rect x="152" y="100" width="70" height="7" rx="3" fill="#c7c9cf"/>' : blocks}
      <rect x="24" y="126" width="160" height="88" rx="6" fill="#f4f6fa" stroke="#dfe3ea"/>
      <rect x="40" y="186" width="18" height="18" fill="#7aa7ff"/><rect x="66" y="166" width="18" height="38" fill="#7aa7ff"/><rect x="92" y="150" width="18" height="54" fill="#ff8fb1"/><rect x="118" y="174" width="18" height="30" fill="#7aa7ff"/><rect x="144" y="140" width="18" height="64" fill="#7aa7ff"/>
      <rect x="210" y="126" width="166" height="40" rx="6" fill="#fff4f6" stroke="#ffc9d7"/><rect x="222" y="140" width="110" height="7" rx="3" fill="#e05a83"/><rect x="222" y="152" width="70" height="6" rx="3" fill="#f1a3ba"/>
      <rect x="210" y="176" width="80" height="24" rx="6" fill="#d42a62"/><rect x="224" y="185" width="52" height="6" rx="3" fill="#ffffff"/>
      ${o.marks === false ? '' : `<path d="M330 222 C 318 206, 300 196, 288 194" fill="none" stroke="#e02424" stroke-width="5" stroke-linecap="round"/><path d="M284 186 L 276 194 L 290 200 Z" fill="#e02424" stroke="#e02424" stroke-width="3" stroke-linejoin="round"/>
      <rect x="296" y="66" width="86" height="30" rx="6" fill="#ffd23f" stroke="#d1a300"/><text x="339" y="86" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="700" text-anchor="middle" fill="#3a2c00">Bug here!</text>`}
    </svg>`;
    const strip = o.strip ? '<div class="strip"><span class="strip-dot"></span><span>Made with <b>SkitchCraft</b></span></div>' : '';
    return `<span class="picwrap">${'<span class="pic">' + svg + '</span>'}${strip}</span>`;
  }
  window.mockPicture = picture;

  // ---------- Fake app window ----------
  function buildWindow(win) {
    if (win.dataset.built) return;
    win.dataset.built = '1';
    const kids = Array.from(win.children);
    const chip = win.dataset.chip;
    const chipOpen = win.dataset.chipOpen != null;
    let chipHtml = '';
    if (chip === 'shared') chipHtml = `<button type="button" class="sc-chip accent" aria-haspopup="menu" aria-expanded="${chipOpen}">${icon('link', 14)}<span data-i18n>Shared</span><span aria-hidden="true">·</span><span data-i18n data-args="n:views.page">{n} views</span>${icon('chev', 12)}</button>`;
    if (chip === 'changed') chipHtml = `<button type="button" class="sc-chip warning" aria-haspopup="menu" aria-expanded="${chipOpen}">${icon('link', 14)}<span data-i18n>Changed since shared</span>${icon('chev', 12)}</button>`;
    if (chip === 'offline') chipHtml = `<button type="button" class="sc-chip" aria-haspopup="menu" aria-expanded="${chipOpen}">${icon('link', 14)}<span data-i18n>Shared</span><span aria-hidden="true">·</span><span data-i18n data-args="n:views.page">{n} views</span>${icon('chev', 12)}</button>`;
    const pressed = win.dataset.pressed != null;
    const busy = win.dataset.busy != null;
    const top = document.createElement('div');
    top.className = 'topbar';
    top.innerHTML = `
      <div class="top-left"><span class="traffic" aria-hidden="true"><i></i><i></i><i></i></span>
        ${win.dataset.empty != null ? '' : `<button type="button" class="doc-name">${icon('image', 14)}<span>bug-report.png</span>${icon('chev', 12)}</button>`}
        <span class="chip-slot" style="position:relative">${chipHtml}</span></div>
      <div class="top-center"><div class="split"><button type="button" ${win.dataset.empty != null ? 'disabled style="opacity:.45"' : ''}>${icon('share')}<span data-i18n>Share</span></button><button type="button" class="${pressed ? 'down' : ''}" aria-label="Share link" data-i18n-aria="Share link" ${pressed ? 'aria-expanded="true"' : ''} ${win.dataset.empty != null ? 'disabled style="opacity:.45"' : ''} title="Share link ⇧⌘U">${busy ? icon('spin') : icon('link')}</button></div></div>
      <div class="top-right"><button type="button" class="icon-btn" aria-label="Stickers">${icon('smile', 18)}</button><button type="button" class="icon-btn" aria-label="Report a bug">${icon('bug', 18)}</button></div>`;
    const body = document.createElement('div');
    body.className = 'body';
    body.innerHTML = `<div class="strip-tools" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="canvas">${win.dataset.empty != null ? '<p style="color:#fff;opacity:.8" data-i18n>Drop an image here</p>' : '<div class="canvas-pic">' + picture({ redact: win.dataset.raw == null }) + '</div>'}</div>`;
    const foot = document.createElement('div');
    foot.className = 'statusbar';
    foot.innerHTML = '<span>100 %</span><span>bug-report.png</span><span>1600 × 960</span>';
    win.textContent = '';
    win.append(top, body, foot);
    kids.forEach((k) => {
      const slot = k.dataset.slot;
      if (slot === 'center') top.querySelector('.top-center').append(k);
      else if (slot === 'chip') top.querySelector('.chip-slot').append(k);
      else win.append(k);
    });
  }

  // ---------- Plans, drawn from the service list (principle 6, 3.8) ----------
  const BENEFITS = {
    free: [['{storage} of storage', 'storage'], ['The SkitchCraft strip under each picture', null], ['A picture not viewed for {months} months is deleted', 'months']],
    pro: [['{storage} of storage', 'storage'], ['No strip, also on pictures already shared', null], ['Links kept for as long as you subscribe', null]],
    studio: [['{storage} of storage', 'storage'], ['Everything in Pro', null], ['Links kept for as long as you subscribe', null]],
  };
  function renderPlans(ul) {
    const period = ul.dataset.period || 'year';
    const current = ul.dataset.current || 'free';
    const store = ul.dataset.store != null;
    const list = config.plans.slice();
    if (root.dataset.extraPlan === 'on') list.push(config.extraPlan);
    ul.innerHTML = list.map((p) => {
      const isCur = p.id === current;
      const hl = !store && p.id === 'pro' && (current === 'free' || current === 'none');
      const b = (BENEFITS[p.id] || []).map(([k, a]) => {
        const args = a === 'storage' ? `storage:__${p.id}.storage` : a === 'months' ? 'months:free.months' : '';
        return `<li>${icon('check')}<span data-i18n data-args="${args}">${k}</span></li>`;
      }).join('');
      let price = '';
      if (!store) {
        if (!p.prices) price = `<div class="price">${money(0)}</div>`;
        else if (period === 'year') price = `<div class="price">${money(p.prices.year)} <small data-i18n>a year</small></div><div class="cap muted"><span data-i18n data-args="price:__${p.id}.ypm">{price} a month, billed yearly</span> · <span class="save" data-i18n data-args="pct:__${p.id}.saving">Save {pct}</span></div>`;
        else price = `<div class="price">${money(p.prices.month)} <small data-i18n>a month</small></div><div class="cap muted" data-i18n>Billed monthly</div>`;
      }
      let btn = store ? '' : isCur ? '' : p.prices ? `<button type="button" class="sc-btn ${hl ? 'primary' : 'secondary'} block large"><span data-i18n data-args="plan:__${p.id}.name">Upgrade to {plan}</span></button>` : '';
      if (!p.prices && current === 'none') btn = `<a class="sc-btn secondary block large" href="#download"><span data-i18n>Get SkitchCraft</span></a>`;
      return `<li class="plan${hl ? ' hl' : ''}"><h3><span data-i18n>${p.name}</span>${isCur ? ' <span class="sc-chip success" data-i18n>Your plan</span>' : ''}${p.fake ? ' <span class="sc-chip warning">mock-up only</span>' : ''}</h3>${price}<ul class="benefits">${b}</ul>${btn}</li>`;
    }).join('');
  }
  // plan-specific figures
  const baseFig = fig;
  fig = function (key) { // eslint-disable-line no-func-assign
    if (key && key.startsWith('__')) {
      const [id, what] = key.slice(2).split('.');
      const p = plan(id);
      if (what === 'storage') return bytes(p.storage);
      if (what === 'ypm') return money(Math.round(p.prices.year / 12 * 100) / 100);
      if (what === 'saving') return pct(1 - p.prices.year / (p.prices.month * 12));
      if (what === 'name') return p.name;
    }
    return baseFig(key);
  };

  // ---------- Toolbar ----------
  function toolbar() {
    const bar = document.createElement('div');
    bar.className = 'mk-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Mock-up settings');
    const home = document.body.dataset.home ? `<a href="index.html">← All mock-ups</a>` : '';
    const grp = (label, name, opts) => `<span class="mk-group" role="group" aria-label="${label}"><span>${label}</span>${opts.map(([v, t]) => `<button type="button" data-set="${name}" data-val="${v}" aria-pressed="${state[name] === v}">${t}</button>`).join('')}</span>`;
    bar.innerHTML = `<strong>SkitchCraft Cloud · mock-ups</strong>${home}<span class="mk-spacer"></span>
      ${grp('Theme', 'theme', [['light', 'Light'], ['dark', 'Dark']])}
      ${grp('Direction', 'dir', [['ltr', 'LTR'], ['rtl', 'RTL']])}
      ${grp('Language', 'lang', [['en', 'EN'], ['de', 'DE'], ['ar', 'AR'], ['ja', 'JA']])}
      ${grp('Motion', 'motion', [['normal', 'Normal'], ['reduce', 'Reduced']])}
      ${document.body.dataset.web != null ? grp('Width', 'width', [['desktop', 'Desktop 1280'], ['phone', 'Phone 375']]) : ''}`;
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-set]');
      if (!b) return;
      state[b.dataset.set] = b.dataset.val;
      if (b.dataset.set === 'lang') state.dir = b.dataset.val === 'ar' ? 'rtl' : 'ltr';
      save();
      apply();
    });
    document.body.prepend(bar);
  }

  function apply() {
    root.dataset.theme = state.theme;
    root.dir = state.dir;
    root.lang = state.lang;
    root.dataset.motion = state.motion;
    if (document.body.dataset.web != null) root.dataset.width = state.width;
    document.querySelectorAll('.mk-bar button[data-set]').forEach((b) => b.setAttribute('aria-pressed', String(state[b.dataset.set] === b.dataset.val)));
    document.querySelectorAll('ul[data-plans]').forEach(renderPlans);
    applyText(document);
    hooks.forEach((f) => f());
  }

  // ---------- API for pages that render with JS (library.html) ----------
  const hooks = [];
  window.mock = {
    tr, num, bytes, date, pct, icon, picture, fig,
    lang: () => state.lang,
    width: () => state.width,
    money, config,
    renderPlans: (ul) => { renderPlans(ul); applyText(ul); },
    applyText,
    onApply: (f) => { hooks.push(f); },
  };

  // ---------- Init ----------
  function init() {
    toolbar();
    document.querySelectorAll('.win').forEach(buildWindow);
    document.querySelectorAll('[data-picture]').forEach((el) => {
      el.innerHTML = picture({ strip: el.dataset.picture.includes('strip'), redact: !el.dataset.picture.includes('raw'), marks: true });
    });
    document.querySelectorAll('i[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon, +el.dataset.size || 16); });
    // interactive bits: period radio groups, the extra plan toggle, "Without the strip" switches
    document.addEventListener('click', (e) => {
      const r = e.target.closest('[role="radio"][data-period]');
      if (r) {
        const g = r.closest('[role="radiogroup"]');
        g.querySelectorAll('[role="radio"]').forEach((x) => { x.setAttribute('aria-checked', String(x === r)); x.tabIndex = x === r ? 0 : -1; });
        const ul = document.getElementById(g.dataset.for);
        if (ul) { ul.dataset.period = r.dataset.period; renderPlans(ul); applyText(ul); }
      }
      const x = e.target.closest('[data-extra-plan]');
      if (x) { root.dataset.extraPlan = root.dataset.extraPlan === 'on' ? 'off' : 'on'; x.setAttribute('aria-pressed', String(root.dataset.extraPlan === 'on')); apply(); }
    });
    document.addEventListener('keydown', (e) => {
      const r = e.target.closest && e.target.closest('[role="radio"][data-period]');
      if (!r || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const all = Array.from(r.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]'));
      const next = all[(all.indexOf(r) + 1) % all.length];
      next.click(); next.focus(); e.preventDefault();
    });
    document.addEventListener('change', (e) => {
      const s = e.target.closest('input[data-strip-toggle]');
      if (s) {
        const box = document.getElementById(s.dataset.stripToggle);
        if (box) box.innerHTML = picture({ strip: !s.checked });
      }
    });
    apply();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
