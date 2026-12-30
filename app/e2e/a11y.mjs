// Accessibility check: opens the UI in Chromium (mock backend, Vite dev server), runs axe-core (WCAG 2.2 A and AA rules)
// on the main screens, and fails on any problem that is not in KNOWN below.
//
//   cd app && npm run test:a11y            (once: npx playwright install chromium)
//
// KNOWN lists the problems we already have, so the check stops new ones. When you fix one, remove it from the list
// (the script tells you which entries no longer happen). See ACCESSIBILITY.md.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { fileURLToPath } from 'node:url';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const IMAGE = '?open=/mock/photos/IMG_0001.jpg';
const FIRST_SHARE = 'e2e/first-share.html';
const RESULT = 'e2e/result-popover.html';
const CHIP = 'e2e/shared-chip.html';
const LIBRARY = 'e2e/library.html';
const ACCOUNT = 'e2e/account.html';
const PIN = 'e2e/pin.html';
const CHIP_STATES = ['shared', 'open', 'loading', 'changed', 'offline', 'offline-changed', 'deleting'];
const RESULT_STATES = ['uploading', 'copy', 'done', 'partial', 'deleting', 'error', 'upgrade', 'revoked', 'rate', 'offline', 'quota', 'free', 'free-off'];

/** Known problems: an axe rule and a pattern of the failing element's selector. Fix them, then delete the entry. */
const KNOWN = [];

/** Opens the Backdrop panel with the keyboard: command palette, its name, Enter. */
async function openBackdrop(p) {
  await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0');
  await p.keyboard.type('Backdrop'); await p.keyboard.press('Enter');
  await p.waitForSelector('.backdrop-bar');
}

/** Opens "Redact sensitive info" with the keyboard and waits for what it finds. */
async function openSensitive(p) {
  await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0');
  await p.keyboard.type('Redact sensitive'); await p.keyboard.press('Enter');
  await p.waitForSelector('.sensitive-list');
}

/** Advanced mode, the shape tool with its magnifier option, then with `draw` a magnifier drawn with a drag in the middle of
 * the picture and picked with a click inside it. */
async function magnifier(p, draw) {
  await p.click('.adv-switch');
  await p.keyboard.press('r');
  await p.getByRole('radio', { name: 'Magnifier', exact: true }).click();
  await p.waitForSelector('input[type="range"][aria-label="Zoom"]');
  if (!draw) return;
  const box = await p.locator('.gl-canvas').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await p.mouse.move(x - 60, y - 40);
  await p.mouse.down();
  await p.mouse.move(x + 60, y + 40, { steps: 4 });
  await p.mouse.up();
  await p.waitForSelector('g.magnifier');
  await p.keyboard.press('v');
  await p.mouse.click(x, y);
  await p.waitForSelector('input[type="range"][aria-label="Zoom"]');
}

/** Picks Smart draw in the command palette and draws an oval by hand in the middle of the picture. */
async function smartOval(p) {
  await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0');
  await p.keyboard.type('Smart draw'); await p.keyboard.press('Enter');
  const b = await p.locator('.canvas-wrap').boundingBox();
  const at = (k) => [b.x + b.width / 2 + 90 * Math.cos((k * Math.PI) / 16), b.y + b.height / 2 + 50 * Math.sin((k * Math.PI) / 16)];
  await p.mouse.move(...at(0));
  await p.mouse.down();
  for (let k = 1; k <= 32; k++) await p.mouse.move(...at(k));
  await p.mouse.up();
}

/** Screens to check. `ready` is a selector that shows the screen is drawn; `act` opens it; `init` runs in the page
 * before it loads (to set what the mock answers); `scope` limits the check to a part of the screen (a selector). */
const SCENES = [
  { name: 'empty window, light', url: '', ready: '.empty-brand' },
  { name: 'empty window, dark', url: '', ready: '.empty-brand', context: { colorScheme: 'dark' } },
  { name: 'empty window, Arabic', url: '', ready: '.empty-brand', context: { locale: 'ar' } },
  { name: 'picture open', url: IMAGE, ready: '.gl-canvas' },
  // The quick share buttons of the top bar only show once a destination was used: count some uses, then open again.
  ...['light', 'dark'].map((colorScheme) => ({
    name: `picture open, quick share buttons, ${colorScheme}`, url: IMAGE, ready: '.gl-canvas', context: { colorScheme },
    act: async (p) => {
      await p.evaluate(() => localStorage.setItem('sc.shareUsage', JSON.stringify({ 'system:Photos': { n: 3, at: 3 }, copy: { n: 2, at: 2 }, 'social:x': { n: 1, at: 1 } })));
      await p.reload();
      await p.waitForSelector('.quick-share button:nth-child(3)');
    },
  })),
  // Smart draw: the shapes offered once an undo brought the free drawing back.
  ...['light', 'dark'].map((colorScheme) => ({
    name: `smart draw, suggested shapes, ${colorScheme}`, url: IMAGE, ready: '.gl-canvas', context: { colorScheme },
    act: async (p) => { await smartOval(p); await p.keyboard.press('Control+z'); await p.waitForSelector('.shape-suggestions'); },
  })),
  // The Measure tool (advanced mode only): its options and the readout of a distance dragged over the picture.
  ...['light', 'dark'].map((colorScheme) => ({
    name: `measure tool, ${colorScheme}`, url: IMAGE, ready: '.gl-canvas', context: { colorScheme },
    act: async (p) => {
      await p.click('.adv-switch');
      await p.keyboard.press('m');
      const b = await p.locator('.canvas-wrap').boundingBox();
      await p.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.4);
      await p.mouse.down();
      await p.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.55, { steps: 4 });
      await p.mouse.up();
      await p.waitForSelector('.ruler-readout .ruler-stamp');
    },
  })),
  // The magnifier option of the shape tool (advanced mode only) with its zoom, then a magnifier drawn and selected.
  ...['light', 'dark'].flatMap((colorScheme) => [false, true].map((draw) => (
    { name: `magnifier ${draw ? 'selected' : 'option'}, ${colorScheme}`, url: IMAGE, ready: '.gl-canvas', context: { colorScheme }, act: (p) => magnifier(p, draw) }))),
  { name: 'command palette', url: IMAGE, ready: '.gl-canvas', act: async (p) => { await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0'); } },
  { name: 'command palette, dark', url: IMAGE, ready: '.gl-canvas', context: { colorScheme: 'dark' }, act: async (p) => { await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0'); } },
  // "Redact sensitive info" from the palette: the finds outlined and listed, one switched off; then applied: nothing is
  // hidden before that, and one undo takes all of it away.
  ...[['light', {}], ['dark', { colorScheme: 'dark' }], ['Arabic', { locale: 'ar' }]].map(([how, context]) => ({
    name: `redact sensitive info, ${how}`, url: IMAGE, ready: '.gl-canvas', context,
    act: async (p) => { await openSensitive(p); await p.click('.sensitive-list li input'); await p.waitForSelector('.sensitive-marks .off'); },
  })),
  { name: 'redact sensitive info, applied and undone', url: IMAGE, ready: '.gl-canvas', act: async (p) => {
    await openSensitive(p);
    // text is pixelated (a preview clipped to a rectangle), faces too in an oval, and the card gets a solid block
    const count = (shape) => p.locator(`.annot-layer clipPath[id^="cp-"] > ${shape}`).count();
    if (await count('*')) throw new Error('something was hidden before the user accepted');
    if (await p.locator('.sensitive-preview > *').count() !== 5) throw new Error('the picture does not show what would be hidden');
    if (await p.locator('.sensitive-choice').count()) throw new Error('simple mode shows the advanced options');
    await p.click('.sensitive-actions .primary');
    await p.waitForSelector('.annot-layer clipPath[id^="cp-"]', { state: 'attached' });
    const got = [await count('rect'), await count('ellipse'), await p.locator('.redaction-solid').count()].join();
    if (got !== '2,2,1') throw new Error(`${got} rectangles, ovals and solid blocks instead of 2,2,1`);
    await p.keyboard.press('Control+z');
    await p.waitForSelector('.annot-layer clipPath[id^="cp-"]', { state: 'detached' });
  } },
  // Advanced mode chooses how each group is hidden; with everything hidden, there is nothing left to choose.
  { name: 'redact sensitive info, advanced options', url: IMAGE, ready: '.gl-canvas', act: async (p) => {
    await p.click('.adv-switch');
    await openSensitive(p);
    await p.getByRole('radiogroup', { name: 'Faces' }).waitFor();
    if (await p.locator('.sensitive-choice').count() !== 3) throw new Error('a choice is missing');
  } },
  { name: 'redact sensitive info, solid blocks', url: IMAGE, ready: '.gl-canvas', act: async (p) => {
    await p.click('.adv-switch');
    await openSensitive(p);
    for (const name of ['Text', 'Faces']) await p.getByRole('radiogroup', { name }).getByRole('radio', { name: 'Solid block' }).click();
    if (await p.locator('.sensitive-preview .redaction-solid').count() !== 5) throw new Error('the preview does not follow the choice');
    await p.click('.sensitive-actions .primary');
    await p.waitForSelector('.annot-layer .redaction-solid');
    const blocks = await p.locator('.annot-layer .redaction-solid').count();
    if (blocks !== 5) throw new Error(`${blocks} solid blocks instead of 5`);
    await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0');
    await p.keyboard.type('Redact sensitive'); await p.keyboard.press('Enter');
    await p.getByText('Nothing was found.').waitFor();
    if (await p.locator('.sensitive-choice').count()) throw new Error('an effect is offered with nothing to hide');
  } },
  // The Backdrop panel, opened from the command palette like a keyboard user does; then with a color picker open.
  ...['light', 'dark'].map((colorScheme) => ({
    name: `backdrop panel, ${colorScheme}`, url: IMAGE, ready: '.gl-canvas', context: { colorScheme }, act: openBackdrop,
  })),
  { name: 'backdrop panel, color picker', url: IMAGE, ready: '.gl-canvas', act: async (p) => { await openBackdrop(p); await p.click('.backdrop-bar .ctx-sw'); await p.waitForSelector('.backdrop-bar .cp-pop'); } },
  { name: 'backdrop panel, Arabic', url: IMAGE, ready: '.gl-canvas', context: { locale: 'ar' }, act: openBackdrop },
  // Enter right after the panel opens applies what it shows: the focus starts where Enter does that (the preset in use,
  // else the padding slider), never on a button that would first change the look. The panel closes, the backdrop stays.
  { name: 'backdrop applied with Enter', url: IMAGE, ready: '.gl-canvas', act: async (p) => {
    await openBackdrop(p);
    const look = () => p.evaluate(() => document.querySelector('.backdrop-frame')?.style.background ?? null);
    const shown = await look();
    await p.keyboard.press('Enter');
    await p.waitForSelector('.backdrop-bar', { state: 'detached' });
    await p.waitForSelector('.backdrop-frame');
    const kept = await look();
    if (!shown || kept !== shown) throw new Error(`Enter applied "${kept}" instead of the backdrop shown, "${shown}"`);
  } },
  ...[['Save As', 's', '.fmt-card'], ['Export', 'e', '.send-tile']].flatMap(([name, key, ready]) => ['light', 'dark'].map((colorScheme) => ({
    name: `${name} sheet, ${colorScheme}`, url: IMAGE, ready: '.gl-canvas', context: { colorScheme },
    act: async (p) => { await p.keyboard.press(`Control+Shift+${key}`); await p.waitForSelector(ready); },
  }))),
  ...['general', 'capture', 'shortcuts', 'notifications'].map((tab) => ({
    name: `settings, ${tab}`, url: '', ready: '.empty-brand',
    act: async (p) => { await p.keyboard.press('Control+,'); await p.click(`#set-tab-${tab}`); },
  })),
  ...['general', 'notifications'].map((tab) => ({
    name: `settings, ${tab}, dark`, url: '', ready: '.empty-brand', context: { colorScheme: 'dark' },
    act: async (p) => { await p.keyboard.press('Control+,'); await p.click(`#set-tab-${tab}`); },
  })),
  // The request to rate the app (support/useRating.tsx): the mock says it is a direct download used for ten days,
  // with every beta survey declined; copying the picture then brings the card.
  ...[['light', {}], ['dark', { colorScheme: 'dark' }], ['Arabic', { locale: 'ar' }]].map(([how, context]) => ({
    name: `rate card, ${how}`, url: IMAGE, ready: '.gl-canvas', context,
    init: () => {
      const firstUse = Date.now() - 10 * 24 * 60 * 60 * 1000;
      localStorage.setItem('sc.mock.distribution', '"direct"');
      localStorage.setItem('sc.mock.pref.rating', JSON.stringify({ firstUse, successes: 5 }));
      localStorage.setItem('sc.mock.pref.surveys', JSON.stringify({ firstUse, never: true }));
    },
    act: async (p) => { await p.keyboard.press('Control+c'); await p.waitForSelector('#rate-title', { timeout: 15_000 }); },
  })),
  // A pinned picture (Pin to screen), drawn by its harness: the window needs the desktop app. Its buttons show with the
  // keyboard on them; a message ("Opacity 90%") shows after a key.
  { name: 'pinned picture', url: PIN, ready: '.pin-picture' },
  { name: 'pinned picture, Arabic', url: `${PIN}?lang=ar`, ready: '.pin-picture' },
  { name: 'pinned picture, window not see-through', url: `${PIN}?opaque`, ready: '.pin-picture' },
  { name: 'pinned picture, buttons and message', url: PIN, ready: '.pin-picture',
    act: async (p) => { await p.keyboard.press('Tab'); await p.keyboard.press('['); await p.waitForSelector('.pin-note-on'); } },
  ...[['', ''], [', Arabic', '?lang=ar']].map(([how, q]) => ({ name: `pinned picture, option bar${how}`, url: `${PIN}${q}`, ready: '.pin-picture',
    act: async (p) => { await p.click('.pin-button-first'); await p.click('.pin-button[aria-pressed]'); await p.waitForSelector('.pin-bar'); } })),
  // The first-share sheet (cloud), drawn by its harness: the share flow needs the desktop backend.
  ...['ready', 'loading', 'error', 'offline', 'pro'].flatMap((state) => ['light', 'dark'].map((theme) => ({
    name: `first-share sheet, ${state}, ${theme}`, url: `${FIRST_SHARE}?state=${state}&theme=${theme}`, ready: '.sc-sheet',
  }))),
  { name: 'first-share sheet, Arabic', url: `${FIRST_SHARE}?state=ready&lang=ar`, ready: '.sc-sheet' },
  // The result popover (cloud), drawn by its harness, in each state.
  ...RESULT_STATES.flatMap((state) => ['light', 'dark'].map((theme) => ({
    name: `result popover, ${state}, ${theme}`, url: `${RESULT}?state=${state}&theme=${theme}`, ready: '.sc-popover',
  }))),
  ...['done', 'error', 'free'].map((state) => ({ name: `result popover, ${state}, Arabic`, url: `${RESULT}?state=${state}&lang=ar`, ready: '.sc-popover' })),
  // The shared chip of the top bar (cloud), drawn by its harness, in each state.
  ...CHIP_STATES.flatMap((state) => ['light', 'dark'].map((theme) => ({
    name: `shared chip, ${state}, ${theme}`, url: `${CHIP}?state=${state}&theme=${theme}`, ready: '.sc-chip-wrap',
  }))),
  ...['open', 'changed', 'offline'].map((state) => ({ name: `shared chip, ${state}, Arabic`, url: `${CHIP}?state=${state}&lang=ar`, ready: '.sc-chip-wrap' })),
  // The account panel and the sign-in sheet (mission 4c), drawn by their harness: each state, the questions and the steps
  // of a sign-in.
  ...[['light', ''], ['dark', '&theme=dark'], ['Arabic', '&lang=ar']].flatMap(([how, q]) => {
    const at = (state) => `${ACCOUNT}?state=${state}${q}`;
    const mail = async (p) => { await p.fill('#ac-email', 'ana@example.com'); await p.keyboard.press('Enter'); await p.waitForSelector('.sc-sheet-foot .link, .sc-banner'); };
    return [
      ...['free', 'pro', 'almost', 'full', 'grace', 'pastdue', 'store', 'old', 'offline'].map((state) => ({ name: `account, ${state}, ${how}`, url: at(state), ready: '.ac-bar' })),
      { name: `account, loading, ${how}`, url: at('loading'), ready: '.sc-skel' },
      ...['error', 'revoked'].map((state) => ({ name: `account, ${state}, ${how}`, url: at(state), ready: '.sc-banner' })),
      { name: `account, sign out?, ${how}`, url: at('free'), ready: '.ac-bar', act: async (p) => { await p.click('[data-act="signout"]'); await p.waitForSelector('.ac-text'); } },
      { name: `account, disconnect?, ${how}`, url: at('free'), ready: '.ac-bar', act: async (p) => { await p.click('[data-act^="device-"]'); await p.waitForSelector('.ac-text'); } },
      { name: `account, delete?, ${how}`, url: at('pro'), ready: '.ac-bar', act: async (p) => { await p.click('[data-act="delete"]'); await p.waitForSelector('.ac-facts'); } },
      { name: `account, delete, address typed, ${how}`, url: at('pro'), ready: '.ac-bar',
        act: async (p) => { await p.click('[data-act="delete"]'); await p.click('.sc-btn.secondary'); await p.fill('#ac-delete-email', 'ana@example.com'); } },
      ...['signin', 'signin-offline'].map((state) => ({ name: `account, ${state}, ${how}`, url: at(state), ready: '#ac-email' })),
      { name: `account, sign-in, bad address, ${how}`, url: at('merge'), ready: '#ac-email', act: async (p) => { await p.fill('#ac-email', 'ana@'); await p.keyboard.press('Enter'); await p.waitForSelector('.sc-err'); } },
      ...['signin', 'expired', 'limited'].map((state) => ({ name: `account, mail asked, ${state}, ${how}`, url: at(state), ready: '#ac-email', act: mail })),
      { name: `account, wrong code, ${how}`, url: at('wrong'), ready: '#ac-email', act: async (p) => { await mail(p); await p.fill('#ac-code', '111111'); await p.waitForSelector('.sc-err'); } },
      { name: `account, signed in, ${how}`, url: at('merge'), ready: '#ac-email', act: async (p) => { await mail(p); await p.fill('#ac-code', '042917'); await p.waitForSelector('.ac-badge'); } },
    ];
  }),
  // The Cloud library explorer, drawn by its harness: each view in light, dark and Arabic (with a picture selected, so
  // the preview pane shows its facts), then the empty, loading, error and 1,000-picture states.
  ...['list', 'details', 'preview'].flatMap((view) => [['light', ''], ['dark', '&theme=dark'], ['Arabic', '&lang=ar']].map(([how, q]) => ({
    name: `cloud library, ${view}, ${how}`, url: `${LIBRARY}?state=free&view=${view}${q}`, ready: '.lw-items',
    act: async (p) => { await p.click('.lw-items [data-index="1"]'); },
  }))),
  { name: 'cloud library, Pro, folder', url: `${LIBRARY}?state=pro&scope=folder&view=list`, ready: '.lw-items' },
  { name: 'cloud library, expiring soon', url: `${LIBRARY}?state=free&scope=expiring&view=preview`, ready: '.lw-items' },
  { name: 'cloud library, columns', url: `${LIBRARY}?state=free&view=details`, ready: '.lw-items', act: async (p) => { await p.click('[aria-haspopup="dialog"]'); await p.waitForSelector('.lw-cols'); } },
  // Mission 4a.2: renaming in place (in the list and in the pane, and a refusal), the Undo bar of a delete, the offline
  // copy with its banner, and the row that loads the next page.
  ...[['light', ''], ['dark', '&theme=dark'], ['Arabic', '&lang=ar']].flatMap(([how, q]) => [
    { name: `cloud library, renaming, ${how}`, url: `${LIBRARY}?state=free&view=details${q}`, ready: '.lw-items',
      act: async (p) => { await p.click('.lw-items [data-index="1"]'); await p.keyboard.press('F2'); await p.waitForSelector('.lw-rename input'); } },
    { name: `cloud library, rename refused, ${how}`, url: `${LIBRARY}?state=renamefail&view=list${q}`, ready: '.lw-items',
      act: async (p) => { await p.click('.lw-items [data-index="1"]'); await p.keyboard.press('F2'); await p.keyboard.type('New title'); await p.keyboard.press('Enter'); await p.waitForSelector('.lw-rename-error'); } },
    { name: `cloud library, undo bar, ${how}`, url: `${LIBRARY}?state=free&view=list${q}`, ready: '.lw-items',
      act: async (p) => { await p.click('.lw-items [data-index="1"]'); await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Delete'); await p.waitForSelector('.lw-undobar'); } },
    { name: `cloud library, offline, ${how}`, url: `${LIBRARY}?state=offline&view=details${q}`, ready: '.lw-banner',
      act: async (p) => { await p.click('.lw-items [data-index="1"]'); } },
    { name: `cloud library, loading more, ${how}`, url: `${LIBRARY}?state=more&view=list${q}`, ready: '.lw-items',
      act: async (p) => { await p.evaluate(() => { const s = document.querySelector('.lw-scroll'); s.scrollTop = s.scrollHeight; }); await p.waitForSelector('.lw-more'); } },
  ]),
  // Mission 4b: groups, the bar of a selection, the menus and pickers, the dialogs, and naming a folder.
  ...[['light', ''], ['dark', '&theme=dark'], ['Arabic', '&lang=ar']].flatMap(([how, q]) => {
    const on = (act) => async (p) => { await p.waitForSelector('.lw-items [data-index="1"]'); await act(p); };
    const url = (view, more = '') => `${LIBRARY}?state=pro&view=${view}${more}${q}`;
    return [
      ...[['list', 'folder'], ['details', 'tag'], ['preview', 'month']].map(([view, by]) => ({
        name: `cloud library, ${view} by ${by}, selection bar, ${how}`, url: url(view, `&arrange=${by}`), ready: '.lw-ghead',
        act: on(async (p) => { await p.click('.lw-items [data-index="0"]'); await p.keyboard.press('Shift+End'); await p.waitForSelector('.lw-bulk'); }),
      })),
      { name: `cloud library, picture menu, ${how}`, url: url('details'), ready: '.lw-items', act: on(async (p) => { await p.click('.lw-items [data-index="1"]', { button: 'right' }); await p.waitForSelector('.lw-pop'); }) },
      { name: `cloud library, move to, ${how}`, url: url('details'), ready: '.lw-items', act: on(async (p) => { await p.click('.lw-items [data-index="1"]'); await p.click('.lw-folderdd .lw-factbtn'); await p.waitForSelector('.lw-pop [role="menuitemradio"]'); }) },
      { name: `cloud library, tag picker, ${how}`, url: url('list'), ready: '.lw-items', act: on(async (p) => { await p.click('.lw-items [data-index="1"]'); await p.click('.lw-tagsdd .lw-factbtn'); await p.waitForSelector('.lw-pop [role="menuitemcheckbox"]'); }) },
      { name: `cloud library, new tag, ${how}`, url: url('list'), ready: '.lw-items', act: on(async (p) => { await p.click('.lw-items [data-index="1"]'); await p.click('.lw-tagsdd .lw-factbtn'); await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.waitForSelector('.lw-dialog input'); }) },
      { name: `cloud library, tag colors, ${how}`, url: url('list'), ready: '.lw-items', act: on(async (p) => { await p.click('[data-tag="bug"]', { button: 'right' }); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForSelector('.lw-pop [role="menuitemradio"]'); }) },
      { name: `cloud library, delete a tag, ${how}`, url: url('list'), ready: '.lw-items', act: on(async (p) => { await p.focus('[data-tag="bug"]'); await p.keyboard.press('Delete'); await p.waitForSelector('.lw-dialog'); }) },
      { name: `cloud library, delete a folder, ${how}`, url: url('list'), ready: '.lw-items', act: on(async (p) => { await p.focus('[data-fid="f1"]'); await p.keyboard.press('Delete'); await p.waitForSelector('.lw-dialog'); }) },
      { name: `cloud library, delete a folder and its pictures, ${how}`, url: url('list'), ready: '.lw-items', act: on(async (p) => { await p.focus('[data-fid="f1"]'); await p.keyboard.press('Delete'); await p.click('.lw-choice:nth-child(2)'); await p.click('.lw-dialog .sc-btn.danger'); await p.waitForSelector('[role="alertdialog"]'); }) },
      { name: `cloud library, naming a folder, ${how}`, url: url('list'), ready: '.lw-items', act: on(async (p) => { await p.click('.lw-plus'); await p.waitForSelector('.lw-side .lw-rename input'); }) },
      { name: `cloud library, partly moved, ${how}`, url: `${LIBRARY}?state=partial&view=list${q}`, ready: '.lw-items', act: on(async (p) => {
        await p.click('.lw-items [data-id="p3"]'); await p.click('.lw-folderdd .lw-factbtn'); await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.waitForSelector('.lw-banner'); }) },
    ];
  }),
  { name: 'cloud library, renaming in the pane', url: `${LIBRARY}?state=pro&view=preview`, ready: '.lw-items',
    act: async (p) => { await p.click('.lw-items [data-index="2"]'); await p.click('.lw-ptbtn'); await p.waitForSelector('.lw-pane .lw-rename input'); } },
  ...[['empty', '.lw-empty'], ['loading', '.lw-skrow'], ['error', '.lw-empty'], ['many', '.lw-items']].flatMap(([state, ready]) => [['light', ''], ['dark', '&theme=dark']].map(([how, q]) => ({
    name: `cloud library, ${state}, ${how}`, url: `${LIBRARY}?state=${state}${q}`, ready,
  }))),
];

/** The Icon section of a stamp's options, with its picker when open. The rest of the advanced options bar is not
 * checked by these scenes: it has problems of its own that no scene covered before (see the pull request of #282). */
const ICON_SECTION = '.ctx-pop[role="group"]';
/** Advanced mode, the demo annotations selected (a stamp among them), the stamp's icon picker open (issue #282). */
async function openIconPicker(p) {
  await p.evaluate(() => localStorage.setItem('sc.advancedBar', '1'));
  await p.reload();
  await p.waitForSelector('svg.annot-layer circle', { timeout: 30_000 });
  await p.keyboard.press('Control+a');
  await p.click('.ctx-pop > [data-trigger]');
  await p.waitForSelector('.icon-cell', { timeout: 30_000 });
}
SCENES.push(
  ...[['light', {}], ['dark', { colorScheme: 'dark' }], ['Arabic', { locale: 'ar' }]].map(([how, context]) => ({
    name: `stamp icon picker, ${how}`, url: '?demo=1', ready: '.gl-canvas', context, act: openIconPicker, scope: ICON_SECTION,
  })),
  { name: 'stamp icon picker, an icon picked', url: '?demo=1', ready: '.gl-canvas', scope: ICON_SECTION,
    act: async (p) => { await openIconPicker(p); await p.keyboard.type('rocket'); await p.keyboard.press('Enter'); await p.waitForSelector('.icon-pop', { state: 'detached' }); } },
  { name: 'stamp icon picker, no result', url: '?demo=1', ready: '.gl-canvas', scope: ICON_SECTION,
    act: async (p) => { await openIconPicker(p); await p.keyboard.type('zzzzqqq'); await p.waitForSelector('.icon-note'); } },
);

/** The KNOWN entry that covers this failing element, if any. */
const known = (rule, selector) => KNOWN.find((k) => k.rule === rule && k.match.test(selector));

/** Dialogs must give the focus back to the control that opened them. Each entry opens one with a key, then closes it with Esc. */
const FOCUS_RETURN = [
  { name: 'command palette', open: 'Control+k', ready: '#cmd-0' },
  { name: 'settings', open: 'Control+,', ready: '#set-tab-general' },
  { name: 'keyboard shortcuts', open: 'Control+/', ready: '[role="dialog"][aria-label="Keyboard shortcuts"]' },
];

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 4174, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const seen = new Set();
let failures = 0;
try {
  for (const scene of SCENES) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', ...scene.context });
    if (scene.init) await context.addInitScript(scene.init);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + scene.url);
    await page.waitForSelector(scene.ready, { timeout: 30_000 });
    if (scene.act) await scene.act(page);
    await page.waitForTimeout(300);
    const axe = new AxeBuilder({ page }).options({ runOnly: { type: 'tag', values: TAGS }, rules: { 'target-size': { enabled: true } } });
    const { violations } = await (scene.scope ? axe.include(scene.scope) : axe).analyze();
    const fresh = [];
    for (const v of violations) {
      for (const n of v.nodes) {
        const sel = n.target.join(' ');
        const k = known(v.id, sel);
        if (k) seen.add(k);
        else fresh.push(`  [${v.impact}] ${v.id} ${sel}\n      ${v.help} (${v.helpUrl})\n      ${n.failureSummary.split('\n').slice(1).join(' ').trim()}`);
      }
    }
    console.log(`${fresh.length ? '✗' : '✓'} ${scene.name}`);
    if (fresh.length) console.log(fresh.join('\n'));
    if (errors.length) console.log(`  page errors: ${errors.join('; ')}`);
    failures += fresh.length;
    await context.close();
  }
  // Focus return: start on the zoom button of the status bar, open and close each dialog.
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(base + IMAGE);
  await page.waitForSelector('.gl-canvas', { timeout: 30_000 });
  for (const d of FOCUS_RETURN) {
    await page.focus('.sb-btn');
    await page.keyboard.press(d.open);
    await page.waitForSelector(d.ready);
    await page.keyboard.press('Escape');
    await page.waitForSelector(d.ready, { state: 'detached' });
    await page.waitForTimeout(100);
    const back = await page.evaluate(() => document.activeElement?.classList.contains('sb-btn') ?? false);
    console.log(`${back ? '✓' : '✗'} focus returns after closing the ${d.name}`);
    if (!back) failures++;
  }
  // The stamp icon picker: the arrow keys move in the grid, only the rows in view are in the page, Enter picks, and Esc
  // closes it with the focus back on "More icons…".
  {
    const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} icon picker: ${what}`); if (!ok) failures++; };
    await page.goto(`${base}?demo=1`);
    await page.waitForSelector('.gl-canvas', { timeout: 30_000 });
    await openIconPicker(page);
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-cell') ?? document.activeElement?.className ?? '');
    check(await focused() === 'icon-search', 'opens with the focus in the search field');
    const cells = await page.evaluate(() => document.querySelectorAll('.icon-cell').length);
    check(cells > 0 && cells < 150, `draws only the rows in view (${cells} buttons for the whole set)`);
    check(await page.evaluate(() => [...document.querySelectorAll('.icon-cell')].every((b) => (b.getAttribute('aria-label') ?? '').trim() !== '')), 'every icon button has a name');
    await page.keyboard.press('ArrowDown');
    check(await focused() === '1-0', 'Arrow Down moves from the search field to the first icon');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    check(await focused() === '1-9', 'the arrow keys move in the grid');
    await page.keyboard.press('End');
    await page.waitForTimeout(100);
    const last = await focused();
    check(/^1-\d{4}$/.test(last) && await page.evaluate(() => document.querySelectorAll('.icon-cell').length) < 150, `End goes to the last icon (${last}), still without drawing them all`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.icon-pop', { state: 'detached' });
    await page.waitForTimeout(100);
    check(await page.evaluate(() => document.activeElement?.matches('.ctx-pop > [data-trigger]') ?? false), 'Esc closes it and the focus returns to "More icons…"');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.icon-cell');
    await page.keyboard.type('rocket');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.icon-pop', { state: 'detached' });
    check(await page.evaluate(() => document.querySelectorAll('svg.annot-layer g[fill="#fff"] > path').length > 0), 'Enter on an icon puts it in the stamp');
    check(await page.evaluate(() => document.querySelector('.ctx-sign[aria-checked="true"]')?.getAttribute('aria-label')) === 'Rocket', 'the options show the picked icon, with its name');
  }
  // The first-share sheet: Tab stays inside it, Esc closes it and the focus goes back to the Share link button.
  await page.goto(`${base}${FIRST_SHARE}?closed`);
  await page.waitForSelector('#opener');
  await page.focus('#opener');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.sc-sheet');
  let trapped = true;
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    trapped &&= await page.evaluate(() => !!document.activeElement?.closest('.sc-sheet'));
  }
  console.log(`${trapped ? '✓' : '✗'} focus stays in the first-share sheet`);
  if (!trapped) failures++;
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sc-sheet', { state: 'detached' });
  await page.waitForTimeout(100);
  const back = await page.evaluate(() => document.activeElement?.id === 'opener');
  console.log(`${back ? '✓' : '✗'} focus returns after closing the first-share sheet`);
  if (!back) failures++;
  // The result popover: Esc closes it and the focus goes back to the Share link button.
  await page.goto(`${base}${RESULT}?closed`);
  await page.waitForSelector('#opener');
  await page.focus('#opener');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.sc-popover');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sc-popover', { state: 'detached' });
  await page.waitForTimeout(100);
  const backFromPopover = await page.evaluate(() => document.activeElement?.id === 'opener');
  console.log(`${backFromPopover ? '✓' : '✗'} focus returns after closing the result popover`);
  if (!backFromPopover) failures++;
  // The shared chip: Enter opens its menu with the focus on the first item, arrows move, Esc closes and the focus
  // goes back to the chip.
  await page.goto(`${base}${CHIP}?state=shared&closed`);
  await page.waitForSelector('[data-shared-chip]');
  await page.focus('[data-shared-chip]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.sc-chip-menu');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  const moved = await page.evaluate(() => document.activeElement?.getAttribute('role') === 'menuitem');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sc-chip-menu', { state: 'detached' });
  const backToChip = await page.evaluate(() => document.activeElement?.hasAttribute('data-shared-chip') ?? false);
  console.log(`${moved && backToChip ? '✓' : '✗'} shared chip menu: arrows move, Esc gives the focus back to the chip`);
  if (!moved || !backToChip) failures++;
  // The Cloud library with 1,000 pictures: only a window of rows is in the page; the keys select (Down, Shift+End,
  // Cmd/Ctrl+A), Space hides the preview pane, Tab stays inside, Esc closes and gives the focus back to its opener.
  await page.goto(`${base}${LIBRARY}?state=many&view=list&page=1000&closed`);
  await page.waitForSelector('#opener');
  await page.focus('#opener');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.lw-items');
  const lib = async (fn) => page.evaluate(fn);
  const rows = await lib(() => document.querySelectorAll('.lw-items [data-id]').length);
  await page.focus('.lw-items');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+End');
  const extended = await lib(() => document.querySelector('.lw-status')?.textContent ?? '');
  const scrolled = await lib(() => document.querySelector('.lw-scroll').scrollTop > 20000);
  await page.keyboard.press('Home');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
  const all = await lib(() => document.querySelector('.lw-status')?.textContent ?? '');
  await page.keyboard.press('Space');
  const paneGone = await lib(() => !document.querySelector('.lw-pane'));
  await page.keyboard.press('Space');
  let inside = true;
  for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); inside &&= await lib(() => !!document.activeElement?.closest('.lw-win')); }
  await page.keyboard.press('Escape');
  await page.waitForSelector('.lw-win', { state: 'detached' });
  await page.waitForTimeout(100);
  const libBack = await lib(() => document.activeElement?.id === 'opener');
  const okLib = rows > 0 && rows < 120 && /Selected: 999/.test(extended) && scrolled && /Selected: 1,000/.test(all) && paneGone && inside && libBack;
  console.log(`${okLib ? '✓' : '✗'} cloud library: ${rows} of 1,000 rows drawn, keys select and scroll, Space hides the pane, focus stays inside and comes back`);
  if (!okLib) { console.log(`  rows ${rows}, after Shift+End "${extended}", scrolled ${scrolled}, all "${all}", pane hidden ${paneGone}, Tab inside ${inside}, focus back ${libBack}`); failures++; }
  // Rename in place (F2, Enter): the title and the link follow, the focus comes back to the list. Delete waits for its
  // Undo (Cmd/Ctrl+Z brings the picture back), then goes after 5 s.
  await page.goto(`${base}${LIBRARY}?state=free&view=list`);
  await page.waitForSelector('.lw-items [data-index="0"]');
  await page.click('.lw-items [data-index="0"]');
  await page.keyboard.press('F2');
  await page.keyboard.type('Renamed picture');
  await page.keyboard.press('Enter');
  const renamed = await page.waitForFunction(() => document.querySelector('.lw-ptitle')?.textContent === 'Renamed picture', null, { timeout: 3000 }).then(() => true, () => false);
  const newLink = await lib(() => document.querySelector('.lw-pane .sc-linkbox')?.textContent ?? '');
  await page.waitForTimeout(50);
  const backInList = await lib(() => document.activeElement?.classList.contains('lw-items') ?? false);
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.press('Delete');
  const struck = await lib(() => !!document.querySelector('.lw-items [data-index="0"].pending') && !!document.querySelector('.lw-undobar'));
  await page.keyboard.press(`${mod}+z`);
  const restored = await lib(() => !document.querySelector('.lw-items .pending') && !document.querySelector('.lw-undobar'));
  await page.keyboard.press('Delete');
  await page.waitForTimeout(5400);
  const deleted = await lib(() => /Pictures: 39/.test(document.querySelector('.lw-status')?.textContent ?? '') && !document.querySelector('.lw-undobar'));
  const okEdit = renamed && /renamed-picture/.test(newLink) && backInList && struck && restored && deleted;
  console.log(`${okEdit ? '✓' : '✗'} cloud library: F2 renames (title and link follow, focus comes back), Delete waits for Undo, then goes`);
  if (!okEdit) { console.log(`  renamed ${renamed}, link "${newLink}", focus back ${backInList}, struck ${struck}, restored ${restored}, deleted ${deleted}`); failures++; }
  // Folders and tags (mission 4b), with the keys alone, then with the mouse. `count` reads a number of the sidebar.
  const count = (sel) => page.evaluate((x) => Number(document.querySelector(`${x} .lw-scount`)?.textContent || 0), sel);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 3000 }).then(() => true, () => false);
  const steps = [];
  const step = (name, ok) => { steps.push([name, ok]); };
  const start = async (q) => { await page.goto(`${base}${LIBRARY}?${q}`); await page.waitForSelector('.lw-items [data-index="1"]'); await page.waitForSelector('[data-fid="f7"]'); };
  const countIs = (sel, n) => until(([x, y]) => Number(document.querySelector(`${x} .lw-scount`)?.textContent || 0) === y, [sel, n]);
  const report = (name) => {
    const bad = steps.filter((x) => !x[1]).map((x) => x[0]);
    console.log(`${bad.length ? '✗' : '✓'} ${name}`);
    if (bad.length) { console.log(`  not so: ${bad.join('; ')}`); failures++; }
    steps.length = 0;
  };
  await start('state=pro&view=list');
  await page.focus('.lw-items');
  await page.click('.lw-items [data-id="p1"]');
  const personal = await count('[data-fid="f7"]');
  await page.keyboard.press('Shift+F10');
  await page.waitForSelector('.lw-pop');
  await page.keyboard.type('mov');
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.lw-pop [role="menuitemradio"]');
  step('the picture is under its folder', await lib(() => document.activeElement?.getAttribute('aria-checked') === 'true'));
  await page.keyboard.press('ArrowLeft');
  step('Left goes back to the menu', await lib(() => !document.querySelector('.lw-pop [role="menuitemradio"]') && !!document.querySelector('.lw-pop')));
  await page.keyboard.type('mov');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.lw-pop [role="menuitemradio"]');
  await page.keyboard.type('pers');
  await page.keyboard.press('Enter');
  step('Move to… moves the picture', await countIs('[data-fid="f7"]', personal + 1));
  step('the focus is back in the list', await lib(() => document.activeElement?.classList.contains('lw-items') ?? false));
  await page.keyboard.press('Shift+F10');
  await page.waitForSelector('.lw-pop');
  await page.keyboard.press('Escape');
  step('Esc closes the menu, not the library', await lib(() => !document.querySelector('.lw-pop') && !!document.querySelector('.lw-win')));
  await page.focus('[data-fid="f6"]');
  await page.keyboard.press('F2');
  await page.waitForSelector('.lw-side .lw-rename input');
  await page.keyboard.type('Home');
  await page.keyboard.press('Enter');
  step('F2 renames a folder', await until(() => document.querySelector('[data-fid="f6"] .lw-sname')?.textContent === 'Home'));
  step('the focus is back on the folder', await until(() => document.activeElement?.dataset.fid === 'f6'));
  await page.keyboard.press('Delete');
  await page.waitForSelector('.lw-dialog');
  await page.click('.lw-dialog .sc-btn.primary');
  step('deleting a folder waits for its Undo', await until(() => !!document.querySelector('.lw-undobar') && !!document.querySelector('[data-fid="f6"]')));
  await page.keyboard.press(`${mod}+z`);
  step('Undo keeps the folder', await until(() => !document.querySelector('.lw-undobar') && !!document.querySelector('[data-fid="f6"]')));
  // The same while nothing has the focus, as for a moment after a dialog closes.
  await page.focus('[data-fid="f6"]');
  await page.keyboard.press('Delete');
  await page.waitForSelector('.lw-dialog');
  await page.click('.lw-dialog .sc-btn.primary');
  await until(() => !!document.querySelector('.lw-undobar') && document.activeElement?.dataset.fid === 'f6');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press(`${mod}+z`);
  step('Undo works with no focus', await until(() => !document.querySelector('.lw-undobar') && !!document.querySelector('[data-fid="f6"]')));
  await page.focus('[data-tag="ui"]');
  await page.keyboard.press('F2');
  await page.waitForSelector('.lw-side .lw-rename input');
  await page.keyboard.type('Bug');
  await page.keyboard.press('Enter');
  step('a tag renamed onto another becomes one', await until(() => !document.querySelector('[data-tag="ui"]') && document.querySelectorAll('[data-tag="bug"]').length === 1));
  report('cloud library, keys: move a picture, rename a folder and a tag, delete a folder with Undo');

  await start('state=pro&view=details');
  const center = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const drag = async (from, to, rest = 0) => {
    await page.mouse.move(...await center(from));
    await page.mouse.down();
    await page.mouse.move(...(await center(from)).map((v) => v + 8));
    await page.mouse.move(...await center(to), { steps: 6 });
    if (rest) await page.waitForTimeout(rest);
  };
  const tutorials = await count('[data-fid="f7"]');
  const before = await lib(() => [...document.querySelectorAll('.lw-items [data-id]')].slice(1, 3).map((x) => x.dataset.id));
  await page.click(`.lw-items [data-id="${before[0]}"]`);
  await page.click(`.lw-items [data-id="${before[1]}"]`, { modifiers: ['Shift'] });
  await drag(`.lw-items [data-id="${before[1]}"]`, '[data-fid="f7"]');
  step('the target is marked, with a ghost', await lib(() => !!document.querySelector('.lw-side .drop') && !!document.querySelector('.lw-ghost')));
  await page.mouse.up();
  step('two pictures dropped on a folder move', await countIs('[data-fid="f7"]', tutorials + 2));
  step('the drop does not open the folder', await lib(() => !!document.querySelector('.lw-srow.cur[aria-current]') && !document.querySelector('[data-fid="f7"][aria-current]')));
  await drag(`.lw-items [data-id="${before[0]}"]`, '[data-tag="draft"]');
  await page.mouse.up();
  await page.click(`.lw-items [data-id="${before[0]}"]`);
  step('a picture dropped on a tag gets it', await until(() => [...document.querySelectorAll('.lw-tagsdd .sc-chip')].some((x) => x.textContent.includes('draft'))));
  await drag('[data-fid="f7"]', '[data-fid="f1"]', 900);
  step('a closed folder opens when the drag rests on it', await lib(() => document.querySelector('[data-fid="f1"]')?.getAttribute('aria-expanded') === 'true'));
  await page.mouse.up();
  step('a folder dropped on a folder goes inside', await until(() => document.querySelector('[data-fid="f7"]')?.getAttribute('aria-level') === '2'));
  await drag('[data-fid="f1"]', '[data-fid="f7"]');
  step('a folder cannot go inside itself', await lib(() => !document.querySelector('.lw-side .drop')));
  await page.keyboard.press('Escape');
  step('Esc stops the drag, not the library', await lib(() => !document.querySelector('.lw-ghost') && !!document.querySelector('.lw-win')));
  await page.mouse.up();
  report('cloud library, mouse: pictures and folders dragged to folders and tags');

  // The account panel and the sign-in sheet, with the keyboard only.
  const account = async (state) => { await page.goto(`${base}${ACCOUNT}?state=${state}`); await page.waitForSelector('.ac-sheet'); };
  const focused = (sel) => until((x) => !!document.activeElement?.matches(x), sel);
  const logged = (text) => until((x) => (document.body.dataset.log ?? '').split(' ').includes(x), text);
  await account('merge');
  step('the address has the focus', await focused('#ac-email'));
  await page.keyboard.type('ana@');
  await page.keyboard.press('Enter');
  step('a bad address is said, and sends nothing', await until(() => !!document.querySelector('#ac-email-error') && !document.body.dataset.log));
  await page.keyboard.type('example.com');
  await page.keyboard.press('Enter');
  step('the code has the focus', await focused('#ac-code'));
  await page.keyboard.type('111111');
  step('a wrong code says the tries left', await until(() => document.querySelector('#ac-code-state')?.textContent.includes('4')));
  await page.keyboard.type('042917');
  step('typing again starts over, and signs in', await until(() => document.querySelector('.ac-done')?.textContent.includes('12')));
  step('Done has the focus', await focused('.sc-sheet-foot .primary'));
  step('the pictures are read again', await logged('changed'));
  await page.keyboard.press('Enter');
  step('Done closes the sheet', await until(() => !document.querySelector('.ac-sheet')));
  report('sign-in sheet, keys: address, wrong code, right code, done');

  await account('free');
  await page.focus('[data-act="delete"]');
  await page.keyboard.press('Enter');
  step('the safe button has the focus', await focused('.sc-sheet-foot .quiet'));
  await page.keyboard.press('Escape');
  step('Esc goes back to the panel, on Delete account', await focused('[data-act="delete"]'));
  await page.keyboard.press('Enter');
  await focused('.sc-sheet-foot .quiet');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  step('the address to type has the focus', await focused('#ac-delete-email'));
  await page.keyboard.type('someone@example.com');
  await page.keyboard.press('Enter');
  step('another address deletes nothing', await until(() => !document.body.dataset.log && !!document.querySelector('#ac-delete-email')));
  await page.fill('#ac-delete-email', 'ANA@example.com');
  await page.keyboard.press('Enter');
  step('the address deletes the account', await logged('delete'));
  step('then Done has the focus', await focused('.sc-sheet-foot .primary'));
  await account('free');
  await page.focus('[data-act^="device-"]');
  await page.keyboard.press('Enter');
  await focused('.sc-sheet-foot .quiet');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  step('the device is disconnected and leaves the list', await until(() => document.querySelectorAll('.ac-list li').length === 1));
  await page.focus('[data-act="signout"]');
  await page.keyboard.press('Enter');
  await focused('.sc-sheet-foot .quiet');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  step('signing out shows the sign-in sheet', await focused('#ac-email'));
  await account('offline');
  await page.focus('[data-act="delete"]');
  await page.keyboard.press('Enter');
  step('offline: the last known account, read-only', await until(() => !!document.querySelector('.ac-bar') && !document.querySelector('.ac-facts')));
  report('account panel, keys: delete, disconnect, sign out, offline');
  await context.close();
} finally {
  await browser.close();
  await server.close();
}

const gone = KNOWN.filter((k) => !seen.has(k));
if (gone.length) console.log(`\nFixed? These known problems no longer happen; remove them from KNOWN in e2e/a11y.mjs:\n  ${gone.map((k) => `${k.rule} ${k.match}: ${k.why}`).join('\n  ')}`);
if (failures) {
  console.log(`\n${failures} new accessibility problem(s). Fix them, or, if one cannot be fixed now, add it to KNOWN with the reason.`);
  process.exit(1);
}
console.log('\nNo new accessibility problems.');
