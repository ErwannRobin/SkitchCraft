// Annotations in motion, drawn with the site's copy of the app's ink (site/public/ink.js): arrows that grow, shapes
// that draw themselves, text that types, marks that pop.
import { draw } from '/site/ink.js';
import { clamp, ease, h, lerp } from './kit.js';

const pt = (a, b, p) => ({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p) });
const n = (v) => +v.toFixed(2);

/** The arrow at progress p: it grows from its tail, keeping its curve. */
export const grow = (it, p) => (p <= 0.02 ? null : { ...it, b: pt(it.a, it.b, p), via: it.via ? pt(it.a, it.via, p) : undefined });

/** Scale of a mark popping in at t0 (0 before). */
export const popScale = (t, t0, dur = 0.45) => (t < t0 ? 0 : ease.outBack(clamp((t - t0) / dur)));

/** `markup` scaled (and turned) around (cx, cy). */
export function around(markup, cx, cy, s, rot = 0, opacity = 1) {
  if (!markup || s <= 0.001 || opacity <= 0.001) return '';
  return `<g transform="translate(${n(cx)} ${n(cy)}) scale(${n(s)})${rot ? ` rotate(${n(rot)})` : ''} translate(${n(-cx)} ${n(-cy)})"${opacity < 1 ? ` opacity="${n(opacity)}"` : ''}>${markup}</g>`;
}

/** A mark popping in at t0 (`step`: a step marker's number). */
export const pop = (it, t, t0, cx, cy, { dur = 0.45, rot = 0, step = 1 } = {}) => around(draw(it, step), cx, cy, popScale(t, t0, dur), rot);

/** A stamp landing: big and light, then pressed down. */
export function stampIn(it, t, t0, dur = 0.32) {
  if (t < t0) return '';
  const p = clamp((t - t0) / dur);
  return around(draw(it), it.x, it.y, lerp(1.9, 1, ease.out(p)), 0, Math.min(1, p * 2.5));
}

/** A rectangle or ellipse whose outline draws itself (p from 0 to 1). */
export function traced(it, p) {
  if (p <= 0.001) return '';
  const m = draw(it);
  if (p >= 1) return m;
  return m.replace(/<(rect|ellipse) /g, `<$1 pathLength="1" stroke-dasharray="${n(p)} 2" `).replace(/fill="(?!none)[^"]*"/g, 'fill="none"');
}

/** A text mark typed up to progress p (whole graphemes). */
export function typed(it, p, lang) {
  const g = [...new Intl.Segmenter(lang, { granularity: 'grapheme' }).segment(it.text)].map((s) => s.segment);
  const k = Math.round(g.length * clamp(p));
  return k ? draw({ ...it, text: g.slice(0, k).join('') }) : '';
}

/** A highlight box that sweeps from its start edge. */
export const swept = (it, p, rtl = false) => (p <= 0.001 ? '' : draw({ ...it, width: it.width * clamp(p), x: rtl ? it.x + it.width * (1 - clamp(p)) : it.x }));

/** A pen stroke drawn up to progress p. */
export function stroke(it, p) {
  const k = Math.max(2, Math.round(it.pts.length * clamp(p)));
  return p <= 0.001 ? '' : draw({ ...it, pts: it.pts.slice(0, k) });
}

/** An SVG layer over the whole of `root`, in its pixels. */
export function inkLayer(root, w, h_) {
  const svg = h('div', 'ink-layer', `<svg viewBox="0 0 ${w} ${h_}" width="${w}" height="${h_}" overflow="visible"></svg>`);
  root.append(svg);
  const el = svg.firstChild;
  let now = null;
  return { el: svg, set(markup) { if (markup !== now) { now = markup; el.innerHTML = markup; } } };
}
