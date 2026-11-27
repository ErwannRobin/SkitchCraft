// Opening: the promise, in big words, marked up like a screenshot: a highlighter sweep, an arrow, a photo sticker and
// a stamp land around it.
import { STAMPS, draw, measure } from '/site/ink.js';
import { PINK } from '../lib/appwin.js';
import { grow, inkLayer, pop, stampIn, swept } from '../lib/inkfx.js';
import { css, ease, h, heading, lerp, prog } from '../lib/kit.js';

export default function intro(root, ctx) {
  const { W, H, t, layout } = ctx;
  const zoom = h('div', 'fill');
  root.append(zoom);
  const under = inkLayer(zoom, W, H);
  const region = layout.mode === 'land' ? { x: W * 0.14, y: H * 0.2, w: W * 0.72, h: H * 0.6 } : { x: 70, y: H * 0.26, w: W - 140, h: H * 0.48 };
  const head = heading(zoom, ctx, { title: t('Explain anything with a picture.'), region, align: 'center', valign: 'center', size: { land: 150, square: 128, tall: 136, port: 140 }[layout.mode] });
  const over = inkLayer(zoom, W, H);

  // the marks hang off the title's box
  const title = head.el.querySelector('.h-title');
  const fs = parseFloat(title.style.fontSize);
  const bx = region.x + title.offsetLeft, by = region.y + title.offsetTop, bh = title.offsetHeight;
  // the highlighter goes under the last line's words; the marks hang off the whole title
  const ws = [...title.querySelectorAll('.w')], lastTop = Math.max(...ws.map((w) => w.offsetTop));
  const span = (list) => list.reduce((r, w) => ({ l: Math.min(r.l, bx + w.offsetLeft), r: Math.max(r.r, bx + w.offsetLeft + w.offsetWidth) }), { l: Infinity, r: -Infinity });
  const all = span(ws), last = span(ws.filter((w) => w.offsetTop === lastTop));
  const left = all.l, right = all.r;
  const hl = { kind: 'highlight', x: last.l - fs * 0.08, y: by + bh - fs * 0.62, width: last.r - last.l + fs * 0.16, height: fs * 0.42, color: '#ffcc00' };
  // the arrow comes in at the start of the reading, the sticker sits at its end (mirrored right to left)
  const dir = ctx.rtl ? -1 : 1, start = ctx.rtl ? right : left, end = ctx.rtl ? left : right;
  const inX = (x) => Math.min(W - 60, Math.max(60, x));
  const a = { x: inX(start - dir * fs * 1.1), y: Math.min(H - 70, by + bh + fs * 1.15) };
  const arrow = { kind: 'arrow', a, b: { x: start + dir * fs * 0.25, y: by + bh + fs * 0.12 }, w: Math.max(14, fs * 0.13), color: PINK, outline: '#fff' };
  const size = Math.max(64, fs * 0.78);
  const sticker = { kind: 'emoji', x: Math.min(W - size * 0.6, Math.max(size * 0.6, end + dir * fs * 0.3)), y: Math.max(size * 0.6, by - fs * 0.12), size, ch: '📸', outline: '#fff' };
  const [label, symbol, color] = STAMPS[0];
  // the stamp's label hangs on its left: keep it in the frame
  const sr = Math.max(26, fs * 0.28), minX = 50 + 1.9 * sr + measure(label, 0.62 * sr);
  const stamp = { kind: 'stamp', x: Math.max(minX, inX(end - dir * fs * 0.3)), y: Math.min(H - 60, by + bh + fs * 0.5), r: sr, label, symbol, color, rotation: -8, outline: '#fff' };

  const T = { title: 0.12, hl: 0.75, arrow: 0.95, mark: 1.25, stamp: 1.5 };
  return {
    update(time, d) {
      head.update(time, T.title);
      css(zoom, { transform: `scale(${lerp(1, 1.05, prog(time, 0, d, ease.inOut)).toFixed(4)})` });
      under.set(swept(hl, prog(time, T.hl, 0.45, ease.inOut), ctx.rtl));
      over.set([
        draw(grow(arrow, prog(time, T.arrow, 0.4, ease.out)) ?? {}),
        pop(sticker, time, T.mark, sticker.x, sticker.y, { rot: dir * 12 }),
        stampIn(stamp, time, T.stamp),
      ].join(''));
    },
    cues: () => [[0.05, 'whoosh', 0.5], [T.hl, 'pen', 0.5], [T.arrow, 'pen', 0.6], [T.mark, 'pop', 0.8], [T.stamp, 'stamp', 0.9]],
  };
}
