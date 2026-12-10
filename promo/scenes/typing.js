// Typing demo (optional, right after the intro): the app's window alone, filling the frame. The pointer picks the Text
// tool and clicks the picture; your text is typed letter by letter, the caret blinking, as a text mark of the app.
import { draw, measure } from '/site/ink.js';
import { PINK, PIC, WIN, appWindow } from '../lib/appwin.js';
import { TYPING, graphemes } from '../plan.js';
import { appear, camera, fit, h, keys, pointer } from '../lib/kit.js';

const WHITE = '#fff';

/** Words of `text` in lines at most `width` wide (picture units), a word too long being cut between its letters. */
function wrap(text, size, width, lang) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, size) <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = '';
    for (const g of graphemes(word, lang)) {
      if (line && measure(line + g, size) > width) { lines.push(line); line = ''; }
      line += g;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** A number in [0, 1) that is always the same for `k`: the irregular rhythm of the keys. */
const jitter = (k) => { const x = Math.sin(k * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); };

export default function typing(root, ctx) {
  const { W, H, lang, layout, scene } = ctx;
  const text = scene.text ?? '';
  // the text's own direction (it is not translated): right to left when its first letter is Hebrew or Arabic
  const rtl = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(text);
  const win = appWindow();
  // no title: the window alone, as big as the frame allows
  const wrapEl = h('div', 'fill'), cam = h('div', 'cam');
  cam.append(win.el);
  wrapEl.append(cam);
  root.append(wrapEl);
  const margin = layout.mode === 'land' ? 70 : 40;
  const base = fit({ x: margin, y: margin, w: W - 2 * margin, h: H - 2 * margin }, WIN.w, WIN.h);
  win.measure();
  const ptr = pointer(win.el, { size: 30 });

  // the camera leans in on the text: it is laid out to fill the frame's width at that zoom
  const lean = { land: 1.18, square: 1.25, tall: 1.3, port: 1.4 }[layout.mode];
  const perPic = win.box.s * base.s * lean; // frame pixels per picture unit, leaned in
  const width = Math.min(PIC.w * 0.78, (W - 2 * 110) / perPic);
  let size = 120, lines = wrap(text, size, width, lang);
  while ((lines.length > 3 || lines.some((l) => measure(l, size) > width)) && size > 44) { size *= 0.92; lines = wrap(text, size, width, lang); }
  const lineH = size * 1.3, top = PIC.h / 2 - (lines.length * lineH) / 2;
  const left = PIC.w / 2 - width / 2, right = PIC.w / 2 + width / 2;
  // each line's letters, and when each letter is typed (seconds after TYPING.start; spaces between lines count)
  const rows = lines.map((l) => graphemes(l, lang));
  const count = rows.reduce((n, r) => n + r.length, 0) + rows.length - 1;
  const gaps = Array.from({ length: count }, (_, k) => 0.55 + 0.9 * jitter(k));
  const scale = count / TYPING.rate / gaps.reduce((a, b) => a + b, 0);
  const at = []; // at[k]: when the k-th key is pressed
  gaps.reduce((t, g, k) => (at[k] = t + g * scale, at[k]), -gaps[0] * scale);
  const typedEnd = TYPING.start + (at[count - 1] ?? 0);
  /** The text of each line once `n` keys are pressed. */
  const shown = (n) => rows.map((r, i) => { const before = rows.slice(0, i).reduce((s, x) => s + x.length + 1, 0); return r.slice(0, Math.max(0, n - before)).join(''); });
  const lineX = (s) => (rtl ? right - measure(s, size) : left);

  const T = { tool: 0.55, click: 0.9 };
  const caretAt = (n) => {
    const parts = shown(n);
    let i = parts.length - 1;
    while (i > 0 && !parts[i]) i--;
    // after the last letter of the line being typed (at the start of the next line once its space is pressed)
    const before = rows.slice(0, i + 1).reduce((s, x) => s + x.length + 1, 0) - 1;
    if (i < rows.length - 1 && n > before) i++;
    const w = parts[i] ? measure(parts[i], size) : 0;
    return { x: rtl ? right - w : left + w, y: top + i * lineH };
  };
  const startAt = [rtl ? right : left, top + size * 0.5];
  const centre = [PIC.w / 2, PIC.h / 2];

  return {
    update(time, d) {
      appear(wrapEl, time, 0, { rise: 50, scale: 0.94 });
      const [cx, cy] = win.pic(...centre);
      const z = keys(time, [[0, 1], [T.click, 1], [TYPING.start + 0.3, lean], [d - 0.6, lean], [d, lean * 0.97]]);
      camera(cam, base, { x: keys(time, [[T.click, WIN.w / 2], [TYPING.start + 0.3, cx]]), y: keys(time, [[T.click, WIN.h / 2], [TYPING.start + 0.3, cy]]), z });
      win.tool(time >= T.tool && time < d - 0.5 ? 'text' : null);

      const local = time - TYPING.start;
      let n = 0;
      while (n < count && at[n] <= local) n++;
      const parts = shown(n);
      const ink = parts.map((s, i) => (s ? draw({ kind: 'text', x: lineX(s), y: top + i * lineH, size, text: s, color: PINK, outline: WHITE }) : ''));
      // the caret: steady while keys are pressed, then blinking (on for half a second, off for half)
      const last = n ? TYPING.start + at[n - 1] : T.click;
      const on = time >= T.click && time < d - 0.5 && (time - last < 0.45 || Math.floor((time - last - 0.45) * 2) % 2 === 1);
      if (on) {
        const c = caretAt(n);
        ink.push(`<rect x="${(c.x - size * 0.03).toFixed(1)}" y="${(c.y + size * 0.02).toFixed(1)}" width="${(size * 0.06).toFixed(1)}" height="${(size * 1.02).toFixed(1)}" rx="${(size * 0.02).toFixed(1)}" fill="${PINK}" stroke="${WHITE}" stroke-width="${(size * 0.03).toFixed(1)}" paint-order="stroke"/>`);
      }
      win.ink(ink.join(''));

      // the pointer picks the tool, clicks where the text starts, then steps aside while the text is typed
      const tool = win.centre('[data-tool="text"]'), p0 = win.pic(...startAt), aside = win.pic(PIC.w / 2, Math.min(PIC.h - 60, top + lines.length * lineH + 160));
      ptr.update(time, [[0.25, WIN.w * 0.62, WIN.h * 0.72], [T.tool, ...tool], [T.click - 0.05, ...p0, 'text'], [TYPING.start + 0.25, ...aside, 'arrow'], [d, aside[0] + 40, aside[1] + 30]],
        [T.tool, T.click], { show: [0.25, Math.min(d - 0.3, TYPING.start + 0.6)] });
    },
    cues(d) {
      const out = [[0.05, 'whoosh', 0.4], [T.tool, 'click', 0.6], [T.click, 'click', 0.6]];
      // the typing sound lasts about a second: one per second of typing
      for (let t = TYPING.start; t < Math.min(typedEnd, d - 0.6); t += 1.05) out.push([t, 'type', 0.55]);
      return out;
    },
  };
}
