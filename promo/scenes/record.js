// Record: a region of the screen records, with the timer running, the microphone's level, a camera bubble, and the
// app's ellipse and arrow drawn on the screen live.
import { PINK } from '../lib/appwin.js';
import { BROWSER, DESK, desktop } from '../lib/desktop.js';
import { draw } from '/site/ink.js';
import { grow } from '../lib/inkfx.js';
import { appear, camera, css, ease, h, heading, keys, mount, pointer, prog } from '../lib/kit.js';

const FACE = `<svg viewBox="0 0 100 100"><defs><linearGradient id="face-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd3e2"/><stop offset="1" stop-color="#a7c7ff"/></linearGradient></defs>
  <rect width="100" height="100" fill="url(#face-bg)"/><path d="M14 104c2-22 17-32 36-32s34 10 36 32" fill="#3d3a5c"/><circle cx="50" cy="44" r="20" fill="#f2c4a0"/>
  <path d="M29 42c0-16 10-24 22-24s21 8 21 22c-6-6-15-8-22-8s-15 3-21 10z" fill="#2b2233"/><circle cx="43" cy="46" r="2.2" fill="#2b2233"/><circle cx="57" cy="46" r="2.2" fill="#2b2233"/>
  <path d="M43 55q7 6 14 0" fill="none" stroke="#2b2233" stroke-width="2.4" stroke-linecap="round"/></svg>`;

export default function record(root, ctx) {
  const { t, layout } = ctx;
  const head = heading(root, ctx, { title: t('Record your screen.'), sub: t('With your voice, your face and live drawing.'), ink: true });
  const desk = desktop({ typed: ctx.typed });
  const { wrap, cam, base } = mount(root, layout, desk, DESK.w, DESK.h);
  const R = { x: BROWSER.x - 12, y: BROWSER.y - 12, w: BROWSER.w + 24, h: BROWSER.h + 24 };
  const frame = h('div', 'rec-frame');
  Object.assign(frame.style, { left: `${R.x}px`, top: `${R.y}px`, width: `${R.w}px`, height: `${R.h}px` });
  const hud = h('div', 'rec-hud', '<i class="rec-dot"></i><b class="rec-time">00:00</b><span class="rec-meter">' + '<i></i>'.repeat(9) + '</span>');
  const bubble = h('div', 'rec-face', FACE);
  const svg = h('div', 'ink-layer', `<svg viewBox="0 0 ${DESK.w} ${DESK.h}" width="${DESK.w}" height="${DESK.h}" overflow="visible"></svg>`);
  desk.append(frame, svg, hud, bubble);
  const inkSvg = svg.firstChild, time_ = hud.querySelector('.rec-time'), bars = [...hud.querySelectorAll('.rec-meter i')];
  const ptr = pointer(desk, { size: 34 });

  // the app's ellipse around the conversion card and its arrow to it, dragged out like in the app (the browser shows
  // the dashboard)
  const k = BROWSER.page.w / 2400, P = (x, y) => ({ x: BROWSER.page.x + x * k, y: BROWSER.page.y + y * k });
  const c = P(1646, 293), E = { x: c.x - 138, y: c.y - 76, w: 276, h: 152 };
  const ring = (p) => ({ kind: 'ellipse', x: E.x, y: E.y, width: Math.max(1, E.w * p), height: Math.max(1, E.h * p), w: 6, color: PINK, outline: '#fff' });
  const tail = P(1150, 760), tip = P(1440, 480);
  const arrow = { kind: 'arrow', a: tail, b: tip, w: 9, color: PINK, outline: '#fff' };

  const plan = (d) => {
    const u = (f) => 0.6 + f * Math.max(2.4, d - 1.2);
    return { go: u(0), loop: [u(0.15), u(0.4)], arrow: [u(0.55), u(0.75)] };
  };
  const lean = layout.mode === 'port' ? 1.35 : 1.06;

  return {
    update(time, d) {
      const T = plan(d);
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 50, scale: 0.95 });
      camera(cam, base, { x: keys(time, [[0, DESK.w / 2], [T.loop[0], c.x - 120]]), y: keys(time, [[0, DESK.h / 2], [T.loop[0], DESK.h / 2 - 40]]), z: keys(time, [[0, 1], [T.loop[0], lean], [d, lean * 1.03]]) });
      const on = prog(time, T.go - 0.4, 0.4, ease.out);
      css(frame, { opacity: on.toFixed(3) });
      appear(hud, time, T.go - 0.3, { rise: -12 });
      appear(bubble, time, T.go, { rise: 0, scale: 0.4 });
      const secs = Math.max(0, Math.floor(time - T.go));
      time_.textContent = `00:${String(secs).padStart(2, '0')}`;
      bars.forEach((b, i) => { const v = 0.25 + 0.75 * Math.abs(Math.sin(time * 7.3 + i * 1.9) * Math.sin(time * 3.1 + i)); css(b, { transform: `scaleY(${(time < T.go ? 0.15 : v).toFixed(3)})` }); });
      const pl = prog(time, T.loop[0], T.loop[1] - T.loop[0], ease.inOut), pa = prog(time, T.arrow[0], T.arrow[1] - T.arrow[0], ease.inOut);
      const html = (time >= T.loop[0] ? draw(ring(pl)) : '') + draw(grow(arrow, pa) ?? {});
      if (inkSvg.dataset.m !== html) { inkSvg.dataset.m = html; inkSvg.innerHTML = html; }
      // the pointer drags the ellipse's box from corner to corner, then the arrow from its tail to its tip
      ptr.update(time, [[0.4, 900, 700], [T.loop[0], E.x, E.y, 'cross'], [T.loop[1], E.x + E.w, E.y + E.h], [T.arrow[0], tail.x, tail.y], [T.arrow[1], tip.x, tip.y], [d, tip.x + 80, tip.y + 120, 'arrow']],
        [T.loop[0], T.arrow[0]], { show: [0.4, d - 0.3] });
    },
    cues(d) {
      const T = plan(d);
      return [[0.05, 'whoosh', 0.4], [T.go - 0.3, 'tick', 0.7], [T.loop[0], 'pen', 0.6], [T.arrow[0], 'pen', 0.6]];
    },
  };
}
