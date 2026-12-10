// Annotate: in the app's window, the pointer picks tools and marks up the dashboard: an arrow, a box, a question,
// three step numbers, a highlight, a stamp and a sticker. The camera leans in on the work, then steps back.
import { draw } from '/site/ink.js';
import { WIN, appWindow } from '../lib/appwin.js';
import { ARROW, bendHandle, bent, dashboardMarks } from '../lib/dashboard.js';
import { grow, pop, stampIn, swept, traced, typed } from '../lib/inkfx.js';
import { appear, camera, ease, heading, keys, mount, pointer, prog } from '../lib/kit.js';

export default function annotate(root, ctx) {
  const { t, layout, lang } = ctx;
  const head = heading(root, ctx, { title: t('Annotate.'), sub: t('Arrows, text, steps and stamps.'), ink: true });
  const win = appWindow();
  const { wrap, cam, base } = mount(root, layout, win.el, WIN.w, WIN.h);
  win.measure();
  const ptr = pointer(win.el, { size: 30 });
  const m = dashboardMarks(lang, ctx.typed);
  const P = (x, y) => win.pic(x, y);
  const tool = (id) => win.centre(`[data-tool="${id}"]`);
  const lean = { land: 1.35, square: 1.45, tall: 1.5, port: 1.75 }[layout.mode];

  // the moments, spread over the scene's middle
  const plan = (d) => {
    const u = (f) => 0.55 + f * Math.max(3, d - 1.3);
    return {
      arrowTool: u(0), arrow: [u(0.06), u(0.16)], bend: [u(0.19), u(0.25)], rectTool: u(0.28), rect: [u(0.31), u(0.4)], textTool: u(0.43), text: [u(0.46), u(0.6)],
      // the steps are numbered across the whole picture, so the camera steps back first
      back: [u(0.6), u(0.7)], markers: [u(0.71), u(0.77), u(0.83)], highlight: u(0.88), stamp: u(0.92), emoji: u(0.97),
    };
  };

  /** The selected arrow's curve handle, from when it is drawn until it is bent. */
  function handle(time, T) {
    if (time < T.arrow[1] || time > T.bend[1] + 0.35) return '';
    const p = bendHandle(ARROW, prog(time, T.bend[0], T.bend[1] - T.bend[0], ease.inOut));
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="13" fill="#fff" stroke="#0a84ff" stroke-width="5"/>`;
  }

  return {
    update(time, d) {
      const T = plan(d);
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 50, scale: 0.94 });
      // camera: whole window, then the conversion card, then the whole picture again
      const [fx, fy] = P(1640, 420);
      const z = keys(time, [[0, 1], [T.arrowTool, 1], [T.arrow[0], lean], [T.back[0], lean], [T.back[1], 1.04]]);
      const x = keys(time, [[T.arrowTool, WIN.w / 2], [T.arrow[0], fx], [T.back[0], fx], [T.back[1], WIN.w / 2]]);
      const y = keys(time, [[T.arrowTool, WIN.h / 2], [T.arrow[0], fy], [T.back[0], fy], [T.back[1], WIN.h / 2 + 10]]);
      camera(cam, base, { x, y, z });

      win.tool(time >= T.textTool && time < T.markers[0] ? 'text' : time >= T.rectTool && time < T.textTool ? 'shape' : time >= T.arrowTool && time < T.rectTool ? 'arrow' : null);
      const ink = [
        swept(m.highlight, prog(time, T.highlight, 0.35, ease.inOut)),
        ...m.typed.map((it) => draw(it)),
        // the arrow is drawn straight, then its middle handle bends it a little
        time < T.bend[0] ? draw(grow(ARROW, prog(time, T.arrow[0], T.arrow[1] - T.arrow[0], ease.inOut)) ?? {}) : draw(bent(ARROW, prog(time, T.bend[0], T.bend[1] - T.bend[0], ease.inOut))),
        handle(time, T),
        traced(m.rect, prog(time, T.rect[0], T.rect[1] - T.rect[0], ease.inOut)),
        typed(m.text, prog(time, T.text[0], T.text[1] - T.text[0], ease.linear), lang),
        ...m.markers.map((mk, i) => pop(mk, time, T.markers[i], mk.x, mk.y, { step: i + 1 })),
        stampIn(m.stamp, time, T.stamp),
        pop(m.emoji, time, T.emoji, m.emoji.x, m.emoji.y, { rot: 10 }),
      ];
      win.ink(ink.join(''));

      const pa = P(ARROW.a.x, ARROW.a.y), pb = P(ARROW.b.x, ARROW.b.y), h0 = bendHandle(ARROW, 0), h1 = bendHandle(ARROW, 1);
      const r0 = P(m.rect.x, m.rect.y), r1 = P(m.rect.x + m.rect.width, m.rect.y + m.rect.height), tx = P(m.text.x, m.text.y + 30);
      ptr.update(time, [
        [0.3, WIN.w * 0.6, WIN.h * 0.7], [T.arrowTool, ...tool('arrow')], [T.arrow[0], ...pa], [T.arrow[1], ...pb], [T.bend[0] - 0.02, ...P(h0.x, h0.y)], [T.bend[1], ...P(h1.x, h1.y)],
        [T.rectTool, ...tool('shape')], [T.rect[0], ...r0], [T.rect[1], ...r1],
        [T.textTool, ...tool('text')], [T.text[0] - 0.05, ...tx, 'text'], [T.text[1], tx[0] + 40, tx[1] + 30, 'arrow'],
        ...m.markers.map((mk, i) => [T.markers[i], ...P(mk.x, mk.y)]), [T.stamp, ...P(m.stamp.x, m.stamp.y)], [T.emoji, ...P(m.emoji.x, m.emoji.y)], [d, ...P(1500, 1300)],
      ], [T.arrowTool, T.arrow[0], T.bend[0] - 0.02, T.rectTool, T.rect[0], T.textTool, T.text[0] - 0.05, ...T.markers, T.stamp, T.emoji], { show: [0.3, d - 0.3] });
    },
    cues(d) {
      const T = plan(d);
      return [[0.05, 'whoosh', 0.4], [T.arrowTool, 'click', 0.6], [T.arrow[0], 'pen', 0.6], [T.bend[0], 'tick', 0.5], [T.rectTool, 'click', 0.6], [T.rect[0], 'pen', 0.5],
        [T.textTool, 'click', 0.6], [T.text[0], 'type', 0.6], ...T.markers.map((at) => [at, 'pop', 0.7]), [T.highlight, 'pen', 0.4], [T.stamp, 'stamp', 0.9], [T.emoji, 'pop', 0.8]];
    },
  };
}
