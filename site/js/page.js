// Landing page behaviour: platform keys, theme, command palette, hero arrow, redaction and PDF demos,
// interface tour, comparison filters and the download section.
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const SC = window.SC;
  const E = () => window.SkitchEditor;
  const REPO = 'https://github.com/ErwannRobin/SkitchCraft';
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ua = navigator.userAgent || '';
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || ua);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
  };
  const keyLabel = (mac) => (isMac ? mac : mac.replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌥⌘/g, 'Ctrl+Alt+').replace(/⌘/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+'));
  const go = (sel) => { const el = $(sel); if (el) el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }); };

  // ---------- platform keys ----------
  if (!isMac) $$('.mod-key').forEach((k) => { k.textContent = k.textContent.replace('⇧⌘', 'Ctrl+Shift').replace('⌘', 'Ctrl'); });

  function renderKeys(os) {
    $$('.keys-table td').forEach((td) => {
      const v = td.dataset[os];
      td.innerHTML = v.split(' / ').map((combo) => combo.split(' ').map((k) => `<kbd>${k}</kbd>`).join(' ')).join(' <span class="muted">/</span> ');
    });
    $$('#keys .seg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.os === os)));
  }
  renderKeys(isMac ? 'mac' : 'pc');
  segmented($('#keys .seg'), (b) => renderKeys(b.dataset.os));

  /** A radio group of buttons: click or arrow keys. */
  function segmented(group, onPick) {
    if (!group) return;
    const items = $$('[role="radio"]', group);
    const pick = (b) => { items.forEach((x) => { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; }); onPick(b); };
    items.forEach((b) => { b.tabIndex = b.getAttribute('aria-checked') === 'true' ? 0 : -1; });
    group.addEventListener('click', (e) => { const b = e.target.closest('[role="radio"]'); if (b) pick(b); });
    group.addEventListener('keydown', (e) => {
      const i = items.indexOf(document.activeElement);
      if (i < 0) return;
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const b = items[(i + d + items.length) % items.length]; b.focus(); pick(b);
    });
  }

  // ---------- theme ----------
  function setTheme(t) {
    if (t === 'system') { delete document.documentElement.dataset.theme; store.set('sc-theme', null); }
    else { document.documentElement.dataset.theme = t; store.set('sc-theme', t); }
  }
  const saved = store.get('sc-theme');
  if (saved === 'dark' || saved === 'light') document.documentElement.dataset.theme = saved;

  // ---------- nav shadow ----------
  const nav = $('.nav');
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // ---------- page decorations drawn with the app's arrow geometry ----------
  function drawArrow(svgPath, start, end, via, width) {
    if (svgPath && SC) svgPath.setAttribute('d', SC.toPath(SC.arrowOutline(start, end, via, width)));
  }
  drawArrow($('#hero-arrow path'), { x: 14, y: 22 }, { x: 166, y: 108 }, { x: 118, y: 34 }, 7);
  $$('[data-glyph]').forEach((el) => { el.innerHTML = SC.glyphSVG(el.dataset.glyph, 22); });

  // ---------- redaction: a layer you can lift vs pixels that changed ----------
  (function peel() {
    const cards = $$('.peel-card');
    if (!cards.length) return;
    const S = 2, CW = 560, CH = 220;
    const regions = [{ x: 132, y: 110, w: 300, h: 40 }, { x: 132, y: 158, w: 214, h: 40 }];
    const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    function scene(c) {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, CW, CH);
      c.fillStyle = '#f5a35b'; c.beginPath(); c.arc(52, 52, 24, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.font = `700 15px ${font}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('AL', 52, 53);
      c.textAlign = 'left';
      c.fillStyle = '#111827'; c.font = `700 22px ${font}`; c.fillText('Ada Lovelace', 90, 44);
      c.fillStyle = '#6b7280'; c.font = `400 14px ${font}`; c.fillText('Customer since 2019 · Gold plan', 90, 68);
      c.fillStyle = '#eef0f4'; c.fillRect(24, 96, CW - 48, 1);
      c.fillStyle = '#6b7280'; c.font = `500 14px ${font}`; c.fillText('E-mail', 32, 131); c.fillText('Phone', 32, 179);
      c.fillStyle = '#111827'; c.font = `500 20px ${font}`; c.fillText('ada.lovelace@example.com', 140, 131); c.fillText('+44 20 7946 0958', 140, 179);
    }
    function pixelate(src, dst, r) {
      const x = r.x * S, y = r.y * S, w = r.w * S, h = r.h * S;
      const block = Math.max(6, Math.ceil(Math.max(w, h) / 24));
      const d = src.getImageData(x, y, w, h).data;
      for (let by = 0; by < h; by += block) for (let bx = 0; bx < w; bx += block) {
        let R = 0, G = 0, B = 0, n = 0;
        for (let yy = by; yy < Math.min(by + block, h); yy++) for (let xx = bx; xx < Math.min(bx + block, w); xx++) {
          const i = (yy * w + xx) * 4; R += d[i]; G += d[i + 1]; B += d[i + 2]; n++;
        }
        dst.fillStyle = `rgb(${(R / n) | 0},${(G / n) | 0},${(B / n) | 0})`;
        dst.fillRect(x + bx, y + by, Math.min(block, w - bx), Math.min(block, h - by));
      }
    }
    cards.forEach((card) => {
      const [baseC, patchC] = $$('canvas', card);
      [baseC, patchC].forEach((c) => { c.width = CW * S; c.height = CH * S; });
      const b = baseC.getContext('2d', { willReadFrequently: true }), p = patchC.getContext('2d');
      b.scale(S, S); scene(b); b.setTransform(1, 0, 0, 1, 0, 0);
      if (card.dataset.peel === 'layer') {
        regions.forEach((r) => pixelate(b, p, r)); // the blur lives on its own layer
      } else {
        regions.forEach((r) => pixelate(b, b, r)); // burned into the picture
        p.setLineDash([10, 8]); p.lineWidth = 3; p.strokeStyle = '#2f6fe0';
        regions.forEach((r) => p.strokeRect(r.x * S, r.y * S, r.w * S, r.h * S));
      }
    });
    const range = $('#peel');
    const update = () => {
      const t = range.value / 100;
      cards.forEach((card) => {
        const patch = $('.peel-patch', card), state = $('.peel-state', card), layer = card.dataset.peel === 'layer';
        patch.style.transform = `translateX(${t * 70}%)`;
        patch.style.opacity = layer ? '1' : String(Math.min(1, t * 4));
        if (layer) {
          state.textContent = t > 0.3 ? 'Exposed. Anyone with the file can read it.' : 'Looks hidden.';
          card.classList.toggle('leak', t > 0.3);
        } else {
          state.textContent = t > 0.3 ? 'Still hidden. There is no layer to lift: the original pixels are gone.' : 'Hidden in the pixels.';
          card.classList.toggle('safe', t > 0.3);
        }
      });
    };
    range.addEventListener('input', update); update();
  })();

  // ---------- PDF: find bar and in-place line editing ----------
  (function pdf() {
    const page = $('#pdf-page'), input = $('#pdf-find-input'), count = $('#pdf-count'), chip = $('#pdf-saved');
    if (!page) return;
    const hl = window.CSS && CSS.highlights && window.Highlight;
    let ranges = [], cur = 0;
    function search() {
      const q = input.value.trim().toLowerCase();
      ranges = [];
      if (q) {
        const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.pdf-saved') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
        let n;
        while ((n = walk.nextNode())) {
          const text = n.data.toLowerCase();
          let i = text.indexOf(q);
          while (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + q.length); ranges.push(r); i = text.indexOf(q, i + q.length); }
        }
      }
      cur = Math.min(cur, Math.max(0, ranges.length - 1));
      paint();
    }
    function paint() {
      count.textContent = !input.value.trim() ? '' : ranges.length ? `${cur + 1} of ${ranges.length}` : 'No matches';
      if (!hl) return;
      CSS.highlights.set('pdf-match', new Highlight(...ranges));
      if (ranges[cur]) CSS.highlights.set('pdf-current', new Highlight(ranges[cur])); else CSS.highlights.delete('pdf-current');
    }
    const step = (d) => { if (!ranges.length) return; cur = (cur + d + ranges.length) % ranges.length; paint(); };
    input.addEventListener('input', () => { cur = 0; search(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { input.value = ''; search(); }
    });
    $('#pdf-next').addEventListener('click', () => step(1));
    $('#pdf-prev').addEventListener('click', () => step(-1));
    search();

    let onScreen = false;
    if (window.IntersectionObserver) new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; }, { threshold: 0.35 }).observe(page);
    document.addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey) || !onScreen || document.body.classList.contains('palette-open')) return;
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); input.focus(); input.select(); }
      else if (k === 'g' && ranges.length) { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    });

    let editing = null;
    page.addEventListener('dblclick', (e) => {
      const line = e.target.closest('[data-line]');
      if (!line || line === editing) return;
      if (editing) finish(true);
      editing = line; line.dataset.before = line.textContent;
      try { line.contentEditable = 'plaintext-only'; } catch (err) { line.contentEditable = 'true'; }
      if (line.contentEditable !== 'plaintext-only') line.contentEditable = 'true';
      line.classList.add('editing'); line.focus();
      chip.hidden = true;
    });
    function finish(keep) {
      const line = editing; if (!line) return;
      editing = null;
      if (!keep) line.textContent = line.dataset.before;
      line.textContent = line.textContent.replace(/\s+/g, ' ').trim() || line.dataset.before;
      line.removeAttribute('contenteditable'); line.classList.remove('editing');
      if (keep && line.textContent !== line.dataset.before) {
        line.classList.add('edited');
        const pr = page.getBoundingClientRect(), lr = line.getBoundingClientRect();
        chip.style.top = `${lr.bottom - pr.top + 6}px`;
        chip.style.left = `${Math.max(8, Math.min(lr.left - pr.left, pr.width - 230))}px`;
        chip.hidden = false;
        clearTimeout(finish.t); finish.t = setTimeout(() => { chip.hidden = true; }, 3200);
      }
      search();
    }
    page.addEventListener('keydown', (e) => {
      if (!editing) return;
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    page.addEventListener('focusout', (e) => { if (editing && e.target === editing) finish(true); });
    page.addEventListener('input', () => { if (editing) search(); });
  })();

  // ---------- interface tour ----------
  (function tour() {
    const TOUR = [
      { tab: 'Annotate', img: 'hero', alt: 'SkitchCraft annotating a dashboard screenshot: an arrow, a callout, a highlight, a stamp and pixelated e-mail addresses', spots: [
        [2.5, 26.4, 'One strip of tools. Each tool has a one-letter shortcut.'],
        [70.3, 33.5, 'Arrows bend along a smooth arc: drag the handle in the middle.'],
        [59, 41, 'Text gets a halo, so it reads on any background.'],
        [38, 19.2, 'Stamps, with labels you can edit.'],
        [86.1, 10, 'Step numbers count themselves: 1, 2, 3.'],
        [83, 42, 'Pixelated e-mail addresses, burned into the exported pixels.'],
        [50, 95, 'The drag tab: drag it into a chat or an e-mail and the picture goes with it.'],
        [70.5, 4.5, 'Advanced shows the image commands: remove background, upscale, straighten and more.'],
      ] },
      { tab: 'Dark theme', img: 'annotate-dark', alt: 'Annotating a landscape in the dark theme, with the stickers and stamps panel open', spots: [
        [23.8, 26, 'Light and dark themes, following your system or chosen in Settings.'],
        [52, 44.8, 'Shapes: rounded rectangles, rectangles and ellipses.'],
        [38.5, 77.2, 'Pen and highlighter.'],
        [89.5, 13.3, 'Search emoji stickers by name.'],
        [85, 80, 'Eight stamps: Approved, Rejected, Warning, Info, Notice, Love, Confidential, On hold.'],
        [92.5, 4.5, 'Action history: jump back to any step, or fork a past version into a new window.'],
      ] },
      { tab: 'PDF', img: 'pdf', alt: 'A two-page PDF open with find results highlighted and a page strip', spots: [
        [46.3, 13.6, 'Double-click a line to edit it. It is saved as real text.'],
        [88, 9.4, 'Find searches every page. Jump between matches with the arrows or the keyboard.'],
        [51, 48, 'Select and copy the page’s real text.'],
        [6.4, 88, 'The page strip. Change page with ⌥↑ and ⌥↓.'],
        [80.8, 95, 'Type a page number in the status bar to jump to it.'],
      ] },
      { tab: 'Folder', img: 'folder-grid', alt: 'A folder of pictures and a PDF in the grid view', spots: [
        [14.3, 9, 'Open a folder, not a library. Your files stay where they are.'],
        [43.2, 14.8, 'PDFs sit in the folder with their pages.'],
        [52.3, 27.4, 'Size and date at a glance. The inspector shows camera, lens, exposure and GPS.'],
        [81.3, 9, 'Sort by name, date, size or dimensions.'],
        [92.5, 9, 'Choose the thumbnail size.'],
      ] },
      { tab: 'Palette', img: 'command-palette', alt: 'The command palette over an annotated picture', spots: [
        [30.3, 17.3, 'Type a few letters: every action is there.'],
        [28.8, 23.7, 'Each result says where it comes from: image commands, arrange, recent files.'],
        [69.3, 32.6, 'A command that cannot run says why.'],
      ] },
      { tab: 'Start', img: 'start', alt: 'The start screen with Open, Paste and Capture buttons', spots: [
        [52.5, 40, 'Drop an image on the window to start.'],
        [47.5, 59.8, 'Open a file, or paste a picture from the clipboard.'],
        [55.5, 65, 'Capture a region, a window or the screen. The shortcuts also work from the background.'],
        [92.3, 93.4, 'Buttons can show their shortcuts while you learn them.'],
      ] },
    ];
    const tabs = $('.tour-tabs'), img = $('#tour-img'), spots = $('#tour-spots'), notes = $('#tour-notes');
    if (!tabs) return;
    tabs.innerHTML = TOUR.map((t, i) => `<button type="button" role="tab" id="tour-tab-${i}" aria-controls="tour-panel" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${t.tab}</button>`).join('');
    const tabBtns = $$('[role="tab"]', tabs);
    function show(i) {
      const t = TOUR[i];
      tabBtns.forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); b.tabIndex = i === j ? 0 : -1; });
      $('#tour-panel').setAttribute('aria-labelledby', `tour-tab-${i}`);
      img.src = `assets/${t.img}.webp`; img.alt = t.alt;
      spots.innerHTML = t.spots.map(([x, y, text], k) => `<button type="button" class="spot" style="left:${x}%;top:${y}%" data-k="${k}" aria-label="${k + 1}. ${text.replace(/"/g, '&quot;')}">${k + 1}</button>`).join('');
      notes.innerHTML = t.spots.map(([, , text], k) => `<li data-k="${k}"><span class="step-num small" aria-hidden="true">${k + 1}</span><span>${text}</span></li>`).join('');
    }
    function mark(k) {
      $$('.spot', spots).forEach((s) => s.classList.toggle('on', s.dataset.k === k));
      $$('li', notes).forEach((l) => l.classList.toggle('on', l.dataset.k === k));
    }
    tabs.addEventListener('click', (e) => { const b = e.target.closest('[role="tab"]'); if (b) show(tabBtns.indexOf(b)); });
    tabs.addEventListener('keydown', (e) => {
      const i = tabBtns.indexOf(document.activeElement);
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (i < 0 || !d) return;
      e.preventDefault(); const j = (i + d + tabBtns.length) % tabBtns.length; tabBtns[j].focus(); show(j);
    });
    [spots, notes].forEach((el) => {
      el.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-k]'); if (t) mark(t.dataset.k); });
      el.addEventListener('focusin', (e) => { const t = e.target.closest('[data-k]'); if (t) mark(t.dataset.k); });
      el.addEventListener('pointerleave', () => mark(null));
    });
    spots.addEventListener('click', (e) => { const t = e.target.closest('[data-k]'); if (t) mark(t.dataset.k); });
    show(0);
  })();

  // ---------- comparison ----------
  (function compare() {
    const table = $('#compare-table');
    if (!table) return;
    const LABEL = { y: 'Yes', p: 'Partly', n: 'No' };
    const NOTE = ['¹', '²', '³', '⁴'];
    $$('td', table).forEach((td) => {
      const note = td.dataset.note ? `<sup>${NOTE[td.dataset.note - 1]}</sup>` : '';
      td.innerHTML = `<span class="m" data-v="${td.dataset.v}" aria-hidden="true"></span><span class="sr">${LABEL[td.dataset.v]}</span>${note}`;
    });
    const rows = $$('tbody tr', table);
    const apps = $$('thead th', table).slice(1).map((th) => th.textContent);
    const cell = (row, app) => row.children[app + 1].dataset.v;
    const rowOf = (key) => rows.find((r) => r.dataset.key === key);
    let sys = 'any';
    const free = $('#cmp-free');
    const SYS = { any: '', mac: 'run on macOS', win: 'run on Windows', linux: 'run on Linux' };
    function apply() {
      const pass = apps.map((_, a) => (sys === 'any' || cell(rowOf(sys), a) === 'y')
        && (!free.checked || (cell(rowOf('free'), a) === 'y' && cell(rowOf('oss'), a) === 'y')));
      $$('tr', table).forEach((tr) => {
        Array.from(tr.children).slice(1).forEach((c, a) => c.classList.toggle('dim', !pass[a]));
      });
      let unique = 0;
      rows.forEach((r) => {
        const only = cell(r, 0) === 'y' && apps.every((_, a) => a === 0 || !pass[a] || cell(r, a) !== 'y');
        r.classList.toggle('only', only);
        if (only) unique++;
      });
      const n = pass.filter(Boolean).length;
      const what = [SYS[sys], free.checked ? 'are free and open source' : ''].filter(Boolean).join(' and ');
      const others = n - 1;
      $('#compare-summary').innerHTML = (what ? `<strong>${n} of ${apps.length}</strong> apps ${what}. ` : '')
        + (others > 0
          ? `<strong>${unique}</strong> ${unique === 1 ? 'row is' : 'rows are'} marked <span class="only-chip">only SkitchCraft</span>: no other ${what ? 'matching ' : ''}app in the table does ${unique === 1 ? 'it' : 'them'}.`
          : 'SkitchCraft is the only app in the table that matches.');
    }
    segmented($('.compare-filters .seg'), (b) => { sys = b.dataset.sys; apply(); });
    free.addEventListener('change', apply);
    apply();
  })();

  // ---------- download ----------
  (function download() {
    const os = /Android|iPhone|iPad/.test(ua) ? null : /Mac/.test(ua) ? 'mac' : /Win/.test(ua) ? 'win' : /Linux|X11|CrOS/.test(ua) ? 'linux' : null;
    if (os) { const card = $(`.os[data-os="${os}"]`); if (card) card.classList.add('you'); }
  })();
  function copyBuild(btn) {
    const pre = $('#build-cmds');
    const text = pre.textContent.split('\n').map((l) => l.replace(/\s+#.*$/, '')).join('\n');
    const done = (msg) => { if (btn) { const old = btn.dataset.label || btn.textContent; btn.dataset.label = old; btn.textContent = msg; setTimeout(() => { btn.textContent = old; }, 1800); } };
    const select = () => { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); done('Selected, press ' + keyLabel('⌘C')); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done('Copied'), select);
    else select();
  }
  $('#copy-build').addEventListener('click', (e) => copyBuild(e.currentTarget));

  // ---------- command palette ----------
  (function palette() {
    const box = $('#palette'), input = $('#palette-input'), list = $('#palette-list');
    const tool = (id, v) => () => { go('#try'); E() && E().setTool(id, v); };
    const editor = (fn) => () => { go('#try'); E() && E()[fn](); };
    const link = (href) => () => { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); };
    const CMDS = [
      ['Go to', 'Try the editor', () => go('#try')],
      ['Go to', 'Redaction demo', () => go('#redact')],
      ['Go to', 'PDF demo', () => go('#pdf')],
      ['Go to', 'Features', () => go('#features')],
      ['Go to', 'Interface tour', () => go('#tour')],
      ['Go to', 'Keyboard shortcuts', () => go('#keys')],
      ['Go to', 'Comparison', () => go('#compare')],
      ['Go to', 'Download', () => go('#get')],
      ['Tool', 'Arrow', tool('arrow'), 'A'],
      ['Tool', 'Text', tool('text'), 'T'],
      ['Tool', 'Rounded rectangle', tool('shape', 'round'), 'R'],
      ['Tool', 'Rectangle', tool('shape', 'rect')],
      ['Tool', 'Ellipse', tool('shape', 'ellipse')],
      ['Tool', 'Pen', tool('pen', 'pen'), 'P'],
      ['Tool', 'Highlighter', tool('pen', 'highlighter')],
      ['Tool', 'Pixelate', tool('redact', 'rect'), 'B'],
      ['Tool', 'Pixelate, round', tool('redact', 'round')],
      ['Tool', 'Step numbers', tool('step'), 'N'],
      ['Edit', 'Undo', editor('undo'), '⌘Z'],
      ['Edit', 'Redo', editor('redo'), '⇧⌘Z'],
      ['Edit', 'Clear annotations', editor('clear')],
      ['Edit', 'Reset the example', editor('reset')],
      ['Image', 'Copy the picture', editor('copy')],
      ['Image', 'Export PNG', editor('exportPNG')],
      ['PDF', 'Find in the PDF', () => { go('#pdf'); setTimeout(() => { const i = $('#pdf-find-input'); i.focus({ preventScroll: true }); i.select(); }, reduced() ? 0 : 450); }, '⌘F'],
      ['View', 'Dark theme', () => setTheme('dark')],
      ['View', 'Light theme', () => setTheme('light')],
      ['View', 'Match the system theme', () => setTheme('system')],
      ['Get', 'Copy the build commands', () => { go('#get'); copyBuild($('#copy-build')); }],
      ['Get', 'Open the source code on GitHub', link(REPO)],
    ];
    let shown = [], active = 0, lastFocus = null;
    function score(cmd, q) {
      if (!q) return 1;
      const name = cmd[1].toLowerCase(), all = `${cmd[0]} ${cmd[1]}`.toLowerCase();
      if (name.startsWith(q)) return 4;
      if (name.split(/[\s,]+/).some((w) => w.startsWith(q))) return 3;
      if (all.includes(q)) return 2;
      let i = 0; for (const ch of all) if (ch === q[i]) i++;
      return i === q.length ? 1 : 0;
    }
    function draw() {
      const q = input.value.trim().toLowerCase();
      shown = CMDS.map((c, i) => [c, score(c, q), i]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((x) => x[0]);
      active = Math.min(active, Math.max(0, shown.length - 1));
      list.innerHTML = shown.length
        ? shown.map((c, i) => `<li role="option" id="pc-${i}" aria-selected="${i === active}" data-i="${i}"><span class="pc-cat">${c[0]}</span><span class="pc-name">${c[1]}</span>${c[3] ? `<kbd>${keyLabel(c[3])}</kbd>` : ''}</li>`).join('')
        : '<li class="pc-empty" role="presentation">No command matches. Try “arrow”, “pdf” or “dark”.</li>';
      input.setAttribute('aria-activedescendant', shown.length ? `pc-${active}` : '');
      const el = $(`#pc-${active}`); if (el) el.scrollIntoView({ block: 'nearest' });
    }
    function open() {
      if (!box.hidden) return;
      lastFocus = document.activeElement;
      box.hidden = false; document.body.classList.add('palette-open');
      input.value = ''; active = 0; draw(); input.focus();
    }
    function close() {
      if (box.hidden) return;
      box.hidden = true; document.body.classList.remove('palette-open');
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }
    function run(i) { const c = shown[i]; if (!c) return; close(); c[2](); }
    input.addEventListener('input', () => { active = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); run(active); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') e.preventDefault();
    });
    list.addEventListener('pointermove', (e) => { const li = e.target.closest('[data-i]'); if (li && +li.dataset.i !== active) { active = +li.dataset.i; draw(); } });
    list.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) run(+li.dataset.i); });
    box.addEventListener('click', (e) => { if (e.target.closest('[data-close-palette]')) close(); });
    $$('[data-open-palette]').forEach((b) => b.addEventListener('click', open));
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (box.hidden) open(); else close(); }
    });
  })();
})();
