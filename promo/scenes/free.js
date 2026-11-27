// Free: the promise as stamps: no account, no upload, no subscription, each landing with a check; then a heart.
import { STAMPS } from '/site/ink.js';
import { inkLayer, stampIn } from '../lib/inkfx.js';
import { appear, esc, h, heading } from '../lib/kit.js';

export default function free(root, ctx) {
  const { t, layout, W, H } = ctx;
  const land = layout.mode === 'land';
  const region = land ? { x: 120, y: 120, w: W - 240, h: 330 } : { x: 70, y: H * 0.14, w: W - 140, h: H * 0.3 };
  const head = heading(root, ctx, { title: t('Free and open source.'), region, align: 'center', valign: 'end', size: land ? 120 : 112 });
  const chips = [t('No account'), t('No upload'), t('No subscription')].map((label) => {
    const c = h('div', 'chip', `<svg viewBox="0 0 24 24" width="1em" height="1em"><circle cx="12" cy="12" r="12" fill="#34c759"/><path d="M6.5 12.5l3.5 3.5 7.5-8" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(label)}</span>`);
    return c;
  });
  const row = h('div', `chips ${land ? 'row' : 'col'}`);
  row.append(...chips);
  Object.assign(row.style, land ? { left: '0', right: '0', top: `${H * 0.56}px` } : { left: '0', right: '0', top: `${H * 0.5}px` });
  root.append(row);
  const ink = inkLayer(root, W, H);
  const [label, symbol, color] = STAMPS[5]; // Love, a heart
  const heart = { kind: 'stamp', x: land ? W * 0.84 : W * 0.78, y: land ? H * 0.82 : H * 0.84, r: 46, label, symbol, color, rotation: -8, outline: '#fff' };

  return {
    update(time) {
      head.update(time, 0.1);
      chips.forEach((c, i) => appear(c, time, 0.55 + i * 0.22, { rise: 30, scale: 0.6, dur: 0.45 }));
      ink.set(stampIn(heart, time, 1.35));
    },
    cues: () => [[0.05, 'whoosh', 0.4], [0.55, 'pop', 0.7], [0.77, 'pop', 0.7], [0.99, 'pop', 0.7], [1.35, 'stamp', 0.9]],
  };
}
