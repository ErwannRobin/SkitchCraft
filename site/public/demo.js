// The window at the top of the page: a working corner of the app (simple and advanced mode, every drawing tool,
// redaction, crop, stickers, history, the share sheet) on a sample picture.
import { glyph, icon } from './icons.js';
import { band, captureMenu, closeOnOutside, HIDE_CLEAR, palette, statusbar, TOOLS, topbar } from './window.js';
import { key, t as tr } from './i18n.js';
import * as ink from './ink.js';
import { CLOUD, SOCIAL, SYSTEM } from './targets.js';

const W = 2400, H = 1520, BASE = 5; // the sample picture and the app's base stroke for it
const NAME = 'Dashboard.skitchcraft';
// The five e-mail addresses of the sample dashboard, in picture pixels.
const EMAILS = [590, 698, 806, 914, 1022].map((y) => ({ x1: 1896, x2: 2024, y: y + 18 }));
const pink = '#f0326e';
const SEED = [
  { kind: 'highlight', x: 512, y: 330, width: 118, height: 40, color: '#ffcc00' },
  { kind: 'rect', x: 1418, y: 176, width: 456, height: 234, w: 10, color: pink, r: 22 },
  // at the chart's left edge: room for the longer translations before the customers card
  { kind: 'text', x: 520, y: 560, size: 58, color: pink, text: tr('Why did conversion drop?') },
  { kind: 'arrow', a: { x: 1300, y: 540 }, via: { x: 1418, y: 462 }, b: { x: 1560, y: 425 }, w: 16, color: pink },
  { kind: 'redact', x: 1874, y: 590, width: 316, height: 34 },
  { kind: 'redact', x: 1874, y: 698, width: 316, height: 34 },
  { kind: 'marker', x: 280, y: 185, r: 30, color: pink }, // 1 on Overview, in the sidebar
  { kind: 'marker', x: 2112, y: 64, r: 30, color: pink }, // 2 on New report
  { kind: 'stamp', x: 860, y: 214, r: 34, symbol: 'check', label: tr('Ship it'), color: '#34c759', rotation: -6 },
  { kind: 'emoji', x: 1230, y: 860, size: 96, ch: '🎉' },
];
// The categories are English ids, shown through tr().
const EMOJI = {
  [key('Smileys')]: '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😍 🤩 😘 😎 🤔 🤨 😐 🙄 😏 😬 😮 😲 😳 🥺 😢 😭 😱 😤 😡',
  [key('Gestures')]: '👍 👎 👌 ✌️ 🤞 👏 🙌 🙏 💪 👋 👉 👈 👆 👇 ✋',
  [key('Symbols')]: '❤️ 💔 ✅ ❌ ❓ ❗ ⭐ 🔥 ✨ 💯 ⚠️ 🚫 💬 💡 🎉',
};

export function createDemo({ root, hint, toast, goTo, openPalette, onMode, reducedMotion, isMac }) {
  const st = { color: pink, outline: '#ffffff', size: 'm', shape: 'roundRect', fill: false, pen: 'pen', redact: 'pixelate' };
  let states = [{ name: tr('Opened'), items: [], crop: null }], cur = 0;
  let tool = null, place = null, advanced = false, hidden = false, panel = null, selected = -1, draft = null, drag = null, fresh = -1;
  let introTimer = 0, introDone = false, hot = false, editor = null, emojiTab = 'Smileys', sheetMore = false;

  root.innerHTML = `${topbar({ name: NAME, live: true })}
    <div class="workspace"><div data-palette style="display:contents"></div>
      <div class="stage-col"><div data-band></div><div class="stage"><div class="ctx-dock" data-dock hidden><div class="ctx-dock-inner"><div class="ctxbar">${HIDE_CLEAR}</div></div></div>
        <div class="tool-keys" data-keys aria-hidden="true"></div>
        <div class="paper" data-paper><img class="paper-img" src="/img/dashboard.png" width="1800" height="1140" alt="${tr('A sample analytics dashboard with revenue figures, a chart and a list of customers with their e-mail addresses')}" draggable="false" fetchpriority="high"><svg class="paper-ink" viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr('Your annotations')}"></svg></div></div></div>
      <div class="panel-wrap" data-panel-wrap><div class="panel-shell" data-panel-body></div></div></div>
    ${statusbar({ name: NAME, dims: `${W} × ${H}`, id: 'tab-demo', live: true })}
    <div class="sheet-slot" data-sheet hidden></div>`;
  const $ = (s) => root.querySelector(s);
  const paper = $('[data-paper]'), img = $('.paper-img'), svg = $('.paper-ink'), k = () => img.naturalWidth / W;
  const items = () => states[cur].items, crop = () => states[cur].crop;
  const w = () => BASE * ink.SIZES[st.size];
  const scale = () => svg.getBoundingClientRect().width / W;

  // ---------------------------------------------------------------- state

  function commit(name, next, opts = {}) {
    states = states.slice(0, cur + 1); // drawing after stepping back starts a new branch, as in the app
    states.push({ name, items: next, crop: 'crop' in opts ? opts.crop : crop() });
    cur = states.length - 1;
    fresh = opts.fresh ? next.length - 1 : -1;
    paint();
  }
  const finishRedact = (it) => (it.kind === 'redact' && !it.href ? { ...it, href: ink.redactHref(img, k(), it, it.soft ? 'erase' : 'pixelate') } : it);
  const add = (it) => { selected = -1; commit(ink.NAMES[it.kind], [...items(), finishRedact(it)], { fresh: true }); };
  const go = (i) => { endIntro(); cur = ink.clamp(i, 0, states.length - 1); selected = -1; paint(); };
  const undo = () => go(cur - 1), redo = () => go(cur + 1);
  function endIntro() { clearInterval(introTimer); introDone = true; }

  // ---------------------------------------------------------------- drawing the interface

  function cropMarkup(c) {
    if (!c) return '';
    const u = 1 / Math.max(scale(), 0.01);
    return `<path d="M0 0H${W}V${H}H0Z M${c.x} ${c.y}v${c.height}h${c.width}v${-c.height}z" fill="rgba(0,0,0,.5)"/><rect x="${c.x}" y="${c.y}" width="${c.width}" height="${c.height}" fill="none" stroke="#fff" stroke-width="${1.5 * u}"/>`;
  }
  function selectionMarkup() {
    if (selected < 0 || !items()[selected]) return '';
    const b = ink.bounds(drag?.item ?? items()[selected]), u = 1 / Math.max(scale(), 0.01), m = 6 * u;
    return `<rect x="${b.x - m}" y="${b.y - m}" width="${b.width + 2 * m}" height="${b.height + 2 * m}" rx="${3 * u}" fill="none" stroke="var(--accent)" stroke-width="${1.5 * u}" stroke-dasharray="${5 * u} ${4 * u}"/>`;
  }
  function markup() {
    const list = items().slice();
    if (drag?.item) list[selected] = drag.item;
    if (draft && draft.kind !== 'crop') list.push(draft);
    return ink.defs(W, H) + (hidden ? '' : ink.drawAll(list, fresh));
  }
  function paintInk() {
    svg.innerHTML = markup() + cropMarkup(draft?.kind === 'crop' ? draft : crop()) + selectionMarkup();
  }
  function paintChrome() {
    // the palette and the band are redrawn: the focused button gets the focus back
    const f = document.activeElement, keep = root.contains(f) ? ['tool', 'well', 'do'].filter((x) => f.dataset[x]).map((x) => `[data-${x}="${f.dataset[x]}"]`)[0] : null;
    $('[data-palette]').innerHTML = palette(st, { tool, live: true });
    const simpleOptions = !advanced && !tool && !place;
    $('[data-band]').innerHTML = band(advanced, { options: simpleOptions ? HIDE_CLEAR : '' });
    $('[data-dock]').hidden = !advanced;
    $('[data-dock]').classList.toggle('empty', !!tool || !!place);
    root.querySelectorAll('[data-do="hide"]').forEach((b) => { b.setAttribute('aria-pressed', String(hidden)); const text = hidden ? tr('Show annotations') : tr('Hide annotations'); b.setAttribute('aria-label', text); b.querySelector('.lbl').textContent = text; });
    root.querySelectorAll('[data-do="clear"], [data-do="hide"]').forEach((b) => { b.disabled = !items().length; });
    root.classList.toggle('is-advanced', advanced);
    const t = TOOLS.find((x) => x.id === tool), ctrl = isMac ? '⌘' : 'Ctrl+';
    $('[data-keys]').innerHTML = `<p class="tool-keys-name">${t ? t.label : tr('Select')} <span>${t ? t.key : 'V'}</span></p>` + (t
      ? `<p><span>Esc</span>${tr('Back to Select')}</p>`
      : `<p><span>${isMac ? '⌫' : 'Delete'}</span>${tr('Delete the selected mark')}</p><p><span>${ctrl}Z</span>${tr('Undo')}</p><p><span>${isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z'}</span>${tr('Redo')}</p>`);
    svg.style.cursor = place ? 'copy' : !tool ? 'default' : tool === 'text' ? 'text' : ink.toolCursor(tool === 'shape' ? st.shape : tool === 'pen' ? st.pen : tool === 'redact' ? st.redact : tool, st.color);
    $('[data-pct]').firstChild.textContent = `${Math.max(1, Math.round(scale() * 100))}% `;
    const c = crop(), cr = $('[data-crop]');
    cr.hidden = !c;
    if (keep && !root.contains(document.activeElement)) root.querySelector(keep)?.focus({ preventScroll: true });
    if (c) cr.innerHTML = `${tr('Crop {size}', { size: `${Math.round(c.width)}×${Math.round(c.height)}` })} <button type="button" class="sb-crop-x" data-do="uncrop" aria-label="${tr('Clear crop')}">✕</button>`;
  }
  function paintPanel() {
    const wrap = $('[data-panel-wrap]'), body = $('[data-panel-body]');
    if (!advanced && panel && panel !== 'stickers') panel = null;
    wrap.classList.toggle('open', !!panel);
    wrap.inert = !panel;
    root.classList.toggle('has-panel', !!panel);
    root.querySelectorAll('[data-panel]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.panel === panel)));
    if (!panel) return;
    const head = (title) => `<div class="panel-tabs"><h2 class="panel-title">${title}</h2><button type="button" class="icon-btn small" data-do="close-panel" aria-label="${tr('Hide side panel')}">${icon('close', 14)}</button></div>`;
    if (panel === 'stickers') {
      body.innerHTML = `${head(tr('Stickers'))}<div class="panel stickers"><div class="cat-tabs" role="tablist">${Object.keys(EMOJI).map((c) => `<button type="button" role="tab" class="cat-tab" aria-selected="${c === emojiTab}" data-cat="${c}">${tr(c)}</button>`).join('')}</div>
        <div class="sticker-scroll"><div class="sticker-grid">${EMOJI[emojiTab].split(' ').map((e) => `<button type="button" class="sticker" data-emoji="${e}" aria-label="${tr('Sticker {emoji}', { emoji: e })}"><span class="emoji-char" aria-hidden="true">${e}</span></button>`).join('')}</div></div>
        <div><h3>${tr('Stamps')}</h3><div class="stamp-row">${ink.STAMPS.map(([label, sym, c], i) => `<button type="button" class="stamp-btn" data-stamp="${i}" style="--stamp:${c}"><span class="stamp-disc">${glyph(sym, 13)}</span>${label}</button>`).join('')}</div>
        <button type="button" class="step-tool" data-step-tool><span class="step-num">1</span><span class="step-num">2</span><span class="step-num">3</span><span>${tr('Step numbers')}</span></button></div></div>`;
    } else if (panel === 'history') {
      body.innerHTML = `${head(tr('Action history'))}<ul class="side-list">${states.map((s, i) => `<li class="hist-row${i === cur ? ' current' : i > cur ? ' undone' : ''}"><button type="button" class="hist-go" data-go="${i}"><span class="hist-dot"></span>${s.name}</button></li>`).reverse().join('')}</ul>`;
    } else if (panel === 'info') {
      const row = (a, b) => `<div class="insp-row"><dt>${a}</dt><dd>${b}</dd></div>`;
      body.innerHTML = `${head(tr('Info'))}<div class="insp"><section class="insp-sec"><h3>${tr('File')}</h3><dl>${row(tr('Name'), 'Dashboard.png')}${row(tr('Format'), 'PNG')}${row(tr('Pixel size'), `${W} × ${H} px`)}${row(tr('Colour profile'), 'sRGB IEC61966-2.1')}${row(tr('Bit depth'), tr('8-bit'))}${row(tr('Alpha'), tr('No'))}</dl></section><p class="insp-empty">${tr('This file has no camera or EXIF metadata.')}</p></div>`;
    } else body.innerHTML = `${head(tr('Notifications'))}<p class="side-empty">${tr('Nothing new.')}</p>`;
  }
  function paintHint() {
    if (!introDone) return;
    const boxes = items().filter((it) => it.kind === 'redact');
    const left = EMAILS.filter((e) => !boxes.some((b) => b.x <= e.x1 && b.x + b.width >= e.x2 && b.y <= e.y && b.y + b.height >= e.y)).length;
    hint.textContent = left === 0
      ? tr('All five are hidden. In the app those pixels are replaced in the saved picture, not covered.')
      : left === 1 ? tr('Your turn. One e-mail address is still readable on the right: pick Redact and drag over it.')
        : tr('Your turn. {count} e-mail addresses are still readable on the right: pick Redact and drag over them.', { count: left });
  }
  function paint() { paintChrome(); paintInk(); paintPanel(); paintHint(); fresh = -1; }

  // ---------------------------------------------------------------- tools, wells and flyouts

  function closePops() { root.querySelectorAll('.pop').forEach((p) => p.remove()); root.querySelectorAll('[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }
  function setTool(next) {
    closeText(true); closePops();
    place = null; selected = -1; draft = null;
    tool = tool === next ? null : next; // picking the tool in use puts it down
    paint();
  }
  function flyout(id) {
    const open = root.querySelector(`[data-wrap="${id}"] .pop`);
    closePops();
    if (open) return;
    const items_ = (list) => list.map(([v, label, body, checked, cls = '']) => `<button type="button" role="menuitemradio" class="pop-item ${cls}" aria-checked="${checked}" aria-label="${label}" title="${label}" data-set="${v}">${body}</button>`).join('');
    const t = TOOLS.find((x) => x.id === id);
    let html, cols, cls = '';
    if (t?.variants) {
      const key = id === 'shape' ? 'shape' : id;
      if (tool !== id) { tool = id; place = null; selected = -1; paint(); }
      const list = t.variants.map(([v, label]) => [`${key}:${v}`, label, glyph(v), st[key] === v, 'icon-item']);
      if (id === 'shape') list.push(['fill:0', tr('Outline'), glyph('outline'), !st.fill, 'icon-item gap-before'], ['fill:1', tr('Filled'), glyph('filled'), st.fill, 'icon-item']);
      html = items_(list); cols = list.length;
    } else if (id === 'color') {
      html = items_(ink.PALETTE.map(([name, c]) => [`color:${c}`, tr(name), `<span class="swatch" style="background:${c}"></span>`, st.color === c, 'swatch-item'])); cols = 5; cls = ' swatches';
    } else if (id === 'border') {
      html = items_([['outline:#ffffff', tr('White'), '<span class="swatch" style="background:#fff"></span>', st.outline === '#ffffff', 'swatch-item'], ['outline:#000000', tr('Black'), '<span class="swatch" style="background:#000"></span>', st.outline === '#000000', 'swatch-item'], ['outline:none', tr('None'), '<span class="swatch swatch-none"></span>', st.outline === 'none', 'swatch-item']]); cols = 3; cls = ' swatches';
    } else {
      const px = { s: 11, m: 14, l: 17.5, xl: 21, xxl: 24 }, name = { s: tr('Small'), m: tr('Medium'), l: tr('Large'), xl: tr('Extra large'), xxl: tr('Huge') };
      html = items_(Object.keys(ink.SIZES).map((s) => [`size:${s}`, name[s], glyph(tool === 'shape' ? st.shape : tool === 'pen' ? st.pen : tool, px[s]), st.size === s, 'size-item'])); cols = 5;
    }
    const wrap = root.querySelector(`[data-wrap="${id}"]`);
    wrap.insertAdjacentHTML('beforeend', `<div class="pop start side flyout${cls}" role="menu" style="grid-template-columns:repeat(${cols},auto)">${html}</div>`);
    wrap.querySelector('button').setAttribute('aria-expanded', 'true');
  }
  function setStyle(pair) {
    const [key, value] = [pair.slice(0, pair.indexOf(':')), pair.slice(pair.indexOf(':') + 1)];
    st[key] = key === 'fill' ? value === '1' : value;
    if (selected >= 0 && (key === 'color' || key === 'outline')) commit(tr('Restyle'), items().map((it, i) => (i === selected && it.kind !== 'redact' ? { ...it, [key]: value } : it)));
    closePops(); paint();
  }

  // ---------------------------------------------------------------- pointer

  const point = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: ink.clamp(((e.clientX - r.left) / r.width) * W, 0, W), y: ink.clamp(((e.clientY - r.top) / r.height) * H, 0, H) };
  };
  function closeText(save) {
    const ed = editor;
    if (!ed) return;
    editor = null;
    const text = ed.input.value.trim();
    ed.input.remove();
    if (save && text) add({ kind: 'text', x: ed.p.x, y: ed.p.y, size: ed.size, color: ed.color, outline: ed.outline, text });
  }
  function openText(p) {
    closeText(true);
    const size = 8 * w(), input = document.createElement('input');
    input.className = 'text-input';
    input.maxLength = 60;
    input.setAttribute('aria-label', tr('Text to put on the picture'));
    const at = { x: Math.min(p.x, W * 0.72), y: p.y - 0.5 * size };
    input.style.cssText = `left:${(at.x / W) * 100}%;top:${(at.y / H) * 100}%;font:bold ${Math.max(12, size * scale())}px/1.1 ${ink.FONT};color:${st.color};width:${((W - at.x) / W) * 92}%`;
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') closeText(true); else if (e.key === 'Escape') closeText(false); });
    input.addEventListener('blur', () => closeText(true));
    paper.append(input);
    editor = { input, p: at, size, color: st.color, outline: st.outline };
    requestAnimationFrame(() => input.focus());
  }

  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !img.complete) return;
    endIntro(); closePops(); hidden = false;
    const p = point(e);
    if (place) { add(place(p)); e.preventDefault(); return; }
    if (tool === 'text') { e.preventDefault(); openText(p); return; }
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();
    root.focus({ preventScroll: true });
    if (!tool) {
      selected = ink.hit(items(), p, 8 / scale());
      drag = selected >= 0 ? { from: p, item: null } : null;
      paint();
      return;
    }
    if (tool === 'crop') { draft = { kind: 'crop', from: p, x: p.x, y: p.y, width: 0, height: 0 }; return; }
    draft = { ...ink.build(tool, st, p, p, [p], w()), from: p };
  });
  svg.addEventListener('pointermove', (e) => {
    const p = point(e);
    if (drag) {
      const dx = p.x - drag.from.x, dy = p.y - drag.from.y;
      if (drag.item || Math.hypot(dx, dy) * scale() > 4) { drag.item = ink.moved(items()[selected], dx, dy); paintInk(); }
      return;
    }
    if (!draft) return;
    const from = draft.from;
    if (draft.kind === 'crop') draft = { kind: 'crop', from, x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), width: Math.abs(p.x - from.x), height: Math.abs(p.y - from.y) };
    else {
      let pts = draft.pts;
      if (pts) { const last = pts[pts.length - 1]; if (Math.hypot(p.x - last.x, p.y - last.y) > 8) pts = [...pts, { x: Math.round(p.x), y: Math.round(p.y) }]; }
      draft = { ...ink.build(tool, st, from, p, pts, w()), from };
      if (draft.kind === 'redact') draft.href = ink.redactHref(img, k(), draft, draft.soft ? 'erase' : 'pixelate');
    }
    paintInk();
  });
  function finish() {
    if (drag) {
      const it = drag.item;
      drag = null;
      if (it) commit(tr('Move'), items().map((x, i) => (i === selected ? finishRedact(it.kind === 'redact' ? { ...it, href: '' } : it) : x))); else paint();
      return;
    }
    const d = draft;
    if (!d) return;
    draft = null;
    if (d.kind === 'crop') { if (d.width > 40 && d.height > 40) { tool = null; commit(tr('Crop'), items(), { crop: { x: d.x, y: d.y, width: d.width, height: d.height } }); } else paint(); return; }
    delete d.from;
    if (ink.worthKeeping(d, 2)) add(d); else paint();
  }
  svg.addEventListener('pointerup', finish);
  svg.addEventListener('pointercancel', () => { draft = null; drag = null; paint(); });

  // ---------------------------------------------------------------- the finished picture

  async function flatten(type = 'image/png', quality) {
    const c = crop() ?? { x: 0, y: 0, width: W, height: H }, f = k();
    const full = document.createElement('canvas');
    full.width = img.naturalWidth; full.height = img.naturalHeight;
    const g = full.getContext('2d');
    g.drawImage(img, 0, 0);
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${full.width}" height="${full.height}">${ink.defs(W, H)}${hidden ? '' : ink.drawAll(items())}</svg>`;
    const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
    try {
      const overlay = new Image();
      overlay.src = url;
      await overlay.decode();
      g.drawImage(overlay, 0, 0, full.width, full.height);
    } finally { URL.revokeObjectURL(url); }
    const out = document.createElement('canvas');
    out.width = Math.round(c.width * f); out.height = Math.round(c.height * f);
    out.getContext('2d').drawImage(full, c.x * f, c.y * f, c.width * f, c.height * f, 0, 0, out.width, out.height);
    return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('empty'))), type, quality));
  }
  async function save(type = 'image/png', ext = 'png') {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await flatten(type, 0.9));
      a.download = `${tr('Dashboard annotated')}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(tr('Saved as a {format} file.', { format: ext.toUpperCase() }));
    } catch { toast(tr('This browser would not hand over the picture.')); }
  }
  async function copy() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': flatten() })]);
      toast(tr('Copied. Paste it into any app.'));
    } catch { save(); }
  }
  // Drag-out: a browser wants the file before the drag starts, so it is made when the pointer reaches the tab.
  const tab = $('.drag-tab');
  let dragUrl = null;
  tab.addEventListener('pointerenter', async () => {
    try { const blob = await flatten(); if (dragUrl) URL.revokeObjectURL(dragUrl); dragUrl = URL.createObjectURL(blob); } catch { dragUrl = null; }
  });
  tab.addEventListener('dragstart', (e) => {
    if (!dragUrl) { e.preventDefault(); return; }
    e.dataTransfer.setData('DownloadURL', `image/png:${tr('Dashboard annotated')}.png:${dragUrl}`);
    e.dataTransfer.setData('text/uri-list', dragUrl);
    e.dataTransfer.effectAllowed = 'copy';
  });

  // ---------------------------------------------------------------- the whole window, as a picture

  // The window as it looks now (mode, tool, panel, open menus), at twice its size, with its shadow, as a PNG file.
  // html-to-image copies each element's computed style into an SVG; it is loaded on the first use.
  let shooting = false;
  // What html-to-image misses, changed while the picture is made: the icons are <use> of the page's sprite, outside
  // the window, so they are copied in; SVG colour attributes that name a CSS variable get their value.
  function prepareShot() {
    const back = [], css = { fill: 'fill', stroke: 'stroke', 'stop-color': 'stopColor' };
    root.querySelectorAll('[fill^="var("], [stroke^="var("], [stop-color^="var("]').forEach((el) => {
      const cs = getComputedStyle(el);
      for (const [attr, prop] of Object.entries(css)) {
        const v = el.getAttribute(attr);
        if (!v?.startsWith('var(')) continue;
        el.setAttribute(attr, cs[prop]);
        back.push(() => el.setAttribute(attr, v));
      }
    });
    root.querySelectorAll('svg > use').forEach((use) => {
      const sym = document.getElementById((use.getAttribute('href') ?? '').slice(1)), svg = use.ownerSVGElement;
      if (sym?.tagName !== 'symbol' || !svg) return;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'), box = svg.getAttribute('viewBox');
      for (const a of sym.attributes) if (a.name !== 'id' && a.name !== 'viewBox') g.setAttribute(a.name, a.value);
      g.innerHTML = sym.innerHTML;
      if (!box) svg.setAttribute('viewBox', sym.getAttribute('viewBox'));
      use.replaceWith(g);
      back.push(() => { g.replaceWith(use); if (!box) svg.removeAttribute('viewBox'); });
    });
    return () => back.forEach((f) => f());
  }
  async function screenshot() {
    if (shooting) return;
    shooting = true;
    closeText(true);
    const keep = selected;
    selected = -1; paintInk(); // no dashed selection frame on the picture
    root.classList.add('shooting');
    const restore = prepareShot();
    try {
      await import('./vendor/html-to-image.js');
      const { toCanvas } = globalThis.htmlToImage, ratio = 2, r = root.getBoundingClientRect();
      // the drag tab hangs below the window: the picture is that much taller, the window keeps its height
      const below = Math.max(0, ...[...root.querySelectorAll('.drag-tab')].map((t) => Math.ceil(t.getBoundingClientRect().bottom - r.bottom)));
      const opts = {
        pixelRatio: ratio, width: Math.ceil(r.width), height: Math.ceil(r.height) + below,
        style: { boxShadow: 'none', margin: '0', width: `${r.width}px`, height: `${r.height}px` },
        filter: (n) => !n.classList?.contains('text-input'),
      };
      // Safari leaves the pictures out of the first rendering: a second one has them.
      if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) await toCanvas(root, opts);
      const win = await toCanvas(root, opts);
      const pad = { x: 80 * ratio, top: 48 * ratio, bottom: 120 * ratio }, out = document.createElement('canvas');
      out.width = win.width + 2 * pad.x; out.height = win.height + pad.top + pad.bottom;
      const g = out.getContext('2d');
      Object.assign(g, { shadowColor: 'rgba(0, 0, 0, .34)', shadowBlur: 80 * ratio, shadowOffsetY: 34 * ratio });
      g.drawImage(win, pad.x, pad.top);
      const blob = await new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('empty'))), 'image/png'));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'SkitchCraft.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(tr('Saved as a {format} file.', { format: 'PNG' }));
    } catch { toast(tr('This browser would not hand over the picture.')); } finally {
      restore();
      root.classList.remove('shooting');
      selected = keep; paintInk();
      shooting = false;
    }
  }

  // ---------------------------------------------------------------- share sheet

  const FORMATS = [['image/png', 'PNG', tr('Lossless · transparency'), 'png'], ['image/jpeg', 'JPEG', tr('Small · photos'), 'jpg'], ['image/webp', 'WebP', tr('Small · modern'), 'webp'],
    [null, 'TIFF', tr('Lossless · archival')], [null, 'OpenRaster', tr('Layers')], [null, 'SkitchCraft', tr('Editable annotations')]];
  let format = 0, sizes = {};
  const kb = (b) => (b > 1e6 ? `≈ ${(b / 1e6).toFixed(1)} MB` : `≈ ${Math.round(b / 1e3)} KB`);
  function paintSheet() {
    const all = advanced || sheetMore, f = FORMATS[format], size = (i) => (sizes[i] ? kb(sizes[i]) : FORMATS[i][0] ? '…' : tr('in the app'));
    const top = (i) => `<span class="fmt-top"><span class="fmt-name">${FORMATS[i][1]}</span><span class="fmt-size">${size(i)}</span></span><span class="fmt-cap">${FORMATS[i][2]}</span>`;
    const tile = ([label, color, d, mono]) => `<button type="button" class="send-tile" data-send="${label}"><span class="send-icon send-mono" style="background:${color}" aria-hidden="true">${d ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><path d="${d}"/></svg>` : mono}</span><span class="send-label">${label}</span></button>`;
    const group = (cap, body) => `<div class="send-group" role="group" aria-label="${cap}"><span class="send-cap">${cap}</span><div class="send-grid">${body}</div></div>`;
    $('[data-sheet]').innerHTML = `<div class="sheet dlg dlg-export" role="dialog" aria-label="${tr('Save As / Export')}" tabindex="-1"><header class="sheet-head"><h2>${tr('Save As / Export')}</h2><button type="button" class="icon-btn small" data-do="close-sheet" aria-label="${tr('Close')}">${icon('close', 14)}</button></header>
      <div class="dlg-body"><div class="dlg-field"><span class="dlg-label">${all ? tr('Picture') : tr('Format')}</span>${all
        ? `<div class="fmt-grid" role="radiogroup">${FORMATS.map((x, i) => `<button type="button" role="radio" class="fmt-card" aria-checked="${i === format}" data-format="${i}"${x[0] ? '' : ' disabled'}>${top(i)}</button>`).join('')}</div>`
        : `<div class="rec-card">${top(0)}</div><button type="button" class="link-btn" data-do="more-formats">${tr('More formats…')}</button>`}</div>
      <div class="export-send share"><span class="dlg-label">${advanced ? tr('Send to') : tr('Share')}</span>
        ${group(tr('Copy &amp; system'), `<button type="button" class="send-tile" data-send="Copy"><span class="send-icon send-mono copy" aria-hidden="true">${icon('copy')}</span><span class="send-label">${tr('Copy')}</span></button>${SYSTEM.map(tile).join('')}`)}
        ${group(tr('Social networks'), SOCIAL.map(tile).join(''))}${group(tr('Cloud'), CLOUD.map(tile).join(''))}</div>
      <footer class="dlg-actions"><div class="export-summary"><span class="sum-dims">${Math.round(crop()?.width ?? W)} × ${Math.round(crop()?.height ?? H)} px</span>${sizes[format] ? `<span class="sum-size">· ${kb(sizes[format])}</span>` : ''}</div><button type="button" class="dlg-btn" data-do="close-sheet">${tr('Cancel')}</button><button type="button" class="dlg-btn primary" data-do="save-sheet">${tr('Save…')}</button></footer></div></div>`;
    return f;
  }
  async function openSheet() {
    closeText(true); closePops();
    sheetMore = false; format = 0; sizes = {};
    $('[data-sheet]').hidden = false;
    paintSheet();
    $('[data-sheet] .sheet').focus({ preventScroll: true });
    for (let i = 0; i < 3; i++) {
      try { const b = await flatten(FORMATS[i][0], 0.9); if (b.type === FORMATS[i][0]) sizes[i] = b.size; } catch { /* no size shown */ }
      if ($('[data-sheet]').hidden) return;
      const scroll = $('.dlg-body').scrollTop;
      paintSheet();
      $('.dlg-body').scrollTop = scroll;
    }
  }
  const closeSheet = () => { $('[data-sheet]').hidden = true; root.focus({ preventScroll: true }); };
  $('[data-sheet]').addEventListener('pointerdown', (e) => { if (e.target === e.currentTarget) closeSheet(); });

  // ---------------------------------------------------------------- clicks

  function setAdvanced(on) {
    advanced = on;
    paint();
    onMode(on);
    requestAnimationFrame(paintChrome); // the picture's scale follows the new layout
  }
  const DO = {
    advanced: () => setAdvanced(!advanced),
    hide: () => { hidden = !hidden; paint(); },
    clear: () => { endIntro(); selected = -1; commit(tr('Clear annotations'), []); },
    uncrop: () => commit(tr('Clear crop'), items(), { crop: null }),
    capture: () => toast(tr('In the app: drag a region, anywhere on screen ({keys}).', { keys: isMac ? '⇧⌘2' : 'Ctrl+Shift+2' })),
    still: () => { closePops(); DO.capture(); },
    record: () => { closePops(); goTo('#capture'); },
    'capture-menu': () => {
      const b = root.querySelector('[data-do="capture-menu"]'), open = b.getAttribute('aria-expanded') === 'true';
      closePops();
      if (open) return;
      b.setAttribute('aria-expanded', 'true');
      b.closest('.top-wrap').insertAdjacentHTML('beforeend', captureMenu);
    },
    share: openSheet,
    'close-sheet': closeSheet,
    'more-formats': () => { sheetMore = true; paintSheet(); },
    'save-sheet': () => { const f = FORMATS[format]; closeSheet(); save(f[0], f[3]); },
    'close-panel': () => { panel = null; paintPanel(); },
    tab: () => save(),
    film: () => toast(tr('In the app: the other pictures of the folder.')),
    keys: openPalette,
  };
  let holdTimer = 0, held = false;
  root.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-tool].has-variants');
    held = false;
    clearTimeout(holdTimer);
    if (b) holdTimer = setTimeout(() => { held = true; endIntro(); flyout(b.dataset.tool); }, 420);
  });
  root.addEventListener('pointerup', () => clearTimeout(holdTimer));
  root.addEventListener('contextmenu', (e) => { const b = e.target.closest('[data-tool].has-variants'); if (b) { e.preventDefault(); clearTimeout(holdTimer); flyout(b.dataset.tool); } });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const d = b.dataset;
    if (d.tool) {
      if (held) { held = false; return; }
      endIntro();
      const r = b.getBoundingClientRect(), corner = b.classList.contains('has-variants') && e.detail > 0 && e.clientX > r.right - 16 && e.clientY > r.bottom - 16;
      if (corner) flyout(d.tool); else setTool(d.tool);
    } else if (d.well) flyout(d.well);
    else if (d.set) setStyle(d.set);
    else if (d.panel) { panel = panel === d.panel ? null : d.panel; paintPanel(); setTimeout(paintChrome, 220); }
    else if (d.go) go(+d.go);
    else if (d.cat) { emojiTab = d.cat; paintPanel(); }
    else if (d.emoji) { const ch = d.emoji; endIntro(); tool = null; place = (p) => ({ kind: 'emoji', x: p.x, y: p.y, size: 112, ch }); paint(); hint.textContent = tr('Click on the picture to place the sticker.'); }
    else if (d.stamp) { const [label, symbol, color] = ink.STAMPS[+d.stamp]; endIntro(); tool = null; place = (p) => ({ kind: 'stamp', x: p.x, y: p.y, r: 40, symbol, label, color }); paint(); hint.textContent = tr('Click on the picture to place the stamp.'); }
    else if ('stepTool' in d) { armStep(); }
    else if (d.format) { format = +d.format; paintSheet(); }
    else if (d.send === 'Copy') { closeSheet(); copy(); }
    else if (d.send) toast(tr('In the app, this hands the picture to {target}.', { target: d.send }));
    else if (d.tip) toast(d.tip);
    else if (d.do) DO[d.do]?.();
  });
  function armStep() { endIntro(); tool = null; place = (p) => ({ kind: 'marker', x: p.x, y: p.y, r: 36, color: st.color, outline: st.outline }); paint(); hint.textContent = tr('Click on the picture: each click adds the next number.'); }
  closeOnOutside(root, closePops);

  // ---------------------------------------------------------------- keys: while the pointer or the focus is on the window

  root.addEventListener('pointerenter', () => { hot = true; });
  root.addEventListener('pointerleave', () => { hot = false; });
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!(hot || root.contains(document.activeElement)) || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector('dialog[open]')) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); return; }
    if (mod || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') { if (!$('[data-sheet]').hidden) closeSheet(); else { tool = null; place = null; selected = -1; paint(); } return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && selected >= 0) { e.preventDefault(); const i = selected; selected = -1; commit(tr('Delete'), items().filter((_, x) => x !== i)); return; }
    const key = e.key.toLowerCase();
    if (key === 'n') { armStep(); return; }
    if (key === 'v') { if (tool) setTool(tool); return; }
    const next = TOOLS.find((x) => x.key.toLowerCase() === key);
    if (next) { endIntro(); if (tool !== next.id) setTool(next.id); }
  });

  // ---------------------------------------------------------------- the first marks, drawn when the window comes into view

  // Back to the opened picture, then the first marks again. The mode, the tool's style and the open panel stay.
  function replay() {
    if (!img.complete || !img.naturalWidth) return;
    clearInterval(introTimer);
    introTimer = 0; introDone = false;
    closeText(false); closePops();
    if (!$('[data-sheet]').hidden) closeSheet();
    tool = null; place = null; selected = -1; draft = null; drag = null; hidden = false;
    states = [{ name: tr('Opened'), items: [], crop: null }]; cur = 0;
    hint.textContent = tr('Go ahead and draw on it. This part of the page works like the app: pick a tool and try.');
    paint();
    intro();
  }
  function intro() {
    if (introDone || introTimer) return;
    if (reducedMotion) {
      for (const s of SEED) add(s);
      endIntro(); paint();
      return;
    }
    let i = 0;
    introTimer = setInterval(() => { add(SEED[i++]); if (i === SEED.length) { endIntro(); paint(); } }, 380);
  }
  const start = () => {
    paint();
    if (!('IntersectionObserver' in window)) { intro(); return; }
    const seen = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { seen.disconnect(); setTimeout(intro, 350); } }, { threshold: 0.2 });
    seen.observe(paper);
  };
  paint();
  if (img.complete && img.naturalWidth) start(); else img.addEventListener('load', start, { once: true });
  new ResizeObserver(() => { paintChrome(); }).observe(paper);

  return {
    use(next) { endIntro(); if (tool !== next) setTool(next); goTo('#modes'); root.focus({ preventScroll: true }); },
    step() { goTo('#modes'); armStep(); },
    undo, copy, flatten, setAdvanced, replay, screenshot, share: () => { goTo('#modes'); openSheet(); },
  };
}
