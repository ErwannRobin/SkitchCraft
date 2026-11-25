// Takes the README screenshots from the UI running on the browser mock with the showcase samples.
// usage: (cd app && npm run build) && node scripts/screenshots/render-samples.mjs && node scripts/screenshots/shoot.mjs [scene…]
// Writes docs/screenshots/*.png (English) and docs/screenshots/<lang>/hero.png.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './cdp.mjs';
import { manifestFor, DASHBOARD_TEXT } from './manifest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const outDir = join(repo, 'docs', 'screenshots');
const work = join(here, 'out');
mkdirSync(outDir, { recursive: true });
for (const lang of Object.keys(DASHBOARD_TEXT)) writeFileSync(join(work, `showcase-${lang}.json`), JSON.stringify(manifestFor(lang)));
writeFileSync(join(work, 'showcase-preview.json'), JSON.stringify(manifestFor('en', { preview: true })));

const server = await serve({ 'show/': work, '': join(repo, 'app', 'dist') });
const page = await launch({ width: 1280, height: 800, scale: 2 });
const F = manifestFor().folder;

/** Opens the app at `query` with a fresh language and theme. */
async function open(query, { lang = 'en', theme = 'light', panel = false, wait = 3500, manifest = `showcase-${lang}` } = {}) {
  await page.goto('about:blank', 100);
  await page.send('Emulation.setLocaleOverride', {}).catch(() => {});
  await page.locale(lang === 'en' ? 'en-US' : lang);
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.clear(); localStorage.setItem('sc.lang', ${JSON.stringify(lang)}); localStorage.setItem('sc.theme', ${JSON.stringify(theme)}); localStorage.setItem('skitch.stickersOpen', '${panel}'); } catch {}` })
    .then(({ identifier }) => { open.script && page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: open.script }); open.script = identifier; });
  await page.goto(`${server.base}/?showcase=${encodeURIComponent(`/show/${manifest}.json`)}${query}`, wait);
}
const esc = async (times = 2) => { for (let i = 0; i < times; i++) { await page.key('Escape'); await sleep(150); } };
const openQ = (name) => `&open=${encodeURIComponent(`${F}/${name}`)}`;

const SCENES = {
  async hero() { await open(openQ('Dashboard.skitchcraft')); await esc(); await page.shot(join(outDir, 'hero.png')); },
  async dark() { await open(openQ('Alpine dawn.skitchcraft'), { theme: 'dark', panel: true }); await esc(); await page.shot(join(outDir, 'annotate-dark.png')); },
  async start() { await open(''); await page.shot(join(outDir, 'start.png')); },
  async grid() { await open(openQ('Blue hour.png')); await esc(); await page.key('j', { meta: true }); await sleep(1500); await page.eval('document.activeElement?.blur()'); await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 790 }); await sleep(300); await page.shot(join(outDir, 'folder-grid.png')); },
  async pdf() { await open(openQ('Proposal.pdf'), { wait: 6000 }); await esc(); await page.key('f', { meta: true }); await sleep(400); await page.type('bakery'); await sleep(1500); await page.shot(join(outDir, 'pdf.png')); },
  async palette() { await open(openQ('Dashboard.skitchcraft')); await esc(); await page.key('k', { meta: true }); await sleep(400); await page.type('ups'); await sleep(600); await page.shot(join(outDir, 'command-palette.png')); },
  // The app in the site's link preview (site/og/card.html): dark, stickers panel open, three step numbers.
  // 1280 x 800 at 1.375x, like the site's screenshots, with the macOS window buttons the browser mock leaves out.
  async preview() {
    await page.size(1280, 800, 1.375);
    await open(openQ('Dashboard.skitchcraft'), { theme: 'dark', panel: true, manifest: 'showcase-preview' });
    await esc();
    await page.eval(`(() => {
      const bar = document.querySelector('.topbar');
      bar.classList.add('traffic-inset'); bar.style.position = 'relative';
      const dot = (c) => '<i style="width:12px;height:12px;border-radius:50%;background:' + c + ';box-shadow:inset 0 0 0 .5px rgba(0,0,0,.2)"></i>';
      bar.insertAdjacentHTML('afterbegin', '<span style="position:absolute;left:14px;top:50%;transform:translateY(-50%);display:flex;gap:8px">' + ['#ff5f57', '#febc2e', '#28c840'].map(dot).join('') + '</span>');
    })()`);
    await sleep(200);
    const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
    writeFileSync(join(repo, 'site', 'og', 'app.jpg'), Buffer.from(data, 'base64'));
    await page.size(1280, 800, 2);
  },
  async languages() {
    const langs = (await import('node:fs')).readFileSync(join(repo, 'app', 'src', 'i18n', 'index.ts'), 'utf8').match(/code: '([a-z]{2})'/g).map((m) => m.slice(7, 9));
    await page.size(1280, 800, 1); // one per language: 1x keeps the repository light
    for (const lang of langs.filter((l) => l !== 'en')) {
      mkdirSync(join(outDir, lang), { recursive: true });
      await open(openQ('Dashboard.skitchcraft'), { lang, panel: true });
      await esc();
      await page.shot(join(outDir, lang, 'hero.png'));
    }
    await page.size(1280, 800, 2);
  },
};

try {
  const wanted = process.argv.slice(2);
  for (const name of wanted.length ? wanted : Object.keys(SCENES)) { process.stdout.write(`${name}… `); await SCENES[name](); console.log('ok'); }
} finally { await page.close(); server.stop(); }
