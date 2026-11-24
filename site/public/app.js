// SkitchCraft landing page: the live annotation demo, the redaction test, the PDF line editor, the screen tabs,
// the comparison table, the command palette and the sign-up forms. No dependencies.
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const typing = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

  if (!isMac) $$('[data-mod]').forEach((k) => { k.textContent = 'Ctrl'; });

  let toastTimer;
  function toast(message) {
    const el = $('[data-toast]');
    el.textContent = message;
    el.setAttribute('data-show', '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.removeAttribute('data-show'), 2600);
  }

  function goTo(id) {
    $(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  }

  // ---------------------------------------------------------------- live annotation demo

  const demo = (() => {
    const root = $('#demo');
    if (!root) return null;
    const W = 1200, H = 760; // the sample picture, in CSS pixels; every annotation is stored in these units
    const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
    const COLORS = [['#f0326e', 'Pink'], ['#ff9500', 'Orange'], ['#ffd60a', 'Yellow'], ['#30b85c', 'Green'], ['#2f7bf6', 'Blue'], ['#1d1d1f', 'Black']];
    // The five e-mail addresses of the sample dashboard (measured from scripts/screenshots/samples/dashboard.html).
    const EMAILS = [295, 349, 403, 457, 511].map((y) => ({ x1: 948, x2: 1012, y: y + 9 }));
    const SEED = [
      { type: 'rect', color: '#f0326e', x: 704, y: 83, w: 238, h: 127 },
      { type: 'text', color: '#f0326e', x: 452, y: 322, text: 'Why did conversion drop?' },
      { type: 'arrow', color: '#f0326e', x1: 772, y1: 284, x2: 814, y2: 218 },
      { type: 'pixel', x: 939, y: 294, w: 152, h: 19 },
      { type: 'pixel', x: 939, y: 348, w: 122, h: 19 },
      { type: 'step', color: '#f0326e', x: 1052, y: 30 },
    ];

    const stage = $('.stage', root), img = $('.shot', stage), svg = $('.ink', stage);
    const hint = $('[data-hint]'), history = $('[data-history]', root), stepLabel = $('[data-step]', root);
    const toolButtons = $$('[data-tool]', root), inks = $('.inks', root);

    let items = [], cursor = 0, draft = null, tool = 'arrow', color = COLORS[0][0];
    let fresh = -1, introTimer = 0, introDone = false, hot = false, textInput = null;

    inks.innerHTML = COLORS.map(([c, name], i) =>
      `<button type="button" role="radio" aria-checked="${i === 0}" aria-label="${name}" data-ink="${c}" style="--c:${c}"></button>`).join('');

    function arrowPoints({ x1, y1, x2, y2 }) {
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const head = Math.min(len * 0.5, 36), wing = Math.min(len * 0.3, 20), shaft = Math.min(len * 0.12, 7.5), tail = 1.2;
      const bx = x2 - ux * head, by = y2 - uy * head;       // where the shaft meets the head
      const kx = bx - ux * head * 0.18, ky = by - uy * head * 0.18; // the barbs sweep back a little
      return [
        [x1 + nx * tail, y1 + ny * tail], [bx + nx * shaft, by + ny * shaft], [kx + nx * wing, ky + ny * wing], [x2, y2],
        [kx - nx * wing, ky - ny * wing], [bx - nx * shaft, by - ny * shaft], [x1 - nx * tail, y1 - ny * tail],
      ].map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
    }

    // Same rule as the app: finer blocks on small areas, never smaller than 6 px.
    function pixelHref(r) {
      const k = img.naturalWidth / W;
      const block = Math.max(6, Math.ceil(Math.max(r.w, r.h) / 24));
      const cols = Math.max(1, Math.round(r.w / block)), rows = Math.max(1, Math.round(r.h / block));
      const c = document.createElement('canvas');
      c.width = cols; c.height = rows;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      try {
        g.drawImage(img, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, cols, rows);
        return c.toDataURL();
      } catch { return ''; }
    }

    function draw(it, i, stepNo) {
      const pop = i === fresh ? ' class="pop"' : '';
      const sh = ' filter="url(#sc-shadow)"';
      switch (it.type) {
        case 'arrow':
          return `<polygon${pop}${sh} points="${arrowPoints(it)}" fill="${it.color}" stroke="#fff" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke"/>`;
        case 'text':
          return `<text${pop}${sh} x="${it.x}" y="${it.y}" font-family="${FONT}" font-size="34" font-weight="800" fill="${it.color}" stroke="#fff" stroke-width="8" stroke-linejoin="round" paint-order="stroke">${esc(it.text)}</text>`;
        case 'rect':
          return `<g${pop}${sh} fill="none"><rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="10" stroke="#fff" stroke-width="10"/>`
            + `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="10" stroke="${it.color}" stroke-width="5.5"/></g>`;
        case 'pen':
          return `<path${pop} d="M${it.pts.map((p) => p.join(' ')).join('L')}" fill="none" stroke="#ffe14d" stroke-opacity=".6" stroke-width="24" stroke-linecap="round" stroke-linejoin="round" style="mix-blend-mode:multiply"/>`;
        case 'pixel':
          return `<image${pop} href="${it.href ?? pixelHref(it)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="none" style="image-rendering:pixelated"/>`;
        case 'step':
          return `<g${pop}${sh}><circle cx="${it.x}" cy="${it.y}" r="19" fill="${it.color}" stroke="#fff" stroke-width="3.5"/>`
            + `<text x="${it.x}" y="${it.y}" dy=".36em" text-anchor="middle" font-family="${FONT}" font-size="21" font-weight="800" fill="#fff">${stepNo}</text></g>`;
        default: return '';
      }
    }

    function markup() {
      let step = 0;
      const shown = items.slice(0, cursor).map((it, i) => draw(it, i, it.type === 'step' ? ++step : 0));
      if (draft) shown.push(draw(draft, -2, step + 1));
      return '<defs><filter id="sc-shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.6" flood-opacity=".3"/></filter></defs>'
        + shown.join('');
    }

    function unreadEmails() {
      const boxes = items.slice(0, cursor).filter((it) => it.type === 'pixel');
      return EMAILS.filter((e) => !boxes.some((b) => b.x <= e.x1 && b.x + b.w >= e.x2 && b.y <= e.y && b.y + b.h >= e.y)).length;
    }

    function render() {
      svg.innerHTML = markup();
      fresh = -1;
      history.max = String(items.length);
      history.value = String(cursor);
      history.disabled = items.length === 0;
      stepLabel.textContent = items.length ? `Step ${cursor} of ${items.length}` : 'Nothing drawn yet';
      $('[data-act="undo"]', root).disabled = cursor === 0;
      $('[data-act="redo"]', root).disabled = cursor === items.length;
      $('[data-act="clear"]', root).disabled = cursor === 0;
      if (!introDone) return;
      const left = unreadEmails();
      hint.textContent = left === 0
        ? 'All five are hidden. In the app those pixels are replaced in the saved picture, not covered.'
        : `Your turn. ${left} e-mail ${left === 1 ? 'address is' : 'addresses are'} still readable on the right: pick Pixelate and drag over ${left === 1 ? 'it' : 'them'}.`;
    }

    function commit(it) {
      items = items.slice(0, cursor); // drawing after stepping back starts a new branch, as in the app
      if (it.type === 'pixel') it.href = pixelHref(it);
      items.push(it);
      cursor = items.length;
      fresh = cursor - 1;
      render();
    }

    function setTool(next) {
      tool = next;
      toolButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
      closeText(true);
    }

    function endIntro() {
      clearInterval(introTimer);
      introDone = true;
    }

    function intro() {
      if (introDone || introTimer) return;
      if (reducedMotion) {
        SEED.forEach((s) => items.push(s.type === 'pixel' ? { ...s, href: pixelHref(s) } : { ...s }));
        cursor = items.length;
        endIntro();
        render();
        return;
      }
      let n = 0;
      introTimer = setInterval(() => {
        commit({ ...SEED[n++] });
        if (n === SEED.length) { endIntro(); render(); }
      }, 430);
    }

    function point(e) {
      const r = svg.getBoundingClientRect();
      return { x: clamp(((e.clientX - r.left) / r.width) * W, 0, W), y: clamp(((e.clientY - r.top) / r.height) * H, 0, H) };
    }

    function closeText(save) {
      const input = textInput;
      if (!input) return;
      textInput = null;
      const text = input.value.trim();
      if (save && text) commit({ type: 'text', color: input.dataset.color, x: +input.dataset.x, y: +input.dataset.y + 12, text });
      input.remove();
    }

    function openText(p) {
      closeText(true);
      const scale = svg.getBoundingClientRect().width / W;
      const input = document.createElement('input');
      input.className = 'demo-text';
      input.setAttribute('aria-label', 'Text to put on the picture');
      input.maxLength = 60;
      input.dataset.x = Math.min(p.x, W * 0.7); input.dataset.y = p.y; input.dataset.color = color;
      input.style.cssText = `left:${(Math.min(p.x, W * 0.7) / W) * 100}%;top:${(p.y / H) * 100}%;--fs:${Math.max(14, 34 * scale)}px;--c:${color}`;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') closeText(true);
        else if (e.key === 'Escape') closeText(false);
        e.stopPropagation();
      });
      input.addEventListener('blur', () => closeText(true));
      stage.append(input);
      textInput = input;
      requestAnimationFrame(() => input.focus());
    }

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !img.complete) return;
      if (!introDone) { endIntro(); }
      const p = point(e);
      if (tool === 'text') { e.preventDefault(); openText(p); return; }
      if (tool === 'step') { commit({ type: 'step', color, x: p.x, y: p.y }); return; }
      svg.setPointerCapture(e.pointerId);
      if (tool === 'arrow') draft = { type: 'arrow', color, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      else if (tool === 'pen') draft = { type: 'pen', pts: [[Math.round(p.x), Math.round(p.y)]] };
      else draft = { type: tool, color, x0: p.x, y0: p.y, x: p.x, y: p.y, w: 0, h: 0 };
      e.preventDefault();
    });

    svg.addEventListener('pointermove', (e) => {
      if (!draft) return;
      const p = point(e);
      if (draft.type === 'arrow') { draft.x2 = p.x; draft.y2 = p.y; }
      else if (draft.type === 'pen') {
        const last = draft.pts[draft.pts.length - 1];
        if (Math.hypot(p.x - last[0], p.y - last[1]) > 5) draft.pts.push([Math.round(p.x), Math.round(p.y)]);
      } else {
        draft.x = Math.round(Math.min(draft.x0, p.x)); draft.y = Math.round(Math.min(draft.y0, p.y));
        draft.w = Math.round(Math.abs(p.x - draft.x0)); draft.h = Math.round(Math.abs(p.y - draft.y0));
      }
      svg.innerHTML = markup();
    });

    function finish() {
      const d = draft;
      if (!d) return;
      draft = null;
      const ok = d.type === 'arrow' ? Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 14
        : d.type === 'pen' ? d.pts.length > 2
        : d.w > 8 && d.h > 6;
      if (ok) commit(d); else render();
    }
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', () => { draft = null; render(); });

    function undo() { if (cursor > 0) { endIntro(); cursor--; render(); } }
    function redo() { if (cursor < items.length) { cursor++; render(); } }
    function clear() { if (cursor > 0) { endIntro(); items = []; cursor = 0; render(); } }

    async function flatten() {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${c.width}" height="${c.height}">${markup()}</svg>`;
      const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
      try {
        const overlay = new Image();
        overlay.src = url;
        await overlay.decode();
        g.drawImage(overlay, 0, 0, c.width, c.height);
      } finally { URL.revokeObjectURL(url); }
      return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('empty'))), 'image/png'));
    }

    async function copy() {
      const picture = flatten();
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
        toast('Copied. Paste it into any app.');
      } catch {
        try {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(await picture);
          a.download = 'Dashboard annotated.png';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          toast('Saved as a PNG file.');
        } catch { toast('This browser would not hand over the picture.'); }
      }
    }

    root.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.tool) { endIntro(); setTool(t.dataset.tool); }
      else if (t.dataset.ink) {
        color = t.dataset.ink;
        $$('[data-ink]', inks).forEach((b) => b.setAttribute('aria-checked', String(b === t)));
      } else if (t.dataset.act === 'undo') undo();
      else if (t.dataset.act === 'redo') redo();
      else if (t.dataset.act === 'clear') clear();
      else if (t.dataset.act === 'copy') copy();
    });
    history.addEventListener('input', () => { endIntro(); cursor = +history.value; render(); });

    // Single-letter tool shortcuts, as in the app, while the pointer or the focus is on the demo.
    root.addEventListener('pointerenter', () => { hot = true; });
    root.addEventListener('pointerleave', () => { hot = false; });
    const KEYS = { a: 'arrow', t: 'text', r: 'rect', p: 'pen', b: 'pixel', n: 'step' };
    document.addEventListener('keydown', (e) => {
      if (!(hot || root.contains(document.activeElement)) || typing(e.target) || $('#palette').open) return;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); return; }
      if (mod || e.altKey || e.ctrlKey || e.metaKey) return;
      const next = KEYS[e.key.toLowerCase()];
      if (next) { endIntro(); setTool(next); }
    });

    const start = () => {
      render();
      if (!('IntersectionObserver' in window)) { intro(); return; }
      const seen = new IntersectionObserver((entries) => {
        if (entries.some((en) => en.isIntersecting)) { seen.disconnect(); setTimeout(intro, 350); }
      }, { threshold: 0.3 });
      seen.observe(stage);
    };
    if (img.complete && img.naturalWidth) start(); else img.addEventListener('load', start, { once: true });

    return {
      use(next) { endIntro(); setTool(next); goTo('#demo'); root.focus({ preventScroll: true }); render(); },
      undo, copy,
    };
  })();

  // ---------------------------------------------------------------- redaction test

  // A small mosaic that looks like pixelated dark text on a white field. There is no text under it.
  function mosaic(cols, rows) {
    const c = document.createElement('canvas');
    c.width = cols; c.height = rows;
    const g = c.getContext('2d');
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const v = Math.round(120 + rnd() * 110);
      g.fillStyle = `rgb(${v},${v + 3},${v + 10})`;
      g.fillRect(x, y, 1, 1);
    }
    return c.toDataURL();
  }

  $$('[data-peel]').forEach((card) => {
    const shot = $('.peel-shot', card), secret = $('.peel-secret', card), box = $('.peel-box', card), say = $('[data-say]', card);
    const burned = card.dataset.peel === 'burned';
    if (burned) secret.style.backgroundImage = `url(${mosaic(22, 3)})`;
    const off = { x: 0, y: 0 };
    let grab = null;

    const place = () => {
      const pad = burned ? 0 : 4;
      box.style.left = `${secret.offsetLeft - pad}px`;
      box.style.top = `${secret.offsetTop - pad}px`;
      box.style.width = `${secret.offsetWidth + pad * 2}px`;
      box.style.height = `${secret.offsetHeight + pad * 2}px`;
    };
    place();
    new ResizeObserver(place).observe(shot);

    function tell(state, message) { say.dataset.state = state; say.textContent = message; }
    function moveLayer(x, y) {
      off.x = clamp(x, -box.offsetLeft, shot.clientWidth - box.offsetLeft - box.offsetWidth);
      off.y = clamp(y, -box.offsetTop, shot.clientHeight - box.offsetTop - box.offsetHeight);
      box.style.transform = `translate(${off.x}px, ${off.y}px)`;
      if (Math.hypot(off.x, off.y) > 22) tell('leak', 'There is the key. The box was only lying on top of it.');
      else tell('', 'Looks safe.');
    }
    function tug(x, y) {
      const t = `translate(${clamp(x * 0.1, -9, 9)}px, ${clamp(y * 0.1, -6, 6)}px)`;
      secret.style.transition = 'none';
      secret.style.transform = t;
      tell('safe', 'Nothing to move aside. Those pixels are the picture now.');
    }
    function release() {
      secret.style.transition = reducedMotion ? 'none' : 'transform .35s cubic-bezier(.3, 1.6, .5, 1)';
      secret.style.transform = '';
    }

    box.addEventListener('pointerdown', (e) => {
      box.setPointerCapture(e.pointerId);
      grab = { x: e.clientX - off.x, y: e.clientY - off.y };
      e.preventDefault();
    });
    box.addEventListener('pointermove', (e) => {
      if (!grab) return;
      if (burned) tug(e.clientX - grab.x, e.clientY - grab.y); else moveLayer(e.clientX - grab.x, e.clientY - grab.y);
    });
    const drop = () => { grab = null; if (burned) release(); };
    box.addEventListener('pointerup', drop);
    box.addEventListener('pointercancel', drop);
    box.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] }[e.key];
      if (!d) return;
      e.preventDefault();
      if (burned) { tug(d[0] * 6, d[1] * 6); setTimeout(release, 140); } else moveLayer(off.x + d[0], off.y + d[1]);
    });
  });

  // ---------------------------------------------------------------- PDF: find and edit a line

  (() => {
    const root = $('#pdfdemo');
    if (!root) return;
    const lines = $$('.pdf-line', root), find = $('[data-find]', root), count = $('[data-find-count]', root), status = $('[data-pdf-status]', root);
    const TYPO = 'invocie';
    let editing = null;

    lines.forEach((l) => { l.dataset.text = l.textContent; l.tabIndex = 0; l.title = 'Double-click to edit this line'; });

    function paint() {
      const q = find.value.trim().toLowerCase();
      let hits = 0;
      for (const l of lines) {
        if (l === editing) continue;
        const text = l.dataset.text;
        if (!q) { l.textContent = text; continue; }
        let html = '', from = 0, at;
        const low = text.toLowerCase();
        while ((at = low.indexOf(q, from)) !== -1) {
          html += `${esc(text.slice(from, at))}<mark>${esc(text.slice(at, at + q.length))}</mark>`;
          from = at + q.length;
          hits++;
        }
        l.innerHTML = html + esc(text.slice(from));
      }
      count.textContent = q ? (hits === 1 ? '1 match' : `${hits} matches`) : '';
    }

    function edit(line) {
      if (editing === line) return;
      if (editing) editing.blur();
      editing = line;
      line.textContent = line.dataset.text;
      line.setAttribute('contenteditable', 'plaintext-only');
      if (line.contentEditable !== 'plaintext-only') line.setAttribute('contenteditable', 'true');
      line.spellcheck = false;
      line.focus();
      const node = line.firstChild, at = line.dataset.text.indexOf(TYPO);
      if (node) {
        const range = document.createRange();
        if (at >= 0) { range.setStart(node, at); range.setEnd(node, at + TYPO.length); } else { range.selectNodeContents(line); range.collapse(false); }
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      status.textContent = 'Editing one line. Press Enter to save it.';
    }

    function commit(line, keep) {
      if (editing !== line) return;
      const before = line.dataset.text;
      const after = keep ? line.textContent.replace(/\s+/g, ' ').trim() || before : before;
      editing = null;
      line.removeAttribute('contenteditable');
      line.dataset.text = after;
      if (after !== before) {
        status.textContent = before.includes(TYPO) && !after.includes(TYPO)
          ? 'Typo fixed. The line is saved as real text, in the page’s own font.'
          : 'Line saved as real text, in the page’s own font.';
      } else status.textContent = 'Page 1 of 2';
      paint();
    }

    for (const l of lines) {
      l.addEventListener('dblclick', () => edit(l));
      l.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') edit(l); });
      l.addEventListener('keydown', (e) => {
        if (editing !== l) { if (e.key === 'Enter') { e.preventDefault(); edit(l); } return; }
        if (e.key === 'Enter') { e.preventDefault(); l.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); commit(l, false); l.blur(); }
      });
      l.addEventListener('blur', () => commit(l, true));
    }
    find.addEventListener('input', paint);
  })();

  // ---------------------------------------------------------------- interface tour

  (() => {
    const tabs = $$('.tabs [role="tab"]');
    const picture = $('[data-tour-img]'), caption = $('[data-tour-cap]'), panel = $('#tour-panel');
    if (!tabs.length) return;
    function show(tab, focus) {
      tabs.forEach((t) => { const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
      picture.src = `img/shot-${tab.dataset.shot}.jpg`;
      picture.alt = tab.dataset.alt;
      caption.textContent = tab.dataset.cap;
      panel.setAttribute('aria-labelledby', tab.id);
      if (focus) tab.focus();
    }
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => show(tab));
      tab.addEventListener('pointerenter', () => { new Image().src = `img/shot-${tab.dataset.shot}.jpg`; }, { once: true });
      tab.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (step) { e.preventDefault(); show(tabs[(i + step + tabs.length) % tabs.length], true); }
      });
    });
  })();

  // ---------------------------------------------------------------- comparison table

  (() => {
    const table = $('[data-cmp]');
    if (!table) return;
    const APPS = ['SkitchCraft', 'Skitch', 'CleanShot X', 'Shottr', 'Flameshot', 'ShareX'];
    // y yes, p partly, n no; one letter per app, in the order above.
    const ROWS = [
      ['macOS', 'yyyyyn'], ['Windows', 'ynnnyy'], ['Linux', 'ynnnyn'],
      ['Free', 'yynpyy'], ['Open source', 'ynnnyy'], ['Still being updated', 'ynyyyy'],
      ['Capture, arrows, text, shapes, pixelate', 'yyyyyy'],
      ['Annotate PDFs', 'yynnnn'], ['Edit the text of a PDF', 'ynnnnn'],
      ['Folder viewer with filmstrip and grid', 'ynnnnn'], ['Open and annotate animated GIFs', 'ynnnnn'],
      ['Crop, rotate, resize, adjust colours', 'ypppny'],
      ['Screen recording', 'ynynny'],
      ['Copy text from a picture', 'pnyyny'],
      ['Scrolling capture', 'nnyyny'],
    ];
    const WORD = { y: 'yes', p: 'partly', n: 'no' }, MARK = { y: 'mk-yes', p: 'mk-part', n: 'mk-no' };
    const col = (i) => (i === 0 ? ' class="us"' : ` data-c="${i}"`);
    table.insertAdjacentHTML('beforeend',
      `<thead><tr><td></td>${APPS.map((a, i) => `<th scope="col"${col(i)}>${a}</th>`).join('')}</tr></thead><tbody>`
      + ROWS.map(([label, marks]) => `<tr><th scope="row">${label}</th>${[...marks].map((m, i) =>
        `<td${col(i)}><span class="mk ${MARK[m]}" aria-hidden="true"></span><span class="sr">${WORD[m]}</span></td>`).join('')}</tr>`).join('')
      + '</tbody>');
    const buttons = $$('.vs [data-vs]');
    function pick(vs) {
      table.dataset.vs = vs;
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vs === vs)));
    }
    buttons.forEach((b) => b.addEventListener('click', () => pick(b.dataset.vs)));
    pick(matchMedia('(max-width: 720px)').matches ? '1' : 'all');
  })();

  // ---------------------------------------------------------------- command palette

  (() => {
    const dialog = $('#palette');
    if (!dialog?.showModal) { $$('[data-open-palette]').forEach((b) => { b.hidden = true; }); return; }
    const input = $('[data-palette-input]', dialog), list = $('[data-palette-list]', dialog);
    const COMMANDS = [
      ['Get the download link', 'Sign up', () => { goTo('#top'); setTimeout(() => $('#email-hero').focus({ preventScroll: true }), 450); }],
      ['Draw an arrow', 'A', () => demo?.use('arrow')],
      ['Write on the picture', 'T', () => demo?.use('text')],
      ['Outline something', 'R', () => demo?.use('rect')],
      ['Highlight something', 'P', () => demo?.use('pen')],
      ['Pixelate something private', 'B', () => demo?.use('pixel')],
      ['Number the steps', 'N', () => demo?.use('step')],
      ['Undo the last mark', isMac ? '⌘Z' : 'Ctrl+Z', () => demo?.undo()],
      ['Copy the annotated picture', '', () => demo?.copy()],
      ['Try to peel off a redaction', 'Redaction', () => goTo('#redact')],
      ['Fix a typo in a PDF', 'PDFs', () => goTo('#pdf')],
      ['Look at the interface', 'Interface', () => goTo('#tour')],
      ['See the whole toolbox', 'Features', () => goTo('#keys')],
      ['Compare with other apps', 'Compare', () => goTo('#compare')],
    ];
    let shown = COMMANDS, active = 0;

    function paint() {
      const q = input.value.trim().toLowerCase();
      shown = COMMANDS.filter(([name]) => q.split(/\s+/).every((word) => name.toLowerCase().includes(word)));
      active = clamp(active, 0, Math.max(0, shown.length - 1));
      list.innerHTML = shown.length
        ? shown.map(([name, hintText], i) => `<li role="option" id="cmd-${i}" aria-selected="${i === active}" data-i="${i}"><span>${name}</span>${hintText ? `<small>${hintText}</small>` : ''}</li>`).join('')
        : '<li class="empty">No command with that name.</li>';
      input.setAttribute('aria-activedescendant', shown.length ? `cmd-${active}` : '');
      $(`#cmd-${active}`, list)?.scrollIntoView({ block: 'nearest' });
    }
    function open() { if (dialog.open) return; input.value = ''; active = 0; paint(); dialog.showModal(); input.focus(); }
    function run(i) {
      const cmd = shown[i];
      if (!cmd) return;
      dialog.close();
      cmd[2]();
    }

    input.addEventListener('input', () => { active = 0; paint(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % Math.max(1, shown.length); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + shown.length) % Math.max(1, shown.length); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); run(active); }
    });
    list.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) run(+li.dataset.i); });
    list.addEventListener('pointermove', (e) => {
      const li = e.target.closest('[data-i]');
      if (li && +li.dataset.i !== active) { active = +li.dataset.i; paint(); }
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    document.addEventListener('keydown', (e) => {
      if ((isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); dialog.open ? dialog.close() : open(); }
    });
    $$('[data-open-palette]').forEach((b) => b.addEventListener('click', open));
  })();

  // ---------------------------------------------------------------- sign-up forms

  (() => {
    const forms = $$('[data-join]');
    const guess = /Windows/i.test(navigator.userAgent) ? 'windows' : /Mac|iPhone|iPad/i.test(navigator.userAgent) ? 'macos' : /Linux|X11/i.test(navigator.userAgent) ? 'linux' : '';
    const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

    function done(address) {
      for (const f of forms) {
        f.setAttribute('data-done', '');
        const note = $('[data-join-note]', f);
        note.removeAttribute('data-state');
        note.textContent = address
          ? `You are on the list. The download link will go to ${address} when your seat opens.`
          : 'You are on the list. The download link will arrive by e-mail when your seat opens.';
      }
    }
    try { if (localStorage.getItem('sc-joined')) done(''); } catch { /* storage can be blocked; the form just shows again */ }

    for (const form of forms) {
      const email = $('input[name="email"]', form), button = $('button[type="submit"]', form), note = $('[data-join-note]', form);
      const idle = note.textContent;
      const choice = guess && $(`input[name="platform"][value="${guess}"]`, form);
      if (choice) choice.checked = true;
      const fail = (message, field) => {
        note.dataset.state = 'error';
        note.textContent = message;
        if (field) { email.setAttribute('aria-invalid', 'true'); email.focus(); }
      };
      email.addEventListener('input', () => {
        if (!email.hasAttribute('aria-invalid')) return;
        email.removeAttribute('aria-invalid');
        note.removeAttribute('data-state');
        note.textContent = idle;
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const address = email.value.trim();
        if (!EMAIL.test(address) || address.length > 254) { fail('That does not look like an e-mail address. Check it and send again.', true); return; }
        const data = new FormData(form);
        button.disabled = true;
        const label = button.textContent;
        button.textContent = 'Sending…';
        try {
          const res = await fetch(form.dataset.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: address,
              platform: data.get('platform') || 'unknown',
              source: form.dataset.source || '',
              locale: navigator.language || '',
              website: data.get('website') || '',
            }),
          });
          // A host that answers every unknown path with a page would otherwise look like a success.
          const reply = res.ok ? await res.json().catch(() => null) : null;
          if (reply?.ok === true) {
            try { localStorage.setItem('sc-joined', '1'); } catch { /* fine without it */ }
            done(address);
          } else if (res.status === 400) fail('That does not look like an e-mail address. Check it and send again.', true);
          else fail('The list did not take your address just now. Send it again in a minute.');
        } catch {
          fail('The list could not be reached. Check your connection and send again.');
        } finally {
          button.disabled = false;
          button.textContent = label;
        }
      });
    }
  })();
})();
