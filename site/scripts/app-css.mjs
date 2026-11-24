// Writes public/app-ui.css: the app's own styles for the parts of the interface the page shows, with every selector
// scoped to `.sc`, so the demos look like the app and follow its light and dark themes. Run it after the app's look
// changes: `npm run app-css`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const SOURCES = ['styles.css', 'inspector/inspector.css', 'session/session.css', 'record/record.css', 'media/media.css'];

// A rule is kept when every class it names starts with one of these.
const KEEP = [
  'topbar', 'traffic-inset', 'top-', 'adv-', 'doc-', 'split', 'capture-split', 'share-split', 'cmd-btn', 'icon-btn', 'small',
  'pop', 'pop-', 'side', 'start', 'end', 'up', 'flyout', 'swatch', 'gap-before', 'icon-item', 'size-item', 'menu-sep',
  'workspace', 'palette', 'tools', 'tool', 'tool-wrap', 'has-variants', 'glyph', 'ring-', 'size-well', 'divider', 'size-dot',
  'stage', 'stage-', 'ctx-band', 'ctx-dock', 'ctxbar', 'ctx-btn', 'advbar-cmds', 'band-end', 'tool-keys', 'canvas-wrap',
  'panel', 'search', 'sticker', 'emoji-char', 'cat-', 'stamp-', 'step-', 'insp', 'side-', 'hist-', 'current', 'undone', 'open',
  'statusbar', 'sb-', 'drag-tab', 'tab-art', 'on', 'pdf-find', 'text-input',
  'sheet', 'dlg', 'dlg-', 'fmt-', 'rec-card', 'link-btn', 'export-', 'send-', 'share', 'sum-', 'primary', 'copy',
  'rec-', 'record-dot', 'off', 'ready', 'cam-', 'live-frame', 'media-controls', 'mc-', 'video-transport',
];
// Not needed here, or they would fight with the page.
const DROP = /palette-(box|search|list|item|group|title|why|empty|slot|off)|rec-(window|region|screen)|panel-tabs \[role|overlay|html|\.sheet-(body|row)|\.sheet (dl|kbd|h3)|px-bar|tool-badge/;

function rules(css) {
  const out = [];
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let i = 0; i < css.length;) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    let depth = 1, j = open + 1;
    for (; depth && j < css.length; j++) depth += css[j] === '{' ? 1 : css[j] === '}' ? -1 : 0;
    out.push([css.slice(i, open).trim(), css.slice(open + 1, j - 1).trim().replace(/\s+/g, ' ')]);
    i = j;
  }
  return out;
}

/** Splits a selector list on its top-level commas. */
function selectors(list) {
  const out = []; let depth = 0, from = 0;
  [...list].forEach((c, k) => { if (c === '(') depth++; else if (c === ')') depth--; else if (c === ',' && !depth) { out.push(list.slice(from, k).trim()); from = k + 1; } });
  return [...out, list.slice(from).trim()].map((s) => s.replace(/\s+/g, ' '));
}
const wanted = (sel) => {
  const classes = [...sel.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]);
  if (!classes.length || DROP.test(sel)) return false;
  return classes.every((c) => KEEP.some((k) => c === k || ((k.endsWith('-') || k.length > 3) && c.startsWith(k))));
};

const light = [], dark = [], kept = [], frames = [];
for (const src of SOURCES) {
  for (const [sel, body] of rules(readFileSync(path(`../../app/src/${src}`), 'utf8'))) {
    if (sel === ':root') light.push(body);
    else if (sel === ':root[data-theme="dark"]') dark.push(body);
    else if (/^@keyframes (pop-in|flyout-in|adv-in|record-pulse)/.test(sel)) frames.push(`${sel} { ${body} }`);
    else if (!sel.startsWith('@')) {
      const mine = selectors(sel).filter(wanted);
      if (mine.length) kept.push(`${mine.map((s) => `.sc ${s}`).join(', ')} { ${body} }`);
    }
  }
}

const tokens = (list) => list.join(' ').replace(/\s*;\s*/g, '; ').trim();
writeFileSync(path('../public/app-ui.css'), `/* Generated from app/src by scripts/app-css.mjs (npm run app-css). Do not edit by hand. */
.sc { ${tokens(light)} }
:root[data-theme="dark"] .sc { ${tokens(dark)} }
.sc { font: 13px/1.4 var(--font); color: var(--text); -webkit-user-select: none; user-select: none; -webkit-font-smoothing: antialiased; }
.sc *, .sc *::before, .sc *::after { box-sizing: border-box; }
.sc button { font: inherit; color: inherit; background: none; border: 0; border-radius: var(--radius-s); padding: 0; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: background var(--dur) var(--ease), color var(--dur) var(--ease); }
.sc button:hover:not(:disabled) { background: var(--hover); }
.sc button:active:not(:disabled) { background: var(--pressed); }
.sc button:disabled { opacity: .38; cursor: default; }
.sc button[aria-pressed="true"]:not(.tool) { background: var(--pressed); }
.sc :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.sc input { font: inherit; color: inherit; }
.sc h2, .sc h3 { margin: 0; font-weight: 600; }
.sc kbd { font: 11px var(--font); color: var(--muted); margin-left: auto; padding-left: 18px; white-space: nowrap; background: none; border: 0; box-shadow: none; min-width: 0; }
${frames.join('\n')}
${kept.join('\n')}
`);
console.log(`public/app-ui.css: ${kept.length} rules`);
