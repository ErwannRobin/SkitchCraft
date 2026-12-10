// Typing demo (optional, right after the intro): the app's window alone, filling the frame. The pointer picks the Text
// tool and clicks the picture; your text is typed letter by letter, the caret blinking, as a text mark of the app.
import { draw, measure } from '/site/ink.js';
import { PIC, PINK, WIN, appWindow } from '../lib/appwin.js';
import { typedText } from '../lib/dashboard.js';
import { TYPING } from '../plan.js';
import { appear, camera, fit, h, keys, pointer } from '../lib/kit.js';

const WHITE = '#fff';

/** A number in [0, 1) that is always the same for `k`: the irregular rhythm of the keys. */
const jitter = (k) => { const x = Math.sin(k * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); };

export default function typing(root, ctx) {
  const { W, H, lang, layout, scene } = ctx;
  // laid out once for the video (main.js): the text stays where it is typed in the scenes after this one
  const typed = ctx.typed ?? typedText(scene.text ?? '', lang, layout.mode);
  const { rtl, size, lineH, top, rows, shown, count } = typed;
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

  // the camera leans in on the text
  const lean = { land: 1.18, square: 1.25, tall: 1.3, port: 1.4 }[layout.mode];
  const gaps = Array.from({ length: count }, (_, k) => 0.55 + 0.9 * jitter(k));
  const scale = count / TYPING.rate / gaps.reduce((a, b) => a + b, 0);
  const at = []; // at[k]: when the k-th key is pressed
  gaps.reduce((t, g, k) => (at[k] = t + g * scale, at[k]), -gaps[0] * scale);
  const typedEnd = TYPING.start + (at[count - 1] ?? 0);
  const T = { tool: 0.35, click: 0.6 };
  const caretAt = (n) => {
    const parts = shown(n);
    let i = parts.length - 1;
    while (i > 0 && !parts[i]) i--;
    // after the last letter of the line being typed (at the start of the next line once its space is pressed)
    const before = rows.slice(0, i + 1).reduce((s, x) => s + x.length + 1, 0) - 1;
    if (i < rows.length - 1 && n > before) i++;
    const w = parts[i] ? measure(parts[i], size) : 0;
    const x0 = typed.lineX(parts[i] ?? '');
    return { x: rtl ? x0 : x0 + w, y: top + i * lineH };
  };
  const startAt = [PIC.w / 2, top + size * 0.5];
  const { centre } = typed;

  return {
    update(time, d) {
      appear(wrapEl, time, 0, { rise: 50, scale: 0.94 });
      // on the text, but the window's edges never come inside the frame (no empty band above or under it); a window
      // shorter than the frame stays in its middle
      const half = (H / 2 - margin) / (base.s * lean), [cx, ty] = win.pic(...centre);
      const cy = WIN.h / 2 <= half ? WIN.h / 2 : Math.min(WIN.h - half, Math.max(half, ty));
      const z = keys(time, [[0, 1], [T.click, 1], [TYPING.start + 0.3, lean], [d - 0.4, lean], [d, lean * 0.98]]);
      camera(cam, base, { x: keys(time, [[T.click, WIN.w / 2], [TYPING.start + 0.3, cx]]), y: keys(time, [[T.click, WIN.h / 2], [TYPING.start + 0.3, cy]]), z });
      win.tool(time >= T.tool && time < d - 0.3 ? 'text' : null);

      const local = time - TYPING.start;
      let n = 0;
      while (n < count && at[n] <= local) n++;
      const ink = typed.marks(n).map((it) => draw(it));
      // the caret: steady while keys are pressed, then two slow blinks (off 0.25 s, on 0.25 s) and the scene ends
      // (it already fades out over its last 0.4 s, so the blinks run into the fade)
      const last = n ? TYPING.start + at[n - 1] : T.click, idle = time - last;
      const on = time >= T.click && time < d && !(idle >= 0.05 && idle < 0.3) && !(idle >= 0.55 && idle < 0.8);
      if (on) {
        const c = caretAt(n);
        ink.push(`<rect x="${(c.x - size * 0.03).toFixed(1)}" y="${(c.y + size * 0.02).toFixed(1)}" width="${(size * 0.06).toFixed(1)}" height="${(size * 1.02).toFixed(1)}" rx="${(size * 0.02).toFixed(1)}" fill="${PINK}" stroke="${WHITE}" stroke-width="${(size * 0.03).toFixed(1)}" paint-order="stroke"/>`);
      }
      win.ink(ink.join(''));

      // the pointer picks the tool, clicks where the text starts, then steps aside while the text is typed
      const tool = win.centre('[data-tool="text"]'), p0 = win.pic(...startAt), aside = win.pic(centre[0], top - 140);
      ptr.update(time, [[0.1, WIN.w * 0.62, WIN.h * 0.72], [T.tool, ...tool], [T.click - 0.05, ...p0, 'text'], [TYPING.start + 0.25, ...aside, 'arrow'], [d, aside[0] + 40, aside[1] + 30]],
        [T.tool, T.click], { show: [0.1, Math.min(d - 0.3, TYPING.start + 0.6)] });
    },
    cues(d) {
      const out = [[0.05, 'whoosh', 0.4], [T.tool, 'click', 0.6], [T.click, 'click', 0.6]];
      // the typing sound lasts about a second: one per second of typing
      for (let t = TYPING.start; t < Math.min(typedEnd, d - 0.4); t += 1.05) out.push([t, 'type', 0.55]);
      return out;
    },
  };
}
