// A computer screen to capture or record: a wallpaper, a menu bar and a browser showing the sample dashboard.
// 1440 x 900 units; the browser's page area is BROWSER.page.
import { dashboardSrc } from './appwin.js';
import { dashboardImage } from './dashboard.js';
import { h } from './kit.js';

export const DESK = { w: 1440, h: 900 };
export const BROWSER = { x: 130, y: 78, w: 1180, h: 760, page: { x: 130, y: 78 + 40, w: 1180, h: 720 } };

/** Mountains on a gradient sky: a wallpaper, also the folder's sample pictures (viewer.js). */
export function landscape(w, h_, sky = ['#ff9a8b', '#ff6a88', '#7b4397'], hills = ['#5b2a6e', '#3d1f56', '#24123a'], sun = '#ffe1c4') {
  const ridge = (k, y0, amp, seed) => {
    let d = `M0 ${h_}`;
    for (let i = 0; i <= 16; i++) {
      const x = (i / 16) * w, y = y0 + Math.sin(i * 1.7 + seed) * amp * 0.6 + Math.sin(i * 0.9 + seed * 2) * amp * 0.4;
      d += ` L${x.toFixed(0)} ${y.toFixed(0)}`;
    }
    return `<path d="${d} L${w} ${h_} Z" fill="${hills[k]}"/>`;
  };
  return `<svg viewBox="0 0 ${w} ${h_}" preserveAspectRatio="xMidYMid slice" width="100%" height="100%"><defs><linearGradient id="sky${w}${sky[0].slice(1)}" x1="0" y1="0" x2="0" y2="1">${sky.map((c, i) => `<stop offset="${i / (sky.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs>
    <rect width="${w}" height="${h_}" fill="url(#sky${w}${sky[0].slice(1)})"/><circle cx="${w * 0.68}" cy="${h_ * 0.4}" r="${h_ * 0.09}" fill="${sun}" opacity=".9"/>
    ${ridge(0, h_ * 0.58, h_ * 0.12, 1)}${ridge(1, h_ * 0.7, h_ * 0.09, 3)}${ridge(2, h_ * 0.82, h_ * 0.06, 5)}</svg>`;
}

/** `typed`: the typing demo's text, on the page's picture. */
export function desktop({ src = dashboardSrc(), url = 'lumen.app/overview', typed = null } = {}) {
  const el = h('div', 'desk');
  const night = document.documentElement.dataset.theme === 'dark';
  const wall = night ? landscape(DESK.w, DESK.h, ['#0b1030', '#24215a', '#5b2d6e'], ['#2a1f4f', '#1b1538', '#0f0b22'], '#f4e9ff') : landscape(DESK.w, DESK.h);
  el.innerHTML = `<div class="desk-wall">${wall}</div>
    <div class="desk-bar"><b>●</b><span>File</span><span>Edit</span><span>View</span><span>Window</span><i>9:41</i></div>
    <div class="browser" style="left:${BROWSER.x}px;top:${BROWSER.y}px;width:${BROWSER.w}px;height:${BROWSER.h}px">
      <div class="browser-top"><span class="dots"><i></i><i></i><i></i></span><span class="url">${url}</span></div>
      <div class="browser-page">${dashboardImage(typed, { src, style: 'display:block;width:100%;height:auto' })}</div></div>`;
  return el;
}
