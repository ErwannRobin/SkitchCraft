// The app demo's scenes: what the pointer does in the real app, as data. Each step lasts a fixed time (plan.js), so
// the timeline is known before anything is drawn; its targets are looked for in the page when it starts.
//
// Steps:
//   { move: target }                      the pointer goes there (`go`: seconds)
//   { click: target | null }              goes there, then clicks (`double`, `mods` such as 'Shift', `after`)
//   { drag: [target, target, …] }         presses on the first, follows the others, releases (`span`: seconds)
//   { key: 'Mod+K' }                      a key (Mod is ⌘ on the Mac, Ctrl on Windows)
//   { type: 'text' }                      letters at a human rhythm
//   { wait: seconds }
//   { run: 'js' }                         runs in the page, off the timeline (`len`: seconds it takes)
//   any step: `zoom` ([times, target]: with the camera on, it goes that much closer to the target, by default the
//   step's own; it comes back by itself for a target it does not show, and at the next scene), `show` (the pointer on or off), `cursor` (force a shape), `cue` ([effect, at, gain]: a sound),
//   `until` (a selector: the page's clock moves off camera at the step's end until it is on the page)
//   `check` (JS that must be true in the page at the step's end, a moment later at most: the step did its work)
//   `adds` (how many annotations the step must have added to the picture by its end)
//   `type` steps: `into` (the field the letters go to: focused if needed, an error if it is not there)
// Targets: a CSS selector, or { sel, text, exact, nth, fx, fy, dx, dy } (text: in its label, title or text), or
// { pic: [x, y] } (pixels of the picture on screen), or { at: [fx, fy] } (a fraction of the window).
import { DASHBOARD_TEXT } from '../../scripts/screenshots/manifest.mjs';
import { LENGTHS } from './plan.js';

const tool = (label) => ({ sel: 'button.tool', text: label });
/** A `check`: at least `n` elements of a selector are on the page. */
const count = (sel, n = 1) => `document.querySelectorAll(${JSON.stringify(sel)}).length >= ${n}`;
const pic = (x, y) => ({ pic: [x, y] });

/**
 * The scenes, for a language. `ui`: the app's own translation of an English text, to find a control by its label or
 * type what the app knows (the app's strings, not the promo's: not `t`). Picture coordinates are the sample's pixels
 * (Dashboard.png is 2400 × 1520).
 */
export function scenes({ lang = 'en', theme = 'light', ui = (s) => s } = {}) {
  const [callout] = DASHBOARD_TEXT[lang] ?? DASHBOARD_TEXT.en;
  return {
    // the welcome screen: the dashboard opens from the recent files, in a blink
    open: {
      needs: 'welcome', leaves: 'dashboard',
      steps: [
        { move: { at: [0.72, 0.8] }, go: 0, show: true },
        { wait: 0.3 },
        { click: { sel: 'button', text: 'Dashboard.png', exact: true } },
        { wait: 0.8 },
      ],
    },
    // an arrow to the conversion card (the arrow is the tool the app starts with), and a question
    annotate: {
      needs: 'dashboard',
      steps: [
        { move: tool(ui('Arrow')), go: 0.5 },
        { wait: 0.15 },
        { drag: [pic(1500, 590), pic(1650, 432)], span: 0.55, adds: 1 },
        { click: tool(ui('Text')) },
        { click: pic(780, 610), zoom: [1.45, pic(1150, 520)] },
        { type: callout },
        { key: 'Enter', adds: 1 },
        { move: pic(1250, 1000), go: 0.45 },
      ],
    },
    // a box round the card, and steps 1, 2, 3
    steps: {
      needs: 'dashboard',
      steps: [
        { click: tool(ui('Shape')) },
        { drag: [pic(1400, 160), pic(1892, 426)], span: 0.7, adds: 1 },
        { key: 'n', len: 0.3 },
        { click: pic(500, 205), adds: 1 },
        { click: pic(960, 205), adds: 1 },
        { click: pic(2030, 205), adds: 1 },
        { key: 'Escape' },
      ],
    },
    // the style follows the selection: the box turns blue
    restyle: {
      needs: 'dashboard',
      steps: [
        { key: 'v', len: 0.2 },
        { click: pic(1400, 300) },
        { click: tool(ui('Colour')) },
        { click: { sel: '[role=menuitemradio]', text: ui('Blue') } },
        { wait: 0.3 },
        { click: { sel: '.ctx-icon', text: ui('Ellipse') } },
        { wait: 0.4 },
        { key: 'Mod+z', len: 0.5 },
        { key: 'Escape', len: 0.25 },
      ],
    },
    // the stickers panel: a stamp, then a sticker found by its name
    stamps: {
      needs: 'dashboard',
      steps: [
        { click: { sel: 'button.icon-btn', text: ui('Toggle stickers panel') }, unless: '.stamp-btn' },
        { wait: 0.3 },
        { click: { sel: '.stamp-btn', nth: 0 } },
        { click: pic(1080, 1230), adds: 1 },
        { click: { sel: 'input', text: ui('Search emoji') } },
        { type: 'party', zoom: [1.35] },
        { click: { sel: 'button.sticker', text: ':tada:' } },
        { click: pic(1240, 880), adds: 1 },
        { key: 'Escape', len: 0.25 },
        // the panel closed again: it would stay open in the scenes after (the app remembers it)
        { click: { sel: 'button.icon-btn', text: ui('Toggle stickers panel') } },
      ],
    },
    // e-mail addresses pixelated, in one drag each
    redact: {
      needs: 'dashboard',
      steps: [
        { click: tool(ui('Redact')) },
        // not the first address: the callout's text reaches over it in some languages (a press on it would move it)
        { drag: [pic(2204, 694), pic(1876, 736)], span: 0.45, zoom: [1.6, pic(1900, 700)], adds: 1 },
        { drag: [pic(2204, 800), pic(1876, 842)], span: 0.45, go: 0.45, adds: 1 },
        { key: 'Escape', len: 0.25 },
        { move: pic(1500, 1000), go: 0.4 },
      ],
    },
    // the history: back to an early step, then forward again
    history: {
      needs: 'dashboard',
      steps: [
        { key: 'Mod+k', len: 0.4 },
        { type: ui('Action History') }, // whole: a few letters can find another command first in some languages
        { key: 'Enter', len: 0.6 },
        { click: { sel: '.history-panel .hist-go', nth: -2 } },
        { wait: 0.5 },
        { click: { sel: '.history-panel .hist-go', nth: 0 } },
        { wait: 0.3 },
        { click: { sel: 'button.icon-btn', text: ui('Hide side panel') } },
      ],
    },
    // the command palette runs Upscale 2×; the shortcut sheet
    keyboard: {
      needs: 'dashboard',
      steps: [
        { key: 'Mod+k', len: 0.5 },
        { type: ui('Upscale 2×'), rate: 20, zoom: [1.3, 'input:focus'] },
        { wait: 0.3 },
        { key: 'Enter', len: 1.1, zoom: [1], check: `document.querySelector('.sb-dims').textContent.includes('4800')` },
        { key: 'Mod+/', len: 1.4 },
        { key: 'Escape', len: 0.3 },
      ],
    },
    // copy, then the two sheets: Share with its places, Save As with every format
    share: {
      needs: 'dashboard',
      steps: [
        { key: 'Mod+c', len: 0.9 },
        { click: { sel: 'button.split-main', text: ui('Share') } },
        { move: { sel: '.dlg-share .send-tile', nth: 1 }, zoom: [1.3, '.dlg-share'], until: '.dlg-share' },
        { wait: 0.5 },
        { key: 'Escape', len: 0.3 },
        { key: 'Shift+Mod+s', len: 0.6 },
        { click: { sel: '.dlg-export .link-btn', text: ui('More formats…') }, zoom: [1.25, '.dlg-export'] },
        { wait: 0.8 },
        { key: 'Escape', len: 0.3, zoom: [1] },
      ],
    },
    // a landscape from the filmstrip: crop it, then its colours (the advanced tools)
    edit: {
      needs: 'dashboard', leaves: 'landscape',
      steps: [
        { click: { sel: '.sb-icon', nth: 0 }, unless: '.filmstrip' },
        { click: { sel: '.thumb', text: 'Lake at noon.png' } },
        { wait: 0.4 },
        { click: { sel: '.sb-icon', nth: 0 } },
        { click: tool(ui('Crop')) },
        { drag: [pic(260, 170), pic(2140, 1230)], span: 0.7 },
        { click: { sel: '.ctx-btn.primary' }, check: count('.sb-crop') },
        { wait: 0.3 },
        { click: { sel: '.adv-switch' }, unless: '.adv-switch.on' },
        { click: { sel: '.cmd-btn', text: ui('Adjust colours…') } },
        { drag: [{ sel: 'input[type=range]', nth: 1, fx: 0.5 }, { sel: 'input[type=range]', nth: 1, fx: 0.78 }], span: 0.6, zoom: [1.35] },
        { drag: [{ sel: 'input[type=range]', nth: 4, fx: 0.5 }, { sel: 'input[type=range]', nth: 4, fx: 0.85 }], span: 0.6, go: 0.4 },
        { wait: 0.3 },
        { click: { sel: 'button', text: ui('Apply'), exact: true } },
      ],
    },
    // the folder as a grid, and the inspector
    folder: {
      needs: 'landscape', leaves: 'grid',
      steps: [
        { key: 'Mod+j', len: 0.9 },
        { click: { sel: '.g-cell', text: 'Northern lights.png' } },
        { key: 'Mod+i', len: 1.4 },
        { key: 'Mod+i', len: 0.3 },
      ],
    },
    // a PDF: find a word, the next hit, the next page
    pdf: {
      needs: ['grid', 'landscape'], leaves: 'pdf',
      steps: [
        { key: 'Mod+j', len: 0.8, unless: '.g-scroll' },
        { click: { sel: '.g-cell', text: 'Proposal.pdf' }, double: true },
        { wait: 0.8, until: '.pdf-text-layer' },
        { key: 'Mod+f', len: 0.4 },
        { type: 'bakery', into: '.pdf-find input' },
        { key: 'Mod+g', len: 0.7 },
        { key: 'Escape', len: 0.3 },
        { key: 'Alt+ArrowDown', len: 0.9 },
      ],
    },
    // the settings: the other theme, another language for a moment
    theme: {
      needs: 'annotated',
      steps: [
        { key: 'Mod+,', len: 0.6 },
        { click: { sel: '.seg-btn', text: ui(theme === 'dark' ? 'Light' : 'Dark') } },
        { wait: 0.5 },
        { move: { sel: 'select.lang' } },
        { run: `(() => { const s = document.querySelector('select.lang'); s.value = ${JSON.stringify(lang === 'ja' ? 'fr' : 'ja')}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`, len: 1.2 },
        { run: `(() => { const s = document.querySelector('select.lang'); s.value = ${JSON.stringify(lang)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`, len: 0.6 },
        { key: 'Escape', len: 0.3 },
        { move: pic(1250, 1150), go: 0.5 },
      ],
    },
  };
}

/** The scenes of each length, in order. */
export const STORYBOARDS = {
  15: 'open annotate redact',
  30: 'open annotate steps redact share',
  45: 'open annotate steps stamps redact keyboard share',
  60: 'open annotate steps restyle stamps redact keyboard share folder pdf',
  90: 'open annotate steps restyle stamps redact history keyboard share edit folder pdf theme',
};

/**
 * What a state is: the file the app has open (null: the welcome screen). A scene `needs` one and `leaves` one (the
 * same by default); when a scene needs another state than the last one left, the app is reloaded on it off camera and
 * the scene comes in with a short cross-fade (a cut).
 */
export const STATES = {
  welcome: { open: null }, dashboard: { open: 'Dashboard.png' }, annotated: { open: 'Dashboard.skitchcraft' },
  landscape: { open: 'Lake at noon.png' }, grid: { open: 'Lake at noon.png', keys: ['Mod+j'] }, pdf: { open: 'Proposal.pdf' },
};

/** The scenes of a storyboard with their steps, for `timeline()`. `only`: scene ids, a custom cut. */
export function storyboard(length, ctx = {}, { only = null } = {}) {
  if (!STORYBOARDS[length]) throw new Error(`No storyboard for ${length}s: use one of ${LENGTHS.join(', ')}`);
  const all = scenes(ctx), ids = only ?? STORYBOARDS[length].split(' ');
  let state = null;
  return ids.map((id, i) => {
    if (!all[id]) throw new Error(`No scene "${id}": use ${Object.keys(all).join(', ')}`);
    const s = all[id], ok = [s.needs ?? state ?? 'welcome'].flat();
    // a scene that can start from several states takes the one the app is in, else the first
    const needs = ok.includes(state) ? state : ok[0];
    const enter = i > 0 && needs !== state ? 'cut' : 'none';
    state = s.leaves ?? needs;
    return { id, ...s, needs, enter };
  });
}
