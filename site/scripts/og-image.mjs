// Renders og/card.html (the link preview, 1200 x 630) to public/img/og.jpg at 2x, in headless Chrome.
// Usage: npm run og-image   (set CHROME=/path/to/chrome if Chrome is not found)
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from '../../scripts/screenshots/cdp.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = at('../public/img/og.jpg');

// The card is at /og/, and it loads the page's own files (styles, icons, fonts, screenshots) from / as the site does.
const { base, stop } = await serve({ 'og/': at('../og/'), '': at('../public/') });
const page = await launch({ width: 1200, height: 630, scale: 2, port: 9341 });
try {
  await page.goto(`${base}/og/card.html`, 300);
  for (let i = 0; i < 50 && !(await page.eval('document.body?.dataset.ready === "1"')); i++) await sleep(100);
  const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 } });
  await writeFile(out, Buffer.from(data, 'base64'));
  console.log(`wrote ${out}`);
} finally {
  await page.close();
  stop();
}
