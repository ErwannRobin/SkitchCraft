// The marks on the sample dashboard, as in the README's screenshots (scripts/screenshots/manifest.mjs), in the site's
// ink format (site/public/ink.js), picture units 2400 x 1520.
import { DASHBOARD_TEXT } from '/scripts/screenshots/manifest.mjs';
import { drawAll } from '/site/ink.js';
import { PIC, PINK, dashboardSrc } from './appwin.js';

const WHITE = '#fff';

export function dashboardMarks(lang) {
  const [question, ship] = DASHBOARD_TEXT[lang] ?? DASHBOARD_TEXT.en;
  return {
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
export const allMarks = (m) => [m.highlight, m.rect, m.arrow, m.text, ...m.markers, m.stamp, m.emoji];

/** The customers' e-mail addresses (the redact scene hides them). */
export const EMAILS = [590, 698, 806, 914, 1022].map((y) => ({ x: 1874, y, width: 316, height: 34 }));

/** The finished picture: the dashboard with all its marks, as HTML (an image and its ink). */
export function annotatedPicture(lang, cls = 'pic') {
  const m = dashboardMarks(lang);
  return `<div class="${cls}"><img src="${dashboardSrc()}" alt="" draggable="false"><svg viewBox="0 0 ${PIC.w} ${PIC.h}" overflow="visible">${drawAll(allMarks(m))}</svg></div>`;
}
