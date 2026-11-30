// Renders og/card.html (the link preview, 1200 x 630) at 2x, in headless Chrome, in every language: public/img/og.jpg
// (English) and public/img/og-<code>.jpg. The app in it is og/app.jpg and og/app-<code>.jpg (the `preview` scene of
// scripts/screenshots).
// Usage: npm run og-image [code…]   (only those languages; set CHROME=/path/to/chrome if Chrome is not found)
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from '../../scripts/screenshots/cdp.mjs';
import { LANGUAGES } from '../public/locales/index.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const only = process.argv.slice(2);
const codes = LANGUAGES.map((l) => l.code).filter((c) => !only.length || only.includes(c));

// The card is at /og/, and it loads the page's own files (styles, icons, fonts, screenshots) from / as the site does.
const { base, stop } = await serve({ 'og/': at('../og/'), '': at('../public/') });
const page = await launch({ width: 1200, height: 630, scale: 2, port: 9341 });
try {
  for (const code of codes) {
    await page.goto(`${base}/og/card.html?lang=${code}`, 300);
    let ready = false;
    for (let i = 0; i < 50 && !(ready = await page.eval('document.body?.dataset.ready === "1"')); i++) await sleep(100);
    if (!ready) throw new Error(`${code}: the card did not get ready (a text without translation?)`);
    const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 } });
    const out = at(`../public/img/${code === 'en' ? 'og' : `og-${code}`}.jpg`);
    await writeFile(out, Buffer.from(data, 'base64'));
    console.log(`wrote ${out}`);
  }
} finally {
  await page.close();
  stop();
}
