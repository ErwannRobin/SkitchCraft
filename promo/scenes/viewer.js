// Viewer: a folder opens as a grid, the selection hops along, then two pictures go side by side and zoom together.
import { WIN, appWindow } from '../lib/appwin.js';
import { dashboardImage } from '../lib/dashboard.js';
import { landscape } from '../lib/desktop.js';
import { appear, camera, css, ease, h, heading, keys, lerp, mount, pointer, prog } from '../lib/kit.js';

const PICS = [
  ['Alpine dawn.png', ['#ffb199', '#ff7e8a', '#8e6cc9'], ['#6d4c9a', '#4c3577', '#2d1f4f'], '#fff1d6'],
  ['Blue hour.png', ['#0b1d4a', '#1f3f8a', '#3f6fc4'], ['#1c2c5c', '#142146', '#0b1430'], '#e8f0ff'],
  ['Desert road.png', ['#ffcf8a', '#ff9966', '#e0605e'], ['#c86a4a', '#a44c38', '#7a3428'], '#fff4d0'],
  ['Lake at noon.png', ['#8fd3ff', '#5bb6f5', '#3b8fd9'], ['#5f9e6e', '#3f7d55', '#2f5e74'], '#ffffff'],
  ['Northern lights.png', ['#06121f', '#0e2a3a', '#1d6b5f'], ['#13283a', '#0d1d2b', '#07101a'], '#c8fff0'],
  ['Pink coast.png', ['#ffd1e0', '#ffa6c4', '#e889b8'], ['#c46a9c', '#a4577f', '#7d3f62'], '#fff'],
];

export default function viewer(root, ctx) {
  const { t, layout } = ctx;
  const head = heading(root, ctx, { title: t('Folders at a glance.'), sub: t('Grid, filmstrip and side-by-side compare.'), ink: true });
  const tiles = [
    ['Dashboard.png', dashboardImage(ctx.typed, { fit: 'xMidYMid slice' })],
    [PICS[0][0], landscape(400, 260, ...PICS[0].slice(1))],
    ['Proposal.pdf', `<div class="thumb-pdf">${'<i></i>'.repeat(9)}</div>`],
    ...PICS.slice(1).map((p) => [p[0], landscape(400, 260, ...p.slice(1))]),
  ];
  const body = h('div', 'grid-view');
  body.innerHTML = `<div class="grid-head"><span>‹</span><b>Showcase</b><span class="grid-count">${tiles.length}</span></div>
    <div class="grid">${tiles.map(([name, art]) => `<figure class="tile"><div class="tile-art">${art}</div><figcaption>${name}</figcaption></figure>`).join('')}</div>
    <div class="compare"><div class="cmp-pane"><div class="cmp-art">${landscape(800, 520, ...PICS[0].slice(1))}</div><span>${PICS[0][0]}</span></div><div class="cmp-pane"><div class="cmp-art">${landscape(800, 520, ...PICS[4].slice(1))}</div><span>${PICS[4][0]}</span></div></div>`;
  const win = appWindow({ name: 'Showcase', body, dims: '2400 × 1600' });
  const { wrap, cam, base } = mount(root, layout, win.el, WIN.w, WIN.h);
  const ptr = pointer(win.el, { size: 30 });
  const figs = [...body.querySelectorAll('.tile')], cmp = body.querySelector('.compare'), arts = [...body.querySelectorAll('.cmp-art svg')], grid = body.querySelector('.grid');
  const centre = (el) => { let x = el.offsetWidth / 2, y = el.offsetHeight / 2; for (let n = el; n && n !== win.el; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y]; };
  const at = figs.map(centre);
  const hops = [1, 4, 6];

  const plan = (d) => {
    const u = (f) => 0.4 + f * Math.max(2.6, d - 0.9);
    return { grid: u(0), hop: [u(0.3), u(0.4), u(0.5)], compare: u(0.6), zoom: [u(0.72), u(0.95)] };
  };

  return {
    update(time, d) {
      const T = plan(d);
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 50, scale: 0.94 });
      camera(cam, base, { x: WIN.w / 2, y: WIN.h / 2, z: keys(time, [[0, 1], [d, 1.05]]) });
      figs.forEach((f, i) => appear(f, time, T.grid + i * 0.07, { rise: 24, scale: 0.85, dur: 0.45 }));
      let cur = -1;
      T.hop.forEach((ht, i) => { if (time >= ht) cur = hops[i]; });
      figs.forEach((f, i) => f.classList.toggle('on', i === cur));
      const c = prog(time, T.compare, 0.5, ease.inOut);
      css(grid, { opacity: (1 - c).toFixed(3), transform: `scale(${lerp(1, 0.92, c).toFixed(4)})` });
      css(cmp, { opacity: c.toFixed(3), transform: `scale(${lerp(1.06, 1, c).toFixed(4)})` });
      const z = lerp(1, 1.9, prog(time, T.zoom[0], T.zoom[1] - T.zoom[0], ease.inOut));
      arts.forEach((a) => css(a, { transform: `scale(${z.toFixed(4)})` }));
      const hopPath = T.hop.map((ht, i) => [ht, ...at[hops[i]]]);
      ptr.update(time, [[0.4, WIN.w * 0.8, WIN.h * 0.85], ...hopPath, [T.compare, WIN.w * 0.62, WIN.h * 0.55], [d, WIN.w * 0.66, WIN.h * 0.6]], T.hop, { show: [0.4, d - 0.3] });
    },
    cues(d) {
      const T = plan(d);
      return [[0.05, 'whoosh', 0.4], ...[0, 2, 4, 6].map((i) => [T.grid + i * 0.07, 'tick', 0.35]), ...T.hop.map((ht) => [ht, 'click', 0.5]), [T.compare, 'whoosh', 0.5]];
    },
  };
}
