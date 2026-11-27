// Speed: a huge picture paints in tiles, as the app's GPU renderer does, while a counter races to 200 megapixels.
import { landscape } from '../lib/desktop.js';
import { appear, camera, css, ease, h, heading, keys, lerp, mount, num, prog } from '../lib/kit.js';

const COLS = 10, ROWS = 6, PW = 1500, PH = 900;

export default function speed(root, ctx) {
  const { t, layout, lang } = ctx;
  const head = heading(root, ctx, { title: t('Opens in a blink.'), sub: t('Even on 200-megapixel pictures.'), ink: true });
  const pic = h('div', 'tiles');
  const art = landscape(PW, PH, ['#0b1d4a', '#3a3f9a', '#ff7e8a'], ['#3b2f6b', '#2a2152', '#171233'], '#ffe9d6');
  const tw = PW / COLS, th = PH / ROWS;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const tile = h('div', 'tile-px', art);
    Object.assign(tile.style, { left: `${c * tw}px`, top: `${r * th}px`, width: `${tw + 0.5}px`, height: `${th + 0.5}px` });
    tile.firstChild.setAttribute('style', `position:absolute;left:${-c * tw}px;top:${-r * th}px;width:${PW}px;height:${PH}px`);
    tile.dataset.d = String(Math.hypot(c - COLS / 2, r - ROWS / 2));
    pic.append(tile);
  }
  const counter = h('div', 'counter');
  pic.append(counter);
  const { wrap, cam, base } = mount(root, layout, pic, PW, PH);
  const tiles = [...pic.querySelectorAll('.tile-px')];
  const maxD = Math.hypot(COLS / 2, ROWS / 2);

  return {
    update(time, d) {
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 40, scale: 0.96 });
      camera(cam, base, { x: PW / 2, y: PH / 2, z: keys(time, [[0, 0.96], [1.4, 1], [d, 1.18]], ease.out) });
      // tiles land from the centre out within half a second
      tiles.forEach((tile) => {
        const p = prog(time, 0.35 + (+tile.dataset.d / maxD) * 0.5, 0.22, ease.out);
        css(tile, { opacity: p.toFixed(3), transform: `scale(${lerp(0.6, 1, p).toFixed(3)})` });
      });
      const n = Math.round(200 * prog(time, 0.3, 0.9, ease.outExpo));
      counter.textContent = t('{count} MP', { count: num(n, lang) });
      appear(counter, time, 0.25, { rise: 30, scale: 0.7 });
    },
    cues: () => [[0.05, 'whoosh', 0.4], [0.35, 'tick', 0.5], [0.6, 'tick', 0.4], [1.2, 'chime', 0.5]],
  };
}
