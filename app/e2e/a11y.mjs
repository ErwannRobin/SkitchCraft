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
const CHIP_STATES = ['shared', 'open', 'loading', 'changed', 'offline', 'offline-changed', 'deleting'];
const RESULT_STATES = ['uploading', 'copy', 'done', 'partial', 'deleting', 'error', 'upgrade', 'revoked', 'rate', 'offline', 'quota', 'free', 'free-off'];

/** Known problems: an axe rule and a pattern of the failing element's selector. Fix them, then delete the entry. */
const KNOWN = [];

/** Screens to check. `ready` is a selector that shows the screen is drawn; `act` opens it. */
const SCENES = [
  { name: 'empty window, light', url: '', ready: '.empty-brand' },
  { name: 'empty window, dark', url: '', ready: '.empty-brand', context: { colorScheme: 'dark' } },
  { name: 'empty window, Arabic', url: '', ready: '.empty-brand', context: { locale: 'ar' } },
  { name: 'picture open', url: IMAGE, ready: '.gl-canvas' },
  { name: 'command palette', url: IMAGE, ready: '.gl-canvas', act: async (p) => { await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0'); } },
  { name: 'command palette, dark', url: IMAGE, ready: '.gl-canvas', context: { colorScheme: 'dark' }, act: async (p) => { await p.keyboard.press('Control+k'); await p.waitForSelector('#cmd-0'); } },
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
  { name: 'cloud library, renaming in the pane', url: `${LIBRARY}?state=pro&view=preview`, ready: '.lw-items',
    act: async (p) => { await p.click('.lw-items [data-index="2"]'); await p.click('.lw-ptbtn'); await p.waitForSelector('.lw-pane .lw-rename input'); } },
  ...[['empty', '.lw-empty'], ['loading', '.lw-skrow'], ['error', '.lw-empty'], ['many', '.lw-items']].flatMap(([state, ready]) => [['light', ''], ['dark', '&theme=dark']].map(([how, q]) => ({
    name: `cloud library, ${state}, ${how}`, url: `${LIBRARY}?state=${state}${q}`, ready,
  }))),
];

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
const browser = await chromium.launch();
const seen = new Set();
let failures = 0;
try {
  for (const scene of SCENES) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', ...scene.context });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + scene.url);
    await page.waitForSelector(scene.ready, { timeout: 30_000 });
    if (scene.act) await scene.act(page);
    await page.waitForTimeout(300);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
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
