// Keyboard: ⌘K pressed on big keycaps opens the command palette over the window; a few letters find the command,
// Enter runs it.
import { WIN, appWindow } from '../lib/appwin.js';
import { drawTyped } from '../lib/dashboard.js';
import { appear, camera, css, ease, esc, h, heading, key, keys, mount, prog } from '../lib/kit.js';
import { icon } from '/site/icons.js';

export default function keyboard(root, ctx) {
  const { t, layout, lang } = ctx;
  const head = heading(root, ctx, { title: t('Keyboard first.'), sub: t('Every action is one shortcut away.'), ink: true });
  const win = appWindow();
  const { wrap, cam, base } = mount(root, layout, win.el, WIN.w, WIN.h);
  win.measure();
  // the typing demo's text stays on the picture
  win.ink(drawTyped(ctx.typed));
  const CMDS = [['removebg', key('Remove background')], ['upscale', key('Upscale')], ['straighten', key('Straighten')], ['adjust', key('Adjust colours…')], ['resize', key('Resize…')], ['rotl', key('Rotate image left')], ['redeye', key('Fix red eyes')]]
    .map(([id, label]) => [id, t(label)]);
  const query = [...new Intl.Segmenter(lang, { granularity: 'grapheme' }).segment(CMDS[0][1])].map((g) => g.segment).slice(0, 3);
  const box = h('div', 'cmdk', `<div class="cmdk-search">${icon('search', 20)}<span class="cmdk-q"></span><i class="caret"></i></div><ul>${CMDS.map(([id, label]) => `<li>${icon(id, 20)}<span>${esc(label)}</span></li>`).join('')}</ul>`);
  const scrim = h('div', 'cmdk-scrim');
  win.el.append(scrim, box);
  const q = box.querySelector('.cmdk-q'), items = [...box.querySelectorAll('li')], caret = box.querySelector('.caret');
  const caps = h('div', 'keycaps', '<kbd>⌘</kbd><kbd>K</kbd>');
  root.append(caps);
  const [k1, k2] = caps.children;
  const st = layout.stage;
  Object.assign(caps.style, { left: `${st.x + st.w / 2}px`, top: `${st.y + st.h * (layout.mode === 'land' ? 0.5 : 0.45)}px` });

  const plan = (d) => {
    const u = (f) => 0.4 + f * Math.max(2.6, d - 0.9);
    return { caps: u(0), press: u(0.12), open: u(0.2), type: [u(0.3), u(0.5)], enter: u(0.68), close: u(0.78) };
  };

  return {
    update(time, d) {
      const T = plan(d);
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 50, scale: 0.94 });
      camera(cam, base, { x: WIN.w / 2, y: keys(time, [[0, WIN.h / 2], [T.open, WIN.h * 0.42]]), z: keys(time, [[0, 1], [T.open, layout.mode === 'port' ? 1.3 : 1.1], [d, layout.mode === 'port' ? 1.34 : 1.13]]) });
      // the keycaps: pop in, press together, fly away
      const c = prog(time, T.caps, 0.4, ease.outBack), gone = prog(time, T.open + 0.1, 0.3, ease.in);
      const down = time >= T.press && time < T.press + 0.18 ? 1 : 0;
      css(caps, { opacity: (Math.min(1, c * 2) * (1 - gone)).toFixed(3), transform: `translate(-50%, -50%) scale(${(c * (1 + gone * 0.4)).toFixed(4)})` });
      for (const k of [k1, k2]) k.classList.toggle('down', !!down);
      const open = prog(time, T.open, 0.3, ease.outBack) * (1 - prog(time, T.close, 0.25, ease.in));
      css(box, { opacity: Math.min(1, open * 1.5).toFixed(3), transform: `translateX(-50%) scale(${(0.94 + 0.06 * open).toFixed(4)})`, display: open > 0.001 ? '' : 'none' });
      css(scrim, { opacity: (open * 0.9).toFixed(3) });
      const n = Math.round(query.length * prog(time, T.type[0], T.type[1] - T.type[0], ease.linear));
      const typed = query.slice(0, n).join('');
      q.textContent = typed;
      css(caret, { opacity: Math.floor(time * 3) % 2 ? '0' : '1' });
      const low = typed.toLocaleLowerCase(lang);
      let first = true;
      items.forEach((li, i) => {
        const show = !low || CMDS[i][1].toLocaleLowerCase(lang).includes(low);
        css(li, { display: show ? '' : 'none' });
        li.classList.toggle('hi', show && first);
        li.classList.toggle('run', show && first && time >= T.enter);
        if (show) first = false;
      });
    },
    cues(d) {
      const T = plan(d);
      return [[0.05, 'whoosh', 0.4], [T.caps, 'pop', 0.6], [T.press, 'click', 0.9], [T.open, 'whoosh', 0.4], [T.type[0], 'type', 0.6], [T.enter, 'click', 0.8]];
    },
  };
}
