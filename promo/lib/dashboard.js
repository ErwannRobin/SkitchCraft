// The marks on the sample dashboard, as in the README's screenshots (scripts/screenshots/manifest.mjs), in the site's
// ink format (site/public/ink.js), picture units 2400 x 1520.
import { DASHBOARD_TEXT } from '/scripts/screenshots/manifest.mjs';
import { draw, drawAll, measure } from '/site/ink.js';
import { graphemes } from '../plan.js';
import { PIC, PINK, dashboardSrc } from './appwin.js';

const WHITE = '#fff';

/**
 * The marks on the dashboard. `typed`: the typing demo's text (typedText()), which stays on the picture in every scene
 * after the demo.
 */
export function dashboardMarks(lang, typed = null) {
  const [question, ship] = DASHBOARD_TEXT[lang] ?? DASHBOARD_TEXT.en;
  return {
    typed: typed ? typed.marks(Infinity) : [],
    highlight: { kind: 'highlight', x: 512, y: 330, width: 118, height: 40, color: '#ffcc00' },
    rect: { kind: 'rect', x: 1418, y: 176, width: 456, height: 234, w: 10, color: PINK, outline: WHITE, r: 22 },
    text: { kind: 'text', x: 1010, y: 560, size: 58, text: question, color: PINK, outline: WHITE },
    arrow: bent(ARROW, 1),
    // the steps to a report: open Reports, then New report, then Export
    markers: [[262, 517], [2140, 52], [1978, 52]].map(([x, y]) => ({ kind: 'marker', x, y, r: 30, color: PINK, outline: WHITE })),
    stamp: { kind: 'stamp', x: 860, y: 214, r: 34, symbol: 'check', color: '#34c759', label: ship, rotation: -6, outline: WHITE },
    emoji: { kind: 'emoji', x: 1230, y: 860, size: 96, ch: '🎉', outline: WHITE },
  };
}

/** The arrow from the question to the card: drawn straight, then bent a little (the app's curve handle). */
export const ARROW = { kind: 'arrow', a: { x: 1560, y: 548 }, b: { x: 1660, y: 425 }, w: 16, color: PINK, outline: WHITE };
const BEND = 24;
/** The arrow bent by `k` (0: straight, 1: the final slight curve). */
export function bent(arrow, k) {
  const mid = bendHandle(arrow, k);
  return k <= 0.001 ? { ...arrow, via: undefined } : { ...arrow, via: mid };
}
/** Where the curve handle is: the middle of the arrow, pushed sideways by the bend. */
export function bendHandle({ a, b }, k) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  return { x: (a.x + b.x) / 2 + (-dy / len) * BEND * k, y: (a.y + b.y) / 2 + (dx / len) * BEND * k };
}

/** All the marks, in drawing order (drawAll numbers the step markers in this order). */
export const allMarks = (m) => [m.highlight, ...m.typed, m.rect, m.arrow, m.text, ...m.markers, m.stamp, m.emoji];

/** The customers' e-mail addresses (the redact scene hides them). */
export const EMAILS = [590, 698, 806, 914, 1022].map((y) => ({ x: 1874, y, width: 316, height: 34 }));

/** The finished picture: the dashboard with all its marks, as HTML (an image and its ink). */
export function annotatedPicture(lang, cls = 'pic', typed = null) {
  const m = dashboardMarks(lang, typed);
  return `<div class="${cls}"><img src="${dashboardSrc()}" alt="" draggable="false"><svg viewBox="0 0 ${PIC.w} ${PIC.h}" overflow="visible">${drawAll(allMarks(m))}</svg></div>`;
}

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

/**
 * The typing demo's text as a text mark of the app, laid out once for the whole video: up to 3 lines, each centered, at
 * the bottom of the picture (under the chart and the customers, clear of the other marks). `mode`: the frame's shape (narrower lines in the tall frames, so they stay readable).
 * Returns its lines (graphemes), box, `lineX(s)`: where a line (or the part of it typed so far) starts, and `marks(n)`:
 * the text marks once `n` letters are typed (a space between two lines counts as one).
 */
export function typedText(text, lang, mode = 'land') {
  // its own direction (it is not translated): right to left when its first letter is Hebrew or Arabic
  const rtl = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(text);
  const width = { land: 1870, square: 1800, tall: 1750, port: 1700 }[mode] ?? 1870;
  let size = 110, lines = wrap(text, size, width, lang);
  while ((lines.length > 3 || lines.some((l) => measure(l, size) > width)) && size > 44) { size *= 0.92; lines = wrap(text, size, width, lang); }
  const lineH = size * 1.3, bottom = 1460, top = bottom - lines.length * lineH;
  const left = PIC.w / 2 - width / 2, right = PIC.w / 2 + width / 2;
  const rows = lines.map((l) => graphemes(l, lang));
  /** The text of each line once `n` letters are typed. */
  const shown = (n) => rows.map((r, i) => { const before = rows.slice(0, i).reduce((s, x) => s + x.length + 1, 0); return r.slice(0, Math.max(0, n - before)).join(''); });
  const x = (s) => PIC.w / 2 - measure(s, size) / 2;
  return {
    rtl, size, lineH, top, left, right, rows, shown, lineX: x,
    count: rows.reduce((n, r) => n + r.length, 0) + rows.length - 1,
    center: [PIC.w / 2, top + (lines.length * lineH) / 2],
    marks: (n) => shown(n).flatMap((s, i) => (s ? [{ kind: 'text', x: x(s), y: top + i * lineH, size, text: s, color: PINK, outline: WHITE }] : [])),
  };
}

/** The typing demo's text, drawn (SVG markup), or nothing. */
export const drawTyped = (typed) => (typed ? typed.marks(Infinity).map((it) => draw(it)).join('') : '');

/**
 * The plain dashboard as an <img>, or, with the typing demo's text, as an SVG of the picture and the text (`fit`:
 * its preserveAspectRatio, e.g. 'xMidYMid slice' to fill a box like object-fit: cover).
 */
export function dashboardImage(typed, { src = dashboardSrc(), fit = 'xMidYMid meet', style = '' } = {}) {
  if (!typed) return `<img src="${src}" alt="" draggable="false">`;
  return `<svg viewBox="0 0 ${PIC.w} ${PIC.h}" preserveAspectRatio="${fit}" overflow="hidden"${style ? ` style="${style}"` : ''}><image href="${src}" width="${PIC.w}" height="${PIC.h}"/>${drawTyped(typed)}</svg>`;
}
