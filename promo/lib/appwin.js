// The app's window, from the site's copy of the app's markup and styles (site/public/window.js, app-ui.css), at a fixed
// 1280 x 800, with a picture and its annotation layer. Scenes move it with the camera (kit.js).
import { HIDE_CLEAR, band, palette, statusbar, topbar } from '/site/window.js';
import { h } from './kit.js';

export const WIN = { w: 1280, h: 800 };
/** The sample picture (site/public/img/dashboard.png) in annotation units, as in the site's demo. */
export const PIC = { w: 2400, h: 1520 };
export const PINK = '#f0326e';
/** The sample dashboard in the video's theme: the dark one is made by promo/assets/make.mjs, with the same layout. */
export const dashboardSrc = () => (document.documentElement.dataset.theme === 'dark' ? '/assets/dashboard-dark.png' : '/site/img/dashboard.png');
const STYLE = { color: PINK, outline: '#ffffff', size: 'm', shape: 'roundRect', fill: false, pen: 'pen', redact: 'pixelate' };
let uid = 0;

/**
 * `body`: what fills the stage instead of the picture (an element); `name`: the document's name in the title bar.
 * Returns the element and helpers to map picture units to window pixels, pick a tool, and draw annotations.
 */
export function appWindow({ name = 'Dashboard.skitchcraft', src = dashboardSrc(), body = null, format = 'PNG', dims = `${PIC.w} × ${PIC.h}` } = {}) {
  const id = `tab-promo-${++uid}`;
  const el = h('div', 'sc win pw');
  Object.assign(el.style, { width: `${WIN.w}px`, height: `${WIN.h}px` });
  el.innerHTML = `${topbar({ name })}
    <div class="workspace"><div class="pw-palette" style="display:contents">${palette(STYLE)}</div>
      <div class="stage-col">${band(false, { options: HIDE_CLEAR, live: false })}<div class="stage"></div></div></div>
    ${statusbar({ name, dims, pct: '62%', format, id })}`;
  const stage = el.querySelector('.stage');
  const pal = el.querySelector('.pw-palette');
  let paper = null, img = null, svg = null, inkNow = null, toolNow = null;
  if (body) stage.append(body);
  else {
    paper = h('div', 'paper pw-paper');
    paper.innerHTML = `<img class="paper-img" src="${src}" alt="" draggable="false"><svg class="paper-ink" viewBox="0 0 ${PIC.w} ${PIC.h}" overflow="visible"></svg>`;
    stage.append(paper);
    img = paper.firstChild; svg = paper.lastChild;
  }
  // the paper's box in window pixels, measured once laid out
  let box = null;
  const measure = () => {
    if (!paper) return;
    const sw = stage.offsetWidth, sh = stage.offsetHeight, m = 26;
    const s = Math.min((sw - 2 * m) / PIC.w, (sh - 2 * m) / PIC.h);
    const w = PIC.w * s, hh = PIC.h * s;
    Object.assign(paper.style, { width: `${w}px`, height: `${hh}px`, left: `${(sw - w) / 2}px`, top: `${(sh - hh) / 2}px` });
    let x = stage.offsetLeft + (sw - w) / 2, y = stage.offsetTop + (sh - hh) / 2;
    for (let p = stage.offsetParent; p && p !== el && el.contains(p); p = p.offsetParent) { x += p.offsetLeft; y += p.offsetTop; }
    box = { x, y, w, h: hh, s };
  };
  return {
    el, stage, img,
    measure,
    /** Picture units to window pixels. */
    pic(x, y) { return [box.x + x * box.s, box.y + y * box.s]; },
    get box() { return box; },
    /** Presses a tool of the strip (or none). */
    tool(id) {
      if (id === toolNow) return;
      toolNow = id;
      pal.innerHTML = palette(STYLE, { tool: id });
    },
    /** Replaces the annotations (SVG markup in picture units). */
    ink(markup) {
      if (markup === inkNow) return;
      inkNow = markup;
      svg.innerHTML = markup;
    },
    /** Window pixels of an element of the window (its centre). */
    centre(sel) {
      const n = el.querySelector(sel);
      let x = n.offsetLeft + n.offsetWidth / 2, y = n.offsetTop + n.offsetHeight / 2;
      for (let p = n.offsetParent; p && p !== el && el.contains(p); p = p.offsetParent) { x += p.offsetLeft; y += p.offsetTop; }
      return [x, y];
    },
  };
}
