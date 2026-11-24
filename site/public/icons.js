// The app's own icons (app/src/ui/icons.tsx, platformIcons.tsx, toolGlyphs.ts, record/StudioIcons.tsx) as one SVG sprite.
const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const rrect = (x, y, w, h, r) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const cells = (spec) => spec.map(([c, r, o]) => ({ d: `M${3.2 + c * 4.4} ${3.2 + r * 4.4}h4.4v4.4h-4.4z`, opacity: o }));
const BUCKET = 'M3.6 11.2l7-7c.4-.4 1-.4 1.4 0l6.4 6.4c.4.4.4 1 0 1.4l-7 7c-.4.4-1 .4-1.4 0l-6.4-6.4c-.4-.4-.4-1 0-1.4z';
const HANDLE = 'M7.2 7.6C5.6 5 6.6 2.6 8.8 2.9c1.6.2 3.2 1.8 4.4 3.6';
const DROP = 'M19.8 14.4c1.3 1.7 2 2.9 2 3.8a2 2 0 0 1-4 0c0-.9.7-2.1 2-3.8z';

/** Tool glyphs: filled parts, or stroked ones with their width. */
export const GLYPHS = {
  arrow: [{ d: 'M3.1 20.9c-.2-.2-.3-.5-.2-.8l1.6-8.1c.1-.6.9-.8 1.3-.4l2.4 2.4C11.6 10.9 15.4 6.9 19.7 3.3c.4-.3.9-.3 1.2.1.3.3.3.8 0 1.1-3.6 4.3-7.6 8.1-10.7 11.5l2.4 2.4c.4.4.2 1.2-.4 1.3l-8.1 1.6c-.4.1-.8 0-1-.4z' }],
  text: [{ d: 'M7.4 8.9c1-.95 2.35-1.45 3.85-1.45 2.75 0 4.45 1.5 4.45 4.15v7.6', stroke: 3 }, { d: circle(11.2, 15.3, 3.6), stroke: 3 }],
  marker: [{ d: circle(12, 12, 8.6), stroke: 2.4 }, { d: 'M10.2 9.6l2.3-1.4v8.1', stroke: 2.6 }],
  crop: [{ d: 'M7 3.2v12.6c0 .6.5 1.1 1.1 1.1h12.7', stroke: 2.7 }, { d: 'M3.2 7h12.7c.6 0 1.1.5 1.1 1.1v12.7', stroke: 2.7 }],
  roundRect: [{ d: rrect(3.8, 5.8, 16.4, 12.4, 4.4), stroke: 2.6 }],
  rect: [{ d: rrect(3.8, 5.8, 16.4, 12.4, 0.6), stroke: 2.6 }],
  ellipse: [{ d: 'M3.6 12a8.4 6.3 0 1 0 16.8 0a8.4 6.3 0 1 0 -16.8 0', stroke: 2.6 }],
  line: [{ d: 'M5 19L19 5', stroke: 2.6 }],
  highlightBox: [{ d: rrect(3.6, 5.6, 16.8, 12.8, 2), opacity: 0.45 }, { d: rrect(3.6, 5.6, 16.8, 12.8, 2), stroke: 1.8 }],
  pen: [
    { d: 'M15.9 3.6c.5-.5 1.3-.5 1.8 0l2.7 2.7c.5.5.5 1.3 0 1.8L10.1 18.4l-4.5-4.5z' },
    { d: 'M4.7 15.1l4.2 4.2-4.9 1.3c-.4.1-.7-.2-.6-.6z', opacity: 0.7 },
  ],
  highlighter: [
    { d: 'M3 20.2h10.5', stroke: 3.4, opacity: 0.45 },
    { d: 'M14.6 3.3c.4-.4 1-.4 1.4 0l4.7 4.7c.4.4.4 1 0 1.4l-7.4 7.4-6.1-6.1z' },
    { d: 'M6.4 11.5l6.1 6.1-1.7 1.7H6.1l-1.6-1.6v-4.5z', opacity: 0.7 },
  ],
  pixelate: cells([[0, 0, 0.85], [2, 0, 0.55], [1, 1, 0.55], [2, 1, 1], [3, 1, 0.4], [1, 2, 1], [2, 2, 0.45], [0, 3, 0.7], [1, 3, 0.4], [3, 3, 0.9]]),
  round: cells([[1, 0, 0.6], [2, 0, 0.9], [0, 1, 0.5], [1, 1, 1], [2, 1, 0.55], [3, 1, 0.8], [0, 2, 0.85], [1, 2, 0.45], [2, 2, 1], [3, 2, 0.5], [1, 3, 0.75], [2, 3, 0.45]]),
  erase: [3, 7.5, 12, 16.5].map((x, k) => ({ d: `M${x} 6.5h4.5v11h-4.5z`, opacity: [0.25, 0.5, 0.75, 1][k] })),
  eraseRound: [{ d: circle(12, 12, 9), opacity: 0.3 }, { d: circle(12, 12, 6.2), opacity: 0.45 }, { d: circle(12, 12, 3.4), opacity: 0.9 }],
  outline: [{ d: BUCKET, stroke: 2 }, { d: HANDLE, stroke: 1.8 }, { d: DROP, stroke: 1.4 }],
  filled: [{ d: BUCKET }, { d: HANDLE, stroke: 1.8 }, { d: DROP }],
  weight: [{ d: 'M5 6.5h14', stroke: 1.2 }, { d: 'M5 12h14', stroke: 2.4 }, { d: 'M5 18h14', stroke: 4 }],
  check: [{ d: 'M5 12.5l4.5 4.5L19 7.5', stroke: 3.4 }],
  cross: [{ d: 'M6.5 6.5l11 11M17.5 6.5l-11 11', stroke: 3.4 }],
  heart: [{ d: 'M12 20.5c-1-.8-8.5-5.6-8.5-11 0-2.8 2.1-4.8 4.6-4.8 1.7 0 3 .9 3.9 2.3.9-1.4 2.2-2.3 3.9-2.3 2.5 0 4.6 2 4.6 4.8 0 5.4-7.5 10.2-8.5 11z' }],
  exclamation: [{ d: 'M12 4.5v9', stroke: 3.4 }, { d: 'M10.3 19a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0' }],
  info: [{ d: 'M12 10.5v9', stroke: 3.4 }, { d: 'M10.3 5.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0' }],
  flag: [{ d: 'M7 21V3.5', stroke: 2.6 }, { d: 'M8 3.5l11 4.6L8 12.7z' }],
  lock: [{ d: 'M5.5 11h13v9.5h-13z' }, { d: 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3', stroke: 2.6 }],
  pause: [{ d: 'M6.5 5h3.6v14H6.5zM13.9 5h3.6v14h-3.6z' }],
};

/** A glyph's parts painted with `color`. */
export const glyphMarkup = (g, color) => g.map((p) => (p.stroke
  ? `<path d="${p.d}" fill="none" stroke="${color}" stroke-width="${p.stroke}" stroke-linecap="round" stroke-linejoin="round"${p.opacity ? ` stroke-opacity="${p.opacity}"` : ''}/>`
  : `<path d="${p.d}" fill="${color}" stroke="none"${p.opacity ? ` fill-opacity="${p.opacity}"` : ''}/>`)).join('');

// Line icons, 24 x 24, stroke 1.8.
const LINE = {
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>',
  capture: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><circle cx="12" cy="12" r="3.2"/>',
  window: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 9h17"/><circle cx="6.5" cy="7" r=".4" fill="currentColor"/>',
  screen: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8 20h8M12 16.5V20"/>',
  share: '<path d="M12 15V4"/><path d="M7.5 8.5L12 4l4.5 4.5"/><path d="M5 13v6h14v-6"/>',
  sticker: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14c1 1.5 2.1 2.2 3.5 2.2s2.5-.7 3.5-2.2"/><circle cx="9" cy="9.7" r=".7" fill="currentColor"/><circle cx="15" cy="9.7" r=".7" fill="currentColor"/>',
  inspector: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.2"/><circle cx="12" cy="7.9" r=".6" fill="currentColor"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4.5v4h4"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  hide: '<path d="M2.5 12S6 6 12 6c1.4 0 2.7.3 3.8.9M21.5 12S18 18 12 18c-1.4 0-2.7-.3-3.8-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M4 4l16 16"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/>',
  film: '<rect x="3" y="3" width="18" height="11" rx="1.5"/><rect x="3" y="17" width="4.6" height="4" rx=".8"/><rect x="9.7" y="17" width="4.6" height="4" rx=".8"/><rect x="16.4" y="17" width="4.6" height="4" rx=".8"/>',
  keys: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3"/>',
  camera: '<rect x="3" y="6.5" width="12.5" height="11" rx="2.2"/><path d="M15.5 11l5-3v8l-5-3"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  undo: '<path d="M9 6L4.5 10.5 9 15"/><path d="M5 10.5h8.5a5.5 5.5 0 0 1 0 11H11"/>',
  clearall: '<path d="M4 7h16"/><path d="M4 12h10"/><path d="M4 17h6"/><path d="M16 15l5 5M21 15l-5 5"/>',
  loop: '<path d="M17 2.5l3 3-3 3"/><path d="M4 11.5v-1a5 5 0 0 1 5-5h11"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 12.5v1a5 5 0 0 1-5 5H4"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  muted: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  upscale: '<rect x="4" y="9" width="11" height="11" rx="1.5"/><path d="M12 12l8-8"/><path d="M14 4h6v6"/>',
  removebg: '<path d="M12 3.5l7 2.5v5.5c0 4.2-3 7.4-7 9-4-1.6-7-4.8-7-9V6z" stroke-dasharray="2.4 2.4"/><circle cx="12" cy="10" r="2.2"/><path d="M8 16c.8-1.6 2.2-2.4 4-2.4s3.2.8 4 2.4"/>',
  extend: '<rect x="8" y="8" width="8" height="8" rx="1"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>',
  straighten: '<path d="M4 8l15-3 1 11-15 3z"/><path d="M4 8l15-3" stroke-width="2.6"/>',
  redeye: '<path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.8" fill="currentColor"/>',
  rotl: '<path d="M5 9a7.5 7.5 0 1 1-.5 6"/><path d="M4.5 4.5V9H9"/>',
  rotr: '<path d="M19 9a7.5 7.5 0 1 0 .5 6"/><path d="M19.5 4.5V9H15"/>',
  fliph: '<path d="M12 3v18" stroke-dasharray="2.4 2.4"/><path d="M9 7L4 17h5z"/><path d="M15 7l5 10h-5z" fill="currentColor" fill-opacity=".3"/>',
  flipv: '<path d="M3 12h18" stroke-dasharray="2.4 2.4"/><path d="M7 9l10-5v5z"/><path d="M7 15l10 5v-5z" fill="currentColor" fill-opacity=".3"/>',
  angle: '<path d="M3 17h18" stroke-dasharray="2.4 2.4"/><path d="M6.2 13.4l9.6-5.6 2.2 3.8-9.6 5.6z"/><path d="M16 4.5a6 6 0 0 1 3.5 4"/>',
  resize: '<rect x="3.5" y="11" width="9.5" height="9.5" rx="1.2"/><path d="M10 4h10v10" stroke-dasharray="2.4 2.4"/><path d="M13 11l7-7"/><path d="M15.5 4H20v4.5"/>',
  adjust: '<circle cx="12" cy="12" r="4.5"/><path d="M12 7.5a4.5 4.5 0 0 1 0 9z" fill="currentColor"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
};
const SOLID = {
  sparkle: '<path d="M10 2.5l1.9 5.6 5.6 1.9-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9z"/><path d="M18 13l.95 2.55L21.5 16.5l-2.55.95L18 20l-.95-2.55L14.5 16.5l2.55-.95z" opacity=".75"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  hold: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
};

export function mountSprite() {
  const symbol = (id, body, attrs) => `<symbol id="${id}" viewBox="0 0 24 24" ${attrs}>${body}</symbol>`;
  const svg = Object.entries(LINE).map(([id, b]) => symbol(`i-${id}`, b, 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"')).join('')
    + Object.entries(SOLID).map(([id, b]) => symbol(`i-${id}`, b, 'fill="currentColor"')).join('')
    + Object.entries(GLYPHS).map(([id, g]) => symbol(`g-${id}`, glyphMarkup(g, 'currentColor'), '')).join('');
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${svg}</svg>`);
}
export const icon = (id, size = 18) => `<svg width="${size}" height="${size}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
export const glyph = (id, size = 24) => `<svg class="glyph" width="${size}" height="${size}" aria-hidden="true"><use href="#g-${id}"/></svg>`;
export const chevron = '<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The tab under the status bar (app/src/ui/StatusBar.tsx). */
export const tabArt = (format, id) => `<svg class="tab-art" viewBox="0 0 220 56" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
  <defs><linearGradient id="${id}-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--tab-top)"/><stop offset="1" stop-color="var(--tab-bottom)"/></linearGradient>
  <linearGradient id="${id}-page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#ededf0"/></linearGradient></defs>
  <path d="M0 0H220C203 0 196 5 191.5 15.5L185 37C181.5 49 173.5 55 161 55H59C46.5 55 38.5 49 35 37L28.5 15.5C24 5 17 0 0 0Z" fill="url(#${id}-fill)"/>
  <path d="M35.6 39C39.5 50 47 54.6 59 54.6H161C173 54.6 180.5 50 184.4 39" fill="none" stroke="var(--tab-shade)" stroke-width="1.2"/>
  <path d="M30 14C33 20 34 24 35.5 30M190 14C187 20 186 24 184.5 30" fill="none" stroke="rgba(255,255,255,.55)"/>
  <g stroke-linecap="round" stroke-width="2"><path d="M50 22.5H91M61 31.5H91M129 22.5H170M129 31.5H159" stroke="#fff" transform="translate(0 1)"/><path d="M50 22.5H91M61 31.5H91M129 22.5H170M129 31.5H159" stroke="var(--tab-line)"/></g>
  <path d="M98.5 7.5H115.5L123.5 15.5V45.5H98.5Z" fill="url(#${id}-page)" stroke="#bdbdc2"/><path d="M115.5 7.5V15.5H123.5" fill="#e2e2e6" stroke="#bdbdc2" stroke-linejoin="round"/>
  <rect x="95" y="21.5" width="32" height="12" rx="1.5" fill="#e8336f"/><text x="111" y="30.8" text-anchor="middle" font-size="9.5" font-weight="800" fill="#fff" font-family="Menlo, Consolas, monospace" letter-spacing=".3">${format}</text></svg>`;
