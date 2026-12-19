/* Shared script of the web mock-ups (mission 0.4c). Runs after mockup.js (texts, Intl, icons, toolbar).
   - Builds the browser frame around each `.bframe[data-url]`.
   - State selectors outside the frame: <select data-for="frameId">. Inside the frame, [data-show="a b"] is shown
     only in those states and [data-hide="a b"] is hidden in them. ?<selectId>=<state> in the address preselects.
   - [data-copy]: "Copied" with a check mark where the action happened, announced politely (states rule, success).
   - Menu buttons (aria-haspopup="menu" + aria-controls): open, arrows, Esc, click outside.
   - [data-deeplink]: follows a skitchcraft:// link; when nothing answers, shows [data-noapp] in its scope. */
(function () {
  'use strict';
  const M = window.mock;
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const q = new URLSearchParams(location.search);

  // ---------- Browser frame ----------
  $$('.bframe[data-url]').forEach((f) => {
    const page = document.createElement('div');
    page.className = 'wpage';
    if (f.dataset.pageH) page.style.setProperty('--page-h', f.dataset.pageH);
    while (f.firstChild) page.appendChild(f.firstChild);
    const bar = document.createElement('div');
    bar.className = 'bbar';
    bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML = `<span class="traffic"><i></i><i></i><i></i></span><span class="bnav">${M.icon('chevs', 14).replace('<svg', '<svg style="transform:scaleX(-1)"')}${M.icon('chevs', 14)}</span><span class="baddr">${M.icon('key', 12)}<span class="url"></span></span>`;
    const live = document.createElement('div');
    live.className = 'livemsg';
    live.setAttribute('aria-live', 'polite');
    page.appendChild(live);
    f.append(bar, page);
    setUrl(f, f.dataset.url);
  });
  function setUrl(f, url) { const u = f.querySelector('.baddr .url'); if (u) u.textContent = url; }
  function say(scope, msg) {
    const live = scope.closest('.wpage') && scope.closest('.wpage').querySelector('.livemsg');
    if (!live) return;
    live.textContent = '';
    setTimeout(() => { live.textContent = msg; }, 30);
  }
  window.webSay = say;

  // ---------- States ----------
  function applyState(sel) {
    const f = document.getElementById(sel.dataset.for);
    if (!f) return;
    const st = sel.value;
    f.dataset.state = st;
    $$('[data-show]', f).forEach((el) => { el.hidden = !el.dataset.show.split(/\s+/).includes(st); });
    $$('[data-hide]', f).forEach((el) => { if (el.dataset.hide.split(/\s+/).includes(st)) el.hidden = true; else if (!el.dataset.show) el.hidden = false; });
    const opt = sel.selectedOptions[0];
    if (opt && opt.dataset.url) setUrl(f, opt.dataset.url); else setUrl(f, f.dataset.url);
    f.dispatchEvent(new CustomEvent('web:state', { detail: st }));
  }
  $$('select[data-for]').forEach((sel) => {
    if (sel.id && q.get(sel.id)) sel.value = q.get(sel.id);
    sel.addEventListener('change', () => applyState(sel));
    applyState(sel);
  });

  // ---------- Copy ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    e.preventDefault();
    if (b._t) clearTimeout(b._t); else b._html = b.innerHTML;
    b.style.minWidth = b.offsetWidth + 'px';
    const msg = M.tr('Copied');
    b.innerHTML = `<span class="copied">${M.icon('check', 16)}<span>${msg}</span></span>`;
    say(b, msg);
    b._t = setTimeout(() => { b.innerHTML = b._html; b._t = null; b.style.minWidth = ''; }, 2000);
  });

  // ---------- Menus ----------
  function closeMenus(except) {
    $$('[aria-haspopup="menu"][aria-expanded="true"]').forEach((b) => {
      if (b === except) return;
      b.setAttribute('aria-expanded', 'false');
      const m = document.getElementById(b.getAttribute('aria-controls'));
      if (m) m.hidden = true;
    });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[aria-haspopup="menu"][aria-controls]');
    if (b) {
      const m = document.getElementById(b.getAttribute('aria-controls'));
      const open = b.getAttribute('aria-expanded') !== 'true';
      closeMenus(b);
      b.setAttribute('aria-expanded', String(open));
      if (m) { m.hidden = !open; if (open && e.detail === 0) { const f = m.querySelector('[role="menuitem"]'); if (f) f.focus(); } }
      return;
    }
    if (!e.target.closest('[role="menu"]')) closeMenus();
  });
  document.addEventListener('keydown', (e) => {
    const m = e.target.closest && e.target.closest('[role="menu"]');
    if (e.key === 'Escape') {
      const b = m ? document.querySelector(`[aria-controls="${m.id}"]`) : null;
      closeMenus();
      if (b) b.focus();
      return;
    }
    if (!m || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = $$('[role="menuitem"]', m);
    let i = items.indexOf(e.target);
    if (e.key === 'ArrowDown') i = (i + 1) % items.length;
    if (e.key === 'ArrowUp') i = (i - 1 + items.length) % items.length;
    if (e.key === 'Home') i = 0;
    if (e.key === 'End') i = items.length - 1;
    items[i].focus();
    e.preventDefault();
  });

  // ---------- Deep link with fallback ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-deeplink]');
    if (!b) return;
    e.preventDefault();
    const scope = b.closest('[data-deeplink-scope]') || b.closest('.wpage');
    const st = scope.querySelector('[data-deeplink-status]');
    const msg = M.tr('Opening SkitchCraft…');
    if (st) { st.hidden = false; st.textContent = msg; }
    say(b, msg);
    clearTimeout(scope._dl);
    scope._dl = setTimeout(() => {
      if (st) st.hidden = true;
      $$('[data-noapp]', scope).forEach((x) => { x.hidden = false; });
    }, 1600);
  });
})();
