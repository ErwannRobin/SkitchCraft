// The share page's script (src/share-public.js, issue #287 §3.4). The page is complete without it: the picture links to
// its file, and "More ways to use it" holds the texts to select. With it: "Copy link" and the menu of other ways, the
// full-screen viewer (zoom and pan with the keyboard, the wheel, a drag or a pinch), the visitor's system first in
// "Made with SkitchCraft", the owner bar (loaded from /library/api/pictures/<id>, so the page itself stays cacheable),
// and the 429 page's countdown. Its texts come translated in the page (the `sp-data` JSON): no locale file is loaded.
const DATA = (() => {
  try {
    return JSON.parse(document.getElementById('sp-data')?.textContent ?? '{}');
  } catch {
    return {};
  }
})();
const LANG = document.documentElement.lang || 'en';
const RTL = document.documentElement.dir === 'rtl';
const STRINGS = DATA.strings ?? {};

function t(s, vars) {
  let out = STRINGS[s] ?? s;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
}

/** Says something to screen readers (a polite live region). */
function say(text) {
  const live = $('[data-live]');
  if (!live) return;
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 30);
}

/** The visitor's desktop system, or '' on a phone, a tablet or an unknown system (the home page's rule, app.js). */
const guessSystem = (ua = navigator.userAgent) =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ? '' : /Windows/i.test(ua) ? 'windows' : /Mac/i.test(ua) ? 'macos' : /Linux|X11|CrOS/i.test(ua) ? 'linux' : '';

// ---------------------------------------------------------------- "Made with SkitchCraft": the visitor's system first
(() => {
  const system = guessSystem();
  if (!system) return;
  for (const row of $$('[data-get]')) {
    const mine = $(`[data-os="${system}"]`, row);
    if (!mine) continue;
    mine.classList.replace('sp-secondary', 'sp-primary');
    row.prepend(mine);
  }
})();

// ---------------------------------------------------------------- the 429 page: count down, then "Try again"
if (DATA.page === 'wait') {
  const link = $('[data-retry]');
  const label = link && $('span', link);
  let left = Number(DATA.wait) || 0;
  const unitText = (s) => {
    const [n, unit] = s < 60 ? [Math.max(1, Math.ceil(s)), 'second'] : s < 3600 ? [Math.ceil(s / 60), 'minute'] : [Math.ceil(s / 3600), 'hour'];
    return new Intl.NumberFormat(LANG, { style: 'unit', unit, unitDisplay: 'long' }).format(n);
  };
  const block = (e) => { if (left > 0) e.preventDefault(); };
  if (link && label) {
    link.setAttribute('aria-disabled', 'true');
    link.addEventListener('click', block);
    const tick = () => {
      left -= 1;
      if (left > 0) {
        label.textContent = t('Try again in {wait}', { wait: unitText(left) });
        return;
      }
      clearInterval(timer);
      link.removeAttribute('aria-disabled');
      label.textContent = t('Try again');
      const h1 = $('h1');
      if (h1) h1.textContent = t('You can try again now');
      say(t('You can try again now'));
    };
    const timer = setInterval(tick, 1000);
  }
}

// ---------------------------------------------------------------- the share page
if (DATA.page === 'share') {
  const acts = $('[data-acts]');
  const fallback = $('[data-fallback]');
  const details = $('.sp-embed');
  acts.hidden = false;
  fallback.hidden = true;

  /** Copies a text; on failure, shows the texts to select (the page without script). */
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      fallback.hidden = false;
      details?.setAttribute('open', '');
      say(t('Could not copy: select the text below instead.'));
      details?.querySelector('summary')?.focus();
      return false;
    }
  }

  const main = $('[data-copy-main]');
  const mainLabel = $('span', main).textContent;
  let restore = 0;
  main.addEventListener('click', async () => {
    if (!(await copy(main.dataset.copy))) return;
    $('span', main).textContent = t('Copied');
    main.dataset.done = '';
    say(t('Copied'));
    clearTimeout(restore);
    restore = setTimeout(() => { $('span', main).textContent = mainLabel; delete main.dataset.done; }, 2000);
  });

  // "More ways to use it": a menu of copy actions (arrow keys, Home, End, Esc; a click elsewhere closes it).
  const more = $('#sp-more');
  const menu = $('#sp-menu');
  const items = () => $$('[role="menuitem"]', menu);
  const open = (focus = 0) => {
    menu.hidden = false;
    more.setAttribute('aria-expanded', 'true');
    const list = items();
    list[(focus + list.length) % list.length]?.focus();
  };
  const close = (refocus = true) => {
    if (menu.hidden) return;
    menu.hidden = true;
    more.setAttribute('aria-expanded', 'false');
    if (refocus) more.focus();
  };
  more.addEventListener('click', () => (menu.hidden ? open(0) : close()));
  more.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); open(0); }
    if (e.key === 'ArrowUp') { e.preventDefault(); open(-1); }
  });
  menu.addEventListener('keydown', (e) => {
    const list = items();
    const i = list.indexOf(document.activeElement);
    const go = (n) => { e.preventDefault(); list[(n + list.length) % list.length].focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') close(false);
  });
  menu.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-copy]');
    if (!item) return;
    close();
    if (await copy(item.dataset.copy)) say(`${t('Copied')}: ${$('span', item).textContent}`);
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && !more.contains(e.target)) close(false); });

  setUpViewer();
  setUpOwnerBar();
}

// ---------------------------------------------------------------- the full-screen viewer
function setUpViewer() {
  const link = $('.sp-stage > a');
  const picture = $('.sc-picture');
  if (!link || !picture) return;
  link.setAttribute('aria-describedby', 'sp-zoom-d');
  link.classList.add('sp-zoomable');
  $('.sp-zoom').hidden = false;

  const pct = new Intl.NumberFormat(LANG, { style: 'percent', maximumFractionDigits: 0 });
  const button = (z, label, content) => el('button', { type: 'button', class: 'sp-vbtn', 'data-z': z, 'aria-label': label }, content);
  const zoomText = el('output', { class: 'sp-vbtn sp-vzoom', 'aria-live': 'polite' });
  const image = el('img', { class: 'sp-vimg', alt: picture.alt, draggable: 'false' });
  const stage = el('div', { class: 'sp-vstage' }, image);
  const heading = el('h2', { id: 'sp-v-t', text: DATA.title ?? '' });
  const closeIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  closeIcon.setAttribute('viewBox', '0 0 24 24');
  closeIcon.setAttribute('width', '20');
  closeIcon.setAttribute('height', '20');
  closeIcon.setAttribute('aria-hidden', 'true');
  closeIcon.innerHTML = '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/>';
  const viewer = el('div', { class: 'sp-viewer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sp-v-t', hidden: true },
    el('div', { class: 'sp-vbar' },
      heading,
      button('out', t('Zoom out'), '−'),
      zoomText,
      button('in', t('Zoom in'), '+'),
      el('button', { type: 'button', class: 'sp-vbtn', 'data-z': 'fit', text: t('Fit') }),
      button('close', t('Close'), closeIcon)),
    stage,
    el('p', { class: 'sp-vhint', text: t('Scroll or pinch to zoom, drag to move, Esc to close.') }));
  document.body.append(viewer);

  const V = { z: 1, x: 0, y: 0 };
  const MIN = 0.5, MAX = 8;
  let opener = null;
  const draw = () => {
    image.style.transform = `translate(-50%, -50%) translate(${V.x}px, ${V.y}px) scale(${V.z})`;
    zoomText.textContent = pct.format(V.z);
  };
  /** Zooms to `z`, keeping the point (px, py) of the stage (from its centre) where it is. */
  const zoomTo = (z, px = 0, py = 0) => {
    const next = Math.min(MAX, Math.max(MIN, z));
    V.x = px - ((px - V.x) * next) / V.z;
    V.y = py - ((py - V.y) * next) / V.z;
    V.z = next;
    draw();
  };
  const fit = () => { V.z = 1; V.x = 0; V.y = 0; draw(); };
  const others = () => [...document.body.children].filter((n) => n !== viewer && n.tagName !== 'SCRIPT');

  function openViewer() {
    opener = document.activeElement;
    if (!image.src) {
      if (picture.srcset) { image.srcset = picture.srcset; image.sizes = '100vw'; }
      image.src = picture.currentSrc || picture.src;
    }
    viewer.hidden = false;
    for (const n of others()) n.inert = true;
    document.documentElement.classList.add('sp-noscroll');
    fit();
    $('[data-z="close"]', viewer).focus();
  }
  function closeViewer() {
    viewer.hidden = true;
    for (const n of others()) n.inert = false;
    document.documentElement.classList.remove('sp-noscroll');
    opener?.focus?.();
  }
  link.addEventListener('click', (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openViewer();
  });
  viewer.addEventListener('click', (e) => {
    const b = e.target.closest('[data-z]');
    if (!b) return;
    if (b.dataset.z === 'close') closeViewer();
    else if (b.dataset.z === 'fit') fit();
    else zoomTo(b.dataset.z === 'in' ? V.z * 1.25 : V.z / 1.25);
  });
  viewer.addEventListener('keydown', (e) => {
    const step = 48;
    const k = e.key;
    if (k === 'Escape') closeViewer();
    else if (k === '+' || k === '=') zoomTo(V.z * 1.25);
    else if (k === '-' || k === '_') zoomTo(V.z / 1.25);
    else if (k === '0') fit();
    else if (k === 'ArrowLeft') { V.x += step; draw(); }
    else if (k === 'ArrowRight') { V.x -= step; draw(); }
    else if (k === 'ArrowUp') { V.y += step; draw(); }
    else if (k === 'ArrowDown') { V.y -= step; draw(); }
    else if (k === 'Tab') {
      // Focus stays in the dialog (the rest of the page is inert; this covers browsers without inert).
      const list = $$('button', viewer);
      const i = list.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) list.at(-1).focus();
      else if (!e.shiftKey && i === list.length - 1) list[0].focus();
      else return;
    } else return;
    e.preventDefault();
  });
  const fromCentre = (clientX, clientY) => {
    const r = stage.getBoundingClientRect();
    return [clientX - r.left - r.width / 2, clientY - r.top - r.height / 2];
  };
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [px, py] = fromCentre(e.clientX, e.clientY);
    zoomTo(V.z * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), px, py);
  }, { passive: false });
  // Drag with one pointer, pinch with two.
  const pointers = new Map();
  let pinch = null;
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    stage.classList.add('sp-drag');
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: V.z, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    }
  });
  stage.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      V.x += mid[0] - pinch.mid[0];
      V.y += mid[1] - pinch.mid[1];
      pinch.mid = mid;
      const [px, py] = fromCentre(mid[0], mid[1]);
      zoomTo((pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d, px, py);
    } else if (pointers.size === 1) {
      V.x += e.clientX - last[0];
      V.y += e.clientY - last[1];
      draw();
    }
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) stage.classList.remove('sp-drag');
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('dblclick', (e) => {
    const [px, py] = fromCentre(e.clientX, e.clientY);
    if (V.z > 1.01) fit();
    else zoomTo(2, px, py);
  });
  void RTL;
}

// ---------------------------------------------------------------- the owner bar
const OWNER_SEEN = 'sc-owner-seen';

async function setUpOwnerBar() {
  const bar = $('#sp-owner');
  if (!bar || !DATA.id) return;
  let info;
  try {
    const res = await fetch(`/library/api/pictures/${encodeURIComponent(DATA.id)}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    info = await res.json();
  } catch {
    // Only someone who has seen an owner bar in this browser is told: for a visitor, the page is simply the page.
    let seen = false;
    try { seen = localStorage.getItem(OWNER_SEEN) === '1'; } catch { /* storage blocked */ }
    if (seen) showOwnerError(bar);
    return;
  }
  if (!info?.owner) return;
  try { localStorage.setItem(OWNER_SEEN, '1'); } catch { /* storage blocked */ }
  renderOwnerBar(bar, info);
}

function showOwnerError(bar) {
  bar.replaceChildren(el('div', { class: 'sp-banner', role: 'status' },
    el('p', { text: t('Your views and actions could not be loaded. The page works as usual.') }),
    el('button', { type: 'button', class: 'sp-btn sp-quiet', text: t('Try again'), onclick: () => { bar.hidden = true; setUpOwnerBar(); } })));
  bar.hidden = false;
}

function renderOwnerBar(bar, info) {
  const num = new Intl.NumberFormat(LANG);
  const date = (iso) => new Date(iso).toLocaleDateString(LANG, { year: 'numeric', month: 'long', day: 'numeric' });
  const h1 = $('#sp-title');
  const state = { info };

  const renameBtn = el('button', { type: 'button', class: 'sp-btn sp-quiet', text: t('Rename') });
  const deleteBtn = el('button', { type: 'button', class: 'sp-btn sp-quiet sp-danger', text: t('Delete') });
  const openLink = el('a', { class: 'sp-btn sp-secondary', href: info.open_url, text: t('Open in SkitchCraft') });
  const noApp = el('div', { class: 'sp-noapp', role: 'status', hidden: true },
    el('b', { text: t('SkitchCraft did not open?') }),
    info.document_url ? el('a', { href: info.document_url, text: t('Download the editable file') }) : null,
    el('a', { href: '#made', text: t('Get SkitchCraft') }));
  const offline = el('p', { class: 'sp-ostat', hidden: true, text: t('You are offline. Rename and Delete need a connection.') });
  const error = el('p', { class: 'sp-ostat sp-error', role: 'alert', hidden: true });
  const facts = el('div', { class: 'sp-ofacts' },
    el('span', { text: t('Page views: {n}', { n: num.format(info.page_views) }) }),
    el('span', { text: t('File views: {n}', { n: num.format(info.raw_hits) }) }),
    el('span', { text: info.expires_at ? t('Expires {date}', { date: date(info.expires_at) }) : t('Kept while you subscribe') }));
  const actions = el('div', { class: 'sp-row' }, renameBtn, deleteBtn, openLink);
  bar.replaceChildren(el('span', { class: 'sp-chip', text: t('Your picture') }), facts, el('span', { class: 'sp-grow' }), actions, noApp, offline, error);
  bar.hidden = false;

  const setOnline = () => {
    const off = !navigator.onLine;
    for (const b of [renameBtn, deleteBtn]) b.setAttribute('aria-disabled', String(off));
    offline.hidden = !off;
  };
  addEventListener('online', setOnline);
  addEventListener('offline', setOnline);
  setOnline();
  const blocked = (b) => b.getAttribute('aria-disabled') === 'true';
  const fail = () => { error.textContent = t('That did not work. Try again.'); error.hidden = false; };

  // "Open in SkitchCraft": when nothing answers the app's link (the page keeps the focus), offer the file and the app.
  openLink.addEventListener('click', () => {
    noApp.hidden = true;
    let left = false;
    const away = () => { left = true; };
    addEventListener('blur', away, { once: true });
    document.addEventListener('visibilitychange', away, { once: true });
    setTimeout(() => {
      removeEventListener('blur', away);
      document.removeEventListener('visibilitychange', away);
      if (!left && document.visibilityState === 'visible') noApp.hidden = false;
    }, 2000);
  });

  // Rename: the title becomes a field.
  renameBtn.addEventListener('click', () => {
    if (blocked(renameBtn) || !h1) return;
    error.hidden = true;
    const input = el('input', { id: 'sp-rename', class: 'sp-input', value: state.info.title ?? '', maxlength: '120', autocomplete: 'off' });
    const save = el('button', { type: 'submit', class: 'sp-btn sp-primary', text: t('Save') });
    const cancel = el('button', { type: 'button', class: 'sp-btn sp-quiet', text: t('Cancel') });
    const form = el('form', { class: 'sp-rename' }, el('label', { class: 'sp-vh', for: 'sp-rename', text: t('Title') }), input, save, cancel);
    h1.hidden = true;
    h1.after(form);
    input.focus();
    input.select();
    const done = () => { form.remove(); h1.hidden = false; renameBtn.focus(); };
    cancel.addEventListener('click', done);
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); done(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      save.disabled = true;
      try {
        const res = await fetch(`/library/api/pictures/${encodeURIComponent(DATA.id)}`, {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: input.value }),
        });
        const next = res.ok ? await res.json() : null;
        if (!next?.owner) throw new Error('rename');
        renamed(state.info, next, h1);
        state.info = next;
        done();
        say(t('Renamed'));
      } catch {
        save.disabled = false;
        fail();
      }
    });
  });

  // Delete: asks once, in the bar, then says it is done.
  deleteBtn.addEventListener('click', () => {
    if (blocked(deleteBtn)) return;
    error.hidden = true;
    const cancel = el('button', { type: 'button', class: 'sp-btn sp-secondary', text: t('Cancel') });
    const confirm = el('button', { type: 'button', class: 'sp-btn sp-danger-fill', text: t('Delete picture') });
    const ask = el('div', { class: 'sp-confirm', role: 'alertdialog', 'aria-labelledby': 'sp-dl-t', 'aria-describedby': 'sp-dl-d' },
      el('div', { class: 'sp-grow' },
        el('p', { id: 'sp-dl-t' }, el('b', { text: t('Delete this picture?') })),
        el('p', { id: 'sp-dl-d', text: t('The link stops working for everyone within minutes. Its editable copy is deleted too. This cannot be undone.') })),
      el('div', { class: 'sp-row' }, cancel, confirm));
    actions.hidden = true;
    bar.append(ask);
    cancel.focus();
    const back = () => { ask.remove(); actions.hidden = false; deleteBtn.focus(); };
    cancel.addEventListener('click', back);
    ask.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); back(); } });
    confirm.addEventListener('click', async () => {
      confirm.disabled = true;
      try {
        const res = await fetch(`/library/api/pictures/${encodeURIComponent(DATA.id)}`, { method: 'DELETE', credentials: 'same-origin' });
        const out = res.ok ? await res.json() : null;
        if (!out?.deleted) throw new Error('delete');
        deleted(bar, state.info);
      } catch {
        confirm.disabled = false;
        back();
        fail();
      }
    });
  });
}

/** After a rename: the title, the address (the slug follows the title) and every text to copy. */
function renamed(before, after, h1) {
  h1.textContent = after.title || h1.textContent;
  document.title = `${after.title} · SkitchCraft`;
  DATA.title = after.title;
  const swap = (s) => s.split(before.raw_url).join(after.raw_url).split(before.url).join(after.url);
  for (const n of $$('[data-copy]')) n.dataset.copy = swap(n.dataset.copy);
  for (const n of $$('#sp-menu code, .sp-embed textarea')) n.textContent = swap(n.textContent);
  for (const n of $$('a[href]')) if (n.getAttribute('href').startsWith(before.url)) n.href = swap(n.getAttribute('href'));
  if (location.pathname.startsWith('/@')) history.replaceState(null, '', new URL(after.url).pathname);
}

/** After a delete: the page says so, and leads to the library. */
function deleted(bar, info) {
  bar.hidden = true;
  const main = $('#sp-main');
  const heading = el('h1', { tabindex: '-1', text: t('Picture deleted') });
  main.replaceChildren(el('div', { class: 'sp-status', role: 'status' },
    heading,
    el('p', { text: t('The link stops working within minutes. People who open it will see that the picture is gone.') }),
    el('div', { class: 'sp-row sp-center' }, el('a', { class: 'sp-btn sp-primary', href: info.library_url, text: t('Go to your library') }))));
  heading.focus();
}
