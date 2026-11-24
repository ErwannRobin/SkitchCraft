// The app's window, built from the same markup as the real one (TopBar, ToolPalette, StageBand, StatusBar): shared by
// the demo, the PDF page and the recording playback.
import { chevron, glyph, icon, tabArt } from './icons.js';
import { PALETTE } from './ink.js';

const lights = '<span class="lights" aria-hidden="true"><i></i><i></i><i></i></span>';
const btn = (cls, label, body, attrs = '') => `<button type="button" class="${cls}" aria-label="${label}" title="${label}" ${attrs}>${body}</button>`;

export function topbar({ name, live = false }) {
  const off = live ? '' : ' tabindex="-1"';
  return `<header class="topbar traffic-inset" ${live ? 'role="toolbar" aria-label="Main toolbar"' : ''}>${lights}
    <div class="top-left"><span class="doc-name">${icon('doc', 16)}<span class="doc-title">${name}</span>${chevron}</span></div>
    <div class="top-center">
      <div class="top-wrap"><div class="split capture-split"><button type="button" class="split-main" data-do="capture"${off}>${icon('capture', 24)}<span class="lbl">Capture</span></button>
        <button type="button" class="split-arrow" data-do="capture-menu" aria-label="More capture options" aria-haspopup="menu" aria-expanded="false"${off}>${chevron}</button></div></div>
      <div class="split share-split"><button type="button" class="split-main" data-do="share"${off}>${icon('share')}<span class="lbl">Share</span></button></div>
    </div>
    <div class="top-right">
      <span class="adv-only">${btn('icon-btn', 'Inspector', icon('inspector'), `data-panel="info" aria-pressed="false"${off}`)}${btn('icon-btn', 'Action history', icon('history'), `data-panel="history" aria-pressed="false"${off}`)}${btn('icon-btn bell-btn', 'Notifications', icon('bell'), `data-panel="bell" aria-pressed="false"${off}`)}</span>
      ${btn('icon-btn', 'Stickers panel', icon('sticker'), `data-panel="stickers" aria-pressed="false"${off}`)}
    </div></header>`;
}

export const captureMenu = `<div class="pop start" role="menu" aria-label="Capture">
  <button type="button" role="menuitem" class="pop-item" data-do="still">${icon('capture')}Region…<kbd>⇧⌘2</kbd></button>
  <button type="button" role="menuitem" class="pop-item" data-do="still">${icon('window')}Window…</button>
  <button type="button" role="menuitem" class="pop-item" data-do="still">${icon('screen')}Screen<kbd>⇧⌘1</kbd></button>
  <hr class="menu-sep">
  <button type="button" role="menuitem" class="pop-item" data-do="record">${icon('capture')}Record region…</button>
  <button type="button" role="menuitem" class="pop-item" data-do="record">${icon('window')}Record a window…</button>
  <button type="button" role="menuitem" class="pop-item" data-do="record">${icon('screen')}Record screen</button></div>`;

export const TOOLS = [
  { id: 'arrow', label: 'Arrow', key: 'A' }, { id: 'text', label: 'Text', key: 'T' },
  { id: 'shape', label: 'Shape', key: 'R', variants: [['roundRect', 'Rounded rectangle'], ['rect', 'Rectangle'], ['line', 'Line'], ['ellipse', 'Ellipse'], ['highlightBox', 'Highlight box']] },
  { id: 'pen', label: 'Pen', key: 'P', variants: [['pen', 'Pen'], ['highlighter', 'Highlighter']] },
  { id: 'redact', label: 'Redact', key: 'B', variants: [['pixelate', 'Obscure: rectangle'], ['round', 'Obscure: round'], ['erase', 'Remove: rectangle'], ['eraseRound', 'Remove: round']] },
  { id: 'crop', label: 'Crop', key: 'C' },
];
export const toolGlyph = (id, st) => (id === 'shape' ? st.shape : id === 'pen' ? st.pen : id === 'redact' ? st.redact : id);

export function palette(st, { tool = null, live = false, disabled = [] } = {}) {
  const off = live ? '' : ' tabindex="-1"';
  const well = (id, label, body, dis) => `<div class="tool-wrap" data-wrap="${id}"><button type="button" class="tool${dis ? '' : ' has-variants'}${id === 'border' ? ' ring-well' : ''}${id === 'size' ? ' size-well' : ''}" data-well="${id}" aria-label="${label}" title="${label}" aria-haspopup="menu" aria-expanded="false"${dis ? ' disabled' : ''}${off}>${body}</button></div>`;
  const sized = tool && tool !== 'redact' && tool !== 'crop';
  const dark = st.color === '#1c1c1e';
  return `<nav class="palette" aria-label="Annotation tools" style="--ink:${st.color}"${dark ? ' data-ink="dark"' : ''}><div class="tools">${TOOLS.map((t) => `<div class="tool-wrap" data-wrap="${t.id}"><button type="button" class="tool${t.variants ? ' has-variants' : ''}" data-tool="${t.id}" aria-pressed="${t.id === tool}" aria-label="${t.label}" title="${t.label} (${t.key})"${disabled.includes(t.id) ? ' disabled' : ''}${off}>${glyph(toolGlyph(t.id, st), 26)}</button></div>`).join('')}</div>
    <hr class="divider">
    ${well('color', `Colour: ${PALETTE.find((p) => p[1] === st.color)?.[0] ?? st.color}`, `<span class="swatch" style="background:${st.color}"></span>`)}
    ${well('border', 'Border', st.outline === 'none' ? '<span class="swatch swatch-none"></span>' : `<span class="swatch ring-swatch" style="border-color:${st.outline}"></span>`)}
    ${well('size', sized ? 'Size' : 'Size: not for this tool', glyph('weight', 26), !sized)}</nav>`;
}

const CMDS = [
  ['upscale', 'Upscale', 'Upscale 2× or 4×, on your computer.', true],
  ['removebg', 'Remove background', 'Remove the background in one click, on macOS. Nothing is uploaded.'],
  ['extend', 'Extend canvas…', 'Add room around the picture.'],
  ['straighten', 'Straighten', 'Straighten a photographed document.'],
  ['redeye', 'Fix red eyes', 'Fix red eyes.'],
  null,
  ['rotl', 'Rotate image left', 'Rotate the picture left.'], ['rotr', 'Rotate image right', 'Rotate the picture right.'],
  ['fliph', 'Flip horizontal', 'Flip the picture.'], ['flipv', 'Flip vertical', 'Flip the picture.'],
  ['angle', 'Rotate by angle…', 'Turn the picture to any angle.'], ['resize', 'Resize…', 'Resize the picture.'],
  ['adjust', 'Adjust colours…', 'Brightness, contrast, saturation, exposure and temperature.'],
];
export const HIDE_CLEAR = `<button type="button" class="ctx-btn" data-do="hide" aria-pressed="false">${icon('hide')}<span class="lbl">Hide annotations</span></button><button type="button" class="ctx-btn" data-do="clear">${icon('trash')}<span class="lbl">Clear annotations</span></button>`;

/** The band above the picture: the Advanced switch, with the picture commands when it is on. */
export function band(advanced, { options = '', live = true } = {}) {
  const off = live ? '' : ' tabindex="-1"';
  const cmds = CMDS.map((c) => (c ? `<button type="button" class="cmd-btn" data-tip="${c[2]}" aria-label="${c[1]}" title="${c[1]}"${off}>${icon(c[0])}${c[3] ? chevron : ''}</button>` : '<span class="top-sep" aria-hidden="true"></span>')).join('');
  return `<div class="stage-band${advanced ? ' on' : ''}">${advanced ? `<div class="advbar-cmds" role="toolbar" aria-label="Advanced image tools">${cmds}</div>` : options ? `<div class="ctx-band"><div class="ctxbar">${options}</div></div>` : ''}
    <span class="band-end"><button type="button" class="adv-switch${advanced ? ' on' : ''}" role="switch" aria-checked="${advanced}" data-do="advanced"${off}>${icon('sparkle', 16)}<span>Advanced</span><span class="adv-knob" aria-hidden="true"></span></button></span></div>`;
}

export function statusbar({ name, dims, pct = '', format = 'PNG', id, page = '', live = false }) {
  const off = live ? '' : ' tabindex="-1"';
  return `<footer class="statusbar"><div class="sb-left"><span class="sb-btn" data-pct>${pct} ${chevron}</span><span class="sb-name">${name}</span></div>
    <button type="button" class="drag-tab" data-do="tab" draggable="${live}" aria-label="Drag the picture out as ${format}, or click to save it" title="Drag into another app (${format}), or click to export"${off}>${tabArt(format, id)}</button>
    <div class="sb-right"><span class="sb-crop" data-crop hidden></span>${page}<span class="sb-dims">${dims}</span>${btn('sb-icon', 'Filmstrip', icon('film', 16), `data-do="film"${off}`)}${btn('sb-icon', 'Keyboard shortcuts', icon('keys', 16), `data-do="keys"${off}`)}</div></footer>`;
}

/** Closes the open popovers of a window when a press lands outside them. */
export function closeOnOutside(root, close) {
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.pop, [aria-haspopup]') || !root.contains(e.target)) close(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}
