// The motion kit: easing, keyframes, text that reveals word by word, layout regions, the camera and the mouse pointer.
// Everything is a pure function of the time `t` (seconds), so any frame can be drawn in any order.

/** Marks an English text that is translated later with t() (the i18n test finds it). */
export const key = (s) => s;

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, p) => a + (b - a) * p;

export const ease = {
  linear: (p) => p,
  out: (p) => 1 - (1 - p) ** 3,
  in: (p) => p ** 3,
  inOut: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  outBack: (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2,
  outExpo: (p) => (p >= 1 ? 1 : 1 - 2 ** (-10 * p)),
};

/** Eased progress of `t` through [t0, t0 + dur]. */
export const prog = (t, t0, dur, e = ease.out) => e(clamp((t - t0) / Math.max(dur, 1e-6)));

/** The value at `t` of keyframes [[time, value], ...]; values are numbers or arrays of numbers. */
export function keys(t, frames, e = ease.inOut) {
  if (t <= frames[0][0]) return frames[0][1];
  for (let i = 1; i < frames.length; i++) {
    const [t1, v1] = frames[i];
    if (t <= t1) {
      const [t0, v0] = frames[i - 1], p = e(clamp((t - t0) / Math.max(t1 - t0, 1e-6)));
      return Array.isArray(v0) ? v0.map((a, k) => lerp(a, v1[k], p)) : lerp(v0, v1, p);
    }
  }
  return frames[frames.length - 1][1];
}

/** Sets inline styles, skipping unchanged values (a frame touches the DOM as little as possible). */
export function css(el, props) {
  for (const [k, v] of Object.entries(props)) {
    const s = String(v);
    if (el.style[k] !== s) el.style[k] = s;
  }
}

/** The usual appear / disappear: opacity and a rise, with an optional pop of the scale. */
export function appear(el, t, t0, { dur = 0.5, rise = 30, scale = 1, out = Infinity, outDur = 0.3, blur = 0 } = {}) {
  const p = prog(t, t0, dur, ease.out), q = prog(t, out, outDur, ease.in);
  const s = lerp(scale, 1, prog(t, t0, dur, ease.outBack));
  css(el, {
    opacity: (p * (1 - q)).toFixed(3),
    transform: `translateY(${((1 - p) * rise - q * rise * 0.5).toFixed(1)}px) scale(${s.toFixed(4)})`,
    filter: blur ? `blur(${((1 - p) * blur).toFixed(1)}px)` : '',
  });
}

export const h = (tag, cls = '', html = '') => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  return el;
};
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------------------------------------------------------------- text

/** Fills `el` with `text`, one span per word (Intl.Segmenter: also right for Chinese, Japanese and Thai). */
export function words(el, text, lang) {
  el.textContent = '';
  const seg = new Intl.Segmenter(lang, { granularity: 'word' });
  const spans = [];
  for (const { segment, isWordLike } of seg.segment(text)) {
    if (!isWordLike && !segment.trim()) { el.append(segment); continue; }
    // punctuation sticks to the word before it
    if (!isWordLike && spans.length) { spans[spans.length - 1].textContent += segment; continue; }
    const s = h('span', 'w');
    s.textContent = segment;
    el.append(s);
    spans.push(s);
  }
  return spans;
}

/** Word-by-word reveal: each word rises out of a soft blur. */
export function revealWords(spans, t, t0, { stagger = 0.07, dur = 0.55, rise = 0.45, out = Infinity } = {}) {
  const q = prog(t, out, 0.3, ease.in);
  spans.forEach((s, i) => {
    const p = prog(t, t0 + i * stagger, dur, ease.out);
    css(s, {
      opacity: (p * (1 - q)).toFixed(3),
      transform: `translateY(${((1 - p) * rise).toFixed(3)}em)`,
      filter: p < 1 ? `blur(${((1 - p) * 10).toFixed(1)}px)` : '',
    });
  });
}

/** The largest font size (px) at which `el` fits `w` x `h`. */
export function fitText(el, w, h, max, min = 18) {
  let lo = min, hi = max;
  el.style.fontSize = `${hi}px`;
  if (el.scrollWidth <= w && el.scrollHeight <= h) return hi;
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2;
    el.style.fontSize = `${mid}px`;
    if (el.scrollWidth <= w && el.scrollHeight <= h) lo = mid; else hi = mid;
  }
  el.style.fontSize = `${lo}px`;
  return lo;
}

// ---------------------------------------------------------------- layout

/**
 * Where the words and the hero go, per frame shape: `text` and `stage` rectangles in frame pixels. Landscape puts the
 * words beside the hero (on the right in right-to-left languages); the other shapes put them above.
 */
export function layout(W, H, rtl) {
  const r = W / H, size = { W, H, rtl };
  if (r > 1.4) {
    const text = { x: 110, y: 90, w: 640, h: H - 180 }, stage = { x: 800, y: 70, w: W - 860, h: H - 140 };
    if (rtl) { text.x = W - text.x - text.w; stage.x = W - stage.x - stage.w; }
    return { ...size, mode: 'land', text, stage, align: 'start' };
  }
  if (r > 0.95) return { ...size, mode: 'square', text: { x: 80, y: 64, w: W - 160, h: 250 }, stage: { x: 50, y: 330, w: W - 100, h: H - 380 }, align: 'center' };
  if (r > 0.7) return { ...size, mode: 'tall', text: { x: 80, y: 90, w: W - 160, h: 300 }, stage: { x: 50, y: 420, w: W - 100, h: H - 490 }, align: 'center' };
  return { ...size, mode: 'port', text: { x: 80, y: 220, w: W - 160, h: 440 }, stage: { x: 40, y: 700, w: W - 80, h: H - 1020 }, align: 'center' };
}

/** Scale and centre that fit a `cw` x `ch` box into `rect`. */
export function fit(rect, cw, ch, max = Infinity) {
  const s = Math.min(rect.w / cw, rect.h / ch, max);
  return { s, cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2 };
}

/**
 * Puts content point (x, y) at the fitted centre, at `z` times the fitted scale. The element must have
 * `transform-origin: 0 0` and sit at the frame's top left.
 */
export function camera(el, base, { x, y, z = 1, rot = 0 }) {
  const s = base.s * z;
  css(el, { transform: `translate(${(base.cx - x * s).toFixed(2)}px, ${(base.cy - y * s).toFixed(2)}px) scale(${s.toFixed(5)})${rot ? ` rotate(${rot}deg)` : ''}` });
}

// ---------------------------------------------------------------- titles

/**
 * A title and an optional subtitle in the text region. `ink`: drawn like the app's annotation text (pink with a white
 * halo); otherwise in the display face. Returns `update(t, t0, out)`.
 */
export function heading(root, ctx, { title, sub = '', ink = false, region = ctx.layout.text, size, align = ctx.layout.align, valign = ctx.layout.mode === 'land' ? 'center' : 'end' }) {
  const box = h('div', `heading align-${align} valign-${valign}`);
  Object.assign(box.style, { left: `${region.x}px`, top: `${region.y}px`, width: `${region.w}px`, height: `${region.h}px` });
  const tEl = h('div', ink ? 'h-title ink-text' : 'h-title');
  const sEl = sub ? h('div', 'h-sub') : null;
  box.append(tEl);
  if (sEl) box.append(sEl);
  root.append(box);
  const spans = words(tEl, title, ctx.lang);
  const big = size ?? { land: 104, square: 92, tall: 100, port: 112 }[ctx.layout.mode];
  if (sEl) { sEl.textContent = sub; fitText(sEl, region.w, region.h * 0.3, Math.round(big * 0.4), 20); }
  fitText(tEl, region.w, region.h - (sEl ? sEl.offsetHeight + 18 : 0), big, 34);
  const subSpans = sEl ? [sEl] : [];
  return {
    el: box,
    update(t, t0 = 0, out = Infinity) {
      revealWords(spans, t, t0, { out });
      for (const s of subSpans) appear(s, t, t0 + 0.25 + spans.length * 0.05, { rise: 16, out, blur: 6 });
    },
  };
}

// ---------------------------------------------------------------- the mouse pointer

const SHAPES = {
  arrow: '<path d="M4 2 L4 26 L10 20 L14.5 30 L18.5 28.2 L14 18.6 L22 18.6 Z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>',
  cross: '<g stroke-linecap="round"><path d="M16 2V30M2 16H30" stroke="#fff" stroke-width="5"/><path d="M16 2V30M2 16H30" stroke="#111" stroke-width="2"/></g>',
  text: '<g stroke-linecap="round"><path d="M11 4h10M11 28h10M16 4v24" stroke="#fff" stroke-width="5"/><path d="M11 4h10M11 28h10M16 4v24" stroke="#111" stroke-width="2"/></g>',
  grab: '<path d="M9 14V9.5a2 2 0 0 1 4 0V13V7.5a2 2 0 0 1 4 0V13V8.5a2 2 0 0 1 4 0V14V11a2 2 0 0 1 4 0v8c0 5-3 9-8 9h-1c-3 0-5-1.5-6.5-4L6 18a2 2 0 0 1 3-2.5Z" fill="#fff" stroke="#111" stroke-width="1.8" stroke-linejoin="round"/>',
};
const HOT = { arrow: [4, 2], cross: [16, 16], text: [16, 16], grab: [15, 12] };

/**
 * A pointer that follows `path`: [[time, x, y, shape?], ...] in its parent's coordinates, and clicks at `clicks`
 * (times). `size` is its height in parent units.
 */
export function pointer(parent, { size = 34 } = {}) {
  const el = h('div', 'pointer');
  const ring = h('div', 'pointer-ring');
  el.innerHTML = `<svg viewBox="0 0 32 32" width="${size}" height="${size}"></svg>`;
  parent.append(ring, el);
  const svg = el.firstChild;
  let shape = '';
  return {
    update(t, path, clicks = [], { show = [path[0][0], Infinity], ease: e = ease.inOut } = {}) {
      const at = keys(t, path.map((k) => [k[0], [k[1], k[2]]]), e);
      let sh = path[0][3] ?? 'arrow';
      for (const k of path) if (t >= k[0] && k[3]) sh = k[3];
      if (sh !== shape) { svg.innerHTML = SHAPES[sh]; shape = sh; }
      const [hx, hy] = HOT[sh].map((v) => (v / 32) * size);
      let press = 1, rp = -1;
      for (const c of clicks) {
        if (t >= c - 0.08 && t < c + 0.18) press = 0.82;
        if (t >= c && t < c + 0.5) rp = (t - c) / 0.5;
      }
      const vis = prog(t, show[0], 0.2, ease.linear) * (1 - prog(t, show[1], 0.2, ease.linear));
      css(el, { opacity: vis.toFixed(3), transform: `translate(${(at[0] - hx).toFixed(1)}px, ${(at[1] - hy).toFixed(1)}px) scale(${press})`, transformOrigin: `${hx}px ${hy}px` });
      css(ring, rp >= 0
        ? { opacity: ((1 - rp) * 0.9 * vis).toFixed(3), transform: `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -50%) scale(${(0.3 + rp * 1.4).toFixed(3)})` }
        : { opacity: '0' });
    },
  };
}

/**
 * Puts `el` (a `w` x `h` box) on the layout's stage: `wrap` takes the entrance (appear), `cam` the camera. When the
 * camera leans in, the content may run off the frame's edges, but it fades out before it reaches the words. Returns
 * them with the fitted base for camera().
 */
export function mount(root, lay, el, w, h_, rect = lay.stage) {
  const wrap = h('div', 'fill'), cam = h('div', 'cam');
  Object.assign(el.style, { width: `${w}px`, height: `${h_}px` });
  cam.append(el);
  wrap.append(cam);
  root.append(wrap);
  const { stage } = lay;
  let mask;
  if (lay.mode === 'land') {
    const x = lay.rtl ? lay.W - (stage.x + stage.w) - 20 : stage.x - 20;
    mask = `linear-gradient(to ${lay.rtl ? 'left' : 'right'}, transparent ${x - 60}px, #000 ${x}px)`;
  } else mask = `linear-gradient(to bottom, transparent ${stage.y - 50}px, #000 ${stage.y - 6}px)`;
  wrap.style.maskImage = mask;
  return { wrap, cam, base: fit(rect, w, h_) };
}

export { num } from '../plan.js';
