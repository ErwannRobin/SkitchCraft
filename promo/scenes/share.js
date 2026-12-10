// Share: the pointer grabs the tab under the window and drags the finished picture into a team chat, where it lands
// as a message.
import { drawAll } from '/site/ink.js';
import { appWindow } from '../lib/appwin.js';
import { allMarks, annotatedPicture, dashboardMarks } from '../lib/dashboard.js';
import { appear, clamp, css, ease, esc, h, heading, keys, lerp, mount, pointer, prog } from '../lib/kit.js';

export default function share(root, ctx) {
  const { t, layout, lang } = ctx;
  const head = heading(root, ctx, { title: t('Share.'), sub: t('Drag it into any app.'), ink: true });
  const land = layout.mode === 'land';
  // the board: the window, with the chat in front of its right side (beside it in landscape, below it otherwise)
  const BW = land ? 1700 : 1280, BH = land ? 860 : 1300;
  const board = h('div', 'board');
  const win = appWindow();
  win.el.style.position = 'absolute';
  Object.assign(win.el.style, { left: '0', top: land ? '30px' : '0' });
  const chat = h('div', 'chat promo-chat', `<p class="chat-head">${esc(t('Design team'))}</p><ul><li class="msg">${esc(t('Conversion looks off. Can you show me where?'))}</li><li class="msg mine">${annotatedPicture(lang, 'pic', ctx.typed)}</li></ul><p class="chat-drop">${esc(t('Drop it here'))}</p>`);
  const CH = land ? { x: 1180, y: 120, w: 520, h: 700 } : { x: 330, y: 600, w: 950, h: 700 };
  Object.assign(chat.style, { left: `${CH.x}px`, top: `${CH.y}px`, width: `${CH.w}px`, height: `${CH.h}px` });
  board.append(win.el, chat);
  const { wrap, cam, base } = mount(root, layout, board, BW, BH);
  win.measure();
  const m = dashboardMarks(lang, ctx.typed);
  win.ink(drawAll(allMarks(m)));
  const ghost = h('div', 'ghost', annotatedPicture(lang, 'pic', ctx.typed));
  board.append(ghost);
  const ptr = pointer(board, { size: 34 });
  const mine = chat.querySelector('.mine'), drop = chat.querySelector('.chat-drop');
  const react = h('span', 'react', '❤️');
  mine.append(react);
  mine.style.display = 'none'; // the drop zone is measured where it is before the drop

  // board coordinates of the tab and of the drop zone
  const off = (el) => { let x = 0, y = 0; for (let n = el; n && n !== board; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y]; };
  const tabEl = win.el.querySelector('.drag-tab');
  const [tx0, ty0] = off(tabEl), tab = [tx0 + tabEl.offsetWidth / 2, ty0 + tabEl.offsetHeight * 0.6];
  const [dx0, dy0] = off(drop), target = [dx0 + drop.offsetWidth / 2, dy0 + drop.offsetHeight / 2];
  const GW = 300, GH = 190;

  const plan = (d) => {
    const u = (f) => 0.5 + f * Math.max(2.4, d - 1.1);
    return { grab: u(0.12), drop: u(0.55), land: u(0.6), react: u(0.85) };
  };

  return {
    update(time, d) {
      const T = plan(d);
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 50, scale: 0.95 });
      const z = keys(time, [[0, 1], [d, 1.04]]);
      cam.style.transformOrigin = '0 0';
      const { s, cx, cy } = base;
      css(cam, { transform: `translate(${(cx - (BW / 2) * s * z).toFixed(1)}px, ${(cy - (BH / 2) * s * z).toFixed(1)}px) scale(${(s * z).toFixed(5)})` });

      const p = prog(time, T.grab, T.drop - T.grab, ease.inOut);
      const pos = [lerp(tab[0], target[0], p), lerp(tab[1], target[1], p) - Math.sin(p * Math.PI) * 120];
      const dragging = time >= T.grab && time < T.drop;
      const lift = prog(time, T.grab, 0.25, ease.outBack);
      css(ghost, {
        display: dragging ? '' : 'none', width: `${GW}px`, height: `${GH}px`,
        transform: `translate(${(pos[0] - GW / 2).toFixed(1)}px, ${(pos[1] - GH - 10).toFixed(1)}px) rotate(${lerp(0, -4, lift).toFixed(2)}deg) scale(${lerp(0.4, 1, lift).toFixed(3)})`,
      });
      const over = dragging && p > 0.7;
      chat.classList.toggle('over', over);
      css(drop, { display: time >= T.land ? 'none' : '' });
      const shown = prog(time, T.land, 0.45, ease.outBack);
      css(mine, { display: time >= T.land ? '' : 'none', transform: `scale(${clamp(shown, 0, 2).toFixed(3)})`, opacity: Math.min(1, shown * 2).toFixed(3) });
      ptr.update(time, [[0.3, tab[0] - 220, tab[1] - 160], [T.grab - 0.05, ...tab, 'grab'], [T.drop, ...target], [T.land, target[0] + 10, target[1] - 10, 'arrow'], [d, target[0] + 80, target[1] + 40]],
        [T.grab - 0.05, T.drop], { show: [0.3, d - 0.3] });
      const r = prog(time, T.react, 0.4, ease.outBack);
      css(react, { transform: `scale(${r.toFixed(3)})`, opacity: String(Math.min(1, r * 2)) });
    },
    cues(d) {
      const T = plan(d);
      return [[0.05, 'whoosh', 0.4], [T.grab - 0.05, 'click', 0.6], [T.grab, 'whoosh', 0.35], [T.land, 'drop', 0.9], [T.react, 'pop', 0.6]];
    },
  };
}
